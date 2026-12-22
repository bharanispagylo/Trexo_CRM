import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import CrmEmailModal from './CrmEmailModal';
import CrmCardScannerModal from './CrmCardScannerModal';
import { getModalBackdropProps } from './crmModalUtils';
import './CrmModule.css';

export default function CrmEmailLists({ isActive = true }) {
  const [lists, setLists] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [selectedListId, setSelectedListId] = useState('');
  const [loading, setLoading] = useState(true);

  const [showListModal, setShowListModal] = useState(false);
  const [editingList, setEditingList] = useState(null);
  const [listForm, setListForm] = useState({ name: '', description: '' });
  const [savingList, setSavingList] = useState(false);

  const [showAddContactsModal, setShowAddContactsModal] = useState(false);
  const [selectedContactIds, setSelectedContactIds] = useState([]);
  const [contactSearch, setContactSearch] = useState('');

  const [showImportModal, setShowImportModal] = useState(false);
  const [csvText, setCsvText] = useState('name,email,phone,company,designation\n');
  const [importing, setImporting] = useState(false);
  const [showCardScanner, setShowCardScanner] = useState(false);

  const [emailModalConfig, setEmailModalConfig] = useState({
    isOpen: false,
    recipientsLabel: '',
    payloadTarget: {}
  });

  const { confirm, toast } = useAlert();

  const fetchAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [listsRes, contactsRes] = await Promise.all([
        api.get('/crm/lists'),
        api.get('/crm/contacts').catch(() => [])
      ]);
      const listArr = Array.isArray(listsRes) ? listsRes : [];
      setLists(listArr);
      setContacts(Array.isArray(contactsRes) ? contactsRes : []);
      setSelectedListId((prev) => {
        if (prev && listArr.some((l) => l.id === prev)) return prev;
        return listArr[0]?.id || '';
      });
    } catch (err) {
      if (!silent) toast(err.message || 'Failed to load email lists', 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchAll(false);
  }, [fetchAll]);

  useAutoRefresh(() => fetchAll(true), isActive, ['/crm']);

  const selectedList = lists.find((l) => l.id === selectedListId) || null;
  const memberIdsSet = new Set((selectedList?.members || []).map((m) => m.contactId));

  const handleSaveList = async (e) => {
    e.preventDefault();
    if (!listForm.name.trim()) return;
    setSavingList(true);
    try {
      if (editingList) {
        await api.put(`/crm/lists/${editingList.id}`, listForm);
        toast('Email list updated', 'success');
      } else {
        const created = await api.post('/crm/lists', listForm);
        setSelectedListId(created.id);
        toast('Email list created', 'success');
      }
      setShowListModal(false);
      await fetchAll(true);
    } catch (err) {
      toast(err.message || 'Failed to save list', 'error');
    } finally {
      setSavingList(false);
    }
  };

  const handleDeleteList = async (list) => {
    const ok = await confirm(`Delete email list "${list.name}"? Contacts stay intact in central Contacts.`);
    if (!ok) return;
    try {
      await api.delete(`/crm/lists/${list.id}`);
      toast('Email list deleted', 'info');
      await fetchAll(true);
    } catch (err) {
      toast(err.message || 'Failed to delete list', 'error');
    }
  };

  const handleAddContactsToList = async (e) => {
    e.preventDefault();
    if (!selectedList || selectedContactIds.length === 0) return;
    try {
      await api.post(`/crm/lists/${selectedList.id}/members`, { contactIds: selectedContactIds });
      toast(`Added ${selectedContactIds.length} contact(s) to "${selectedList.name}"`, 'success');
      setShowAddContactsModal(false);
      setSelectedContactIds([]);
      await fetchAll(true);
    } catch (err) {
      toast(err.message || 'Failed to add contacts', 'error');
    }
  };

  const handleToggleMemberStatus = async (member) => {
    if (!selectedList) return;
    const nextStatus = member.status === 'Subscribed' ? 'Unsubscribed' : 'Subscribed';
    try {
      await api.put(`/crm/lists/${selectedList.id}/members/${member.contactId}`, { status: nextStatus });
      toast(`Marked ${member.contact?.name || 'member'} as ${nextStatus}`, 'success');
      await fetchAll(true);
    } catch (err) {
      toast(err.message || 'Failed to update status', 'error');
    }
  };

  const handleRemoveMember = async (member) => {
    if (!selectedList) return;
    try {
      await api.delete(`/crm/lists/${selectedList.id}/members/${member.contactId}`);
      toast('Removed contact from list', 'info');
      await fetchAll(true);
    } catch (err) {
      toast(err.message || 'Failed to remove member', 'error');
    }
  };

  const handleCsvFileUpload = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (typeof ev.target?.result === 'string') {
        setCsvText(ev.target.result);
      }
    };
    reader.readAsText(file);
  };

  const handleImportCsv = async (e) => {
    e.preventDefault();
    if (!csvText.trim()) return;
    setImporting(true);
    const attachToSelected = selectedList && !selectedList.isScannedList;
    try {
      const res = await api.post('/crm/contacts/import-csv', {
        csvText,
        listId: attachToSelected ? selectedList.id : undefined
      });
      toast(
        `Imported CSV: ${res.createdCount} created, ${res.updatedCount} updated${attachToSelected ? `, ${res.addedToList} added to ${selectedList.name}` : ''}.`,
        'success'
      );
      setShowImportModal(false);
      await fetchAll(true);
    } catch (err) {
      toast(err.message || 'Failed to import CSV contacts', 'error');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="crm-module-page page-container">
      <div className="crm-page-toolbar">
        <div>
          <h2 className="crm-page-heading">Email Lists / Audiences</h2>
        </div>
        <div className="crm-toolbar-right">
          <button type="button" className="crm-btn-secondary" onClick={() => setShowImportModal(true)}>
            Import CSV Contacts
          </button>
          <button
            type="button"
            className="crm-btn-primary"
            onClick={() => {
              setEditingList(null);
              setListForm({ name: '', description: '' });
              setShowListModal(true);
            }}
          >
            + Create Email List
          </button>
        </div>
      </div>

      <div className="crm-dashboard-grid" style={{ gridTemplateColumns: 'minmax(260px, 340px) minmax(0, 1fr)' }}>
        <div className="crm-card">
          <div className="crm-card-header">
            <h3 className="crm-card-title">Lists ({lists.length})</h3>
          </div>
          <div className="crm-card-body">
            {loading ? (
              <div style={{ color: '#94a3b8', fontSize: '12.5px' }}>Loading lists...</div>
            ) : lists.length === 0 ? (
              <div style={{ color: '#94a3b8', fontSize: '12.5px', textAlign: 'center', padding: '1.5rem 0' }}>
                No email lists yet. Create your first list to organize subscribers.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {lists.map((list) => {
                  const active = list.id === selectedListId;
                  const subCount = (list.members || []).filter((m) => m.status === 'Subscribed').length;
                  return (
                    <div
                      key={list.id}
                      onClick={() => setSelectedListId(list.id)}
                      style={{
                        padding: '0.75rem',
                        borderRadius: '8px',
                        cursor: 'pointer',
                        border: `1px solid ${active ? '#2563eb' : '#e2e8f0'}`,
                        background: active ? '#eff6ff' : '#fff'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: '13.5px', color: '#0f172a' }}>{list.name}</strong>
                          {list.isScannedList && (
                            <span className="crm-pill-badge purple" style={{ fontSize: '10px', padding: '0.1rem 0.45rem' }}>
                              Scanned
                            </span>
                          )}
                        </div>
                        <span className="crm-pill-badge">{subCount} subscribed</span>
                      </div>
                      {!list.isScannedList && list.description && (
                        <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '0.25rem' }}>{list.description}</div>
                      )}
                      {!list.isScannedList && (
                        <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.5rem' }} onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            className="crm-link-btn"
                            style={{ fontSize: '11.5px' }}
                            onClick={() => {
                              setEditingList(list);
                              setListForm({ name: list.name, description: list.description || '' });
                              setShowListModal(true);
                            }}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="crm-link-btn"
                            style={{ fontSize: '11.5px', color: '#dc2626' }}
                            onClick={() => handleDeleteList(list)}
                          >
                            Delete
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="crm-card">
          <div className="crm-card-header">
            <div>
              <h3 className="crm-card-title">{selectedList ? `${selectedList.name} — Members` : 'Select a List'}</h3>
              {!selectedList?.isScannedList && selectedList?.description && (
                <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '2px' }}>{selectedList.description}</div>
              )}
            </div>
            {selectedList && (
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                {selectedList.isScannedList ? (
                  <button
                    type="button"
                    className="crm-btn-secondary"
                    style={{ fontSize: '12px', padding: '0.38rem 0.75rem' }}
                    onClick={() => setShowCardScanner(true)}
                  >
                    + Scan Visiting Card
                  </button>
                ) : (
                  <button
                    type="button"
                    className="crm-btn-secondary"
                    style={{ fontSize: '12px', padding: '0.38rem 0.75rem' }}
                    onClick={() => {
                      setSelectedContactIds([]);
                      setContactSearch('');
                      setShowAddContactsModal(true);
                    }}
                  >
                    + Add Contacts
                  </button>
                )}
                {(selectedList.members || []).some((m) => m.status === 'Subscribed' && (m.contactRef?.email || m.contact?.email)) && (
                  <button
                    type="button"
                    className="crm-btn-primary"
                    style={{ fontSize: '12px', padding: '0.38rem 0.75rem' }}
                    onClick={() => {
                      const subCount = (selectedList.members || []).filter(
                        (m) => m.status === 'Subscribed' && (m.contactRef?.email || m.contact?.email)
                      ).length;
                      setEmailModalConfig({
                        isOpen: true,
                        recipientsLabel: `${subCount} subscriber(s) in "${selectedList.name}"`,
                        payloadTarget: { listId: selectedList.id }
                      });
                    }}
                  >
                    Email This List
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="crm-table-scroll">
            <table className="crm-table">
              <thead>
                <tr>
                  <th>Contact</th>
                  <th>Company</th>
                  <th>Email</th>
                  <th>Subscription</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {!selectedList ? (
                  <tr>
                    <td colSpan="5" style={{ textAlign: 'center', padding: '2.5rem', color: '#94a3b8' }}>
                      Create or select an email list on the left to manage its subscribers.
                    </td>
                  </tr>
                ) : (selectedList.members || []).length === 0 ? (
                  <tr>
                    <td colSpan="5" style={{ textAlign: 'center', padding: '2.5rem', color: '#94a3b8' }}>
                      {selectedList.isScannedList
                        ? 'No scanned cards in "Scanned List" yet. Scan a visiting card and it will appear here automatically.'
                        : `No contacts added to "${selectedList.name}" yet. Click "+ Add Contacts" or "Import CSV Contacts".`}
                    </td>
                  </tr>
                ) : (
                  (selectedList.members || []).map((m) => {
                    const contact = m.contactRef || m.contact || {};
                    return (
                    <tr key={m.id}>
                      <td>
                        <div style={{ fontWeight: 600, color: '#0f172a' }}>{contact.name || 'Contact'}</div>
                        {contact.designation && (
                          <div style={{ fontSize: '11px', color: '#64748b' }}>{contact.designation}</div>
                        )}
                      </td>
                      <td>{contact.companyRef?.name || contact.company || '—'}</td>
                      <td>{contact.email || '—'}</td>
                      <td>
                        <span className={`crm-pill-badge ${m.status === 'Subscribed' ? 'green' : 'red'}`}>
                          {m.status}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: '0.45rem' }}>
                          <button
                            type="button"
                            className="crm-btn-secondary"
                            style={{ padding: '0.24rem 0.6rem', fontSize: '11.5px' }}
                            onClick={() => handleToggleMemberStatus({ ...m, contact })}
                          >
                            {m.status === 'Subscribed' ? 'Unsubscribe' : 'Resubscribe'}
                          </button>
                          <button
                            type="button"
                            className="crm-btn-danger-ghost"
                            style={{ fontSize: '11.5px', padding: '0.24rem 0.55rem' }}
                            title="Remove contact from list"
                            onClick={() => handleRemoveMember(m)}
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

      {showListModal && (
        <div {...getModalBackdropProps(() => setShowListModal(false))}>
          <div className="crm-modal-card" style={{ maxWidth: '480px' }} onClick={(e) => e.stopPropagation()}>
            <div className="crm-modal-header">
              <h3 className="crm-modal-title">{editingList ? 'Edit Email List' : 'Create Email List'}</h3>
              <button type="button" className="crm-btn-icon-ghost" onClick={() => setShowListModal(false)}>✕</button>
            </div>
            <form onSubmit={handleSaveList}>
              <div className="crm-form-grid">
                <div className="crm-form-field full">
                  <label className="crm-field-label">List Name *</label>
                  <input
                    className="crm-input"
                    required
                    placeholder="e.g. Monthly Newsletter, VIP Decision Makers"
                    value={listForm.name}
                    onChange={(e) => setListForm({ ...listForm, name: e.target.value })}
                  />
                </div>
                <div className="crm-form-field full">
                  <label className="crm-field-label">Description</label>
                  <textarea
                    className="crm-textarea"
                    placeholder="Who belongs in this audience list?"
                    value={listForm.description}
                    onChange={(e) => setListForm({ ...listForm, description: e.target.value })}
                  />
                </div>
              </div>
              <div className="crm-modal-actions">
                <button type="button" className="crm-btn-secondary" onClick={() => setShowListModal(false)}>Cancel</button>
                <button type="submit" className="crm-btn-primary" disabled={savingList}>
                  {savingList ? 'Saving...' : editingList ? 'Save List' : 'Create List'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showAddContactsModal && selectedList && (
        <div {...getModalBackdropProps(() => setShowAddContactsModal(false))}>
          <div className="crm-modal-card" style={{ maxWidth: '600px' }} onClick={(e) => e.stopPropagation()}>
            <div className="crm-modal-header">
              <h3 className="crm-modal-title">Add Central Contacts to "{selectedList.name}"</h3>
              <button type="button" className="crm-btn-icon-ghost" onClick={() => setShowAddContactsModal(false)}>✕</button>
            </div>
            <form onSubmit={handleAddContactsToList}>
              <input
                className="crm-input"
                placeholder="Search contacts by name, email, or company..."
                value={contactSearch}
                onChange={(e) => setContactSearch(e.target.value)}
                style={{ marginBottom: '0.75rem' }}
              />
              <div style={{ maxHeight: '300px', overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '0.5rem' }}>
                {contacts
                  .filter((c) => {
                    if (memberIdsSet.has(c.id)) return false;
                    const q = contactSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      (c.name || '').toLowerCase().includes(q) ||
                      (c.email || '').toLowerCase().includes(q) ||
                      (c.company || '').toLowerCase().includes(q)
                    );
                  })
                  .map((c) => {
                    const checked = selectedContactIds.includes(c.id);
                    return (
                      <label
                        key={c.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.6rem',
                          padding: '0.45rem 0.5rem',
                          borderRadius: '6px',
                          cursor: 'pointer',
                          background: checked ? '#eff6ff' : 'transparent'
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedContactIds((prev) =>
                              prev.includes(c.id) ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                            )
                          }
                        />
                        <div style={{ fontSize: '13px' }}>
                          <strong>{c.name}</strong> {c.email ? `<${c.email}>` : '(No email)'}
                          <div style={{ fontSize: '11px', color: '#64748b' }}>
                            {c.companyRef?.name || c.company || 'No company'}
                          </div>
                        </div>
                      </label>
                    );
                  })}
              </div>
              <div className="crm-modal-actions">
                <button type="button" className="crm-btn-secondary" onClick={() => setShowAddContactsModal(false)}>Cancel</button>
                <button type="submit" className="crm-btn-primary" disabled={selectedContactIds.length === 0}>
                  Add Selected ({selectedContactIds.length})
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showImportModal && (
        <div {...getModalBackdropProps(() => setShowImportModal(false))}>
          <div className="crm-modal-card" style={{ maxWidth: '640px' }} onClick={(e) => e.stopPropagation()}>
            <div className="crm-modal-header">
              <h3 className="crm-modal-title">Import CSV Contacts</h3>
              <button type="button" className="crm-btn-icon-ghost" onClick={() => setShowImportModal(false)}>✕</button>
            </div>
            <form onSubmit={handleImportCsv}>
              <div style={{ marginBottom: '0.75rem' }}>
                <label className="crm-field-label">Upload CSV File (optional)</label>
                <input
                  type="file"
                  accept=".csv,.txt"
                  onChange={(e) => handleCsvFileUpload(e.target.files?.[0])}
                />
              </div>
              <div className="crm-form-field full">
                <label className="crm-field-label">
                  CSV Rows (headers: name,email,phone,company,designation)
                </label>
                <textarea
                  className="crm-textarea"
                  style={{ minHeight: '160px', fontFamily: 'monospace', fontSize: '12px' }}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                />
              </div>
              {selectedList && !selectedList.isScannedList && (
                <div style={{ fontSize: '12px', color: '#2563eb', marginTop: '0.5rem' }}>
                  Imported contacts will be saved to Central Contacts and automatically added to "{selectedList.name}".
                </div>
              )}
              <div className="crm-modal-actions">
                <button type="button" className="crm-btn-secondary" onClick={() => setShowImportModal(false)}>Cancel</button>
                <button type="submit" className="crm-btn-primary" disabled={importing}>
                  {importing ? 'Importing...' : 'Import Contacts'}
                </button>
              </div>
            </form>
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

      <CrmCardScannerModal
        isOpen={showCardScanner}
        onClose={() => setShowCardScanner(false)}
        targetLabel="Scanned List"
        onSaved={() => fetchAll(true)}
      />
    </div>
  );
}
