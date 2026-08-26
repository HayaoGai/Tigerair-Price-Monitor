# 虎航機票價格監控

以 Cloudflare Worker 定期查詢台灣虎航票價，降價時透過 LINE 官方帳號推播通知。
前端為深色模式的 Vue 3 + Quasar SPA，由同一個 Worker 以 Static Assets 提供。

整體設計以「完全落在 Cloudflare 與 LINE 的免費額度內」為前提。

---

## 架構

```
瀏覽器 ──> Cloudflare Access (Zero Trust) ──> Worker
                                              ├─ /*      → Static Assets（Vue SPA）
                                              └─ /api/*  → Hono routes → D1
Cron Trigger（每分鐘）──────────────────────> Worker scheduled handler
                                              ├─ 挑出到期行程 → 查價 → 寫入 D1
                                              └─ 有降價 → 聚合成單一則 LINE 推播
```

Cron 走的是 `scheduled` handler 而非 HTTP，**不會被 Cloudflare Access 攔下**。
只有瀏覽器進來的 `/*` 與 `/api/*` 受 Access 保護；SPA 以同源 `fetch(credentials:'include')`
自動帶上 Access cookie，因此不需要另外實作登入。

### 目錄

| 路徑 | 說明 |
|---|---|
| `src/` | Vue 3 + Quasar SPA（深色模式鎖定） |
| `worker/` | Hono API、cron 排程、爬蟲、LINE 推播、Access 驗證 |
| `shared/` | 前後端共用型別與機場清單（單一真相來源） |
| `migrations/` | D1 schema migrations |

---

## 資料來源：`appDailyPrices`

虎航訂位後端是 GraphQL：`https://api-book.tigerairtw.com/graphql`。
其中有兩條可能的路徑，本專案走的是第二條。

**訂位主流程（不可用）**
`appCreateFlightSearchSession` → `appFlightSearchResult`。
該 mutation 的 `CreateFlightSearchSessionInput` 強制要求 `waitingRoomToken`，
以及 `recaptchaTokenV3` / `recaptchaTokenV2` / `agentToken` 三者其一。
reCAPTCHA token 只能由真實瀏覽器中的 Google JS 產生，Worker 無法取得。

**票價日曆（本專案採用）**

```graphql
query DailyPrices($input: QueryDailyPricesInput!) {
  appDailyPrices(input: $input) {
    date origin destination currency amount
  }
}
```

```jsonc
{
  "origin": "TPE", "destination": "NRT",
  "source": "resultPageCal",        // enum: searchWidgetCalPrice | resultPageCal | resultPagePriceBrick
  "pricingCurrency": "TWD",         // 不可省略，理由見下
  "userCurrency": "TWD",
  "since": "2026-10-15", "until": "2026-10-15"
}
```

免登入、免 cookie、免 session、免 reCAPTCHA。單日查詢回應約 117 bytes。
僅需 `content-type` / `x-language` / `user-agent` 三個 header。

### 四個必須知道的行為

1. **`pricingCurrency` 不可省略。** 省略時 API 會以**出發地當地幣別**計價再換算成
   `userCurrency`，導致所有境外出發的航段（也就是所有回程）被高估：

   | 航線 | 省略 `pricingCurrency` | 指定 `TWD` | 高估 |
   |---|---|---|---|
   | OKA→TPE | 1,987 | 1,799 | 188 |
   | NRT→TPE | 4,291 | 3,899 | 392 |
   | ICN→TPE | 3,417 | 2,899 | 518 |
   | DAD→TPE | 2,086 | 1,799 | 287 |
   | TPE→OKA | 999 | 999 | — |

   台灣出發的航段本來就以 TWD 計價，不受影響；指定 TWD 後的金額都是乾淨的整數，
   換算後的則帶有匯率零頭。

2. **`amount` 是未稅票價。** `StationPairDailyPrice` 的完整欄位只有
   `id / origin / destination / date / currency / amount / amountDiff / fareLabels`，
   沒有任何稅費欄位；整個公開 schema 也沒有稅費相關查詢。唯一有 `priceBreakdown` 的
   是訂位 session，而它被 reCAPTCHA 擋住。處理方式見下方「稅金校正」。
3. **回傳的是「該航線該日期的最低價」，不含航班號。** 同一天若有多個班次，拿到的是其中最低。
   因此無法鎖定特定班次 —— 要指定航班號只能走訂位主流程，而那條路被 reCAPTCHA 擋住。
4. **無可售機位或航線不存在時回傳 `amount: 0`，而不是錯誤。**
   `worker/scrapers/tigerair.ts` 一律把 `0` 轉為 `null`，絕不可當成價格寫入。

### 稅金校正

因為 API 只給未稅票價，直接顯示會比官網低一截（例如 TPE⇄OKA 2026-11-15~11-19
未稅 3,386，官網含稅 5,143，差 1,757）。

所幸**稅費是每航段的固定金額，不隨票價浮動**，所以採「一次校正、長期沿用」：

- `trips.tax_offset` 存官網含稅總價與未稅票價的差額
- 顯示總價 = 實測未稅票價 + `tax_offset`
- 尚未校正時，UI 會標上「未稅」徽章，LINE 訊息也會註明「（未稅）」，不會誤導

校正流程：卡片上按「校正稅金」→ 填入官網查到的來回含稅總價 → 送出。
後端會**當場重新抓一次票價**再相減，因此不會因為你查詢與系統抓取的時間差而算錯。

D1 存的一律是未稅票價（我們實際量到的值），稅費只在顯示層加上去。
因為是固定偏移，**降價偵測與門檻判斷完全不受影響** —— 票價降 500，含稅總價也是降 500。

改日期時 `tax_offset` 保留（同航線稅費相同），改航線時自動清除並要求重新校正。

### 固定條件

`QueryDailyPricesInput` 沒有人數與票價方案參數，回傳的就是單人最低價，
剛好對應本專案的固定設定：**1 人 / TWD 計價與顯示 / tigerlight**（tigerlight 為最便宜方案，
故「當日最低價」實務上即 tigerlight 單人價）。

### 機場清單

`shared/stations.ts` 的 22 個站點是逐一探測 `appDailyPrices`（`amount > 0` 者視為有效航線）
產生的，與訂位系統一致，非人工抄寫：

- 台灣：TPE、RMQ、KHH、TNN
- 日本：NRT、HND、KIX、NGO、FUK、CTS、HKD、SDJ、KMQ、OKJ、YGJ、OIT、OKA、ISG
- 韓國：ICN、PUS、CJU
- 越南：DAD

虎航開新航線時補一列即可。

---

## 排程與通知策略

**排程**：Cron 最小粒度是 1 分鐘，做不到原生的「隨機 4~6 分鐘」。
因此 cron 設為 `* * * * *`，每次觸發只撈出 `next_run_at <= now` 的行程（每 tick 最多 5 組），
抓完後把 `next_run_at` 排到 `now + random(240, 360) 秒`。
每組行程各自帶獨立的隨機間隔，流量天然錯開。

**通知**：LINE 官方帳號免費方案每月推播額度有限（約 200 則），這是全案最緊的一條線。
因此：

- **只在降價時推播**，漲價只寫入 `price_history`（UI 圖表仍完整呈現漲跌）
- 同一 tick 的所有降價**聚合成一則** Flex Message
- 每組行程推播後進入**冷卻期**（預設 30 分鐘）
- 降幅需達**門檻**（預設 100 元）才推播
- `notify_log` 記錄每月推播數，達 `monthlyPushCap`（預設 180，留安全邊際）即自動停推，
  UI 標題列會顯示用量

門檻、冷卻、上限、間隔範圍都可在 UI 的「設定」面板調整。

---

## 免費額度

| 資源 | 免費額度 | 本專案用量 |
|---|---|---|
| Workers 請求 | 100,000 / 日 | cron 1,440 + 少量 API |
| Static Assets | 不計費 | SPA |
| D1 | 10 萬列寫入 / 日 | < 1,000 |
| Zero Trust Access | 50 人 | 1 人 |
| Workers Builds | 3,000 分鐘 / 月 | ~100 |
| LINE 推播 | 約 200 則 / 月 | 受上述策略節制 |

---

## 本機開發

```bash
pnpm install
cp .dev.vars.example .dev.vars        # 填入 LINE 憑證（可留空，只是不會實際推播）
pnpm db:local                          # 套用 D1 migrations 到本機

pnpm dev:worker                        # 終端 1：Worker on :8787
pnpm dev                               # 終端 2：Vite dev server（/api 代理到 :8787）
```

或直接 `pnpm build && pnpm dev:worker`，用 Worker 同時提供 SPA 與 API（與正式環境一致）。

手動觸發 cron：

```bash
curl -X POST "http://127.0.0.1:8787/cdn-cgi/handler/scheduled?cron=*+*+*+*+*"
```

> `/__scheduled` 會被 Static Assets 以 SPA fallback 攔截，請用上面的 `/cdn-cgi/handler/scheduled`。

---

## 部署

### 1. 建立 D1 資料庫

```bash
pnpm exec wrangler d1 create tigerair-price-monitor
```

把輸出的 `database_id` 填入 `wrangler.jsonc` 的 `d1_databases[0].database_id`
（取代 `PLACEHOLDER_...`），然後提交。

### 2. 連接 Workers Builds

Cloudflare Dashboard → Workers & Pages → 建立 Worker → Connect to Git，
選擇此 GitHub 儲存庫，並設定：

| 欄位 | 值 |
|---|---|
| Branch | `master` |
| Build command | `pnpm install --frozen-lockfile && pnpm build` |
| Deploy command | `pnpm run deploy` |

> **Deploy command 一定要改掉預設值。** Workers Builds 預設是 `npx wrangler deploy`，
> 它**不會**套用 D1 migrations，結果就是 Worker 部署成功但資料表不存在，
> 網頁一開就跳 `D1_ERROR: no such table: trips`。
>
> `pnpm run deploy` 對應 `package.json` 的 script，會先 `wrangler d1 migrations apply --remote`
> 再 `wrangler deploy`，把兩步綁在一起。

推送到 `master` 即自動建置並部署，migrations 也會一併套用到正式資料庫。

### 3. 設定 Secrets

在該 Worker 的 **Settings → Variables and Secrets** 新增（型別選 Secret）：

| 名稱 | 說明 |
|---|---|
| `LINE_CHANNEL_ACCESS_TOKEN` | LINE Developers → Messaging API → 長期 Channel access token |
| `LINE_USER_ID` | 你的 LINE User ID（`U` 開頭 33 碼，可從 LINE Developers 的 Basic settings 取得） |

這兩項**不可**寫進 `wrangler.jsonc`。本機開發放在 `.dev.vars`（已 gitignore）。

### 4. 設定 Cloudflare Access

Zero Trust → Access → Applications → Add a self-hosted application：

- Application domain：此 Worker 的網域
- Policy：Allow，Include → Emails → 你的 email

**不需要**為 cron 加任何 bypass —— `scheduled` handler 不走 HTTP。

（選用，縱深防禦）在 Worker 的 Variables 加上明文變數 `ACCESS_TEAM_DOMAIN`
（例如 `your-team.cloudflareaccess.com`）與 `ACCESS_AUD`（Access 應用的 Application Audience Tag），
`worker/access.ts` 便會在 Worker 內再驗證一次 Access JWT 的簽章、`iss`、`aud` 與有效期。
未設定時自動略過，因此本機開發不受影響。

---

## API

所有端點都在 `/api` 之下，且受 Access 保護。

| Method | Path | 說明 |
|---|---|---|
| GET | `/api/stations` | 機場清單 |
| GET | `/api/trips` | 所有監控行程 |
| POST | `/api/trips` | 新增行程 |
| PATCH | `/api/trips/:id` | 更新行程（單獨傳 `{enabled}` 即為切換開關） |
| DELETE | `/api/trips/:id` | 刪除行程及其價格歷史 |
| GET | `/api/trips/:id/history` | 價格變動歷史 |
| POST | `/api/trips/:id/run` | 立即抓取一次（忽略總開關與 `next_run_at`） |
| POST | `/api/trips/:id/calibrate` | 校正稅金，body 為 `{ officialTotal }` |
| DELETE | `/api/trips/:id/calibrate` | 清除校正，回到只顯示未稅票價 |
| GET | `/api/settings` | 全域設定 |
| PATCH | `/api/settings` | 更新全域設定 |
| GET | `/api/notify/usage` | 本月 LINE 推播用量 |

修改行程的航線或日期時會清空該行程的價格基準與歷史，避免拿舊航線的價格做降價比較。

---

## 疑難排解

### `D1_ERROR: no such table: trips`

遠端 D1 沒有套用 migrations。多半是 Workers Builds 的 Deploy command
還停在預設的 `npx wrangler deploy`（它不含 migration 步驟）。

手動補救：

```bash
pnpm exec wrangler d1 migrations apply tigerair-price-monitor --remote
```

確認結果：

```bash
pnpm exec wrangler d1 execute tigerair-price-monitor --remote \
  --command "SELECT name FROM sqlite_master WHERE type='table'"
```

應該看到 `trips` / `price_history` / `notify_log` / `settings` / `d1_migrations`。
接著把 Deploy command 改成 `pnpm run deploy`，之後新增 migration 就會自動套用。

### 回程票價比官網高

已修正（migration `0003`）。成因是查詢時未指定 `pricingCurrency`，API 以出發地
當地幣別計價再換算。若你的資料仍是舊值，重新抓取一次即可。

### 顯示的價格比官網低

`appDailyPrices` 只回傳未稅票價。卡片上若有「未稅」徽章就是還沒校正 ——
按「校正稅金」填入官網的含稅總價即可。詳見上方「稅金校正」。

### 頁面正常但價格一直是 `—`

- 檢查標題列的**總開關**是否開啟
- 每組行程各自要等 4~6 分鐘才會首次抓取；想立刻驗證就按卡片上的「立即抓取」
- 若卡片顯示「當日無可售價格」，代表該航線該日期虎航沒有可售機位，不是程式錯誤

### LINE 沒收到通知

`GET /api/notify/usage` 會回報 `configured` 與本月用量：

- `configured: false` → Worker 的 Secrets 沒設好 `LINE_CHANNEL_ACCESS_TOKEN` / `LINE_USER_ID`
- `sent >= cap` → 已達每月推播上限，在 UI 的「設定」面板調整 `每月推播上限`
- 都正常但仍沒收到 → 只有**降價**且降幅超過門檻才會推播，漲價不推
