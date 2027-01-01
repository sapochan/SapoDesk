import type { SessionAccessState, SessionEvent } from '../shared/domain'
import type { MediaProbeResult } from './media-origin'

export interface VerificationWindowHandle {
  isOpen(): boolean
  focus(): void
  close(): void
}

export interface VerificationWindowCallbacks {
  onFinishLoad: (stillChallenge: boolean) => void
  onClosed: () => void
}

export interface SessionAccessDeps {
  probeMedia: (url: URL, signal: AbortSignal) => Promise<MediaProbeResult>
  probePage?: (address: string) => Promise<boolean>
  findProbeMedia?: (board?: string) => Promise<URL | undefined>
  openVerificationWindow: (callbacks: VerificationWindowCallbacks, page?: string) => Promise<VerificationWindowHandle>
  onRestored: () => void
  onEvent: (event: SessionEvent) => void
  probeDebounceMs?: number
  minProbeIntervalMs?: number
  probeTimeoutMs?: number
}

function boardFromMediaUrl(url: URL): string | undefined {
  const match = /^\/([^/]+)\/(?:src|thumb)\//.exec(url.pathname)
  return match ? decodeURIComponent(match[1]) : undefined
}

export function createSessionAccess(deps: SessionAccessDeps) {
  const debounceMs = deps.probeDebounceMs ?? 300
  const minIntervalMs = deps.minProbeIntervalMs ?? 900
  const timeoutMs = deps.probeTimeoutMs ?? 15000
  let state: SessionAccessState = 'ok'
  let revision = 0
  let message: string | undefined
  let lastBoard: string | undefined
  let challengePage: string | undefined
  let blockedPage: string | undefined
  let dismissed = false
  let activitySinceOpen = false
  let closingAfterRestore = false
  let windowHandle: VerificationWindowHandle | null = null
  let openingWindow: Promise<void> | null = null
  let probeTimer: ReturnType<typeof setTimeout> | undefined
  let probing: Promise<boolean> | null = null
  let probeAgain = false
  let lastProbeAt = 0
  let lastEmittedKey = ''
  const blockedUrls = new Map<string, URL>()
  const awaitingRestore = new Set<(restored: boolean) => void>()

  function resumeWaiting(restored: boolean) {
    for (const resolve of awaitingRestore) resolve(restored)
    awaitingRestore.clear()
  }

  function current(): SessionEvent {
    return {
      state,
      windowOpen: Boolean(windowHandle?.isOpen() || openingWindow),
      revision,
      ...(message ? { message } : {}),
    }
  }

  function emit(force = false) {
    const event = current()
    const key = `${event.state}:${event.windowOpen}:${event.revision}:${event.message ?? ''}`
    if (!force && key === lastEmittedKey) return
    lastEmittedKey = key
    deps.onEvent(event)
  }

  function recordBlockedUrl(url: URL) {
    if (blockedUrls.has(url.pathname)) blockedUrls.delete(url.pathname)
    else if (blockedUrls.size >= 32) {
      const oldest = blockedUrls.keys().next()
      if (!oldest.done) blockedUrls.delete(oldest.value)
    }
    blockedUrls.set(url.pathname, url)
  }

  function markDismissed() {
    if (state !== 'verifying' && state !== 'verification-required') return
    dismissed = true
    state = 'verification-required'
    message = 'O site solicita verificação na janela oficial.'
    resumeWaiting(false)
    emit()
  }

  function scheduleProbe(delay = debounceMs) {
    if (state !== 'verifying' && state !== 'verification-required') return
    clearTimeout(probeTimer)
    const elapsed = Date.now() - lastProbeAt
    const wait = elapsed < minIntervalMs ? Math.max(delay, minIntervalMs - elapsed) : delay
    probeTimer = setTimeout(() => {
      probeTimer = undefined
      if (probing) probeAgain = true
      else void verifyNow(false)
    }, wait)
  }

  async function presentWindow(manual: boolean): Promise<void> {
    if (windowHandle?.isOpen()) {
      windowHandle.focus()
      state = 'verifying'
      message = 'Conclua a verificação na janela oficial para retomar o acesso.'
      emit()
      return
    }
    if (openingWindow) return openingWindow
    state = 'verifying'
    activitySinceOpen = false
    closingAfterRestore = false
    message = 'Conclua a verificação na janela oficial para retomar o acesso.'
    emit()
    const attempt = (async () => {
      try {
        const handle = await deps.openVerificationWindow({
          onFinishLoad(stillChallenge) {
            if (!stillChallenge) {
              activitySinceOpen = true
              scheduleProbe(Math.min(150, debounceMs))
            }
          },
          onClosed() {
            windowHandle = null
            if (closingAfterRestore) {
              closingAfterRestore = false
              emit()
              return
            }
            if (state !== 'verifying' && state !== 'verification-required') return
            if (activitySinceOpen) {
              void verifyNow(false).then(restored => {
                if (!restored) markDismissed()
              })
            } else {
              markDismissed()
            }
          },
        }, challengePage)
        if (handle.isOpen()) {
          if (current().state === 'restored') {
            closingAfterRestore = true
            handle.close()
          } else windowHandle = handle
        }
        if (activitySinceOpen && state === 'verifying') scheduleProbe()
      } catch (error) {
        windowHandle = null
        state = 'verification-required'
        dismissed = true
        message = error instanceof Error ? error.message : 'Não foi possível abrir a verificação oficial.'
        resumeWaiting(false)
        if (manual) throw error
      } finally {
        openingWindow = null
        emit()
      }
    })()
    openingWindow = attempt
    return attempt
  }

  function orderedCandidates(): URL[] {
    const thumbs: URL[] = []
    const others: URL[] = []
    for (const candidate of blockedUrls.values()) {
      if (candidate.pathname.includes('/thumb/')) thumbs.push(candidate)
      else others.push(candidate)
    }
    return [...thumbs, ...others]
  }

  async function verifyNow(manual: boolean): Promise<boolean> {
    if (probing) return probing
    clearTimeout(probeTimer)
    probeTimer = undefined
    const task = (async () => {
      lastProbeAt = Date.now()
      if (blockedPage && deps.probePage && !(await deps.probePage(blockedPage).catch(() => false))) return false
      let candidates = orderedCandidates()
      let usedFallbackCandidate = false
      if (!candidates.length && deps.findProbeMedia) {
        const fallback = await deps.findProbeMedia(lastBoard).catch(() => undefined)
        if (fallback) {
          candidates = [fallback]
          usedFallbackCandidate = true
        }
      }
      if (!candidates.length) return false

      let sawMissingOnly = true
      for (const candidate of candidates.slice(0, 3)) {
        const outcome = await deps.probeMedia(candidate, AbortSignal.timeout(timeoutMs))
        if (outcome === 'ok') {
          completeRestore()
          return true
        }
        if (outcome === 'verification') return false
        if (outcome === 'missing') {
          blockedUrls.delete(candidate.pathname)
          continue
        }
        sawMissingOnly = false
      }

      if (sawMissingOnly && !usedFallbackCandidate && deps.findProbeMedia) {
        const fallback = await deps.findProbeMedia(lastBoard).catch(() => undefined)
        if (fallback) {
          const outcome = await deps.probeMedia(fallback, AbortSignal.timeout(timeoutMs))
          if (outcome === 'ok') {
            completeRestore()
            return true
          }
        }
      }

      if (manual && (state === 'verifying' || state === 'verification-required')) {
        message = 'A verificação oficial ainda está pendente. Conclua o desafio na janela do site.'
        emit(true)
      }
      return false
    })()
    probing = task
    try {
      return await task
    } finally {
      probing = null
      if (probeAgain) {
        probeAgain = false
        scheduleProbe()
      }
    }
  }

  function completeRestore() {
    clearTimeout(probeTimer)
    probeTimer = undefined
    blockedUrls.clear()
    challengePage = undefined
    blockedPage = undefined
    dismissed = false
    activitySinceOpen = false
    state = 'restored'
    revision++
    message = 'Verificação concluída. Mídias liberadas.'
    deps.onRestored()
    resumeWaiting(true)
    if (windowHandle?.isOpen()) {
      closingAfterRestore = true
      const handle = windowHandle
      windowHandle = null
      handle.close()
    }
    emit(true)
  }

  return {
    current,
    isRestricted() {
      return state === 'verifying' || state === 'verification-required'
    },
    reportRestricted(info?: { url?: URL; board?: string; page?: string; blockedPage?: string }) {
      if (info?.board) lastBoard = info.board
      if (info?.page) challengePage = info.page
      if (info?.blockedPage) blockedPage ??= info.blockedPage
      if (info?.url) {
        recordBlockedUrl(info.url)
        const mediaBoard = boardFromMediaUrl(info.url)
        if (mediaBoard && !lastBoard) lastBoard = mediaBoard
      }
      if (state === 'ok' || state === 'restored') {
        state = 'verification-required'
        dismissed = false
        message = 'O site solicita verificação na janela oficial.'
      }
      if (!dismissed && !windowHandle?.isOpen() && !openingWindow) {
        void presentWindow(false)
      } else {
        emit()
      }
    },
    waitForRestore(): Promise<boolean> {
      if (state === 'ok' || state === 'restored') return Promise.resolve(true)
      if (dismissed) return Promise.resolve(false)
      return new Promise(resolve => awaitingRestore.add(resolve))
    },
    async openManual() {
      dismissed = false
      await presentWindow(true)
    },
    async retryNow(): Promise<boolean> {
      if (state === 'restored') return true
      if (state === 'ok') {
        deps.onRestored()
        revision++
        state = 'restored'
        message = undefined
        emit(true)
        return true
      }
      return verifyNow(true)
    },
    onCookieChanged(removed: boolean) {
      if (removed) return
      if (state !== 'verifying' && state !== 'verification-required') return
      // A página inicial pode alterar o acesso antes mesmo do did-finish-load.
      activitySinceOpen = true
      if (!openingWindow) scheduleProbe()
    },
    onOfficialPageLoaded(stillChallenge: boolean) {
      if (state !== 'verifying' && state !== 'verification-required') return
      if (stillChallenge || openingWindow) return
      activitySinceOpen = true
      scheduleProbe(Math.min(150, debounceMs))
    },
  }
}
