// Metadados de uma cópia desfeita devem voltar se o usuário a refizer e o perfil falhar.
const { app } = require('electron')
const assert = require('node:assert/strict')
const { writeFileSync } = require('node:fs')
const { join } = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')
const { manifest, file } = require('./files-model.cjs')
const mode = process.argv.at(-1)
const first = mode === 'first'
require('./files-fixture.cjs')(async ({ js, wc, root, until, click, key, id, output, seedLegacyTags }) => {
  const target = 'foto (1).gif'
  const tag = id + ':' + target
  const copy = "$('.fm-scroll [data-path=\"foto (1).gif\"]')"
  const tags = "stored('library-tags')[" + JSON.stringify(tag) + "]"
  if (first) writeFileSync(join(root,'foto.gif'), 'cópia')
  await click('.rail-tool[aria-label="/b/ folder"]')
  await until("$('.fm-tile')")
  const current = new Map([['foto.gif', file('cópia')]])
  if (first) {
    await js("$('.fm-scroll').focus()")
    await key('Home')
    await key('C',['control'])
    await key('V',['control'])
    await until(copy)
    await until("!$('.fm-progress progress')")
    assert.equal(await js(tags), undefined)
    // A cópia nasce independente. Atribuir os dados legados depois da criação
    // e recarregar só o renderer conserva o histórico real do motor no main.
    await seedLegacyTags(target, ['favorita'])
    const loaded = new Promise(resolve => wc.once('did-finish-load', resolve))
    wc.reload()
    await loaded
    await until("$('.card')")
    await click('.rail-tool[aria-label="/b/ folder"]')
    await until(copy)
    await until(tags + "?.[0]==='favorita'")
    assert.deepEqual(await js(tags), ['favorita'])
    await js("$('.fm-scroll').focus()")
    await key('Z',['control'])
    await until('!' + copy)
    assert.deepEqual(await manifest(root),current)
    assert.equal(await js(tags),undefined)
    assert.deepEqual(await js("stored('library-detached').map(([,meta])=>meta.tags[" + JSON.stringify(tag) + "])"), [['favorita']])
    wc.session.flushStorageData()
    await wait(250)
    await js(`(()=>{const set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){
      if(k.startsWith('chan.v2.library-')) throw new DOMException('Cheio','QuotaExceededError')
      set.call(this,k,v)
    }})()`)
    await key('Z',['control','shift'])
    await until(copy)
    await until("$('.library [role=alert]')?.innerText.includes('Metadados pendentes')")
    writeFileSync(join(root,'..','stop-ready'),'verified')
    process.kill(process.pid,'SIGKILL')
    return
  }
  await until(copy)
  await wait(450)
  current.set(target,file('cópia'))
  assert.deepEqual(await manifest(root),current)
  const saved = await js(tags)
  assert.deepEqual(saved,['favorita'])
  writeFileSync(join(output,'refazer-'+mode+'.json'),JSON.stringify({mode,saved,entries:[...current]}))
}, {}, first).catch(error => { console.error(error); app.exit(1) })
