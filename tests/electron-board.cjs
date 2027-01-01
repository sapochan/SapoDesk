// Após npm run build. SAPO_BEFORE aponta para uma cópia do build anterior (incluindo o parser).
const { app, BrowserWindow, ipcMain, session, protocol } = require('electron')
const { mkdirSync, mkdtempSync, readFileSync, writeFileSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { tmpdir } = require('node:os')
const { setTimeout: wait } = require('node:timers/promises')
const assert = require('node:assert/strict')
const flags = process.argv.includes('flags')
const icon = {url:'chan-media://1500chan/static/bolas/9.PNG',alt:'Goiás',title:'Goiás'}
const spacing = process.argv.includes('espaco')
const review = spacing || process.argv.includes('leitura')
const previous = review && !spacing && process.env.SAPO_D3
const before = previous || process.env.SAPO_BEFORE
const root = resolve(before || join(__dirname, '..'))
const { parseBoardPage, parseThread } = require(join(root, 'dist-electron/electron/vichan.js'))
const restart = process.argv.find(value=>['fechar','reabrir'].includes(value))
const profile = restart ? process.env.SAPO_RESTART_PROFILE : mkdtempSync(join(tmpdir(), 'sapo-board-'))
if (restart) assert.ok(profile?.startsWith(join(tmpdir(),'sapo-reinicio-')) && resolve(profile)===profile)
const out = join(process.env.SAPO_SHOTS || profile, before ? 'antes' : 'depois')
mkdirSync(out, {recursive:true})
app.setPath('userData', profile)
protocol.registerSchemesAsPrivileged(['chan-file','chan-media'].map(scheme => ({ scheme, privileges:{ standard:true, secure:true } })))

const board = 'teste'
const counts = new Map([[6994,58],[5188,7],[8200,50],[10000,1025],[12000,1110],[14000,8],[15000,9],[16000,5]])
if (review) counts.set(15000, 51)
const titles = ['Teste de referências', 'Fotografia noturna', 'Trilhas e mapas', 'Diário de desenvolvimento',
  'Clube de leitura', 'Avisos da board', 'Ilustração digital', 'Arquivo de testes']
const link = id => '<a href="/teste/res/6994.html#'+id+'">&gt;&gt;'+id+'</a>'
let removed = false, locked = false, deny = true, unavailable = false, fail = true, file = 0
let countryAvailable = flags
let pages = 0
const reads = [], sends = []
const rows = new Map()
for (const [id,count] of counts) {
  const title = titles[rows.size]
  const posts = [{no:id, resto:0, sub:title, name:'Anônimo', time:1798560000, id:'2d8553', replies:count,
    com:id===6994?'Quais referências aparecem como links? Comparem as respostas abaixo.':
      id===5188?'Como vocês fotografam o céu à noite?':'Compartilhem suas experiências.'}]
  for (let i=1;i<=count;i++) {
    const no = id===6994 && i>55 ? [7467,7541,7542][i-56] : id===5188 && i===count ? 9225 : id+i
    const post = { no, resto:id, time:1798560000+i*60, id:['fdab3c','88ba61','d5869c'][i%3], name:'Anônimo',
      com:['Gostei da sugestão.','Alguém já tentou outra abordagem?','Vou testar e trazer os resultados.'][i%3] }
    if (no===7467) post.com='Vejam isso.<br><span class="quote">&gt;&gt;13875434</span>'
    if (no===7541) Object.assign(post,{name:'Lua',trip:'!Caderno7',com:link(7467)+'<br>A segunda linha é só texto.'})
    if (no===7542) post.com=link(7541)+' · '+link(6995)+' · <a href="/pc/res/900.html#901">&gt;&gt;&gt;/pc/901</a><br>Tem outro exemplo na /pc/.'
    if (no===6995) post.com='<strong>Referência inicial</strong> do teste.'
    if (no===7003) post.com='<span class="spoiler">'+link(6995)+'</span> Primeiro exemplo do recorte.'
    if (no===9225) post.com='Usei um tripé e exposição longa.'
    if (no===5190) Object.assign(post,{filename:'horizonte',ext:'.png',tim:'5190',w:360,h:180,tn_w:165,tn_h:83,fsize:8840})
    if (review && no===5191) Object.assign(post,{filename:'amostra',ext:'.png',tim:'5191',w:72,h:36,tn_w:72,tn_h:36,fsize:640})
    posts.push(post)
  }
  rows.set(id,posts)
}
const ok = value => ({ok:true,value})
const error = (error,extra) => ({ok:false,error,...extra})
const respond = (name,fn) => ipcMain.handle('chan:'+name,(_, ...args)=>fn(...args))
respond('discover',()=>ok({boards:[{code:board,name:'Testes'},{code:'pc',name:'Informática'}],source:'navigation'}))
respond('session-state',()=>ok({state:'ok',revision:0}))
respond('deletion-password-settings',()=>ok({ secure: false, defaultPassword: 'none' }))
respond("download-folder",()=>ok("Downloads"))
respond('library-status',()=>ok({configured:false}))
respond('archive-list',()=>ok({entries:[],bytes:0}))
respond('archive-covers',()=>ok())
respond('catalog',()=>ok([...rows].map(([id,posts])=>({id,board,op:parseThread({posts:[{...posts[0],replies:0}]},board,id).op,
  replies:posts.length-1,attachmentCount:0,activity:20000-id}))))
respond('board-flags',()=>ok(flags ? {6994:icon,7467:icon} : {}))
respond('board-page',(code,page)=>{
  assert.equal(code,board)
  pages++
  const threads=[...rows].filter(([id])=>!removed || id!==5188).map(([id,posts])=>({
    posts:[{...posts[0],closed:id===14000 || (locked && id===5188),replies:review && id===16000 ? undefined : posts.length-1,
      omitted_posts:review && id===16000 ? undefined : posts.length-4,
      omitted_images:id===5188?(review?2:1):undefined}, ...posts.slice(-3)]
  }))
  return ok(parseBoardPage({threads},board,page,false))
})
respond('thread',async (code,id)=>{
  reads.push([code,id])
  if(id===8200 && fail){fail=false;return error('Leitura interrompida.')}
  if(id===16000 && unavailable) return error('Fio indisponível.',{unavailable:true})
  if(code==='pc' && id===900) return ok(parseThread({posts:[{no:900},{no:901,resto:900,com:'Na outra board.'}]},code,id))
  assert.equal(code,board)
  await wait(55)
  const thread = parseThread({posts:rows.get(id)},code,id)
  if (flags && id===6994) thread.replies.find(post=>post.id===7467).estadobola=icon
  return ok(thread)
})
respond('form-options',target=>target.threadId===15000 && deny ? error('Publicação não permitida.') :
  ok({noCountry:countryAvailable ? {checked:!!target.threadId} : undefined,subject:target.threadId!==6994,email:['sage'],files:4,formats:['png'],flags:[],embed:true,spoiler:true,password:false}))
respond('choose-attachments',()=>ok([{id:String(++file),original:'imagem-'+file+'.png',size:2048,mime:'image/png'}]))
respond('publish',(target,draft)=>{ sends.push({target,draft});return ok() })

app.whenReady().then(async()=>{
  const dev = process.env.SAPO_BOARD_PORT
  const origin = dev && 'http://127.0.0.1:'+Number(dev)
  session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},({url},done)=>{
    done({cancel:!origin || ![origin,origin.replace('http:','ws:')].includes(new URL(url).origin)})
  })
  const win=new BrowserWindow({width:1250,height:800,useContentSize:true,frame:false,
    webPreferences:{preload:join(root,'dist-electron/electron/preload.js'),sandbox:true,contextIsolation:true}})
  const wc=win.webContents
  const js=expr=>wc.executeJavaScript(`(()=>{
    const $=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)],
      panel=$('.panel:not([hidden])'), editor=$('.composer-float .compose-text'),
      drafts=location.protocol==='about:'?{}:JSON.parse(localStorage.getItem('chan.v2.drafts')||'{}')
    return (${expr})
  })()`).catch(error=>{console.error(expr.slice(0,180));throw error})
  const until=async expr=>{
    for(let i=0;i<140;i++) { if(await js('Boolean('+expr+')')) return; await wait(50) }
    console.error(await js("[document.activeElement?.className,!!editor,panel?.scrollTop]"))
    throw Error('Não ocorreu: '+expr)
  }
  const click=async selector=>{
    await js('$('+JSON.stringify(selector)+').click()')
    await wait(80)
  }
  const key=async keyCode=>{
    wc.sendInputEvent({type:'keyDown',keyCode})
    wc.sendInputEvent({type:'keyUp',keyCode})
    await wait(100)
  }
  const type=async (value,selector='.composer-float .compose-text')=>{
    await js(`(()=>{const area=$('${selector}');area.focus()
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(area),'value').set.call(area,${JSON.stringify(value)})
      area.dispatchEvent(new Event('input',{bubbles:true}))})()`)
    await wait(50)
  }
  const thread=id=>'.board-thread-preview[aria-label="Fio #'+id+'"]'
  const act=(id,name)=>click(thread(id)+' .board-'+name)
  const count=id=>js(`all('${thread(id)} .post').length`)
  const minimize=()=>click('.composer-float [aria-label="Minimizar rascunho"]')
  const refresh=()=>click('.panel:not([hidden]) [aria-label="Atualizar"]')
  const align=async (selector,gap=8)=>{
    await js(`panel.scrollTop += $('${selector}').getBoundingClientRect().top-panel.querySelector('.toolbar').getBoundingClientRect().bottom-${gap}`)
    await wait(100)
  }
  await win.loadURL('about:blank')
  const png=Buffer.from(await js(`(()=>{const c=document.createElement('canvas'),ctx=c.getContext('2d')
    c.width=360;c.height=180
    const sky=ctx.createLinearGradient(0,0,0,180)
    sky.addColorStop(0,'#182f57');sky.addColorStop(.75,'#bf6482');sky.addColorStop(1,'#f7ac73')
    ctx.fillStyle=sky;ctx.fillRect(0,0,360,180)
    ctx.fillStyle='#fff6cb';ctx.beginPath();ctx.arc(248,65,26,0,7);ctx.fill()
    for(let i=0;i<48;i++)ctx.fillRect((i*53)%360,(i*7)%97,1,1)
    ctx.fillStyle='#1d2139'
    for(let i=0;i<360;i++)ctx.fillRect(i,128+20*Math.cos(i/42)+5*Math.sin(i/11),1,100)
    return c.toDataURL().split(',')[1]})()`),'base64')
  const { nativeImage } = require('electron')
  const landscape = nativeImage.createFromBuffer(png)
  const small = landscape.resize({width:72,height:36}).toPNG()
  const portrait = spacing && landscape.crop({x:190,y:0,width:90,height:180}).resize({width:180,height:360}).toPNG()
  const cover = spacing && nativeImage.createFromBitmap(Buffer.alloc(360*180*4,Buffer.from([66,54,48,255])),{width:360,height:180}).toPNG()
  for (const scheme of ['chan-file','chan-media']) protocol.handle(scheme,({url})=>{
    const image = url.endsWith('/9.PNG') ? landscape.resize({width:17,height:18}).toPNG() : url.includes('5191') ? small : portrait && url.includes('15001') ? portrait
      : cover && url.endsWith('/spoiler.png') ? cover : png
    return new Response(image,{headers:{'Content-Type':'image/png'}})
  })
  if(dev) await win.loadURL(origin)
  else await win.loadFile(join(root,'dist/index.html'))
  if(restart==='reabrir') {
    await until("$('#post-9225')")
    await act(5188,'reply')
    assert.equal(await js('editor.value'),'Antes de trocar')
    assert.equal(await js("all('.composer-float .draft-file').length"),2)
    await act(6994,'reply')
    assert.equal(await js('editor.value'),'Antes de fechar')
    assert.equal(await js("all('.composer-float .draft-file').length"),0)
    assert.equal(await js('drafts["pc:5188"].body'),'Outra board')
    return
  }
  await until("$('.card')")
  const metrics={}
  let size
  async function shot(name){
    await wait(160)
    const info=await js(`(()=>{
      const logo=$('.rail-logo img'), meta=$('.original-post .post-meta')
      return {viewport:[innerWidth,innerHeight],panel:panel.clientWidth,scroll:panel.scrollTop,
        logo:logo&&[logo.naturalWidth,logo.naturalHeight,logo.width,logo.height],meta:meta?.clientHeight,
        posts:panel.querySelectorAll('.post').length,editors:all('.composer-float').length,
        composer:$('.composer-float') && (() => {
          const box=$('.composer-float'), scroll=box.querySelector('.editor-scroll')
          return {height:box.offsetHeight,width:box.offsetWidth,top:box.getBoundingClientRect().top,
            panelBottom:panel.getBoundingClientRect().bottom,overflow:scroll.scrollHeight-scroll.clientHeight,
            files:box.querySelectorAll('.draft-file').length}
        })(),
        expanded:all('[data-mode="full"]').length,
        over:all('.board-omitted,.board-reading,.board-thread-preview,.post-meta,.comment,.composer-float').filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className)}
    })()`)
    const image=await wc.capturePage()
    metrics[size+'-'+name]=info
    assert.deepEqual(Object.values(image.getSize()),info.viewport)
    assert.equal(info.viewport.join('x'),size)
    writeFileSync(join(out,size+'-'+name+'.png'),image.toPNG())
    writeFileSync(join(out,'medidas.json'),JSON.stringify(metrics,null,2))
    if(!before) assert.deepEqual(info.over,[],name)
  }
  async function reset(width,height){
    size=width+'x'+height
    win.setContentSize(width,height)
    const seed={tabs:[{board}],active:'teste:',interval:0,'catalog-interval':0,'catalog-board':board,
      'board-modes':{teste:'board'},'catalog-collapsed':width<800,'rail-collapsed':false,
      'composer-layout':{x:width-368,y:height-351,width:355,height:325},drafts:{'pc:5188':{body:'Outra board',subject:'',email:'',spoiler:false,flag:'',embed:'',files:[]}},positions:{},hidden:[]}
    await js(`Object.entries(${JSON.stringify(seed)}).forEach(([k,v])=>localStorage.setItem('chan.v2.'+k,JSON.stringify(v)))`)
    wc.reload()
    await until("$('#post-7542') && innerWidth==="+width)
    await wait(140)
    await js('panel.scrollTop=0')
  }
  if (restart==='fechar') {
    await reset(1250,800)
    await act(5188,'reply')
    for(let i=0;i<2;i++) await click('.composer-float [title="Selecionar arquivos do computador"]')
    await wait(250)
    const start = performance.now()
    await wc.insertText('Antes de trocar')
    await js("$('#post-6994 .board-reply').click()")
    await until('editor?.dataset.draft==="teste:6994" && editor===document.activeElement')
    await wc.insertText('Antes de fechar')
    assert.deepEqual(await js("[editor.value,drafts['teste:5188']?.body,drafts['teste:6994']?.body]"),
      ['Antes de fechar','',undefined])
    const elapsed = performance.now()-start
    assert.ok(elapsed<200,elapsed+' ms')
    console.log('Fechamento normal após',elapsed,'ms desde o primeiro texto')
    win.close()
    return
  }
  if (flags) {
    await reset(1250,800)
    const setCountryAvailable = value => { countryAvailable = value }
    return require('./estadobolas.cjs')({js,wc,click,type,act,until,sends,board,setCountryAvailable})
  }
  if (spacing) return require('./board-spacing.cjs')({js,click,key,align,reset,shot,act,until,before,out,rows,respond,ok})
  if (review) return require('./board-review.cjs')({js,wc,click,key,type,align,reset,shot,act,thread,count,until,minimize,previous,out})
  for(const [w,h] of (process.argv.includes('rapido') ? [[1920,1080]] : [[690,650],[1250,800],[1920,1080]])){
    const initial=reads.length
    await reset(w,h)
    assert.equal(reads.length,initial)
    assert.equal(await js("all('.board-thread-preview').length"),8)
    if(!before && w===1920) console.log('Contraste',await require('./repeating-numbers.cjs')(wc))
    await shot('board')
    await click(w<800?'[aria-label="Mostrar catálogo lateral"]':'[aria-label="Recolher catálogo lateral"]')
    await shot('lateral')
    await click(w<800?'[aria-label="Recolher catálogo lateral"]':'[aria-label="Mostrar catálogo lateral"]')
    await align(thread(5188))
    await shot('omitidas')
    await align('#post-7467')
    await shot('referencias')
    await js('panel.scrollTop=0')
    if(before){
      assert.equal(await js("$('#post-7467 .comment .quote').innerText"),'>>13875434')
      await click('#post-7467 .post-number')
      await until("$('.thread-reader')")
      await shot('citacao')
      continue
    }
    await until("$('.rail-logo img')?.naturalWidth===256")
    assert.deepEqual(await js(`(()=>{const img=$('.rail-logo img'),s=getComputedStyle(img)
      return [img.naturalWidth,img.naturalHeight,img.width,img.height,s.objectFit,s.objectPosition,
        s.animationName,img.alt,$('.rail-logo').title,$('.rail-logo').ariaLabel,img.src.startsWith(location.origin+'/')]})()`),
      [256,255,36,36,'cover','50% 50%','none','','SapoDesk · Ir ao leitor','SapoDesk',true])
    const source=await js("$('.rail-logo img').src")
    if (!dev) assert.ok(readFileSync(new URL(source)).equals(readFileSync(join(root,'src/renderer/assets/pepe.jpeg'))))
    wc.sendInputEvent({type:'mouseMove',x:25,y:25})
    await until("$('.rail-logo').matches(':hover')")
    assert.deepEqual(await js("all('.rail-logo,.rail-logo img').map(el=>[el.offsetWidth,el.offsetHeight,el.getAnimations().length,getComputedStyle(el).transform])"),
      [[36,36,0,'none'],[36,36,0,'none']])
    wc.sendInputEvent({type:'mouseMove',x:1,y:1})
    assert.equal(await js("$('#post-7467 .comment .fmt-greentext').innerText"),'>>13875434')
    assert.equal(await js("$('#post-7467 .comment .quote')"),null)
    assert.equal(await js("all('#post-7542 .comment .quote').length"),3)
    assert.equal(await js("all('.compose-text').length"),0)
    await js("$('#post-6994 .board-reply').focus({preventScroll:true})")
    const top=await js('panel.scrollTop')
    await key('Space')
    await until("editor && document.activeElement===editor")
    assert.equal(await js('panel.scrollTop'),top)
    assert.equal(await js("all('.tab').length"),1)
    await shot('responder')
    await click('#post-7467 .post-number')
    assert.equal(await js('editor.value'),'>>7467\n')
    assert.equal(await js('editor.selectionStart'),7)
    await shot('citacao')
    await minimize()
    await act(6994,'toggle')
    await until(`all('${thread(6994)} .post').length===59`)
    await shot('expandido')
    await act(6994,'last')
    assert.equal(await count(6994),51)
    assert.equal(await js(`all('${thread(6994)} .post')[1].id`),'post-7003')
    assert.equal(await js("$('#post-6995')"),null)
    await shot('ultimos50')
    await js("$('#post-7003 .quote').focus({preventScroll:true})")
    await until("$('.quote-preview')?.textContent.includes('Referência inicial')")
    await shot('previa')
    await js("document.activeElement.blur()")
    await act(6994,'last')
    assert.equal(await count(6994),59)
    await act(5188,'toggle')
    await until(`all('${thread(5188)} .post').length===8`)
    await align(thread(5188),150)
    await shot('multiplos')
    assert.equal(reads.length,initial+2)
    await click('#post-5190 .media-button')
    await until("$('#post-5190 .expanded')")
    await act(5188,'toggle')
    assert.equal(await count(5188),4)
    assert.equal(await js("$('#post-5190')"),null)
    await align('#post-7030')
    await act(6994,'toggle')
    assert.equal(await count(6994),4)
    assert.ok(await js("$('.board-toggle').getBoundingClientRect().top>0"))
    await js('panel.scrollTop=0')
    await shot('recolhido')
    await click('[aria-label="Recolher barra de boards"]')
    assert.equal(await js("$('.rail-logo')"),null)
    await shot('sem-barra')
    await click('[aria-label="Mostrar barra de boards"]')
    await click('[aria-label="Configurações"]')
    await js("$('.rail-logo').focus()")
    await key('Space')
    await until("!$('.manager') && panel && $('.rail-logo img')?.naturalHeight===255")
    console.log(size,'OK')
  }
  if(before) return
  // Alternar entre criação e duas respostas, com seleções, opções e anexos distintos.
  // Um rascunho preexistente de outra board, com o mesmo número, não deve ser afetado.
  const pub='.composer-float .composer-footer .primary'
  const attach='.composer-float [title="Selecionar arquivos do computador"]'
  const tabBoard='.tab:first-child .tab-label'
  const one=thread(6994),two=thread(5188)
  assert.equal(await js(`$( '${thread(14000)} .board-reply').disabled`),true)
  assert.equal(await js(`$('${thread(14000)} .post-number').disabled`),true)
  assert.match(await js(`$('${two} .board-omitted').innerText`),/4 respostas e 1 mídia/)
  await click('.panel .composer-heading button')
  await type('Novo assunto','.composer-inline .compose-text')
  await click('.panel .composer-heading button')
  await act(6994,'reply')
  await type('Rascunho A')
  assert.equal(await js("!!$('.composer-float .subject-field')"),false)
  await click(attach)
  await click('.composer-float [title^="Sage"]')
  await click('.composer-float [title^="Usar o spoiler"]')
  await act(5188,'reply')
  assert.equal(await js("all('.composer-float').length"),1)
  assert.equal(await js('editor.value'),'')
  assert.equal(await js("all('.composer-float .draft-file').length"),0)
  assert.equal(await js("$('.composer-float [title^=Sage]').ariaPressed"),'false')
  await type('Título da resposta','.composer-float .subject-field input')
  await type('Início e fim')
  await js('editor.setSelectionRange(6,6)')
  await wait(80)
  await click('#post-9225 .post-number')
  assert.equal(await js('editor.value'),'Início\n>>9225\n e fim')
  assert.equal(await js('editor.selectionStart'),14)
  assert.equal(await js('editor===document.activeElement'),true)
  await js("getSelection().selectAllChildren($('#post-9225 .comment'))")
  await click('#post-9225 .post-number')
  const bodyB=await js('editor.value')
  // Dois comandos consecutivos intencionais, primeiro o número e depois a seleção.
  assert.equal(bodyB,'Início\n>>9225\n>>9225\n>Usei um tripé e exposição longa.\n e fim')
  assert.equal(await js('editor.selectionStart'),55)
  await js('getSelection().removeAllRanges()')
  await click(attach)
  await click(attach)
  await align(two)
  await shot('duas-citacoes')
  await minimize()
  assert.equal(await js('!!editor'),false)
  await act(6994,'reply')
  assert.equal(await js('editor.value'),'Rascunho A')
  assert.equal(await js("$('.draft-file strong').innerText"),'imagem-1.png')
  assert.equal(await js("$('.composer-float [title^=Sage]').ariaPressed"),'true')
  assert.equal(await js("$('.composer-float [title^=\"Usar o spoiler\"]').ariaPressed"),'true')
  await act(5188,'reply')
  assert.equal(await js("$('.float-handle strong').innerText"),'Respondendo ao fio #5188 em /teste/')
  assert.equal(await js('editor.value'),bodyB)
  assert.deepEqual(await js("all('.draft-file strong').map(e=>e.innerText)"),['imagem-2.png','imagem-3.png'])
  await refresh()
  assert.equal(await js('editor.value'),bodyB)
  await act(5188,'toggle')
  await until(`all('${two} .post').length===8`)
  assert.equal(await js('editor.value'),bodyB)
  await act(5188,'toggle')
  locked=true
  await refresh()
  assert.equal(await js(`$('${pub}').disabled`),true)
  assert.match(await js("$('.reply-blocked').textContent"),/trancado/)
  removed=true
  await refresh()
  assert.match(await js("$('.reply-blocked').textContent"),/não aparece/)
  await click(pub)
  assert.equal(sends.length,0)
  assert.equal(await js('editor.value'),bodyB)
  removed=locked=false
  await refresh()
  assert.equal(await js('drafts["teste:"].body'),'Novo assunto')
  await click(pub)
  assert.equal(sends.length,1)
  assert.deepEqual(sends[0].target,{board,threadId:5188})
  assert.equal(sends[0].draft.subject,'Título da resposta')
  assert.equal(sends[0].draft.body,bodyB)
  assert.deepEqual(sends[0].draft.files.map(f=>f.original),['imagem-2.png','imagem-3.png'])
  await act(6994,'reply')
  const pageBefore=pages
  wc.send('chan:posting-event',{state:'confirmed',...sends[0],post:{...sends[0].target,postId:9226,created:false,date:Date.now(),excerpt:'Teste'}})
  await until('editor && !drafts["teste:5188"] && drafts["teste:6994"]?.body==="Rascunho A"')
  for(let i=0;i<80 && pages===pageBefore;i++) await wait(25)
  assert.ok(pages>pageBefore)
  assert.equal(await js("all('.tab').length"),1)
  assert.equal(await js('editor.value'),'Rascunho A')
  await act(15000,'reply')
  await type('Aguardando autorização')
  assert.equal(await js(`$('${pub}').disabled`),true)
  deny=false
  await click('.reply-blocked .text-link')
  assert.equal(await js(`$('${pub}').disabled`),false)
  await act(16000,'reply')
  await type('Outro destino')
  unavailable=true
  await act(16000,'toggle')
  await until("$('.reply-blocked')?.textContent.includes('indisponível')")
  await click(pub)
  assert.equal(sends.length,1)
  assert.equal(await js('editor.value'),'Outro destino')
  await click('[aria-label="Fechar e manter rascunho"]')
  await act(8200,'toggle')
  await until("$('.board-retry')")
  // Avançar apenas o relógio de teste para respeitar o backoff de 10 s.
  await js('(()=>{const now=Date.now;Date.now=()=>now()+11000})()')
  await act(8200,'retry')
  await until(`all('${thread(8200)} .post').length===51`)
  await act(8200,'toggle')
  for(const id of [10000,12000]){
    await act(id,'toggle')
    await until(`all('${thread(id)} .post').length===${counts.get(id)+1}`)
  }
  assert.equal(await js("all('[data-mode=full]').length"),2)
  await act(10000,'last')
  assert.equal(await count(10000),51)
  assert.deepEqual(await js(`all('${thread(10000)} .post').map(p=>Number(p.dataset.post))`),
    [10000,...Array.from({length:50},(_,i)=>10976+i)])
  for(const id of [10000,12000]){
    await act(id,'toggle')
    assert.equal(await count(id),4)
  }
  await act(6994,'last')
  await until(`all('${one} .post').length===51`)
  await align('#post-7541')
  await click('#post-7541 .comment .quote')
  assert.equal(await js('document.activeElement.id'),'post-7467')
  assert.equal(await js("all('.tab').length"),1)
  await js("$('#post-7541 .comment .quote').focus({preventScroll:true})")
  await until("$('.quote-preview .fmt-greentext')?.innerText==='>>13875434'")
  assert.equal(await js("$('.quote-preview .comment .quote')"),null)
  await js('document.activeElement.blur()')
  await click('[aria-label="Ações do post #7467"]')
  await js("all('.menu-action').find(b=>b.textContent.endsWith('Ocultar post')).click()")
  await until("$('#post-7467').innerText.includes('Post oculto')")
  const calls=reads.length
  await js("$('#post-7541 .comment .quote').focus()")
  await wait(420)
  assert.equal(await js("$('.quote-preview')"),null)
  assert.equal(reads.length,calls)
  await js("all('#post-7467 button').find(b=>b.innerText==='Restaurar').click()")
  await wait(100)
  const pos=await js('panel.scrollTop')
  assert.equal(await js("JSON.parse(localStorage.getItem('chan.v2.positions'))['teste:6994']?.seen?.length||0"),0)
  await js("all('#post-7542 .comment .quote')[1].click()")
  await until("$('.thread-reader') && document.activeElement.id==='post-6995'")
  await click(tabBoard)
  assert.ok(Math.abs(await js('panel.scrollTop')-pos)<2)
  await js("all('#post-7542 .comment .quote').at(-1).dispatchEvent(new MouseEvent('auxclick',{button:1,bubbles:true}))")
  await until("all('.tab').length===3 && panel.querySelector('.board-reading')")
  await js("all('#post-7542 .comment .quote')[0].dispatchEvent(new MouseEvent('click',{bubbles:true,ctrlKey:true}))")
  await until("all('.tab').length===3 && panel.querySelector('.board-reading')")
  await click('.tab:nth-child(3) .tab-label')
  await until("document.activeElement.id==='post-901'")
  assert.deepEqual(reads.at(-1),['pc',900])
  await click('.tab:nth-child(2) .tab-label')
  await until("document.activeElement.id==='post-7541'")
  await click(tabBoard)
  await act(6994,'full')
  await until("panel.querySelector('.thread-reader')")
  await click(tabBoard)
  await act(6994,'reply')
  await type('Após recarga')
  wc.reload()
  await until("$('.board-reply')")
  await act(6994,'reply')
  assert.equal(await js('editor.value'),'Após recarga')
  assert.equal(await js("$('.composer-float .draft-file strong').innerText"),'imagem-1.png')
  assert.equal(await js('drafts["teste:"].body'),'Novo assunto')
  assert.equal(await js('drafts["pc:5188"].body'),'Outra board')
  assert.equal(sends.length,1)

  // A mesma mídia recente atravessa os modos sem trocar de URL nem de post.
  const recent=rows.get(8200)
  Object.assign(recent.at(-2),{filename:'amostra',ext:'.png',tim:'8249',w:360,h:180,tn_w:165,tn_h:83})
  recent.at(-1).com='<a href="/teste/res/8200.html#8249">&gt;&gt;8249</a>'
  await minimize()
  await refresh()
  await align('#post-8249')
  await until("$('#post-8249 img')?.naturalWidth===360")
  assert.equal(await js("$('#post-8249 img').width"),165)
  await act(8200,'toggle')
  await until("$('#post-8249 img')?.width===255")
  await align('#post-8250')
  await js("$('#post-8250 .comment .quote').focus({preventScroll:true})")
  await until("$('.quote-preview img')?.naturalWidth===360")
  assert.equal(await js("$('.quote-preview img').width"),165)
  await js('document.activeElement.blur()')
  await act(8200,'toggle')
  assert.equal(await js("$('#post-8249 img').width"),165)
}).then(()=>{
  console.log('Electron Board OK',out)
  if(restart) app.quit()
  else app.exit(0)
}).catch(error=>{console.error(error);app.exit(1)})
