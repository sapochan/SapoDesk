// Instrumentação apenas nos processos descartáveis de medição. Sem portas de depuração.
const { app, screen } = require('electron')
const { readFileSync, readdirSync, writeFileSync, renameSync } = require('node:fs')
const { join } = require('node:path')
const { availableParallelism, loadavg } = require('node:os')
const { performance } = require('node:perf_hooks')
const { setTimeout: wait } = require('node:timers/promises')
const assert = require('node:assert/strict')

const round = n => Math.round(n * 1000) / 1000
const clock = () => round(performance.now())
const version = process.env.SAPO_FILE_VERSION || 'E1'
assert.match(version, /^[\w.-]{1,32}$/)
const save = (output, name, report) => {
  const path = join(output, name + '-' + version + '.json')
  writeFileSync(path + '.tmp', JSON.stringify(report))
  renameSync(path + '.tmp', path)
}
function distribution(samples) {
  const sorted = samples.slice().sort((a, b) => a - b)
  const q = n => sorted.length ? round(sorted[Math.ceil(n * sorted.length) - 1]) : null
  const elapsed = samples.reduce((s, n) => s + n, 0)
  return { count: samples.length, p50: q(.5), p95: q(.95), p99: q(.99), max: q(1),
    duration: round(elapsed), fps: elapsed ? round(1000 * samples.length / elapsed) : null }
}

async function environment({ wc, js }) {
  const display = screen.getPrimaryDisplay()
  const system = {
    version, electron: process.versions.electron, chromium: process.versions.chrome,
    cpu: availableParallelism(), load: loadavg(), backend: app.commandLine.getSwitchValue('ozone-platform'),
    headless: app.commandLine.hasSwitch('headless'), displayHz: display.displayFrequency, display: display.size,
    gpu: app.getGPUFeatureStatus(), css: await js('[innerWidth,innerHeight,devicePixelRatio]'),
    visibility: await js('document.visibilityState'),
  }
  assert.equal(system.visibility, 'visible')
  await wc.debugger.sendCommand('Performance.enable')
  const intervals = await js(`(async()=>{
    const frames=[]
    let last=await new Promise(requestAnimationFrame)
    for(let i=0;i<32;i++){
      const now=await new Promise(requestAnimationFrame)
      frames.push(now-last)
      last=now
    }
    return frames
  })()`)
  system.raf = distribution(intervals)
  system.estimatedHz = round(1000 / system.raf.p50)
  return system
}

// Usar o ponto médio da chamada com menor tempo de ida e volta.
// Recalibrar fora de cada janela, sem assumir relógios de parede sincronizados.
async function syncClock(js) {
  let best
  for (let i = 0; i < 9; i++) {
    const start = clock()
    const remote = await js('performance.now()')
    const end = clock(), rtt = round(end - start)
    if (!best || rtt < best.rtt) best = { rtt, offset: round((start + end) / 2 - remote) }
  }
  return best
}

async function metrics(wc) {
  const { metrics } = await wc.debugger.sendCommand('Performance.getMetrics')
  return Object.fromEntries(metrics.filter(m => /^(Layout|RecalcStyle|Task|Script|V8Compile|ThreadTime)/.test(m.name))
    .map(m => [m.name, m.value]))
}
function delta(before, after) {
  return Object.fromEntries(Object.keys(after).map(k => [k, round(after[k] - before[k])]))
}

// Contar varreduras e mensagens sem preservar listas ou nomes de arquivos.
function instrument(retain = false) {
  const project = process.env.SAPO_FILES_BUILD || process.env.SAPO_FILES_BASE || join(__dirname, '..')
  const manager = require(join(project, 'dist-electron/electron/library-manager'))
  const original = manager.libraryManager
  const scans = []
  const counters = { scans: 0, entries: 0, progressIPC: 0, changesIPC: 0, releases: 0 }
  manager.libraryManager = (...args) => {
    const api = original(...args)
    const { scan, release } = api
    api.scan = async (...args) => {
      counters.scans++
      const result = await scan(...args)
      counters.entries += result.entries.length
      if (retain) scans.push(new WeakRef(result.entries))
      return result
    }
    api.release = (...args) => {
      counters.releases++
      return release(...args)
    }
    return api
  }
  function monitor(wc) {
    const send = wc.send
    wc.send = function(channel, ...args) {
      if (channel === 'chan:file-progress') counters.progressIPC++
      if (channel === 'chan:files-changed') counters.changesIPC++
      return send.call(this, channel, ...args)
    }
  }
  return { scans, counters, monitor }
}

function processes(wc) {
  const rows = app.getAppMetrics().map(({ pid, type, memory }) => {
    const role = pid === process.pid ? 'main' : pid === wc.getOSProcessId() ? 'renderer' : type
    const row = { role, rssKiB: memory.workingSetSize, pssKiB: null, descriptors: null }
    try { row.pssKiB = Number(readFileSync('/proc/' + pid + '/smaps_rollup', 'utf8').match(/^Pss:\s+(\d+)/m)[1]) } catch {}
    try { row.descriptors = readdirSync('/proc/' + pid + '/fd').length } catch {}
    return row
  })
  const total = key => rows.every(row => row[key] !== null) ? rows.reduce((s, row) => s + row[key], 0) : null
  return { rows, totalPssKiB: total('pssKiB'), descriptors: total('descriptors') }
}

module.exports = { round, clock, version, save, distribution, environment, syncClock, metrics, delta, instrument, processes, wait }
