import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import CrmCustomFieldsInput from './CrmCustomFieldsInput';
import './CrmModule.css';

const STAGE_BADGE_MAP = {
  New: 'slate',
  Contacted: '',
  Qualified: 'amber',
  'Proposal Sent': 'purple',
  Converted: 'green',
  Lost: 'red'
};

const getUserLabel = (u) =>
  u ? u.fullName || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email || 'User' : '';

const EMPTY_LEAD = {
  name: '',
  company: '',
  companyId: '',
  email: '',
  phone: '',
  source: 'Website',
  stage: 'New',
  assignedToId: '',
  notes: '',
  customFields: {}
};

export default function CrmLeads({ isActive = true, onNavigate }) {
  const [leads, setLeads] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [users, setUsers] = useState([]);
  const [customFields, setCustomFields] = useState([]);
  const [stages, setStages] = useState(['New', 'Contacted', 'Qualified', 'Proposal Sent', 'Converted', 'Lost']);
  const [sources, setSources] = useState(['Website', 'Facebook', 'Google', 'Referral', 'LinkedIn', 'Email', 'Other']);
  const [loading, setLoading] = useState(true);

  const [stageFilter, setStageFilter] = useState('All');
  const [sourceFilter, setSourceFilter] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');

  const [showModal, setShowModal] = useState(false);
  const [editingLead, setEditingLead] = useState(null);
  const [form, setForm] = useState(EMPTY_LEAD);
  const [saving, setSaving] = useState(false);

  const [detailLead, setDetailLead] = useState(null);
  const [activityForm, setActivityForm] = useState({ type: 'Note', subject: '', description: '' });
  const [loggingActivity, setLoggingActivity] = useState(false);

  const { confirm, toast } = useAlert();

  const fetchAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [leadsRes, compRes, usersRes, cfRes, settingsRes] = await Promise.all([
        api.get('/crm/leads'),
        api.get('/crm/companies').catch(() => []),
        api.get('/users').catch(() => []),
        api.get('/crm/custom-fields?entityType=Lead').catch(() => []),
        api.get('/crm/settings').catch(() => null)
      ]);
      setLeads(Array.isArray(leadsRes) ? leadsRes : []);
      if (Array.isArray(compRes)) setCompanies(compRes);
      if (Array.isArray(usersRes)) setUsers(usersRes);
      if (Array.isArray(cfRes)) setCustomFields(cfRes);
      if (settingsRes?.leadStages?.length) setStages(settingsRes.leadStages);
      if (settingsRes?.leadSources?.length) setSources(settingsRes.leadSources);
    } catch (err) {
      console.error('Failed to load CRM leads:', err);
      if (!silent) toast(err.message || 'Failed to load leads', 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchAll(false);
  }, [fetchAll]);

  useAutoRefresh(() => fetchAll(true), isActive, ['/crm']);

  const filteredLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return leads.filter((lead) => {
      if (stageFilter !== 'All' && (lead.stage || 'New') !== stageFilter) return false;
      if (sourceFilter !== 'All' && (lead.source || 'Website') !== sourceFilter) return false;
      if (!q) return true;
      return (
        (lead.name || '').toLowerCase().includes(q) ||
        (lead.company || '').toLowerCase().includes(q) ||
        (lead.email || '').toLowerCase().includes(q) ||
        (lead.phone || '').toLowerCase().includes(q)
      );
    });
  }, [leads, stageFilter, sourceFilter, searchQuery]);

  const openCreateModal = () => {
    setEditingLead(null);
    setForm({
      ...EMPTY_LEAD,
      source: sources[0] || 'Website',
      stage: stages[0] || 'New'
    });
    setShowModal(true);
  };

  const openEditModal = (lead) => {
    setEditingLead(lead);
    setForm({
      name: lead.name || '',
      company: lead.company || '',
      companyId: lead.companyId || '',
      email: lead.email || '',
      phone: lead.phone || '',
      source: lead.source || 'Website',
      stage: lead.stage || 'New',
      assignedToId: lead.assignedToId || '',
      notes: lead.notes || '',
      customFields: lead.customFields || {}
    });
    setShowModal(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast('Lead name is required', 'warning');
      return;
    }
    setSaving(true);
    try {
      if (editingLead) {
        const updated = await api.put(`/crm/leads/${editingLead.id}`, form);
        setLeads((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
        if (detailLead?.id === updated.id) setDetailLead(updated);
        toast('Lead updated', 'success');
      } else {
        const created = await api.post('/crm/leads', form);
        setLeads((prev) => [created, ...prev]);
        toast('Lead created', 'success');
      }
      setShowModal(false);
    } catch (err) {
      toast(err.message || 'Failed to save lead', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (lead) => {
    const ok = await confirm(`Delete lead "${lead.name}"?`);
    if (!ok) return;
    try {
      await api.delete(`/crm/leads/${lead.id}`);
      setLeads((prev) => prev.filter((l) => l.id !== lead.id));
      if (detailLead?.id === lead.id) setDetailLead(null);
      toast('Lead deleted', 'info');
    } catch (err) {
      toast(err.message || 'Failed to delete lead', 'error');
    }
  };

  const handleConvertLead = async (lead) => {
    const ok = await confirm(`Convert "${lead.name}" into a central CRM Contact?`);
    if (!ok) return;
    try {
      const res = await api.post(`/crm/leads/${lead.id}/convert`, {});
      if (res?.lead) {
        setLeads((prev) => prev.map((l) => (l.id === res.lead.id ? res.lead : l)));
        if (detailLead?.id === res.lead.id) setDetailLead(res.lead);
      }
      toast(`"${lead.name}" converted to Contact!`, 'success');
    } catch (err) {
      toast(err.message || 'Failed to convert lead', 'error');
    }
  };

  const handleAddActivity = async (e) => {
    e.preventDefault();
    if (!detailLead || !activityForm.subject.trim()) return;
    setLoggingActivity(true);
    try {
      const created = await api.post('/crm/activities', {
        type: activityForm.type,
        subject: activityForm.subject,
        description: activityForm.description,
        leadId: detailLead.id,
        companyId: detailLead.companyId || null,
        completed: activityForm.type === 'Note'
      });
      const updatedDetail = {
        ...detailLead,
        activities: [created, ...(detailLead.activities || [])]
      };
      setDetailLead(updatedDetail);
      setLeads((prev) => prev.map((l) => (l.id === detailLead.id ? updatedDetail : l)));
      setActivityForm({ type: 'Note', subject: '', description: '' });
      toast('Activity logged on lead', 'success');
    } catch (err) {
      toast(err.message || 'Failed to log activity', 'error');
    } finally {
      setLoggingActivity(false);
    }
  };

  return (
    <div className="crm-module-page page-container">
      <div className="crm-page-toolbar">
        <div className="crm-toolbar-left">
          <div className="crm-search-box">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              type="text"
              className="crm-search-input"
              placeholder="Search leads..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <select className="crm-filter-select saas-select" value={stageFilter} onChange={(e) => setStageFilter(e.target.value)}>
            <option value="All">All Stages</option>
            {stages.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <select className="crm-filter-select saas-select" value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
            <option value="All">All Sources</option>
            {sources.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
        <div className="crm-toolbar-right">
          <button type="button" className="crm-btn-primary" onClick={openCreateModal}>
            + Add Lead
          </button>
        </div>
      </div>

      <div className="crm-card">
        <div className="crm-table-scroll">
          <table className="crm-table">
            <thead>
              <tr>
                <th>Lead Name</th>
                <th>Company</th>
                <th>Email / Phone</th>
                <th>Source</th>
                <th>Stage</th>
                <th>Assigned To</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="7" style={{ textAlign: 'center', padding: '2.5rem', color: '#94a3b8' }}>
                    Loading leads...
                  </td>
                </tr>
              ) : filteredLeads.length === 0 ? (
                <tr>
                  <td colSpan="7" style={{ textAlign: 'center', padding: '2.5rem', color: '#94a3b8' }}>
                    No leads found. Click "+ Add Lead" to create your first lead.
                  </td>
                </tr>
              ) : (
                filteredLeads.map((lead) => (
                  <tr key={lead.id}>
                    <td>
                      <button type="button" className="crm-link-btn" onClick={() => setDetailLead(lead)}>
                        {lead.name}
                      </button>
                    </td>
                    <td>{lead.companyRef?.name || lead.company || '—'}</td>
                    <td>
                      <div>{lead.email || '—'}</div>
                      {lead.phone && <div style={{ fontSize: '11px', color: '#64748b' }}>{lead.phone}</div>}
                    </td>
                    <td>
                      <span className="crm-pill-badge slate">{lead.source || 'Website'}</span>
                    </td>
                    <td>
                      <span className={`crm-pill-badge ${STAGE_BADGE_MAP[lead.stage] || ''}`}>
                        {lead.stage || 'New'}
                      </span>
                    </td>
                    <td>{getUserLabel(lead.assignedTo) || 'Unassigned'}</td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                        {!lead.convertedContactId ? (
                          <button
                            type="button"
                            className="crm-btn-success"
                            title="Convert Lead into Contact"
                            onClick={() => handleConvertLead(lead)}
                          >
                            Convert
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="crm-pill-badge green"
                            style={{ border: 'none', cursor: 'pointer' }}
                            onClick={() => onNavigate('crm-contacts')}
                            title="View in Contacts"
                          >
                            Converted
                          </button>
                        )}
                        <button type="button" className="crm-btn-icon-ghost" title="Edit" onClick={() => openEditModal(lead)}>
                          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                          </svg>
                        </button>
                        <button type="button" className="crm-btn-danger-ghost" title="Delete" onClick={() => handleDelete(lead)}>
                          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2">
                            <polyline points="3 6 5 6 21 6" />
                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                          </svg>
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
        <div className="crm-modal-backdrop" onClick={() => setShowModal(false)}>
          <div className="crm-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="crm-modal-header">
              <h3 className="crm-modal-title">{editingLead ? 'Edit Lead' : 'Create Lead'}</h3>
              <button type="button" className="crm-btn-icon-ghost" onClick={() => setShowModal(false)}>✕</button>
            </div>
            <form onSubmit={handleSave}>
              <div className="crm-form-grid">
                <div className="crm-form-field">
                  <label className="crm-field-label">Lead Name *</label>
                  <input
                    className="crm-input"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Company (Existing)</label>
                  <select
                    className="crm-select"
                    value={form.companyId}
                    onChange={(e) => {
                      const comp = companies.find((c) => c.id === e.target.value);
                      setForm({
                        ...form,
                        companyId: e.target.value,
                        company: comp ? comp.name : form.company
                      });
                    }}
                  >
                    <option value="">-- Optional Company --</option>
                    {companies.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Company Name (Text)</label>
                  <input
                    className="crm-input"
                    placeholder="Or enter company name"
                    value={form.company}
                    onChange={(e) => setForm({ ...form, company: e.target.value })}
                  />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Email</label>
                  <input
                    type="email"
                    className="crm-input"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                  />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Phone</label>
                  <input
                    className="crm-input"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Lead Source</label>
                  <select
                    className="crm-select"
                    value={form.source}
                    onChange={(e) => setForm({ ...form, source: e.target.value })}
                  >
                    {sources.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Stage</label>
                  <select
                    className="crm-select"
                    value={form.stage}
                    onChange={(e) => setForm({ ...form, stage: e.target.value })}
                  >
                    {stages.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Assign To</label>
                  <select
                    className="crm-select"
                    value={form.assignedToId}
                    onChange={(e) => setForm({ ...form, assignedToId: e.target.value })}
                  >
                    <option value="">-- Unassigned --</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>{getUserLabel(u)}</option>
                    ))}
                  </select>
                </div>
                <CrmCustomFieldsInput
                  fields={customFields}
                  values={form.customFields}
                  onChange={(cfVals) => setForm({ ...form, customFields: cfVals })}
                />
                <div className="crm-form-field full">
                  <label className="crm-field-label">Notes</label>
                  <textarea
                    className="crm-textarea"
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  />
                </div>
              </div>
              <div className="crm-modal-actions">
                <button type="button" className="crm-btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
                <button type="submit" className="crm-btn-primary" disabled={saving}>
                  {saving ? 'Saving...' : editingLead ? 'Save Changes' : 'Create Lead'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {detailLead && (
        <div className="crm-modal-backdrop" onClick={() => setDetailLead(null)}>
          <div className="crm-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="crm-modal-header">
              <div>
                <h3 className="crm-modal-title">{detailLead.name}</h3>
                <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                  {detailLead.companyRef?.name || detailLead.company || 'No Company'} • {detailLead.email || 'No email'} {detailLead.phone ? `• ${detailLead.phone}` : ''}
                </div>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                {!detailLead.convertedContactId && (
                  <button type="button" className="crm-btn-success" onClick={() => handleConvertLead(detailLead)}>
                    Convert to Contact
                  </button>
                )}
                <button type="button" className="crm-btn-icon-ghost" onClick={() => setDetailLead(null)}>✕</button>
              </div>
            </div>

            {detailLead.notes && (
              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '0.75rem', marginBottom: '1rem', fontSize: '12.5px' }}>
                <strong>Notes:</strong> {detailLead.notes}
              </div>
            )}

            <form onSubmit={handleAddActivity} style={{ marginBottom: '1.15rem', padding: '0.85rem', border: '1px solid #e2e8f0', borderRadius: '10px', background: '#f8fafc' }}>
              <div style={{ fontWeight: 700, fontSize: '12.5px', marginBottom: '0.55rem', color: '#0f172a' }}>
                Log Note / Activity
              </div>
              <div className="crm-form-grid">
                <div className="crm-form-field">
                  <select
                    className="crm-select"
                    value={activityForm.type}
                    onChange={(e) => setActivityForm({ ...activityForm, type: e.target.value })}
                  >
                    <option value="Note">Note</option>
                    <option value="Call">Call</option>
                    <option value="Meeting">Meeting</option>
                    <option value="Task">Task</option>
                  </select>
                </div>
                <div className="crm-form-field">
                  <input
                    className="crm-input"
                    required
                    placeholder="Activity subject..."
                    value={activityForm.subject}
                    onChange={(e) => setActivityForm({ ...activityForm, subject: e.target.value })}
                  />
                </div>
                <div className="crm-form-field full">
                  <input
                    className="crm-input"
                    placeholder="Details / outcome (optional)..."
                    value={activityForm.description}
                    onChange={(e) => setActivityForm({ ...activityForm, description: e.target.value })}
                  />
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.6rem' }}>
                <button type="submit" className="crm-btn-primary" disabled={loggingActivity}>
                  {loggingActivity ? 'Adding...' : '+ Add Activity'}
                </button>
              </div>
            </form>

            <h4 style={{ margin: '0 0 0.6rem 0', fontSize: '13px', color: '#0f172a' }}>Activity History</h4>
            {!detailLead.activities || detailLead.activities.length === 0 ? (
              <div style={{ color: '#94a3b8', fontSize: '12.5px', padding: '0.5rem 0' }}>No activities logged yet.</div>
            ) : (
              <div className="crm-timeline">
                {detailLead.activities.map((act) => (
                  <div key={act.id} className="crm-timeline-item">
                    <div className="crm-timeline-top">
                      <span className="crm-timeline-subject">
                        <span className="crm-pill-badge" style={{ marginRight: '0.45rem' }}>{act.type}</span>
                        {act.subject}
                      </span>
                      <span className="crm-timeline-date">
                        {act.createdAt ? new Date(act.createdAt).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}
                      </span>
                    </div>
                    {act.description && <div className="crm-timeline-desc">{act.description}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
