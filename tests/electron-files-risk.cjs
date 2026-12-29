const {app}=require('electron')
const assert=require('node:assert/strict')
const {setTimeout:wait}=require('node:timers/promises')
const first=process.argv.at(-1)==='first'
const base=!!process.env.SAPO_FILES_BASE
require('./files-fixture.cjs')(async({js,click,type,until,win,setOrder,media,output})=>{
  await until("$('.compose-text')")
  function traffic(){
    const paths=media.map(url=>new URL(url).pathname)
    require('node:fs').writeFileSync(require('node:path').join(output,'transporte-'+process.argv.at(-1)+'.json'),JSON.stringify(paths))
    assert(!paths.some(path=>path.includes('/src/')||path.includes('/thumb/3.gif')))
  }
  const key='b:100'
  const draft=()=>js(`stored('drafts')['${key}']`)
  const restore="document.body.innerText.includes('Restaurar igual.gif')"
  if(!first){
    assert.equal((await draft()).body,'Disco + memória')
    assert.equal((await draft()).files.length,1)
    await until(restore)
    traffic()
    return
  }
  await type('Disco')
  await wait(350)
  const intact=await draft()
  assert.equal(intact.body,'Disco')
  await js(`(()=>{window.save=Storage.prototype.setItem;window.attempts=0
    Storage.prototype.setItem=function(k,v){if(k==='chan.v2.drafts'){attempts++;throw new DOMException('Cheio','QuotaExceededError')}return save.call(this,k,v)}})()`)
  await type(' + memória')
  await wait(350)
  assert.deepEqual(await draft(),intact)
  await click('.panel:not([hidden]) button[title="Selecionar arquivos do computador"]')
  await wait(400)
  assert.deepEqual(await draft(),intact)
  assert.equal(await js("$('.compose-text').value"),'Disco + memória')
  assert.equal(await js("all('.draft-file').length"),1)
  const warned=await js("!!$('[aria-label=\"Rascunho pendente\"]')")
  const attempts=await js('attempts')
  const cards=await js("all('[data-thread=\"200\"]').map(e=>[e.innerText.includes('Amostra local'),!!e.querySelector('img')])")
  // O painel principal começa no fio. Abrir também seu catálogo.
  await click('.tabs .tab:nth-child(2) button')
  await until("all('[data-thread=\"200\"]').length===2")
  const leaks=await js("all('[data-thread=\"200\"]').map(e=>[e.textContent.includes('Amostra local'),!!e.querySelector('img')])")
  await click('.tabs .tab:first-child button')
  setOrder([2])
  await click('.panel:not([hidden]) [aria-label="Atualizar"]')
  await wait(500)
  const hidden=await js(restore)
  console.log({warned,attempts,cards,leaks,hidden})
  if(base){
    assert(!warned && !hidden && leaks.every(([a,b])=>a&&b))
    win.webContents.once('destroyed',()=>console.log('D.4.1 fechou sem gravar a alteração'))
    return
  }
  assert(warned && hidden && leaks.every(([a,b])=>!a&&!b))
  assert(!media.some(url=>url.includes('/src/') || url.includes('/thumb/3.gif')))
  setOrder([2,1])
  await click('.panel:not([hidden]) [aria-label="Atualizar"]')
  await wait(400)
  assert(await js(restore))
  assert.equal(await js("all('.panel:not([hidden]) .attachment').length"),1)
  win.close()
  await wait(400)
  assert(!win.isDestroyed())
  traffic()
  assert((await js('attempts'))>attempts)
  assert.deepEqual(await draft(),intact)
  await js('void (Storage.prototype.setItem=save)')
  await click('[aria-label="Rascunho pendente"] button')
  await until("!$('[aria-label=\"Rascunho pendente\"]')")
  assert.equal((await draft()).files.length,1)
},{hidden:[{target:{board:'b',threadId:200},post:200,label:'OP'}],
 'hidden-media':['b:100:100:1:chan-media://1500chan/b/src/2.gif']},first).catch(e=>{console.error(e);app.exit(1)})
