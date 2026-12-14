import React, { useMemo, useState } from 'react';
import { CheckCircle2, Plus, RefreshCw, Save, Trash2, AlertTriangle } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore.ts';
import { t } from '../../shared/locales.ts';
import type { ParsedManifest } from '../../shared/types.ts';
import { parseImsManifest, serializeUpdatedManifest } from '../../core/manifest/manifestParser.ts';
import { fetchJson } from '../../shared/apiClient.ts';

function cloneManifest(m: ParsedManifest): ParsedManifest {
  return JSON.parse(JSON.stringify(m));
}

export const ManifestEditor: React.FC = () => {
  const {
    language,
    activeProject,
    manifestDraft,
    setManifestDraftState,
    clearManifestDraft,
    saveManifestDraft,
    setActiveProjectPayload,
    reloadPlayer,
    setNotice,
  } = useStudioStore();
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const workspaceHtmlFiles = useMemo(() => {
    return (activeProject?.files ?? [])
      .filter((f) => !f.isDirectory && /\.(html?|xhtml)$/i.test(f.relPath))
      .map((f) => f.relPath);
  }, [activeProject?.files]);

  const projId = activeProject?.project.id ?? '';
  const activeDraft = manifestDraft?.projectId === projId ? manifestDraft : null;
  const mode = activeDraft?.mode ?? 'form';
  const draft = activeDraft ? activeDraft.manifest : activeProject?.manifest ?? null;
  const xmlDraft = activeDraft ? activeDraft.xmlDraft : activeProject?.rawManifestXml || '';
  const isDirty = Boolean(activeDraft?.dirty);

  const xmlLooksBalanced = useMemo(() => {
    const trimmed = xmlDraft.trim();
    if (!trimmed) return false;
    return trimmed.startsWith('<') && trimmed.includes('<manifest') && trimmed.includes('</manifest>');
  }, [xmlDraft]);

  if (!activeProject) return null;
  const proj = activeProject.project;

  const setMode = (nextMode: 'form' | 'xml') => {
    if (nextMode === mode) return;
    if (nextMode === 'xml') {
      const nextXml = draft ? serializeUpdatedManifest(draft) : xmlDraft;
      setManifestDraftState({ projectId: proj.id, mode: 'xml', xmlDraft: nextXml });
      return;
    }
    try {
      const parsed = parseImsManifest(xmlDraft);
      setManifestDraftState({ projectId: proj.id, mode: 'form', manifest: parsed });
    } catch (e) {
      setNotice({
        type: 'error',
        text: `Mã XML chưa hợp lệ để chuyển sang Biểu mẫu: ${(e as Error).message}`,
      });
    }
  };
  const setDraft = (nextManifest: ParsedManifest | null) =>
    setManifestDraftState({ projectId: proj.id, manifest: nextManifest, dirty: true });
  const setXmlDraft = (nextXml: string) =>
    setManifestDraftState({ projectId: proj.id, xmlDraft: nextXml, dirty: true });

  const handleSave = async () => {
    setSaving(true);
    try {
      await saveManifestDraft();
    } finally {
      setSaving(false);
    }
  };

  const handleSyncFiles = async () => {
    setSyncing(true);
    try {
      const data = await fetchJson<{ payload: NonNullable<typeof activeProject> }>(
        `/api/projects/${proj.id}/manifest/sync-files`,
        { method: 'POST' },
        'Không thể đồng bộ tệp vào Manifest'
      );
      setActiveProjectPayload(data.payload);
      clearManifestDraft();
      reloadPlayer();
      setNotice({
        type: 'success',
        text: 'Đã đồng bộ danh sách tệp thực tế trên ổ đĩa vào thẻ <resources> của Manifest.',
      });
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    } finally {
      setSyncing(false);
    }
  };

  const handleAddSco = (orgIdx: number) => {
    if (!draft) return;
    const next = cloneManifest(draft);
    const stamp = Date.now().toString(36).slice(-4).toUpperCase();
    const resId = `RES_${stamp}`;
    const itemId = `ITEM_${stamp}`;
    const defaultHref = workspaceHtmlFiles[0] || 'index.html';

    next.resources.push({
      identifier: resId,
      type: 'webcontent',
      scormType: 'sco',
      href: defaultHref,
      files: [defaultHref],
      dependencies: [],
    });
    next.organizations[orgIdx].items.push({
      identifier: itemId,
      title: `Bài học mới (${stamp})`,
      identifierref: resId,
      isvisible: true,
      children: [],
    });
    setDraft(next);
  };

  const handleDeleteSco = (orgIdx: number, itemIdx: number) => {
    if (!draft) return;
    const next = cloneManifest(draft);
    next.organizations[orgIdx].items.splice(itemIdx, 1);
    setDraft(next);
  };

  const handleAddResource = () => {
    if (!draft) return;
    const next = cloneManifest(draft);
    const stamp = Date.now().toString(36).slice(-4).toUpperCase();
    const defaultHref = workspaceHtmlFiles[0] || 'index.html';
    next.resources.push({
      identifier: `RES_${stamp}`,
      type: 'webcontent',
      scormType: 'asset',
      href: defaultHref,
      files: [defaultHref],
      dependencies: [],
    });
    setDraft(next);
  };

  const handleDeleteResource = (resIdx: number) => {
    if (!draft) return;
    const next = cloneManifest(draft);
    const removed = next.resources[resIdx];
    next.resources.splice(resIdx, 1);
    if (removed) {
      const clearRef = (items: ParsedManifest['organizations'][0]['items']) => {
        for (const it of items) {
          if (it.identifierref === removed.identifier) it.identifierref = '';
          if (it.children.length > 0) clearRef(it.children);
        }
      };
      for (const org of next.organizations) clearRef(org.items);
    }
    setDraft(next);
  };

  return (
    <div className="flex flex-col h-full bg-[var(--skypec-canvas)]">
      <div className="px-4 py-2.5 border-b border-[var(--skypec-border)] bg-[var(--skypec-surface)] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 p-0.5 rounded bg-[var(--skypec-canvas)] border border-[var(--skypec-border)]">
            <button
              type="button"
              onClick={() => setMode('form')}
              className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                mode === 'form' ? 'bg-[#006C99] text-white' : 'text-[var(--skypec-ink)]'
              }`}
            >
              {t(language, 'formMode')}
            </button>
            <button
              type="button"
              onClick={() => setMode('xml')}
              className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                mode === 'xml' ? 'bg-[#006C99] text-white' : 'text-[var(--skypec-ink)]'
              }`}
            >
              {t(language, 'xmlMode')}
            </button>
          </div>
          <span className="text-xs text-[var(--skypec-ink-muted)]">
            Tệp: <code className="font-mono">{proj.manifestPath}</code>
          </span>
          {xmlLooksBalanced ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#DCFCE7] text-[#166534] text-[11px] font-medium">
              <CheckCircle2 className="w-3 h-3" /> Cấu trúc XML hợp lệ
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#FEF3C7] text-[#92400E] text-[11px] font-medium">
              <AlertTriangle className="w-3 h-3" /> Kiểm tra thẻ XML
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={syncing || saving}
            onClick={handleSyncFiles}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] hover:bg-black/5 text-xs font-medium cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Đang đồng bộ...' : 'Đồng bộ tệp thực tế vào Manifest'}</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded text-xs font-semibold cursor-pointer disabled:opacity-50 ${
              isDirty
                ? 'bg-[#EECD2B] hover:bg-[#DFBE1D] text-[#173549]'
                : 'bg-[#006C99] hover:bg-[#00587D] text-white'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Đang lưu...' : isDirty ? 'Lưu Manifest *' : 'Lưu Manifest'}</span>
          </button>
        </div>
      </div>

      {mode === 'xml' ? (
        <textarea
          aria-label="Mã XML imsmanifest.xml"
          value={xmlDraft}
          onChange={(e) => setXmlDraft(e.target.value)}
          className="flex-1 w-full p-4 font-mono text-xs bg-[var(--skypec-canvas)] text-[var(--skypec-ink)] focus:outline-none resize-none"
        />
      ) : !draft ? (
        <div className="p-6 text-sm text-[var(--skypec-ink-muted)]">
          Không parse được cấu trúc manifest ở chế độ biểu mẫu. Hãy chuyển sang tab Mã XML để kiểm tra và sửa lỗi XML.
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-6 space-y-6 text-sm">
          <datalist id="manifest-html-files">
            {workspaceHtmlFiles.map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>

          <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1">Manifest Identifier</label>
              <input
                value={draft.identifier}
                onChange={(e) => setDraft({ ...draft, identifier: e.target.value })}
                className="w-full px-3 py-1.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)] font-mono text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Default Organization</label>
              <select
                value={draft.defaultOrganization}
                onChange={(e) => setDraft({ ...draft, defaultOrganization: e.target.value })}
                className="w-full px-3 py-1.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)] text-xs"
              >
                {draft.organizations.map((o) => (
                  <option key={o.identifier} value={o.identifier}>
                    {o.identifier} — {o.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Schema</label>
              <input
                value={draft.metadata.schema}
                onChange={(e) => setDraft({ ...draft, metadata: { ...draft.metadata, schema: e.target.value } })}
                className="w-full px-3 py-1.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)] text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Schema Version</label>
              <input
                value={draft.metadata.schemaversion}
                onChange={(e) =>
                  setDraft({ ...draft, metadata: { ...draft.metadata, schemaversion: e.target.value } })
                }
                className="w-full px-3 py-1.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)] text-xs"
              />
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="font-display font-semibold text-sm">Organizations &amp; SCO Items</h3>
            {draft.organizations.map((org, oi) => (
              <div key={`${org.identifier}-${oi}`} className="p-4 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)] space-y-3">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 flex-1">
                    <div>
                      <label className="block text-xs font-medium mb-1">Tên khóa học (Organization Title)</label>
                      <input
                        value={org.title}
                        onChange={(e) => {
                          const next = cloneManifest(draft);
                          next.organizations[oi].title = e.target.value;
                          setDraft(next);
                        }}
                        className="w-full px-3 py-1.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium mb-1">Organization ID</label>
                      <input
                        value={org.identifier}
                        onChange={(e) => {
                          const next = cloneManifest(draft);
                          next.organizations[oi].identifier = e.target.value;
                          setDraft(next);
                        }}
                        className="w-full px-3 py-1.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] font-mono text-xs"
                      />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAddSco(oi)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-[#E6F2F7] text-[#006C99] border border-[#006C99]/30 text-xs font-semibold hover:bg-[#D4E9F3] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Thêm SCO</span>
                  </button>
                </div>

                <div className="space-y-2">
                  {org.items.map((item, ii) => (
                    <div
                      key={`${item.identifier}-${ii}`}
                      className="p-3 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] grid grid-cols-1 md:grid-cols-12 gap-2 text-xs items-end"
                    >
                      <div className="md:col-span-5">
                        <label className="block text-[11px] text-[var(--skypec-ink-muted)] mb-0.5">Tiêu đề SCO</label>
                        <input
                          value={item.title}
                          onChange={(e) => {
                            const next = cloneManifest(draft);
                            next.organizations[oi].items[ii].title = e.target.value;
                            setDraft(next);
                          }}
                          className="w-full px-2 py-1 rounded border border-[var(--skypec-border)]"
                        />
                      </div>
                      <div className="md:col-span-4">
                        <label className="block text-[11px] text-[var(--skypec-ink-muted)] mb-0.5">Resource Ref</label>
                        <select
                          value={item.identifierref ?? ''}
                          onChange={(e) => {
                            const next = cloneManifest(draft);
                            next.organizations[oi].items[ii].identifierref = e.target.value;
                            setDraft(next);
                          }}
                          className="w-full px-2 py-1 rounded border border-[var(--skypec-border)] font-mono"
                        >
                          <option value="">-- Không --</option>
                          {draft.resources.map((r) => (
                            <option key={r.identifier} value={r.identifier}>
                              {r.identifier} {r.href ? `(${r.href})` : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-[11px] text-[var(--skypec-ink-muted)] mb-0.5">Mastery Score</label>
                        <input
                          type="number"
                          value={item.masteryScore ?? ''}
                          onChange={(e) => {
                            const next = cloneManifest(draft);
                            next.organizations[oi].items[ii].masteryScore = e.target.value
                              ? Number(e.target.value)
                              : undefined;
                            setDraft(next);
                          }}
                          className="w-full px-2 py-1 rounded border border-[var(--skypec-border)] tabular-nums"
                        />
                      </div>
                      <div className="md:col-span-1 flex justify-end">
                        <button
                          type="button"
                          title="Xóa mục SCO này"
                          disabled={org.items.length <= 1}
                          onClick={() => handleDeleteSco(oi, ii)}
                          className="p-1.5 rounded border border-[#B91C1C]/40 text-[#B91C1C] hover:bg-[#FEE2E2] cursor-pointer disabled:opacity-40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold text-sm">Resources ({draft.resources.length})</h3>
              <button
                type="button"
                onClick={handleAddResource}
                className="inline-flex items-center gap-1 px-3 py-1 rounded border border-[var(--skypec-border)] text-xs font-medium hover:bg-[var(--skypec-surface)] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Thêm Resource</span>
              </button>
            </div>
            <div className="overflow-x-auto border border-[var(--skypec-border)] rounded">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[var(--skypec-surface)]">
                  <tr>
                    <th className="p-2 border-b border-[var(--skypec-border)]">ID</th>
                    <th className="p-2 border-b border-[var(--skypec-border)]">Loại SCORM</th>
                    <th className="p-2 border-b border-[var(--skypec-border)]">Launch URL (href)</th>
                    <th className="p-2 border-b border-[var(--skypec-border)]">Tệp khai báo</th>
                    <th className="p-2 border-b border-[var(--skypec-border)] text-right">Xóa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--skypec-border)]">
                  {draft.resources.map((res, ri) => (
                    <tr key={`${res.identifier}-${ri}`}>
                      <td className="p-2 font-mono">{res.identifier}</td>
                      <td className="p-2">
                        <select
                          value={res.scormType}
                          onChange={(e) => {
                            const next = cloneManifest(draft);
                            next.resources[ri].scormType = e.target.value as 'sco' | 'asset';
                            setDraft(next);
                          }}
                          className="px-2 py-1 rounded border border-[var(--skypec-border)]"
                        >
                          <option value="sco">sco</option>
                          <option value="asset">asset</option>
                        </select>
                      </td>
                      <td className="p-2">
                        <input
                          list="manifest-html-files"
                          value={res.href ?? ''}
                          onChange={(e) => {
                            const next = cloneManifest(draft);
                            next.resources[ri].href = e.target.value;
                            setDraft(next);
                          }}
                          className="w-full px-2 py-1 rounded border border-[var(--skypec-border)] font-mono"
                        />
                      </td>
                      <td className="p-2 tabular-nums">
                        <details>
                          <summary className="cursor-pointer font-medium">{res.files.length} tệp</summary>
                          <ul className="mt-1 space-y-0.5 font-mono text-[11px] text-[var(--skypec-ink-muted)] max-h-28 overflow-y-auto">
                            {res.files.map((f) => (
                              <li key={f}>{f}</li>
                            ))}
                          </ul>
                        </details>
                      </td>
                      <td className="p-2 text-right">
                        <button
                          type="button"
                          title="Xóa Resource"
                          disabled={draft.resources.length <= 1}
                          onClick={() => handleDeleteResource(ri)}
                          className="p-1 rounded border border-[#B91C1C]/40 text-[#B91C1C] hover:bg-[#FEE2E2] cursor-pointer disabled:opacity-40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
