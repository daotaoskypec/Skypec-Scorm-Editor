import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { useStudioStore } from '../../store/useStudioStore.ts';
import { t } from '../../shared/locales.ts';
import { ParsedManifest } from '../../shared/types.ts';

export const ManifestEditor: React.FC = () => {
  const { language, activeProject, setActiveProjectPayload, setNotice } = useStudioStore();
  const [mode, setMode] = useState<'form' | 'xml'>('form');
  const [draft, setDraft] = useState<ParsedManifest | null>(null);
  const [xmlDraft, setXmlDraft] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (activeProject) {
      setDraft(activeProject.manifest ? JSON.parse(JSON.stringify(activeProject.manifest)) : null);
      setXmlDraft(activeProject.rawManifestXml || '');
    }
  }, [activeProject?.project.id, activeProject?.rawManifestXml]);

  if (!activeProject) return null;
  const proj = activeProject.project;

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/projects/${proj.id}/manifest`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mode === 'xml' ? { rawXml: xmlDraft } : { manifest: draft }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Lỗi lưu imsmanifest.xml');
      setActiveProjectPayload(data);
      setNotice({ type: 'success', text: 'Đã cập nhật imsmanifest.xml và đồng bộ cây SCO.' });
    } catch (e) {
      setNotice({ type: 'error', text: (e as Error).message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-[var(--skypec-canvas)]">
      <div className="px-4 py-2.5 border-b border-[var(--skypec-border)] bg-[var(--skypec-surface)] flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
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
            Đường dẫn: <code className="font-mono">{proj.manifestPath}</code>
          </span>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#006C99] hover:bg-[#00587D] text-white text-xs font-semibold cursor-pointer"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{saving ? 'Đang lưu...' : 'Lưu Manifest'}</span>
        </button>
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
              <div key={org.identifier} className="p-4 rounded border border-[var(--skypec-border)] bg-[var(--skypec-surface)] space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Tên khóa học (Organization Title)</label>
                    <input
                      value={org.title}
                      onChange={(e) => {
                        const next = { ...draft };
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
                        const next = { ...draft };
                        next.organizations[oi].identifier = e.target.value;
                        setDraft(next);
                      }}
                      className="w-full px-3 py-1.5 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  {org.items.map((item, ii) => (
                    <div
                      key={item.identifier}
                      className="p-3 rounded border border-[var(--skypec-border)] bg-[var(--skypec-canvas)] grid grid-cols-1 md:grid-cols-4 gap-2 text-xs"
                    >
                      <div className="md:col-span-2">
                        <label className="block text-[11px] text-[var(--skypec-ink-muted)] mb-0.5">Tiêu đề SCO</label>
                        <input
                          value={item.title}
                          onChange={(e) => {
                            const next = { ...draft };
                            next.organizations[oi].items[ii].title = e.target.value;
                            setDraft(next);
                          }}
                          className="w-full px-2 py-1 rounded border border-[var(--skypec-border)]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[var(--skypec-ink-muted)] mb-0.5">Resource Ref</label>
                        <select
                          value={item.identifierref ?? ''}
                          onChange={(e) => {
                            const next = { ...draft };
                            next.organizations[oi].items[ii].identifierref = e.target.value;
                            setDraft(next);
                          }}
                          className="w-full px-2 py-1 rounded border border-[var(--skypec-border)] font-mono"
                        >
                          <option value="">-- Không --</option>
                          {draft.resources.map((r) => (
                            <option key={r.identifier} value={r.identifier}>
                              {r.identifier}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-[var(--skypec-ink-muted)] mb-0.5">Mastery Score</label>
                        <input
                          type="number"
                          value={item.masteryScore ?? ''}
                          onChange={(e) => {
                            const next = { ...draft };
                            next.organizations[oi].items[ii].masteryScore = e.target.value
                              ? Number(e.target.value)
                              : undefined;
                            setDraft(next);
                          }}
                          className="w-full px-2 py-1 rounded border border-[var(--skypec-border)] tabular-nums"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </section>

          <section className="space-y-2">
            <h3 className="font-display font-semibold text-sm">Resources ({draft.resources.length})</h3>
            <div className="overflow-x-auto border border-[var(--skypec-border)] rounded">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[var(--skypec-surface)]">
                  <tr>
                    <th className="p-2 border-b border-[var(--skypec-border)]">ID</th>
                    <th className="p-2 border-b border-[var(--skypec-border)]">Loại SCORM</th>
                    <th className="p-2 border-b border-[var(--skypec-border)]">Launch URL (href)</th>
                    <th className="p-2 border-b border-[var(--skypec-border)]">Số tệp khai báo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--skypec-border)]">
                  {draft.resources.map((res, ri) => (
                    <tr key={res.identifier}>
                      <td className="p-2 font-mono">{res.identifier}</td>
                      <td className="p-2">
                        <select
                          value={res.scormType}
                          onChange={(e) => {
                            const next = { ...draft };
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
                          value={res.href ?? ''}
                          onChange={(e) => {
                            const next = { ...draft };
                            next.resources[ri].href = e.target.value;
                            setDraft(next);
                          }}
                          className="w-full px-2 py-1 rounded border border-[var(--skypec-border)] font-mono"
                        />
                      </td>
                      <td className="p-2 tabular-nums">{res.files.length}</td>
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
