// A presença da barra de progresso, inclusive oculta, não prova que houve escrita.
// Registrar a operação e cada avanço real de bytes no relógio monotônico do main.
// Os dois cenários percorrem a mesma vista primeiro na biblioteca e depois no catálogo.
const { app } = require('electron')
const { mkdirSync, readFileSync, writeFileSync, statfsSync } = require('node:fs')
const { join } = require('node:path')
const { Worker } = require('node:worker_threads')
const { loadavg } = require('node:os')
const assert = require('node:assert/strict')
const { instrument, environment, clock, syncClock, round, distribution, metrics, delta, save, wait } = require('./files-metrics.cjs')
const { counters, monitor } = instrument()
const tabs = [{ board: 'b' }, ...[100, 2100, 4100, 6100].map(threadId => ({ board: 'b', threadId }))]
const rail = '[aria-label="/b/ folder"]'
const nFiles = Number(process.env.SAPO_TRANSFER_FILES || 12000)
const frames = 150
const distance = 2400
const repeats = 3
const filesPerDir = 125
const contents = i => Buffer.alloc(512, i % 255)
const file = i => join('Grupo' + Math.floor(i / filesPerDir), 'item' + i + '.bin')
assert(Number.isInteger(nFiles) && nFiles >= 1000 && nFiles <= 16000)

function seed(root, gif) {
  const { bsize, bavail } = statfsSync(root)
  assert(bsize * bavail > 512 * 1024 ** 2 + (7 * nFiles + 12000) * 8192, 'Espaço temporário insuficiente')
  const source = join(root, 'Origem')
  mkdirSync(source)
  for (let i = 0; i < nFiles; i++) {
    if (!(i % filesPerDir)) mkdirSync(join(source, 'Grupo' + Math.floor(i / filesPerDir)))
    writeFileSync(join(source, file(i)), contents(i))
  }
  for (let n = 0; n < repeats * 4; n++) {
    const dir = join(root, 'Destino' + n)
    mkdirSync(dir)
    for (let i = 0; i < 1000; i++) {
      const image = i % 5 === 0
      writeFileSync(join(dir, 'foto' + i + (image ? '.gif' : '.txt')), image ? gif : contents(i))
    }
  }
}

function traceCopies(build) {
  const proto = require(join(build, 'file-operations')).FileOperations.prototype
  const { run, emit } = proto
  let active
  assert.equal(typeof emit, 'function')
  proto.run = async function(op, ...args) {
    if (op.kind !== 'copy') return run.call(this, op, ...args)
    const item = active = { start: clock(), bytes: 0, writes: [] }
    try {
      const result = await run.call(this, op, ...args)
      item.failures = result.failures.length
      item.skipped = result.skipped.length
      item.changes = result.changes.length
      item.cancelled = result.cancelled
      return result
    } finally {
      item.end = clock()
      item.duration = round(item.end - item.start)
      item.bytesPerSecond = Math.round(item.bytes * 1000 / item.duration)
    }
  }
  proto.emit = function(...args) {
    // Emitido após output.writeFile, antes da limitação do IPC e antes de fsync.
    const bytes = this.progress.bytes
    if (active && !active.end && bytes > active.bytes) {
      active.writes.push([clock(), bytes])
      active.bytes = bytes
    }
    return emit.apply(this, args)
  }
  return () => active
}

function intersection(scroll, first, last) {
  const { timestamps: ts, start, end } = scroll
  const ms = Math.max(0, Math.min(end, last) - Math.max(start, first))
  const inside = scroll.intervals.filter((_, i) => ts[i] >= first && ts[i + 1] <= last)
  return { ms: round(ms), fraction: round(ms / (end - start)), frames: inside.length, stats: distribution(inside) }
}

function overlap(scroll, copy) {
  const marks = copy.writes
  const error = scroll.sync.rtt / 2 + 0.11
  const start = marks[0][0], end = marks.at(-1)[0]
  const span = intersection(scroll, start, end)
  const conservative = intersection(scroll, start + error, end - error)
  const bytesAt = time => marks.findLast(([at]) => at <= time)?.[1] ?? 0
  const bytes = bytesAt(scroll.end) - bytesAt(scroll.start)
  const framesWithWrite = scroll.intervals.filter((_, i) =>
    bytesAt(scroll.timestamps[i + 1]) > bytesAt(scroll.timestamps[i])).length
  const valid = conservative.frames >= 100 && conservative.fraction >= .8 && framesWithWrite >= 10 && bytes > 0
  return { operation: intersection(scroll, copy.start, copy.end), firstWrite: start, lastWrite: end,
    span, conservative, bytes, framesWithWrite, verdict: valid ? 'conclusiva' : 'inconclusiva' }
}

// Workers CPU locais, sem arquivos ou acesso à rede, com encerramento explícito.
async function withLoad(n, fn) {
  const workers = []
  try {
    for (let i = 0; i < n; i++) {
      const worker = new Worker(`
        const { parentPort } = require('node:worker_threads')
        const start = Date.now()
        parentPort.postMessage('ready')
        let value = 17
        while (Date.now()-start < 480000) {
          for (let n=0;n<200000;n++) value = Math.imul(value + n, 1664525)
        }
        parentPort.postMessage(value)
      `, { eval: true })
      workers.push(worker)
      await new Promise((ok, fail) => { worker.once('message', ok); worker.once('error', fail) })
    }
    await wait(400)
    await fn()
    assert(workers.every(w => w.threadId !== -1))
  } finally { await Promise.all(workers.map(w => w.terminate())) }
}

function installObservers() {
  window.trace = { long: [], writes: 0, media: 0, updates: 0, hidden: 0 }
  const trace = window.trace
  new PerformanceObserver(list => {
    for (const e of list.getEntries()) trace.long.push([e.startTime, e.duration])
  }).observe({ type: 'longtask' })
  new PerformanceObserver(list => {
    for (const e of list.getEntries()) if (e.name.startsWith('chan-file:')) trace.media++
  }).observe({ type: 'resource' })
  const set = Storage.prototype.setItem
  Storage.prototype.setItem = function(...args) { trace.writes++; return set.apply(this, args) }
  new MutationObserver(records => {
    trace.updates++
    for (const r of records) if (r.target.parentElement?.closest('.panel[hidden] .post')) trace.hidden++
  }).observe(document.body, { childList: true, characterData: true, subtree: true })
}

async function scrollWindow(ctx, selector) {
  const { js, wc } = ctx
  const sync = await syncClock(js)
  const before = { ...counters, ...await metrics(wc) }
  const sample = await js(`(async()=>{
    const el=$('${selector}'), ts=[]
    const counters=()=>{const {writes,media,updates,hidden}=window.trace;return {writes,media,updates,hidden}}
    el.scrollTop=0
    const initial=counters()
    ts.push(await new Promise(requestAnimationFrame))
    for(let i=1;i<=${frames};i++){
      el.scrollTop=i*${distance}/${frames}
      ts.push(await new Promise(requestAnimationFrame))
    }
    return {ts,initial,final:counters(),travel:el.scrollTop}
  })()`)
  const after = { ...counters, ...await metrics(wc) }
  const timestamps = sample.ts.map(t => round(t + sync.offset))
  const start = timestamps[0], end = timestamps.at(-1)
  const intervals = timestamps.slice(1).map((t, i) => round(t - timestamps[i]))
  const long = await js('window.trace.long.slice()')
  const longTasks = long.map(([t, d]) => [round(t + sync.offset), round(d)]).filter(([t, d]) => t < end && t + d > start)
  assert.equal(sample.travel, distance)
  return { sync, start, end, travel: sample.travel, timestamps, intervals, stats: distribution(intervals), longTasks,
    diagnostics: { ...delta(before, after), ...delta(sample.initial, sample.final) } }
}

require('./files-fixture.cjs')(async ctx => {
  const { root, output, build, gif, wc, resize, js, key, click, until } = ctx
  monitor(wc)
  const current = traceCopies(build)
  await resize(1920, 1080)
  seed(root, gif)
  for (let i = 4; i >= 1; i--) {
    await js("all('.tab-label')[" + i + "].click()")
    await until("all('.panel:not([hidden]) .post').length===1001")
  }
  const panel = '.panel:not([hidden])'
  const catalogReady = `all('${panel} .card').length===250 && $('.catalog-pane-scroll')`
  await click('.tab-label')
  await until(catalogReady)
  await js("void ($('.catalog-pane-scroll').scrollTop=240)")
  await wait(300)
  const system = await environment(ctx)
  const catalogInfo = () => js(`({
    readers:all('.panel[hidden] .post').length,
    columns:getComputedStyle($('${panel} .catalog')).gridTemplateColumns.split(' ').length,
    cards:all('${panel} .card').length,
    side:$('.catalog-pane-scroll').clientWidth,
    savedScroll:$('.catalog-pane-scroll').scrollTop
  })`)
  const initial = await catalogInfo()
  console.log('Ambiente', system.css, system.estimatedHz, initial)
  assert.equal(initial.readers, 4004)
  assert.equal(initial.columns, 7)
  assert(initial.side > 0)
  assert.equal(initial.savedScroll, 240)
  const warm = selector => js(`(async()=>{
    const el=$('${selector}')
    for(const n of [0,400,800,1200,1600,2000,2400,0]){
      el.scrollTop=n
      await new Promise(requestAnimationFrame)
    }
  })()`)
  await warm(panel)
  await js('(' + installObservers.toString() + ')()')
  const report = {
    system, initial, tabs: tabs.length, frames, distance, repeats, nFiles, filesPerDir, fileBytes: 512,
    listing: { txt: 800, gif: 200, gifBytes: gif.length }, artificialDelayMs: 0,
    timebase: 'performance.now do main em ms, rAF e tarefas longas pelo ponto médio do menor RTT de nove chamadas',
    method: 'Op. de FileOperations.run até retorno. writes = [ms, bytes acumulados após writeFile]. Interseção estrita do primeiro ao último avanço, conservadora com margem RTT/2 + 0,11ms. Quadros inteiros. Mínimo 100 intervalos, 80% da janela e 10 quadros com escrita. Sem atraso injetado.',
    diagnostics: 'scans/entries e releases na API do gerenciador, IPC enviados, CDP Performance (durações em s), escritas Storage, recursos chan-file, lotes de mutações DOM e mutações em posts ocultos. Não conta renders sem mutação.',
    cache: 'Perfil novo por versão. Catálogo aquecido, cada destino novo pré-rolado até 2400 e de volta. Cache do SO sem limpeza.',
    samples: [],
  }
  const open = async name => {
    await until(`$('[data-path="${name}"]')`)
    await js(`$('[data-path="${name}"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`)
    await until(`$('.fm-panel').dataset.drop==='${name}' && $('.fm-tile') && !$('.library footer').innerText.includes('Carregando')`)
    await js("$('.fm-scroll').focus()")
  }
  const checkFiles = path => {
    for (let i = 0; i < nFiles; i++) assert(readFileSync(join(path, file(i))).equals(contents(i)))
  }
  const waitFor = async (fn, ms, name) => {
    const start = clock()
    while (!fn()) {
      if (clock() - start > ms) throw Error('Timeout em ' + name + ': ' + await js("$('.library footer').innerText.slice(-150)"))
      await wait(15)
    }
  }
  for (const workers of [0, 2]) await withLoad(workers, async () => {
    for (let pass = 1; pass <= repeats; pass++) {
      for (const transfer of (pass % 2 ? [false, true] : [true, false])) {
        const index = report.samples.length
        const destination = 'Destino' + index
        await click(rail)
        await until("$('.fm-tile')")
        await click('.breadcrumbs button')
        await open('Origem')
        await key('A', ['control'])
        await key('C', ['control'])
        await click('.breadcrumbs button')
        await open(destination)
        await warm('.fm-scroll')
        await wait(150)
        const row = { workers, pass, transfer, load: loadavg(), index }
        if (transfer) {
          const old = current()
          row.request = clock()
          await key('V', ['control'])
          await waitFor(() => current() !== old && (current().writes.length || current().end), 15000, 'primeira escrita')
          row.copy = current()
          assert(row.copy.writes.length, 'A cópia não começou')
        }
        row.library = await scrollWindow(ctx, '.fm-scroll')
        row.returnStart = clock()
        await click('.tab-label')
        await until(catalogReady)
        row.returnReady = clock()
        row.layout = await catalogInfo()
        assert.deepEqual(row.layout, initial)
        row.catalog = await scrollWindow(ctx, panel)
        await wait(100)
        if (transfer) {
          await waitFor(() => row.copy.end, 90000, 'conclusão da cópia')
          for (const name of ['library', 'catalog']) row[name].overlap = overlap(row[name], row.copy)
        }
        report.samples.push(row)
        save(output, 'overlap', report)
        console.log('Rodada', index, { workers, pass, transfer, copyMs: row.copy?.duration },
          ...[row.library, row.catalog].map(s => [s.stats.p50, s.stats.p95, s.stats.p99,
            s.overlap?.conservative.frames, s.overlap?.verdict]))
        if (transfer) {
          const { copy } = row
          assert(!copy.failures && !copy.cancelled && !copy.skipped)
          assert.equal(copy.bytes, 512 * nFiles)
          assert.equal(copy.changes, Math.ceil(nFiles / filesPerDir))
          await until("!$('.fm-progress progress')")
          checkFiles(join(root, destination))
          row.diskVerified = true
        }
        await js(`void ($('${panel}').scrollTop=0)`)
        await wait(140)
      }
    }
  })
  checkFiles(join(root, 'Origem'))
  report.sourceVerified = true
  assert(counters.scans > 0)
  save(output, 'overlap', report)
}, { tabs, active: 'b:100', catalog: { layout: 'grid', size: 210, sort: 'activity' }, 'library-pins': [] })
  .catch(e => { console.error(e); app.exit(1) })
