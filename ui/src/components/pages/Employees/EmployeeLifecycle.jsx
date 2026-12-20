import React, { useState } from 'react';
import { useAlert } from '../../../context/AlertContext';
import { FieldInputs, formatDate, getStatus } from './employeeShared';

export function Checklist({ items, process, canEdit, act }) {
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (...args) => {
    setBusy(true);
    const ok = await act(...args);
    setBusy(false);
    return ok;
  };

  return (
    <>
      <p className="emp-hint">{items.filter(i => i.isDone).length} of {items.length} done</p>
      <ul className="emp-list">
        {items.map(item => (
          <li key={item.id}>
            <label className="emp-check">
              <input type="checkbox" checked={item.isDone} disabled={!canEdit || busy} onChange={e => run('put', `/checklist/${item.id}`, { isDone: e.target.checked })} />
              <span>
                {item.title}
                {item.isDone && <small>{item.doneBy}, {formatDate(item.doneAt)}</small>}
              </span>
            </label>
            {canEdit && <button type="button" className="emp-link emp-link-danger" aria-label={`Remove ${item.title}`} disabled={busy} onClick={() => run('delete', `/checklist/${item.id}`)}>Remove</button>}
          </li>
        ))}
      </ul>
      {canEdit && (
        <form className="emp-inline-form" onSubmit={async e => { e.preventDefault(); if (await run('post', '/checklist', { process, title })) setTitle(''); }}>
          <input className="emp-input" aria-label="New checklist item" placeholder="Add an item for this person" value={title} maxLength={100} required onChange={e => setTitle(e.target.value)} />
          <button type="submit" className="emp-btn" disabled={busy}>Add</button>
        </form>
      )}
    </>
  );
}

const DETAIL_NAMES = ['exitType', 'resignationDate', 'lastWorkingDay', 'exitReason'];

export function ExitPanel({ employee, lists, people, canEdit, isAdmin, act }) {
  const { confirm } = useAlert();
  const [draft, setDraft] = useState(null);
  const [toUserId, setToUserId] = useState('');
  const { lifecycle, name, openTaskCount = 0, directReports = [] } = employee;
  const checklist = employee.checklist.filter(c => c.process === 'exit');

  const fields = [
    { name: 'exitType', label: 'Type of exit', options: lists.exitTypes, required: true },
    { name: 'resignationDate', label: 'Notice given on', type: 'date', required: true },
    { name: 'lastWorkingDay', label: 'Last working day', type: 'date', required: true, min: draft?.resignationDate || undefined },
    { name: 'exitReason', label: 'Reason or notes (only HR sees this)', type: 'textarea', wide: true, maxLength: 1000 }
  ];

  if (draft) {
    return (
      <form className="emp-card emp-section" onSubmit={async e => { e.preventDefault(); if (await act('post', '/exit', draft, 'Exit details saved.')) setDraft(null); }}>
        <h3>Exit details</h3>
        <FieldInputs fields={fields} values={draft} onChange={(field, value) => setDraft({ ...draft, [field]: value })} />
        <div className="emp-form-actions">
          <button type="button" className="emp-btn" onClick={() => setDraft(null)}>Cancel</button>
          <button type="submit" className="emp-btn emp-btn-primary">{lifecycle === 'Exiting' ? 'Save' : 'Start Exit'}</button>
        </div>
      </form>
    );
  }

  if (!['Exiting', 'Exited'].includes(lifecycle)) {
    return (
      <section className="emp-card emp-section">
        <h3>Exit</h3>
        <p className="emp-hint">Records the last working day and creates the exit checklist. {name} can keep signing in until the exit is completed.</p>
        <button type="button" className="emp-btn emp-btn-danger" onClick={() => setDraft({})}>Start Exit</button>
      </section>
    );
  }

  const details = (
    <section className="emp-card emp-section">
      <h3>Exit details</h3>
      <dl className="emp-grid">
        <div className="emp-field"><dt>Type</dt><dd>{employee.exitType}</dd></div>
        <div className="emp-field"><dt>Notice given on</dt><dd>{formatDate(employee.resignationDate)}</dd></div>
        <div className="emp-field"><dt>Last working day</dt><dd>{formatDate(employee.lastWorkingDay)}</dd></div>
        {lifecycle === 'Exited' && <div className="emp-field"><dt>Completed</dt><dd>{formatDate(employee.exitedAt)} by {employee.exitedBy}</dd></div>}
        <div className="emp-field emp-field-wide"><dt>Reason or notes</dt><dd>{employee.exitReason || '—'}</dd></div>
      </dl>
      {canEdit && lifecycle === 'Exiting' && (
        <div className="emp-form-actions">
          <button type="button" className="emp-btn" onClick={() => confirm(`Cancel the exit of ${name}? The exit details and checklist are removed.`, () => act('delete', '/exit', undefined, 'Exit cancelled.'), 'Cancel Exit')}>Cancel Exit</button>
          <button type="button" className="emp-btn" onClick={() => setDraft(Object.fromEntries(DETAIL_NAMES.map(n => [n, employee[n]])))}>Edit</button>
        </div>
      )}
    </section>
  );

  if (lifecycle === 'Exited') {
    return (
      <>
        {details}
        <section className="emp-card emp-section">
          <h3>Exit checklist</h3>
          <Checklist items={checklist} process="exit" canEdit={false} act={act} />
        </section>
        {canEdit && isAdmin && (
          <section className="emp-card emp-section">
            <h3>Reinstate</h3>
            <p className="emp-hint">Lets {name} sign in again and removes the exit details. Set a new leave accrual end date in Leave Assignment afterwards.</p>
            <button type="button" className="emp-btn" onClick={() => confirm(`Reinstate ${name}?`, () => act('post', '/reinstate', {}, `${name} is active again.`), 'Reinstate Employee')}>Reinstate</button>
          </section>
        )}
      </>
    );
  }

  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const needsHandover = openTaskCount > 0 || directReports.length > 0;
  const pending = checklist.filter(c => !c.isDone).length;
  const blockers = [
    needsHandover && 'hand over the open work',
    pending > 0 && `finish the checklist (${pending} left)`,
    employee.lastWorkingDay > today && `wait until ${formatDate(employee.lastWorkingDay)}`
  ].filter(Boolean);
  const receivers = people.filter(p => p.id !== employee.id && ['Active', 'Onboarding'].includes(getStatus(p)));

  return (
    <>
      {details}
      <section className="emp-card emp-section">
        <h3>Handover</h3>
        {needsHandover ? (
          <>
            <p>
              {openTaskCount} open task{openTaskCount === 1 ? '' : 's'}
              {directReports.length > 0 && <>, and {directReports.length} direct report{directReports.length === 1 ? '' : 's'}: {directReports.join(', ')}</>}
            </p>
            {canEdit && (
              <form className="emp-inline-form" onSubmit={async e => { e.preventDefault(); if (await act('post', '/exit/handover', { toUserId }, 'Work handed over.')) setToUserId(''); }}>
                <select className="emp-input" aria-label="Hand over to" required value={toUserId} onChange={e => setToUserId(e.target.value)}>
                  <option value="">Hand everything over to</option>
                  {receivers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                <button type="submit" className="emp-btn">Hand Over</button>
              </form>
            )}
          </>
        ) : <p className="emp-hint">No open tasks or direct reports left.</p>}
      </section>
      <section className="emp-card emp-section">
        <h3>Exit checklist</h3>
        <Checklist items={checklist} process="exit" canEdit={canEdit} act={act} />
      </section>
      {canEdit && (
        <section className="emp-card emp-section">
          <h3>Complete exit</h3>
          <p className="emp-hint">{blockers.length ? `Before completing: ${blockers.join(', ')}.` : `${name} will no longer be able to sign in, and leave stops accruing. Their records are kept.`}</p>
          <button type="button" className="emp-btn emp-btn-danger" disabled={blockers.length > 0} onClick={() => confirm(`Complete the exit of ${name}? They will no longer be able to sign in.`, () => act('post', '/exit/complete', {}, `${name} has been marked as exited.`), 'Complete Exit')}>Complete Exit</button>
        </section>
      )}
    </>
  );
}
