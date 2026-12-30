import { existsSync } from 'node:fs'
import type { MediaInfo, Movie, MovieRequest, Overlay, Rect } from '../shared/editor'

function check(valid: boolean) {
  if (!valid) throw Error('Confira dimensões, trechos e valores das ferramentas do editor.')
}

export function range(value: number, min: number, max: number) {
  check(Number.isFinite(value) && value >= min && value <= max)
  return value
}

export function validate(source: MediaInfo, { movie: m, quality, limit, format, frame, stripMetadata, maxWidth, maxHeight }: MovieRequest) {
  range(quality, 1, 100)
  if (stripMetadata !== undefined) check(typeof stripMetadata === 'boolean')
  if (maxWidth !== undefined) range(maxWidth, m.width, Number.MAX_SAFE_INTEGER)
  if (maxHeight !== undefined) range(maxHeight, m.height, Number.MAX_SAFE_INTEGER)
  if (limit !== undefined) range(limit, 1, Number.MAX_SAFE_INTEGER)
  if (frame !== undefined) range(frame, 0, source.duration)
  check(frame !== undefined ? format === 'png' : ['mp4', 'webm', 'gif', 'webp'].includes(format))
  range(m.speed, .25, 4)
  range(m.fps, 0, 120)
  check(m.fps === 0 || m.fps >= 1)
  range(m.volume, 0, 1)
  range(m.loop, -1, 65535)
  range(m.colors, 4, 256)
  range(m.width, 2, 8192)
  range(m.height, 2, 8192)
  check(m.width * m.height <= 32_000_000 && [m.width, m.height, m.colors, m.loop].every(Number.isInteger))
  check([0, 90, 180, 270].includes(m.rotate))
  check([m.flipX, m.flipY, m.copy, m.optimize, m.reverse, m.bounce].every(v => typeof v === 'boolean'))
  check(Array.isArray(m.overlays) && m.overlays.length <= 24 && Array.isArray(m.remove) && m.remove.length <= 128)
  function rect({x,y,width,height}: Rect) {
    check([x, y, width, height].every(Number.isInteger) && x >= 0 && y >= 0 && width > 0 && height > 0
      && x + width <= source.width && y + height <= source.height)
  }
  function times({start,end}: {start:number; end:number}) {
    range(start, 0, source.duration)
    range(end, start, source.duration + .000001)
    check(end > start)
  }
  rect(m.crop)
  times(m)
  m.remove.forEach(times)
  for (const overlay of m.overlays) {
    rect(overlay)
    times(overlay)
    check(['box', 'rect', 'ellipse', 'arrow', 'text', 'pixel', 'blur'].includes(overlay.kind))
    check(typeof overlay.color === 'string' && /^#[a-fA-F0-9]{6}$/.test(overlay.color))
    if (overlay.kind === 'text') {
      range(overlay.size!, 4, 512)
      check(typeof overlay.text === 'string' && overlay.text.length <= 2048 && !overlay.text.includes('\0'))
    }
  }
  check(!!source.frames || !(m.bounce || m.reverse))
}

const decimal = (n: number) => Number(n.toFixed(6))

export function timeline(source: MediaInfo, m: Movie) {
  const cuts: Movie['remove'] = []
  for (const c of m.remove.slice().sort((a,b) => a.start - b.start)) {
    const start = Math.max(c.start, m.start), end = Math.min(c.end, m.end)
    if (end <= start) continue
    const prev = cuts.at(-1)
    if (prev && prev.end >= start) prev.end = Math.max(end, prev.end)
    else cuts.push({ start, end })
  }
  const remaining = (a: number, b: number) => cuts.reduce((total, c) =>
    total - Math.max(0, Math.min(c.end, b) - Math.max(a, c.start)), b - a)
  const duration = remaining(m.start, m.end) * (m.bounce ? 2 : 1) / m.speed
  if (duration < .0001) throw Error('Selecione um trecho que contenha pelo menos um quadro.')
  const start = source.frames ? 0 : m.start
  const keeps = cuts.map(c => `(lt(t,${decimal(c.start - start)})+gte(t,${decimal(c.end - start)}))`).join('*')
  const select = keeps ? `select='${keeps}',` : ''
  const shift = cuts.map(c => `-gte(PTS*TB,${decimal(c.end - start)})*${decimal(c.end - c.start)}/TB`).join('')
  let before = select
  let after = `settb=AVTB,setpts='(PTS${shift})/${m.speed}',setpts=PTS-STARTPTS`
  let lastDelay = 1 / source.fps / m.speed, shortest = lastDelay
  const frames = source.frames
  if (frames) {
    // Treat each frame as a displayed interval. A cut can split a long hold.
    const lengths: number[] = []
    const runs: {first:number;last:number}[] = []
    frames.forEach((t, i) => {
      const length = remaining(Math.max(t, m.start), Math.min(frames[i + 1] ?? source.duration, m.end))
      if (length <= .000001) return
      lengths.push(length / m.speed)
      const run = runs.at(-1)
      if (run && run.last === i - 1) run.last++
      else runs.push({ first:i, last:i })
    })
    if (!runs.length) throw Error('Nenhum quadro no trecho selecionado.')
    before = "select='" + runs.map(r => `between(n,${r.first},${r.last})`).join('+') + "',"
    if ((m.reverse || m.bounce) && lengths.length * m.width * m.height * 4 > 320 * 1024 ** 2) {
      throw Error('Para inverter, reduza a resolução ou o trecho da animação.')
    }
    if (m.reverse) lengths.reverse()
    if (m.bounce) lengths.push(...lengths.slice().reverse())
    lastDelay = lengths.at(-1)!
    shortest = Math.min(...lengths)
    after = (m.reverse ? 'reverse,' : '') +
      (m.bounce ? 'split[f][r];[r]reverse,setpts=PTS-STARTPTS[rr];[f]setpts=PTS-STARTPTS[ff];[ff][rr]concat=n=2:v=1:a=0,' : '')
      + "settb=AVTB,setpts='" + animationTimes(lengths) + "'"
  }
  return { start, duration, before, after, lastDelay, shortest, select }
}

// setpts evaluates once per frame. Collapse constant delays, then binary search
// changes so variable-delay reverse / ping-pong don't require a linear scan.
export function animationTimes(delays: number[]) {
  const spans: {i:number;pts:number;step:number}[] = []
  let elapsed = 0
  delays.forEach((delay, i) => {
    const step = Math.round(delay * 1e6)
    if (step !== spans.at(-1)?.step) spans.push({ i, pts:Math.round(elapsed * 1e6), step })
    elapsed += delay
  })
  const expression = (lo: number, hi: number): string => {
    if (hi === lo + 1) {
      const { i, pts, step } = spans[lo]
      return `${pts}+(N-${i})*${step}`
    }
    const mid = (lo + hi) >> 1
    return `if(lt(N,${spans[mid].i}),${expression(lo, mid)},${expression(mid, hi)})`
  }
  return expression(0, spans.length)
}

// Fontconfig's family lookup in drawtext may return the regular weight.
const bold = [
  '/usr/share/fonts/TTF/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/liberation/LiberationSans-Bold.ttf',
  '/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf',
].find(existsSync)
const font = bold ? 'fontfile=' + bold : 'font=Sans'

export function overlayFilters(o: Overlay, i: number, start: number) {
  const { x, y, width:w, height:h, color } = o
  const enable = `enable='gte(t,${decimal(o.start - start)})*lt(t,${decimal(o.end - start)})'`
  if (o.kind === 'text') return `drawtext=textfile=t${i}.txt:expansion=none:x=${x}:y=${y}:${font}:fontsize=${o.size}:fontcolor=${color}:bordercolor=black:borderw=2:${enable}`
  if (o.kind === 'box' || o.kind === 'rect') return `drawbox=x=${x}:y=${y}:w=${w}:h=${h}:color=${color}:t=${o.kind === 'box' ? 'fill' : 3}:replace=1:${enable}`
  const apply = `[base${i}][layer${i}]overlay=x=${x}:y=${y}:format=rgb:${enable}`
  if (o.kind === 'blur' || o.kind === 'pixel') {
    const effect = o.kind === 'blur' ? 'gblur=sigma=8' : 'pixelize=w=16:h=16'
    return `split[base${i}][area${i}];[area${i}]crop=${w}:${h}:${x}:${y}:exact=1,${effect}[layer${i}];${apply}`
  }
  // Only generate a single transparent stencil, reused by the overlay filter.
  const d = Math.hypot(w,h)
  const side = `abs(X*H-Y*W)/${d}`, back = `((W-X)*W+(H-Y)*H)/${d}`
  const mask = o.kind === 'ellipse'
    ? 'lte(abs(hypot(2*X/W-1,2*Y/H-1)-1),3/min(W,H))'
    : `lte(${side},1.5)+lt(${back},${Math.min(d/3,18)})*lte(abs(${side}-${back}*0.5),1.5)`
  const [r,g,b] = color.slice(1).match(/../g)!.map(c => parseInt(c,16))
  return `null[base${i}];nullsrc=s=${w}x${h},trim=end_frame=1,format=rgba,geq=r=${r}:g=${g}:b=${b}:a='if(${mask},255,0)'[layer${i}];${apply}`
}

// Per-frame palette generation streams without buffering an entire video while
// waiting for a global palette. Keep a transparent entry for GIF disposal.
export function palette(colors: number, optimize: boolean) {
  return `split[raw][stats];[stats]palettegen=stats_mode=single:max_colors=${colors}[pal];[raw][pal]paletteuse=new=1:dither=${optimize ? 'bayer:diff_mode=rectangle' : 'sierra2_4a'}`
}
