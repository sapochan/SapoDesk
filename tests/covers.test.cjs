const test = require('node:test')
const assert = require('node:assert/strict')
const { parseThread } = require('../dist-electron/electron/vichan')
const { receive } = require('../dist-electron/shared/notifications')
const { isolatedCoverFetch, youtubeCoverHandler } = require('../dist-electron/electron/media-transport')

const id = 'DemoClip001'
const target = { board:'teste', threadId:100 }

test('embeds do servidor, spoilers e ID validado na central de notificações', () => {
  const forms = [
    'https://youtu.be/' + id,
    'https://www.youtube.com/shorts/' + id,
    '<iframe src="//www.youtube-nocookie.com/embed/' + id + '?rel=0"></iframe>',
    '<div class="spoiler"><div class="video-container" data-video="' + id + '"></div></div>',
    'https://youtube.com/watch?v=' + id,
    'https://www.youtube.com.evil.example/embed/' + id,
    '<div class="video-container" data-video="abc"></div>',
  ]
  const thread = parseThread({ posts:[{ no:100 }, ...forms.map((embed,i) => ({
    no:101+i, resto:100, embed, spoiler:i===4 ? 1 : 0, com:'<a href="#100">&gt;&gt;100</a>',
  }))] }, target.board, 100)
  const inbox = receive({ items:[], seen:[], bells:[] }, [{ ...target, postId:100, date:1 }], target, thread, 2)
  assert.equal(inbox.items.length, forms.length)
  for (const [i,post] of thread.replies.entries()) {
    const { source } = inbox.items.find(item => item.source.postId === post.id)
    assert.equal(post.embed?.id, i < 5 ? id : undefined)
    assert.equal(!!post.embed?.spoiler, i===3 || i===4)
    assert.equal(source.youtube, i<3 ? id : undefined)
    assert.equal(source.mediaKey, i<3 ? 'teste:100:' + post.id + ':youtube:' + id : undefined)
  }
})

test('partição externa limita método e URL e retira credenciais, origem e referência', () => {
  let onRequest, onHeaders
  isolatedCoverFetch({ webRequest:{
    onBeforeRequest: fn => { onRequest = fn }, onBeforeSendHeaders: fn => { onHeaders = fn },
  } })
  const path = 'https://img.youtube.com/vi/' + id + '/0.jpg'
  const allowed = (url,method='GET') => {
    let pass
    onRequest({url,method}, result => { pass = !result.cancel })
    return pass
  }
  assert.equal(allowed(path), true)
  for (const url of [path+'?x', path.replace('https:', 'http:'), path.replace('com','com.example'), path.replace(id,'bad')]) {
    assert.equal(allowed(url), false)
  }
  assert.equal(allowed(path, 'POST'), false)
  const requestHeaders = { Cookie:'a', ORIGIN:'a', referer:'a', authorization:'a', 'Proxy-Authorization':'a', Accept:'*/*' }
  onHeaders({ requestHeaders }, result => assert.deepEqual(result.requestHeaders, { Accept:'*/*' }))
})

test('capa recusa excesso durante streaming e respeita bloqueio do provedor', async () => {
  let calls = 0
  const handler = youtubeCoverHandler(async () => ++calls === 1
    ? new Response(new Uint8Array(1024*1024+1), {headers:{'Content-Type':'image/jpeg'}})
    : new Response(null, {status:429}))
  const get = n => handler(new Request('chan-media://youtube/DemoClip00'+n+'.jpg'))
  assert.equal((await get(1)).status, 413)
  assert.equal((await get(2)).status, 502)
  assert.equal((await get(3)).status, 429)
  assert.equal(calls, 2)
})
