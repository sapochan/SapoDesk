// A seleção visual e a exportação precisam manter o mesmo domínio de tempo.
const test = require('node:test')
const assert = require('node:assert/strict')
const { advanceAnimation, aspectCrop, cropChange, dragRect, initialMovie, joinCuts, keptDuration, frameAt, frameTime } = require('../src/renderer/movie.ts')
const { timeline, validate } = require('../dist-electron/electron/movie-filters')
const video = { format:'mp4', width:1280, height:720, fps:25, duration:12, audio:true }
const gif = { format:'gif', width:180, height:120, fps:4, duration:1, audio:false, frames:[0,.1,.5,.7], loop:-1 }

test('O cursor respeita os atrasos individuais e a remoção não altera o tempo dos demais quadros', () => {
  const movie = initialMovie(gif)
  assert.equal(movie.loop,-1)
  assert.equal(frameAt(gif,.4999),1)
  assert.equal(frameAt(gif,.5),2)
  assert.equal(frameTime(gif,4),1)
  movie.remove = [{start:frameTime(gif,1),end:frameTime(gif,2)}]
  movie.bounce = true
  movie.speed = 1.5
  assert.equal(keptDuration(movie),.6)
  assert.ok(Math.abs(timeline(gif,movie).duration-.8)<.000001)
  assert.equal(frameTime(video,frameAt(video,1.13)+1),1.16)
})

test('A timeline une exclusões contíguas e deduz apenas o que coincide com o trecho ativo', () => {
  const original = [{start:2,end:3},{start:5,end:6},{start:3,end:4},{start:0,end:1},{start:5.5,end:8}]
  const remove = joinCuts(original)
  assert.deepEqual(remove,[{start:0,end:1},{start:2,end:4},{start:5,end:8}])
  assert.equal(original[0].end,3)
  const movie = {...initialMovie(video),start:1.5,end:7,remove}
  assert.equal(keptDuration(movie),1.5)
  assert.equal(timeline(video,movie).duration,keptDuration(movie))
})

test('O recorte arrastado permanece na origem ao mover, redimensionar, girar e exportar', () => {
  const box = aspectCrop(video,1)
  assert.deepEqual(box,{x:280,y:0,width:720,height:720})
  const moved = dragRect(box,{x:290,y:60},{x:0,y:260},'move',video,1)
  assert.deepEqual(moved,{x:0,y:0,width:720,height:720})
  const crop = dragRect(moved,{x:720,y:720},{x:320,y:120},'se',video,16/9)
  assert.deepEqual(crop,{x:0,y:0,width:320,height:180})
  const rotated = {...initialMovie(video),width:360,height:640,rotate:90,flipX:true}
  const movie = {...rotated,...cropChange(rotated,crop)}
  assert.equal(movie.width,90)
  assert.equal(movie.height,160)
  validate(video,{movie,quality:90,format:'mp4'})
})

test('A prévia mantém o tempo restante ao atravessar cortes, voltas e inversões', () => {
  const movie = {...initialMovie(gif), remove:[{start:.1,end:.5}], speed:2}
  const next = advanceAnimation(movie,.05,false,true,.35) // .05 + .7 − ciclo de .6 + corte de .4
  assert.ok(Math.abs(next.time-.55)<.000001)
  movie.bounce = true
  const back = advanceAnimation(movie,.95,false,false,.05)
  assert.equal(back.backwards,true)
  assert.ok(Math.abs(back.time-.95)<.000001)
  const final = advanceAnimation(movie,back.time,back.backwards,false,.3)
  assert.equal(final.stop,true)
  assert.equal(final.time,0)
  movie.reverse = true
  const reversed = advanceAnimation(movie,1,true,false,.26)
  assert.ok(Math.abs(reversed.time-.08)<.000001)
})
