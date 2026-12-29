const assert = require('node:assert/strict')
const { once } = require('node:events')
const { mkdir, readFile, rename, symlink, unlink, writeFile } = require('node:fs/promises')
const { createServer } = require('node:http')
const { join } = require('node:path')
const { test } = require('node:test')
const { createDownloads } = require('../dist-electron/electron/downloads.js')
const { createLocalMedia } = require('../dist-electron/electron/library.js')
const { createMediaAccess } = require('../dist-electron/electron/media-origin.js')
const { tree, fixture, transition } = require('./files-model.cjs')

const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64')
const url = 'chan-media://1500chan/b/src/12345.gif'

async function setup(t) {
  const f = await fixture(t, { Reações: tree, 'Reações/controle.gif': 'anterior' })
  const config = join(f.profile, 'pasta-midia.json')
  await writeFile(config, JSON.stringify(f.root))
  const network = { count: 0 }
  const server = createServer((request, response) => {
    network.count++
    if (request.method !== 'GET' || request.url !== '/b/src/12345.gif') return response.writeHead(404).end()
    if (network.html) return response.writeHead(200, { 'Content-Type': 'text/html' }).end('<h1>indisponível</h1>')
    response.writeHead(200, { 'Content-Type': 'image/gif', 'Content-Length': gif.length })
    response.write(gif.subarray(0, 6))
    response.end(gif.subarray(6))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  // Só o adaptador de rede é substituído. Nenhum host externo recebe chamadas.
  const media = createMediaAccess(async (address, init) => {
    assert.equal(address, 'https://1500chan.org/b/src/12345.gif')
    assert.equal(init.redirect, 'manual')
    const local = await fetch('http://127.0.0.1:' + server.address().port + '/b/src/12345.gif', {
      redirect: 'manual', credentials: 'omit', signal: init.signal,
    })
    await network.beforeReturn?.()
    return Object.defineProperty(local, 'url', { value: address })
  })
  const { downloadOriginal } = createDownloads(f.profile, f.outside, media.get, {
    choose: assert.fail, saveAs: assert.fail,
  })
  const create = (parent = () => null) => createLocalMedia(f.profile, parent, downloadOriginal)
  return { ...f, network, config, create, client: create() }
}

test('Original de post pelo transporte local, bytes, colisão, duplicados e recuperação de falha', async t => {
  const { root, initial, check, network, client } = await setup(t)
  const save = (name, source = url) => client.save('Reações', source, name)
  await assert.rejects(save('prévia.gif', url.replace('/src/', '/thumb/')))
  await assert.rejects(save('arquivo.gif', 'file:///fora.gif'))
  assert.equal(network.count, 0)
  await assert.rejects(save('controle.gif'))
  network.html = true
  await assert.rejects(save('reação.gif'))
  await check(initial, 'Colisão e HTML não devem deixar temporários.')
  network.html = false
  await save('reação.gif')
  const saved = join(root, 'Reações/reação.gif')
  assert.deepEqual(await readFile(saved), gif)
  await assert.rejects(save('outro.gif'), /duplicado/i)
  const next = transition(initial, { add: { 'Reações/reação.gif': gif } })
  await check(next, 'Somente um original deve existir.')
  const changed = Buffer.from(gif)
  changed[13] ^= 1
  await writeFile(join(root, 'Reações/quase.gif'), changed)
  await writeFile(join(root, 'Reações/igual.gif'), gif)
  const pending = client.duplicates('Reações')
  const groupsRequest = client.duplicates('Reações')
  await assert.rejects(pending, /cancelada/)
  const groups = await groupsRequest
  assert.equal(groups.length, 1)
  assert.deepEqual(groups[0].sort(), ['igual.gif', 'reação.gif'])
  await check(transition(next, { add: { 'Reações/quase.gif': changed, 'Reações/igual.gif': gif } }))
})

test('Download pendente recusa troca de raiz, substituição da pasta e link para fora', async t => {
  for (const mode of ['desconectar', 'link', 'substituir']) {
    const f = await setup(t)
    const folder = join(f.root, 'Reações')
    const old = join(f.root, 'anterior')
    let triggered = false
    f.network.beforeReturn = async () => {
      triggered = true
      if (mode === 'desconectar') return f.client.clear()
      await rename(folder, old)
      if (mode === 'link') await symlink(f.outside, folder)
      else await mkdir(folder)
    }
    const save = client => client.save('Reações', url, 'nova.gif')
    await assert.rejects(save(f.client), mode)
    assert.ok(triggered)
    if (mode === 'desconectar') await writeFile(f.config, JSON.stringify(f.root))
    else {
      if (mode === 'link') await unlink(folder)
      else await rename(folder, join(f.root, 'substituta'))
      await rename(old, folder)
    }
    const expected = mode === 'substituir' ? transition(f.initial, { add: { substituta: tree } }) : f.initial
    await f.check(expected)
    f.network.beforeReturn = undefined
    await save(f.create())
    await f.check(transition(expected, { add: { 'Reações/nova.gif': gif } }))
  }
})

test('Importar e salvar recusam destino substituído e autorização antiga antes da primeira leitura', async t => {
  const f = await setup(t)
  const client = f.create(() => ({ webContents: { send(channel) { assert.equal(channel, 'chan:files-changed') } } }))
  const { manager } = client
  const token = manager.current()
  const stale = '0/0/0/0/0/0'
  const source = join(f.outside, 'Origem/item.txt')
  const rejected = await manager.drop(token, 'Reações', [source], stale)
  assert.equal(rejected.failures.length, 1)
  assert.deepEqual(rejected.changes, [])
  await assert.rejects(client.save('Reações', url, 'nova.gif', token, stale))
  manager.invalidate()
  await assert.rejects(manager.drop(token, 'Reações', [source]))
  await assert.rejects(client.save('Reações', url, 'nova.gif', token))
  assert.equal(f.network.count, 0)
  await f.check(f.initial)
})

test('Salvar recusa concorrência tardia e não deixa arquivo parcial ou nome executável', async t => {
  const f = await setup(t)
  f.network.beforeReturn = () => writeFile(join(f.root, 'Reações/nova.gif'), 'concorrente', { flag: 'wx' })
  await assert.rejects(f.client.save('Reações', url, 'nova.gif'))
  const expected = transition(f.initial, { add: { 'Reações/nova.gif': 'concorrente' } })
  await f.check(expected, 'Nome ocupado depois do pedido')
  f.network.beforeReturn = undefined
  assert.equal(await f.client.save('Reações', url, 'inseguro.desktop'), '12345.gif')
  await f.check(transition(expected, { add: { 'Reações/12345.gif': gif } }), 'Extensão original protegida')
})

test('Anexo arquivado é copiado para a biblioteca sem rede e sobrevive à remoção de Salvos', async t => {
  const { createArchive } = require('../dist-electron/electron/archive.js')
  const { parseThread } = require('../dist-electron/electron/vichan.js')
  const f = await fixture(t, { Reações: tree })
  await writeFile(join(f.profile, 'pasta-midia.json'), JSON.stringify(f.root))
  const thread = parseThread({ posts: [{ no: 1, tim: '12345', ext: '.gif' }] }, 'b', 1)
  const store = createArchive(f.profile, async () => new Response(gif, { headers: { 'Content-Type': 'image/gif' } }), () => {})
  const { key } = await store.save({ thread, complete: true, originals: true, youtube: false })
  for (let i = 0; i < 100 && (await store.list()).entries[0].running; i++) await new Promise(done => setTimeout(done, 10))
  const file = (await store.read(key)).op.attachments[0]
  const { downloadOriginal } = createDownloads(f.profile, f.outside, assert.fail, {}, store.resolve)
  const library = createLocalMedia(f.profile, () => null, downloadOriginal)
  await library.save('Reações', file.url, 'cópia.gif')
  await store.remove([key])
  assert.deepEqual(await readFile(join(f.root, 'Reações/cópia.gif')), gif)
})
