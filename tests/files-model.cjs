// Modelo deliberadamente independente do código de listagem, cópia e hash do aplicativo.
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { createReadStream, constants } = require('node:fs')
const { lstat, mkdir, mkdtemp, readdir, readlink, rm, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

const tree = Symbol('pasta')
const file = bytes => ({
  type: 'file', size: Buffer.byteLength(bytes), sha256: createHash('sha256').update(bytes).digest('hex'),
})
const folder = { type: 'directory' }

async function manifest(dir) {
  const items = new Map()
  async function visit(prefix) {
    for (const name of (await readdir(join(dir, prefix))).sort()) {
      const path = prefix + name, full = join(dir, path)
      const info = await lstat(full)
      if (info.isSymbolicLink()) items.set(path, { type: 'link', target: await readlink(full) })
      else if (info.isDirectory()) {
        items.set(path, folder)
        await visit(path + '/')
      } else {
        assert.ok(info.isFile(), 'Tipo de entrada inesperado em ' + path)
        const hash = createHash('sha256')
        for await (const chunk of createReadStream(full, { flags: constants.O_RDONLY | constants.O_NOFOLLOW })) {
          hash.update(chunk)
        }
        items.set(path, { type: 'file', size: info.size, sha256: hash.digest('hex') })
      }
    }
  }
  await visit('')
  return items
}

async function plant(dir, entries) {
  const expected = new Map()
  for (const [name, data] of Object.entries(entries)) {
    if (data === tree) {
      await mkdir(join(dir, name))
      expected.set(name, folder)
    } else {
      await writeFile(join(dir, name), data, { flag: 'wx' })
      expected.set(name, file(data))
    }
  }
  assert.deepEqual(await manifest(dir), expected)
  return expected
}

// O teste fornece um conjunto de trocas simultâneas. Nunca deduz o destino do retorno da operação.
function transition(before, { move = {}, copy = {}, remove = [], add = {} }) {
  const next = new Map(before)
  const matches = (key, parent) => key === parent || key.startsWith(parent + '/')
  for (const key of before.keys()) {
    if ([...remove, ...Object.keys(move)].some(path => matches(key, path))) next.delete(key)
  }
  for (const [from, to] of [...Object.entries(copy), ...Object.entries(move)]) {
    assert.ok(before.has(from), 'Origem ausente no modelo: ' + from)
    for (const [name, value] of before) if (matches(name, from)) next.set(to + name.slice(from.length), value)
  }
  for (const [name, value] of Object.entries(add)) next.set(name, value === tree ? folder : file(value))
  return next
}

async function fixture(t, entries, external = { Origem: tree, 'Origem/item.txt': 'controle externo' }) {
  const base = await mkdtemp(join(tmpdir(), 'sapodesk-disco-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const root = join(base, 'raiz'), outside = join(base, 'externa')
  const profile = join(base, 'perfil')
  for (const path of [root, outside, profile]) await mkdir(path)
  const initial = await plant(root, entries)
  const controls = await plant(outside, external)
  async function check(expected, context) {
    assert.deepEqual(await manifest(outside), controls, 'Alteração na origem externa')
    assert.deepEqual(await manifest(root), expected, context)
  }
  return { base, root, profile, outside, initial, controls, check }
}

module.exports = { tree, file, folder, manifest, fixture, transition }

// Somente o subprocesso lançado pelo ensaio de interrupção entra neste bloco.
if (require.main === module && process.send) {
  const { FileOperations } = require('../dist-electron/electron/file-operations.js')
  process.once('message', async ({ root, profile }) => {
    const worker = new FileOperations(root, {
      journal: profile, active: () => true, progress: () => {},
      conflict: async () => ({ action: 'cancel' }), trash: async () => { throw Error('Lixeira desabilitada') },
      fault: async stage => {
        if (stage !== 'chunk') return
        const hold = setInterval(() => {}, 1000)
        process.once('disconnect', () => clearInterval(hold))
        process.send('gravando')
        await new Promise(() => {})
      },
    })
    const result = await worker.run({ kind: 'copy', paths: ['foto'], destination: 'Reações' })
    throw Error('Subprocesso terminou inesperadamente ' + JSON.stringify(result))
  })
}
