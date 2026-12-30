const assert = require('node:assert/strict')
const test = require('node:test')
const { mkdtemp, rm, readdir, readFile, writeFile } = require('node:fs/promises')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { setTimeout: wait } = require('node:timers/promises')
const { createArchive } = require('../dist-electron/electron/archive.js')
const { createDownloads } = require('../dist-electron/electron/downloads.js')
const { parseThread } = require('../dist-electron/electron/vichan.js')
const { archiveKey } = require('../dist-electron/shared/archive.js')
const { openCommentLink } = require('../dist-electron/electron/comment-links.js')

const original = 'chan-media://1500chan/pc/src/1.gif'
const thumb = 'chan-media://1500chan/pc/thumb/1.gif'
const payload = Buffer.from('GIF89a')
const response = () => new Response(payload, { headers: { 'content-type': 'image/gif' } })
const op = { no: 100, time: 1600000000, name: 'Fulano', sub: 'Título' }
const reply = {
  no: 102, resto: 100, time: 1600000100, id: 'AABBCC', trip: '!abc', tim: '1', ext: '.gif', filename: 'ola',
  com: '<a href="#100">&gt;&gt;100</a> <b>Água</b><span class="spoiler">oculto</span> <a href="https://example.org/">site</a>',
}
const build = (...posts) => parseThread({ posts: [{ ...op, replies: posts.length }, ...posts] }, 'pc', 100)
const save = (thread, overrides) => ({ thread, complete: true, originals: true, youtube: false, ...overrides })
async function setup(t, transport = async () => response()) {
  const profile = await mkdtemp(join(tmpdir(), 'sapodesk-archive-'))
  t.after(() => rm(profile, { recursive: true, force: true }))
  const requests = []
  const store = createArchive(profile, request => {
    requests.push(request.url)
    return transport(request)
  }, () => {})
  return { store, requests, profile, root: join(profile, 'salvos') }
}

async function finish(store) {
  for (let tries = 0; tries < 250; tries++) {
    const { entries } = await store.list()
    if (!entries.some(entry => entry.running)) return entries
    await wait(10)
  }
  assert.fail('Transferência não terminou')
}

test('salvar post independente conserva texto, links e mídias após reinício offline', async t => {
  const { profile, root, store, requests } = await setup(t)
  const thread = build(reply)
  const selected = thread.replies[0]
  selected.cookie = 'não-gravar'
  selected.comment.push({ text: 'sem autorização', href: 'https://example.org/forjado' })
  const item = await store.save(save({ ...thread, op: selected, replies: [] }, { postId: 102 }))
  assert.equal(item.key, archiveKey('pc', 100, 102))
  assert.equal(item.address, 'https://1500chan.org/pc/res/100.html#102')
  assert.deepEqual(item.postIds, [102])
  assert.equal((await finish(store))[0].pending, 0)
  assert.deepEqual(requests.sort(), [original, thumb].sort())
  const files = await readdir(root)
  const data = await readFile(join(root, files.find(name => name.endsWith('.json'))), 'utf8')
  assert.doesNotMatch(data, /não-gravar|linkProof|forjado/)
  const offline = createArchive(profile, () => { throw new Error('offline') }, () => {})
  const { entries, bytes } = await offline.list('agua')
  assert.equal(entries[0].key, item.key)
  assert.equal(entries[0].thumbnailPostId, 102)
  assert.equal(bytes, Buffer.byteLength(data) + 2 * payload.length)
  assert.equal((await offline.list('#102')).entries.length, 1)
  const { op: post, id } = await offline.read(item.key)
  assert.equal(id, 100)
  assert.equal(post.id, 102)
  assert.equal(post.authorId, 'AABBCC')
  assert.equal(post.tripcode, '!abc')
  assert.equal(post.timestamp, reply.time * 1000)
  assert.equal(post.comment[0].quote.postId, 100)
  assert.ok(post.comment.find(part => part.text === 'Água').styles.includes('bold'))
  const link = post.comment.find(part => part.href)
  let opened
  await openCommentLink(link.href, link.linkProof, async url => { opened = url })
  assert.equal(opened, 'https://example.org/')
  const file = post.attachments[0]
  assert.equal(file.originalUrl, original)
  assert.equal(file.thumbnail, entries[0].thumbnail)
  assert.match(file.url, /^chan-file:\/\/archive\//)
  assert.deepEqual(await readFile(offline.resolve(file.url).path), payload)
  const downloads = createDownloads(profile, profile, () => assert.fail('rede'), {}, offline.resolve)
  assert.deepEqual((await downloads.downloadOriginal(file.url)).bytes, payload)
  assert.throws(() => offline.resolve(file.url + '/../../outro'))
})

test('atualizações mesclam o fio, preservam ausentes e só marcam após duas verificações integrais', async t => {
  const { store, requests } = await setup(t)
  const early = { no: 101, time: 1600000001, com: 'primeira' }
  const added = { no: 106, time: 1600000300, com: 'última' }
  const { key } = await store.save(save(build(reply), { complete: false }))
  assert.equal((await finish(store))[0].complete, false)
  await store.save(save(build(early, reply)))
  await store.save(save(build(added), { complete: false }))
  assert.equal((await store.list()).entries[0].complete, true)
  await store.save(save(build(early, added)))
  const before = await store.read(key)
  assert.deepEqual(before.replies.map(p => p.id), [101, 102, 106])
  assert.equal(before.replies[1].removedAt, undefined)
  await store.save(save(build(), { complete: false }))
  assert.equal((await store.read(key)).replies[1].removedAt, undefined)
  await store.save(save(build(early, added)))
  const after = await store.read(key)
  assert.ok(after.replies[1].removedAt > 0)
  assert.ok(after.replies[1].attachments[0].url)
  assert.deepEqual(requests.sort(), [original, thumb].sort())
  await store.auto(key, true)
  const auto = save(build(early, added), { automatic: true, existingOnly: true })
  const current = (await store.list()).entries[0]
  await wait(2)
  assert.equal((await store.save(auto)).updatedAt, current.updatedAt)
  await store.remove([key])
  await assert.rejects(store.save(auto), /não encontrado/)
  assert.deepEqual((await store.list()).entries, [])
})

test('um único download compartilhado, inclusive ao extrair post e remover cópias', async t => {
  const { store, requests, root } = await setup(t, async () => { await wait(15); return response() })
  const input = save(build(reply))
  const [whole, post] = await Promise.all([store.save(input), store.save({ ...input, postId: 102 })])
  assert.equal((await finish(store)).length, 2)
  assert.equal(requests.length, 2)
  await store.remove([post.key])
  await store.extract(whole.key, 102)
  await store.remove([whole.key])
  assert.equal(requests.length, 2)
  const file = (await store.read(post.key)).op.attachments[0]
  assert.deepEqual(await readFile(store.resolve(file.url).path), payload)
  await store.remove([post.key])
  assert.throws(() => store.resolve(file.url))
  assert.deepEqual(await readdir(root), [])
})

test('miniaturas, capa externa optativa e retomada de mídia pendente sem sobrescrever outra', async t => {
  let interrupted = true
  const transport = async request => {
    if (request.url.startsWith('chan-media://youtube/')) return new Response('jpeg', { headers: { 'content-type': 'image/jpeg' } })
    if (interrupted) return new Response('curto', { headers: { 'content-length': '999', 'content-type': 'image/gif' } })
    return response()
  }
  const { store, profile, requests, root } = await setup(t, transport)
  const input = save(build(reply, { no: 104, embed: 'https://youtu.be/abcdefghijk' }), { originals: false })
  const { key } = await store.save(input)
  const [failed] = await finish(store)
  assert.match(failed.error, /incompleto/)
  assert.equal(failed.pending, 1)
  assert.deepEqual(requests, [thumb])
  const tmp = '.sapodesk-11111111-1111-1111-1111-111111111111.part'
  await writeFile(join(root, tmp), 'interrompido')
  await writeFile(join(root, 'usuario.part'), 'meu')
  interrupted = false
  const recovered = createArchive(profile, transport, () => {})
  assert.equal((await recovered.list()).entries[0].pending, 1)
  await recovered.retry(key, true)
  const [item] = await finish(recovered)
  assert.equal(item.pending, 0)
  assert.equal(item.total, 2)
  const { replies } = await recovered.read(key)
  assert.equal(replies[0].attachments[0].url, '')
  assert.ok(replies[0].attachments[0].thumbnail)
  assert.match(replies[1].localCover, /^chan-file:/)
  assert.equal((await readdir(root)).includes(tmp), false)
  assert.equal(await readFile(join(root, 'usuario.part'), 'utf8'), 'meu')
})

test('falha individual por espaço insuficiente mantém texto e miniatura, retry busca só o original', async t => {
  let full = true
  const { store, requests } = await setup(t, async ({ url }) => {
    if (url === original && full) throw Object.assign(new Error('disco'), { code: 'ENOSPC' })
    return response()
  })
  const { key } = await store.save(save(build(reply)))
  const [item] = await finish(store)
  assert.match(item.error, /Espaço insuficiente/)
  assert.equal(item.pending, 1)
  assert.ok((await store.read(key)).replies[0].attachments[0].thumbnail)
  full = false
  await store.retry(key, false)
  assert.equal((await finish(store))[0].pending, 0)
  assert.equal(requests.length, 3)
  assert.equal(requests[2], original)
})

test('concorrência limitada, cancelamento e acompanhamento não retomam fila cancelada', async t => {
  const { store, requests } = await setup(t, request => new Promise((resolve, reject) => {
    request.signal.addEventListener('abort', () => reject(request.signal.reason), { once: true })
  }))
  const input = save(build(...Array.from({ length: 8 }, (_, i) => ({ ...reply, no: i + 102, tim: String(i + 1) }))))
  const { key } = await store.save(input)
  assert.equal(requests.length, 3)
  await store.cancel(key)
  await store.auto(key, true)
  const after = await store.save({ ...input, automatic: true })
  assert.equal(after.running, false)
  assert.equal(after.pending, 16)
  assert.equal(requests.length, 3)
})

test('endereço de mídia estrangeiro ou de outra board nunca vai para a fila', async t => {
  const { store, requests } = await setup(t)
  const input = save(build(reply))
  for (const url of ['https://example.org/pc/src/1.gif', 'chan-media://1500chan/b/src/1.gif', 'file:///etc/passwd']) {
    input.thread.replies[0].attachments[0].url = url
    await assert.rejects(store.save(input))
  }
  assert.equal(requests.length, 0)
})

test('citação com destino removido restaura backlink local e ausência confirmada chega ao post avulso', async t => {
  const { store } = await setup(t)
  const { key } = await store.save(save(build(reply)))
  await finish(store)
  const post = await store.extract(key, 102)
  const unknown = parseThread({ posts: [op] }, 'pc', 100)
  await store.save(save(unknown))
  const referring = build({ no: 108, time: 1600001000, com: '<a href="#102">&gt;&gt;102</a>' })
  assert.ok(referring.replies[0].comment[0].unavailableQuote)
  await store.save(save(referring))
  assert.equal((await store.read(post.key)).op.removedAt, undefined)
  await store.save(save(referring))
  const { replyBacklinks } = require('../dist-electron/shared/thread-tree.js')
  assert.deepEqual(replyBacklinks(await store.read(key)).get(102), [108])
  assert.ok((await store.read(post.key)).op.removedAt)
  await store.save(save(build(reply)))
  assert.equal((await store.read(post.key)).op.removedAt, undefined)
})

test('desativar capas interrompe transferências externas e bloqueia inclusive pedidos previamente autorizados', async t => {
  const { store, requests } = await setup(t, request => new Promise((_resolve, reject) => {
    request.signal.addEventListener('abort', () => reject(request.signal.reason), { once: true })
  }))
  const input = save(build({ no: 104, embed: 'https://youtu.be/abcdefghijk' }), { youtube: true })
  const { key } = await store.save(input)
  await store.covers(false)
  await store.save(input)
  await store.retry(key, true)
  assert.deepEqual(requests, ['chan-media://youtube/abcdefghijk.jpg'])
  assert.equal((await store.list()).entries[0].pending, 0)
})

test('um arquivo ilegível não bloqueia os demais nem autoriza destruir mídias compartilhadas', async t => {
  const { store, profile, root } = await setup(t)
  const input = save(build(reply))
  const { key } = await store.save(input)
  await finish(store)
  await store.extract(key, 102)
  const media = store.resolve((await store.read(key)).replies[0].attachments[0].url)
  const filename = join(root, require('node:crypto').createHash('sha256').update(key).digest('hex') + '.json')
  await writeFile(filename, '{')
  const restart = createArchive(profile, () => assert.fail('rede'), () => {})
  const { entries, warning } = await restart.list()
  assert.equal(entries.length, 1)
  assert.match(warning, /ilegíveis/)
  await assert.rejects(restart.save(input), /ilegível/)
  assert.equal((await restart.read(entries[0].key)).op.id, 102)
  await restart.remove([entries[0].key])
  assert.equal(await readFile(filename, 'utf8'), '{')
  assert.deepEqual(await readFile(media.path), payload)
})

test('captura separa os posts observados dos disponíveis e não promove últimos 50 a fio integral', () => {
  const { captureThread } = require('../dist-electron/shared/archive.js')
  const old = build(reply, { no: 103 })
  const latest = build({ ...reply, filedeleted: 1 })
  const saved = captureThread(latest, old)
  assert.deepEqual(saved.observed, [100, 102])
  assert.equal(saved.thread.replies[0].attachments[0].url, original)
  assert.equal(saved.thread.replies[1].id, 103)
  assert.equal(captureThread(undefined, old).complete, false)
  const fifty = build(...Array.from({ length: 50 }, (_, i) => ({ no: 200 + i })))
  assert.equal(captureThread(fifty).complete, true)
  assert.equal(captureThread({ ...fifty, countConfirmed: false }).complete, false)
  assert.equal(captureThread(latest, { ...old, board: 'b' }).thread.replies.length, 1)
})

test('leituras integrais reconhecem a ausência de um post avulso sem assinar ou salvar o fio', async t => {
  const { store } = await setup(t)
  const { key } = await store.save(save(build(reply), { postId: 102 }))
  await finish(store)
  await store.observe('b', 100, [100, 103])
  await store.observe('pc', 100, [100, 103])
  assert.equal((await store.read(key)).op.removedAt, undefined)
  await store.observe('pc', 100, [100, 103])
  assert.ok((await store.read(key)).op.removedAt)
  assert.equal((await store.list()).entries.length, 1)
  assert.equal((await store.list('#10')).entries.length, 0)
  await store.observe('pc', 100, [100, 102])
  assert.equal((await store.read(key)).op.removedAt, undefined)
})

test('estadobola é compartilhado por fio e post avulso offline, sem virar anexo ou capa', async t => {
  const {store,profile,requests} = await setup(t,async()=>new Response(new Uint8Array([1,2,3]),{headers:{'content-type':'image/png'}}))
  const thread = build({no:101,resto:100})
  const icon = {url:'chan-media://1500chan/static/bolas/9.PNG',title:'Goiás',alt:'GO'}
  thread.replies[0].estadobola = icon
  const entry = await store.save(save(thread,{originals:false}))
  await finish(store)
  const standalone = await store.save(save(thread,{postId:101,originals:false}))
  await finish(store)
  assert.deepEqual(requests,[icon.url])
  const offline = createArchive(profile,()=>assert.fail('rede'),()=>{})
  await offline.list()
  const local = (await offline.read(entry.key)).replies[0]
  assert.equal(local.estadobola.title,icon.title)
  assert.match(local.estadobola.url,/^chan-file:\/\/archive\/.+\.png$/)
  assert.equal(local.attachments.length,0)
  assert.equal(standalone.thumbnail,undefined)
  assert.deepEqual((await offline.read(standalone.key)).op.estadobola,local.estadobola)
  icon.url='https://example.org/static/bolas/9.PNG'
  await assert.rejects(store.save(save(thread)))
})
