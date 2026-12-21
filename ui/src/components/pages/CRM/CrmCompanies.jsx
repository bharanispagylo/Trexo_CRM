import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import CrmCustomFieldsInput from './CrmCustomFieldsInput';
import CrmCardScannerModal from './CrmCardScannerModal';
import './CrmModule.css';

const EMPTY_COMPANY = {
  name: '',
  industry: '',
  website: '',
  phone: '',
  email: '',
  city: '',
  country: '',
  size: '',
  address: '',
  notes: '',
  customFields: {}
};

export default function CrmCompanies({ isActive = true }) {
  const [companies, setCompanies] = useState([]);
  const [customFields, setCustomFields] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  const [showModal, setShowModal] = useState(false);
  const [editingCompany, setEditingCompany] = useState(null);
  const [form, setForm] = useState(EMPTY_COMPANY);
  const [saving, setSaving] = useState(false);
  const [detailCompany, setDetailCompany] = useState(null);
  const [showCardScanner, setShowCardScanner] = useState(false);

  const { confirm, toast } = useAlert();

  const fetchAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [compRes, cfRes] = await Promise.all([
        api.get('/crm/companies'),
        api.get('/crm/custom-fields?entityType=Company').catch(() => [])
      ]);
      setCompanies(Array.isArray(compRes) ? compRes : []);
      if (Array.isArray(cfRes)) setCustomFields(cfRes);
    } catch (err) {
      console.error('Failed to load CRM companies:', err);
      if (!silent) toast(err.message || 'Failed to load companies', 'error');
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
    if (!q) return companies;
    return companies.filter((c) =>
      (c.name || '').toLowerCase().includes(q) ||
      (c.industry || '').toLowerCase().includes(q) ||
      (c.email || '').toLowerCase().includes(q) ||
      (c.city || '').toLowerCase().includes(q)
    );
  }, [companies, searchQuery]);

  const openCreate = () => {
    setEditingCompany(null);
    setForm(EMPTY_COMPANY);
    setShowModal(true);
  };

  const openEdit = (comp) => {
    setEditingCompany(comp);
    setForm({
      name: comp.name || '',
      industry: comp.industry || '',
      website: comp.website || '',
      phone: comp.phone || '',
      email: comp.email || '',
      city: comp.city || '',
      country: comp.country || '',
      size: comp.size || '',
      address: comp.address || '',
      notes: comp.notes || '',
      customFields: comp.customFields || {}
    });
    setShowModal(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast('Company name is required', 'warning');
      return;
    }
    setSaving(true);
    try {
      if (editingCompany) {
        const updated = await api.put(`/crm/companies/${editingCompany.id}`, form);
        setCompanies((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
        if (detailCompany?.id === updated.id) setDetailCompany(updated);
        toast('Company updated', 'success');
      } else {
        const created = await api.post('/crm/companies', form);
        setCompanies((prev) => [created, ...prev]);
        toast('Company created', 'success');
      }
      setShowModal(false);
    } catch (err) {
      toast(err.message || 'Failed to save company', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (comp) => {
    const ok = await confirm(`Delete company "${comp.name}"?`);
    if (!ok) return;
    try {
      await api.delete(`/crm/companies/${comp.id}`);
      setCompanies((prev) => prev.filter((c) => c.id !== comp.id));
      if (detailCompany?.id === comp.id) setDetailCompany(null);
      toast('Company deleted', 'info');
    } catch (err) {
      toast(err.message || 'Failed to delete company', 'error');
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
              placeholder="Search companies..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>
        <div className="crm-toolbar-right">
          <button type="button" className="crm-btn-secondary" onClick={() => setShowCardScanner(true)}>
            Scan Visiting Card
          </button>
          <button type="button" className="crm-btn-primary" onClick={openCreate}>
            + Add Company
          </button>
        </div>
      </div>

      <div className="crm-card">
        <div className="crm-table-scroll">
          <table className="crm-table">
            <thead>
              <tr>
                <th>Organisation Name</th>
                <th>Industry</th>
                <th>Email / Phone</th>
                <th>Location</th>
                <th>Contacts</th>
                <th>Leads</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="7" style={{ textAlign: 'center', padding: '2.5rem', color: '#94a3b8' }}>
                    Loading companies...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan="7" style={{ textAlign: 'center', padding: '2.5rem', color: '#94a3b8' }}>
                    No companies added yet.
                  </td>
                </tr>
              ) : (
                filtered.map((comp) => (
                  <tr key={comp.id}>
                    <td>
                      <button type="button" className="crm-link-btn" onClick={() => setDetailCompany(comp)}>
                        {comp.name}
                      </button>
                      {comp.website && <div style={{ fontSize: '11px', color: '#64748b' }}>{comp.website}</div>}
                    </td>
                    <td>{comp.industry || '—'}</td>
                    <td>
                      <div>{comp.email || '—'}</div>
                      {comp.phone && <div style={{ fontSize: '11px', color: '#64748b' }}>{comp.phone}</div>}
                    </td>
                    <td>{[comp.city, comp.country].filter(Boolean).join(', ') || '—'}</td>
                    <td><span className="crm-pill-badge">{comp._count?.contacts ?? (comp.contacts?.length || 0)}</span></td>
                    <td><span className="crm-pill-badge slate">{comp._count?.leads ?? (comp.leads?.length || 0)}</span></td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: '0.35rem' }}>
                        <button type="button" className="crm-btn-icon-ghost" title="Edit" onClick={() => openEdit(comp)}>
                          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                          </svg>
                        </button>
                        <button type="button" className="crm-btn-danger-ghost" title="Delete" onClick={() => handleDelete(comp)}>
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
              <h3 className="crm-modal-title">{editingCompany ? 'Edit Company' : 'Create Company'}</h3>
              <button type="button" className="crm-btn-icon-ghost" onClick={() => setShowModal(false)}>✕</button>
            </div>
            <form onSubmit={handleSave}>
              <div className="crm-form-grid">
                <div className="crm-form-field">
                  <label className="crm-field-label">Organisation Name *</label>
                  <input className="crm-input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Industry</label>
                  <input className="crm-input" value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })} />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Website</label>
                  <input className="crm-input" placeholder="https://..." value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Company Size</label>
                  <input className="crm-input" placeholder="e.g. 10-50 employees" value={form.size} onChange={(e) => setForm({ ...form, size: e.target.value })} />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Email</label>
                  <input type="email" className="crm-input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Phone</label>
                  <input className="crm-input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">City</label>
                  <input className="crm-input" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Country</label>
                  <input className="crm-input" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} />
                </div>
                <div className="crm-form-field full">
                  <label className="crm-field-label">Address</label>
                  <input className="crm-input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
                </div>
                <CrmCustomFieldsInput
                  fields={customFields}
                  values={form.customFields}
                  onChange={(cfVals) => setForm({ ...form, customFields: cfVals })}
                />
                <div className="crm-form-field full">
                  <label className="crm-field-label">Notes</label>
                  <textarea className="crm-textarea" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
                </div>
              </div>
              <div className="crm-modal-actions">
                <button type="button" className="crm-btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
                <button type="submit" className="crm-btn-primary" disabled={saving}>
                  {saving ? 'Saving...' : editingCompany ? 'Save Changes' : 'Create Company'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {detailCompany && (
        <div className="crm-modal-backdrop" onClick={() => setDetailCompany(null)}>
          <div className="crm-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="crm-modal-header">
              <div>
                <h3 className="crm-modal-title">{detailCompany.name}</h3>
                <div style={{ fontSize: '12px', color: '#64748b' }}>
                  {detailCompany.industry || 'No industry'} • {[detailCompany.city, detailCompany.country].filter(Boolean).join(', ') || 'No location'}
                </div>
              </div>
              <button type="button" className="crm-btn-icon-ghost" onClick={() => setDetailCompany(null)}>✕</button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1rem' }}>
              <div className="crm-card" style={{ padding: '0.85rem' }}>
                <div style={{ fontWeight: 700, fontSize: '12.5px', marginBottom: '0.5rem' }}>
                  Contacts ({detailCompany.contacts?.length || 0})
                </div>
                {!detailCompany.contacts || detailCompany.contacts.length === 0 ? (
                  <div style={{ color: '#94a3b8', fontSize: '12px' }}>No contacts linked.</div>
                ) : (
                  detailCompany.contacts.map((c) => (
                    <div key={c.id} style={{ fontSize: '12px', padding: '0.25rem 0', borderBottom: '1px solid #f1f5f9' }}>
                      <strong>{c.name}</strong> {c.designation ? `• ${c.designation}` : ''}
                    </div>
                  ))
                )}
              </div>
              <div className="crm-card" style={{ padding: '0.85rem' }}>
                <div style={{ fontWeight: 700, fontSize: '12.5px', marginBottom: '0.5rem' }}>
                  Leads ({detailCompany.leads?.length || 0})
                </div>
                {!detailCompany.leads || detailCompany.leads.length === 0 ? (
                  <div style={{ color: '#94a3b8', fontSize: '12px' }}>No leads linked.</div>
                ) : (
                  detailCompany.leads.map((l) => (
                    <div key={l.id} style={{ fontSize: '12px', padding: '0.25rem 0', borderBottom: '1px solid #f1f5f9' }}>
                      <strong>{l.name}</strong> • <span className="crm-pill-badge">{l.stage || 'New'}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <h4 style={{ margin: '0 0 0.5rem 0', fontSize: '13px' }}>Company Activities</h4>
            {!detailCompany.activities || detailCompany.activities.length === 0 ? (
              <div style={{ color: '#94a3b8', fontSize: '12px' }}>No activities recorded for this company.</div>
            ) : (
              <div className="crm-timeline">
                {detailCompany.activities.map((a) => (
                  <div key={a.id} className="crm-timeline-item">
                    <div className="crm-timeline-top">
                      <span className="crm-timeline-subject">
                        <span className="crm-pill-badge" style={{ marginRight: '0.45rem' }}>{a.type}</span>
                        {a.subject}
                      </span>
                      <span className="crm-timeline-date">
                        {a.createdAt ? new Date(a.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : ''}
                      </span>
                    </div>
                    {a.description && <div className="crm-timeline-desc">{a.description}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <CrmCardScannerModal
        isOpen={showCardScanner}
        onClose={() => setShowCardScanner(false)}
        targetLabel="Company"
        onApply={(parsed) => {
          const extraNotes = [
            parsed.name ? `Contact Person: ${parsed.name}` : '',
            parsed.designation ? `Designation: ${parsed.designation}` : '',
            parsed.alternatePhone ? `Alt Phone: ${parsed.alternatePhone}` : ''
          ]
            .filter(Boolean)
            .join('\n');
          setEditingCompany(null);
          setForm({
            ...EMPTY_COMPANY,
            name: parsed.company || parsed.name || '',
            email: parsed.email || '',
            phone: parsed.phone || '',
            website: parsed.website || '',
            address: parsed.address || '',
            notes: extraNotes
          });
          setShowModal(true);
        }}
      />
    </div>
  );
}
