// Draws the animated SVGs in ../assets. GitHub strips JavaScript from READMEs, so
// Framer Motion's spring() runs here and its curves are baked into plain CSS keyframes.
import { readFileSync, writeFileSync } from 'node:fs'
import { spring } from 'framer-motion'
import opentype from 'opentype.js'
import { PNG } from 'pngjs'
import wawoff2 from 'wawoff2'
import * as si from 'simple-icons'

const out = new URL('../assets/', import.meta.url)
const n = (v) => +(+v).toFixed(2)

/* ---------- motion ---------- */
const SPRINGS = {
  drop: { stiffness: 260, damping: 13 },
  pop: { stiffness: 420, damping: 16 },
  layout: { stiffness: 320, damping: 26 },
  soft: { stiffness: 120, damping: 18 },
}
const baked = Object.fromEntries(
  Object.entries(SPRINGS).map(([k, o]) => {
    const [, ms, ease] = String(spring({ keyframes: [0, 1], ...o })).match(/^(\d+)ms (.*)$/)
    return [k, { s: ms / 1000, ease }]
  }),
)

class Sheet {
  css = ''
  id = 0
  raw(body, anim, rest = '') {
    const c = 'm' + this.id++
    this.css += `@keyframes ${c}{${body}}.${c}{${rest}${rest && ';'}animation:${c} ${anim}}`
    return c
  }
  // keys: [initial, [time, css, spring], ...]; each step starts at `time` and settles on its spring
  loop(D, keys, rest) {
    let prev = keys[0]
    let body = `0%{${prev}}`
    const steps = keys.slice(1)
    steps.forEach(([t, css, sp = 'layout'], i) => {
      const end = Math.min(t + baked[sp].s, (steps[i + 1]?.[0] ?? D) - 0.01)
      body += `${n((t / D) * 100)}%{${prev};animation-timing-function:${baked[sp].ease}}${n((end / D) * 100)}%{${css}}`
      prev = css
    })
    return this.raw(body + `100%{${prev}}`, `${D}s infinite`, rest ?? steps.at(-1)[1])
  }
  render() {
    return `<style>[class]{transform-box:fill-box}${this.css}@media(prefers-reduced-motion:reduce){*{animation:none!important}}</style>`
  }
}

/* ---------- drawing ---------- */
const rect = (x, y, w, h, f, a = '') => `<path fill="${f}" ${a} d="M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}z"/>`
// pixel-rounded box
const box = (x, y, w, h, f, a = '') =>
  `<path fill="${f}" ${a} d="M${x + 1} ${y}h${w - 2}v1h1v${h - 2}h-1v1h${2 - w}v-1h-1v${2 - h}h1z"/>`
const g = (cls, inner, style = '') => `<g class="${cls}"${style && ` style="${style}"`}>${inner}</g>`
const font = async (w) => {
  const file = new URL(`./node_modules/@fontsource/pixelify-sans/files/pixelify-sans-latin-${w}-normal.woff2`, import.meta.url)
  const b = await wawoff2.decompress(readFileSync(file))
  return opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
}
const F = { 400: await font(400), 600: await font(600) }
const text = (s, x, y, size, fill, w = 400, anchor = 0) =>
  `<path fill="${fill}" shape-rendering="auto" d="${F[w].getPath(s, x - F[w].getAdvanceWidth(s, size) * anchor, y, size).toPathData(2)}"/>`

function pixels(map) {
  const by = {}
  const open = {}
  for (const [k, c] of [...map].sort((a, b) => a[0] - b[0])) {
    const x = k % 1000, y = (k / 1000) | 0
    const runs = (by[c] ??= [])
    const last = runs.at(-1)
    if (last && last.y === y && last.x + last.w === x) last.w++
    else runs.push({ x, y, w: 1, h: 1 })
  }
  let s = ''
  for (const c in by) {
    const merged = []
    const live = new Map()
    for (const r of by[c]) {
      const id = r.x + '_' + r.w
      const up = live.get(id)
      if (up && up.y + up.h === r.y) up.h++
      else { live.set(id, r); merged.push(r) }
    }
    s += `<path fill="#${c}" d="${merged.map((r) => `M${r.x} ${r.y}h${r.w}v${r.h}h-${r.w}z`).join('')}"/>`
  }
  return s
}
const save = (name, w, h, sheet, body, title) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w * 5}" height="${h * 5}" shape-rendering="crispEdges" role="img"><title>${title}</title>${sheet.render()}${body}</svg>`
  writeFileSync(new URL(name, out), svg)
  console.log(name, (svg.length / 1024).toFixed(0) + ' KB')
}

/* ---------- banner: split the still picture into layers and move them ---------- */
{
  const W = 320, H = 100
  const png = PNG.sync.read(readFileSync(new URL('kayra-banner.png', out)))
  const key = (x, y) => y * 1000 + x
  const img = new Map()
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) img.set(key(x, y), png.data.readUInt32BE((y * 5 * 1600 + x * 5) * 4).toString(16).padStart(8, '0').slice(0, 6))
  const src = new Map(img)
  // lift pixels out of the picture and fill the hole from the same row
  const lift = (x0, y0, x1, y1, colors, fill) => {
    const got = new Map()
    for (let y = y0; y < y1; y++) {
      const count = {}
      for (let x = 0; x < W; x++) { const c = src.get(key(x, y)); (count[x % 4] ??= {})[c] = (count[x % 4][c] || 0) + 1 }
      for (let x = x0; x < x1; x++) {
        const c = img.get(key(x, y))
        if (!colors.includes(c)) continue
        got.set(key(x, y), c)
        img.set(key(x, y), fill ?? Object.entries(count[x % 4]).sort((a, b) => b[1] - a[1])[0][0])
      }
    }
    return got
  }
  const S = new Sheet()
  const cuts = [25, 51, 78, 105, 132, 158]
  const letters = cuts.slice(0, -1).map((a, i) => lift(a, 22, cuts[i + 1], 47, ['ffffff', 'ede9fe', 'c4b5fd', '090b1a']))
  const under = lift(233, 54, 260, 67, ['a78bfa', '5b21b6'], '1d1c33')
  for (const k of [...under.keys()]) if (k % 1000 < 247) { img.set(k, src.get(k)); under.delete(k) }
  lift(70, 56, 76, 65, ['64748b', '94a3b8', 'cbd5e1'], '262956')
  const glow = lift(176, 77, 212, 100, ['6f64b5', 'fde68a', 'fef9c3', 'd8b4fe'], null)
  for (const k of glow.keys()) { const y = (k / 1000) | 0; img.set(k, y < 83 ? '1f2b58' : y < 90 ? '182248' : '111836') }
  const starColors = ['ffffff', 'e4dfff', 'a6c8ff', 'f5f3ff', 'a78bfa', 'c4b5fd']
  const stars = new Map([...lift(0, 0, W, 16, starColors), ...lift(0, 16, 238, 22, starColors), ...lift(0, 22, 178, 40, starColors)])
  const aurora = lift(0, 2, W, 21, ['4d4799', '7661cf', '62c4d6', '8c76e8', '7dd3a8'])

  let body = pixels(img)

  // aurora: a slow wave through narrow curtains
  const cols = Array.from({ length: 40 }, () => new Map())
  for (const [k, c] of aurora) cols[((k % 1000) / 8) | 0].set(k, c)
  const wave = S.raw('0%,100%{transform:translateY(0);opacity:1}25%{transform:translateY(-1px)}50%{transform:translateY(0);opacity:.55}75%{transform:translateY(1px)}', '7s linear infinite')
  cols.forEach((m, i) => { if (m.size) body += g(wave, pixels(m), `animation-delay:${n(-i * 0.42)}s`) })

  const twinkle = S.raw('0%,100%{opacity:1}50%{opacity:.15}', '4s steps(4) infinite')
  const groups = Array.from({ length: 5 }, () => new Map())
  for (const [k, c] of stars) groups[(((k % 1000) / 9 | 0) * 7 + ((k / 9000) | 0) * 3) % 5].set(k, c)
  groups.forEach((m, i) => (body += g(twinkle, pixels(m), `animation-delay:${n(-i * 1.3)}s;animation-duration:${3 + i}s`)))

  // one shooting star, now and then
  const shoot = S.raw('0%,62%{transform:translate(0,0);opacity:0}63%{opacity:1}69%{transform:translate(-90px,30px);opacity:0}100%{transform:translate(-90px,30px);opacity:0}', '13s linear infinite', 'opacity:0')
  body += g(shoot, [0, 1, 2, 3, 4, 5].map((i) => rect(236 + i * 3, 22 - i, 3, 1, i ? '#c4b5fd' : '#fff', `opacity="${n(1 - i * 0.16)}"`)).join(''))

  // moonlight slides on the water, row by row
  const rows = {}
  for (const [k, c] of glow) (rows[(k / 1000) | 0] ??= new Map()).set(k, c)
  const ripple = S.raw('0%,100%{transform:translateX(-1px)}50%{transform:translateX(2px)}', '3.6s steps(3) infinite')
  for (const y in rows) body += g(ripple, pixels(rows[y]), `animation-delay:${n(-(y * 0.55) % 3.6)}s`)

  // someone is home
  const puff = S.raw('0%{transform:translate(0,0) scale(.5);opacity:0}15%{opacity:.8}100%{transform:translate(5px,-15px) scale(1.5);opacity:0}', '5s linear infinite', 'opacity:.5')
  for (let i = 0; i < 4; i++) body += g(puff, rect(71.5, 62, 2, 2, '#94a3b8'), `animation-delay:${-i * 1.25}s`)
  const lamp = S.raw('0%,46%,52%,78%,100%{opacity:0}49%{opacity:.5}80%{opacity:.3}', '6s steps(2) infinite', 'opacity:0')
  body += g(lamp, rect(71, 75, 3, 3, '#b45309')) + g(lamp, rect(61, 75, 3, 3, '#b45309'), 'animation-delay:-2.2s')

  body += g(S.raw('0%,50%{opacity:1}50.01%,100%{opacity:0}', '1.1s infinite'), pixels(under))

  // the name lands on springs
  letters.forEach((m, i) => {
    const { s, ease } = baked.drop
    const c = S.raw('0%{transform:translateY(-52px)}100%{transform:none}', `${s}s ${ease} ${n(0.25 + i * 0.11)}s backwards`)
    body += g(c, pixels(m))
  })
  save('banner.svg', W, H, S, body, 'Kayra, full-stack developer and co-founder at VSForce')
}

/* ---------- project scenes ---------- */
const CW = 128, CH = 68
function scene(name, title, sky, ridge, draw) {
  const S = new Sheet()
  let b = ''
  const band = CH / sky.length
  sky.forEach((c, i) => {
    const y = Math.round(i * band)
    b += rect(0, y, CW, CH - y, c)
    if (i) for (let x = i % 2; x < CW; x += 2) b += rect(x, y - 1, 1, 1, c)
  })
  let hill = `M0 ${CH}V56`
  for (let x = 0; x < CW; x += 2) hill += `V${54 + Math.round(2.2 * Math.sin(x / 9 + title.length) + 1.6 * Math.sin(x / 3.7))}h2`
  b += `<path fill="${ridge}" d="${hill}V${CH}z"/>`
  // window
  b += box(11, 7, 108, 43, '#090b1a', 'opacity=".55"') + box(10, 5, 108, 43, '#3a3e78') + box(11, 6, 106, 41, '#10142f')
  b += draw(S)
  b += text(title, 10, 63, 11, '#f5f3ff', 600)
  save(name, CW, CH, S, b, title)
}
const cursor = (x, y) => `<path fill="#090b1a" d="M${x - 1} ${y - 1}h3v1h1v1h1v1h1v1h1v1h1v2h-3v2h-4z"/><path fill="#fff" d="M${x} ${y}h1v1h1v1h1v1h1v1h1v1h-3v1h-1v1h-1z"/>`

// a server that eats the context window gets switched off
scene('scene-mcpxray.svg', 'MCPXray', ['#0b0f24', '#121736', '#1c214c', '#2a2d66'], '#0b0f24', (S) => {
  const D = 9
  let b = ''
  ;[['github', 28], ['postgres', 14], ['browser', 45], ['files', 9]].forEach(([name, w], i) => {
    const y = 10 + i * 9, hog = i === 2
    const bar = S.loop(D, ['transform:scaleX(0)', [0.4 + i * 0.15, 'transform:scaleX(1)', 'soft'], [hog ? 4.6 : 8.2, 'transform:scaleX(0)', 'layout']], 'transform-origin:0 50%')
    b += text(name, 15, y + 4.6, 6.5, '#c4b5fd')
    b += rect(50, y, 47, 5, '#1c214c') + g(bar, rect(50, y, w, 5, hog ? '#fbbf24' : '#8c76e8'))
    b += box(102, y, 11, 5, hog ? '#3a3e78' : '#7dd3a8')
    if (hog) {
      b += g(S.loop(D, ['opacity:1', [4.5, 'opacity:0'], [8.3, 'opacity:1']], 'opacity:1'), box(102, y, 11, 5, '#7dd3a8'))
      b += g(S.loop(D, ['transform:none', [4.4, 'transform:translateX(-6px)', 'pop'], [8.3, 'transform:none', 'pop']], ''), rect(108, y + 1, 4, 3, '#fff'))
    } else b += rect(108, y + 1, 4, 3, '#fff')
  })
  b += g(S.loop(D, ['transform:translate(0,0);opacity:0', [2.6, 'transform:translate(-14px,-12px);opacity:1', 'soft'], [6, 'transform:translate(0,0);opacity:0', 'soft']], 'opacity:0'), cursor(119, 43))
  return b
})

// click a function, see everything that depends on it
scene('scene-howcode.svg', 'HOWCODE', ['#0b1a2b', '#0f2a3a', '#164450', '#2a6b68'], '#081420', (S) => {
  const D = 8
  let b = ''
  const nodes = [[84, 9, 'route'], [84, 18, 'queue'], [84, 27, 'export'], [84, 36, 'test']]
  nodes.forEach(([x, y, name], i) => {
    const line = (c) => rect(46, 26, 12 , 1, c) + rect(58, Math.min(26, y + 3), 1, Math.abs(y + 3 - 26) + 1, c) + rect(58, y + 3, x - 58, 1, c)
    b += line('#28415c')
  })
  nodes.forEach(([x, y, name], i) => {
    const line = rect(46, 26, 12, 1, '#fbbf24') + rect(58, Math.min(26, y + 3), 1, Math.abs(y + 3 - 26) + 1, '#fbbf24') + rect(58, y + 3, x - 58, 1, '#fbbf24')
    const t = 1.9 + i * 0.16
    b += g(S.loop(D, ['opacity:0', [t, 'opacity:1', 'layout'], [7, 'opacity:0', 'layout']], 'opacity:1'), line)
    const pop = S.loop(D, ['transform:scale(1)', [t + 0.1, 'transform:scale(1.14)', 'pop'], [7, 'transform:scale(1)', 'layout']], 'transform-origin:50% 50%')
    const lit = S.loop(D, ['opacity:0', [t + 0.1, 'opacity:1', 'layout'], [7, 'opacity:0', 'layout']], 'opacity:1')
    b += g(pop, box(x, y, 28, 7, '#28415c') + text(name, x + 14, y + 5.4, 6.5, '#d7f5e6', 400, 0.5) + g(lit, box(x, y, 28, 7, '#fbbf24') + text(name, x + 14, y + 5.4, 6.5, '#2b1a02', 400, 0.5)))
  })
  b += g(S.loop(D, ['transform:scale(1)', [1.5, 'transform:scale(.88)', 'layout'], [1.85, 'transform:scale(1)', 'pop']], 'transform-origin:50% 50%'), box(16, 21, 31, 11, '#7dd3a8') + text('parse()', 31.5, 28.8, 7.5, '#06251c', 600, 0.5))
  b += g(S.loop(D, ['transform:translate(18px,12px)', [0.5, 'transform:translate(0,0)', 'soft'], [6.6, 'transform:translate(18px,12px)', 'soft']], ''), cursor(38, 29))
  return b
})

// the selection glides between tables, rows follow it in
scene('scene-db-navigator.svg', 'DB Navigator', ['#241f55', '#3b3480', '#6355b8', '#a78bdc'], '#15123a', (S) => {
  const D = 9
  let b = rect(11, 6, 31, 41, '#191d42')
  b += g(S.loop(D, ['transform:none', [3, 'transform:translateY(11px)'], [6, 'transform:translateY(22px)'], [8.95, 'transform:none']], ''), box(12, 10, 29, 9, '#5b4fc0'))
  ;['users', 'orders', 'items'].forEach((s, i) => (b += text(s, 15.5, 16.6 + i * 11, 6.8, '#ede9fe')))
  const cols = [[46, 12], [62, 26], [92, 21]]
  cols.forEach(([x, w]) => (b += rect(x, 10, w, 3, '#4a4f90')))
  const ink = ['#62c4d6', '#c4b5fd', '#7dd3a8']
  for (let p = 0; p < 3; p++) for (let r = 0; r < 4; r++) {
    const t = p * 3 + 0.12 + r * 0.08
    const c = S.loop(D, ['transform:translateY(4px);opacity:0', [t, 'transform:none;opacity:1', 'layout'], [p * 3 + 2.75, 'transform:none;opacity:0', 'layout'], [p * 3 + 2.98 > 8.9 ? 8.97 : p * 3 + 2.98, 'transform:translateY(4px);opacity:0', 'layout']], `opacity:${p ? 0 : 1}`)
    b += g(c, cols.map(([x, w], i) => rect(x, 17 + r * 7, Math.max(4, w - ((r * 5 + p * 7 + i * 3) % 11)), 3, ink[(i + p) % 3])).join(''))
  }
  for (let r = 0; r < 3; r++) b += rect(46, 21.5 + r * 7, 68, 0.5, '#2a2d66')
  return b
})

// unused lines leave, the rest closes the gap
scene('scene-deadwood.svg', 'Deadwood', ['#4a3f8f', '#8a5fae', '#d9828f', '#f7b77e'], '#231a3d', (S) => {
  const D = 8.5
  const lines = [[[0, 14, 0], [16, 22, 1], [40, 16, 2]], [[0, 14, 0], [16, 30, 1], [48, 12, 2]], [[0, 18, 0], [20, 14, 3]], [[5, 24, 1], [31, 18, 2]], [[5, 36, 1], [43, 9, 3]], [[0, 6, 3]]]
  const ink = ['#c084fc', '#ede9fe', '#7dd3a8', '#62c4d6']
  let b = '', gone = 0
  lines.forEach((segs, i) => {
    const y = 10 + i * 6
    const dead = i === 1 || i === 4
    const row = rect(15, y, 2, 3, '#3a3e78') + segs.map(([x, w, c]) => rect(22 + x, y, w, 3, ink[c])).join('')
    if (dead) {
      const t = 2.5 + gone * 0.18
      const cls = S.loop(D, ['transform:none;opacity:1', [t, 'transform:translateX(26px);opacity:0', 'layout'], [7.6, 'transform:none;opacity:1', 'layout']], 'opacity:1')
      const strike = S.loop(D, ['transform:scaleX(0)', [1.1 + gone * 0.18, 'transform:scaleX(1)', 'layout'], [7, 'transform:scaleX(0)', 'layout']], 'transform-origin:0 50%')
      b += g(cls, row + g(strike, rect(20, y - 1, 66, 5, '#e5484d', 'opacity=".45"') + rect(20, y + 1, 66, 1, '#ff8a8a')))
      gone++
    } else if (gone) b += g(S.loop(D, ['transform:none', [3.1 + i * 0.05, `transform:translateY(${-6 * gone}px)`, 'layout'], [7.3, 'transform:none', 'layout']], ''), row)
    else b += row
  })
  const skull = ['.#######.', '#########', '#..###..#', '#..###..#', '####.####', '.#######.', '..#.#.#..']
  const m = new Map()
  skull.forEach((r, y) => [...r].forEach((c, x) => { if (c === '#') m.set((19 + y) * 1000 + 96 + x, 'f5f3ff') }))
  b += g(S.loop(D, ['transform:scale(0)', [2.7, 'transform:scale(1.5)', 'pop'], [7, 'transform:scale(0)', 'layout']], 'transform-origin:50% 50%;transform:scale(1.5)'), pixels(m))
  return b
})

/* ---------- stack: a dock that magnifies under a passing cursor ---------- */
{
  const S = new Sheet()
  const W = 320, H = 50, D = 14, size = 15, gap = 6.5
  const stack = [['TypeScript', 'siTypescript', '#4f9bea'], ['JavaScript', 'siJavascript', '#f7df1e'], ['Node.js', 'siNodedotjs', '#7cc56b'], ['Python', 'siPython', '#6fb1e8'], ['Rust', 'siRust', '#f3b48b'], ['PHP', 'siPhp', '#a3a7e6'], ['Laravel', 'siLaravel', '#ff6257'], ['React', 'siReact', '#61dafb'], ['Next.js', 'siNextdotjs', '#ffffff'], ['Docker', 'siDocker', '#4aa8f5'], ['MySQL', 'siMysql', '#7fb8d9'], ['PostgreSQL', 'siPostgresql', '#8ea6f5'], ['SQLite', 'siSqlite', '#6cc4ea']]
  const N = stack.length, span = N * size + (N - 1) * gap, x0 = (W - span) / 2
  const base = stack.map((_, i) => x0 + size / 2 + i * (size + gap))
  const K = 84
  // out and back, resting off the dock at each end
  const mouse = (u) => { const p = u < 0.5 ? u * 2 : 2 - u * 2; const e = p * p * (3 - 2 * p); return x0 - 46 + e * (span + 92) }
  const at = (u) => {
    const mx = mouse(u)
    const s = base.map((x) => 1 + 0.6 * Math.exp(-(((x - mx) / 25) ** 2)))
    const w = s.map((v) => v * size)
    let x = W / 2 - (w.reduce((a, c) => a + c, 0) + gap * (N - 1)) / 2
    return s.map((v, i) => { const c = x + w[i] / 2; x += w[i] + gap; return { v, dx: c - base[i], near: Math.abs(base[i] - mx) } })
  }
  const frames = Array.from({ length: K + 1 }, (_, k) => at(k / K))
  let b = box(0, 0, W, H, '#121736')
  for (let i = 0; i < 26; i++) b += rect((i * 97 + 13) % W, (i * 31 + 5) % 27, 1, 1, i % 3 ? '#454988' : '#c4b5fd')
  b += rect(0, H - 9, W, 8, '#0b0f24') + rect(1, H - 1, W - 2, 1, '#0b0f24') + rect(0, H - 9, W, 1, '#3a3e78')
  stack.forEach(([name, icon, color], i) => {
    const kf = (f) => frames.map((fr, k) => `${n((k / K) * 100)}%{${f(fr[i])}}`).join('')
    const move = S.raw(kf((a) => `transform:translateX(${n(a.dx)}px) scale(${n(a.v)})`), `${D}s linear infinite`, 'transform-origin:50% 100%')
    const y = H - 12 - size, x = base[i] - size / 2
    // labels need finer steps than the icons, but only around the moment they show
    const fine = Array.from({ length: 421 }, (_, k) => [k / 420, at(k / 420)[i]]).map(([u, a]) => [u, a.dx, a.near < 7 ? 1 : a.near < 10.5 ? (10.5 - a.near) / 3.5 : 0])
    const shown = fine.filter((f, k) => k === 0 || k === 420 || f[2] || fine[k - 1][2] || fine[k + 1][2])
    const tag = S.raw(shown.map(([u, dx, o]) => `${n(u * 100)}%{opacity:${n(o)};transform:translateX(${n(dx)}px)}`).join(''), `${D}s linear infinite`, 'opacity:0')
    b += g(move, `<path fill="#252857" d="M${n(x + 1)} ${y}h${size - 2}v1h1v${size - 2}h-1v1h${2 - size}v-1h-1v${2 - size}h1z"/><path shape-rendering="auto" fill="${color}" transform="translate(${n(x + 3)} ${y + 3}) scale(.375)" d="${si[icon].path}"/>`)
    b += g(tag, text(name, base[i], 10, 8.5, '#f5f3ff', 600, 0.5))
  })
  save('stack.svg', W, H, S, b, stack.map((s) => s[0]).join(', '))
}
