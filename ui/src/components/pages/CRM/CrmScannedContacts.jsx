import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import CrmCardScannerModal from './CrmCardScannerModal';
import { getModalBackdropProps } from './crmModalUtils';
import './CrmModule.css';

export default function CrmScannedContacts({ isActive = true }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [showScanner, setShowScanner] = useState(false);

  const [editingItem, setEditingItem] = useState(null);
  const [editForm, setEditForm] = useState({
    name: '',
    company: '',
    designation: '',
    email: '',
    alternateEmail: '',
    phone: '',
    alternatePhone: '',
    website: '',
    address: '',
    additionalAddresses: [],
    notes: ''
  });
  const [savingEdit, setSavingEdit] = useState(false);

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
      if (!q) return true;
      return (
        (item.name || '').toLowerCase().includes(q) ||
        (item.company || '').toLowerCase().includes(q) ||
        (item.email || '').toLowerCase().includes(q) ||
        (item.alternateEmail || '').toLowerCase().includes(q) ||
        (item.phone || '').toLowerCase().includes(q) ||
        (item.alternatePhone || '').toLowerCase().includes(q) ||
        (item.designation || '').toLowerCase().includes(q) ||
        (item.address || '').toLowerCase().includes(q) ||
        (item.additionalAddresses || []).some((addr) => String(addr || '').toLowerCase().includes(q))
      );
    });
  }, [items, searchQuery]);

  const maxExtraAddresses = useMemo(
    () => Math.max(0, ...filteredItems.map((it) => (Array.isArray(it.additionalAddresses) ? it.additionalAddresses.length : 0))),
    [filteredItems]
  );

  const openEditModal = (item) => {
    setEditingItem(item);
    setEditForm({
      name: item.name || '',
      company: item.company || '',
      designation: item.designation || '',
      email: item.email || '',
      alternateEmail: item.alternateEmail || '',
      phone: item.phone || '',
      alternatePhone: item.alternatePhone || '',
      website: item.website || '',
      address: item.address || '',
      additionalAddresses: Array.isArray(item.additionalAddresses) ? [...item.additionalAddresses] : [],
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
                <th>Name & Website</th>
                <th>Company & Role</th>
                <th>Emails</th>
                <th>Phone Numbers</th>
                <th>Address</th>
                {Array.from({ length: maxExtraAddresses }, (_, idx) => (
                  <th key={`extra-addr-h-${idx}`}>Address {idx + 2}</th>
                ))}
                <th>Scanned From</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7 + maxExtraAddresses} style={{ textAlign: 'center', padding: '2.5rem', color: '#94a3b8' }}>
                    Loading scanned contacts...
                  </td>
                </tr>
              ) : filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={7 + maxExtraAddresses} style={{ textAlign: 'center', padding: '2.5rem', color: '#94a3b8' }}>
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
                      {item.alternateEmail && (
                        <div style={{ fontSize: '11px', color: '#64748b' }}>{item.alternateEmail}</div>
                      )}
                    </td>
                    <td>
                      <div>{item.phone || '—'}</div>
                      {item.alternatePhone && (
                        <div style={{ fontSize: '11px', color: '#64748b' }}>{item.alternatePhone}</div>
                      )}
                    </td>
                    <td style={{ maxWidth: '220px', fontSize: '12px', color: '#334155' }}>
                      {item.address || '—'}
                    </td>
                    {Array.from({ length: maxExtraAddresses }, (_, idx) => (
                      <td key={`extra-addr-c-${item.id}-${idx}`} style={{ maxWidth: '220px', fontSize: '12px', color: '#334155' }}>
                        {item.additionalAddresses?.[idx] || '—'}
                      </td>
                    ))}
                    <td>
                      <span className="crm-pill-badge slate">{item.scannedFrom || 'Scanned Contacts'}</span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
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
        <div {...getModalBackdropProps(() => setEditingItem(null))}>
          <div className="crm-modal-card" style={{ maxWidth: '660px' }} onClick={(e) => e.stopPropagation()}>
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
                  <label className="crm-field-label">Website</label>
                  <input
                    className="crm-input"
                    value={editForm.website}
                    onChange={(e) => setEditForm({ ...editForm, website: e.target.value })}
                  />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Primary Email</label>
                  <input
                    className="crm-input"
                    value={editForm.email}
                    onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                  />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Additional Email (2nd)</label>
                  <input
                    className="crm-input"
                    value={editForm.alternateEmail}
                    onChange={(e) => setEditForm({ ...editForm, alternateEmail: e.target.value })}
                  />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Primary Phone</label>
                  <input
                    className="crm-input"
                    value={editForm.phone}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                  />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Additional Phone (2nd)</label>
                  <input
                    className="crm-input"
                    value={editForm.alternatePhone}
                    onChange={(e) => setEditForm({ ...editForm, alternatePhone: e.target.value })}
                  />
                </div>
                <div className="crm-form-field full">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.25rem' }}>
                    <label className="crm-field-label" style={{ margin: 0 }}>Address</label>
                    <button
                      type="button"
                      className="crm-link-btn"
                      style={{ fontSize: '11.5px' }}
                      onClick={() =>
                        setEditForm({
                          ...editForm,
                          additionalAddresses: [...(editForm.additionalAddresses || []), '']
                        })
                      }
                    >
                      + Add Extra Address
                    </button>
                  </div>
                  <input
                    className="crm-input"
                    value={editForm.address}
                    onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                  />
                </div>
                {(editForm.additionalAddresses || []).map((extraAddr, idx) => (
                  <div key={`edit-extra-addr-${idx}`} className="crm-form-field full">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.25rem' }}>
                      <label className="crm-field-label" style={{ margin: 0 }}>Address {idx + 2}</label>
                      <button
                        type="button"
                        className="crm-link-btn"
                        style={{ fontSize: '11.5px', color: '#dc2626' }}
                        onClick={() =>
                          setEditForm({
                            ...editForm,
                            additionalAddresses: (editForm.additionalAddresses || []).filter((_, i) => i !== idx)
                          })
                        }
                      >
                        Remove
                      </button>
                    </div>
                    <input
                      className="crm-input"
                      placeholder={`Enter address ${idx + 2}...`}
                      value={extraAddr}
                      onChange={(e) =>
                        setEditForm({
                          ...editForm,
                          additionalAddresses: (editForm.additionalAddresses || []).map((val, i) =>
                            i === idx ? e.target.value : val
                          )
                        })
                      }
                    />
                  </div>
                ))}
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
