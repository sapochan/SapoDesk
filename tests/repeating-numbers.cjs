const assert = require('node:assert/strict')

// Executada na página. Ler a interpolação do Chromium, não apenas os keyframes.
function sampleNumbers() {
  const panel = document.querySelector('.panel:not([hidden])')
  const style = getComputedStyle(panel)
  const backgrounds = {
    op: getComputedStyle(panel.querySelector('.original-post')).backgroundColor,
    reply: getComputedStyle(panel.querySelector('.post:not(.original-post)')).backgroundColor,
    highlight: style.getPropertyValue('--selected'),
    hover: style.getPropertyValue('--hover'),
  }
  const samples = [5188, 8200].map(id => {
    const button = panel.querySelector('#post-' + id + ' .post-number')
    const motion = button.getAnimations().find(item => item.animationName === 'chan-number-rainbow')
    const data = { id, enabled: button.classList.contains('repeating-number'), colors: [] }
    if (!motion) return { ...data, colors: [getComputedStyle(button).color] }
    const time = motion.currentTime
    const playing = motion.playState === 'running'
    const duration = motion.effect.getTiming().duration
    try {
      motion.pause()
      for (let i = 0; i <= 400; i++) {
        motion.currentTime = duration * i / 400
        data.colors.push(getComputedStyle(button).color)
      }
    } finally {
      motion.currentTime = time
      if (playing) motion.play()
    }
    return { ...data, duration }
  })
  const locked = panel.querySelector('.post-number.repeating-number:disabled')
  return { backgrounds, samples, opacity: locked && getComputedStyle(locked).opacity }
}

function luminance(color) {
  const channels = color.trim().startsWith('#')
    ? color.match(/[0-9a-f]{2}/gi).map(hex => parseInt(hex, 16))
    : color.match(/\d+/g).map(Number)
  assert.equal(channels.length, 3, color)
  const [r, g, b] = channels.map(value => value / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
  return .2126 * r + .7152 * g + .0722 * b
}

module.exports = async function checkRepeating(wc) {
  const js = code => wc.executeJavaScript(code)
  const attached = wc.debugger.isAttached()
  if (!attached) wc.debugger.attach()
  const emulate = value => wc.debugger.sendCommand('Emulation.setEmulatedMedia', {
    features: value ? [{ name: 'prefers-reduced-motion', value }] : [],
  })
  const settings = async enabled => {
    await js('document.querySelector(\'[aria-label="Configurações"]\').click()')
    try {
      await js(`(() => {
        const input = [...document.querySelectorAll('.setting-row')]
          .find(el => el.textContent.includes('Animar números finais repetidos')).querySelector('input')
        if (input.checked !== ${enabled}) input.click()
      })()`)
    } finally {
      await js("document.querySelector('.rail-logo').click()")
    }
  }
  async function check(mode) {
    const { backgrounds, samples, opacity } = await js('(' + sampleNumbers + ')()')
    const minima = {}
    for (const { id, enabled, duration, colors } of samples) {
      assert.equal(enabled, mode !== 'off')
      if (mode === 'animated') {
        assert.equal(duration, 2000)
        assert.ok(new Set(colors).size > 100, 'Pouca variação em #' + id)
      } else assert.equal(colors.length, 1)
      const min = Math.min(...colors.map(luminance))
      for (const [label, bg] of Object.entries(backgrounds)) {
        const ratio = (min + .05) / (luminance(bg) + .05)
        assert.ok(ratio >= 4.5, '#' + id + ' em ' + label + ' (' + mode + ') ' + ratio)
        minima[label] = Math.min(minima[label] ?? Infinity, ratio)
      }
    }
    if (opacity) assert.equal(opacity, '1', 'Opacidade em fio trancado')
    return minima
  }
  try {
    await emulate('no-preference')
    const animated = await check('animated')
    try {
      await settings(false)
      await check('off')
    } finally {
      await settings(true)
    }
    await emulate('reduce')
    const reduced = await check('reduced')
    return { animated, reduced }
  } finally {
    try { await emulate() } finally { if (!attached) wc.debugger.detach() }
  }
}
