// Executado por electron-board.cjs espaco. SAPO_BEFORE recebe o build de comparação.
const assert = require('node:assert/strict')
const {writeFileSync} = require('node:fs')
const {join} = require('node:path')

module.exports = async ({js,click,key,align,reset,shot,act,until,before,out,rows,respond,ok}) => {
  // Fora da amostra original #5190 e #5191.
  const extra = rows.get(15000)
  const file = {filename:'paisagem',ext:'.png',w:360,h:180,fsize:8840}
  Object.assign(extra[1],file,{tim:'15001',filename:'lua',w:180,h:360,com:'Enquadramento vertical.'})
  Object.assign(extra[2],file,{tim:'15002',filename:'paisagem-'+'ao-anoitecer-'.repeat(12)+'final',
    com:'A luz muda a cada minuto. Antes de guardar a câmera eu observo o reflexo no mar. '.repeat(10)})
  Object.assign(extra[3],file,{tim:'15003',extra_files:[{...file,tim:'5191',filename:'detalhe',w:72,h:36}],com:'Dois anexos.'})
  Object.assign(extra[4],file,{tim:'15004',spoiler:1,com:'Imagem com spoiler.'})
  Object.assign(extra[5],file,{tim:'15005',ext:'.mp4',filename:'crepusculo',duration:12,com:'Miniatura de vídeo.'})
  const downloads = []
  respond('download-media',(...args)=>{downloads.push(args);return ok(true)})
  const results = {}
  async function measure(id) {
    const selector = '.panel:not([hidden]) #post-'+id
    await until(`$('${selector} img')?.naturalWidth`)
    const m = await js(`(()=>{
      const post=$('${selector}'), find=s=>post.querySelector(s), img=find('img')
      const rect=({x,y,width,height})=>({x,y,width,height})
      const box=s=>rect(find(s).getBoundingClientRect())
      const range=document.createRange()
      range.selectNodeContents(find('.comment'))
      const fragments=Array.from(range.getClientRects())
      const first=fragments[0],last=fragments.at(-1),button=find('.media-button').getBoundingClientRect()
      const frame=find('.media-frame'), caption=find('.media-caption'), attachment=find('.attachment')
      const gap=()=>first.top<button.bottom ? first.left-button.right : null
      const measured={natural:[img.naturalWidth,img.naturalHeight],image:box('img'),button:rect(button),
        frame:box('.media-frame'),caption:box('.media-caption'),post:rect(post.getBoundingClientRect()),
        threadWidth:post.closest('.thread').clientWidth,comment:box('.comment'),first:rect(first),last:rect(last),
        lines:new Set(fragments.map(r=>r.top)).size,gap:gap(),margin:getComputedStyle(frame).marginRight,
        reserve:getComputedStyle(attachment).getPropertyValue('--thumb-width')}
      if(${id}===5190 && measured.gap!==null){
        const distance=()=>range.getClientRects()[0].left-img.getBoundingClientRect().right
        caption.style.display='none'
        measured.withoutCaption=distance()
        caption.style.removeProperty('display')
        attachment.style.setProperty('--thumb-width','47px')
        measured.otherReserve=distance()
        attachment.style.setProperty('--thumb-width',measured.reserve)
      }
      return measured
    })()`)
    assert.ok(m.caption.y+m.caption.height<=m.button.y)
    if (id!==15004) assert.deepEqual(m.image,m.button)
    if (!before && id!==15003) {
      if (m.threadWidth<510) {
        assert.equal(m.gap,null)
        assert.ok(m.first.y>=m.button.y+m.button.height)
      } else {
        assert.equal(m.frame.width,m.button.width)
        assert.ok(m.gap>=12 && m.gap<=16, id+' com intervalo de '+m.gap)
        if (id===5190) {
          assert.equal(m.lines,1)
          assert.equal(m.withoutCaption,m.gap)
          assert.equal(m.otherReserve,m.gap)
        }
      }
    }
    return m
  }

  for (const [width,height] of [[690,650],[1250,800],[1920,1080]]) {
    await reset(width,height)
    await act(5188,'toggle')
    for (const mode of ['board','leitor']) {
      if (mode==='leitor') await act(5188,'full')
      const root = mode==='board'?'.board-reading':'.thread-reader'
      const selector = '.panel:not([hidden]) '+root+' #post-5190'
      await until(`$('${selector}')`)
      await align(selector)
      const pair = results[width+'-'+mode] = [await measure(5190),await measure(5191)]
      assert.deepEqual(pair.map(m=>[m.natural,m.image.width,m.image.height]),[[[360,180],255,127.5],[[72,36],72,36]])
      await shot(mode)
      if (width===690) {
        await click('[aria-label="Mostrar catálogo lateral"]')
        await align(selector)
        results[width+'-'+mode+'-estreito']=await measure(5190)
        await shot(mode+'-estreito')
        await click('[aria-label="Recolher catálogo lateral"]')
      }
      if (width===1250) {
        await click(selector+' .media-caption .icon-button')
        assert.ok(await js("$('.action-menu').innerText.includes('Salvar como')"))
        await key('Escape')
        await click(selector+' .file-details .file-download')
        assert.deepEqual(downloads.at(-1),['chan-media://1500chan/teste/src/5190.png','horizonte.png',true])
        await click('.app-toast [aria-label="Fechar aviso"]')
        await click(selector+' .media-button')
        await until(`$('${selector} .expanded img.original-image')?.width===360`)
        await click(selector+' .media-button')
        assert.equal((await measure(5190)).image.width,255)
      }
      console.log(width,mode,pair.map(m=>[m.frame.width,m.button.width,m.gap,m.lines]))
    }
    await click('.tab:first-child .tab-label')
    await act(15000,'toggle')
    await until("$('#post-15001')")
    for (const [id,name] of [[15001,'vertical'],[15002,'longo'],[15003,'multiplos'],[15004,'spoiler'],[15005,'video']]) {
      await align('#post-'+id)
      const m=results[width+'-'+name]=await measure(id)
      if (id===15001) assert.deepEqual([m.image.width,m.image.height],[127.5,255])
      if (id===15002) assert.ok(m.last.x<m.image.x+m.image.width && m.last.y>=m.image.y+m.image.height)
      if (id===15003) assert.ok(await js("all('#post-15003 .attachment').length===2 && $('#post-15003 .comment').getBoundingClientRect().top>=$('#post-15003 .attachments').getBoundingClientRect().bottom"))
      if (id===15004) {
        assert.ok(await js("$('#post-15004 .native-spoiler').src.endsWith('/spoiler.png') && !$('#post-15004 .original-image')"))
        await click('#post-15004 .media-button')
        await until("$('#post-15004 .original-image')?.naturalWidth===360")
        await click('#post-15004 .media-button')
        await until("$('#post-15004 .native-spoiler')")
      }
      if (id===15005) assert.ok(await js("$('#post-15005 .video-label') && !$('#post-15005 video')"))
      if (width===1250 && [15001,15003].includes(id)) await shot(name)
    }
    writeFileSync(join(out,'espaco.json'),JSON.stringify(results,null,2))
  }
}
