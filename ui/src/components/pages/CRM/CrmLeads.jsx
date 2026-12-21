import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import CrmCustomFieldsInput from './CrmCustomFieldsInput';
import CrmEmailModal from './CrmEmailModal';
import CrmCardScannerModal from './CrmCardScannerModal';
import CrmSourceAnalysisGrid from './CrmSourceAnalysisGrid';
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
  sourceDetail: '',
  stage: 'New',
  profileTier: 'Standard',
  requirement: '',
  isOpportunity: false,
  estimatedValue: '',
  currency: 'INR',
  opportunityNotes: '',
  assignedToId: '',
  notes: '',
  customFields: {}
};

const DEFAULT_SOURCES = [
  'Website',
  'Email Click',
  'SEO / Organic Search',
  'ChatGPT',
  'Claude',
  'Perplexity / AI Search',
  'Google Ads',
  'Facebook',
  'LinkedIn',
  'Referral',
  'Visiting Card',
  'Other'
];

const PROFILE_TIERS = ['High Profile', 'Enterprise', 'Mid-Market', 'Standard'];
const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED'];

const formatMoney = (val, currency = 'INR') => {
  if (val === null || val === undefined || val === '') return '';
  const num = Number(val);
  if (!Number.isFinite(num)) return '';
  return `${currency} ${num.toLocaleString()}`;
};

export default function CrmLeads({ isActive = true, onNavigate }) {
  const [leads, setLeads] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [users, setUsers] = useState([]);
  const [customFields, setCustomFields] = useState([]);
  const [stages, setStages] = useState(['New', 'Contacted', 'Qualified', 'Proposal Sent', 'Converted', 'Lost']);
  const [sources, setSources] = useState(DEFAULT_SOURCES);
  const [showSourceAnalysis, setShowSourceAnalysis] = useState(true);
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

  const [emailModalConfig, setEmailModalConfig] = useState({
    isOpen: false,
    recipientsLabel: '',
    payloadTarget: {}
  });
  const [showCardScanner, setShowCardScanner] = useState(false);

  const [opportunityLead, setOpportunityLead] = useState(null);
  const [opportunityForm, setOpportunityForm] = useState({
    estimatedValue: '',
    currency: 'INR',
    profileTier: 'High Profile',
    requirement: '',
    stage: 'Proposal Sent',
    opportunityNotes: ''
  });
  const [savingOpportunity, setSavingOpportunity] = useState(false);

  const [nurturingWorkflows, setNurturingWorkflows] = useState([]);
  const [nurtureLead, setNurtureLead] = useState(null);
  const [selectedWorkflowId, setSelectedWorkflowId] = useState('');
  const [enrollingNurture, setEnrollingNurture] = useState(false);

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
        (lead.phone || '').toLowerCase().includes(q) ||
        (lead.source || '').toLowerCase().includes(q) ||
        (lead.sourceDetail || '').toLowerCase().includes(q) ||
        (lead.requirement || '').toLowerCase().includes(q)
      );
    });
  }, [leads, stageFilter, sourceFilter, searchQuery]);

  const sourceAnalytics = useMemo(() => {
    const map = {};
    leads.forEach((l) => {
      const src = l.source || 'Website';
      if (!map[src]) {
        map[src] = {
          source: src,
          count: 0,
          converted: 0,
          opportunities: 0,
          pipelineValue: 0
        };
      }
      map[src].count += 1;
      if (l.stage === 'Converted' || l.convertedContactId) map[src].converted += 1;
      if (l.isOpportunity) {
        map[src].opportunities += 1;
        map[src].pipelineValue += Number(l.estimatedValue) || 0;
      }
    });
    const total = leads.length || 1;
    return Object.values(map)
      .map((item) => ({
        ...item,
        sharePct: Math.round((item.count / total) * 100),
        convPct: item.count > 0 ? Math.round((item.converted / item.count) * 100) : 0
      }))
      .sort((a, b) => b.count - a.count);
  }, [leads]);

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
      sourceDetail: lead.sourceDetail || '',
      stage: lead.stage || 'New',
      profileTier: lead.profileTier || 'Standard',
      requirement: lead.requirement || '',
      isOpportunity: Boolean(lead.isOpportunity),
      estimatedValue: lead.estimatedValue !== null && lead.estimatedValue !== undefined ? String(lead.estimatedValue) : '',
      currency: lead.currency || 'INR',
      opportunityNotes: lead.opportunityNotes || '',
      assignedToId: lead.assignedToId || '',
      notes: lead.notes || '',
      customFields: lead.customFields || {}
    });
    setShowModal(true);
  };

  const openOpportunityModal = (lead) => {
    setOpportunityLead(lead);
    setOpportunityForm({
      estimatedValue: lead.estimatedValue !== null && lead.estimatedValue !== undefined ? String(lead.estimatedValue) : '',
      currency: lead.currency || 'INR',
      profileTier: lead.profileTier || 'High Profile',
      requirement: lead.requirement || '',
      stage:
        lead.stage === 'New' || lead.stage === 'Contacted'
          ? stages.includes('Proposal Sent')
            ? 'Proposal Sent'
            : lead.stage
          : lead.stage || 'Proposal Sent',
      opportunityNotes: lead.opportunityNotes || ''
    });
  };

  const handleSaveOpportunity = async (e) => {
    e.preventDefault();
    if (!opportunityLead) return;
    if (!opportunityForm.estimatedValue || Number(opportunityForm.estimatedValue) <= 0) {
      toast('Please enter a valid client cost estimation amount', 'warning');
      return;
    }
    setSavingOpportunity(true);
    try {
      const updated = await api.post(`/crm/leads/${opportunityLead.id}/opportunity`, opportunityForm);
      setLeads((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
      if (detailLead?.id === updated.id) setDetailLead(updated);
      toast('Opportunity cost estimation saved!', 'success');
      setOpportunityLead(null);
    } catch (err) {
      toast(err.message || 'Failed to save opportunity estimation', 'error');
    } finally {
      setSavingOpportunity(false);
    }
  };

  const openNurtureModal = async (lead) => {
    setNurtureLead(lead);
    try {
      const wfRes = await api.get('/crm/nurturing/workflows');
      const list = Array.isArray(wfRes) ? wfRes : [];
      setNurturingWorkflows(list);
      setSelectedWorkflowId(list[0]?.id || '');
    } catch (err) {
      toast(err.message || 'Failed to load nurturing workflows', 'error');
    }
  };

  const handleEnrollLeadInWorkflow = async (e) => {
    e.preventDefault();
    if (!nurtureLead || !selectedWorkflowId) return;
    setEnrollingNurture(true);
    try {
      await api.post(`/crm/nurturing/workflows/${selectedWorkflowId}/enroll`, {
        leadIds: [nurtureLead.id]
      });
      toast(`Enrolled "${nurtureLead.name}" in nurturing workflow!`, 'success');
      setNurtureLead(null);
    } catch (err) {
      toast(err.message || 'Failed to enroll lead in workflow', 'error');
    } finally {
      setEnrollingNurture(false);
    }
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
          <button
            type="button"
            className="crm-btn-secondary"
            onClick={() => setShowSourceAnalysis((v) => !v)}
          >
            {showSourceAnalysis ? 'Hide Source Analysis' : 'Lead Source Analysis'}
          </button>
          <button type="button" className="crm-btn-secondary" onClick={() => setShowCardScanner(true)}>
            Scan Visiting Card
          </button>
          <button type="button" className="crm-btn-primary" onClick={openCreateModal}>
            + Add Lead
          </button>
        </div>
      </div>

      {showSourceAnalysis && (
        <div className="crm-card" style={{ marginBottom: '1rem' }}>
          <div className="crm-card-header">
            <div>
              <h3 className="crm-card-title">Lead Source & Acquisition Analysis</h3>
              <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '2px' }}>
                See where leads arrive from (Email clicks, Website, SEO, ChatGPT, Claude, Referrals, etc.). Click any channel to filter.
              </div>
            </div>
            {sourceFilter !== 'All' && (
              <button type="button" className="crm-link-btn" onClick={() => setSourceFilter('All')}>
                Clear Channel Filter ({sourceFilter})
              </button>
            )}
          </div>
          <div className="crm-card-body">
            <CrmSourceAnalysisGrid
              items={sourceAnalytics}
              totalCount={leads.length}
              selectedSource={sourceFilter}
              onSelectSource={(src) => setSourceFilter((prev) => (prev === src ? 'All' : src))}
              emptyMessage="Add leads with an acquisition channel (Website, Email Click, SEO, ChatGPT, Claude, etc.) to see source analysis."
            />
          </div>
        </div>
      )}

      <div className="crm-card">
        <div className="crm-table-scroll">
          <table className="crm-table">
            <thead>
              <tr>
                <th>Lead Name</th>
                <th>Company</th>
                <th>Email / Phone</th>
                <th>Profile / Requirement</th>
                <th>Stage / Estimate</th>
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
                      <div>
                        <span className="crm-pill-badge slate" style={{ marginTop: '0.2rem', fontSize: '10.5px' }}>
                          {lead.source || 'Website'}
                        </span>
                        {lead.sourceDetail && (
                          <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                            {lead.sourceDetail}
                          </div>
                        )}
                      </div>
                    </td>
                    <td>{lead.companyRef?.name || lead.company || '—'}</td>
                    <td>
                      <div>{lead.email || '—'}</div>
                      {lead.phone && <div style={{ fontSize: '11px', color: '#64748b' }}>{lead.phone}</div>}
                    </td>
                    <td>
                      <span
                        className={`crm-pill-badge ${
                          lead.profileTier === 'High Profile' || lead.profileTier === 'Enterprise'
                            ? 'purple'
                            : 'slate'
                        }`}
                      >
                        {lead.profileTier || 'Standard'}
                      </span>
                      {lead.requirement && (
                        <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '0.22rem', maxWidth: '180px' }}>
                          {lead.requirement}
                        </div>
                      )}
                    </td>
                    <td>
                      <span className={`crm-pill-badge ${STAGE_BADGE_MAP[lead.stage] || ''}`}>
                        {lead.stage || 'New'}
                      </span>
                      {lead.isOpportunity && lead.estimatedValue ? (
                        <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#059669', marginTop: '0.25rem' }}>
                          Est: {formatMoney(lead.estimatedValue, lead.currency)}
                        </div>
                      ) : null}
                    </td>
                    <td>{getUserLabel(lead.assignedTo) || 'Unassigned'}</td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                        <button
                          type="button"
                          className="crm-btn-secondary"
                          style={{
                            padding: '0.26rem 0.6rem',
                            fontSize: '11.5px',
                            borderColor: lead.isOpportunity ? '#a7f3d0' : '#c7d2fe',
                            color: lead.isOpportunity ? '#047857' : '#1d4ed8',
                            background: lead.isOpportunity ? '#ecfdf5' : '#eff6ff'
                          }}
                          title="Create or update client cost estimation"
                          onClick={() => openOpportunityModal(lead)}
                        >
                          {lead.isOpportunity ? 'Estimate' : 'Opportunity'}
                        </button>
                        {!lead.convertedContactId && lead.stage !== 'Lost' && (
                          <button
                            type="button"
                            className="crm-btn-secondary"
                            style={{ padding: '0.26rem 0.6rem', fontSize: '11.5px' }}
                            title="Enroll in Lead Nurturing Workflow"
                            onClick={() => openNurtureModal(lead)}
                          >
                            Nurture
                          </button>
                        )}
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
                        {lead.email && (
                          <button
                            type="button"
                            className="crm-btn-icon-ghost"
                            title={`Send Email to ${lead.email}`}
                            onClick={() =>
                              setEmailModalConfig({
                                isOpen: true,
                                recipientsLabel: `${lead.name} <${lead.email}>`,
                                payloadTarget: { leadId: lead.id }
                              })
                            }
                          >
                            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                              <polyline points="22,6 12,13 2,6" />
                            </svg>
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
                  <label className="crm-field-label">Acquisition Source (Where lead came from)</label>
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
                  <label className="crm-field-label">Source Details / Origin Link</label>
                  <input
                    className="crm-input"
                    placeholder="e.g. Clicked email link, ChatGPT citation, Google SEO keyword"
                    value={form.sourceDetail}
                    onChange={(e) => setForm({ ...form, sourceDetail: e.target.value })}
                  />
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
                <div className="crm-form-field">
                  <label className="crm-field-label">Profile Tier</label>
                  <select
                    className="crm-select"
                    value={form.profileTier}
                    onChange={(e) => setForm({ ...form, profileTier: e.target.value })}
                  >
                    {PROFILE_TIERS.map((tier) => (
                      <option key={tier} value={tier}>{tier}</option>
                    ))}
                  </select>
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Requirement / Interest</label>
                  <input
                    className="crm-input"
                    placeholder="e.g. CRM Setup, Website Redesign, AMC"
                    value={form.requirement}
                    onChange={(e) => setForm({ ...form, requirement: e.target.value })}
                  />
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
                <div style={{ fontSize: '11.5px', color: '#1d4ed8', marginTop: '4px' }}>
                  <strong>Source:</strong> {detailLead.source || 'Website'}
                  {detailLead.sourceDetail ? ` — ${detailLead.sourceDetail}` : ''}
                </div>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                <button
                  type="button"
                  className="crm-btn-secondary"
                  style={{ padding: '0.35rem 0.75rem', fontSize: '12px' }}
                  onClick={() => openOpportunityModal(detailLead)}
                >
                  {detailLead.isOpportunity ? 'Update Estimate' : 'Opportunity Estimate'}
                </button>
                {!detailLead.convertedContactId && (
                  <button type="button" className="crm-btn-success" onClick={() => handleConvertLead(detailLead)}>
                    Convert to Contact
                  </button>
                )}
                <button type="button" className="crm-btn-icon-ghost" onClick={() => setDetailLead(null)}>✕</button>
              </div>
            </div>

            {(detailLead.requirement || detailLead.isOpportunity) && (
              <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: '8px', padding: '0.75rem', marginBottom: '0.85rem', fontSize: '12.5px', color: '#065f46' }}>
                {detailLead.isOpportunity && detailLead.estimatedValue && (
                  <div style={{ marginBottom: '0.25rem' }}>
                    <strong>Opportunity Cost Estimate:</strong> {formatMoney(detailLead.estimatedValue, detailLead.currency)} ({detailLead.profileTier || 'Standard'})
                  </div>
                )}
                {detailLead.requirement && (
                  <div>
                    <strong>Requirement:</strong> {detailLead.requirement}
                  </div>
                )}
                {detailLead.opportunityNotes && (
                  <div style={{ marginTop: '0.2rem' }}>
                    <strong>Estimation Notes:</strong> {detailLead.opportunityNotes}
                  </div>
                )}
              </div>
            )}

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

      <CrmEmailModal
        isOpen={emailModalConfig.isOpen}
        onClose={() => setEmailModalConfig({ isOpen: false, recipientsLabel: '', payloadTarget: {} })}
        recipientsLabel={emailModalConfig.recipientsLabel}
        payloadTarget={emailModalConfig.payloadTarget}
        onSent={() => fetchAll(true)}
      />

      {opportunityLead && (
        <div className="crm-modal-backdrop" onClick={() => setOpportunityLead(null)}>
          <div className="crm-modal-card" style={{ maxWidth: '540px' }} onClick={(e) => e.stopPropagation()}>
            <div className="crm-modal-header">
              <div>
                <h3 className="crm-modal-title">Opportunity Cost Estimation</h3>
                <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                  Lead: <strong>{opportunityLead.name}</strong> ({opportunityLead.companyRef?.name || opportunityLead.company || 'Individual'})
                </div>
              </div>
              <button type="button" className="crm-btn-icon-ghost" onClick={() => setOpportunityLead(null)}>✕</button>
            </div>
            <form onSubmit={handleSaveOpportunity}>
              <div className="crm-form-grid">
                <div className="crm-form-field">
                  <label className="crm-field-label">Currency</label>
                  <select
                    className="crm-select"
                    value={opportunityForm.currency}
                    onChange={(e) => setOpportunityForm({ ...opportunityForm, currency: e.target.value })}
                  >
                    {CURRENCIES.map((cur) => (
                      <option key={cur} value={cur}>{cur}</option>
                    ))}
                  </select>
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Estimated Cost / Value *</label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    required
                    className="crm-input"
                    placeholder="e.g. 50000"
                    value={opportunityForm.estimatedValue}
                    onChange={(e) => setOpportunityForm({ ...opportunityForm, estimatedValue: e.target.value })}
                  />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Client Profile Tier</label>
                  <select
                    className="crm-select"
                    value={opportunityForm.profileTier}
                    onChange={(e) => setOpportunityForm({ ...opportunityForm, profileTier: e.target.value })}
                  >
                    {PROFILE_TIERS.map((tier) => (
                      <option key={tier} value={tier}>{tier}</option>
                    ))}
                  </select>
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Pipeline Stage</label>
                  <select
                    className="crm-select"
                    value={opportunityForm.stage}
                    onChange={(e) => setOpportunityForm({ ...opportunityForm, stage: e.target.value })}
                  >
                    {stages.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div className="crm-form-field full">
                  <label className="crm-field-label">Client Requirement Scope</label>
                  <input
                    className="crm-input"
                    placeholder="e.g. Custom Web App + CRM + 1yr Support"
                    value={opportunityForm.requirement}
                    onChange={(e) => setOpportunityForm({ ...opportunityForm, requirement: e.target.value })}
                  />
                </div>
                <div className="crm-form-field full">
                  <label className="crm-field-label">Cost Breakdown / Estimation Notes</label>
                  <textarea
                    className="crm-textarea"
                    placeholder="Deliverables, milestone pricing, timeline..."
                    value={opportunityForm.opportunityNotes}
                    onChange={(e) => setOpportunityForm({ ...opportunityForm, opportunityNotes: e.target.value })}
                  />
                </div>
              </div>
              <div className="crm-modal-actions">
                <button type="button" className="crm-btn-secondary" onClick={() => setOpportunityLead(null)}>Cancel</button>
                <button type="submit" className="crm-btn-primary" disabled={savingOpportunity}>
                  {savingOpportunity ? 'Saving...' : 'Save Opportunity Estimation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {nurtureLead && (
        <div className="crm-modal-backdrop" onClick={() => setNurtureLead(null)}>
          <div className="crm-modal-card" style={{ maxWidth: '480px' }} onClick={(e) => e.stopPropagation()}>
            <div className="crm-modal-header">
              <div>
                <h3 className="crm-modal-title">Enroll in Lead Nurturing Workflow</h3>
                <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                  Lead: <strong>{nurtureLead.name}</strong> ({nurtureLead.source || 'Website'})
                </div>
              </div>
              <button type="button" className="crm-btn-icon-ghost" onClick={() => setNurtureLead(null)}>✕</button>
            </div>
            <form onSubmit={handleEnrollLeadInWorkflow}>
              <div className="crm-form-field full">
                <label className="crm-field-label">Select Workflow Sequence *</label>
                <select
                  className="crm-select"
                  required
                  value={selectedWorkflowId}
                  onChange={(e) => setSelectedWorkflowId(e.target.value)}
                >
                  {nurturingWorkflows.map((wf) => (
                    <option key={wf.id} value={wf.id}>
                      {wf.name} ({(wf.steps || []).length} steps)
                    </option>
                  ))}
                </select>
              </div>
              <div className="crm-modal-actions" style={{ justifyContent: 'space-between' }}>
                <button
                  type="button"
                  className="crm-link-btn"
                  onClick={() => {
                    setNurtureLead(null);
                    onNavigate('crm-nurturing');
                  }}
                >
                  Manage All Workflows →
                </button>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button type="button" className="crm-btn-secondary" onClick={() => setNurtureLead(null)}>Cancel</button>
                  <button type="submit" className="crm-btn-primary" disabled={enrollingNurture || !selectedWorkflowId}>
                    {enrollingNurture ? 'Enrolling...' : 'Start Nurturing'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      <CrmCardScannerModal
        isOpen={showCardScanner}
        onClose={() => setShowCardScanner(false)}
        targetLabel="Lead"
        onApply={(parsed) => {
          const matchedComp = companies.find(
            (c) => parsed.company && c.name.toLowerCase() === parsed.company.toLowerCase()
          );
          const extraNotes = [
            parsed.designation ? `Designation: ${parsed.designation}` : '',
            parsed.website ? `Website: ${parsed.website}` : '',
            parsed.address ? `Address: ${parsed.address}` : '',
            parsed.alternatePhone ? `Alt Phone: ${parsed.alternatePhone}` : ''
          ]
            .filter(Boolean)
            .join('\n');
          setEditingLead(null);
          setForm({
            ...EMPTY_LEAD,
            name: parsed.name || '',
            company: parsed.company || '',
            companyId: matchedComp ? matchedComp.id : '',
            email: parsed.email || '',
            phone: parsed.phone || '',
            source: sources.includes('Referral') ? 'Referral' : sources[0] || 'Website',
            stage: stages[0] || 'New',
            notes: extraNotes
          });
          setShowModal(true);
        }}
      />
    </div>
  );
}
