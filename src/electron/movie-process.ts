import { spawn } from 'node:child_process'
import { open } from 'node:fs/promises'
import type { MediaInfo, Progress } from '../shared/editor'

// Never auto-detect playlists, image patterns, remote protocols or nested concat inputs.
export const inputs = ['-protocol_whitelist', 'file', '-format_whitelist',
  'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,gif,webp_anim,webp_pipe,png_pipe,jpeg_pipe,bmp_pipe']

export function run(tool: 'ffmpeg' | 'ffprobe', args: string[], signal: AbortSignal,
  progress?: Progress, duration = 0, cwd?: string) {
  signal.throwIfAborted()
  const encode = tool === 'ffmpeg'
  const common = ['-hide_banner', '-v', 'error', '-max_alloc', '268435456']
  if (encode) common.push('-nostdin', '-y', '-filter_threads', '2', '-filter_complex_threads', '2')
  if (progress) common.push('-progress', 'pipe:1', '-nostats')
  return new Promise<Buffer>((resolve, reject) => {
    const child = spawn(tool, [...common, ...args], { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    const parts: Buffer[] = []
    let error = '', length = 0, failure = ''
    const stop = () => { child.kill('SIGKILL') }
    signal.addEventListener('abort', stop, { once: true })
    const timer = setTimeout(() => {
      failure = 'Processamento muito demorado. Reduza o trecho ou as dimensões.'
      stop()
    }, progress ? 30 * 60_000 : 45_000)
    child.stdout.on('data', (data: Buffer) => {
      if (progress) {
        if (Number(data.toString().match(/total_size=(\d+)/)?.[1]) > 2 ** 31) {
          failure = 'Saída acima de 2 GiB. Reduza a duração ou a resolução.'
          stop()
        }
        const time = data.toString().match(/out_time_us=(\d+)/)?.[1]
        if (time) progress(Math.min(0.99, Number(time) / 1e6 / duration), 'Codificando')
      } else if ((length += data.length) <= 2 * 1024 ** 2) parts.push(data)
      else { failure = 'A mídia tem quadros demais para a prévia.'; stop() }
    })
    child.stderr.on('data', chunk => { if (error.length < 4096) error += chunk })
    child.on('error', e => {
      failure = (e as NodeJS.ErrnoException).code === 'ENOENT'
        ? 'Não encontrei ' + tool + '. Instale FFmpeg e FFprobe e reinicie o SapoDesk.'
        : 'Não foi possível iniciar ' + tool + '.'
    })
    child.on('close', code => {
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
      if (signal.aborted) reject(Error('Processamento cancelado.'))
      else if (failure) reject(Error(failure))
      else if (code !== 0) {
        const missing = error.match(/(?:Unknown encoder|No such filter|Encoder not found)[: ]+'?([a-zA-Z0-9_]+)/)
        reject(Error(missing ? 'FFmpeg sem suporte a ' + missing[1] + '.'
          : 'Falha no ' + tool + '. Verifique o arquivo, os codecs e o espaço em disco.'))
      } else resolve(Buffer.concat(parts))
    })
  })
}

export async function probe(path: string, signal: AbortSignal): Promise<MediaInfo> {
  const fields = 'stream=codec_name,codec_type,bit_rate,width,height,avg_frame_rate,r_frame_rate,duration:stream_side_data=rotation:format=duration,format_name'
  const data = JSON.parse((await run('ffprobe', [...inputs, '-show_entries', fields, '-of', 'json', path], signal)).toString())
  const stream = data.streams?.find((s: {codec_type:string}) => s.codec_type === 'video')
  if (!stream) throw Error('Não encontrei vídeo ou animação neste arquivo.')
  const rotate = stream.side_data_list?.find((s: {rotation?: number}) => s.rotation)?.rotation ?? 0
  const [width, height] = rotate % 180 ? [stream.height, stream.width] : [stream.width, stream.height]
  const format = data.format.format_name.startsWith('mov') ? 'mp4' : data.format.format_name.startsWith('matroska') ? 'webm'
    : stream.codec_name === 'gif' ? 'gif' : ['webp_anim', 'webp'].includes(stream.codec_name) ? 'webp' : undefined
  if (!format || !width || !height || width * height > 32_000_000 || Math.max(width, height) > 8192) {
    throw Error('Mídia incompatível ou grande demais. Use MP4, WebM, GIF ou WebP animado com até 32 MP e 8192 px por lado.')
  }
  const rate = (value: string) => { const [n, d] = value.split('/').map(Number); return d ? n / d : 0 }
  const info: MediaInfo = { format, width, height, duration: Number(stream.duration || data.format.duration),
    fps: rate(stream.avg_frame_rate) || rate(stream.r_frame_rate) || 30,
    audio: data.streams.some((s: {codec_type:string}) => s.codec_type === 'audio') }
  const audio = data.streams.find((s: {codec_type:string}) => s.codec_type === 'audio')
  if (Number(stream.bit_rate) > 0) info.videoBitRate = Number(stream.bit_rate)
  if (Number(audio?.bit_rate) > 0) info.audioBitRate = Number(audio.bit_rate)
  // A single selected frame is encoded as a still WebP.
  if (stream.codec_name === 'webp') return { ...info, duration:0, fps:0 }
  if (format === 'gif' || format === 'webp') {
    const packets = (await run('ffprobe', [...inputs, '-show_entries', 'packet=pts_time,duration_time', '-of', 'csv=p=0', path], signal))
      .toString().trim().split('\n')
    if (packets.length > 20000) throw Error('Animação com mais de 20 mil quadros.')
    info.frames = packets.map(line => Number(line.split(',')[0]))
    info.duration = Number((info.frames.at(-1)! + Number(packets.at(-1)!.split(',')[1])).toFixed(6))
    info.fps = packets.length / info.duration
    const file = await open(path, 'r')
    try {
      const { buffer } = await file.read(Buffer.alloc(4096), 0, 4096, 0)
      const gif = format === 'gif'
      const offset = buffer.indexOf(gif ? 'NETSCAPE2.0' : 'ANIM')
      const count = offset < 0 || offset > 4080 ? -1 : buffer.readUInt16LE(offset + (gif ? 13 : 12))
      info.loop = gif || count <= 0 ? count : count === 1 ? -1 : count - 1
    } finally { await file.close() }
  }
  if (!Number.isFinite(info.duration) || info.duration <= 0 || info.duration > 86400) throw Error('Duração inválida ou superior a 24 horas.')
  return info
}

export async function thumbnail(path: string, time: number, signal: AbortSignal, frames?: number[], png = false) {
  if (!Number.isFinite(time) || time < 0 || time > 86400) throw Error('Tempo inválido.')
  const seek = frames || /\.(?:gif|webp)$/i.test(path) ? ['-i', path] : ['-ss', String(time), '-i', path]
  const index = frames ? Math.max(0, frames.filter(t => t <= time + .000001).length - 1) : undefined
  const select = index !== undefined ? "select='eq(n," + index + ")'," : seek[0] === '-i' ? "select='gte(t," + time + ")'," : ''
  const format = png ? 'rgba' : 'yuvj420p'
  const result = await run('ffmpeg', [...inputs, ...seek, '-frames:v', '1', '-vf',
    select + 'scale=160:96:force_original_aspect_ratio=decrease:out_range=full,format=' + format,
    '-an', '-f', 'image2pipe', '-c:v', png ? 'png' : 'mjpeg', 'pipe:1'], signal)
  if (!result.length) throw Error('Não há miniatura neste instante.')
  return result
}
