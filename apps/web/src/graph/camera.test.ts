import assert from 'node:assert/strict'
import { test } from 'node:test'
import { perspective, rotate } from './camera'
import { layoutGraph } from './layout'

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} 應該等於 ${b}`)

test('rotate：不轉時不變；轉動不改變到中心的距離；往右拖（yaw 變小）時前面的點往右', () => {
  const p = { x: 3, y: -4, z: 12 }
  assert.deepEqual(rotate(p, 0, 0), p)
  const r = rotate(p, 0.7, -0.4)
  near(Math.hypot(r.x, r.y, r.z), 13)
  // z 是負的代表在前面
  assert.ok(rotate({ x: 0, y: 0, z: -10 }, -0.1, 0).x > 0)
  assert.ok(rotate({ x: 0, y: 0, z: -10 }, 0, 0.1).y > 0)
})

test('perspective：中心是 1，近的放大、遠的縮小，貼到鏡頭前不會爆掉', () => {
  assert.equal(perspective(0, 700), 1)
  assert.ok(perspective(-200, 700) > 1)
  assert.ok(perspective(200, 700) < 1)
  assert.equal(perspective(-5000, 700), 4)
})

test('layoutGraph：立體排版有深度、結果固定；平面排版的 z 都是 0', () => {
  const nodes = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id }))
  const edges = [{ source: 'a', target: 'b' }]
  const deep = layoutGraph(nodes, edges, undefined, true)
  assert.deepEqual([...deep], [...layoutGraph(nodes, edges, undefined, true)])
  assert.ok([...deep.values()].some((p) => Math.abs(p.z) > 10))
  assert.ok([...deep.values()].every((p) => Number.isFinite(p.x + p.y + p.z)))
  assert.ok([...layoutGraph(nodes, edges).values()].every((p) => p.z === 0))
})
