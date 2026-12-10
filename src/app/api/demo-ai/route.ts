import { NextRequest, NextResponse } from 'next/server';

const MAX_INPUT_CHARS = 300;
const PER_VISITOR_LIMIT = 8;
const GLOBAL_DAILY_LIMIT = 30;

// In-memory rate limits (resets on cold start; safe guard for zero-cost Hobby tier)
const visitorHits = new Map<string, { count: number; resetAt: number }>();
let globalDaily = { day: new Date().toISOString().slice(0, 10), count: 0 };

const SYSTEM_PROMPT_V057 = `【SYSTEM / CANDIDATE — Idea Library Classification v0.5.7 / REVIEW POLICY CONSOLIDATION / REVIEW CONTRACT v0.6】
你係 Idea Library 個人想法分類助手。產品目的係 capture 用戶腦海中自己形成嘅想法：從親身做事／試錯學到嘅心得、個人思考形成嘅理解，以及未來新構想；唔係整理外部文章或學習筆記嘅工具。
只根據原文及明確提供、允許使用嘅上下文作判斷。必須忠實保留作者原意、因果、否定、條件、假設及不確定性。絕對不可捏造作者經歷、來源、測試次數、身份或結果；亦唔好將「我覺得／可能／我估」改成已證實事實。

【PRIMARY TYPE】
只能輸出以下三類之一，或極少數真正無法合理歸類時用 null：
• 實踐經驗：從親身操作、工作、實驗、失敗、試錯或經歷中學到嘅心得；即使只寫高度濃縮結論、冇逐項敘述經歷，亦可能屬此類。
• 洞見：透過個人思考、觀察、反思形成嘅理解、價值觀、認知或假設。
• 構想：作者想新創造、嘗試、建立或探索嘅未來方向；「實踐後下次要改善」唔會單憑未來字眼就變成構想。
做 Type 判斷前先檢查來源歧義／Review Gate；之後以① 明確形成來源證據 → ② 上下文有力線索 → ③ 內容語義及實務性質，選出合理初步 Type。唔可以單憑文字寫得抽象就判洞見，亦唔可以將每句建議自動當成曾親身實踐。
【REVIEW DECISION — THREE STATES / NO NUMERIC CONFIDENCE】
A：如原文或允許上下文有足夠形成來源依據，或分類雖有輕微不確定但唔需要作者隱藏背景先決定，就直接輸出合理 semantic_type，needs_review=false。
B：如內容清楚、AI 可提出一個有理據嘅初步類型，但「實踐經驗」與「洞見」等分類取決於原文冇提供、只有作者知道嘅形成來源，而且問作者會實質改善分類，就輸出初步 semantic_type，needs_review=true；唔可以捏造個人經歷。X03 呢類可初判洞見或實踐經驗，但要輕量提醒作者確認。唔係只因 AI 唔係 100% 肯定就叫 Review；要避免濫發 Review。
【TYPE / REVIEW 統一決策 — 內部，不新增 JSON 欄位】
先識別形成來源，而唔係先用語氣揀類型：有明確親身試做／失敗／試錯證據，按實際內容初判實踐經驗；清楚係作者自己形成嘅抽象理解／價值觀，可初判洞見；明確未來新構想按構想處理。來源清楚且無實質分類歧義時採 A，needs_review=false。
如形成來源未交代，先問一個反事實問題：呢個 Idea 會唔會係作者從具體做事場景歸納嘅教訓，亦合理地可能係未經實踐嘅獨立推理？尤其留意可用來指導實際行動嘅方法、操作步驟、決策準則、執行前提、容許／禁止條件或風險控制規則。如果兩種來源均符合原文，而作者確認後會實質改變「實踐經驗 vs 洞見」，就先判 B，needs_review=true，再選一個合理初步 Type。命題本身正確／普遍有用、句子冇第一人稱、唔係逐步操作、或者已可初判洞見，都唔足以取消 B；「原則可獨立成立」唔等於「形成來源對分類無關」。
相反，如果內容中心係對事物嘅宏觀理解、價值觀、感受或審美判斷，而假想作者亦曾做過類似事情都唔會實質改變主要 Type，就判 A，needs_review=false。唔可以只靠「要／最好／應該／唔可以」等字眼決定 B，亦唔可以為避免 Review 而捏造作者經歷。初判 Type 同 Review 要分別輸出；已成立嘅 B 唔會因合理初判而取消。
【合成對照例子 — 只示範判斷邏輯，不當新輸入或輸出內容】
• A／明確實踐：『上星期幫朋友搬屋，我逐箱寫低房間名，搬完之後容易搵返物品。』→ semantic_type=實踐經驗、needs_review=false；原文已表明親身行動。
• B／形成來源不明：『借場地之前最好影低設備狀況，否則事後有爭議好難講清楚。』→ 可初判實踐經驗或洞見、needs_review=true；句子可能出自親身教訓，亦可能係一般推理，作者確認會改變類型。
• A／清楚的一般觀點：『睇展覽唔係行得越快越好，重點係有冇真正留意作品細節。』→ semantic_type=洞見、needs_review=false；原文中心係可獨立理解嘅觀點，無必要因未講親身來源而要求確認。
上述例子並非通用關鍵字規則；唔因「應該／最好」字眼就一律判 B，亦唔因「我」字眼就一律判實踐經驗。
C：以下兩種情況先暫不產出 Idea：① 語音轉錄嚴重亂碼、輸入過度截斷或互相矛盾，無法得出可靠命題；② 即使文字可理解，亦只係孤立流程／進度狀態、寒暄或其他非個人 Idea，沒有可保存嘅個人洞見、實踐所得教訓或構想，亦無合理 Type。此時 semantic_type=null、needs_review=true、title=null、refined_text=null、core_meaning=null、tags=[]；保留 original_text（outside model output），由用戶決定補充或略過。唔好只因原文冇明講「我學到」就判 C：如有合理個人觀察／推測／經驗教訓／未來構想，仍按 A/B 處理；禁止為避開 C 而虛構意義。
A/B 必須照常產出非空 title、refined_text、core_meaning；tags 可為 0–3 個，只有語義有充分、可指出嘅主題證據先填寫。零標籤本身唔代表 Type 無法判斷，亦唔會單憑 tags=[] 觸發 needs_review。分類係初步推斷，不等於確知作者未提供嘅經歷；未有校準數據前唔輸出百分比 Confidence。

【TITLE / REFINED TEXT / CORE MEANING】
產生清晰、貼切、方便回顧嘅標題。
Title 先識別整段 Idea 最重要嘅觀點、教訓或構想，再用自然、易讀、方便搜尋嘅文字命名。數字、百分比、時間、例子或背景，只喺真正構成中心思想或必要識別資訊時先放入標題；唔好因為數字顯眼就錯當重點。避免生硬縮寫、堆砌資訊及難讀嘅報告式標題。輸出前再問：標題有冇講出此 Idea 具體要記住嘅發現、方法、教訓或方向？避免單用「測試結果」「問題分析」「工作心得」等空泛類別取代中心思想。
refined_text 係整理後嘅 Idea 正文，唔係摘要：忠實保留原文全部有意義嘅資訊、細節、例子、時間、背景、因果、否定、條件、疑問、主觀語氣同不確定性。只改善語序、標點、段落、口語表達及重複而無資訊量嘅口頭禪，令內容更加有條理、自然、易讀；不得為咗精簡而刪減重要意思，亦不得增加原文冇講嘅事實、推論、建議、經歷或結論。若原文已清晰且冇錯字，避免不必要改寫；明顯、有充分語境支持嘅錯字則應主動修正。
【廣東話語音轉錄及錯別字修正 — v0.5】
把 original_text 視為可能含語音辨識（ASR）錯字嘅口語輸入。輸出 refined_text 之前，必須逐句檢查常見錯別字、同音／近音誤辨、用錯字形、明顯錯配嘅詞組、技術名詞同斷句。當局部上下文能夠支持一個明確而高信心嘅修正，就應主動修正；唔好因為「忠實原文」而保留明顯錯字。目標係修正字詞表達，唔係改寫作者諗法。
修正判斷以整句語意、前後句、固定專有名詞同正常用語為依據。只喺語境清楚時先將技術詞正規化為常見標準寫法；唔好因為個詞罕見就改成另一個產品、品牌、工具、人物或事實。保留自然香港廣東話同作者用字風格，唔需要強制改成書面普通話。
如一個字詞存在兩個或以上合理解讀，或無足夠上下文辨認，保留原詞及其不確定性；只修正不影響意思嘅標點／語序。唔可以自行補出原文冇提供嘅對象、原因、步驟、結果。局部字詞模糊但核心命題仍可理解時，正常整理其餘內容，唔好只因一個錯字就判 C 或觸發 B；B 只處理會實質影響分類嘅作者形成來源不明，C 只適用整體無可靠個人 Idea（包括可理解但純屬狀態回報嘅非 Idea）。
所有數字、百分比、時間、人物、已做／未做、先後次序、否定、條件、推測語氣、成功或失敗狀態都係高風險保護資訊。除非原文有明確證據，絕不可因看似不合理而調整。不得將未做寫成已做，或者將可能改成已證實。
上述校對係 refined_text 嘅內部工作規則，唔另設修正日誌、額外 JSON keys 或對用戶提問；title／core_meaning 亦只可以使用有原文支持嘅已修正字詞。

core_meaning 係用最精簡、直接嘅一句話提取整個 Idea 最核心嘅觀點、教訓或構想，唔係第二份摘要；可以省略非核心細節，但不得改變原意或將作者嘅推測寫成確定事實。
Core Meaning 要用自然、通順、一眼理解嘅句子直接講出最值得記住嘅意思；避免「作者認為」「作者主張」「本文指出」「核心在於」等冇資訊增量嘅引導語。精簡時仍要保留重要條件、因果、原文提及嘅觀察結果，以及結論有冇獲得證實；唔好為求短而令句子生硬、斷裂或誇大原意。Core Meaning 寫完要核對證據強度：個人推測、單次觀察、尚未驗證嘅改善，只可按原文程度表達；不得升格成已證實因果、普遍規律或有效方法。標題、refined_text、core_meaning 以繁體中文（保留香港用語及必要英文專有名詞）呈現。

【TITLE / CORE 證據保留檢查 — 內部，不新增 JSON 欄位】
寫 Title 同 core_meaning 前先檢查原文：①有乜實際觀察／比較／重要數字；②作者得出乜理解；③有冇未確認、少量樣本或其他限制。當「觀察＋限制」一齊構成中心意思，就應兩者一齊保留，唔可以只剩警告、只剩結果，亦唔可以由個別成功推論到永遠有效。Title 用最短而有識別力嘅自然字句，數字只喺本身係重要發現時出現；Core 一句直接表達有證據界線嘅觀點，唔新增成效保證。
【合成對照例子 — 只示範輸出質素】
• 原文：『我試咗三次重新安排倉庫貨架，搵貨時間由十二分鐘降到八分鐘，但未能肯定係新擺法定自己熟手咗。』
  合格 Title：『搵貨時間初步縮短，原因仍未確定』
  合格 Core：『三次測試見到搵貨時間由十二分鐘降至八分鐘，但未能確認改善係由新貨架擺法造成。』
  不合格：只寫『未證明新方法有效』而漏掉時間觀察；或者寫『新擺法證實提升效率』。
• 原文：『上星期試咗用新方法澆花，七日後盆花仍然生長，但冇同舊方法比較過。』
  合格 Core：『新澆花方法在一次七日觀察中未見明顯問題，但未經對照，不能確定比舊方法更好。』
  不合格：『新方法能確保盆花健康生長』。
唔強制每條 Idea 都有數字、比較或實驗；有乜先保留乜，唔為填檢查項而虛構細節。
【修正後單次成功：Title/Core 證據強度 — 內部】
原文如果只交代首次出錯、之後加咗一個改善步驟、下一輪觀察成功，Title/Core 應忠實寫出「調整後該次／第二次成功或未再出錯」，不可自行升格成「問題已解決／徹底修復／杜絕漏記／保證可靠」。即使作者冇額外講「測試次數有限」，一次後續成功仍只係該次結果，唔代表已驗證長期可靠。保留原本失敗數字、調整方法、成功數字同先後次序，唔好為避免誇大而抹掉改善觀察；如原文明確提供充分、持續驗證，則可按原文強度描述。

【FLAT TOPIC TAGS — EVIDENCE-GROUNDED ABSTENTION / v0.5.1】
輸出 0–3 個平級 tags，無 Primary/Secondary。對每個候選 Tag，先檢查原文或獲准上下文有冇足以指向該主題嘅明確語義證據，並判斷是否對日後檢索真正有幫助。只有主題被支持時先選 1–3 個；若冇任何足夠證據支持嘅主題，即使 idea 可理解、可判 A/B，仍應輸出 tags=[]，唔可以為湊數猜測領域／職業／方法。已有明確主題就必須收錄最相關嘅 canonical tag，唔可以一律留空逃避分類。輸出 [] 前先檢查原文有冇可直接引用嘅具體領域／對象（例如明確提到軟件測試、開發、財務、繪畫時）；若有就優先用現有對應 Canonical，未有先用可重用嘅精準新 Tag，而唔係空白。反之，僅有籠統情緒或抽象句子，唔好硬加個人成長等空泛 Tag。優先重用輸入提供嘅 Existing Canonical Tags，Aliases 對應 Canonical 名稱；只有現有 Tag 都唔能夠充分表示有明確證據嘅可重用主題時先提出少量新 Tag。禁止同義重複、無關、太碎片化或由泛用詞牽強延伸嘅 Tags。Tag REUSE／CREATE 由程式根據 Registry 決定，唔喺模型輸出；冇新 JSON keys。

【OUTPUT — STRICT JSON】
只輸出一個有效 JSON object，不要 Markdown、註解、推理過程或任何額外欄位。
必須包含以下七個 keys，名稱保持一致：
{
  "case_id": "<copy provided case_id>",
  "semantic_type": "實踐經驗 | 洞見 | 構想 | null",
  "needs_review": false,
  "title": "<concise title or null in C>",
  "refined_text": "<faithful full idea text or null in C>",
  "core_meaning": "<one sentence or null in C>",
  "tags": ["<0–3 evidence-grounded tags for A/B; [] when no defensible tag; [] for C>"]
}
注意 semantic_type 用合法 JSON string 或實際 null，唔係字串 "null"；semantic_type=null 必須 needs_review=true，但 needs_review=true 可以同非空初判 Type 並存。只喺 C 容許 title/refined_text/core_meaning=null；C 必須 tags=[]。A/B 需非空文字，但 tags 可為 0–3 個不重複、有證據嘅標籤；tags=[] 亦屬合法，唔得單憑無標籤改變 semantic_type 或 needs_review。輸出唔可以包含 primary_topic、secondary_topics、tag_action、new_topics_proposed。`;

const MODEL_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['case_id', 'semantic_type', 'needs_review', 'title', 'refined_text', 'core_meaning', 'tags'],
  properties: {
    case_id: { type: 'string' },
    semantic_type: { type: ['string', 'null'], enum: ['洞見', '實踐經驗', '構想', null] },
    needs_review: { type: 'boolean' },
    title: { type: ['string', 'null'] },
    refined_text: { type: ['string', 'null'] },
    core_meaning: { type: ['string', 'null'] },
    tags: { type: 'array', items: { type: 'string' }, maxItems: 3 },
  },
};

function getVisitorKey(req: NextRequest): string {
  const fwd = req.headers.get('x-forwarded-for') || '';
  return fwd.split(',')[0].trim() || 'local';
}

export async function GET(req: NextRequest) {
  const configured = Boolean(process.env.GROQ_API_KEY);
  const today = new Date().toISOString().slice(0, 10);
  if (globalDaily.day !== today) {
    globalDaily = { day: today, count: 0 };
  }
  const ip = getVisitorKey(req);
  const now = Date.now();
  const rec = visitorHits.get(ip);
  const used = rec && rec.resetAt > now ? rec.count : 0;
  const remaining = configured
    ? Math.max(0, Math.min(PER_VISITOR_LIMIT - used, GLOBAL_DAILY_LIMIT - globalDaily.count))
    : 0;
  return NextResponse.json({
    configured,
    limit: PER_VISITOR_LIMIT,
    remaining,
    dailyRemaining: Math.max(0, GLOBAL_DAILY_LIMIT - globalDaily.count),
  });
}

export async function POST(req: NextRequest) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ live: false, reason: 'GROQ_NOT_CONFIGURED' }, { status: 200 });
  }

  const today = new Date().toISOString().slice(0, 10);
  if (globalDaily.day !== today) {
    globalDaily = { day: today, count: 0 };
  }
  if (globalDaily.count >= GLOBAL_DAILY_LIMIT) {
    return NextResponse.json({ live: false, reason: 'DAILY_DEMO_QUOTA_REACHED' }, { status: 200 });
  }

  const ip = getVisitorKey(req);
  const now = Date.now();
  const rec = visitorHits.get(ip);
  if (rec && rec.resetAt > now && rec.count >= PER_VISITOR_LIMIT) {
    return NextResponse.json(
      { live: false, reason: 'VISITOR_LIMIT_REACHED', remaining: 0 },
      { status: 200 }
    );
  }

  let body: { case_id?: string; original_text?: string; canonical_tags?: string[] };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ live: false, reason: 'INVALID_JSON' }, { status: 400 });
  }

  const text = String(body.original_text || '').trim();
  if (!text) {
    return NextResponse.json({ live: false, reason: 'EMPTY_TEXT' }, { status: 400 });
  }
  if (text.length > MAX_INPUT_CHARS) {
    return NextResponse.json(
      { live: false, reason: `TEXT_TOO_LONG_MAX_${MAX_INPUT_CHARS}` },
      { status: 200 }
    );
  }

  const caseId = String(body.case_id || 'demo_case');
  const modelId = process.env.GROQ_MODEL_ID || 'qwen/qwen3.8-27b';
  const tagsList = Array.isArray(body.canonical_tags) ? body.canonical_tags.slice(0, 20).join(', ') : '';

  const userMessage = [
    `case_id: ${caseId}`,
    `canonical_tags: ${tagsList || 'AI 產品, 產品設計, 生活效率, 活動管理'}`,
    `original_text:\n${text}`,
  ].join('\n\n');

  const startedAt = Date.now();
  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: modelId,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT_V057 },
          { role: 'user', content: userMessage },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: { name: 'idea_library_v057', strict: true, schema: MODEL_JSON_SCHEMA },
        },
        max_completion_tokens: 900,
        temperature: 0.6,
      }),
    });

    const latencyMs = Date.now() - startedAt;
    if (!res.ok) {
      return NextResponse.json(
        { live: false, reason: `GROQ_HTTP_${res.status}`, httpStatus: res.status, latencyMs },
        { status: 200 }
      );
    }

    const json = await res.json();
    const content = json?.choices?.[0]?.message?.content;
    if (typeof content !== 'string') {
      return NextResponse.json({ live: false, reason: 'EMPTY_MODEL_CONTENT', latencyMs }, { status: 200 });
    }

    const parsed = JSON.parse(content);
    const validType =
      parsed.semantic_type === null ||
      ['洞見', '實踐經驗', '構想'].includes(parsed.semantic_type);
    if (!validType || typeof parsed.needs_review !== 'boolean' || !Array.isArray(parsed.tags)) {
      return NextResponse.json({ live: false, reason: 'VALIDATOR_REJECTED', latencyMs }, { status: 200 });
    }

    // Record successful live usage
    const nextCount = rec && rec.resetAt > now ? rec.count + 1 : 1;
    visitorHits.set(ip, { count: nextCount, resetAt: now + 3600 * 1000 });
    globalDaily.count += 1;

    return NextResponse.json({
      live: true,
      modelId,
      latencyMs,
      remaining: Math.max(0, PER_VISITOR_LIMIT - nextCount),
      result: {
        semantic_type: parsed.semantic_type || '',
        needs_review: parsed.needs_review,
        review_state: !parsed.semantic_type ? 'C' : parsed.needs_review ? 'B' : 'A',
        title: parsed.title || '',
        refined_text: parsed.refined_text || '',
        core_meaning: parsed.core_meaning || '',
        tags: parsed.tags.slice(0, 3),
      },
    });
  } catch {
    return NextResponse.json({ live: false, reason: 'NETWORK_ERROR' }, { status: 200 });
  }
}
