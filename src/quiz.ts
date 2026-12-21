import { countries, byCode, type Country } from './data'

const KEY = 'paint-the-world'
export const painted = new Set<string>()
try {
  for (const c of JSON.parse(localStorage.getItem(KEY) ?? '[]')) if (byCode.has(c)) painted.add(c)
} catch { /* unreadable save: start fresh */ }
export function save() {
  try { localStorage.setItem(KEY, JSON.stringify([...painted])) } catch { /* private mode */ }
}

/** The map being painted right now: the permanent one, or a blank one for a rush. */
export let board = painted
export let rush = false
export function startRush() { board = new Set(); rush = true; retries = [] }
export function endRush() { board = painted; rush = false; retries = [] }

const BEST = 'paint-the-world-best'
export function best() { try { return Number(localStorage.getItem(BEST)) || 0 } catch { return 0 } }
export function saveBest(n: number) { try { localStorage.setItem(BEST, String(n)) } catch { /* private mode */ } }

// A rush gets harder about four times as fast as the relaxed game.
const level = () => board.size * (rush ? 4 : 1)

export const famous = new Set('us ca mx br ar cl pe co gb ie fr de es pt it ch at nl be dk se no fi is pl gr tr ua ru cn jp kr in th vn id ph au nz za eg ma ng ke sa il ir pk cu jm'.split(' '))
// These look the same in play, so they never share a question.
const twins = ['td ro', 'id mc', 'nl lu']
// These are only fair once you know your way around.
const lookalikes = ['ie ci', 'si sk ru rs', 'au nz', 'no is', 'pl id mc', 'sn ml gn cm', 've co ec', 'jo ps sd kw', 'hn ni sv gt', 'it mx ie', 'be de', 'qa bh', 'sy iq ye eg', 'in ne', 'at lv pe', 'us lr my', 'bd jp pw', 'fr nl lu hr py', 'ro td ad md']
const together = (list: string[], a: string, b: string) =>
  list.some(g => { const s = g.split(' '); return s.includes(a) && s.includes(b) })

const shuffle = <T>(list: T[]) => {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}

let turn = 0
let retries: { code: string; at: number }[] = []
export const missed = (c: Country) => { retries = retries.filter(r => r.code !== c.code); retries.push({ code: c.code, at: rush ? Infinity : turn + 4 }) }
export const clearRetries = () => { retries = [] }

/** Anywhere in the world; famous ones mostly first, tiny ones late. */
export function nextCountry(last?: Country): Country | undefined {
  turn++
  const open = countries.filter(c => !board.has(c.code))
  const waiting = new Set(retries.map(r => r.code))
  const due = retries.find(r => r.at <= turn && !board.has(r.code))
  if (due) { retries = retries.filter(r => r !== due); return byCode.get(due.code) }
  const fresh = open.filter(c => !waiting.has(c.code))
  const pool = fresh.length ? fresh : open.length > 1 ? open.filter(c => c !== last) : open
  const ease = Math.max(0, 1 - level() / 120)
  const score = (c: Country) =>
    Math.random() * 6 +
    ease * (famous.has(c.code) ? 0 : c.area < 3000 ? 12 : 3.5)
  const pick = pool.map(c => ({ c, s: score(c) })).sort((a, b) => a.s - b.s)[0]?.c
  if (pick) retries = retries.filter(r => r.code !== pick.code)
  return pick
}

/** The right flag plus three others: far-flung at first, neighbours later. */
export function options(target: Country): Country[] {
  const nearby = level() < 25 ? 0 : level() < 80 ? 1 : level() < 140 ? 2 : 3
  const chosen = [target]
  const ok = (c: Country) => !chosen.some(o =>
    o === c || together(twins, o.code, c.code) || (level() < 100 && together(lookalikes, o.code, c.code)))
  const take = (from: Country[], n: number) => { for (const c of from) { if (n <= 0) break; if (ok(c)) { chosen.push(c); n-- } } }
  take(shuffle(countries.filter(c => c.region === target.region)), nearby)
  const others = shuffle(countries.filter(c => c.region !== target.region))
  if (level() < 25) others.sort((a, b) => +famous.has(b.code) - +famous.has(a.code))
  take(others, 4 - chosen.length)
  return shuffle(chosen)
}
