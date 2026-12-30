// Três GIFs e uma árvore, seleção e arraste pelo protocolo de entrada do Chromium.
const {app}=require('electron')
const {mkdirSync,readFileSync,writeFileSync}=require('node:fs')
const {join}=require('node:path')
const {setTimeout:wait}=require('node:timers/promises')
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const other={body:'Apenas no fio 200',subject:'',email:'',flag:'',embed:'',spoiler:false,files:[]}
const {manifest,transition}=require('./files-model.cjs')
const first=process.argv.at(-1)==='first'
require('./files-fixture.cjs')(async({js,until,click,type,key,resize,shot,wc,root,profile,gif,id,shots,output})=>{
  await resize(1250,800)
  await until("$('.panel:not([hidden]) .compose-text')")
  const body='Rascunho de teste · somente local'
  const gifs=['1.gif','2.gif','3.gif']
  const source='2.gif'
  const files=[...gifs,'Memes']
  const label='[aria-label="/b/ folder"]'
  const row=path=>'.fm-scroll [data-path="'+path+'"]'
  const exists=path=>`$(${JSON.stringify(row(path))})`
  const ready=async path=>until(exists(path))
  const absent=async path=>until('!'+exists(path))
  const point=async selector=>js(`((r)=>({x:Math.floor(r.left+r.width/2),y:Math.floor(r.top+r.height/2)}))($(${JSON.stringify(selector)}).getBoundingClientRect())`)
  const pointer=async(type,pos,mods=0)=>{
    await wc.debugger.sendCommand('Input.dispatchMouseEvent',{type,...pos,modifiers:mods,button:'left',
      buttons:type==='mouseReleased'?0:1,clickCount:type==='mouseMoved'?0:1})
    await wait(45)
  }
  async function select(path,mods=0){
    const pos=await point(row(path))
    await pointer('mousePressed',pos,mods)
    await pointer('mouseReleased',pos,mods)
  }
  const drag=async(path,shotName)=>{
    const dest=await point(row('Reações'))
    await pointer('mousePressed',await point(row(path)))
    await pointer('mouseMoved',dest)
    await until("$('.fm-drag')")
    if(shotName)await shot(shotName)
    await pointer('mouseReleased',dest)
    await absent(path)
  }
  const bytes=i=>{const out=Buffer.from(gif);out[13]=i;return out}
  const checkDraft=async()=>{
    await until("$('.panel:not([hidden]) .draft-file')")
    assert.equal(await js("$('.panel:not([hidden]) .compose-text').value"),body)
    await until("stored('drafts')['b:100'].files.length===1")
    const drafts=await js("stored('drafts')")
    const draft=drafts['b:100']
    assert.equal(draft.body,body)
    assert.equal(drafts['b:']?.files.length??0,0)
    assert.deepEqual(drafts['b:200'],other)
    assert.deepEqual(draft.files.map(f=>f.original),[source])
    const cached=readFileSync(join(profile,'anexos',draft.files[0].id+'.bin'))
    assert.deepEqual(cached,bytes(2))
    return cached
  }
  const meta=async prefix=>{
    const path=id+':'+prefix+'Memes/A/B/C/item.txt'
    const tags=await js("stored('library-tags')")
    assert.deepEqual(tags[path],['noite'])
    assert.deepEqual(tags[id+':Memes2/outro'],['dia'])
    assert.equal(Object.keys(tags).length,2)
    assert.deepEqual(await js("stored('library-usage')["+JSON.stringify(path)+"]"),{count:8,date:10})
    assert.deepEqual(await js("stored('library-pins')"),[id+':'+prefix+'Memes/A/B'])
  }
  if(!first){
    await meta('')
    assert.deepEqual(await checkDraft(),readFileSync(join(root,'Reações',source)))
    assert.deepEqual(readFileSync(join(root,source)),bytes(7))
    assert.notEqual(hash(await checkDraft()),hash(readFileSync(join(root,source))))
    const final = [...await manifest(root)]
    const saved = JSON.parse(readFileSync(join(profile,'central.json'),'utf8'))
    assert.deepEqual(final, saved.final)
    writeFileSync(join(output,'central.json'),JSON.stringify({...saved,reinicio:final,
      rascunho:{destino:'b:100',nome:source,sha256:hash(await checkDraft()),outroFioPreservado:true}},null,2))
    await shot('07-reinicio')
    console.log('Reinício · corpo e bytes conferidos')
    return
  }
  mkdirSync(join(root,'Memes2'))
  writeFileSync(join(root,'Memes2/outro'),'controle homônimo')
  mkdirSync(join(root,'Reações'))
  mkdirSync(join(root,'Memes/A/B/C'),{recursive:true})
  writeFileSync(join(root,'Memes/A/B/C/item.txt'),'controle')
  gifs.forEach((name,i)=>writeFileSync(join(root,name),bytes(i+1)))
  const original=await manifest(root)
  await type(body)
  await until("stored('drafts')?.['b:100']?.body")
  await click(label)
  await ready(source)
  await click('.library-destination')
  await until("$('.draft-choice')")
  assert.deepEqual(await js("all('.draft-choice .secondary').map(b=>b.innerText).sort()"),
    ['Novo fio em /b/', 'Responder em /b/ ao #100','Responder em /b/ ao #200'])
  await shot('escolher-dois-fios')
  await click('.draft-choice .ghost')
  assert.deepEqual(await js("stored('drafts')['b:200']"),other)
  assert.deepEqual(await js("stored('drafts')['b:100'].files"),[])
  for(const [index,path] of files.entries())await select(path,index?2:0)
  await until("$('.library footer').innerText.includes('4 selecionado')")
  assert.match(await js("$('.library header').innerText"), /1 pasta ignorada/)
  assert.match(await js("$('.library header').innerText"), /Anexar \(3\)/)
  await shot('01-selecao')
  await drag(source,'02-arraste')
  assert.deepEqual(await manifest(root),transition(original,{move:Object.fromEntries(files.map(name=>[name,'Reações/'+name]))}))
  await meta('Reações/')
  const afterMove=await manifest(root)
  await shot('03-movidos')
  await key('Z',['control'])
  await ready(source)
  assert.deepEqual(await manifest(root),original)
  await meta('')
  await until("$('.library footer').innerText.includes('4 selecionado')")
  await key('Z',['control','shift'])
  await absent(source)
  assert.deepEqual(await manifest(root),afterMove)
  await meta('Reações/')
  await key('Z',['control'])
  await ready(source)
  await meta('')
  assert.deepEqual(await manifest(root),original)
  await select(source)
  await shot('04-desfeito')
  await click('[aria-label="Anexar ao rascunho"]')
  await checkDraft()
  await shot('05-rascunho')
  await click(label)
  await ready(source)
  await select(source)
  await drag(source)
  const moved=transition(original,{move:{[source]:'Reações/'+source}})
  assert.deepEqual(await manifest(root),moved)
  writeFileSync(join(root,source),bytes(7),{flag:'wx'})
  assert.deepEqual(await manifest(root),transition(moved,{add:{[source]:bytes(7)}}))
  await shot('06-origem-movida')
  await click('.tabs .tab:first-child button')
  await checkDraft()
  // Mesmo nome, conteúdo diferente. Diálogo nativo substituído por coletor isolado.
  writeFileSync(join(root,'Reações/1.gif'),bytes(4))
  await click(label)
  await ready('1.gif')
  await select('1.gif')
  const to=await point(row('Reações'))
  await pointer('mousePressed',await point(row('1.gif')))
  await pointer('mouseMoved',to,2)
  await pointer('mouseReleased',to,2)
  await until("!$('.fm-progress progress')")
  assert.equal(shots.length,1)
  assert(shots[0].buttons.includes('Substituir…'))
  writeFileSync(join(output,'conflito-simulado.json'),JSON.stringify(shots,null,2))
  assert.deepEqual(readFileSync(join(root,'Reações/1.gif')),bytes(4))
  assert.deepEqual(readFileSync(join(root,'1.gif')),bytes(1))
  await until("$('.fm-progress')?.innerText.includes('alteração')")
  assert.deepEqual(readFileSync(join(root,'Reações/1 (1).gif')),bytes(1))
  writeFileSync(join(profile,'central.json'),JSON.stringify({inicial:[...original],movido:[...afterMove],final:[...await manifest(root)]}))
  await click('.tabs .tab:first-child button')
  console.log('Mover, conferir, desfazer, anexar, mover origem e conflito OK')
},{tabs:[{board:'b',threadId:100},{board:'b'},{board:'b',threadId:200}],drafts:{'b:200':other}},first).catch(e=>{console.error(e);app.exit(1)})
