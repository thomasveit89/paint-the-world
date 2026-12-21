import { countries, rest, loadFlag, type Country } from './data'
import { board, rush } from './quiz'

const C = { land: '#d6dbe3', rest: '#a6caee', ink: '#2b3d6b', sun: '#ffd02e' }
const map = document.querySelector<HTMLCanvasElement>('#map')!
const fx = document.querySelector<HTMLCanvasElement>('#fx')!
const g = map.getContext('2d')!, f = fx.getContext('2d')!
export const calm = matchMedia('(prefers-reduced-motion: reduce)')

const WORLD = { w: 1000, h: 445 }
// x, y: map point shown at screen point ax, ay. k: screen px per map unit.
type Cam = { x: number; y: number; k: number; ax: number; ay: number }
let cam: Cam = { x: 500, y: 200, k: 1, ax: 0, ay: 0 }
let W = 0, H = 0, D = 1
let dirty = true
let flight: { from: Cam; to: Cam; t0: number; ms: number; hump: number } | null = null
let target: Country | null = null
let reveal: { c: Country; t0: number } | null = null
let bits: { x: number; y: number; vx: number; vy: number; r: number; color: string; t0: number }[] = []

const ready = new Map<string, HTMLCanvasElement>()
/** Rasterises a flag once, so redrawing the map never re-renders SVG. */
export async function prepare(code: string) {
  if (ready.has(code)) return
  const img = await loadFlag(code)
  if (!img.naturalWidth) return
  const c = document.createElement('canvas')
  c.width = 400; c.height = 300
  const x = c.getContext('2d')!
  x.fillStyle = '#fff'; x.fillRect(0, 0, 400, 300); x.drawImage(img, 0, 0, 400, 300)
  ready.set(code, c)
  dirty = true
}

const tiny = (c: Country) => { const [a, b, x, y] = c.shapes[0].b; return c.area < 1500 || Math.max(x - a, y - b) < 1.6 }
const spot = (c: Country) => {
  const { b, c: mid } = c.shapes[0]
  return tiny(c) ? mid : [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]
}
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
  ctx.lineWidth = Math.min(2, r / 3); ctx.strokeStyle = C.ink; ctx.stroke()
}

function drawMap() {
  screen(g); g.clearRect(0, 0, W, H)
  world(g)
  g.lineJoin = 'round'
  g.fillStyle = C.rest; g.fill(rest)
  g.strokeStyle = C.ink; g.lineWidth = px(Math.min(1.4, .5 + cam.k / 8))
  for (const c of countries) {
    if (!c.shapes.some(s => visible(s.b))) continue
    if (board.has(c.code) && reveal?.c !== c) flagShapes(g, c)
    else { g.fillStyle = C.land; for (const s of c.shapes) g.fill(s.path) }
    for (const s of c.shapes) g.stroke(s.path)
  }
  screen(g)
  const r = badge()
  for (const c of countries) if (tiny(c)) {
    if (board.has(c.code) && reveal?.c !== c) flagBadge(g, c, r)
    else {
      const [x, y] = spot(c)
      g.beginPath(); g.arc(sx(x), sy(y), r * .45, 0, 7)
      g.fillStyle = C.land; g.fill(); g.lineWidth = Math.min(1.5, r / 4); g.strokeStyle = C.ink; g.stroke()
    }
  }
}

function drawFx(now: number) {
  screen(f); f.clearRect(0, 0, W, H)
  if (target) {
    const beat = calm.matches ? .5 : (Math.sin(now / 190) + 1) / 2
    if (tiny(target)) {
      const [x, y] = spot(target)
      f.beginPath(); f.arc(sx(x), sy(y), badge() * .6, 0, 7); f.fillStyle = C.sun; f.fill()
      f.lineWidth = 2; f.strokeStyle = C.ink; f.stroke()
      f.beginPath(); f.arc(sx(x), sy(y), 20 + beat * 9, 0, 7); f.lineWidth = 5; f.strokeStyle = C.sun; f.stroke()
    } else {
      world(f); f.lineJoin = 'round'
      f.strokeStyle = C.sun; f.lineWidth = px(5 + beat * 9)
      for (const s of target.shapes) f.stroke(s.path)
      f.fillStyle = C.sun; f.strokeStyle = C.ink; f.lineWidth = px(1.5)
      for (const s of target.shapes) { f.fill(s.path); f.stroke(s.path) }
    }
  }
  if (reveal) {
    const { c } = reveal, t = calm.matches ? 1 : Math.min(1, (now - reveal.t0) / 420), e = 1 - (1 - t) ** 3
    const [x, y] = spot(c)
    if (tiny(c)) flagBadge(f, c, Math.max(1, badge() * (e + Math.sin(e * Math.PI) * .9)))
    else {
      world(f); f.lineJoin = 'round'
      f.fillStyle = C.sun; for (const s of c.shapes) f.fill(s.path)
      f.save()
      const reach = Math.max(...c.shapes.flatMap(s => [Math.hypot(s.b[0] - x, s.b[1] - y), Math.hypot(s.b[2] - x, s.b[3] - y), Math.hypot(s.b[0] - x, s.b[3] - y), Math.hypot(s.b[2] - x, s.b[1] - y)]).filter(n => n < 400))
      if (t < 1) { f.beginPath(); f.arc(x * 100, y * 100, Math.max(1, e * reach * 100), 0, 7); f.clip() }
      flagShapes(f, c)
      f.restore()
      f.strokeStyle = C.ink; f.lineWidth = px(1.5); for (const s of c.shapes) f.stroke(s.path)
    }
    if (t === 1) { reveal = null; dirty = true }
  }
  if (bits.length) {
    screen(f)
    bits = bits.filter(b => now - b.t0 < 2200)
    for (const b of bits) {
      const t = Math.max(0, now - b.t0) / 1000
      f.save()
      f.translate(b.x + b.vx * t, b.y + b.vy * t + 620 * t * t); f.rotate(t * b.vx / 40)
      f.fillStyle = b.color; f.fillRect(-b.r, -b.r * .65, b.r * 2, b.r * 1.3)
      f.restore()
    }
  }
}

let fxOn = false
function frame(now: number) {
  requestAnimationFrame(frame)
  if (flight) {
    const { from, to, t0, ms, hump } = flight
    const t = Math.min(1, Math.max(0, (now - t0) / ms)), e = t < .5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2
    const mix = (a: number, b: number) => a + (b - a) * e
    cam = { x: mix(from.x, to.x), y: mix(from.y, to.y), ax: mix(from.ax, to.ax), ay: mix(from.ay, to.ay),
      k: Math.exp(mix(Math.log(from.k), Math.log(to.k)) - hump * Math.sin(Math.PI * e)) }
    if (t === 1) flight = null
    dirty = true
  }
  const active = !!(target || reveal || bits.length)
  const wasRevealing = reveal
  if (active || fxOn) drawFx(now)
  if (dirty) { dirty = false; drawMap() }
  // Hand the finished country from the effects layer to the map without a gap.
  if (wasRevealing && !reveal) drawMap()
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
  const fit = Math.min(W / WORLD.w, area.height / WORLD.h)
  // On a narrow screen the whole world is a thin strip, so start closer and let people drag.
  const k = W < H ? Math.max(fit, Math.min(area.height / WORLD.h, fit * 2.6)) : fit
  const half = W / 2 / k
  const x = half >= 500 ? 500 : Math.min(1000 - half, Math.max(half, at ? spot(at)[0] : 500))
  fly({ x, y: WORLD.h / 2, k, ax: W / 2, ay: area.y + area.height / 2 }, instant)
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
export function clear() { target = null; reveal = null; bits = []; dirty = true }
export const setTarget = (c: Country | null) => { target = c }
export async function paint(c: Country) {
  await prepare(c.code)
  if (!board.has(c.code)) return // the game ended while the flag was loading
  if (target === c) target = null
  reveal = { c, t0: performance.now() }
  dirty = true
}
export function confetti() {
  if (calm.matches) return
  const colors = [C.sun, '#ff5a4f', '#fff', '#28c08a', '#ff9ed2'], t0 = performance.now()
  bits = Array.from({ length: 130 }, (_, i) => ({ x: W / 2, y: H * .45, vx: (Math.random() - .5) * W * 1.5, vy: -200 - Math.random() * 650, r: 5 + Math.random() * 6, color: colors[i % 5], t0 }))
}
export const redraw = () => { dirty = true }

/** Which country is under a screen point? Small markers win over the land below. */
function hit(x: number, y: number) {
  const near = countries.filter(tiny).map(c => ({ c, d: Math.hypot(sx(spot(c)[0]) - x, sy(spot(c)[1]) - y) })).sort((a, b) => a.d - b.d)[0]
  if (near.d < Math.max(8, badge() + 3)) return near.c
  world(g)
  return countries.find(c => c.shapes.some(s => g.isPointInPath(s.path, x * D, y * D)))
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
