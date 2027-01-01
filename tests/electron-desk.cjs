// npm run build && electron --headless --ozone-platform=headless tests/electron-desk.cjs
// SAPO_SHOTS escolhe o destino. "antes" captura a compilação de referência sem as asserções novas.
const { app, BrowserWindow, Menu, ipcMain, protocol, session } = require('electron')
const { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const assert = require('node:assert/strict')
const { setTimeout: wait } = require('node:timers/promises')
const profile = mkdtempSync(join(tmpdir(), 'sapo-desk-'))
const before = process.argv.includes('antes')
const focusOnly = process.argv.includes('foco')
const output = join(process.env.SAPO_SHOTS || profile, before ? 'antes' : 'depois')
mkdirSync(output, {recursive:true})
app.setPath('userData', profile)
app.disableHardwareAcceleration()
protocol.registerSchemesAsPrivileged([{scheme:'chan-media', privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}])

const board = 'pc', id = 17075440
const server = '1798512586601.jpg'
const file = {kind:'image',url:'chan-media://1500chan/pc/src/'+server,thumbnail:'chan-media://1500chan/pc/thumb/test.jpg',
  width:959,height:1064,thumbnailWidth:230,thumbnailHeight:255,storedName:server,uploadedName:'exemplo.jpg',name:'exemplo.jpg',format:'jpg',size:66253}
const text = text => ({text,styles:[]})
const title = 'Paisagens em pixel art'
const post = (n,comment,attachments=[]) => ({id:id+n,author:'Anônimo',authorId:['86dfc1','5b92ea','d58c75'][n%3],
  subject:n?'':title,timestamp:Date.UTC(2026,11,29,16,10+n,23),comment:[text(comment)],attachments})
const op = post(0,'Vocês usam qual paleta para desenhar o céu?')
const replies = [
  post(1,'Quatro cores e um pouco de luz no horizonte.'),
  post(2,'Eu costumo começar com dois tons de azul.'),
  post(3,'Aqui vai um exemplo com as cores do fim de tarde.\n\nTentei deixar o céu bem claro perto das montanhas para dar mais profundidade. O que vocês acham?',[file]),
  post(4,'A versão ao entardecer ficou ótima.'),
  post(5,'E estas duas?', [{...file,name:server,uploadedName:undefined},{...file,name:'serra-ao-entardecer-com-nuvens-e-estrelas-na-linha-do-horizonte.jpg',uploadedName:undefined}]),
  ...Array.from({length:42},(_,i)=>post(i+6,'Gostei das cores. Testaria uma silhueta um pouco mais escura.'))
]
replies[2].comment.unshift({text:'>>'+(id+2),quote:{board,threadId:id,postId:id+2}},text('\n'))
const items = [4,3,2,1].map((n,i)=>({kind:['quote','thread','board','thread'][i],title,count:i===1?3:1,
  source:{board,threadId:id,postId:id+n,excerpt:replies[n-1].comment.at(-1).text},
  read:i>1,time:replies[n-1].timestamp}))
const titles = [title,'Montando meu primeiro PC','Estações de trabalho','Jogos leves','Teclados mecânicos','',
  'Música para programar','Emuladores','Coleção de wallpapers','Programação','Placas de vídeo','Telas e monitores']
let calls = 0, catalogs = 0
function respond(channel,get) {
  ipcMain.handle('chan:'+channel,async(_, ...args)=>({ok:true,value:await get(...args)}))
}
respond('archive-list', () => ({ entries: [], bytes: 0 }))
respond('archive-covers', () => {})
respond('discover',()=>({boards:[{code:board,name:'Informática'},{code:'b',name:'Aleatório'}],source:'navigation'}))
respond('session-state',()=>({state:'ok',revision:0}))
respond('deletion-password-settings',()=>({ secure: false, defaultPassword: 'none' }))
respond('library-status',()=>({configured:focusOnly}))
if(focusOnly){
  respond('scan',path=>({root:'Fixture',rootId:'focus',token:'focus',version:'fixture',more:false,entries:[
    ...(!path ? [{ name:'Subpasta',relative:'Subpasta',directory:true,size:0,modified:0,version:'fixture' }] : []),
    ...Array.from({length:55},(_,i)=>({name:'amostra'+i+'.txt',relative:(path ? path+'/' : '')+'amostra'+i+'.txt',
      directory:false,size:12,modified:0,version:'fixture'})),
  ]}))
  respond('cancel-scan',()=>{})
  respond('editor-close',()=>{})
  respond('recover-library',()=>({batches:[],notices:[]}))
}
ipcMain.handle('chan:form-options',()=>({ok:false,error:'Offline'}))
respond('thread',()=>{calls++; return {board,id,op,replies,countConfirmed:true}})
respond('catalog',b=>{
  if(b===board) catalogs++
  return Array.from({length:48},(_,i)=>{
    const tid=id+i*500+(b==='b'?200:0)
    const index=i%titles.length
    return {board:b,id:tid,op:{...op,id:tid,subject:titles[index],
      ...(i===2?{embedded:true,embed:{provider:'youtube',id:'ABcdefgh123'}}:{attachments:[file]}),
      comment:[text(['Compartilhem seus desenhos e as paletas usadas.\nPreferem o céu azul ou o pôr do sol?',
        'Dicas de peças e configurações.\nEstou escolhendo o gabinete.','Como vocês organizam os cabos?','O que estão jogando ultimamente?'][i%4])]},
      replies:i?i+9:replies.length,attachmentCount:7,activity:1000-i}
  })
})

app.whenReady().then(async()=>{
  session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,done)=>done({cancel:true}))
  const win = new BrowserWindow({frame:false,webPreferences:{
    preload:join(__dirname,'../dist-electron/electron/preload.js'),sandbox:true,contextIsolation:true}})
  const wc=win.webContents
  const js=code=>wc.executeJavaScript('(()=>{const $=s=>document.querySelector(s),panel=$(".panel:not([hidden])");return '+code+'})()')
  const click=async s=>{await js('$('+JSON.stringify(s)+').click()');await wait(120)}
  const until=async expr=>{
    for(let i=0;i<100;i++){if(await js('Boolean('+expr+')'))return;await wait(80)}
    throw Error('Ausente: '+expr)
  }
  await win.loadURL('about:blank')
  async function landscape(w,h) {
    const src=await js(`(()=>{
      const c=document.createElement('canvas'),p=c.getContext('2d')
      c.width=${w};c.height=${h}
      p.scale(c.width/230,c.height/255)
      const sky=p.createLinearGradient(0,0,0,180)
      ;['#393659','#e7777a','#ffd388'].forEach((v,i)=>sky.addColorStop(i/2,v))
      p.fillStyle=sky;p.fillRect(0,0,230,255)
      p.fillStyle='#fff1bd';p.beginPath();p.arc(145,112,33,0,7);p.fill()
      for(let j=0;j<3;j++){
        p.fillStyle=['#775370','#493a5d','#1e263f'][j]
        for(let x=0;x<230;x+=2)p.fillRect(x,Math.round(75+15*j+10*Math.sin(x/24+4*j)+6*Math.cos(x/11+j))*2,2,255)
      }
      return c.toDataURL('image/jpeg').split(',')[1]
    })()`)
    return Buffer.from(src,'base64')
  }
  const thumb=await landscape(230,255), original=await landscape(959,1064)
  const shapes = [[480,100],[100,480],[240,240]]
  const samples = new Map()
  for (const [w,h] of shapes) samples.set(`/${board}/thumb/${w}x${h}.jpg`, await landscape(w,h))
  protocol.handle('chan-media',req=>new Response(samples.get(new URL(req.url).pathname) ?? (req.url.includes('/src/')?original:thumb),{headers:{'Content-Type':'image/jpeg','Access-Control-Allow-Origin':'*'}}))
  const downloadDir=join(profile,'downloads')
  let downloads=0,dialogs=0,choices=0
  if(!before){
    mkdirSync(downloadDir)
    const { createDownloads }=require('../dist-electron/electron/downloads.js')
    const client=createDownloads(profile,profile,async url=>{
      assert.equal(url.href,'https://1500chan.org/pc/src/'+server)
      downloads++
      return new Response(original,{headers:{'Content-Type':'image/jpeg','Access-Control-Allow-Origin':'*'}})
    },{async choose(){choices++; return downloadDir},async saveAs(){dialogs++}})
    respond('download-media',client.save)
    respond('download-folder',client.folder)
  }
  const sizes=[[1920,1080],[1250,800],[690,650]]
  const metrics={}
  async function shot(name){
    await wait(200)
    const img=await wc.capturePage()
    assert.deepEqual(Object.values(img.getSize()),win.getContentSize())
    writeFileSync(join(output,name+'.png'),img.toPNG())
    if(!before)assert.deepEqual(await js(`[...document.querySelectorAll('.manager,.panel:not([hidden]),.toolbar,.catalog-pane-scroll,.catalog-view,.post,.event-row,.notification-popover,.media-caption')].filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className)`),[])
  }
  async function spacing(){
    const result=await js(`(()=>{
      const list=panel.querySelector('.catalog.list'),slots=[...list.children]
      const rects=slots.map(el=>el.firstChild.getBoundingClientRect())
      const gap=parseFloat(getComputedStyle(list).rowGap)
      const gaps=rects.slice(1).map((r,i)=>r.top-rects[i].bottom)
      return {count:rects.length,first:rects[0].height,pitch:rects[1].top-rects[0].top,
        rowEnd:getComputedStyle(slots[0]).gridRowEnd,gap,firstGap:gaps[0],maxError:Math.max(...gaps.map(v=>Math.abs(v-gap)))}
    })()`)
    if(!before){assert.equal(result.gap,6);assert.equal(result.maxError,0)}
    return result
  }
  const main='.panel:not([hidden]) ', tab='.tab:first-child .tab-label', thread='.tab:nth-child(2) .tab-label'
  const sel=n=>'#post-'+(id+n)
  const bell='[aria-label="Notificações"]'
  const marker="$('.unread-marker')?.closest('article')?.id"
  const geometry=()=>js(`[3,4,5].map(n=>{const r=$('#post-'+(${id}+n)).getBoundingClientRect();return [r.top,r.height]})`)
  const set=(k,v)=>js(`localStorage.setItem("chan.v2.${k}",${JSON.stringify(JSON.stringify(v))})`)
  const seed=async()=>{
    for(const [k,v] of Object.entries({tabs:[{board},{board,threadId:id},...(focusOnly ? [{board,threadId:id+500}] : [])],active:'pc:',interval:0,'catalog-interval':0,
      'catalog-board':'b',catalog:{sort:'activity',layout:'grid',size:210},'catalog-side-preferences':{sort:'activity',layout:'list',size:210},
      positions:{['pc:'+id]:{top:0,seen:[id,id+1,id+2]}},inbox:{items,seen:[],bells:[]}}))await set(k,v)
    wc.reload()
    await until("panel?.querySelector('.grid .card') && $('.catalog-pane .list .card')")
    await wait(300)
  }
  win.setContentSize(...sizes[0])
  await win.loadFile(join(__dirname,'../dist/index.html'))
  await until("$('.card')")
  if(focusOnly){
    win.setContentSize(1250,800)
    const pointer = async selector => {
      const [x,y] = await js(`(()=>{const el=$(${JSON.stringify(selector)}); el.scrollIntoView({block:'nearest'});
        const r=el.getBoundingClientRect(); return [Math.round(r.left+r.width/2),Math.round(r.top+r.height/2)]})()`)
      wc.sendInputEvent({type:'mouseMove',x,y})
      wc.sendInputEvent({type:'mouseDown',button:'left',x,y,clickCount:1})
      wc.sendInputEvent({type:'mouseUp',button:'left',x,y,clickCount:1})
      await wait(130)
    }
    const outline = selector => js(`getComputedStyle($(${JSON.stringify(selector)})).outlineStyle`)
    const frameStyle = selector => js(`(()=>{const s=getComputedStyle($(${JSON.stringify(selector)}));
      return [s.outlineStyle,s.border,s.boxShadow]})()`)
    const checkClick = async (selector, unchanged = false) => {
      const before = unchanged && await frameStyle(selector)
      await pointer(selector)
      assert.equal(await outline(selector),'none',selector)
      if(unchanged) assert.deepEqual(await frameStyle(selector),before,selector)
    }
    const key = async keyCode => {
      wc.sendInputEvent({type:'keyDown',keyCode})
      wc.sendInputEvent({type:'keyUp',keyCode})
      await wait(100)
    }
    const themes = [...readFileSync(join(__dirname,'../src/renderer/themes.ts'),'utf8').matchAll(/^  theme\('([^']+)'/gm)]
      .map(([,theme])=>theme)
    const visualThemes = ['sapodesk','yotsuba']
    const neutralFocus = () => js(`(()=>{
      const s=getComputedStyle(document.activeElement)
      return s.outlineStyle==='solid' && ['rgb(170, 170, 170)','rgb(98, 98, 98)'].includes(s.outlineColor)
    })()`)
    for(const theme of themes){
      if(visualThemes.includes(theme)) continue
      await set('theme',theme)
      await set('theme-entire',true)
      await seed()
      assert.equal(await js("document.documentElement.dataset.theme"),theme)
      await checkClick('.sidebar-catalog-controls select',true)
      await key('Escape')
      await key('Tab')
      assert.ok(await neutralFocus(),theme)
    }
    for(const theme of visualThemes){
      await set('theme',theme)
      await set('theme-entire',true)
      await seed()
      await checkClick('.sidebar-catalog-controls select',true)
      await key('Escape')
      assert.ok(await js("document.activeElement.matches('.sidebar-catalog-controls select')"))
      assert.equal(await outline('.sidebar-catalog-controls select'),'none')
      await shot('foco-'+theme+'-seletor')
      await checkClick(thread)
      await until("panel?.querySelector('.post')")
      const postFrame = await frameStyle(main+'.post')
      await checkClick(main+'.post .comment')
      assert.deepEqual(await frameStyle(main+'.post'),postFrame)
      await shot('foco-'+theme+'-post')
      const author = main+'.post .author-id'
      const originalBackground = await js("getComputedStyle(panel.querySelector('.post')).backgroundColor")
      await checkClick(author)
      assert.equal(await js("panel.querySelector('.post .author-id').ariaPressed"),'true')
      assert.notEqual(await js("getComputedStyle(panel.querySelector('.post')).backgroundColor"),originalBackground)
      assert.deepEqual(await frameStyle(main+'.post'),postFrame)
      await shot('foco-'+theme+'-autor-destacado')
      await checkClick(author)
      assert.equal(await js("panel.querySelector('.post .author-id').ariaPressed"),'false')
      assert.notEqual(await js("getComputedStyle($('.tab.selected')).boxShadow"),'none')
      await js("panel.querySelector('.composer-heading').scrollIntoView({block:'center'})")
      if(await js("panel.querySelector('.composer-heading button').ariaExpanded==='false'"))
        await pointer(main+'.composer-heading button')
      await until("panel.querySelector('.composer-inline .compose-text')")
      await checkClick(main+'.composer-inline .subject-field input',true)
      await checkClick(main+'.composer-inline .compose-text',true)
      assert.ok(await js("document.activeElement.matches('.compose-text')"))
      await key('Left')
      await key('Escape')
      assert.ok(await js("document.activeElement.matches('.compose-text')"))
      assert.equal(await outline(main+'.composer-inline .compose-text'),'none')
      await shot('foco-'+theme+'-clique')
      await key('Tab')
      assert.ok(await neutralFocus(),theme)
      await shot('foco-'+theme+'-teclado')
      await pointer(main+'.composer-inline [aria-label="Outros formatos"]')
      await until("$('.action-menu button')")
      assert.equal(await outline('.action-menu button'),'none')
      await shot('foco-'+theme+'-menu')
    }
    await key('Escape')
    await pointer(main+'.composer-inline [aria-label="/b/ folder"]')
    await until("$('.folder-picker .picker-tile')")
    await pointer('.folder-picker [data-directory]')
    const firstFile = '.folder-picker [data-path="Subpasta/amostra0.txt"]'
    await until(`$('${firstFile}')`)
    await checkClick(firstFile,true)
    assert.equal(await js(`$('${firstFile}').ariaPressed`),'true')
    assert.ok(await js(`(()=>{
      const tiles=[...document.querySelectorAll('.folder-picker .picker-tile')].map(tile=>tile.getBoundingClientRect())
      const nextRow=tiles.find(tile=>tile.top>tiles[0].top)
      return nextRow?.top>=tiles[0].bottom
    })()`))
    await shot('foco-seletor-folder')
    await key('Escape')
    await click(main+'.composer-inline [aria-label="/b/ folder"]')
    await until(`$('${firstFile}')`)
    await pointer(firstFile)
    await js(`(()=>{const el=$('.folder-picker input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'amostra');
      el.dispatchEvent(new Event('input',{bubbles:true})); $('.folder-picker .picker-grid').scrollTop=500})()`)
    assert.ok(await js("$('.folder-picker input').value && $('.folder-picker .picker-grid').scrollTop>0"))
    await click('.tab:nth-child(3) .tab-label')
    await until("panel.querySelector('.composer-heading button')")
    if(await js("panel.querySelector('.composer-heading button').ariaExpanded==='false'"))
      await click(main+'.composer-heading button')
    await click(main+'.composer-inline [aria-label="/b/ folder"]')
    await until("$('.folder-picker [data-directory]')")
    assert.deepEqual(await js(`[$('.folder-picker [aria-current=location]').textContent,$('.folder-picker input').value,
      $('.folder-picker .picker-grid').scrollTop,!!$('.folder-picker .picker-tile[aria-pressed=true]')]`),['/b/ folder','',0,false])
    await click('.folder-picker [aria-label="Voltar aos anexos"]')
    await pointer('[aria-label="Editor de mídia"].rail-tool')
    await until("$('.media-editor:not([hidden]) .me-drop .secondary:last-child')")
    await pointer('.media-editor:not([hidden]) .me-drop .secondary:last-child')
    await checkClick('.media-editor:not([hidden]) .me-drop button:last-child')
    assert.equal(await outline('.media-editor:not([hidden])'),'none')
    await shot('foco-editor')
    await pointer('[aria-label="Fechar editor"]')
    await pointer('.rail-tool[aria-label="/b/ folder"]')
    await until("$('.library:not([hidden]) .fm-scroll')")
    await checkClick('.library [aria-label="Filtrar"]')
    await checkClick('.library [aria-label="Filtrar esta pasta"]')
    await checkClick('.library .fm-scroll')
    await shot('foco-folder')
    console.log('Foco por clique e teclado verificado',output)
    app.exit(0)
    return
  }
  for(const [w,h] of sizes){
    win.setContentSize(w,h)
    await seed()
    await shot(w+'-grade')
    await click(main+'[aria-label="Lista"]')
    metrics[w]=await spacing()
    console.log(w,metrics[w])
    await shot(w+'-lista')
    if(!before){
      assert.equal(await js(`panel.querySelector('[data-thread="${id+2500}"]').innerText.split('#${id+2500}').length`),2)
      await until("panel.querySelector('.youtube-cover img')?.naturalWidth")
      assert.ok(await js("$('.sidebar-catalog-controls select').offsetWidth >= 120"))
    }
    await click(bell)
    if(!before) {
      await shot(w+'-sino')
      await click('.notification-all')
    }
    await until("$('.notifications .event-row')")
    await shot(w+'-central')
    await click(thread)
    await until(`$('${sel(47)}')`)
    if(await js(`panel.querySelector('.composer-heading button')?.ariaExpanded==='true'`))await click(main+'.composer-heading button')
    await wait(300)
    await shot(w+'-leitor')
    metrics[w].marker=await js(marker)
    metrics[w].posts=await geometry()
    metrics[w].thumbnail=await js(`[...['offsetWidth','offsetHeight']].map(k=>$('${sel(3)} img')[k])`)
    await js(`panel.scrollTop+= $('${sel(3)}').getBoundingClientRect().top-panel.querySelector('.toolbar').getBoundingClientRect().bottom-8`)
    await shot(w+'-anexos')
    metrics[w].scrolled=await js(marker)
    metrics[w].change=await js(`(()=>{const m=$('.unread-marker'),p=m.closest('article'),height=p.offsetHeight
      m.style.display='none';const diff=height-p.offsetHeight;m.style.display='';return diff})()`)
    writeFileSync(join(output,'medidas.json'),JSON.stringify(metrics,null,2))
    if(!before){
      assert.equal(metrics[w].marker,'post-'+(id+3))
      assert.equal(metrics[w].scrolled,metrics[w].marker)
      assert.equal(metrics[w].change,0)
      assert.deepEqual(metrics[w].thumbnail,[230,255])
      assert.deepEqual(await js(`(()=>{const line=$('.unread-marker'),r=line.getBoundingClientRect(),p=line.parentElement.getBoundingClientRect()
        return [r.height,r.width===p.width,r.bottom<=p.top,getComputedStyle(line).pointerEvents,
          getComputedStyle(line).backgroundColor===getComputedStyle($('.tab.selected .unread-count')).backgroundColor]})()`),[1,true,true,'none',true])
      assert.equal(await js(`$('${sel(5)} .attachment:first-child').querySelectorAll('.file-download').length`),1)
      if(w>690){
        assert.ok(await js(`$('${sel(3)} .media-caption').offsetHeight`)<=22)
        assert.equal(await js(`new Set([...$('${sel(5)}').querySelectorAll('.media-frame')].map(el=>el.getBoundingClientRect().top)).size`),1)
      }
      assert.equal(await js(`$('${sel(5)} .attachment:last-child .file-details button').title.endsWith('horizonte.jpg')`),true)

    }
  }
  if(!before){
    const menuAction=async label=>{
      await js(`[...document.querySelectorAll('.menu-action')].find(el=>el.textContent.endsWith('${label}')).click()`)
      await wait(150)
    }
    const markRead=async()=>{
      await js("$('.tab.selected').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))")
      await until("$('.context-popup')")
      await menuAction('Marcar fio como lido')
      assert.equal(await js(marker),undefined)
      assert.equal(await js("$('.tab.selected .unread-count')"),null)
    }
    const storage=k=>js(`JSON.parse(localStorage.getItem('chan.v2.${k}'))`)
    const scroll=()=>js('panel.scrollTop')
    const search=async query=>{
      await js(`(()=>{const el=panel.querySelector('input[type=search]')
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'${query}')
        el.dispatchEvent(new Event('input',{bubbles:true}))})()`)
      await wait(120)
    }
    const key=async name=>{
      wc.sendInputEvent({type:'keyDown',keyCode:name})
      wc.sendInputEvent({type:'keyUp',keyCode:name})
      await wait(120)
    }
    const beforeMark=await geometry(), beforeScroll=await scroll()
    await js("$('.unread-marker').style.display='none'")
    await wait(80)
    assert.deepEqual(await geometry(),beforeMark)
    assert.equal(await scroll(),beforeScroll)
    await js("$('.unread-marker').style.display=''")
    await wait(80)
    assert.deepEqual(await geometry(),beforeMark)
    assert.equal(await scroll(),beforeScroll)
    await markRead()
    for (const [i,[top,height]] of (await geometry()).entries()) {
      assert.ok(Math.abs(top-beforeMark[i][0])<1)
      assert.equal(height,beforeMark[i][1])
    }
    // A retirada do botão de não lidos pode mudar a altura da barra estreita.
    // A geometria dos posts confirma que a leitura ficou ancorada.
    assert.equal((await storage('positions'))['pc:'+id].seen.includes(id+47),true)
    await shot('690-em-dia')
    await click(tab)
    assert.equal((await spacing()).count,48)
    await search('Paisagens')
    assert.equal((await spacing()).count,4)
    await search('')
    await click(main+'[aria-label="Grade"]')
    await until("panel.querySelector('.grid .card-slot')")
    assert.match(await js("getComputedStyle(panel.querySelector('.grid .card-slot')).gridRowEnd"),/^span /)
    assert.equal(await js("!!panel.querySelector('.catalog-view input[type=range]')"),false)
    await click(main+'[aria-label="Opções do catálogo"]')
    assert.equal(await js("document.querySelectorAll('.action-menu input[type=range]').length"),1)
    await key('Escape')
    win.setContentSize(1250,800)
    await until("panel.querySelector('.catalog-view input[type=range]')")
    await click(main+'[aria-label="Opções do catálogo"]')
    assert.equal(await js("document.querySelectorAll('.action-menu input[type=range]').length"),0)
    await key('Escape')
    await click(main+'[aria-label="Lista"]')
    await spacing()
    await click('[aria-label="Configurações"]')
    await until("$('.download-folder')?.textContent.includes('sapo-desk-')")
    await click('.download-folder + .compact-controls button')
    await until("$('.download-folder').textContent.endsWith('downloads')")
    assert.equal(choices,1)
    await click('[aria-label="Configurações"]')
    await set('positions',{})
    await set('catalog-interval-last',30)
    await set('interval-last',15)
    wc.reload()
    await until("panel?.querySelector('.catalog.list .card')")
    await spacing()
    assert.equal(await js("$('.catalog-board-selector strong').innerText"),'/b/')
    assert.equal(await js("document.querySelectorAll('.notification-bell').length"),1)
    await click(bell)
    assert.equal(await js("$('.bell-count').innerText"),'2')
    assert.equal(await js("document.activeElement.innerText"),'Todas')
    await key('Tab')
    assert.equal(await js("document.activeElement.innerText"),'Não lidas')
    await key('Space')
    assert.equal(await js("document.querySelectorAll('.recent-event').length"),2)
    assert.equal(await js("$('.notification-popover input')"),null)
    await key('Escape')
    assert.equal(await js("document.activeElement === $('.notification-bell')"),true)
    const watch=main+'.contextual-bell'
    assert.equal(await js(`$('${watch}').ariaLabel`),'Acompanhar novos fios na board')
    await click(watch)
    assert.equal(await js(`$('${watch}').ariaPressed`),'true')
    assert.deepEqual((await storage('inbox')).bells.map(b=>b.target),[{board}])
    await click(bell)
    await js("$('.catalog-pane').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))")
    await until("!$('.notification-popover')")
    await click(bell)
    await click('.recent-event')
    await until("document.activeElement.id === 'post-"+(id+4)+"'")
    assert.equal(await js("$('.bell-count').innerText"),'1')
    assert.equal(await js(marker),undefined,'primeira visita sem histórico')
    assert.equal(await js(`$('${watch}').ariaPressed`),'false')
    assert.equal(await js(`$('${watch}').ariaLabel`),'Acompanhar novas respostas no fio')
    await click(watch)
    assert.equal(await js(`$('${watch}').ariaPressed`),'true')
    await click(bell)
    await shot('1250-sino-fio')
    await click('.notification-popover header .text-link')
    assert.equal(await js("$('.bell-count')"),null)
    assert.equal((await storage('inbox')).bells.length,2)
    await click('.notification-all')
    await click(bell)
    assert.equal(await js("$('.notification-popover input')"),null)
    await key('Escape')
    await click(thread)
    await js("panel.scrollTop=0")
    await wait(120)
    await markRead()
    const photo=sel(3)
    await click(photo+' .file-download')
    await until(`!$('${photo} .file-download').disabled`)
    assert.deepEqual(readdirSync(downloadDir),['exemplo.jpg'])
    assert.deepEqual(readFileSync(join(downloadDir,'exemplo.jpg')),original)
    assert.notDeepEqual(thumb,original)
    assert.equal(downloads,1)
    assert.equal(choices,1)
    assert.equal(dialogs,0)
    assert.equal(await js(`$('${photo} .media-button').ariaExpanded`),'false')
    await click(photo+' .file-details .file-download')
    await until(`!$('${photo} .file-download').disabled`)
    assert.deepEqual(readFileSync(join(downloadDir,'exemplo (1).jpg')),original)
    assert.equal(downloads,2)
    assert.equal(dialogs,0)
    await click(photo+' .media-caption .icon-button')
    await menuAction('Salvar como…')
    assert.equal(dialogs,1)
    await click(photo+' .file-hide')
    await until(`!$('${photo} .media-button')`)
    await click(photo+' .attachments > button')
    await click(photo+' .media-button')
    await until(`$('${photo} .expanded .original-image')`)
    assert.equal(downloads,2)
    assert.equal(dialogs,1)
    console.log('Download por clique',original.length,'bytes. Colisão, menu, ocultação e expansão OK')

    // Avançar o relógio antes de reativar o agendador real. Não disparar o refresh manual.
    const advance=()=>js('(()=>{const now=Date.now; Date.now=()=>now()+31000})()')
    const auto=async()=>{
      await advance()
      await click(main+'.auto-update')
      await until("panel.querySelector('.auto-update').ariaPressed==='true'")
    }
    const stop=()=>click(main+'.auto-update')
    const expected=await scroll(), previousCalls=calls
    replies.push(post(48,'Primeira novidade.'),post(49,'Segunda novidade.'))
    await auto()
    await until(`$('${sel(49)}')`)
    assert.equal(calls,previousCalls+1)
    assert.equal(await js(marker),sel(48).slice(1))
    assert.equal(await scroll(),expected)
    assert.ok(await js(`!!$('${photo} .expanded .original-image')`))
    await stop()
    replies.push(post(50,'Mais uma.'))
    await auto()
    await until(`$('${sel(50)}')`)
    assert.equal(await js(marker),sel(48).slice(1))
    assert.equal(await js("$('.tab.selected .unread-count').textContent"),'3')
    await stop()
    await click(tab)
    const count=catalogs
    await auto()
    await until("panel.querySelector('.card-stats').innerText.includes('50 resp.')")
    assert.equal(catalogs,count+1)
    await spacing()
    await stop()
    await click(thread)
    assert.equal(await js(marker),sel(48).slice(1))
    await click(main+'[aria-label="Próximo post não lido"]')
    await until("!$('.unread-marker') && !$('.tab.selected .unread-count')")
    assert.equal(await js('document.activeElement.id'),sel(48).slice(1))

    // Esperar a gravação adiada da leitura anterior antes de injetar outro histórico.
    await until("JSON.parse(localStorage.getItem('chan.v2.positions'))['pc:"+id+"'].seen.includes("+(id+50)+")")
    // Reabrir pelo histórico. Uma ramificação fora de ordem não pode indicar
    // que todas as respostas subsequentes são novas.
    await set('positions',{['pc:'+id]:{top:0,seen:[id,id+1,id+2]}})
    wc.reload()
    await until(`$('${sel(50)}') && $('.unread-marker')`)
    assert.equal((await storage('inbox')).bells.length,2)
    await click('.tree-checkbox input')
    assert.equal(await js(marker),photo.slice(1))
    await click(sel(2)+' .branch-toggle')
    assert.equal(await js(marker),undefined)
    assert.equal(await js(`$('${photo}')`),null)
    await click(sel(2)+' .branch-toggle')
    assert.equal(await js(marker),photo.slice(1))
    replies[9].comment=[{text:'>>'+(id+1),quote:{board,threadId:id,postId:id+1}}]
    await click(main+'[aria-label="Atualizar"]')
    await until("!$('.unread-marker')")
    await click('.tree-checkbox input')
    assert.equal(await js(marker),photo.slice(1))
    await click(photo+' .post-actions .icon-button')
    await menuAction('Ocultar post')
    assert.equal(await js(marker),undefined)
    assert.equal(await js(`$('${photo} .attachment')`),null)
    await click('[aria-label="Ocultos"]')
    await until("$('.hidden-item-details')")
    const hiddenText=await js("$('.hidden-item-details').innerText")
    assert.ok(hiddenText.includes('/pc/ · Resposta #'+(id+3)))
    assert.ok(hiddenText.includes(title))
    assert.ok(hiddenText.includes('Aqui vai um exemplo'))
    await until("$('.saved-item > img')?.naturalWidth")
    await click('.saved-item .secondary')
    await click(thread)
    assert.equal(await js(marker),photo.slice(1))
    const seen=(await storage('positions'))['pc:'+id].seen
    const first=replies.find(r=>!seen.includes(r.id))
    await click('.tab.selected .tab-close')
    await click('.reopen-tab')
    await until("$('.unread-marker')")
    assert.equal(await js(marker),'post-'+first.id)
    replies.splice(replies.indexOf(first),1)
    await click(main+'[aria-label="Atualizar"]')
    await until("$('#post-"+first.id+"').classList.contains('removed-post')")
    assert.equal(await js("$('#post-"+first.id+" .removed-label').textContent"),'Apagado')
    // Trocar/fechar antes dos 200 ms de repouso, sem depender de um timer.
    const move = async top => {
      await js(`(async()=>{panel.scrollTop=${top}; await new Promise(requestAnimationFrame)})()`)
      assert.equal(await scroll(),top)
    }
    await move(660)
    await click(tab)
    assert.equal((await storage('positions'))['pc:'+id].top,660)
    await click(thread)
    assert.equal(await scroll(),660)
    await move(980)
    const savedAnchor=await js(`(()=>{
      const edge=panel.querySelector('.toolbar').getBoundingClientRect().bottom
      const post=[...panel.querySelectorAll('.post')].find(node=>node.getBoundingClientRect().bottom>edge)
      return {id:post.id,offset:post.getBoundingClientRect().top-panel.getBoundingClientRect().top}
    })()`)
    wc.reload()
    // A cópia da resposta apagada só permanece enquanto o fio está aberto.
    await until(`panel?.scrollTop>0 && Math.abs($('#${savedAnchor.id}')?.getBoundingClientRect().top -
      panel.getBoundingClientRect().top - (${savedAnchor.offset}))<1`)
    await click('.tab.selected .tab-close')
    const closedPosition=(await storage('positions'))['pc:'+id]
    assert.equal(closedPosition.top,0)
    assert.equal(closedPosition.anchor,undefined)
    assert.ok(closedPosition.seen.includes(id+1))
    await click('.reopen-tab')
    await until(`panel?.querySelector('${sel(2)}')`)
    assert.equal(await scroll(),0)
    await click(tab)
    await click(main+'[aria-label="Grade"]')
    await move(520)
    await js(`(async()=>{$('.catalog-pane-scroll').scrollTop=380; await new Promise(requestAnimationFrame)})()`)
    wc.reload()
    await until("panel?.querySelector('.grid .card') && $('.sidebar-cards .card')")
    await until("panel.scrollTop===520 && $('.catalog-pane-scroll').scrollTop===380")
    assert.equal((await storage('positions'))['pc:'].top,520)
    assert.equal((await storage('catalog-scrolls')).b,380)
    console.log('Posições preservadas na troca e recarga, descartadas ao fechar')

    replies[1].attachments=shapes.map(([w,h])=>({...file,url:file.url+'?shape='+w,thumbnail:
      `chan-media://1500chan/${board}/thumb/${w}x${h}.jpg`, width:w,height:h,thumbnailWidth:w,thumbnailHeight:h}))
    replies[0].comment=[{text:'>>'+(id+2),quote:{board,threadId:id,postId:id+2}}]
    await click(thread)
    await click(main+'[aria-label="Atualizar"]')
    const quote=sel(1)+' .comment .quote'
    await until(`$('${quote}')`)
    for(const [w,h] of [sizes[1],sizes[2]]){
      win.setContentSize(w,h)
      await js(`(()=>{const q=$('${quote}'); q.scrollIntoView({block:'center'}); q.focus({preventScroll:true})})()`)
      await until("[...document.querySelectorAll('.quote-preview .media-button img')].filter(img=>img.naturalWidth).length===3")
      const layout=await js(`(()=>{
        const popup=$('.quote-preview'), bounds=popup.getBoundingClientRect()
        const rect=el=>{const {x,y,width,height}=el.getBoundingClientRect();return {x,y,width,height}}
        return {bounds:rect(popup),viewport:[innerWidth,innerHeight],overflow:popup.scrollWidth-popup.clientWidth,
          media:[...popup.querySelectorAll('.media-button img')].map(img=>({image:rect(img),button:rect(img.parentElement),
            frame:rect(img.closest('.media-frame')),ratio:img.naturalWidth/img.naturalHeight}))}
      })()`)
      assert.equal(layout.overflow,0)
      assert.ok(layout.bounds.x>=0 && layout.bounds.y>=0)
      assert.ok(layout.bounds.x+layout.bounds.width<=layout.viewport[0] && layout.bounds.y+layout.bounds.height<=layout.viewport[1])
      layout.media.forEach(({image,button,frame,ratio},i)=>{
        assert.ok(Math.abs(image.width-image.height*ratio)<0.2,JSON.stringify(layout))
        assert.deepEqual(button,image)
        assert.deepEqual(frame,image)
        for (const {image:other} of layout.media.slice(0,i)){
          assert.ok(image.x>=other.x+other.width || image.y>=other.y+other.height)
        }
      })
      await key('Escape')
      await js(`$('${quote}').blur()`)
    }
    console.log('Prévias panorâmica, vertical e quadrada em duas larguras OK')

    // A sessão pode conter rascunhos para o fio e para o catálogo.
    const draft = body => ({body,subject:'',email:'',flag:'',embed:'',files:[],spoiler:false,noCountry:true})
    await set('drafts',{['pc:'+id]:draft('Rascunho do fio'),'pc:':draft('Rascunho da board')})
    wc.reload()
    await until("panel?.querySelector('.composer-heading')")
    assert.equal(await js("$('.composer-float')"),null)
    const heading=main+'.composer-heading button'
    if(await js(`$('${heading}').ariaExpanded==='false'`)) await click(heading)
    await until("panel?.querySelector('.compose-text')?.value==='Rascunho do fio'")
    await click(heading)
    await move(980)
    await click(tab)
    assert.equal(await js("$('.composer-float')"),null)
    await click(thread)
    assert.equal(await js("$('.composer-float')"),null)
    replies.push(post(51,'Atualização com rascunho guardado.'))
    await auto()
    await until(`$('${sel(51)}')`)
    assert.equal(await js("$('.composer-float')"),null)
    await stop()

    win.setContentSize(1250,800)
    await click(main+'.reader-header .primary')
    await until("$('.quick-reply .compose-text')?.value==='Rascunho do fio'")
    assert.deepEqual(await js("[$('.quick-reply').offsetWidth,$('.quick-reply').offsetHeight]"),[680,440])
    const quick='.quick-reply '
    await js("(async()=>{panel.scrollTop=panel.scrollHeight; await new Promise(requestAnimationFrame)})()")
    await wait(120)
    assert.ok(await js("!!$('.quick-reply')"))
    await move(980)
    await click(quick+'[aria-label="Outros formatos"]')
    assert.deepEqual(await js("[...$('.action-menu').querySelectorAll('button')].map(el=>el.textContent.trim())"),
      ['Código','Greentext','Redtext','Título'])
    await menuAction('Redtext')
    await until("$('.quick-reply .compose-text').value==='<Rascunho do fio'")
    await click(quick+'[aria-label="Opções do compositor"]')
    assert.ok(await js("!$('.action-menu').textContent.includes('Importar da área de transferência')"))
    await key('Escape')

    let menu
    const popup=Menu.prototype.popup
    Menu.prototype.popup=function(){menu=this}
    try {
      require('../dist-electron/electron/text-menu.js').installTextMenu(win)
      const [x,y]=await js(`(()=>{
        const comment=panel.querySelector('.original-post .comment')
        comment.scrollIntoView({block:'center'})
        const selection=window.getSelection()
        selection.selectAllChildren(comment)
        const r=selection.getRangeAt(0).getBoundingClientRect()
        return [Math.round(r.x+6),Math.round(r.y+r.height/2)]
      })()`)
      wc.sendInputEvent({type:'mouseDown',button:'right',x,y,clickCount:1})
      wc.sendInputEvent({type:'mouseUp',button:'right',x,y,clickCount:1})
      for(let i=0;!menu&&i<30;i++) await wait(40)
      assert.deepEqual(menu?.items.map(item=>[item.label,item.enabled]),[['Copiar',true]])
      await js("window.getSelection().removeAllRanges()")
      for(const field of ['.subject-field input','.compose-text']){
        const [x,y]=await js(`(()=>{const r=$('${quick+field}').getBoundingClientRect();return [Math.round(r.x+10),Math.round(r.y+8)]})()`)
        menu=undefined
        wc.sendInputEvent({type:'mouseDown',button:'right',x,y,clickCount:1})
        wc.sendInputEvent({type:'mouseUp',button:'right',x,y,clickCount:1})
        for(let i=0;!menu&&i<30;i++) await wait(40)
        assert.deepEqual(menu?.items.filter(item=>item.type!=='separator').map(item=>item.label),
          ['Desfazer','Refazer','Recortar','Copiar','Colar','Selecionar tudo'])
      }
      await js("(()=>{const el=$('.quick-reply .compose-text');el.focus();el.setSelectionRange(el.value.length,el.value.length)})()")
      await wc.insertText('!')
      await until("$('.quick-reply .compose-text').value.endsWith('!')")
      const shortcut=async keyCode=>{
        wc.sendInputEvent({type:'keyDown',keyCode,modifiers:['control']})
        wc.sendInputEvent({type:'keyUp',keyCode,modifiers:['control']})
        await wait(80)
      }
      await shortcut('Z')
      assert.equal(await js("$('.quick-reply .compose-text').value"),'<Rascunho do fio')
      await shortcut('Y')
      assert.equal(await js("$('.quick-reply .compose-text').value"),'<Rascunho do fio!')
      await shortcut('A')
      assert.equal(await js("$('.quick-reply .compose-text').selectionEnd"),'<Rascunho do fio!'.length)
    } finally { Menu.prototype.popup=popup }

    let pasted=false
    respond('image-import',(_,sources)=>{
      pasted=sources[0].name==='imagem.png' && sources[0].bytes.byteLength===3
    })
    await js(`(()=>{
      const data=new DataTransfer()
      data.items.add(new File(['PNG'],'imagem.png',{type:'image/png'}))
      $('.quick-reply .compose-text').dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}))
    })()`)
    for(let i=0;!pasted&&i<30;i++) await wait(40)
    assert.ok(pasted)
    assert.equal(await js("$('.quick-reply .compose-text').value"),'<Rascunho do fio!')

    await click(quick+'[aria-label="Minimizar rascunho"]')
    await click(tab)
    await click(thread)
    assert.equal(await js("$('.composer-float')"),null)
    wc.reload()
    await until("panel?.querySelector('.composer-heading')")
    assert.equal(await js("$('.composer-float')"),null)
    assert.equal(await js("panel.querySelector('.composer-heading button').ariaExpanded"),'false')
    assert.equal((await storage('drafts'))['pc:'+id].body,'<Rascunho do fio!')
    const left = '[aria-label="Rolar abas para a esquerda"]'
    const right = '[aria-label="Rolar abas para a direita"]'
    assert.equal(await js(`!!($('${left}') || $('${right}'))`),false)
    await set('tabs', [{board}, {board,threadId:id}, ...Array.from({length:24},(_,i)=>({board,threadId:id+500*(i+1)}))])
    wc.reload()
    await until(`$('${left}')?.disabled && !$('${right}')?.disabled`)
    const tabsLeft = () => js("$('.tabs').scrollLeft")
    await js("$('.tabs').scrollLeft=0")
    const thirdBoundary = await js("$('.tab:nth-child(4)').getBoundingClientRect().left - $('.tabs').getBoundingClientRect().left")
    await click(right)
    await until(`Math.abs($('.tabs').scrollLeft-${thirdBoundary})<=1`)
    await js("$('.tabs').dispatchEvent(new WheelEvent('wheel',{deltaY:90,bubbles:true,cancelable:true}))")
    assert.ok(await tabsLeft() > thirdBoundary)
    await js("$('.tabs').scrollLeft=$('.tabs').scrollWidth")
    await until(`$('${right}').disabled && !$('${left}').disabled`)
    await click(thread)
    await until("$('.tab.selected').getBoundingClientRect().left >= $('.tabs').getBoundingClientRect().left - 1")
    assert.deepEqual(await js(`['.site-open-global .glyph','.tab-label','.comment'].map(sel=>getComputedStyle($(sel)).userSelect)`),
      ['none','none','auto'])
    console.log('Rolagem e seleção na barra de abas OK')
    console.log('Menu nativo, atalhos, colagem de mídia e visibilidade do formulário OK')
    console.log('Retomada, árvore, atualizações, busca, reinício, teclado e notificações OK')
  }
  console.log('Electron mesa OK',output)
  app.exit(0)
}).catch(error=>{console.error(error,output);app.exit(1)})
