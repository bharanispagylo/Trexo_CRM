import React, { useState, useEffect } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { getModalBackdropProps } from './crmModalUtils';
import './CrmModule.css';

export default function CrmEmailModal({
  isOpen,
  onClose,
  recipientsLabel,
  payloadTarget = {},
  onSent
}) {
  const [templates, setTemplates] = useState([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const { toast } = useAlert();

  useEffect(() => {
    if (isOpen) {
      setSubject('');
      setMessage('');
      setSelectedTemplateId('');
      api
        .get('/crm/templates')
        .then((res) => {
          if (Array.isArray(res)) setTemplates(res);
        })
        .catch(() => {});
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const insertToken = (token) => {
    setMessage((prev) => `${prev}${prev && !prev.endsWith(' ') && !prev.endsWith('\n') ? ' ' : ''}${token}`);
  };

  const handleTemplateSelect = (templateId) => {
    setSelectedTemplateId(templateId);
    const tpl = templates.find((t) => t.id === templateId);
    if (!tpl) return;
    setSubject(tpl.subject || '');
    setMessage(tpl.textBody || tpl.htmlBody || '');
  };

  const handleSend = async (e) => {
    e.preventDefault();
    if (!subject.trim() || !message.trim()) {
      toast('Subject and email message are required', 'warning');
      return;
    }
    setSending(true);
    try {
      const res = await api.post('/crm/send-email', {
        ...payloadTarget,
        templateId: selectedTemplateId || undefined,
        subject: subject.trim(),
        message: message.trim()
      });
      toast(`Email sent to ${res.sentCount || 1} recipient(s)!`, 'success');
      if (onSent) onSent(res);
      onClose();
    } catch (err) {
      toast(err.message || 'Failed to send email', 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <div {...getModalBackdropProps(onClose)}>
      <div className="crm-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="crm-modal-header">
          <div>
            <h3 className="crm-modal-title">Send Email</h3>
            <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
              To: <strong>{recipientsLabel}</strong>
            </div>
          </div>
          <button type="button" className="crm-btn-icon-ghost" onClick={onClose}>✕</button>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap', marginBottom: '0.85rem' }}>
          <div style={{ display: 'inline-flex', gap: '0.45rem', alignItems: 'center', flexWrap: 'wrap', flex: '1 1 240px' }}>
            <span style={{ fontSize: '11.5px', color: '#64748b', fontWeight: 600 }}>Template:</span>
            <select
              className="crm-select"
              style={{ maxWidth: '240px', padding: '0.32rem 0.6rem', fontSize: '12px' }}
              value={selectedTemplateId}
              onChange={(e) => handleTemplateSelect(e.target.value)}
            >
              <option value="">-- Choose Saved Template --</option>
              {templates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name} ({tpl.category})
                </option>
              ))}
            </select>
          </div>
          <div style={{ display: 'inline-flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '11.5px', color: '#64748b', fontWeight: 600 }}>Personalise:</span>
            {['{{name}}', '{{company}}', '{{designation}}'].map((tok) => (
              <button
                key={tok}
                type="button"
                className="crm-pill-badge"
                style={{ border: 'none', cursor: 'pointer' }}
                onClick={() => insertToken(tok)}
              >
                + {tok}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleSend}>
          <div className="crm-form-grid">
            <div className="crm-form-field full">
              <label className="crm-field-label">Subject *</label>
              <input
                className="crm-input"
                required
                placeholder="Enter email subject..."
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
            </div>
            <div className="crm-form-field full">
              <label className="crm-field-label">Message *</label>
              <textarea
                className="crm-textarea"
                required
                style={{ minHeight: '170px' }}
                placeholder="Write your email message... Use {{name}} or {{company}} so only the recipient's details change."
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            </div>
          </div>

          <div className="crm-modal-actions">
            <button type="button" className="crm-btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="crm-btn-primary" disabled={sending}>
              {sending ? 'Sending...' : 'Send Email'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
