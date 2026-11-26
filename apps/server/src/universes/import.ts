// 從案例庫產生唯讀宇宙：
//   npm run import:playbook -w apps/server -- "<案例庫資料夾>"
// 只讀案例庫的 frontend/dist/playbook.js、data.js 與 playbook/host-reasoning-playbook.md，不執行、不修改它們。
// 產物寫到 data/universes/<id>/（.gitignore 已排除），可用 STARBRAIN_UNIVERSES_DIR 改位置
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { config } from '../config.js'
import { convertPlaybook, parseWindowData } from './playbook.js'
import { CARDS_FILE, UNIVERSE_FILE } from './store.js'

// 宇宙在 StarBrain 裡顯示的名稱（手冊本身的標題另外記在 source.title）
const UNIVERSE_TITLE = '股癌的小宇宙'

const library = process.argv[2]
if (!library) {
  console.error('用法：npm run import:playbook -w apps/server -- "<案例庫資料夾>"')
  process.exit(1)
}

const FILES = {
  playbook: 'frontend/dist/playbook.js',
  cards: 'frontend/dist/data.js',
  markdown: 'playbook/host-reasoning-playbook.md',
}

const read = (path: string) => {
  const buffer = readFileSync(join(resolve(library), path))
  return { text: buffer.toString('utf8'), sha256: createHash('sha256').update(buffer).digest('hex') }
}

const playbook = read(FILES.playbook)
const cards = read(FILES.cards)
const markdown = read(FILES.markdown)

const { universe, cards: converted } = convertPlaybook({
  playbook: parseWindowData(playbook.text, 'PLAYBOOK_DATA'),
  library: parseWindowData(cards.text, 'LIBRARY_DATA'),
  markdown: markdown.text,
  files: Object.entries(FILES).map(([key, path]) => ({ path, sha256: { playbook, cards, markdown }[key as keyof typeof FILES].sha256 })),
  importedAt: new Date().toISOString(),
  title: UNIVERSE_TITLE,
})

const out = join(config.universesDir, universe.id)
mkdirSync(out, { recursive: true })
// 先寫暫存檔再改名，伺服器不會讀到寫一半的檔案；卡片先寫，宇宙檔換掉時卡片已經是新的
const write = (name: string, value: unknown) => {
  const file = join(out, name)
  writeFileSync(`${file}.tmp`, JSON.stringify(value))
  renameSync(`${file}.tmp`, file)
}
write(CARDS_FILE, converted)
write(UNIVERSE_FILE, universe)
writeFileSync(
  join(out, 'README.txt'),
  `${universe.derived}\n\n宇宙名稱：${universe.title}（手冊標題：${universe.source.title}）\n來源：${resolve(library)}\n手冊版本：${universe.source.playbookVersion}（built_at ${universe.source.playbookBuiltAt}）\n卡片資料：built_at ${universe.source.cardsBuiltAt}\n匯入時間：${universe.importedAt}\n`,
)

const linked = new Set(universe.entries.flatMap((entry) => entry.cardIds))
console.log(`已匯入「${universe.title}」${universe.source.playbookVersion} 到 ${out}`)
console.log(`條目 ${universe.entries.length}、卡片 ${converted.length}（被引用 ${linked.size}）、版本 ${universe.versions.length}、試跑 ${universe.trials.length}`)
