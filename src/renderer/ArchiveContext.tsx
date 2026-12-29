import { createContext } from 'react'
import type { Post, Quote, Thread } from '../shared/domain'
import type { Target } from './state'

export interface ArchiveActions {
  savePost(target: Target, post: Post): void
  saveLocalPost?(postId: number): void
  saveThread(target: Target, fallback?: Thread): void
  find(quote: Quote): string | undefined
  read(key: string): Promise<Thread | undefined>
  open(key: string, postId?: number, background?: boolean): void
  offline?: boolean
  savedThread(target: Target): boolean
}
export const ArchiveContext = createContext<ArchiveActions | undefined>(undefined)
