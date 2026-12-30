// Opt-in: SAPO_SHOTS=tmp/r-042h-1 node tests/electron-images.cjs public
// Perfil descartável, board simulada. As verificações e os cookies ficam intocados.
const {join} = require('node:path')
const fs = require('node:fs')
const {execFileSync} = require('node:child_process')
module.exports = async ({win,wc,js,set,click,until,shot,wait,profile,area})=>{
  await set(area,'Separei estas imagens para o fio.')
  await set('.subject-field input','Paisagens')
  await click('.composer-inline .search-trigger')
  const view = ()=>win.contentView.children[0]
  for (const [engine,query,gif] of [['bing','sapo',false],['bing','palmas gif',true]]) {
    if (await js("!!$('.picker-web')")) await click('.internet-picker .text-link')
    await set('.internet-picker select',engine)
    await set('.internet-picker input',query)
    await click('.internet-picker .segment button:'+(gif?'last':'first')+'-child')
    await click('.internet-picker .primary')
    await wait(5200)
    for(let i=0;i<10 && await js("!!$('.internet-picker p[role=status]')");i++) await wait(1000)
    const web = view().webContents
    if (engine==='bing' && await js("!!$('.picker-web') && !$('.internet-picker small[role=status]')")) {
      await click('.internet-picker .secondary')
      await wait(1800)
    }
    const count = await js("all('.internet-picker .picker-tile').length")
    const label = engine+'-'+query.replaceAll(' ','-')
    const title = web.getTitle()
    console.log(engine,query, count,'na grade',new URL(web.getURL()).hostname,await js("$('.internet-picker small[role=status]')?.textContent"))
    if (/captcha|verify|unusual traffic|sorry|blocked/i.test(title) || web.getURL().includes('/sorry/')) continue
    if (count) { await wait(2300);console.log('miniaturas carregadas',await js("all('.internet-picker canvas').filter(el=>el.height!==150).length")) }
    await shot('publica-'+label)
    if (!count) {
      if (process.env.SAPO_SHOTS) fs.writeFileSync(join(process.env.SAPO_SHOTS,'pagina-'+label+'.png'),(await web.capturePage()).toPNG())
      console.log('Área',view().getBounds(),view().getVisible())
      continue
    }
    const prev = await js("draft?.files.length??0")
    const button = await js("all('.internet-picker .picker-tile').findIndex(b=>!b.querySelector('.thumb-only')"+(gif?"&&b.querySelector('b')":"")+")")
    if (button<0) continue
    await js("all('.internet-picker .picker-tile')["+button+"].click()")
    await wait(1200)
    for(let i=0;i<25 && await js("!!$('.toast-actions progress')");i++) await wait(1000)
    if (await js("draft?.files.length>"+prev)) {
      const f = await js('draft.files.at(-1)')
      const path = join(profile,'anexos',f.id+'.bin')
      console.log('Anexado',f.width,f.height,f.size,f.format,execFileSync('ffprobe',['-v','error','-count_frames','-select_streams','v:0','-show_entries','stream=nb_read_frames','-of','csv=p=0',path]).toString().trim(),'quadro(s)')
      await shot('anexo-'+label)
    } else console.log('Sem anexo',await js("$('.app-toast')?.innerText.slice(0,140)"))
  }
}
