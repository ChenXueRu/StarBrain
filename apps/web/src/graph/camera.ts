// 3D 視角的投影：鏡頭繞著圖的中心轉，z 越大離鏡頭越遠

export type Vec3 = { x: number; y: number; z: number }

// 先繞垂直軸轉 yaw（左右），再繞水平軸轉 pitch（上下）
export function rotate(p: Vec3, yaw: number, pitch: number): Vec3 {
  const cy = Math.cos(yaw)
  const sy = Math.sin(yaw)
  const x = p.x * cy + p.z * sy
  const depth = -p.x * sy + p.z * cy
  const cp = Math.cos(pitch)
  const sp = Math.sin(pitch)
  return { x, y: p.y * cp - depth * sp, z: p.y * sp + depth * cp }
}

// 透視的放大倍率：在中心（z = 0）是 1，近的大於 1、遠的小於 1；貼到鏡頭前也不會無限放大
export function perspective(z: number, focal: number): number {
  return focal / Math.max(focal + z, focal * 0.25)
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
// 0 → 1 的緩進緩出
export const ease = (t: number) => t * t * (3 - 2 * t)
