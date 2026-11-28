// StarBrain 資訊停駐站網頁內容腳本（Shadow DOM 隔離樣式）

(() => {
  if (window.__starbrainClipperInjected) return
  window.__starbrainClipperInjected = true

  const HOST_ID = 'starbrain-dock-clipper-host'
  const VIEWPORT_MARGIN = 12
  const TOAST_DURATION_MS = 2500

  let ui = null
  let checkSeq = 0
  let hideToastTimer = null
  let removeToastTimer = null
  let currentText = ''
  let lastPointer = null
  let isSending = false

  function ensureUi() {
    if (ui && ui.host.isConnected) return ui

    const existing = document.getElementById(HOST_ID)
    if (existing) existing.remove()

    const host = document.createElement('div')
    host.id = HOST_ID
    host.style.cssText =
      'all: initial; position: fixed; inset: 0; pointer-events: none; z-index: 2147483647;'

    const shadow = host.attachShadow({ mode: 'open' })

    const style = document.createElement('style')
    style.textContent = `
      :host {
        all: initial;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif;
      }

      .sb-btn {
        position: fixed;
        top: 0;
        left: 0;
        display: none;
        align-items: center;
        gap: 6px;
        padding: 7px 13px;
        border-radius: 9999px;
        border: 1px solid rgba(255, 217, 138, 0.42);
        background: linear-gradient(135deg, rgba(16, 21, 48, 0.96), rgba(9, 12, 28, 0.98));
        color: #f8f6ee;
        font-size: 13px;
        font-weight: 600;
        line-height: 1.2;
        letter-spacing: 0.02em;
        white-space: nowrap;
        cursor: pointer;
        pointer-events: auto;
        user-select: none;
        box-shadow: 0 8px 24px rgba(3, 5, 16, 0.55), 0 0 0 1px rgba(255, 217, 138, 0.12);
        backdrop-filter: blur(8px);
        transition: transform 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease, opacity 0.14s ease;
      }

      .sb-btn:hover {
        transform: translateY(-1px);
        border-color: rgba(255, 217, 138, 0.8);
        box-shadow: 0 10px 28px rgba(3, 5, 16, 0.68), 0 0 14px rgba(255, 217, 138, 0.24);
      }

      .sb-btn:active {
        transform: translateY(0);
      }

      .sb-btn-star {
        color: #ffd98a;
        font-size: 13px;
        line-height: 1;
      }

      .sb-toast {
        position: fixed;
        right: 22px;
        bottom: 22px;
        display: none;
        align-items: center;
        gap: 8px;
        max-width: min(360px, calc(100vw - 32px));
        padding: 11px 15px;
        border-radius: 12px;
        border: 1px solid rgba(255, 217, 138, 0.35);
        background: radial-gradient(circle at top right, rgba(38, 48, 96, 0.95), rgba(11, 14, 32, 0.97));
        color: #f4f6ff;
        font-size: 13px;
        line-height: 1.45;
        pointer-events: auto;
        box-shadow: 0 12px 32px rgba(2, 4, 14, 0.62);
        backdrop-filter: blur(10px);
        opacity: 0;
        transform: translateY(8px);
        transition: opacity 0.25s ease, transform 0.25s ease;
      }

      .sb-toast.is-visible {
        opacity: 1;
        transform: translateY(0);
      }

      .sb-toast.is-queued {
        border-color: rgba(251, 191, 36, 0.55);
      }

      .sb-toast.is-error {
        border-color: rgba(248, 113, 113, 0.6);
      }

      .sb-toast-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        flex-shrink: 0;
        background: #ffd98a;
        box-shadow: 0 0 8px rgba(255, 217, 138, 0.75);
      }

      .sb-toast.is-queued .sb-toast-dot {
        background: #fbbf24;
        box-shadow: 0 0 8px rgba(251, 191, 36, 0.75);
      }

      .sb-toast.is-error .sb-toast-dot {
        background: #f87171;
        box-shadow: 0 0 8px rgba(248, 113, 113, 0.75);
      }
    `

    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'sb-btn'
    button.setAttribute('aria-label', '將反白文字加入 StarBrain 資訊停駐站')

    const starSpan = document.createElement('span')
    starSpan.className = 'sb-btn-star'
    starSpan.textContent = '★'

    const labelSpan = document.createElement('span')
    labelSpan.textContent = '加入停駐站'

    button.append(starSpan, labelSpan)

    // 防止點擊浮動鈕時清掉網頁上的選取區
    button.addEventListener('mousedown', (event) => {
      event.preventDefault()
      event.stopPropagation()
    })

    button.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      void handleClipClick()
    })

    const toast = document.createElement('div')
    toast.className = 'sb-toast'
    toast.setAttribute('role', 'status')

    const toastDot = document.createElement('span')
    toastDot.className = 'sb-toast-dot'

    const toastText = document.createElement('span')
    toast.append(toastDot, toastText)

    shadow.append(style, button, toast)
    const container = document.documentElement || document.body
    container.appendChild(host)

    ui = { host, shadow, button, toast, toastText }
    return ui
  }

  function hideFloatingButton() {
    currentText = ''
    if (!ui) return
    ui.button.style.display = 'none'
  }

  function isPasswordInputFocused() {
    let active = document.activeElement
    while (active && active.shadowRoot && active.shadowRoot.activeElement) {
      active = active.shadowRoot.activeElement
    }
    if (!active) return false
    return active.tagName === 'INPUT' && (active.type || '').toLowerCase() === 'password'
  }

  function getSelectionRect(selection) {
    if (selection.rangeCount > 0) {
      const range = selection.getRangeAt(0)
      const rect = range.getBoundingClientRect()
      if (rect && (rect.width > 0 || rect.height > 0)) {
        return rect
      }
      const rects = range.getClientRects()
      if (rects.length > 0 && (rects[0].width > 0 || rects[0].height > 0)) {
        return rects[0]
      }
    }

    if (lastPointer) {
      return {
        left: lastPointer.x,
        right: lastPointer.x,
        top: lastPointer.y,
        bottom: lastPointer.y,
        width: 0,
        height: 0,
      }
    }
    return null
  }

  function clamp(value, min, max) {
    if (max < min) return min
    return Math.min(Math.max(value, min), max)
  }

  function positionButton(button, rect) {
    button.style.visibility = 'hidden'
    button.style.display = 'inline-flex'

    const btnWidth = button.offsetWidth || 124
    const btnHeight = button.offsetHeight || 32
    const vw = window.innerWidth
    const vh = window.innerHeight

    const preferredLeft = rect.left + rect.width / 2 - btnWidth / 2
    const left = clamp(preferredLeft, VIEWPORT_MARGIN, vw - btnWidth - VIEWPORT_MARGIN)

    let top = rect.bottom + 8
    if (top + btnHeight + VIEWPORT_MARGIN > vh) {
      top = rect.top - btnHeight - 8
    }
    top = clamp(top, VIEWPORT_MARGIN, vh - btnHeight - VIEWPORT_MARGIN)

    button.style.left = `${Math.round(left)}px`
    button.style.top = `${Math.round(top)}px`
    button.style.visibility = 'visible'
  }

  function showToast(message, variant = 'success') {
    const { toast, toastText } = ensureUi()
    clearTimeout(hideToastTimer)
    clearTimeout(removeToastTimer)

    toast.classList.remove('is-visible', 'is-queued', 'is-error')
    if (variant === 'queued') toast.classList.add('is-queued')
    if (variant === 'error') toast.classList.add('is-error')

    toastText.textContent = message
    toast.style.display = 'flex'

    requestAnimationFrame(() => {
      toast.classList.add('is-visible')
    })

    hideToastTimer = setTimeout(() => {
      toast.classList.remove('is-visible')
      removeToastTimer = setTimeout(() => {
        toast.style.display = 'none'
      }, 280)
    }, TOAST_DURATION_MS)
  }

  async function handleClipClick() {
    const text = currentText || window.getSelection()?.toString().trim() || ''
    if (text.length < 2 || isSending) return

    isSending = true
    hideFloatingButton()

    try {
      const response = await chrome.runtime.sendMessage({
        type: 'SAVE_CLIP',
        text,
        sourceUrl: location.href,
        sourceTitle: document.title,
      })

      if (response?.ok && response?.queued) {
        showToast('目前無法連線，已暫存至待送出佇列', 'queued')
      } else if (response?.ok) {
        showToast('★ 已加入 StarBrain 資訊停駐站', 'success')
      } else {
        showToast(response?.error || '加入資訊停駐站失敗', 'error')
      }
    } catch {
      showToast('無法聯絡擴充功能背景服務，請重新整理後再試', 'error')
    } finally {
      isSending = false
    }
  }

  async function evaluateSelection() {
    const seq = ++checkSeq

    if (isPasswordInputFocused()) {
      hideFloatingButton()
      return
    }

    const selection = window.getSelection()
    const text = selection ? selection.toString().trim() : ''
    if (text.length < 2) {
      hideFloatingButton()
      return
    }

    let showFloatingButton = true
    try {
      const settings = await chrome.storage.sync.get({ showFloatingButton: true })
      showFloatingButton = settings.showFloatingButton !== false
    } catch {
      showFloatingButton = true
    }

    if (seq !== checkSeq) return
    if (!showFloatingButton) {
      hideFloatingButton()
      return
    }

    const latestSelection = window.getSelection()
    const latestText = latestSelection ? latestSelection.toString().trim() : ''
    if (latestText.length < 2 || isPasswordInputFocused()) {
      hideFloatingButton()
      return
    }

    const rect = getSelectionRect(latestSelection)
    if (!rect) {
      hideFloatingButton()
      return
    }

    currentText = latestText
    const { button } = ensureUi()
    positionButton(button, rect)
  }

  function scheduleEvaluation() {
    setTimeout(() => {
      void evaluateSelection()
    }, 0)
  }

  document.addEventListener('mouseup', (event) => {
    if (ui && event.composedPath().includes(ui.host)) return
    lastPointer = { x: event.clientX, y: event.clientY }
    scheduleEvaluation()
  })

  document.addEventListener('keyup', (event) => {
    if (event.key === 'Escape') {
      hideFloatingButton()
      return
    }
    scheduleEvaluation()
  })

  window.addEventListener('scroll', hideFloatingButton, { passive: true, capture: true })
  window.addEventListener('resize', hideFloatingButton, { passive: true })

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === 'SHOW_TOAST' && message.message) {
      showToast(message.message, message.variant || 'success')
    }
  })
})()
