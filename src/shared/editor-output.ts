import type { DraftFile, FormOptions } from './composer'
import type { ExportPrefs, Movie, OutputInfo } from './editor'
import { formatBytes } from './files'
import { attachmentLimit } from './internet'

export function fitDimensions(movie:Movie,prefs:ExportPrefs) {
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

export function estimateSize(width:number,height:number,duration:number,fps:number,audio:boolean,prefs:ExportPrefs) {
  const pixels = width*height
  const factor = prefs.quality/100
  if (prefs.format==='gif' || prefs.format==='webp') {
    return pixels * Math.max(1,fps*duration) * (prefs.format==='gif'?.48:.18*factor)
  }
  const audioRate = audio ? 96000 : 0
  const videoRate = pixels*Math.max(1,fps)*(.04 + factor*.14)
  return (audioRate+videoRate)*duration/8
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
