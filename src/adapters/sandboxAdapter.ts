import { SANDBOX_SEED_IDEAS } from '@/data/sandboxSeed';
import {
  BootstrapResponse,
  IdeaDataAdapter,
  IdeaRecord,
  IdeaSaveFields,
  RefreshPlan,
  SemanticType,
  TagOperationPlan,
  TagSummary,
} from '@/types/idea';

const STORAGE_KEY = 'idea_library_sandbox_v2_1';
const TAGS_KEY = 'idea_library_sandbox_tags_v2_1';

function cloneSeed(): IdeaRecord[] {
  return JSON.parse(JSON.stringify(SANDBOX_SEED_IDEAS)) as IdeaRecord[];
}

function readIdeas(): IdeaRecord[] {
  if (typeof window === 'undefined') return cloneSeed();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seed = cloneSeed();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
      return seed;
    }
    return JSON.parse(raw) as IdeaRecord[];
  } catch {
    return cloneSeed();
  }
}

function writeIdeas(ideas: IdeaRecord[]): void {
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ideas));
  }
}

function readExtraTags(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(TAGS_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

function writeExtraTags(tags: string[]): void {
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(TAGS_KEY, JSON.stringify(Array.from(new Set(tags))));
  }
}

function buildTagSummary(ideas: IdeaRecord[]): TagSummary[] {
  const counts = new Map<string, number>();
  readExtraTags().forEach((t) => counts.set(t, 0));
  ideas
    .filter((i) => !i.deleted_at)
    .forEach((idea) => {
      idea.tags.forEach((t) => counts.set(t, (counts.get(t) || 0) + 1));
    });
  return Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-HK'));
}

function simpleHash(text: string): string {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 'h_' + (h >>> 0).toString(16);
}

/** Deterministic local simulation of Qwen v0.5.7 contract (0 LLM tokens). */
function simulateDeterministicOrganization(text: string): {
  semantic_type: SemanticType;
  needs_review: boolean;
  review_state: 'A' | 'B' | 'C';
  title: string;
  refined_text: string;
  core_meaning: string;
  tags: string[];
} {
  const cleaned = text.trim();
  if (cleaned.length < 10 || /^(唔記得|測試|test|hello|hi|ok|\.+)$/i.test(cleaned)) {
    return {
      semantic_type: '',
      needs_review: true,
      review_state: 'C',
      title: '',
      refined_text: '',
      core_meaning: '',
      tags: [],
    };
  }

  let semantic_type: SemanticType = 'perspective';
  const needs_review = false;
  const review_state: 'A' | 'B' | 'C' = 'A';

  if (/好攰|好累|想喊|想哭|一事無成|唔開心|不開心|唔自在|壓力大|焦慮|emo/i.test(cleaned)) {
    semantic_type = 'reflection';
  } else if (/試過|親身|之前做|實測|失敗咗|學到|上次|記得要|一定要|唔好忘記|踩坑/.test(cleaned)) {
    semantic_type = 'playbook';
  } else if (/想做|可以整|將來|構想|開發|設計一個|探索|不如整/.test(cleaned)) {
    semantic_type = 'idea';
  }

  const shortTitle = cleaned.replace(/[，。！？\n].*$/, '').slice(0, 26);
  const title = shortTitle.length >= 6 ? shortTitle : cleaned.slice(0, 24);

  const tags: string[] = [];
  if (semantic_type !== 'reflection') {
    if (/AI|模型|LLM|Prompt|GPT|Qwen/i.test(cleaned)) tags.push('AI');
    if (/產品|設計|用戶|體驗|PWA|介面/.test(cleaned)) tags.push('產品管理');
    if (/效率|時間|整理|習慣|開會/.test(cleaned)) tags.push('工作效率');
    if (/財務|報表|投資|錢/.test(cleaned)) tags.push('財務');
    if (!tags.length) tags.push('個人成長');
  }

  return {
    semantic_type,
    needs_review,
    review_state,
    title,
    refined_text: cleaned,
    core_meaning: semantic_type === 'reflection' ? '' : `（Sandbox 模擬摘要）${title}`,
    tags: tags.slice(0, 3),
  };
}

/** Hybrid Demo helper: tries live rate-limited Groq/Qwen first, falls back to 0-token local sim. */
async function organizeForSandbox(
  caseId: string,
  text: string,
  canonicalTags: string[]
): Promise<{
  semantic_type: SemanticType;
  needs_review: boolean;
  review_state: 'A' | 'B' | 'C';
  title: string;
  refined_text: string;
  core_meaning: string;
  tags: string[];
  live: boolean;
  fallbackReason?: string;
  remaining?: number;
  traceDetail: string;
  modelId: string;
}> {
  if (typeof window !== 'undefined') {
    try {
      const res = await fetch('/api/demo-ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ case_id: caseId, original_text: text, canonical_tags: canonicalTags }),
      });
      const data = await res.json();
      if (data?.live && data?.result) {
        return {
          ...data.result,
          live: true,
          remaining: typeof data.remaining === 'number' ? data.remaining : undefined,
          modelId: data.modelId || 'qwen/qwen3.8-27b',
          traceDetail: `Live Groq/Qwen HTTP 200 · ${data.latencyMs}ms · A/B/C=${data.result.review_state} · 剩餘真模型試玩 ${data.remaining} 次`,
        };
      }
      const fallback = simulateDeterministicOrganization(text);
      const reason = data?.reason ? String(data.reason) : '';
      return {
        ...fallback,
        live: false,
        fallbackReason: reason,
        remaining: typeof data?.remaining === 'number' ? data.remaining : undefined,
        modelId: 'sandbox-deterministic-sim',
        traceDetail: `0 LLM tokens · 本地合約模擬 A/B/C=${fallback.review_state}${reason ? `（fallback: ${reason}）` : ''}`,
      };
    } catch {
      // Fall through to local deterministic simulation
    }
  }
  const fallback = simulateDeterministicOrganization(text);
  return {
    ...fallback,
    live: false,
    modelId: 'sandbox-deterministic-sim',
    traceDetail: `0 LLM tokens · 本地合約模擬 A/B/C=${fallback.review_state}`,
  };
}

export const sandboxAdapter: IdeaDataAdapter = {
  mode: 'sandbox',

  async bootstrap(): Promise<BootstrapResponse> {
    const ideas = readIdeas().filter((i) => !i.deleted_at);
    return {
      ready: true,
      mode: 'sandbox',
      ideas,
      tags: buildTagSummary(ideas),
      model: { id: 'qwen/qwen3.8-27b (Sandbox Recorded)', promptVersion: 'v0.6.1' },
    };
  },

  async createIdea(payload) {
    const now = new Date().toISOString();
    const id = 'sandbox_' + Date.now().toString(36);
    const existingIdeas = readIdeas();
    const canonicalTags = buildTagSummary(existingIdeas).map((t) => t.tag);
    const org = await organizeForSandbox(id, payload.original_text, canonicalTags);
    const hash = simpleHash(payload.original_text);
    const idea: IdeaRecord = {
      id,
      captured_at: now,
      source_timestamp: now,
      source: payload.source || 'Sandbox PWA',
      source_detail: org.live ? 'Live Qwen 試玩' : 'Sandbox 互動試玩',
      original_text: payload.original_text.trim(),
      semantic_type: org.semantic_type,
      title: org.title,
      tags: org.tags,
      user_note: '',
      status: 'active',
      created_at: now,
      updated_at: now,
      request_id: 'sb_req_' + Date.now(),
      version: 1,
      deleted_at: '',
      refined_text: org.refined_text,
      core_meaning: org.core_meaning,
      needs_review: org.needs_review,
      review_state: org.review_state,
      source_version: 1,
      last_analyzed_source_hash: hash,
      processing_status: 'ready',
      processing_error_code: '',
      retry_count: 0,
      ai_result_version: 1,
      manual_edit_mask: [],
      review_confirmed_at: '',
      analysis_request_id: 'sb_anl_' + Date.now(),
      analysis_updated_at: now,
      prompt_version: 'v0.6.1',
      model_id: org.modelId,
      stale: false,
      trace_id: 'trc_sb_' + Date.now().toString(36),
      demo_label: org.live ? `${org.review_state} · Live Qwen 真實輸出` : `${org.review_state} · Sandbox 模擬`,
      trace_events: [
        { step: '1. Source Stored', at: now.slice(11, 19), status: 'ok', detail: 'Saved original_text before AI (source_version=1)' },
        { step: org.live ? '2. Live Groq / Qwen v0.5.7' : '2. Sandbox Contract Check', at: now.slice(11, 19), status: 'ok', detail: org.traceDetail },
      ],
    };
    existingIdeas.unshift(idea);
    writeIdeas(existingIdeas);
    return {
      ok: true,
      idea,
      live: org.live,
      fallbackReason: org.fallbackReason,
      remaining: org.remaining,
    };
  },

  async saveIdea(id, version, fields: IdeaSaveFields) {
    const ideas = readIdeas();
    const idx = ideas.findIndex((x) => x.id === id);
    if (idx < 0) throw new Error('IDEA_NOT_FOUND');
    const current = ideas[idx];
    if (current.version !== version) throw new Error('VERSION_CONFLICT');

    const now = new Date().toISOString();
    const next: IdeaRecord = { ...current, updated_at: now, version: current.version + 1 };
    const mask = new Set(current.manual_edit_mask || []);

    if (typeof fields.original_text === 'string' && fields.original_text !== current.original_text) {
      next.original_text = fields.original_text;
      next.source_version = current.source_version + 1;
      next.stale = simpleHash(fields.original_text) !== current.last_analyzed_source_hash;
      next.trace_events = [
        ...(current.trace_events || []),
        {
          step: `Manual Save (source v${next.source_version})`,
          at: now.slice(11, 19),
          status: 'warn',
          detail: '0 LLM calls · original_text updated; previous AI output marked Stale',
        },
      ];
    }
    if (typeof fields.title === 'string') {
      next.title = fields.title;
      mask.add('title');
    }
    if (typeof fields.refined_text === 'string') {
      next.refined_text = fields.refined_text;
      mask.add('refined_text');
    }
    if (typeof fields.core_meaning === 'string') {
      next.core_meaning = fields.core_meaning;
      mask.add('core_meaning');
    }
    if (typeof fields.semantic_type === 'string') {
      next.semantic_type = fields.semantic_type;
      next.needs_review = false;
      next.review_state = fields.semantic_type ? 'A' : next.review_state;
      mask.add('semantic_type');
    }
    if (Array.isArray(fields.tags)) {
      next.tags = Array.from(new Set(fields.tags.map((t) => t.trim()).filter(Boolean))).slice(0, 3);
      mask.add('tags');
    }
    if (typeof fields.user_note === 'string') {
      next.user_note = fields.user_note;
    }
    next.manual_edit_mask = Array.from(mask);
    ideas[idx] = next;
    writeIdeas(ideas);
    return next;
  },

  async confirmReview(id, version, semantic_type) {
    const ideas = readIdeas();
    const idx = ideas.findIndex((x) => x.id === id);
    if (idx < 0) throw new Error('IDEA_NOT_FOUND');
    const current = ideas[idx];
    if (current.version !== version) throw new Error('VERSION_CONFLICT');
    const now = new Date().toISOString();
    const next: IdeaRecord = {
      ...current,
      semantic_type,
      needs_review: false,
      review_state: 'A',
      review_confirmed_at: now,
      updated_at: now,
      version: current.version + 1,
      trace_events: [
        ...(current.trace_events || []),
        {
          step: 'Human Review Confirmed',
          at: now.slice(11, 19),
          status: 'ok',
          detail: `Confirmed type=${semantic_type} · 0 LLM calls`,
        },
      ],
    };
    ideas[idx] = next;
    writeIdeas(ideas);
    return next;
  },

  async getRefreshPlan(id, version): Promise<RefreshPlan> {
    const idea = readIdeas().find((x) => x.id === id);
    if (!idea) throw new Error('IDEA_NOT_FOUND');
    if (idea.version !== version) throw new Error('VERSION_CONFLICT');
    const overwriteFields = idea.manual_edit_mask || [];
    return {
      id: idea.id,
      version: idea.version,
      overwriteFields,
      requiresConfirmation: overwriteFields.length > 0,
      confirmationToken: `sb_tok_${idea.id}_${idea.version}`,
    };
  },

  async refreshIdeaAi(plan) {
    const ideas = readIdeas();
    const idx = ideas.findIndex((x) => x.id === plan.id);
    if (idx < 0) throw new Error('IDEA_NOT_FOUND');
    const current = ideas[idx];
    if (current.version !== plan.version) throw new Error('VERSION_CONFLICT');
    const now = new Date().toISOString();
    const canonicalTags = buildTagSummary(ideas).map((t) => t.tag);
    const org = await organizeForSandbox(current.id, current.original_text, canonicalTags);

    // Protect existing valid AI output from being degraded by fallback simulation when rate-limited
    const isRateLimited =
      !org.live &&
      (org.fallbackReason === 'VISITOR_LIMIT_REACHED' ||
        org.fallbackReason === 'DAILY_DEMO_QUOTA_REACHED');
    if (isRateLimited && (current.title || current.refined_text)) {
      return {
        ok: false,
        rateLimited: true,
        live: false,
        fallbackReason: org.fallbackReason,
        remaining: 0,
        idea: current,
      };
    }

    const next: IdeaRecord = {
      ...current,
      semantic_type: org.semantic_type,
      needs_review: org.needs_review,
      review_state: org.review_state,
      title: org.title,
      refined_text: org.refined_text,
      core_meaning: org.core_meaning,
      tags: org.tags,
      stale: false,
      last_analyzed_source_hash: simpleHash(current.original_text),
      ai_result_version: current.ai_result_version + 1,
      manual_edit_mask: [],
      analysis_updated_at: now,
      updated_at: now,
      model_id: org.modelId,
      version: current.version + 1,
      trace_events: [
        ...(current.trace_events || []),
        {
          step: `Explicit Refresh (source v${current.source_version})`,
          at: now.slice(11, 19),
          status: 'ok',
          detail: org.traceDetail,
        },
      ],
    };
    ideas[idx] = next;
    writeIdeas(ideas);
    return {
      ok: true,
      idea: next,
      live: org.live,
      fallbackReason: org.fallbackReason,
      remaining: org.remaining,
    };
  },

  async deleteIdea(id, version) {
    const ideas = readIdeas();
    const idx = ideas.findIndex((x) => x.id === id);
    if (idx < 0) throw new Error('IDEA_NOT_FOUND');
    if (ideas[idx].version !== version) throw new Error('VERSION_CONFLICT');
    ideas[idx] = { ...ideas[idx], deleted_at: new Date().toISOString(), status: 'deleted' };
    writeIdeas(ideas);
  },

  async getRandomIdea() {
    const active = readIdeas().filter((x) => !x.deleted_at);
    if (!active.length) return null;
    return active[Math.floor(Math.random() * active.length)];
  },

  async createTag(tag) {
    const cleaned = tag.trim();
    if (!cleaned) return;
    const extra = readExtraTags();
    extra.push(cleaned);
    writeExtraTags(extra);
  },

  async previewTagOperation(operation, from, to): Promise<TagOperationPlan> {
    const impacted = readIdeas()
      .filter((x) => !x.deleted_at && x.tags.includes(from))
      .map((x) => ({ id: x.id, title: x.title || '未命名', version: x.version }));
    return {
      operation,
      from,
      to,
      impactCount: impacted.length,
      impacted,
      confirmationToken: `sb_tag_${operation}_${from}_${to}`,
    };
  },

  async applyTagOperation(plan) {
    const ideas = readIdeas().map((idea) => {
      if (idea.deleted_at || !idea.tags.includes(plan.from)) return idea;
      const updatedTags = Array.from(
        new Set(idea.tags.map((t) => (t === plan.from ? plan.to : t)))
      ).slice(0, 3);
      return { ...idea, tags: updatedTags, version: idea.version + 1, updated_at: new Date().toISOString() };
    });
    writeIdeas(ideas);
    const extra = readExtraTags().filter((t) => t !== plan.from);
    if (plan.to) extra.push(plan.to);
    writeExtraTags(extra);
  },

  async submitFeedback() {
    return { ok: true, duplicate: false };
  },

  async exportBackup() {
    const ideas = readIdeas();
    return JSON.stringify(
      {
        schema: 'idea-library-pwa-sandbox-backup-v1',
        exported_at: new Date().toISOString(),
        ideas,
        tags: buildTagSummary(ideas),
      },
      null,
      2
    );
  },

  async restoreBackup(json: string) {
    const parsed = JSON.parse(json);
    const incoming: IdeaRecord[] = Array.isArray(parsed?.ideas) ? parsed.ideas : [];
    const current = readIdeas();
    const existingIds = new Set(current.map((i) => i.id));
    let restored = 0;
    for (const item of incoming) {
      if (item && typeof item.id === 'string' && !existingIds.has(item.id)) {
        current.unshift(item);
        existingIds.add(item.id);
        restored++;
      }
    }
    writeIdeas(current);
    return { ok: true, restored };
  },

  async importWhatsAppText(text: string) {
    const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/);
    const pattern = /^(?:\[)?(\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm|上午|下午)?)(?:\])?\s*(?:(?:-|–)\s*)?([^:]+):\s*([\s\S]*)$/i;
    const messages: Array<{ timestamp: string; sender: string; text: string }> = [];
    let current: { timestamp: string; sender: string; text: string } | null = null;
    for (const line of lines) {
      const m = line.match(pattern);
      if (m) {
        if (current) messages.push(current);
        current = { timestamp: `${m[1]} ${m[2]}`.trim(), sender: m[3].trim(), text: m[4].trim() };
      } else if (current) {
        current.text = `${current.text}\n${line}`.trim();
      }
    }
    if (current) messages.push(current);
    const valid = messages.filter(
      (m) => m.text && m.text !== '<Media omitted>' && m.text !== '媒體檔案省略'
    );
    const ideas = readIdeas();
    const existingReq = new Set(ideas.map((i) => i.request_id));
    const now = new Date().toISOString();
    let imported = 0;
    let duplicates = 0;
    for (const msg of valid) {
      const reqId = 'wa_' + simpleHash(`${msg.timestamp}\n${msg.sender}\n${msg.text}`);
      if (existingReq.has(reqId)) {
        duplicates++;
        continue;
      }
      existingReq.add(reqId);
      ideas.unshift({
        id: 'wa_' + Date.now().toString(36) + '_' + imported,
        captured_at: now,
        source_timestamp: msg.timestamp,
        source: 'WhatsApp 匯入',
        source_detail: msg.sender,
        original_text: msg.text,
        semantic_type: '',
        title: '',
        tags: [],
        user_note: '',
        status: 'inbox',
        created_at: now,
        updated_at: now,
        request_id: reqId,
        version: 1,
        deleted_at: '',
        refined_text: '',
        core_meaning: '',
        needs_review: false,
        review_state: 'A',
        source_version: 1,
        last_analyzed_source_hash: '',
        processing_status: 'queued',
        processing_error_code: '',
        retry_count: 0,
        ai_result_version: 0,
        manual_edit_mask: [],
        review_confirmed_at: '',
        analysis_request_id: '',
        analysis_updated_at: '',
        prompt_version: '',
        model_id: '',
        stale: false,
      });
      imported++;
    }
    writeIdeas(ideas);
    return { ok: true, imported, duplicates };
  },

  async resetDemo() {
    const seed = cloneSeed();
    writeIdeas(seed);
    writeExtraTags([]);
    return this.bootstrap();
  },
};
