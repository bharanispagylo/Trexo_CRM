import React, { useEffect, useState } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { Avatar, EditableTab, FieldInputs, FieldValues, getStatus } from './employeeShared';

const uploadPhoto = async (file) => {
  const form = new FormData();
  form.append('file', file);
  form.append('upload_preset', process.env.REACT_APP_CLOUDINARY_UPLOAD_PRESET || 'img_default');
  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${process.env.REACT_APP_CLOUDINARY_CLOUD_NAME}/image/upload`,
    { method: 'POST', body: form }
  );
  const result = await response.json();
  if (!result.secure_url) throw new Error(result.error?.message || 'Upload failed');
  return result.secure_url;
};

function PhotoField({ employee, photo, onChange }) {
  const { alert } = useAlert();
  const [uploading, setUploading] = useState(false);
  const handleFile = async (e) => {
    const file = e.target.files[0];
    e.target.value = ''; // Lets the same file be chosen again
    if (!file) return;
    setUploading(true);
    try {
      onChange(await uploadPhoto(file));
    } catch (error) {
      alert(`The photo could not be uploaded: ${error.message}`, 'error', 'Upload Failed');
    } finally {
      setUploading(false);
    }
  };
  return (
    <div className="emp-photo-field">
      <Avatar employee={{ ...employee, photo }} large />
      <label className="emp-field">
        <span>{uploading ? 'Uploading...' : 'Photo'}</span>
        <input type="file" accept="image/*" disabled={uploading} onChange={handleFile} />
      </label>
      {photo && <button type="button" className="emp-link emp-link-danger" disabled={uploading} onClick={() => onChange('')}>Remove photo</button>}
    </div>
  );
}

// Moves someone's tasks to a colleague, and deletes the account once it has none
function AccountRemoval({ employee, people, onDeleted }) {
  const { alert, confirm } = useAlert();
  const [taskCount, setTaskCount] = useState(null); // null until loaded
  const [toUserId, setToUserId] = useState('');
  const [busy, setBusy] = useState(false);
  const { id, name } = employee;

  useEffect(() => {
    let current = true;
    api.get(`/users/${id}/tasks`)
      .then(tasks => current && setTaskCount(tasks.length))
      .catch(error => console.error('Could not load assigned tasks:', error));
    return () => { current = false; };
  }, [id]);

  const run = async (action) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      alert(error.message, 'error', 'Not Done');
    } finally {
      setBusy(false);
    }
  };

  const handleReassign = (e) => {
    e.preventDefault();
    run(async () => {
      const { updatedCount } = await api.post(`/users/${id}/reassign-tasks`, { newUserId: toUserId });
      setTaskCount(0);
      setToUserId('');
      alert(`${updatedCount} task${updatedCount === 1 ? '' : 's'} reassigned.`, 'success');
    });
  };

  const handleDelete = () => confirm(
    `Permanently delete ${name}? Their login, profile and comments are removed. This cannot be undone.`,
    () => run(async () => {
      await api.delete(`/users/${id}`);
      alert(`${name} was deleted.`, 'success');
      onDeleted();
    }),
    'Delete Employee'
  );

  return (
    <section className="emp-card emp-section">
      <h3>Reassign tasks or delete</h3>
      <p className="emp-hint">If {name} is leaving the company, use the Exit tab instead: it keeps their records. Delete is for accounts added by mistake.</p>
      {taskCount > 0 && (
        <form className="emp-inline-form" onSubmit={handleReassign}>
          <select className="emp-input" aria-label="Reassign tasks to" required value={toUserId} onChange={e => setToUserId(e.target.value)}>
            <option value="">Reassign {taskCount} task{taskCount === 1 ? '' : 's'} to</option>
            {people.filter(p => p.id !== id && ['Active', 'Onboarding'].includes(getStatus(p))).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <button type="submit" className="emp-btn" disabled={busy}>Reassign</button>
        </form>
      )}
      <div className="emp-form-actions">
        <button type="button" className="emp-btn emp-btn-danger" disabled={busy || taskCount !== 0} title={taskCount ? 'Reassign their tasks first' : undefined} onClick={handleDelete}>Delete Employee</button>
      </div>
    </section>
  );
}

// Emails a new temporary password to their personal email; they choose their own at the next sign-in
function LoginEmail({ employee }) {
  const { alert, confirm } = useAlert();
  const [sending, setSending] = useState(false);
  const send = () => confirm(
    `Email ${employee.name} a new temporary password at ${employee.personalEmail}? Their current password will stop working, and they will choose a new one when they sign in.`,
    async () => {
      setSending(true);
      try {
        const { sentTo } = await api.post(`/hr/employees/${employee.id}/send-login`, {});
        alert(`Login details sent to ${sentTo}.`, 'success', 'Email Sent');
      } catch (error) {
        alert(error.message, 'error', 'Not Sent');
      } finally {
        setSending(false);
      }
    },
    'Email Login Details'
  );
  return (
    <section className="emp-card emp-section">
      <h3>Login details</h3>
      {employee.personalEmail ? (
        <div className="emp-policy-points">
          <button type="button" className="emp-btn" onClick={send} disabled={sending}>{sending ? 'Sending...' : 'Email login details'}</button>
          <span className="emp-hint">Sends their work email and a new temporary password to {employee.personalEmail}.</span>
        </div>
      ) : <p className="emp-hint">Add their personal email on the Personal tab to email them their login details.</p>}
    </section>
  );
}

// The Account tab: how someone signs in, and what they can do. Only Admins see it.
export default function EmployeeAccount({ employee, people, selfId, onSaved, onDeleted }) {
  const [roles, setRoles] = useState(['Admin', 'Employee']);
  const { id, lifecycle, accountStatus } = employee;

  useEffect(() => {
    api.get('/roles/permissions')
      .then(rows => setRoles([...new Set(['Admin', 'Employee', ...rows.map(r => r.role)])].sort((a, b) => a.localeCompare(b))))
      .catch(error => console.error('Could not load roles:', error));
  }, []);

  const fields = [
    { name: 'firstName', label: 'First name', required: true, maxLength: 50 },
    { name: 'lastName', label: 'Last name', required: true, maxLength: 50 },
    { name: 'email', label: 'Work email (used to sign in)', type: 'email', required: true },
    { name: 'empId', label: 'Employee ID', maxLength: 10, pattern: '[A-Za-z0-9\\-]{3,10}', title: '3 to 10 letters, numbers or dashes' },
    { name: 'role', label: 'Role', options: roles, required: true },
    // Someone who has left comes back through Reinstate on the Exit tab
    ...(lifecycle === 'Exited' ? [] : [{ name: 'status', label: 'Can sign in', options: [{ value: 'Active', label: 'Yes' }, { value: 'Inactive', label: 'No' }], required: true }])
  ];
  const passwordField = { name: 'password', label: 'New password (leave empty to keep the current one)', type: 'password', minLength: 6, autoComplete: 'new-password' };
  const values = {
    firstName: employee.firstName, lastName: employee.lastName, email: employee.email, empId: employee.empId,
    role: employee.role, status: accountStatus, profileImage: employee.photo, password: ''
  };

  const save = async ({ password, status, ...account }) => {
    await api.put(`/users/${id}`, {
      ...account,
      ...(lifecycle !== 'Exited' && { status }),
      ...(password && { password })
    });
    await onSaved();
  };

  return (
    <>
      <EditableTab canEdit initial={values} onSave={save}>
        {(draft, change) => (
          <section className="emp-card emp-section">
            <h3>Account</h3>
            {draft ? (
              <>
                <PhotoField employee={employee} photo={draft.profileImage} onChange={url => change('profileImage', url)} />
                <FieldInputs fields={[...fields, passwordField]} values={draft} onChange={change} idPrefix="account" />
              </>
            ) : <FieldValues fields={fields} values={values} />}
          </section>
        )}
      </EditableTab>
      {id !== selfId && lifecycle !== 'Exited' && <LoginEmail employee={employee} />}
      {id !== selfId && <AccountRemoval key={id} employee={employee} people={people} onDeleted={onDeleted} />}
    </>
  );
}
