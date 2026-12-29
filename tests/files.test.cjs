const {test}=require('node:test')
const assert=require('node:assert/strict')
const {attachmentKey,stableMediaKey,embedKey}=require('../dist-electron/shared/notifications.js')
test('A ocultação acompanha a URL dentro do post e lê chaves antigas com posição',()=>{
  const target={board:'b',threadId:42}
  const file={name:'igual.gif',url:'chan-media://1500chan/b/src/1.gif'}
  const saved=stableMediaKey('b:42:51:1:'+file.url)
  assert.equal(attachmentKey(target,51,0,file),saved)
  assert.equal(attachmentKey(target,51,2,file),saved)
  assert.equal(stableMediaKey(saved),saved)
  assert.notEqual(attachmentKey(target,52,1,file),saved)
  assert.notEqual(attachmentKey(target,51,1,{...file,url:file.url+'2'}),saved)
  const embed=embedKey(target,51,{provider:'youtube',id:'DemoClip001'})
  assert.equal(stableMediaKey(embed),embed)
})
