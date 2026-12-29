import React, { useState } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import DocumentTypeSetup from './DocumentTypeSetup';

const SECTIONS = [
  { kind: 'department', title: 'Departments', hint: 'Used on the Job tab and the directory filter.' },
  { kind: 'designation', title: 'Designations', hint: 'Renaming one updates everyone who has it.' },
  { kind: 'onboarding', title: 'Onboarding checklist', hint: 'Extra items added after the standard steps (offer letter, documents, job details, leave rule, policies and laptop), which every new employee gets. Changes apply to future joiners.' },
  { kind: 'exit', title: 'Exit checklist', hint: 'Copied when an exit starts. Changes apply to future exits.' }
];

function EditableList({ kind, title, hint, items }) {
  const { alert, confirm } = useAlert();
  const [newName, setNewName] = useState('');
  const [editing, setEditing] = useState(null); // { id, name }
  const [busy, setBusy] = useState(false);

  // The page reloads the lists after every change
  const run = async (action, onDone) => {
    setBusy(true);
    try {
      await action();
      onDone?.();
    } catch (error) {
      alert(error.message, 'error', 'Not Saved');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="emp-card emp-section">
      <h3>{title}</h3>
      <p className="emp-hint">{hint}</p>
      <ul className="emp-list">
        {items.length === 0 && <li className="emp-hint">Nothing added yet.</li>}
        {items.map(item => (
          <li key={item.id}>
            {editing?.id === item.id ? (
              <form className="emp-inline-form" onSubmit={e => { e.preventDefault(); run(() => api.put(`/hr/lists/${item.id}`, { name: editing.name }), () => setEditing(null)); }}>
                <input className="emp-input" aria-label={`Rename ${item.name}`} value={editing.name} maxLength={100} required autoFocus onChange={e => setEditing({ ...editing, name: e.target.value })} />
                <button type="submit" className="emp-btn emp-btn-primary" disabled={busy}>Save</button>
                <button type="button" className="emp-btn" onClick={() => setEditing(null)}>Cancel</button>
              </form>
            ) : (
              <>
                <span>{item.name}</span>
                <button type="button" className="emp-link" aria-label={`Rename ${item.name}`} onClick={() => setEditing({ id: item.id, name: item.name })}>Rename</button>
                <button type="button" className="emp-link emp-link-danger" aria-label={`Delete ${item.name}`} disabled={busy} onClick={() => confirm(`Delete "${item.name}"?`, () => run(() => api.delete(`/hr/lists/${item.id}`)), 'Delete Entry')}>Delete</button>
              </>
            )}
          </li>
        ))}
      </ul>
      <form className="emp-inline-form" onSubmit={e => { e.preventDefault(); run(() => api.post('/hr/lists', { kind, name: newName }), () => setNewName('')); }}>
        <input className="emp-input" aria-label={`Add to ${title}`} placeholder="Add new" value={newName} maxLength={100} required onChange={e => setNewName(e.target.value)} />
        <button type="submit" className="emp-btn" disabled={busy}>Add</button>
      </form>
    </section>
  );
}

export default function EmployeeSetup({ lists }) {
  return (
    <div className="emp-setup">
      {SECTIONS.map(section => <EditableList key={section.kind} {...section} items={lists[section.kind]} />)}
      <DocumentTypeSetup />
    </div>
  );
}
