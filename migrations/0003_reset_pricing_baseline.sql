-- 先前查詢 appDailyPrices 時未指定 pricingCurrency，API 因而以「出發地當地幣別」
-- 計價再換算成 TWD，導致所有境外出發的航段（即所有回程）被高估：
--   OKA→TPE 1,987 vs 實際 1,799、ICN→TPE 3,417 vs 2,899、NRT→TPE 4,291 vs 3,899 …
--
-- 修正後票價會一次性下降，若不重置基準，下次抓取會被誤判為「降價」而發出假通知；
-- 既有的 tax_offset 也是用高估的票價算出來的，同樣失效。
-- 因此清空價格基準、歷史與稅金校正，讓所有行程重新建立基準。
UPDATE trips SET
  last_total            = NULL,
  last_outbound         = NULL,
  last_inbound          = NULL,
  notify_cooldown_until = NULL,
  tax_offset            = NULL,
  tax_calibrated_at     = NULL;

DELETE FROM price_history;
