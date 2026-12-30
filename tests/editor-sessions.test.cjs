const {test} = require('node:test')
const assert = require('node:assert/strict')
const {randomUUID} = require('node:crypto')
const {mkdtemp, readFile, readdir, rm, writeFile} = require('node:fs/promises')
const {tmpdir} = require('node:os')
const {join} = require('node:path')
const {mediaEditor} = require('../dist-electron/electron/editor')

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
const input = {kind:'drop', name:'original.png', bytes:Uint8Array.from(png).buffer}
const output = {image:input.bytes, width:1, height:1}

async function fixture(t, downloadOriginal, library = {}) {
  const root = await mkdtemp(join(tmpdir(), 'sapodesk-tabs-'))
  const native = {
    app:{once() {}, getPath:()=>root},
    dialog:{showSaveDialog:async (_, options)=>({canceled:false, filePath:options.defaultPath})},
  }
  const editor = mediaEditor(()=>({}), library, {folder:async()=>root, downloadOriginal}, native)
  t.after(async()=>{
    await editor.closeAll()
    await rm(root, {recursive:true, force:true})
  })
  return {editor, root}
}

test('Abas identificam cópias e destinos independentes, com autorização de gravação de uso único', async t=>{
  const {editor, root} = await fixture(t)
  const a = randomUUID(), b = randomUUID()
  const [first, second] = await Promise.all([editor.open(a,input), editor.open(b,input)])
  assert.notEqual(first.url, second.url)
  assert.notEqual(editor.resolve(first.id).path, editor.resolve(second.id).path)
  await editor.chooseSave(first.id,'primeira.png')
  await editor.chooseSave(second.id,'segunda.png')
  await Promise.all([editor.render(first.id,output), editor.render(second.id,output)])
  await editor.cancel(a)
  await assert.rejects(editor.publish(first.id,'disk','primeira.png'), /destino/)
  await editor.close(a)
  assert.throws(()=>editor.resolve(first.id))
  await editor.publish(second.id,'disk','segunda.png')
  await assert.rejects(editor.publish(second.id,'disk','segunda.png'), /destino/)
  assert.deepEqual(await readFile(join(root,'segunda.png')),png)
  await editor.chooseSave(second.id,'outra.png')
  await editor.release(second.id)
  await editor.render(second.id,output)
  await assert.rejects(editor.publish(second.id,'disk','outra.png'), /destino/)
  await editor.closeAll()
  assert.deepEqual(await readdir(root), ['segunda.png'])
})

test('Cancelar a troca de arquivo preserva a mídia anterior e não cancela a outra aba', async t=>{
  const started = Promise.withResolvers()
  const {editor, root} = await fixture(t, (_,signal)=>new Promise((_,reject)=>{
    signal.addEventListener('abort',()=>reject(signal.reason),{once:true})
    started.resolve()
  }))
  const a = randomUUID(), b = randomUUID()
  const first = await editor.open(a,input)
  const loading = assert.rejects(editor.open(a,{kind:'post', url:'post'}), /cancelada/)
  await started.promise
  const second = await editor.open(b,input)
  await editor.cancel(a)
  await loading
  assert.deepEqual(await readFile(editor.resolve(first.id).path), png)
  const next = await editor.open(a,input)
  assert.throws(()=>editor.resolve(first.id))
  assert.equal(editor.resolve(next.id).source.name,input.name)
  assert.equal(editor.resolve(second.id).source.name,input.name)
  await editor.closeAll()
  assert.deepEqual(await readdir(root), [])
})

test('Fechar a aba durante a gravação do anexo libera só a cópia que não chegou ao rascunho', async t=>{
  const started = Promise.withResolvers(), finish = Promise.withResolvers()
  const rejected = []
  const {editor} = await fixture(t, undefined, {
    async add() { started.resolve(); return finish.promise },
    async discardRejected(id) { rejected.push(id) },
  })
  const a = randomUUID(), b = randomUUID()
  const first = await editor.open(a,input)
  const second = await editor.open(b,input)
  await editor.render(first.id,output)
  const saving = assert.rejects(editor.publish(first.id,'draft','nova.png'), /cancelada/)
  await started.promise
  await editor.close(a)
  finish.resolve({id:'temporária'})
  await saving
  assert.deepEqual(rejected,['temporária'])
  assert.equal(editor.resolve(second.id).source.name,input.name)
})

test('Se a origem fechar depois de gerar o anexo, só a aba que o gerou pode rejeitá-lo', async t=>{
  const rejected = []
  const {editor} = await fixture(t, undefined, {
    async add(name) { return {id:name} },
    async discardRejected(id) { rejected.push(id) },
  })
  const first = await editor.open(randomUUID(),input)
  const second = await editor.open(randomUUID(),input)
  await editor.render(first.id,output)
  await editor.render(second.id,output)
  const saved = await editor.publish(first.id,'draft','primeiro.png')
  await editor.publish(second.id,'draft','segundo.png')
  await editor.release(second.id,saved.id)
  assert.deepEqual(rejected,[])
  await editor.release(first.id,saved.id)
  await editor.release(first.id,saved.id)
  assert.deepEqual(rejected,[saved.id])
})

test('Arraste nativo cria uma cópia privada e o IPC comum não aceita caminhos', async t=>{
  const {editor,root} = await fixture(t)
  const key = randomUUID(), path = join(root,'local.png')
  await writeFile(path,png)
  await assert.rejects(editor.open(key,path))
  await assert.rejects(editor.open(key,{kind:'makeGif',inputs:[path],fps:8}))
  await assert.rejects(editor.openDrop(key,[],false))
  await assert.rejects(editor.openDrop(key,['local.png'],false))
  const source = await editor.openDrop(key,[path],false)
  assert.equal(source.name,'local.png')
  await writeFile(path,'mudou')
  assert.deepEqual(await readFile(editor.resolve(source.id).path),png)
})
