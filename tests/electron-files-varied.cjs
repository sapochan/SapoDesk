// Conjunto de mídia local. Criado com síntese RGB determinística e ffmpeg, sem bibliotecas externas.
const { app } = require('electron')
const { join, extname, relative } = require('node:path')
const { writeFileSync, readFileSync, mkdirSync, statfsSync } = require('node:fs')
const fs = require('node:fs/promises')
const { execFileSync } = require('node:child_process')
const assert = require('node:assert/strict')
const { instrument, environment, round, distribution, save, wait, delta, metrics } = require('./files-metrics.cjs')
const { counters, monitor } = instrument()
const seed = 42051
const passes = 3

// Horizonte com morros, céu, névoa, reflexos e grão determinísticos, em três resoluções JPEG.
function landscape(w, h, q) {
  const pixels = Buffer.alloc(w * h * 3)
  let state = seed
  const noise = () => ((state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 2 ** 32 - .5)
  for (let i = 0; i < w * h; i++) {
    const x = (i % w) / w, y = Math.floor(i / w) / h
    const water = y > .62
    const v = water ? 1.24 - y + .02 * noise() : y
    const sun = Math.exp(-20 * Math.hypot(x - .74, v - .34))
    const hills = v > .44 + .08 * Math.sin(x * 9) + .024 * Math.sin(x * 23) + .008 * Math.sin(x * 147)
    const trees = v > .53 + .075 * Math.sin(x * 6 - 2.8) + .02 * noise()
    const grain = noise() * (trees ? 48 : water ? 38 : 15) + 270 * sun + (water ? Math.sin(y * 560) * 7 - 14 : 0)
    const rgb = trees ? [32, 60, 51] : hills ? [75, 100, 111] : [55 + 380 * v, 125 + 160 * v, 190 - 30 * v]
    for (let c = 0; c < 3; c++) pixels[3*i+c] = Math.min(255, Math.max(0, rgb[c] + grain))
  }
  return ffmpeg(['-f','rawvideo','-pix_fmt','rgb24','-s',w + 'x' + h,'-i','pipe:0','-frames:v','1',
    '-q:v', String(q), '-c:v','mjpeg','-f','image2pipe','pipe:1'], pixels)
}
function ffmpeg(args, input) {
  return execFileSync('ffmpeg', ['-v','error','-filter_threads','1', ...args], { input, maxBuffer: 24 * 1024 ** 2 })
}

function generate(root, profile) {
  const { bsize, bavail } = statfsSync(root)
  assert(bsize * bavail > 768 * 1024 ** 2, 'Espaço temporário insuficiente')
  function sample(size, rate, duration, ...args) {
    return ffmpeg(['-f','lavfi','-i','testsrc2=size=' + size + ':rate=' + rate + ':duration=' + duration, ...args])
  }
  sample('960x540', 24, 5, '-c:v','libx264','-threads','1','-preset','ultrafast','-movflags','+faststart',join(profile,'teste.mp4'))
  sample('480x270', 15, 3, '-c:v','libvpx','-threads','1','-deadline','realtime',join(profile,'teste.webm'))
  const sources = [
    ['jpg', landscape(1600, 960, 3)], ['gif', sample('240x160', 8, 1, '-f','gif','pipe:1')],
    ['mp4', readFileSync(join(profile,'teste.mp4'))], ['webm', readFileSync(join(profile,'teste.webm'))],
    ['jpg', landscape(200, 120, 8)], ['jpg', landscape(640, 384, 6)],
    ['gif', sample('96x64', 4, 1, '-f','gif','pipe:1')], ['png', sample('320x240', 1, 1, '-c:v','png','-f','image2pipe','pipe:1')],
  ]
  const composition = sources.map(([type, data]) => ({ type, bytes: data.length, count: 0 }))
  const sizes = new Map()
  let bytes = 0
  for (let n = 1; n <= passes; n++) {
    const dir = 'Lote' + n
    mkdirSync(join(root, dir, 'Coleção'), { recursive: true })
    for (let i = 0; i < 300; i++) {
      const k = i % 50 < 4 ? i % 50 : 4 + i % 4
      const [type, data] = sources[k]
      const name = join(dir, i >= 240 ? 'Coleção' : '', 'foto' + i + '.' + type)
      sizes.set(name, data.length)
      writeFileSync(join(root, name), data)
      if (n === 1) { bytes += data.length; composition[k].count++ }
    }
  }
  return { sizes, perPass: { bytes, composition, seed, top: 240, nested: 60 } }
}

// Contar bytes efetivamente lidos de cada vídeo. Não mudar modo de leitura ou backpressure.
// O endpoint de produção usa fs.promises.open seguido de FileHandle.createReadStream.
function watchReads(root, sizes) {
  const logs = []
  const open = fs.open
  let stage
  fs.open = async (...args) => {
    const handle = await open(...args)
    if (typeof args[0] !== 'string') return handle
    const path = relative(root, args[0])
    if (!sizes.has(path) || !['.mp4', '.webm'].includes(extname(path))) return handle
    const create = handle.createReadStream
    handle.createReadStream = function(...args) {
      const stream = create.apply(this, args)
      const log = { stage, path, size: sizes.get(path), start: args[0]?.start ?? 0, bytes: 0 }
      logs.push(log)
      stream.once('close', () => { log.bytes = stream.bytesRead; log.closed = true })
      return stream
    }
    return handle
  }
  return { logs, phase: value => { stage = value } }
}

require('./files-fixture.cjs')(async ctx => {
  const { root, profile, js, wc, output, resize, shot } = ctx
  await resize(1250, 800)
  monitor(wc)
  const { sizes, perPass } = generate(root, profile)
  const { phase, logs } = watchReads(root, sizes)
  const report = {
    system: await environment(ctx), perPass, samples: [], logs,
    cache: 'Frio = primeira visita ao lote com URLs inéditas. Quente = reabertura do mesmo lote no mesmo processo. Arquivos recém-gerados, cache do SO preservado.',
    timings: 'Em ms, ação no renderer até condição observada e mais um rAF. first = abrir biblioteca até controle da pasta. navigate = entrar no lote até primeiro item. cancel = fechar busca solicitada e ter novamente a pasta disponível.',
    video: 'Contabilidade no fechamento de FileHandle.createReadStream. Cada leitura é atribuída à fase em que iniciou. Contagem de streams completos por requisição, não soma de intervalos desconexos.',
  }
  const run = (action, done) => js(`(async()=>{
    const start=performance.now()
    ${action}
    do {
      await new Promise(requestAnimationFrame)
      if(performance.now()-start>12000) throw Error('Timeout: '+${JSON.stringify(done)})
    } while(!(${done}))
    await new Promise(requestAnimationFrame)
    return Math.round((performance.now()-start)*10)/10
  })()`)
  const click = selector => `$('${selector}').click();`
  const item = path => `$('[data-path="${path}"]')`
  const dbl = path => `${item(path)}.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));`
  const sort = key => `{const el=$('[aria-label="Ordenação dos arquivos"]')
    if(el.tagName==='SELECT'){el.value='${key}';el.dispatchEvent(new Event('change',{bubbles:true}))}
    else {el.click();await new Promise(requestAnimationFrame);$('.fm-sort-menu [data-sort="${key}"]').click()}}`
  const ready = "!$('.library footer').innerText.includes('Carregando') && $('.fm-tile')"
  const search = click('[aria-label="Pesquisar em subpastas"]')
  const cancel = click('[aria-label="Cancelar busca"]')
  const step = 'await new Promise(requestAnimationFrame);'
  await js(`(()=>{window.longTasks=[];new PerformanceObserver(list=>list.getEntries().forEach(e=>longTasks.push([e.startTime,e.duration]))).observe({type:'longtask'})})()`)
  const noGridVideo = report.system.version !== 'E'
  if (noGridVideo) await js(`(()=>{
    window.gridPlays=0
    document.addEventListener('play', e => {
      if (e.target.matches?.('.fm-thumb video')) window.gridPlays++
    }, true)
  })()`)
  for (let n = 1; n <= passes; n++) {
    const dir = 'Lote' + n
    for (const cache of ['frio','quente']) {
      const stage = dir + '-' + cache
      phase(stage + '-grade')
      const rec = { n, cache }
      const start = { ...counters, ...await metrics(wc) }
      await js('void (window.longTasks.length=0)')
      rec.first = await run(click('[aria-label="/b/ folder"]'), item(dir))
      rec.navigate = await run(dbl(dir), item(dir + '/foto0.jpg') + ' && ' + ready)
      await wait(180)
      const scroll = await js(`(async()=>{
        const el=$('.fm-scroll'), deltas=[]
        let last=await new Promise(requestAnimationFrame)
        const start=last
        for(let i=1;i<=150;i++){
          el.scrollTop=i*24
          const now=await new Promise(requestAnimationFrame)
          deltas.push(now-last)
          last=now
        }
        const travel=el.scrollTop
        el.scrollTop=0
        return {deltas,travel,start,end:last}
      })()`)
      assert.equal(scroll.travel, 3600)
      const intervals = scroll.deltas.map(round)
      rec.scroll = { travel: scroll.travel, intervals, stats: distribution(intervals) }
      await wait(200)
      if (n === 1 && cache === 'frio') await shot('midias-variadas-' + report.system.version)
      rec.sort = await run(sort('size'), "stored('library-options')?.sort==='size' && " + ready)
      rec.byName = await run(sort('name'), "stored('library-options')?.sort==='name' && " + item(dir + '/foto0.jpg'))
      rec.cancel = await run(search + step + cancel, `!$('[aria-label="Buscar por nome"]') && ` + ready)
      rec.search = await run(search + step + `{
        const el=$('[aria-label="Buscar por nome"]')
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'foto299.png')
        el.dispatchEvent(new Event('input',{bubbles:true}))
      }`, item(dir + '/Coleção/foto299.png') + ' && ' + ready)
      rec.reset = await run(cancel, item(dir + '/foto0.jpg') + ' && ' + ready)
      await wait(250)
      rec.grid = delta(start, { ...counters, ...await metrics(wc) })
      rec.preview = {}
      for (const [i, ext] of ['jpg', 'gif', 'mp4', 'webm'].entries()) {
        phase(stage + '-previa-' + ext)
        const media = i < 2 ? "$('.viewer-stage img')?.naturalWidth > 0"
          : "$('.viewer-stage video')?.videoWidth > 0 && $('.viewer-stage video').paused"
        rec.preview[ext] = await run(dbl(dir + '/foto' + i + '.' + ext), media)
        await run(click('[aria-label="Fechar visualizador"]'), "!$('.viewer-stage')")
      }
      phase(stage + '-grade')
      rec.return = await run(click('.breadcrumbs button'), item(dir))
      await run(click('.tab-label'), "$('.library').hidden")
      await wait(250)
      rec.longTasks = await js('window.longTasks.slice()')
      rec.scroll.longTasks = rec.longTasks.filter(([t,d]) => t < scroll.end && t+d > scroll.start)
      const reads = logs.filter(l => l.stage === stage + '-grade')
      rec.videoGrid = { reads: reads.length, bytes: reads.reduce((sum, l) => sum + l.bytes, 0),
        fullReads: reads.filter(l => l.bytes === l.size).length, pending: reads.filter(l => !l.closed).length }
      if (noGridVideo) rec.videoGrid.playsToDate = await js('window.gridPlays')
      report.samples.push(rec)
      save(output, 'varied', report)
      console.log('Mídias', stage, rec.videoGrid, rec.scroll.stats, rec.preview)
      if (noGridVideo) {
        assert.equal(reads.length, 0, 'A grade abriu um stream de vídeo em ' + stage)
        assert.equal(rec.videoGrid.playsToDate, 0, 'A grade iniciou reprodução de vídeo em ' + stage)
      }
    }
  }
  assert(logs.some(l => l.bytes > 0), 'Instrumentação não detectou as leituras de vídeo')
  if (noGridVideo) for (const type of ['mp4', 'webm']) {
    assert(logs.some(l => l.stage.endsWith('-previa-' + type) && l.path.endsWith('.' + type) && l.bytes > 0),
      'Instrumentação não detectou a prévia explícita de ' + type)
  }
}, { 'library-pins': [] }).catch(e => { console.error(e); app.exit(1) })
