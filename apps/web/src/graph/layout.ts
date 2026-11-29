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

// 把一組大小不同的圓（球）排得緊湊又互不重疊：先用互斥排出大致的位置，再把重疊的推開，最後以中心為原點。
// 回傳每個的中心與整組外圍的半徑
function pack(items: { id: string; radius: number }[], depth: boolean, gap: number) {
  const average = items.reduce((sum, item) => sum + item.radius, 0) / Math.max(items.length, 1)
  const centers = layoutGraph(
    items.map(({ id }) => ({ id })),
    [],
    200,
    depth,
    GRAVITY,
    Math.max(average * 2, 1),
  )
  const radius = new Map(items.map((item) => [item.id, item.radius]))
  const ids = items.map((item) => item.id)
  for (let step = 0; step < 300; step++) {
    let moved = false
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const a = centers.get(ids[i])!
        const b = centers.get(ids[j])!
        const want = radius.get(ids[i])! + radius.get(ids[j])! + gap
        let vx = b.x - a.x
        let vy = b.y - a.y
        let vz = b.z - a.z
        let dist = Math.hypot(vx, vy, vz)
        if (dist >= want) continue
        if (dist < 0.01) {
          vx = 1
          vy = 0
          vz = 0
          dist = 1
        }
        const push = (want - dist) / 2 / dist
        a.x -= vx * push
        a.y -= vy * push
        a.z -= vz * push
        b.x += vx * push
        b.y += vy * push
        b.z += vz * push
        moved = true
      }
    }
    // 推開之後往中心收一點，整組才不會越推越散
    for (const p of centers.values()) {
      p.x *= 0.99
      p.y *= 0.99
      p.z *= 0.99
    }
    if (!moved && step > 20) break
  }
  const c = { x: 0, y: 0, z: 0 }
  for (const p of centers.values()) {
    c.x += p.x / centers.size
    c.y += p.y / centers.size
    c.z += p.z / centers.size
  }
  let outer = 0
  for (const [id, p] of centers) {
    p.x -= c.x
    p.y -= c.y
    p.z -= c.z
    outer = Math.max(outer, Math.hypot(p.x, p.y, p.z) + radius.get(id)!)
  }
  return { centers, radius: outer }
}

// 一塊一塊的星系：先各自排好每個星系（只看星系裡面的連線），再把同一個大分區的星系排在一起，最後把各大分區排開。
// 跨星系的連線照樣畫，但不參與排版，所以不會把全部拉成一團。
// 回傳每個節點的位置，另外加上每個大分區名稱的位置（key 是 r:<分區>，在那一區的上緣）
export function layoutClusters(
  nodes: LayoutNode[],
  edges: LayoutEdge[],
  clusterOf: Map<string, string>,
  regionOf: Map<string, string>,
  depth = false,
  spacing = SPACING,
): Map<string, Point3> {
  const members = new Map<string, LayoutNode[]>()
  for (const node of nodes) {
    const cluster = clusterOf.get(node.id) ?? node.id
    if (!members.has(cluster)) members.set(cluster, [])
    members.get(cluster)!.push(node)
  }
  // 各星系自己排，排完以自己的中心為原點，並記下半徑
  const local = new Map<string, { points: Map<string, Point3>; radius: number }>()
  for (const [cluster, list] of members) {
    const ids = new Set(list.map((node) => node.id))
    const inner = edges.filter((edge) => ids.has(edge.source) && ids.has(edge.target))
    const points = layoutGraph(list, inner, undefined, depth, GRAVITY, spacing)
    const c = { x: 0, y: 0, z: 0 }
    for (const p of points.values()) {
      c.x += p.x / points.size
      c.y += p.y / points.size
      c.z += p.z / points.size
    }
    let radius = 0
    for (const [id, p] of points) {
      const q = { x: p.x - c.x, y: p.y - c.y, z: p.z - c.z }
      points.set(id, q)
      radius = Math.max(radius, Math.hypot(q.x, q.y, q.z))
    }
    local.set(cluster, { points, radius: radius + spacing * 0.5 })
  }

  // 同一大分區的星系排在一起。星系與大分區一律排在同一個平面上（像一張星系圖），只有星系內部是立體的：
  // 星系若也散在球裡，立體視角投影到畫面上會前後疊在一起，又看不出一塊一塊
  const groups = new Map<string, string[]>()
  for (const cluster of members.keys()) {
    const region = regionOf.get(cluster) ?? ''
    if (!groups.has(region)) groups.set(region, [])
    groups.get(region)!.push(cluster)
  }
  const inRegion = new Map<string, ReturnType<typeof pack>>()
  for (const [region, list] of groups) {
    inRegion.set(region, pack(list.map((id) => ({ id, radius: local.get(id)!.radius })), false, spacing * 1.5))
  }
  // 各大分區之間留更大的空隙
  const regions = pack(
    [...inRegion].map(([id, packed]) => ({ id, radius: packed.radius })),
    false,
    spacing * 4,
  )

  // 平面：星系圖就是畫面的平面。立體：星系圖平放成水平的圓盤（x–z），自轉時像轉盤一樣繞著轉，不會轉成側面一條線；
  // 大分區的名稱浮在那一區的上方
  // 立體時每個大分區、每個星系各有自己的高度（固定的錯落，不是亂數），圓盤不會是一張平板，轉起來有前後上下的層次
  const stagger = (index: number, ratio: number) => (((index + 1) * ratio) % 1) - 0.5
  const out = new Map<string, Point3>()
  let regionIndex = 0
  for (const [region, packed] of inRegion) {
    const base = regions.centers.get(region)!
    const regionLift = depth ? stagger(regionIndex++, 0.618) * regions.radius * 0.35 : 0
    let top = Infinity
    let high = Infinity
    let clusterIndex = 0
    for (const [cluster, c] of packed.centers) {
      const { points, radius } = local.get(cluster)!
      top = Math.min(top, c.y - radius)
      const lift = regionLift + (depth ? stagger(clusterIndex++, 0.382) * packed.radius * 0.9 : 0)
      high = Math.min(high, lift - radius)
      const at = { x: base.x + c.x, y: base.y + c.y }
      for (const [id, p] of points) out.set(id, depth ? { x: at.x + p.x, y: lift + p.y, z: at.y + p.z } : { x: at.x + p.x, y: at.y + p.y, z: 0 })
    }
    out.set(`r:${region}`, depth ? { x: base.x, y: Math.min(high, regionLift) - spacing, z: base.y } : { x: base.x, y: base.y + top - spacing * 0.4, z: 0 })
  }
  return out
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
