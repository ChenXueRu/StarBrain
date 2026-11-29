import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { createApp } from './app.js'
import { openDb } from './db.js'
import { handleMessage } from './mcp.js'

// 用記憶體裡的後端代替真正的 HTTP 連線
function setup() {
  const app = createApp(openDb(':memory:'))
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    const data = text ? JSON.parse(text) : null
    if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`)
    return data
  }
  const rpc = (id: number, method: string, params?: Record<string, unknown>) => handleMessage({ jsonrpc: '2.0', id, method, params }, call)
  const tool = async (name: string, args: Record<string, unknown> = {}) => {
    const res = (await rpc(9, 'tools/call', { name, arguments: args })) as { result: { content: { text: string }[]; isError?: boolean } }
    return { text: res.result.content[0].text, isError: res.result.isError === true }
  }
  return { call, rpc, tool }
}

describe('MCP', () => {
  test('初始化、列出工具；通知不回覆，不認得的方法回錯誤', async () => {
    const { rpc } = setup()
    const init = (await rpc(1, 'initialize', { protocolVersion: '2025-03-26' })) as { result: { protocolVersion: string; capabilities: unknown } }
    assert.equal(init.result.protocolVersion, '2025-03-26')
    assert.deepEqual(init.result.capabilities, { tools: {} })
    const list = (await rpc(2, 'tools/list')) as { result: { tools: { name: string }[] } }
    assert.deepEqual(
      list.result.tools.map((tool) => tool.name),
      ['search_records', 'get_event', 'list_concepts', 'add_idea', 'add_record', 'due_checks'],
    )
    assert.equal(await handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, async () => null), null)
    assert.equal(((await rpc(3, 'nope')) as { error: { code: number } }).error.code, -32601)
  })

  test('寫入紀錄與想法、搜尋、讀事件、列概念；後端的錯誤變成工具錯誤', async () => {
    const { call, tool } = setup()
    const saved = await tool('add_record', {
      title: '研讀記憶體報告',
      trigger: '讀了一份記憶體產業報告',
      judgment: '明年供給偏緊',
      concepts: ['記憶體週期', '供需'],
    })
    assert.match(saved.text, /新事件「研讀記憶體報告」/)
    // 同主題再記一次：記到同一件事，概念保留並補上新的
    await tool('add_record', { title: '研讀記憶體報告', judgment: '報價開始轉弱', concepts: ['報價'] })
    const graph = await call('GET', '/api/graph')
    assert.equal(graph.stars.length, 1)
    assert.deepEqual(graph.concepts.map((c: { name: string }) => c.name).sort(), ['供需', '報價', '記憶體週期'].sort())

    const found = await tool('search_records', { query: '記憶體 偏緊' })
    assert.match(found.text, /判斷：明年供給偏緊/)
    assert.equal((await tool('search_records', { query: '找不到的字' })).text, '沒有符合的紀錄。')

    const event = await tool('get_event', { starId: graph.stars[0].id })
    assert.match(event.text, /紀錄 2/)
    assert.match(event.text, /- 判斷：報價開始轉弱/)
    assert.match((await tool('list_concepts')).text, /- 記憶體週期（1 件事）/)

    assert.equal((await tool('add_idea', { text: '看看 HBM 的產能', sourceUrl: 'https://example.com/a' })).text, '已放進想法收件匣。')
    assert.equal((await call('GET', '/api/ideas'))[0].sourceUrl, 'https://example.com/a')

    const bad = await tool('add_idea', { text: 'x', sourceUrl: 'ftp://nope' })
    assert.ok(bad.isError)
    assert.ok((await tool('get_event', { starId: 'nope' })).isError)
    assert.match((await tool('due_checks')).text, /目前沒有到期的判斷/)
  })
})
