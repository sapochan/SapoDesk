const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const exec = require('node:util').promisify(require('node:child_process').execFile)
const { renderMovie, probe, thumbnail, sequence } = require('../dist-electron/electron/movie')
const { timeline, validate } = require('../dist-electron/electron/movie-filters')

const files = t => {
  const root = fs.mkdtempSync(join(tmpdir(), 'sapodesk-movie-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  return name => join(root, name)
}
const ffmpeg = async (...args) => (await exec('ffmpeg', ['-v', 'error', ...args], { encoding: 'buffer', timeout: 15000 })).stdout
const native = (name, run) => test(name, async t => {
  try { await Promise.all(['ffmpeg', 'ffprobe'].map(tool => exec(tool, ['-version']))) }
  catch (e) {
    if (e.code === 'ENOENT') return t.skip('Requer FFmpeg e FFprobe')
    throw e
  }
  await run(t)
})
const signal = new AbortController().signal
const progress = () => {}
const request = ({ width, height, duration }, format, patch) => ({
  format, quality: 85,
  movie: { width, height, start: 0, end: duration, remove: [], crop: { x: 0, y: 0, width, height },
    speed: 1, volume: 1, fps: 0, rotate: 0, flipX: false, flipY: false, overlays: [], reverse: false,
    bounce: false, loop: 0, colors: 256, optimize: false, copy: false, ...patch },
})

test('Editor valida valores, limites e regiões antes de criar filtros e une cortes sobrepostos', () => {
  const info = { width: 320, height: 180, duration: 5, fps: 30 }
  const remove = [{ start: 1, end: 2 }, { start: 1.5, end: 3 }]
  const { movie } = request(info, 'mp4', { remove, speed: 2 })
  assert.equal(timeline(info, movie).duration, 1.5)
  const layer = { kind: 'box', x: 4, y: 0, width: 40, height: 25, color: '#00ff00', start: 0, end: 4 }
  for (const patch of [{ speed: NaN }, { width: 2 ** 31 }, { fps: '10' }, { reverse: true },
    { overlays: [{ ...layer, color: '#00ff00,scale=1:1' }] }, { overlays: [{ ...layer, x: 300 }] },
    { overlays: [{ ...layer, kind: 'text', size: 9000 }] }, { crop: { ...layer, y: -1 } }]) {
    assert.throws(() => validate(info, request(info, 'mp4', patch)))
  }
  for (const prefs of [{limit:Infinity}, {stripMetadata:1}, {maxHeight:100}, {maxWidth:'200'}])
    assert.throws(() => validate(info, { ...request(info, 'mp4'), ...prefs }))
})

native('MP4 e WebM com corte, áudio, sobreposição, quadro atual, cópia e compressão verificadas', async t => {
  const p = files(t), src = p('original.mp4')
  await ffmpeg('-f', 'lavfi', '-i', 'testsrc2=size=256x144:rate=15:duration=2', '-f', 'lavfi', '-i', 'sine=duration=2',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '15', src)
  const original = fs.readFileSync(src), info = await probe(src, signal)
  assert.equal(info.audio, true)
  const copy = await renderMovie(src, p('copy.mp4'), info, request(info, 'mp4', { copy: true, start: 1 }), progress, signal)
  assert.equal(copy.duration, 1)
  assert.match(copy.note, /sem recodificação/)
  const edit = { start: .2, end: 1.8, remove: [{ start: .6, end: 1.2 }], volume: .75,
    crop: { x: 32, y: 20, width: 180, height: 90 }, rotate: 90, width: 90, height: 180,
    overlays: ['text','blur','pixel','box','arrow','ellipse'].map((kind, i) => ({
      kind, start: 0, end: 1, color: '#ffcc00', x: 40 + i * 20, y: 24, width: 40, height: 26,
      text: "á %{} '[],:;", size: 12,
    })) }
  const clip = await renderMovie(src, p('out.webm'), info, request(info, 'webm', edit), progress, signal)
  assert.deepEqual([clip.width, clip.height], [90, 180])
  assert(Math.abs(clip.duration - 1) < .08)
  const webm = await probe(p('out.webm'), signal)
  assert(webm.audio)
  const cut = request(webm, 'webm', { start: .2, end: .8, copy: true, volume: 0 })
  const out = await renderMovie(p('out.webm'), p('cut.webm'), webm, cut, progress, signal)
  assert.match(out.note, /Recodificado/)
  assert(Math.abs(out.duration - .6) < .08)
  assert.equal((await probe(p('cut.webm'), signal)).audio, false)
  await renderMovie(src, p('frame.png'), info, { ...request(info, 'png', edit), frame: .4 }, progress, signal)
  const capture = fs.readFileSync(p('frame.png'))
  assert.equal(capture.toString('ascii', 1, 4), 'PNG')
  assert.deepEqual([capture.readUInt32BE(16), capture.readUInt32BE(20)], [256, 144])
  const gif = await renderMovie(src, p('video.gif'), info,
    { ...request(info, 'gif', { ...edit, fps:10 }), limit:55000 }, progress, signal)
  assert(gif.size <= 55000 && gif.size === fs.statSync(p('video.gif')).size)
  const animation = await probe(p('video.gif'),signal)
  assert(animation.frames.length > 1 && !animation.audio && Math.abs(animation.duration - 1) < .11)
  const limit = 23000
  const compressed = await renderMovie(src, p('small.mp4'), info, { ...request(info, 'mp4'), limit }, progress, signal)
  assert.equal(compressed.size, fs.statSync(p('small.mp4')).size)
  assert(compressed.size <= limit && compressed.size < original.length)
  assert.deepEqual(fs.readFileSync(src), original)
})

native('GIF com atrasos variáveis, quadro excluído, ida e volta, repetição e WebP animado', async t => {
  const p = files(t), src = p('original.gif')
  await ffmpeg('-f', 'lavfi', '-i', 'testsrc2=size=100x80:rate=10:duration=0.5', '-vf', 'settb=1/100,setpts=PTS+gte(N\\,2)*10',
    '-final_delay', '14', '-fps_mode', 'passthrough', src)
  const info = await probe(src, signal)
  assert.deepEqual(info.frames, [0, .1, .3, .4, .5])
  const result = await renderMovie(src, p('out.gif'), info, request(info, 'gif', {
    remove: [{ start: .3, end: .4 }], reverse: true, bounce: true, loop: 3, colors: 96, optimize: true,
  }), progress, signal)
  assert.equal(result.duration, 1.08)
  const out = await probe(p('out.gif'), signal)
  assert.equal(out.loop, 3)
  assert.deepEqual(out.frames, [0, .14, .24, .44, .54, .64, .84, .94])
  if (/webp_anim/.test((await ffmpeg('-hide_banner', '-demuxers')).toString())) {
    const still = await renderMovie(src, p('one.webp'), info, request(info, 'webp', { end: .1 }), progress, signal)
    assert.equal(still.duration, 0)
    await renderMovie(src, p('out.webp'), info, request(info, 'webp'), progress, signal)
    const webp = await probe(p('out.webp'), signal)
    assert.deepEqual(webp.frames, info.frames)
    assert.equal(webp.duration, .64)
    assert((await thumbnail(p('out.webp'), .61, signal, webp.frames)).length > 100)
    await renderMovie(p('out.webp'), p('back.gif'), webp, request(webp, 'gif'), progress, signal)
    assert.deepEqual((await probe(p('back.gif'), signal)).frames, info.frames)
  }
})

native('Sequência mantém transparência e temporários são removidos em cancelamento ou limite impossível', async t => {
  const p = files(t)
  const list = await Promise.all(['red@0', 'blue'].map(async (color, i) => {
    const path = p(i + '.png')
    await ffmpeg('-f', 'lavfi', '-i', 'color=' + color + ':s=64x48,format=rgba', '-frames:v', '1', path)
    return path
  }))
  const src = p('seq.gif')
  await sequence(list, src, 5, progress, signal)
  const info = await probe(src, signal)
  assert.deepEqual(info.frames, [0, .2])
  const raw = await ffmpeg('-i', src, '-pix_fmt', 'rgba', '-f', 'rawvideo', '-fps_mode', 'passthrough', 'pipe:1')
  assert.equal(raw[3], 0)
  assert.equal(raw[64 * 48 * 4 + 3], 255)
  if (/webp_anim/.test((await ffmpeg('-hide_banner', '-demuxers')).toString())) {
    const reverse = p('reverse.webp')
    await renderMovie(src, reverse, info, request(info, 'webp', { reverse: true }), progress, signal)
    const bytes = await ffmpeg('-i', reverse, '-pix_fmt', 'rgba', '-f', 'rawvideo', '-fps_mode', 'passthrough', 'pipe:1')
    assert.equal(bytes[3], 255)
    assert.equal(bytes[64 * 48 * 4 + 3], 0)
    fs.unlinkSync(reverse)
  }
  const req = request(info, 'gif')
  const job = new AbortController()
  await assert.rejects(renderMovie(src, p('stop.gif'), info, req, (_, status) => {
    if (status === 'Codificando') queueMicrotask(() => job.abort())
  }, job.signal), /cancelado/)
  await assert.rejects(renderMovie(src, p('tiny.gif'), info, { ...req, limit: 10 }, progress, signal), /Não coube/)
  assert.deepEqual(fs.readdirSync(p('')).sort(), ['0.png','1.png','seq.gif'])
})

native('Criar GIF mantém as fontes, insere, reordena, duplica e ajusta imagens sem perder alfa nem tempos', async t => {
  const p = files(t)
  const { mediaEditor } = require('../dist-electron/electron/editor')
  const tab = require('node:crypto').randomUUID()
  const editor = mediaEditor(() => null, {}, {}, { app: { once() {}, getPath: () => p('') } })
  t.after(() => editor.closeAll())
  const picture = async (color, size) => {
    const bytes = await ffmpeg('-f', 'lavfi', '-i', 'color=' + color + ':s=' + size + ',format=rgba',
      '-frames:v', '1', '-c:v', 'png', '-f', 'image2pipe', 'pipe:1')
    return { kind:'drop', name:color + '.png', bytes:Uint8Array.from(bytes).buffer }
  }
  const red = await picture('red','64x64')
  const source = await editor.open(tab, { kind:'makeGif', inputs:[red], fps:10 })
  assert.deepEqual(source.frames, [0])
  const id = url => url.split('/').at(-1)
  assert.deepEqual(fs.readFileSync(editor.resolve(id(source.images[0])).path), Buffer.from(red.bytes))
  await assert.rejects(editor.addFrames(source.id, [p('arbitrario.png')]))
  const urls = await editor.addFrames(source.id, [await picture('blue','32x64'), await picture('gold','120x60')])
  assert.equal(urls.length, 2)
  assert.equal(editor.resolve(id(urls[0])).mime, 'image/png')
  const order = [{index:1,ms:100}, {index:0,ms:200}, {index:2,ms:300}, {index:1,ms:400}]
  await assert.rejects(editor.render(source.id,request(source,'gif',{order:[{index:3,ms:100}]})))
  const result = await editor.render(source.id, request(source, 'gif', { order, end:1, fit:'contain' }))
  const path = editor.resolve(source.id).result.path
  assert.equal(result.duration, 1)
  assert.deepEqual((await probe(path, signal)).frames, [0, .1, .3, .6])
  const raw = await ffmpeg('-i', path, '-pix_fmt', 'rgba', '-fps_mode', 'passthrough', '-f', 'rawvideo', 'pipe:1')
  const stride = 64 * 64 * 4
  assert.deepEqual(order.map((_,i) => raw[i*stride+3]), [0,255,0,0])
  assert(raw[stride/2+32*4+2] > 240)
  await assert.rejects(editor.frameImage(source.id))
  const frame = await editor.render(source.id, { ...request(source, 'png', { order, end:1 }), frame:.35 })
  const bytes = Buffer.from(await editor.frameImage(source.id))
  assert.deepEqual([frame.width,frame.height,bytes.readUInt32BE(16),bytes.readUInt32BE(20)], [120,60,120,60])
  for (const format of ['mp4','webm']) {
    const video = await editor.render(source.id, request(source, format, { order, end:1, fit:'cover' }))
    assert(Math.abs(video.duration - 1) < .005)
    // Aos 500 ms ainda está visível a imagem dourada iniciada aos 300 ms.
    const path = editor.resolve(source.id).result.path
    const info = await probe(path,signal)
    const key = require('node:crypto').randomUUID()
    const vfr = await editor.openDrop(key,[path],false)
    assert.equal(await editor.step(vfr.id,.5,-1),.1)
    assert.equal(await editor.step(vfr.id,.5,1),.6)
    assert.equal(await editor.step(vfr.id,.6,-1),.3)
    assert.equal(await editor.step(vfr.id,1,-1),.6)
    await editor.close(key)
    await renderMovie(path,p('vfr.png'),info,{...request(info,'png'), frame:.5},progress,signal)
    const pixels = await ffmpeg('-i',p('vfr.png'),'-pix_fmt','rgb24','-f','rawvideo','pipe:1')
    assert(pixels[0]>220 && pixels[1]>170 && pixels[2]<32)
  }
  await editor.close(tab)
  for (const url of [...urls,...source.images]) assert.throws(() => editor.resolve(id(url)))
})

native('Quadros de uma animação existente aceitam permutação e inserção de outra imagem', async t => {
  const p = files(t), src = p('fonte.gif'), added = p('nova.png')
  await ffmpeg('-f','lavfi','-i','testsrc2=size=80x64:rate=10:duration=0.4',src)
  await ffmpeg('-f','lavfi','-i','color=red:s=100x40','-frames:v','1',added)
  const original = fs.readFileSync(src)
  const order = [{index:3,ms:150},{index:4,ms:100},{index:2,ms:150},{index:3,ms:200},{index:0,ms:400}]
  const sources = [src]
  if (/webp_anim/.test((await ffmpeg('-hide_banner', '-demuxers')).toString())) {
    const info = await probe(src,signal)
    await renderMovie(src,p('fonte.webp'),info,request(info,'webp'),progress,signal)
    sources.push(p('fonte.webp'))
  }
  for (const path of sources) {
    const info = await probe(path,signal)
    await renderMovie(path,p('out.gif'),info,request(info,'gif',{order,end:1,fit:'stretch'}),progress,signal,new Map([[4,added]]))
    const result = await probe(p('out.gif'),signal)
    assert.deepEqual(result.frames,[0,.15,.25,.4,.6])
    assert.equal(result.duration,1)
    const raw = await ffmpeg('-i',p('out.gif'),'-pix_fmt','rgba','-fps_mode','passthrough','-f','rawvideo','pipe:1')
    const stride = 80 * 64 * 4
    assert.deepEqual(raw.subarray(0,stride),raw.subarray(3*stride,4*stride))
    assert(raw[stride]>240 && raw[stride+1]<10 && raw[stride+2]<10)
  }
  assert.deepEqual(fs.readFileSync(src),original)
})

native('Tags de arquivo e de faixa são removidas por padrão e opcionais na exportação', async t => {
  const p = files(t), src = p('origem.mp4')
  await ffmpeg('-f','lavfi','-i','testsrc2=size=96x64:rate=12:duration=0.5','-c:v','libx264',
    '-metadata','title=TituloTeste','-metadata','artist=AutorTeste','-metadata','comment=ComentarioTeste',
    '-metadata','location=+12.3456-042.0000/','-metadata:s:v:0','handler_name=CameraTeste',src)
  const tags = async path => (await exec('ffprobe',['-v','error','-show_entries','format_tags:stream_tags','-of','json',path])).stdout
  const info = await probe(src,signal)
  const before = await tags(src)
  for (const marker of ['TituloTeste','AutorTeste','ComentarioTeste','CameraTeste','12.3456']) assert(before.includes(marker))
  for (const copy of [true,false]) {
    const output = p(copy?'copia.mp4':'limpo.mp4')
    await renderMovie(src,output,info,request(info,'mp4',{copy}),progress,signal)
    assert.doesNotMatch(await tags(output), /Teste|location|12\.3456/)
  }
  await renderMovie(src,p('opcional.mp4'),info,{...request(info,'mp4'),stripMetadata:false},progress,signal)
  assert.match(await tags(p('opcional.mp4')), /TituloTeste/)
  assert.equal(await tags(src),before)
})
