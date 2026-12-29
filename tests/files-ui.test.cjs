const { test } = require('node:test')
const assert = require('node:assert/strict')
const { organize, noFilter } = require('../dist-electron/shared/library-model')
const meta = { tags: {}, pins: [], usage: {} }
function row(size, name = 'Arquivo' + size, directory = false) {
  return { relative: 'Pasta/' + name, name, size, directory, modified: 7000 }
}
const sorted = (entries, sort, descending = false, sizes = {}) =>
  organize(entries, meta, 'r:', sizes, { sort, descending, foldersFirst: false, hidden: true, group: 'size' }, noFilter)

test('Faixas de tamanho usam bytes nos limites de KiB, MiB e GiB, incluindo zero e pasta desconhecida', () => {
  const bounds = [1024, 1024 ** 2, 1024 ** 3]
  const values = [0, ...bounds.flatMap(n => [n - 1, n, n + 1])]
  const entries = [row(0, 'Desconhecida', true), ...values.map(n => row(n)).reverse()]
  const asc = sorted(entries, 'size')
  const desc = sorted(entries, 'size', true)
  const shape = result => result.groups.map(([, items]) => items.map(r => r.directory ? '?' : r.size))
  const expected = [values.slice(0, 2), values.slice(2, 5), values.slice(5, 8), values.slice(8)]
  assert.deepEqual(shape(asc), [...expected, ['?']])
  assert.deepEqual(shape(desc), [...expected.reverse().map(items => items.reverse()), ['?']])
  const measured = sorted(entries, 'size', false, { 'Pasta/Desconhecida': 1024 ** 3 + 2 })
  assert.equal(measured.groups.length, 4)
  assert.equal(measured.groups.at(-1)[1].at(-1).name, 'Desconhecida')
})

test('Grupos em ordem numérica, ordem natural por nome e empate estável antes de recortar janelas de 80 itens', () => {
  const entries = Array.from({ length: 241 }, (_, i) => row(1024, 'foto' + (241 - i)))
  const large = row(1024 ** 3, 'foto0')
  const assembled = [large, ...entries, row(0, 'vazio')]
  for (const [sort, descending] of [['name', false], ['name', true], ['date', true]]) {
    const { rows } = sorted(assembled, sort, descending)
    assert.equal(rows[0].name, 'vazio')
    assert.equal(rows.at(-1), large)
    for (let page = 0; page < rows.length; page += 80) {
      const window = rows.slice(page, page + 80).map(row => row.name)
      const expected = ['vazio', ...Array.from({ length: 241 }, (_, i) =>
        'foto' + (sort === 'name' && descending ? 241 - i : i + 1)), 'foto0']
      assert.deepEqual(window, expected.slice(page, page + 80))
    }
  }
})

const { progressInfo, failureDetails, supportsCopy } = require('../dist-electron/shared/library-model')
test('Transferência identifica operação, alvo, unidades de progresso e falha sem caminho retornado', () => {
  const job = { kind: 'copy', paths: ['um', 'dois'], destination: 'Pasta' }
  const progress = { completed: 1, total: 2, bytes: 1024, path: 'dois', failures: 0 }
  assert.deepEqual(progressInfo(job, progress), {
    action: 'Copiar', file: 'dois', destination: '/Pasta', count: '1/2 itens',
    failures: '0 falhas', byteLabel: 'Copiados 1 KiB · total indeterminado', maximum: 2, value: 1,
  })
  const known = progressInfo(job, { ...progress, totalBytes: 2 ** 20 })
  assert.equal(known.value, 1024)
  assert.equal(known.maximum, 2 ** 20)
  assert.equal(known.byteLabel, 'Copiados 1 KiB de 1 MiB')
  assert.equal(progressInfo({ ...job, kind: 'size' }, progress).byteLabel, 'Contados 1 KiB · total indeterminado')
  assert.deepEqual(failureDetails(job, [{ path: '', error: 'Indisponível' }]), ['Copiar — um, dois → /Pasta — Indisponível'])
  assert.deepEqual(failureDetails({ kind: 'undo', paths: [] }, [{ path: '', error: 'Vazio' }]), ['Desfazer — Vazio'])
})

test('Arraste vindo do sistema exige permissão de copiar, mesmo com Ctrl', () => {
  for (const action of ['none', 'move', 'link', 'linkMove', 'desconhecida']) assert(!supportsCopy(action))
  for (const action of ['copy', 'copyMove', 'copyLink', 'all', 'uninitialized']) assert(supportsCopy(action))
})
