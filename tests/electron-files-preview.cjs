// node tests/files-run.cjs preview. Todos os gestos atingem o webContents da fixture.
const { app } = require('electron')
const assert = require('node:assert/strict')
const { mkdirSync, writeFileSync, readFileSync, readdirSync } = require('node:fs')
const { join } = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')

require('./files-fixture.cjs')(async ({ root, id, profile, js, win, wc, gif, click, until, resize, shot, key }) => {
  const rail = '.rail-tool[aria-label="/b/ folder"]'
  const item = path => '.fm-scroll [data-path="' + path + '"]'
  const find = selector => '$(' + JSON.stringify(selector) + ')'
  const shown = selector => until(find(selector))
  const point = async selector => js('((b)=>({x:Math.floor(b.left+b.width/2),y:Math.floor(b.top+b.height/2)}))('
    + find(selector) + '.getBoundingClientRect())')
  async function mouse(type, selector, modifiers = 0, button = 'left') {
    await wc.debugger.sendCommand('Input.dispatchMouseEvent', {
      type, ...await point(selector), modifiers, button,
      buttons: type === 'mouseReleased' ? 0 : button === 'left' ? 1 : 2, clickCount: type === 'mouseMoved' ? 0 : 1,
    })
    await wait(50)
  }
  async function select(selector, modifiers = 0, button = 'left') {
    await mouse('mousePressed', selector, modifiers, button)
    await mouse('mouseReleased', selector, modifiers, button)
  }
  async function action(selector, name) {
    await select(selector, 0, 'right')
    await shown('.fm-context')
    await js("all('.fm-context button').find(b=>b.innerText.startsWith(" + JSON.stringify(name) + ")).click()")
  }
  const draft = name => "stored('drafts')?.[" + JSON.stringify(name) + "]?.files"
  const originals = () => readdirSync(root).sort()
  await resize(1250, 800)
  mkdirSync(join(root, 'Pasta'))
  writeFileSync(join(root, 'a.gif'), gif)
  writeFileSync(join(root, 'b.gif'), gif)
  writeFileSync(join(root, 'sem.txt'), 'Controle')
  await click(rail)
  await shown(item('a.gif'))
  await until("$('.fm-thumb canvas')?.width===1")
  await select(item('a.gif'))
  await key('Space')
  await select('.media-viewer [aria-label="Tela cheia"]')
  await until("document.fullscreenElement && $('.media-viewer.fm-expanded')")
  await shot('previa-tela-cheia')
  await select('.media-viewer [aria-label="Tela cheia"]')
  await until('!document.fullscreenElement')
  await key('Escape')
  console.log('Miniatura local pausada e tela cheia no Electron')

  await action(item('a.gif'), 'Verificar duplicados')
  await until("all('.fm-preview input[type=checkbox]').length===2")
  await click('.fm-preview label:nth-of-type(2) input')
  await shot('previa-duplicados')
  await key('Escape')
  assert.deepEqual(originals(), ['Pasta', 'a.gif', 'b.gif', 'sem.txt'])
  writeFileSync(join(root, 'externo.txt'), 'Controle')
  await shown(item('externo.txt'))
  await select(item('b.gif'))
  await action(item('b.gif'), 'Etiquetas')
  await shown('.fm-modal input')
  await wc.insertText('A, B')
  await click('.fm-modal button[type=submit]')
  await until("stored('library-tags')[" + JSON.stringify(id + ':b.gif') + "]?.length===2")
  await js(`(()=>{
    window.realSet = Storage.prototype.setItem
    Storage.prototype.setItem = function(k,v) {
      if(k.startsWith('chan.v2.library-')) throw new DOMException('Cheio', 'QuotaExceededError')
      return realSet.call(this,k,v)
    }
  })()`)
  await select(item('b.gif'))
  await key('F2')
  await wc.insertText('novo')
  await click('.fm-modal button[type=submit]')
  await shown(item('novo.gif'))
  assert.deepEqual(readFileSync(join(root, 'novo.gif')), gif)
  await until("$('.library [role=alert]')?.innerText.includes('Metadados pendentes')")
  await shot('previa-metadados-pendentes')
  await click('.tabs .tab:first-child button')
  await shown('.fm-pending button')
  win.close()
  await wait(250)
  assert(!win.isDestroyed())
  await js('void (Storage.prototype.setItem=window.realSet)')
  await click('.fm-pending button')
  await until("!$('.fm-pending')")
  await click(rail)
  await shown(item('novo.gif'))
  const tags = name => "stored('library-tags')[" + JSON.stringify(id + ':' + name) + "]"
  await until(tags('novo.gif') + '?.length===2')
  assert.equal(await js(tags('b.gif')), undefined)
  console.log('Duplicatas, mudança externa, falha de persistência após renomear e nova tentativa')

  // A origem recortada mudou durante a navegação. Não transferir a nova versão.
  await select(item('externo.txt'))
  await key('X', ['control'])
  writeFileSync(join(root, 'externo.txt'), 'Alterado por outro processo')
  await select(item('Pasta'))
  await key('Enter')
  await until("$('.fm-panel').dataset.drop==='Pasta' && !$('.library footer').innerText.includes('Carregando')")
  await key('V', ['control'])
  await until("$('.fm-progress')?.innerText.includes('falha')")
  assert.equal(readFileSync(join(root, 'externo.txt'), 'utf8'), 'Alterado por outro processo')
  assert.deepEqual(readdirSync(join(root, 'Pasta')), [])
  await key('Up', ['alt'])
  await shown(item('a.gif'))
  await key('Escape')
  await click('.fm-progress [aria-label="Dispensar aviso"]')
  console.log('Recorte obsoleto recusado, preservado o arquivo externo')

  // Gesto Chromium com uma origem nativa temporária. Não envolve outro processo Wayland.
  const external = join(root, '..', 'externo.gif')
  writeFileSync(external, gif)
  const data = { items: [], files: [external], dragOperationsMask: 1 }
  for (const type of ['dragEnter', 'dragOver', 'drop']) {
    await wc.debugger.sendCommand('Input.dispatchDragEvent', { type, ...await point(item('Pasta')), data })
  }
  await until("$('.fm-progress')?.innerText.includes('1 alteração')")
  assert.deepEqual(readFileSync(join(root, 'Pasta', 'externo.gif')), gif)
  assert.deepEqual(readFileSync(external), gif)
  await click('.fm-progress [aria-label="Dispensar aviso"]')
  console.log('Importação pelo preload com arquivo externo em gesto Chromium')

  const attach = '[aria-label="Anexar ao rascunho"]'
  await select(item('a.gif'))
  writeFileSync(join(root, 'a.gif'), Buffer.concat([gif, Buffer.from([0])]))
  await wait(400)
  await click(attach)
  await until("$('.fm-progress')?.innerText.includes('mudou') || " + draft('b:100') + '?.length')
  assert.ok(!await js(draft('b:100') + '?.length'), 'Não anexar homônimo que substituiu a seleção')
  await click('.fm-progress [aria-label="Dispensar aviso"]')
  writeFileSync(join(root, 'a.gif'), gif)
  await wait(400)
  await resize(690, 650)
  await select(item('Pasta'))
  await select(item('a.gif'), 2)
  await select(item('sem.txt'), 2)
  await until(find(attach) + ".innerText.includes('(1)')")
  assert.equal(await js("$('.library-destination').innerText"), 'Rascunho /b/ #100')
  assert.ok(await js("$('.library-destination').scrollWidth<=$('.library-destination').clientWidth"))
  await mouse('mousePressed', item('a.gif'))
  await mouse('mouseMoved', '.library-destination')
  await until("$('.fm-drag')?.innerText.includes('Anexar')")
  assert.equal(await js("$('.fm-drag').innerText"), 'Anexar (1)')
  await shot('previa-arraste-rascunho')
  await mouse('mouseReleased', '.library-destination')
  await until(draft('b:100') + '?.length===1')
  const first = await js(draft('b:100'))
  assert.equal(first[0].original, 'a.gif')
  assert.deepEqual(readFileSync(join(profile, 'anexos', first[0].id + '.bin')), gif)
  assert.equal(await js(draft('b:')), undefined)

  await click(rail)
  await shown(item('novo.gif'))
  await select(item('novo.gif'))
  await click('.tab-close[aria-label="Fechar aba /b/ #100"]')
  await click(attach)
  await shown('.draft-choice')
  assert.deepEqual(await js(draft('b:100')), first)
  await shot('previa-escolher-destino')
  await click('.draft-choice .secondary')
  await click(attach)
  await until(draft('b:') + '?.length===1')
  assert.deepEqual(await js(draft('b:100')), first)
  assert.equal((await js(draft('b:')))[0].original, 'novo.gif')
  console.log('Arraste ao rascunho, seleção mista, fechamento do destino e escolha explícita')
}, { 'animate-gif': false }).catch(error => { console.error(error); app.exit(1) })
