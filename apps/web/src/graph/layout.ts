// 關聯圖的排版：力導向（互斥 + 連線相吸 + 向中心的引力），結果固定——同一份資料每次排出來都一樣

export type LayoutNode = { id: string }
export type LayoutEdge = { source: string; target: string }
export type Point = { x: number; y: number }
export type Point3 = Point & { z: number }

// 節點之間理想的距離（世界座標）
export const SPACING = 90
export const GRAVITY = 2

// 由 id 算出固定的起始位置，不用亂數，重新整理後圖不會跳來跳去
function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0) / 4294967296
}

// depth：排成立體的（給 3D 視角用）；否則 z 一律是 0。gravity：向中心的引力，越小圖散得越開；spacing：節點之間理想的距離
export function layoutGraph(
  nodes: LayoutNode[],
  edges: LayoutEdge[],
  iterations = nodes.length > 400 ? 150 : 300,
  depth = false,
  gravity = GRAVITY,
  spacing = SPACING,
): Map<string, Point3> {
  const n = nodes.length
  const index = new Map(nodes.map((node, i) => [node.id, i]))
  const xs = new Float64Array(n)
  const ys = new Float64Array(n)
  const zs = new Float64Array(n)
  const spread = spacing * Math.sqrt(Math.max(n, 1))
  nodes.forEach((node, i) => {
    const angle = hash(node.id) * Math.PI * 2
    const radius = Math.sqrt(hash(`${node.id}#r`)) * spread
    // 立體時起始位置散在球裡面：u 是高度，同一高度的圓半徑是 √(1 − u²)
    const u = depth ? hash(`${node.id}#z`) * 2 - 1 : 0
    const ring = Math.sqrt(1 - u * u)
    xs[i] = Math.cos(angle) * radius * ring
    ys[i] = Math.sin(angle) * radius * ring
    zs[i] = u * radius
  })
  const links = edges
    .map((edge) => [index.get(edge.source), index.get(edge.target)] as const)
    .filter((pair): pair is readonly [number, number] => pair[0] !== undefined && pair[1] !== undefined && pair[0] !== pair[1])

  const dx = new Float64Array(n)
  const dy = new Float64Array(n)
  const dz = new Float64Array(n)
  for (let step = 0; step < iterations; step++) {
    dx.fill(0)
    dy.fill(0)
    dz.fill(0)
    // 互斥：每一對節點互相推開
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let vx = xs[i] - xs[j]
        let vy = ys[i] - ys[j]
        const vz = zs[i] - zs[j]
        let dist2 = vx * vx + vy * vy + vz * vz
        if (dist2 < 0.01) {
          // 疊在一起時往固定方向分開
          vx = (i % 2 === 0 ? 1 : -1) * 0.1
          vy = 0.1
          dist2 = 0.02
        }
        const force = (spacing * spacing) / dist2
        dx[i] += vx * force
        dy[i] += vy * force
        dz[i] += vz * force
        dx[j] -= vx * force
        dy[j] -= vy * force
        dz[j] -= vz * force
      }
    }
    // 相吸：有連線的節點互相拉近
    for (const [a, b] of links) {
      const vx = xs[a] - xs[b]
      const vy = ys[a] - ys[b]
      const vz = zs[a] - zs[b]
      const dist = Math.sqrt(vx * vx + vy * vy + vz * vz)
      const force = dist / spacing
      dx[a] -= vx * force
      dy[a] -= vy * force
      dz[a] -= vz * force
      dx[b] += vx * force
      dy[b] += vy * force
      dz[b] += vz * force
    }
    // 每一步最多移動的距離逐漸變小，最後停下來
    const limit = spacing * (1 - step / iterations)
    for (let i = 0; i < n; i++) {
      // 向中心的引力：沒有連線的節點才不會飄走，互不相連的幾群也才不會離得太遠，手機的小畫面放得下
      dx[i] -= xs[i] * gravity
      dy[i] -= ys[i] * gravity
      dz[i] -= zs[i] * gravity
      const move = Math.sqrt(dx[i] * dx[i] + dy[i] * dy[i] + dz[i] * dz[i])
      if (move === 0) continue
      const scale = Math.min(move, limit) / move
      xs[i] += dx[i] * scale
      ys[i] += dy[i] * scale
      zs[i] += dz[i] * scale
    }
  }
  return new Map(nodes.map((node, i) => [node.id, { x: xs[i], y: ys[i], z: zs[i] }]))
}

// 把所有節點放進畫面：回傳縮放倍率與位移（畫面座標 = 世界座標 × k + 位移）。
// minK：最小的縮放倍率；圖太大、縮到這個倍率還放不下時，就以圖的中心為準，其餘靠拖曳
export function fitView(points: Iterable<Point>, width: number, height: number, padding = 60, minK = 0.15) {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let sumX = 0
  let sumY = 0
  let count = 0
  for (const point of points) {
    sumX += point.x
    sumY += point.y
    count++
    minX = Math.min(minX, point.x)
    minY = Math.min(minY, point.y)
    maxX = Math.max(maxX, point.x)
    maxY = Math.max(maxY, point.y)
  }
  if (minX === Infinity) return { k: 1, x: width / 2, y: height / 2 }
  const spanX = Math.max(maxX - minX, 1)
  const spanY = Math.max(maxY - minY, 1)
  const natural = Math.min((width - padding * 2) / spanX, (height - padding * 2) / spanY)
  const k = Math.min(1.5, Math.max(minK, natural))
  // 放不下時對準節點最密的地方（平均位置），不要被一兩個離群的節點拉偏
  const [cx, cy] = natural < minK ? [sumX / count, sumY / count] : [(minX + maxX) / 2, (minY + maxY) / 2]
  return { k, x: width / 2 - cx * k, y: height / 2 - cy * k }
}
