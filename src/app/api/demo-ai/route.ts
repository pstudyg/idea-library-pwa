import { NextRequest, NextResponse } from 'next/server';

const MAX_INPUT_CHARS = 300;
const PER_VISITOR_LIMIT = 8;
const GLOBAL_DAILY_LIMIT = 30;

// In-memory rate limits (resets on cold start; safe guard for zero-cost Hobby tier)
const visitorHits = new Map<string, { count: number; resetAt: number }>();
let globalDaily = { day: new Date().toISOString().slice(0, 10), count: 0 };

const SYSTEM_PROMPT_V057 = `你係 Idea Library 個人想法分類助手（v0.5.7）。
只根據原文作判斷，忠實保留作者原意、因果、否定、條件與不確定性；絕對不可捏造作者經歷、數字或結果。
PRIMARY TYPE 只能係以下三類之一，或 C 類時用 null：
- 實踐經驗：從親身操作、工作、實驗、失敗或試錯學到嘅心得。
- 洞見：透過個人思考、觀察、反思形成嘅理解、認知或假設。
- 構想：作者想新創造、嘗試、建立或探索嘅未來方向。
REVIEW DECISION：
- A：原文有足夠依據判斷類型，needs_review=false。
- B：內容清楚可提出初步類型，但取決於原文未提及、只有作者知道嘅形成來源，needs_review=true。
- C：輸入嚴重殘缺、亂碼或並非個人想法，semantic_type=null、needs_review=true、title=null、refined_text=null、core_meaning=null、tags=[]。
只輸出合法 JSON，包含剛好 7 個欄位：case_id, semantic_type, needs_review, title, refined_text, core_meaning, tags (0-3 個)。`;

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
