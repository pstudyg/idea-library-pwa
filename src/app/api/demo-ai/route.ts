import { NextRequest, NextResponse } from 'next/server';
import promptSpec from '../../../../evals/prompts/v0.6.1.json';

const MAX_INPUT_CHARS = 300;
const PER_VISITOR_LIMIT = 8;
const GLOBAL_DAILY_LIMIT = 30;
const VALID_V2_ENUMS = ['idea', 'playbook', 'perspective', 'reflection'];

// In-memory rate limits (resets on cold start; safe guard for zero-cost Hobby tier)
const visitorHits = new Map<string, { count: number; resetAt: number }>();
let globalDaily = { day: new Date().toISOString().slice(0, 10), count: 0 };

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
    promptVersion: promptSpec.version,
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

  const userMessage = promptSpec.user_template
    .replaceAll('{{case_id}}', caseId)
    .replaceAll('{{canonical_tags}}', tagsList || 'AI, 產品管理, 工作效率, 個人成長, 財務, 創業')
    .replaceAll('{{tag_aliases}}', 'AI: 人工智能, 人工智慧, LLM')
    .replaceAll('{{original_text}}', text);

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
          { role: 'system', content: promptSpec.system_prompt },
          { role: 'user', content: userMessage },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: promptSpec.schema_name,
            strict: true,
            schema: promptSpec.json_schema,
          },
        },
        max_completion_tokens: 900,
        temperature: 0.2,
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
      VALID_V2_ENUMS.includes(parsed.semantic_type);
    if (!validType || typeof parsed.needs_review !== 'boolean' || !Array.isArray(parsed.tags)) {
      return NextResponse.json({ live: false, reason: 'VALIDATOR_REJECTED', latencyMs }, { status: 200 });
    }

    // Enforce reflection core_meaning === null contract defensively
    const coreMeaning =
      parsed.semantic_type === 'reflection' || !parsed.semantic_type
        ? ''
        : parsed.core_meaning || '';

    // Record successful live usage
    const nextCount = rec && rec.resetAt > now ? rec.count + 1 : 1;
    visitorHits.set(ip, { count: nextCount, resetAt: now + 3600 * 1000 });
    globalDaily.count += 1;

    return NextResponse.json({
      live: true,
      modelId,
      promptVersion: promptSpec.version,
      latencyMs,
      remaining: Math.max(0, PER_VISITOR_LIMIT - nextCount),
      result: {
        semantic_type: parsed.semantic_type || '',
        needs_review: parsed.needs_review,
        review_state: !parsed.semantic_type ? 'C' : parsed.needs_review ? 'B' : 'A',
        title: parsed.title || '',
        refined_text: parsed.refined_text || '',
        core_meaning: coreMeaning,
        tags: parsed.tags.slice(0, 3),
      },
    });
  } catch {
    return NextResponse.json({ live: false, reason: 'NETWORK_ERROR' }, { status: 200 });
  }
}
