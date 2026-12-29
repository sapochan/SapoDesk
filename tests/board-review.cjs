// Roteiro de leitura do electron-board.cjs. SAPO_D3 aponta para a cópia compilada da versão anterior.
const { writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')
const assert = require('node:assert/strict')

module.exports = async ({js,wc,click,key,type,align,reset,shot,act,thread,count,until,minimize,previous,out}) => {
  const files = '.composer-float [title="Selecionar arquivos do computador"]'
  const submit = '.composer-float .composer-footer .primary'
  const number = '#post-9225 .post-number'
  const results = {}
  async function point(selector) {
    const [x,y,visible] = await js(`(()=>{
      const b=$('${selector}'), r=b.getBoundingClientRect()
      const x=Math.round(r.left+r.width/2),y=Math.round(r.top+r.height/2)
      return [x,y,b.contains(document.elementFromPoint(x,y))]
    })()`)
    assert.ok(visible,selector+' encoberto em '+[x,y])
    return {x,y}
  }
  async function mouse(selector,button='left',modifiers=[]) {
    const pos = await point(selector)
    for(const type of ['mouseMove','mouseDown','mouseUp']) wc.sendInputEvent({type,button,...pos,modifiers,clickCount:1})
    await wait(100)
  }
  async function selectText() {
    const [x,y,end]=await js(`(()=>{
      const range=document.createRange()
      range.selectNodeContents($('#post-9225 .comment'))
      const r=range.getBoundingClientRect()
      return [Math.ceil(r.left),Math.floor(r.top+r.height/2),Math.ceil(r.right)]
    })()`)
    wc.sendInputEvent({type:'mouseDown',x,y,button:'left',clickCount:1})
    wc.sendInputEvent({type:'mouseMove',x:end,y,modifiers:['leftButtonDown'],button:'left'})
    wc.sendInputEvent({type:'mouseUp',x:end,y,button:'left',clickCount:1})
    await wait(70)
    assert.equal(await js('String(getSelection())'),'Usei um tripé e exposição longa.')
  }
  const plain = '>>9225\n', quoted = plain+'>Usei um tripé e exposição longa.\n'
  async function checkQuote(label,inserted,around=false) {
    const start=(around?'Início\n':'')+inserted
    const actual=await js("[editor.value,editor.selectionStart,editor.selectionEnd,editor.dataset.draft,editor===document.activeElement]")
    assert.deepEqual(actual,[start+(around?' e fim':''),start.length,start.length,'teste:5188',true],label)
    results[label]=actual
  }
  async function surround() {
    await type('Início e fim')
    await js('editor.setSelectionRange(5,5)')
    await key('Right')
    assert.equal(await js('editor.selectionStart'),6)
  }
  async function media(root) {
    const selector=root+' #post-5190'
    await align(selector)
    await until(`$('${selector} img')?.naturalWidth===360 && $('${root} #post-5191 img')?.naturalWidth===72`)
    return js(`(()=>{
      const img=$('${selector} img'), rect=img.getBoundingClientRect()
      const range=document.createRange()
      range.selectNodeContents($('${selector} .comment'))
      const text=range.getClientRects()[0]
      return {width:img.width, height:img.height, small:$('${root} #post-5191 img').width, beside:text.left>=rect.right && text.top<rect.bottom}
    })()`)
  }
  for(const [width,height] of [[690,650],[1250,800],[1920,1080]]) {
    await reset(width,height)
    for (const [id,last] of [[5188,false],[8200,false],[15000,true],[6994,true],[16000,true]]) {
      const controls=await js(`['.board-toggle','.board-last','.board-full','.board-thread-heading button'].map(sel=>all('${thread(id)} '+sel).length)`)
      assert.deepEqual(controls,previous?[1,1,1,1]:[1,Number(last),1,0])
    }
    assert.match(await js(`$('${thread(16000)} .board-omitted').innerText`),/Respostas recentes/)
    await align(thread(5188))
    // Fixar os mesmos instantes só nesta captura. A comparação de contraste
    // ao longo dos dois segundos está em repeating-numbers.cjs.
    const numbers = "[5188,8200].map(id=>$('#post-'+id+' .post-number'))"
    results.colors=await js(`${numbers}.map((el,i)=>{
      const motion=el.getAnimations()[0]
      motion.pause()
      motion.currentTime=1600+200*i
      return getComputedStyle(el).color
    })`)
    try { await shot('curto') }
    finally { await js(`${numbers}.forEach(el=>el.getAnimations()[0].play())`) }
    await act(5188,'toggle')
    await until("$('#post-5190')")
    assert.equal(await count(5188),8)
    const board=await media('.board-reading')
    await shot('expandido')
    const beforeOpen=await js('panel.scrollTop')
    await js(`$('${thread(5188)} .board-full').focus({preventScroll:true})`)
    await key('Space')
    await until("$('.thread-reader #post-5190')")
    const reader=await media('.thread-reader')
    await shot('leitor')
    results[width]={board,reader}
    assert.equal(reader.small,72)
    assert.equal(reader.width,255)
    if (!previous) assert.deepEqual(board,reader)
    await click('.tab:first-child .tab-label')
    assert.ok(Math.abs(await js('panel.scrollTop')-beforeOpen)<2)
    await act(5188,'toggle')
    await align('#post-9225')
    await mouse(number)
    await checkQuote('numero',plain)
    await type('')
    await selectText()
    await mouse(number)
    await checkQuote('selecao',quoted)
    await surround()
    await mouse(number)
    await checkQuote('cursor',plain,true)
    await selectText()
    await mouse(number)
    await checkQuote('duas',plain+quoted,true)
    await surround()
    await selectText()
    await mouse(number)
    await checkQuote('selecao-cursor',quoted,true)
    await click(files)
    await click(files)
    await align('#post-9225')
    const attachments=await js("all('.composer-float .draft-file strong').map(el=>el.innerText)")
    assert.equal(new Set(attachments).size,2)
    await shot('anexos')
    if (!previous) {
      await point(submit)
      await point('.float-handle strong')
      await point('.panel .scroll-jump:first-child')
      await point('.panel .scroll-jump:last-child')
      assert.equal(await js("$('.composer-float .editor-scroll').scrollHeight-$('.composer-float .editor-scroll').clientHeight"),0)
      assert.equal(await js("JSON.parse(localStorage.getItem('chan.v2.composer-layout')).height"),325)
      if (width===1250) {
        // Arrastar o redimensionador nativo abaixo da altura automática.
        const [x,y]=await js("(()=>{const r=$('.composer-float').getBoundingClientRect();return [r.right-5,r.bottom-5]})()")
        wc.sendInputEvent({type:'mouseDown',x,y,button:'left',clickCount:1})
        wc.sendInputEvent({type:'mouseMove',x,y:y-128,button:'left',modifiers:['leftButtonDown']})
        wc.sendInputEvent({type:'mouseUp',x,y:y-128,button:'left',clickCount:1})
        await until("JSON.parse(localStorage.getItem('chan.v2.composer-layout')).manualHeight")
        const manual=await js("$('.composer-float').offsetHeight")
        assert.ok(manual<400 && manual>185)
        await minimize()
        await act(5188,'reply')
        assert.equal(await js("$('.composer-float').offsetHeight"),manual)
        results[width].manualHeight=manual
      }
    }
    if(width===690) {
      await click('[aria-label="Mostrar catálogo lateral"]')
      await align('#post-9225')
      await shot('anexos-lateral')
      if(!previous) {
        assert.ok(await js("panel.getBoundingClientRect().bottom<$('.composer-float').getBoundingClientRect().top"))
        assert.equal(await js("$('.composer-float .editor-scroll').scrollHeight-$('.composer-float .editor-scroll').clientHeight"),0)
        await point(submit)
        await point('.panel .scroll-jump:last-child')
        await point('.panel .scroll-jump:first-child')
        await point('.float-handle strong')
        for(const id of [5194,5193]) {
          await align('#post-'+id)
          await mouse('#post-'+id+' .post-number')
          await until('document.activeElement===editor')
          assert.equal(await js("editor.dataset.draft"),'teste:5188')
        }
        await checkQuote('outras-respostas',quoted+'>>5194\n>>5193\n',true)
        await mouse('.panel .scroll-jump:last-child')
        await until('panel.scrollTop+panel.clientHeight>=panel.scrollHeight-2')
        await mouse('.panel .scroll-jump:first-child')
        await until('panel.scrollTop===0')
      }
      await click('[aria-label="Recolher catálogo lateral"]')
      if(!previous) {
        await align('#post-5194')
        await mouse('#post-5194 .post-number')
        await checkQuote('sem-lateral',quoted+'>>5194\n>>5193\n>>5194\n',true)
      }
    }
    const text=await js('editor.value')
    await act(6994,'reply')
    assert.equal(await js('editor.value'),'')
    await type('Somente neste fio')
    await act(5188,'reply')
    assert.equal(await js('editor.value'),text)
    assert.deepEqual(await js("all('.composer-float .draft-file strong').map(el=>el.innerText)"),attachments)
    await minimize()
    await align(thread(8200))
    await shot('cinquenta')
    await act(15000,'last')
    await until(`all('${thread(15000)} .post').length===51`)
    assert.equal(await js(`all('${thread(15000)} .post')[1].id`),'post-15002')
    await align(thread(15000))
    await shot('recorte')
    await act(15000,'last')
    assert.equal(await count(15000),52)
    await act(15000,'toggle')
    assert.equal(await count(15000),4)
    await act(16000,'last')
    await until(`all('${thread(16000)} .post').length===6`)
    assert.equal(await js(`$('${thread(16000)} .board-last')`),null)
    await act(16000,'toggle')
    if(!previous) {
      for(const [id,button,mods] of [[6994,'middle',[]],[15000,'left',['control']]]) {
        const full=thread(id)+' .board-full'
        await align(full)
        await mouse(full,button,mods)
        assert.equal(await js("!!panel.querySelector('.board-reading')"),true)
      }
      assert.equal(await js("all('.tab').length"),4)
    }
    console.log(width,results[width])
    writeFileSync(join(out,'leitura.json'),JSON.stringify(results,null,2))
  }
}
