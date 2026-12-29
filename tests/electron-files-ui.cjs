// node tests/files-run.cjs ui. SAPO_FILES_BASE aponta só para os builds privados de E.
// Mouse e teclado no Chromium. O bloqueio de cópia é uma pausa controlada no motor real.
const { app } = require('electron')
const assert = require('node:assert/strict')
const { join } = require('node:path')
const { mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, rmdirSync } = require('node:fs')
const { execFileSync } = require('node:child_process')
const { setTimeout: wait } = require('node:timers/promises')
const old = !!process.env.SAPO_FILES_BASE
const project = process.env.SAPO_FILES_BUILD || process.env.SAPO_FILES_BASE || join(__dirname, '..')
const { FileOperations } = require(join(project, 'dist-electron/electron/file-operations'))
const run = FileOperations.prototype.run
let pause, defer
FileOperations.prototype.run = function (...args) {
  this.adapters.fault = (...details) => pause?.(...details)
  if (defer) return defer(args[0]).then(() => run.apply(this, args))
  return run.apply(this, args)
}
const sizes = [[690, 650], [1250, 800], [1920, 1080]]
const target = 'Destino com nome longo ' + 'á'.repeat(56)
const file = 'cópia de ' + 'z'.repeat(110) + '.txt'

require('./files-fixture.cjs')(async ({ root, profile, js, wc, gif, click, until, resize, shot, key }) => {
  const rail = '.rail-tool[aria-label="/b/ folder"]'
  const item = (path, panel = 'left') => '[data-panel="' + panel + '"] [data-path="' + path + '"]'
  const query = selector => '$(' + JSON.stringify(selector) + ')'
  const shown = selector => until(query(selector))
  const gone = selector => until('!' + query(selector))
  const point = async selector => {
    await shown(selector)
    return js('((b)=>({x:Math.floor(b.left+b.width/2),y:Math.floor(b.top+b.height/2)}))('
      + query(selector) + '.getBoundingClientRect())')
  }
  const mouse = async (type, pos, modifiers = 0) => {
    await wc.debugger.sendCommand('Input.dispatchMouseEvent', {
      type, ...pos, modifiers, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1,
      clickCount: type === 'mouseMoved' ? 0 : 1,
    })
  }
  async function select(selector, modifiers = 0) {
    const pos = await point(selector)
    await mouse('mousePressed', pos, modifiers)
    await mouse('mouseReleased', pos, modifiers)
    await wait(40)
  }
  const ctrl = down => wc.sendInputEvent({
    type: down ? 'keyDown' : 'keyUp', keyCode: 'Control', modifiers: down ? ['control'] : [],
  })
  async function drag(source, dest) {
    const end = await point(dest)
    await mouse('mousePressed', await point(source))
    await mouse('mouseMoved', end)
    await shown('.fm-drag')
    return end
  }
  const finish = () => gone('.fm-progress progress')
  async function capture(name, all = true) {
    for (const [width, height] of all ? sizes : sizes.slice(1)) {
      await resize(width, height)
      await shot('ui-' + name + '-' + width)
      if (!old) assert.deepEqual(await js(`all('.library,.fm-bar,.fm-progress progress,.fm-panel,.fm-progress > button')
        .filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+1).map(el=>el.className)`), [], name + ' ' + width)
    }
    await resize(1250, 800)
  }
  const ctrlKey = code => key(code, ['control'])
  await resize(1250, 800)
  for (const dir of [target, 'Removida', 'Dados', 'Pasta']) mkdirSync(join(root, dir))
  for (const path of ['a.gif', 'b.gif', 'c.gif', 'Pasta/outro.gif']) writeFileSync(join(root, path), gif)
  writeFileSync(join(root, file), Buffer.alloc(1024 * 1024, 22))
  writeFileSync(join(root, 'Dados', 'pequeno'), Buffer.alloc(12))
  writeFileSync(join(root, 'Dados', 'médio'), Buffer.alloc(1024))
  writeFileSync(join(root, 'Dados', 'grande'), Buffer.alloc(1024 ** 2))
  for (const [ext, codec] of [['mp4', 'libx264'], ['webm', 'libvpx']]) {
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=120x90:rate=6:duration=1', '-c:v', codec, join(root, 'video.' + ext)])
  }
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=900x560', '-frames:v', '1', join(root, 'grande.png')])

  await click(rail)
  await select(item('Pasta'))
  for (const path of ['a.gif', 'b.gif', 'c.gif']) await select(item(path), 2)
  await until("$('.library footer').innerText.includes('4 selecionados')")
  assert.match(await js("$('.library header').innerText"), /Anexar \(3\)/)
  console.log('Seleção mista', await js("$('.library header').innerText"))
  if (!old) {
    assert.match(await js("$('.library header').innerText"), /1 pasta/)
    assert.equal(await js("all('.fm-thumb video').length"), 0)
    assert.equal(await js("all('.fm-thumb [aria-label=Vídeo]').length"), 2)
  }
  await capture('selecao')
  const dest = await drag(item('a.gif'), item(target))
  assert.match(await js("$('.fm-drag').innerText"), /Mover \(4\)/)
  await key('Escape')
  await mouse('mouseReleased', dest)
  await gone('.fm-drag')
  if (!old) {
    assert(await js("document.activeElement===$('.fm-scroll')"))
    assert.equal(await js("all('.fm-scroll [aria-selected=true]').length"), 4)
    assert.deepEqual(readdirSync(join(root, target)), [])
  }

  const center = async () => js(`(()=>{
    const b=$('.viewer-stage').getBoundingClientRect()
    const n=$('.viewer-stage img,.viewer-stage video')
    const r=n.getBoundingClientRect()
    return {x:Math.round(r.left+r.width/2-b.left-b.width/2),y:Math.round(r.top+r.height/2-b.top-b.height/2),w:r.width,h:r.height}
  })()`)
  for (const path of ['a.gif', 'video.mp4', 'video.webm', 'grande.png']) {
    await select(item(path))
    await key('Space')
    await until("$('.viewer-stage img')?.naturalWidth || $('.viewer-stage video')?.videoWidth")
    const initial = await center()
    if (!old) {
      assert.ok(Math.abs(initial.x) <= 1 && Math.abs(initial.y) <= 1)
      if (path === 'a.gif') assert.equal(initial.w, 1)
      if (path.startsWith('video')) assert.ok(await js("$('.viewer-stage video').paused"))
    }
    if (path === 'grande.png') {
      for (let i = 0; i < 2; i++) await click('.media-viewer [aria-label="Aumentar zoom"]')
      if (!old) {
        assert.equal((await center()).w, 900 * 1.25 * 1.25)
        const edges = await js(`(()=>{
          const e=$('.viewer-stage'), b=e.getBoundingClientRect(), img=e.querySelector('img')
          const start=img.getBoundingClientRect()
          e.scrollTo(e.scrollWidth,e.scrollHeight)
          const end=img.getBoundingClientRect()
          return [start.left>=b.left,start.top>=b.top,end.bottom<=b.bottom+1,end.right<=b.right+1,e.scrollTop>0,e.scrollLeft>0]
        })()`)
        assert(edges.every(Boolean), JSON.stringify(edges))
      }
      await shot('ui-zoom-maior')
    } else {
      if (path === 'a.gif') {
        await click('.media-viewer [aria-label="Aumentar zoom"]')
        const zoom = await center()
        console.log('GIF centro e zoom', initial, zoom)
        if (!old) assert.ok(Math.abs(zoom.x) <= 1 && Math.abs(zoom.y) <= 1 && zoom.w === 1.25)
        await capture('zoom')
      }
      await select('.media-viewer [aria-label="Tela cheia"]')
      await until('document.fullscreenElement')
      await wait(100)
      const full = await center()
      if (!old) assert.ok(Math.abs(full.x) <= 1 && Math.abs(full.y) <= 1)
      await select('.media-viewer [aria-label="Tela cheia"]')
      await until('!document.fullscreenElement')
    }
    await key('Escape')
    await gone('.media-viewer')
    if (!old) assert(await js("document.activeElement===$('.fm-scroll')"))
    assert.equal(await js(query(item(path)) + '.ariaSelected'), 'true')
  }

  await select(item('Dados'))
  await key('Enter')
  await shown(item('Dados/pequeno'))
  await click('.library [aria-label="Detalhes"]')
  const group = by => js(`(()=>{const a=$('select[aria-label=Agrupar]');a.value='${by}';a.dispatchEvent(new Event('change',{bubbles:true}))})()`)
  await group('size')
  await shown('.fm-line h2')
  console.log('Grupos', await js("all('.fm-line h2').map(e=>e.innerText)"))
  if (!old) assert.deepEqual(await js("all('.fm-detail').map(e=>e.dataset.path)"), ['Dados/pequeno', 'Dados/médio', 'Dados/grande'])
  await capture('grupos')
  await group('')
  await click('.library [aria-label="Miniaturas"]')
  await js("$('.fm-scroll').focus()")
  await key('Up', ['alt'])
  await shown(item('Removida'))
  const removed = await drag(item('a.gif'), item('Removida'))
  rmdirSync(join(root, 'Removida'))
  await mouse('mouseReleased', removed)
  await until("!$('.fm-progress progress') && $('.fm-progress')?.innerText.includes('falha')")
  const failure = await js("$('.fm-progress').innerText")
  console.log('Falha', failure)
  if (!old) {
    assert.match(failure, /Mover/)
    assert.match(failure, /a\.gif/)
    assert.ok(!failure.includes('· —'))
  }
  await shot('ui-falha')
  await gone(item('Removida'))
  if (!old) {
    await click('.fm-progress button[aria-expanded=false]')
    await shown('.fm-progress button[aria-expanded=true]')
    await js("all('.fm-progress button').find(b=>b.innerText==='Repetir falhas').click()")
    await shown('.fm-progress button[aria-expanded=false]')
    await finish()
    assert.match(await js("$('.fm-progress').innerText"), /Mover.*a\.gif.*Removida/)
    assert.deepEqual(readFileSync(join(root, 'a.gif')), gif)
  }
  await js("$('.fm-scroll').focus()")
  await key('F3')
  if (!old) assert(await js("document.activeElement===$('[data-panel=left] .fm-scroll')"))
  await select(item('Pasta', 'right'))
  await key('Enter')
  await select(item('Pasta/outro.gif', 'right'))
  await select(item('a.gif'))
  if (!old) {
    assert.equal(await js("all('.fm-panel.active [aria-selected=true]').length"), 1)
    assert.equal(await js("all('.fm-panel:not(.active) [aria-selected=true]').length"), 1)
    await key('F2')
    assert.equal(await js("$('.fm-modal input').value"), 'a.gif')
    await key('Escape')
    assert(await js("document.activeElement===$('.fm-panel.active .fm-scroll')"))
    await key('Delete')
    assert.match(await js("$('.fm-modal').innerText"), /a\.gif/)
    assert.doesNotMatch(await js("$('.fm-modal').innerText"), /outro\.gif/)
    await key('Escape')
    await ctrlKey('X')
    assert.deepEqual(await js("all('.fm-cut').map(e=>e.dataset.path)"), ['a.gif'])
    await ctrlKey('C')
    await gone('.fm-cut')
    assert.match(await js("$('.library header').innerText"), /Anexar \(1\)/)
  }
  const right = '[data-panel=right] .fm-scroll'
  for (const [index, copy] of [true, false, true].entries()) {
    const to = await drag(item('a.gif'), right)
    ctrl(true)
    await until("$('.fm-drag')?.innerText.includes('Copiar')")
    if (!index) {
      console.log('Arraste', await js("$('.fm-drag').innerText"))
      if (!old) {
        assert.match(await js("$('.fm-drag').innerText"), /a\.gif/)
        assert.match(await js("$('.fm-progress').innerText"), /anterior/i)
      }
      await shot('ui-paineis')
    }
    if (!copy) { ctrl(false); await until("$('.fm-drag')?.innerText.includes('Mover')") }
    if (index === 2) { ctrl(false); ctrl(true) }
    let release, chosen
    if (!old) {
      // Reter a operação antes da leitura para soltar/inverter Ctrl depois do botão.
      const held = new Promise(resolve => { release = resolve })
      defer = async op => { chosen = op; await held }
    }
    await mouse('mouseReleased', to, copy ? 2 : 0)
    ctrl(!copy)
    if (!old) {
      for (let n = 0; n < 50 && !chosen; n++) await wait(20)
      defer = undefined
      release()
      assert.equal(chosen?.kind, copy ? 'copy' : 'move')
      assert.deepEqual(chosen.paths, ['a.gif'])
      assert.equal(chosen.destination, 'Pasta')
    }
    await shown(item('Pasta/a.gif', 'right'))
    ctrl(false)
    await finish()
    assert.equal(existsSync(join(root, 'a.gif')), copy)
    assert.deepEqual(readFileSync(join(root, 'Pasta/a.gif')), gif)
    await ctrlKey('Z')
    await gone(item('Pasta/a.gif', 'right'))
    await shown(item('a.gif'))
  }
  await key('F3')
  await gone('[data-panel=right]')
  if (!old) assert(await js("document.activeElement===$('.fm-scroll')"))
  await click('.tabs .tab:first-child button')
  await click(rail)
  await shown(item('a.gif'))
  if (!old) assert(await js("document.activeElement===$('.fm-scroll')"))
  const native = join(root, '..', 'origem.txt')
  writeFileSync(native, 'externo')
  for (const dragOperationsMask of [16, 1]) {
    const data = { items: [], files: [native], dragOperationsMask }
    for (const type of ['dragEnter', 'dragOver', 'drop'])
      await wc.debugger.sendCommand('Input.dispatchDragEvent', { type, ...await point(item('Pasta')), data })
    await wait(400)
    assert.equal(readFileSync(native, 'utf8'), 'externo')
    const copied = existsSync(join(root, 'Pasta/origem.txt'))
    console.log('Máscara de arraste', dragOperationsMask, copied)
    if (!old) assert.equal(copied, dragOperationsMask === 1)
    if (copied) break
  }

  let resume
  const blocked = new Promise(resolve => { resume = resolve })
  let stopped = false
  pause = async (stage, path) => {
    if (stage === 'beforeRead' && path.endsWith(file)) {
      await wait(110)
    }
    if (stage === 'chunk' && !stopped && existsSync(join(root, target, 'a.gif'))) {
      stopped = true
      await wait(110)
      return
    }
    if (stage === 'chunk' && stopped) await blocked
  }
  await select(item('a.gif'))
  await select(item(file), 2)
  const to = await drag(item('a.gif'), item(target))
  await mouse('mouseReleased', to, 2)
  await until("$('.fm-progress progress') && $('.fm-progress').innerText.includes('1/2')")
  if (!old) {
    assert.match(await js("$('.fm-progress').innerText"), /total indeterminado/)
    assert.deepEqual(await js("all('.fm-transfer-data span').map(n=>n.title)"), [file, '/' + target])
  }
  await capture('transferencia')
  await click('.fm-progress button')
  resume()
  await finish()
  pause = undefined
  assert.equal(readFileSync(join(root, target, 'a.gif')).length, gif.length)
  assert.deepEqual(readdirSync(join(root, target)), ['a.gif'])
  assert.equal(readFileSync(join(root, file)).length, 1024 ** 2)
  if (!old) assert.match(await js("$('.fm-progress').innerText"), /parcial/)
  await shot('ui-parcial')
  console.log('Transferência parcial confirmada pelo disco')
  if (!old) {
    let allow, n = 0
    const reading = new Promise(resolve => { allow = resolve })
    pause = async stage => {
      if (stage === 'beforeRead') await wait(110)
      if (stage === 'chunk' && ++n === 2) await reading
    }
    await select(item(file))
    const destination = await drag(item(file), item(target))
    ctrl(true)
    await until("$('.fm-drag').innerText.includes('Copiar')")
    await mouse('mouseReleased', destination, 2)
    ctrl(false)
    await until("$('.fm-progress')?.innerText.includes('de 1 MiB')")
    assert.deepEqual(await js("all('.fm-progress progress').map(b=>[b.value,b.max])"), [[256 * 1024, 1024 ** 2]])
    allow()
    await finish()
    pause = undefined
    assert.deepEqual(readFileSync(join(root, target, file)), readFileSync(join(root, file)))

    await js("$('.fm-scroll').focus()")
    await key('F3')
    const secondary = item('Pasta/outro.gif', 'right')
    await select(secondary)
    for (const keyCode of ['C', 'X']) {
      await select(item('b.gif'))
      await ctrlKey(keyCode)
      await select(secondary)
      await ctrlKey('V')
      await shown(item('Pasta/b.gif', 'right'))
      await finish()
      assert.equal(existsSync(join(root, 'b.gif')), keyCode === 'C')
      assert.deepEqual(readFileSync(join(root, 'Pasta/b.gif')), gif)
      assert.deepEqual(readdirSync(join(root, 'Pasta')).sort(), ['b.gif', 'origem.txt', 'outro.gif'])
      await ctrlKey('Z')
      await gone(item('Pasta/b.gif', 'right'))
      await shown(item('b.gif'))
    }
    await select(item('b.gif'))
    await select(secondary)
    assert.equal(await js("all('.fm-panel [aria-selected=true]').length"), 2)
    await click('[aria-label="Anexar ao rascunho"]')
    const draft = "stored('drafts')?.['b:100']?.files"
    await until(draft + '?.length===1')
    const [attached] = await js(draft)
    assert.equal(attached.original, 'outro.gif')
    assert.deepEqual(readFileSync(join(profile, 'anexos', attached.id + '.bin')), gif)
    console.log('Bytes com total, foco, recorte, cópia e anexo no painel ativo')

    // Iniciar o gesto no painel inativo deve usar as versões dos arquivos nele selecionados.
    await click(rail)
    await shown(item('b.gif'))
    await select(secondary)
    assert.equal(await js("$('.fm-panel.active').dataset.panel"), 'right')
    assert.equal(await js(query(item('b.gif')) + '.ariaSelected'), 'true')
    const drop = await drag(item('b.gif'), '.library-destination')
    assert.equal(await js("$('.fm-panel.active').dataset.panel"), 'left')
    assert.match(await js("$('.fm-drag').innerText"), /Anexar \(1\)/)
    await mouse('mouseReleased', drop)
    await until(draft + "?.length===2 || $('.fm-progress')?.innerText.includes('mudou')")
    const current = await js(draft)
    assert.deepEqual(current.map(file => file.original), ['outro.gif', 'b.gif'])
    assert.deepEqual(readFileSync(join(profile, 'anexos', current[1].id + '.bin')), gif)

    // Sentido inverso, com um item incompatível e seleção diferente no painel ativo.
    writeFileSync(join(root, 'Pasta/segundo.gif'), gif)
    await click(rail)
    await shown(item('c.gif'))
    const second = item('Pasta/segundo.gif', 'right')
    await select(second)
    await select(item('Pasta/origem.txt', 'right'), 2)
    await select(item('c.gif'))
    assert.equal(await js("$('.fm-panel.active').dataset.panel"), 'left')
    const other = await drag(second, '.library-destination')
    assert.equal(await js("$('.fm-panel.active').dataset.panel"), 'right')
    assert.match(await js("$('.library header').innerText"), /1 formato incompatível/)
    const currentTarget = await point('.library-destination')
    console.log('Destino do rascunho', other, currentTarget, await js("$('.fm-drag').innerText"))
    assert.deepEqual(currentTarget, other, 'A dica de exclusão deve manter o destino sob o ponteiro')
    assert.match(await js("$('.fm-drag').innerText"), /Anexar \(1\)/)
    await mouse('mouseReleased', other)
    await until(draft + "?.length===3 || $('.fm-progress')?.innerText.includes('mudou')")
    const final = await js(draft)
    assert.deepEqual(final.map(file => file.original), ['outro.gif', 'b.gif', 'segundo.gif'])
    assert.deepEqual(readFileSync(join(profile, 'anexos', final[2].id + '.bin')), gif)
    console.log('Arraste direto de cada painel inativo ao rascunho')
    await click(rail)
    await shown(item('a.gif'))
    await select(item('a.gif'))
    await select(item('c.gif'), 2)
    await until("$('.library header').innerText.includes('Limite restante de anexos 1')")
    await click('[aria-label="Anexar ao rascunho"]')
    await until("$('.fm-progress')?.innerText.includes('Reduza a seleção')")
    assert.deepEqual(await js(draft), final)
    console.log('Limite da board aplicado sem anexação parcial')
  }
}, { 'library-pins': [] }).catch(error => { console.error(error); app.exit(1) })
