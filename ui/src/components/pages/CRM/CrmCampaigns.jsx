import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import { getModalBackdropProps } from './crmModalUtils';
import './CrmModule.css';

const EMPTY_CAMPAIGN = {
  name: '',
  audienceType: 'segment',
  segmentId: '',
  listId: '',
  templateId: '',
  subject: '',
  textBody: ''
};

export default function CrmCampaigns({ isActive = true, onNavigate }) {
  const [campaigns, setCampaigns] = useState([]);
  const [segments, setSegments] = useState([]);
  const [lists, setLists] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [contactsCount, setContactsCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState(EMPTY_CAMPAIGN);
  const [saving, setSaving] = useState(false);
  const [sendingId, setSendingId] = useState('');

  const { confirm, toast } = useAlert();

  const fetchAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [campRes, segRes, listRes, tplRes, contactsRes] = await Promise.all([
        api.get('/crm/campaigns'),
        api.get('/crm/segments').catch(() => []),
        api.get('/crm/lists').catch(() => []),
        api.get('/crm/templates').catch(() => []),
        api.get('/crm/contacts').catch(() => [])
      ]);
      setCampaigns(Array.isArray(campRes) ? campRes : []);
      setSegments(Array.isArray(segRes) ? segRes : []);
      setLists(Array.isArray(listRes) ? listRes : []);
      setTemplates(Array.isArray(tplRes) ? tplRes : []);
      setContactsCount(Array.isArray(contactsRes) ? contactsRes.filter((c) => c.email && c.status !== 'Unsubscribed').length : 0);
    } catch (err) {
      if (!silent) toast(err.message || 'Failed to load campaigns', 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchAll(false);
  }, [fetchAll]);

  useAutoRefresh(() => fetchAll(true), isActive, ['/crm']);

  const handleTemplatePick = (templateId) => {
    const tpl = templates.find((t) => t.id === templateId);
    setForm((prev) => ({
      ...prev,
      templateId,
      subject: tpl ? tpl.subject : prev.subject,
      textBody: tpl ? (tpl.textBody || tpl.htmlBody || '') : prev.textBody
    }));
  };

  const saveAndMaybeSend = async (sendImmediately) => {
    if (!form.name.trim() || !form.subject.trim()) {
      toast('Campaign name and subject are required', 'warning');
      return;
    }
    if (form.audienceType === 'segment' && !form.segmentId) {
      toast('Please select a target Segment', 'warning');
      return;
    }
    if (form.audienceType === 'list' && !form.listId) {
      toast('Please select a target Email List', 'warning');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        ...form,
        htmlBody: form.textBody
          ? `<p>${form.textBody.replace(/\n\n/g, '</p><p>').replace(/\n/g, '<br/>')}</p>`
          : ''
      };
      const created = await api.post('/crm/campaigns', payload);
      if (sendImmediately) {
        setSendingId(created.id);
        const sendRes = await api.post(`/crm/campaigns/${created.id}/send`, {});
        toast(`Campaign launched! Sent ${sendRes.sentCount} email(s).`, 'success');
      } else {
        toast('Campaign saved as Draft', 'success');
      }
      setShowModal(false);
      await fetchAll(true);
    } catch (err) {
      toast(err.message || 'Campaign operation failed', 'error');
      await fetchAll(true);
    } finally {
      setSaving(false);
      setSendingId('');
    }
  };

  const handleSendExisting = async (camp) => {
    const ok = await confirm(`Send campaign "${camp.name}" now? Only each recipient's name/company tags will be personalised.`);
    if (!ok) return;
    setSendingId(camp.id);
    try {
      const res = await api.post(`/crm/campaigns/${camp.id}/send`, {});
      toast(`Sent ${res.sentCount} email(s) (${res.failedCount || 0} failed).`, res.failedCount ? 'warning' : 'success');
      await fetchAll(true);
    } catch (err) {
      toast(err.message || 'Failed to send campaign', 'error');
    } finally {
      setSendingId('');
    }
  };

  const handleDelete = async (camp) => {
    const ok = await confirm(`Delete campaign "${camp.name}"?`);
    if (!ok) return;
    try {
      await api.delete(`/crm/campaigns/${camp.id}`);
      setCampaigns((prev) => prev.filter((c) => c.id !== camp.id));
      toast('Campaign deleted', 'info');
    } catch (err) {
      toast(err.message || 'Failed to delete campaign', 'error');
    }
  };

  const describeAudience = (camp) => {
    const mode = camp.targetType || camp.audienceType;
    if (mode === 'segment') return `Segment: ${camp.segmentRef?.name || camp.segment?.name || 'Segment'}`;
    if (mode === 'list') return `List: ${camp.listRef?.name || camp.list?.name || 'Email List'}`;
    return 'All Subscribed Contacts';
  };

  return (
    <div className="crm-module-page page-container">
      <div className="crm-page-toolbar">
        <div>
          <h2 className="crm-page-heading">Email Campaigns</h2>
          <p className="crm-page-subheading">
            Send personalised campaigns across any Segment, Email List, or All Subscribed Contacts ({contactsCount} active).
          </p>
        </div>
        <div className="crm-toolbar-right">
          <button type="button" className="crm-btn-secondary" onClick={() => onNavigate('crm-campaign-reports')}>
            Campaign Reports →
          </button>
          <button
            type="button"
            className="crm-btn-primary"
            onClick={() => {
              setForm({
                ...EMPTY_CAMPAIGN,
                segmentId: segments[0]?.id || '',
                listId: lists[0]?.id || ''
              });
              setShowModal(true);
            }}
          >
            + New Campaign
          </button>
        </div>
      </div>

      <div className="crm-card">
        <div className="crm-table-scroll">
          <table className="crm-table">
            <thead>
              <tr>
                <th>Campaign</th>
                <th>Audience</th>
                <th>Status</th>
                <th>Sent / Recipients</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="5" style={{ textAlign: 'center', padding: '2.5rem', color: '#94a3b8' }}>
                    Loading campaigns...
                  </td>
                </tr>
              ) : campaigns.length === 0 ? (
                <tr>
                  <td colSpan="5" style={{ textAlign: 'center', padding: '2.5rem', color: '#94a3b8' }}>
                    No email campaigns created yet. Click "+ New Campaign" to send to a segment or all contacts.
                  </td>
                </tr>
              ) : (
                campaigns.map((camp) => (
                  <tr key={camp.id}>
                    <td>
                      <strong style={{ color: '#0f172a' }}>{camp.name}</strong>
                      <div style={{ fontSize: '11.5px', color: '#64748b' }}>Subject: {camp.subject}</div>
                    </td>
                    <td><span className="crm-pill-badge">{describeAudience(camp)}</span></td>
                    <td>
                      <span
                        className={`crm-pill-badge ${
                          camp.status === 'Sent' ? 'green' : camp.status === 'Failed' ? 'red' : 'amber'
                        }`}
                      >
                        {camp.status}
                      </span>
                    </td>
                    <td>
                      <strong>{camp.sentCount || 0}</strong> sent / {camp.totalRecipients || 0} targeted
                      {camp.failedCount > 0 && (
                        <span style={{ color: '#dc2626', fontSize: '11.5px', marginLeft: '0.4rem' }}>
                          ({camp.failedCount} failed)
                        </span>
                      )}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: '0.4rem' }}>
                        <button
                          type="button"
                          className="crm-btn-primary"
                          style={{ padding: '0.28rem 0.7rem', fontSize: '11.5px' }}
                          disabled={sendingId === camp.id}
                          onClick={() => handleSendExisting(camp)}
                        >
                          {sendingId === camp.id ? 'Sending...' : camp.status === 'Sent' ? 'Resend' : 'Send Now'}
                        </button>
                        <button
                          type="button"
                          className="crm-btn-danger-ghost"
                          onClick={() => handleDelete(camp)}
                        >
                          ✕
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <div {...getModalBackdropProps(() => setShowModal(false))}>
          <div className="crm-modal-card" style={{ maxWidth: '680px' }} onClick={(e) => e.stopPropagation()}>
            <div className="crm-modal-header">
              <h3 className="crm-modal-title">Create Email Campaign</h3>
              <button type="button" className="crm-btn-icon-ghost" onClick={() => setShowModal(false)}>✕</button>
            </div>
            <div className="crm-form-grid">
              <div className="crm-form-field">
                <label className="crm-field-label">Campaign Name *</label>
                <input
                  className="crm-input"
                  placeholder="e.g. Q1 High Profile Outreach"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div className="crm-form-field">
                <label className="crm-field-label">Target Audience *</label>
                <select
                  className="crm-select"
                  value={form.audienceType}
                  onChange={(e) => setForm({ ...form, audienceType: e.target.value })}
                >
                  <option value="segment">Audience Segment</option>
                  <option value="list">Email List</option>
                  <option value="all_contacts">All Subscribed Contacts ({contactsCount})</option>
                </select>
              </div>
              {form.audienceType === 'segment' && (
                <div className="crm-form-field">
                  <label className="crm-field-label">Choose Segment *</label>
                  <select
                    className="crm-select"
                    value={form.segmentId}
                    onChange={(e) => setForm({ ...form, segmentId: e.target.value })}
                  >
                    <option value="">-- Select Segment --</option>
                    {segments.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.emailableCount ?? 0} emailable)
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {form.audienceType === 'list' && (
                <div className="crm-form-field">
                  <label className="crm-field-label">Choose Email List *</label>
                  <select
                    className="crm-select"
                    value={form.listId}
                    onChange={(e) => setForm({ ...form, listId: e.target.value })}
                  >
                    <option value="">-- Select Email List --</option>
                    {lists.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name} ({(l.members || []).filter((m) => m.status === 'Subscribed').length} subscribed)
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="crm-form-field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.25rem' }}>
                  <label className="crm-field-label" style={{ margin: 0 }}>Load Email Template</label>
                  <button
                    type="button"
                    className="crm-link-btn"
                    style={{ fontSize: '11px' }}
                    onClick={() => {
                      setShowModal(false);
                      onNavigate('crm-templates');
                    }}
                  >
                    Manage Templates →
                  </button>
                </div>
                <select
                  className="crm-select"
                  value={form.templateId}
                  onChange={(e) => handleTemplatePick(e.target.value)}
                >
                  <option value="">-- Custom Message or Pick Template --</option>
                  {templates.some((t) => (t.category || '') === 'Campaign') && (
                    <optgroup label="Campaign Templates">
                      {templates
                        .filter((t) => (t.category || '') === 'Campaign')
                        .map((t) => (
                          <option key={t.id} value={t.id}>{t.name}</option>
                        ))}
                    </optgroup>
                  )}
                  {templates.some((t) => (t.category || '') !== 'Campaign') && (
                    <optgroup label="Other Email Templates">
                      {templates
                        .filter((t) => (t.category || '') !== 'Campaign')
                        .map((t) => (
                          <option key={t.id} value={t.id}>{t.name} ({t.category || 'General'})</option>
                        ))}
                    </optgroup>
                  )}
                </select>
              </div>
              <div className="crm-form-field full">
                <label className="crm-field-label">Subject *</label>
                <input
                  className="crm-input"
                  placeholder="Supports {{name}} and {{company}}"
                  value={form.subject}
                  onChange={(e) => setForm({ ...form, subject: e.target.value })}
                />
              </div>
              <div className="crm-form-field full">
                <label className="crm-field-label">Campaign Email Body *</label>
                <textarea
                  className="crm-textarea"
                  style={{ minHeight: '160px' }}
                  placeholder="Write your campaign message... Use {{name}} and {{company}} so only recipient names change."
                  value={form.textBody}
                  onChange={(e) => setForm({ ...form, textBody: e.target.value })}
                />
              </div>
            </div>
            <div className="crm-modal-actions">
              <button type="button" className="crm-btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
              <button
                type="button"
                className="crm-btn-secondary"
                disabled={saving}
                onClick={() => saveAndMaybeSend(false)}
              >
                Save Draft
              </button>
              <button
                type="button"
                className="crm-btn-primary"
                disabled={saving}
                onClick={() => saveAndMaybeSend(true)}
              >
                {saving ? 'Sending...' : 'Save & Send Campaign'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
