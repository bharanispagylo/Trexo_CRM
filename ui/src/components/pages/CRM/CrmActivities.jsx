import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import { getModalBackdropProps } from './crmModalUtils';
import './CrmModule.css';

const ACTIVITY_TYPES = ['All', 'Call', 'Meeting', 'Task', 'Note'];

const EMPTY_ACTIVITY = {
  type: 'Call',
  subject: '',
  description: '',
  dueDate: '',
  leadId: '',
  contactId: '',
  companyId: '',
  completed: false
};

export default function CrmActivities({ isActive = true }) {
  const [activities, setActivities] = useState([]);
  const [leads, setLeads] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [loading, setLoading] = useState(true);

  const [typeFilter, setTypeFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');

  const [showModal, setShowModal] = useState(false);
  const [editingActivity, setEditingActivity] = useState(null);
  const [form, setForm] = useState(EMPTY_ACTIVITY);
  const [saving, setSaving] = useState(false);

  const { confirm, toast } = useAlert();

  const fetchAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [actRes, leadsRes, contactsRes, compRes] = await Promise.all([
        api.get('/crm/activities'),
        api.get('/crm/leads').catch(() => []),
        api.get('/crm/contacts').catch(() => []),
        api.get('/crm/companies').catch(() => [])
      ]);
      setActivities(Array.isArray(actRes) ? actRes : []);
      if (Array.isArray(leadsRes)) setLeads(leadsRes);
      if (Array.isArray(contactsRes)) setContacts(contactsRes);
      if (Array.isArray(compRes)) setCompanies(compRes);
    } catch (err) {
      console.error('Failed to load CRM activities:', err);
      if (!silent) toast(err.message || 'Failed to load activities', 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchAll(false);
  }, [fetchAll]);

  useAutoRefresh(() => fetchAll(true), isActive, ['/crm']);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activities.filter((act) => {
      if (typeFilter !== 'All' && act.type !== typeFilter) return false;
      if (statusFilter === 'Open' && act.completed) return false;
      if (statusFilter === 'Completed' && !act.completed) return false;
      if (!q) return true;
      return (
        (act.subject || '').toLowerCase().includes(q) ||
        (act.description || '').toLowerCase().includes(q) ||
        (act.leadRef?.name || '').toLowerCase().includes(q) ||
        (act.contactRef?.name || '').toLowerCase().includes(q) ||
        (act.companyRef?.name || '').toLowerCase().includes(q)
      );
    });
  }, [activities, typeFilter, statusFilter, searchQuery]);

  const openCreate = () => {
    setEditingActivity(null);
    setForm(EMPTY_ACTIVITY);
    setShowModal(true);
  };

  const openEdit = (act) => {
    setEditingActivity(act);
    setForm({
      type: act.type || 'Note',
      subject: act.subject || '',
      description: act.description || '',
      dueDate: act.dueDate ? act.dueDate.substring(0, 10) : '',
      leadId: act.leadId || '',
      contactId: act.contactId || '',
      companyId: act.companyId || '',
      completed: Boolean(act.completed)
    });
    setShowModal(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.subject.trim()) {
      toast('Subject is required', 'warning');
      return;
    }
    setSaving(true);
    try {
      if (editingActivity) {
        const updated = await api.put(`/crm/activities/${editingActivity.id}`, form);
        setActivities((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
        toast('Activity updated', 'success');
      } else {
        const created = await api.post('/crm/activities', form);
        setActivities((prev) => [created, ...prev]);
        toast('Activity logged', 'success');
      }
      setShowModal(false);
    } catch (err) {
      toast(err.message || 'Failed to save activity', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleComplete = async (act) => {
    try {
      const updated = await api.put(`/crm/activities/${act.id}`, { completed: !act.completed });
      setActivities((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
    } catch (err) {
      toast(err.message || 'Failed to update activity', 'error');
    }
  };

  const handleDelete = async (act) => {
    const ok = await confirm(`Delete activity "${act.subject}"?`);
    if (!ok) return;
    try {
      await api.delete(`/crm/activities/${act.id}`);
      setActivities((prev) => prev.filter((a) => a.id !== act.id));
      toast('Activity deleted', 'info');
    } catch (err) {
      toast(err.message || 'Failed to delete activity', 'error');
    }
  };

  return (
    <div className="crm-module-page page-container">
      <div className="crm-tabs-strip">
        {ACTIVITY_TYPES.map((t) => (
          <button
            key={t}
            type="button"
            className={`crm-tab-btn ${typeFilter === t ? 'active' : ''}`}
            onClick={() => setTypeFilter(t)}
          >
            {t}
          </button>
        ))}
      </div>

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
              placeholder="Search activities..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <select className="crm-filter-select saas-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="All">All Statuses</option>
            <option value="Open">Open</option>
            <option value="Completed">Completed</option>
          </select>
        </div>
        <div className="crm-toolbar-right">
          <button type="button" className="crm-btn-primary" onClick={openCreate}>
            + Log Activity
          </button>
        </div>
      </div>

      <div className="crm-card">
        <div className="crm-table-scroll">
          <table className="crm-table">
            <thead>
              <tr>
                <th>Type</th>
                <th>Subject & Details</th>
                <th>Related Record</th>
                <th>Due Date</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="6" style={{ textAlign: 'center', padding: '2.5rem', color: '#94a3b8' }}>
                    Loading activities...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan="6" style={{ textAlign: 'center', padding: '2.5rem', color: '#94a3b8' }}>
                    No activities logged yet.
                  </td>
                </tr>
              ) : (
                filtered.map((act) => (
                  <tr key={act.id}>
                    <td>
                      <span className={`crm-pill-badge ${act.type === 'Call' ? '' : act.type === 'Meeting' ? 'purple' : act.type === 'Task' ? 'amber' : 'slate'}`}>
                        {act.type}
                      </span>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600, color: '#0f172a' }}>{act.subject}</div>
                      {act.description && <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '2px' }}>{act.description}</div>}
                    </td>
                    <td>
                      {act.leadRef && <div>Lead: {act.leadRef.name}</div>}
                      {act.contactRef && <div>Contact: {act.contactRef.name}</div>}
                      {act.companyRef && <div>Company: {act.companyRef.name}</div>}
                      {!act.leadRef && !act.contactRef && !act.companyRef && '—'}
                    </td>
                    <td>{act.dueDate ? new Date(act.dueDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}</td>
                    <td>
                      <button
                        type="button"
                        onClick={() => handleToggleComplete(act)}
                        className={`crm-pill-badge ${act.completed ? 'green' : 'amber'}`}
                        style={{ border: 'none', cursor: 'pointer' }}
                        title="Click to toggle Completed / Open"
                      >
                        {act.completed ? 'Completed' : 'Open'}
                      </button>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: '0.35rem' }}>
                        <button type="button" className="crm-btn-icon-ghost" title="Edit" onClick={() => openEdit(act)}>
                          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                          </svg>
                        </button>
                        <button type="button" className="crm-btn-danger-ghost" title="Delete" onClick={() => handleDelete(act)}>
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
        <div {...getModalBackdropProps(() => setShowModal(false))}>
          <div className="crm-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="crm-modal-header">
              <h3 className="crm-modal-title">{editingActivity ? 'Edit Activity' : 'Log Activity'}</h3>
              <button type="button" className="crm-btn-icon-ghost" onClick={() => setShowModal(false)}>✕</button>
            </div>
            <form onSubmit={handleSave}>
              <div className="crm-form-grid">
                <div className="crm-form-field">
                  <label className="crm-field-label">Type *</label>
                  <select className="crm-select" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                    <option value="Call">Call</option>
                    <option value="Meeting">Meeting</option>
                    <option value="Task">Task</option>
                    <option value="Note">Note</option>
                  </select>
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Due Date</label>
                  <input type="date" className="crm-input" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
                </div>
                <div className="crm-form-field full">
                  <label className="crm-field-label">Subject *</label>
                  <input className="crm-input" required value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Related Lead</label>
                  <select className="crm-select" value={form.leadId} onChange={(e) => setForm({ ...form, leadId: e.target.value })}>
                    <option value="">-- Optional Lead --</option>
                    {leads.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Related Contact</label>
                  <select className="crm-select" value={form.contactId} onChange={(e) => setForm({ ...form, contactId: e.target.value })}>
                    <option value="">-- Optional Contact --</option>
                    {contacts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div className="crm-form-field full">
                  <label className="crm-field-label">Related Company</label>
                  <select className="crm-select" value={form.companyId} onChange={(e) => setForm({ ...form, companyId: e.target.value })}>
                    <option value="">-- Optional Company --</option>
                    {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div className="crm-form-field full">
                  <label className="crm-field-label">Description</label>
                  <textarea className="crm-textarea" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
                </div>
                <div className="crm-form-field full">
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', fontSize: '12.5px', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={form.completed}
                      onChange={(e) => setForm({ ...form, completed: e.target.checked })}
                    />
                    Mark as completed
                  </label>
                </div>
              </div>
              <div className="crm-modal-actions">
                <button type="button" className="crm-btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
                <button type="submit" className="crm-btn-primary" disabled={saving}>
                  {saving ? 'Saving...' : editingActivity ? 'Save Changes' : 'Log Activity'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
