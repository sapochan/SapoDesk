const test = require('node:test')
const assert = require('node:assert/strict')
const { changeOrder, fitPicture, frameAt, initialMovie, moveFrames, originalFrames, sequenceSource } = require('../src/renderer/movie.ts')
const gif = { format:'gif', width:180, height:120, fps:4, duration:1, frames:[0,.1,.5,.7] }

test('Arrastar quadros não consecutivos conserva mídias, atrasos e a ordem da seleção', () => {
  const frames = originalFrames(gif)
  const moved = moveFrames(frames,[0,2],4)
  assert.deepEqual(moved.order,[{index:1,ms:400},{index:3,ms:300},{index:0,ms:100},{index:2,ms:200}])
  assert.deepEqual(moved.selected,[2,3])
  assert.deepEqual(frames,originalFrames(gif))
  const updated = sequenceSource(gif,moved.order)
  assert.deepEqual(updated.frames,[0,.4,.7,.8])
  assert.equal(frameAt(updated,.8),3)
  assert.equal(updated.duration,gif.duration)
  assert.equal(sequenceSource(gif),gif)
})

test('Editar atrasos mantém os cortes e os elementos temporizados alinhados ao quadro', () => {
  const movie = {...initialMovie(gif),start:.1,end:.7,remove:[{start:.5,end:.6}],overlays:[{start:.1,end:.5,kind:'text'}]}
  const order = originalFrames(gif)
  order[0].ms = order[1].ms = 250
  order[2].ms = 100
  const updated = changeOrder(gif,movie,order)
  assert.equal(updated.start,.25)
  assert.equal(updated.end,.6)
  assert.deepEqual(updated.remove,[{start:.5,end:.55}])
  assert.deepEqual(updated.overlays,[{start:.25,end:.5,kind:'text'}])
  assert.equal(movie.start,.1)
})

test('Quadro duplicado e imagem inserida entram no trecho completo e nos efeitos globais', () => {
  const movie = {...initialMovie(gif),overlays:[{start:0,end:1}]}
  const frames = originalFrames(gif)
  const stripped = changeOrder(gif,movie,[frames[0],frames[0],{index:7,ms:325}])
  assert.equal(stripped.end,.525)
  assert.deepEqual(stripped.overlays,[{start:0,end:.525}])
  assert.deepEqual(stripped.order.map(f=>f.index),[0,0,7])
})

test('O ajuste das imagens de tamanhos diferentes centraliza a prévia da sequência', () => {
  assert.deepEqual(fitPicture(90,90,gif),{x:30,y:0,width:120,height:120})
  assert.deepEqual(fitPicture(90,90,gif,'cover'),{x:0,y:-30,width:180,height:180})
  assert.deepEqual(fitPicture(90,90,gif,'stretch'),{x:0,y:0,width:180,height:120})
  assert.equal(fitPicture(1,8192,gif).width,1)
})
