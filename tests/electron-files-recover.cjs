// Um encerramento forçado afeta somente o filho do launcher e seu perfil descartável.
const { app } = require('electron')
const assert = require('node:assert/strict')
const { mkdirSync, writeFileSync, existsSync } = require('node:fs')
const { join } = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')
const { manifest, file, folder } = require('./files-model.cjs')
const mode = process.argv.at(-1)
const first = mode === 'first'
const old = !!process.env.SAPO_FILES_BASE
require('./files-fixture.cjs')(async ({ js, wc, root, until, click, key, id, output }) => {
  const src = 'Memes/A/B/C/item.txt', dest = 'Agora/A/B/C/item.txt'
  if (first) {
    mkdirSync(join(root, 'Memes/A/B/C'), { recursive: true })
    writeFileSync(join(root, src), 'ABC')
    sessionFlush()
  }
  await click('.rail-tool[aria-label="/b/ folder"]')
  await until("$('.fm-tile')")
  const stored = name => js("stored('library-" + name + "')")
  if (first) {
    await js("$('.fm-scroll').focus()")
    await key('Home')
    await key('F2')
    await until("$('.fm-modal input')")
    await wc.insertText('Agora')
    // A transação chegou ao renderer, mas a gravação dos metadados não chegou ao disco.
    await js(`(()=>{const set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){
      if(k.startsWith('chan.v2.library-')) throw new DOMException('Cheio','QuotaExceededError')
      set.call(this,k,v)
    }})()`)
    await click('.fm-modal button[type=submit]')
    await until("$('.library [role=alert]')?.innerText.includes('Metadados pendentes')")
    assert(existsSync(join(root, dest)))
    assert.deepEqual((await stored('tags'))[id+':'+src], ['noite'])
    console.log('Interrupção após publicação e antes de persistir referências')
    writeFileSync(join(root, '..', 'stop-ready'), 'verified')
    process.kill(process.pid, 'SIGKILL')
    return
  }
  if (!old) await until("stored('library-tags')[" + JSON.stringify(id+':'+dest) + "]?.length")
  await wait(150)
  const contents = await manifest(root)
  const expected = new Map(['Agora','Agora/A','Agora/A/B','Agora/A/B/C'].map(name => [name,folder]))
  expected.set(dest,file('ABC'))
  if (mode==='again') expected.set('preservar.txt',file('edição posterior'))
  assert.deepEqual(contents, expected)
  const path = old ? src : dest
  const tags = await stored('tags')
  assert.deepEqual(tags, { [id+':'+path]: ['noite'], [id+':Memes2/outro']: ['dia'] })
  assert.deepEqual(await stored('pins'), [id+':'+(old?'Memes':'Agora')+'/A/B'])
  assert.deepEqual(await stored('usage'), { [id+':'+path]: { count:8,date:10 } })
  const report = { mode,contents:[...contents],tags:Object.keys(tags).map(key=>key.slice(65)),stale:!!tags[id+':'+src] }
  console.log('Aplicação após interrupção',JSON.stringify(report))
  writeFileSync(join(output, 'recuperacao-'+mode+'.json'), JSON.stringify(report,null,2))
  if (mode==='restart') writeFileSync(join(root,'preservar.txt'),'edição posterior')
  function sessionFlush() { wc.session.flushStorageData() }
}, {}, first).catch(e => { console.error(e); app.exit(1) })
