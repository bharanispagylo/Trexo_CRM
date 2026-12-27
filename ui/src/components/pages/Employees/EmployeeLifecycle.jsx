import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { PolicyBody } from '../Operations/RichText';
import { FieldInputs, formatDate, getStatus } from './employeeShared';

const AGREE_TEXT = 'I have read and understood this policy, and I agree to follow it';
const PHOTO_TYPES = '.jpg,.jpeg,.png,.webp';
const MAX_PHOTO_MB = 4; // Keep in step with api/employees.js
const LAPTOP_FIELDS = [
  { name: 'make', label: 'Make', maxLength: 60, placeholder: 'e.g. Dell' },
  { name: 'model', label: 'Model', maxLength: 80, placeholder: 'e.g. Latitude 5440' },
  { name: 'serial', label: 'Serial number', maxLength: 60 }
];
const NOTES_FIELD = [{ name: 'notes', label: 'Condition notes', type: 'textarea', maxLength: 2000, wide: true, placeholder: 'Scratches, dents, missing keys, battery health, accessories handed over…' }];

const formatSignedAt = (value) => (value ? new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
const todayLabel = () => new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });

// The policy as a page, with its attached files. The signature goes at the bottom.
function PolicyPaper({ title, body, content, files, children }) {
  return (
    <article className="emp-paper">
      <h2 className="emp-paper-name">{title}</h2>
      <PolicyBody body={body} content={content} />
      {files}
      {children}
    </article>
  );
}

// The copy of a policy the employee signed, kept as it was on the day
export function SignedCopy({ employeeId, policyId, onClose }) {
  const { alert } = useAlert();
  const [copy, setCopy] = useState(null);
  useEffect(() => {
    api.get(`/hr/employees/${employeeId}/policy-signatures/${policyId}`, { fresh: true }).then(setCopy).catch(error => {
      alert(error.message, 'error', 'Not Loaded');
      onClose();
    });
  }, [employeeId, policyId, alert, onClose]);
  if (!copy) return <p className="emp-step-note">Loading…</p>;
  return (
    <div className="emp-step-panel">
      <PolicyPaper
        title={copy.title} body={copy.body} content={copy.content}
        files={copy.documents.length > 0 && <p className="emp-step-note">Attached files when signed: {copy.documents.join(', ')}</p>}
      >
        <SignedNote signature={{ name: copy.signedName, signedAt: copy.signedAt }} />
        <div>
          <p className="emp-step-note">Signed electronically in the CRM by typing their name.</p>
        </div>
      </PolicyPaper>
      <div className="emp-form-actions">
        <button type="button" className="emp-btn" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

const sameName = (a, b) => (a || '').trim().replace(/\s+/g, ' ').toLowerCase() === (b || '').trim().replace(/\s+/g, ' ').toLowerCase();

// The signature block under the policy: tick, type your name, sign. `preview` shows Admins where it goes.
export function PolicySignForm({ employeeId, employeeName, policyUpdatedAt, onSubmit, onClose, preview = false }) {
  const [agreed, setAgreed] = useState(false);
  const [signature, setSignature] = useState('');
  const [busy, setBusy] = useState(false);
  const nameMatches = sameName(signature, employeeName);
  const sign = async (e) => {
    e.preventDefault();
    setBusy(true);
    const ok = await onSubmit({ agree: true, signature, policyUpdatedAt: new Date(policyUpdatedAt).getTime() });
    if (!ok) setBusy(false); // On success this form goes away
  };
  return (
    <form className={`emp-sign${preview ? ' emp-sign-preview' : ''}`} onSubmit={sign}>
      <h3 className="emp-sign-head">Employee signature</h3>
      {preview && <p className="emp-step-note">Preview: new employees sign here during onboarding.</p>}
      <label className="emp-check emp-step-agree">
        <input type="checkbox" checked={agreed} disabled={preview} onChange={e => setAgreed(e.target.checked)} />
        <span>{AGREE_TEXT}</span>
      </label>
      <div className="emp-sign-grid">
        <div>
          <label className="emp-sign-label" htmlFor={`sign-${employeeId || 'preview'}`}>Type your full name to sign</label>
          <input
            id={`sign-${employeeId || 'preview'}`} className="emp-input emp-sign-input" value={signature} maxLength={150} autoComplete="off"
            placeholder={employeeName || 'Full name'} disabled={preview} onChange={e => setSignature(e.target.value)}
          />
        </div>
        <div><span className="emp-sign-label">Date</span><span>{todayLabel()}</span></div>
      </div>
      {signature.trim() && !nameMatches && <p className="emp-step-note emp-sign-warn">Type your name as it is on your profile: {employeeName}</p>}
      {!preview && (
        <div className="emp-form-actions">
          {onClose && <button type="button" className="emp-btn" disabled={busy} onClick={onClose}>Close</button>}
          <button type="submit" className="emp-btn emp-btn-primary" disabled={!agreed || !nameMatches || busy}>{busy ? 'Signing…' : 'Sign'}</button>
        </div>
      )}
    </form>
  );
}

// Shown under the policy once it is signed
export function SignedNote({ signature }) {
  return (
    <div className="emp-sign emp-sign-done">
      <p className="emp-sign-statement">{AGREE_TEXT}.</p>
      <div className="emp-sign-grid">
        <div><span className="emp-sign-label">Signed by</span><span className="emp-sign-name">{signature.name}</span></div>
        <div><span className="emp-sign-label">Date and time</span><span>{formatSignedAt(signature.signedAt)}</span></div>
      </div>
    </div>
  );
}

const signedLabel = (signature) => (!signature ? 'Not signed yet'
  : signature.current ? `Signed as ${signature.name} on ${formatSignedAt(signature.signedAt)}` : 'Updated since it was signed: needs signing again');

// Every published policy and whether the employee has signed it. They sign on the Policies page.
function PoliciesStep({ item, isSelf, canEdit, employeeId, onOpenPolicy }) {
  const [copyOf, setCopyOf] = useState(null);
  const closeCopy = useCallback(() => setCopyOf(null), []);
  const policies = item.policies || [];
  if (!policies.length) return <p className="emp-step-note">{canEdit ? 'Publish the company policies on the Policies page so the employee can sign them.' : 'There are no policies to sign yet.'}</p>;
  if (!isSelf && !canEdit) return null;
  if (copyOf) return <SignedCopy employeeId={employeeId} policyId={copyOf} onClose={closeCopy} />;
  return (
    <div className="emp-step-panel">
      <ul className="emp-policy-sign-list">
        {policies.map(policy => {
          const signed = Boolean(policy.signature?.current);
          return (
            <li key={policy.id}>
              <span className={`emp-onb-mark${signed ? ' emp-onb-done' : ''}`} aria-hidden="true">{signed ? '✓' : ''}</span>
              <span className="emp-policy-sign-name">
                {isSelf && onOpenPolicy
                  ? <button type="button" className="emp-link" onClick={() => onOpenPolicy(policy.id)}>{policy.title}</button>
                  : policy.title}
                <small className={signed ? undefined : 'emp-step-pending'}>{signedLabel(policy.signature)}</small>
              </span>
              {isSelf && !signed && onOpenPolicy && <button type="button" className="emp-btn emp-btn-primary" onClick={() => onOpenPolicy(policy.id)}>Read and sign</button>}
              {policy.signature && <button type="button" className="emp-btn" onClick={() => setCopyOf(policy.id)}>View signed copy</button>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// The onboarding list as the new employee sees it: what they have to do first, then what the Admin is doing
const SELF_TASKS = { personal: 'Add your personal details', history: 'Add your education, job experience and training', documents: 'Upload your required documents', policies: 'Read and sign all company policies' };

function SelfOnboarding({ items, employeeId, onOpenTab, onOpenPolicy }) {
  const mine = items.filter(i => SELF_TASKS[i.stepKey]).sort((a, b) => Object.keys(SELF_TASKS).indexOf(a.stepKey) - Object.keys(SELF_TASKS).indexOf(b.stepKey));
  const others = items.filter(i => !SELF_TASKS[i.stepKey]);
  const open = mine.filter(i => !i.isDone).length;
  return (
    <>
      <p className={`emp-policy-note${open ? ' emp-policy-note-warn' : ''}`}>
        {open
          ? `Welcome! You have ${open} ${open === 1 ? 'thing' : 'things'} to do to finish your onboarding.`
          : 'You have done everything on your part. Your Admin will finish the rest.'}
      </p>
      <h4 className="emp-onb-group">Your tasks</h4>
      <ul className="emp-list">
        {mine.map(item => (
          <li key={item.id} className="emp-step">
            <div className="emp-step-head">
              <span className={`emp-onb-mark${item.isDone ? ' emp-onb-done' : ''}`} aria-hidden="true">{item.isDone ? '✓' : ''}</span>
              <span className="emp-check">
                <span>
                  {SELF_TASKS[item.stepKey]} <span className="emp-sr">{item.isDone ? '(done)' : '(to do)'}</span>
                  {item.detail && <small className={item.isDone ? undefined : 'emp-step-pending'}>{item.detail}</small>}
                </span>
              </span>
              {['personal', 'history'].includes(item.stepKey) && <button type="button" className={`emp-btn${item.isDone ? '' : ' emp-btn-primary'}`} onClick={() => onOpenTab?.(item.stepKey)}>{item.isDone ? 'View or change' : 'Add details'}</button>}
              {item.stepKey === 'documents' && !item.isDone && <button type="button" className="emp-btn emp-btn-primary" onClick={() => onOpenTab?.('documents')}>Go to Documents</button>}
              {item.stepKey === 'policies' && onOpenPolicy && <button type="button" className={`emp-btn${item.isDone ? '' : ' emp-btn-primary'}`} onClick={() => onOpenPolicy(null)}>Go to Policies</button>}
            </div>
            {item.stepKey === 'policies' && <PoliciesStep item={item} isSelf canEdit={false} employeeId={employeeId} onOpenPolicy={onOpenPolicy} />}
          </li>
        ))}
      </ul>
      {others.length > 0 && (
        <>
          <h4 className="emp-onb-group">Handled by your Admin</h4>
          <ul className="emp-list">
            {others.map(item => (
              <li key={item.id}>
                <span className={`emp-onb-mark${item.isDone ? ' emp-onb-done' : ''}`} aria-hidden="true">{item.isDone ? '✓' : ''}</span>
                <span className="emp-check"><span>{item.title}</span></span>
                <span className={`emp-badge ${item.isDone ? 'emp-onb-badge-done' : 'emp-onb-badge-wait'}`}>{item.isDone ? 'Done' : 'In progress'}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

const laptopSummary = (laptop) => {
  if (!laptop?.type) return null;
  if (laptop.type === 'personal') return 'Personal laptop';
  return ['Company laptop', [laptop.make, laptop.model].filter(Boolean).join(' '), laptop.serial && `S/N ${laptop.serial}`].filter(Boolean).join(' · ');
};

// Admins record the laptop handed over. A company laptop needs its make, model, serial number and photos first.
function LaptopStep({ item, employeeId, canEdit, onChanged }) {
  const { alert, confirm } = useAlert();
  const [state, setState] = useState(null);
  const [draft, setDraft] = useState(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const base = `/hr/employees/${employeeId}/onboarding/laptop`;

  const show = useCallback((next) => {
    setState(next);
    setDraft({ type: next.type || '', make: next.make || '', model: next.model || '', serial: next.serial || '', notes: next.notes || '' });
  }, []);

  useEffect(() => {
    if (!open) return;
    api.get(base, { fresh: true }).then(show).catch(error => alert(error.message, 'error', 'Not Loaded'));
  }, [open, base, show, alert]);

  const summary = laptopSummary(item.laptop);
  if (!canEdit) return summary || item.laptop?.notes ? <p className="emp-step-note">{summary}{item.laptop?.notes && <><br />Notes: {item.laptop.notes}</>}</p> : null;
  if (!open) {
    return (
      <div className="emp-step-panel emp-step-row">
        {summary && <span className="emp-step-note">{summary}</span>}
        <button type="button" className="emp-btn" onClick={() => setOpen(true)}>{item.isDone ? 'View laptop details' : 'Enter laptop details'}</button>
      </div>
    );
  }
  if (!state || !draft) return <p className="emp-step-note">Loading…</p>;

  // Photo changes keep what the Admin has typed but not saved yet
  const request = async (send, message, { keepDraft = false } = {}) => {
    setBusy(true);
    try {
      const next = await send();
      if (keepDraft) setState(next);
      else show(next);
      onChanged();
      if (message) alert(message, 'success');
      return true;
    } catch (error) {
      alert(error.message, 'error', 'Not Saved');
      return false;
    } finally {
      setBusy(false);
    }
  };
  const save = (handedOver, message) => request(() => api.put(base, { ...draft, handedOver }), message);
  const upload = async (files) => {
    for (const file of files) {
      if (file.size > MAX_PHOTO_MB * 1024 * 1024) {
        alert(`${file.name} is over ${MAX_PHOTO_MB} MB.`, 'error', 'Not Uploaded');
        continue;
      }
      const form = new FormData();
      form.append('file', file);
      if (!await request(() => api.postForm(`${base}/photos`, form), null, { keepDraft: true })) break;
    }
  };
  const removePhoto = (photo) => confirm(`Delete the photo ${photo.fileName}?`, () => request(() => api.delete(`${base}/photos/${photo.id}`), null, { keepDraft: true }), 'Delete Photo');

  const isCompany = draft.type === 'company';
  const locked = item.isDone;
  const change = (name, value) => setDraft(d => ({ ...d, [name]: value }));

  return (
    <div className="emp-step-panel">
      <fieldset className="emp-step-choice" disabled={locked || busy}>
        <legend>Laptop</legend>
        {[['company', 'Company laptop'], ['personal', 'Personal laptop']].map(([value, label]) => (
          <label key={value}>
            <input type="radio" name={`laptop-type-${employeeId}`} value={value} checked={draft.type === value} onChange={() => change('type', value)} />
            {label}
          </label>
        ))}
      </fieldset>

      {isCompany && (
        <>
          <fieldset disabled={locked || busy} className="emp-step-fields">
            <FieldInputs fields={LAPTOP_FIELDS.map(f => ({ ...f, required: true }))} values={draft} onChange={change} idPrefix={`laptop-${employeeId}`} />
          </fieldset>
          <div className="emp-step-photos">
            <span className="emp-step-label">Photos before handover *</span>
            {state.photos.length === 0 && <p className="emp-step-note">No photos yet. Take a few showing every side, the screen and the keyboard.</p>}
            <div className="emp-step-thumbs">
              {state.photos.map(photo => (
                <figure key={photo.id}>
                  <a href={photo.url} target="_blank" rel="noopener noreferrer"><img src={photo.url} alt={photo.fileName} /></a>
                  {!locked && <button type="button" className="emp-link emp-link-danger" disabled={busy} onClick={() => removePhoto(photo)} aria-label={`Delete ${photo.fileName}`}>Delete</button>}
                </figure>
              ))}
            </div>
            {!locked && state.photos.length < 10 && (
              <input type="file" accept={PHOTO_TYPES} multiple disabled={busy} aria-label="Upload laptop photos" onChange={e => { const files = [...e.target.files]; e.target.value = ''; upload(files); }} />
            )}
            {!locked && <small className="emp-step-note">JPG, PNG or WebP, up to {MAX_PHOTO_MB} MB each, 10 photos at most.</small>}
          </div>
        </>
      )}

      {draft.type && (
        <fieldset disabled={busy} className="emp-step-fields">
          <FieldInputs fields={NOTES_FIELD} values={draft} onChange={change} idPrefix={`laptop-${employeeId}`} />
        </fieldset>
      )}

      <div className="emp-form-actions">
        <button type="button" className="emp-btn" disabled={busy} onClick={() => setOpen(false)}>Close</button>
        {locked ? (
          <>
            <button type="button" className="emp-btn" disabled={busy} onClick={() => save(true, 'Notes saved.')}>Save Notes</button>
            <button type="button" className="emp-btn" disabled={busy} onClick={() => save(false, 'Handover undone. You can change the details now.')}>Undo Handover</button>
          </>
        ) : (
          <>
            <button type="button" className="emp-btn" disabled={busy || !draft.type} onClick={() => save(false, 'Laptop details saved.')}>Save</button>
            <button type="button" className="emp-btn emp-btn-primary" disabled={busy || !draft.type} onClick={() => save(true, 'Laptop marked as handed over.')}>Mark Handed Over</button>
          </>
        )}
      </div>
    </div>
  );
}

export function Checklist({ items, process, canEdit, isSelf = false, employeeId, act, onChanged, onOpenTab, onOpenPolicy }) {
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (...args) => {
    setBusy(true);
    const ok = await act(...args);
    setBusy(false);
    return ok;
  };
  // Steps the employee or the records complete, rather than an Admin ticking them
  const isManual = (item) => !item.auto && item.stepKey !== 'policies' && item.stepKey !== 'laptop';

  if (process === 'onboarding' && isSelf && !canEdit) {
    return <SelfOnboarding items={items} employeeId={employeeId} onOpenTab={onOpenTab} onOpenPolicy={onOpenPolicy} />;
  }

  return (
    <>
      <p className="emp-hint">{items.filter(i => i.isDone).length} of {items.length} done</p>
      <ul className="emp-list">
        {items.map(item => (
          <li key={item.id} className={item.stepKey === 'policies' || item.stepKey === 'laptop' ? 'emp-step' : undefined}>
            <div className="emp-step-head">
              <label className="emp-check">
                <input type="checkbox" checked={item.isDone} disabled={!canEdit || busy || !isManual(item)} onChange={e => run('put', `/checklist/${item.id}`, { isDone: e.target.checked })} />
                <span>
                  {item.title}
                  {item.auto && <span className="emp-badge emp-step-auto">Automatic</span>}
                  {item.isDone && item.doneBy && <small>{item.doneBy}, {formatDate(item.doneAt)}</small>}
                  {item.detail && <small className={item.isDone ? undefined : 'emp-step-pending'}>{item.detail}</small>}
                  {item.stepKey === 'laptop' && item.isDone && laptopSummary(item.laptop) && <small>{laptopSummary(item.laptop)}</small>}
                </span>
              </label>
              {canEdit && !item.stepKey && <button type="button" className="emp-link emp-link-danger" aria-label={`Remove ${item.title}`} disabled={busy} onClick={() => run('delete', `/checklist/${item.id}`)}>Remove</button>}
            </div>
            {item.stepKey === 'policies' && <PoliciesStep item={item} isSelf={isSelf} canEdit={canEdit} employeeId={employeeId} onOpenPolicy={onOpenPolicy} />}
            {item.stepKey === 'laptop' && <LaptopStep item={item} employeeId={employeeId} canEdit={canEdit} onChanged={onChanged} />}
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
    { name: 'exitReason', label: 'Reason or notes (only Admins see this)', type: 'textarea', wide: true, maxLength: 1000 }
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
