# AI Prompt A/B Eval Report: `v0.5.7` vs `v0.5.8`

- **Dataset**: `V057_REGRESSION_4` (4 verified cases from `37 V057 REGRESSION RESULTS`)
- **Model**: `qwen/qwen3.8-27b`
- **Run At**: 2026-12-10T11:44:32.004Z

## Summary Scorecard

| Metric | Baseline (`v0.5.7`) | Candidate (`v0.5.8`) | Delta |
| :--- | :---: | :---: | :---: |
| Valid 7-Field JSON + A/B/C Contract | 4 / 4 | 4 / 4 | +0 |
| Review State Exact Match (A/B/C) | 3 / 4 | 4 / 4 | +1 |
| Semantic Type Exact Match | 3 / 4 | 3 / 4 | +0 |
| Avg Prompt Tokens / Case | 3556 | 1708 | -1848 |
| Total Tokens (All Cases) | 14666 | 7317 | **-50.1%** |
| Avg Latency (ms) | 1669ms | 1405ms | -264ms |

## Case-by-Case Side-by-Side Diff

| Case | Expected | Baseline (`v0.5.7`) | Candidate (`v0.5.8`) | Tags (`v0.5.7` → `v0.5.8`) | Status |
| :--- | :---: | :--- | :--- | :--- | :---: |
| **R04** | B / 實踐經驗 | A / 構想 (拆解任務並要求 AI 逐一驗證) | B / 實踐經驗 (強制 AI 拆解任務並逐一驗證) | ["AI","工作效率"] → ["AI","工作效率"] | ✅ PASS |
| **B05** | B / 洞見 | B / 洞見 (發布前必須獲得同意) | B / 實踐經驗 (發布前必須獲得同意，測試通過非充分條件) | ["產品管理"] → ["產品管理","AI"] | ✅ PASS |
| **C01** | A / 實踐經驗 | A / 實踐經驗 (Shortcut 自動記錄 Idea 加入重試檢查後成功) | A / 實踐經驗 (Shortcut 自動記錄 Idea 加入重試檢查後成功率提升至 100%) | ["工作效率"] → ["工作效率"] | ✅ PASS |
| **A01** | A / 構想 | A / 構想 (旅行想法記錄工具構想：AI 分類優先，暫緩地圖與社交) | A / 構想 (構想開發 AI 自動分類的旅行筆記工具，首版聚焦核心記錄功能) | ["AI","產品管理"] → ["AI","產品管理"] | ✅ PASS |
