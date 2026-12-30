// npm run build && node tests/electron-images.cjs · Electron headless e ffmpeg
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { join, resolve } = require('node:path')
const { tmpdir } = require('node:os')
const { setTimeout: wait } = require('node:timers/promises')
const { execFileSync } = require('node:child_process')
const { Readable } = require('node:stream')

const live = process.argv.at(-1)==='public'
if (!process.versions.electron) {
  const home = fs.mkdtempSync(join(tmpdir(), 'sapo-images-'))
  try {
    fs.writeFileSync(join(home, 'fixture'), 'R042H')
    for (const phase of live ? ['public'] : ['picker','import', 'restart']) {
      execFileSync(require('electron'), ['--headless', '--ozone-platform=headless', '--ozone-override-screen-size=1920,1080', __filename, phase],
        { stdio: 'inherit', timeout: live ? 120000 : 65000, env: { ...process.env, HOME: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home, XDG_DATA_HOME: home } })
    }
  } finally { fs.rmSync(home, { recursive: true, force: true }) }
  return
}

const { app, BrowserWindow, Menu, clipboard, ClipboardItem, dialog, session, ipcMain, nativeImage } = require('electron')
const home = process.env.HOME
assert(home.startsWith(join(tmpdir(), 'sapo-images-')) && home === resolve(home))
assert.equal(fs.readFileSync(join(home, 'fixture'), 'utf8'), 'R042H')
const picker = live || process.argv.at(-1)==='picker'
const restart = process.argv.at(-1) === 'restart'
const profile = join(home, picker?'picker':'profile'), folder = join(home, picker?'acervo':'Imagens')
for (const dir of [profile, folder]) fs.mkdirSync(dir, { recursive: true })
fs.writeFileSync(join(profile, 'pasta-midia.json'), JSON.stringify(folder))
app.setPath('userData', profile)
app.setPath('downloads', home)
app.disableHardwareAcceleration()

const { parseCatalog, parseThread } = require('../dist-electron/electron/vichan')
const titles = ['Fotografia de paisagem', 'Animações em loop', 'Trilhas pelo interior', 'Fotografia analógica', 'Desenho digital', 'Céu de verão']
const ops = titles.map((sub, i) => ({ no: 100 + i * 10, sub, name: 'Anônimo', time: 1798550000,
  com: i ? 'Compartilhem suas criações.' : 'Alguém tem fotos do pôr do sol na serra?', replies: 3, images: 0 }))
require('../dist-electron/electron/adapter').createAdapter = () => ({
  discover: async () => ({ boards: [{code: 'b', name: 'Aleatório'}], source: 'historical' }),
  catalog: async board => parseCatalog([{ threads: ops }], board),
  thread: async (board, id) => parseThread({posts: [ops[0], ...['Tenho algumas de domingo.', 'Qual câmera você usou?', 'Uma compacta antiga.']
    .map((com, i) => ({ no: 101+i, resto: 100, time: 1798550100+i*100, com, name: 'Anônimo' }))]}, board, id),
})
const source = require('../dist-electron/electron/image-source')
const gif = execFileSync('ffmpeg', ['-v','error','-f','lavfi','-i','testsrc2=size=160x120:rate=5:duration=1','-f','gif','pipe:1'])
const webp = execFileSync('ffmpeg', ['-v','error','-f','lavfi','-i','testsrc2=size=160x120:rate=5:duration=1','-f','webp','pipe:1'])
function landscape(seed, width = 300) {
  const height = 180, bitmap = Buffer.alloc(width * height * 4)
  for (let y=0; y<height; y++) for (let x=0; x<width; x++) {
    const sun = (x-80-seed*29)**2 + (y-75)**2 < 330
    const color = y>143+Math.sin(x/56+seed)*21 ? [48,30,32] : y>114+Math.cos(x/41)*24 ? [94,65,85] :
      sun ? [146,233,255] : [140+seed*14,70+y,58+1.6*y]
    bitmap.set([...color,255], (y*width+x)*4)
  }
  return nativeImage.createFromBitmap(bitmap, {width,height}).toPNG()
}
const files = { 'ondas.gif': gif, 'ondas.webp':webp, 'serra.png': landscape(1), 'nuvens.png': landscape(2), 'panorama.png': landscape(3, 601),
  'noite.png': landscape(4), 'invalida.png': Buffer.from('89504e470d0a1a0a', 'hex') }
const base = 'https://imagens.example/'
const connect = async (url, signal) => {
  assert.equal(url.origin + '/', base)
  if (url.pathname === '/lenta.png') return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
  const bytes = files[url.pathname.slice(1)]
  return Object.assign(Readable.from([bytes]), { statusCode: 200, headers: {'content-length': bytes.length} })
}
const fetchImage = source.fetchImage
if (!live) source.fetchImage = (url, signal, progress) => fetchImage(url, signal, progress, connect)
if (!live) source.publicHost = async host => assert(['www.google.com','duckduckgo.com','www.bing.com','imagens.example'].includes(host))
require('../dist-electron/electron/main')

app.whenReady().then(async () => {
  const win = BrowserWindow.getAllWindows()[0], wc = win.webContents
  wc.on("console-message",details=>{ if(details.level==="error") console.error(details.message.slice(0,160)) })
  for (const s of [session.defaultSession, session.fromPartition('persist:1500chan'), session.fromPartition('youtube-covers')])
    s.webRequest.onBeforeRequest({ urls: ['http://*/*','https://*/*'] }, (_, done) => done({ cancel: true }))
  for (const name of ['publish','review','delete-own','open-site','form-options']) ipcMain.removeHandler('chan:'+name)
  ipcMain.handle('chan:form-options', () => ({ ok: true, value: { subject:true, password:true, files: live?12:4, formats: ['gif','png','jpg','webp','avif'], maxWidth: live?16000:600,
    maxBytes: 12*1024**2, email: ['sage','noko'], flags: [], spoiler: true, embed:true } }))
  const isolated = session.fromPartition('internet-images', { cache: false })
  if (!live) isolated.protocol.handle('https', request => {
    const url = new URL(request.url)
    if (url.hostname === 'imagens.example') return new Response(files[url.pathname.slice(1)], {
      headers: {'content-type': url.pathname.endsWith('gif') ? 'image/gif' : 'image/png'},
    })
    if (picker && url.hostname==='www.bing.com') {
      const thumbs = Array.from({length:6},(_,i)=>landscape(i).toString('base64'))
      const cards = Array.from({length:65},(_,i)=>{
        const name = i===5 ? 'ondas.webp' : ['serra.png','ondas.gif','nuvens.png','panorama.png'][i%4]
        const original = i===4 ? '' : encodeURIComponent(base+name+'?id='+i)
        return '<a href="https://www.bing.com/images/search?view=detail&amp;mediaurl='+original+'&amp;expw=300&amp;exph=180&amp;rurl=https%3A%2F%2Fimagens.example%2Forigem"><img alt="Serra ao entardecer" src="data:image/png;base64,'+thumbs[i%6]+'"></a>'
      }).join('')
      return new Response('<style>body{margin:0}img{width:180px;height:130px}</style>'+cards, {headers:{'content-type':'text/html'}})
    }
    return new Response('<style>body{margin:0}img{width:180px;height:120px}</style>' +
      '<a href="'+base+'ondas.gif"><img src="'+base+'noite.png"></a><img src="'+base+'serra.png"><img src="'+base+'nuvens.png">',
      { headers: {'content-type':'text/html'} })
  })
  let menu, warning, choice=0
  Menu.prototype.popup = function () { menu = this }
  dialog.showMessageBox = async (_, options) => { warning = options; return { response: choice } }
  dialog.showSaveDialog = async () => ({ filePath: join(home, 'copia.gif'), canceled: false })
  const js = (expr, page = wc) => page.executeJavaScript(`(() => {
    const $ = s => document.querySelector(s), all = s => [...document.querySelectorAll(s)],
      stored = key => JSON.parse(localStorage.getItem('chan.v2.' + key)), draft = stored('drafts')?.['b:100']
    return (${expr})
  })()`)
  async function until(expr, page = wc) {
    for (let i = 0; i < 120; i++) {
      if (typeof expr === 'function' ? await expr() : await js('Boolean(' + expr + ')', page)) return
      await wait(60)
    }
    console.error(await js('document.body.innerText.slice(-850)', page))
    throw Error('Tempo esgotado em ' + expr)
  }
  async function click(selector, page = wc) {
    const item = '$('+JSON.stringify(selector)+')'
    await until(item, page)
    await js(item+'.click()', page)
    await wait(80)
  }
  async function set(selector, value, page = wc) {
    await until("$("+JSON.stringify(selector)+")",page)
    await js(`(() => {const el=$('${selector}')
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,'${value}')
      el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}))})()`, page)
  }
  const send = (selector, type, name) => js(`(() => {
    const data = new DataTransfer()
    data.setData('text/plain','${base + name}')
    return !document.querySelector('${selector}').dispatchEvent(${type === 'paste'
      ? "new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true})"
      : "new DragEvent('drop',{dataTransfer:data,bubbles:true,cancelable:true})"})
  })()`)
  async function shot(name) {
    if (!process.env.SAPO_SHOTS) return
    fs.mkdirSync(process.env.SAPO_SHOTS, { recursive: true })
    await wait(280)
    fs.writeFileSync(join(process.env.SAPO_SHOTS, name+'.png'), (await wc.capturePage()).toPNG())
  }
  win.setSize(1250,800)
  await until("$('.catalog-pane .card')")
  if (!restart) {
    const seed = { 'image-engine': picker ? 'bing':'google', tabs:[{board:'b'},{board:'b',threadId:100}], active:'b:100', interval:0, 'catalog-interval':0 }
    await js(`Object.entries(${JSON.stringify(seed)}).forEach(([k,v])=>localStorage.setItem('chan.v2.'+k,JSON.stringify(v)))`)
    wc.reload()
  }
  await until("$('#post-100') && $('.composer-inline .compose-text')")
  const button = '[aria-label="Buscar na internet"]'
  const area = '.composer-inline .compose-text'
  if (picker) {
    const flow = live ? require('./images-public.cjs') : require('./images-picker.cjs')
    await flow({win,wc,js,set,click,until,shot,wait,folder,profile,files,isolated,area,landscape,
      choice:n=>{choice=n}, warning:()=>warning,menu:()=>menu})
    return win.close()
  }
  if (!restart) {
    await set(area,'Separei estas imagens para o fio.')
    assert(await send(area, 'paste', 'noite.png'))
    await until("draft?.files.length===1")
    assert(await send(area,'drop','invalida.png'))
    await until("document.body.innerText.includes('corrompida')")
    assert(await send(area,'drop','lenta.png'))
    await until("$('.toast-actions progress')")
    await click('.toast-actions .secondary')
    await until("document.body.innerText.includes('Download cancelado')")
  }
  await click('.composer-inline '+button)
  await click('.advanced-link')
  const search = BrowserWindow.getAllWindows().find(w => w !== win)
  const bar = search.webContents, web = search.contentView.children[0].webContents
  await until("$('.image-browser strong')?.innerText.includes('#100')", bar)
  assert.equal(web.session, isolated)
  assert.notEqual(web.session, session.fromPartition('persist:1500chan'))
  assert.equal(web.session.isPersistent(), false)
  assert.equal(await js("typeof window.chan",bar),'undefined')
  if (restart) {
    assert.equal(await js("$('select').value", bar),'duckduckgo')
    assert.equal(await js("$('input').value", bar),'')
    assert.equal(web.getURL(),'')
    assert.equal(await js('draft.subject'),'Rascunho guardado')
    assert.equal(await js('draft.body'),'Separei estas imagens para o fio.')
    assert.equal(await js('draft.files.length'),4)
    await until("$('.draft-thumbnail img')?.naturalWidth")
    assert.deepEqual(fs.readFileSync(join(folder,'ondas.gif')),gif)
    console.log('OK reinício, preferência, ausência de histórico, rascunho e pasta')
    return win.close()
  }
  search.setSize(690,650)
  await wait(200)
  await set('input','montanhas',bar)
  await click('.primary',bar)
  await until(() => web.getURL().includes('google.com') && !web.isLoading())
  await set('select','bing',bar)
  await until(() => web.getURL().includes('bing.com') && !web.isLoading())
  await click('button[aria-pressed]',bar)
  await until(() => web.getURL().includes('animatedgif') && !web.isLoading())
  await set('select','duckduckgo',bar)
  await until(() => web.getURL().includes('iaf=') && !web.isLoading())
  await click('[title=Voltar]',bar)
  await until(() => web.getURL().includes('bing.com') && !web.isLoading())
  await click('[title=Avançar]',bar)
  await until(() => web.getURL().includes('duckduckgo') && !web.isLoading())
  await click('[title=Atualizar]',bar)
  await until("document.images[0]?.naturalWidth",web)
  assert.deepEqual(await js("[typeof require,typeof process,typeof chan,typeof searchBar]",web),Array(4).fill('undefined'))
  assert(await js("$('.image-browser form').scrollWidth<=innerWidth",bar))
  console.log('OK três mecanismos, GIFs, navegação, barra estreita e isolamento')
  async function context(x,label) {
    menu = undefined
    for (const type of ['mouseDown','mouseUp']) web.sendInputEvent({type,button:'right',x,y:48,clickCount:1})
    await until(() => menu)
    const item = menu.items.find(i => i.label===label)
    assert(item?.enabled, label)
    item.click()
    await wait(100)
  }
  await context(85,'Copiar endereço da imagem')
  assert.equal(await clipboard.readText(), base+'ondas.gif')
  await context(85,'Abrir imagem original')
  await until(() => web.getURL() === base+'ondas.gif' && !web.isLoading())
  await click('[title=Voltar]',bar)
  await until("document.images.length===3 && document.images[0].naturalWidth",web)
  await context(85,'Salvar como…')
  await until(() => fs.existsSync(join(home,'copia.gif')))
  assert.deepEqual(fs.readFileSync(join(home,'copia.gif')),gif)
  await context(85,'Salvar na /b/ folder')
  await until(() => fs.existsSync(join(folder,'ondas.gif')))
  await click('.tab-label')
  await until("$('.tab-label').getAttribute('aria-current')==='page'")
  await context(85,'Anexar e continuar pesquisando')
  await until('draft.files.length===2')
  const file = await js('draft.files[1]')
  assert.deepEqual([file.width,file.height,file.format],[160,120,'gif'])
  assert.deepEqual(fs.readFileSync(join(profile,'anexos',file.id+'.bin')),gif)
  assert.equal(await js("$('input').value",bar),'montanhas')
  assert(!await js("stored('drafts')['b:']?.files?.length"))
  await js("all('.tab-label')[1].click()")
  await until("$('.panel:not([hidden]) .draft-thumbnail img')?.naturalWidth")
  await context(230,'Selecionar imagem')
  await context(430,'Selecionar imagem')
  await until("$('.search-status').innerText.includes('Anexar (2)')",bar)
  await click('.search-status .text-link',bar)
  await until('draft.files.length===4')
  await until(() => search.isDestroyed())
  await click('.composer-inline [aria-label="Voltar aos anexos"]')
  assert.equal(await js('draft.body'),'Separei estas imagens para o fio.')
  assert.deepEqual(await js('draft.files.map(f=>f.original)'),['noite.png','ondas.gif','serra.png','nuvens.png'])
  await js("$('.composer-inline .draft-file:last-child').scrollIntoView({block:'end'})")
  await shot('rascunho')
  await set('.composer-inline .subject-field input','Rascunho guardado')
  const frame = async () => {
    const rect = await js(`(() => {
      const {x,y,width,height}=$('[aria-label="Inspecionar ondas.gif"] img').getBoundingClientRect()
      return {x:Math.round(x), y:Math.round(y), width:Math.floor(width), height:Math.floor(height)}
    })()`)
    return (await wc.capturePage(rect)).toBitmap()
  }
  const first = await frame()
  await wait(340)
  assert(first.length && !first.equals(await frame()), 'GIF alterna quadros na prévia')
  console.log('OK URL, cancelamento, imagem corrompida, GIF intacto, seleção e anexos')
  await click('.panel:not([hidden]) .composer-inline .composer-heading button')
  if (!await js("!!$('.quick-reply .advanced-link')")) await click('.quick-reply '+button)
  await click('.quick-reply .advanced-link')
  const quick = BrowserWindow.getAllWindows().find(w => w !== win)
  await until("$('.image-browser strong')?.innerText.includes('#100')",quick.webContents)
  const quickView = quick.contentView.children[0].webContents
  await set('input','teste',quick.webContents)
  await click('.primary',quick.webContents)
  await until("document.images[0]?.naturalWidth",quickView)
  menu = undefined
  for (const type of ['mouseDown','mouseUp']) quickView.sendInputEvent({type,button:'right',x:230,y:48,clickCount:1})
  await until(() => menu)
  menu.items.find(item => item.label === 'Editar').click()
  await until("$('.paint-board')?.width>=300")
  assert.equal(await js("$('.me-name').innerText"),'serra.png')
  assert.equal(await js("$('.me-actions select[aria-label^=Rascunho]').value"),'b:100')
  await click('[aria-label="Fechar editor"]')
  assert.equal(await js('draft.files.length'),4)
  console.log('OK pesquisa da resposta rápida abre o editor sem anexar implicitamente')
  await js("$('.app-toast button[aria-label=\"Fechar aviso\"]')?.click()")
  await shot('resposta-rapida')
  await clipboard.writeText(base+'panorama.png')
  await click('.quick-reply [aria-label="Opções do compositor"]')
  await js("all('.action-menu button').find(el=>el.innerText.includes('transferência')).click()")
  await until(() => fs.existsSync(join(folder,'panorama.png')))
  assert.match(warning.message,/Limite de anexos/)
  assert.equal(await js('draft.files.length'),4)
  await click('.rail-tool[aria-label="/b/ folder"]')
  await until("$('.library-file[data-path=\"ondas.gif\"]')")
  assert(await send('.library','drop','serra.png'))
  await until("$('.library-file[data-path=\"serra.png\"]')")
  await js(`(() => {
    const data = new DataTransfer()
    Object.defineProperty(data, 'effectAllowed', { value: 'copy' })
    const bytes = Uint8Array.from(atob('${files['noite.png'].toString('base64')}'), c => c.charCodeAt(0))
    data.items.add(new File([bytes], 'noite.png', {type:'image/png'}))
    $('.library').dispatchEvent(new DragEvent('drop',{dataTransfer:data,bubbles:true,cancelable:true}))
  })()`)
  await until(`$('.library-file[data-path="noite.png"]')`)
  assert.deepEqual(fs.readFileSync(join(folder,'noite.png')),files['noite.png'])
  await js(`$('.library-file[data-path="noite.png"]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:400,clientY:260}))`)
  await until("all('.fm-context button').some(b=>b.innerText==='Editar')")
  await js("all('.fm-context button').find(b=>b.innerText==='Editar').click()")
  await until("$('.paint-board')?.width>=300")
  assert.equal(await js("$('.me-name').innerText"),'noite.png')
  await click('[aria-label="Fechar editor"]')
  assert.deepEqual(fs.readFileSync(join(folder,'noite.png')),files['noite.png'])
  console.log('OK edição pela pasta sem alterar o original')
  await clipboard.write([new ClipboardItem({'image/png': new Blob([files['nuvens.png']], {type:'image/png'})})])
  await click('[aria-label="Ações da pasta"]')
  await js("all('.action-menu button').find(el=>el.innerText.includes('transferência')).click()")
  await until(`$('.library-file[data-path="imagem.png"]')`)
  await js("$('.app-toast button[aria-label=\"Fechar aviso\"]')?.click()")
  await click('[aria-label="Ações da pasta"]')
  await shot('pasta')
  await js("all('.action-menu button').find(el=>el.innerText.includes('Buscar na internet')).click()")
  await until(() => BrowserWindow.getAllWindows().length === 2)
  BrowserWindow.getAllWindows().find(w => w !== win).close()
  console.log('OK resposta rápida, área de transferência, limite, alternativa e arraste na pasta')
  win.close()
}).catch(error => { console.error(error); app.exit(1) })
