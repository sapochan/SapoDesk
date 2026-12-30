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

const {organize,updatePaths,noFilter}=require('../dist-electron/shared/library-model.js')
const {formatBytes}=require('../dist-electron/shared/files.js')

test('Metadados acompanham filhos e trocas simultâneas sem atingir prefixos, cópias ou outra raiz',()=>{
  const original={tags:{'x:Memes/a':['a'],'x:Memes2/a':['b'],'y:Memes/a':['c'],'x:b':['d']},
    pins:['x:Memes','x:Memes/a'],usage:{'x:Memes/a':{count:9,date:43}}}
  const changes=[{from:'Memes',to:'b'},{from:'b',to:'Memes'},{to:'Cópia'}]
  const result=updatePaths(original,'x:',changes)
  assert.deepEqual(result.pins,['x:b','x:b/a'])
  assert.deepEqual(result.usage,{'x:b/a':{count:9,date:43}})
  assert.deepEqual(result.tags,{'x:b/a':['a'],'x:Memes2/a':['b'],'y:Memes/a':['c'],'x:Memes':['d']})
  assert.deepEqual(updatePaths(result,'x:',changes),original)
})

test('Ordenação natural global, faixas numéricas e filtros combinados sem mutação',()=>{
  const entries=Array.from({length:242},(_,i)=>({name:'foto'+(242-i)+'.gif',relative:'p/'+i,size:2**(i%31),modified:1000}))
  const meta={usage:{},tags:{'r:p/1':['Festa']},pins:[]}
  const options={sort:'name',foldersFirst:true,descending:false,hidden:false,group:''}
  const sorted=organize(entries,meta,'r:',{},options,noFilter).rows
  assert.deepEqual(sorted.map(r=>r.name),Array.from({length:242},(_,i)=>'foto'+(i+1)+'.gif'))
  const criteria={...noFilter,ext:'.gif',category:'GIF',max:'1',query:'fotO',tag:'festa'}
  assert.deepEqual(organize(entries,meta,'r:',{},options,criteria).rows,[entries[1]])
  assert.equal(entries[0].name,'foto242.gif')
  assert.deepEqual([1024,1048576,1073741824].map(formatBytes),['1 KiB','1 MiB','1 GiB'])
  const totals={sort:'size',descending:true}
  assert.equal(organize([{name:'dir',relative:'dir',directory:true},...entries],meta,'r:',{},totals,noFilter).rows.at(-1).name,'dir')
})

test('Desfazer mescla devolve a fixação da origem sem herdar etiquetas de homônimo',()=>{
  const saved=new Map()
  const meta={tags:{'r:A':['grupo'],'r:A/a':['filho'],'r:B/A':['antigo']},pins:['r:A'],usage:{}}
  const moved=updatePaths(meta,'r:',[{from:'A/a',to:'B/A/a'},{from:'A',historyId:'dir'}],saved)
  assert.deepEqual(moved.tags,{'r:B/A/a':['filho'],'r:B/A':['antigo']})
  assert.deepEqual(updatePaths(moved,'r:',[{to:'A'}],saved).pins,[])
  assert.deepEqual(updatePaths(moved,'r:',[{to:'A',historyId:'dir'},{from:'B/A/a',to:'A/a'}],saved),meta)
  assert.equal(saved.size,0)
})
