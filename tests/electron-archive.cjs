// npm run build && node tests/electron-archive.cjs (requer ffmpeg)
// Main, preload, IPC, protocolo e renderer reais. Dois processos com o mesmo perfil descartável.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { join, resolve } = require('node:path')
const { tmpdir } = require('node:os')
const { setTimeout: wait } = require('node:timers/promises')

if (!process.versions.electron) {
  const home = fs.mkdtempSync(join(tmpdir(), 'sapo-fg-'))
  try {
    fs.writeFileSync(join(home, 'fixture'), 'R042FG')
    for (const phase of ['capture', 'offline']) {
      require('node:child_process').execFileSync(require('electron'),
        ['--headless', '--ozone-platform=headless', __filename, phase], {
          timeout: 90000, stdio: 'inherit', env: { ...process.env,
            HOME: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home, XDG_DATA_HOME: home },
        })
    }
  } finally { fs.rmSync(home, { recursive: true, force: true }) }
  return
}

const { app, BrowserWindow, ipcMain, session, nativeImage, clipboard, ClipboardItem } = require('electron')
const home = process.env.HOME
assert(home.startsWith(join(tmpdir(), 'sapo-fg-')) && home === resolve(home))
assert.equal(fs.readFileSync(join(home, 'fixture'), 'utf8'), 'R042FG')
const offline = process.argv.at(-1) === 'offline'
const profile = join(home, 'profile')
fs.mkdirSync(profile, { recursive: true })
app.setPath('userData', profile)
app.setPath('downloads', home)
app.disableHardwareAcceleration()
const { parseCatalog, parseThread } = require('../dist-electron/electron/vichan')
const boards = [{ code: 'b', name: 'Aleatório' }, { code: 'pc', name: 'Informática' }, { code: 'c', name: 'Cultura' }]
const themes = {
  b: ['Fotografia noturna', 'Trilhas pela serra', 'Café da manhã', 'Paisagens em pixel art', 'Livros para as férias'],
  pc: ['Montando meu primeiro PC', 'Teclados mecânicos', 'Desktops de dezembro', 'Servidores caseiros', 'Programação em C'],
  c: ['Clube de leitura', 'Cinema japonês', 'Desenho de observação', 'Instrumentos musicais', 'Oficina de escrita'],
}
const reads = [], media = [], catalogs = [], forms = []
let removed = false, refresh = false, discoveries = 0
function op(board, index) {
  const no = 100 + 100 * index
  const title = themes[board][index % 5]
  return { no, sub: title, time: 1798550000 - index * 3600, name: 'Anônimo', id: 'a4c19f',
    last_modified: 1798560000 - index * 100 + (board === 'pc' ? 20 : 0),
    com: index ? ['O que vocês têm feito ultimamente?', 'Compartilhem dicas e experiências.', 'Alguma sugestão para começar?', 'Postem suas criações.'][index % 4]
      : 'Qual a melhor opção para quem está começando? Sugestões são bem-vindas.',
    replies: index ? index * 3 + 1 : 62, images: index % 7,
    ...(index % 4 === 2 ? {} : { tim: String(no), ext: '.png', filename: 'paisagem', fsize: board === 'b' && !index ? 52428800 : 2048, w: 240, h: 144, tn_w: 160, tn_h: 96 }) }
}

function landscape(seed) {
  const width = 240, height = 144
  const bitmap = Buffer.alloc(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const distance = (x - (65 + seed * 31) % 200) ** 2 + (y - 48) ** 2
    const sky = seed % 2 ? [102 + y / 2, 61 + y, 50 + y * 2] : [125 + y, 92 + y, 36 + y]
    const color = y > 108 + 16 * Math.sin(x / 37 + seed) ? [51, 39, 32]
      : y > 85 + Math.sin(x / 29 + seed / 3) * 25 ? [92, 74, 66]
      : distance < 305 ? [158, 231, 250] : sky
    bitmap.set([...color, 255], (y * width + x) * 4)
  }
  return nativeImage.createFromBitmap(bitmap, { width, height }).toPNG()
}
const images = new Map()
const sample = (...args) => require('node:child_process').execFileSync('ffmpeg', [
  '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=160x120:rate=10:duration=3', ...args, 'pipe:1',
])
const clips = offline ? {} : {
  webm: [sample('-c:v', 'libvpx', '-f', 'webm'), 'video/webm'],
  mp4: [sample('-c:v', 'libx264', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4'), 'video/mp4'],
  jpg: [sample('-frames:v', '1', '-c:v', 'mjpeg', '-f', 'image2pipe'), 'image/jpeg'],
  gif: [sample('-frames:v', '2', '-f', 'gif'), 'image/gif'],
}
require('../dist-electron/electron/media-transport').createManualSessionFetch = () => async url => {
  media.push(String(url))
  if (offline) throw Error('Sem rede')
  const path = new URL(url).pathname
  const clip = clips[path.split('.').pop()]
  if (clip) return new Response(clip[0], { headers: { 'content-type': clip[1] } })
  const seed = Number(path.split('/').pop().split('.')[0]) / 100 % 6 + (path.startsWith('/pc/') ? 3 : 0)
  if (!images.has(seed)) images.set(seed, landscape(seed))
  return new Response(images.get(seed), { headers: { 'content-type': 'image/png' } })
}
require('../dist-electron/electron/adapter').createAdapter = () => ({
  discover: async () => { discoveries++; return { boards, source: 'historical' } },
  catalog: async board => {
    catalogs.push(board)
    if (offline || board === 'c') throw Error('Conexão interrompida')
    const threads = Array.from({ length: 120 }, (_, i) => op(board, i))
    if (refresh && board === 'pc') threads.unshift({ ...op(board, 201), last_modified: 1798570000 })
    return parseCatalog([{ threads }], board)
  },
  thread: async (board, id) => {
    reads.push([board, id])
    if (offline || board === 'b') throw Error('Conexão interrompida')
    const posts = [op(board, 0)]
    for (let i = 1; i <= 62 + Number(removed); i++) {
      if (i === 1 && removed) continue
      posts.push({ no: id + i, name: 'Anônimo', resto: id, time: 1798550000 + i * 60,
        id: ['edab3c', '88ba61', 'd5869c'][i % 3],
        ...(i === 10 ? { extra_files: ['mp4', 'webm', 'gif'].map(ext => ({
          tim: 'amostra-' + ext, filename: 'amostra', ext: '.' + ext, w: 160, h: 120,
        })) } : {}),
        com: i === 1 ? '<b>Guia de montagem</b><br>Eu começaria pela placa-mãe.'
          : i === 2 ? '<a href="#101">&gt;&gt;101</a><br>Qual modelo você recomenda?'
          : '<a href="#100">&gt;&gt;100</a><br><span class="quote">&gt;Sugestões</span><br>Vale comparar as opções de memória.' })
    }
    return parseThread({ posts }, board, id)
  },
})
require('../dist-electron/electron/main')
app.whenReady().then(async () => {
  const win = BrowserWindow.getAllWindows()[0], wc = win.webContents
  for (const s of [session.defaultSession, session.fromPartition('persist:1500chan'), session.fromPartition('youtube-covers')])
    s.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (_, done) => done({ cancel: true }))
  for (const name of ['publish', 'review', 'delete-own', 'open-site', 'open-media', 'open-embed', 'form-options']) ipcMain.removeHandler('chan:' + name)
  ipcMain.handle('chan:form-options', (_, target) => {
    forms.push(target)
    return { ok: true, value: { subject:true, files: 4, formats: ['png'], flags: [], email: [], password: false } }
  })
  wc.on('console-message', details => { if (details.level === 'error') console.error(details.message.slice(0, 250)) })
  const js = expr => wc.executeJavaScript(`(() => {
    const $ = s => document.querySelector(s), all = s => [...document.querySelectorAll(s)],
      panel = $('.panel:not([hidden])'), stored = key => JSON.parse(localStorage.getItem('chan.v2.' + key))
    return (${expr})
  })()`)
  const until = async expr => {
    for (let i = 0; i < 150; i++) {
      if (await js('Boolean(' + expr + ')')) return
      await wait(60)
    }
    console.error(await js('document.body.innerText.slice(0,900)'))
    throw Error('Timeout ' + expr)
  }
  const click = async selector => {
    await until('$(' + JSON.stringify(selector) + ')')
    await js('$(' + JSON.stringify(selector) + ').click()')
    await wait(90)
  }
  const menu = async (selector, text) => {
    await click(selector)
    await js(`all('.action-menu button').find(item => item.innerText.includes(${JSON.stringify(text)})).click()`)
    await wait(260)
  }
  const size = async (width, height) => {
    win.setFullScreen(width > 1000)
    if (!wc.debugger.isAttached()) wc.debugger.attach()
    await wc.debugger.sendCommand('Emulation.setDeviceMetricsOverride', { width, height, mobile: false, deviceScaleFactor: 1 })
    await wait(250)
    assert.deepEqual(await js('[innerWidth,innerHeight]'), [width, height])
  }
  const shot = async name => {
    assert.deepEqual(await js(`all('.reader-pane,.panel:not([hidden]),.panel:not([hidden]) .toolbar,.archive-row').filter(el=>el.scrollWidth > el.clientWidth+1).map(el=>el.className)`), [])
    if (!process.env.SAPO_SHOTS) return
    fs.mkdirSync(process.env.SAPO_SHOTS, { recursive: true })
    fs.writeFileSync(join(process.env.SAPO_SHOTS, name + '.png'), (await wc.capturePage()).toPNG())
  }
  const index = () => js('window.chan.archiveList().then(result => result.value.entries)')
  if (wc.isLoading()) await new Promise(resolve => wc.once('did-finish-load', resolve))
  await size(1440, 900)
  if (offline) {
    await until("$('.archive-header') && panel.querySelector('.media-button img')?.naturalWidth")
    assert.deepEqual(await js("stored('overboard-boards')"), ['b', 'pc', 'c'])
    assert.equal(await js("panel.querySelectorAll('.post').length"), 64)
    assert.match(await js("panel.querySelector('#post-101').innerText"), /Guia de montagem/)
    assert.match(await js("panel.querySelector('#post-101').innerText"), /Removido do site/)
    assert(await js('panel.scrollTop > 0'), 'restaurou a posição offline')
    await js('panel.scrollTop = 0')
    await wait(100)
    await shot('leitor-local')
    await menu('.panel:not([hidden]) .attachment .media-caption .icon-button', 'Editar')
    await until("$('.paint-board')?.width===240")
    await click('.tab-label[title^="Local ·"]')
    await clipboard.writeText('teste de imagem')
    await menu('.panel:not([hidden]) .attachment .media-caption .icon-button', 'Copiar imagem')
    const item = (await clipboard.read()).find(item => item.types.includes('image/png'))
    assert(item, 'Imagem do post copiada para o clipboard')
    const copied = nativeImage.createFromBuffer(Buffer.from(await (await item.getType('image/png')).arrayBuffer()))
    assert.deepEqual(copied.getSize(), {width:240,height:144})
    assert.equal(copied.toBitmap()[3], 255)
    await click('.editor-tab .tab-label')
    await js("void(window.confirm=message=>{window.layerPrompt=message;return true})")
    wc.paste()
    await until("$('.paint-layers button') && window.layerPrompt?.includes('nova camada')")
    assert.equal(await js("all('.paint-layers button').length"),1)
    await js('void(delete window.confirm)')
    await click('.me-bar [title^="Desfazer"]')
    await until("!$('.paint-layers button')")
    console.log('OK cópia do post de Salvos e colagem no editor sem rede')
    await click('[aria-label="Fechar editor"]')
    console.log('OK original de Salvos aberto no editor offline')
    await click('.panel:not([hidden]) .media-button')
    await until("panel.querySelector('.original-image')?.naturalWidth === 240")
    for (const ext of ['mp4', 'webm', 'gif']) {
      const button = '#post-110 [aria-label="Abrir amostra.' + ext + '"]'
      await js(`$('${button}').scrollIntoView({block:'center'})`)
      await wc.executeJavaScript(`document.querySelector('${button}').click()`, true)
      await until(ext === 'gif' ? "$('#post-110 .original-image')?.naturalWidth===160" : "$('#post-110 video')?.currentTime>0")
      await click(ext === 'gif' ? '#post-110 [aria-expanded=true]' : '#post-110 .expanded .media-frame button')
    }
    await js("panel.scrollTop = 0")
    await menu('.attachment .media-caption .icon-button', 'Reutilizar no rascunho')
    await until("stored('drafts')?.['pc:100']?.files.length===1")
    assert.deepEqual([reads, media, forms, catalogs, discoveries], [[], [], [], [], 0])
    await click('[aria-label="Fechar aviso"]')
    await click('.archive-rail')
    await until("all('.archive-row').length===3")
    await shot('salvos')
    await size(690, 650)
    await shot('salvos-estreita')
    await click('.archive-row input')
    await click('.archive-row:nth-of-type(2) input')
    await click('.archive-selection .danger')
    await click('.archive-dialog .danger')
    await until("all('.archive-row').length===1")
    assert.equal((await index()).length, 1)
    console.log('OK reinício offline, leitor, mídias e remoção')
    return win.close()
  }
  await until("$('.catalog-pane .card')")
  await click('[aria-label="Overboard"].rail-tool')
  assert.equal(await js("all('.overboard-picker :checked').length"), 0)
  for (const code of ['b','pc','c']) await click('.overboard-picker [value="' + code + '"]')
  await click('.overboard-apply')
  await until("all('.overboard .card').length === 240 && $('.overboard-errors')")
  assert.equal(catalogs.filter(board => board === 'b').length, 1)
  const pc = '.overboard .card[data-board="pc"][data-thread="100"]'
  const b = '.overboard .card[data-board="b"][data-thread="100"]'
  assert.equal(await js("$('.overboard .card').dataset.board"), 'pc')
  await click('.overboard [aria-label="Grade"]')
  await wait(250)
  await shot('overboard')
  await size(690, 650)
  await shot('overboard-estreita')
  await size(1440, 900)
  await click('.overboard [aria-label="Lista"]')
  const elapsed = await js(`new Promise(done => {
    let count = 0, start = performance.now()
    const step = () => {
      panel.scrollTop += 65
      if (++count < 36) requestAnimationFrame(step)
      else done(Math.round(performance.now()-start))
    }
    requestAnimationFrame(step)
  })`)
  console.log('Rolagem de 240 cartões, 36 quadros em', elapsed, 'ms')
  await wait(200)
  const anchor = await js(`all('.overboard .card').find(item=>item.getBoundingClientRect().top > 130).dataset.threadKey`)
  const top = () => js(`$('[data-thread-key="${anchor}"].card:not(.catalog-pane .card)').getBoundingClientRect().top`)
  const before = await top()
  refresh = true
  await click('.overboard [aria-label="Atualizar"]')
  await until("all('.overboard .card').length === 241")
  assert(Math.abs(await top() - before) < 3)
  await js('panel.scrollTop=0')
  await menu(pc + ' .card-actions button', 'Salvar fio')
  await menu(b + ' .card-actions button', 'Salvar fio')
  assert.match(await js("$('.archive-dialog').innerText"), /50 MB/)
  await click('.archive-dialog .secondary')
  await wait(350)
  const entries = await index()
  assert.equal(entries.find(item => item.board === 'pc').postIds.length, 63)
  assert.equal(entries.find(item => item.board === 'b').complete, false)
  assert.equal(entries.find(item => item.board === 'b').originals, false)
  assert(entries.every(entry => !entry.pending))
  await click('.overboard [aria-label="Criar fio na Overboard"]')
  assert.equal(await js("all('.overboard-destination .menu-action').length"), 3)
  assert.equal(await js("!!$('.composer-float')"), false)
  await click('.overboard-destination .menu-action:nth-of-type(2)')
  await until("$('.composer-float .compose-text')?.dataset.draft==='pc:'")
  await click('.composer-float [aria-label="Minimizar rascunho"]')
  await click('.overboard .board-view-switch button:first-child')
  await click('.overboard [data-board="pc"][data-thread="100"] .board-reply')
  await until("$('.composer-float .compose-text')?.dataset.draft==='pc:100'")
  await js("$('.composer-float .subject-field input').focus()")
  await wc.insertText('Título no Overboard')
  await click('.composer-float .search-trigger')
  await until("$('.internet-picker input')")
  await click('.composer-float [aria-label="Editar mídia"]')
  await until("$('.media-editor .me-empty')")
  await clipboard.write([new ClipboardItem({'image/png':new Blob([landscape(1)],{type:'image/png'})})])
  wc.paste()
  await until("$('.paint-board')?.width===240")
  await click('.archive-rail')
  await click('.editor-tab .tab-label')
  await js("all('.me-actions button').find(b=>b.innerText==='Anexar como novo').click()")
  await until("$('.overboard:not([hidden]) .composer-float .draft-file') && !$('.editor-tab')")
  assert.equal(await js("$('.composer-float .compose-text').dataset.draft"),'pc:100')
  assert.equal(await js("$('.composer-float .subject-field input').value"),'Título no Overboard')
  await click('.composer-float [aria-label="Voltar aos anexos"]')
  await menu('.composer-float .draft-file [aria-label^="Ações de"]','Remover do rascunho')
  await until("!stored('drafts')?.['pc:100']?.files?.length")
  console.log('OK aplicação na resposta rápida do Overboard após visitar Salvos')
  await click('.overboard .board-view-switch button:last-child')
  await click(pc)
  await until("stored('active')==='pc:100' && panel.querySelector('#post-102')")
  await js("panel.querySelector('#post-100 .media-frame').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}))")
  await until("all('.action-menu button').some(b=>b.innerText==='Editar')")
  await js("all('.action-menu button').find(b=>b.innerText==='Editar').click()")
  await until("$('.paint-board')?.width===240")
  await click('[aria-label="Fechar editor"]')
  console.log('OK edição pelo contexto do post')
  await menu('.panel:not([hidden]) #post-101 .post-actions button', 'Salvar post')
  assert.equal((await index()).length, 3)
  await click('.archive-rail')
  await click('[aria-label="Ações de Fio /pc/ · #100"]')
  await click('.archive-auto input')
  await until("$('.archive-auto input')?.checked")
  await js("document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))")
  await js("all('.tab-label').find(el=>el.innerText.includes('Montando')).click()")
  const count = reads.length
  removed = true
  await click('.panel:not([hidden]) [aria-label="Atualizar"]')
  await until("panel.querySelector('#post-102 .quote[data-local]')")
  await js("panel.querySelector('#post-102 .quote').focus()")
  await until("$('.quote-preview')?.innerText.includes('Guia de montagem')")
  await click('.quote-preview .text-link:last-child')
  await until("$('.archive-header') && panel.querySelector('#post-101')")
  await until("panel.querySelector('#post-163')")
  assert.equal(reads.length, count + 1, 'automático aproveitou a consulta do leitor')
  await menu('[aria-label="Opções da cópia local"]', 'Atualizar arquivo')
  await click('[aria-label="Opções da cópia local"]')
  await click('.archive-auto input')
  await until("$('.archive-auto input')?.checked===false")
  await js("document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))")
  await until("panel.querySelector('#post-101')?.innerText.includes('Removido do site')")
  await click('.archive-rail')
  await until("all('.archive-row').length===3")
  await js("$('.archive-filters input').focus()")
  await wc.insertText('montagem')
  await until("all('.archive-row').length===2")
  await click('[aria-label="Recolher catálogo lateral"]')
  await click('[aria-label="Abrir Fio /pc/ · #100"]')
  await until("$('.archive-header') && panel.querySelector('#post-163')")
  await js('panel.scrollTop=400')
  await wait(300)
  await js(`localStorage.setItem('chan.v2.tabs',JSON.stringify(stored('tabs').filter(t=>t.board.startsWith('@local/'))))`)
  await wait(300)
  console.log('OK Overboard, compartilhamento, destino, Salvos, atualização e citação local')
  win.close()
}).catch(error => { console.error(error); app.exit(1) })
