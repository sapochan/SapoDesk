import type { Ref } from 'react'
import type { EditorSource, ExportPrefs, Movie, OutputInfo, Progress } from '../shared/editor'
export type EditorHandle = {
  undo():void; redo():void; reset():void
  appendFrames?(urls:string[]):void
  insertImages?(files:File[]):void
  insertImage?(file:File):void
  insertText?(text:string):void
  movie?():Movie
  render?(prefs:ExportPrefs, progress:Progress, signal:AbortSignal):Promise<Blob>
}
export type EditorState = Pick<OutputInfo,'width'|'height'|'duration'|'fps'> & {
  undo:boolean;redo:boolean;dirty:boolean; estimate?:number; muted?:boolean; copy?:boolean
}
export type EditorProps = { ref:Ref<EditorHandle>; source:EditorSource; prefs:ExportPrefs;
  onChange:(state:EditorState)=>void; error:(message:string)=>void; busy:boolean; active:boolean
  compare:boolean; addFrames:(files?:File[])=>void
  canDraft:boolean; canLibrary:boolean
  extract:(time:number,action?:'disk'|'clipboard'|'library'|'draft'|'editor')=>void; thumbnail:(time:number)=>Promise<string>; animation:()=>Promise<ArrayBuffer>
}
