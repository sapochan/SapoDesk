// Cronometrar fases da operação sequencial, fora do Electron e sem alterar o produto.
// Para comparar com outro build local, definir SAPO_FILES_BUILD antes de iniciar.
const { performance } = require('node:perf_hooks')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { mkdir, mkdtemp, rm, writeFile } = require('node:fs/promises')
const assert = require('node:assert/strict')
const build = join(process.env.SAPO_FILES_BUILD || join(__dirname,'..'), 'dist-electron/electron')
const tree = require(join(build, 'file-tree'))
const { FileOperations } = require(join(build, 'file-operations'))
const { manifest } = require('./files-model.cjs')
const samples = []
let sample
function measure(obj, key) {
  const run = obj[key]
  obj[key] = async function(...args) {
    const start = performance.now()
    try { return await run.apply(this, args) }
    finally {
      sample[key] += performance.now() - start
      sample.calls[key]++
    }
  }
}

async function run() {
  const base = await mkdtemp(join(tmpdir(), 'sapo-custo-'))
  try {
    const root = join(base,'raiz')
    const paths = Array.from({length:8}, (_,i) => 'Lote'+i)
    await mkdir(root)
    for(const path of paths) {
      await mkdir(join(root,path))
      for(let i=0;i<125;i++) await writeFile(join(root,path,i+'.bin'),Buffer.alloc(512,i))
    }
    const before = await manifest(root)
    const settings = {journal:join(base,'perfil'),active:()=>true,trash:assert.fail,conflict:assert.fail,progress(){}}
    if (tree.publicationSupport) {
      const { referenceJournal } = require(join(build,'reference-journal'))
      const journal = referenceJournal(root,settings.journal,tree.identity(await tree.inspect(root)))
      settings.persist = journal.persist
    }
    const engine = new FileOperations(root, settings)
    measure(tree,'exclusiveMove')
    measure(tree,'snapshot')
    measure(engine,'transferFile')
    for(let pass=1;pass<=3;pass++) {
      const destination='Fim'+pass
      await mkdir(join(root,destination))
      sample={ pass,snapshot:0,transferFile:0,exclusiveMove:0,calls:{snapshot:0,transferFile:0,exclusiveMove:0} }
      const start=performance.now()
      const result=await engine.run({kind:'copy',paths,destination})
      sample.duration=performance.now()-start
      assert.deepEqual(result.failures,[])
      assert.deepEqual(await manifest(join(root,destination)),before)
      samples.push(sample)
    }
    console.log(JSON.stringify({files:1000,bytes:512000,unit:'ms',samples}))
  } finally { await rm(base,{force:true,recursive:true}) }
}
run().catch(error=>{ console.error(error);process.exitCode=1 })
