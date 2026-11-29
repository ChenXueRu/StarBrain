import { Hono } from 'hono'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { KEYED_PROVIDERS, PROVIDERS, effectiveModel } from '../ai/config.js'
import {
  AI_ANSWER_MAX,
  AI_CONTEXT_MAX,
  COMPARE_MAX,
  COMPARE_MIN,
  FOLLOW_UP_FIELDS,
  IMPORT_CONVERSATION_MAX,
  askFollowUp,
  askUniverse,
  classifyStar,
  compareStars,
  draftProfile,
  finalizeProfile,
  importConversation,
  parseDraft,
  suggestConcepts,
  summarizeConcept,
  tidyConcepts,
  tidyUniverse,
} from '../ai/features.js'
import { createProvider, listModels } from '../ai/providers.js'
import type { AiDeps } from '../ai/providers.js'
import { SecretStore } from '../ai/secrets.js'
import { HttpError, parseBody } from '../http.js'
import { readAiContext, readAiSettings } from './settings.js'

// null 代表清除已儲存的金鑰
const key = z.string().trim().min(1).max(500).nullable().optional()
const keysSchema = z.strictObject({ claude: key, openai: key, gemini: key })
// followUp：整理完要不要順便追問第一個空節點（預設要）
const parseSchema = z.strictObject({ text: z.string().trim().min(1).max(8000), followUp: z.boolean().default(true) })
const importChatSchema = z.strictObject({
  conversation: z.string().trim().min(1).max(IMPORT_CONVERSATION_MAX),
  followUp: z.boolean().default(true),
})
// 前端把目前各節點的內容送來，由伺服器決定下一個要問哪個空節點；skip 是使用者已跳過的節點
const nodeText = z.string().max(8000)
const compareSchema = z.strictObject({ starIds: z.array(z.string().min(1).max(100)).min(COMPARE_MIN).max(COMPARE_MAX) })
const followUpSchema = z.strictObject({
  text: z.string().trim().min(1).max(8000),
  problem: z.string().trim().min(1).max(8000),
  nodes: z.strictObject({
    awareness: nodeText,
    idea: nodeText,
    mindset: nodeText,
    mindsetFrameworks: z.array(z.string().max(100)).max(50),
    thinking: nodeText,
    viewpoint: nodeText,
    conclusion: nodeText,
  }),
  skip: z.array(z.enum(FOLLOW_UP_FIELDS)).max(FOLLOW_UP_FIELDS.length),
  // 匯入 AI 對話的紀錄：AI 觀點摘要，讓追問知道使用者看過什麼
  aiAnswer: z.string().max(AI_ANSWER_MAX).nullable().optional(),
  // 可指定想先追問的空節點，以及換個問法時要避開的先前問題
  focus: z.enum(FOLLOW_UP_FIELDS).optional(),
  avoidQuestion: z.string().trim().max(200).nullable().optional(),
})
const finalizeSchema = z.strictObject({
  summary: z.string().trim().min(1).max(AI_CONTEXT_MAX),
  question: z.string().trim().max(300),
  answer: z.string().trim().min(1).max(1000),
})
const modelsQuery = z.strictObject({ provider: z.enum(PROVIDERS).optional() })
const askSchema = z.strictObject({
  question: z.string().trim().min(1).max(1000),
  days: z.number().int().min(7).max(365).default(30),
})

export function aiRoutes(db: DatabaseSync, deps: AiDeps = {}) {
  const app = new Hono()
  const secrets = new SecretStore(deps.secretsPath, deps.env ?? process.env)

  // 金鑰只回報有沒有，永遠不回傳內容
  const config = () => {
    const settings = readAiSettings(db)
    return {
      ...settings,
      effectiveModel: effectiveModel(settings),
      keys: Object.fromEntries(KEYED_PROVIDERS.map((name) => [name, secrets.has(name)])),
    }
  }
  const provider = () => createProvider(readAiSettings(db), secrets, deps)

  app.get('/config', (c) => c.json(config()))

  app.put('/keys', async (c) => {
    const body = await parseBody(c, keysSchema)
    for (const name of KEYED_PROVIDERS) {
      const value = body[name]
      if (value !== undefined) secrets.set(name, value)
    }
    return c.json(config())
  })

  app.post('/test', async (c) => {
    const ai = provider()
    await ai.generateText('你是連線測試。', '請只回覆「OK」。')
    return c.json({ ok: true, model: ai.model })
  })

  app.post('/parse', async (c) => {
    const { text, followUp } = await parseBody(c, parseSchema)
    return c.json(await parseDraft(db, provider(), text, new Date(), followUp))
  })

  // 匯入 AI 對話：使用者的話整理進節點，AI 的回答只摘要成 aiAnswer；同樣不寫入資料庫
  app.post('/import-chat', async (c) => {
    const { conversation, followUp } = await parseBody(c, importChatSchema)
    return c.json(await importConversation(db, provider(), conversation, new Date(), followUp))
  })

  // 為已有產出的星體建議星系；不寫入資料庫，沒有產出就全部回 null
  app.post('/classify-star/:id', async (c) => c.json(await classifyStar(db, provider(), c.req.param('id'))))

  // 請 AI 替星體標上概念（直接寫入，保留原有的），回傳星體目前的概念
  app.post('/concepts/:id', async (c) => c.json(await suggestConcepts(db, provider(), c.req.param('id'))))

  // 概念頁：請 AI 整理這個概念底下的紀錄，說明反覆出現的看法與想法怎麼變；不寫入資料庫
  app.post('/concept-summary/:id', async (c) => c.json(await summarizeConcept(db, provider(), c.req.param('id'))))

  // 思維決策比較：請 AI 從幾件事最新的紀錄裡找盲區；不寫入資料庫
  app.post('/compare', async (c) => {
    const { starIds } = await parseBody(c, compareSchema)
    return c.json(await compareStars(db, provider(), starIds))
  })

  // 整理宇宙：回傳調整建議，由使用者逐項套用；不寫入資料庫
  app.post('/tidy', async (c) => c.json(await tidyUniverse(db, provider())))

  // 整理我的宇宙（概念）：回傳合併、改名、補上、拿掉概念的建議，由使用者逐項套用；不寫入資料庫
  app.post('/tidy-concepts', async (c) => c.json(await tidyConcepts(db, provider())))

  // 列出本機服務目前有哪些模型；網址只用已儲存的設定。失敗不是錯誤，回空清單加說明
  app.get('/models', async (c) => {
    const query = modelsQuery.safeParse(c.req.query())
    if (!query.success) throw new HttpError(400, '服務名稱不正確')
    const settings = readAiSettings(db)
    return c.json(await listModels(settings, query.data.provider ?? settings.provider, deps.fetch))
  })

  app.post('/follow-up', async (c) => {
    const { text, problem, nodes, skip, aiAnswer, focus, avoidQuestion } = await parseBody(c, followUpSchema)
    return c.json({
      followUp: await askFollowUp(provider(), text, problem, nodes, skip, readAiContext(db), { aiAnswer, focus, avoidQuestion }),
    })
  })

  // 給 AI 的背景說明：先根據已存的內容擬草稿（附一個問題），使用者回答後再融入說明
  app.post('/profile/draft', async (c) => c.json(await draftProfile(db, provider())))

  app.post('/profile/finalize', async (c) => {
    const { summary, question, answer } = await parseBody(c, finalizeSchema)
    return c.json({ summary: await finalizeProfile(provider(), summary, question, answer) })
  })

  app.post('/ask', async (c) => {
    const { question, days } = await parseBody(c, askSchema)
    return c.json({ answer: await askUniverse(db, provider(), question, days) })
  })

  return app
}
