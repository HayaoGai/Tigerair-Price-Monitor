-- appDailyPrices 只回傳未稅票價，虎航無任何公開端點提供稅費。
-- 稅費（機場服務費、國際觀光旅客稅等）是每航段的固定金額，不隨票價浮動，
-- 因此以「一次校正、長期沿用」的差額方式處理：
--   顯示總價 = 實測未稅票價 + tax_offset
-- tax_offset 為 NULL 代表尚未校正，此時 UI 明確標示為「未稅」。
ALTER TABLE trips ADD COLUMN tax_offset INTEGER;
ALTER TABLE trips ADD COLUMN tax_calibrated_at INTEGER;
