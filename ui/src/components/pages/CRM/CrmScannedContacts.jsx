import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import CrmCardScannerModal from './CrmCardScannerModal';
import './CrmModule.css';

export default function CrmScannedContacts({ isActive = true, onNavigate }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [showScanner, setShowScanner] = useState(false);

  const [editingItem, setEditingItem] = useState(null);
  const [editForm, setEditForm] = useState({
    name: '',
    company: '',
    designation: '',
    email: '',
    phone: '',
    alternatePhone: '',
    website: '',
    address: '',
    notes: ''
  });
  const [savingEdit, setSavingEdit] = useState(false);
  const [promotingId, setPromotingId] = useState('');

  const { confirm, toast } = useAlert();

  const fetchAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.get('/crm/scanned-contacts');
      setItems(Array.isArray(res) ? res : []);
    } catch (err) {
      if (!silent) toast(err.message || 'Failed to load scanned contacts', 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchAll(false);
  }, [fetchAll]);

  useAutoRefresh(() => fetchAll(true), isActive, ['/crm']);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== 'All' && (item.status || 'Pending') !== statusFilter) return false;
      if (!q) return true;
      return (
        (item.name || '').toLowerCase().includes(q) ||
        (item.company || '').toLowerCase().includes(q) ||
        (item.email || '').toLowerCase().includes(q) ||
        (item.phone || '').toLowerCase().includes(q) ||
        (item.designation || '').toLowerCase().includes(q)
      );
    });
  }, [items, statusFilter, searchQuery]);

  const openEditModal = (item) => {
    setEditingItem(item);
    setEditForm({
      name: item.name || '',
      company: item.company || '',
      designation: item.designation || '',
      email: item.email || '',
      phone: item.phone || '',
      alternatePhone: item.alternatePhone || '',
      website: item.website || '',
      address: item.address || '',
      notes: item.notes || ''
    });
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingItem) return;
    setSavingEdit(true);
    try {
      const updated = await api.put(`/crm/scanned-contacts/${editingItem.id}`, editForm);
      setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
      toast('Scanned contact updated', 'success');
      setEditingItem(null);
    } catch (err) {
      toast(err.message || 'Failed to update scanned contact', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handlePromote = async (item, target) => {
    setPromotingId(`${item.id}-${target}`);
    try {
      const res = await api.post(`/crm/scanned-contacts/${item.id}/promote`, { target });
      if (res?.scannedContact) {
        setItems((prev) => prev.map((it) => (it.id === res.scannedContact.id ? res.scannedContact : it)));
      }
      toast(
        target === 'lead'
          ? `"${item.name}" converted to Lead!`
          : `"${item.name}" converted to Contact!`,
        'success'
      );
    } catch (err) {
      toast(err.message || `Failed to convert to ${target}`, 'error');
    } finally {
      setPromotingId('');
    }
  };

  const handleDelete = async (item) => {
    const ok = await confirm(`Delete scanned card "${item.name}"?`);
    if (!ok) return;
    try {
      await api.delete(`/crm/scanned-contacts/${item.id}`);
      setItems((prev) => prev.filter((it) => it.id !== item.id));
      toast('Scanned card deleted', 'info');
    } catch (err) {
      toast(err.message || 'Failed to delete scanned card', 'error');
    }
  };

  return (
    <div className="crm-module-page page-container">
      <div className="crm-page-toolbar">
        <div>
          <h2 className="crm-page-heading">Scanned Contacts</h2>
          <p className="crm-page-subheading">
            Visiting cards scanned from anywhere appear here first. Review details or convert them into Contacts or Leads anytime.
          </p>
        </div>
        <div className="crm-toolbar-right">
          <div className="crm-search-box">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              type="text"
              className="crm-search-input"
              placeholder="Search scanned cards..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <select
            className="crm-filter-select saas-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="All">All Statuses</option>
            <option value="Pending">Pending</option>
            <option value="Added to Leads">Added to Leads</option>
            <option value="Added to Contacts">Added to Contacts</option>
          </select>
          <button type="button" className="crm-btn-primary" onClick={() => setShowScanner(true)}>
            + Scan Visiting Card
          </button>
        </div>
      </div>

      <div className="crm-card">
        <div className="crm-table-scroll">
          <table className="crm-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Company & Role</th>
                <th>Contact Details</th>
                <th>Scanned From</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Convert / Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="6" style={{ textAlign: 'center', padding: '2.5rem', color: '#94a3b8' }}>
                    Loading scanned contacts...
                  </td>
                </tr>
              ) : filteredItems.length === 0 ? (
                <tr>
                  <td colSpan="6" style={{ textAlign: 'center', padding: '2.5rem', color: '#94a3b8' }}>
                    No scanned visiting cards yet. Click "+ Scan Visiting Card" (or scan from Leads / Contacts) to capture one.
                  </td>
                </tr>
              ) : (
                filteredItems.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <button type="button" className="crm-link-btn" onClick={() => openEditModal(item)}>
                        {item.name}
                      </button>
                      {item.website && (
                        <div style={{ fontSize: '11px', color: '#2563eb' }}>{item.website}</div>
                      )}
                    </td>
                    <td>
                      <div style={{ fontWeight: 500 }}>{item.company || '—'}</div>
                      {item.designation && (
                        <div style={{ fontSize: '11px', color: '#64748b' }}>{item.designation}</div>
                      )}
                    </td>
                    <td>
                      <div>{item.email || '—'}</div>
                      {item.phone && <div style={{ fontSize: '11px', color: '#64748b' }}>{item.phone}</div>}
                    </td>
                    <td>
                      <span className="crm-pill-badge slate">{item.scannedFrom || 'Scanned Contacts'}</span>
                    </td>
                    <td>
                      <span
                        className={`crm-pill-badge ${
                          item.status === 'Pending' ? 'amber' : 'green'
                        }`}
                      >
                        {item.status || 'Pending'}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          className="crm-btn-secondary"
                          style={{ padding: '0.26rem 0.6rem', fontSize: '11.5px', color: '#1d4ed8', background: '#eff6ff', borderColor: '#bfdbfe' }}
                          disabled={promotingId === `${item.id}-lead`}
                          onClick={() => handlePromote(item, 'lead')}
                          title="Add to CRM Leads (also links Contact)"
                        >
                          {promotingId === `${item.id}-lead` ? 'Converting...' : '→ Convert to Lead'}
                        </button>
                        <button
                          type="button"
                          className="crm-btn-success"
                          style={{ padding: '0.26rem 0.6rem', fontSize: '11.5px' }}
                          disabled={promotingId === `${item.id}-contact`}
                          onClick={() => handlePromote(item, 'contact')}
                          title="Add to CRM Contacts (also syncs as possible Lead)"
                        >
                          {promotingId === `${item.id}-contact` ? 'Converting...' : '→ Convert to Contact'}
                        </button>
                        {item.linkedLeadId && onNavigate && (
                          <button
                            type="button"
                            className="crm-link-btn"
                            style={{ fontSize: '11px' }}
                            onClick={() => onNavigate(item.status === 'Added to Contacts' ? 'crm-contacts' : 'crm-leads')}
                          >
                            View
                          </button>
                        )}
                        <button
                          type="button"
                          className="crm-btn-icon-ghost"
                          title="Edit Scanned Details"
                          onClick={() => openEditModal(item)}
                        >
                          ✎
                        </button>
                        <button
                          type="button"
                          className="crm-btn-danger-ghost"
                          title="Delete Scanned Card"
                          onClick={() => handleDelete(item)}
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

      {editingItem && (
        <div className="crm-modal-backdrop" onClick={() => setEditingItem(null)}>
          <div className="crm-modal-card" style={{ maxWidth: '640px' }} onClick={(e) => e.stopPropagation()}>
            <div className="crm-modal-header">
              <h3 className="crm-modal-title">Edit Scanned Contact</h3>
              <button type="button" className="crm-btn-icon-ghost" onClick={() => setEditingItem(null)}>✕</button>
            </div>
            <form onSubmit={handleSaveEdit}>
              <div className="crm-form-grid">
                <div className="crm-form-field">
                  <label className="crm-field-label">Name *</label>
                  <input
                    className="crm-input"
                    required
                    value={editForm.name}
                    onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Company</label>
                  <input
                    className="crm-input"
                    value={editForm.company}
                    onChange={(e) => setEditForm({ ...editForm, company: e.target.value })}
                  />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Designation</label>
                  <input
                    className="crm-input"
                    value={editForm.designation}
                    onChange={(e) => setEditForm({ ...editForm, designation: e.target.value })}
                  />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Email</label>
                  <input
                    className="crm-input"
                    value={editForm.email}
                    onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                  />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Phone</label>
                  <input
                    className="crm-input"
                    value={editForm.phone}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                  />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Website</label>
                  <input
                    className="crm-input"
                    value={editForm.website}
                    onChange={(e) => setEditForm({ ...editForm, website: e.target.value })}
                  />
                </div>
                <div className="crm-form-field full">
                  <label className="crm-field-label">Address</label>
                  <input
                    className="crm-input"
                    value={editForm.address}
                    onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                  />
                </div>
                <div className="crm-form-field full">
                  <label className="crm-field-label">Notes</label>
                  <textarea
                    className="crm-textarea"
                    value={editForm.notes}
                    onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                  />
                </div>
              </div>
              {editingItem.rawText && (
                <div style={{ marginTop: '0.65rem' }}>
                  <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#64748b', marginBottom: '0.25rem' }}>
                    OCR Raw Text
                  </div>
                  <pre className="crm-ocr-raw-box">{editingItem.rawText}</pre>
                </div>
              )}
              <div className="crm-modal-actions">
                <button type="button" className="crm-btn-secondary" onClick={() => setEditingItem(null)}>Cancel</button>
                <button type="submit" className="crm-btn-primary" disabled={savingEdit}>
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <CrmCardScannerModal
        isOpen={showScanner}
        onClose={() => setShowScanner(false)}
        targetLabel="Scanned Contacts"
        onSaved={(saved) => setItems((prev) => [saved, ...prev])}
      />
    </div>
  );
}
