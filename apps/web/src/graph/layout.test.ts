import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fitView, layoutClusters, layoutGraph, SPACING } from './layout'

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y)

test('layoutGraph：結果固定，有連線的節點比沒連線的靠近，節點不會疊在一起', () => {
  const nodes = ['a', 'b', 'c', 'hub', 'far1', 'far2', 'far3'].map((id) => ({ id }))
  const edges = ['a', 'b', 'c'].map((id) => ({ source: id, target: 'hub' }))
  const first = layoutGraph(nodes, edges)
  const second = layoutGraph(nodes, edges)
  assert.deepEqual([...first], [...second])

  const hub = first.get('hub')!
  const near = Math.max(...['a', 'b', 'c'].map((id) => dist(first.get(id)!, hub)))
  const far = Math.min(...['far1', 'far2', 'far3'].map((id) => dist(first.get(id)!, hub)))
  assert.ok(near < far, `連線的 ${near} 應該比沒連線的 ${far} 近`)

  const points = [...first.values()]
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) assert.ok(dist(points[i], points[j]) > SPACING / 4)
  }
  for (const point of points) assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y))
})

test('layoutGraph：空的、單一節點、連到不存在節點的連線都不會壞', () => {
  assert.equal(layoutGraph([], []).size, 0)
  const one = layoutGraph([{ id: 'x' }], [{ source: 'x', target: 'nope' }, { source: 'x', target: 'x' }])
  assert.ok(Number.isFinite(one.get('x')!.x))
})

test('layoutClusters：星系互不重疊，跨星系的連線不會把星系拉在一起，同一大分區的星系比較近', () => {
  // 四個星系，每個是一個中心加三顆星；A、B 屬同一區，C、D 屬另一區；A 和 D 之間有很多跨星系的連線
  const clusters = ['A', 'B', 'C', 'D']
  const nodes = clusters.flatMap((c) => [c, `${c}1`, `${c}2`, `${c}3`].map((id) => ({ id })))
  const clusterOf = new Map(clusters.flatMap((c) => [1, 2, 3].map((i) => [`${c}${i}`, c] as const)))
  const regionOf = new Map([
    ['A', 'x'],
    ['B', 'x'],
    ['C', 'y'],
    ['D', 'y'],
  ])
  const edges = [
    ...[...clusterOf].map(([id, c]) => ({ source: id, target: c })),
    ...[1, 2, 3].flatMap((i) => [1, 2, 3].map((j) => ({ source: `A${i}`, target: `D${j}` }))),
  ]
  for (const depth of [false, true]) {
    const points = layoutClusters(nodes, edges, clusterOf, regionOf, depth)
    assert.deepEqual([...points], [...layoutClusters(nodes, edges, clusterOf, regionOf, depth)])
    const d3 = (a: string, b: string) => {
      const p = points.get(a)!
      const q = points.get(b)!
      return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z)
    }
    // 每顆星離自己的星系中心，比離別的星系中心近
    for (const [id, own] of clusterOf) for (const other of clusters) if (other !== own) assert.ok(d3(id, own) < d3(id, other), `${id} 應該靠近 ${own}`)
    assert.ok(d3('A', 'B') < d3('A', 'D'), '同一區的星系比較近')
    assert.ok(points.has('r:x') && points.has('r:y'))
  }
})

test('fitView：所有節點都落在畫面內；沒有節點時置中', () => {
  const points = [{ x: -500, y: -100 }, { x: 700, y: 300 }]
  const view = fitView(points, 800, 600)
  for (const point of points) {
    const sx = point.x * view.k + view.x
    const sy = point.y * view.k + view.y
    assert.ok(sx >= 0 && sx <= 800 && sy >= 0 && sy <= 600)
  }
  assert.deepEqual(fitView([], 800, 600), { k: 1, x: 400, y: 300 })

  // 縮到最小倍率還放不下：對準節點的平均位置，離群的節點不會把主要的一群拉出畫面
  const cluster = [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 0, y: 20 }, { x: 3980, y: 0 }]
  const clamped = fitView(cluster, 400, 400, 40, 0.5)
  assert.equal(clamped.k, 0.5)
  assert.equal(clamped.x, 200 - 1000 * 0.5)
})
