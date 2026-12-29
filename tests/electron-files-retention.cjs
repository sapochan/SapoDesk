// Um processo Electron e um perfil novos por versão. O ciclo 0 precede a primeira abertura.
// A coleta forçada ocorre depois do repouso e fora da navegação.
const { app } = require('electron')
const { mkdirSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { execFileSync } = require('node:child_process')
const { Session } = require('node:inspector')
const assert = require('node:assert/strict')
const { instrument, environment, round, save, wait, processes, distribution } = require('./files-metrics.cjs')
const { scans, counters, monitor } = instrument(true)
const restMs = 550
const cycles = 20

function createSet(root) {
  const gif = execFileSync('ffmpeg', ['-v','error','-f','lavfi','-i','testsrc2=size=96x64:rate=4:duration=1','-f','gif','pipe:1'])
  const png = execFileSync('ffmpeg', ['-v','error','-f','lavfi','-i','testsrc2=size=160x120','-frames:v','1','-c:v','png','-f','image2pipe','pipe:1'])
  let bytes = 0
  for (let n = 0; n < 10000; n++) {
    if (n % 100 === 99) { mkdirSync(join(root, 'Pasta' + n)); continue }
    const [ext, data] = n % 10 === 0 ? ['gif', gif] : n % 10 === 1 ? ['png', png] : ['txt', Buffer.alloc(40 + n % 120, n % 255)]
    writeFileSync(join(root, 'foto' + n + '.' + ext), data)
    bytes += data.length
  }
  return { bytes, folders: 100, gif: 1000, png: 1000, txt: 7900 }
}

function trends(rows) {
  const result = {}
  for (const key of Object.keys(rows[0].values)) {
    const values = rows.map(row => row.values[key])
    if (values.some(x => x === null)) continue
    const median = start => distribution(values.slice(start, start + 5)).p50
    const tail = values.slice(11)
    const slope = tail.reduce((s, n, i) => s + n * (i - 4.5), 0) / 82.5
    result[key] = { initial: values[0], final: values.at(-1), delta: round(values.at(-1) - values[0]),
      groupsOfFive: [1, 6, 11, 16].map(median), slopeLastTenPerCycle: round(slope) }
  }
  return result
}

require('./files-fixture.cjs')(async ctx => {
  const { wc, js, click, until, root, output, resize } = ctx
  await resize(1250, 800)
  monitor(wc)
  const session = new Session()
  session.connect()
  const report = { system: await environment(ctx), set: createSet(root), restMs, cycles, samples: [] }
  const collect = () => new Promise((ok, fail) => session.post('HeapProfiler.collectGarbage', e => e ? fail(e) : ok()))

  async function sample(cycle, travel) {
    await wait(restMs)
    const main = process.memoryUsage().heapUsed
    const renderer = await wc.debugger.sendCommand('Runtime.getHeapUsage')
    await wc.debugger.sendCommand('HeapProfiler.collectGarbage')
    await collect()
    await wait(35)
    const mainHeapBytes = process.memoryUsage().heapUsed
    const { usedSize } = await wc.debugger.sendCommand('Runtime.getHeapUsage')
    const { nodes, documents, jsEventListeners } = await wc.debugger.sendCommand('Memory.getDOMCounters')
    const storage = await wc.session.getCacheSize()
    const byProcess = processes(wc)
    const live = new Set(scans.map(ref => ref.deref()).filter(Boolean))
    const cached = [...live].reduce((s, entries) => s + entries.length, 0)
    const values = { pssKiB: byProcess.totalPssKiB, descriptors: byProcess.descriptors,
      mainHeapBytes, rendererHeapBytes: usedSize, nodes, documents, jsEventListeners,
      sessionCacheBytes: storage, liveScanLists: live.size, liveEntries: cached,
      watchers: process.getActiveResourcesInfo().filter(s => /FSWatcher|FSEvent/i.test(s)).length,
      libraryMediaNodes: await js("all('.fm-thumb img,.fm-thumb canvas,.viewer-stage img,video').length") }
    report.samples.push({ cycle, travel, values, beforeGC: { main, renderer: renderer.usedSize },
      byProcess, counters: { ...counters } })
    if (cycle === cycles) report.trends = trends(report.samples)
    save(output, 'retention', report)
    if (cycle % 5 === 0) console.log('Retenção', cycle, values)
  }

  try {
    await sample(0, 0)
    for (let cycle = 1; cycle <= cycles; cycle++) {
      await click('[aria-label="/b/ folder"]')
      await until("$('.fm-tile') && $('.fm-line').offsetHeight > 0")
      const travel = await js(`(async()=>{
        const el=$('.fm-scroll')
        el.scrollTop=0
        await new Promise(requestAnimationFrame)
        await new Promise(requestAnimationFrame)
        const line=$('.fm-line')
        const target=Math.floor(100/line.children.length)*line.offsetHeight
        for(let i=1;i<=30;i++){
          el.scrollTop=target*i/30
          await new Promise(requestAnimationFrame)
        }
        return el.scrollTop
      })()`)
      assert(travel > 0)
      await until(`$('[data-path="foto0.gif"]')`)
      await js(`$('[data-path="foto0.gif"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`)
      await until("$('.viewer-stage img')?.naturalWidth === 96")
      await click('[aria-label="Fechar visualizador"]')
      await click('.tab-label')
      await until("$('.library').hidden && !$('.library-file') && !$('.viewer-stage')")
      await sample(cycle, travel)
    }
    assert(counters.entries >= 10000)
  } finally { session.disconnect() }
}, { 'library-pins': [] }).catch(e => { console.error(e); app.exit(1) })
