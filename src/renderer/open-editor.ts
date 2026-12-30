import type { EditorEntry } from '../shared/editor'
export const editEvent = 'sapo:edit'
export function editMedia(entry:EditorEntry = {}) {
  window.dispatchEvent(new CustomEvent(editEvent,{detail:entry}))
}
export const editable = (mime:string) => /^(image\/(jpeg|png|gif|webp|avif|bmp)|video\/(mp4|webm))$/.test(mime)
