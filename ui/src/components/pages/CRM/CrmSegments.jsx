import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import { getModalBackdropProps } from './crmModalUtils';
import './CrmModule.css';

const EMPTY_SEGMENT = {
  name: '',
  description: '',
  targetEntity: 'Leads',
  profileTier: '',
  requirementKeyword: '',
  stageFilter: '',
  sourceFilter: '',
  tagFilter: ''
};

export default function CrmSegments({ isActive = true, onNavigate }) {
  const [segments, setSegments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingSegment, setEditingSegment] = useState(null);
  const [form, setForm] = useState(EMPTY_SEGMENT);
  const [saving, setSaving] = useState(false);

  const [previewData, setPreviewData] = useState(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  const { confirm, toast } = useAlert();

  const fetchSegments = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.get('/crm/segments');
      setSegments(Array.isArray(res) ? res : []);
    } catch (err) {
      if (!silent) toast(err.message || 'Failed to load segments', 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchSegments(false);
  }, [fetchSegments]);

  useAutoRefresh(() => fetchSegments(true), isActive, ['/crm']);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      if (editingSegment) {
        const updated = await api.put(`/crm/segments/${editingSegment.id}`, form);
        setSegments((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
        toast('Segment updated', 'success');
      } else {
        const created = await api.post('/crm/segments', form);
        setSegments((prev) => [created, ...prev]);
        toast('Segment created', 'success');
      }
      setShowModal(false);
    } catch (err) {
      toast(err.message || 'Failed to save segment', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (seg) => {
    const ok = await confirm(`Delete segment "${seg.name}"?`);
    if (!ok) return;
    try {
      await api.delete(`/crm/segments/${seg.id}`);
      setSegments((prev) => prev.filter((s) => s.id !== seg.id));
      toast('Segment deleted', 'info');
    } catch (err) {
      toast(err.message || 'Failed to delete segment', 'error');
    }
  };

  const handlePreviewMembers = async (seg) => {
    setLoadingPreview(true);
    try {
      const res = await api.get(`/crm/segments/${seg.id}/members`);
      setPreviewData(res);
    } catch (err) {
      toast(err.message || 'Failed to load matching leads & contacts', 'error');
    } finally {
      setLoadingPreview(false);
    }
  };

  return (
    <div className="crm-module-page page-container">
      <div className="crm-page-toolbar">
        <div>
          <h2 className="crm-page-heading">Audience Segments</h2>
          <p className="crm-page-subheading">
            Divide leads and contacts into dynamic segments by Profile Tier (e.g. High Profile), Requirement, Stage, or Source for targeted campaigns.
          </p>
        </div>
        <div className="crm-toolbar-right">
          <button type="button" className="crm-btn-secondary" onClick={() => onNavigate('crm-campaigns')}>
            Send Campaign to Segment →
          </button>
          <button
            type="button"
            className="crm-btn-primary"
            onClick={() => {
              setEditingSegment(null);
              setForm(EMPTY_SEGMENT);
              setShowModal(true);
            }}
          >
            + Create Segment
          </button>
        </div>
      </div>

      <div className="crm-card">
        <div className="crm-table-scroll">
          <table className="crm-table">
            <thead>
              <tr>
                <th>Segment Name</th>
                <th>Target</th>
                <th>Rules / Filters</th>
                <th>Matching Leads & Contacts</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="5" style={{ textAlign: 'center', padding: '2.5rem', color: '#94a3b8' }}>
                    Loading segments...
                  </td>
                </tr>
              ) : segments.length === 0 ? (
                <tr>
                  <td colSpan="5" style={{ textAlign: 'center', padding: '2.5rem', color: '#94a3b8' }}>
                    No segments created yet.
                  </td>
                </tr>
              ) : (
                segments.map((seg) => (
                  <tr key={seg.id}>
                    <td>
                      <strong style={{ color: '#0f172a' }}>{seg.name}</strong>
                      {seg.description && <div style={{ fontSize: '11.5px', color: '#64748b' }}>{seg.description}</div>}
                    </td>
                    <td>
                      <span className="crm-pill-badge">{seg.targetEntity || 'Both'}</span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                        {seg.profileTier && <span className="crm-pill-badge purple">Profile: {seg.profileTier}</span>}
                        {seg.requirementKeyword && (
                          <span className="crm-pill-badge amber">Req: {seg.requirementKeyword}</span>
                        )}
                        {seg.stageFilter && <span className="crm-pill-badge slate">Stage: {seg.stageFilter}</span>}
                        {seg.sourceFilter && <span className="crm-pill-badge slate">Source: {seg.sourceFilter}</span>}
                        {seg.tagFilter && <span className="crm-pill-badge green">Tag: {seg.tagFilter}</span>}
                        {!seg.profileTier && !seg.requirementKeyword && !seg.stageFilter && !seg.sourceFilter && !seg.tagFilter && (
                          <span style={{ fontSize: '11.5px', color: '#94a3b8' }}>All records</span>
                        )}
                      </div>
                    </td>
                    <td>
                      <strong>{seg.matchCount ?? 0}</strong> total ({seg.emailableCount ?? 0} with email)
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: '0.4rem' }}>
                        <button
                          type="button"
                          className="crm-btn-secondary"
                          style={{ padding: '0.26rem 0.6rem', fontSize: '11.5px' }}
                          onClick={() => handlePreviewMembers(seg)}
                        >
                          View Members
                        </button>
                        <button
                          type="button"
                          className="crm-btn-icon-ghost"
                          title="Edit Segment"
                          onClick={() => {
                            setEditingSegment(seg);
                            setForm({
                              name: seg.name || '',
                              description: seg.description || '',
                              targetEntity: seg.targetEntity || 'Leads',
                              profileTier: seg.profileTier || '',
                              requirementKeyword: seg.requirementKeyword || '',
                              stageFilter: seg.stageFilter || '',
                              sourceFilter: seg.sourceFilter || '',
                              tagFilter: seg.tagFilter || ''
                            });
                            setShowModal(true);
                          }}
                        >
                          ✎
                        </button>
                        <button
                          type="button"
                          className="crm-btn-danger-ghost"
                          title="Delete Segment"
                          onClick={() => handleDelete(seg)}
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
          <div className="crm-modal-card" style={{ maxWidth: '620px' }} onClick={(e) => e.stopPropagation()}>
            <div className="crm-modal-header">
              <h3 className="crm-modal-title">{editingSegment ? 'Edit Segment' : 'Create Segment'}</h3>
              <button type="button" className="crm-btn-icon-ghost" onClick={() => setShowModal(false)}>✕</button>
            </div>
            <form onSubmit={handleSave}>
              <div className="crm-form-grid">
                <div className="crm-form-field">
                  <label className="crm-field-label">Segment Name *</label>
                  <input
                    className="crm-input"
                    required
                    placeholder="e.g. High Profile - App Dev"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Audience Scope</label>
                  <select
                    className="crm-select"
                    value={form.targetEntity}
                    onChange={(e) => setForm({ ...form, targetEntity: e.target.value })}
                  >
                    <option value="Both">Both Leads & Contacts</option>
                    <option value="Leads">Leads Only</option>
                    <option value="Contacts">Contacts Only</option>
                  </select>
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Profile Tier Filter</label>
                  <select
                    className="crm-select"
                    value={form.profileTier}
                    onChange={(e) => setForm({ ...form, profileTier: e.target.value })}
                  >
                    <option value="">Any Profile Tier</option>
                    <option value="High Profile">High Profile</option>
                    <option value="Enterprise">Enterprise</option>
                    <option value="Mid-Market">Mid-Market</option>
                    <option value="Standard">Standard</option>
                  </select>
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Requirement / Interest Keyword</label>
                  <input
                    className="crm-input"
                    placeholder="e.g. CRM, Website, SEO, Mobile App"
                    value={form.requirementKeyword}
                    onChange={(e) => setForm({ ...form, requirementKeyword: e.target.value })}
                  />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Lead Stage</label>
                  <select
                    className="crm-select"
                    value={form.stageFilter}
                    onChange={(e) => setForm({ ...form, stageFilter: e.target.value })}
                  >
                    <option value="">Any Stage</option>
                    <option value="New">New</option>
                    <option value="Contacted">Contacted</option>
                    <option value="Qualified">Qualified</option>
                    <option value="Proposal Sent">Proposal Sent</option>
                    <option value="Converted">Converted</option>
                  </select>
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Lead Source</label>
                  <input
                    className="crm-input"
                    placeholder="e.g. Website, Referral"
                    value={form.sourceFilter}
                    onChange={(e) => setForm({ ...form, sourceFilter: e.target.value })}
                  />
                </div>
                <div className="crm-form-field full">
                  <label className="crm-field-label">Tag Filter</label>
                  <input
                    className="crm-input"
                    placeholder="e.g. VIP, Customer, Hot"
                    value={form.tagFilter}
                    onChange={(e) => setForm({ ...form, tagFilter: e.target.value })}
                  />
                </div>
                <div className="crm-form-field full">
                  <label className="crm-field-label">Description</label>
                  <input
                    className="crm-input"
                    placeholder="Short note describing who this segment targets"
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                  />
                </div>
              </div>
              <div className="crm-modal-actions">
                <button type="button" className="crm-btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
                <button type="submit" className="crm-btn-primary" disabled={saving}>
                  {saving ? 'Saving...' : editingSegment ? 'Save Segment' : 'Create Segment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {(previewData || loadingPreview) && (
        <div {...getModalBackdropProps(() => setPreviewData(null))}>
          <div className="crm-modal-card" style={{ maxWidth: '720px' }} onClick={(e) => e.stopPropagation()}>
            <div className="crm-modal-header">
              <h3 className="crm-modal-title">
                {loadingPreview ? 'Evaluating Segment...' : `${previewData.segment.name} (${previewData.members.length} matched)`}
              </h3>
              <button type="button" className="crm-btn-icon-ghost" onClick={() => setPreviewData(null)}>✕</button>
            </div>
            {previewData && (
              <div className="crm-table-scroll" style={{ maxHeight: '380px' }}>
                <table className="crm-table">
                  <thead>
                    <tr>
                      <th>Type</th>
                      <th>Name</th>
                      <th>Company</th>
                      <th>Email</th>
                      <th>Profile / Requirement</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewData.members.length === 0 ? (
                      <tr>
                        <td colSpan="5" style={{ textAlign: 'center', padding: '1.5rem', color: '#94a3b8' }}>
                          No Leads or Contacts match these segment rules yet.
                        </td>
                      </tr>
                    ) : (
                      previewData.members.map((m) => (
                        <tr key={`${m.entityType}-${m.id}`}>
                          <td><span className="crm-pill-badge slate">{m.entityType}</span></td>
                          <td><strong>{m.name}</strong></td>
                          <td>{m.company || '—'}</td>
                          <td>{m.email || '—'}</td>
                          <td>{m.profileTier || (m.tags || []).join(', ') || m.requirement || '—'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
