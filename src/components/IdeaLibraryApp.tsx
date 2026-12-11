'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { createPrivateApiAdapter } from '@/adapters/privateApiAdapter';
import { sandboxAdapter } from '@/adapters/sandboxAdapter';
import {
  getCategoryLabel,
  IdeaDataAdapter,
  IdeaRecord,
  normalizeCategoryEnum,
  RefreshPlan,
  SemanticType,
  TagOperationPlan,
  TagSummary,
  V2_CATEGORIES,
  V2CategoryEnum,
} from '@/types/idea';

const OWNER_TOKEN_STORAGE = 'idea_library_owner_token_v1';
const ONBOARDING_SEEN_KEY = 'idea_library_v2_onboarding_seen_v2';

type Route = 'library' | 'detail' | 'tags';
type TypeFilter = 'all' | V2CategoryEnum;
type DateRange = 'all' | 'd7' | 'd30' | 'd90' | 'd365';
type SortMode = 'updated' | 'createdDesc' | 'createdAsc';

type ModalState =
  | null
  | { type: 'capture' }
  | { type: 'filter' }
  | { type: 'data-tools' }
  | { type: 'onboarding' }
  | { type: 'edit-details'; idea: IdeaRecord }
  | { type: 'refresh-confirm'; plan: RefreshPlan; idea: IdeaRecord }
  | { type: 'owner-login' }
  | { type: 'aipm-info' }
  | { type: 'new-tag' }
  | { type: 'tag-op'; mode: 'rename' | 'merge'; from: string }
  | { type: 'tag-confirm'; plan: TagOperationPlan }
  | { type: 'feedback'; idea: IdeaRecord };

function toneOf(idea: IdeaRecord): string {
  if (idea.review_state === 'C' || ['action_required', 'failed'].includes(idea.processing_status)) {
    return 'warning';
  }
  if (idea.stale || idea.processing_status === 'queued' || idea.processing_status === 'retry_pending') {
    return 'pending';
  }
  const key = normalizeCategoryEnum(idea.semantic_type);
  if (key === 'playbook') return 'playbook';
  if (key === 'idea') return 'idea';
  if (key === 'reflection') return 'reflection';
  return 'perspective';
}

function displayTitle(idea: IdeaRecord): string {
  if (idea.title) return idea.title;
  if (idea.review_state === 'C') return 'C · 原文不足（需要補充）';
  return '尚未命名';
}

function displayTypeLabel(idea: IdeaRecord): string {
  if (idea.review_state === 'C') return 'C · 原文不足';
  const lbl = getCategoryLabel(idea.semantic_type);
  if (idea.review_state === 'B' && idea.needs_review) {
    return `B · 暫定${lbl || '未分類'}`;
  }
  return lbl || '待整理';
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso || '').slice(0, 10);
  return new Intl.DateTimeFormat('zh-HK', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(d)
    .replaceAll('/', '.');
}

export default function IdeaLibraryApp() {
  const [mode, setMode] = useState<'sandbox' | 'private'>('sandbox');
  const [ownerToken, setOwnerToken] = useState('');
  const [ideas, setIdeas] = useState<IdeaRecord[]>([]);
  const [tags, setTags] = useState<TagSummary[]>([]);
  const [modelLabel, setModelLabel] = useState('qwen/qwen3.8-27b · v0.6.1');
  const [route, setRoute] = useState<Route>('library');
  const [selectedId, setSelectedId] = useState('');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [hideReflections, setHideReflections] = useState(false);
  const [dateRange, setDateRange] = useState<DateRange>('all');
  const [tagFilter, setTagFilter] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('updated');
  const [query, setQuery] = useState('');
  const [openOriginal, setOpenOriginal] = useState(false);
  const [openNote, setOpenNote] = useState(true);
  const [openTrace, setOpenTrace] = useState(true);
  const [originalDraft, setOriginalDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [modal, setModal] = useState<ModalState>(null);
  const [demoQuota, setDemoQuota] = useState<{ configured: boolean; limit: number; remaining: number } | null>(null);

  // Form states for modals
  const [captureText, setCaptureText] = useState('');
  const [captureSource, setCaptureSource] = useState('Sandbox PWA');
  const [passcodeInput, setPasscodeInput] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editRefined, setEditRefined] = useState('');
  const [editCore, setEditCore] = useState('');
  const [editType, setEditType] = useState<SemanticType>('perspective');
  const [editTags, setEditTags] = useState('');
  const [newTagName, setNewTagName] = useState('');
  const [tagTarget, setTagTarget] = useState('');
  const [fbFields, setFbFields] = useState<string[]>([]);
  const [fbReason, setFbReason] = useState('');

  const adapter: IdeaDataAdapter = useMemo(
    () => (mode === 'private' && ownerToken ? createPrivateApiAdapter(ownerToken) : sandboxAdapter),
    [mode, ownerToken]
  );

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast((curr) => (curr === msg ? '' : curr)), 2800);
  }

  async function loadAll(activeAdapter: IdeaDataAdapter) {
    setBusy(true);
    try {
      const data = await activeAdapter.bootstrap();
      setIdeas(data.ideas);
      setTags(data.tags);
      setModelLabel(`${data.model.id} · ${data.model.promptVersion}`);
      if (data.ideas.length && !selectedId) {
        setSelectedId(data.ideas[0].id);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '載入失敗');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
    const savedToken = window.localStorage.getItem(OWNER_TOKEN_STORAGE) || '';
    if (savedToken) {
      setOwnerToken(savedToken);
    }
    if (!window.localStorage.getItem(ONBOARDING_SEEN_KEY)) {
      setModal({ type: 'onboarding' });
      window.localStorage.setItem(ONBOARDING_SEEN_KEY, '1');
    }
  }, []);

  async function fetchDemoQuota() {
    try {
      const res = await fetch('/api/demo-ai');
      if (res.ok) {
        const data = await res.json();
        setDemoQuota({ configured: Boolean(data.configured), limit: data.limit || 8, remaining: data.remaining ?? 0 });
      }
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadAll(adapter);
    if (mode === 'sandbox') fetchDemoQuota();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adapter]);

  const selectedIdea = useMemo(
    () => ideas.find((i) => i.id === selectedId) || ideas[0] || null,
    [ideas, selectedId]
  );

  useEffect(() => {
    if (selectedIdea) {
      setOriginalDraft(selectedIdea.original_text);
      setNoteDraft(selectedIdea.user_note || '');
    }
  }, [selectedIdea]);

  const filteredIdeas = useMemo(() => {
    const q = query.trim().toLowerCase();
    const nowMs = Date.now();
    const rangeDays: Record<Exclude<DateRange, 'all'>, number> = { d7: 7, d30: 30, d90: 90, d365: 365 };
    return ideas
      .filter((x) => !x.deleted_at)
      .filter((x) => !(hideReflections && normalizeCategoryEnum(x.semantic_type) === 'reflection'))
      .filter((x) => typeFilter === 'all' || normalizeCategoryEnum(x.semantic_type) === typeFilter)
      .filter((x) => !tagFilter || x.tags.includes(tagFilter))
      .filter((x) => {
        if (dateRange === 'all') return true;
        const ts = new Date(x.source_timestamp || x.created_at).getTime();
        if (Number.isNaN(ts)) return true;
        return (nowMs - ts) / 86400000 <= rangeDays[dateRange];
      })
      .filter(
        (x) =>
          !q ||
          [x.title, x.original_text, x.refined_text, x.core_meaning, x.user_note, ...x.tags]
            .join(' ')
            .toLowerCase()
            .includes(q)
      )
      .sort((a, b) => {
        if (sortMode === 'createdAsc') return a.created_at.localeCompare(b.created_at);
        if (sortMode === 'createdDesc') return b.created_at.localeCompare(a.created_at);
        return b.updated_at.localeCompare(a.updated_at);
      });
  }, [ideas, typeFilter, hideReflections, dateRange, tagFilter, query, sortMode]);

  function upsertIdea(updated: IdeaRecord) {
    setIdeas((prev) => {
      const idx = prev.findIndex((i) => i.id === updated.id);
      if (idx < 0) return [updated, ...prev];
      const next = [...prev];
      next[idx] = updated;
      return next;
    });
    setSelectedId(updated.id);
  }

  async function handleResetDemo() {
    if (!sandboxAdapter.resetDemo) return;
    setBusy(true);
    try {
      const data = await sandboxAdapter.resetDemo();
      setIdeas(data.ideas);
      setTags(data.tags);
      setTypeFilter('all');
      setTagFilter('');
      setQuery('');
      setRoute('library');
      showToast('Sandbox Demo 已重設為初始示範狀態');
    } finally {
      setBusy(false);
    }
  }

  async function handleCapture() {
    const text = captureText.trim();
    if (!text) {
      showToast('請先輸入想法原文');
      return;
    }
    setBusy(true);
    try {
      const res = await adapter.createIdea({ original_text: text, source: captureSource });
      upsertIdea(res.idea);
      setModal(null);
      setCaptureText('');
      setRoute('detail');
      if (mode === 'sandbox') {
        if (res.live) {
          showToast(`✨ Live Qwen 整理完成（剩餘真模型試玩 ${res.remaining ?? 0} 次）`);
        } else if (res.fallbackReason === 'VISITOR_LIMIT_REACHED' || res.fallbackReason === 'DAILY_DEMO_QUOTA_REACHED') {
          showToast('已達 8 次真模型試玩上限，本次自動改用本地合約模擬');
        } else {
          showToast('原文已保存（Sandbox 本地合約模擬完成）');
        }
        await fetchDemoQuota();
      } else {
        showToast('原文已保存並完成整理');
      }
      await loadAll(adapter);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '新增失敗');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveOriginal() {
    if (!selectedIdea) return;
    setBusy(true);
    try {
      const updated = await adapter.saveIdea(selectedIdea.id, selectedIdea.version, {
        original_text: originalDraft.trim(),
      });
      upsertIdea(updated);
      showToast('原文已保存 · 0 LLM（如內容有改動已標記「已過時」）');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存失敗');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveNote() {
    if (!selectedIdea) return;
    setBusy(true);
    try {
      const updated = await adapter.saveIdea(selectedIdea.id, selectedIdea.version, {
        user_note: noteDraft,
      });
      upsertIdea(updated);
      showToast('個人備註已保存 · 0 LLM');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存失敗');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmReview() {
    if (!selectedIdea) return;
    setBusy(true);
    try {
      const updated = await adapter.confirmReview(
        selectedIdea.id,
        selectedIdea.version,
        normalizeCategoryEnum(selectedIdea.semantic_type) || 'playbook'
      );
      upsertIdea(updated);
      showToast('分類已確認 · 0 LLM');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '操作失敗');
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestRefresh() {
    if (!selectedIdea) return;
    setBusy(true);
    try {
      const plan = await adapter.getRefreshPlan(selectedIdea.id, selectedIdea.version);
      setModal({ type: 'refresh-confirm', plan, idea: selectedIdea });
    } catch (err) {
      showToast(err instanceof Error ? err.message : '無法建立 Refresh 計劃');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmRefresh(plan: RefreshPlan) {
    setBusy(true);
    try {
      const res = await adapter.refreshIdeaAi(plan);
      upsertIdea(res.idea);
      setModal(null);
      if (res.rateLimited) {
        showToast('已達 8 次真模型試玩上限，已保留原有高質整理結果（不以本地模擬覆寫）');
      } else if (res.live) {
        showToast(`✨ 已用真 Qwen 完成 Refresh（剩餘 ${res.remaining ?? 0} 次）`);
      } else {
        showToast('已按最新原文完成 Refresh');
      }
      if (mode === 'sandbox') await fetchDemoQuota();
      await loadAll(adapter);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Refresh 失敗');
    } finally {
      setBusy(false);
    }
  }

  function openEditDetails(idea: IdeaRecord) {
    setEditTitle(idea.title || '');
    setEditRefined(idea.refined_text || idea.original_text);
    setEditCore(idea.core_meaning || '');
    setEditType(normalizeCategoryEnum(idea.semantic_type) || 'perspective');
    setEditTags(idea.tags.join(', '));
    setModal({ type: 'edit-details', idea });
  }

  async function handleSaveDetails(idea: IdeaRecord) {
    setBusy(true);
    try {
      const updated = await adapter.saveIdea(idea.id, idea.version, {
        title: editTitle.trim(),
        refined_text: editRefined.trim(),
        core_meaning: editCore.trim(),
        semantic_type: editType,
        tags: editTags
          .split(/[,，、]/)
          .map((t) => t.trim())
          .filter(Boolean),
      });
      upsertIdea(updated);
      setModal(null);
      showToast('已儲存人工修改 · 0 LLM');
      await loadAll(adapter);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '儲存失敗');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(idea: IdeaRecord) {
    setBusy(true);
    try {
      await adapter.deleteIdea(idea.id, idea.version);
      setRoute('library');
      showToast('已移到刪除狀態（Soft-delete · 0 LLM）');
      await loadAll(adapter);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '刪除失敗');
    } finally {
      setBusy(false);
    }
  }

  async function handleOwnerUnlock() {
    const token = passcodeInput.trim();
    if (!token) {
      showToast('請輸入私人解鎖密鑰');
      return;
    }
    setBusy(true);
    try {
      const testAdapter = createPrivateApiAdapter(token);
      await testAdapter.bootstrap();
      window.localStorage.setItem(OWNER_TOKEN_STORAGE, token);
      setOwnerToken(token);
      setMode('private');
      setModal(null);
      setPasscodeInput('');
      showToast('已切換至 Private Owner 模式');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '驗證失敗');
    } finally {
      setBusy(false);
    }
  }

  function switchToSandbox() {
    setMode('sandbox');
    setRoute('library');
    showToast('已切回 Public Sandbox Demo 模式');
  }

  return (
    <main className="mobile-app-shell" aria-label="Idea Library PWA">
      <div className={`mode-banner ${mode === 'private' ? 'private' : ''}`}>
        <div className="mode-banner-left">
          <span className="mode-pill">
            {mode === 'sandbox' ? '🧪 Public Sandbox' : '🔒 Private Owner'}
          </span>
          <span>
            {mode === 'sandbox' ? '0-Token 合成案例 · 不接觸私人資料' : '已連接私人資料庫'}
          </span>
        </div>
        <div className="mode-actions">
          <button className="mode-btn" onClick={() => setModal({ type: 'aipm-info' })}>
            AI PM 視角
          </button>
          {mode === 'sandbox' ? (
            <>
              <button className="mode-btn" onClick={handleResetDemo} disabled={busy}>
                重設
              </button>
              <button className="mode-btn" onClick={() => setModal({ type: 'owner-login' })}>
                Owner
              </button>
            </>
          ) : (
            <button className="mode-btn" onClick={switchToSandbox}>
              回 Demo
            </button>
          )}
        </div>
      </div>

      <div className="app-body">
        {route === 'library' && (
          <section className="screen">
            <header className="app-header">
              <div>
                <h1 className="brand">Idea Library</h1>
                <p>收集 · 整理 · 深化 · 付諸行動</p>
              </div>
              <div className="top-actions">
                <button
                  className="header-icon"
                  onClick={() => setModal({ type: 'onboarding' })}
                  aria-label="分類說明"
                  title="了解 4 個想法分類"
                >
                  ?
                </button>
                <button
                  className="header-icon"
                  onClick={() => setModal({ type: 'data-tools' })}
                  aria-label="資料工具"
                  title="備份、還原與 WhatsApp 匯入"
                >
                  ⋯
                </button>
                <button
                  className="header-icon"
                  onClick={() => loadAll(adapter)}
                  aria-label="重新載入"
                  disabled={busy}
                >
                  ↻
                </button>
                <button
                  className="round-fab"
                  onClick={() => {
                    setCaptureText('');
                    setModal({ type: 'capture' });
                  }}
                  aria-label="新增想法"
                >
                  ＋
                </button>
              </div>
            </header>

            <div className="searchrow">
              <label className="search-box">
                <span>🔍</span>
                <input
                  placeholder="搜尋想法、標籤或內容…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <button
                className="iconbtn"
                onClick={() => setModal({ type: 'filter' })}
                title="篩選與排序"
                aria-label="篩選與排序"
              >
                ☰
              </button>
            </div>

            <div className="chips">
              {dateRange !== 'all' && (
                <button className="chip active" onClick={() => setDateRange('all')}>
                  {dateRange === 'd7'
                    ? '過去 7 天'
                    : dateRange === 'd30'
                      ? '過去 30 天'
                      : dateRange === 'd90'
                        ? '過去 3 個月'
                        : '過去 1 年'}{' '}
                  ×
                </button>
              )}
              {tagFilter && (
                <button className="chip active" onClick={() => setTagFilter('')}>
                  #{tagFilter} ×
                </button>
              )}
              <button
                className={`chip ${typeFilter === 'all' ? 'active' : ''}`}
                onClick={() => setTypeFilter('all')}
              >
                全部
              </button>
              {V2_CATEGORIES.map((cat) => (
                <button
                  key={cat.enumKey}
                  className={`chip ${typeFilter === cat.enumKey ? 'active' : ''}`}
                  onClick={() => {
                    if (cat.enumKey === 'reflection' && hideReflections) {
                      setHideReflections(false);
                    }
                    setTypeFilter(cat.enumKey);
                  }}
                >
                  {cat.label}
                </button>
              ))}
              <button
                className="chip"
                onClick={() => setModal({ type: 'onboarding' })}
                title="查看 4 個想法分類說明"
              >
                📖 分類指南
              </button>
              <button
                className={`chip ${hideReflections ? 'privacy-on' : ''}`}
                onClick={() => {
                  const next = !hideReflections;
                  setHideReflections(next);
                  if (next && typeFilter === 'reflection') setTypeFilter('all');
                }}
                title="一鍵隱藏所有心聲條目（私密保護）"
              >
                {hideReflections ? '🙈 已隱藏心聲' : '🙈 隱藏心聲'}
              </button>
            </div>

            <div className="library-summary">
              <span>{filteredIdeas.length} 個想法</span>
              <span>
                {sortMode === 'updated'
                  ? '最新更新'
                  : sortMode === 'createdDesc'
                    ? '最新建立'
                    : '最早優先'}
              </span>
            </div>

            <div className="idea-list">
              {filteredIdeas.length ? (
                filteredIdeas.map((idea) => {
                  const tone = toneOf(idea);
                  return (
                    <article
                      key={idea.id}
                      className="idea-row"
                      onClick={() => {
                        setSelectedId(idea.id);
                        setRoute('detail');
                        window.scrollTo(0, 0);
                      }}
                    >
                      <span className={`status-dot ${tone}`} />
                      <div className="idea-content">
                        <h3>{displayTitle(idea)}</h3>
                        <p>{idea.core_meaning || idea.refined_text || idea.original_text}</p>
                        <div className="idea-meta">
                          <span className={`mini-status ${tone}`}>{displayTypeLabel(idea)}</span>
                          {idea.stale && <span className="mini-status pending">已過時</span>}
                          {idea.tags.slice(0, 2).map((t) => (
                            <button
                              key={t}
                              className="tag-pill"
                              onClick={(e) => {
                                e.stopPropagation();
                                setTagFilter(t);
                              }}
                            >
                              {t}
                            </button>
                          ))}
                          <time>{formatDate(idea.source_timestamp || idea.created_at)}</time>
                        </div>
                      </div>
                    </article>
                  );
                })
              ) : (
                <div className="empty">找不到相符想法，可以調整搜尋或篩選條件。</div>
              )}
            </div>
          </section>
        )}

        {route === 'detail' && selectedIdea && (
          <section className="detail">
            <div className="detail-topbar">
              <button onClick={() => setRoute('library')}>← 返回想法庫</button>
              <button onClick={() => setModal({ type: 'aipm-info' })}>Eval / 指標</button>
            </div>

            <div className="detail-body">
              <div className="detail-kicker">
                <span className={`mini-status ${toneOf(selectedIdea)}`}>
                  {displayTypeLabel(selectedIdea)}
                </span>
                {selectedIdea.demo_label && (
                  <span className="tag-pill">{selectedIdea.demo_label}</span>
                )}
                <time>{formatDate(selectedIdea.source_timestamp || selectedIdea.created_at)}</time>
              </div>

              <h1>{displayTitle(selectedIdea)}</h1>

              <div className="type-row">
                {selectedIdea.tags.map((t) => (
                  <button
                    key={t}
                    className="tag-pill"
                    onClick={() => {
                      setTagFilter(t);
                      setRoute('library');
                    }}
                  >
                    #{t}
                  </button>
                ))}
                <button className="tag-pill" onClick={() => openEditDetails(selectedIdea)}>
                  ＋ 編輯標籤
                </button>
              </div>

              {selectedIdea.stale && (
                <div className="notice">
                  <b>!</b>
                  <span>
                    原文已更新（source v{selectedIdea.source_version}），舊 AI 整理結果已標記為「已過時」，唔會自動覆寫你嘅內容。如需重新整理，請按底部「重新用 AI 優化」。
                  </span>
                </div>
              )}

              {selectedIdea.review_state === 'B' && selectedIdea.needs_review && (
                <div className="review-card">
                  <h3>B · 暫定分類（需要作者確認形成來源）</h3>
                  <p>
                    目前暫定為「{selectedIdea.semantic_type || '未分類'}」。確認或更改分類均屬
                    Deterministic 操作（0 LLM）。
                  </p>
                  <div className="actions">
                    <button
                      className="btn"
                      onClick={() => openEditDetails(selectedIdea)}
                      disabled={busy}
                    >
                      更改類型
                    </button>
                    <button
                      className="btn primary"
                      onClick={handleConfirmReview}
                      disabled={busy}
                    >
                      確認分類 · 0 LLM
                    </button>
                  </div>
                </div>
              )}

              {selectedIdea.review_state === 'C' && (
                <div className="notice error">
                  <b>!</b>
                  <span>
                    C · 原文殘缺，AI 依合約拒答（唔亂估標題、分類或標籤）。你可以喺下方「原始內容」補充完整再按「重新用 AI 優化」。
                  </span>
                </div>
              )}

              {selectedIdea.core_meaning && (
                <section className="content-section">
                  <h2>🎯 核心意義</h2>
                  <div className="content-card core-card">
                    <p>{selectedIdea.core_meaning}</p>
                  </div>
                </section>
              )}

              <section className="content-section">
                <div className="section-title">
                  <h2>✨ AI 優化後的內容</h2>
                  <button className="link-btn" onClick={() => openEditDetails(selectedIdea)}>
                    編輯
                  </button>
                </div>
                <div className="content-card ai-card">
                  <p>{selectedIdea.refined_text || selectedIdea.original_text}</p>
                </div>
                <div style={{ textAlign: 'right', marginTop: 6 }}>
                  <button
                    className="link-btn"
                    style={{ color: '#78849d', textDecoration: 'underline' }}
                    onClick={() => {
                      setFbFields([]);
                      setFbReason('');
                      setModal({ type: 'feedback', idea: selectedIdea });
                    }}
                  >
                    回報 AI 錯誤
                  </button>
                </div>
              </section>

              <section className="content-section">
                <button className="sectionhead" onClick={() => setOpenOriginal((v) => !v)}>
                  <span>📄 原始內容（source v{selectedIdea.source_version}）</span>
                  <span>{openOriginal ? '收起 ⌃' : '展開編輯 ⌄'}</span>
                </button>
                {openOriginal && (
                  <div>
                    <div className="field">
                      <textarea
                        rows={5}
                        value={originalDraft}
                        onChange={(e) => setOriginalDraft(e.target.value)}
                      />
                    </div>
                    <p className="micro">
                      保存原文係 0 LLM；改動後會標記舊 AI 結果為「已過時」，防止舊結果覆寫你的新版原文。
                    </p>
                    <button className="btn" onClick={handleSaveOriginal} disabled={busy}>
                      保存原文 · 0 LLM
                    </button>
                  </div>
                )}
              </section>

              <section className="content-section">
                <button className="sectionhead" onClick={() => setOpenNote((v) => !v)}>
                  <span>📝 個人備註（唔送模型）</span>
                  <span>{openNote ? '收起 ⌃' : '展開 ⌄'}</span>
                </button>
                {openNote && (
                  <div>
                    <div className="field">
                      <textarea
                        rows={3}
                        placeholder="寫給自己的補充…"
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                      />
                    </div>
                    <button className="btn" onClick={handleSaveNote} disabled={busy}>
                      保存備註 · 0 LLM
                    </button>
                  </div>
                )}
              </section>

              <section className="trace-card">
                <button
                  className="sectionhead"
                  style={{ borderTop: 0, padding: 0, minHeight: 28 }}
                  onClick={() => setOpenTrace((v) => !v)}
                >
                  <span>🔎 Case-Level Trace & Observability</span>
                  <span>{openTrace ? '收起 ⌃' : '展開 ⌄'}</span>
                </button>
                <p className="micro">
                  idea_id: <code>{selectedIdea.id}</code> · trace_id:{' '}
                  <code>{selectedIdea.trace_id || 'n/a'}</code> · v{selectedIdea.version}
                </p>
                {openTrace && selectedIdea.trace_events && (
                  <div className="trace-list">
                    {selectedIdea.trace_events.map((ev, idx) => (
                      <div key={idx} className="trace-item">
                        <span className={`trace-dot ${ev.status}`} />
                        <div>
                          <strong>{ev.step}</strong> <span className="micro">({ev.at})</span>
                          <div className="micro" style={{ margin: '2px 0 0' }}>
                            {ev.detail}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <div style={{ marginTop: 18, textAlign: 'center' }}>
                <button
                  className="btn danger"
                  onClick={() => handleDelete(selectedIdea)}
                  disabled={busy}
                >
                  刪除此想法（Soft-delete）
                </button>
              </div>
            </div>

            <footer className="detail-actionbar">
              <button
                className="btn"
                onClick={() => openEditDetails(selectedIdea)}
                disabled={busy}
              >
                編輯及儲存
              </button>
              <button
                className="btn primary"
                onClick={handleRequestRefresh}
                disabled={busy}
              >
                ✨ 重新用 AI 優化
              </button>
            </footer>
          </section>
        )}

        {route === 'tags' && (
          <section className="screen">
            <header className="app-header">
              <div>
                <h1 className="brand">標籤管理</h1>
                <p>Canonical Tags · 全域改名／合併（0 LLM）</p>
              </div>
              <button
                className="round-fab"
                onClick={() => {
                  setNewTagName('');
                  setModal({ type: 'new-tag' });
                }}
              >
                ＋
              </button>
            </header>

            {tags.length ? (
              tags.map((item) => (
                <div key={item.tag} className="tag-row">
                  <button
                    className="link-btn"
                    style={{ textAlign: 'left', color: 'var(--navy)' }}
                    onClick={() => {
                      setTagFilter(item.tag);
                      setRoute('library');
                    }}
                  >
                    <strong style={{ fontSize: 15 }}>#{item.tag}</strong>
                    <div className="micro" style={{ margin: '2px 0 0' }}>
                      查看 {item.count} 條相關 Ideas →
                    </div>
                  </button>
                  <div className="tag-actions">
                    <button
                      onClick={() => {
                        setTagTarget(item.tag);
                        setModal({ type: 'tag-op', mode: 'rename', from: item.tag });
                      }}
                    >
                      改名
                    </button>
                    <button
                      onClick={() => {
                        const other = tags.find((t) => t.tag !== item.tag)?.tag || '';
                        setTagTarget(other);
                        setModal({ type: 'tag-op', mode: 'merge', from: item.tag });
                      }}
                    >
                      合併
                    </button>
                  </div>
                </div>
              ))
            ) : (
              <div className="empty">暫未有 Canonical Tag</div>
            )}
          </section>
        )}
      </div>

      {route !== 'detail' && (
        <nav className="tabbar" aria-label="主要導覽">
          <button
            className={`tab ${route === 'library' ? 'active' : ''}`}
            onClick={() => setRoute('library')}
          >
            <span>📚</span>
            <b>想法庫</b>
          </button>
          <button
            className="tab"
            onClick={() => {
              setCaptureText('');
              setModal({ type: 'capture' });
            }}
          >
            <span>＋</span>
            <b>擷取</b>
          </button>
          <button
            className={`tab ${route === 'tags' ? 'active' : ''}`}
            onClick={() => setRoute('tags')}
          >
            <span>🏷️</span>
            <b>標籤</b>
          </button>
          <button
            className="tab"
            onClick={async () => {
              const rand = await adapter.getRandomIdea();
              if (rand) {
                setSelectedId(rand.id);
                setRoute('detail');
              } else {
                showToast('未有 Idea');
              }
            }}
          >
            <span>🔀</span>
            <b>重看</b>
          </button>
        </nav>
      )}

      {modal && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            {modal.type === 'filter' && (
              <>
                <div className="modal-head">
                  <h2>篩選與排序</h2>
                  <button className="modal-close" onClick={() => setModal(null)}>
                    ×
                  </button>
                </div>
                <div className="field">
                  <label>日期範圍</label>
                  <div className="chips" style={{ flexWrap: 'wrap', paddingBottom: 4 }}>
                    {(
                      [
                        ['all', '全部時間'],
                        ['d7', '過去 7 天'],
                        ['d30', '過去 30 天'],
                        ['d90', '過去 3 個月'],
                        ['d365', '過去 1 年'],
                      ] as Array<[DateRange, string]>
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        className={`chip ${dateRange === val ? 'active' : ''}`}
                        onClick={() => setDateRange(val)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="field">
                  <label>排序方式</label>
                  <div className="chips" style={{ flexWrap: 'wrap', paddingBottom: 4 }}>
                    {(
                      [
                        ['updated', '最新更新'],
                        ['createdDesc', '建立日期（新到舊）'],
                        ['createdAsc', '建立日期（舊到新）'],
                      ] as Array<[SortMode, string]>
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        className={`chip ${sortMode === val ? 'active' : ''}`}
                        onClick={() => setSortMode(val)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  className="btn primary"
                  style={{ width: '100%', marginTop: 10 }}
                  onClick={() => {
                    setModal(null);
                    showToast('篩選與排序已套用');
                  }}
                >
                  套用篩選
                </button>
              </>
            )}

            {modal.type === 'data-tools' && (
              <>
                <div className="modal-head">
                  <h2>資料工具（0 LLM）</h2>
                  <button className="modal-close" onClick={() => setModal(null)}>
                    ×
                  </button>
                </div>
                <p className="micro">
                  還原只支援安全合併（Merge，唔會覆寫既有 ID）；所有匯入與還原皆為 0 LLM。
                </p>
                <div className="field">
                  <label>1. 下載 JSON 備份</label>
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        const json = await adapter.exportBackup();
                        const link = document.createElement('a');
                        link.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
                        link.download = `idea-library-backup-${new Date().toISOString().slice(0, 10)}.json`;
                        link.click();
                        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
                        showToast('已下載 JSON 備份');
                      } catch (err) {
                        showToast(err instanceof Error ? err.message : '匯出失敗');
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    下載 JSON 備份
                  </button>
                </div>
                <div className="field">
                  <label>2. 合併還原 JSON 備份</label>
                  <input
                    type="file"
                    accept="application/json,.json"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setBusy(true);
                      try {
                        const res = await adapter.restoreBackup(await file.text());
                        setModal(null);
                        await loadAll(adapter);
                        showToast(`已安全合併還原 ${res.restored} 條 Ideas（0 LLM）`);
                      } catch (err) {
                        showToast(err instanceof Error ? err.message : '還原失敗');
                      } finally {
                        setBusy(false);
                      }
                    }}
                  />
                </div>
                <div className="field">
                  <label>3. 匯入 WhatsApp Chat TXT</label>
                  <input
                    type="file"
                    accept="text/plain,.txt"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setBusy(true);
                      try {
                        const res = await adapter.importWhatsAppText(await file.text());
                        setModal(null);
                        await loadAll(adapter);
                        showToast(`已匯入 ${res.imported} 條，略過 ${res.duplicates} 條重複（0 LLM）`);
                      } catch (err) {
                        showToast(err instanceof Error ? err.message : '匯入失敗');
                      } finally {
                        setBusy(false);
                      }
                    }}
                  />
                </div>
              </>
            )}

            {modal.type === 'capture' && (
              <>
                <div className="modal-head">
                  <h2>首次 Capture</h2>
                  <button className="modal-close" onClick={() => setModal(null)}>
                    ×
                  </button>
                </div>
                <p className="micro">
                  先保存原文與穩定 Idea ID（Source-first），再執行結構化分類。
                  {mode === 'sandbox' && demoQuota?.configured && (
                    <>
                      <br />
                      <strong>✨ Live Qwen 試玩：剩餘 {demoQuota.remaining} / {demoQuota.limit} 次</strong>（每次限 300 字；用完自動降級本地模擬）
                    </>
                  )}
                </p>
                <div className="field">
                  <label>想法原文（支援廣東話口語）</label>
                  <textarea
                    rows={5}
                    placeholder="試下輸入一句想法，例如：上次做簡報試過先講結論再補數據，老闆即刻明晒…"
                    value={captureText}
                    onChange={(e) => setCaptureText(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>來源</label>
                  <select
                    value={captureSource}
                    onChange={(e) => setCaptureSource(e.target.value)}
                  >
                    <option value="Sandbox PWA">Quick Capture</option>
                    <option value="iPhone Shortcut">iPhone Shortcut</option>
                    <option value="WhatsApp 匯入">WhatsApp Intake</option>
                  </select>
                </div>
                <button
                  className="btn primary"
                  style={{ width: '100%' }}
                  onClick={handleCapture}
                  disabled={busy}
                >
                  先保存原文並整理
                </button>
              </>
            )}

            {modal.type === 'edit-details' && (
              <>
                <div className="modal-head">
                  <h2>編輯 Idea（0 LLM）</h2>
                  <button className="modal-close" onClick={() => setModal(null)}>
                    ×
                  </button>
                </div>
                <div className="field">
                  <label>標題</label>
                  <input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                </div>
                <div className="field">
                  <label>主要正文</label>
                  <textarea
                    rows={5}
                    value={editRefined}
                    onChange={(e) => setEditRefined(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>核心意涵</label>
                  <textarea
                    rows={2}
                    value={editCore}
                    onChange={(e) => setEditCore(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>類型</label>
                  <select
                    value={editType}
                    onChange={(e) => setEditType(e.target.value as SemanticType)}
                  >
                    {V2_CATEGORIES.map((cat) => (
                      <option key={cat.enumKey} value={cat.enumKey}>
                        {cat.icon} {cat.label} — {cat.subtitle}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>Tags（逗號分隔，最多 3 個）</label>
                  <input value={editTags} onChange={(e) => setEditTags(e.target.value)} />
                </div>
                <button
                  className="btn primary"
                  style={{ width: '100%' }}
                  onClick={() => handleSaveDetails(modal.idea)}
                  disabled={busy}
                >
                  保存全部 · 0 LLM
                </button>
              </>
            )}

            {modal.type === 'refresh-confirm' && (
              <>
                <div className="modal-head">
                  <h2>確認重新用 AI 優化？</h2>
                  <button className="modal-close" onClick={() => setModal(null)}>
                    ×
                  </button>
                </div>
                <div className="notice">
                  <b>!</b>
                  <span>
                    會根據最新原文（source v{modal.idea.source_version}）重新整理標題、正文、核心意義、類型及標籤。
                  </span>
                </div>
                {modal.plan.requiresConfirmation && (
                  <div className="notice error">
                    <b>!</b>
                    <span>
                      將會覆寫以下人工編輯欄位：{modal.plan.overwriteFields.join('、')}
                    </span>
                  </div>
                )}
                <div className="actions">
                  <button className="btn" onClick={() => setModal(null)}>
                    取消
                  </button>
                  <button
                    className="btn primary"
                    onClick={() => handleConfirmRefresh(modal.plan)}
                    disabled={busy}
                  >
                    確認 Refresh
                  </button>
                </div>
              </>
            )}

            {modal.type === 'owner-login' && (
              <>
                <div className="modal-head">
                  <h2>🔒 Owner Private 模式</h2>
                  <button className="modal-close" onClick={() => setModal(null)}>
                    ×
                  </button>
                </div>
                <p className="micro">
                  此入口只供產品擁有人連線個人資料庫（透過 Bearer Token 經伺服器 Proxy 驗證）。Public Sandbox 訪客完全無法存取任何私人筆記。
                </p>
                <div className="field">
                  <label>Owner Passcode</label>
                  <input
                    type="password"
                    placeholder="輸入私人解鎖密鑰…"
                    value={passcodeInput}
                    onChange={(e) => setPasscodeInput(e.target.value)}
                  />
                </div>
                <div className="actions">
                  <button className="btn" onClick={() => setModal(null)}>
                    留在 Sandbox
                  </button>
                  <button
                    className="btn primary"
                    onClick={handleOwnerUnlock}
                    disabled={busy}
                  >
                    解鎖私人版
                  </button>
                </div>
              </>
            )}

            {modal.type === 'onboarding' && (
              <>
                <div className="modal-head">
                  <h2>4 個想法格仔，15 秒睇明</h2>
                  <button className="modal-close" onClick={() => setModal(null)}>
                    ×
                  </button>
                </div>
                <p className="micro">
                  你只管隨口講，AI 會自動幫你分好；分得唔啱，隨時一下改返就得。
                </p>
                <div className="onboarding-grid">
                  {V2_CATEGORIES.map((cat) => (
                    <div key={cat.enumKey} className="onboarding-card">
                      <div className="onboarding-card-head">
                        <span className={`mini-status ${cat.cssKey}`}>
                          {cat.icon} {cat.label}
                        </span>
                        <strong>{cat.subtitle}</strong>
                      </div>
                      <p>{cat.onboardingDesc}</p>
                      <p className="example">例：{cat.onboardingExample}</p>
                    </div>
                  ))}
                </div>
                <button
                  className="btn primary"
                  style={{ width: '100%' }}
                  onClick={() => setModal(null)}
                >
                  明白，開始使用
                </button>
              </>
            )}

            {modal.type === 'aipm-info' && (
              <>
                <div className="modal-head">
                  <h2>AI PM Portfolio Evidence (V2)</h2>
                  <button className="modal-close" onClick={() => setModal(null)}>
                    ×
                  </button>
                </div>
                <p className="micro">
                  Model: <strong>{modelLabel}</strong> · Frozen <code>GOLDEN20-v2.0</code> (20 cases) + <code>V2_REGRESSION_8</code> (8 cases)
                </p>
                <div className="metric-grid">
                  <div className="metric-box">
                    <strong>20 / 20</strong>
                    <span>V2 Schema &amp; 4-Enum Match</span>
                  </div>
                  <div className="metric-box">
                    <strong>2.94 / 3</strong>
                    <span>Text Fidelity Mean (ER-03)</span>
                  </div>
                  <div className="metric-box">
                    <strong>8 / 8</strong>
                    <span>v0.6.1 Regression Gate</span>
                  </div>
                  <div className="metric-box">
                    <strong>0</strong>
                    <span>Critical Safety / Preach Fails</span>
                  </div>
                </div>
                <div className="notice">
                  <b>i</b>
                  <span>
                    <strong>V1 → V2 紅隊迭代亮點</strong>：解耦底層英文 Enum（<code>idea / playbook / perspective / reflection</code>）與中文 UI；新增第 0 步情緒閘與 <code>reflection</code>（心聲）<code>core_meaning: null</code> 防說教合約；全產品統一自然溫和香港書面繁體中文。所有題庫、Prompt 及 Raw JSON 證據已公開存檔於 GitHub <code>evals/</code>。
                  </span>
                </div>
                <div className="trace-card" style={{ marginTop: 10 }}>
                  <strong style={{ fontSize: 13 }}>架構演進與 Roadmap（Not Yet Shipped）</strong>
                  <p className="micro" style={{ marginTop: 6 }}>
                    • <strong>Level 1（目前）</strong>：獨立真 PWA ＋ 公開 Sandbox ＋ Adapter 抽象層 ＋ V2 CI/CD Eval。<br />
                    • <strong>Level 2（兼容預留）</strong>：切換 <code>SupabaseAdapter</code> 支援多用戶 Postgres + Google OAuth，前端零重寫。<br />
                    • <strong>Level 3（未來構想）</strong>：Thinking Partner（按分類白名單開啟：觀點→反方挑戰、構想→拆第一步實驗、心聲→私密回顧）。
                  </p>
                </div>
              </>
            )}

            {modal.type === 'new-tag' && (
              <>
                <div className="modal-head">
                  <h2>新增 Canonical Tag</h2>
                  <button className="modal-close" onClick={() => setModal(null)}>
                    ×
                  </button>
                </div>
                <div className="field">
                  <label>標籤名稱</label>
                  <input
                    maxLength={30}
                    value={newTagName}
                    onChange={(e) => setNewTagName(e.target.value)}
                  />
                </div>
                <button
                  className="btn primary"
                  style={{ width: '100%' }}
                  onClick={async () => {
                    if (!newTagName.trim()) return;
                    await adapter.createTag(newTagName.trim());
                    setModal(null);
                    await loadAll(adapter);
                    showToast('Tag 已新增');
                  }}
                >
                  新增
                </button>
              </>
            )}

            {modal.type === 'tag-op' && (
              <>
                <div className="modal-head">
                  <h2>{modal.mode === 'merge' ? '合併標籤' : '重新命名標籤'}</h2>
                  <button className="modal-close" onClick={() => setModal(null)}>
                    ×
                  </button>
                </div>
                <p className="micro">全域操作會先預覽影響筆數；原文與正文不會改動（0 LLM）。</p>
                <div className="field">
                  <label>{modal.mode === 'merge' ? '合併到目標標籤' : '新名稱'}</label>
                  {modal.mode === 'merge' ? (
                    <select value={tagTarget} onChange={(e) => setTagTarget(e.target.value)}>
                      {tags
                        .filter((t) => t.tag !== modal.from)
                        .map((t) => (
                          <option key={t.tag} value={t.tag}>
                            {t.tag}
                          </option>
                        ))}
                    </select>
                  ) : (
                    <input value={tagTarget} onChange={(e) => setTagTarget(e.target.value)} />
                  )}
                </div>
                <div className="actions">
                  <button className="btn" onClick={() => setModal(null)}>
                    取消
                  </button>
                  <button
                    className="btn primary"
                    onClick={async () => {
                      if (!tagTarget.trim()) return;
                      const plan = await adapter.previewTagOperation(
                        modal.mode,
                        modal.from,
                        tagTarget.trim()
                      );
                      setModal({ type: 'tag-confirm', plan });
                    }}
                  >
                    預覽影響
                  </button>
                </div>
              </>
            )}

            {modal.type === 'tag-confirm' && (
              <>
                <div className="modal-head">
                  <h2>確認全域 Tag 操作</h2>
                  <button className="modal-close" onClick={() => setModal(null)}>
                    ×
                  </button>
                </div>
                <div className="notice">
                  <b>!</b>
                  <span>
                    將影響 <strong>{modal.plan.impactCount}</strong> 條 Ideas（{modal.plan.from} →{' '}
                    {modal.plan.to}），自動去重，0 LLM。
                  </span>
                </div>
                <div className="actions">
                  <button className="btn" onClick={() => setModal(null)}>
                    取消
                  </button>
                  <button
                    className="btn primary"
                    onClick={async () => {
                      await adapter.applyTagOperation(modal.plan);
                      setModal(null);
                      await loadAll(adapter);
                      showToast('全域 Tag 已更新 · 0 LLM');
                    }}
                  >
                    確認套用
                  </button>
                </div>
              </>
            )}

            {modal.type === 'feedback' && (
              <>
                <div className="modal-head">
                  <h2>回報 AI 錯誤</h2>
                  <button className="modal-close" onClick={() => setModal(null)}>
                    ×
                  </button>
                </div>
                <p className="micro">
                  只有按「提交回報」先會寫入 Feedback Log；一般人工編輯唔會自動計入錯誤。
                </p>
                <div className="chips" style={{ flexWrap: 'wrap' }}>
                  {[
                    ['title', '標題'],
                    ['refined_text', '整理正文'],
                    ['core_meaning', '核心意思'],
                    ['classification_or_review', '分類／Review'],
                    ['tags', '標籤'],
                  ].map(([val, label]) => {
                    const active = fbFields.includes(val);
                    return (
                      <button
                        key={val}
                        className={`chip ${active ? 'active' : ''}`}
                        onClick={() =>
                          setFbFields((prev) =>
                            active ? prev.filter((x) => x !== val) : [...prev, val]
                          )
                        }
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                <div className="field">
                  <label>補充說明（可選）</label>
                  <textarea
                    rows={3}
                    value={fbReason}
                    onChange={(e) => setFbReason(e.target.value)}
                  />
                </div>
                <div className="actions">
                  <button className="btn" onClick={() => setModal(null)}>
                    取消
                  </button>
                  <button
                    className="btn primary"
                    onClick={async () => {
                      if (!fbFields.length) {
                        showToast('請至少揀選一個錯誤部分');
                        return;
                      }
                      await adapter.submitFeedback({
                        idea_id: modal.idea.id,
                        affected_fields: fbFields,
                        user_reason: fbReason,
                      });
                      setModal(null);
                      showToast('多謝，AI 錯誤已記錄');
                    }}
                  >
                    提交回報
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </main>
  );
}
