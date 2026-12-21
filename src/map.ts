import { countries, rest, loadFlag, type Country } from './data'
import { board, rush } from './quiz'

const C = { sea: '#d4e8ef', land: '#b3c6b7', rest: '#c6d9d6', sun: '#f5b43c' }
const map = document.querySelector<HTMLCanvasElement>('#map')!
const fx = document.querySelector<HTMLCanvasElement>('#fx')!
const view = map.getContext('2d')!, f = fx.getContext('2d')!
export const calm = matchMedia('(prefers-reduced-motion: reduce)')

const WORLD = { w: 1000, h: 470 }
// x, y: map point shown at screen point ax, ay. k: screen px per map unit.
type Cam = { x: number; y: number; k: number; ax: number; ay: number }
let cam: Cam = { x: 500, y: 200, k: 1, ax: 0, ay: 0 }
let W = 0, H = 0, D = 1
let dirty = true
let flight: { from: Cam; to: Cam; t0: number; ms: number; hump: number } | null = null
let target: Country | null = null
let reveals: Reveal[] = []
let bits: { x: number; y: number; vx: number; vy: number; r: number; color: string; t0: number }[] = []

const ready = new Map<string, HTMLCanvasElement>()
/** Rasterises a flag once, so redrawing the map never re-renders SVG. */
export async function prepare(code: string) {
  if (ready.has(code)) return
  const img = await loadFlag(code)
  if (!img || ready.has(code)) return
  const c = document.createElement('canvas')
  c.width = 400; c.height = 300
  const x = c.getContext('2d')!
  x.fillStyle = '#fff'; x.fillRect(0, 0, 400, 300)
  x.globalAlpha = .92 // a touch of paper shows through, like pigment
  x.drawImage(img, 0, 0, 400, 300)
  ready.set(code, c)
  dirty = true
}

const tiny = (c: Country) => { const [a, b, x, y] = c.shapes[0].b; return c.area < 1500 || Math.max(x - a, y - b) < 1.6 }
const spot = (c: Country) => {
  const { b, c: mid } = c.shapes[0]
  return tiny(c) ? mid : [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]
}
const gap = () => Math.min(2, .35 + cam.k / 7)
const drying = (c: Country) => reveals.some(r => r.c === c)
const badge = () => Math.max(2.5, Math.min(13, cam.k * 2.1))
const sx = (x: number) => (x - cam.x) * cam.k + cam.ax
const sy = (y: number) => (y - cam.y) * cam.k + cam.ay

// Shape paths are stored in 1/100 map units.
const world = (ctx: CanvasRenderingContext2D) =>
  ctx.setTransform(D * cam.k / 100, 0, 0, D * cam.k / 100, D * sx(0), D * sy(0))
const screen = (ctx: CanvasRenderingContext2D) => ctx.setTransform(D, 0, 0, D, 0, 0)
const px = (n: number) => n * 100 / cam.k
const visible = (b: number[]) => sx(b[2]) > 0 && sx(b[0]) < W && sy(b[3]) > 0 && sy(b[1]) < H

function flagShapes(ctx: CanvasRenderingContext2D, c: Country) {
  const flag = ready.get(c.code)
  for (const s of c.shapes) {
    if (!visible(s.b)) continue
    if (!flag) { ctx.fillStyle = C.land; ctx.fill(s.path); continue }
    const w = s.b[2] - s.b[0], h = s.b[3] - s.b[1], cover = Math.max(w, h * 4 / 3)
    // Crop a little, then stretch: long countries (Russia, Chile) keep all their stripes.
    const fw = Math.min(cover, w * 1.15) * 1.02, fh = Math.min(cover * .75, h * 1.15) * 1.02
    ctx.save()
    ctx.clip(s.path)
    ctx.drawImage(flag, ((s.b[0] + s.b[2] - fw) / 2) * 100, ((s.b[1] + s.b[3] - fh) / 2) * 100, fw * 100, fh * 100)
    ctx.restore()
  }
}
function flagBadge(ctx: CanvasRenderingContext2D, c: Country, r: number) {
  const [x, y] = spot(c), flag = ready.get(c.code)
  ctx.beginPath(); ctx.arc(sx(x), sy(y), r, 0, 7)
  ctx.fillStyle = C.land; ctx.fill()
  if (flag) {
    ctx.save(); ctx.clip()
    ctx.drawImage(flag, sx(x) - r * 4 / 3, sy(y) - r, r * 8 / 3, r * 2)
    ctx.restore()
  }
  ctx.lineWidth = Math.min(2, r / 3); ctx.strokeStyle = C.sea; ctx.stroke()
}

function drawMap(g = view, has = (code: string) => board.has(code)) {
  screen(g); g.clearRect(0, 0, W, H)
  world(g)
  g.lineJoin = 'round'
  g.fillStyle = C.rest; g.fill(rest)
  // Borders are gaps of sea, not lines.
  g.strokeStyle = C.sea; g.lineWidth = px(gap())
  for (const c of countries) {
    if (!c.shapes.some(s => visible(s.b))) continue
    if (has(c.code) && !drying(c)) flagShapes(g, c)
    else { g.fillStyle = C.land; for (const s of c.shapes) g.fill(s.path) }
    for (const s of c.shapes) g.stroke(s.path)
  }
  screen(g)
  const r = badge()
  for (const c of countries) if (tiny(c)) {
    if (has(c.code) && !drying(c)) flagBadge(g, c, r)
    else {
      const [x, y] = spot(c)
      g.beginPath(); g.arc(sx(x), sy(y), r * .45, 0, 7)
      g.fillStyle = C.land; g.fill(); g.lineWidth = Math.min(2, r / 3); g.strokeStyle = C.sea; g.stroke()
    }
  }
}

/** Drops of paint: where each lands, how big it grows, when it starts and how its edge wobbles. */
type Drop = { x: number; y: number; r: number; late: number; wob: number[] }
type Reveal = { c: Country; t0: number; ms: number; drops: Drop[] }
let settled = false

const wob = () => Array.from({ length: 4 }, () => Math.random() * 7)
function pour(c: Country): Drop[] {
  const [x, y] = spot(c), [x0, y0, x1, y1] = c.shapes[0].b, w = x1 - x0, h = y1 - y0
  const drops: Drop[] = [{ x, y, r: Math.hypot(w, h) * .62, late: 0, wob: wob() }]
  for (let i = 0; i < 6; i++) drops.push({
    x: x0 + w * (.12 + Math.random() * .76), y: y0 + h * (.12 + Math.random() * .76),
    r: Math.hypot(w, h) * (.2 + Math.random() * .2), late: .08 + Math.random() * .3, wob: wob(),
  })
  // Far-off parts (Alaska, French Guiana) get a drop of their own.
  for (const s of c.shapes.slice(1)) drops.push({
    x: (s.b[0] + s.b[2]) / 2, y: (s.b[1] + s.b[3]) / 2, r: Math.hypot(s.b[2] - s.b[0], s.b[3] - s.b[1]) * .7 + .5, late: .15, wob: wob(),
  })
  return drops
}
/** Adds one wobbly drop outline to the current path. */
function blob(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, wob: number[]) {
  for (let i = 0; i <= 40; i++) {
    const a = i / 40 * Math.PI * 2
    const e = r * (1 + .09 * Math.sin(3 * a + wob[0]) + .06 * Math.sin(5 * a + wob[1]) + .035 * Math.sin(9 * a + wob[2]) + .02 * Math.sin(14 * a + wob[3]))
    if (i) ctx.lineTo(x + Math.cos(a) * e, y + Math.sin(a) * e); else ctx.moveTo(x + e, y)
  }
  ctx.closePath()
}
/** Paint soaking in: a solid heart with two thinner washes running ahead of it. */
function wet({ c, t0, ms, drops }: Reveal, now: number) {
  const t = Math.min(1, Math.max(0, (now - t0) / ms))
  if (tiny(c)) return flagBadge(f, c, Math.max(1, badge() * (1 - (1 - t) ** 3)))
  world(f)
  f.fillStyle = C.sun
  for (const s of c.shapes) f.fill(s.path)
  for (const [ahead, alpha] of [[1.22, .3], [1.1, .5], [1, 1]]) {
    f.save()
    f.beginPath()
    for (const d of drops) {
      const u = Math.min(1, Math.max(0, (t - d.late) / (1 - d.late)))
      if (!u) continue
      const r = d.r * (1 - (1 - u) ** 1.9) * ahead * 100
      blob(f, d.x * 100, d.y * 100, r, d.wob)
    }
    f.clip()
    f.globalAlpha = alpha + (1 - alpha) * t ** 4
    flagShapes(f, c)
    f.restore()
  }
  // Dries into the map: the last stretch fades to the full flag, so no corner pops.
  if (t > .7) { f.globalAlpha = (t - .7) / .3; flagShapes(f, c); f.globalAlpha = 1 }
  f.strokeStyle = C.sea; f.lineWidth = px(gap()); f.lineJoin = 'round'
  for (const s of c.shapes) f.stroke(s.path)
}

function drawFx(now: number) {
  screen(f); f.clearRect(0, 0, W, H)
  if (target) {
    // Slow, like breathing.
    const beat = calm.matches ? .5 : (Math.sin(now / 420) + 1) / 2
    f.strokeStyle = C.sun
    if (tiny(target)) {
      const [x, y] = spot(target)
      f.beginPath(); f.arc(sx(x), sy(y), 20 + beat * 7, 0, 7)
      f.globalAlpha = .4; f.fillStyle = C.sun; f.fill(); f.globalAlpha = 1
      f.beginPath(); f.arc(sx(x), sy(y), 8, 0, 7); f.fill()
      f.lineWidth = 2; f.strokeStyle = C.sea; f.stroke()
    } else {
      world(f); f.lineJoin = 'round'
      f.globalAlpha = .4; f.lineWidth = px(8 + beat * 10)
      f.beginPath(); for (const s of target.shapes) f.stroke(s.path)
      f.globalAlpha = 1; f.fillStyle = C.sun
      for (const s of target.shapes) f.fill(s.path)
    }
  }
  for (const r of reveals) wet(r, now)
  if (reveals.some(r => now - r.t0 >= r.ms)) {
    reveals = reveals.filter(r => now - r.t0 < r.ms)
    settled = true
  }
  if (bits.length) {
    screen(f)
    bits = bits.filter(b => now - b.t0 < 2600)
    for (const b of bits) {
      const t = Math.max(0, now - b.t0) / 1000
      f.save()
      f.globalAlpha = Math.max(0, 1 - t / 2.6)
      f.beginPath(); f.arc(b.x + b.vx * t, b.y + b.vy * t + 230 * t * t, b.r, 0, 7)
      f.fillStyle = b.color; f.fill()
      f.restore()
    }
  }
}

// --- Opening: a drop lands, the land spreads from it, then the painted countries soak in. ---
type Intro = {
  t0: number; x: number; y: number; wob: number[]; land: HTMLCanvasElement
  show: Country[]; fades: boolean; ready: boolean; done: () => void
  wave?: { t0: number; art: HTMLCanvasElement; drops: { x: number; y: number; r: number; at: number; wob: number[] }[] }
}
let intro: Intro | null = null
const FALL = 380, SPREAD = 1150, WAVE = 950, SWEEP = 750, SOAK = 750, HOLD = 800, FADE = 650
const WASHES = [[1.2, .25], [1.09, .5], [1, 1]]
const clamp = (n: number) => Math.min(1, Math.max(0, n))

function snapshot(has: (code: string) => boolean) {
  const c = document.createElement('canvas')
  c.width = map.width; c.height = map.height
  drawMap(c.getContext('2d')!, has)
  return c
}
/** `fades`: the countries are only a taste of the game and wash out again. */
export function open(area: DOMRect, show: Country[], fades: boolean, done: () => void) {
  if (calm.matches) return done()
  const it: Intro = {
    t0: performance.now(), x: area.x + area.width / 2, y: area.y + area.height * .5, wob: wob(),
    land: snapshot(() => false), show: show.filter(c => visible(c.shapes[0].b)), fades, ready: false, done,
  }
  intro = it
  // Wait for the flags, but never for long.
  void Promise.race([Promise.all(it.show.map(c => prepare(c.code))), new Promise(r => setTimeout(r, 2500))]).then(() => { it.ready = true })
}
/** Jumps to the finished map. */
export function skipIntro() {
  if (!intro) return
  const { done } = intro
  intro = null; dirty = true
  done()
}
function drawIntro(it: Intro, now: number) {
  const g = view, t = now - it.t0, reach = Math.hypot(W, H)
  screen(g); g.clearRect(0, 0, W, H)
  const stamp = (art: HTMLCanvasElement, alpha: number) => { g.globalAlpha = alpha; g.drawImage(art, 0, 0, W, H); g.globalAlpha = 1 }

  if (t < FALL) { // falling away from us, towards the water
    const e = (t / FALL) ** 2
    g.globalAlpha = Math.min(1, t / 120); g.fillStyle = C.land
    g.beginPath(); blob(g, it.x, it.y, 46 - 34 * e, it.wob); g.fill(); g.globalAlpha = 1
    return
  }
  const u = clamp((t - FALL) / SPREAD), grow = u * u * (3 - 2 * u)
  for (const lag of [0, .16]) { // ripples
    const v = clamp((t - FALL) / 900 - lag)
    if (!v || v === 1) continue
    g.globalAlpha = .7 * (1 - v); g.strokeStyle = C.land; g.lineWidth = 5 * (1 - v) + 1
    g.beginPath(); g.arc(it.x, it.y, 14 + 190 * (1 - (1 - v) ** 2), 0, 7); g.stroke()
  }
  g.globalAlpha = 1
  if (u < 1) for (const [ahead, alpha] of WASHES) {
    g.save(); g.beginPath(); blob(g, it.x, it.y, (12 + grow * reach * .75) * ahead, it.wob); g.clip()
    stamp(it.land, alpha); g.restore()
  } else stamp(it.land, 1)

  if (!it.wave) {
    if (t < WAVE || !it.ready) return
    if (!it.show.length) { if (u === 1) skipIntro(); return }
    const codes = new Set(it.show.map(c => c.code)), xs = it.show.map(c => sx(spot(c)[0]))
    const left = Math.min(...xs), span = Math.max(1, Math.max(...xs) - left)
    it.wave = {
      t0: now, art: snapshot(code => codes.has(code)),
      drops: it.show.flatMap(c => c.shapes.filter(s => visible(s.b)).map(s => {
        const [a, b, x, y] = s.b, main = s === c.shapes[0], [mx, my] = main ? spot(c) : [(a + x) / 2, (b + y) / 2]
        return { x: sx(mx), y: sy(my), r: Math.max(Math.hypot(x - a, y - b) * .66 * cam.k, badge() + 4), at: (sx(spot(c)[0]) - left) / span * SWEEP + Math.random() * 120, wob: wob() }
      })),
    }
  }
  const { t0, art, drops } = it.wave, w = now - t0, end = SWEEP + 120 + SOAK
  if (w < end) {
    for (const [ahead, alpha] of WASHES) {
      g.save(); g.beginPath()
      for (const d of drops) { const v = clamp((w - d.at) / SOAK); if (v) blob(g, d.x, d.y, d.r * (1 - (1 - v) ** 2) * ahead, d.wob) }
      g.clip(); stamp(art, alpha); g.restore()
    }
    const dry = clamp((w - end + 250) / 250) // no corner pops at the end
    if (dry) stamp(art, dry)
  } else if (it.fades && w < end + HOLD + FADE) stamp(art, 1 - clamp((w - end - HOLD) / FADE))
  else { if (!it.fades) stamp(art, 1); skipIntro() }
}

let fxOn = false
function frame(now: number) {
  requestAnimationFrame(frame)
  if (intro) return drawIntro(intro, now)
  if (flight) {
    const { from, to, t0, ms, hump } = flight
    const t = Math.min(1, Math.max(0, (now - t0) / ms)), e = t < .5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2
    const mix = (a: number, b: number) => a + (b - a) * e
    cam = { x: mix(from.x, to.x), y: mix(from.y, to.y), ax: mix(from.ax, to.ax), ay: mix(from.ay, to.ay),
      k: Math.exp(mix(Math.log(from.k), Math.log(to.k)) - hump * Math.sin(Math.PI * e)) }
    if (t === 1) flight = null
    dirty = true
  }
  const active = !!(target || reveals.length || bits.length)
  if (active || fxOn) drawFx(now)
  if (dirty) { dirty = false; drawMap() }
  // Hand the finished country from the effects layer to the map without a gap.
  if (settled) { settled = false; drawMap() }
  fxOn = active
}

function fly(to: Cam, instant = false) {
  if (instant || calm.matches) { cam = to; flight = null; dirty = true; return }
  const dist = Math.hypot(to.x - cam.x, to.y - cam.y) * Math.min(cam.k, to.k) / Math.max(1, Math.min(W, H))
  flight = { from: { ...cam }, to, t0: performance.now(), ms: (550 + Math.min(450, dist * 180)) * (rush ? .65 : 1), hump: Math.min(1, dist * .22) }
}

/** Frames a country inside the free part of the screen. */
export function focus(c: Country, area: DOMRect) {
  const [x0, y0, x1, y1] = c.shapes[0].b
  const near = Math.min(area.width, area.height)
  const k = Math.min(area.width * .62 / (x1 - x0), area.height * .55 / (y1 - y0), near / 48)
  const [x, y] = spot(c)
  fly({ x, y, k: Math.max(k, W / WORLD.w), ax: area.x + area.width / 2, ay: area.y + area.height / 2 })
}
export function overview(area: DOMRect, at?: Country, instant = false) {
  // The free part of the screen, including the margins beside it.
  const width = area.width + 2 * area.x, ax = area.x + area.width / 2
  const fit = Math.min(width / WORLD.w, area.height / WORLD.h)
  // On a narrow screen the whole world is a thin strip, so start closer and let people drag.
  const k = W < H ? Math.max(fit, Math.min(area.height / WORLD.h, fit * 2.6)) : fit
  const half = width / 2 / k
  const x = half >= 500 ? 500 : Math.min(1000 - half, Math.max(half, at ? spot(at)[0] : 500))
  fly({ x, y: WORLD.h / 2, k, ax, ay: area.y + area.height / 2 }, instant)
}
/** Frames everything painted on the current board. */
export function gather(list: Country[], area: DOMRect) {
  if (!list.length) return overview(area)
  const b = list.map(c => c.shapes[0].b)
  const x0 = Math.min(...b.map(v => v[0])), y0 = Math.min(...b.map(v => v[1])), x1 = Math.max(...b.map(v => v[2])), y1 = Math.max(...b.map(v => v[3]))
  const k = Math.min(area.width * .9 / (x1 - x0), area.height * .85 / (y1 - y0), Math.min(area.width, area.height) / 60)
  fly({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, k, ax: area.x + area.width / 2, ay: area.y + area.height / 2 })
}
/** Forgets any half-finished animation when the board changes. */
export function clear() { target = null; reveals = []; bits = []; dirty = true }
export const setTarget = (c: Country | null) => { target = c }
export async function paint(c: Country) {
  await prepare(c.code)
  if (!board.has(c.code)) return // the game ended while the flag was loading
  if (target === c) target = null
  if (!calm.matches) reveals.push({ c, t0: performance.now(), ms: rush ? 650 : 1050, drops: pour(c) })
  dirty = true
}
/** A few slow drops of paint for the big moments. */
export function confetti() {
  if (calm.matches) return
  const colors = [C.sun, '#c9604a', '#f2f9fb', '#5f9c8b', '#4d7fa3'], t0 = performance.now()
  bits = Array.from({ length: 46 }, (_, i) => ({ x: W / 2, y: H * .4, vx: (Math.random() - .5) * W * .9, vy: -120 - Math.random() * 300, r: 4 + Math.random() * 11, color: colors[i % 5], t0 }))
}
export const redraw = () => { dirty = true }

/** Which country is under a screen point? Small markers win over the land below. */
function hit(x: number, y: number) {
  const near = countries.filter(tiny).map(c => ({ c, d: Math.hypot(sx(spot(c)[0]) - x, sy(spot(c)[1]) - y) })).sort((a, b) => a.d - b.d)[0]
  if (near.d < Math.max(8, badge() + 3)) return near.c
  world(view)
  return countries.find(c => c.shapes.some(s => view.isPointInPath(s.path, x * D, y * D)))
}

/** Drag, pinch and wheel to explore; a clean tap reports the country under it. */
export function gestures(onTap: (c?: Country) => void) {
  const fingers = new Map<number, { x: number; y: number }>()
  let moved = 0
  const zoom = (x: number, y: number, by: number) => {
    const k = Math.min(60, Math.max(Math.min(W / WORLD.w, H / WORLD.h), cam.k * by))
    cam = { x: cam.x + (x - cam.ax) / cam.k, y: cam.y + (y - cam.ay) / cam.k, k, ax: x, ay: y }
    dirty = true
  }
  const mid = () => {
    const p = [...fingers.values()], q = p[1] ?? p[0]
    return { x: (p[0].x + q.x) / 2, y: (p[0].y + q.y) / 2, d: Math.hypot(p[0].x - q.x, p[0].y - q.y) }
  }
  map.addEventListener('pointerdown', e => {
    map.setPointerCapture(e.pointerId)
    if (!fingers.size) moved = 0
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  })
  map.addEventListener('pointermove', e => {
    if (!fingers.has(e.pointerId)) return
    const a = mid()
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const b = mid()
    moved += Math.hypot(b.x - a.x, b.y - a.y) + Math.abs(b.d - a.d)
    if (moved < 8) return
    flight = null
    cam.x = Math.min(1000, Math.max(0, cam.x - (b.x - a.x) / cam.k))
    cam.y = Math.min(WORLD.h, Math.max(0, cam.y - (b.y - a.y) / cam.k))
    if (a.d && b.d) zoom(b.x, b.y, b.d / a.d)
    dirty = true
  })
  const up = (e: PointerEvent) => {
    if (!fingers.delete(e.pointerId)) return
    if (e.type === 'pointerup' && !fingers.size && moved < 8) onTap(hit(e.clientX, e.clientY))
  }
  map.addEventListener('pointerup', up)
  map.addEventListener('pointercancel', up)
  map.addEventListener('wheel', e => { e.preventDefault(); flight = null; zoom(e.clientX, e.clientY, Math.exp(-e.deltaY / 300)) }, { passive: false })
}

export function resize() {
  W = innerWidth; H = innerHeight; D = Math.min(2, devicePixelRatio || 1)
  for (const c of [map, fx]) { c.width = W * D; c.height = H * D }
  dirty = true
}
resize()
requestAnimationFrame(frame)
