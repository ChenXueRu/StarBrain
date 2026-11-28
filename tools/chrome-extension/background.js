// StarBrain 資訊停駐站 Chrome 擴充功能背景 Service Worker

const DEFAULT_SETTINGS = {
  serverUrl: 'http://127.0.0.1:3700',
  showFloatingButton: true,
}

const CONTEXT_MENU_ID = 'starbrain-clip-selection'
const PENDING_CLIPS_KEY = 'pendingClips'
const REQUEST_TIMEOUT_MS = 10000

// 序列化佇列讀寫，避免併發寫入遺失待送出項目
let queueChain = Promise.resolve()

function withQueueLock(task) {
  const next = queueChain.then(task, task)
  queueChain = next.catch(() => {})
  return next
}

function normalizeServerUrl(rawUrl) {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : ''
  if (!trimmed) return DEFAULT_SETTINGS.serverUrl
  return trimmed.replace(/\/+$/, '')
}

function isValidHttpUrl(url) {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

function isUnreachableStatus(status) {
  return status === 502 || status === 503 || status === 504 || (status >= 520 && status <= 530)
}

async function getSettings() {
  const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS)
  return {
    serverUrl: normalizeServerUrl(stored.serverUrl),
    showFloatingButton: stored.showFloatingButton !== false,
  }
}

async function readPendingClips() {
  const data = await chrome.storage.local.get({ [PENDING_CLIPS_KEY]: [] })
  return Array.isArray(data[PENDING_CLIPS_KEY]) ? data[PENDING_CLIPS_KEY] : []
}

async function writePendingClips(clips) {
  await chrome.storage.local.set({ [PENDING_CLIPS_KEY]: clips })
}

async function updateBadge() {
  try {
    const clips = await readPendingClips()
    const count = clips.length
    await chrome.action.setBadgeText({ text: count > 0 ? String(count) : '' })
    if (count > 0) {
      await chrome.action.setBadgeBackgroundColor({ color: '#e11d48' })
      await chrome.action.setBadgeTextColor({ color: '#ffffff' })
    }
  } catch {
    // 忽略 Service Worker 初始化期間的偶發錯誤
  }
}

async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const fetchOptions = {
      ...options,
      signal: controller.signal,
    }
    if (url.startsWith('https://')) {
      fetchOptions.credentials = 'include'
    }
    return await fetch(url, fetchOptions)
  } finally {
    clearTimeout(timer)
  }
}

async function parseJsonSafe(response) {
  const contentType = response.headers.get('content-type') || ''
  if (!contentType.includes('application/json')) return null
  return response.json().catch(() => null)
}

function isHtmlAuthRedirect(response) {
  const contentType = response.headers.get('content-type') || ''
  return contentType.includes('text/html')
}

// 本機以外的網址要使用者在設定按「測試連線」時允許過才連得到
async function hasHostPermission(serverUrl) {
  const { protocol, hostname } = new URL(serverUrl)
  if (hostname === '127.0.0.1' || hostname === 'localhost') return true
  return chrome.permissions.contains({ origins: [`${protocol}//${hostname}/*`] }).catch(() => false)
}

const PERMISSION_ERROR = '尚未允許連到 StarBrain 網址：請打開擴充功能的「設定」，按「測試連線」並選擇允許。'

async function postIdea(serverUrl, payload) {
  if (!isValidHttpUrl(serverUrl)) {
    return {
      ok: false,
      unreachable: false,
      status: 0,
      error: 'StarBrain 伺服器網址格式無效，請檢查設定。',
    }
  }
  if (!(await hasHostPermission(serverUrl))) {
    return { ok: false, unreachable: false, status: 0, error: PERMISSION_ERROR }
  }

  let response
  try {
    response = await fetchWithTimeout(`${serverUrl}/api/ideas`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
    })
  } catch (err) {
    const isTimeout = err?.name === 'AbortError'
    return {
      ok: false,
      unreachable: true,
      status: 0,
      error: isTimeout ? '連線 StarBrain 伺服器逾時' : '無法連線至 StarBrain 伺服器',
    }
  }

  if (isUnreachableStatus(response.status)) {
    return {
      ok: false,
      unreachable: true,
      status: response.status,
      error: `StarBrain 伺服器暫時無法使用（HTTP ${response.status}）`,
    }
  }

  if (isHtmlAuthRedirect(response)) {
    return {
      ok: false,
      unreachable: false,
      status: response.status || 401,
      error: '需要通過 Cloudflare Access 驗證，請先在瀏覽器開啟 StarBrain 完成登入。',
    }
  }

  if (!response.ok) {
    const body = await parseJsonSafe(response)
    const detail = body?.error || body?.message || `送出失敗（HTTP ${response.status}）`
    return {
      ok: false,
      unreachable: false,
      status: response.status,
      error: detail,
    }
  }

  return { ok: true, status: response.status }
}

async function enqueuePendingClip(payload) {
  return withQueueLock(async () => {
    const clips = await readPendingClips()
    clips.push(payload)
    await writePendingClips(clips)
    await updateBadge()
    return clips.length
  })
}

async function flushQueue() {
  return withQueueLock(async () => {
    const clips = await readPendingClips()
    if (clips.length === 0) {
      await updateBadge()
      return { sent: 0, remaining: 0, error: null }
    }

    const { serverUrl } = await getSettings()
    let sent = 0

    for (let i = 0; i < clips.length; i++) {
      const result = await postIdea(serverUrl, clips[i])
      if (!result.ok) {
        const remainingClips = clips.slice(i)
        await writePendingClips(remainingClips)
        await updateBadge()
        return {
          sent,
          remaining: remainingClips.length,
          error: result.error || '補送待送出佇列失敗',
        }
      }
      sent++
    }

    await writePendingClips([])
    await updateBadge()
    return { sent, remaining: 0, error: null }
  })
}

function buildIdeaPayload(input) {
  const cleanText = typeof input?.text === 'string' ? input.text.trim() : ''
  if (!cleanText) return null

  const sourceUrl = typeof input?.sourceUrl === 'string' ? input.sourceUrl.trim() : ''
  const sourceTitle = typeof input?.sourceTitle === 'string' ? input.sourceTitle.trim() : ''
  const note = typeof input?.note === 'string' ? input.note.trim() : ''
  const topic = typeof input?.topic === 'string' ? input.topic.trim() : ''

  return {
    text: cleanText,
    clientRef: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    ...(sourceUrl && { sourceUrl }),
    ...(sourceTitle && { sourceTitle }),
    ...(note && { note }),
    ...(topic && { topic }),
  }
}

async function saveClip(input) {
  const payload = buildIdeaPayload(input)
  if (!payload) {
    return { ok: false, queued: false, error: '摘錄內容不可為空' }
  }

  const { serverUrl } = await getSettings()
  const result = await postIdea(serverUrl, payload)

  if (result.unreachable) {
    await enqueuePendingClip(payload)
    return { ok: true, queued: true }
  }

  if (!result.ok) {
    return {
      ok: false,
      queued: false,
      status: result.status,
      error: result.error,
    }
  }

  // 送出成功時順便補送先前離線暫存的項目
  try {
    await flushQueue()
  } catch {
    // 補送失敗不影響本次成功結果
  }

  return { ok: true, queued: false }
}

async function testConnection(rawUrl) {
  const serverUrl = normalizeServerUrl(rawUrl)
  if (!isValidHttpUrl(serverUrl)) {
    return {
      ok: false,
      status: 0,
      error: '請輸入以 http:// 或 https:// 開頭的有效網址',
    }
  }
  if (!(await hasHostPermission(serverUrl))) {
    return { ok: false, status: 0, error: PERMISSION_ERROR }
  }

  let response
  try {
    response = await fetchWithTimeout(`${serverUrl}/api/health`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    })
  } catch (err) {
    const isTimeout = err?.name === 'AbortError'
    return {
      ok: false,
      status: 0,
      error: isTimeout ? '連線逾時，請確認伺服器是否運行中' : '無法連線至伺服器，請確認網址與服務狀態',
    }
  }

  if (isHtmlAuthRedirect(response)) {
    return {
      ok: false,
      status: response.status || 401,
      error: '伺服器回傳登入頁面，請先在瀏覽器開啟該網址完成 Cloudflare Access 驗證。',
    }
  }

  const body = await parseJsonSafe(response)
  if (!response.ok || body?.ok !== true) {
    return {
      ok: false,
      status: response.status,
      error: `伺服器回應異常（HTTP ${response.status}）`,
    }
  }

  return { ok: true, status: response.status, error: null }
}

async function notifyTabToast(tabId, message, variant = 'success') {
  if (typeof tabId !== 'number') return
  try {
    await chrome.tabs.sendMessage(tabId, {
      type: 'SHOW_TOAST',
      message,
      variant,
    })
  } catch {
    // 部分特殊分頁（例如 chrome://）無法接收訊息，安靜忽略
  }
}

function getToastFromSaveResult(result) {
  if (result.ok && result.queued) {
    return { message: '目前無法連線，已暫存至待送出佇列', variant: 'queued' }
  }
  if (result.ok) {
    return { message: '★ 已加入 StarBrain 資訊停駐站', variant: 'success' }
  }
  return { message: result.error || '加入資訊停駐站失敗', variant: 'error' }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create(
      {
        id: CONTEXT_MENU_ID,
        title: '加入 StarBrain 資訊停駐站',
        contexts: ['selection'],
      },
      () => {
        void chrome.runtime.lastError
      },
    )
  })
  void updateBadge()
})

chrome.runtime.onStartup.addListener(() => {
  void updateBadge()
})

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== CONTEXT_MENU_ID) return
  const text = (info.selectionText ?? '').trim()
  if (!text) {
    await notifyTabToast(tab?.id, '請先反白一段文字', 'info')
    return
  }

  const result = await saveClip({
    text,
    sourceUrl: tab?.url,
    sourceTitle: tab?.title,
  })
  const toast = getToastFromSaveResult(result)
  await notifyTabToast(tab?.id, toast.message, toast.variant)
})

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'clip-selection') return
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!tab?.id) return

  let selectedText = ''
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => window.getSelection()?.toString() ?? '',
    })
    selectedText = (results?.[0]?.result ?? '').trim()
  } catch {
    await notifyTabToast(tab.id, '無法讀取此頁面的反白文字', 'error')
    return
  }

  if (!selectedText) {
    await notifyTabToast(tab.id, '請先反白一段文字', 'info')
    return
  }

  const result = await saveClip({
    text: selectedText,
    sourceUrl: tab.url,
    sourceTitle: tab.title,
  })
  const toast = getToastFromSaveResult(result)
  await notifyTabToast(tab.id, toast.message, toast.variant)
})

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const type = message?.type

  if (type === 'SAVE_CLIP') {
    const data = message.payload ?? message
    saveClip({
      text: data.text,
      sourceUrl: data.sourceUrl,
      sourceTitle: data.sourceTitle,
      note: data.note,
      topic: data.topic,
    })
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, queued: false, error: err?.message || '儲存失敗' }))
    return true
  }

  if (type === 'GET_PENDING') {
    readPendingClips()
      .then((pendingClips) => sendResponse({ pendingClips }))
      .catch((err) => sendResponse({ pendingClips: [], error: err?.message || '讀取失敗' }))
    return true
  }

  if (type === 'FLUSH_QUEUE') {
    flushQueue()
      .then(sendResponse)
      .catch((err) => sendResponse({ sent: 0, remaining: 0, error: err?.message || '補送失敗' }))
    return true
  }

  if (type === 'TEST_CONNECTION') {
    const data = message.payload ?? message
    testConnection(data.serverUrl)
      .then(sendResponse)
      .catch((err) => sendResponse({ ok: false, status: 0, error: err?.message || '連線測試失敗' }))
    return true
  }

  return false
})
