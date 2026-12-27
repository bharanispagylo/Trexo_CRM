import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import { FieldInputs, formatDate, isAdminUser } from '../Employees/employeeShared';
import { PolicyBody, RichTextEditor, hasText, plainToDoc } from './RichText';
import { PolicySignForm, SignedNote } from '../Employees/EmployeeLifecycle';
import '../Employees/Employees.css';

const FILE_TYPES = ['.pdf', '.jpg', '.jpeg', '.png', '.webp']; // Types that browsers can show
const MAX_FILE_MB = 4; // Keep in step with api/policies.js

const formatSize = (bytes) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

function PolicyForm({ policy, onCancel, onSaved }) {
  const { alert } = useAlert();
  const [draft, setDraft] = useState({ title: policy?.title || '' });
  const [saving, setSaving] = useState(false);
  const [newFiles, setNewFiles] = useState([]);
  const [removedIds, setRemovedIds] = useState([]); // Uploaded documents to delete on Save
  const savedId = useRef(policy?.id); // Set once the policy exists, so trying again after a failed upload does not add it twice
  const documents = (policy?.documents || []).filter(d => !removedIds.includes(d.id));
  const editorRef = useRef(null);
  const initialBody = useRef(policy?.body?.blocks?.length ? policy.body : plainToDoc(policy?.content || '')).current;
  const setField = (name, value) => setDraft(prev => ({ ...prev, [name]: value }));
  const fields = [{ name: 'title', label: 'Title', required: true, maxLength: 150, wide: true }];

  const handleFiles = (e) => {
    const files = [...e.target.files];
    e.target.value = ''; // So the same file can be chosen again
    const allowed = files.filter(f => FILE_TYPES.some(type => f.name.toLowerCase().endsWith(type)) && f.size <= MAX_FILE_MB * 1024 * 1024);
    if (allowed.length < files.length) {
      const refused = files.filter(f => !allowed.includes(f)).map(f => f.name).join(', ');
      alert(`Not added: ${refused}. Use PDF, JPG, PNG or WebP files of up to ${MAX_FILE_MB} MB. Save Word files as PDF first.`, 'error', 'File Not Added');
    }
    setNewFiles(prev => [...prev, ...allowed]);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const body = editorRef.current.getDoc();
    if (!hasText(body) && !documents.length && !newFiles.length) {
      alert('Enter the details or add a document.', 'error', 'Not Saved');
      return;
    }
    setSaving(true);
    try {
      const data = { title: draft.title, body };
      if (savedId.current) await api.put(`/policies/${savedId.current}`, data);
      else savedId.current = (await api.post('/policies', data)).id;
      for (const id of removedIds) await api.delete(`/policies/${savedId.current}/documents/${id}`);
      for (const file of newFiles) {
        const form = new FormData();
        form.append('file', file);
        await api.postForm(`/policies/${savedId.current}/documents`, form);
        setNewFiles(prev => prev.filter(f => f !== file));
      }
      await onSaved(savedId.current);
      alert(policy ? 'Policy saved.' : 'Policy added.', 'success');
    } catch (error) {
      alert(error.message, 'error', 'Not Saved');
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      <section className="emp-card emp-section">
        <h3>{policy ? 'Edit policy' : 'Add policy'}</h3>
        <p className="emp-hint emp-policy-note">
          Every employee signs each policy, and new employees must sign them all to finish onboarding.
          {policy && ' Saving changes asks everyone who signed it to sign the new version. Their signed copies of the old version are kept.'}
        </p>
        <FieldInputs fields={fields} values={draft} onChange={setField} idPrefix="policy" />
        <label className="emp-rte-label" htmlFor="policy-body">Details</label>
        <RichTextEditor ref={editorRef} id="policy-body" label="Details" initial={initialBody} disabled={saving} onLinkError={message => alert(message, 'error', 'No Link Added')} />
      </section>
      <section className="emp-card emp-section">
        <h3>Documents</h3>
        <ul className="emp-list">
          {documents.map(d => (
            <li key={d.id}>
              <span className="emp-policy-file">{d.fileName}</span><span className="emp-hint">{formatSize(d.fileSize)}</span>
              <button type="button" className="emp-link" aria-label={`Remove ${d.fileName}`} onClick={() => setRemovedIds(prev => [...prev, d.id])} disabled={saving}>Remove</button>
            </li>
          ))}
          {newFiles.map((f, i) => (
            <li key={`new-${i}`}>
              <span className="emp-policy-file">{f.name}</span><span className="emp-hint">{formatSize(f.size)}, not saved yet</span>
              <button type="button" className="emp-link" aria-label={`Remove ${f.name}`} onClick={() => setNewFiles(prev => prev.filter(x => x !== f))} disabled={saving}>Remove</button>
            </li>
          ))}
        </ul>
        <label className="emp-hint" htmlFor="policy-files">Add PDF, JPG, PNG or WebP files, up to {MAX_FILE_MB} MB each.</label>
        <div className="emp-policy-points">
          <input id="policy-files" type="file" multiple accept={FILE_TYPES.join(',')} onChange={handleFiles} disabled={saving} />
        </div>
      </section>
      <div className="emp-form-actions">
        <button type="button" className="emp-btn" onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="submit" className="emp-btn emp-btn-primary" disabled={saving}>{saving ? 'Saving...' : 'Save'}</button>
      </div>
    </form>
  );
}

// The signature block under each policy. Employees sign every published policy; once signed, they see their
// signature. Admins see where the signature goes. `mine` is this employee's entry from /policy-signatures.
function PolicySignature({ policy, user, isAdmin, me, mine, onSigned }) {
  const { alert } = useAlert();
  if (isAdmin) return <PolicySignForm preview employeeName="" policyUpdatedAt={policy.updatedAt} onSubmit={async () => false} />;
  if (!me || !mine) return null; // Not an employee record, or still loading
  if (mine.signature?.current) return <SignedNote signature={mine.signature} />;

  const sign = async (payload) => {
    try {
      onSigned(await api.post(`/hr/employees/${user.id}/policy-signatures/${policy.id}`, payload));
      alert('Thank you. Your signature has been recorded.', 'success');
      return true;
    } catch (error) {
      alert(error.message, 'error', 'Not Signed');
      return false;
    }
  };
  return (
    <>
      {mine.signature && <p className="emp-policy-note emp-policy-note-warn">This policy was updated after you signed it on {formatDate(mine.signature.signedAt)}. Please read it again and sign the new version.</p>}
      <PolicySignForm key={policy.updatedAt} employeeId={user.id} employeeName={me.name} policyUpdatedAt={policy.updatedAt} onSubmit={sign} />
    </>
  );
}

const signatureBadge = (entry) => {
  if (!entry) return null;
  if (entry.signature?.current) return <span className="emp-badge emp-onb-badge-done">Signed</span>;
  return <span className="emp-badge emp-policy-badge-todo">{entry.signature ? 'Sign again' : 'To sign'}</span>;
};

// Everyone can read the policies; only Admins add, edit and delete them.
// resetSignal: changes on each menu click, to go back to the list
// initialOpenId: a policy to open straight away
export default function Policies({ user, isActive = true, resetSignal = 0, initialOpenId = null }) {
  const { alert, confirm } = useAlert();
  const isAdmin = isAdminUser(user);
  const [policies, setPolicies] = useState(null);
  const [failed, setFailed] = useState(false);
  const [openId, setOpenId] = useState(initialOpenId);
  const [me, setMe] = useState(null); // This employee's record, for their name
  const [signatures, setSignatures] = useState(null); // Their signature on each published policy
  const [editing, setEditing] = useState(false); // The open policy, or a new one when none is open

  const loadSignatures = useCallback(async () => {
    if (isAdmin || !user?.id) return;
    try {
      const [record, list] = await Promise.all([api.get(`/hr/employees/${user.id}`), api.get(`/hr/employees/${user.id}/policy-signatures`, { fresh: true })]);
      setMe(record);
      setSignatures(list);
    } catch (_) {
      setSignatures(null); // No employee record: nothing to sign
    }
  }, [isAdmin, user?.id]);

  const load = useCallback(async () => {
    loadSignatures();
    try {
      setPolicies(await api.get('/policies'));
      setFailed(false);
    } catch (error) {
      console.error('Could not load policies:', error);
      setFailed(true);
    }
  }, [loadSignatures]);

  useEffect(() => { load(); }, [load]);
  const lastReset = useRef(resetSignal);
  useEffect(() => {
    if (lastReset.current === resetSignal) return; // Only a menu click, not the first load, which may open a policy
    lastReset.current = resetSignal;
    setOpenId(null);
    setEditing(false);
  }, [resetSignal]);
  useAutoRefresh(load, isActive, ['/policies']);

  const policy = policies?.find(p => p.id === openId);

  const openDocument = async (document) => {
    const tab = window.open('', '_blank'); // Opened before the request, or the browser blocks it as a pop-up
    if (!tab) {
      alert('Your browser blocked the new tab. Allow pop-ups for this site and try again.', 'error', 'Not Opened');
      return;
    }
    tab.opener = null;
    try {
      const { url } = await api.get(`/policies/documents/${document.id}/link`, { fresh: true });
      tab.location.href = url;
    } catch (error) {
      tab.close();
      alert(error.message, 'error', 'Not Opened');
    }
  };

  const handleDelete = () => confirm(`Delete the policy "${policy.title}" and its documents? This cannot be undone.`, async () => {
    try {
      await api.delete(`/policies/${policy.id}`);
      setOpenId(null);
      await load();
      alert('Policy deleted.', 'success');
    } catch (error) {
      alert(error.message, 'error', 'Not Deleted');
    }
  }, 'Delete Policy');

  if (editing) {
    return (
      <div className="emp-page">
        <PolicyForm policy={policy} onCancel={() => setEditing(false)} onSaved={async id => { await load(); setOpenId(id); setEditing(false); }} />
      </div>
    );
  }

  if (policy) {
    return (
      <div className="emp-page">
        <div className="emp-form-header">
          <h2>{policy.title}</h2>
          <div className="emp-toolbar-actions">
            {isAdmin && <button type="button" className="emp-btn" onClick={() => setEditing(true)}>Edit</button>}
            {isAdmin && <button type="button" className="emp-btn emp-btn-danger" onClick={handleDelete}>Delete</button>}
            <button type="button" className="emp-btn" onClick={() => setOpenId(null)}>← Back</button>
          </div>
        </div>
        {policy.documents?.length > 0 && (
          <section className="emp-card emp-section">
            <h3>Documents</h3>
            <ul className="emp-list">
              {policy.documents.map(d => (
                <li key={d.id}>
                  <button type="button" className="emp-link emp-policy-file" onClick={() => openDocument(d)}>{d.fileName}</button>
                  <span className="emp-hint">{formatSize(d.fileSize)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {(policy.content || policy.body?.blocks?.length > 0 || signatures || isAdmin) && (
          <section className="emp-card emp-section">
            <PolicyBody body={policy.body} content={policy.content} />
            <PolicySignature policy={policy} user={user} isAdmin={isAdmin} me={me} mine={signatures?.find(s => s.id === policy.id)} onSigned={setSignatures} />
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="emp-page">
      {isAdmin && (
        <div className="emp-tab-actions">
          <button type="button" className="emp-btn emp-btn-primary" onClick={() => { setOpenId(null); setEditing(true); }}>+ Add Policy</button>
        </div>
      )}
      <div className="emp-card emp-table-wrap">
        <table className="emp-table">
          <thead><tr><th>Policy</th><th>Documents</th><th>Last updated</th>{signatures && <th>Your signature</th>}</tr></thead>
          <tbody>
            {policies?.map(p => (
              <tr key={p.id} className="emp-row" onClick={() => setOpenId(p.id)}>
                <td>
                  <button type="button" className="emp-link" onClick={e => { e.stopPropagation(); setOpenId(p.id); }}>{p.title}</button>
                </td>
                <td>
                  {p.documents?.length ? p.documents.map(d => (
                    <div key={d.id}><button type="button" className="emp-link emp-policy-file" onClick={e => { e.stopPropagation(); openDocument(d); }}>{d.fileName}</button></div>
                  )) : '—'}
                </td>
                <td className="emp-nowrap">{formatDate(p.updatedAt) || '—'}</td>
                {signatures && <td>{signatureBadge(signatures.find(s => s.id === p.id)) || '—'}</td>}
              </tr>
            ))}
            {failed && <tr><td colSpan={signatures ? 4 : 3} className="emp-empty">The policies could not be loaded. <button type="button" className="emp-link" onClick={load}>Try again</button></td></tr>}
            {!failed && !policies && <tr><td colSpan={signatures ? 4 : 3} className="emp-empty">Loading...</td></tr>}
            {policies?.length === 0 && <tr><td colSpan={signatures ? 4 : 3} className="emp-empty">No policies yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
