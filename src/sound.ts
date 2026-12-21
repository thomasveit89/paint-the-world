// All sounds are synthesised, so there are no audio files to download.
const KEY = 'paint-the-world-muted'
let muted = false
try { muted = localStorage.getItem(KEY) === '1' } catch { /* private mode */ }
export const isMuted = () => muted
export function setMuted(on: boolean) {
  muted = on
  try { localStorage.setItem(KEY, on ? '1' : '0') } catch { /* private mode */ }
}

/** Everything runs through a warm low-pass and a faint echo, which rounds off any edge. */
function room(ctx: BaseAudioContext) {
  const input = ctx.createGain(), warm = ctx.createBiquadFilter()
  const delay = ctx.createDelay(1), back = ctx.createGain(), wet = ctx.createGain()
  warm.type = 'lowpass'; warm.frequency.value = 900; warm.Q.value = .3
  delay.delayTime.value = .19; back.gain.value = .3; wet.gain.value = .28
  input.connect(warm).connect(ctx.destination)
  warm.connect(delay).connect(wet).connect(ctx.destination)
  delay.connect(back).connect(delay)
  return input
}
const rooms = new WeakMap<BaseAudioContext, GainNode>()

/** A mellow, kalimba-like note: slow start, long fade, a hint of octave above. */
function note(ctx: BaseAudioContext, at: number, hz: number, len: number, vol: number, attack = .018) {
  let out = rooms.get(ctx)
  if (!out) rooms.set(ctx, out = room(ctx))
  const t = ctx.currentTime + at
  for (const [ratio, level, last] of [[1, 1, len], [2, .14, len * .45]]) {
    const o = ctx.createOscillator(), g = ctx.createGain()
    o.frequency.value = hz * ratio
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(vol * level, t + attack)
    g.gain.setTargetAtTime(0, t + attack, last / 5)
    o.connect(g).connect(out)
    o.start(t); o.stop(t + attack + last * 1.4)
  }
}

export const sounds = {
  /** Two low, soft notes, the same every time. */
  right(ctx: BaseAudioContext) {
    note(ctx, 0, 196, .45, .07, .03)
    note(ctx, .11, 261.6, .6, .055, .03)
  },
  /** One low, quiet hum. */
  wrong(ctx: BaseAudioContext) {
    note(ctx, 0, 146.8, .5, .075, .05)
  },
  /** A slow, warm chord that opens up. */
  finished(ctx: BaseAudioContext) {
    ;[130.8, 196, 246.9, 329.6].forEach((hz, i) => note(ctx, i * .2, hz, 1.8, .05, .05))
  },
}

let live: AudioContext | undefined
/** Call from a tap: phones only allow sound that starts with one. */
export function sound(name: keyof typeof sounds) {
  if (muted) return
  try {
    live ??= new AudioContext()
    const ctx = live
    if (ctx.state === 'running') sounds[name](ctx)
    else void ctx.resume().then(() => sounds[name](ctx)).catch(() => {})
  } catch { /* no audio on this device: play on silently */ }
}
