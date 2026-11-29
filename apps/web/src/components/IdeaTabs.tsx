export type IdeaTab = 'ideas' | 'dock'

const TABS: { value: IdeaTab; label: string }[] = [
  { value: 'ideas', label: '收件匣' },
  { value: 'dock', label: '停駐站' },
]

// 頂部列的「想法」打開上次用的那一頁
const TAB_KEY = 'starbrain.ideaTab'
export function lastIdeaTab(): IdeaTab {
  try {
    return localStorage.getItem(TAB_KEY) === 'dock' ? 'dock' : 'ideas'
  } catch {
    return 'ideas'
  }
}
export function rememberIdeaTab(tab: IdeaTab) {
  try {
    localStorage.setItem(TAB_KEY, tab)
  } catch {
    // 無痕模式等存不了就算了
  }
}

// 想法收件匣與資訊停駐站是同一批想法的兩種看法：面板標題處切換
export function IdeaTabs({ current, onSwitch }: { current: IdeaTab; onSwitch: (tab: IdeaTab) => void }) {
  return (
    <div className="segmented idea-tabs" role="group" aria-label="想法的看法">
      {TABS.map((tab) => (
        <button
          key={tab.value}
          type="button"
          aria-pressed={current === tab.value}
          className={`segmented__item ${current === tab.value ? 'segmented__item--on' : ''}`}
          onClick={() => current !== tab.value && onSwitch(tab.value)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}
