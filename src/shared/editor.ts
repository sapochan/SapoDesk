import type { Result } from './domain'
import type { DraftFile } from './composer'
import type { Destination } from './internet'

export type MediaFormat = 'png' | 'jpg' | 'webp' | 'mp4' | 'webm' | 'gif'
export type MediaInfo = {
  width:number; height:number; duration:number; fps:number; audio:boolean
  videoBitRate?:number; audioBitRate?:number
  format:MediaFormat; frames?:number[] // GIF/WebP frame start times in seconds
  loop?:number // 0 forever, -1 once
}
export type EditorSource = MediaInfo & { id:string; name:string; size:number; url:string; images?:string[] }
export type Rect = { x:number; y:number; width:number; height:number }
export type Overlay = Rect & {
  kind:'text'|'blur'|'pixel'|'box'|'rect'|'ellipse'|'arrow'
  color:string; text?:string; size?:number; start:number; end:number
}
export type Movie = {
  order?:{index:number; ms:number}[] // Índice original ou imagem acrescentada nesta sessão.
  fit?:'contain'|'cover'|'stretch'
  start:number; end:number; remove:{start:number; end:number}[]
  crop:Rect; width:number; height:number // crop in source px, output size AFTER rotation
  rotate:0|90|180|270; flipX:boolean; flipY:boolean // flip after rotation
  speed:number; volume:number // 0 mute, 1 original
  fps:number // 0 preserves timing
  overlays:Overlay[] // SOURCE pixel coordinates, source times, before crop
  reverse:boolean; bounce:boolean; loop:number; colors:number; optimize:boolean; copy:boolean
}
export type ExportPrefs = { format:MediaFormat; quality:number; stripMetadata?:boolean; limit?:number; maxWidth?:number; maxHeight?:number } // quality 1..100, limit bytes
export type MovieRequest = ExportPrefs & { movie:Movie; frame?:number } // frame = source seconds to extract PNG
export type OutputInfo = {width:number;height:number;size:number;duration:number;fps:number;format:MediaFormat;note?:string}
export type Progress = (fraction:number, message:string)=>void

export type StillInput = { kind:'library'; path:string; token:string; version:string }
  | { kind:'drop'; name:string; bytes:ArrayBuffer }
export type EditorInput = StillInput | { kind:'makeGif'; inputs?:StillInput[]; fps:number } | { kind:'pick' } | { kind:'sequence'; fps:number }
  | { kind:'draft'; id:string } | { kind:'post'; url:string }
export type EditorEntry = Destination & { adjustment?: 'board' | 'convert'; gif?:boolean; input?:EditorInput; replace?:string }
export type EditorOutput = { image:ArrayBuffer; width:number; height:number } | MovieRequest
export type PublishTo = 'draft' | 'disk' | 'clipboard' | { folder:string; token?:string }
export interface EditorClient {
  hasEditorDrop():boolean
  editorOpenDrop(tab:string,gif:boolean):Promise<Result<EditorSource | undefined>>
  editorOpen(tab:string,input:EditorInput):Promise<Result<EditorSource | undefined>>
  editorFrameImage(id:string):Promise<Result<Uint8Array>>
  editorAddFrames(id:string,inputs?:StillInput[]):Promise<Result<string[]>>
  editorCopyImage(url:string):Promise<Result<void>>
  editorProgress(tab:string,handler:Progress):()=>void
  editorRequest(handler:(entry:EditorEntry)=>void):()=>void
  editorStep(id:string,time:number,direction:number):Promise<Result<number>>
  editorThumb(id:string,time:number):Promise<Result<string>>
  editorChooseSave(id:string,name:string):Promise<Result<boolean>>
  editorRender(id:string,request:EditorOutput):Promise<Result<OutputInfo>>
  editorPublish(id:string,to:PublishTo,name:string):Promise<Result<DraftFile | boolean>>
  editorCancel(tab:string):Promise<Result<void>>
  editorRelease(id:string,rejectedDraft?:string):Promise<Result<void>>
  editorClose(tab:string):Promise<Result<void>>
}
