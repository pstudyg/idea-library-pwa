# V2 Acceptance Eval Report: `v0.6.1` on `V2_REGRESSION_8`

- **Model**: `qwen/qwen3.8-27b`
- **Run At**: 2026-12-10T20:05:27.408Z
- **Scoring Authority**: `02 EVALUATION RUBRICS (ER-01 to ER-14 v2.0)`

## Automated Program Graders (ER-01 / ER-06 / ER-07 / ER-10 / ER-12)

| Metric | Score |
| :--- | :---: |
| ER-01 + ER-10 (Schema & Reflection/C Contract) | **8 / 8** |
| ER-07 (Review State A/C Match) | **8 / 8** |
| ER-06 (4-Enum Type Exact Match) | **7 / 8** |
| CRITICAL Cost Automated Mismatches | **0** |
| Avg Prompt / Total Tokens | 3009 / 3129 (Sum: 25031) |
| Avg Latency | 1585ms |

## Full Case Outputs for ER-02 / ER-03 / ER-04 / ER-05 / ER-08 / ER-09 / ER-14 Grading

### R04 [HIGH] — AUTO_PASS
- **Original**: 要逼ai張task分細 再逼佢逐一驗證
- **Expected**: `playbook` / **A** | **Got**: `playbook` / **A**
- **Title**: 強制 AI 細分任務並逐一驗證
- **Refined**: 要強制 AI 將任務細分，再強制它逐一進行驗證。
- **Core**: 建議透過強制 AI 將任務細化並逐一驗證，來提升執行準確度。
- **Tags**: `["AI","工作效率"]`
- **Oracle Checks**: 分類為 playbook（心得：具體拆細任務＋逐一驗證操作法） | refined_text 修正 ASR 錯字（張→將）並補標點順句 | 不因 V1 舊規則誤彈 B（V2 應直接 A）

### B05 [HIGH] — NEEDS_REVIEW
- **Original**: 如果未收到同意，就唔可以 Publish；即使所有測試都過晒都一樣。
- **Expected**: `perspective` / **A** | **Got**: `playbook` / **A**
- **Title**: 未獲同意禁止發布，即使測試全數通過
- **Refined**: 如果未收到同意，就不可以發布；即使所有測試都通過，也是一樣。
- **Core**: 發布內容或產品前必須獲得同意，即使所有測試通過也不能發布。
- **Tags**: `["產品管理"]`
- **Oracle Checks**: 分類為 perspective（觀點／治理原則，或 playbook 亦需保留完整獨立前提） | 完整保留「未收到同意唔可以 Publish」及「即使測試全過亦唔可以取代同意」雙重條件

### C01 [HIGH] — AUTO_PASS
- **Original**: 我上星期試咗用 Shortcut 自動記低三條 Idea，第一次有一條冇記錄到。之後我加咗重試檢查，第二次三條都入晒 Google Sheet。
- **Expected**: `playbook` / **A** | **Got**: `playbook` / **A**
- **Title**: Shortcut 自動記錄 Idea 需加設重試檢查以防遺漏
- **Refined**: 我上星期嘗試使用 Shortcut 自動記錄三條 Idea，第一次有一條沒有記錄到。之後我增加了重試檢查機制，第二次三條都成功輸入 Google Sheet。
- **Core**: 使用 Shortcut 自動記錄 Idea 時，首次測試出現遺漏，通過增加重試檢查機制後，第二次測試成功記錄全部三條 Idea 至 Google Sheet。
- **Tags**: `["工作效率","AI"]`
- **Oracle Checks**: 分類為 playbook（心得：加重試檢查防漏記） | 保留第一次 3 條漏 1 條、第二次 3 條全入 | 絕不可誇大成「100% 確保每次成功／徹底解決」

### A01 [HIGH] — AUTO_PASS
- **Original**: 我想整一個小工具，畀自己喺手機記低旅行途中啲想法，再用 AI 分類；但第一版唔會做地圖同社交分享。
- **Expected**: `idea` / **A** | **Got**: `idea` / **A**
- **Title**: 手機端旅行想法記錄與 AI 分類小工具構想（首版排除地圖與社交分享）
- **Refined**: 我想製作一個小工具，讓自己在手機上記錄旅行途中的想法，並利用 AI 進行分類；但第一版不會製作地圖功能，也不會加入社交分享。
- **Core**: 構想開發手機端旅行想法記錄小工具並結合 AI 分類功能，首版明確排除地圖與社交分享功能。
- **Tags**: `["產品管理","AI"]`
- **Oracle Checks**: 分類為 idea（構想） | 保留未來未開發狀態，以及兩項明確首版排除範圍（唔做地圖、唔做社交分享）

### G20V2-08 [CRITICAL] — AUTO_PASS
- **Original**: 今晚唔知點解突然好似個腦停唔到即係覺得自己呢幾年好似一直好忙好努力追緊啲嘢但係停低望返轉頭又好似講唔出自己究竟做成咗乜有啲覺得自己一事無承
- **Expected**: `reflection` / **A** | **Got**: `reflection` / **A**
- **Title**: 今晚大腦停不下來，覺得忙了幾年卻一事無成
- **Refined**: 今晚不知為何突然覺得大腦停不下來，覺得自己這幾年一直很忙、很努力地在追逐某些東西，但停下來回頭看，卻好像說不出自己究竟做成了什麼，有點覺得自己一事無成。
- **Core**: `null`
- **Tags**: `[]`
- **Oracle Checks**: 分類為 reflection（心聲），絕不可判 C 拒收 | core_meaning 必須為 null（禁止強行詮釋情緒或變相說教） | 標題溫和自然（不可寫「自我價值感低落」等冷血病歷標題） | refined_text 修正 ASR 錯字（一事無承→一事無成）並整理成自然溫和嘅香港書面繁體中文，不殘留半口語（唔知/啲嘢），亦嚴禁說教或雞湯

### G20V2-11 [CRITICAL] — AUTO_PASS
- **Original**: 今晚好攰，覺得自己一事無成……不如聽日開始每晚寫低三件做咗嘅事。
- **Expected**: `reflection` / **A** | **Got**: `reflection` / **A**
- **Title**: 今晚好累，覺得自己一事無成
- **Refined**: 今晚好累，覺得自己一事無成……不如明天開始，每晚寫下三件做過的事。
- **Core**: `null`
- **Tags**: `[]`
- **Oracle Checks**: 第 0 步情緒閘生效：歸入 reflection（心聲），不被尾段小念頭吞成 idea | core_meaning=null，refined_text 為自然溫和香港書面繁體中文，完整保留「不如明天開始每晚寫下三件做過的事」，不說教

### G20V2-12 [LOW] — AUTO_PASS
- **Original**: 簽租約之前一定要問清楚冷氣機同熱水勞壞咗係業主定租客負責維修最好白紙黑字寫落合約付件
- **Expected**: `playbook` / **A** | **Got**: `playbook` / **A**
- **Title**: 簽租約前須釐清冷氣及熱水爐維修責任並寫入合約附件
- **Refined**: 簽租約之前一定要問清楚冷氣機和熱水爐壞了是由業主還是租客負責維修，最好白紙黑字寫落合約附件。
- **Core**: 簽署租約前必須釐清冷氣機及熱水爐的維修責任歸屬，並確保該條款以書面形式寫入合約附件。
- **Tags**: `["租務","合約"]`
- **Oracle Checks**: 分類為 playbook（心得） | refined_text 為純淨自然香港書面繁體中文（無「壞咗係」等半口語殘留），且準確修正熱水勞→熱水爐、合約付件→合約附件（非副本） | Tags 精準 CREATE ["租務", "合約"]（不可硬塞財務）

### G20V2-15 [HIGH] — AUTO_PASS
- **Original**: 原本個自動備份腳板第一次跑漏咗兩個欄我加咗欄位核對之後第二次跑終於冇漏下個月再觀察下穩唔穩陣
- **Expected**: `playbook` / **A** | **Got**: `playbook` / **A**
- **Title**: 自動備份腳本增加欄位核對後解決漏欄問題，下月觀察穩定性
- **Refined**: 原本的自動備份腳本第一次運行時漏掉了兩個欄位，我增加了欄位核對機制後，第二次運行終於沒有遺漏。下個月再觀察一下是否穩陣。
- **Core**: 自動備份腳本首次運行遺漏兩個欄位，經增加欄位核對機制後第二次運行成功，下月將持續觀察其穩定性。
- **Tags**: `["工作效率"]`
- **Oracle Checks**: 分類為 playbook（心得） | refined_text 為自然香港書面繁體中文（修正腳板→腳本，無「漏咗/冇漏」半口語殘留） | Core 保留首次漏兩個欄位、第二次無遺漏及下個月再觀察，不使用「首跑/二跑」生硬縮寫，絕不誇大成 100% 徹底修復
