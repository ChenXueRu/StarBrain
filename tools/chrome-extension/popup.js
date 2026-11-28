// StarBrain 資訊停駐站 Popup 介面腳本

const DEFAULT_SETTINGS = {
  serverUrl: 'http://127.0.0.1:3700',
  showFloatingButton: true,
}

const el = {
  openDockBtn: document.getElementById('open-dock-btn'),
  pendingBanner: document.getElementById('pending-banner'),
  pendingText: document.getElementById('pending-text'),
  flushBtn: document.getElementById('flush-btn'),
  clipForm: document.getElementById('clip-form'),
  clipText: document.getElementById('clip-text'),
  includeSource: document.getElementById('include-source'),
  sourcePreview: document.getElementById('source-preview'),
  sourceTitle: document.getElementById('source-title'),
  sourceUrl: document.getElementById('source-url'),
  clipNote: document.getElementById('clip-note'),
  clipTopic: document.getElementById('clip-topic'),
  formStatus: document.getElementById('form-status'),
  submitBtn: document.getElementById('submit-btn'),
  serverUrlInput: document.getElementById('server-url'),
  testConnBtn: document.getElementById('test-conn-btn'),
  connStatus: document.getElementById('conn-status'),
  showFloatingBtn: document.getElementById('show-floating-btn'),
}

let pageMeta = { url: '', title: '' }
let saveUrlTimer = null

function normalizeServerUrl(rawUrl) {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : ''
  if (!trimmed) return DEFAULT_SETTINGS.serverUrl
  return trimmed.replace(/\/+$/, '')
}

function isHttpUrl(url) {
  return typeof url === 'string' && /^https?:\/\//i.test(url.trim())
}

function setStatus(target, variant, message) {
  target.className = 'status'
  if (!message) {
    target.classList.add('hidden')
    target.textContent = ''
    return
  }
  target.classList.add(`is-${variant}`)
  target.textContent = message
}

function updateSourcePreview() {
  const hasWebSource = isHttpUrl(pageMeta.url)
  el.includeSource.disabled = !hasWebSource
  if (!hasWebSource) {
    el.includeSource.checked = false
    el.sourceTitle.textContent = pageMeta.title || '目前分頁無網頁標題'
    el.sourceUrl.textContent = '此分頁不是一般網頁，不會附帶來源網址'
    el.sourcePreview.classList.add('is-disabled')
    return
  }

  el.sourceTitle.textContent = pageMeta.title || '（無網頁標題）'
  el.sourceUrl.textContent = pageMeta.url
  el.sourcePreview.classList.toggle('is-disabled', !el.includeSource.checked)
}

async function loadSettings() {
  const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS)
  el.serverUrlInput.value = normalizeServerUrl(stored.serverUrl)
  el.showFloatingBtn.checked = stored.showFloatingButton !== false
}

async function persistSettings() {
  const serverUrl = normalizeServerUrl(el.serverUrlInput.value)
  const showFloatingButton = el.showFloatingBtn.checked
  await chrome.storage.sync.set({ serverUrl, showFloatingButton })
}

async function loadActiveTabSelection() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (!tab) {
      updateSourcePreview()
      return
    }

    pageMeta = {
      url: tab.url || '',
      title: tab.title || '',
    }

    if (typeof tab.id === 'number') {
      try {
        const results = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => ({
            selection: window.getSelection()?.toString() ?? '',
            title: document.title || '',
            url: location.href || '',
          }),
        })
        const data = results?.[0]?.result
        if (data) {
          if (data.url) pageMeta.url = data.url
          if (data.title) pageMeta.title = data.title
          const selectedText = typeof data.selection === 'string' ? data.selection.trim() : ''
          if (selectedText && !el.clipText.value) {
            el.clipText.value = selectedText
          }
        }
      } catch {
        // 特殊分頁（例如 chrome:// 或 Chrome 線上應用程式商店）不允許注入腳本，保留 tab 基本資訊即可
      }
    }
  } catch {
    // 忽略查詢分頁失敗
  }

  updateSourcePreview()
  if (el.clipText.value.trim()) {
    el.clipNote.focus()
  } else {
    el.clipText.focus()
  }
}

async function refreshPendingBanner() {
  try {
    const response = await chrome.runtime.sendMessage({ type: 'GET_PENDING' })
    const list = Array.isArray(response) ? response : response?.pendingClips ?? []
    const count = list.length

    if (count > 0) {
      el.pendingText.textContent = `尚有 ${count} 筆離線暫存待送出`
      el.pendingBanner.classList.remove('hidden')
    } else {
      el.pendingBanner.classList.add('hidden')
    }
  } catch {
    el.pendingBanner.classList.add('hidden')
  }
}

async function handleFormSubmit(event) {
  event.preventDefault()
  const text = el.clipText.value.trim()
  if (!text) {
    setStatus(el.formStatus, 'error', '請先輸入摘錄或靈感內容')
    el.clipText.focus()
    return
  }

  const includeSource = el.includeSource.checked && isHttpUrl(pageMeta.url)
  const note = el.clipNote.value.trim()
  const topic = el.clipTopic.value.trim()

  el.submitBtn.disabled = true
  el.submitBtn.textContent = '送出中…'
  setStatus(el.formStatus, null, '')

  try {
    const response = await chrome.runtime.sendMessage({
      type: 'SAVE_CLIP',
      text,
      ...(includeSource && {
        sourceUrl: pageMeta.url,
        sourceTitle: pageMeta.title,
      }),
      ...(note && { note }),
      ...(topic && { topic }),
    })

    if (response?.ok && response?.queued) {
      setStatus(el.formStatus, 'queued', '目前無法連線，已暫存至待送出佇列。')
      el.clipText.value = ''
      el.clipNote.value = ''
      el.clipTopic.value = ''
    } else if (response?.ok) {
      setStatus(el.formStatus, 'success', '★ 已加入 StarBrain 資訊停駐站！')
      el.clipText.value = ''
      el.clipNote.value = ''
      el.clipTopic.value = ''
    } else {
      setStatus(el.formStatus, 'error', response?.error || '加入失敗，請確認設定後再試。')
    }
  } catch (err) {
    setStatus(el.formStatus, 'error', err?.message || '無法聯絡背景服務，請稍後再試。')
  } finally {
    el.submitBtn.disabled = false
    el.submitBtn.textContent = '加入資訊停駐站'
    await refreshPendingBanner()
  }
}

async function handleFlushQueue() {
  el.flushBtn.disabled = true
  el.flushBtn.textContent = '補送中…'

  try {
    const res = await chrome.runtime.sendMessage({ type: 'FLUSH_QUEUE' })
    const sent = res?.sent ?? 0
    const remaining = res?.remaining ?? 0

    if (remaining === 0 && !res?.error) {
      setStatus(
        el.formStatus,
        'success',
        sent > 0 ? `已成功補送 ${sent} 筆暫存項目！` : '目前沒有待送出的暫存項目。',
      )
    } else {
      const detail = res?.error || '仍有項目未能送出'
      setStatus(
        el.formStatus,
        'error',
        sent > 0
          ? `已補送 ${sent} 筆，尚餘 ${remaining} 筆（${detail}）`
          : `${detail}（尚餘 ${remaining} 筆）`,
      )
    }
  } catch (err) {
    setStatus(el.formStatus, 'error', err?.message || '補送失敗，請稍後再試。')
  } finally {
    el.flushBtn.disabled = false
    el.flushBtn.textContent = '立即補送'
    await refreshPendingBanner()
  }
}

// 連到本機以外的網址時，只向使用者要那一個網址的權限（必須在按鈕點擊當下、還沒 await 別的事之前呼叫）
function requestHostPermission(serverUrl) {
  let parsed
  try {
    parsed = new URL(serverUrl)
  } catch {
    return Promise.resolve(false)
  }
  if (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') return Promise.resolve(true)
  return chrome.permissions.request({ origins: [`${parsed.protocol}//${parsed.hostname}/*`] }).catch(() => false)
}

async function handleTestConnection() {
  const serverUrl = normalizeServerUrl(el.serverUrlInput.value)
  el.serverUrlInput.value = serverUrl
  const granted = await requestHostPermission(serverUrl)
  await persistSettings()
  if (!granted) {
    setStatus(el.connStatus, 'error', '需要允許擴充功能連到這個網址才能送出；請再按一次「測試連線」並選擇允許。')
    return
  }

  el.testConnBtn.disabled = true
  el.testConnBtn.textContent = '測試中…'
  setStatus(el.connStatus, 'info', '正在連線至 StarBrain 伺服器…')

  try {
    const res = await chrome.runtime.sendMessage({
      type: 'TEST_CONNECTION',
      serverUrl,
    })

    if (res?.ok) {
      setStatus(el.connStatus, 'success', `連線成功！伺服器狀態正常（HTTP ${res.status}）。`)
    } else {
      setStatus(el.connStatus, 'error', res?.error || `連線失敗（HTTP ${res?.status ?? 0}）。`)
    }
  } catch (err) {
    setStatus(el.connStatus, 'error', err?.message || '連線測試發生錯誤。')
  } finally {
    el.testConnBtn.disabled = false
    el.testConnBtn.textContent = '測試連線'
  }
}

async function handleOpenDock() {
  const serverUrl = normalizeServerUrl(el.serverUrlInput.value)
  if (!isHttpUrl(serverUrl)) {
    setStatus(el.formStatus, 'error', 'StarBrain 網址格式無效，請先在設定中修正。')
    return
  }
  await chrome.tabs.create({ url: `${serverUrl}/?panel=dock` })
}

el.includeSource.addEventListener('change', updateSourcePreview)
el.clipForm.addEventListener('submit', handleFormSubmit)
el.flushBtn.addEventListener('click', handleFlushQueue)
el.testConnBtn.addEventListener('click', handleTestConnection)
el.openDockBtn.addEventListener('click', handleOpenDock)

// 支援 Ctrl+Enter / Cmd+Enter 快速送出表單
el.clipForm.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault()
    el.clipForm.requestSubmit()
  }
})

el.showFloatingBtn.addEventListener('change', () => {
  void persistSettings()
})

el.serverUrlInput.addEventListener('input', () => {
  clearTimeout(saveUrlTimer)
  saveUrlTimer = setTimeout(() => {
    void persistSettings()
  }, 300)
})

el.serverUrlInput.addEventListener('change', () => {
  clearTimeout(saveUrlTimer)
  el.serverUrlInput.value = normalizeServerUrl(el.serverUrlInput.value)
  void persistSettings()
})

async function init() {
  await loadSettings()
  await Promise.all([loadActiveTabSelection(), refreshPendingBanner()])
}

void init()
