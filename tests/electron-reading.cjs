// Após npm run build, executar no Electron headless. O argumento opcional "antes" mede a versão anterior.
const { app, BrowserWindow, ipcMain, protocol, session } = require('electron')
const { mkdtempSync, writeFileSync, mkdirSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const assert = require('node:assert/strict')
const { setTimeout: wait } = require('node:timers/promises')
const themes = process.argv.includes('themes')
const profile = themes && process.env.SAPO_THEME_PROFILE || mkdtempSync(join(tmpdir(), 'sapodesk-leitura-'))
const before = process.argv.includes('antes')
const output = join(process.env.SAPO_SHOTS || profile, before ? 'antes' : 'depois')
mkdirSync(output, { recursive: true })
app.setPath('userData', profile)
app.disableHardwareAcceleration()
protocol.registerSchemesAsPrivileged([{ scheme: 'chan-media', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }])

const board = 'pc'
const id = 17075440
const sizes = [[1578,893], [616,353], [570,920], [1280,480], [48,40]]
const file = (index, name) => {
  const [width,height] = sizes[index]
  const scale = Math.min(1,255 / Math.max(width,height))
  return { kind:'image', url:'chan-media://1500chan/pc/src/' + index + '.png',
    thumbnail:'chan-media://1500chan/pc/thumb/' + index + '.png', format:'png',
    thumbnailWidth:Math.round(width*scale), thumbnailHeight:Math.round(height*scale),
    width,height,name:name + '.png',size:width*height }
}
const text = (text,...styles) => ({text,styles})
const quote = n => ({text:'>>' + (id+n),quote:{board,threadId:id,postId:id+n}})
function post(n,comment,attachments=[]) {
  return { id:id+n, author:n===2?'Maré':'Anônimo', tripcode:n===2?'!Nuvem7Azul':undefined,
    authorId:['a4c19f','5b92ea','d58c75','86dfc1'][n%4],subject:n?'':'Paisagens em pixel art',
    timestamp:Date.UTC(2026,11,29,16,10+n,23),comment,attachments }
}
const op = post(0,[text('Qual das versões vocês usariam como papel de parede?\nEstou testando paletas diferentes para o mesmo desenho.')])
const replies = [
  post(1,[quote(0),text('\nA primeira. As cores do céu ficaram boas.')]),
  post(2,[quote(1),text('\n>cores do céu','greentext'),text('\nTambém gostei.  Eu deixaria o horizonte um pouco mais baixo.\n'),
    text('Editado','heading'),text(' — vale comparar com a versão '),text('sem estrelas','spoiler'),text('.')]),
  post(3,[quote(2),text('\nEssa foi a primeira versão, ainda com a paleta original.\n\nO desenho começou com quatro tons de azul. Depois acrescentei o laranja no horizonte para separar melhor as montanhas do fundo.\n\n'),
    text('Uma dica','bold'),text(' para quem está começando — experimentem reduzir a imagem até a largura de uma miniatura e confiram se ainda dá para reconhecer as formas. Isso ajuda a encontrar detalhes que se perdem quando a imagem fica pequena.\n\nVale também olhar de longe. Se a silhueta ainda estiver clara, dá para voltar ao tamanho original e trabalhar nas sombras.')],[file(0,'horizonte')]),
  post(4,[quote(3),text('\nNo celular prefiro a vertical.')],[file(2,'serra-ao-entardecer')]),
  post(5,[text('Duas variações e uma amostra pequena da paleta.')],[file(1,'amanhecer'),file(3,'vista-panoramica-das-montanhas-com-nuvens-na-linha-do-horizonte'),file(4,'paleta')]),
  post(6,[],[file(1,'anoitecer')]),
  post(7,[quote(3),text('\nA segunda versão ficou mais suave.')],[file(1,'crepusculo')]),
  post(8,[text('Outra opção, para quem usa dois monitores.')],[{...file(3,'panorama'),spoiler:true}]),
  {...post(9,[text('Trilha para acompanhar.')]),embedded:true,embed:{provider:'youtube',id:'ABcdefgh123'}},
  {...post(10,[text('Sem miniatura.')],[{...file(2,'ausente'),thumbnail:'chan-media://1500chan/pc/thumb/missing.png'}]),removedFiles:1},
  ...Array.from({length: 300},(_,i)=>post(11+i,[quote(i<12?1:9+i),text('\n' + (i?'Gostei.':'A'.repeat(280)))]))
]
function respond(channel,get) {
  ipcMain.handle('chan:'+channel,(_, ...args)=>({ok:true,value:get(...args)}))
}
respond('discover',()=>({boards:[{code:board,name:'Informática'}],source:'navigation'}))
respond('session-state',()=>({state:'ok',revision:0}))
respond('download-folder',()=>profile)
respond('deletion-password-settings',()=>({ secure: false, defaultPassword: 'none' }))
respond('library-status',()=>({configured:false}))
respond('archive-list',()=>({entries:[],bytes:0}))
respond('archive-covers',()=>{})
respond('media-status',()=> 'missing')
ipcMain.handle('chan:form-options',()=>({ok:false,error:'Offline'}))
const titles = ['Paisagens em pixel art','Montando meu primeiro PC','Fotos da sua estação de trabalho','Recomendem jogos leves','Desenho e animação','Teclados mecânicos','Música para programar','Emulação de clássicos','Qual monitor escolher?','Programação','Coleção de wallpapers']
respond('catalog',()=>titles.map((subject,i)=>({board,id:id+i*500,op:{...op,id:id+i*500,subject,
  attachments:i%3===1?[]:[file(i%4,'capa')],comment:[text(['Compartilhem suas criações.','Dicas de peças e configurações.','Como vocês organizam os cabos?','Coisas para jogar no fim de semana.'][i%4])]},
  replies:i?10+i:replies.length,attachmentCount:7,activity:1000-i})))
respond('board-page',()=>({board,page:0,hasNext:false,threads:[{thread:{board,id,op,replies:replies.slice(0,7)},totalReplies:310}]}))
let missing = false
respond('thread',()=>({board,id,op,countConfirmed:true,replies:missing ? replies.filter(p=>p.id!==id+3) : replies}))

app.whenReady().then(async()=>{
  session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,done)=>done({cancel:true}))
  const images = new Map()
  let originals = 0
  protocol.handle('chan-media',request=>{
    const path = new URL(request.url).pathname
    if(path.includes('/src/')) originals++
    return new Response(images.get(path),{status:images.has(path)?200:404,headers:{'Content-Type':'image/png','Access-Control-Allow-Origin':'*'}})
  })
  const win = new BrowserWindow({width:1250,height:800,frame:false,
    webPreferences:{preload:join(__dirname,'../dist-electron/electron/preload.js'),sandbox:true,contextIsolation:true}})
  win.setContentSize(1250,800)
  const wc = win.webContents
  const js = code=>wc.executeJavaScript('(() => { const $=s=>document.querySelector(s), panel=$(".panel:not([hidden])"); return '+code+'})()')
  const click = async s=>{await js('$('+JSON.stringify(s)+').click()');await wait(120)}
  const until = async expr=>{
    for(let i=0;i<100;i++){if(await js('Boolean('+expr+')'))return;await wait(80)}
    throw Error('Ausente: '+expr)
  }
  // PNGs gerados localmente, sem acesso a serviços de imagens.
  await win.loadURL('about:blank')
  for(const [i] of sizes.entries()){
    const f=file(i,'teste')
    for(const [kind,w,h] of [['thumb',f.thumbnailWidth,f.thumbnailHeight],['src',f.width,f.height]]){
      const png=await js(`(()=>{
        const c=document.createElement('canvas'), p=c.getContext('2d')
        c.width=${w}; c.height=${h}
        const colors=[['#353465','#d96c82','#ffbe86'],['#2b577f','#97b4be','#ffdc95'],['#502968','#b54d79','#ffa560'],['#105369','#589f92','#f1dc93'],['#816191','#c46b81','#eead8b']][${i}]
        const gradient=p.createLinearGradient(0,0,0,c.height*.72)
        colors.forEach((v,i)=>gradient.addColorStop(i/2,v))
        p.fillStyle=gradient;p.fillRect(0,0,c.width,c.height)
        p.fillStyle='#fff3c3';p.beginPath();p.arc(c.width*.63,c.height*.44,Math.min(c.height,c.width)*.15,0,7);p.fill()
        const u=Math.max(1,Math.floor(c.width/120))
        for(let i=0;i<40;i++)p.fillRect((i*73%123)/123*c.width,(i*41%53)/160*c.height,u/2,u/2)
        for(let j=0;j<3;j++){
          p.fillStyle=['#755276','#403657','#192137'][j]
          for(let x=0;x<c.width;x+=u){
            const t=x/c.width
            const y=.56+j*.14+.10*Math.sin(t*9+j*4)+.04*Math.cos(t*25+j)+.015*Math.sin(t*90)
            p.fillRect(x,Math.round(y*c.height/u)*u,u,c.height)
          }
        }
        return c.toDataURL().split(',')[1]
      })()`)
      images.set('/pc/'+kind+'/'+i+'.png',Buffer.from(png,'base64'))
    }
  }
  if (themes) {
    const check = require('./reading-themes.cjs')
    await check({ win, js, until, click, output, board, id, replies, file, originals: () => originals })
    app.quit()
    return
  }
  await win.loadFile(join(__dirname,'../dist/index.html'))
  await until("$('.card')")
  for(const [key,value] of Object.entries({tabs:[{board},{board,threadId:id}],active:'pc:'+id,interval:0,'catalog-interval':0,
    'personal-posts':[{board,threadId:id,postId:id+2,date:1,excerpt:'Teste'}]})){
    await js(`localStorage.setItem('chan.v2.${key}',${JSON.stringify(JSON.stringify(value))})`)
  }
  wc.reload()
  const sel=n=>'#post-'+(id+n)
  await until(`$('${sel(310)}') && $('.card')`)
  if(await js(`panel.querySelector('.composer-heading button')?.ariaExpanded==='true'`))await click('.panel:not([hidden]) .composer-heading button')
  if (process.argv.includes('removed')) {
    const refresh = '.panel:not([hidden]) button[aria-label="Atualizar"]'
    await click(sel(3)+' .media-button')
    await until("$('.expanded .original-image')?.naturalWidth")
    await js("window.loadedImage=$('.expanded .original-image'), true")
    const requests = originals
    missing = true
    await click(refresh)
    await until(`$('${sel(3)} .removed-label')?.textContent==='Apagado'`)
    assert.ok(await js("$('.expanded .original-image')===window.loadedImage"))
    assert.equal(originals, requests)
    missing = false
    await click(refresh)
    await until(`$('${sel(3)}') && !$('${sel(3)} .removed-label')`)
    console.log('Electron: post, mídia expandida e retorno OK')
    app.exit(0)
    return
  }
  const metrics={}
  async function shot(name,n){
    await js(`panel.scrollTop=${n===0?'0':`panel.scrollTop+$('${sel(n)}').getBoundingClientRect().top-panel.querySelector('.toolbar').getBoundingClientRect().bottom-8`}`)
    await wait(360)
    const info = await js(`(()=>{
      const rect=el=>[el.offsetWidth,el.offsetHeight]
      const post=$('${sel(3)}'), style=getComputedStyle(post.querySelector('.comment'))
      const over=[...panel.querySelectorAll('.post,.media-frame,.media-button,.post-meta,.attachments,.comment')].filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className)
      const photos=[...panel.querySelectorAll('.attachment img')].filter(el=>el.naturalWidth).map(el=>[el.closest('article').id,el.naturalWidth,el.naturalHeight,...rect(el),...rect(el.closest('button'))])
      return {viewport:[innerWidth,innerHeight],reader:panel.clientWidth,font:style.font,padding:getComputedStyle(post).padding,gap:getComputedStyle(post.parentElement).gap,over,photos}
    })()`)
    metrics[name]=info
    const capture=await wc.capturePage()
    assert.deepEqual(Object.values(capture.getSize()),info.viewport)
    writeFileSync(join(output,name+'.png'),capture.toPNG())
    writeFileSync(join(output,'medidas.json'),JSON.stringify(metrics,null,2))
    if(!before){
      if(name.endsWith('horizontal') || name.endsWith('recolhidos')){
        const flow = await js(`(()=>{
          const img=$('${sel(3)} img').getBoundingClientRect()
          const quote=$('${sel(3)} .comment .quote').getBoundingClientRect()
          const range=document.createRange()
          range.selectNodeContents($('${sel(3)} .comment'))
          const last=[...range.getClientRects()].at(-1)
          return [quote.left>img.right,quote.top>img.bottom,last.left<img.right && last.top>img.bottom]
        })()`)
        assert.deepEqual(flow,info.reader>540?[true,false,true]:[false,true,true],name)
      }
      assert.ok(await js(`$('.thread-reader .post-meta .tripcode') && $('.thread-reader .post-meta time').textContent.includes('2026')`))
      assert.deepEqual(info.over,[],name)
      for(const [post,nw,nh,w,h,bw,bh] of info.photos){
        assert.ok(w<=nw && h<=nh && Math.abs(w*nh-h*nw)<=Math.max(nw,nh),name+' '+post)
        assert.deepEqual([w,h],[bw,bh],name+' '+post)
      }
    }
  }
  for(const [width,height] of [[1250,800],[690,650],[1920,1080]]){
    win.setContentSize(width,height)
    await wait(300)
    assert.deepEqual(await js('[innerWidth,innerHeight]'),[width,height])
    await shot(width+'-01-leitor',0)
    await shot(width+'-02-horizontal',3)
    await shot(width+'-03-vertical-multiplos',4)
    await shot(width+'-04-sem-texto',6)
    await shot(width+'-05-estados',8)
    if(width===1250)assert.equal(originals,0)
    await click(sel(3)+' .media-button')
    await until("$('.expanded .original-image')")
    await shot(width+'-06-expandida',3)
    await click(sel(3)+' .media-button')
    await click('.tree-checkbox input')
    await shot(width+'-07-arvore',0)
    await click('.tree-checkbox input')
    await click('[aria-label="Recolher catálogo lateral"]')
    await click('[aria-label="Recolher barra de boards"]')
    await shot(width+'-08-recolhidos',3)
    await click('[aria-label="Mostrar barra de boards"]')
    await click('[aria-label="Mostrar catálogo lateral"]')
  }
  if(!before){
    win.setContentSize(970,800)
    await wait(240)
    const drag = async delta => {
      await js(`(()=>{
        const el=$('.catalog-resizer'), x=el.getBoundingClientRect().left
        for(const [type,clientX] of [['pointerdown',x],['pointermove',x+${delta}],['pointerup',x+${delta}]]){
          el.dispatchEvent(new PointerEvent(type,{clientX,button:0,pointerId:1,bubbles:true}))
        }
      })()`)
      await wait(240)
    }
    await shot('970-10-padrao',3)
    const top = () => js(`$('${sel(3)}').getBoundingClientRect().top`)
    const originalTop = await top()
    await drag(200)
    assert.equal(await js("$('.catalog-pane').offsetWidth"),440)
    assert.equal(await js(`getComputedStyle($('${sel(3)} .media-frame')).float`),'none')
    assert.ok(Math.abs(await top()-originalTop)<3,'âncora ao alargar o catálogo')
    await shot('970-11-redimensionado',3)
    await drag(-194)
    assert.equal(await js(`getComputedStyle($('${sel(3)} .media-frame')).float`),'left')
    await click(sel(3)+' .media-caption .icon-button')
    await until("$('.action-menu')")
    assert.ok(await js("$('.action-menu').textContent.includes('Reutilizar no rascunho')"))
    await js("[...document.querySelectorAll('.menu-action')].find(el=>el.textContent.endsWith('Ocultar anexo')).click()")
    await until(`!$('${sel(3)} .attachment')`)
    await click(sel(3)+' .attachments > button')
    await until(`$('${sel(3)} .attachment img')?.naturalWidth`)
    win.setContentSize(1920,1080)
    await wait(200)
    await click(sel(1)+' .backlinks .text-link')
    assert.equal(await js(`$('${sel(1)} .backlinks').querySelectorAll('.quote').length`),13)
    await click(sel(1)+' .backlinks .text-link')
    await click(sel(1)+' .author-id')
    await click(sel(2)+' .author-id')
    assert.ok(await js(`$('${sel(1)}').matches('.author-highlight') && $('${sel(6)}').matches('.author-highlight')`))
    await click(sel(4)+' .media-button')
    await until("$('.expanded .original-image')")
    await shot('1920-09-expandida-vertical',4)
    await click(sel(4)+' .media-button')
    await js(`$('${sel(4)} .comment .quote').focus()`)
    await until("$('.quote-preview .media-button img')?.naturalWidth")
    assert.equal(await js("$('.quote-preview .media-button img').offsetWidth"),165)
    await js("document.activeElement.blur()")
    await click('.catalog-return')
    await until("panel.querySelector('.board-view-switch')")
    await click('.panel:not([hidden]) .board-view-switch button')
    await until("panel.querySelector('.board-thread-preview .attachment img')?.naturalWidth")
    assert.equal(await js("panel.querySelector('.board-thread-preview .attachment img').offsetWidth"),165)
  }
  console.log('Electron leitura OK',output)
  app.exit(0)
}).catch(error=>{console.error(error,output);app.exit(1)})
