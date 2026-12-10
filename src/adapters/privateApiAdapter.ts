import {
  BootstrapResponse,
  IdeaDataAdapter,
  IdeaRecord,
  IdeaSaveFields,
  RefreshPlan,
  SemanticType,
  TagOperationPlan,
} from '@/types/idea';

/**
 * Standard Bearer-authenticated REST adapter.
 * - Level 1: talks to /api/private (Next.js Serverless Proxy -> Apps Script / Sheets)
 * - Level 2: swap backend behind /api/private (or point to Supabase) with ZERO UI changes.
 */
export function createPrivateApiAdapter(token: string): IdeaDataAdapter {
  async function call<T>(action: string, payload?: unknown): Promise<T> {
    const res = await fetch('/api/private', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action, payload }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `HTTP_${res.status}`);
    }
    return data as T;
  }

  return {
    mode: 'private',
    bootstrap: () => call<BootstrapResponse>('bootstrap'),
    createIdea: (payload) => call<{ ok: boolean; idea: IdeaRecord }>('createIdea', payload),
    saveIdea: (id, version, fields: IdeaSaveFields) =>
      call<IdeaRecord>('saveIdea', { id, version, ...fields }),
    confirmReview: (id, version, semantic_type: SemanticType) =>
      call<IdeaRecord>('confirmReview', { id, version, semantic_type }),
    getRefreshPlan: (id, version) =>
      call<RefreshPlan>('getAiRefreshPlan', { id, version }),
    refreshIdeaAi: (plan) =>
      call<{ ok: boolean; idea: IdeaRecord }>('refreshIdeaAi', plan),
    deleteIdea: async (id, version) => {
      await call('deleteIdea', { id, version });
    },
    getRandomIdea: () => call<IdeaRecord | null>('getRandomIdea'),
    createTag: async (tag) => {
      await call('createCanonicalTag', { tag });
    },
    previewTagOperation: (operation, from, to) =>
      call<TagOperationPlan>('previewTagOperation', { operation, from, to }),
    applyTagOperation: async (plan) => {
      await call('applyTagOperation', plan);
    },
    submitFeedback: (payload) =>
      call<{ ok: boolean; duplicate?: boolean }>('submitIdeaFeedback', payload),
    exportBackup: () => call<string>('exportBackup'),
    restoreBackup: (json) => call<{ ok: boolean; restored: number }>('restoreBackup', { json, mode: 'merge' }),
    importWhatsAppText: (text) =>
      call<{ ok: boolean; imported: number; duplicates: number }>('importWhatsAppText', { text }),
  };
}
