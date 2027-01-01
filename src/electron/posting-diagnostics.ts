import type { OnBeforeRequestListenerDetails, Session } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PostingTarget } from '../shared/composer'
import { officialPage, postNumber, siteUrl } from '../shared/site'
import { siteGet, type Fetch } from './adapter'
import { parsePostFlags } from './html'

type Upload = OnBeforeRequestListenerDetails['uploadData']
const knownValues = ['', 'on', 'off', '0', '1']
const flagField = /^(?:[\w.-]{0,60})(?:flag|country|estadobola)[\w.-]{0,60}(?:\[\w{0,30}\])?$/i

function summarizeUpload(upload: Upload | undefined) {
  if (!upload?.length) return
  const gaps: number[] = []
  let length = 0
  const chunks = upload.map(item => {
    if (Buffer.isBuffer(item.bytes)) {
      length += item.bytes.length
      return item.bytes
    }
    // O Chromium entrega anexos como elementos separados no upload.
    // Aceitar essa lacuna só se estiver no valor de uma parte com filename.
    gaps.push(length++)
    return Buffer.alloc(1)
  })
  if (length > 128 * 1024 * 1024) return
  const body = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, length)
  const lineEnd = body.subarray(0, 76).indexOf('\r\n')
  if (lineEnd < 3) return
  const first = body.toString('ascii', 0, lineEnd)
  if (!/^--[A-Za-z0-9'+_.-]{1,70}$/.test(first)) return
  const delimiter = '\r\n' + first
  const noCountry: string[] = []
  const userFlag: string[] = []
  let otherFlagFields = 0
  let gap = 0
  let start = lineEnd + 2
  while (start < body.length) {
    // Só interpretar os cabeçalhos da parte. O corpo e os anexos ficam em bytes.
    const headerLength = body.subarray(start, start + 8192).indexOf('\r\n\r\n')
    if (headerLength < 0) return
    const valueStart = start + headerLength + 4
    let end = body.indexOf(delimiter, valueStart)
    while (end !== -1 && !['\r\n', '--'].includes(body.toString('ascii', end + delimiter.length, end + delimiter.length + 2))) {
      end = body.indexOf(delimiter, end + delimiter.length)
    }
    if (end < 0) return
    const disposition = /^Content-Disposition: form-data; name="([^"]+)"([^\r\n]*)/im.exec(body.toString('utf8', start, start + headerLength))
    if (!disposition) return
    const [, name, parameters] = disposition
    const file = /;\s*filename(?:\*)?=/i.test(parameters)
    while (gap < gaps.length && gaps[gap] < end) {
      if (!file || gaps[gap] < valueStart) return
      gap++
    }
    if (name === 'no_country') {
      const value = end - valueStart <= 3 ? body.toString('utf8', valueStart, end) : 'other'
      noCountry.push(file ? 'file' : knownValues.includes(value) ? value : 'other')
    } else if (name === 'user_flag') {
      userFlag.push(file ? 'file' : end === valueStart ? 'empty' : 'set')
    } else if (flagField.test(name)) {
      otherFlagFields++
    }
    const suffix = end + delimiter.length
    if (body.toString('ascii', suffix, suffix + 2) === '--') {
      if (gap !== gaps.length) return
      if (body.length !== suffix + 2 && (body.length !== suffix + 4 || body.toString('ascii', suffix + 2) !== '\r\n')) return
      return { boundary: first.slice(2), fields: { noCountry, userFlag, otherFlagFields } }
    }
    start = suffix + 2
  }
}

export type FlagDiagnostics = ReturnType<typeof createFlagDiagnostics>

export function createFlagDiagnostics(dataPath: string, session: Session, development: boolean, fetch: Fetch) {
  const path = join(dataPath, 'diagnostico-estadobolas-' + randomUUID() + '.jsonl')
  const postingBuild = createHash('sha256').update(readFileSync(require.resolve('./posting'))).digest('hex')
  const build = { stage: 'build', postingBuild, electron: process.versions.electron, development }
  writeFileSync(path, JSON.stringify(build) + '\n', { flag: 'wx', mode: 0o600 })
  console.info('Diagnóstico de Estadobolas ativo em %s', path)
  function record(stage: string, fields: object) {
    try { appendFileSync(path, JSON.stringify({ stage, ...fields }) + '\n', { flag: 'a', mode: 0o600 }) }
    catch { console.error('Falha ao gravar o diagnóstico de Estadobolas.') }
  }
  async function inspectHeader(board: string, thread: number, post: number) {
    try {
      const address = new URL(officialPage(board, thread))
      const { response, url } = await siteGet(fetch, address, AbortSignal.timeout(15000), { 'Cache-Control': 'no-cache' })
      const ids = new Set<number>()
      const flags = response.ok && url.pathname === address.pathname && parsePostFlags(await response.text(), ids)
      if (!flags) await response.body?.cancel()
      record('official-header', { post, status: response.status, icon: flags && ids.has(post) ? !!flags[post] : null })
    } catch {
      record('official-header-unavailable', { post })
    }
  }
  const requests = new Map<number, { upload: ReturnType<typeof summarizeUpload>; target: PostingTarget; review: number }>()
  const filter = { urls: ['https://1500chan.org/post.php', 'https://www.1500chan.org/post.php'] }
  session.webRequest.onSendHeaders(filter, details => {
    if (!requests.has(details.id)) return
    const upload = requests.get(details.id)?.upload
    const contentType = Object.keys(details.requestHeaders).find(name => name.toLowerCase() === 'content-type')
    const boundary = contentType && /^multipart\/form-data;\s*boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(details.requestHeaders[contentType])
    const verified = upload && (boundary?.[1] ?? boundary?.[2]) === upload.boundary
    record('send', { request: details.id, payload: verified ? upload.fields : 'unavailable' })
  })
  session.webRequest.onBeforeRedirect(filter, details => {
    const request = requests.get(details.id)
    if (!request) return
    requests.delete(details.id)
    record('redirect', { request: details.id, status: details.statusCode })
    if (details.resourceType !== 'mainFrame') return
    const { target, review } = request
    try {
      const { pathname, hash } = siteUrl(details.redirectURL)
      const match = /^\/[^/]+\/res\/(\d+)\.html$/.exec(pathname)
      if (!match) return
      const thread = postNumber(match[1])
      const post = hash ? postNumber(/^#(?:p|reply_)?(\d+)$/.exec(hash)?.[1]) : target.threadId === undefined ? thread : undefined
      if (post === undefined || (target.threadId ?? post) !== thread
          || pathname !== new URL(officialPage(target.board, thread)).pathname) return
      record('native-destination', { review, board: target.board, thread, post })
      void inspectHeader(target.board, thread, post)
    } catch { /* Um redirecionamento externo ou sem número de post fica inconclusivo. */ }
  })
  session.webRequest.onCompleted(filter, details => {
    if (!requests.delete(details.id)) return
    record('response', { request: details.id, status: details.statusCode, cached: details.fromCache })
  })
  session.webRequest.onErrorOccurred(filter, details => {
    if (!requests.delete(details.id)) return
    record('network-error', { request: details.id })
  })
  return {
    record,
    inspectHeader,
    observe(details: OnBeforeRequestListenerDetails, review: number, target: PostingTarget) {
      let upload: ReturnType<typeof summarizeUpload>
      try { upload = summarizeUpload(details.uploadData) } catch { /* O diagnóstico não deve bloquear o envio. */ }
      requests.set(details.id, { upload, target, review })
      record('request', { request: details.id, review, type: details.resourceType })
    },
  }
}
