// Electron headless tests/electron-board.cjs flags. A janela bloqueia HTTP e o IPC é simulado.
const assert = require('node:assert/strict')
const {preparePostFlags} = require('../dist-electron/electron/posting')
module.exports = async ({js,wc,click,type,act,until,sends,board}) => {
  const inline='.panel:not([hidden]) .composer-inline '
  const quick='.composer-float '
  const toggle='[title="Exibir a bandeira automática do site"]'
  const inspect = async (prefix, enabled) => {
    const selector=prefix+toggle
    await until("$('"+selector+"')")
    assert.equal(await js("$('"+selector+"').ariaPressed"),String(enabled))
  }
  // Serializar e decodificar o multipart efetivo do Chromium, sem fetch.
  async function send(prefix, enabled) {
    await inspect(prefix,false)
    if(enabled) await click(prefix+toggle)
    await inspect(prefix,enabled)
    await type('Teste local',prefix+'.compose-text')
    const count=sends.length
    await click(prefix+'.composer-footer .primary')
    assert.equal(sends.length,count+1)
    const {draft,target}=sends.at(-1)
    assert.equal(draft.noCountry,!enabled)
    for(const checked of [true,false]){
      const fields=await js(`(async()=>{
        const form=document.createElement('form')
        form.innerHTML='<input name="body" value="teste"><input id="no_country" type="checkbox" name="no_country" '+${JSON.stringify(checked?'checked':'')}+'><label for="no_country">Estadobolas</label>'
        const apply=${preparePostFlags.toString()}
        if(!apply(form,${JSON.stringify(draft)})) throw Error('formulário')
        const body=new FormData(form)
        body.append('json_response','1')
        const request=new Request('https://example.invalid/post.php',{method:'POST',body})
        return [...(await request.formData()).entries()]
      })()`)
      assert.deepEqual(fields,[['body','teste'],...(enabled ? [] : [['no_country','on']]),['json_response','1']])
    }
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
  await type('Texto seguinte',quick+'.compose-text')
  wc.send('chan:posting-event',{state:'confirmed',...attempt,post:{...attempt.target,postId:7550,created:false,date:Date.now(),excerpt:'Teste'}})
  await until("drafts['teste:6994']?.body==='Texto seguinte' && drafts['teste:6994'].noCountry===true")
  await act(6994,'reply')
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
  console.log('Estadobolas em Board, fio, árvore, prévia e Overboard. Multipart e privacidade OK.')
}
