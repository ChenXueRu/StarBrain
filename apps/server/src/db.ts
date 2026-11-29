import { DatabaseSync } from 'node:sqlite'

// 依序套用；第 N 個項目會把 user_version 升到 N。已發佈的項目不可修改，只能在尾端新增
export const migrations: string[] = [
  `
  CREATE TABLE categories (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    color TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE star_groups (
    id TEXT PRIMARY KEY,
    level INTEGER NOT NULL CHECK (level BETWEEN 1 AND 10),
    name TEXT NOT NULL,
    description TEXT,
    parent_id TEXT REFERENCES star_groups(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE stars (
    id TEXT PRIMARY KEY,
    topic TEXT NOT NULL,
    goal TEXT,
    category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
    group_id TEXT REFERENCES star_groups(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE records (
    id TEXT PRIMARY KEY,
    star_id TEXT NOT NULL REFERENCES stars(id) ON DELETE CASCADE,
    occurred_at TEXT NOT NULL,
    problem TEXT NOT NULL,
    awareness TEXT,
    idea TEXT,
    mindset TEXT,
    thinking TEXT,
    viewpoint TEXT,
    conclusion TEXT,
    outcome TEXT NOT NULL DEFAULT 'unknown' CHECK (outcome IN ('success', 'failure', 'unknown')),
    mode TEXT NOT NULL DEFAULT 'active' CHECK (mode IN ('active', 'background')),
    source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'ai')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_records_star_id ON records(star_id);
  CREATE INDEX idx_records_occurred_at ON records(occurred_at);

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE ideas (
    id TEXT PRIMARY KEY,
    text TEXT NOT NULL,
    done_at TEXT,
    source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'hub')),
    source_ref TEXT UNIQUE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_ideas_created_at ON ideas(created_at);
  `,
  `
  ALTER TABLE records ADD COLUMN client_ref TEXT;
  ALTER TABLE ideas ADD COLUMN client_ref TEXT;
  CREATE UNIQUE INDEX idx_records_client_ref ON records(client_ref);
  CREATE UNIQUE INDEX idx_ideas_client_ref ON ideas(client_ref);
  `,
  `
  ALTER TABLE records ADD COLUMN mindset_frameworks TEXT;
  `,
  // 群組由四層改為三層（星系、星系團、超星系團）：原本的星系群（層級 2）改掛到原星系團的上層，
  // 原星系團與超星系團各降一層；自訂層級名稱不再使用
  `
  UPDATE star_groups
    SET parent_id = (SELECT p.parent_id FROM star_groups p WHERE p.id = star_groups.parent_id)
    WHERE level = 2 AND parent_id IN (SELECT id FROM star_groups WHERE level = 3);
  UPDATE star_groups SET level = level - 1 WHERE level >= 3;
  DELETE FROM settings WHERE key = 'levelNames';
  `,
  // 想法收件匣的主題：沒有主題就是 NULL（未分類）
  `
  ALTER TABLE ideas ADD COLUMN topic TEXT;
  `,
  // 紀錄的「AI 觀點」：匯入 AI 對話時 AI 回答的摘要；沒有就是 NULL，不參與點亮規則
  `
  ALTER TABLE records ADD COLUMN ai_answer TEXT;
  `,
  // 關聯圖：概念（事件背後反覆出現的模式）把星體連在一起，另外可以手動連結兩顆星體。
  // 既有的星系（層級 1）名稱轉成概念，原本歸在裡面的星體都掛上這個概念
  `
  CREATE TABLE concepts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE star_concepts (
    star_id TEXT NOT NULL REFERENCES stars(id) ON DELETE CASCADE,
    concept_id TEXT NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
    PRIMARY KEY (star_id, concept_id)
  );
  CREATE INDEX idx_star_concepts_concept ON star_concepts(concept_id);
  CREATE TABLE star_links (
    id TEXT PRIMARY KEY,
    a_id TEXT NOT NULL REFERENCES stars(id) ON DELETE CASCADE,
    b_id TEXT NOT NULL REFERENCES stars(id) ON DELETE CASCADE,
    note TEXT,
    created_at TEXT NOT NULL,
    CHECK (a_id < b_id),
    UNIQUE (a_id, b_id)
  );
  INSERT OR IGNORE INTO concepts (id, name, created_at, updated_at)
    SELECT id, name, created_at, updated_at FROM star_groups
    WHERE level = 1 AND id IN (SELECT group_id FROM stars WHERE group_id IS NOT NULL)
    ORDER BY created_at, id;
  INSERT OR IGNORE INTO star_concepts (star_id, concept_id)
    SELECT s.id, c.id FROM stars s
    JOIN star_groups g ON g.id = s.group_id AND g.level = 1
    JOIN concepts c ON c.name = g.name;
  `,
  // 想法收件匣的來源網址、網頁標題與備註（供瀏覽器擴充功能擷取網頁用）
  `
  ALTER TABLE ideas ADD COLUMN source_url TEXT;
  ALTER TABLE ideas ADD COLUMN source_title TEXT;
  ALTER TABLE ideas ADD COLUMN note TEXT;
  `,
  // 追蹤判斷：信心（0～100）、什麼時候回來檢查，以及到期後的判定（right／wrong／unsure）與說明
  `
  ALTER TABLE records ADD COLUMN confidence INTEGER;
  ALTER TABLE records ADD COLUMN check_at TEXT;
  ALTER TABLE records ADD COLUMN verdict TEXT;
  ALTER TABLE records ADD COLUMN verdict_note TEXT;
  ALTER TABLE records ADD COLUMN verdict_at TEXT;
  CREATE INDEX idx_records_check_at ON records(check_at);
  `,
  // 想法收件匣／停駐站的置頂：置頂的時間（NULL 表示沒置頂）
  `
  ALTER TABLE ideas ADD COLUMN pinned_at TEXT;
  `,
]

export const SCHEMA_VERSION = migrations.length

export function openDb(path: string): DatabaseSync {
  const db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode = WAL')
  db.exec('PRAGMA foreign_keys = ON')
  // 別的程式（例如 DB Browser）同時開著資料庫時，等一下再寫，不要直接回 SQLITE_BUSY
  db.exec('PRAGMA busy_timeout = 5000')
  try {
    migrate(db)
  } catch (err) {
    db.close()
    throw err
  }
  return db
}

function migrate(db: DatabaseSync) {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number }
  const current = row.user_version
  if (current > SCHEMA_VERSION) {
    throw new Error(`資料庫版本 ${current} 比程式支援的版本 ${SCHEMA_VERSION} 新，請先更新 StarBrain`)
  }
  for (let version = current + 1; version <= SCHEMA_VERSION; version++) {
    transaction(db, () => {
      db.exec(migrations[version - 1])
      db.exec(`PRAGMA user_version = ${version}`)
    })
  }
}

// node:sqlite 沒有內建 transaction 包裝；失敗時整段回復
export function transaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (err) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // 交易已被 SQLite 自動結束時，ROLLBACK 會失敗，可忽略
    }
    throw err
  }
}
