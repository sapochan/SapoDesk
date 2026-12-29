const {app,dialog,shell}=require('electron')
const nativeChooser=dialog.showOpenDialog.bind(dialog)
const {execFileSync,spawn}=require('node:child_process')
const {join}=require('node:path')
const assert=require('node:assert/strict')
const {readFileSync,writeFileSync,mkdirSync,symlinkSync}=require('node:fs')
const {setTimeout:wait}=require('node:timers/promises')
const {manifest,file}=require('./files-model.cjs')
const home=process.env.SAPO_FILES_TEST
assert.equal(process.env.XDG_RUNTIME_DIR,join(home,'run'))
assert(process.env.SWAYSOCK.startsWith(join(home,'run','sway-ipc.')))
assert.equal(process.env.SAPO_PRIVATE_SEAT,'yes')
const sway=(...args)=>execFileSync('swaymsg',['-s',process.env.SWAYSOCK,'-r',...args],{encoding:'utf8'})
const windows=()=>{
  const list=[]
  function walk(node){
    if(node.pid)list.push(node)
    for(const child of [...node.nodes,...node.floating_nodes])walk(child)
  }
  walk(JSON.parse(sway('-t','get_tree')))
  return list
}
async function ready(fn){
  for(let i=0;i<90;i++){
    const result=fn()
    if(result)return result
    await wait(65)
  }
  throw Error('Janela de teste indisponível')
}
const cursor=(action,x,y)=>writeFileSync(join(home,'gestures'),
  (action==='set'?x+' '+y:'2000 '+Number(action==='press'))+'\n',{flag:'a'})
require('./files-fixture.cjs')(async ({js,click,root,until,output,shot})=>{
  const external=join(home,'externa')
  mkdirSync(external)
  const evidence=[]
  const events=join(home,'source-events')
  await click('.rail-tool[aria-label="/b/ folder"]')
  await until("$('.fm-scroll')")
  await js(`['dragover','drop'].forEach(type=>window.addEventListener(type,e=>{window[type]=[e.isTrusted,e.dataTransfer.effectAllowed,e.dataTransfer.dropEffect,e.dataTransfer.files.length]}))`)
  for(const [n,mode,kind] of [[1,'both','copy'],[2,'move','refuse'],[3,'copy','cancel'],[4,'copy','partial'],[5,'copy','read-error'],[6,'copy','timeout']]){
    const name='amostra'+n+'.txt', bytes=Buffer.from('arquivo '+n)
    writeFileSync(join(external,name),bytes)
    const paths=kind==='read-error'?['ausente.txt']:[name]
    if(kind==='partial'){symlinkSync(name,join(external,'link'));paths.push('link')}
    writeFileSync(join(home,'sample'),JSON.stringify(paths))
    writeFileSync(events,'')
    await js('void (window.drop=window.dragover=null)')
    const before=await manifest(root)
    const originals=await manifest(external)
    const gtk=spawn('python3',[join(__dirname,'files-wayland.py'),'source',mode,kind],{stdio:'inherit'})
    try{
      const source=await ready(()=>windows().find(w=>w.pid===gtk.pid))
      await wait(450)
      const screen=windows()
      const target=screen.find(w=>w.pid===process.pid)
      assert(target)
      const [dx,dy]=await js("((r)=>[Math.floor(r.left+125),Math.floor(r.top+235)])($('.fm-scroll').getBoundingClientRect())")
      const x=source.rect.x+180,y=source.rect.y+400,to=target.rect.x+dx,ty=target.rect.y+dy
      cursor('set',x,y)
      await wait(120)
      cursor('press','button1')
      await wait(80)
      for(let i=1;i<=24;i++){
        cursor('set',Math.round(x+(to-x)*i/24),Math.round(y+(ty-y)*i/24))
        await wait(28)
      }
      for(let t=0;t<15 && kind!=='timeout' && !await js('window.dragover');t++){
        cursor('set',to+1+t,ty)
        await wait(90)
      }
      await wait(320)
      if(kind==='cancel'){cursor('set',x,y);await wait(250)}
      cursor('release','button1')
      await wait(800)
      if(kind==='timeout'){
        assert(readFileSync(events,'utf8').includes('"data"'))
        gtk.kill('SIGTERM') // A oferta ultrapassou o prazo de 800 ms da bancada.
        await wait(500)
      }
      const log=readFileSync(events,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse)
      const observed=await js('[window.dragover,window.drop,$(".fm-progress")?.innerText]')
      console.log(kind,source.rect,target.rect,log,observed)
      assert(log.some(([type])=>type==='begin'))
      assert(!log.some(([type])=>type==='delete'))
      assert.deepEqual(await manifest(external),originals)
      if(kind==='timeout') assert.equal(observed[1],null)
      if(kind==='refuse' || kind==='cancel'){
        assert.equal(observed[1],null)
        assert(log.some(([event,action])=>event==='end' && action===0))
      }
      if(kind==='refuse')assert.equal(observed[0]?.[2],'none')
      if(kind==='read-error')assert.match(observed[2],/ausente|falha/)
      if(['copy','partial','read-error'].includes(kind)){
        assert(log.some(([event,action])=>event==='end' && action===2))
        assert.equal(observed[1]?.[0],true)
        assert.equal(observed[1]?.[2],'copy')
        if(kind!=='read-error')before.set(name,file(bytes))
        if(kind==='partial') assert.match(observed[2],/falha/)
      }
      assert.deepEqual(await manifest(root),before)
      evidence.push({kind,mode,log,observed,originals:[...originals],after:[...before]})
      writeFileSync(join(output,'wayland.json'),JSON.stringify(evidence,null,2))
    } finally {gtk.kill('SIGTERM'); await wait(250)}
  }
  await shot('wayland')
  // Só há um socket, uma saída virtual e um HOME novo. A entrada do seletor
  // não pode alcançar uma janela ou gravar o histórico do desktop pessoal.
  const sample=join(home,'Seletor')
  mkdirSync(sample)
  writeFileSync(join(sample,'escolha.txt'),'origem do seletor')
  let answer
  dialog.showOpenDialog=async(...args)=>{
    answer=await nativeChooser(args[0],{...args[1],defaultPath:sample})
    return answer
  }
  async function press(x,y){
    cursor('set',x,y)
    await wait(100)
    cursor('press','button1')
    await wait(100)
    cursor('release','button1')
    await wait(200)
  }
  for(const cancel of [true,false]){
    answer=undefined
    const before=await manifest(root),originals=await manifest(sample)
    await until("!$('.fm-progress progress')")
    await wait(400)
    await click('[aria-label="Ações da pasta"]')
    await js("all('button').find(x=>x.innerText==='Importar arquivos…').click()")
    await ready(()=>windows().some(w=>w.name==='Copiar para a biblioteca'))
    await wait(400)
    const {rect}=windows().find(w=>w.name==='Copiar para a biblioteca')
    if(cancel)await press(rect.x+40,rect.y+20)
    else {
      await press(rect.x+240,rect.y+130)
      await press(rect.x+rect.width-45,rect.y+20)
    }
    await ready(()=>answer)
    assert.equal(answer.canceled,cancel)
    if(!cancel){
      assert.deepEqual(answer.filePaths,[join(sample,'escolha.txt')])
      await until("$('.fm-scroll [data-path=\"escolha.txt\"]')")
      before.set('escolha.txt',originals.get('escolha.txt'))
    }
    assert.deepEqual(await manifest(root),before)
    assert.deepEqual(await manifest(sample),originals)
    evidence.push({kind:cancel?'cancelChooser':'acceptChooser',after:[...before]})
    writeFileSync(join(output,'wayland.json'),JSON.stringify(evidence,null,2))
  }
  const beforeTrash=await manifest(root)
  const trash=action=>execFileSync('python3',[join(__dirname,'files-wayland.py'),action],{timeout:5000})
  shell.trashItem=async path=>{
    assert.equal(path,join(root,'escolha.txt'))
    trash('trash')
  }
  await js("$('.fm-scroll [data-path=\"escolha.txt\"]').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true}))")
  await until("$('.fm-context')")
  await js("all('.fm-context button').find(b=>b.innerText.startsWith('Mover para a lixeira')).click()")
  await until("$('.fm-modal button[type=submit]')")
  await click('.fm-modal button[type=submit]')
  await until("!$('.fm-scroll [data-path=\"escolha.txt\"]')")
  const pending=new Map(beforeTrash)
  pending.delete('escolha.txt')
  assert.deepEqual(await manifest(root),pending)
  trash('restore')
  assert.deepEqual(await manifest(root),beforeTrash)
  evidence.push({kind:'GIO local',restored:[...beforeTrash]})
  writeFileSync(join(output,'wayland.json'),JSON.stringify(evidence,null,2))
}).catch(e=>{console.error(e);app.exit(1)})
