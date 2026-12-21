import raw from './world.json'

export type Shape = { d: string; b: number[]; c: number[]; path: Path2D }
export type Country = { code: string; name: string; region: string; area: number; at: number[]; shapes: Shape[] }

export const countries = raw.countries as unknown as Country[]
for (const c of countries) for (const s of c.shapes) s.path = new Path2D(s.d)
export const rest = new Path2D(raw.rest)
export const byCode = new Map(countries.map(c => [c.code, c]))

// Andorra would be "ad.svg", a name that ad blockers may refuse to load.
export const flagUrl = (code: string) => `${import.meta.env.BASE_URL}flags/${code === 'ad' ? 'and' : code}.svg`

const flags = new Map<string, Promise<HTMLImageElement | undefined>>()
const pause = (ms: number) => new Promise(r => setTimeout(r, ms))

/** Loads a flag once. A dropped download is retried; undefined means it really can't be reached. */
export function loadFlag(code: string) {
  let flag = flags.get(code)
  if (!flag) flags.set(code, flag = fetchFlag(code))
  return flag
}
async function fetchFlag(code: string) {
  for (const [i, wait] of [0, 250, 700, 1500].entries()) {
    if (wait) await pause(wait)
    const img = new Image()
    img.alt = ''
    img.src = flagUrl(code) + (i ? `?try=${i}` : '')
    if (await img.decode().then(() => true, () => false)) return img
  }
  flags.delete(code) // so the next question starts afresh
}
