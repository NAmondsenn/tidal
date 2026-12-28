/**
 * The burst as a finished island gives way to the next: blocks in the old island's colours and confetti in the new one's, thrown
 * out from a point and falling away, drawn on a canvas over the whole page. Colours by island, in the island table's order.
 */
const COLOURS: readonly (readonly string[])[] = [
  ['#f3dda4', '#e2c37d', '#6cc26a', '#ff8a5c'],
  ['#4fb85a', '#2f8f46', '#8ddc6f', '#5cc6ea'],
  ['#f0c566', '#d99b3b', '#fbe3a1', '#3fa7c9'],
  ['#ffffff', '#d6ecfa', '#8fd0f5', '#5aa9e6'],
  ['#ff9ecb', '#ff6fae', '#ffd84f', '#8fe0ff'],
  ['#ff6a2b', '#ffb02e', '#8a3b2e', '#4a3a3f'],
  ['#e5484d', '#ffffff', '#b98cf0', '#7fd48a'],
  ['#cfe6ff', '#b7a6ff', '#ffe08a', '#ffffff'],
  ['#7a4fd1', '#b388ff', '#3c2a63', '#66f0c8'],
  ['#f2c94c', '#ffe9a3', '#4fc3ff', '#ffffff'],
]

const LIFE_S = 3.2
const GRAVITY = 900

interface Bit {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  long: number
  turn: number
  spin: number
  colour: string
  life: number
}

function bits(x: number, y: number, finished: number): Bit[] {
  const make = (colours: readonly string[], count: number, speed: number, size: number, long: number): Bit[] =>
    Array.from({ length: count }, () => {
      const angle = Math.random() * Math.PI * 2
      const v = speed * (0.25 + 0.75 * Math.random())
      return {
        x,
        y,
        vx: Math.cos(angle) * v,
        vy: Math.sin(angle) * v - speed * 0.35,
        size: size * (0.6 + 0.8 * Math.random()),
        long,
        turn: Math.random() * Math.PI,
        spin: (Math.random() - 0.5) * 14,
        colour: colours[Math.floor(Math.random() * colours.length)],
        life: LIFE_S * (0.55 + 0.45 * Math.random()),
      }
    })
  return [...make(COLOURS[finished], 46, 720, 15, 1), ...make(COLOURS[finished + 1], 130, 980, 7, 1.8)]
}

/** Plays the burst on `canvas` from (x, y) in the window, after island `finished`. Returns what stops it. */
export function playBurst(canvas: HTMLCanvasElement, x: number, y: number, finished: number): () => void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return () => {}
  const w = window.innerWidth
  const h = window.innerHeight
  const ratio = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = w * ratio
  canvas.height = h * ratio
  ctx.scale(ratio, ratio)
  const all = bits(x, y, finished)
  let last = performance.now()
  let age = 0
  let frame = requestAnimationFrame(function draw(now) {
    // A slow frame is a short step, so nothing leaps across the page.
    const dt = Math.min(0.05, Math.max(0, now - last) / 1000)
    last = now
    age += dt
    ctx.clearRect(0, 0, w, h)
    for (const b of all) {
      if (age > b.life) continue
      const drag = Math.exp(-1.6 * dt)
      b.vx *= drag
      b.vy = b.vy * drag + GRAVITY * dt
      b.x += b.vx * dt
      b.y += b.vy * dt
      b.turn += b.spin * dt
      ctx.save()
      ctx.globalAlpha = Math.min(1, (b.life - age) / 0.6)
      ctx.translate(b.x, b.y)
      ctx.rotate(b.turn)
      ctx.fillStyle = b.colour
      ctx.fillRect(-b.size / 2, (-b.size * b.long) / 2, b.size, b.size * b.long)
      ctx.restore()
    }
    if (age < LIFE_S) frame = requestAnimationFrame(draw)
    else ctx.clearRect(0, 0, w, h)
  })
  return () => cancelAnimationFrame(frame)
}
