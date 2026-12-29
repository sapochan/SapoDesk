const { test } = require('node:test')
const assert = require('node:assert/strict')
const { arrange, compressImage, original, identity, reframe, reorder, move, region, resizeLayer,
  textLines, transformBox, workingArea } = require('../src/renderer/paint.ts')

test('Recorte proporcional em sentido inverso respeita o ponto fixo', () => {
  const first = {x:320,y:230}, last = {x:0,y:20}
  assert.deepEqual(region(first,last,16/9),{x:0,y:50,width:320,height:180})
  assert.deepEqual(region(first,last),{x:0,y:20,width:320,height:210})
})

test('Recorte, giro e espelho preservam a posição dos objetos editáveis e a receita original', () => {
  const box = {x:100,y:70,width:80,height:40}
  const layer = {kind:'text',text:'Oi!',box,transform:identity}
  const source = {...original(640,480),layers:[layer],width:320,height:240}
  const cropped = reframe(source,{x:60,y:30,width:320,height:200})
  const rotated = reframe(cropped,'right')
  const flipped = reframe(rotated,'flipX')
  assert.deepEqual([flipped.width,flipped.height],[100,160])
  assert.deepEqual(transformBox(box,rotated.layers[0].transform),{x:120,y:40,width:40,height:80})
  const moved = move(flipped.layers[0],10,-5)
  assert.deepEqual(transformBox(box,moved.transform),{x:50,y:35,width:40,height:80})
  const resized = {x:55,y:5,width:55,height:110}
  assert.deepEqual(transformBox(resizeLayer(moved,resized).box,moved.transform),resized)
  assert.equal(moved.text,'Oi!')
  assert.deepEqual(transformBox(box,source.layers[0].transform),box)
  assert.deepEqual(source.view,{x:0,y:0,width:640,height:480})
})

test('A compressão compara os bytes e busca a maior qualidade sem reduzir a resolução de imediato', async () => {
  const trials = []
  const result = await compressImage({format:'webp',quality:95,limit:825},async (scale,quality) => {
    trials.push({scale,quality})
    return new Blob([new Uint8Array(Math.ceil(1000*quality*scale*scale))])
  })
  assert.ok(result.size<=825 && result.size>=805)
  assert.ok(trials.every(trial=>trial.scale===1))
  assert.equal(trials.length,7)
})

test('PNG diminui dimensões sem sugerir que um limite impossível tenha sido atendido', async () => {
  let tries = 0
  const result = await compressImage({format:'png',quality:90,limit:500},async scale => {
    ++tries
    return new Blob([new Uint8Array(Math.ceil(1800*scale*scale))])
  })
  assert.ok(result.size<=500)
  assert.equal(tries,2)
  tries = 0
  await assert.rejects(compressImage({format:'png',quality:90,limit:1},async () => {
    ++tries
    return new Blob(['grande'])
  }),/Reduza a resolução/)
  assert.equal(tries,5)
})

test('Mover pixels e recortar mantém a origem disponível até o fim da composição', () => {
  const box = {x:16,y:16,width:32,height:32}
  const cut = move({kind:'cut',origin:box,box,transform:identity},128,128)
  const doc = reframe({...original(256,256),layers:[cut]},{x:128,y:128,width:64,height:64})
  const area = workingArea(doc)
  assert.deepEqual(area,{x:-112,y:-112,width:176,height:176})
  assert.deepEqual(reframe(doc,area).layers[0].origin,{x:0,y:0,width:32,height:32})
})

const picture = (width,height,base) => ({kind:'image',image:{width,height,base},transform:identity,box:{x:0,y:0,width,height}})
const options = {width:210,height:100,gap:10,align:.5,columns:2,proportional:true,background:'#123456'}

test('Juntar imagens preserva proporção, alinha ou preenche cada célula e mantém a ordem anterior no histórico', () => {
  const doc = original(100,50)
  const landscape = picture(100,50,identity), portrait = picture(50,100)
  const items = [landscape,portrait]
  const row = arrange(doc,{...options,items,layout:'row'})
  assert.deepEqual(row.layers.map(layer=>layer.box),[
    {x:0,y:25,width:100,height:50},{x:135,y:0,width:50,height:100},
  ])
  assert.equal(row.background,'#123456')
  assert.equal(row.detached,true)
  assert.equal(doc.detached,undefined)
  const column = arrange(doc,{...options,items:reorder(items,0,1),layout:'column',width:100,height:210,align:1})
  assert.deepEqual(column.layers.map(layer=>layer.box),[
    {x:50,y:0,width:50,height:100},{x:0,y:160,width:100,height:50},
  ])
  assert.equal(items[0],landscape)
  const grid = arrange(doc,{...options,items:[...items,picture(200,300)],height:210,layout:'grid',proportional:false})
  assert.deepEqual(grid.layers[2].box,{x:0,y:110,width:100,height:100})
})

test('Montagem mantém textos e regiões editáveis sobre a foto original reposicionada', () => {
  const box = {x:10,y:5,width:20,height:10}
  const text = {kind:'text',text:'Oi',size:8,box,transform:identity,opacity:.5}
  const annotation = {kind:'cut',box,origin:box,transform:identity,hidden:true}
  const doc = {...original(200,100),layers:[text,annotation]}
  const items = [picture(50,100),picture(200,100,identity)]
  const montage = arrange(doc,{...options,items,layout:'row'})
  const [, , caption,cut] = montage.layers
  const expected = {x:115,y:27.5,width:10,height:5}
  assert.deepEqual(transformBox(caption.box,caption.transform),expected)
  assert.equal(caption.opacity,.5)
  assert.deepEqual(cut.origin,expected)
  assert.equal(cut.hidden,true)
  const resized = resizeLayer(caption,{...expected,width:20,height:10})
  assert.equal(resized.size,16)
  assert.equal(resized.wrap,40)
  assert.equal(resized.text,text.text)
  assert.equal(text.size,8)
})

test('Montagem mantém a orientação de uma imagem já girada e espelhada', () => {
  const doc = reframe(reframe({...original(200,100),layers:[picture(100,50)]},'left'),'flipX')
  const items = [picture(100,200,doc.base),...doc.layers]
  const [,overlay] = arrange(doc,{...options,layout:'row',items}).layers
  assert.deepEqual(overlay.transform,doc.layers[0].transform)
  assert.deepEqual(transformBox(overlay.box,overlay.transform),{x:135,y:0,width:50,height:100})
})

test('Legendas de meme aceitam quebras manuais e separam palavras no limite da largura', () => {
  const measure = line=>line.length*10
  assert.deepEqual(textLines('UM DOIS TRÊS\n\nINTEIRO!',70,measure),['UM DOIS','TRÊS','','INTEIRO!'])
  assert.deepEqual(textLines('UM DOIS TRÊS\n',undefined,measure),['UM DOIS TRÊS',''])
})

test('Redimensionar um traço transforma os pontos depois de girar sem alterar o original', () => {
  const points = [{x:10,y:20},{x:15,y:28},{x:20,y:30}]
  const layer = {kind:'pen',points,box:region(points[0],points[2]),transform:identity}
  const [rotated] = reframe({...original(100,100),layers:[layer]},'right').layers
  const box = {x:40,y:10,width:40,height:20}
  const resized = resizeLayer(rotated,box)
  assert.deepEqual(transformBox(resized.box,resized.transform),box)
  assert.deepEqual(resized.points,[{x:10,y:20},{x:20,y:52},{x:30,y:60}])
  assert.equal(layer.points[1].y,28)
})
