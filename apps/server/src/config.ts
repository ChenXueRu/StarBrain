import { existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// src/ 與 dist/ 都在 apps/server 底下，往上三層就是專案根目錄
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

const envFile = resolve(repoRoot, '.env')
if (existsSync(envFile)) process.loadEnvFile(envFile)

const dataDir = resolve(process.env.STARBRAIN_DATA_DIR || resolve(homedir(), '.starbrain'))
// 留空（.env 範本的預設）視為沒設定
const keep = process.env.STARBRAIN_BACKUP_KEEP ? Math.floor(Number(process.env.STARBRAIN_BACKUP_KEEP)) : NaN

export const config = {
  port: Number(process.env.PORT ?? 3700),
  // 個人資料一律放在專案資料夾以外，發佈到 GitHub 時才不會帶出去
  dataDir,
  // 備份預設放在資料夾旁邊；可改到 Google Drive 電腦版的資料夾，備份就會同步到雲端
  backupDir: resolve(process.env.STARBRAIN_BACKUP_DIR || resolve(dataDir, 'backups')),
  backupKeep: Number.isFinite(keep) ? Math.max(1, keep) : 30,
  webDist: resolve(repoRoot, 'apps/web/dist'),
  // 資料夾收件匣：放進這個資料夾的 SB_*.json 會自動匯入（例如 Google Drive 電腦版同步的資料夾）；留空則不啟用
  dropDir: process.env.STARBRAIN_DROP_DIR ? resolve(process.env.STARBRAIN_DROP_DIR) : null,
  // 從外部資料庫匯入的唯讀宇宙（衍生檔，data/ 已被 .gitignore 排除）
  universesDir: resolve(process.env.STARBRAIN_UNIVERSES_DIR || resolve(repoRoot, 'data/universes')),
}

const outsideRepo = (dir: string) => {
  const fromRoot = relative(repoRoot, dir)
  return fromRoot.startsWith('..') || isAbsolute(fromRoot)
}
if (!outsideRepo(config.dataDir)) {
  throw new Error(`STARBRAIN_DATA_DIR 不能放在專案資料夾內：${config.dataDir}`)
}
if (!outsideRepo(config.backupDir)) {
  throw new Error(`STARBRAIN_BACKUP_DIR 不能放在專案資料夾內：${config.backupDir}`)
}

mkdirSync(config.dataDir, { recursive: true })
// 備份資料夾可能在還沒掛載的雲端硬碟上（例如開機時 Google Drive 晚幾秒才出現），
// 建不起來不影響啟動；每次備份前會再建立一次，排程每小時重試
try {
  mkdirSync(config.backupDir, { recursive: true })
} catch (err) {
  console.error(`暫時無法建立備份資料夾 ${config.backupDir}，稍後備份時會再試`, err)
}
