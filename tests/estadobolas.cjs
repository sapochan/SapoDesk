// Electron headless tests/electron-board.cjs flags. A janela bloqueia HTTP e o IPC é simulado.
const assert = require('node:assert/strict')
module.exports = async ({js,wc,click,type,act,until,sends,board,setCountryAvailable}) => {
  const inline='.panel:not([hidden]) .composer-inline '
  const quick='.composer-float '
  const toggle='[title="Exibir a bandeira automática do site"]'
  const inspect = async (prefix, enabled) => {
    const selector=prefix+toggle
    await until("$('"+selector+"')")
    assert.equal(await js("$('"+selector+"').ariaPressed"),String(enabled))
  }
  async function send(prefix, enabled, initial = false) {
    await inspect(prefix,initial)
    if(enabled !== initial) await click(prefix+toggle)
    await inspect(prefix,enabled)
    await type('Teste local',prefix+'.compose-text')
    const count=sends.length
    await click(prefix+'.composer-footer .primary')
    assert.equal(sends.length,count+1)
    const {draft,target}=sends.at(-1)
    assert.equal(draft.noCountry,!enabled)
    await until(`drafts[${JSON.stringify(target.board+':'+(target.threadId ?? ''))}]?.noCountry===true`)
    return {draft,target}
  }
  await until("$('#post-7467 .estadobola')?.naturalWidth===17")
  assert.equal(await js("$('#post-7541 .estadobola')"),null)
  await click('.panel .composer-heading button')
  assert.equal((await send(inline,false)).target.threadId,undefined)
  await click('.panel .composer-heading button')
  await act(6994,'reply')
  const attempt=await send(quick,true)
  assert.equal(attempt.target.threadId,6994)
  await act(5188,'reply')
  assert.equal((await send(quick,false)).target.threadId,5188)
  await act(6994,'reply')
  await inspect(quick,true)
  await type('Texto seguinte',quick+'.compose-text')
  wc.send('chan:posting-event',{state:'confirmed',...attempt,post:{...attempt.target,postId:7550,created:false,date:Date.now(),excerpt:'Teste'}})
  await until("drafts['teste:6994']?.body==='Texto seguinte' && drafts['teste:6994'].noCountry===true")
  await act(6994,'reply')
  await inspect(quick,false)
  await click(quick+toggle)
  await inspect(quick,true)
  async function refresh(available) {
    setCountryAvailable(available)
    await click(quick+'[aria-label="Opções do compositor"]')
    await js(`[...document.querySelectorAll('button')].find(button => button.textContent.trim()==='Formatos e limites').click()`)
    await until(`Boolean($(${JSON.stringify(quick+toggle)}))===${available}`)
    await click(quick+'[aria-label="Fechar opções do compositor"]')
  }
  await refresh(false)
  await refresh(true)
  await inspect(quick,false)
  async function load(target,prefs={}) {
    const seed={tabs:[target],active:target.board+':'+(target.threadId||''),...prefs}
    await js(`Object.entries(${JSON.stringify(seed)}).forEach(([k,v])=>localStorage.setItem('chan.v2.'+k,JSON.stringify(v)))`)
    wc.reload()
  }
  await load({board,threadId:6994},{drafts:{'teste:6994':attempt.draft}})
  await until("$('.thread-reader #post-7467 .estadobola')?.naturalWidth===17")
  assert.equal((await send(inline,false)).target.threadId,6994)
  await click('.tree-checkbox input')
  await until("$('.tree-checkbox input').checked")
  assert.deepEqual(await js("(()=>{const img=$('#post-7467 .post-author img');return [img.title,img.width,img.height,img.previousSibling.textContent]})()"),['Goiás',17,18,'Anônimo'])
  await js("$('#post-7541 .comment .quote').focus()")
  await until("$('.quote-preview .estadobola')?.naturalHeight===18")
  await load({board:'@overboard'},{'overboard-boards':[board],'board-modes':{'@overboard':'board'}})
  await until("$('.overboard #post-6994 .estadobola')?.naturalWidth===17")
  console.log('Estadobolas em Board, fio, árvore, prévia e Overboard. Rascunhos e escolhas por destino verificados.')
}
