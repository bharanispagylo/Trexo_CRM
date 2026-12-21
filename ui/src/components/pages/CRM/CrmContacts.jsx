import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import CrmCustomFieldsInput from './CrmCustomFieldsInput';
import CrmEmailModal from './CrmEmailModal';
import CrmCardScannerModal from './CrmCardScannerModal';
import './CrmModule.css';

const EMPTY_CONTACT = {
  name: '',
  email: '',
  phone: '',
  designation: '',
  company: '',
  companyId: '',
  tags: '',
  status: 'Subscribed',
  notes: '',
  customFields: {}
};

export default function CrmContacts({ isActive = true }) {
  const [contacts, setContacts] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [customFields, setCustomFields] = useState([]);
  const [availableTags, setAvailableTags] = useState(['VIP', 'Newsletter', 'Customer', 'Partner', 'Hot']);
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [tagFilter, setTagFilter] = useState('All');

  const [showModal, setShowModal] = useState(false);
  const [editingContact, setEditingContact] = useState(null);
  const [form, setForm] = useState(EMPTY_CONTACT);
  const [saving, setSaving] = useState(false);

  const [detailContact, setDetailContact] = useState(null);
  const [commForm, setCommForm] = useState({ type: 'Call', subject: '', description: '' });
  const [loggingComm, setLoggingComm] = useState(false);

  const [selectedContactIds, setSelectedContactIds] = useState([]);
  const [emailModalConfig, setEmailModalConfig] = useState({
    isOpen: false,
    recipientsLabel: '',
    payloadTarget: {}
  });
  const [showCardScanner, setShowCardScanner] = useState(false);

  const { confirm, toast } = useAlert();

  const fetchAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [contactsRes, compRes, cfRes, settingsRes] = await Promise.all([
        api.get('/crm/contacts'),
        api.get('/crm/companies').catch(() => []),
        api.get('/crm/custom-fields?entityType=Contact').catch(() => []),
        api.get('/crm/settings').catch(() => null)
      ]);
      setContacts(Array.isArray(contactsRes) ? contactsRes : []);
      if (Array.isArray(compRes)) setCompanies(compRes);
      if (Array.isArray(cfRes)) setCustomFields(cfRes);
      if (settingsRes?.contactTags?.length) setAvailableTags(settingsRes.contactTags);
    } catch (err) {
      console.error('Failed to load CRM contacts:', err);
      if (!silent) toast(err.message || 'Failed to load contacts', 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchAll(false);
  }, [fetchAll]);

  useAutoRefresh(() => fetchAll(true), isActive, ['/crm']);

  const filteredContacts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return contacts.filter((c) => {
      if (tagFilter !== 'All') {
        const contactTags = (c.tags || '').split(',').map((t) => t.trim().toLowerCase());
        if (!contactTags.includes(tagFilter.toLowerCase())) return false;
      }
      if (!q) return true;
      return (
        (c.name || '').toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q) ||
        (c.company || '').toLowerCase().includes(q) ||
        (c.designation || '').toLowerCase().includes(q)
      );
    });
  }, [contacts, tagFilter, searchQuery]);

  const openCreate = () => {
    setEditingContact(null);
    setForm(EMPTY_CONTACT);
    setShowModal(true);
  };

  const openEdit = (contact) => {
    setEditingContact(contact);
    setForm({
      name: contact.name || '',
      email: contact.email || '',
      phone: contact.phone || '',
      designation: contact.designation || '',
      company: contact.company || '',
      companyId: contact.companyId || '',
      tags: contact.tags || '',
      status: contact.status || 'Subscribed',
      notes: contact.notes || '',
      customFields: contact.customFields || {}
    });
    setShowModal(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast('Contact name is required', 'warning');
      return;
    }
    setSaving(true);
    try {
      if (editingContact) {
        const updated = await api.put(`/crm/contacts/${editingContact.id}`, form);
        setContacts((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
        if (detailContact?.id === updated.id) setDetailContact(updated);
        toast('Contact updated', 'success');
      } else {
        const created = await api.post('/crm/contacts', form);
        setContacts((prev) => [created, ...prev]);
        toast('Contact created', 'success');
      }
      setShowModal(false);
    } catch (err) {
      toast(err.message || 'Failed to save contact', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (contact) => {
    const ok = await confirm(`Delete contact "${contact.name}"?`);
    if (!ok) return;
    try {
      await api.delete(`/crm/contacts/${contact.id}`);
      setContacts((prev) => prev.filter((c) => c.id !== contact.id));
      if (detailContact?.id === contact.id) setDetailContact(null);
      toast('Contact deleted', 'info');
    } catch (err) {
      toast(err.message || 'Failed to delete contact', 'error');
    }
  };

  const toggleTagInForm = (tag) => {
    const current = (form.tags || '')
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const exists = current.some((t) => t.toLowerCase() === tag.toLowerCase());
    const next = exists ? current.filter((t) => t.toLowerCase() !== tag.toLowerCase()) : [...current, tag];
    setForm({ ...form, tags: next.join(', ') });
  };

  const handleAddComm = async (e) => {
    e.preventDefault();
    if (!detailContact || !commForm.subject.trim()) return;
    setLoggingComm(true);
    try {
      const created = await api.post('/crm/activities', {
        type: commForm.type,
        subject: commForm.subject,
        description: commForm.description,
        contactId: detailContact.id,
        companyId: detailContact.companyId || null,
        completed: true
      });
      const updatedDetail = {
        ...detailContact,
        activities: [created, ...(detailContact.activities || [])]
      };
      setDetailContact(updatedDetail);
      setContacts((prev) => prev.map((c) => (c.id === detailContact.id ? updatedDetail : c)));
      setCommForm({ type: 'Call', subject: '', description: '' });
      toast('Communication logged', 'success');
    } catch (err) {
      toast(err.message || 'Failed to log communication', 'error');
    } finally {
      setLoggingComm(false);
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
              placeholder="Search contacts..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <select className="crm-filter-select saas-select" value={tagFilter} onChange={(e) => setTagFilter(e.target.value)}>
            <option value="All">All Tags</option>
            {availableTags.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>
        <div className="crm-toolbar-right">
          {selectedContactIds.length > 0 && (
            <button
              type="button"
              className="crm-btn-success"
              style={{ padding: '0.48rem 0.9rem', fontSize: '12.5px' }}
              onClick={() =>
                setEmailModalConfig({
                  isOpen: true,
                  recipientsLabel: `${selectedContactIds.length} selected contact(s)`,
                  payloadTarget: { contactIds: selectedContactIds }
                })
              }
            >
              Send Email ({selectedContactIds.length})
            </button>
          )}
          <button type="button" className="crm-btn-secondary" onClick={() => setShowCardScanner(true)}>
            Scan Visiting Card
          </button>
          <button type="button" className="crm-btn-primary" onClick={openCreate}>
            + Add Contact
          </button>
        </div>
      </div>

      <div className="crm-card">
        <div className="crm-table-scroll">
          <table className="crm-table">
            <thead>
              <tr>
                <th style={{ width: '36px' }}>
                  <input
                    type="checkbox"
                    checked={
                      filteredContacts.length > 0 &&
                      filteredContacts.every((c) => selectedContactIds.includes(c.id))
                    }
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedContactIds(filteredContacts.map((c) => c.id));
                      } else {
                        setSelectedContactIds([]);
                      }
                    }}
                  />
                </th>
                <th>Name</th>
                <th>Company & Designation</th>
                <th>Email & Phone</th>
                <th>Tags</th>
                <th>Subscription</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="7" style={{ textAlign: 'center', padding: '2.5rem', color: '#94a3b8' }}>
                    Loading central contacts...
                  </td>
                </tr>
              ) : filteredContacts.length === 0 ? (
                <tr>
                  <td colSpan="7" style={{ textAlign: 'center', padding: '2.5rem', color: '#94a3b8' }}>
                    No contacts found. Add contacts directly or convert a Lead.
                  </td>
                </tr>
              ) : (
                filteredContacts.map((contact) => {
                  const tagList = (contact.tags || '')
                    .split(',')
                    .map((t) => t.trim())
                    .filter(Boolean);
                  const canEmail = Boolean(contact.email) && contact.status !== 'Unsubscribed';
                  return (
                    <tr key={contact.id}>
                      <td>
                        <input
                          type="checkbox"
                          checked={selectedContactIds.includes(contact.id)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedContactIds((prev) => [...prev, contact.id]);
                            } else {
                              setSelectedContactIds((prev) => prev.filter((id) => id !== contact.id));
                            }
                          }}
                        />
                      </td>
                      <td>
                        <button type="button" className="crm-link-btn" onClick={() => setDetailContact(contact)}>
                          {contact.name}
                        </button>
                      </td>
                      <td>
                        <div style={{ fontWeight: 500 }}>{contact.companyRef?.name || contact.company || '—'}</div>
                        {contact.designation && <div style={{ fontSize: '11px', color: '#64748b' }}>{contact.designation}</div>}
                      </td>
                      <td>
                        <div>{contact.email || '—'}</div>
                        {contact.phone && <div style={{ fontSize: '11px', color: '#64748b' }}>{contact.phone}</div>}
                      </td>
                      <td>
                        {tagList.length > 0 ? (
                          <div className="crm-tag-list">
                            {tagList.map((tg) => (
                              <span key={tg} className="crm-pill-badge">{tg}</span>
                            ))}
                          </div>
                        ) : '—'}
                      </td>
                      <td>
                        <span className={`crm-pill-badge ${contact.status === 'Unsubscribed' ? 'red' : 'green'}`}>
                          {contact.status || 'Subscribed'}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: '0.35rem' }}>
                          {canEmail && (
                            <button
                              type="button"
                              className="crm-btn-icon-ghost"
                              title={`Send Email to ${contact.email}`}
                              onClick={() =>
                                setEmailModalConfig({
                                  isOpen: true,
                                  recipientsLabel: `${contact.name} <${contact.email}>`,
                                  payloadTarget: { contactId: contact.id }
                                })
                              }
                            >
                              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2">
                                <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                                <polyline points="22,6 12,13 2,6" />
                              </svg>
                            </button>
                          )}
                          <button type="button" className="crm-btn-icon-ghost" title="Edit" onClick={() => openEdit(contact)}>
                            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                              <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                            </svg>
                          </button>
                          <button type="button" className="crm-btn-danger-ghost" title="Delete" onClick={() => handleDelete(contact)}>
                            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2">
                              <polyline points="3 6 5 6 21 6" />
                              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                            </svg>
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
        <div className="crm-modal-backdrop" onClick={() => setShowModal(false)}>
          <div className="crm-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="crm-modal-header">
              <h3 className="crm-modal-title">{editingContact ? 'Edit Contact' : 'Create Contact'}</h3>
              <button type="button" className="crm-btn-icon-ghost" onClick={() => setShowModal(false)}>✕</button>
            </div>
            <form onSubmit={handleSave}>
              <div className="crm-form-grid">
                <div className="crm-form-field">
                  <label className="crm-field-label">Full Name *</label>
                  <input
                    className="crm-input"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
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
                  <label className="crm-field-label">Designation</label>
                  <input
                    className="crm-input"
                    value={form.designation}
                    onChange={(e) => setForm({ ...form, designation: e.target.value })}
                  />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Company (Existing)</label>
                  <select
                    className="crm-select"
                    value={form.companyId}
                    onChange={(e) => {
                      const comp = companies.find((c) => c.id === e.target.value);
                      setForm({ ...form, companyId: e.target.value, company: comp ? comp.name : form.company });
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
                    value={form.company}
                    onChange={(e) => setForm({ ...form, company: e.target.value })}
                  />
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Email Subscription</label>
                  <select
                    className="crm-select"
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                  >
                    <option value="Subscribed">Subscribed</option>
                    <option value="Unsubscribed">Unsubscribed</option>
                  </select>
                </div>
                <div className="crm-form-field">
                  <label className="crm-field-label">Contact Tags (comma separated)</label>
                  <input
                    className="crm-input"
                    placeholder="VIP, Newsletter..."
                    value={form.tags}
                    onChange={(e) => setForm({ ...form, tags: e.target.value })}
                  />
                </div>
                <div className="crm-form-field full">
                  <div className="crm-tag-list">
                    {availableTags.map((tag) => {
                      const active = (form.tags || '')
                        .split(',')
                        .map((t) => t.trim().toLowerCase())
                        .includes(tag.toLowerCase());
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => toggleTagInForm(tag)}
                          className={`crm-pill-badge ${active ? '' : 'slate'}`}
                          style={{ border: 'none', cursor: 'pointer', ...(active ? { background: '#2563eb', color: '#fff' } : {}) }}
                        >
                          {active ? '✓ ' : '+ '}
                          {tag}
                        </button>
                      );
                    })}
                  </div>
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
                  {saving ? 'Saving...' : editingContact ? 'Save Changes' : 'Create Contact'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {detailContact && (
        <div className="crm-modal-backdrop" onClick={() => setDetailContact(null)}>
          <div className="crm-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="crm-modal-header">
              <div>
                <h3 className="crm-modal-title">{detailContact.name}</h3>
                <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                  {detailContact.designation ? `${detailContact.designation} at ` : ''}
                  {detailContact.companyRef?.name || detailContact.company || 'Independent'} • {detailContact.email || 'No email'}
                </div>
              </div>
              <button type="button" className="crm-btn-icon-ghost" onClick={() => setDetailContact(null)}>✕</button>
            </div>

            <form onSubmit={handleAddComm} style={{ marginBottom: '1.15rem', padding: '0.85rem', border: '1px solid #e2e8f0', borderRadius: '10px', background: '#f8fafc' }}>
              <div style={{ fontWeight: 700, fontSize: '12.5px', marginBottom: '0.55rem', color: '#0f172a' }}>
                Log Communication History
              </div>
              <div className="crm-form-grid">
                <div className="crm-form-field">
                  <select
                    className="crm-select"
                    value={commForm.type}
                    onChange={(e) => setCommForm({ ...commForm, type: e.target.value })}
                  >
                    <option value="Call">Call</option>
                    <option value="Meeting">Meeting</option>
                    <option value="Note">Note</option>
                    <option value="Task">Task</option>
                  </select>
                </div>
                <div className="crm-form-field">
                  <input
                    className="crm-input"
                    required
                    placeholder="Subject..."
                    value={commForm.subject}
                    onChange={(e) => setCommForm({ ...commForm, subject: e.target.value })}
                  />
                </div>
                <div className="crm-form-field full">
                  <input
                    className="crm-input"
                    placeholder="Summary / notes (optional)..."
                    value={commForm.description}
                    onChange={(e) => setCommForm({ ...commForm, description: e.target.value })}
                  />
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.6rem' }}>
                <button type="submit" className="crm-btn-primary" disabled={loggingComm}>
                  {loggingComm ? 'Saving...' : '+ Add Entry'}
                </button>
              </div>
            </form>

            <h4 style={{ margin: '0 0 0.6rem 0', fontSize: '13px', color: '#0f172a' }}>Communication History</h4>
            {!detailContact.activities || detailContact.activities.length === 0 ? (
              <div style={{ color: '#94a3b8', fontSize: '12.5px', padding: '0.5rem 0' }}>No communications recorded yet.</div>
            ) : (
              <div className="crm-timeline">
                {detailContact.activities.map((act) => (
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
        onSent={() => {
          setSelectedContactIds([]);
          fetchAll(true);
        }}
      />

      <CrmCardScannerModal
        isOpen={showCardScanner}
        onClose={() => setShowCardScanner(false)}
        targetLabel="Contact"
        onApply={(parsed) => {
          const matchedComp = companies.find(
            (c) => parsed.company && c.name.toLowerCase() === parsed.company.toLowerCase()
          );
          const extraNotes = [
            parsed.website ? `Website: ${parsed.website}` : '',
            parsed.address ? `Address: ${parsed.address}` : '',
            parsed.alternatePhone ? `Alt Phone: ${parsed.alternatePhone}` : ''
          ]
            .filter(Boolean)
            .join('\n');
          setEditingContact(null);
          setForm({
            ...EMPTY_CONTACT,
            name: parsed.name || '',
            company: parsed.company || '',
            companyId: matchedComp ? matchedComp.id : '',
            designation: parsed.designation || '',
            email: parsed.email || '',
            phone: parsed.phone || '',
            notes: extraNotes
          });
          setShowModal(true);
        }}
      />
    </div>
  );
}
