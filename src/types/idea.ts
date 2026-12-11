export type V2CategoryEnum = 'idea' | 'playbook' | 'perspective' | 'reflection';
export type SemanticType =
  | V2CategoryEnum
  | '構想'
  | '實戰'
  | '心得'
  | '觀點'
  | '心聲'
  | '洞見'
  | '實踐經驗'
  | '';
export type UiTypeKey = V2CategoryEnum;
export type ReviewState = 'A' | 'B' | 'C';

export interface CategoryMeta {
  enumKey: V2CategoryEnum;
  label: string;
  icon: string;
  subtitle: string;
  onboardingDesc: string;
  onboardingExample: string;
  cssKey: V2CategoryEnum;
}

export const V2_CATEGORIES: CategoryMeta[] = [
  {
    enumKey: 'idea',
    label: '構想',
    icon: '💡',
    subtitle: '未做、想試嘅點子或計劃',
    onboardingDesc: '任何未做、想開個頭去試嘅點子、計劃或小實驗。',
    onboardingExample: '「想做個極簡每週復盤工具，第一版唔做同步。」',
    cssKey: 'idea',
  },
  {
    enumKey: 'playbook',
    label: '實戰',
    icon: '🧭',
    subtitle: '具體做法、步驟或踩坑教訓',
    onboardingDesc: '做某件事嘅具體步驟，或者親身踩過、下次唔想再中伏嘅教訓。',
    onboardingExample: '「簽租約前一定要白紙黑字寫明冷氣機邊個維修。」',
    cssKey: 'playbook',
  },
  {
    enumKey: 'perspective',
    label: '觀點',
    icon: '💬',
    subtitle: '對現象或事理嘅判斷同睇法',
    onboardingDesc: '對工作、生活或現象嘅判斷同歸因，未必要有具體步驟。',
    onboardingExample: '「開會最嘥時間唔係傾得耐，而係散會冇人講邊個跟。」',
    cssKey: 'perspective',
  },
  {
    enumKey: 'reflection',
    label: '心聲',
    icon: '🌙',
    subtitle: '當刻感受或自我覺察（唔說教）',
    onboardingDesc: '誠實記低當刻情緒或自我覺察。AI 會整理成溫和自然嘅書面語，保留原味，絕唔說教。',
    onboardingExample: '「今晚好累，突然覺得自己一事無成。」／「發現每次被人讚都會好唔自在。」',
    cssKey: 'reflection',
  },
];

export function normalizeCategoryEnum(raw?: string | null): V2CategoryEnum | '' {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'idea' || raw === '構想') return 'idea';
  if (s === 'playbook' || raw === '實戰' || raw === '心得' || raw === '實踐經驗') return 'playbook';
  if (s === 'perspective' || raw === '觀點' || raw === '洞見') return 'perspective';
  if (s === 'reflection' || raw === '心聲') return 'reflection';
  return '';
}

export function getCategoryMeta(raw?: string | null): CategoryMeta | null {
  const key = normalizeCategoryEnum(raw);
  if (!key) return null;
  return V2_CATEGORIES.find((c) => c.enumKey === key) || null;
}

export function getCategoryLabel(raw?: string | null): string {
  return getCategoryMeta(raw)?.label || '';
}
export type ProcessingStatus =
  | 'ready'
  | 'queued'
  | 'processing'
  | 'retry_pending'
  | 'action_required'
  | 'failed'
  | 'legacy';

export interface TraceEvent {
  step: string;
  at: string;
  status: 'ok' | 'warn' | 'error';
  detail: string;
}

export interface IdeaRecord {
  id: string;
  user_id?: string; // Reserved for Level 2 multi-user Supabase migration
  captured_at: string;
  source_timestamp: string;
  source: string;
  source_detail: string;
  original_text: string;
  semantic_type: SemanticType;
  title: string;
  tags: string[];
  user_note: string;
  status: 'active' | 'inbox' | 'deleted';
  created_at: string;
  updated_at: string;
  request_id: string;
  version: number;
  deleted_at: string;
  refined_text: string;
  core_meaning: string;
  needs_review: boolean;
  review_state: ReviewState;
  source_version: number;
  last_analyzed_source_hash: string;
  processing_status: ProcessingStatus;
  processing_error_code: string;
  retry_count: number;
  ai_result_version: number;
  manual_edit_mask: string[];
  review_confirmed_at: string;
  analysis_request_id: string;
  analysis_updated_at: string;
  prompt_version: string;
  model_id: string;
  stale: boolean;
  trace_id?: string;
  trace_events?: TraceEvent[];
  demo_label?: string;
}

export interface TagSummary {
  tag: string;
  count: number;
}

export interface BootstrapResponse {
  ready: boolean;
  mode: 'sandbox' | 'private';
  ideas: IdeaRecord[];
  tags: TagSummary[];
  model: {
    id: string;
    promptVersion: string;
  };
}

export interface RefreshPlan {
  id: string;
  version: number;
  overwriteFields: string[];
  requiresConfirmation: boolean;
  confirmationToken: string;
}

export interface TagOperationPlan {
  operation: 'rename' | 'merge';
  from: string;
  to: string;
  impactCount: number;
  impacted: Array<{ id: string; title: string; version: number }>;
  confirmationToken: string;
}

export interface IdeaSaveFields {
  original_text?: string;
  title?: string;
  refined_text?: string;
  core_meaning?: string;
  semantic_type?: SemanticType;
  tags?: string[];
  user_note?: string;
}

/**
 * Adapter contract shared by:
 * - SandboxAdapter (Public Demo, localStorage, 0 LLM tokens)
 * - PrivateApiAdapter (Level 1 Apps Script Proxy via /api/private)
 * - Future SupabaseAdapter (Level 2 multi-user Postgres + Auth)
 */
export interface IdeaDataAdapter {
  mode: 'sandbox' | 'private';
  bootstrap(): Promise<BootstrapResponse>;
  createIdea(payload: { original_text: string; source: string }): Promise<{
    ok: boolean;
    idea: IdeaRecord;
    live?: boolean;
    fallbackReason?: string;
    remaining?: number;
  }>;
  saveIdea(id: string, version: number, fields: IdeaSaveFields): Promise<IdeaRecord>;
  confirmReview(id: string, version: number, semantic_type: SemanticType): Promise<IdeaRecord>;
  getRefreshPlan(id: string, version: number): Promise<RefreshPlan>;
  refreshIdeaAi(plan: RefreshPlan): Promise<{
    ok: boolean;
    idea: IdeaRecord;
    live?: boolean;
    rateLimited?: boolean;
    fallbackReason?: string;
    remaining?: number;
  }>;
  deleteIdea(id: string, version: number): Promise<void>;
  getRandomIdea(): Promise<IdeaRecord | null>;
  createTag(tag: string): Promise<void>;
  previewTagOperation(op: 'rename' | 'merge', from: string, to: string): Promise<TagOperationPlan>;
  applyTagOperation(plan: TagOperationPlan): Promise<void>;
  submitFeedback(payload: {
    idea_id: string;
    affected_fields: string[];
    user_reason: string;
  }): Promise<{ ok: boolean; duplicate?: boolean }>;
  exportBackup(): Promise<string>;
  restoreBackup(json: string): Promise<{ ok: boolean; restored: number }>;
  importWhatsAppText(text: string): Promise<{ ok: boolean; imported: number; duplicates: number }>;
  resetDemo?(): Promise<BootstrapResponse>;
}
