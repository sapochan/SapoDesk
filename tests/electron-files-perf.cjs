// Execução em série. SAPO_FILES_BASE deve apontar ao par dist/ e dist-electron/ do D.4.1.
const {app}=require('electron')
const {mkdirSync,writeFileSync,readFileSync}=require('node:fs')
const {join}=require('node:path')
const {execFileSync}=require('node:child_process')
const {setTimeout:wait}=require('node:timers/promises')
const assert=require('node:assert/strict')
const old=!!process.env.SAPO_FILES_BASE
const round=n=>Math.round(n*100)/100
const repeats=3
const version=old?'D41':'E1'
require('./files-fixture.cjs')(async({js,until,wc,root,output,shot})=>{
  await wc.debugger.sendCommand('Emulation.setDeviceMetricsOverride',{width:1250,height:800,mobile:false,deviceScaleFactor:1})
  const data={version,electron:process.versions.electron,area:'1250x800',backend:'headless',sets:[]}
  async function memory(){
    await wc.debugger.sendCommand('HeapProfiler.collectGarbage')
    const {usedSize}=await wc.debugger.sendCommand('Runtime.getHeapUsage')
    const {nodes,jsEventListeners}=await wc.debugger.sendCommand('Memory.getDOMCounters')
    const pss=app.getAppMetrics().map(({pid})=>{
      try{return Number(readFileSync('/proc/'+pid+'/smaps_rollup','utf8').match(/^Pss:\s+(\d+)/m)[1])}
      catch{return NaN}
    }).reduce((a,b)=>a+b,0)
    return {heapMiB:round(usedSize/1048576),pssMiB:round(pss/1024),nodes,jsEventListeners}
  }
  const gif=execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=96x64:rate=4:duration=1','-f','gif','pipe:1'])
  const png=execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=size=160x120','-frames:v','1','-c:v','png','-f','image2pipe','pipe:1'])
  let bytes=0
  await js(`(()=>{window.long=[];new PerformanceObserver(list=>long.push(...list.getEntries().map(e=>Math.round(e.duration)))).observe({type:'longtask'})})()`)
  const run=async(action,done)=>js(`(async()=>{
    const t=performance.now()
    ${action}
    while(!(${done})){
      if(performance.now()-t>15000)throw Error('Timeout em '+${JSON.stringify(done)})
      await new Promise(requestAnimationFrame)
    }
    await new Promise(requestAnimationFrame)
    return Math.round((performance.now()-t)*10)/10
  })()`)
  const sort = key => `{const el=$('[aria-label="Ordenação dos arquivos"]')
    if(el.tagName==='SELECT'){el.value='${key}';el.dispatchEvent(new Event('change',{bubbles:true}))}
    else {el.click();await new Promise(requestAnimationFrame);$('.fm-sort-menu [data-sort="${key}"]').click()}}`
  const reset=()=>js('void (long.length=0)')
  const long=()=>js('long.slice()')
  const viewport=old?'.manager.library':'.fm-scroll'
  const input='[aria-label="Buscar por nome"]'
  const setInput=(selector,text)=>`{const el=$('${selector}');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'${text}');el.dispatchEvent(new Event('input',{bubbles:true}))}`
  const click=selector=>`$('${selector}').click();`
  const start=click('[aria-label="/b/ folder"]')
  const ready=old?"$('.library-file')":"$('.fm-tile')"
  const back=click('.tab-label')
  const closed=old?"!$('.library')":"$('.library').hidden"
  const out=join(output,'biblioteca-'+version+'.json')
  let n=0
  for(const size of [1000,10000]){
    for(;n<size;n++){
      if(n%100===99){mkdirSync(join(root,'Pasta'+n));continue}
      const [ext,content]=n%10===0?['gif',gif]:n%10===1?['png',png]:['txt',Buffer.alloc(40+n%120,n%255)]
      writeFileSync(join(root,'foto'+n+'.'+ext),content)
      bytes+=content.length
    }
    const record={size,bytes,folders:size/100,gifs:size/10,png:size/10,txt:size*.79,runs:[],before:await memory()}
    data.sets.push(record)
    for(let pass=0;pass<repeats;pass++){
      const m={pass}
      record.runs.push(m)
      await reset()
      m.first=await run(start,ready)
      await wait(210)
      m.mountLong=await long()
      if(!old){
        await js("void ($('.fm-scroll').scrollTop=0)")
        await until(`$('[data-path="Pasta99"]')`)
      }
      const enter=old?click('.library-folder'):"$('[data-path=\"Pasta99\"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));"
      m.open=await run(enter,"$('.library').innerText.includes('Nenhum arquivo') || $('.library').innerText.includes('Nenhum item')")
      m.return=await run(click('.breadcrumbs button'),ready)
      await wait(150)
      if(!old){
        m.details=await run(click('[aria-label="Detalhes"]'),"$('.fm-detail')")
        m.grid=await run(click('[aria-label="Miniaturas"]'),ready)
      }
      m.sort=await run(`${sort('size')} ${old?'await new Promise(r=>setTimeout(r,190))':''}`,
        old?"!!$('.library-file') && !$('.library').innerText.includes('Carregando')":"$('.fm-tile')")
      await wait(110)
      if(!old){
        m.cancel=await run(click('[aria-label="Pesquisar em subpastas"]')+"await new Promise(requestAnimationFrame);"+click('[aria-label="Cancelar busca"]'),ready)
      }
      m.search=await run((old?'':click('[aria-label="Pesquisar em subpastas"]')+'await new Promise(requestAnimationFrame);')+setInput(input,'foto0.gif'),
        "all('.library-file').length===1 && $('.library-file').innerText.includes('foto0.gif')")
      if(!old)await until("$('.fm-tile')")
      m.preview=await run(old?click('.library-inspect'):"$('.fm-tile').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));","$('.viewer-stage img')?.naturalWidth>0")
      await js(click('[aria-label="Fechar visualizador"]').slice(0,-1))
      await run(old?setInput(input,''):click('[aria-label="Cancelar busca"]'),"all('.library-file').length>2")
      await js(`(async()=>{${sort('name')}})()`)
      await wait(650)
      await until(ready)
      await reset()
      m.scroll=await js(`(async()=>{
        const el=$('${viewport}'),frames=[]
        const range=el.scrollHeight-el.clientHeight
        let last=await new Promise(requestAnimationFrame)
        for(let i=1;i<=90;i++){
          el.scrollTop=Math.min(3200,range)*i/90
          const now=await new Promise(requestAnimationFrame)
          frames.push(now-last);last=now
        }
        const travel=el.scrollTop;el.scrollTop=0
        frames.sort((a,b)=>a-b)
        const q=n=>Math.round(frames[Math.ceil(n*frames.length)-1]*10)/10
        return {travel,median:q(.5),p95:q(.95),p99:q(.99),mounted:all('.library-file').length}
      })()`)
      assert(m.scroll.travel>0)
      m.scrollLong=await long()
      m.active=await memory()
      if(pass===0) await shot('acervo-'+version+'-'+size)
      await run(back,closed)
      await wait(180)
      m.after=await memory()
      console.log(version,size,pass,JSON.stringify(m))
      writeFileSync(out,JSON.stringify(data,null,2))
    }
  }
},{'library-pins':[]}).catch(e=>{console.error(e);app.exit(1)})
