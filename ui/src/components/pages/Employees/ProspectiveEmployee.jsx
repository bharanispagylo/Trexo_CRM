import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import MyDocuments from './MyDocuments';
import { FieldInputs, StatusBadge, formatDate, getJobFields } from './employeeShared';
import './Employees.css';

// Prospective employees: added by an Admin with their personal email, they submit their documents and sign the
// offer letter, then an Admin converts them to an employee with a work email.

const OFFER_FILE_TYPES = ['.pdf', '.jpg', '.jpeg', '.png'];
const MAX_OFFER_MB = 4; // Keep in step with api/employees.js

// Opens an offer letter in a new tab. The tab is opened before the request, or the browser blocks it as a pop-up.
async function openOfferFile(employeeId, which, alert) {
  const tab = window.open('', '_blank');
  if (!tab) {
    alert('Your browser blocked the new tab. Allow pop-ups for this site and try again.', 'error', 'Not Opened');
    return;
  }
  tab.opener = null;
  try {
    const { url } = await api.get(`/hr/employees/${employeeId}/offer-letter/${which}/link`, { fresh: true });
    tab.location.href = url;
  } catch (error) {
    tab.close();
    alert(error.message, 'error', 'Not Opened');
  }
}

// Saves an offer letter to the computer. The server marks the file as a download, because the browser ignores
// the download attribute for a link to another address (the API).
async function downloadOfferFile(employeeId, which, alert) {
  try {
    const { url } = await api.get(`/hr/employees/${employeeId}/offer-letter/${which}/link?download=1`, { fresh: true });
    const a = document.createElement('a');
    a.href = url;
    a.download = '';
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch (error) {
    alert(error.message, 'error', 'Not Downloaded');
  }
}

// Uploads the chosen file, after checking its type and size. Returns the server's reply, or null.
async function uploadOfferFile(event, route, alert) {
  const file = event.target.files[0];
  event.target.value = ''; // So the same file can be chosen again
  if (!file) return null;
  if (!OFFER_FILE_TYPES.some(type => file.name.toLowerCase().endsWith(type)) || file.size > MAX_OFFER_MB * 1024 * 1024) {
    alert(`Upload a PDF, JPG or PNG file of up to ${MAX_OFFER_MB} MB.`, 'error', 'File Not Uploaded');
    return null;
  }
  const form = new FormData();
  form.append('file', file);
  try {
    return await api.postForm(route, form);
  } catch (error) {
    alert(error.message, 'error', 'Not Uploaded');
    return null;
  }
}

function useOfferState(employeeId, isActive) {
  const [state, setState] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      setState(await api.get(`/hr/employees/${employeeId}/offer-letter`, { fresh: true }));
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, [employeeId]);
  useEffect(() => { load(); }, [load]);
  useAutoRefresh(load, isActive, ['/hr', '/employee-documents']);
  return { state, setState, error, load };
}

// One file: its name opens it in a new tab, Download saves it
function FileLine({ file, label, employeeId, which }) {
  const { alert } = useAlert();
  return (
    <div className="emp-offer-file">
      <span className="emp-hint">{label}</span>
      <button type="button" className="emp-link emp-policy-file" title="Open in a new tab" onClick={() => openOfferFile(employeeId, which, alert)}>{file.fileName}</button>
      <span className="emp-hint">{formatDate(file.uploadedAt)}{file.uploadedBy && ` by ${file.uploadedBy}`}</span>
      <button type="button" className="emp-btn emp-offer-download" aria-label={`Download ${file.fileName}`} onClick={() => downloadOfferFile(employeeId, which, alert)}>Download</button>
    </div>
  );
}

// ── After joining: the offer letter and signed copy, on the employee's Documents tab, for Admins only ──
// Shows nothing for someone added directly as an employee, who signed their letter outside the CRM.
export function OfferLetterCard({ employeeId, isActive = true }) {
  const { state } = useOfferState(employeeId, isActive);
  if (!state?.offer) return null;
  return (
    <section className="emp-card emp-section">
      <h3>Offer letter</h3>
      <FileLine label="Offer letter" file={state.offer} employeeId={employeeId} which="offer" />
      {state.signed
        ? <FileLine label="Signed copy" file={state.signed} employeeId={employeeId} which="signed" />
        : <p className="emp-hint">No signed copy was uploaded.</p>}
    </section>
  );
}

// ── Admin: add a prospective employee ──
export function NewProspect({ onCancel, onCreated }) {
  const { alert } = useAlert();
  const [values, setValues] = useState({});
  const [saving, setSaving] = useState(false);
  const fields = [
    { name: 'firstName', label: 'First name', required: true, maxLength: 50 },
    { name: 'lastName', label: 'Last name', required: true, maxLength: 50 },
    { name: 'personalEmail', label: 'Personal email (they sign in with it)', type: 'email', required: true, maxLength: 150 },
    { name: 'phone', label: 'Phone', type: 'tel', required: true, maxLength: 20, pattern: '\\+?[0-9\\s\\-]{10,20}', title: 'At least 10 digits' },
    { name: 'designation', label: 'Position offered', maxLength: 100 }
  ];

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const created = await api.post('/hr/prospects', values);
      if (created.loginEmailSent) {
        alert(`${created.name} added. Their sign-in details were emailed to ${created.email}.`, 'success', 'Prospective Employee Added');
      } else {
        alert(`${created.name} was added, but the email could not be sent. Try again later with "Email login details" on their Account tab.`, 'warning', 'Email Not Sent');
      }
      onCreated(created.id);
    } catch (error) {
      alert(error.message, 'error', 'Not Added');
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      <div className="emp-form-header">
        <h2>Add Prospective Employee</h2>
        <button type="button" className="emp-btn" onClick={onCancel}>← Back</button>
      </div>
      <section className="emp-card emp-section">
        <h3>Candidate</h3>
        <p className="emp-hint">They get an email with a temporary password, sign in with their personal email, upload their documents and return the signed offer letter. Once that is done, you convert them to an employee with a work email.</p>
        <FieldInputs fields={fields} values={values} onChange={(name, value) => setValues(prev => ({ ...prev, [name]: value }))} idPrefix="prospect" />
      </section>
      <div className="emp-form-actions">
        <button type="button" className="emp-btn" onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="submit" className="emp-btn emp-btn-primary" disabled={saving}>{saving ? 'Adding...' : 'Add and Send Email'}</button>
      </div>
    </form>
  );
}

function ConvertForm({ employee, lists, people, onConverted }) {
  const { alert } = useAlert();
  const [roles, setRoles] = useState(['Admin', 'Employee']);
  const [leaveRules, setLeaveRules] = useState([]);
  const [values, setValues] = useState({ role: 'Employee', designation: employee.designation || '', empId: employee.empId || '' });
  const [saving, setSaving] = useState(false);
  const change = (name, value) => setValues(prev => ({ ...prev, [name]: value }));

  useEffect(() => {
    api.get('/roles/permissions').then(rows => {
      const names = (rows || []).map(r => r.role.charAt(0).toUpperCase() + r.role.slice(1).toLowerCase()).filter(r => r !== 'Prospective');
      setRoles([...new Set(['Admin', 'Employee', ...names])].sort((a, b) => a.localeCompare(b)));
    }).catch(error => console.error('Fetch roles error:', error));
    api.get('/leaves/accrual-rules').then(rules => {
      setLeaveRules(rules);
      setValues(prev => ({ leaveRuleId: rules.find(r => r.isDefault)?.id || '', ...prev }));
    }).catch(error => console.error('Fetch accrual rules error:', error));
  }, []);

  const accountFields = [
    { name: 'email', label: 'Work email (used to sign in from now on)', type: 'email', required: true },
    { name: 'role', label: 'Role', options: roles, required: true },
    { name: 'empId', label: 'Employee ID', required: true, maxLength: 10, pattern: '[A-Za-z0-9\\-]{3,10}', title: '3 to 10 letters, numbers or dashes' }
  ];
  const jobFields = [
    ...getJobFields(lists, people, employee.id),
    ...(leaveRules.length ? [{ name: 'leaveRuleId', label: 'Leave accrual rule', options: leaveRules.map(r => ({ value: r.id, label: r.name })), required: true }] : [])
  ];

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const converted = await api.post(`/hr/employees/${employee.id}/convert`, values);
      alert(
        converted.emailSent
          ? `${converted.name} is now an employee and signs in with ${converted.email}. We emailed them at their personal email. Their onboarding checklist is ready.`
          : `${converted.name} is now an employee and signs in with ${converted.email}, but the email to them could not be sent. Please let them know.`,
        converted.emailSent ? 'success' : 'warning', 'Converted to Employee'
      );
      onConverted(converted);
    } catch (error) {
      alert(error.message, 'error', 'Not Converted');
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      <section className="emp-card emp-section">
        <h3>Convert to employee</h3>
        <p className="emp-hint">They will sign in with the work email and keep the password they chose. Their personal email stops working for signing in.</p>
        <FieldInputs fields={accountFields} values={values} onChange={change} idPrefix="convert" />
      </section>
      <section className="emp-card emp-section">
        <h3>Job</h3>
        <FieldInputs fields={jobFields} values={values} onChange={change} idPrefix="convert" />
        {leaveRules.length > 0 && <p className="emp-hint">Leave starts accruing on the 1st of the month after the join date. Add leave for the joining month in Leave Assignment.</p>}
      </section>
      <div className="emp-form-actions">
        <button type="submit" className="emp-btn emp-btn-primary" disabled={saving}>{saving ? 'Converting...' : 'Convert to Employee'}</button>
      </div>
    </form>
  );
}

// ── Admin: the "Offer & Joining" tab of a prospective employee ──
export function OfferPanel({ employee, lists, people, isActive, onConverted }) {
  const { alert, confirm } = useAlert();
  const { state, setState, error } = useOfferState(employee.id, isActive);
  const [uploading, setUploading] = useState(false);
  if (!state) return <div className="emp-card emp-empty">{error || 'Loading...'}</div>;

  const documentsDone = state.documentStatus === 'Completed';
  const upload = async (event) => {
    setUploading(true);
    const next = await uploadOfferFile(event, `/hr/employees/${employee.id}/offer-letter`, alert);
    setUploading(false);
    if (next) {
      setState(next);
      alert(`Offer letter uploaded. ${employee.name} has been emailed to sign in and download it.`, 'success');
    }
  };
  const chooseFile = (event) => {
    const file = event.target.files[0];
    event.target.value = ''; // So the same file can be chosen again
    if (!file) return undefined;
    const chosen = { target: { files: [file], value: '' } };
    if (!state.offer) return upload(chosen);
    // Replacing the letter clears any signed copy, so ask first
    return confirm(`Replace the offer letter with "${file.name}"?${state.signed ? ' The signed copy they uploaded will be removed, and they will need to sign the new one.' : ''}`,
      () => upload(chosen), 'Replace Offer Letter');
  };

  return (
    <>
      <section className="emp-card emp-section">
        <h3>Joining steps</h3>
        <ol className="emp-steps">
          <li className={documentsDone ? 'done' : ''}>
            <strong>Documents</strong> <StatusBadge status={state.documentStatus} />
            {!documentsDone && <span className="emp-hint"> Verify their required documents on the Documents tab.</span>}
          </li>
          <li className={state.offer ? 'done' : ''}><strong>Offer letter</strong> {state.offer ? 'uploaded' : 'not uploaded yet'}</li>
          <li className={state.signed ? 'done' : ''}><strong>Signed offer letter</strong> {state.signed ? 'received' : 'not received yet'}</li>
          <li><strong>Convert to employee</strong> with their work email</li>
        </ol>
      </section>

      <section className="emp-card emp-section">
        <h3>Offer letter</h3>
        {state.offer && <FileLine label="Offer letter" file={state.offer} employeeId={employee.id} which="offer" />}
        {state.signed
          ? <FileLine label="Signed copy" file={state.signed} employeeId={employee.id} which="signed" />
          : state.offer && <p className="emp-hint">Waiting for {employee.name} to upload the signed copy.</p>}
        <label className="emp-hint" htmlFor="offer-file">
          {documentsDone
            ? `${state.offer ? 'Replace the offer letter' : 'Upload the offer letter'}: a PDF, JPG or PNG file of up to ${MAX_OFFER_MB} MB. They are emailed when it is uploaded.`
            : 'You can upload the offer letter once all of their required documents are verified.'}
        </label>
        <div className="emp-policy-points">
          <input id="offer-file" type="file" accept={OFFER_FILE_TYPES.join(',')} onChange={chooseFile} disabled={!documentsDone || uploading} />
          {uploading && <span className="emp-hint">Uploading...</span>}
        </div>
      </section>

      {state.signed && <ConvertForm employee={employee} lists={lists} people={people} onConverted={onConverted} />}
    </>
  );
}

// ── The prospective employee's own page: all they see after signing in ──
export function CandidatePortal({ user, onLogout }) {
  const { alert } = useAlert();
  const { state, setState, error, load } = useOfferState(user.id, true);
  const [uploading, setUploading] = useState(false);
  const name = user.firstName || user.fullName || 'there';

  const uploadSigned = async (event) => {
    setUploading(true);
    const next = await uploadOfferFile(event, `/hr/employees/${user.id}/offer-letter/signed`, alert);
    setUploading(false);
    if (next) {
      setState(next);
      alert('Thank you. We have received your signed offer letter.', 'success', 'Uploaded');
    }
  };

  const header = (
    <header className="emp-portal-header">
      <div className="emp-portal-brand">
        <img src="/spagylo-logo.png" alt="" width="32" height="30" />
        <span>Spagylo CRM</span>
      </div>
      <button type="button" className="emp-btn" onClick={onLogout}>Sign out</button>
    </header>
  );

  if (!state) {
    return (
      <div className="emp-portal">
        {header}
        <main className="emp-page">
          <div className="emp-card emp-empty">
            {error ? <>Your details could not be loaded. <button type="button" className="emp-link" onClick={load}>Try again</button></> : 'Loading...'}
          </div>
        </main>
      </div>
    );
  }

  // Converted while signed in: their login is now the work email
  if (state.lifecycle !== 'Prospective') {
    return (
      <div className="emp-portal">
        {header}
        <main className="emp-page">
          <section className="emp-card emp-section">
            <h2>Welcome aboard, {name}</h2>
            <p>Your employee account is ready. Sign out, then sign in with your work email and the password you chose. We have emailed your work email to your personal email.</p>
            <div className="emp-form-actions"><button type="button" className="emp-btn emp-btn-primary" onClick={onLogout}>Sign out</button></div>
          </section>
        </main>
      </div>
    );
  }

  const documentsDone = state.documentStatus === 'Completed';
  return (
    <div className="emp-portal">
      {header}
      <main className="emp-page">
        <section className="emp-card emp-section">
          <h2>Welcome, {name}</h2>
          <p className="emp-hint">Complete these steps to join. We email you when there is something new to do.</p>
          <ol className="emp-steps">
            <li className={documentsDone ? 'done' : ''}><strong>Upload your documents</strong> {documentsDone ? 'All verified' : 'We verify each one after you upload it'}</li>
            <li className={state.offer ? 'done' : ''}><strong>Download your offer letter</strong> {state.offer ? 'Ready' : 'Available once your documents are verified'}</li>
            <li className={state.signed ? 'done' : ''}><strong>Upload the signed offer letter</strong> {state.signed ? 'Received' : 'Sign it, scan or photograph it, and upload it'}</li>
            <li><strong>Get your work email</strong> We set up your employee account and email you how to sign in</li>
          </ol>
        </section>

        <section className="emp-card emp-section">
          <h3>Offer letter</h3>
          {!state.offer && <p className="emp-hint">Your offer letter will appear here once all of your documents are verified.</p>}
          {state.offer && (
            <>
              <FileLine label="Your offer letter" file={{ ...state.offer, uploadedBy: '' }} employeeId={user.id} which="offer" />
              {state.signed && <FileLine label="Signed copy you uploaded" file={state.signed} employeeId={user.id} which="signed" />}
              <label className="emp-hint" htmlFor="signed-file">
                {state.signed ? 'Uploaded the wrong file? Upload it again:' : `Upload the signed offer letter: a PDF, JPG or PNG file of up to ${MAX_OFFER_MB} MB.`}
              </label>
              <div className="emp-policy-points">
                <input id="signed-file" type="file" accept={OFFER_FILE_TYPES.join(',')} onChange={uploadSigned} disabled={uploading} />
                {uploading && <span className="emp-hint">Uploading...</span>}
              </div>
              {state.signed && <p className="emp-portal-done">Thank you. We will set up your employee account and email you at your personal email.</p>}
            </>
          )}
        </section>

        <MyDocuments isActive />
      </main>
    </div>
  );
}
