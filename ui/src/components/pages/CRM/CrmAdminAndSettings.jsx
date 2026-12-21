import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import './CrmModule.css';

export function CrmUsersRolesView({ onSwitchWorkspaceTab }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/users')
      .then((res) => setUsers(Array.isArray(res) ? res : []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="crm-module-page page-container">
      <div className="crm-page-toolbar">
        <div>
          <h2 className="crm-page-heading">CRM Users & Roles</h2>
          <p className="crm-page-subheading">
            Only Administrators can access the CRM workspace. Manage user accounts and roles in Administration.
          </p>
        </div>
        <div className="crm-toolbar-right">
          <button type="button" className="crm-btn-secondary" onClick={() => onSwitchWorkspaceTab('users')}>
            Open Users Directory
          </button>
          <button type="button" className="crm-btn-primary" onClick={() => onSwitchWorkspaceTab('roles')}>
            Manage Roles
          </button>
        </div>
      </div>

      <div className="crm-card">
        <div className="crm-table-scroll">
          <table className="crm-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Email</th>
                <th>Role</th>
                <th>CRM Access</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan="5" style={{ textAlign: 'center', padding: '2rem', color: '#94a3b8' }}>Loading users...</td></tr>
              ) : users.length === 0 ? (
                <tr><td colSpan="5" style={{ textAlign: 'center', padding: '2rem', color: '#94a3b8' }}>No users found.</td></tr>
              ) : (
                users.map((u) => {
                  const isAdmin = (u.role || '').trim().toLowerCase() === 'admin';
                  return (
                    <tr key={u.id}>
                      <td style={{ fontWeight: 600 }}>{u.fullName || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email}</td>
                      <td>{u.email || '—'}</td>
                      <td><span className={`crm-pill-badge ${isAdmin ? '' : 'slate'}`}>{u.role || 'Employee'}</span></td>
                      <td>
                        <span className={`crm-pill-badge ${isAdmin ? 'green' : 'red'}`}>
                          {isAdmin ? 'Full Admin Access' : 'Restricted'}
                        </span>
                      </td>
                      <td><span className={`crm-pill-badge ${u.status === 'Active' ? 'green' : 'slate'}`}>{u.status || 'Active'}</span></td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function CrmCustomFieldsView() {
  const [fields, setFields] = useState([]);
  const [loading, setLoading] = useState(true);
  const [entityFilter, setEntityFilter] = useState('All');
  const [form, setForm] = useState({
    entityType: 'Lead',
    label: '',
    fieldType: 'Text',
    options: '',
    isRequired: false
  });
  const [saving, setSaving] = useState(false);
  const { confirm, toast } = useAlert();

  const loadFields = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/crm/custom-fields');
      setFields(Array.isArray(res) ? res : []);
    } catch (err) {
      toast(err.message || 'Failed to load custom fields', 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadFields();
  }, [loadFields]);

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!form.label.trim()) return;
    setSaving(true);
    try {
      const created = await api.post('/crm/custom-fields', form);
      setFields((prev) => [...prev, created]);
      setForm({ entityType: form.entityType, label: '', fieldType: 'Text', options: '', isRequired: false });
      toast('Custom field added', 'success');
    } catch (err) {
      toast(err.message || 'Failed to add custom field', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (field) => {
    const ok = await confirm(`Delete custom field "${field.label}"?`);
    if (!ok) return;
    try {
      await api.delete(`/crm/custom-fields/${field.id}`);
      setFields((prev) => prev.filter((f) => f.id !== field.id));
      toast('Custom field removed', 'info');
    } catch (err) {
      toast(err.message || 'Failed to delete field', 'error');
    }
  };

  const visibleFields = entityFilter === 'All' ? fields : fields.filter((f) => f.entityType === entityFilter);

  return (
    <div className="crm-module-page page-container">
      <div className="crm-page-toolbar">
        <div>
          <h2 className="crm-page-heading">Custom Fields</h2>
          <p className="crm-page-subheading">Define extra fields displayed automatically in Leads, Contacts, and Companies forms.</p>
        </div>
      </div>

      <div className="crm-card" style={{ marginBottom: '1.25rem' }}>
        <div className="crm-card-header">
          <h3 className="crm-card-title">Add Custom Field</h3>
        </div>
        <div className="crm-card-body">
          <form onSubmit={handleCreate}>
            <div className="crm-form-grid">
              <div className="crm-form-field">
                <label className="crm-field-label">Module *</label>
                <select className="crm-select" value={form.entityType} onChange={(e) => setForm({ ...form, entityType: e.target.value })}>
                  <option value="Lead">Lead</option>
                  <option value="Contact">Contact</option>
                  <option value="Company">Company</option>
                </select>
              </div>
              <div className="crm-form-field">
                <label className="crm-field-label">Field Label *</label>
                <input className="crm-input" required placeholder="e.g. Budget, LinkedIn URL..." value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} />
              </div>
              <div className="crm-form-field">
                <label className="crm-field-label">Field Type</label>
                <select className="crm-select" value={form.fieldType} onChange={(e) => setForm({ ...form, fieldType: e.target.value })}>
                  <option value="Text">Text</option>
                  <option value="Number">Number</option>
                  <option value="Date">Date</option>
                  <option value="Email">Email</option>
                  <option value="Phone">Phone</option>
                  <option value="Select">Select Dropdown</option>
                </select>
              </div>
              <div className="crm-form-field">
                <label className="crm-field-label">Select Options (comma separated)</label>
                <input
                  className="crm-input"
                  disabled={form.fieldType !== 'Select'}
                  placeholder="Option A, Option B..."
                  value={form.options}
                  onChange={(e) => setForm({ ...form, options: e.target.value })}
                />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.85rem' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '12.5px', cursor: 'pointer' }}>
                <input type="checkbox" checked={form.isRequired} onChange={(e) => setForm({ ...form, isRequired: e.target.checked })} />
                Required field
              </label>
              <button type="submit" className="crm-btn-primary" disabled={saving}>
                {saving ? 'Adding...' : '+ Add Custom Field'}
              </button>
            </div>
          </form>
        </div>
      </div>

      <div className="crm-tabs-strip">
        {['All', 'Lead', 'Contact', 'Company'].map((tab) => (
          <button key={tab} type="button" className={`crm-tab-btn ${entityFilter === tab ? 'active' : ''}`} onClick={() => setEntityFilter(tab)}>
            {tab}
          </button>
        ))}
      </div>

      <div className="crm-card">
        <div className="crm-table-scroll">
          <table className="crm-table">
            <thead>
              <tr>
                <th>Module</th>
                <th>Label</th>
                <th>Key</th>
                <th>Type</th>
                <th>Required</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan="6" style={{ textAlign: 'center', padding: '2rem', color: '#94a3b8' }}>Loading...</td></tr>
              ) : visibleFields.length === 0 ? (
                <tr><td colSpan="6" style={{ textAlign: 'center', padding: '2rem', color: '#94a3b8' }}>No custom fields defined yet.</td></tr>
              ) : (
                visibleFields.map((f) => (
                  <tr key={f.id}>
                    <td><span className="crm-pill-badge">{f.entityType}</span></td>
                    <td style={{ fontWeight: 600 }}>{f.label}</td>
                    <td style={{ fontFamily: 'monospace', fontSize: '12px' }}>{f.fieldKey}</td>
                    <td>{f.fieldType}{f.fieldType === 'Select' && f.options ? ` (${f.options})` : ''}</td>
                    <td>{f.isRequired ? 'Yes' : 'No'}</td>
                    <td style={{ textAlign: 'right' }}>
                      <button type="button" className="crm-btn-danger-ghost" onClick={() => handleDelete(f)}>
                        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2">
                          <polyline points="3 6 5 6 21 6" />
                          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                        </svg>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function CrmSettingsView() {
  const [form, setForm] = useState({
    companyName: 'Spagylo CRM',
    companyEmail: '',
    companyPhone: '',
    companyAddress: '',
    brandColor: '#2563eb',
    leadStagesText: 'New, Contacted, Qualified, Proposal Sent, Converted, Lost',
    leadSourcesText: 'Website, Facebook, Google, Referral, LinkedIn, Email, Other',
    contactTagsText: 'VIP, Newsletter, Customer, Partner, Hot',
    emailProvider: 'AWS SES',
    smtpHost: '',
    smtpPort: 587,
    smtpUser: '',
    smtpFromName: '',
    smtpFromEmail: ''
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const { toast } = useAlert();

  useEffect(() => {
    api.get('/crm/settings')
      .then((res) => {
        if (!res) return;
        setForm({
          companyName: res.companyName || 'Spagylo CRM',
          companyEmail: res.companyEmail || '',
          companyPhone: res.companyPhone || '',
          companyAddress: res.companyAddress || '',
          brandColor: res.brandColor || '#2563eb',
          leadStagesText: (res.leadStages || []).join(', '),
          leadSourcesText: (res.leadSources || []).join(', '),
          contactTagsText: (res.contactTags || []).join(', '),
          emailProvider: res.emailProvider || 'AWS SES',
          smtpHost: res.smtpHost || '',
          smtpPort: res.smtpPort || 587,
          smtpUser: res.smtpUser || '',
          smtpFromName: res.smtpFromName || '',
          smtpFromEmail: res.smtpFromEmail || ''
        });
      })
      .catch((err) => toast(err.message || 'Failed to load settings', 'error'))
      .finally(() => setLoading(false));
  }, [toast]);

  const splitList = (text) =>
    text.split(',').map((s) => s.trim()).filter(Boolean);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.put('/crm/settings', {
        companyName: form.companyName,
        companyEmail: form.companyEmail,
        companyPhone: form.companyPhone,
        companyAddress: form.companyAddress,
        brandColor: form.brandColor,
        leadStages: splitList(form.leadStagesText),
        leadSources: splitList(form.leadSourcesText),
        contactTags: splitList(form.contactTagsText),
        emailProvider: form.emailProvider,
        smtpHost: form.smtpHost,
        smtpPort: Number(form.smtpPort) || 587,
        smtpUser: form.smtpUser,
        smtpFromName: form.smtpFromName,
        smtpFromEmail: form.smtpFromEmail
      });
      toast('CRM Settings saved', 'success');
    } catch (err) {
      toast(err.message || 'Failed to save settings', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="loading-screen">Loading CRM Settings...</div>;
  }

  return (
    <div className="crm-module-page page-container">
      <div className="crm-page-toolbar">
        <div>
          <h2 className="crm-page-heading">CRM Settings & Administration</h2>
          <p className="crm-page-subheading">Configure lead stages, sources, contact tags, email provider, and company branding.</p>
        </div>
      </div>

      <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
        <div className="crm-card">
          <div className="crm-card-header"><h3 className="crm-card-title">Pipeline & Contact Configuration</h3></div>
          <div className="crm-card-body">
            <div className="crm-form-grid">
              <div className="crm-form-field full">
                <label className="crm-field-label">Lead Stages (comma separated)</label>
                <input className="crm-input" value={form.leadStagesText} onChange={(e) => setForm({ ...form, leadStagesText: e.target.value })} />
              </div>
              <div className="crm-form-field full">
                <label className="crm-field-label">Lead Sources (comma separated)</label>
                <input className="crm-input" value={form.leadSourcesText} onChange={(e) => setForm({ ...form, leadSourcesText: e.target.value })} />
              </div>
              <div className="crm-form-field full">
                <label className="crm-field-label">Default Contact Tags (comma separated)</label>
                <input className="crm-input" value={form.contactTagsText} onChange={(e) => setForm({ ...form, contactTagsText: e.target.value })} />
              </div>
            </div>
          </div>
        </div>

        <div className="crm-card">
          <div className="crm-card-header"><h3 className="crm-card-title">Company Details & Branding</h3></div>
          <div className="crm-card-body">
            <div className="crm-form-grid">
              <div className="crm-form-field">
                <label className="crm-field-label">Company Name</label>
                <input className="crm-input" value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })} />
              </div>
              <div className="crm-form-field">
                <label className="crm-field-label">Brand Accent Color</label>
                <input type="color" className="crm-input" style={{ height: '38px', padding: '4px' }} value={form.brandColor} onChange={(e) => setForm({ ...form, brandColor: e.target.value })} />
              </div>
              <div className="crm-form-field">
                <label className="crm-field-label">Company Email</label>
                <input type="email" className="crm-input" value={form.companyEmail} onChange={(e) => setForm({ ...form, companyEmail: e.target.value })} />
              </div>
              <div className="crm-form-field">
                <label className="crm-field-label">Company Phone</label>
                <input className="crm-input" value={form.companyPhone} onChange={(e) => setForm({ ...form, companyPhone: e.target.value })} />
              </div>
              <div className="crm-form-field full">
                <label className="crm-field-label">Address</label>
                <input className="crm-input" value={form.companyAddress} onChange={(e) => setForm({ ...form, companyAddress: e.target.value })} />
              </div>
            </div>
          </div>
        </div>

        <div className="crm-card">
          <div className="crm-card-header"><h3 className="crm-card-title">Email Provider / SMTP Settings</h3></div>
          <div className="crm-card-body">
            <div className="crm-form-grid">
              <div className="crm-form-field">
                <label className="crm-field-label">Email Provider</label>
                <select className="crm-select" value={form.emailProvider} onChange={(e) => setForm({ ...form, emailProvider: e.target.value })}>
                  <option value="AWS SES">AWS SES (Configured in Server Env)</option>
                  <option value="Custom SMTP">Custom SMTP</option>
                </select>
              </div>
              <div className="crm-form-field">
                <label className="crm-field-label">From Name</label>
                <input className="crm-input" placeholder="e.g. Spagylo Team" value={form.smtpFromName} onChange={(e) => setForm({ ...form, smtpFromName: e.target.value })} />
              </div>
              <div className="crm-form-field">
                <label className="crm-field-label">From Email</label>
                <input type="email" className="crm-input" placeholder="admin@spagylo.com" value={form.smtpFromEmail} onChange={(e) => setForm({ ...form, smtpFromEmail: e.target.value })} />
              </div>
              <div className="crm-form-field">
                <label className="crm-field-label">SMTP Host</label>
                <input className="crm-input" placeholder="smtp.example.com" value={form.smtpHost} onChange={(e) => setForm({ ...form, smtpHost: e.target.value })} />
              </div>
              <div className="crm-form-field">
                <label className="crm-field-label">SMTP Port</label>
                <input type="number" className="crm-input" value={form.smtpPort} onChange={(e) => setForm({ ...form, smtpPort: e.target.value })} />
              </div>
              <div className="crm-form-field">
                <label className="crm-field-label">SMTP Username</label>
                <input className="crm-input" value={form.smtpUser} onChange={(e) => setForm({ ...form, smtpUser: e.target.value })} />
              </div>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="submit" className="crm-btn-primary" disabled={saving}>
            {saving ? 'Saving Settings...' : 'Save CRM Settings'}
          </button>
        </div>
      </form>
    </div>
  );
}
