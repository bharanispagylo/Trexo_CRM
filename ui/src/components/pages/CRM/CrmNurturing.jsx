import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import { getModalBackdropProps } from './crmModalUtils';
import './CrmModule.css';

const EMPTY_STEP = (stepOrder = 1) => ({
  stepOrder,
  title: `Step ${stepOrder}`,
  actionType: 'Email',
  delayDays: stepOrder === 1 ? 0 : 2,
  templateId: '',
  subject: '',
  body: '',
  targetStage: ''
});

const EMPTY_WORKFLOW = {
  name: '',
  description: '',
  isActive: true,
  triggerType: 'manual',
  profileTierFilter: 'All',
  sourceFilter: 'All',
  autoEnrollNewLeads: false,
  steps: [
    {
      stepOrder: 1,
      title: 'Day 0: Intro & Discovery Email',
      actionType: 'Email',
      delayDays: 0,
      templateId: '',
      subject: 'Quick introduction for {{name}} at {{company}}',
      body: 'Hi {{name}},\n\nThank you for reaching out! Would you be available for a quick 15-minute call to discuss your goals for {{company}}?\n\nBest regards,\nSpagylo Team',
      targetStage: 'Contacted'
    },
    {
      stepOrder: 2,
      title: 'Day 2: Follow-up Discovery Call',
      actionType: 'Call',
      delayDays: 2,
      templateId: '',
      subject: 'Discovery call with {{name}}',
      body: 'Qualify budget, project requirements, and timeline.',
      targetStage: 'Qualified'
    }
  ]
};

export default function CrmNurturing({ isActive = true, onNavigate }) {
  const [workflows, setWorkflows] = useState([]);
  const [leads, setLeads] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [sources, setSources] = useState([
    'Website', 'Email Click', 'SEO / Organic Search', 'ChatGPT', 'Claude', 'Google Ads', 'Facebook', 'LinkedIn', 'Referral', 'Visiting Card', 'Other'
  ]);
  const [stages, setStages] = useState(['New', 'Contacted', 'Qualified', 'Proposal Sent', 'Converted', 'Lost']);
  const [selectedWorkflowId, setSelectedWorkflowId] = useState('');
  const [loading, setLoading] = useState(true);

  const [showModal, setShowModal] = useState(false);
  const [editingWorkflow, setEditingWorkflow] = useState(null);
  const [form, setForm] = useState(EMPTY_WORKFLOW);
  const [saving, setSaving] = useState(false);

  const [showEnrollModal, setShowEnrollModal] = useState(false);
  const [selectedLeadIds, setSelectedLeadIds] = useState([]);
  const [leadSearch, setLeadSearch] = useState('');
  const [enrolling, setEnrolling] = useState(false);
  const [runningId, setRunningId] = useState('');

  const { confirm, toast } = useAlert();

  const fetchAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [wfRes, leadsRes, tplRes, settingsRes] = await Promise.all([
        api.get('/crm/nurturing/workflows'),
        api.get('/crm/leads').catch(() => []),
        api.get('/crm/templates').catch(() => []),
        api.get('/crm/settings').catch(() => null)
      ]);
      const wfArr = Array.isArray(wfRes) ? wfRes : [];
      setWorkflows(wfArr);
      setLeads(Array.isArray(leadsRes) ? leadsRes : []);
      setTemplates(Array.isArray(tplRes) ? tplRes : []);
      if (settingsRes?.leadSources?.length) setSources(settingsRes.leadSources);
      if (settingsRes?.leadStages?.length) setStages(settingsRes.leadStages);
      setSelectedWorkflowId((prev) => {
        if (prev && wfArr.some((w) => w.id === prev)) return prev;
        return wfArr[0]?.id || '';
      });
    } catch (err) {
      if (!silent) toast(err.message || 'Failed to load lead nurturing workflows', 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchAll(false);
  }, [fetchAll]);

  useAutoRefresh(() => fetchAll(true), isActive, ['/crm']);

  const selectedWorkflow = workflows.find((w) => w.id === selectedWorkflowId) || null;
  const enrolledLeadIdsSet = useMemo(
    () => new Set((selectedWorkflow?.enrollments || []).map((e) => e.leadId)),
    [selectedWorkflow]
  );

  const possibleLeads = useMemo(
    () =>
      leads.filter((l) => l.stage !== 'Converted' && l.stage !== 'Lost'),
    [leads]
  );

  const openCreateModal = () => {
    setEditingWorkflow(null);
    setForm(JSON.parse(JSON.stringify(EMPTY_WORKFLOW)));
    setShowModal(true);
  };

  const openEditModal = (wf) => {
    setEditingWorkflow(wf);
    setForm({
      name: wf.name || '',
      description: wf.description || '',
      isActive: wf.isActive !== false,
      triggerType: wf.triggerType || 'manual',
      profileTierFilter: wf.profileTierFilter || 'All',
      sourceFilter: wf.sourceFilter || 'All',
      autoEnrollNewLeads: Boolean(wf.autoEnrollNewLeads),
      steps:
        Array.isArray(wf.steps) && wf.steps.length > 0
          ? wf.steps.map((s, idx) => ({
              stepOrder: idx + 1,
              title: s.title || `Step ${idx + 1}`,
              actionType: s.actionType || 'Email',
              delayDays: Number(s.delayDays) || 0,
              templateId: s.templateId || '',
              subject: s.subject || '',
              body: s.body || '',
              targetStage: s.targetStage || ''
            }))
          : [EMPTY_STEP(1)]
    });
    setShowModal(true);
  };

  const handleSaveWorkflow = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      if (editingWorkflow) {
        await api.put(`/crm/nurturing/workflows/${editingWorkflow.id}`, form);
        toast('Nurturing workflow updated', 'success');
      } else {
        const created = await api.post('/crm/nurturing/workflows', form);
        setSelectedWorkflowId(created.id);
        toast('Nurturing workflow created', 'success');
      }
      setShowModal(false);
      await fetchAll(true);
    } catch (err) {
      toast(err.message || 'Failed to save workflow', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteWorkflow = async (wf) => {
    const ok = await confirm(`Delete workflow "${wf.name}" and its lead enrollments?`);
    if (!ok) return;
    try {
      await api.delete(`/crm/nurturing/workflows/${wf.id}`);
      toast('Workflow deleted', 'info');
      await fetchAll(true);
    } catch (err) {
      toast(err.message || 'Failed to delete workflow', 'error');
    }
  };

  const handleToggleWorkflowActive = async (wf) => {
    try {
      await api.put(`/crm/nurturing/workflows/${wf.id}`, { isActive: !wf.isActive });
      toast(`Workflow ${wf.isActive ? 'paused' : 'activated'}`, 'success');
      await fetchAll(true);
    } catch (err) {
      toast(err.message || 'Failed to update workflow status', 'error');
    }
  };

  const handleEnrollLeads = async (enrollAllPossible = false) => {
    if (!selectedWorkflow) return;
    if (!enrollAllPossible && selectedLeadIds.length === 0) return;
    setEnrolling(true);
    try {
      const res = await api.post(`/crm/nurturing/workflows/${selectedWorkflow.id}/enroll`, {
        leadIds: selectedLeadIds,
        enrollAllPossible
      });
      toast(`Enrolled ${res.enrolledCount || 0} lead(s) into "${selectedWorkflow.name}"`, 'success');
      setShowEnrollModal(false);
      setSelectedLeadIds([]);
      await fetchAll(true);
    } catch (err) {
      toast(err.message || 'Failed to enroll leads', 'error');
    } finally {
      setEnrolling(false);
    }
  };

  const handleExecuteNextStep = async (enrollment) => {
    setRunningId(enrollment.id);
    try {
      await api.post(`/crm/nurturing/enrollments/${enrollment.id}/advance`, {});
      toast(`Executed Step ${enrollment.currentStepOrder} for ${enrollment.leadRef?.name || 'lead'}`, 'success');
      await fetchAll(true);
    } catch (err) {
      toast(err.message || 'Failed to execute nurturing step', 'error');
    } finally {
      setRunningId('');
    }
  };

  const handleRunAllActive = async (forceAll = false) => {
    if (!selectedWorkflow) return;
    setRunningId('batch');
    try {
      const res = await api.post(`/crm/nurturing/workflows/${selectedWorkflow.id}/run-due`, { forceAll });
      if (res.processedCount > 0) {
        toast(`Executed next step for ${res.processedCount} lead(s)!`, 'success');
      } else {
        toast(res.message || 'No steps are due right now', 'info');
      }
      await fetchAll(true);
    } catch (err) {
      toast(err.message || 'Batch execution failed', 'error');
    } finally {
      setRunningId('');
    }
  };

  const handleToggleEnrollmentStatus = async (enr) => {
    const nextStatus = enr.status === 'Active' ? 'Paused' : 'Active';
    try {
      await api.put(`/crm/nurturing/enrollments/${enr.id}`, { status: nextStatus });
      toast(`Enrollment marked ${nextStatus}`, 'info');
      await fetchAll(true);
    } catch (err) {
      toast(err.message || 'Failed to update enrollment', 'error');
    }
  };

  const handleRemoveEnrollment = async (enr) => {
    const ok = await confirm(`Remove "${enr.leadRef?.name || 'lead'}" from this workflow?`);
    if (!ok) return;
    try {
      await api.delete(`/crm/nurturing/enrollments/${enr.id}`);
      toast('Lead removed from workflow', 'info');
      await fetchAll(true);
    } catch (err) {
      toast(err.message || 'Failed to remove enrollment', 'error');
    }
  };

  const updateStepField = (index, field, value) => {
    setForm((prev) => {
      const nextSteps = [...prev.steps];
      nextSteps[index] = { ...nextSteps[index], [field]: value };
      return { ...prev, steps: nextSteps };
    });
  };

  const applyTemplateToStep = (index, templateId) => {
    const tpl = templates.find((t) => t.id === templateId);
    setForm((prev) => {
      const nextSteps = [...prev.steps];
      nextSteps[index] = {
        ...nextSteps[index],
        templateId,
        subject: tpl ? tpl.subject : nextSteps[index].subject,
        body: tpl ? tpl.textBody || tpl.htmlBody || '' : nextSteps[index].body
      };
      return { ...prev, steps: nextSteps };
    });
  };

  return (
    <div className="crm-module-page page-container">
      <div className="crm-page-toolbar">
        <div>
          <h2 className="crm-page-heading">Follow-Up Sequences</h2>
          <p className="crm-page-subheading">
            Automate multi-step email outreach, follow-up calls, and stage progression for every possible lead.
          </p>
        </div>
        <div className="crm-toolbar-right">
          <button type="button" className="crm-btn-secondary" onClick={() => onNavigate('crm-leads')}>
            ← Back to Leads ({possibleLeads.length} possible)
          </button>
          <button type="button" className="crm-btn-primary" onClick={openCreateModal}>
            + Create Workflow
          </button>
        </div>
      </div>

      <div className="crm-dashboard-grid" style={{ gridTemplateColumns: 'minmax(270px, 340px) minmax(0, 1fr)' }}>
        <div className="crm-card">
          <div className="crm-card-header">
            <h3 className="crm-card-title">Workflows ({workflows.length})</h3>
          </div>
          <div className="crm-card-body">
            {loading ? (
              <div style={{ color: '#94a3b8', fontSize: '12.5px' }}>Loading workflows...</div>
            ) : workflows.length === 0 ? (
              <div style={{ color: '#94a3b8', fontSize: '12.5px', textAlign: 'center', padding: '1.5rem 0' }}>
                No nurturing workflows yet.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                {workflows.map((wf) => {
                  const active = wf.id === selectedWorkflowId;
                  const activeEnr = (wf.enrollments || []).filter((e) => e.status === 'Active').length;
                  return (
                    <div
                      key={wf.id}
                      onClick={() => setSelectedWorkflowId(wf.id)}
                      style={{
                        padding: '0.8rem',
                        borderRadius: '10px',
                        cursor: 'pointer',
                        border: `1px solid ${active ? '#2563eb' : '#e2e8f0'}`,
                        background: active ? '#eff6ff' : '#fff'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
                        <strong style={{ fontSize: '13.5px', color: '#0f172a' }}>{wf.name}</strong>
                        <span className={`crm-pill-badge ${wf.isActive ? 'green' : 'slate'}`}>
                          {wf.isActive ? 'Active' : 'Paused'}
                        </span>
                      </div>
                      {wf.description && (
                        <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '0.25rem' }}>{wf.description}</div>
                      )}
                      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginTop: '0.45rem' }}>
                        <span className="crm-pill-badge slate">{(wf.steps || []).length} steps</span>
                        <span className="crm-pill-badge">{activeEnr} active leads</span>
                        {wf.autoEnrollNewLeads && <span className="crm-pill-badge purple">Auto-Enroll</span>}
                      </div>
                      <div style={{ display: 'flex', gap: '0.6rem', marginTop: '0.55rem' }} onClick={(e) => e.stopPropagation()}>
                        <button type="button" className="crm-link-btn" style={{ fontSize: '11.5px' }} onClick={() => openEditModal(wf)}>
                          Edit Steps
                        </button>
                        <button type="button" className="crm-link-btn" style={{ fontSize: '11.5px' }} onClick={() => handleToggleWorkflowActive(wf)}>
                          {wf.isActive ? 'Pause' : 'Activate'}
                        </button>
                        <button type="button" className="crm-link-btn" style={{ fontSize: '11.5px', color: '#dc2626' }} onClick={() => handleDeleteWorkflow(wf)}>
                          Delete
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div className="crm-card">
            <div className="crm-card-header">
              <div>
                <h3 className="crm-card-title">{selectedWorkflow ? selectedWorkflow.name : 'Select a Workflow'}</h3>
                {selectedWorkflow && (
                  <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '2px' }}>
                    Tier: {selectedWorkflow.profileTierFilter || 'All'} • Source: {selectedWorkflow.sourceFilter || 'All'} • Auto-enroll: {selectedWorkflow.autoEnrollNewLeads ? 'On' : 'Off'}
                  </div>
                )}
              </div>
              {selectedWorkflow && (
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="crm-btn-secondary"
                    style={{ fontSize: '12px', padding: '0.38rem 0.75rem' }}
                    onClick={() => {
                      setSelectedLeadIds([]);
                      setLeadSearch('');
                      setShowEnrollModal(true);
                    }}
                  >
                    + Enroll Possible Leads
                  </button>
                  {(selectedWorkflow.enrollments || []).some((e) => e.status === 'Active') && (
                    <button
                      type="button"
                      className="crm-btn-primary"
                      style={{ fontSize: '12px', padding: '0.38rem 0.75rem' }}
                      disabled={runningId === 'batch'}
                      onClick={() => handleRunAllActive(true)}
                    >
                      {runningId === 'batch' ? 'Running...' : 'Run Next Step Now'}
                    </button>
                  )}
                </div>
              )}
            </div>

            {selectedWorkflow && (
              <div className="crm-card-body">
                <div style={{ display: 'flex', gap: '0.65rem', overflowX: 'auto', paddingBottom: '0.35rem' }}>
                  {(selectedWorkflow.steps || []).map((step, idx) => (
                    <div
                      key={step.id || idx}
                      style={{
                        minWidth: '210px',
                        flex: '1 1 210px',
                        padding: '0.75rem',
                        borderRadius: '10px',
                        border: '1px solid #cbd5e1',
                        background: '#f8fafc'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                        <span className="crm-pill-badge">{step.actionType}</span>
                        <span style={{ fontSize: '11px', fontWeight: 700, color: '#475569' }}>
                          {step.delayDays === 0 ? 'Immediate (Day 0)' : `+${step.delayDays} day(s)`}
                        </span>
                      </div>
                      <div style={{ fontWeight: 700, fontSize: '12.5px', color: '#0f172a' }}>
                        {step.stepOrder}. {step.title}
                      </div>
                      {step.subject && (
                        <div style={{ fontSize: '11px', color: '#475569', marginTop: '0.25rem' }}>{step.subject}</div>
                      )}
                      {step.targetStage && (
                        <div style={{ fontSize: '11px', color: '#059669', fontWeight: 600, marginTop: '0.3rem' }}>
                          → Stage: {step.targetStage}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="crm-card">
            <div className="crm-card-header">
              <h3 className="crm-card-title">
                Enrolled Leads ({selectedWorkflow ? (selectedWorkflow.enrollments || []).length : 0})
              </h3>
            </div>
            <div className="crm-table-scroll">
              <table className="crm-table">
                <thead>
                  <tr>
                    <th>Lead</th>
                    <th>Source & Stage</th>
                    <th>Progress</th>
                    <th>Status & Last Action</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {!selectedWorkflow || (selectedWorkflow.enrollments || []).length === 0 ? (
                    <tr>
                      <td colSpan="5" style={{ textAlign: 'center', padding: '2.25rem', color: '#94a3b8' }}>
                        No possible leads enrolled yet. Click "+ Enroll Possible Leads" above to start nurturing!
                      </td>
                    </tr>
                  ) : (
                    (selectedWorkflow.enrollments || []).map((enr) => {
                      const lead = enr.leadRef || {};
                      const totalSteps = (selectedWorkflow.steps || []).length || 1;
                      return (
                        <tr key={enr.id}>
                          <td>
                            <strong style={{ color: '#0f172a' }}>{lead.name || 'Lead'}</strong>
                            <div style={{ fontSize: '11px', color: '#64748b' }}>
                              {lead.companyRef?.name || lead.company || 'Individual'} {lead.email ? `• ${lead.email}` : ''}
                            </div>
                          </td>
                          <td>
                            <span className="crm-pill-badge slate">{lead.source || 'Website'}</span>
                            <span className="crm-pill-badge" style={{ marginLeft: '0.35rem' }}>{lead.stage || 'New'}</span>
                          </td>
                          <td>
                            <strong>Step {Math.min(enr.currentStepOrder, totalSteps)}</strong> / {totalSteps}
                            {enr.nextRunAt && enr.status === 'Active' && (
                              <div style={{ fontSize: '11px', color: '#64748b' }}>
                                Next: {new Date(enr.nextRunAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}
                              </div>
                            )}
                          </td>
                          <td>
                            <span
                              className={`crm-pill-badge ${
                                enr.status === 'Completed' || enr.status === 'Converted'
                                  ? 'green'
                                  : enr.status === 'Active'
                                    ? 'amber'
                                    : 'slate'
                              }`}
                            >
                              {enr.status}
                            </span>
                            {enr.lastLog && (
                              <div style={{ fontSize: '11px', color: '#475569', marginTop: '3px', maxWidth: '240px' }}>
                                {enr.lastLog}
                              </div>
                            )}
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <div style={{ display: 'inline-flex', gap: '0.35rem' }}>
                              {enr.status === 'Active' && (
                                <button
                                  type="button"
                                  className="crm-btn-primary"
                                  style={{ padding: '0.26rem 0.65rem', fontSize: '11.5px' }}
                                  disabled={runningId === enr.id}
                                  onClick={() => handleExecuteNextStep(enr)}
                                >
                                  {runningId === enr.id ? 'Running...' : 'Execute Step'}
                                </button>
                              )}
                              {(enr.status === 'Active' || enr.status === 'Paused') && (
                                <button
                                  type="button"
                                  className="crm-btn-secondary"
                                  style={{ padding: '0.26rem 0.55rem', fontSize: '11.5px' }}
                                  onClick={() => handleToggleEnrollmentStatus(enr)}
                                >
                                  {enr.status === 'Active' ? 'Pause' : 'Resume'}
                                </button>
                              )}
                              <button
                                type="button"
                                className="crm-btn-danger-ghost"
                                title="Remove from workflow"
                                onClick={() => handleRemoveEnrollment(enr)}
                              >
                                Remove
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
        </div>
      </div>

      {showModal && (
        <div {...getModalBackdropProps(() => setShowModal(false))}>
          <div className="crm-modal-card" style={{ maxWidth: '800px' }} onClick={(e) => e.stopPropagation()}>
            <div className="crm-modal-header">
              <h3 className="crm-modal-title">{editingWorkflow ? 'Edit Follow-Up Sequence' : 'Create Follow-Up Sequence'}</h3>
              <button type="button" className="crm-btn-icon-ghost" onClick={() => setShowModal(false)}>✕</button>
            </div>
            <form onSubmit={handleSaveWorkflow}>
              <div className="crm-form-grid">
                <div className="crm-form-field">
                  <label className="crm-field-label">Workflow Name *</label>
                  <input
                    className="crm-input"
                    required
                    placeholder="e.g. High Profile AI Lead Sequence"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Profile Tier Target</label>
                  <select
                    className="crm-select"
                    value={form.profileTierFilter}
                    onChange={(e) => setForm({ ...form, profileTierFilter: e.target.value })}
                  >
                    <option value="All">All Tiers</option>
                    <option value="High Profile">High Profile</option>
                    <option value="Enterprise">Enterprise</option>
                    <option value="Mid-Market">Mid-Market</option>
                    <option value="Standard">Standard</option>
                  </select>
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Acquisition Source Filter</label>
                  <select
                    className="crm-select"
                    value={form.sourceFilter}
                    onChange={(e) => setForm({ ...form, sourceFilter: e.target.value })}
                  >
                    <option value="All">All Sources</option>
                    {sources.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div className="crm-form-field" style={{ justifyContent: 'flex-end' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '12.5px', cursor: 'pointer', marginTop: '1.25rem' }}>
                    <input
                      type="checkbox"
                      checked={form.autoEnrollNewLeads}
                      onChange={(e) => setForm({ ...form, autoEnrollNewLeads: e.target.checked })}
                    />
                    Auto-enroll matching new leads on creation
                  </label>
                </div>
                <div className="crm-form-field full">
                  <label className="crm-field-label">Description</label>
                  <input
                    className="crm-input"
                    placeholder="Goal of this lead nurturing workflow..."
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                  />
                </div>
              </div>

              <div style={{ marginTop: '1rem', borderTop: '1px solid #e2e8f0', paddingTop: '0.9rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.65rem' }}>
                  <strong style={{ fontSize: '13px', color: '#0f172a' }}>Nurturing Steps ({form.steps.length})</strong>
                  <button
                    type="button"
                    className="crm-btn-secondary"
                    style={{ fontSize: '12px', padding: '0.3rem 0.7rem' }}
                    onClick={() => setForm((f) => ({ ...f, steps: [...f.steps, EMPTY_STEP(f.steps.length + 1)] }))}
                  >
                    + Add Step
                  </button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', maxHeight: '300px', overflowY: 'auto' }}>
                  {form.steps.map((step, idx) => (
                    <div key={idx} style={{ padding: '0.85rem', borderRadius: '8px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                        <strong style={{ fontSize: '12px', color: '#1d4ed8' }}>Step {idx + 1}</strong>
                        {form.steps.length > 1 && (
                          <button
                            type="button"
                            className="crm-link-btn"
                            style={{ color: '#dc2626', fontSize: '11.5px' }}
                            onClick={() =>
                              setForm((f) => ({ ...f, steps: f.steps.filter((_, sIdx) => sIdx !== idx) }))
                            }
                          >
                            Remove Step
                          </button>
                        )}
                      </div>
                      <div className="crm-form-grid">
                        <div className="crm-form-field">
                          <label className="crm-field-label">Step Title *</label>
                          <input
                            className="crm-input"
                            required
                            value={step.title}
                            onChange={(e) => updateStepField(idx, 'title', e.target.value)}
                          />
                        </div>
                        <div className="crm-form-field">
                          <label className="crm-field-label">Action Type</label>
                          <select
                            className="crm-select"
                            value={step.actionType}
                            onChange={(e) => updateStepField(idx, 'actionType', e.target.value)}
                          >
                            <option value="Email">Send Email</option>
                            <option value="Call">Schedule Call</option>
                            <option value="Task">Create Follow-up Task</option>
                            <option value="StageUpdate">Update Lead Stage</option>
                          </select>
                        </div>
                        <div className="crm-form-field">
                          <label className="crm-field-label">Wait Days Before Step</label>
                          <input
                            type="number"
                            min="0"
                            className="crm-input"
                            value={step.delayDays}
                            onChange={(e) => updateStepField(idx, 'delayDays', Number(e.target.value) || 0)}
                          />
                        </div>
                        <div className="crm-form-field">
                          <label className="crm-field-label">Move Lead to Stage</label>
                          <select
                            className="crm-select"
                            value={step.targetStage}
                            onChange={(e) => updateStepField(idx, 'targetStage', e.target.value)}
                          >
                            <option value="">-- Keep Current Stage --</option>
                            {stages.filter((s) => s !== 'Converted' && s !== 'Lost').map((s) => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          </select>
                        </div>
                        {step.actionType === 'Email' && (
                          <div className="crm-form-field full">
                            <label className="crm-field-label">Load Email Template (optional)</label>
                            <select
                              className="crm-select"
                              value={step.templateId}
                              onChange={(e) => applyTemplateToStep(idx, e.target.value)}
                            >
                              <option value="">-- Write Custom Message Below --</option>
                              {templates.map((t) => (
                                <option key={t.id} value={t.id}>{t.name}</option>
                              ))}
                            </select>
                          </div>
                        )}
                        <div className="crm-form-field full">
                          <label className="crm-field-label">Subject / Task Heading</label>
                          <input
                            className="crm-input"
                            placeholder="Supports {{name}} and {{company}}"
                            value={step.subject}
                            onChange={(e) => updateStepField(idx, 'subject', e.target.value)}
                          />
                        </div>
                        <div className="crm-form-field full">
                          <label className="crm-field-label">Email Content / Task Instructions</label>
                          <textarea
                            className="crm-textarea"
                            style={{ minHeight: '75px' }}
                            value={step.body}
                            onChange={(e) => updateStepField(idx, 'body', e.target.value)}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="crm-modal-actions">
                <button type="button" className="crm-btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
                <button type="submit" className="crm-btn-primary" disabled={saving}>
                  {saving ? 'Saving...' : editingWorkflow ? 'Save Workflow' : 'Create Workflow'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showEnrollModal && selectedWorkflow && (
        <div {...getModalBackdropProps(() => setShowEnrollModal(false))}>
          <div className="crm-modal-card" style={{ maxWidth: '640px' }} onClick={(e) => e.stopPropagation()}>
            <div className="crm-modal-header">
              <h3 className="crm-modal-title">Enroll Possible Leads in "{selectedWorkflow.name}"</h3>
              <button type="button" className="crm-btn-icon-ghost" onClick={() => setShowEnrollModal(false)}>✕</button>
            </div>
            <div style={{ display: 'flex', gap: '0.6rem', marginBottom: '0.75rem', alignItems: 'center' }}>
              <input
                className="crm-input"
                placeholder="Search possible leads by name, company, or source..."
                value={leadSearch}
                onChange={(e) => setLeadSearch(e.target.value)}
              />
              <button
                type="button"
                className="crm-btn-secondary"
                style={{ whiteSpace: 'nowrap' }}
                disabled={enrolling}
                onClick={() => handleEnrollLeads(true)}
              >
                Enroll All Possible ({possibleLeads.length})
              </button>
            </div>
            <div style={{ maxHeight: '300px', overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '0.5rem' }}>
              {possibleLeads
                .filter((l) => {
                  const q = leadSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    (l.name || '').toLowerCase().includes(q) ||
                    (l.company || '').toLowerCase().includes(q) ||
                    (l.source || '').toLowerCase().includes(q)
                  );
                })
                .map((lead) => {
                  const already = enrolledLeadIdsSet.has(lead.id);
                  const checked = selectedLeadIds.includes(lead.id);
                  return (
                    <label
                      key={lead.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.6rem',
                        padding: '0.5rem',
                        borderRadius: '6px',
                        cursor: 'pointer',
                        background: checked ? '#eff6ff' : 'transparent'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedLeadIds((prev) =>
                              prev.includes(lead.id) ? prev.filter((id) => id !== lead.id) : [...prev, lead.id]
                            )
                          }
                        />
                        <div>
                          <strong style={{ fontSize: '13px', color: '#0f172a' }}>{lead.name}</strong>
                          <div style={{ fontSize: '11px', color: '#64748b' }}>
                            {lead.companyRef?.name || lead.company || 'Individual'} • {lead.source || 'Website'} • {lead.stage || 'New'}
                          </div>
                        </div>
                      </div>
                      {already && <span className="crm-pill-badge green">Already enrolled</span>}
                    </label>
                  );
                })}
            </div>
            <div className="crm-modal-actions">
              <button type="button" className="crm-btn-secondary" onClick={() => setShowEnrollModal(false)}>Cancel</button>
              <button
                type="button"
                className="crm-btn-primary"
                disabled={enrolling || selectedLeadIds.length === 0}
                onClick={() => handleEnrollLeads(false)}
              >
                {enrolling ? 'Enrolling...' : `Enroll Selected (${selectedLeadIds.length})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
