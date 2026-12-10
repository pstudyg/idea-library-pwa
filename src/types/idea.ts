export type SemanticType = '洞見' | '實踐經驗' | '構想' | '';
export type UiTypeKey = 'insight' | 'experience' | 'concept';
export type ReviewState = 'A' | 'B' | 'C';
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
