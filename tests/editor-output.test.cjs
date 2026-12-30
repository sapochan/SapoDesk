const {test} = require('node:test')
const assert = require('node:assert/strict')
const {fitDimensions, outputIssue, sizeLabel, estimateSize} = require('../dist-electron/shared/editor-output')

test('Aplicar preserva a vaga do anexo e recusa alvo removido ou saída além dos limites reais',()=>{
  const original = {id:'original',size:1234}
  const board = {formats:['mp4'],files:1,maxBytes:1000,maxWidth:800}
  const info = {width:800,height:450,format:'mp4',size:1000,duration:1,fps:20}
  const check = (patch={},id='original')=>outputIssue({...info,...patch},'teste.mp4',[original],id,board)
  assert.equal(check(),undefined)
  assert.match(check({},'ausente'),/saiu/)
  assert.match(check({size:1001}),/excede/)
  assert.match(check({width:801}),/Largura/)
  assert.match(check({format:'webm'}),/Formato/)
  assert.match(outputIssue(info,'teste.mp4',[original],undefined,board),/Limite/)
  assert.match(sizeLabel(info,1000,999),/acima do limite da board/)
  assert.match(sizeLabel(info,1000),/dentro do limite/)
  assert.doesNotMatch(sizeLabel(info),/limite/)
})

test('Ajuste preserva a proporção com limite de uma dimensão e considera áudio na estimativa',()=>{
  const original = {width:1600,height:900}
  assert.deepEqual(fitDimensions(original,{maxWidth:800}),{width:800,height:450})
  assert.deepEqual(fitDimensions(original,{maxHeight:360,maxWidth:1280}),{width:640,height:360})
  assert.equal(fitDimensions(original,{maxWidth:2048}),original)
  const estimate = audio=>estimateSize(640,360,3,24,audio,{quality:88,format:'mp4'})
  assert(estimate(true)>estimate(false))
})

test('perfis de exportação distinguem o teto solicitado dos limites conhecidos da board',()=>{
  const {requestedLimit, boardIssue, reduction} = require('../dist-electron/shared/editor-output')
  const board={formats:['gif'],maxBytes:65536,maxHeight:480,files:1}
  assert.equal(requestedLimit('board','1','MiB',board),65536)
  assert.equal(requestedLimit('quality','32','KiB',board),undefined)
  assert.equal(requestedLimit('board','','KiB'),undefined)
  assert.equal(requestedLimit('custom','0.5','MiB'),524288)
  assert.equal(requestedLimit('advanced','8','KiB'),8192)
  for (const invalid of ['Infinity','0','-1','NaN','']) assert.equal(requestedLimit('custom',invalid,'KiB'),undefined)
  const result={format:'gif',height:480,size:65536}
  assert.equal(boardIssue(result,board),undefined)
  assert.match(boardIssue({...result,size:65537},board),/Tamanho/)
  assert.match(boardIssue({...result,height:481},board),/Dimensões/)
  assert.match(boardIssue({...result,format:'webm'},board),/Formato/)
  assert.match(boardIssue(result,{...board,files:0}),/anexos/)
  assert.equal(reduction(400,100),'-75%')
  assert.equal(reduction(400,500),'+25%')
})

test('trecho de 131 s usa o orçamento do FFmpeg e distingue corte direto da recodificação',()=>{
  const {movieRates, approximateSize} = require('../dist-electron/shared/editor-output')
  const MiB = 1024**2
  const source = {format:'mp4',width:1920,height:1080,fps:60,size:20.09*MiB,duration:158,audio:true}
  const limit = Math.round(38.61*MiB)
  const prefs = {format:'mp4',quality:90}
  const estimate = (patch={},copy=false)=>estimateSize(1920,1080,131,60,true,{...prefs,...patch},source,copy)
  const rates = movieRates(131,true,limit)
  assert.equal(rates.audioRate,128000)
  assert.equal(estimate({limit}), (rates.bitRate+rates.audioRate)*131/8)
  assert.equal(approximateSize(estimate({limit})), '≈ 36 MiB')
  assert(estimate({limit:10*MiB})<10*MiB)
  assert(Math.abs(estimate({},true)/MiB-16.66)<.01)
  assert(estimate({format:'webm'})<estimate())
  assert(estimate({maxWidth:960})<estimate())
  assert(estimate({quality:60})<estimate())
  assert(estimateSize(1920,1080,131,30,true,prefs,source)<estimate())
  assert(estimateSize(1920,1080,131,60,false,prefs,source)<estimate())
  assert(estimateSize(1920,1080,131,60,true,prefs,{...source,videoBitRate:2_000_000})>estimate())
})
