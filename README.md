# StarBrain 星腦

快速記下靈感，把複雜的事記成看得見的來龍去脈，再和相似的事並排對比，找出自己的思考盲區。

- **靈感速記**：下方輸入框預設就是靈感，打一行按 Enter 就存，不必分類。
- **事件脈絡**：把一件事說出來，AI 幫你拆成步驟（起因、察覺、第一念頭、換角度、推敲、判斷、行動與結果），只顯示有走過的步驟。
- **關聯圖**：每件事是一個星點，因為共同的「概念」（例如溝通落差、時間壓力）連在一起，也可以手動連結。
- **並排對比**：相似的事放在一起看，別件事走過、這件事跳過的步驟會標出來。
- 手機、電腦都能用，也可以安裝成手機 App（PWA）；回顧畫面看快／慢思考比例與「快思考＋失敗」清單。

最初的規劃見 [docs/PLAN.md](docs/PLAN.md)（3D 宇宙、星體等級與星系階層已由關聯圖與概念取代）。

## 需求

- Node.js 24 以上（使用內建的 SQLite，不需另外安裝資料庫）

## 安裝與開發

```bash
npm install
cp .env.example .env
npm run dev
```

開發時打開 <http://localhost:5173>。

## 正式執行

```bash
npm run build
npm start
```

後端會同時提供 API 與前端畫面，預設在 <http://127.0.0.1:3700>。

開機自動啟動、手機連線（Cloudflare Tunnel + Access）與雲端備份的設定步驟，見 [docs/DEPLOY.md](docs/DEPLOY.md)。

## AI（選用）

不設定也能手動記錄。要用 AI 整理與「問宇宙」，在齒輪設定 → AI 對話選一個模型來源：

| 來源 | 需要 |
|---|---|
| 本地 Ollama | 安裝 [Ollama](https://ollama.com) 並下載模型 |
| 本機 OpenAI 相容 | vLLM、LM Studio 等服務的網址（填到 `/v1`） |
| Claude／OpenAI／Gemini | 該服務的 API 金鑰 |

API 金鑰只存在資料資料夾的 `secrets.json`，不會進資料庫、匯出檔或備份。
使用雲端模型時，紀錄內容會傳給該服務；本地模型不會離開你的電腦。

改了 AI 整理的提示詞後，可以用固定的 8 句口語跑回歸測試（需要模型在執行中）：

```bash
EVAL_AI_MODEL=<模型名稱> EVAL_AI_URL=http://127.0.0.1:8000/v1 npm run eval:parse -w apps/server
```

## 你的資料放在哪裡

所有個人資料都存在專案資料夾 **以外**（預設是使用者家目錄下的 `.starbrain`，可用 `.env` 的 `STARBRAIN_DATA_DIR` 修改）。
所以這個專案本身永遠是空白的，下載後你會得到一個全新的宇宙。

## 專案結構

```
apps/
  web/      前端（Vite + React + TypeScript）
  server/   後端（Node.js + Hono）
docs/       規劃文件
```

## 授權

[MIT](LICENSE)
