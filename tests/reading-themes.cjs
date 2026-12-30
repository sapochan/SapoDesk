// npm run build && node tests/reading-themes.cjs
const assert = require('node:assert/strict')
const { join } = require('node:path')
const { existsSync, writeFileSync } = require('node:fs')
const { setTimeout: wait } = require('node:timers/promises')

// Duas execuções do Electron no mesmo perfil descartável para verificar a gravação em disco.
if (require.main === module) {
  const profile = require('node:fs').mkdtempSync(join(require('node:os').tmpdir(), 'sapo-themes-'))
  for (const phase of ['choose','restart']) {
    const result = require('node:child_process').spawnSync(require('electron'),
      ['--headless','--ozone-platform=headless',join(__dirname,'electron-reading.cjs'),'themes',phase],
      {stdio:'inherit',env:{...process.env,SAPO_THEME_PROFILE:profile}})
    assert.equal(result.status,0)
  }
}

module.exports = async function check({ win, js, until, click, output, board, id, replies, file, originals }) {
  const wc = win.webContents
  const ids = ('sapodesk yot yotsuba cafe_natalino cloaca dogola xchan favela jungle 27chan magali vhs vhs_sem_glitch ' +
    'realchan_escuro patriota futaba tchan2 77chan 55chan dragonite tropicalchan steam_neon nigrachan confraria ' +
    'terminal2 dark dark_roach ferus gentoochan greendark photon ricechan miku').split(' ')
  const url = join(__dirname, '../dist/index.html')
  const gear = 'button[aria-label="Ajustes rápidos"]'
  const quick = '.quick-popover '
  const picker = quick + '.theme-trigger'
  const option = name => '[data-theme-id="'+name+'"]'
  const select = async name => { await click(picker); await click(option(name)) }
  const read = name => js("JSON.parse(localStorage.getItem('chan.v2."+name+"'))")
  const post = n => '#post-' + (id+n)
  const key = async keyCode => {
    wc.sendInputEvent({type:'keyDown',keyCode})
    wc.sendInputEvent({type:'keyUp',keyCode})
    await wait(90)
  }
  const shot = async name => {
    await wait(170)
    assert.deepEqual(await js(`[...document.querySelectorAll('.tabbar,.quick-popover,.theme-list,.post,.card,.toolbar,.settings')]
      .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className).slice(0,3)`),[])
    const img = await wc.capturePage()
    assert.deepEqual(Object.values(img.getSize()),win.getContentSize())
    writeFileSync(join(output,name+'.png'),img.toPNG())
  }
  replies[5].attachments = [{...file(1,'filme'),kind:'video',url:'chan-media://1500chan/pc/src/1.webm'}]
  const hidden = replies[6].attachments[0]
  await win.loadFile(url)
  const root = 'document.documentElement'
  const current = () => js(root+'.dataset.theme')
  const checks = () => js("[...document.querySelectorAll('.quick-popover input')].map(x=>x.checked)")
  if (process.argv.includes('restart')) {
    await until("$('.post') && $('.catalog-pane .card')")
    assert.equal(await current(),'miku')
    assert.ok(await js(root+".matches('[data-entire][data-compact]')"))
    assert.equal(await js("getComputedStyle($('.post')).fontSize"),'16px')
    await click(gear)
    assert.deepEqual(await checks(),[false,false,true,false,true,true,true])
    assert.equal((await read('drafts'))['pc:'+id].body, 'Não perder este rascunho')
    console.log('Preferências e rascunho após reinício OK')
    return
  }
  await until("$('.card')")
  const prefs = {tabs:[{board},{board,threadId:id}],active:'pc:'+id, interval:15,'catalog-interval':120,
    'catalog-board':board, catalog:{sort:'activity',layout:'grid',size:200}, 'catalog-side-preferences':{sort:'activity',layout:'list',size:200},
    'animate-gif':false,'youtube-covers':false, theme:'invalid','reading-size':432, compact:'bad',
    'hidden-media':['pc:'+id+':'+(id+7)+':file:'+hidden.url]}
  await js(`Object.entries(${JSON.stringify(prefs)}).forEach(([k,v])=>localStorage.setItem('chan.v2.'+k,JSON.stringify(v)))`)
  wc.reload()
  await until("$('.post') && $('.catalog-pane .card') && document.hasFocus()")
  assert.equal(await current(),'sapodesk')
  assert.equal(await js("getComputedStyle($('.post')).fontSize"),'14px')
  assert.equal(await js(root+".hasAttribute('data-compact')"),false)
  if (await js("panel.querySelector('.composer-heading button').ariaExpanded==='true'"))
    await click('.panel:not([hidden]) .composer-heading button')
  await click('.notification-bell')
  await click(gear)
  assert.ok(await js("!$('.notification-popover') && document.activeElement.matches('.theme-trigger')"))
  await shot('01-painel')
  assert.deepEqual(await checks(),[false,false,true,false,true,true,false])
  await click(picker)
  assert.deepEqual(await js("[...document.querySelectorAll('[data-theme-id]')].map(x=>x.dataset.themeId)"),ids)
  await key('Down')
  assert.equal(await current(),'yot')
  await key('Escape')
  assert.equal(await current(),'sapodesk')
  assert.ok(await js("document.activeElement.matches('.theme-trigger')"))
  await key('Escape')
  assert.ok(await js("document.activeElement.matches('.quick-settings')"))
  await click(gear)
  await click(picker)
  const geometry = () => js("JSON.stringify($('.theme-list').getBoundingClientRect())")
  const bounds = await geometry()
  const stored = await read('theme')
  assert.deepEqual(await js("performance.getEntriesByType('resource').filter(r=>/vinheta|jungle|realchan|confraria/.test(r.name))"),[])
  const sidebar = () => js(`['.catalog-pane','.catalog-pane-header','.catalog-pane-scroll','.sidebar-catalog-controls',
    '.catalog-pane .card','.catalog-pane h2','.catalog-pane .comment','.catalog-pane-footer'].map(selector=>{
      const s=getComputedStyle($(selector))
      return [s.background,s.color,s.border,s.font,s.colorScheme,s.animationName]
    })`)
  const native = await sidebar()
  const dark = await js("getComputedStyle($('.tabbar')).backgroundColor")
  await js("void (window.firstPost=$('.post'))")
  for (const name of ids) {
    await js(`$('${option(name)}').dispatchEvent(new PointerEvent('pointermove',{bubbles:true}))`)
    await until(root+".dataset.theme==='"+name+"'")
    assert.equal(await geometry(),bounds)
    assert.equal(await read('theme'),stored)
    assert.equal(await js("getComputedStyle($('.tabbar')).backgroundColor"),dark)
    assert.ok(await js("window.firstPost===$('.post')"))
    assert.deepEqual(await sidebar(),native,name)
    if (name === 'terminal2') await shot('terminal-leitura')
    if (name !== 'sapodesk') assert.ok(await js(`[panel.querySelector('.post:not(.original-post)')]
      .every(el=>getComputedStyle(el).color===getComputedStyle(el).getPropertyValue('--skin-text').replaceAll(' ', ', '))`),name)
    if (name.startsWith('vhs')) {
      const moving = name === 'vhs' && !await js("matchMedia('(prefers-reduced-motion: reduce)').matches")
      assert.equal(await js("getComputedStyle(panel).animationName!=='none'"), moving)
    }
    if (name === 'cafe_natalino') {
      const graphics = existsSync(join(__dirname,'../src/renderer/assets/themes/graphics.css'))
      assert.match(await js("getComputedStyle(panel).backgroundImage"), graphics ? /vinheta/ : /^none$/)
      await shot('02-seletor-cafe')
    }
  }
  await key('Escape')
  await click(picker)
  await key('Down')
  await key('Enter')
  assert.equal(await read('theme'),'yot')
  await shot('03-yotsuba-b')
  for (const [action, size] of [['Diminuir',12],['Aumentar',22]]) {
    for(let i=0;i<12;i++) await js(`$('.quick-popover [aria-label="${action} fonte"]').click()`)
    await until(`getComputedStyle($('.post')).fontSize==='${size}px'`)
    await click(quick+'[aria-label="Restaurar fonte de 14 px"]')
    assert.equal(await js("getComputedStyle($('.post')).fontSize"),'14px')
  }
  await click(quick+'[aria-label="Aumentar fonte"]')
  for (const selector of ['.quick-auto input','.quick-auto label:last-child input']) await click(quick+selector)
  assert.deepEqual(await Promise.all(['interval','catalog-interval'].map(read)),[0,0])
  await click(quick+'footer button')
  assert.equal(await js("$('.settings .reading-size button:nth-child(2)').textContent"),'15 px')
  assert.match(await js("$('.settings .theme-trigger').innerText"),/Yotsuba B/)
  await js(`(()=>{const el=$('.settings .settings-group:nth-child(2) select')
    el.value='all';el.dispatchEvent(new Event('change',{bubbles:true}))})()`)
  await until(root+".hasAttribute('data-entire')")
  await click('.settings .theme-trigger')
  await click(option('terminal2'))
  await click('.settings .toolbar button')
  await click(gear)
  assert.match(await js("$('.quick-popover .theme-trigger').innerText"),/Terminal/)
  for (const selector of ['.quick-auto input','.quick-auto label:last-child input']) await click(quick+selector)
  assert.deepEqual(await Promise.all(['interval','catalog-interval'].map(read)),[15,120])
  assert.notEqual(await js("getComputedStyle($('.tabbar')).backgroundColor"),dark)
  assert.notDeepEqual(await sidebar(),native)
  await shot('04-terminal')
  await key('Escape')
  await js(`$('${post(3)} .comment .quote').focus()`)
  await until("$('.quote-preview')")
  assert.equal(await js("getComputedStyle($('.quote-preview')).color"),'rgb(0, 255, 0)')
  await js("document.activeElement.blur()")
  await click(gear)
  await select('miku')
  await click(gear)
  win.setContentSize(690,650)
  await until('innerWidth===690 && innerHeight===650')
  await click(gear)
  await shot('05-miku')
  await key('Escape')
  win.setContentSize(1250,800)
  await until('innerWidth===1250')
  if (await js("panel.querySelector('.composer-heading button').ariaExpanded==='false'"))
    await click('.panel:not([hidden]) .composer-heading button')
  await js("panel.querySelector('.compose-text').focus()")
  await wc.insertText('Não perder este rascunho')
  await js("panel.querySelector('.compose-text').setSelectionRange(2,7)")
  await click(gear)
  await select('cafe_natalino')
  assert.deepEqual(await js("(()=>{const el=panel.querySelector('.compose-text');return [el.value,el.selectionStart,el.selectionEnd]})()"),
    ['Não perder este rascunho',2,7])
  await js("$('.catalog-pane input[type=search]').focus()")
  await js("$('.catalog-pane input[type=search]').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))")
  assert.ok(await js("!$('.quick-popover') && document.activeElement.matches('input[type=search]')"))
  await click('.panel:not([hidden]) .composer-heading button')
  await js(`$('${post(6)}').scrollIntoView()`)
  await click(gear)
  const toggle = async index => {
    await js(`document.querySelectorAll('.quick-popover input')[${index}].click()`)
    await wait(100)
  }
  // Medir o primeiro post ainda visível abaixo da barra fixa.
  const anchor = await js(`[...panel.querySelectorAll('.post')].find(el =>
    el.getBoundingClientRect().bottom > panel.querySelector('.toolbar').getBoundingClientRect().bottom).id`)
  const y = () => js(`$('#${anchor}').getBoundingClientRect().top`)
  const top = await y()
  await toggle(6)
  await click(quick+'[aria-label="Aumentar fonte"]')
  assert.ok(Math.abs(await y()-top)<2)
  await toggle(1)
  assert.ok(await js("!$('.post img, .card img, video, iframe')"))
  await click(post(6)+' .reveal-media')
  assert.ok(await js(`$('${post(6)} img') && !$('video, iframe')`))
  assert.equal(originals(),0)
  assert.ok(await js(`$('${post(8)} .reveal-media').textContent.includes('spoiler')`))
  await click(gear)
  await toggle(2)
  assert.ok(await js(`!$('.post .fmt-spoiler') && !$('${post(8)} img') && !$('${post(7)} .reveal-media')`))
  await click('.catalog-pane .card .reveal-media')
  assert.equal(await js("document.querySelectorAll('.catalog-pane .card img').length"),1)
  await click('.tab:first-child .tab-label')
  await until("panel.querySelector('.grid .reveal-media')")
  await click('.panel:not([hidden]) .grid .reveal-media')
  assert.equal(await js("panel.querySelectorAll('.grid img').length"),1)
  await click('.tab:nth-child(2) .tab-label')
  await click(gear)
  await toggle(1)
  assert.ok(await js(`$('${post(8)} img') && !$('${post(7)} img')`))
  await toggle(2)
  assert.ok(await js(`$('.post .fmt-spoiler') && !$('${post(8)} img')`))
  await select('miku')
  await wait(350)
  console.log('33 temas, prévia, teclado, escopos, rascunho, leitura e mídia OK',output)
}
