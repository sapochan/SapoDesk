// Executado apenas pelo launcher, em perfil descartável. Usa o main e o preload de produção.
const {app, BrowserWindow, ipcMain, session, dialog, shell} = require('electron')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const {join,resolve} = require('node:path')
const {tmpdir} = require('node:os')
const {setTimeout:wait} = require('node:timers/promises')
const {createHash} = require('node:crypto')
const baseDir = process.env.SAPO_FILES_TEST
assert(baseDir && baseDir.startsWith(join(tmpdir(),'sapo-files-')) && baseDir === resolve(baseDir))
assert.equal(fs.readFileSync(join(baseDir,'fixture'),'utf8'),'R042E')
const root=join(baseDir,'Acervo')
const profile=join(baseDir,'profile')
fs.mkdirSync(profile,{recursive:true})
const loadTest=['work','overlap'].includes(process.argv.at(-1))
const id=createHash('sha256').update(root).digest('hex')
const output=process.env.SAPO_FILES_ART || profile
const project=process.env.SAPO_FILES_BUILD || process.env.SAPO_FILES_BASE || join(__dirname,'..')
const build=join(project,'dist-electron/electron')
app.setPath('userData',profile)
app.setPath('downloads',profile)
const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==','base64')
const media=[]
let order=[1,2]
const post=n=>({id:n,author:'Teste',subject:'Assunto '+n,comment:[{text:'Amostra local '+n}],timestamp:1750000000,
  attachments:(n===100?order:[3]).map(i=>({name:'igual.gif',url:'chan-media://1500chan/b/src/'+i+'.gif',
    thumbnail:'chan-media://1500chan/b/thumb/'+i+'.gif',kind:'image',size:gif.length,format:'gif'}))})
const thread=id=>({board:'b',id,op:post(id),replies:loadTest?Array.from({length:1000},(_,k)=>({...post(id+k+1),attachments:[]})):[]})
const target={board:'b',threadId:100}
const seed={tabs:[target,{board:'b'}],active:'b:100','catalog-board':'b',interval:0,'catalog-interval':0,
  'library-tags':{[id+':Memes/A/B/C/item.txt']:['noite'],[id+':Memes2/outro']:['dia']},
  'library-pins':[id+':Memes/A/B'],'library-usage':{[id+':Memes/A/B/C/item.txt']:{count:8,date:10}}}
const shots=[]
module.exports=async function start(run,settings={},fresh=true){
  fs.mkdirSync(root,{recursive:true})
  fs.writeFileSync(join(profile,'pasta-midia.json'),JSON.stringify(root))
  // Nenhuma requisição sai do processo, salvo o servidor de teste em loopback.
  require(join(build,'media-transport')).createManualSessionFetch=()=>async url=>{
    media.push(String(url))
    return new Response(gif,{headers:{'content-type':'image/gif'}})
  }
  shell.trashItem=async()=>{throw Error('Lixeira simulada indisponível')}
  dialog.showOpenDialog=async()=>({canceled:true,filePaths:[]})
  dialog.showMessageBox=async(_win,options)=>{shots.push(options);return {response:0,checkboxChecked:false}}
  require(join(build,'main'))
  await app.whenReady()
  const win=BrowserWindow.getAllWindows()[0], wc=win.webContents
  for(const s of [session.defaultSession,session.fromPartition('persist:1500chan'),session.fromPartition('youtube-covers')])
    s.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,done)=>done({cancel:true}))
  for(const [name,handler] of Object.entries({
    discover:()=>({boards:[{code:'b',name:'Testes'}],source:'navigation'}),
    catalog:()=>(loadTest?Array.from({length:250},(_,i)=>100+2000*i):[100,200]).map(id=>({id,board:'b',op:post(id),replies:0,attachmentCount:1,activity:1})),
    thread:(_,id)=>thread(id),'form-options':()=>({files:4,formats:['gif','png','jpg'],flags:[],email:[],password:false}),
    'deletion-password-settings':()=>({ secure: false, defaultPassword: 'none' }),
    'choose-attachments':()=>[{id:'simulado',original:'quota.gif',mime:'image/gif',size:34}],
  })){
    ipcMain.removeHandler('chan:'+name)
    ipcMain.handle('chan:'+name,(_, ...args)=>({ok:true,value:handler(...args)}))
  }
  for(const name of ['publish','review','delete-own','open-site','open-media','open-embed']) ipcMain.removeHandler('chan:'+name)
  const js=expr=>wc.executeJavaScript(`(()=>{const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)],stored=k=>JSON.parse(localStorage.getItem('chan.v2.'+k));return (${expr})})()`)
  // Simula um perfil de versão anterior. Semear antes de montar a biblioteca.
  const seedLegacyTags=(name,values)=>js(`localStorage.setItem('chan.v2.library-tags', JSON.stringify({
    ...stored('library-tags'), [${JSON.stringify(id+':'+name)}]: ${JSON.stringify(values)}
  }))`)
  const until=async expr=>{
    for(let i=0;i<200;i++){if(await js('Boolean('+expr+')'))return;await wait(40)}
    console.error(await js('document.body.innerText.slice(-580)'))
    throw Error('Timeout '+expr)
  }
  const click=async selector=>{await js('$('+JSON.stringify(selector)+').click()');await wait(70)}
  const shot=async name=>{await wait(120);fs.writeFileSync(join(output,name+'.png'),(await wc.capturePage()).toPNG())}
  const key=async(keyCode,modifiers=[])=>{
    for(const type of ['keyDown','keyUp']) wc.sendInputEvent({type,keyCode,modifiers})
    await wait(70)
  }
  const type=async(text,selector='.panel:not([hidden]) .compose-text')=>{
    await js('(()=>{const a=$('+JSON.stringify(selector)+');a.focus();a.setSelectionRange(a.value.length,a.value.length)})()')
    await wc.insertText(text)
    await wait(70)
  }
  const resize=async(width,height)=>{
    if(!wc.debugger.isAttached())wc.debugger.attach()
    await wc.debugger.sendCommand('Emulation.setDeviceMetricsOverride',{width,height,mobile:false,deviceScaleFactor:1})
    await wait(120)
  }
  if(wc.isLoading())await new Promise(ok=>wc.once('did-finish-load',ok))
  if(fresh){
    wc.debugger.attach()
    await wc.debugger.sendCommand("Page.enable")
    const {identifier}=await wc.debugger.sendCommand("Page.addScriptToEvaluateOnNewDocument",{source:`Object.entries(${JSON.stringify({...seed,...settings})}).forEach(([k,v])=>localStorage.setItem('chan.v2.'+k,JSON.stringify(v)))`})
    await win.loadFile(join(project,'dist/index.html'))
    // Recarregar o renderer deve ler os dados persistidos sem reaplicar a massa inicial.
    await wc.debugger.sendCommand('Page.removeScriptToEvaluateOnNewDocument',{identifier})
  }
  await until("$('.card')")
  await run({build,js,until,click,key,type,resize,shot,win,wc,root,id,profile,gif,media,shots,output,seedLegacyTags,setOrder:list=>{order=list}})
  console.log('OK',process.argv.at(-1))
  win.close()
}
