const { test } = require('node:test')
const assert = require('node:assert/strict')
const { mkdtemp, mkdir, readFile, readdir, writeFile, rename } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { createDownloads } = require('../dist-electron/electron/downloads.js')

const url = 'chan-media://1500chan/pc/src/1798512586601.jpg'
const bytes = Buffer.from([255, 216, 255, 224, 0, 0, 255, 217])
const headers = { 'Content-Type': 'image/jpeg' }

async function fixture() {
  const profile = await mkdtemp(join(tmpdir(), 'sapodesk-download-'))
  const system = join(profile, 'system')
  const custom = join(profile, 'custom')
  await mkdir(system)
  await mkdir(custom)
  const state = { profile, custom, system, requests: 0, dialogs: 0, selected: custom }
  state.client = () => createDownloads(profile, system, async (target, signal) => {
    state.requests++
    assert.equal(target.href, 'https://1500chan.org/pc/src/1798512586601.jpg')
    assert.ok(signal instanceof AbortSignal)
    return state.response || new Response(bytes, { headers })
  }, {
    async choose() { state.dialogs++; return state.selected },
    async saveAs(path) { state.dialogs++; state.suggested = path; return state.saveAs },
  })
  return state
}

test('Clique direto concorre uma vez, conserva bytes e resolve colisões sem sobrescrever', async () => {
  const state = await fixture()
  const { save } = state.client()
  const name = 'pôr do sol.jpg'
  await writeFile(join(state.system, name), 'anterior')
  await Promise.all([save(url, name, true), save(url, name, true)])
  assert.equal(state.dialogs, 0)
  assert.equal(state.requests, 1)
  assert.equal(await readFile(join(state.system, name), 'utf8'), 'anterior')
  assert.deepEqual(await readFile(join(state.system, 'pôr do sol (1).jpg')), bytes)
  assert.equal((await readdir(state.system)).length, 2)
})

test('Downloads aceitam somente originais e substituem nomes impróprios pelo nome do servidor', async () => {
  const state = await fixture()
  const { save } = state.client()
  for (const name of [undefined, '../fora.jpg', 'teste.exe', 'NUL.jpg', '.oculto.jpg', 'a\u202eb.jpg']) {
    await save(url, name, true)
  }
  const files = await readdir(state.system)
  assert.equal(files.length, 6)
  assert.ok(files.every(name => /^1798512586601( \([1-5]\))?\.jpg$/.test(name)))
  await assert.rejects(save(url.replace('/src/', '/thumb/'), 'ok.jpg', true))
  await assert.rejects(save('file:///tmp/teste.jpg', 'ok.jpg', true))
  assert.equal(state.requests, 6)
  assert.equal(state.dialogs, 0)
})

test('O diálogo escolhe a pasta, persiste no perfil e mantém a opção ao cancelar', async () => {
  const state = await fixture()
  const { folder } = state.client()
  assert.equal(await folder(state.custom), state.system)
  assert.equal(await folder('choose'), state.custom)
  state.selected = undefined
  assert.equal(await folder('choose'), state.custom)
  const next = state.client()
  assert.equal(await next.folder(), state.custom)
  await next.save(url, 'ok.jpg', true)
  assert.deepEqual(await readFile(join(state.custom, 'ok.jpg')), bytes)
  await rename(state.custom, state.custom + '-movida')
  await assert.rejects(next.save(url, 'outra.jpg', true), /Pasta de downloads/)
  assert.equal(await next.folder('reset'), state.system)
  assert.equal(state.requests, 1)
  assert.equal(state.dialogs, 2)
})

test('Salvar como respeita cancelamento, colisões e falha de gravação', async () => {
  const state = await fixture()
  const { save } = state.client()
  assert.equal(await save(url, 'teste.jpg'), false)
  assert.equal(state.suggested, join(state.system, 'teste.jpg'))
  assert.equal(state.requests, 0)
  state.saveAs = join(state.system, 'manual.jpg')
  assert.ok(await save(url, 'teste.jpg'))
  await assert.rejects(save(url, 'teste.jpg'), /Já existe/)
  state.saveAs = join(state.saveAs, 'falha.jpg')
  await assert.rejects(save(url, 'teste.jpg'), /permissão/)
  assert.deepEqual(await readFile(join(state.system, 'manual.jpg')), bytes)
})

test('Downloads interrompidos, verificação, tipo errado e respostas parciais não deixam arquivos', async () => {
  const state = await fixture()
  const { save } = state.client()
  for (const response of [
    new Response(bytes, { status: 206, headers }),
    new Response(null, { status: 428 }),
    new Response(bytes, { headers: { ...headers, 'Content-Length': '999' } }),
    new Response('erro', { headers: { 'Content-Type': 'text/html' } }),
    new Response(new ReadableStream({ start(c) { c.error(new DOMException('Cancelado', 'AbortError')) } }), { headers }),
  ]) {
    state.response = response
    await assert.rejects(save(url, 'teste.jpg', true))
  }
  assert.deepEqual(await readdir(state.system), [])
  state.response = undefined
  assert.ok(await save(url, 'teste.jpg', true))
})
