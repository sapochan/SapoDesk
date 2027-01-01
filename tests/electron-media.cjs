// Offline. Requer ffmpeg e o build atual. O servidor de teste só escuta no loopback.
const { app, BrowserWindow, session, protocol, ipcMain } = require('electron')
const { join } = require('node:path')
const { mkdtempSync, readFileSync, writeFileSync } = require('node:fs')
const { execFileSync } = require('node:child_process')
const { createServer } = require('node:http')
const assert = require('node:assert/strict')
const { setTimeout: wait } = require('node:timers/promises')
const { createManualSessionFetch, mediaHandler } = require('../dist-electron/electron/media-transport')
const { createMediaAccess, mediaUrl } = require('../dist-electron/electron/media-origin')
const { parseThread } = require('../dist-electron/electron/vichan')
app.setPath('userData', mkdtempSync('/tmp/sapodesk-media-'))
app.disableHardwareAcceleration()
protocol.registerSchemesAsPrivileged([{ scheme: 'chan-media',
  privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } }])

const sample = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x120:rate=10:duration=3', ...args, 'pipe:1'])
const png = sample('-frames:v', '1', '-c:v', 'png', '-f', 'image2pipe')
const jpeg = sample('-frames:v', '1', '-c:v', 'mjpeg', '-f', 'image2pipe')
const gif = sample('-frames:v', '2', '-f', 'gif')
const webm = sample('-c:v', 'libvpx', '-g', '10', '-f', 'webm')
const mp4 = sample('-c:v', 'libx264', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4')
const square = execFileSync('ffmpeg', ['-v','error','-f','lavfi','-i','testsrc2=size=384x384:rate=5:duration=59',
  '-f','lavfi','-i','anullsrc=r=44100:cl=mono:d=59','-c:a','aac','-c:v','libx264','-preset','ultrafast',
  '-b:v','96k','-g','10','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'], { maxBuffer: 8*1024*1024 })
const ranges = []
let blocked = true
const server = createServer((req, res) => {
  const path = req.url
  if (path.endsWith('abort.png')) {
    res.writeHead(200, { 'Content-Type': 'image/png' })
    res.write(png.subarray(0, 32))
    setTimeout(() => res.end(png.subarray(32)), 600)
    return
  }
  if (path.endsWith('alt.jpg') || path.endsWith('missing.png')) return res.writeHead(404).end()
  if (path === '/404.html') return res.writeHead(404, { 'Content-Type': 'text/html' }).end(readFileSync(join(__dirname, 'fixtures/iron-mask.html')))
  if (path.endsWith('alt.jpeg') && blocked) return res.writeHead(302, { Location: 'https://1500chan.org/404.html' }).end()
  const [data, mime] = path.endsWith('/square.mp4') ? [square,'video/mp4'] : path.endsWith('.jpg') ? [jpeg,'image/jpeg']
    : path.endsWith('.gif') ? [gif, 'image/gif'] : path.endsWith('.webm') ? [webm, 'video/webm']
    : path.endsWith('.mp4') ? [mp4, 'video/mp4'] : path.endsWith('.jpeg') ? [jpeg, 'image/jpeg']
    : [path.includes('-2.png') ? Buffer.from('corrupt') : png, 'image/png']
  const headers = { 'Content-Type': mime, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' }
  const match = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '')
  if (match) {
    const start = Number(match[1])
    const end = match[2] ? Math.min(data.length - 1, Number(match[2])) : data.length - 1
    ranges.push([start, end])
    res.writeHead(206, { ...headers, 'Content-Range': 'bytes ' + start + '-' + end + '/' + data.length, 'Content-Length': end - start + 1 })
    res.end(data.subarray(start, end + 1))
  } else res.writeHead(200, { ...headers, 'Content-Length': data.length }).end(data)
})
async function run() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const base = 'http://127.0.0.1:' + server.address().port
  const raw = createManualSessionFetch(session.fromPartition('persist:1500chan'))
  const media = createMediaAccess((address, init) => raw(base + new URL(address).pathname, init))
  const handler = mediaHandler(media)
  protocol.handle('chan-media', handler)
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } })
  const wc = win.webContents
  await win.loadURL('data:text/html,<body></body>')
  const files = parseThread({ posts: [{ no: 1, tim: '100-0', ext: '.png', extra_files:
    ['gif','png','webm','mp4'].map((ext,i) => ({ tim: '100-' + (i+1), ext: '.' + ext })) }] }, 'pc', 1).op.attachments
  const results = await wc.executeJavaScript(`Promise.all(${JSON.stringify(files)}.map(async f => {
    if (f.kind === 'image') {
      const image = new Image()
      image.src = f.url
      try { await image.decode(); return image.naturalWidth } catch { return 'decode' }
    }
    const video = document.createElement('video')
    document.body.append(video)
    return new Promise(resolve => {
      video.onerror = () => resolve('error ' + video.error.code)
      video.onloadedmetadata = () => { video.currentTime = 1 }
      video.onseeked = () => resolve(video.currentTime)
      video.src = f.url
      setTimeout(() => resolve('timeout'), 3500)
    })
  }))`)
  console.log('PNG, GIF, PNG inválido, WebM, MP4 e ranges', results, ranges)
  assert.deepEqual(results, [160, 160, 'decode', 1, 1])
  const partial = await handler(new Request(files[3].url, { headers: { Range: 'bytes=100-299' } }))
  assert.equal(partial.status, 206)
  assert.equal(partial.headers.get('content-range'), 'bytes 100-299/' + webm.length)
  assert.deepEqual(Buffer.from(await partial.arrayBuffer()), webm.subarray(100,300))
  const make = path => new Request('chan-media://1500chan/pc/' + path)
  assert.equal((await handler(make('src/missing.png'))).status, 404)
  const alternate = make('thumb/alt.jpg')
  const response = await handler(alternate)
  const failure = media.status(alternate.url)
  blocked = false
  media.resetVerification()
  const restored = await handler(alternate)
  await restored.arrayBuffer()
  const timeout = await raw(base + '/abort.png', { signal: AbortSignal.timeout(200), redirect: 'manual' })
  await assert.rejects(timeout.arrayBuffer(), { name: 'TimeoutError' })
  const control = new AbortController()
  const delayed = await raw(base + '/abort.png', { signal: control.signal, redirect: 'manual' })
  const body = delayed.arrayBuffer().then(() => 'completed', () => 'aborted')
  control.abort()
  console.log('Alternativa, retorno, cancelamento', response.status, failure, restored.status, media.status(alternate.url), await Promise.race([body, wait(250, 'timeout')]))
  assert.equal(response.status, 428)
  assert.equal(failure, 'verification')
  assert.equal(restored.status, 200)
  assert.equal(media.status(alternate.url), undefined)
  assert.equal(await body, 'aborted')
  win.close()
  await testPlayback()
}
app.whenReady().then(run).then(() => { console.log('Electron mídia OK'); app.exit(0) }, error => { console.error(error); app.exit(1) })

// Janela de produção com dados locais. O clique passa pelo Chromium e o teste
// observa o relógio do player, inclusive durante uma atualização automática real.
async function testPlayback() {
  const board = 'pc'
  const id = 17075530
  let calls = 0
  const respond = (channel,get) => ipcMain.handle('chan:'+channel, () => ({ok:true,value:get()}))
  respond('archive-list', () => ({ entries: [], bytes: 0 }))
  respond('archive-covers', () => {})
  respond('discover',()=>({boards:[{code:board,name:'Informática'}],source:'navigation'}))
  respond('session-state',()=>({state:'ok',revision:0}))
  respond('deletion-password-settings',()=>({ secure: false, defaultPassword: 'none' }))
  respond('library-status',()=>({configured:false}))
  respond('media-status',()=>undefined)
  ipcMain.handle('chan:form-options',()=>({ok:false,error:'Offline'}))
  const op={no:id,tim:'square',ext:'.mp4',filename:'movimento',w:384,h:384,tn_w:160,tn_h:120,
    com:'Teste de reprodução',extra_files:[{tim:'video',ext:'.webm',filename:'segundo',w:160,h:120}]}
  const thread = () => parseThread({posts:[op,...(calls>1?[{no:id+1,resto:id,com:'Nova resposta'}]:[])]},board,id)
  respond('catalog',()=>[{board,id,op:thread().op,replies:0,attachmentCount:2,activity:1}])
  let testingBoard=false
  respond('thread',()=>{
    calls++
    if(!testingBoard)return thread()
    return parseThread({posts:[{no:id,replies:2},{...op,no:id+1,resto:id,
      extra_files:[...op.extra_files,{tim:'amostra',ext:'.gif',filename:'amostra',w:160,h:120}]},
      {no:id+2,resto:id,com:'Recente'}]},board,id)
  })
  respond('board-page',()=>({board,page:0,hasNext:false,threads:[{
    thread:parseThread({posts:[{no:id},{no:id+2,resto:id,com:'Recente'}]},board,id),totalReplies:2
  }]}))
  session.defaultSession.webRequest.onBeforeRequest({urls:['https://*/*','http://*/*']},(_,done)=>done({cancel:true}))
  const win = new BrowserWindow({width:1250,height:800,frame:false,
    webPreferences:{preload:join(__dirname,'../dist-electron/electron/preload.js'),sandbox:true,contextIsolation:true}})
  win.setContentSize(1250,800)
  const wc = win.webContents
  const js = code => wc.executeJavaScript(`(()=>{const $=s=>document.querySelector(s), v=$('.post video');return ${code}})()`)
  const until = async (condition,timeout=5000)=>{
    const end=Date.now()+timeout
    do {
      if(await js('Boolean('+condition+')'))return
      await wait(80)
    } while(Date.now()<end)
    throw Error('Falha no player: '+condition+' '+JSON.stringify(await js('[v?.error?.code,v?.readyState,v?.currentTime,v?.paused,$(".media-status")?.textContent]')))
  }
  const point = async (s,click=true)=>{
    await js(`$('${s}').scrollIntoView({block:'center'})`)
    await wait(150)
    const [x,y]=await js(`(()=>{const r=$('${s}').getBoundingClientRect();return [Math.floor(r.x+r.width/2),Math.floor(r.y+r.height/2)]})()`)
    wc.sendInputEvent({type:'mouseMove',x,y})
    if(click) for(const type of ['mouseDown','mouseUp'])wc.sendInputEvent({type,x,y,button:'left',clickCount:1})
    await wait(150)
  }
  const mp4Button='.attachment:first-child .media-button'
  const webmButton='.attachment:nth-child(2) .media-button'
  const close='.expanded .media-frame > button'
  await win.loadFile(join(__dirname,'../dist/index.html'))
  await until("$('.card')")
  for (const [key,value] of Object.entries({tabs:[{board,threadId:id}],active:'pc:'+id,interval:15,'catalog-interval':0})){
    await js(`localStorage.setItem('chan.v2.${key}',${JSON.stringify(JSON.stringify(value))})`)
  }
  wc.reload()
  await until(`$('${mp4Button} img')?.naturalWidth`)
  await point(mp4Button,false)
  assert.equal(await js('!!v'),false)
  await point(mp4Button)
  await until('v?.controls && !v.paused && v.currentTime>0.2 && v.videoWidth===384 && v.videoHeight===384')
  const duration = await js('v.duration')
  assert.ok(Math.abs(duration-59)<1)
  console.log('MP4, primeiro clique',await js('[v.currentTime,v.paused,v.muted,v.volume]'))
  await js('void (window.player=v)')
  await js('v.currentTime=12')
  await until('!v.seeking && v.currentTime>12')
  await js('v.volume=0.35')
  await js('v.muted=true')
  await until("$('#post-17075531')",18000)
  assert.equal(calls,2)
  assert.ok(await js('v===window.player && !v.paused && v.currentTime>15 && v.muted && v.volume===0.35'))
  console.log('Após atualização',await js('[v.currentTime,v.paused,v.muted,v.volume]'))
  assert.ok(await js("v.getBoundingClientRect().bottom <= v.closest('.panel').getBoundingClientRect().bottom"))
  await wc.executeJavaScript("document.querySelector('.post video').requestFullscreen()",true)
  await until("document.fullscreenElement===v")
  await wc.executeJavaScript("document.exitFullscreen()")
  await until("!document.fullscreenElement && !v.paused")
  await point('.expanded video',false)
  writeFileSync(join(app.getPath('userData'),'video.png'),(await wc.capturePage()).toPNG())
  await point(close)
  assert.ok(await js('!v && window.player.paused && !window.player.isConnected'))
  await point(webmButton)
  await until('v?.controls && !v.paused && v.currentTime>0.2')
  assert.ok(await js('v.muted && v.volume===0.35 && v.currentSrc.endsWith(".webm")'))
  console.log('WebM, primeiro clique',await js('[v.currentTime,v.paused,v.muted,v.volume]'))
  await js('v.pause()')
  await js('v.currentTime=1.5')
  await until('v?.paused && !v.seeking && v.currentTime===1.5')
  await point(close)
  await js(`(()=>{const play=HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play=function(){
    HTMLMediaElement.prototype.play=play; return Promise.reject(new DOMException('Fixture','NotAllowedError'))
  }})()`)
  await point(mp4Button)
  await until("v?.paused && v.controls && $('.media-status')?.textContent.includes('reprodução')")
  await wc.executeJavaScript("document.querySelector('.post video').play()",true)
  await until("!v.paused && v.currentTime>0.1 && !$('.media-status')")
  await point(close)
  console.log('Fallback manual OK', app.getPath('userData'))

  testingBoard=true
  for(const [key,value] of Object.entries({tabs:[{board}],active:board+':','board-modes':{[board]:'board'}})){
    await js(`localStorage.setItem('chan.v2.${key}',${JSON.stringify(JSON.stringify(value))})`)
  }
  wc.reload()
  await until("$('.board-toggle')")
  await point('.board-toggle')
  await until(`$('${mp4Button} img')?.naturalWidth`)
  await point(mp4Button)
  await until('v?.controls && !v.paused && v.currentTime>0.2')
  await js('void (window.player=v)')
  await point('.board-toggle')
  await until("!v && window.player.paused && !window.player.isConnected && $('.board-toggle').ariaExpanded==='false'")
  console.log('MP4 em resposta omitida interrompido ao recolher a Board')
  const thumb='.attachment:nth-child(3) .media-button img'
  await point('.board-toggle')
  await until(`$('${thumb}')?.naturalWidth===160 && $('${thumb}').src.endsWith('.gif')`)
  assert.equal(await js(`$('${thumb}').width`),160)
  await js("localStorage.setItem('chan.v2.animate-gif','false')")
  wc.reload()
  await until("$('.board-toggle')")
  await point('.board-toggle')
  await until(`$('${thumb}')?.src.startsWith('blob:') && $('${thumb}').naturalWidth===160`)
  await point(thumb)
  await until("$('.original-image')?.src.endsWith('.gif')")
  await point('.board-toggle')
  assert.equal(await js("$('.original-image')"),null)
  console.log('GIF animado, quadro estático, abertura e recolhimento na Board OK')
}
