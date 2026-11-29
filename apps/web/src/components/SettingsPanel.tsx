import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { AiSection } from './AiSection'
import { BackupSection } from './BackupSection'
import { InboxSection } from './InboxSection'
import { TidySection } from './TidySection'

type Props = {
  open: boolean
  onClose: () => void
  onAiChanged: () => Promise<void>
  // 還原或匯入後整批資料被取代；App 負責重抓星體、想法並顯示提示
  onDataReplaced: (message: string) => void
  // 整理我的宇宙套用了一項建議，關聯圖要重抓
  onStructureChanged: () => void
}

export function SettingsPanel({
  open,
  onClose,
  onAiChanged,
  onDataReplaced,
  onStructureChanged,
}: Props) {
  const [dataVersion, setDataVersion] = useState(0)

  useEffect(() => {
    if (!open) return
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="overlay" onClick={onClose}>
      <aside className="panel" role="dialog" aria-label="設定" onClick={(e) => e.stopPropagation()}>
        <header className="panel__header">
          <h2>設定</h2>
          <button className="icon-button" aria-label="關閉" onClick={onClose}>
            <X size={20} />
          </button>
        </header>

        {/* 資料被取代後換掉 key，重新載入設定 */}
        <AiSection key={`ai-${dataVersion}`} onChanged={onAiChanged} />
        <TidySection key={`tidy-${dataVersion}`} onChanged={onStructureChanged} />
        <InboxSection key={`inbox-${dataVersion}`} />
        <BackupSection
          onDataReplaced={(message) => {
            setDataVersion((version) => version + 1)
            onDataReplaced(message)
          }}
        />
      </aside>
    </div>
  )
}
