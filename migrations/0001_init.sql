-- 監控目標：一筆 = 一組去回程配對
CREATE TABLE IF NOT EXISTS trips (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  label                 TEXT,
  origin                TEXT    NOT NULL,
  destination           TEXT    NOT NULL,
  depart_date           TEXT    NOT NULL,
  return_date           TEXT    NOT NULL,
  enabled               INTEGER NOT NULL DEFAULT 1,
  next_run_at           INTEGER,
  last_total            INTEGER,
  last_outbound         INTEGER,
  last_inbound          INTEGER,
  last_checked_at       INTEGER,
  last_error            TEXT,
  notify_cooldown_until INTEGER,
  created_at            INTEGER NOT NULL,
  updated_at            INTEGER NOT NULL
);

-- 排程掃描用：只撈啟用中且已到期的
CREATE INDEX IF NOT EXISTS idx_trips_due ON trips (enabled, next_run_at);

-- 價格歷史：僅在總價「有變動」時寫入一列，漲跌都記
CREATE TABLE IF NOT EXISTS price_history (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  trip_id     INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  total       INTEGER NOT NULL,
  outbound    INTEGER NOT NULL,
  inbound     INTEGER NOT NULL,
  currency    TEXT    NOT NULL DEFAULT 'TWD',
  observed_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_history_trip ON price_history (trip_id, observed_at DESC);

-- LINE 推播紀錄：用來守住每月免費額度
CREATE TABLE IF NOT EXISTS notify_log (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  month    TEXT    NOT NULL,   -- YYYY-MM（台北時區）
  trip_ids TEXT    NOT NULL,   -- JSON array
  summary  TEXT    NOT NULL,
  sent_at  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notify_month ON notify_log (month);

-- 全域設定（單列，id 恆為 1）
CREATE TABLE IF NOT EXISTS settings (
  id                  INTEGER PRIMARY KEY CHECK (id = 1),
  crawl_enabled       INTEGER NOT NULL DEFAULT 1,
  min_interval_sec    INTEGER NOT NULL DEFAULT 240,
  max_interval_sec    INTEGER NOT NULL DEFAULT 360,
  notify_threshold    INTEGER NOT NULL DEFAULT 100,
  notify_cooldown_sec INTEGER NOT NULL DEFAULT 1800,
  monthly_push_cap    INTEGER NOT NULL DEFAULT 180
);

INSERT OR IGNORE INTO settings (id) VALUES (1);
