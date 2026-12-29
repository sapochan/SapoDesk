// Pode rodar com as outras medições em série. DOM sintético no arraste de post.
// A transferência usa Ctrl+C/V no Electron e arquivos reais da fixture.
const {app}=require('electron')
const {mkdirSync,readFileSync,writeFileSync}=require('node:fs')
const {join}=require('node:path')
const assert=require('node:assert/strict')
const {setTimeout:wait}=require('node:timers/promises')
const {manifest}=require('./files-model.cjs')
const tabs=[{board:'b'},...[100,2100,4100,6100].map(threadId=>({board:'b',threadId}))]
require('./files-fixture.cjs')(async({root,output,js,wc,until,key,click,shot,resize,gif,media})=>{
  await resize(1920,1080)
  for(let i=4;i>=1;i--){
    await js("all('.tab-label')["+i+"].click()")
    await until("all('.panel:not([hidden]) .post').length===1001")
  }
  const rail='[aria-label="/b/ folder"]'
  const initial=await js("all('.post').length")
  assert.equal(initial,4004)
  const source=join(root,'Lote')
  mkdirSync(source)
  for(let i=0;i<3;i++)mkdirSync(join(root,'Destino'+i))
  for(let i=0;i<1000;i++)writeFileSync(join(source,'amostra'+i+'.txt'),Buffer.alloc(512,i%255))
  const sample=await manifest(source)
  // Os listeners reais do post, rail e subpasta compartilham o mesmo DataTransfer.
  await js(`(()=>{window.delivery=new DataTransfer()
    const drag=(node,kind)=>node.dispatchEvent(new DragEvent(kind,{dataTransfer:delivery,bubbles:true,cancelable:true}))
    drag($('.panel:not([hidden]) .attachment'),'dragstart')
    drag($('${rail}'),'dragover')
  })()`)
  await until(`$('[data-path="Destino0"]')`)
  await js(`$('[data-path="Destino0"]').dispatchEvent(new DragEvent('drop',{dataTransfer:delivery,bubbles:true,cancelable:true}))`)
  await until("$('.fm-progress')?.innerText.includes('Salvo')")
  assert.deepEqual(readFileSync(join(root,'Destino0/igual.gif')),gif)
  assert(media.some(url=>url.includes('/src/1.gif')))
  console.log('Post ao destino · DOM sintético e original por transporte em memória')
  await click('.tabs .tab:first-child button')
  await until("all('.panel:not([hidden]) .card').length===250")
  await js("void ($('.catalog-pane-scroll').scrollTop=240)")
  await wait(200)
  await js(`(()=>{window.long=[];new PerformanceObserver(list=>long.push(...list.getEntries().map(e=>Math.round(e.duration)))).observe({type:'longtask'})})()`)
  const point=selector=>js(`((r)=>({x:Math.floor(r.left+r.width/2),y:Math.floor(r.top+r.height/2)}))($('${selector}').getBoundingClientRect())`)
  async function select(name){
    const pos=await point('[data-path="'+name+'"]')
    for(const type of ['mousePressed','mouseReleased']){
      await wc.debugger.sendCommand('Input.dispatchMouseEvent',{type,...pos,button:'left',buttons:type==='mousePressed'?1:0,clickCount:1})
      await wait(40)
    }
  }
  const scroll=selector=>js(`(async()=>{
    const el=$('${selector}'), frames=[]
    long.length=0
    let start=await new Promise(requestAnimationFrame)
    const progress=()=>!!$('.fm-progress progress')
    let during=0
    for(let i=1;i<=60;i++){
      el.scrollTop=i*40
      if(progress())during++
      const t=await new Promise(requestAnimationFrame)
      frames.push(t-start);start=t
    }
    frames.sort((a,b)=>a-b)
    const q=n=>Math.round(frames[Math.ceil(n*frames.length)-1]*10)/10
    return {median:q(.5),p95:q(.95),p99:q(.99),during,travel:el.scrollTop,long:long.slice()}
  })()`)
  const samples=[]
  for(let i=0;i<3;i++){
    await click(rail)
    await until(`$('[data-path="Lote"]')`)
    await select('Lote')
    await key('C',['control'])
    await key('Enter')
    await until("$('.library footer').innerText.includes('1000 itens')")
    const library=await scroll('.fm-scroll')
    assert(library.travel>0)
    await key('Up',['alt'])
    await until(`$('[data-path="Destino${i}"]')`)
    await select('Destino'+i)
    await key('Enter')
    await until(`$('.fm-panel').dataset.drop==='Destino${i}' && !$('.library footer').innerText.includes('Carregando')`)
    await key('V',['control'])
    await until("$('.fm-progress progress')")
    if(!i)await shot('transferencia')
    await click('.tab-label')
    await until("$('.panel:not([hidden]) .card')")
    assert.equal(await js("$('.catalog-pane-scroll').scrollTop"),240)
    const catalog=await scroll('.panel:not([hidden])')
    assert(catalog.during>0 && catalog.travel>0)
    assert.equal(await js("all('.panel[hidden] .post').length"),4004)
    samples.push({library,catalog})
    console.log(i,samples.at(-1))
    await until("!$('.fm-progress progress')")
    assert.deepEqual(await manifest(join(root,'Destino'+i,'Lote')),sample)
    assert.deepEqual(await manifest(source),sample)
    await click(rail)
    await until(`$('[data-path="Destino${i}/Lote"]')`)
    await js("$('.fm-scroll').focus()")
    await key('Up',['alt'])
    await until(`$('[data-path="Lote"]')`)
    await click('.tab-label')
  }
  writeFileSync(join(output,'transferencia.json'),JSON.stringify({initial,samples},null,2))
},{tabs,active:'b:100',catalog:{layout:'grid',size:210,sort:'activity'},'library-pins':[]}).catch(error=>{console.error(error);app.exit(1)})
