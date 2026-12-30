import { useCallback, useEffect, useRef, useState } from 'react'
import { OVERBOARD } from '../shared/catalog'
import type { PersonalPost } from '../shared/composer'
import type { Result, Thread, ThreadSummary } from '../shared/domain'
import { availability, monitoring, receive, stopMonitoring, toggleBell, type Inbox } from '../shared/notifications'
import { catalogIntervals, reconcileOpen, threadIntervals, Updates, type Interest, type Snapshot } from '../shared/updates'
import { tabKey, useEventCallback, useLocal, type Target } from './state'

function usePreference(key: string, options: number[]) {
  const [value, setValue] = useLocal(key, options[1])
  const [previous, setPrevious] = useLocal(key + '-last', options[1])
  const seconds = value === 0 || options.includes(value) ? value : options[1]
  function change(next: number) {
    if (next) setPrevious(next)
    else if (seconds) setPrevious(seconds)
    setValue(next)
  }
  return { seconds, options, change, toggle: () => change(seconds ? 0 : previous) }
}

type Preference = ReturnType<typeof usePreference>

export function IntervalSetting({ label, preference }: { label: string; preference: Preference }) {
  return <label className="setting-row">{label}
    <select value={preference.seconds} onChange={event => preference.change(Number(event.target.value))}>
      <option value={0}>Desativada</option>
      {preference.options.map(seconds => <option value={seconds} key={seconds}>A cada {seconds} s</option>)}
    </select>
  </label>
}

export function AutoUpdate({ target, preference, updates, boards }: { target: Target; preference: Preference; updates: Updates; boards?: string[] }) {
  const [, setTick] = useState(0)
  useEffect(() => {
    if (!preference.seconds) return
    const timer = window.setInterval(() => setTick(tick => tick + 1), 1000)
    return () => window.clearInterval(timer)
  }, [preference.seconds])
  const label = (preference.seconds ? 'Desativar' : 'Ativar') + ' atualização automática de ' +
    (target.threadId === undefined ? 'catálogos' : 'fios')
  const deadline = boards ? boards.reduce<number | undefined>((earliest, board) => {
    const time = updates.deadline({ board })
    return time !== undefined && (earliest === undefined || time < earliest) ? time : earliest
  }, undefined) : updates.deadline(target)
  const remaining = deadline === undefined ? undefined : Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
  return <button className="auto-update" aria-pressed={!!preference.seconds} aria-label={label}
    title={label} onClick={preference.toggle}>
    {!preference.seconds ? 'Auto' : remaining === undefined ? '…' : remaining > 999 ? Math.ceil(remaining / 60) + 'm' : remaining + 's'}
  </button>
}

export function useUpdates(own: PersonalPost[], tabs: Target[], active: string, side: string,
  boardModes: Record<string, string>, preferred: string, paused: boolean, overboards: string[],
  archiveTargets: Target[], onArchive: (target: Target, result: Result<Snapshot>) => void) {
  const threadAuto = usePreference('interval', threadIntervals)
  const catalogAuto = usePreference('catalog-interval', catalogIntervals)
  const [legacy] = useLocal<string[]>('personal-replies', [])
  const [inbox, setInbox] = useLocal<Inbox>('inbox', { bells: [], seen: legacy, items: [] })
  const [known, setKnown] = useLocal<Record<string, number[]>>('known', {})
  const [newlySeen, setNewlySeen] = useLocal<Record<string, number[]>>('new-threads', {})
  const [snapshots, setSnapshots] = useState<Record<string, Snapshot>>({})
  const [busy, setBusy] = useState<Record<string, boolean>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [visible, setVisible] = useState(!document.hidden)
  const lastRead = useRef(new Map<string, number>())
  const changed = useRef<(target: Target, result?: Result<Snapshot>, automatic?: boolean) => void>(() => {})
  const [updates] = useState(() => new Updates(
    ({ board, threadId }) => threadId === undefined ? window.chan.catalog(board) : window.chan.thread(board, threadId),
    (target, result, automatic) => changed.current(target, result, automatic),
  ))

  const observePage = useCallback((thread: Thread) => {
    setInbox(state => receive(state, own, { board: thread.board, threadId: thread.id }, thread, Date.now(), true))
  }, [own, setInbox])

  changed.current = (target, result, automatic) => {
    const key = tabKey(target)
    const open = tabs.some(tab => tabKey(tab) === key) ||
      (target.threadId === undefined && (side === target.board || overboards.includes(target.board)))
    const monitorOnly = automatic && !(target.threadId === undefined ? catalogAuto.seconds : threadAuto.seconds)
    if (open && !monitorOnly) {
      setBusy(values => ({ ...values, [key]: !result }))
      if (result) setErrors(values => ({ ...values, [key]: result.ok ? '' : result.error }))
    }
    if (result && (!open || monitorOnly)) setBusy(values => values[key] ? { ...values, [key]: false } : values)
    if (!result) return
    if (target.threadId !== undefined && archiveTargets.some(item => tabKey(item) === key)) onArchive(target, result)
    if (!result.ok) {
      if (result.unavailable) setInbox(state => {
        const next = availability(state, target)
        return result.stopMonitoring ? stopMonitoring(next, target) : next
      })
      return
    }
    const data = result.value
    setInbox(state => receive(state, own, target, data, Date.now()))
    if (!open || monitorOnly) return
    lastRead.current.set(key, Date.now())
    setSnapshots(values => {
      const next = reconcileOpen(values[key], data)
      return next === values[key] ? values : { ...values, [key]: next }
    })
    if (Array.isArray(data)) {
      const ids = data.map(thread => thread.id)
      const previous = known[key]
      if (previous?.length === ids.length && previous.every((id, i) => id === ids[i])) return
      if (previous) {
        const prior = new Set(previous)
        setNewlySeen(values => {
          const unread = new Set(values[key])
          const next = ids.filter(id => unread.has(id) || !prior.has(id))
          return { ...values, [key]: next }
        })
      }
      setKnown(values => ({ ...values, [key]: ids }))
    }
  }

  useEffect(() => {
    const visibility = () => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', visibility)
    return () => { document.removeEventListener('visibilitychange', visibility); updates.configure([], true) }
  }, [updates])

  useEffect(() => {
    const interests: Interest[] = []
    for (const board of overboards) {
      interests.push({ target: { board }, seconds: catalogAuto.seconds, background: !visible || active !== tabKey({ board: OVERBOARD }) })
    }
    for (const target of archiveTargets) interests.push({ target, seconds: threadAuto.seconds, background: true })
    for (const target of tabs) {
      if (target.board.startsWith('@')) continue
      const catalog = target.threadId === undefined
      if (catalog && (boardModes[target.board] ?? preferred) === 'board') continue
      interests.push({ target, seconds: catalog ? catalogAuto.seconds : threadAuto.seconds,
        background: !visible || tabKey(target) !== active })
    }
    if (side) interests.push({ target: { board: side }, seconds: catalogAuto.seconds, background: !visible })
    const scheduled = new Set(interests.filter(item => item.seconds).map(item => tabKey(item.target)))
    for (const target of monitoring(own, inbox.bells, inbox.stopped)) {
      if (!scheduled.has(tabKey(target))) interests.push({ target, seconds: 60, background: true })
    }
    const stopped = new Set(inbox.stopped)
    updates.configure(interests.filter(item => !stopped.has(tabKey(item.target))), paused)
  }, [updates, tabs, active, side, overboards, archiveTargets, boardModes, preferred, visible, paused, own, inbox.bells, inbox.stopped, catalogAuto.seconds, threadAuto.seconds])

  const refresh = useEventCallback((target: Target, force = true) => {
    if (target.board === OVERBOARD) {
      if (force) updates.loadCatalogs(overboards)
      return
    }
    const key = tabKey(target)
    if (!force && target.threadId === undefined && overboards.includes(target.board) && lastRead.current.has(key)) return
    if (!force && Date.now() - (lastRead.current.get(key) ?? 0) < 15000) return
    void updates.read(target)
  })

  const previousBoards = useRef<string[]>([])
  useEffect(() => {
    const previous = previousBoards.current
    if (previous.length === overboards.length && previous.every((board, i) => board === overboards[i])) return
    updates.loadCatalogs(overboards.filter(board => {
      const time = lastRead.current.get(tabKey({ board }))
      const elsewhere = side === board || tabs.some(tab => tab.board === board && tab.threadId === undefined)
      return !time || (!elsewhere && !previous.includes(board) && Date.now() - time > 15000)
    }))
    const removed = previousBoards.current.filter(board => !overboards.includes(board))
    previousBoards.current = overboards
    if (removed.length) forget(new Set(removed.filter(board =>
      !tabs.some(tab => tab.board === board && tab.threadId === undefined)).map(board => tabKey({ board }))))
  }, [updates, overboards])

  useEffect(() => { if (side) refresh({ board: side }, false) }, [refresh, side])

  function bell(target: Target) {
    return {
      enabled: inbox.bells.some(item => tabKey(item.target) === tabKey(target)),
      toggle: () => setInbox(state => toggleBell(state, target, snapshots[tabKey(target)])),
    }
  }
  function forget(keys: Set<string>) {
    const retained = new Set([...overboards, side].map(board => tabKey({ board })))
    for (const key of keys) if (!retained.has(key)) lastRead.current.delete(key)
    setSnapshots(values => {
      const next = { ...values }
      for (const key of keys) {
        if (retained.has(key)) continue
        delete next[key]
      }
      return next
    })
  }
  function catalog(board: string) {
    return snapshots[tabKey({ board })] as ThreadSummary[] | undefined
  }
  function rememberThread(thread: Thread) {
    const key = tabKey({ board: thread.board, threadId: thread.id })
    lastRead.current.set(key, Date.now())
    setErrors(values => values[key] ? { ...values, [key]: '' } : values)
    setSnapshots(values => ({ ...values, [key]: reconcileOpen(values[key], thread) }))
  }
  return { updates, snapshots, busy, errors, refresh, forget, rememberThread, catalog, threadAuto, catalogAuto, observePage,
    newlySeen, setNewlySeen, inbox, setInbox, bell }
}
