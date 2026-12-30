import type { DraftFile, FormOptions } from './composer'
import type { EditorSource, ExportPrefs, Movie, OutputInfo } from './editor'
import { formatBytes } from './files'
import { attachmentLimit } from './internet'

export function fitDimensions<T extends Pick<Movie, 'width' | 'height'>>(movie:T,prefs:ExportPrefs) {
  const {width,height} = movie
  const scale = Math.min(1,(prefs.maxWidth || width)/width,(prefs.maxHeight || height)/height)
  return scale === 1 ? movie : {...movie,width:Math.floor(width*scale),height:Math.floor(height*scale)}
}

export function outputIssue(info:OutputInfo, name:string, files:DraftFile[], replace?:string, board?:FormOptions) {
  if (replace && !files.some(file=>file.id===replace)) return 'O anexo original saiu do rascunho. Salve a cópia ou anexe como novo.'
  return attachmentLimit({...info,id:'',original:name,mime:''},files.filter(file=>file.id!==replace),board)
}

export function sizeLabel(info:OutputInfo,limit?:number,boardLimit?:number) {
  if (boardLimit && info.size>boardLimit) return formatBytes(info.size)+' · acima do limite da board'
  return formatBytes(info.size) + (limit ? info.size<=limit?' · dentro do limite':' · acima do limite' : '')
}

// Mesmo orçamento da primeira tentativa do FFmpeg, com margem para o contêiner.
export function movieRates(duration:number, audio:boolean, limit?:number) {
  const total = limit ? Math.min(200_000_000, Math.floor(limit * 8 * .93 / duration)) : 0
  const audioRate = audio ? limit ? Math.max(24000, Math.min(128000, Math.floor(total * .16))) : 128000 : 0
  return { audioRate, bitRate: Math.max(8000, total - audioRate) }
}

export function usesTargetRate(width:number, height:number, bitRate:number, limit?:number) {
  return !!limit && bitRate < width * height * 30
}

export function estimateSize(width:number,height:number,duration:number,fps:number,audio:boolean,prefs:ExportPrefs,
  source?:EditorSource, copy=false) {
  if (!duration || !width || !height) return 0
  const pixels = width*height
  const factor = prefs.quality/100
  if (prefs.format==='gif' || prefs.format==='webp') {
    return pixels * Math.max(1,fps*duration) * (prefs.format==='gif'?.48:.18*factor)
  }
  const fitted = fitDimensions({width,height}, prefs)
  const {audioRate, bitRate} = movieRates(duration, audio, prefs.limit)
  if (usesTargetRate(fitted.width, fitted.height, bitRate, prefs.limit)) {
    // Com -b:v o alvo substitui a taxa da origem. Um teto inviável não tem estimativa útil.
    const target = (audioRate + bitRate) * duration / 8
    return target > prefs.limit! ? 0 : target
  }

  // Em qualidade constante só é possível aproximar a complexidade pelo original.
  const area = fitted.width * fitted.height
  const vp9 = prefs.format === 'webm'
  let videoRate = area * Math.max(1,fps) * (vp9 ? .075 : .1)
  if (source?.duration && !source.frames) {
    const average = source.size * 8 / source.duration
    const originalAudio = source.audio ? source.audioBitRate ?? Math.min(128000, average * .2) : 0
    const originalVideo = source.videoBitRate ?? Math.max(8000, average - originalAudio)
    if (copy && !prefs.limit && source.format === prefs.format) {
      return (audio ? average : originalVideo) * duration / 8
    }
    const samples = area * fps / (source.width * source.height * source.fps)
    const conversion = source.format === prefs.format ? 1 : vp9 ? .75 : 1 / .75
    videoRate = originalVideo * Math.pow(samples, .75) * conversion
  }
  const quality = 2 ** ((prefs.quality - 90) * (vp9 ? .42 : .29) / 6)
  const estimate = (audioRate + videoRate * quality) * duration / 8
  return prefs.limit ? Math.min(estimate, prefs.limit) : estimate
}

export function approximateSize(bytes:number) {
  const unit = bytes >= 1024**3 ? 3 : bytes >= 1024**2 ? 2 : bytes >= 1024 ? 1 : 0
  const value = (bytes / 1024**unit).toLocaleString('pt-BR', {maximumSignificantDigits:2})
  return '≈ ' + value + ' ' + ['B','KiB','MiB','GiB'][unit]
}

export type ExportProfile = 'quality' | 'board' | 'custom' | 'advanced'

export function requestedLimit(profile:ExportProfile, value:string, unit:'KiB'|'MiB', board?:FormOptions) {
  if (profile==='board') return board?.maxBytes
  if (profile==='quality' || !value) return
  const bytes = Math.floor(Number(value)*(unit==='MiB'?1024**2:1024))
  return Number.isSafeInteger(bytes) && bytes>0 ? bytes : undefined
}

export function reduction(original:number, final:number) {
  if (!original || !final) return ''
  const percent = (final/original-1)*100
  return (percent>0?'+':'')+percent.toLocaleString('pt-BR',{maximumFractionDigits:1})+'%'
}

// Uma estimativa nunca é prova de compatibilidade. Só conferir o resultado já produzido.
export function boardIssue(info:OutputInfo, board?:FormOptions) {
  if (!board) return
  if (board.files===0) return 'A board não permite anexos.'
  if (board.formats.length && !board.formats.includes(info.format)) return 'Formato não aceito pela board.'
  if (board.maxWidth && info.width>board.maxWidth || board.maxHeight && info.height>board.maxHeight)
    return 'Dimensões acima do limite da board.'
  if (board.maxBytes && info.size>board.maxBytes) return 'Tamanho acima do limite da board.'
}
