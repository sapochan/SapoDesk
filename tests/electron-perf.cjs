// npm run build && node_modules/.bin/electron tests/electron-perf.cjs
// npm run dev -- --benchmark    (mesmo renderer via Vite, com contagem de componentes)
const { app, BrowserWindow, ipcMain, protocol, session, screen } = require('electron')
const { execFileSync } = require('node:child_process')
const { mkdtempSync, readFileSync, readdirSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { setTimeout: wait } = require('node:timers/promises')
const assert = require('node:assert/strict')

// SAPO_CASES=wheel mede a grade de sete colunas com cinco abas.
// SAPO_CASES=covers,boardOne mede capas repetidas (fria e quente) e a Board expandida.
// SAPO_CASES=readerType,board,boardOne,boardThree,boardType,boardDrafts,boardCycles mede a Board e o compositor.
// SAPO_PHYSICAL=1 pede rolagem manual na janela, sem eventos sintéticos.
const native = process.env.SAPO_NATIVE
// SAPO_BACKGROUND=4 mantém quatro fios de mil respostas atrás da grade.
const background = process.env.SAPO_BACKGROUND === undefined ? undefined : Number(process.env.SAPO_BACKGROUND)
if (background !== undefined && (!native || !Number.isInteger(background) || background<0 || background>9)) {
  throw Error('SAPO_BACKGROUND exige SAPO_NATIVE e de 0 a 9 fios')
}
const sizes = { small:[1250,800], desktop:[1896,1030], large:[1920,1080], fullscreen:[1920,1080] }
if (native && !Object.hasOwn(sizes,native)) throw Error('SAPO_NATIVE inválido')
const wheelOnly = !!native || process.env.SAPO_CASES === 'wheel'
const manual = wheelOnly && process.env.SAPO_PHYSICAL === '1'
const [width,height] = sizes[native || (wheelOnly?'desktop':'small')]
const profile = mkdtempSync(join(tmpdir(), 'sapo-perf-'))
app.setPath('userData', profile)
protocol.registerSchemesAsPrivileged([{ scheme: 'chan-media', privileges: {
  standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true,
} }])
const dev = process.argv.includes('--vite-dev')
const origin = dev && 'http://127.0.0.1:' + Number(process.argv.find(a => a.startsWith('--vite-port=')).split('=')[1])
const output = join(profile, 'metrics.json')
const board = 'pc'
const id = 17000000
let size, media, calls, requests, transferred, catalogCase, boardCase
const coverIds=new Set()
let coverTrace=[]
const boards=['b','pc','c','a','g','x','v','mod','mu','tv']

function catalogFixture(code) {
  // Textos e arquivos locais com variação de altura, formato e comprimento.
  const list=Array.from({length:250},(_,i)=>{
    const tid=id+boards.indexOf(code)*1000000+i*2000
    const op=post(tid,0)
    op.subject=i%3?'':'Assunto '+i
    op.comment=[{text:('Mensagem de teste '+i+' ').repeat(1+(i*13)%22)}]
    if(catalogCase.covers){
      // Dez cartões vizinhos por ID. Ao rolar, novas capas entram na área visível.
      op.attachments=[]
      op.embedded=true
      op.embed={provider:'youtube',id:'SapoVideo'+String(Math.floor(i/10)).padStart(2,'0')}
    } else if(i%10===9) op.attachments=[]
    else {
      const type=i%5===0?'gif':i%3?'jpg':'png'
      const name=tid+'-'+catalogCase.key+'.'+type
      op.attachments=[{...op.attachments[0],name,format:type,
        thumbnail:'chan-media://1500chan/'+code+'/thumb/'+name,
        url:'chan-media://1500chan/'+code+'/src/'+name}]
    }
    return {board:code,id:tid,op,replies:i*31%500,attachmentCount:i%23,activity:1000-i}
  })
  if(catalogCase.updated) {
    const bump=list.splice(210,1)[0]
    list.unshift({...bump,activity:2000,replies:bump.replies+1})
  }
  return list
}
const post = (tid, i) => {
  const ext = i % 2 ? 'jpg' : 'gif'
  const name = (tid + i) + '.' + ext
  const attachments = media && (!boardCase || i%21===0) ? [{ name, format:ext, kind:'image', width:480, height:270,
    thumbnailWidth:240, thumbnailHeight:135, url:'chan-media://1500chan/pc/src/'+name,
    thumbnail:'chan-media://1500chan/pc/thumb/'+name }] : []
  const comment = [{text:'Leitura de teste. '.repeat(2 + i % 10)}]
  if (i && i % 4 === 0) comment.unshift({text:'>>'+(tid+i-1)+' ', quote:{board,threadId:tid,postId:tid+i-1}})
  return {id:tid+i, author:'Anônimo', authorId:['86dfc1','5b92ea','d58c75'][i%3],
    timestamp:1798540000000+i*1000, subject:i?'':'Fio '+tid, comment, attachments}
}
const fixtures = {
  discover:()=>({boards:boards.map(code=>({code,name:code})),source:'navigation'}),
  'session-state':()=>({state:'ok',revision:0}),
  'deletion-password-settings':()=>({ secure: false, defaultPassword: 'none' }), 'library-status':()=>({configured:false}),
  'download-folder':()=>'', 'media-status':()=>undefined,
  'board-page':(_,page)=>({board,page,hasNext:false,threads:Array.from({length:10},(_,i)=>{
    const tid=id+i*2000
    return {thread:{board,id:tid,op:post(tid,0),replies:Array.from({length:5},(_,j)=>post(tid,size-4+j))},totalReplies:size}
  })}),
  thread:(_,tid)=>({board,id:tid,op:post(tid,0),replies:Array.from({length:size},(_,i)=>post(tid,i+1))}),
  catalog:code=>catalogCase?catalogFixture(code):Array.from({length:250},(_,i)=>{
    const tid=id+i*2000
    return {board,id:tid,op:post(tid,0),replies:size,attachmentCount:1,activity:1000-i}
  }),
}
for (const [key,fn] of Object.entries(fixtures)) ipcMain.handle('chan:'+key,(_, ...args)=>{
  calls[key]=(calls[key]||0)+1
  return {ok:true,value:fn(...args)}
})
ipcMain.handle('chan:form-options',()=>boardCase
  ? {ok:true,value:{email:['sage'],flags:[],spoiler:true,embed:true,password:true,files:4,formats:['jpg','gif']}}
  : {ok:false,error:'Offline'})

// Injetado somente na janela do teste. O build de produção não contém instrumentação.
function instrument(seed,traceMount) {
  localStorage.clear()
  for(const [k,v] of Object.entries(seed)) localStorage.setItem('chan.v2.'+k,JSON.stringify(v))
  window.resetSample = () => {
    window.sample={writes:{},commits:0,durations:[],renders:{},rects:0,scans:0,resize:0,tiles:0,spans:0,long:[],bitmaps:0,bitmapMs:0,created:0,revoked:0}
  }
  resetSample()
  if(traceMount){
    window.startMount=()=>{
      const current=window.mount={start:performance.now(),frames:[]}
      let last
      requestAnimationFrame(function tick(now){
        if(current.end!==undefined)return
        if(last!==undefined)current.frames.push(now-last)
        last=now
        requestAnimationFrame(tick)
      })
    }
    startMount()
  }
  window.countRender = name => sample.renders[name]=(sample.renders[name]||0)+1
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber:true, inject:()=>1,
    onCommitFiberRoot(_,root) {
      sample.commits++
      if (root.current.actualDuration >= 0) sample.durations.push(root.current.actualDuration)
    },
  }
  const set=Storage.prototype.setItem
  Storage.prototype.setItem=function(k,v){sample.writes[k]=(sample.writes[k]||0)+1;return set.call(this,k,v)}
  const rect=Element.prototype.getBoundingClientRect, all=Element.prototype.querySelectorAll
  Element.prototype.getBoundingClientRect=function(){sample.rects++;return rect.call(this)}
  Element.prototype.querySelectorAll=function(selector){
    if(selector.includes('[data-')) sample.scans++
    return all.call(this,selector)
  }
  window.ResizeObserver=class extends ResizeObserver {
    constructor(fn){super((entries,observer)=>{
      sample.resize++
      sample.tiles+=entries.filter(e=>e.target.matches('.card')).length
      fn(entries,observer)
    })}
  }
  const setProperty=CSSStyleDeclaration.prototype.setProperty
  CSSStyleDeclaration.prototype.setProperty=function(k,...args){
    if(k==='--card-rows') sample.spans++
    return setProperty.call(this,k,...args)
  }
  const bitmap=window.createImageBitmap
  window.createImageBitmap=async (...args)=>{
    const start=performance.now()
    const result=await bitmap(...args)
    sample.bitmaps++
    sample.bitmapMs+=performance.now()-start
    return result
  }
  for(const [method,key] of [['createObjectURL','created'],['revokeObjectURL','revoked']]){
    const original=URL[method]
    URL[method]=(...args)=>{sample[key]++;return original(...args)}
  }
  new PerformanceObserver(list=>sample.long.push(...list.getEntries().filter(e=>e.duration>50).map(e=>e.duration)))
    .observe({type:'longtask'})
}

function recordWheel(physical) {
  const duration=physical?45000:3500
  const p=document.querySelector('.panel:not([hidden])')
  p.scrollTop=0
  if(physical){
    const msg=document.createElement('div')
    msg.id='ident'
    msg.style.cssText='position:fixed;top:0;left:0;right:0;background:#f5c55a;color:#111;z-index:9999;text-align:center;padding:10px;font-weight:bold;pointer-events:none'
    document.body.append(msg)
  }
  let last=0,first=0,scrolls=0,inputs=0,max=0,recent=0
  const frames=[],moving=[]
  const onScroll=()=>{scrolls++;max=Math.max(max,p.scrollTop);recent=performance.now()}
  const onWheel=()=>inputs++
  p.addEventListener('scroll',onScroll,{passive:true})
  p.addEventListener('wheel',onWheel,{passive:true})
  resetSample()
  return new Promise(resolve=>{
    function step(time){
      if(!first)first=time
      if(last) {
        frames.push(time-last)
        if(time-recent<150)moving.push(time-last)
      }
      last=time
      const msg=document.getElementById('ident')
      if(msg){
        const text='TESTE LOCAL • role na grade central para baixo e para cima • '+Math.max(0,Math.ceil((duration-time+first)/1000))+' s'
        if(msg.textContent!==text)msg.innerText=text
      }
      if(time-first<duration)return requestAnimationFrame(step)
      p.removeEventListener('wheel',onWheel)
      p.removeEventListener('scroll',onScroll)
      resolve({frames,moving,scrolls,inputs,max,commits:sample.commits,rects:sample.rects,writes:sample.writes,long:sample.long})
    }
    requestAnimationFrame(step)
  })
}

async function exercise(kind, ms, catalog) {
  const frame=()=>new Promise(requestAnimationFrame)
  const pane=document.querySelector(kind==='side'?'.catalog-pane-scroll':'.panel:not([hidden])')
  const tabs=[...document.querySelectorAll('.tab-label')]
  const buttons=[...pane.querySelectorAll('.media-button')].slice(0,3)
  const frames=[],switches=[]
  const height=pane.scrollHeight-pane.clientHeight
  const typing=kind==='boardType' || kind==='readerType'
  if(typing || kind==='boardDrafts' || kind==='boardCycles'){
    const first=pane.querySelector('.board-thread-preview')
    const replies=pane.querySelectorAll('.board-reply')
    const editor=()=>document.querySelector('.composer-float .compose-text')
    const value=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value')
    const expanding=[],collapsing=[]
    let last=await frame()
    for(let n=0;n<(typing?60:kind==='boardDrafts'?20:6);n++){
      const t=performance.now()
      let ready, times=switches
      if(typing){
        const node=editor()
        const next=node.value+'a'
        value.set.call(node,next)
        node.dispatchEvent(new InputEvent('input',{bubbles:true,data:'a',inputType:'insertText'}))
        ready=()=>editor()?.value===next
      } else if(kind==='boardDrafts'){
        const index=(n+1)%2
        replies[index].click()
        ready=()=>editor()?.value==='Rascunho '+index && document.activeElement===editor()
      } else {
        first.querySelector('.board-toggle').click()
        times=n%2?collapsing:expanding
        ready=()=>first.querySelectorAll('.post').length===(n%2?6:1001)
      }
      do {
        const now=await frame()
        frames.push(now-last)
        last=now
        if(performance.now()-t>10000) throw Error('Ação não concluída em '+kind)
      } while(!ready())
      times.push(performance.now()-t)
    }
    return {frames,switches,expanding,collapsing,scrollRange:height}
  }
  const span=Math.min(3600,height)
  const base=(height-span)*(catalog?.region??0.5)
  let n=0, tick=0, last=await frame(), start=last
  while(true){
    const elapsed=last-start
    if(kind==='switch'){
      const t=performance.now()
      const target=tabs[++n%tabs.length]
      target.click()
      while(target.ariaCurrent!=='page'){
        const now=await frame()
        frames.push(now-last)
        last=now
        if(performance.now()-t>10000) throw Error('Troca de aba não concluída')
      }
      switches.push(performance.now()-t)
      if(n>=20) break
    } else {
      if(elapsed>=ms) break
      if(kind==='expand'){
        if(elapsed>=tick){buttons.forEach(button=>button.click()); tick+=260}
      } else if(kind!=='idle'){
        if(kind==='auto' && elapsed>350 && !n++){
          const clock=Date.now
          Date.now=()=>clock()+61000
          pane.querySelector('.auto-update').click()
        }
        const speed=kind==='fast'?18:3
        pane.scrollTop=catalog
          ? base+span-Math.abs(span-(elapsed*(catalog.fast?12:3)%(2*span)))
          : Math.abs(height-((height*1.45+elapsed*speed)%(2*height)))
      }
    }
    const now=await frame()
    frames.push(now-last)
    last=now
  }
  return {frames,switches,scrollRange:height}
}
const round=v=>Math.round(v*100)/100
const sum=arr=>arr.reduce((a,b)=>a+b,0)
function traffic(){
  return {
    catalog:calls.catalog||0, board:calls['board-page']||0, threads:calls.thread||0,
    media:sum([...requests.values()]), urls:requests.size, coverFetches:coverTrace.length, coverIds:coverIds.size,
  }
}
function since(before){
  return Object.fromEntries(Object.entries(traffic()).map(([key,n])=>[key,n-before[key]]))
}
function distribution(arr) {
  const sorted=[...arr].sort((a,b)=>a-b)
  const p=q=>round(sorted[Math.ceil(q*arr.length)-1]||0)
  return {n:arr.length,median:p(.5),p95:p(.95),p99:p(.99),max:p(1)}
}
function memory(){
  let pss=0
  const metrics=app.getAppMetrics()
  for(const {pid} of metrics) {
    try { pss+=Number(readFileSync('/proc/'+pid+'/smaps_rollup','utf8').match(/^Pss:\s+(\d+)/m)[1]) }
    catch { pss=NaN }
  }
  return {pssMiB:round(pss/1024),rssMiB:round(sum(metrics.map(m=>m.memory.workingSetSize))/1024),
    cpuSeconds:sum(metrics.map(m=>m.cpu.cumulativeCPUUsage))}
}
// Tempo de execução do motor render atribuído aos clientes DRM destes
// processos. O mesmo cliente pode aparecer em vários descritores.
function gpuTime(){
  const clients=new Map()
  for(const {pid} of app.getAppMetrics()){
    const dir='/proc/'+pid+'/fdinfo'
    try {
      for(const fd of readdirSync(dir)){
        const info=readFileSync(join(dir,fd),'utf8')
        const id=info.match(/^drm-client-id:\s+(\d+)/m)
        const time=info.match(/^drm-engine-render:\s+(\d+) ns/m)
        if(id && time) clients.set(id[1],Number(time[1]))
      }
    } catch { /* Sem fdinfo, deixar a métrica indisponível. */ }
  }
  return clients.size ? sum([...clients.values()])/1e6 : null
}

function visibleCards(){
  function count(root,header){
    const container=document.querySelector(root)
    const top=container.querySelector(header).getBoundingClientRect().bottom
    const bottom=container.getBoundingClientRect().bottom
    return Array.from(container.querySelectorAll('.card')).filter(card=>{
      const r=card.getBoundingClientRect()
      return r.bottom>top && r.top<bottom
    }).length
  }
  return {main:count('.panel:not([hidden])','.toolbar'),side:count('.catalog-pane-scroll','.sidebar-catalog-controls'),
    columns:getComputedStyle(document.querySelector('.panel:not([hidden]) .catalog')).gridTemplateColumns.split(' ').length,
    css:[innerWidth,innerHeight],scale:devicePixelRatio}
}

function monitor(win) {
  if(process.env.HYPRLAND_INSTANCE_SIGNATURE && !app.commandLine.hasSwitch('headless')){
    try {
      const hypr=what=>JSON.parse(execFileSync('hyprctl',[what,'-j'],{encoding:'utf8'}))
      const client=hypr('clients').find(c=>c.pid===process.pid)
      const monitors=hypr('monitors')
      const display=monitors.find(m=>m.id===client.monitor)
      const [x,y]=client.at
      const overlaps=monitors.filter(m=>x<m.x+m.width/m.scale && x+client.size[0]>m.x &&
        y<m.y+m.height/m.scale && y+client.size[1]>m.y).map(m=>m.name)
      return {backend:client.xwayland?'XWayland':'Wayland',hz:display.refreshRate,display:display.name,
        size:client.size,fullscreen:client.fullscreen,onScreen:display.activeWorkspace.id===client.workspace.id,overlaps}
    } catch {}
  }
  return {backend:app.commandLine.getSwitchValue('ozone-platform')||'unknown',
    hz:screen.getDisplayMatching(win.getBounds()).displayFrequency||60}
}

app.whenReady().then(async()=>{
  console.log('JSON:',output)
  session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},({url},done)=>{
    done({cancel:!dev || new URL(url).origin.replace(/^ws:/,'http:')!==origin})
  })
  const assets={}
  for(const width of [240,480]) for(const type of ['jpg','gif','png']){
    assets[width+type]=execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i',
      'testsrc2=size='+width+'x'+(width*9/16)+':rate=12','-frames:v',type==='gif'?'8':'1',
      ...(type==='png'?['-c:v','png','-f','image2pipe']:['-f',type==='gif'?'gif':'mjpeg']),'pipe:1'],{maxBuffer:8*1024*1024})
  }
  // Exercitar o handler do build. O provedor é sempre uma fixture em memória.
  const {youtubeCoverHandler}=require('../dist-electron/electron/media-transport.js')
  const covers=youtubeCoverHandler(async (url,init)=>{
    const match=/^https:\/\/img\.youtube\.com\/vi\/([\w-]{11})\/0\.jpg$/.exec(String(url))
    assert.ok(match)
    coverIds.add(match[1])
    // O total de chamadas inclui tentativas que perderam o último consumidor.
    const item={id:match[1],start:performance.now(),state:'pending'}
    coverTrace.push(item)
    try {
      await wait(35,undefined,{signal:init.signal})
      item.state='complete'
    } catch(error) {
      item.state=init.signal.aborted?'aborted':'error'
      throw error
    } finally {
      item.end=performance.now()
    }
    return new Response(assets['480jpg'],{headers:{'Content-Type':'image/jpeg'}})
  })
  protocol.handle('chan-media',async request=>{
    const {url}=request
    requests.set(url,(requests.get(url)||0)+1)
    if(url.startsWith('chan-media://youtube/')){
      const response=await covers(request)
      if(response.ok)transferred+=assets['480jpg'].length
      return response
    }
    const type=url.split('.').at(-1)
    const bytes=assets[(url.includes('/src/')?480:240)+type]
    transferred+=bytes.length
    if(catalogCase?.slow) await wait(150)
    return new Response(bytes,{headers:{'Content-Type':type==='jpg'?'image/jpeg':'image/'+type,'Access-Control-Allow-Origin':'*'}})
  })
  // Compensar a borda da janela flutuante no Hyprland. Conferir a área
  // interna e o estado do compositor separadamente em todos os modos nativos.
  const border=process.env.HYPRLAND_INSTANCE_SIGNATURE ? 20 : 0
  const win=new BrowserWindow({width:width-border,height:height-border,resizable:false,frame:false,webPreferences:{
    preload:join(__dirname,'../dist-electron/electron/preload.js'),sandbox:true,contextIsolation:true,nodeIntegration:false}})
  const wc=win.webContents
  await win.loadURL('about:blank')
  const js=code=>wc.executeJavaScript(code)
  const cmd=(method,params)=>wc.debugger.sendCommand(method,params)
  wc.debugger.attach()
  await cmd('Page.enable')
  await cmd('Performance.enable')
  // O Hyprland pode redimensionar a janela. Fixar a área CSS de comparação.
  if(native==='fullscreen'){
    win.setFullScreen(true)
    await wait(650)
  }
  if(!native || app.commandLine.hasSwitch('headless')) await cmd('Emulation.setDeviceMetricsOverride',{mobile:false,width,height,deviceScaleFactor:1})
  const metrics=async()=>Object.fromEntries((await cmd('Performance.getMetrics')).metrics.map(m=>[m.name,m.value]))
  const gpu=await js(`(()=>{const gl=document.createElement('canvas').getContext('webgl');return gl?.getExtension('WEBGL_debug_renderer_info') ? gl.getParameter(37446) : 'unknown'})()`)
  console.log('Pronto',monitor(win),gpu)
  const report={dev,electron:process.versions.electron,gpu,features:app.getGPUFeatureStatus(),samples:{}}
  let injection, painted=0, finish
  wc.debugger.on('message',(_,method,params)=>{
    if(method==='Tracing.tracingComplete') finish()
    if(method==='Tracing.dataCollected') for(const e of params.value){
      if(e.name==='Paint' && e.ph==='X' && e.pid===wc.getOSProcessId()) painted+=e.dur
    }
  })
  async function measureWheel(){
    await js("document.querySelector('.panel:not([hidden])').scrollTop=0")
    await wait(500)
    const geometry=await js('('+visibleCards+')()')
    const gpuStart=gpuTime()
    const before=await metrics()
    const display=monitor(win)
    const focused=win.isFocused()
    const columns=await js("getComputedStyle(document.querySelector('.panel:not([hidden]) .catalog')).gridTemplateColumns.split(' ').length")
    if(!native)assert.equal(columns,7)
    console.log('Roda',display,columns,'colunas')
    const initialTraffic=traffic()
    await js(`window.wheelSample=(${recordWheel})(${manual});void 0`)
    if(!manual) {
      await wait(100)
      for(let i=0;i<60;i++){
        wc.sendInputEvent({type:'mouseWheel',x:615,y:385,deltaX:0,deltaY:Math.floor(i/15)%2?90:-90,canScroll:true})
        await wait(40)
      }
    }
    const {frames,moving,...rest}=await js('window.wheelSample')
    const end=await metrics()
    const gpuEnd=gpuTime()
    const result={...rest,traffic:since(initialTraffic),display,focused,lastDisplay:monitor(win),columns,geometry,
      renderPct:gpuStart===null||gpuEnd===null?null:round((gpuEnd-gpuStart)/((end.Timestamp-before.Timestamp)*10)),
      frame:distribution(frames),moving:distribution(moving),
      fps:round(1000*frames.length/sum(frames)),activeFps:round(1000*moving.length/sum(moving)),
      script:round(1000*(end.ScriptDuration-before.ScriptDuration)),layout:round(1000*(end.LayoutDuration-before.LayoutDuration))}
    console.log(result)
    assert.ok(result.inputs && result.max>0, 'Sem rolagem na grade')
    return result
  }
  async function run(name,kind,count=100,side=true,numTabs=1,images='none',scenario){
    if(wheelOnly && name!=='wheel')return
    if(!native && process.env.SAPO_CASES && !process.env.SAPO_CASES.split(',').includes(name)) return
    catalogCase=scenario
    boardCase=kind.startsWith('board')
    const traceMount=!!scenario?.covers || kind==='boardOne' || background!==undefined
    const indexView=boardCase || kind==='catalog'
    size=count
    media=images!=='none'
    const tabs=Array.from({length:numTabs},(_,i)=>background!==undefined && i>0 ? {board,threadId:id+2000*i}
      :scenario?{board:boards[i]}:indexView?{board}:{board,threadId:id+2000*i})
    const seed={tabs,active:scenario?'b:':indexView?'pc:':'pc:'+id,interval:0,'catalog-interval':0,
      'catalog-collapsed':!side,'hide-images':images==='hidden','animate-gif':images!=='paused','youtube-covers':true}
    if(boardCase) seed['board-modes']={[board]:'board'}
    if(kind==='boardDrafts'){
      seed.drafts=Object.fromEntries([0,1].map(i=>[board+':'+(id+i*2000),{
        body:'Rascunho '+i,subject:'',email:'',flag:'',embed:'',spoiler:false,files:[],
      }]))
    }
    if(scenario){
      seed.catalog={layout:scenario.layout||'grid',size:scenario.width||210,sort:'activity'}
      seed['catalog-board']=scenario.other?'pc':'b'
      seed['catalog-side-preferences']={...seed.catalog,layout:scenario.sideGrid?'grid':'list'}
    }
    const until=async condition=>{
      for(let i=0;i<250;i++){if(await js(condition))return;await wait(40)}
      throw Error('Ausente: '+condition)
    }
    // Retirar todos os cartões via busca e remontar os mesmos 250 no mesmo
    // documento. O cache do renderer sobrevive, os elementos <img> não.
    if(scenario?.warm){
      await js(`window.filterCards=value=>{
        const node=document.querySelector('.panel:not([hidden]) input[type=search]')
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(node,value)
        node.dispatchEvent(new Event('input',{bubbles:true}))
      };filterCards('sem-resultados-sapo')`)
      await until('!document.querySelector(".panel:not([hidden]) .card")')
      await wait(150)
    } else {
      if(injection) await cmd('Page.removeScriptToEvaluateOnNewDocument',injection)
      injection=await cmd('Page.addScriptToEvaluateOnNewDocument',{source:'('+instrument+')('+JSON.stringify(seed)+','+traceMount+')'})
    }
    calls={}
    requests=new Map()
    coverIds.clear()
    coverTrace=[]
    transferred=0
    if(scenario?.warm) await js('resetSample();startMount();filterCards("")')
    else if(dev) await win.loadURL(origin)
    else await win.loadFile(join(__dirname,'../dist/index.html'))
    if(side) await until("document.querySelectorAll('.sidebar-cards .card').length===250")
    for(let i=numTabs-1;i>=0;i--){
      await js('document.querySelectorAll(".tab-label")['+i+'].click()')
      const catalogTab=!boardCase && tabs[i].threadId===undefined
      await until('document.querySelectorAll(".panel:not([hidden]) '+(catalogTab?'.card':'.post')+'").length==='+ (catalogTab?250:boardCase?60:size+1))
    }
    if(boardCase){
      assert.equal(calls['board-page'],1)
      assert.equal(calls.thread??0,0,'A Board compacta carregou um fio inteiro')
      const expanded=kind==='boardThree'?3:kind==='board' || kind==='boardCycles'?0:1
      for(let i=0;i<expanded;i++){
        await js('document.querySelectorAll(".board-toggle")['+i+'].click()')
        await until('document.querySelectorAll(".board-thread-preview")['+i+'].querySelectorAll(".post").length===1001')
      }
      assert.equal(calls.thread??0,expanded)
      if(kind==='boardType' || kind==='boardDrafts'){
        await js('document.querySelector(".board-reply").click()')
        await until('document.activeElement.matches(".composer-float .compose-text")')
      }
    }
    if(kind==='readerType'){
      await js('document.querySelector(".panel:not([hidden])").scrollTop=10000')
      await wait(300)
      await js('document.querySelector(".panel:not([hidden]) .toolbar .primary.action").click()')
      await until('document.activeElement.matches(".composer-float .compose-text")')
    }
    if(scenario?.covers){
      await until('Array.from(document.querySelectorAll(".panel img.cover")).some(i=>i.naturalWidth>0)')
      if(!scenario.warm)assert.ok(coverTrace.length>0)
    }
    let mount
    if(traceMount){
      const {frames,start,end}=await js('new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>{mount.end=performance.now();done(mount)})))')
      const initialTraffic=traffic()
      // O PerformanceObserver de tarefas longas pode entregar o último lote
      // depois da atualização do DOM. Esperar a entrega fora dos tempos.
      await wait(60)
      const {long,commits}=await js('sample')
      mount={ms:round(end-start),frame:distribution(frames),fps:round(1000*frames.length/sum(frames)),long,commits,traffic:initialTraffic}
    }
    if(scenario && !scenario.slow && !scenario.covers){
      // Percorrer previamente a faixa medida sem mudar loading ou autoplay.
      await js(`(async()=>{
        const pane=document.querySelector('${kind==='side'?'.catalog-pane-scroll':'.panel:not([hidden])'}')
        const base=(pane.scrollHeight-pane.clientHeight-3600)*${scenario.region??0.5}
        for(let y=0;y<=3600;y+=450){
          pane.scrollTop=base+y
          await new Promise(resolve=>setTimeout(resolve,40))
        }
        pane.scrollTop=base
      })()`)
    }
    await wait(400)
    if(images==='paused') await until("document.querySelector('img[src^=\"blob:\"]')!==null")
    const display=monitor(win)
    const visible=await js('document.visibilityState')
    assert.equal(visible,'visible')
    const loaded=await js('Array.from(document.images).filter(i=>i.naturalWidth && !i.closest(".rail-logo")).length')
    if(media && images!=='hidden') assert.ok(loaded>0)
    if(images==='hidden') assert.equal(loaded,0)
    const initial=await js('sample')
    const viewport=await js('[innerWidth,innerHeight]')
    if(!native)assert.deepEqual(viewport,[width,height])
    if(native && (viewport[0]!==width || viewport[1]!==height || display.onScreen===false ||
      (display.fullscreen!==undefined && (display.fullscreen===2)!==(native==='fullscreen')))){
      console.warn('Conferir tamanho e visibilidade antes de comparar',display,viewport)
    }
    if(wheelOnly){
      if(mount)report.mount=mount
      if(background!==undefined){
        const posts=await js('document.querySelectorAll(".panel[hidden] .post").length')
        assert.equal(posts,background*(size+1))
        report.background={threads:background,posts,pssMiB:memory().pssMiB}
        console.log('Em segundo plano',report.background)
      }
      if(native && !manual) {
        report.native=native
        for(const fast of [false,true]){
          await wait(350)
          if(!fast && mount)mount.beforeScroll=traffic()
          const display=monitor(win)
          const geometry=await js('('+visibleCards+')()')
          const gpuStart=gpuTime()
          const start=await metrics()
          const initialTraffic=traffic()
          await js('resetSample()')
          const {frames}=await js('('+exercise+')("scroll",1800,'+JSON.stringify({fast})+')')
          const end=await metrics()
          const gpuEnd=gpuTime()
          const {commits,rects,long,renders,writes}=await js('sample')
          const result={display,geometry,fps:round(1000*frames.length/sum(frames)),frame:distribution(frames),
            commits,rects,long,renders,writes,traffic:since(initialTraffic),
            late:frames.filter(t=>t>1500/display.hz).length,
            missed:sum(frames.map(t=>Math.max(0,Math.round(t*display.hz/1000)-1))),
            renderPct:gpuStart===null||gpuEnd===null?null:round((gpuEnd-gpuStart)/((end.Timestamp-start.Timestamp)*10)),
            script:round(1000*(end.ScriptDuration-start.ScriptDuration)),layout:round(1000*(end.LayoutDuration-start.LayoutDuration))}
          console.log(name,fast,result)
          report.samples[fast?'fast':'normal']=result
        }
      }
      report.samples.wheel=await measureWheel()
      writeFileSync(output,JSON.stringify(report,null,2)+'\n')
      return
    }
    await cmd('HeapProfiler.collectGarbage')
    const before=memory()
    const start=await metrics()
    const loadCalls=calls
    const initialRequests=requests.size
    const initialBytes=transferred
    if(mount)mount.beforeScroll=traffic()
    calls={}
    const initialTraffic=traffic()
    painted=0
    await cmd('Tracing.start',{categories:'devtools.timeline',transferMode:'ReportEvents'})
    const focused=win.isFocused()
    let blurred=false
    const blur=()=>{blurred=true}
    win.on('blur',blur)
    await js('resetSample()')
    if(kind==='auto') { if(scenario) scenario.updated=true; else size++ }
    const {frames,switches,scrollRange,expanding,collapsing}=await js('('+exercise+')("'+kind+'",'+Number(process.env.SAPO_MS||1800)+','+JSON.stringify(scenario)+')')
    await wait(100)
    win.off('blur',blur)
    const {durations,...sample}=await js('sample')
    const after=memory()
    const end=await metrics()
    const done=new Promise(resolve=>{finish=resolve})
    await cmd('Tracing.end')
    await done
    if(kind==='auto') assert.equal(scenario?calls.catalog:calls.thread,1)
    await wait(350)
    if(kind==='boardType' || kind==='readerType'){
      const drafts=await js('JSON.parse(localStorage.getItem("chan.v2.drafts"))')
      assert.equal(drafts[board+':'+id]?.body,'a'.repeat(60))
    }
    const settled=await js('sample.writes')
    await cmd('HeapProfiler.collectGarbage')
    const gc=await metrics()
    const budget=1000/display.hz
    const result={display,focused,blurred,viewport,loaded,scenario,loadSpans:initial.spans,loadTiles:initial.tiles,loadRects:initial.rects,scrollRange,ms:round(sum(frames)),fps:round(1000*frames.length/sum(frames)),
      frame:distribution(frames),late:frames.filter(t=>t>budget*1.5).length,
      missed:sum(frames.map(t=>Math.max(0,Math.round(t/budget)-1))),switchMs:distribution(switches),
      ...sample,settled,mount,traffic:since(initialTraffic),reactMs:distribution(durations),reactTotal:round(sum(durations)),
      script:round((end.ScriptDuration-start.ScriptDuration)*1000),layout:round((end.LayoutDuration-start.LayoutDuration)*1000),
      layouts:end.LayoutCount-start.LayoutCount,style:round((end.RecalcStyleDuration-start.RecalcStyleDuration)*1000),
      paint:round(painted/1000),cpuCorePct:round(100*(after.cpuSeconds-before.cpuSeconds)/(end.Timestamp-start.Timestamp)),
      before,after,pssAfterGC:memory().pssMiB,heapMiB:[start,end,gc].map(m=>round(m.JSHeapUsedSize/1048576)),
      loadCalls,calls:{...calls},initialRequests,initialBytes,loadBitmaps:initial.bitmaps,urls:requests.size,duplicates:sum([...requests.values()])-requests.size,transferred}
    if(kind==='boardCycles'){
      result.expandMs=distribution(expanding)
      result.collapseMs=distribution(collapsing)
    }
    if((kind==='switch' && !scenario) || kind==='expand' || kind==='boardCycles'){
      result.repeat=[]
      for(let cycle=0;cycle<3;cycle++){
        const repeated=await js('('+exercise+')("'+kind+'",1600)')
        await wait(350)
        await cmd('HeapProfiler.collectGarbage')
        const point={pssMiB:memory().pssMiB,heapMiB:round((await metrics()).JSHeapUsedSize/1048576)}
        if(kind==='boardCycles'){
          point.expandMs=distribution(repeated.expanding)
          point.collapseMs=distribution(repeated.collapsing)
          point.posts=await js('document.querySelectorAll(".board-reading .post").length')
          assert.equal(point.posts,60)
        }
        result.repeat.push(point)
      }
    }
    if(scenario?.covers){
      result.loadedCovers=await js('Array.from(document.querySelectorAll(".panel img.cover")).filter(i=>i.naturalWidth>0).length')
      assert.ok(result.loadedCovers>0)
      result.totalTraffic=traffic()
      result.coverTrace=coverTrace
      result.totalTraffic.catalog=loadCalls.catalog||0
      name=scenario.warm?'coversWarm':'coversCold'
    }
    report.samples[name]=result
    writeFileSync(output,JSON.stringify(report,null,2)+'\n')
    console.log(name,display,viewport,result.fps,result.frame,'script',result.script,'paint',result.paint,'renders',sample.renders,'commits',sample.commits)
  }
  if(wheelOnly) await run('wheel','scroll',background===undefined?0:1000,true,
    background===undefined?5:background+1,'paused',{key:'physical'})
  for(const warm of [false,true]){
    await run('covers','scroll',0,false,1,'animated',{key:'covers',covers:true,warm})
  }
  const catalogCases = {
    grid:{}, list:{layout:'list'}, same:{side:true}, different:{side:true,other:true},
    doubleGrid:{side:true,sideGrid:true}, lateral:{side:true,kind:'side'},
    pausedGrid:{mode:'paused'}, hiddenGrid:{mode:'hidden'}, loading:{slow:true}, loadingPaused:{slow:true,mode:'paused'},
    small:{width:130}, large:{width:360}, start:{fast:true,region:0}, middle:{fast:true,region:0.5},
    end:{fast:true,region:1}, refresh:{side:true,kind:'auto'}, fiveCatalogs:{tabs:5,side:true},
    switchCatalogs:{tabs:5,side:true,kind:'switch'}, tenCatalogs:{tabs:10,side:true},
  }
  for(const [name,c] of Object.entries(catalogCases)){
    await run(name,c.kind||'scroll',0,!!c.side,c.tabs||1,c.mode||'animated',{...c,key:name})
  }
  await run('100','scroll')
  await run('500','scroll',500)
  await run('1000','scroll',1000)
  await run('fast','fast',1000,false)
  await run('auto','auto',500)
  await run('catalog','catalog',0,false)
  await run('side','side',500)
  await run('five','scroll',100,true,5)
  await run('ten','scroll',100,true,10)
  await run('switch','switch',100,true,10)
  for(const mode of ['animated','paused','hidden']) await run(mode,'scroll',100,true,1,mode)
  await run('expand','expand',100,false,1,'paused')
  await run('idle','idle',100,true,5,'animated')
  await run('idlePaused','idle',100,true,5,'paused')
  await run('idleHidden','idle',100,true,5,'hidden')
  await run('readerType','readerType',1000)
  for(const kind of ['board','boardOne','boardThree','boardType','boardDrafts','boardCycles']){
    await run(kind,kind,1000,true,1,'animated')
  }
  assert.ok(Object.keys(report.samples).length,'SAPO_CASES sem cenários válidos')
  win.destroy()
  app.quit()
}).catch(e=>{console.error(e);app.exit(1)})
