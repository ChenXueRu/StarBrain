// 宇宙背景：星點與星雲散在一顆包住鏡頭的球上，跟著視角轉動。結果固定，不用亂數
import { rotate } from './camera'
import type { Vec3 } from './camera'

type Cloud = Vec3 & { size: number; color: string }
export type Sky = {
  // 每顆星 6 個數字：x, y, z, 大小, 亮度, 色調（0 白、1 藍、2 暖）
  stars: Float32Array
  clouds: Cloud[]
}

const TINTS = ['#ffffff', '#b9c8ff', '#ffe2b8']
const CLOUD_COLORS = ['90, 80, 200', '40, 130, 150', '150, 70, 150', '60, 90, 190']

// 固定種子的亂數
function mulberry(seed: number) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function direction(random: () => number): Vec3 {
  const u = random() * 2 - 1
  const angle = random() * Math.PI * 2
  const ring = Math.sqrt(1 - u * u)
  return { x: Math.cos(angle) * ring, y: u, z: Math.sin(angle) * ring }
}

export function makeSky(count = 1800, cloudCount = 14): Sky {
  const random = mulberry(20261115)
  const stars = new Float32Array(count * 6)
  for (let i = 0; i < count; i++) {
    const { x, y, z } = direction(random)
    const bright = random()
    // 大多數是暗的小星，少數又大又亮
    stars.set([x, y, z, 0.6 + bright * bright * 1.6, 0.25 + bright * 0.75, random() < 0.6 ? 0 : random() < 0.6 ? 1 : 2], i * 6)
  }
  const clouds = Array.from({ length: cloudCount }, (_, i) => ({
    ...direction(random),
    size: 0.35 + random() * 0.4,
    color: CLOUD_COLORS[i % CLOUD_COLORS.length],
  }))
  return { stars, clouds }
}

// 畫到 canvas 上；width／height 是 CSS 像素（呼叫的人已經處理好裝置像素比）
export function drawSky(ctx: CanvasRenderingContext2D, width: number, height: number, sky: Sky, yaw: number, pitch: number) {
  ctx.clearRect(0, 0, width, height)
  const cx = width / 2
  const cy = height / 2
  const focal = Math.max(width, height) * 0.8

  const maxRadius = Math.max(width, height) * 0.55
  for (const cloud of sky.clouds) {
    const p = rotate(cloud, yaw, pitch)
    if (p.z < 0.25) continue
    const x = cx + (p.x / p.z) * focal
    const y = cy + (p.y / p.z) * focal
    const radius = Math.min((cloud.size / p.z) * focal, maxRadius)
    if (x + radius < 0 || x - radius > width || y + radius < 0 || y - radius > height) continue
    // 接近畫面邊界（快轉到背面）時淡出，不會突然消失
    const alpha = 0.13 * Math.min(1, (p.z - 0.25) / 0.35)
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius)
    gradient.addColorStop(0, `rgba(${cloud.color}, ${alpha})`)
    gradient.addColorStop(1, `rgba(${cloud.color}, 0)`)
    const rx = Math.max(0, x - radius)
    const ry = Math.max(0, y - radius)
    const rw = Math.min(width, x + radius) - rx
    const rh = Math.min(height, y + radius) - ry
    if (rw <= 0 || rh <= 0) continue
    ctx.fillStyle = gradient
    ctx.fillRect(rx, ry, rw, rh)
  }

  const { stars } = sky
  const point = { x: 0, y: 0, z: 0 }
  for (let tint = 0; tint < TINTS.length; tint++) {
    ctx.fillStyle = TINTS[tint]
    for (let i = 0; i < stars.length; i += 6) {
      if (stars[i + 5] !== tint) continue
      point.x = stars[i]
      point.y = stars[i + 1]
      point.z = stars[i + 2]
      const p = rotate(point, yaw, pitch)
      if (p.z < 0.1) continue
      const x = cx + (p.x / p.z) * focal
      const y = cy + (p.y / p.z) * focal
      if (x < 0 || x > width || y < 0 || y > height) continue
      const size = stars[i + 3]
      ctx.globalAlpha = stars[i + 4]
      if (size < 1.4) ctx.fillRect(x, y, size, size)
      else {
        ctx.beginPath()
        ctx.arc(x, y, size / 2, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }
  ctx.globalAlpha = 1
}
