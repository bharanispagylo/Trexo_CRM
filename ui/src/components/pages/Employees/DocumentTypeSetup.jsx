import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';

const roleLabel = role => role.charAt(0).toUpperCase() + role.slice(1);
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

// Role checkboxes: the roles that may skip the document
function OptionalRoles({ roles, selected, onChange, idPrefix }) {
  if (!roles.length) return null;
  const toggle = role => onChange(selected.includes(role) ? selected.filter(r => r !== role) : [...selected, role]);
  return (
    <fieldset className="emp-doc-roles">
      <legend>Optional for</legend>
      {roles.map(role => (
        <label key={role} className="emp-doc-role">
          <input type="checkbox" id={`${idPrefix}-${role}`} checked={selected.includes(role)} onChange={() => toggle(role)} />
          {roleLabel(role)}
        </label>
      ))}
    </fieldset>
  );
}

// Employees → Setup → Documents: the standard documents every employee is asked for
export default function DocumentTypeSetup() {
  const { alert, confirm } = useAlert();
  const [types, setTypes] = useState(null);
  const [roles, setRoles] = useState([]); // Lower case, without Admin
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null); // { id, name, optionalRoles }
  const [draft, setDraft] = useState({ name: '', optionalRoles: [], applyToCurrent: true });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setTypes((await api.get('/employee-documents/types', { fresh: true })).documentTypes);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load();
    api.get('/roles/permissions')
      .then(rows => setRoles([...new Set(['employee', ...(rows || []).map(r => String(r.role || '').toLowerCase())])].filter(r => r && r !== 'admin' && r !== 'prospective').sort()))
      .catch(err => console.error('Could not load roles:', err));
  }, [load]);

  const run = async (action, onDone) => {
    setBusy(true);
    try {
      const result = await action();
      if (result?.documentTypes) setTypes(result.documentTypes);
      onDone?.(result);
    } catch (err) {
      alert(err.message, 'error', 'Not Saved');
    } finally {
      setBusy(false);
    }
  };

  // Roles already ticked on a document stay listed, even if no one has that role any more
  const allRoles = [...new Set([...roles, ...(types || []).flatMap(t => t.optionalRoles)])].sort();

  const add = (e) => {
    e.preventDefault();
    run(() => api.post('/employee-documents/types', draft), (result) => {
      alert(draft.applyToCurrent
        ? `"${draft.name.trim()}" added. ${plural(result.assignedCount || 0, 'current employee')} now ${result.assignedCount === 1 ? 'needs' : 'need'} to upload it.`
        : `"${draft.name.trim()}" added. New employees will be asked for it.`, 'success', 'Added');
      setDraft({ name: '', optionalRoles: [], applyToCurrent: true });
    });
  };

  const save = (e) => {
    e.preventDefault();
    run(() => api.put(`/employee-documents/types/${editing.id}`, { name: editing.name, optionalRoles: editing.optionalRoles }), () => setEditing(null));
  };

  const remove = (type) => confirm(
    `Stop asking for "${type.name}"? Employees who have not uploaded it yet no longer need to. Files already uploaded are kept.`,
    () => run(() => api.delete(`/employee-documents/types/${type.id}`), (result) => {
      if (result.removedCount) alert(`Taken off ${plural(result.removedCount, 'employee')}'s list.`, 'success', 'Deleted');
    }),
    'Delete Document'
  );

  return (
    <section className="emp-card emp-section emp-doc-setup">
      <h3>Documents</h3>
      <p className="emp-hint">
        The documents every employee is asked to upload. Renaming one renames it for everyone. To ask one person for something extra,
        or to take a document off their list, use Manage Documents on their Documents tab.
      </p>
      {!types ? (
        <p className="emp-hint">{error ? `Could not load the list: ${error}` : 'Loading...'}</p>
      ) : (
        <ul className="emp-list">
          {types.length === 0 && <li className="emp-hint">No standard documents. New employees are not asked for any.</li>}
          {types.map(type => (
            <li key={type.id} className={editing?.id === type.id ? 'emp-step' : undefined}>
              {editing?.id === type.id ? (
                <form className="emp-doc-edit" onSubmit={save}>
                  <input className="emp-input" aria-label={`Rename ${type.name}`} value={editing.name} maxLength={100} required autoFocus onChange={e => setEditing({ ...editing, name: e.target.value })} />
                  <OptionalRoles roles={allRoles} selected={editing.optionalRoles} onChange={optionalRoles => setEditing({ ...editing, optionalRoles })} idPrefix={`edit-${type.id}`} />
                  <div className="emp-form-actions">
                    <button type="button" className="emp-btn" onClick={() => setEditing(null)}>Cancel</button>
                    <button type="submit" className="emp-btn emp-btn-primary" disabled={busy}>Save</button>
                  </div>
                </form>
              ) : (
                <>
                  <span>
                    {type.name}
                    {type.optionalRoles.length > 0 && <small className="emp-doc-optional">Optional for {type.optionalRoles.map(roleLabel).join(', ')}</small>}
                  </span>
                  <button type="button" className="emp-link" aria-label={`Edit ${type.name}`} onClick={() => setEditing({ id: type.id, name: type.name, optionalRoles: type.optionalRoles })}>Edit</button>
                  <button type="button" className="emp-link emp-link-danger" aria-label={`Delete ${type.name}`} disabled={busy} onClick={() => remove(type)}>Delete</button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {types && (
        <form className="emp-doc-add" onSubmit={add}>
          <div className="emp-inline-form">
            <input className="emp-input" aria-label="Add a document" placeholder="Add a document, e.g. Medical Fitness Certificate" value={draft.name} maxLength={100} required onChange={e => setDraft({ ...draft, name: e.target.value })} />
            <button type="submit" className="emp-btn" disabled={busy}>Add</button>
          </div>
          <OptionalRoles roles={allRoles} selected={draft.optionalRoles} onChange={optionalRoles => setDraft({ ...draft, optionalRoles })} idPrefix="add" />
          <label className="emp-doc-role">
            <input type="checkbox" checked={draft.applyToCurrent} onChange={e => setDraft({ ...draft, applyToCurrent: e.target.checked })} />
            Also ask current employees (otherwise only people added from now on)
          </label>
        </form>
      )}
    </section>
  );
}
