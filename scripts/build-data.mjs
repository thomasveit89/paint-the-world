// Turns raw map + country data into src/world.json (already projected, so the
// app ships no map libraries) and copies the flags into public/flags.
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { geoNaturalEarth1, geoPath, geoCentroid, geoArea } from 'd3-geo'
import { feature } from 'topojson-client'
const require = createRequire(import.meta.url)
const topo50 = require('world-atlas/countries-50m.json')
const topo10 = require('world-atlas/countries-10m.json')
const all = require('world-countries')

// UN members, the two UN observers, plus Kosovo and Taiwan.
const playable = all.filter(c => c.unMember || ['VA', 'PS', 'XK', 'TW'].includes(c.cca2))
const byNum = new Map(playable.filter(c => c.ccn3).map(c => [c.ccn3, c.cca2]))
const byName = { Kosovo: 'XK', Somaliland: 'SO', 'N. Cyprus': 'CY' }
const labels = { 'DR Congo': 'DR Congo', 'Republic of the Congo': 'Congo' }

const polys = new Map() // code or '' (not playable) -> list of polygons
const add = (code, p) => polys.set(code, [...(polys.get(code) ?? []), p])
const eachPoly = (f, fn) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).forEach(fn)
const wrap = c => ({ type: 'Polygon', coordinates: c })

for (const f of feature(topo50, topo50.objects.countries).features) {
  if (f.id === '010') continue // Antarctica
  const code = byNum.get(f.id) ?? byName[f.properties.name] ?? ''
  eachPoly(f, p => {
    let owner = code
    if (code === 'RU') {
      const [x, y] = geoCentroid(wrap(p))
      if (x > 32 && x < 37 && y > 44 && y < 46.5) { owner = 'UA'; console.log('Crimea -> UA') }
    }
    add(owner, p)
  })
}
for (const f of feature(topo10, topo10.objects.countries).features)
  if (f.id === '798') eachPoly(f, p => add('TV', p))

const W = 1000
const proj = geoNaturalEarth1().rotate([-11, 0]).precision(0.1)
proj.fitWidth(W, { type: 'Sphere' })
const path = geoPath(proj).digits(2)

// Compact path: relative integer steps in 1/100 map units.
function compact(d) {
  return d.replace(/Z/g, '').split('M').filter(Boolean).map(ring => {
    const pts = ring.split('L').map(p => p.split(',').map(n => Math.round(n * 100)))
    let [x, y] = pts[0], out = `M${x} ${y}l`, n = 0
    for (const [a, b] of pts.slice(1)) {
      if (a === x && b === y) continue
      out += `${n++ && a >= x ? ' ' : ''}${a - x}${b < y ? '' : ' '}${b - y}`; x = a; y = b
    }
    return n > 1 ? out + 'z' : ''
  }).join('')
}

function shapes(list) {
  // St. Lawrence Island sits right on the map's cut line and would smear across it.
  list = list.filter(p => { const b = path.bounds(wrap(p)); return b[1][0] - b[0][0] < 700 })
  // Group nearby islands so an archipelago shares one flag, but Alaska or
  // French Guiana get their own instead of dragging the frame across an ocean.
  const GAP = 9
  let groups = list.map(p => ({ b: path.bounds(wrap(p)).flat(), a: geoArea(wrap(p)), ps: [p] }))
  for (let merged = true; merged;) {
    merged = false
    outer: for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) {
      const A = groups[i], B = groups[j]
      if (A.b[0] - GAP < B.b[2] && B.b[0] - GAP < A.b[2] && A.b[1] - GAP < B.b[3] && B.b[1] - GAP < A.b[3]) {
        groups[i] = { a: A.a + B.a, ps: [...A.ps, ...B.ps], b: [Math.min(A.b[0], B.b[0]), Math.min(A.b[1], B.b[1]), Math.max(A.b[2], B.b[2]), Math.max(A.b[3], B.b[3])] }
        groups.splice(j, 1); merged = true; break outer
      }
    }
  }
  return groups.sort((a, b) => b.a - a.a).map(g => {
    const big = g.ps.reduce((m, p) => geoArea(wrap(p)) > geoArea(wrap(m)) ? p : m)
    return { d: compact(path({ type: 'MultiPolygon', coordinates: g.ps })), b: g.b.map(n => +n.toFixed(2)), c: path.centroid(wrap(big)).map(n => +n.toFixed(2)) }
  })
}

mkdirSync('public/flags', { recursive: true })
const countries = playable.map(c => {
  const code = c.cca2
  if (!polys.has(code)) throw new Error('no shape: ' + code)
  const lc = code.toLowerCase()
  let svg = readFileSync(`node_modules/flag-icons/flags/4x3/${lc}.svg`, 'utf8')
  // Canvas needs an explicit size on SVG images.
  svg = svg.replace(/<svg([^>]*)>/, (_, a) => `<svg${a.replace(/\s(width|height)="[^"]*"/g, '')} width="640" height="480">`)
  // Some flags stop a hair short of their own edge or have see-through seams:
  // trim the outer 4 units and lay white underneath.
  if (!svg.includes('viewBox="0 0 640 480"')) throw new Error('unexpected viewBox: ' + code)
  svg = svg.replace('viewBox="0 0 640 480"', 'viewBox="4 3 632 474"').replace(/(<svg[^>]*>)/, '$1<path fill="#fff" d="M0 0h640v480H0z"/>')
  writeFileSync(`public/flags/${lc === 'ad' ? 'and' : lc}.svg`, svg) // see flagUrl in src/data.ts
  const region = c.region === 'Americas' ? (c.subregion === 'South America' ? 'South America' : 'North America') : c.region
  return { code: lc, name: labels[c.name.common] ?? c.name.common, region, area: c.area, at: c.latlng, shapes: shapes(polys.get(code)) }
}).sort((a, b) => a.name.localeCompare(b.name))
const rest = shapes(polys.get('')).map(s => s.d).join('')
const json = JSON.stringify({ countries, rest })
writeFileSync('src/world.json', json)
console.log(countries.length, 'countries', (json.length / 1024 | 0) + 'KB')
const R = {}; countries.forEach(c => R[c.region] = (R[c.region] ?? 0) + 1); console.log(R)
console.log(countries.filter(c => ['us', 'fr', 'ru', 'id', 'ki', 'tv', 'fj', 'nz'].includes(c.code)).map(c => [c.code, c.shapes.length, c.shapes[0].b]))
