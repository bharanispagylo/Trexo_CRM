import React, { useEffect, useState } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { FieldInputs, getJobFields } from './employeeShared';

export default function NewEmployee({ lists, people, isAdmin, onCancel, onCreated }) {
  const { alert } = useAlert();
  const [values, setValues] = useState({ role: 'Employee' });
  const [roles, setRoles] = useState(['Admin', 'Employee']);
  const [leaveRules, setLeaveRules] = useState([]);
  const [saving, setSaving] = useState(false);
  const change = (name, value) => setValues(prev => ({ ...prev, [name]: value }));

  useEffect(() => {
    if (!isAdmin) return;
    api.get('/roles/permissions').then(rows => {
      const names = (rows || []).map(r => r.role.charAt(0).toUpperCase() + r.role.slice(1).toLowerCase());
      setRoles([...new Set(['Admin', 'Employee', ...names])].sort((a, b) => a.localeCompare(b)));
    }).catch(error => console.error('Fetch roles error:', error));
    api.get('/leaves/accrual-rules').then(rules => {
      setLeaveRules(rules);
      setValues(prev => ({ leaveRuleId: rules.find(r => r.isDefault)?.id || '', ...prev }));
    }).catch(error => console.error('Fetch accrual rules error:', error));
  }, [isAdmin]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const created = await api.post('/hr/employees', values);
      if (created.loginEmailSent) {
        alert(`${created.name} added. Their login details were emailed to ${values.personalEmail.trim()}.`, 'success', 'Employee Added');
      } else {
        alert(`${created.name} was added, but the login email could not be sent. Try again later with "Email login details" on their Account tab.`, 'warning', 'Login Email Not Sent');
      }
      onCreated(created.id);
    } catch (error) {
      alert(error.message, 'error', 'Could Not Add Employee');
      setSaving(false);
    }
  };

  const accountFields = [
    { name: 'firstName', label: 'First name', required: true, maxLength: 50 },
    { name: 'lastName', label: 'Last name', required: true, maxLength: 50 },
    { name: 'email', label: 'Work email (used to sign in)', type: 'email', required: true },
    { name: 'personalEmail', label: 'Personal email (login details are sent here)', type: 'email', required: true, maxLength: 150 },
    { name: 'empId', label: 'Employee ID', maxLength: 10 },
    { name: 'phone', label: 'Phone', type: 'tel', required: true, maxLength: 20, pattern: '\\+?[0-9\\s\\-]{10,20}', title: 'At least 10 digits' },
    ...(isAdmin ? [{ name: 'role', label: 'Role', options: roles, required: true }] : [])
  ];

  const jobFields = [
    ...getJobFields(lists, people),
    ...(leaveRules.length ? [{ name: 'leaveRuleId', label: 'Leave accrual rule', options: leaveRules.map(r => ({ value: r.id, label: r.name })), required: true }] : [])
  ];

  return (
    <form onSubmit={handleSubmit}>
      <div className="emp-form-header">
        <h2>Add Employee</h2>
        <button type="button" className="emp-btn" onClick={onCancel}>← Back</button>
      </div>
      <section className="emp-card emp-section">
        <h3>Account</h3>
        <FieldInputs fields={accountFields} values={values} onChange={change} idPrefix="new" />
      </section>
      <section className="emp-card emp-section">
        <h3>Job</h3>
        <FieldInputs fields={jobFields} values={values} onChange={change} idPrefix="new" />
        {leaveRules.length > 0 && <p className="emp-hint">Leave starts accruing on the 1st of the month after the join date. Add leave for the joining month in Leave Assignment.</p>}
      </section>
      <div className="emp-form-actions">
        <button type="button" className="emp-btn" onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="submit" className="emp-btn emp-btn-primary" disabled={saving}>{saving ? 'Adding...' : 'Add and Start Onboarding'}</button>
      </div>
    </form>
  );
}
