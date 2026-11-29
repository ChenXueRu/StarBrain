import { Compass, Maximize, Minus, Plus } from 'lucide-react'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { getGraph } from '../api'
import type { Graph } from '../api'
import { clamp, ease, lerp, perspective, rotate } from '../graph/camera'
import { GRAVITY, SPACING, fitView, layoutClusters, layoutGraph } from '../graph/layout'
import type { Point, Point3 } from '../graph/layout'
import { drawSky, makeSky } from '../graph/sky'
import '../graph/graph.css'
import { prefetchStar, rememberStars } from '../starCache'

type Props = {
  refreshKey: number
  // 目前打開的事件：它和相連的事件會被標出來
  selectedStarId: string | null
  onOpenStar: (id: string) => void
  // 選了概念之後，可以直接比較它底下的事件（匯入的宇宙沒有）
  onCompareConcept?: (id: string) => void
  // 打開概念頁：這個概念底下的事依時間排好（匯入的宇宙沒有）
  onOpenConcept?: (id: string) => void
  // 匯入的宇宙：選了主題之後，可直接打開該主題的條目清單閱讀
  onOpenTopic?: (id: string) => void
  // 匯入的唯讀宇宙：直接畫這份資料，不向伺服器抓我的事件
  data?: Graph
  legend?: { key: '' | 'lit' | 'warn'; label: string }[]
  // 星體之間的距離放大幾倍（節點多的宇宙拉開一點）
  spread?: number
}

const MY_LEGEND: NonNullable<Props['legend']> = [
  { key: 'lit', label: '有成功產出' },
  { key: '', label: '還沒有' },
  { key: 'warn', label: '快思考失敗過' },
]

type View = { k: number; x: number; y: number }
// 立體的視角：繞著圖的中心轉，k 是遠近，x／y 是整張圖在畫面上平移了多少
type Orbit = { yaw: number; pitch: number; k: number; x: number; y: number }
type Mode = '2d' | '3d'
// 每個節點在畫面上的位置，用來決定哪些名稱放得下
// text：名稱在畫面上的縮放（星體的名稱長得比星體慢）
type Placed = { el: SVGGElement; x: number; y: number; scale: number; text: number; star: boolean; region: boolean; len: number; r: number; near: number }

const MIN_K = 0.06
const MAX_K = 4
// 自動全覽最小只縮到這個倍率，再小概念會疊在一起
const FAR_K = 0.55
// 比全覽放大到這個倍數以上，才顯示事件的名稱；立體視角放大到這個倍數以上，拖曳就改成平移
const LABEL_ZOOM = 1.3
// 跳到主題時放大到全覽的幾倍
const FOCUS_ZOOM = 3.2
const LABEL_MAX = 14
const CONCEPT_MAX = 12
const MODE_KEY = 'starbrain.graphMode'
const HOME: Orbit = { yaw: 0.5, pitch: 0.28, k: 1, x: 0, y: 0 }
// 上方留給工具列與圖例，下方留給輸入框
const TOP = 110
const BOTTOM = 150
// 立體視角沒人操作時慢慢自轉（每毫秒轉的弧度，大約 90 秒一圈）
const SPIN = 0.00007
const SWITCH_MS = 700
const FLY_MS = 650
const sky = makeSky()

const clip = (text: string, max: number) => {
  const chars = Array.from(text)
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : text
}

function readMode(): Mode {
  try {
    return localStorage.getItem(MODE_KEY) === '2d' ? '2d' : '3d'
  } catch {
    return '3d'
  }
}

// 角度換到 -π～π，轉過去時走近的那一邊
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle))

// 正在打字時快捷鍵不作用
const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))

// 關聯圖：事件（星）因共同的概念（星雲）相連，手動連結用虛線；可以在平面與立體兩種視角之間切換。
// 平移、旋轉、縮放都直接改 DOM，不經過 React 重繪。memo：開關面板時不必重繪
export const GraphView = memo(function GraphView({
  refreshKey,
  selectedStarId,
  onOpenStar,
  onCompareConcept,
  onOpenConcept,
  onOpenTopic,
  data,
  legend = MY_LEGEND,
  spread = 1,
}: Props) {
  const [graph, setGraph] = useState<Graph | null>(null)
  const [failed, setFailed] = useState(false)
  const [conceptId, setConceptId] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>(readMode)
  const [topicsOpen, setTopicsOpen] = useState(false)
  const [hovered, setHovered] = useState<{ id: string; x: number; y: number } | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const view = useRef<View>({ k: 1, x: 0, y: 0 })
  const orbit = useRef<Orbit>(HOME)
  // 0 是平面、1 是立體；切換時在兩者之間滑過去
  const blend = useRef(mode === '3d' ? 1 : 0)
  const modeRef = useRef(mode)
  modeRef.current = mode
  const selectedRef = useRef(selectedStarId)
  selectedRef.current = selectedStarId
  // 全覽時的倍率（平面與立體各一個），用來判斷「放大了沒」
  const home = useRef({ flat: 1, orbit: 1 })
  const size = useRef({ width: 0, height: 0 })
  const frame = useRef(0)
  // 跳到主題時鏡頭飛過去的過程
  const flight = useRef<{ start: number; from: { view: View; orbit: Orbit }; to: { view: View; orbit: Orbit } } | null>(null)
  // 畫面上的節點與連線，apply 時直接改它們的位置
  const parts = useRef<{
    nodes: { id: string; el: SVGGElement; inner: SVGGElement; label: SVGTextElement | null; star: boolean; region: boolean; len: number; r: number }[]
    edges: { el: SVGLineElement; a: string; b: string }[]
    // 星系底下的光暈：圓心跟著概念、半徑跟著星系在畫面上的大小
    galaxies: { el: SVGCircleElement; id: string }[]
  }>({ nodes: [], edges: [], galaxies: [] })
  // 使用者自己拖曳或縮放過之後，就不再自動把整張圖放進畫面，也不再自轉
  const touched = useRef(false)
  // 手指／滑鼠：一根是拖曳，兩根是縮放加平移；moved 用來分辨「點一下」和「拖曳」
  const pointers = useRef(new Map<number, Point>())
  const moved = useRef(false)
  // 匯入的宇宙沒有下方的輸入框，可以用的高度多一些
  const bottom = data ? 70 : BOTTOM

  useEffect(() => {
    if (data) {
      setGraph(data)
      return
    }
    let ignore = false
    getGraph()
      .then((result) => {
        if (ignore) return
        rememberStars(result.stars)
        setGraph(result)
        setFailed(false)
      })
      .catch(() => !ignore && setFailed(true))
    return () => {
      ignore = true
    }
  }, [refreshKey, data])

  // 平面與立體各排一次；立體的另外算出中心、半徑與鏡頭距離
  const layout = useMemo(() => {
    const none = new Map<string, Point3>()
    const noGalaxy = { flat: new Map<string, number>(), deep: new Map<string, number>() }
    if (!graph) return { flat: none, deep: none, galaxy: noGalaxy, clustered: false, pitch: HOME.pitch, center: { x: 0, y: 0, z: 0 }, radius: 1, core: 1, focal: 700 }
    const nodes = [...graph.concepts, ...graph.stars].map(({ id }) => ({ id }))
    const edges = [
      ...graph.stars.flatMap((star) => star.conceptIds.map((id) => ({ source: star.id, target: id }))),
      ...graph.links.map((link) => ({ source: link.aId, target: link.bId })),
    ]
    // 有大分區的宇宙：每個概念和它底下的星是一個星系，一塊一塊排開
    const clusterOf = new Map<string, string>(graph.stars.flatMap((star) => (star.conceptIds[0] ? [[star.id, star.conceptIds[0]] as const] : [])))
    const regionOf = new Map(graph.concepts.map((concept) => [concept.id, concept.region ?? '']))
    const place = (depth: boolean) =>
      graph.regions
        ? layoutClusters(nodes, edges, clusterOf, regionOf, depth, SPACING * spread)
        : layoutGraph(nodes, edges, undefined, depth, GRAVITY, SPACING * spread)
    const flat = place(false)
    const deep = place(true)
    // 每個星系的範圍（概念到最遠那顆星的距離），用來畫星系底下的光暈
    const reach = (points: Map<string, Point3>) => {
      const out = new Map<string, number>()
      if (!graph.regions) return out
      for (const [id, cluster] of clusterOf) {
        const a = points.get(id)
        const b = points.get(cluster)
        if (a && b) out.set(cluster, Math.max(out.get(cluster) ?? 0, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)))
      }
      return out
    }
    const galaxy = { flat: reach(flat), deep: reach(deep) }
    const center = { x: 0, y: 0, z: 0 }
    for (const p of deep.values()) {
      center.x += p.x / deep.size
      center.y += p.y / deep.size
      center.z += p.z / deep.size
    }
    const distances = [...deep.values()].map((p) => Math.hypot(p.x - center.x, p.y - center.y, p.z - center.z)).sort((a, b) => a - b)
    const radius = Math.max(1, distances[distances.length - 1] ?? 1)
    // 全覽時以大部分節點所在的範圍為準，不被少數離得遠的節點縮得太小（那幾顆超出畫面就轉一下或拖曳看）
    const core = Math.max(1, distances[Math.floor((distances.length - 1) * 0.85)] ?? 1)
    // 星系圖在立體時是平放、高低錯落的圓盤，斜斜往下看：一塊一塊分得開，也看得出前後上下
    const pitch = graph.regions ? 0.85 : HOME.pitch
    return { flat, deep, galaxy, clustered: !!graph.regions, pitch, center, radius, core, focal: Math.max(700, radius * 3) }
  }, [graph, spread])

  // 依目前的視角，把每個節點、每條連線和背景的星空放到畫面上
  const apply = useCallback(() => {
    const svg = svgRef.current
    const { width, height } = size.current
    if (!svg || width === 0) return
    const t = ease(blend.current)
    const flatView = view.current
    const { yaw, pitch, k } = orbit.current
    const { flat, deep, center, radius, focal } = layout
    const cx = width / 2 + orbit.current.x
    const cy = TOP + Math.max(height - TOP - bottom, 200) / 2 + orbit.current.y
    // 目前比全覽放大了幾倍（平面、立體之間按切換進度混合）
    const zoom = lerp(flatView.k / home.current.flat, k / home.current.orbit, t)
    // 放大時星體和字也跟著變大，但比距離變大得慢，越放大越分得開
    // 一塊一塊的星系：全覽時整張星系圖縮得很小，星體也跟著實際的倍率縮小，星系之間才看得出空隙
    const grow = layout.clustered ? clamp(Math.sqrt(lerp(flatView.k, k, t) / FAR_K), 0.4, 2.2) : clamp(Math.sqrt(zoom), 0.7, 2.2)
    // 星體的名稱只跟著長一半（再縮回 grow 的平方根），放大時字不會大到彼此擠在一起
    const shrink = 1 / Math.sqrt(grow)
    const shrinkText = `scale(${shrink.toFixed(3)})`
    const screen = new Map<string, [number, number, number]>()
    const placed: Placed[] = []
    // 每個節點的世界座標在畫面上放大幾倍（平面、立體各一個），星系光暈用
    const unit = new Map<string, [number, number]>()
    for (const { id, el, inner, label, star, region, len, r: dot } of parts.current.nodes) {
      const p2 = flat.get(id)
      const p3 = deep.get(id)
      if (!p2 || !p3) continue
      const r = rotate({ x: p3.x - center.x, y: p3.y - center.y, z: p3.z - center.z }, yaw, pitch)
      const s = perspective(r.z, focal)
      const x = lerp(p2.x * flatView.k + flatView.x, cx + r.x * s * k, t)
      const y = lerp(p2.y * flatView.k + flatView.y, cy + r.y * s * k, t)
      // 立體時遠的比較小、比較暗，後半邊的名稱先收起來
      const far = r.z / radius
      const alpha = lerp(1, clamp(0.72 - far * 0.38, 0.3, 1), t)
      // 星系與大分區的名稱不跟著縮到看不清楚
      const scale = lerp(1, clamp(s, 0.6, 1.5), t) * (layout.clustered && !star ? Math.max(grow, region ? 1 : 0.85) : grow)
      el.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${scale.toFixed(3)})`)
      inner.style.opacity = t === 0 ? '' : alpha.toFixed(2)
      el.classList.toggle('is-far', t > 0.5 && far > 0.3)
      label?.setAttribute('transform', shrinkText)
      screen.set(id, [x, y, alpha])
      unit.set(id, [flatView.k, s * k])
      placed.push({ el, x, y, scale, text: star ? scale * shrink : scale, star, region, len, r: dot, near: -far * t })
    }
    for (const { el, a, b } of parts.current.edges) {
      const from = screen.get(a)
      const to = screen.get(b)
      if (!from || !to) continue
      el.setAttribute('x1', from[0].toFixed(1))
      el.setAttribute('y1', from[1].toFixed(1))
      el.setAttribute('x2', to[0].toFixed(1))
      el.setAttribute('y2', to[1].toFixed(1))
      el.style.opacity = t === 0 ? '' : Math.min(from[2], to[2]).toFixed(2)
    }
    const maxGalaxyR = Math.max(width, height) * 0.42
    for (const { el, id } of parts.current.galaxies) {
      const at = screen.get(id)
      const scale = unit.get(id)
      if (!at || !scale) continue
      const r = lerp((layout.galaxy.flat.get(id) ?? 0) * scale[0], (layout.galaxy.deep.get(id) ?? 0) * scale[1], t)
      const clampedR = Math.min(Math.max(r * 1.2 + 16, 24), maxGalaxyR)
      if (at[0] + clampedR < 0 || at[0] - clampedR > width || at[1] + clampedR < 0 || at[1] - clampedR > height) {
        el.style.display = 'none'
        continue
      }
      el.style.display = ''
      el.setAttribute('cx', at[0].toFixed(1))
      el.setAttribute('cy', at[1].toFixed(1))
      el.setAttribute('r', clampedR.toFixed(1))
      el.style.opacity = t === 0 ? '' : at[2].toFixed(2)
    }
    // 全覽時只看概念，事件的名稱先收起來；比全覽放大一些才顯示；放不下的名稱也收起來
    const far = zoom < LABEL_ZOOM
    svg.classList.toggle('graph--far', far)
    // 一塊一塊的星系彼此分得開，全覽時也顯示星系名稱
    hideCrowded(placed, far, !!data && !layout.clustered)

    // 背景：立體時跟著視角轉；平面時拖曳只讓星空慢慢跟著移動一點，有遠近感
    const ctx = canvasRef.current?.getContext('2d')
    if (ctx) drawSky(ctx, width, height, sky, lerp(flatView.x * 0.0004, yaw, t), lerp(-flatView.y * 0.0004, pitch, t))
  }, [layout, data, bottom])

  // 需要連續重畫的時候才跑：切換視角的過場、跳到主題的飛行，以及立體視角沒人操作時的自轉
  const run = useCallback(() => {
    if (frame.current) return
    let last = performance.now()
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const tick = (now: number) => {
      const target = modeRef.current === '3d' ? 1 : 0
      let active = false
      if (blend.current !== target) {
        const step = still ? 1 : (now - last) / SWITCH_MS
        blend.current = target === 1 ? Math.min(1, blend.current + step) : Math.max(0, blend.current - step)
        active = true
      }
      const trip = flight.current
      if (trip) {
        const e = still ? 1 : ease(Math.min(1, (now - trip.start) / FLY_MS))
        view.current = {
          k: lerp(trip.from.view.k, trip.to.view.k, e),
          x: lerp(trip.from.view.x, trip.to.view.x, e),
          y: lerp(trip.from.view.y, trip.to.view.y, e),
        }
        orbit.current = {
          yaw: lerp(trip.from.orbit.yaw, trip.to.orbit.yaw, e),
          pitch: lerp(trip.from.orbit.pitch, trip.to.orbit.pitch, e),
          k: lerp(trip.from.orbit.k, trip.to.orbit.k, e),
          x: lerp(trip.from.orbit.x, trip.to.orbit.x, e),
          y: lerp(trip.from.orbit.y, trip.to.orbit.y, e),
        }
        if (e >= 1) flight.current = null
        active = true
      } else if (target === 1 && !touched.current && !selectedRef.current && !still) {
        orbit.current = { ...orbit.current, yaw: orbit.current.yaw + SPIN * Math.min(now - last, 100) }
        active = true
      }
      last = now
      if (active) apply()
      frame.current = active ? requestAnimationFrame(tick) : 0
    }
    frame.current = requestAnimationFrame(tick)
  }, [apply])

  useEffect(() => {
    run()
    return () => {
      cancelAnimationFrame(frame.current)
      frame.current = 0
    }
  }, [run, mode, selectedStarId])

  const fit = useCallback(() => {
    const { width, height } = size.current
    if (width === 0 || height === 0) return
    touched.current = false
    flight.current = null
    const usable = Math.max(height - TOP - bottom, 200)
    // 一塊一塊的星系邊上是星系與大分區的名稱，留寬一點才不會被切掉
    const padding = (width < 600 ? 36 : 60) * (layout.clustered ? 2 : 1)
    // 縮得太小字會疊在一起：最小只縮到看得清名稱的倍率，放不下的部分用拖曳看。
    // 一塊一塊的星系例外：全覽要看到整張星系圖，名稱放不下的會自己收起來
    const fitted = fitView(layout.flat.values(), width, usable, padding, layout.clustered ? 0.02 : FAR_K / spread)
    view.current = { ...fitted, y: fitted.y + TOP }
    // 一塊一塊的星系以大部分節點的範圍為準再拉近一點，一打開就在星系之間，不會離得遠遠的
    const reach = layout.clustered ? layout.core * 0.5 : layout.core
    orbit.current = { ...HOME, pitch: layout.pitch, k: clamp((Math.min(width, usable) / 2 - padding) / reach, MIN_K, 1.4) }
    home.current = { flat: view.current.k, orbit: orbit.current.k }
    apply()
    run()
  }, [layout, apply, run, spread, bottom])

  // 鏡頭飛到一群節點（一個主題和它底下的星）：放大到剛好整群放得進畫面並置中；立體另外轉到這群在前面
  const flyTo = useCallback(
    (ids: string[]) => {
      const { width, height } = size.current
      const flats = ids.map((id) => layout.flat.get(id)).filter((p) => p !== undefined)
      const deeps = ids.map((id) => layout.deep.get(id)).filter((p) => p !== undefined)
      if (width === 0 || flats.length === 0 || deeps.length === 0) return
      touched.current = true
      const room = Math.max(height - TOP - bottom, 200)
      const middle = TOP + room / 2
      // 右邊留給名稱
      const padding = width < 600 ? 40 : 90
      const frame = (points: Point[], base: number) => {
        const xs = points.map((p) => p.x)
        const ys = points.map((p) => p.y)
        const spanX = Math.max(Math.max(...xs) - Math.min(...xs), 1)
        const spanY = Math.max(Math.max(...ys) - Math.min(...ys), 1)
        // 一塊一塊的星系全覽時縮得很小，跳到主題時以實際倍率為準，放大到看得清整個星系
        const top = layout.clustered ? Math.max(base * FOCUS_ZOOM, FAR_K * 2) : base * FOCUS_ZOOM
        const k = clamp(Math.min((width - padding * 2) / spanX, (room - 60) / spanY), base * LABEL_ZOOM, top)
        return { k: clamp(k, MIN_K, MAX_K), cx: (Math.max(...xs) + Math.min(...xs)) / 2, cy: (Math.max(...ys) + Math.min(...ys)) / 2 }
      }
      const from = { view: { ...view.current }, orbit: { ...orbit.current } }
      const flatFrame = frame(flats, home.current.flat)
      // 轉到這群的中心離鏡頭最近的那一面
      const rels = deeps.map((p) => ({ x: p.x - layout.center.x, y: p.y - layout.center.y, z: p.z - layout.center.z }))
      const mean = { x: 0, y: 0, z: 0 }
      for (const p of rels) {
        mean.x += p.x / rels.length
        mean.z += p.z / rels.length
      }
      const yaw = from.orbit.yaw + wrap(Math.atan2(mean.x, -mean.z) - from.orbit.yaw)
      const pitch = layout.pitch
      const projected = rels.map((p) => {
        const r = rotate(p, yaw, pitch)
        const s = perspective(r.z, layout.focal)
        return { x: r.x * s, y: r.y * s }
      })
      const deepFrame = frame(projected, home.current.orbit)
      flight.current = {
        start: performance.now(),
        from,
        to: {
          view: { k: flatFrame.k, x: width / 2 - flatFrame.cx * flatFrame.k, y: middle - flatFrame.cy * flatFrame.k },
          orbit: { yaw, pitch, k: deepFrame.k, x: -deepFrame.cx * deepFrame.k, y: -deepFrame.cy * deepFrame.k },
        },
      }
      run()
    },
    [layout, run, bottom],
  )

  // 記住畫面上的節點與連線
  useLayoutEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    parts.current = {
      nodes: [...svg.querySelectorAll<SVGGElement>('[data-node]')].map((el) => ({
        id: el.dataset.node!,
        el,
        inner: el.firstElementChild as SVGGElement,
        label: el.querySelector<SVGTextElement>('.graph__star-label'),
        star: el.dataset.kind === 'star',
        region: el.dataset.kind === 'region',
        len: Number(el.dataset.len),
        r: Number(el.dataset.r),
      })),
      edges: [...svg.querySelectorAll<SVGLineElement>('[data-a]')].map((el) => ({ el, a: el.dataset.a!, b: el.dataset.b! })),
      galaxies: [...svg.querySelectorAll<SVGCircleElement>('[data-galaxy]')].map((el) => ({ el, id: el.dataset.galaxy! })),
    }
  }, [graph])

  // 把整張圖放進畫面；資料重新載入或視窗大小改變時也跟著調整，直到使用者自己動過視角
  useEffect(() => {
    const svg = svgRef.current
    const canvas = canvasRef.current
    if (!svg || !canvas) return
    const resize = () => {
      const { width, height } = svg.getBoundingClientRect()
      size.current = { width, height }
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
      canvas.getContext('2d')?.setTransform(ratio, 0, 0, ratio, 0, 0)
      if (touched.current) apply()
      else fit()
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(svg)
    return () => observer.disconnect()
  }, [fit, apply])

  const zoomAt = useCallback(
    (factor: number, cx: number, cy: number) => {
      touched.current = true
      flight.current = null
      if (modeRef.current === '3d') {
        // 朝手指／游標的位置放大：那一點在畫面上的位置不變
        const current = orbit.current
        const k = clamp(current.k * factor, MIN_K, MAX_K)
        const ratio = k / current.k
        const px = cx - size.current.width / 2
        const py = cy - (TOP + Math.max(size.current.height - TOP - bottom, 200) / 2)
        orbit.current = { ...current, k, x: px - (px - current.x) * ratio, y: py - (py - current.y) * ratio }
      } else {
        const current = view.current
        const k = clamp(current.k * factor, MIN_K, MAX_K)
        const ratio = k / current.k
        view.current = { k, x: cx - (cx - current.x) * ratio, y: cy - (cy - current.y) * ratio }
      }
      apply()
    },
    [apply, bottom],
  )

  // 用按鈕或快捷鍵縮放：以畫面中間為準
  const zoomCenter = useCallback(
    (factor: number) => zoomAt(factor, size.current.width / 2, TOP + Math.max(size.current.height - TOP - bottom, 200) / 2),
    [zoomAt, bottom],
  )

  // 滾輪縮放要能 preventDefault，所以自己掛非 passive 的監聽
  useEffect(() => {
    const svg = svgRef.current
    if (!svg) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      setHovered(null)
      const rect = svg.getBoundingClientRect()
      zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - rect.left, e.clientY - rect.top)
    }
    svg.addEventListener('wheel', onWheel, { passive: false })
    return () => svg.removeEventListener('wheel', onWheel)
  }, [zoomAt])

  const switchMode = (next: Mode) => {
    try {
      localStorage.setItem(MODE_KEY, next)
    } catch {
      // 存不了就只是下次不記得
    }
    setMode(next)
  }

  // 主題：我的宇宙是概念，匯入的宇宙是每一版的案例線
  const topics = useMemo(() => graph?.concepts ?? [], [graph])

  const goTopic = useCallback(
    (id: string) => {
      setConceptId(id)
      setTopicsOpen(false)
      flyTo([id, ...(graph?.stars.filter((star) => star.conceptIds.includes(id)).map((star) => star.id) ?? [])])
    },
    [flyTo, graph],
  )

  const goHome = useCallback(() => {
    setConceptId(null)
    setTopicsOpen(false)
    fit()
  }, [fit])

  // 快捷鍵：1～9 跳到第幾個主題、[ ] 上一個／下一個、0 全覽、+ − 縮放、T 打開主題清單；打字或開著面板時不作用
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || document.querySelector('.overlay')) return
      const index = topics.findIndex((topic) => topic.id === conceptId)
      let handled = true
      if (e.key >= '1' && e.key <= '9') {
        const topic = topics[Number(e.key) - 1]
        if (topic) goTopic(topic.id)
      } else if (e.key === ']' && topics.length > 0) goTopic(topics[(index + 1) % topics.length].id)
      else if (e.key === '[' && topics.length > 0) goTopic(topics[(index - 1 + topics.length) % topics.length].id)
      else if (e.key === '0' || e.key === 'Home') goHome()
      else if (e.key === '+' || e.key === '=') zoomCenter(1.35)
      else if (e.key === '-' || e.key === '_') zoomCenter(1 / 1.35)
      else if (e.key === 't' || e.key === 'T') setTopicsOpen((open) => !open)
      else if (e.key === 'Escape' && topicsOpen) setTopicsOpen(false)
      else handled = false
      if (handled) e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [topics, conceptId, topicsOpen, goTopic, goHome, zoomCenter])

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    setHovered(null)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    flight.current = null
    if (pointers.current.size === 1) moved.current = false
  }

  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const last = pointers.current.get(e.pointerId)
    if (!last) return
    const next = { x: e.clientX, y: e.clientY }
    const svg = svgRef.current!
    if (pointers.current.size === 1) {
      const dx = next.x - last.x
      const dy = next.y - last.y
      if (!moved.current && Math.hypot(dx, dy) < 4) return
      if (!moved.current) svg.setPointerCapture(e.pointerId)
      moved.current = true
      touched.current = true
      // 立體：全覽時拖曳是轉動，放大後拖曳是平移（按住 Shift 反過來）；平面：拖曳一律是平移
      const zoomed = orbit.current.k >= home.current.orbit * LABEL_ZOOM
      if (modeRef.current === '3d' && zoomed === e.shiftKey) {
        orbit.current = { ...orbit.current, yaw: orbit.current.yaw - dx * 0.005, pitch: clamp(orbit.current.pitch + dy * 0.005, -1.3, 1.3) }
      } else if (modeRef.current === '3d') {
        orbit.current = { ...orbit.current, x: orbit.current.x + dx, y: orbit.current.y + dy }
      } else {
        view.current = { ...view.current, x: view.current.x + dx, y: view.current.y + dy }
      }
      apply()
    } else if (pointers.current.size === 2) {
      const other = [...pointers.current.entries()].find(([id]) => id !== e.pointerId)![1]
      const before = Math.hypot(last.x - other.x, last.y - other.y)
      const after = Math.hypot(next.x - other.x, next.y - other.y)
      const rect = svg.getBoundingClientRect()
      moved.current = true
      // 兩根手指一起移動是平移（這根手指動了多少，兩指的中點就動了一半）
      const mx = (next.x - last.x) / 2
      const my = (next.y - last.y) / 2
      if (modeRef.current === '3d') orbit.current = { ...orbit.current, x: orbit.current.x + mx, y: orbit.current.y + my }
      else view.current = { ...view.current, x: view.current.x + mx, y: view.current.y + my }
      if (before > 0) zoomAt(after / before, (next.x + other.x) / 2 - rect.left, (next.y + other.y) / 2 - rect.top)
    }
    pointers.current.set(e.pointerId, next)
  }

  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId)
  }

  // 拖曳結束時瀏覽器也會送出 click，要忽略
  const clicked = (action: () => void) => () => {
    if (!moved.current) action()
  }

  // 要標出來的節點：選了概念就是它底下的事件；打開事件就是它的概念、共用概念的事件與手動連結的事件
  const focus = useMemo(() => {
    if (!graph) return null
    if (conceptId) {
      const ids = new Set([conceptId])
      for (const star of graph.stars) if (star.conceptIds.includes(conceptId)) ids.add(star.id)
      return ids
    }
    const star = graph.stars.find((item) => item.id === selectedStarId)
    if (!star) return null
    const ids = new Set([star.id, ...star.conceptIds])
    for (const other of graph.stars) if (other.conceptIds.some((id) => star.conceptIds.includes(id))) ids.add(other.id)
    for (const link of graph.links) {
      if (link.aId === star.id) ids.add(link.bId)
      if (link.bId === star.id) ids.add(link.aId)
    }
    return ids
  }, [graph, conceptId, selectedStarId])

  // 標記（is-focus／is-selected）改了之後，哪些名稱放得下要重算
  useEffect(() => {
    apply()
  }, [focus, apply])

  // 被標出來的節點即使在後半邊也顯示名稱
  const mark = (...ids: string[]) => (!focus ? '' : ids.every((id) => focus.has(id)) ? ' is-focus' : ' is-dim')

  // 一塊一塊的星系：每顆星屬於哪個星系；跨星系的連線平常很淡，選到一顆星或一個主題時，從它出去的連線才亮起來
  const galaxyOf = useMemo(() => new Map(graph?.stars.map((star) => [star.id, star.conceptIds[0]]) ?? []), [graph])
  const linkMark = (a: string, b: string) => {
    if (!layout.clustered) return mark(a, b)
    const cross = galaxyOf.get(a) !== galaxyOf.get(b) ? ' is-cross' : ''
    if (!focus) return cross
    const from = (id: string) => (conceptId ? galaxyOf.get(id) === conceptId : id === selectedStarId)
    return cross + (from(a) || from(b) ? ' is-focus' : ' is-dim')
  }

  const empty = graph !== null && graph.stars.length === 0
  const picked = graph?.concepts.find((concept) => concept.id === conceptId)
  const hoveredStar = hovered ? graph?.stars.find((s) => s.id === hovered.id) ?? null : null
  const hoveredConcepts = hoveredStar
    ? hoveredStar.conceptIds.map((id) => graph?.concepts.find((c) => c.id === id)?.name).filter(Boolean)
    : []

  return (
    <main className={`graph${data ? ' graph--universe' : ''}${layout.clustered ? ' graph--clustered' : ''}`}>
      <canvas ref={canvasRef} className="graph__sky" aria-hidden="true" />
      <svg
        ref={svgRef}
        className="graph__svg"
        role="img"
        aria-label="事件與概念的關聯圖"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClick={clicked(() => {
          setConceptId(null)
          setTopicsOpen(false)
        })}
      >
        <defs>
          <radialGradient id="sb-nebula">
            <stop offset="0" stopColor="#5eead4" stopOpacity="0.34" />
            <stop offset="0.5" stopColor="#38a3c9" stopOpacity="0.13" />
            <stop offset="1" stopColor="#38a3c9" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="sb-galaxy">
            <stop offset="0" stopColor="#7c6cff" stopOpacity="0.16" />
            <stop offset="0.6" stopColor="#4f7bd8" stopOpacity="0.07" />
            <stop offset="1" stopColor="#4f7bd8" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="sb-halo">
            <stop offset="0" stopColor="#a9b8ff" stopOpacity="0.5" />
            <stop offset="1" stopColor="#a9b8ff" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="sb-halo-lit">
            <stop offset="0" stopColor="#ffd98a" stopOpacity="0.7" />
            <stop offset="1" stopColor="#ffb45e" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="sb-core">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="1" stopColor="#9aa6d8" />
          </radialGradient>
          <radialGradient id="sb-core-lit">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="1" stopColor="#ffd070" />
          </radialGradient>
        </defs>
        {/* 星系底下的光暈與大分區的名稱（只有分成一塊一塊星系的宇宙有） */}
        {layout.clustered &&
          graph?.concepts.map((concept) => (
            <circle key={`galaxy-${concept.id}`} className={`graph__galaxy${mark(concept.id)}`} data-galaxy={concept.id} fill="url(#sb-galaxy)" />
          ))}
        {layout.clustered &&
          graph?.regions?.map((region) => (
            <g key={region.id} data-node={`r:${region.id}`} data-kind="region" data-len={Array.from(region.name).length} data-r={0} className="graph__node graph__region">
              <g>
                <text textAnchor="middle">{region.name}</text>
              </g>
            </g>
          ))}
        {graph?.stars.flatMap((star) =>
          star.conceptIds.flatMap((id) => [
            <line key={`${star.id}-${id}`} className={`graph__edge${mark(star.id, id)}`} data-a={star.id} data-b={id} />,
            // 疊在上面的光點：從事件流向概念
            <line key={`${star.id}-${id}-flow`} className={`graph__edge graph__flow${mark(star.id, id)}`} data-a={star.id} data-b={id} />,
          ]),
        )}
        {graph?.links.map((link) => (
          <line key={link.id} className={`graph__edge graph__edge--link${linkMark(link.aId, link.bId)}`} data-a={link.aId} data-b={link.bId}>
            {link.note && <title>{link.note}</title>}
          </line>
        ))}
        {graph?.concepts.map((concept) => {
          const name = clip(concept.name, CONCEPT_MAX)
          const width = Array.from(name).length * 13 + 20
          return (
            <g
              key={concept.id}
              data-node={concept.id}
              data-kind="concept"
              data-len={Array.from(name).length}
              data-r={0}
              className={`graph__node graph__concept${concept.id === conceptId ? ' is-selected' : ''}${mark(concept.id)}`}
              onClick={(e) => {
                e.stopPropagation()
                clicked(() => setConceptId(concept.id === conceptId ? null : concept.id))()
              }}
            >
              <g>
                {/* 星雲：底下的事件越多，暈開得越大（上限 48 避免手機光柵破圖） */}
                <circle className="graph__nebula" r={24 + Math.min(concept.starCount, 6) * 4} fill="url(#sb-nebula)" />
                <rect x={-width / 2} y={-13} width={width} height={26} rx={13} />
                <text textAnchor="middle" dominantBaseline="central">
                  {name}
                </text>
                <title>{concept.detail ? `${concept.name}｜${concept.detail}` : concept.name}</title>
              </g>
            </g>
          )
        })}
        {graph?.stars.map((star) => {
          const radius = 3.5 + Math.min(star.recordCount, 6) * 0.8
          const lit = star.successCount > 0
          const warn = star.fastFailureCount > 0 ? ' graph__star--warn' : ''
          const flare = radius * 3.2
          const label = clip(star.topic, LABEL_MAX)
          return (
            <g
              key={star.id}
              data-node={star.id}
              data-kind="star"
              data-len={Array.from(label).length}
              data-r={radius}
              className={`graph__node graph__star${lit ? ' graph__star--lit' : ''}${warn}${star.id === selectedStarId ? ' is-selected' : ''}${mark(star.id)}`}
              onPointerDown={() => !data && prefetchStar(star.id)}
              onPointerEnter={(e) => {
                if (e.pointerType !== 'mouse') return
                setHovered({ id: star.id, x: e.clientX, y: e.clientY })
              }}
              onPointerLeave={() => setHovered((cur) => (cur?.id === star.id ? null : cur))}
              onClick={(e) => {
                e.stopPropagation()
                clicked(() => {
                  setHovered(null)
                  setConceptId(null)
                  onOpenStar(star.id)
                })()
              }}
            >
              <g>
                <circle className="graph__hit" r={18} />
                <circle className="graph__halo" r={radius * (lit ? 4 : 3)} fill={lit ? 'url(#sb-halo-lit)' : 'url(#sb-halo)'} />
                {/* 有成功產出的星多一道十字星芒 */}
                {lit && <path className="graph__flare" d={`M${-flare} 0H${flare}M0 ${-flare}V${flare}`} />}
                <circle className="graph__ring" r={radius + 4.5} />
                <circle className="graph__dot" r={radius} fill={lit ? 'url(#sb-core-lit)' : 'url(#sb-core)'} />
                <text className="graph__star-label" x={radius + 8} dominantBaseline="central">
                  {label}
                </text>
                <title>{star.topic}</title>
              </g>
            </g>
          )
        })}
      </svg>

      {graph === null && failed && <p className="graph__empty">無法載入關聯圖</p>}
      {empty && <p className="graph__empty">還沒有事件。在下方切到「事件」，記下第一件事</p>}
      {hovered && hoveredStar && (
        <div
          className="graph__hover"
          style={{
            left: `${Math.min(hovered.x + 14, Math.max(12, window.innerWidth - 260))}px`,
            top: `${Math.min(hovered.y + 14, Math.max(12, window.innerHeight - 130))}px`,
          }}
          role="tooltip"
        >
          <p className="graph__hover-title">{hoveredStar.topic}</p>
          <p className="graph__hover-meta">
            {!data && `${hoveredStar.recordCount} 次紀錄`}
            {!data && hoveredStar.successCount > 0 && ' · 有成功產出'}
            {!data && hoveredStar.fastFailureCount > 0 && ' · 快思考失敗過'}
          </p>
          {hoveredConcepts.length > 0 && <p className="graph__hover-concepts">{hoveredConcepts.join(' · ')}</p>}
        </div>
      )}
      {graph !== null && !empty && (
        <>
          <ul className="graph__legend" aria-label="圖例">
            {legend.map((item) => (
              <li key={item.label}>
                <span className={item.key ? `graph__key graph__key--${item.key}` : 'graph__key'} /> {item.label}
              </li>
            ))}
          </ul>
          {picked && (onOpenConcept || (picked.starCount >= 2 && onCompareConcept)) && (
            <div className="graph__picked">
              {onOpenConcept && (
                <button type="button" className="chip graph__compare" onClick={() => onOpenConcept(picked.id)}>
                  看「{picked.name}」的概念頁
                </button>
              )}
              {picked.starCount >= 2 && onCompareConcept && (
                <button type="button" className="chip graph__compare" onClick={() => onCompareConcept(picked.id)}>
                  比較 {picked.starCount} 件事
                </button>
              )}
            </div>
          )}
          {picked && onOpenTopic && (
            <button type="button" className="chip graph__compare" onClick={() => onOpenTopic(picked.id)}>
              閱讀「{picked.name}」（{picked.starCount} 條）
            </button>
          )}
          <div className="graph__tools">
            <div className="graph__mode" role="group" aria-label="視角">
              {(['2d', '3d'] as const).map((item) => (
                <button key={item} type="button" aria-pressed={mode === item} onClick={() => switchMode(item)}>
                  {item === '2d' ? '平面' : '立體'}
                </button>
              ))}
            </div>
          </div>

          {topicsOpen && (
            <div className="graph__topics" role="dialog" aria-label="跳到主題">
              <p className="graph__topics-hint">數字鍵 1～9 直接跳，[ ] 上一個／下一個，0 回到全覽</p>
              <ul>
                {topics.map((topic, i) => (
                  <li key={topic.id}>
                    <button type="button" aria-current={topic.id === conceptId} onClick={() => goTopic(topic.id)}>
                      <kbd>{i < 9 ? i + 1 : ''}</kbd>
                      <span className="graph__topic-name">
                        {topic.name}
                        {topic.detail && <small>{topic.detail}</small>}
                      </span>
                      <span className="graph__topic-count">{topic.starCount}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {/* 右下角的按鍵膠囊：縮小、全覽、放大、跳到主題 */}
          <div className="graph__dock" role="group" aria-label="視角控制">
            <button type="button" aria-label="縮小" title="縮小（−）" onClick={() => zoomCenter(1 / 1.35)}>
              <Minus size={18} />
            </button>
            <button type="button" className="graph__dock-text" aria-label="回到全覽" title="回到全覽（0）" onClick={goHome}>
              <Maximize size={16} /> 全覽
            </button>
            <button type="button" aria-label="放大" title="放大（+）" onClick={() => zoomCenter(1.35)}>
              <Plus size={18} />
            </button>
            {topics.length > 0 && (
              <button
                type="button"
                className="graph__dock-text"
                aria-label="跳到主題"
                aria-expanded={topicsOpen}
                title="跳到主題（T；1～9、[ ]）"
                onClick={() => setTopicsOpen((open) => !open)}
              >
                <Compass size={16} /> 主題
              </button>
            )}
          </div>
        </>
      )}
    </main>
  )
})

// 名稱放不下就收起來：選到的、標出來的優先，再來是概念，最後是離鏡頭近的星；和已經放好的名稱重疊的就隱藏
function hideCrowded(placed: Placed[], far: boolean, universe: boolean) {
  const boxes: [number, number, number, number][] = []
  const score = (item: Placed) => {
    const list = item.el.classList
    // 大分區的名稱最優先（全覽時才有）
    return (list.contains('is-selected') ? 8 : 0) + (list.contains('is-focus') ? 4 : 0) + (item.region ? 6 : item.star ? 0 : 2) + item.near
  }
  for (const item of placed.sort((a, b) => score(b) - score(a))) {
    const list = item.el.classList
    const lit = list.contains('is-selected') || list.contains('is-focus')
    // 這個名稱本來就不會顯示（規則和 graph.css 一致；大分區的名稱只在全覽時出現）
    const shown = item.region ? far : item.star ? lit || (!far && !list.contains('is-far')) : lit || !(universe && far)
    if (!shown) {
      list.remove('is-crowded')
      continue
    }
    const s = item.text
    // 大分區名稱是 22px、字距 0.3em 的字，基線在位置上
    const box: [number, number, number, number] = item.region
      ? [item.x - item.len * 14.5 * s, item.y - 22 * s, item.x + item.len * 14.5 * s, item.y + 6 * s]
      : item.star
        ? [item.x + (item.r + 6) * s, item.y - 9 * s, item.x + (item.r + 8 + item.len * 12.5) * s, item.y + 9 * s]
        : [item.x - ((item.len * 13 + 20) / 2) * s, item.y - 13 * s, item.x + ((item.len * 13 + 20) / 2) * s, item.y + 13 * s]
    const hit = !list.contains('is-selected') && boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])
    list.toggle('is-crowded', hit)
    if (!hit) boxes.push(box)
  }
}
