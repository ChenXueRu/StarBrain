// StarBrain 的 MCP 伺服器（Model Context Protocol）：讓 Claude、ChatGPT 等桌面 AI 直接查詢與寫入 StarBrain。
// 用標準輸入輸出溝通（一行一則 JSON-RPC 訊息），所有讀寫都經過正在執行的 StarBrain 後端 API，格式檢查與資料庫寫入都由後端負責。
//   node apps/server/dist/mcp.js        （後端網址預設 http://127.0.0.1:3700，可用 STARBRAIN_URL 改）
// 標準輸出只能放協定訊息，說明與錯誤一律寫到標準錯誤
import { createInterface } from 'node:readline'

export const PROTOCOL_VERSION = '2025-06-18'
const SERVER_INFO = { name: 'starbrain', version: '0.1.0' }
const TEXT_MAX = 300

type Json = Record<string, unknown>
type Call = (method: string, path: string, body?: unknown) => Promise<unknown>

const clip = (text: unknown, max = TEXT_MAX) => {
  const chars = Array.from(String(text ?? '').replace(/\s+/g, ' ').trim())
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : chars.join('')
}
const str = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined)

export function httpCaller(base = process.env.STARBRAIN_URL || 'http://127.0.0.1:3700', fetcher: typeof fetch = fetch): Call {
  const root = base.replace(/\/+$/, '')
  return async (method, path, body) => {
    const res = await fetcher(`${root}${path}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    })
    const text = await res.text()
    const data = text ? (JSON.parse(text) as unknown) : null
    if (!res.ok) throw new Error((data as { error?: string } | null)?.error ?? `StarBrain 回應 ${res.status}`)
    return data
  }
}

const OUTCOME: Record<string, string> = { success: '成功', failure: '未成功', unknown: '還不知道' }

type Tool = { name: string; description: string; inputSchema: Json; run: (args: Json, call: Call) => Promise<string> }

type GraphData = { stars: { id: string; topic: string; conceptIds: string[] }[]; concepts: { id: string; name: string; starCount: number }[] }
type RecordData = Json & { id: string; starId: string; occurredAt: string; problem: string; outcome: string }

export const TOOLS: Tool[] = [
  {
    name: 'search_records',
    description: '搜尋 StarBrain 裡的紀錄（主題、概念、起因、判斷、行動與結果），回傳最新的幾筆。',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: '關鍵字，空白分隔表示都要符合；留空就是最新的紀錄' }, limit: { type: 'number', description: '最多幾筆，預設 10、最多 30' } },
    },
    run: async (args, call) => {
      const [graph, records] = (await Promise.all([call('GET', '/api/graph'), call('GET', '/api/records')])) as [GraphData, RecordData[]]
      const starById = new Map(graph.stars.map((star) => [star.id, star]))
      const conceptName = new Map(graph.concepts.map((concept) => [concept.id, concept.name]))
      const terms = (str(args.query) ?? '').toLowerCase().split(/\s+/).filter(Boolean)
      const limit = Math.min(30, Math.max(1, Number(args.limit) || 10))
      const found = records
        .map((record) => {
          const star = starById.get(record.starId)
          const concepts = (star?.conceptIds ?? []).map((id) => conceptName.get(id) ?? '')
          const hay = [star?.topic, ...concepts, record.problem, record.awareness, record.idea, record.mindset, record.thinking, record.viewpoint, record.conclusion]
            .join(' ')
            .toLowerCase()
          return { record, star, concepts, hay }
        })
        .filter((item) => terms.every((term) => item.hay.includes(term)))
        .sort((a, b) => (a.record.occurredAt < b.record.occurredAt ? 1 : -1))
        .slice(0, limit)
      if (found.length === 0) return '沒有符合的紀錄。'
      return found
        .map(({ record, star, concepts }) =>
          [
            `【${clip(star?.topic ?? '（事件已刪除）', 80)}】${record.occurredAt.slice(0, 10)}｜結果：${OUTCOME[record.outcome] ?? record.outcome}｜事件 id：${record.starId}`,
            concepts.filter(Boolean).length ? `概念：${concepts.filter(Boolean).join('、')}` : '',
            `起因：${clip(record.problem)}`,
            record.viewpoint ? `判斷：${clip(record.viewpoint)}` : '',
            record.conclusion ? `行動與結果：${clip(record.conclusion)}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
        )
        .join('\n\n')
    },
  },
  {
    name: 'get_event',
    description: '讀一件事的完整內容：主題、概念與每一筆紀錄的思考步驟。',
    inputSchema: { type: 'object', properties: { starId: { type: 'string', description: '事件 id（search_records 會給）' } }, required: ['starId'] },
    run: async (args, call) => {
      const id = str(args.starId)
      if (!id) throw new Error('缺少 starId')
      const star = (await call('GET', `/api/stars/${encodeURIComponent(id)}`)) as Json & { topic: string; records: RecordData[]; concepts: { name: string }[] }
      const steps: [string, string][] = [
        ['problem', '起因'],
        ['awareness', '察覺'],
        ['idea', '第一念頭'],
        ['mindset', '換角度'],
        ['thinking', '推敲'],
        ['viewpoint', '判斷'],
        ['conclusion', '行動與結果'],
      ]
      return [
        `【${star.topic}】`,
        star.concepts.length ? `概念：${star.concepts.map((c) => c.name).join('、')}` : '',
        ...star.records.map((record, index) =>
          [
            `紀錄 ${index + 1}（${record.occurredAt.slice(0, 10)}，結果：${OUTCOME[record.outcome] ?? record.outcome}）`,
            ...steps.filter(([key]) => str(record[key])).map(([key, label]) => `- ${label}：${clip(record[key], 600)}`),
          ].join('\n'),
        ),
      ]
        .filter(Boolean)
        .join('\n\n')
    },
  },
  {
    name: 'list_concepts',
    description: '列出所有概念與各自連到幾件事，寫入新紀錄時可以沿用既有的概念名稱。',
    inputSchema: { type: 'object', properties: {} },
    run: async (_args, call) => {
      const graph = (await call('GET', '/api/graph')) as GraphData
      if (graph.concepts.length === 0) return '還沒有任何概念。'
      return graph.concepts
        .sort((a, b) => b.starCount - a.starCount)
        .map((concept) => `- ${concept.name}（${concept.starCount} 件事）`)
        .join('\n')
    },
  },
  {
    name: 'add_idea',
    description: '把一則靈感或摘錄放進 StarBrain 的想法收件匣（之後再整理成紀錄）。',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '內容' },
        topic: { type: 'string', description: '主題（選填，30 字內）' },
        sourceUrl: { type: 'string', description: '來源網址（選填，http 或 https）' },
        note: { type: 'string', description: '備註（選填）' },
      },
      required: ['text'],
    },
    run: async (args, call) => {
      const text = str(args.text)
      if (!text) throw new Error('缺少 text')
      await call('POST', '/api/ideas', { text, topic: str(args.topic), sourceUrl: str(args.sourceUrl), note: str(args.note) })
      return '已放進想法收件匣。'
    },
  },
  {
    name: 'add_record',
    description:
      '把一件事依 StarBrain 的七個思考步驟存成紀錄。主題和既有的事相同時會記到那件事底下。只填使用者真的說過的內容，沒有的步驟留空。',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: '主題（一句話）' },
        trigger: { type: 'string', description: '起因：發生了什麼' },
        awareness: { type: 'string', description: '察覺' },
        first_thought: { type: 'string', description: '第一念頭' },
        perspectives: { type: 'string', description: '換角度' },
        deliberation: { type: 'string', description: '推敲' },
        judgment: { type: 'string', description: '判斷' },
        action_result: { type: 'string', description: '行動與結果' },
        outcome: { type: 'string', enum: ['success', 'failure', 'unknown'] },
        concepts: { type: 'array', items: { type: 'string' }, description: '概念（選填，最多 8 個，優先沿用 list_concepts 的名稱）' },
      },
      required: ['title'],
    },
    run: async (args, call) => {
      const title = str(args.title)
      if (!title) throw new Error('缺少 title')
      const outcome = ['success', 'failure', 'unknown'].includes(String(args.outcome)) ? String(args.outcome) : 'unknown'
      const topic = Array.from(title).slice(0, 200).join('')
      // 主題相同（不分大小寫）的事就記到那件事底下，和資料夾收件匣的做法一致
      const stars = (await call('GET', '/api/stars')) as { id: string; topic: string }[]
      const same = stars.find((star) => star.topic.trim().toLowerCase() === topic.toLowerCase())
      const result = (await call('POST', '/api/entries', {
        ...(same ? { starId: same.id } : { topic }),
        problem: str(args.trigger) ?? title,
        awareness: str(args.awareness),
        idea: str(args.first_thought),
        mindset: str(args.perspectives),
        thinking: str(args.deliberation),
        viewpoint: str(args.judgment),
        conclusion: str(args.action_result),
        outcome,
        source: 'ai',
      })) as { star: { id: string; topic: string }; isNewStar: boolean }
      const wanted = Array.isArray(args.concepts) ? args.concepts.map(str).filter((name): name is string => !!name).map((name) => Array.from(name).slice(0, 20).join('')) : []
      if (wanted.length > 0) {
        // 保留這件事原本的概念，再補上新的
        const star = (await call('GET', `/api/stars/${result.star.id}`)) as { concepts: { name: string }[] }
        const names = [...new Set([...star.concepts.map((c) => c.name), ...wanted])].slice(0, 8)
        await call('PUT', `/api/graph/stars/${result.star.id}/concepts`, { names })
      }
      return `已存成紀錄（${result.isNewStar ? '新事件' : '記到既有事件'}「${result.star.topic}」，事件 id：${result.star.id}）。`
    },
  },
  {
    name: 'due_checks',
    description: '列出到期該回頭檢查的判斷，以及判定累積下來的準確度。',
    inputSchema: { type: 'object', properties: {} },
    run: async (_args, call) => {
      const checks = (await call('GET', '/api/checks')) as {
        due: { topic: string; viewpoint: string | null; problem: string; checkAt: string; confidence: number | null }[]
        total: { right: number; wrong: number; unsure: number }
      }
      const lines = checks.due.map(
        (item) => `- 【${clip(item.topic, 80)}】${item.checkAt.slice(0, 10)} 到期${item.confidence !== null ? `，當時信心 ${item.confidence}%` : ''}：${clip(item.viewpoint ?? item.problem)}`,
      )
      const { right, wrong, unsure } = checks.total
      return [lines.length ? `到期的判斷：\n${lines.join('\n')}` : '目前沒有到期的判斷。', `累積判定：猜對 ${right}、猜錯 ${wrong}、說不準 ${unsure}`].join('\n\n')
    },
  },
]

type Message = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Json }

// 處理一則訊息；通知（沒有 id）不回覆，回傳 null
export async function handleMessage(message: Message, call: Call): Promise<Json | null> {
  const { id, method, params = {} } = message
  const reply = (result: unknown) => ({ jsonrpc: '2.0', id, result })
  const fail = (code: number, text: string) => ({ jsonrpc: '2.0', id, error: { code, message: text } })
  if (id === undefined || id === null) return null
  if (method === 'initialize') {
    const asked = typeof params.protocolVersion === 'string' ? params.protocolVersion : PROTOCOL_VERSION
    return reply({ protocolVersion: asked, capabilities: { tools: {} }, serverInfo: SERVER_INFO })
  }
  if (method === 'ping') return reply({})
  if (method === 'tools/list') return reply({ tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) })
  if (method === 'tools/call') {
    const tool = TOOLS.find((item) => item.name === params.name)
    if (!tool) return fail(-32602, `沒有這個工具：${String(params.name)}`)
    try {
      const text = await tool.run((params.arguments as Json | undefined) ?? {}, call)
      return reply({ content: [{ type: 'text', text }] })
    } catch (err) {
      return reply({ content: [{ type: 'text', text: `失敗：${err instanceof Error ? err.message : String(err)}` }], isError: true })
    }
  }
  return fail(-32601, `不支援的方法：${String(method)}`)
}

export function serve(call: Call = httpCaller(), input: NodeJS.ReadableStream = process.stdin, output: NodeJS.WritableStream = process.stdout) {
  const lines = createInterface({ input })
  lines.on('line', (line) => {
    if (!line.trim()) return
    let message: Message
    try {
      message = JSON.parse(line) as Message
    } catch {
      output.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: '不是合法的 JSON' } })}\n`)
      return
    }
    void handleMessage(message, call).then((response) => response && output.write(`${JSON.stringify(response)}\n`))
  })
  return lines
}

// 直接執行這個檔案時才啟動（測試匯入時不啟動）
if (process.argv[1] && /mcp\.(js|ts)$/.test(process.argv[1])) {
  process.stderr.write(`StarBrain MCP 已啟動，連到 ${process.env.STARBRAIN_URL || 'http://127.0.0.1:3700'}\n`)
  serve()
}
