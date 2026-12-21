import '@fontsource-variable/nunito'
import './style.css'
import { countries, byCode, flagUrl, loadFlag, type Country } from './data'
import { painted, board, rush, startRush, endRush, best, saveBest, famous, save, nextCountry, options, missed, clearRetries } from './quiz'
import * as map from './map'
import { sound, isMuted, setMuted } from './sound'

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!
const stage = $('#stage'), label = $('#name'), flags = $('#flags'), play = $('#play'), reset = $('#reset')
const total = countries.length

let current: Country | undefined
let last: Country | undefined = byCode.get([...painted].at(-1) ?? '')
let upcoming: (() => void) | null = null
let timer = 0
const playing = () => document.body.dataset.screen === 'play'

function say(text: string) {
  label.textContent = text
  label.classList.remove('on')
  if (text) { void label.offsetWidth; label.classList.add('on') }
}
function tally() {
  if (rush) { $('#tally b').textContent = String(board.size); return }
  const n = painted.size
  $('#tally b').textContent = String(n)
  $('#bar i').style.transform = `scaleX(${n / total})`
  $('#count').textContent = n === total ? 'You painted the whole world!' : n ? `${n} of ${total} countries painted` : `${total} countries to paint`
  play.textContent = n && n < total ? 'Keep painting' : 'Play'
  play.hidden = n === total
  $('#record').textContent = best() ? `Best ${best()}` : ''
  reset.hidden = !n
  sure(false)
}
function sure(on: boolean) {
  reset.classList.toggle('sure', on)
  reset.textContent = on ? 'Erase my map?' : 'Start over'
}

function home() {
  stopClock(); clearTimeout(timer); upcoming = null; current = undefined
  if (rush) { endRush(); last = byCode.get([...painted].at(-1) ?? '') }
  map.clear()
  document.body.dataset.screen = 'home'
  delete document.body.dataset.rush
  say(''); tally()
  map.overview(stage.getBoundingClientRect(), last)
}

/** Moves on by itself, or sooner if you tap the map. */
function after(ms: number, fn: () => void) {
  clearTimeout(timer)
  upcoming = () => { clearTimeout(timer); upcoming = null; fn() }
  timer = window.setTimeout(() => upcoming?.(), ms)
}

function ask() {
  current = nextCountry(last)
  if (!current) return rush ? timeUp() : home()
  say('')
  flags.classList.remove('answered')
  const asked = current, since = performance.now(), choices = options(current)
  flags.replaceChildren(...choices.map((c, i) => {
    const b = document.createElement('button')
    b.className = 'flag'; b.dataset.code = c.code
    b.setAttribute('aria-label', `Flag ${i + 1}`)
    b.onclick = () => answer(c, b)
    b.disabled = true // no guessing at a flag that isn't there yet
    void loadFlag(c.code).then(img => { if (img && b.isConnected) { b.append(img); b.disabled = false } })
    return b
  }))
  map.setTarget(current)
  map.focus(current, stage.getBoundingClientRect())
  void Promise.all(choices.map(c => loadFlag(c.code))).then(loaded => {
    if (current !== asked || !playing() || flags.classList.contains('answered') || loaded.every(Boolean)) return
    say('Can’t load the flags. Trying again…')
    after(1500, () => {
      if (clock) deadline += performance.now() - since // the wait doesn't cost rush time
      ask()
    })
  })
}

function answer(choice: Country, button: HTMLElement) {
  if (!current || flags.classList.contains('answered')) return
  const c = current
  flags.classList.add('answered')
  if (rush) startClock()
  flags.querySelector(`[data-code=${c.code}]`)!.classList.add('right')
  last = c
  if (choice !== c) {
    button.classList.add('wrong')
    missed(c)
    sound('wrong')
    if (rush) { deadline -= PENALTY; hurt() }
    say(`This is ${/^(United|Netherlands|Philippines|Bahamas|Maldives|Comoros|Seychelles|Gambia|Central|DR|Congo|Dominican|Marshall|Solomon)/.test(c.name) ? 'the ' : ''}${c.name}`)
    return after(rush ? 800 : 1900, ask)
  }
  board.add(c.code); tally()
  if (!rush) save()
  void map.paint(c)
  navigator.vibrate?.(15)
  if (rush) { sound('right'); return after(300, ask) }
  const whole = painted.size === total
  if (whole || countries.every(o => o.region !== c.region || painted.has(o.code))) {
    say(whole ? 'You painted the whole world!' : `${c.region} is finished!`)
    map.confetti()
    sound('finished')
    return after(3200, whole ? home : ask)
  }
  sound('right')
  say(c.name)
  after(1150, ask)
}

const mute = $('#mute')
const showMute = () => mute.setAttribute('aria-pressed', String(!isMuted()))
mute.onclick = () => { setMuted(!isMuted()); showMute(); sound('right') }
showMute()

// --- 60 second rush ---
const LENGTH = 60_000, PENALTY = 3_000
const bar = $('#bar i'), timebar = $('#tally'), result = $('#result')
let deadline = 0, clock = 0

function showTime(ms: number) {
  bar.style.transform = `scaleX(${Math.max(0, ms / LENGTH)})`
  timebar.classList.toggle('low', ms <= 10_000)
}
/** The clock waits for the first answer. */
function startClock() {
  if (clock) return
  deadline = performance.now() + LENGTH
  clock = window.setInterval(() => {
    const left = deadline - performance.now()
    showTime(left)
    if (left <= 0) timeUp()
  }, 100)
}
function stopClock() { clearInterval(clock); clock = 0; timebar.classList.remove('low', 'hurt') }
function hurt() { timebar.classList.remove('hurt'); void timebar.offsetWidth; timebar.classList.add('hurt') }
const paintedNow = () => countries.filter(c => board.has(c.code))

function playRush() {
  stopClock(); clearTimeout(timer); upcoming = null; last = undefined
  startRush(); map.clear()
  document.body.dataset.screen = 'play'
  document.body.dataset.rush = ''
  tally(); showTime(LENGTH); warmFlags(); ask()
}
function timeUp() {
  stopClock(); clearTimeout(timer); upcoming = null; current = undefined
  const n = board.size, before = best(), record = n > before
  if (record) saveBest(n)
  $('#score').textContent = `${n} ${n === 1 ? 'country' : 'countries'}`
  $('#best').textContent = record ? 'New best!' : `Your best: ${before}`
  document.body.dataset.screen = 'result'
  result.classList.add('settling')
  setTimeout(() => result.classList.remove('settling'), 900)
  map.setTarget(null); say('')
  map.gather(paintedNow(), stage.getBoundingClientRect())
  sound('finished')
  if (record) map.confetti()
}

/** Fetches every flag ahead of time, likely ones first, so none loads against the clock. */
let warmed = false
function warmFlags() {
  if (warmed) return
  warmed = true
  const queue = countries.map(c => c.code).sort((a, b) => +famous.has(b) - +famous.has(a))
  const next = async (): Promise<void> => {
    const code = queue.shift()
    if (!code) return
    await fetch(flagUrl(code)).then(r => r.blob()).catch(() => {})
    return next()
  }
  for (let i = 0; i < 6; i++) void next()
}
$('#rush').onclick = $('#again').onclick = playRush
$('#done').onclick = home

play.onclick = () => { warmFlags(); document.body.dataset.screen = 'play'; ask() }
$('#quit').onclick = home
reset.onclick = () => {
  if (!reset.classList.contains('sure')) return sure(true)
  painted.clear(); clearRetries(); save(); last = undefined
  map.redraw(); home()
}
map.gestures(c => {
  if (upcoming) return upcoming()
  if (!playing()) { sure(false); say(c && board.has(c.code) ? c.name : '') }
})
addEventListener('keydown', e => {
  if (!playing()) return
  if (e.key === 'Escape') home()
  else if (/^[1-4]$/.test(e.key)) (flags.children[+e.key - 1] as HTMLElement | undefined)?.click()
})
addEventListener('resize', () => {
  map.resize()
  const area = stage.getBoundingClientRect()
  if (playing() && current) map.focus(current, area)
  else if (rush) map.gather(paintedNow(), area)
  else map.overview(area, last, true)
})

tally()
map.overview(stage.getBoundingClientRect(), last, true)

// Opening animation, once per visit. Any touch or key skips straight to the game.
const newcomer = !painted.size && !best()
const taste = 'br ca za ng eg fr se tr in au jp us ar ke'.split(' ')
map.open(stage.getBoundingClientRect(), (newcomer ? taste : [...painted]).map(c => byCode.get(c)!), newcomer, () => { delete document.body.dataset.intro })
for (const type of ['pointerdown', 'keydown', 'wheel', 'resize']) addEventListener(type, map.skipIntro, { capture: true, passive: true })
for (const code of painted) void map.prepare(code)
