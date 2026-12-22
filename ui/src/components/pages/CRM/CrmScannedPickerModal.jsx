import React, { useState, useEffect, useMemo } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { getModalBackdropProps } from './crmModalUtils';
import './CrmModule.css';

export default function CrmScannedPickerModal({
  isOpen,
  onClose,
  target = 'lead', // 'lead' | 'contact'
  onConverted
}) {
  const [scannedList, setScannedList] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);
  const [converting, setConverting] = useState(false);
  const { toast } = useAlert();

  useEffect(() => {
    if (!isOpen) return;
    setSelectedIds([]);
    setSearchQuery('');
    setLoading(true);
    api
      .get('/crm/scanned-contacts')
      .then((res) => setScannedList(Array.isArray(res) ? res : []))
      .catch((err) => toast(err.message || 'Failed to load scanned contacts', 'error'))
      .finally(() => setLoading(false));
  }, [isOpen, toast]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scannedList.filter((item) => {
      if (!q) return true;
      return (
        (item.name || '').toLowerCase().includes(q) ||
        (item.company || '').toLowerCase().includes(q) ||
        (item.email || '').toLowerCase().includes(q) ||
        (item.alternateEmail || '').toLowerCase().includes(q) ||
        (item.phone || '').toLowerCase().includes(q) ||
        (item.alternatePhone || '').toLowerCase().includes(q)
      );
    });
  }, [scannedList, searchQuery]);

  if (!isOpen) return null;

  const targetLabel = target === 'lead' ? 'Leads' : 'Contacts';

  const handleConvertSelected = async (e) => {
    e.preventDefault();
    if (selectedIds.length === 0) return;
    setConverting(true);
    try {
      let convertedCount = 0;
      for (const id of selectedIds) {
        await api.post(`/crm/scanned-contacts/${id}/promote`, { target });
        convertedCount += 1;
      }
      toast(`Added ${convertedCount} scanned card(s) to ${targetLabel}!`, 'success');
      if (onConverted) onConverted();
      onClose();
    } catch (err) {
      toast(err.message || `Failed to add scanned contacts to ${targetLabel}`, 'error');
    } finally {
      setConverting(false);
    }
  };

  return (
    <div {...getModalBackdropProps(onClose)}>
      <div className="crm-modal-card" style={{ maxWidth: '680px' }} onClick={(e) => e.stopPropagation()}>
        <div className="crm-modal-header">
          <div>
            <h3 className="crm-modal-title">Add from Scanned Contacts</h3>
            <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
              Select scanned visiting cards to add into <strong>{targetLabel}</strong>.
            </div>
          </div>
          <button type="button" className="crm-btn-icon-ghost" onClick={onClose}>✕</button>
        </div>

        <form onSubmit={handleConvertSelected}>
          <input
            className="crm-input"
            placeholder="Search scanned cards by name, company, email, or phone..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ marginBottom: '0.75rem' }}
          />

          <div style={{ maxHeight: '340px', overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '0.5rem' }}>
            {loading ? (
              <div style={{ padding: '1.5rem', textAlign: 'center', color: '#94a3b8', fontSize: '12.5px' }}>
                Loading scanned visiting cards...
              </div>
            ) : filtered.length === 0 ? (
              <div style={{ padding: '1.5rem', textAlign: 'center', color: '#94a3b8', fontSize: '12.5px' }}>
                No scanned visiting cards found. Scan a visiting card first.
              </div>
            ) : (
              filtered.map((item) => {
                const checked = selectedIds.includes(item.id);
                const alreadyAdded =
                  target === 'lead' ? Boolean(item.linkedLeadId) : Boolean(item.linkedContactId);
                return (
                  <label
                    key={item.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.65rem',
                      padding: '0.55rem 0.65rem',
                      borderRadius: '6px',
                      cursor: 'pointer',
                      background: checked ? '#eff6ff' : 'transparent',
                      borderBottom: '1px solid #f1f5f9'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedIds((prev) =>
                            prev.includes(item.id) ? prev.filter((id) => id !== item.id) : [...prev, item.id]
                          )
                        }
                      />
                      <div>
                        <strong style={{ fontSize: '13px', color: '#0f172a' }}>{item.name}</strong>
                        {item.company && (
                          <span style={{ fontSize: '12px', color: '#475569', marginLeft: '0.4rem' }}>
                            • {item.company}
                          </span>
                        )}
                        <div style={{ fontSize: '11.5px', color: '#64748b' }}>
                          {[item.email, item.alternateEmail, item.phone, item.alternatePhone].filter(Boolean).join(' • ') || 'No contact details'}
                        </div>
                      </div>
                    </div>
                    {alreadyAdded && (
                      <span className="crm-pill-badge green">Already in {targetLabel}</span>
                    )}
                  </label>
                );
              })
            )}
          </div>

          <div className="crm-modal-actions">
            <button type="button" className="crm-btn-secondary" onClick={onClose}>Cancel</button>
            <button
              type="submit"
              className="crm-btn-primary"
              disabled={converting || selectedIds.length === 0}
            >
              {converting ? 'Adding...' : `Add Selected to ${targetLabel} (${selectedIds.length})`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
