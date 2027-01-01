// Electron após o build. Sem argumentos, usa somente loopback. "real" consulta um JPEG público.
const { app, BrowserWindow, ipcMain, protocol, session } = require('electron')
const { mkdirSync, mkdtempSync, writeFileSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { tmpdir } = require('node:os')
const { setTimeout: wait } = require('node:timers/promises')
const { createServer } = require('node:http')
const assert = require('node:assert/strict')

const real = process.argv.includes('real')
const before = !real && process.env.SAPO_D4
const root = resolve(before || join(__dirname,'..'))
const { parseBoardPage, parseCatalog, parseThread } = require(join(root,'dist-electron/electron/vichan'))
const { isolatedCoverFetch, youtubeCoverHandler } = require(join(root,'dist-electron/electron/media-transport'))
const profile = mkdtempSync(join(tmpdir(),'sapo-capas-'))
const out = join(process.env.SAPO_SHOTS || profile, before ? 'antes' : 'depois')
mkdirSync(out,{recursive:true})
app.setPath('userData', profile)
protocol.registerSchemesAsPrivileged([{scheme:'chan-media',privileges:{standard:true,secure:true,stream:true,supportFetchAPI:true,corsEnabled:true}}])

const board = 'teste'
const id = real ? 'M7lc1UVf-VE' : 'DemoClip001'
const embed = video => '<div class="video-container" data-video="'+video+'"></div>'
const op = { no:100, resto:0, sub:'Passagem pela serra', time:1798560000, last_modified:1798560000, replies:4,
  com:'Como vocês gravam a paisagem ao entardecer?', embed:embed(id) }
const posts = [op, ...['Gosto da luz no fim do dia.', 'O céu ficou muito bonito.', 'Usei um tripé.',
  '<a href="#100">&gt;&gt;100</a><br>Tem outro trecho do vídeo?'].map((com,i) =>
    ({no:101+i,resto:100,com,time:op.time+i*60+60}))]
const titles = ['Luz natural','Mirante','Trilha de sábado','Fotografia','Clube do vídeo','Equipamentos','Céu noturno','Passeio de bicicleta','Planos de viagem']
const catalog = [op, ...Array.from({length:59},(_,i) => ({...op, no:200+i*10, sub:titles[i%titles.length],
  last_modified:op.time-i-1, com:['Alguém conhece esse lugar?', 'Outra edição do mesmo vídeo.', 'Sugestões para a próxima saída?'][i%3],
  embed:embed(i===58 ? 'FarAway0001' : i%4 ? 'DemoClip00'+(i%4+1) : id)}))]
let scenario, report, external = 0, verification = 0
function entries() {
  if (scenario === 'limite') return Array.from({length:72},(_,i)=>({...op,no:100+i,
    last_modified:op.time-i,embed:embed('DemoClip'+String(i).padStart(3,'0'))}))
  if (scenario === 'erros') return [op, {...catalog[1],embed:embed('FailClip001')},
    {...catalog[2],embed:embed('BadImage001')}, {...catalog[3],embed:embed('bad')}]
  if (scenario === 'protecao') return [{...op,spoiler:1}, {...catalog[1],embed:embed('HideFile001')},
    {...catalog[2],embed:embed('HidePost001')}]
  return ['grade','lista'].includes(scenario) ? catalog : [op]
}
const respond = (name,get) => ipcMain.handle('chan:'+name,(_, ...args)=>({ok:true,value:get(...args)}))
respond('discover',()=>({boards:[{code:board,name:'Testes'}],source:'navigation'}))
respond('session-state',()=>({state:'ok',revision:0}))
respond('archive-list',()=>({entries:[],bytes:0}))
respond('archive-covers',()=>{})
respond('deletion-password-settings',()=>({ secure: false, defaultPassword: 'none' }))
respond('download-folder',()=>'Downloads')
respond('library-status',()=>({configured:false}))
respond('catalog',()=>parseCatalog([{threads:entries()}],board))
respond('board-page',(_,page)=>parseBoardPage({threads:[{posts:[{...op,omitted_posts:3},posts.at(-1)]}]},board,page,false))
respond('thread',()=>parseThread({posts:scenario==='spoiler' ? [{...op,spoiler:1}, ...posts.slice(1)] : posts},board,100))
respond('form-options',()=>({email:[],files:4,formats:['png'],flags:[],embed:true,spoiler:true,password:false}))
for (const name of ['media-status','verify','open-embed']) respond(name,()=>{verification++})

app.whenReady().then(async()=>{
  const win = new BrowserWindow({width:1250,height:800,useContentSize:true,frame:false,
    webPreferences:{preload:join(root,'dist-electron/electron/preload.js'),sandbox:true,contextIsolation:true}})
  const wc = win.webContents
  await win.loadURL("about:blank")
  wc.debugger.attach()
  await wc.debugger.sendCommand('Page.enable')
  const js = expr => wc.executeJavaScript("(()=>{const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)];return ("+expr+")})()")
  const until = async expr => {
    for(let i=0;i<(real?420:150);i++) { if(await js('Boolean('+expr+')')) return; await wait(40) }
    console.error(scenario, report, await js("[document.body.innerText.slice(0,240),all('.youtube-cover').slice(0,6).map(el=>el.dataset.cover)]"))
    throw Error('Ausente: '+expr)
  }
  const shot = async name => {
    await wait(130)
    assert.equal(await js("all('iframe,video').length"),0)
    assert.equal(external,0)
    if(!real) writeFileSync(join(out,name+'.png'),(await wc.capturePage()).toPNG())
  }
  const decoded = async selector => {
    const img = '$('+JSON.stringify(selector+' img.cover')+')'
    await until(img+'?.naturalWidth')
    const dimensions = await js('(async()=>{const el='+img+';await el.decode();return [el.naturalWidth,el.naturalHeight,el.offsetWidth,el.offsetHeight]})()')
    assert.ok(dimensions.every(v=>v>0))
    report.decoded[selector]=dimensions
    return dimensions[2]
  }
  const click = sel => js('$('+JSON.stringify(sel)+').click()')
  const coversSession = session.fromPartition('youtube-covers')
  session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,done)=>{external++;done({cancel:true})})
  let get
  if(real) {
    get = isolatedCoverFetch(coversSession)
    coversSession.webRequest.onSendHeaders(({requestHeaders})=>{
      report.sent=(report.sent||0)+1
      if(Object.keys(requestHeaders).some(k=>/^(cookie|authorization|proxy-authorization|referer|origin)$/i.test(k))) report.sensitive++
    })
  }
  else {
    const images = await js(`[0,1,2,3].map(i=>{
      const canvas=document.createElement('canvas');canvas.width=480;canvas.height=360
      const c=canvas.getContext('2d'),g=c.createLinearGradient(0,0,0,275)
      g.addColorStop(0,['#394272','#253d54','#433258','#293251'][i])
      g.addColorStop(1,['#fb946a','#9de2cc','#f8a5b1','#829bd6'][i])
      c.fillStyle=g;c.fillRect(0,0,480,360)
      c.fillStyle='#fff4d6';c.beginPath();c.arc(338-i*68,145-i*16,45,0,Math.PI*2);c.fill()
      for(let k=0;k<3;k++){
        c.fillStyle=['#222c4e80','#1f3049cc','#142135'][k]
        c.beginPath();c.moveTo(0,360)
        for(let x=0;x<=480;x+=20)c.lineTo(x,208+k*48+Math.sin(x/67+k*4+i*2)*36+Math.sin(x/17+i)*6)
        c.lineTo(480,360);c.fill()
      }
      return canvas.toDataURL('image/jpeg').split(',')[1]
    })`)
    const server = createServer(async(req,res)=>{
      const stats = report
      const video = req.url.split('/')[2]
      stats.requests[video]=(stats.requests[video]||0)+1
      if(['cookie','authorization','proxy-authorization','referer'].some(key=>key in req.headers)) stats.sensitive++
      if(['erros','cancelar','compartilhar'].includes(scenario)) await wait(550)
      res.writeHead(video==='FailClip001'?404:200,{'Content-Type':'image/jpeg','Cache-Control':'no-store'})
      res.end(video==='BadImage001'?Buffer.from([255,216,255,0]):Buffer.from(images[(Number(video.at(-1))+3)%4],'base64'))
    })
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
    get=(url,init)=>coversSession.fetch('http://127.0.0.1:'+server.address().port+new URL(url).pathname,init)
  }
  const handler = youtubeCoverHandler(async(url,init)=>{
    assert.match(url,/^https:\/\/img\.youtube\.com\/vi\/[\w-]{11}\/0\.jpg$/)
    assert.equal(init.credentials,'omit')
    assert.equal(init.referrerPolicy,'no-referrer')
    assert.equal(init.redirect,'error')
    if(real){
      assert.equal(url,'https://img.youtube.com/vi/'+id+'/0.jpg')
      if(report.requests[id]) throw Error('Limite do teste público')
      report.requests[id]=1
    }
    const stats=report
    init.signal.addEventListener('abort',()=>{stats.transportAborts=(stats.transportAborts||0)+1})
    const result=await get(url,init)
    if(real) report.http={host:new URL(url).hostname,status:result.status,type:result.headers.get('content-type'),bytes:result.headers.get('content-length')}
    return result
  })
  protocol.handle('chan-media',req=>handler(req))
  const scenes = {}
  const start = async (name,view,settings={},width=1250,height=800) => {
    scenario=name
    console.log("Cena",name)
    report=scenes[name]={ requests:{}, decoded:{}, sensitive:0 }
    const tab=view==='fio'?{board,threadId:100}:{board}
    const prefs={tabs:[tab],active:'teste:'+(tab.threadId||''),'board-modes':{teste:view==='board'?'board':'catalog'},
      'catalog-board':board, 'catalog-collapsed':true, interval:0,'catalog-interval':0,
      'catalog-side-preferences':{layout:'list',sort:'activity',size:200},
      catalog:{sort:'activity',layout:name==='lista'?'list':'grid',size:200}, ...settings}
    win.setContentSize(width,height)
    const {identifier}=await wc.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument',{source:`
      localStorage.clear()
      for(const [key,value] of Object.entries(${JSON.stringify(prefs)})) localStorage.setItem('chan.v2.'+key,JSON.stringify(value))
      if (${name==='corrompida'}) localStorage.setItem('chan.v2.youtube-covers','{')
      window.aborts=0
      window.blobs=0
      const create=URL.createObjectURL.bind(URL), revoke=URL.revokeObjectURL.bind(URL)
      URL.createObjectURL=blob=>{window.blobs++; return create(blob)}
      URL.revokeObjectURL=url=>{window.blobs--;revoke(url)}
      const fetchOriginal=window.fetch
      window.fetch=(url,opts)=>{
        if(String(url).startsWith('chan-media://youtube/')) opts.signal.addEventListener('abort',()=>window.aborts++)
        return fetchOriginal(url,opts)
      }`})
    await win.loadFile(join(root,'dist/index.html'))
    await wc.debugger.sendCommand('Page.removeScriptToEvaluateOnNewDocument',{identifier})
    await until(view==='fio'||view==='board'?"$('.post')":"$('.panel .card')")
    assert.deepEqual(await js('[innerWidth,innerHeight]'),[width,height])
  }
  const main = '.panel:not([hidden]) [data-thread="100"]'
  const side = '.catalog-pane [data-thread="100"]'
  const reader = '[data-post="100"] .post-embed'
  const check = async () => {
    if(!real) for(const name of ['grade','lista']){
      await start(name,'catalog',{'catalog-collapsed':false})
      if(!before){
        await decoded(main)
        await decoded(side)
        await until("all('.panel .cover[src]').length>=4")
      }
      await shot(name)
      if(before) {assert.deepEqual(report.requests,{}); continue}
      assert.deepEqual(report.requests,{DemoClip001:1,DemoClip002:1,DemoClip003:1,DemoClip004:1})
      report.cold={...report.requests}
      if(name==='grade'){
        await click(main+' img.cover')
        assert.equal(await decoded(reader),255)
        assert.deepEqual(report.requests,report.cold)
        report.warm={...report.requests}
      }else{
        await js("$('.panel [data-thread=\"780\"]').scrollIntoView()")
        await decoded('.panel [data-thread="780"]')
        assert.equal(report.requests.FarAway0001,1)
      }
    }
    await start('fio','fio')
    if(!before) assert.equal(await decoded(reader),255)
    await shot('fio')
    assert.deepEqual(report.requests,before?{}:{[id]:1})
    if(real) { assert.equal(report.sent,1); return }
    if(!before){
      await js("$('.post .comment .quote').focus()")
      assert.equal(await decoded('.quote-preview'),165)
      await shot('previa')
      assert.deepEqual(report.requests,{[id]:1})
    }
    await start('board','board',{},690,650)
    if(!before) assert.equal(await decoded(reader),165)
    report.compact=report.decoded[reader]
    await shot('board')
    await click('.board-toggle')
    await until("$('.board-toggle[aria-expanded=true]')")
    if(!before) assert.equal(await decoded(reader),255)
    await shot('expandida')
    if(before) return
    assert.deepEqual(report.requests,{[id]:1})
    await start('desligado','fio',{'youtube-covers':false,'catalog-collapsed':false})
    await until("$('.catalog-pane [data-cover=off]') && $('.post [data-cover=off]')")
    await shot('desligado')
    assert.deepEqual(report.requests,{})
    report.beforeClick={...report.requests}
    await click(reader+' .cover-request')
    await decoded(reader)
    assert.deepEqual(report.requests,{[id]:1})
    assert.ok(await js("$('.catalog-pane [data-cover=off]')!==null"))
    await start('corrompida','fio')
    await until("$('.post [data-cover=off]')")
    assert.deepEqual(report.requests,{})
    await start('ocultar','fio',{'hide-images':true,'catalog-collapsed':false})
    await wait(250)
    assert.deepEqual(report.requests,{})
    await click(reader+' .reveal-media')
    await decoded(reader)
    assert.deepEqual(report.requests,{[id]:1})
    assert.ok(await js("!$('iframe') && $('.catalog-pane .reveal-media')!==null"))
    await start('protecao','catalog',{'hidden-media':['teste:200:200:youtube:HideFile001'],
      hidden:[{target:{board,threadId:210},post:210,label:'Oculto'}]})
    await wait(250)
    assert.deepEqual(report.requests,{})
    await start('spoiler','fio')
    await wait(200)
    assert.deepEqual(report.requests,{})
    report.beforeClick={...report.requests}
    await click('[data-post="100"] .text-link:not(.post-number)')
    await decoded(reader)
    assert.deepEqual(report.requests,{[id]:1})
    await start('erros','catalog')
    const sizes = "all('.panel .card').map(el=>[el.offsetLeft,el.offsetTop,el.offsetWidth,el.offsetHeight])"
    await until("$('.panel [data-cover=enabled] .cover:not([src])')")
    report.before=await js(sizes)
    await decoded(main)
    await until("$('.panel [data-thread=\"200\"] [data-cover=load]') && $('.panel [data-thread=\"210\"] [data-cover=decode]')")
    await wait(500)
    report.after=await js(sizes)
    assert.deepEqual(report.before,report.after)
    assert.ok(await js("$('.panel [data-thread=\"220\"]').textContent.includes('Mídia não identificada')"))
    assert.deepEqual(report.requests,{[id]:1,FailClip001:1,BadImage001:1})
    await shot('erros')
    report.beforeRetry={...report.requests}
    await click('.panel [data-thread="200"] .cover-request')
    await until(`$('.panel [data-thread="200"] [data-cover=load]')`)
    assert.deepEqual(report.requests,{[id]:1,FailClip001:2,BadImage001:1})
    await start('central','catalog',{'catalog-collapsed':true, inbox:{bells:[],seen:[],items:[{
      kind:'thread',source:{board,threadId:100,postId:101,excerpt:'Vídeo da trilha',youtube:'DemoClip002',mediaKey:'teste:100:101:youtube:DemoClip002'},
      count:1,time:1798560000000,title:'Passagem pela serra',read:false}]}})
    await decoded(main)
    await click('[aria-label="Notificações"]')
    await until("$('.notification-all')")
    await click('.notification-all')
    assert.equal(await decoded('.event-snippet'),44)
    await shot('central')
    assert.equal(report.requests.DemoClip002,1)
    for(const shared of [true,false]){
      await start(shared?'compartilhar':'cancelar','catalog',{'catalog-collapsed':false})
      await until("all('[data-cover=enabled] .cover:not([src])').length===2")
      await wait(100)
      assert.deepEqual(report.requests,{[id]:1})
      await js("$('.catalog-pane').style.display='none'")
      if(shared) await decoded(main)
      else await js("$('.panel').style.display='none'")
      await wait(180)
      report.aborted=await js('window.aborts')
      assert.equal(report.aborted,shared?0:1)
      assert.deepEqual(report.requests,{[id]:1})
      await wait(450)
    }
    await start('limite','catalog')
    for (let start=100;start<172;start+=8) {
      await js(`$('.panel [data-thread="${start}"]').scrollIntoView()`)
      await until(`all('.panel .card').slice(${start-100},${start-92}).every(el=>el.querySelector('img.cover')?.naturalWidth)`)
    }
    assert.equal(Object.keys(report.requests).length,72)
    report.blobs=await js('window.blobs')
    assert.equal(report.blobs,64)
    await js(`$('.panel [data-thread="100"]').scrollIntoView()`)
    await decoded(main)
    assert.equal(report.requests.DemoClip000,2)
    await start('player','fio')
    await decoded(reader)
    assert.equal(external,0)
    await click(reader+' .cover-open')
    await until("$('.post iframe')")
    assert.equal(await js("$('.post iframe').src"),'https://www.youtube.com/embed/'+id+'?autoplay=0')
    assert.ok(external<=1)
  }
  try {
    await check()
    assert.equal(verification,0)
    for(const event of Object.values(scenes)) assert.equal(event.sensitive,0)
    console.log('Capas verificadas',Object.keys(scenes),real?report.http:'loopback')
  } finally {
    writeFileSync(join(out,real?'publica.json':'rede.json'),JSON.stringify({scenes,verification,blocked:external},null,2)+'\n')
  }
}).then(()=>app.exit(0),err=>{console.error(err);app.exit(1)})
