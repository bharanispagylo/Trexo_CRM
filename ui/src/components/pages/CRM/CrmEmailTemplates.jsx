import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import { getModalBackdropProps } from './crmModalUtils';
import CrmEmailFormatToggle from './CrmEmailFormatToggle';
import {
  isHtmlContent,
  isRichHtmlTemplate,
  plainTextToHtml,
  stripHtmlToText,
  applyTemplatePreviewTags,
  SAMPLE_HTML_TEMPLATE
} from './crmEmailUtils';
import './CrmModule.css';

const EMPTY_TEMPLATE = {
  name: '',
  category: 'Campaign',
  subject: 'Quick update for {{name}} at {{company}}',
  textBody:
    'Hi {{name}},\n\nHope you are doing well.\n\nOnly the recipient name and company change automatically when sent—keeping your message consistent across leads and contacts.\n\nBest regards,\nSpagylo Team',
  htmlBody:
    '<p>Hi <strong>{{name}}</strong>,</p><p>Hope you are doing well.</p><p>Only your name and {{company}} details change automatically when sent—keeping your campaign content consistent across leads and contacts.</p><p>Best regards,<br/>Spagylo Team</p>'
};

const renderPreview = (str, ctx) => applyTemplatePreviewTags(str, ctx);

const TEMPLATE_SECTIONS = [
  { id: 'All', label: 'All Templates' },
  { id: 'Campaign', label: 'Campaign Templates' },
  { id: 'Outreach', label: 'Outreach & Follow-Up' },
  { id: 'Newsletter', label: 'Newsletter' }
];

export default function CrmEmailTemplates({ isActive = true }) {
  const [templates, setTemplates] = useState([]);
  const [activeCategoryTab, setActiveCategoryTab] = useState('All');
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState(null);
  const [form, setForm] = useState(EMPTY_TEMPLATE);
  const [editorMode, setEditorMode] = useState('text');
  const [saving, setSaving] = useState(false);
  const [sampleName, setSampleName] = useState('Rahul Verma');
  const [sampleCompany, setSampleCompany] = useState('Acme Solutions');

  const [testModalTemplate, setTestModalTemplate] = useState(null);
  const [testEmail, setTestEmail] = useState('');
  const [sendingTest, setSendingTest] = useState(false);

  const { confirm, toast } = useAlert();

  const fetchTemplates = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.get('/crm/templates');
      setTemplates(Array.isArray(res) ? res : []);
    } catch (err) {
      if (!silent) toast(err.message || 'Failed to load templates', 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchTemplates(false);
  }, [fetchTemplates]);

  useAutoRefresh(() => fetchTemplates(true), isActive, ['/crm']);

  const filteredTemplates = useMemo(() => {
    if (activeCategoryTab === 'All') return templates;
    if (activeCategoryTab === 'Outreach') {
      return templates.filter((t) => ['Outreach', 'Sales Follow-Up', 'General'].includes(t.category || 'General'));
    }
    return templates.filter((t) => (t.category || 'General') === activeCategoryTab);
  }, [templates, activeCategoryTab]);

  const campaignCount = templates.filter((t) => (t.category || '') === 'Campaign').length;

  const openCreateWithCategory = (defaultCat = 'Campaign', mode = 'text') => {
    setEditingTemplate(null);
    setForm({ ...EMPTY_TEMPLATE, category: defaultCat });
    setEditorMode(mode);
    setShowModal(true);
  };

  const handleEditorModeChange = (nextMode) => {
    if (nextMode === editorMode) return;
    if (nextMode === 'html') {
      setForm((f) => ({
        ...f,
        htmlBody: f.htmlBody?.trim() ? f.htmlBody : plainTextToHtml(f.textBody)
      }));
    } else {
      setForm((f) => ({
        ...f,
        textBody: f.textBody?.trim() && !isHtmlContent(f.textBody)
          ? f.textBody
          : stripHtmlToText(f.htmlBody || f.textBody)
      }));
    }
    setEditorMode(nextMode);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.name.trim() || !form.subject.trim()) return;
    setSaving(true);
    try {
      const usingHtml = editorMode === 'html' || isHtmlContent(form.textBody);
      const resolvedHtml = editorMode === 'html'
        ? (form.htmlBody || '')
        : plainTextToHtml(form.textBody);
      const resolvedText = usingHtml
        ? stripHtmlToText(resolvedHtml)
        : (form.textBody || '');
      const payload = {
        ...form,
        textBody: resolvedText,
        htmlBody: resolvedHtml
      };
      if (editingTemplate) {
        const updated = await api.put(`/crm/templates/${editingTemplate.id}`, payload);
        setTemplates((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
        toast('Email template updated', 'success');
      } else {
        const created = await api.post('/crm/templates', payload);
        setTemplates((prev) => [created, ...prev]);
        toast('Email template created', 'success');
      }
      setShowModal(false);
    } catch (err) {
      toast(err.message || 'Failed to save template', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (tpl) => {
    const ok = await confirm(`Delete template "${tpl.name}"?`);
    if (!ok) return;
    try {
      await api.delete(`/crm/templates/${tpl.id}`);
      setTemplates((prev) => prev.filter((t) => t.id !== tpl.id));
      toast('Template deleted', 'info');
    } catch (err) {
      toast(err.message || 'Failed to delete template', 'error');
    }
  };

  const handleSendTest = async (e) => {
    e.preventDefault();
    if (!testModalTemplate || !testEmail.trim()) return;
    setSendingTest(true);
    try {
      await api.post(`/crm/templates/${testModalTemplate.id}/test`, {
        to: testEmail.trim(),
        sampleName,
        sampleCompany
      });
      toast(`Test email sent to ${testEmail.trim()}!`, 'success');
      setTestModalTemplate(null);
      setTestEmail('');
    } catch (err) {
      toast(err.message || 'Failed to send test email', 'error');
    } finally {
      setSendingTest(false);
    }
  };

  return (
    <div className="crm-module-page page-container">
      <div className="crm-page-toolbar">
        <div>
          <h2 className="crm-page-heading">Email Templates</h2>
        </div>
        <div className="crm-toolbar-right">
          <button
            type="button"
            className="crm-btn-secondary"
            onClick={() => openCreateWithCategory('Campaign')}
          >
            + New Campaign Template
          </button>
          <button
            type="button"
            className="crm-btn-primary"
            onClick={() => openCreateWithCategory(activeCategoryTab === 'Newsletter' ? 'Newsletter' : 'Outreach')}
          >
            + New Email Template
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
        {TEMPLATE_SECTIONS.map((tab) => {
          const active = activeCategoryTab === tab.id;
          const badge = tab.id === 'Campaign' ? ` (${campaignCount})` : tab.id === 'All' ? ` (${templates.length})` : '';
          return (
            <button
              key={tab.id}
              type="button"
              className={active ? 'crm-btn-primary' : 'crm-btn-secondary'}
              style={{ fontSize: '12.5px', padding: '0.4rem 0.85rem' }}
              onClick={() => setActiveCategoryTab(tab.id)}
            >
              {tab.label}{badge}
            </button>
          );
        })}
      </div>

      <div className="crm-card">
        <div className="crm-table-scroll">
          <table className="crm-table">
            <thead>
              <tr>
                <th>Template Name</th>
                <th>Section / Category</th>
                <th>Subject Pattern</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="4" style={{ textAlign: 'center', padding: '2.5rem', color: '#94a3b8' }}>
                    Loading templates...
                  </td>
                </tr>
              ) : filteredTemplates.length === 0 ? (
                <tr>
                  <td colSpan="4" style={{ textAlign: 'center', padding: '2.5rem', color: '#94a3b8' }}>
                    No templates in this section yet.
                  </td>
                </tr>
              ) : (
                filteredTemplates.map((tpl) => {
                  const isHtmlTpl = isRichHtmlTemplate(tpl);
                  const previewLine = tpl.textBody?.trim()
                    ? tpl.textBody
                    : stripHtmlToText(tpl.htmlBody || '');
                  return (
                  <tr key={tpl.id}>
                    <td>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                        <strong style={{ color: '#0f172a' }}>{tpl.name}</strong>
                        {isHtmlTpl && (
                          <span className="crm-pill-badge green" style={{ fontSize: '10px', padding: '0.1rem 0.4rem' }}>
                            HTML
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '11.5px', color: '#64748b', maxWidth: '340px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {previewLine || 'HTML template'}
                      </div>
                    </td>
                    <td>
                      <span className={`crm-pill-badge ${(tpl.category || '') === 'Campaign' ? 'purple' : ''}`}>
                        {tpl.category || 'General'}
                      </span>
                    </td>
                    <td>{tpl.subject}</td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: '0.4rem' }}>
                        <button
                          type="button"
                          className="crm-btn-secondary"
                          style={{ padding: '0.26rem 0.6rem', fontSize: '11.5px' }}
                          onClick={() => {
                            setTestModalTemplate(tpl);
                            setTestEmail('');
                          }}
                        >
                          Send Test
                        </button>
                        <button
                          type="button"
                          className="crm-btn-icon-ghost"
                          title="Edit Template"
                          onClick={() => {
                            setEditingTemplate(tpl);
                            setForm({
                              name: tpl.name || '',
                              category: tpl.category || 'General',
                              subject: tpl.subject || '',
                              textBody: tpl.textBody || '',
                              htmlBody: tpl.htmlBody || ''
                            });
                            setEditorMode(isRichHtmlTemplate(tpl) ? 'html' : 'text');
                            setShowModal(true);
                          }}
                        >
                          ✎
                        </button>
                        <button
                          type="button"
                          className="crm-btn-danger-ghost"
                          title="Delete Template"
                          onClick={() => handleDelete(tpl)}
                        >
                          ✕
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <div {...getModalBackdropProps(() => setShowModal(false))}>
          <div className="crm-modal-card" style={{ maxWidth: '780px' }} onClick={(e) => e.stopPropagation()}>
            <div className="crm-modal-header">
              <h3 className="crm-modal-title">{editingTemplate ? 'Edit Email Template' : 'Create Email Template'}</h3>
              <button type="button" className="crm-btn-icon-ghost" onClick={() => setShowModal(false)}>✕</button>
            </div>
            <form onSubmit={handleSave}>
              <div className="crm-form-grid">
                <div className="crm-form-field">
                  <label className="crm-field-label">Template Name *</label>
                  <input
                    className="crm-input"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Section / Category</label>
                  <select
                    className="crm-select"
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                  >
                    <option value="Campaign">Campaign</option>
                    <option value="Outreach">Outreach</option>
                    <option value="Sales Follow-Up">Sales Follow-Up</option>
                    <option value="Newsletter">Newsletter</option>
                    <option value="General">General</option>
                  </select>
                </div>
                <div className="crm-form-field full">
                  <label className="crm-field-label">Subject Line *</label>
                  <input
                    className="crm-input"
                    required
                    value={form.subject}
                    onChange={(e) => setForm({ ...form, subject: e.target.value })}
                  />
                </div>
                <div className="crm-form-field full">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.35rem' }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                      <label className="crm-field-label" style={{ margin: 0 }}>
                        {editorMode === 'html' ? 'Message Body (HTML / Merge Tags)' : 'Message Body (Plain Text / Merge Tags)'}
                      </label>
                      <CrmEmailFormatToggle value={editorMode} onChange={handleEditorModeChange} />
                    </div>
                    <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                      {editorMode === 'html' && (
                        <button
                          type="button"
                          className="crm-pill-badge slate"
                          style={{ border: 'none', cursor: 'pointer' }}
                          onClick={() => setForm((f) => ({ ...f, htmlBody: SAMPLE_HTML_TEMPLATE }))}
                        >
                          Load Sample HTML
                        </button>
                      )}
                      {['{{name}}', '{{company}}', '{{designation}}'].map((tok) => (
                        <button
                          key={tok}
                          type="button"
                          className="crm-pill-badge"
                          style={{ border: 'none', cursor: 'pointer' }}
                          onClick={() =>
                            setForm((f) =>
                              editorMode === 'html'
                                ? { ...f, htmlBody: `${f.htmlBody || ''} ${tok}` }
                                : { ...f, textBody: `${f.textBody || ''} ${tok}` }
                            )
                          }
                        >
                          + {tok}
                        </button>
                      ))}
                    </div>
                  </div>
                  {editorMode === 'html' ? (
                    <textarea
                      className="crm-textarea"
                      style={{ minHeight: '180px', fontFamily: 'monospace', fontSize: '12px' }}
                      placeholder="Paste or write full HTML (supports <!DOCTYPE html>, <style>, <table>, and {{name}} / {{company}} merge tags)..."
                      value={form.htmlBody}
                      onChange={(e) => {
                        const val = e.target.value;
                        setForm((f) => ({
                          ...f,
                          htmlBody: val,
                          textBody: stripHtmlToText(val)
                        }));
                      }}
                    />
                  ) : (
                    <textarea
                      className="crm-textarea"
                      style={{ minHeight: '140px' }}
                      value={form.textBody}
                      onChange={(e) => {
                        const val = e.target.value;
                        setForm((f) => ({
                          ...f,
                          textBody: val,
                          htmlBody: plainTextToHtml(val)
                        }));
                      }}
                    />
                  )}
                </div>
              </div>

              <div style={{ marginTop: '0.9rem', padding: '0.85rem', borderRadius: '8px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
                  <strong style={{ fontSize: '12px', color: '#0f172a' }}>Live Personalisation Preview</strong>
                  <div style={{ display: 'flex', gap: '0.45rem' }}>
                    <input
                      className="crm-input"
                      style={{ width: '140px', padding: '0.25rem 0.5rem', fontSize: '12px' }}
                      value={sampleName}
                      onChange={(e) => setSampleName(e.target.value)}
                      placeholder="Sample Name"
                    />
                    <input
                      className="crm-input"
                      style={{ width: '140px', padding: '0.25rem 0.5rem', fontSize: '12px' }}
                      value={sampleCompany}
                      onChange={(e) => setSampleCompany(e.target.value)}
                      placeholder="Sample Company"
                    />
                  </div>
                </div>
                <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#1d4ed8', marginBottom: '0.45rem' }}>
                  Subject: {renderPreview(form.subject, { name: sampleName, company: sampleCompany, designation: 'Director' })}
                </div>
                {editorMode === 'html' || isHtmlContent(form.textBody) ? (
                  <iframe
                    title="Email HTML Preview"
                    sandbox=""
                    srcDoc={renderPreview(editorMode === 'html' ? form.htmlBody : form.textBody, {
                      name: sampleName,
                      company: sampleCompany,
                      designation: 'Director'
                    })}
                    style={{
                      width: '100%',
                      height: '240px',
                      border: '1px solid #cbd5e1',
                      borderRadius: '6px',
                      background: '#ffffff'
                    }}
                  />
                ) : (
                  <div style={{ fontSize: '12.5px', color: '#334155', whiteSpace: 'pre-wrap' }}>
                    {renderPreview(form.textBody, { name: sampleName, company: sampleCompany, designation: 'Director' })}
                  </div>
                )}
              </div>

              <div className="crm-modal-actions">
                <button type="button" className="crm-btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
                <button type="submit" className="crm-btn-primary" disabled={saving}>
                  {saving ? 'Saving...' : 'Save Template'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {testModalTemplate && (
        <div {...getModalBackdropProps(() => setTestModalTemplate(null))}>
          <div className="crm-modal-card" style={{ maxWidth: '460px' }} onClick={(e) => e.stopPropagation()}>
            <div className="crm-modal-header">
              <h3 className="crm-modal-title">Send Test Email — {testModalTemplate.name}</h3>
              <button type="button" className="crm-btn-icon-ghost" onClick={() => setTestModalTemplate(null)}>✕</button>
            </div>
            <form onSubmit={handleSendTest}>
              <div className="crm-form-field full">
                <label className="crm-field-label">Recipient Email *</label>
                <input
                  type="email"
                  required
                  className="crm-input"
                  placeholder="Enter email address for preview test..."
                  value={testEmail}
                  onChange={(e) => setTestEmail(e.target.value)}
                />
              </div>
              <div className="crm-modal-actions">
                <button type="button" className="crm-btn-secondary" onClick={() => setTestModalTemplate(null)}>Cancel</button>
                <button type="submit" className="crm-btn-primary" disabled={sendingTest}>
                  {sendingTest ? 'Sending...' : 'Send Test'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
