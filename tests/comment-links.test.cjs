const test = require('node:test')
const assert = require('node:assert/strict')
const { commentParts } = require('../dist-electron/electron/html')
const { openCommentLink } = require('../dist-electron/electron/comment-links')

const page = 'https://1500chan.org/teste/res/5188.html'
const link = (address, base = page) => commentParts('<a href="' + address + '">Rótulo</a>', base)[0]

test('somente âncoras externas de comentário oficial autorizam o navegador', async () => {
  const calls = []
  const open = async url => { calls.push(url) }
  const html = 'https://example.org/ <a href="https://example.org/a?x=1&amp;y=2#parte"><b>Rótulo</b></a>' +
    '<span class="quote">&gt;&gt;9225</span><a href="#9225">&gt;&gt;9225</a>'
  const [text, external, plain, quote] = commentParts(html, page)
  assert.equal(text.linkProof, undefined)
  assert.equal(external.text, 'Rótulo')
  assert.deepEqual(external.styles, ['bold'])
  assert.equal(external.href, 'https://example.org/a?x=1&y=2#parte')
  assert.ok(external.linkProof)
  assert.deepEqual(commentParts(html, page)[1], external)
  assert.equal(plain.linkProof, undefined)
  assert.equal(plain.quote, undefined)
  assert.equal(quote.linkProof, undefined)
  assert.deepEqual(quote.quote, { board: 'teste', threadId: 5188, postId: 9225 })
  for (const url of ['/teste/src/42.png', '#9225', 'https://www.1500chan.org/b/', 'http://1500chan.org/']) {
    assert.equal(link(url).linkProof, undefined)
  }
  assert.equal(link('https://example.org/', 'https://outro.example/').linkProof, undefined)
  assert.equal(commentParts('<a class="deadlink" href="https://example.org/">Texto</a>', page)[0].linkProof, undefined)
  assert.deepEqual(calls, [])
  for (const item of [external, link('http://example.org:8080/test'), link('//exemplo.test/página')]) {
    await openCommentLink(item.href, item.linkProof, open)
  }
  assert.deepEqual(calls, ['https://example.org/a?x=1&y=2#parte', 'http://example.org:8080/test', 'https://exemplo.test/p%C3%A1gina'])
})

test('main recusa links malformados, credenciais e troca de endereço ou autorização', async () => {
  const valid = link('https://example.org/pagina')
  let count = 0
  const open = async () => { count++ }
  for (const value of ['javascript:alert(1)', 'data:text/html,abc', 'file:///tmp/item', 'mailto:a@example.org',
    'ftp://example.org/', 'chan-media://1500chan/teste/src/1.png', 'https://a:b@example.org/',
    'https://@example.org/', '//a@example.org/', 'https://example.org:65536/', 'https://[obsoleto',
    'http:example.org', 'https:///example.org/', 'http://exa&#x09;mple.org/', 'https://exa\\mple.org/', 'https://example.org/%ZZ',
    'http://example.org/' + 'x'.repeat(8192)]) {
    assert.equal(link(value).href, undefined, value.slice(0, 45))
    await assert.rejects(openCommentLink(value, valid.linkProof, open), /inválido/)
  }
  for (const value of [null, 1, {}, [valid.href], 'https://example.org/outro', valid.href + '#outra-parte']) {
    await assert.rejects(openCommentLink(value, valid.linkProof, open), /inválido/)
  }
  for (const proof of [null, undefined, true, 'x', link('https://example.org/outro').linkProof]) {
    await assert.rejects(openCommentLink(valid.href, proof, open), /inválido/)
  }
  assert.equal(count, 0)
})
