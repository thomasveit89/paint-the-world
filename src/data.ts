import raw from './world.json'

export type Shape = { d: string; b: number[]; c: number[]; path: Path2D }
export type Country = { code: string; name: string; region: string; area: number; at: number[]; shapes: Shape[] }

export const countries = raw.countries as unknown as Country[]
for (const c of countries) for (const s of c.shapes) s.path = new Path2D(s.d)
export const rest = new Path2D(raw.rest)
export const byCode = new Map(countries.map(c => [c.code, c]))

const flags = new Map<string, HTMLImageElement>()
export const flagUrl = (code: string) => `${import.meta.env.BASE_URL}flags/${code}.svg`

/** Loads a flag once and resolves when it is ready to draw. */
export async function loadFlag(code: string) {
  let img = flags.get(code)
  if (!img) {
    img = new Image()
    img.src = flagUrl(code)
    flags.set(code, img)
  }
  await img.decode().catch(() => {})
  return img
}
