import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import './EmployeeDocuments.css';


function formatFileSize(bytes) {
  if (!bytes || bytes <= 0) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDateTime(dt) {
  if (!dt) return '-';
  const d = new Date(dt);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function getStatusClass(status) {
  return `doc-status-${String(status || 'pending-upload').toLowerCase().replace(/\s+/g, '-')}`;
}

// The Documents tab of an employee record, for Admins: assign, preview, verify and reject documents
// Whether this employee must submit the document. Admins can change it for one person; the usual comes from the
// standard list (Setup → Documents), or for documents the employee added themselves, not mandatory.
function RequirementSelect({ doc, busy, onChange }) {
  const changed = typeof doc.requiredByDefault === 'boolean' && doc.isRequired !== doc.requiredByDefault;
  return (
    <span className="doc-requirement" onClick={e => e.stopPropagation()}>
      <select
        className="doc-requirement-select"
        aria-label={`Is ${doc.documentName} mandatory?`}
        value={doc.isRequired ? 'yes' : 'no'}
        disabled={busy}
        onChange={e => onChange(doc, e.target.value === 'yes')}
      >
        <option value="yes">Mandatory</option>
        <option value="no">Not mandatory</option>
      </select>
      {changed && (
        <small title={`Usually ${doc.requiredByDefault ? 'mandatory' : 'not mandatory'}. Changed for this employee only.`}>
          Changed · <button type="button" className="emp-link" disabled={busy} onClick={() => onChange(doc, null)}>Reset</button>
        </small>
      )}
    </span>
  );
}

export default function EmployeeDocuments({ employeeId, isActive = true }) {
  const { alert, confirm } = useAlert();
  const [loadError, setLoadError] = useState('');
  const [empDetail, setEmpDetail] = useState(null);
  const [selectedDocId, setSelectedDocId] = useState(null);
  const [docPreview, setDocPreview] = useState(null);
  const [docHistory, setDocHistory] = useState([]);
  const [docDetailLoading, setDocDetailLoading] = useState(false);

  // Add Required Documents Modal (for existing employee)
  const [showAddReqModal, setShowAddReqModal] = useState(false);
  // The standard document list, which Admins change in Setup
  const [documentTypes, setDocumentTypes] = useState([]);
  useEffect(() => {
    api.get('/employee-documents/types', { fresh: true })
      .then(result => setDocumentTypes(result.documentTypes || []))
      .catch(err => console.error('Could not load the document list:', err));
  }, [showAddReqModal]); // Again whenever the dialog opens, in case the list changed
  const standardNames = documentTypes.map(t => t.name);
  const isOptionalFor = (name, role) => {
    const type = documentTypes.find(t => t.name.trim().toLowerCase() === name.trim().toLowerCase());
    return Boolean(type?.optionalRoles.includes(String(role || '').trim().toLowerCase()));
  };
  const [reqPredefinedSelected, setReqPredefinedSelected] = useState([]);
  const [reqRemovedIds, setReqRemovedIds] = useState([]);
  const [reqCustomInput, setReqCustomInput] = useState('');
  const [reqCustomList, setReqCustomList] = useState([]);
  const [savingReqs, setSavingReqs] = useState(false);

  // Reject Modal (mandatory rejection reason)
  const [rejectTargetDoc, setRejectTargetDoc] = useState(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [submittingReject, setSubmittingReject] = useState(false);

  // Preview Modal (for viewing older versions from History)
  const [previewState, setPreviewState] = useState(null);
  const [loadingModal, setLoadingModal] = useState(false);

  const fetchEmployeeDetail = useCallback(async () => {
    try {
      setEmpDetail(await api.get(`/employee-documents/employees/${encodeURIComponent(employeeId)}`, { bypassCache: true }));
      setLoadError('');
    } catch (err) {
      setLoadError(err.message);
    }
  }, [employeeId]);

  useEffect(() => { fetchEmployeeDetail(); }, [fetchEmployeeDetail]);

  const [changingRequirement, setChangingRequirement] = useState(false);
  // required: true, false, or null for the usual
  const changeRequirement = async (doc, required) => {
    setChangingRequirement(true);
    try {
      await api.post(`/employee-documents/${encodeURIComponent(doc.id)}/requirement`, { required });
      await fetchEmployeeDetail();
    } catch (err) {
      alert(err.message, 'error', 'Not Changed');
    } finally {
      setChangingRequirement(false);
    }
  };

  useAutoRefresh(fetchEmployeeDetail, isActive, ['/employee-documents', '/users']);

  const selectedAdminDoc = (empDetail?.documents || []).find(d => d.id === selectedDocId) || null;
  const selectedAdminDocStatus = selectedAdminDoc?.status || '';
  const selectedAdminDocVersion = selectedAdminDoc?.currentVersion || 0;
  const selectedAdminDocHasFile = Boolean(selectedAdminDoc?.hasFile);

  useEffect(() => {
    if (!employeeId || !selectedDocId || !selectedAdminDocStatus) {
      setDocPreview(null);
      setDocHistory([]);
      return;
    }

    let cancelled = false;
    const loadAdminDocDetail = async () => {
      setDocDetailLoading(true);
      try {
        const hasFile = selectedAdminDocStatus !== 'Not Uploaded' && selectedAdminDocHasFile;
        const [histRes, viewRes, dlRes] = await Promise.all([
          api.get(`/employee-documents/${encodeURIComponent(selectedDocId)}/history`, { bypassCache: true }).catch(() => ({ versions: [] })),
          hasFile
            ? api.get(`/employee-documents/${encodeURIComponent(selectedDocId)}/access?mode=view`, { bypassCache: true }).catch(() => null)
            : Promise.resolve(null),
          hasFile
            ? api.get(`/employee-documents/${encodeURIComponent(selectedDocId)}/access?mode=download`, { bypassCache: true }).catch(() => null)
            : Promise.resolve(null)
        ]);
        if (cancelled) return;
        setDocHistory(Array.isArray(histRes?.versions) ? histRes.versions : []);
        if (viewRes && dlRes) {
          setDocPreview({
            url: viewRes.accessUrl,
            downloadUrl: dlRes.accessUrl,
            fileName: viewRes.fileName,
            mimeType: viewRes.mimeType
          });
        } else {
          setDocPreview(null);
        }
      } finally {
        if (!cancelled) setDocDetailLoading(false);
      }
    };
    loadAdminDocDetail();
    return () => { cancelled = true; };
  }, [employeeId, selectedDocId, selectedAdminDocStatus, selectedAdminDocVersion, selectedAdminDocHasFile]);

  const handleVerifyDoc = (doc) => {
    confirm(`Verify "${doc.documentName}" for ${empDetail?.employee?.fullName}?`, async () => {
      try {
        await api.post(`/employee-documents/${encodeURIComponent(doc.id)}/verify`, {});
        alert(`"${doc.documentName}" verified.`, 'success', 'Verified');
        fetchEmployeeDetail();
      } catch (err) {
        alert(err.message || 'Verification failed', 'error', 'Error');
      }
    }, 'Verify Document');
  };

  const handleRejectSubmit = async (e) => {
    e.preventDefault();
    if (!rejectTargetDoc) return;
    const cleanReason = rejectionReason.trim();
    if (!cleanReason) {
      alert('Please enter a rejection reason.', 'warning', 'Reason Required');
      return;
    }
    setSubmittingReject(true);
    try {
      await api.post(`/employee-documents/${encodeURIComponent(rejectTargetDoc.id)}/reject`, {
        rejectionReason: cleanReason
      });
      alert(`"${rejectTargetDoc.documentName}" rejected.`, 'info', 'Rejected');
      setRejectTargetDoc(null);
      setRejectionReason('');
      fetchEmployeeDetail();
    } catch (err) {
      alert(err.message || 'Failed to reject document', 'error', 'Error');
    } finally {
      setSubmittingReject(false);
    }
  };

  const handleAddCustomRequirement = () => {
    const clean = reqCustomInput.trim();
    if (!clean) return;
    const lower = clean.toLowerCase();
    const assignedDoc = (empDetail?.documents || []).find(d => (d.documentName || '').trim().toLowerCase() === lower);
    if (assignedDoc) {
      setReqRemovedIds(prev => prev.filter(id => id !== assignedDoc.id));
      setReqCustomInput('');
      return;
    }
    const existingPredef = standardNames.find(d => d.toLowerCase() === lower);
    if (existingPredef) {
      if (!reqPredefinedSelected.includes(existingPredef)) {
        setReqPredefinedSelected(prev => [...prev, existingPredef]);
      }
      setReqCustomInput('');
      return;
    }
    if (!reqCustomList.some(d => d.toLowerCase() === lower)) {
      setReqCustomList(prev => [...prev, clean]);
    }
    setReqCustomInput('');
  };

  const handleSaveRequirements = async (e) => {
    e.preventDefault();
    const documents = [
      ...reqPredefinedSelected.map(name => ({ documentName: name, isCustom: false })),
      ...reqCustomList.map(name => ({ documentName: name, isCustom: true }))
    ];
    if (documents.length === 0 && reqRemovedIds.length === 0) {
      alert('Tick, untick or enter a document first.', 'warning', 'No Changes');
      return;
    }
    setSavingReqs(true);
    try {
      await api.post(`/employee-documents/employees/${encodeURIComponent(employeeId)}/requirements`, { documents, removeDocumentIds: reqRemovedIds });
      alert('Document list updated.', 'success', 'Saved');
      setShowAddReqModal(false);
      setReqPredefinedSelected([]);
      setReqRemovedIds([]);
      setReqCustomInput('');
      setReqCustomList([]);
      fetchEmployeeDetail();
    } catch (err) {
      alert(err.message || 'Failed to save the document list', 'error', 'Error');
    } finally {
      setSavingReqs(false);
    }
  };

  const handleViewDocument = async (docId, versionId = null) => {
    setLoadingModal(true);
    try {
      const vParam = versionId ? `&versionId=${encodeURIComponent(versionId)}` : '';
      const [viewRes, dlRes] = await Promise.all([
        api.get(`/employee-documents/${encodeURIComponent(docId)}/access?mode=view${vParam}`, { bypassCache: true }),
        api.get(`/employee-documents/${encodeURIComponent(docId)}/access?mode=download${vParam}`, { bypassCache: true })
      ]);
      setPreviewState({
        url: viewRes.accessUrl,
        downloadUrl: dlRes.accessUrl,
        fileName: viewRes.fileName,
        mimeType: viewRes.mimeType
      });
    } catch (err) {
      alert(err.message || 'Failed to open document', 'error', 'Access Error');
    } finally {
      setLoadingModal(false);
    }
  };

  const handleDownloadDocument = async (docId, versionId = null) => {
    try {
      const vParam = versionId ? `&versionId=${encodeURIComponent(versionId)}` : '';
      const dlRes = await api.get(`/employee-documents/${encodeURIComponent(docId)}/access?mode=download${vParam}`, { bypassCache: true });
      const a = document.createElement('a');
      a.href = dlRes.accessUrl;
      a.download = dlRes.fileName || 'document';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err) {
      alert(err.message || 'Failed to download document', 'error', 'Download Error');
    }
  };

  if (!empDetail) {
    return <div className="emp-card emp-empty">{loadError ? `Could not load this: ${loadError}` : 'Loading...'}</div>;
  }

  const docs = empDetail.documents || [];
  const docsByName = new Map(docs.map(d => [(d.documentName || '').trim().toLowerCase(), d]));
  // Standard documents, then any others the admin assigned to this employee
  const assignableNames = [
    ...standardNames,
    ...docs.filter(d => (d.requiredByDefault ?? d.isRequired) && !standardNames.some(n => n.toLowerCase() === d.documentName.trim().toLowerCase())).map(d => d.documentName)
  ];

  const renderAdminDocRow = (doc) => {
    const isUploaded = doc.status !== 'Not Uploaded' && Boolean(doc.fileName || doc.hasFile);

    return (
      <tr key={doc.id} className="doc-clickable-row" onClick={() => setSelectedDocId(doc.id)}>
        <td>
          <div className="doc-row-link-title">{doc.documentName}</div>
          {doc.isCustom && <span style={{ fontSize: '11px', color: '#64748b' }}>Custom</span>}
        </td>
        <td>
          <RequirementSelect doc={doc} busy={changingRequirement} onChange={changeRequirement} />
        </td>
        <td>
          {isUploaded ? (
            <span style={{ color: '#0f172a', fontWeight: 500 }}>Uploaded</span>
          ) : (
            <span style={{ color: '#94a3b8' }}>Not Uploaded</span>
          )}
        </td>
        <td>
          <span className={`doc-status-pill ${getStatusClass(doc.status)}`}>{doc.status}</span>
        </td>
        <td>{formatDateTime(doc.uploadedAt)}</td>
      </tr>
    );
  };

  const activeDoc = selectedAdminDoc;
  const activeHasFile = activeDoc && activeDoc.status !== 'Not Uploaded' && activeDoc.hasFile;
  const activeCanVerify = activeHasFile && activeDoc.status !== 'Verified';
  const activeCanReject = activeHasFile;

  return (
    <div className="emp-docs-page">
      {activeDoc && (
        <div className="emp-docs-breadcrumb">
          <button type="button" className="emp-docs-breadcrumb-link" onClick={() => setSelectedDocId(null)}>← All documents</button>
        </div>
      )}

      {activeDoc ? (
        <>
          <div className="emp-docs-summary-card">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <h2 className="emp-docs-emp-name">{activeDoc.documentName}</h2>
                <RequirementSelect doc={activeDoc} busy={changingRequirement} onChange={changeRequirement} />
                {activeDoc.isCustom && (
                  <span className="doc-kind-pill additional">Custom</span>
                )}
              </div>
              <p className="emp-docs-emp-meta" style={{ marginTop: '0.35rem' }}>
                {activeDoc.fileName
                  ? `${activeDoc.fileName} (${formatFileSize(activeDoc.fileSize)})${activeDoc.currentVersion > 0 ? ` • v${activeDoc.currentVersion}` : ''}${activeDoc.uploadedAt ? ` • Uploaded ${formatDateTime(activeDoc.uploadedAt)}` : ''}`
                  : 'Not uploaded yet'}
              </p>
              {activeDoc.status === 'Rejected' && activeDoc.rejectionReason && (
                <div className="doc-rejection-note" style={{ marginTop: '0.5rem', maxWidth: '520px' }}>
                  <strong>Rejection Reason:</strong> {activeDoc.rejectionReason}
                </div>
              )}
              {activeDoc.reviewedByName && activeDoc.reviewedAt && (
                <div style={{ fontSize: '12px', color: '#64748b', marginTop: '0.35rem' }}>
                  {activeDoc.status === 'Verified' ? 'Verified' : 'Reviewed'} by {activeDoc.reviewedByName} on {formatDateTime(activeDoc.reviewedAt)}
                </div>
              )}
            </div>

            <div className="emp-docs-summary-right">
              <span className={`doc-status-pill ${getStatusClass(activeDoc.status)}`}>
                {activeDoc.status}
              </span>
              {activeHasFile && (
                <button
                  type="button"
                  className="doc-btn-secondary"
                  onClick={() => handleDownloadDocument(activeDoc.id)}
                >
                  Download
                </button>
              )}
              {activeCanVerify && (
                <button
                  type="button"
                  className="doc-btn-success"
                  onClick={() => handleVerifyDoc(activeDoc)}
                >
                  Verify
                </button>
              )}
              {activeCanReject && (
                <button
                  type="button"
                  className="doc-btn-danger"
                  onClick={() => { setRejectTargetDoc(activeDoc); setRejectionReason(activeDoc.rejectionReason || ''); }}
                >
                  Reject
                </button>
              )}
            </div>
          </div>

          {/* Submitted Document Preview */}
          <div className="emp-docs-card">
            <div className="emp-docs-toolbar">
              <div className="emp-docs-toolbar-title">
                <span>Document Preview</span>
              </div>
            </div>
            <div style={{ padding: '1rem 1.25rem' }}>
              {activeDoc.status === 'Not Uploaded' ? (
                <div style={{ textAlign: 'center', padding: '2.5rem 1rem', color: '#64748b' }}>
                  Employee has not uploaded <strong>{activeDoc.documentName}</strong> yet.
                </div>
              ) : docDetailLoading && !docPreview ? (
                <div style={{ textAlign: 'center', padding: '2.5rem', color: '#64748b' }}>Loading secure preview...</div>
              ) : docPreview ? (
                <div className="doc-preview-frame">
                  {(docPreview.mimeType || '').startsWith('image/') ? (
                    <img src={docPreview.url} alt={docPreview.fileName} />
                  ) : (docPreview.mimeType || '').includes('pdf') ? (
                    <iframe src={docPreview.url} title={docPreview.fileName} />
                  ) : (
                    <div style={{ textAlign: 'center', padding: '2rem', color: '#475569' }}>
                      <p style={{ margin: '0 0 1rem 0' }}>Inline browser preview is unavailable for this document format.</p>
                      <button
                        type="button"
                        className="doc-btn-primary"
                        onClick={() => handleDownloadDocument(activeDoc.id)}
                      >
                        Download {docPreview.fileName}
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div style={{ textAlign: 'center', padding: '2rem', color: '#64748b' }}>
                  Preview unavailable. Try downloading the file.
                </div>
              )}
            </div>
          </div>

          {/* Inline Version History */}
          {docHistory.length > 0 && (
            <div className="emp-docs-card">
              <div className="emp-docs-toolbar">
                <div className="emp-docs-toolbar-title">
                  <span>Version History</span>
                  <span className="emp-docs-count-pill">{docHistory.length}</span>
                </div>
              </div>
              <div className="emp-docs-table-wrap">
                <table className="emp-docs-table">
                  <thead>
                    <tr>
                      <th>Version</th>
                      <th>File Name</th>
                      <th>Status</th>
                      <th>Uploaded On</th>
                      <th>Reviewed</th>
                      <th style={{ textAlign: 'right' }}>File</th>
                    </tr>
                  </thead>
                  <tbody>
                    {docHistory.map(v => (
                      <tr key={v.id}>
                        <td><strong>v{v.versionNumber}</strong></td>
                        <td>
                          <div>{v.fileName}</div>
                          <div style={{ fontSize: '11px', color: '#64748b' }}>{formatFileSize(v.fileSize)}</div>
                        </td>
                        <td>
                          <span className={`doc-status-pill ${getStatusClass(v.status)}`}>{v.status}</span>
                          {v.rejectionReason && (
                            <div className="doc-rejection-note">
                              <strong>Reason:</strong> {v.rejectionReason}
                            </div>
                          )}
                        </td>
                        <td>{formatDateTime(v.uploadedAt)}</td>
                        <td>
                          {v.reviewedAt ? (
                            <div>
                              <div>{formatDateTime(v.reviewedAt)}</div>
                              {v.reviewedByName && <div style={{ fontSize: '11px', color: '#64748b' }}>by {v.reviewedByName}</div>}
                            </div>
                          ) : '-'}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          {v.hasFile ? (
                            <div className="doc-actions-row">
                              <button
                                type="button"
                                className="doc-icon-btn"
                                onClick={() => handleViewDocument(activeDoc.id, v.id)}
                                title="Preview Version"
                              >
                                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>
                                  <circle cx="12" cy="12" r="3"></circle>
                                </svg>
                              </button>
                              <button
                                type="button"
                                className="doc-icon-btn"
                                onClick={() => handleDownloadDocument(activeDoc.id, v.id)}
                                title="Download Version"
                              >
                                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                                  <polyline points="7 10 12 15 17 10"></polyline>
                                  <line x1="12" y1="15" x2="12" y2="3"></line>
                                </svg>
                              </button>
                            </div>
                          ) : (
                            <span style={{ color: '#94a3b8' }}>Unavailable</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          {/* Unified Documents Table (Required + Additional) */}
          <div className="emp-docs-card">
            <div className="emp-docs-toolbar">
              <div className="emp-docs-toolbar-title">
                <span>Documents</span>
                <span className="emp-docs-count-pill">{docs.length}</span>
                <span className={`doc-status-pill ${getStatusClass(empDetail.completionStatus)}`}>{empDetail.completionStatus}</span>
              </div>
              <button
                type="button"
                className="doc-btn-primary"
                onClick={() => { setShowAddReqModal(true); setReqPredefinedSelected([]); setReqRemovedIds([]); setReqCustomInput(''); setReqCustomList([]); }}
              >
                Manage Documents
              </button>
            </div>
            <div className="emp-docs-table-wrap">
              <table className="emp-docs-table">
                <thead>
                  <tr>
                    <th>Document Name</th>
                    <th>Mandatory</th>
                    <th>Submitted File</th>
                    <th>Status</th>
                    <th>Uploaded On</th>
                  </tr>
                </thead>
                <tbody>
                  {docs.length === 0 ? (
                    <tr>
                      <td colSpan="5" style={{ textAlign: 'center', padding: '2rem', color: '#64748b' }}>
                        No documents assigned or uploaded yet. Click "Manage Documents" to assign some.
                      </td>
                    </tr>
                  ) : (
                    docs.map(renderAdminDocRow)
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Add Required Document Modal */}
      {showAddReqModal && (
        <div className="doc-modal-backdrop" onClick={() => !savingReqs && setShowAddReqModal(false)}>
          <div className="doc-modal-card" onClick={e => e.stopPropagation()}>
            <div className="doc-modal-header">
              <div>
                <h3>Manage Required Documents</h3>
                <p>Tick the documents {empDetail.employee?.fullName} needs to submit. Documents with an uploaded file are locked.</p>
              </div>
              <button type="button" className="doc-modal-close" onClick={() => !savingReqs && setShowAddReqModal(false)}>✕</button>
            </div>
            <form onSubmit={handleSaveRequirements}>
              <div className="doc-modal-body">
                <div className="doc-form-field">
                  <label>Documents</label>
                  <div className="doc-checklist-grid">
                    {assignableNames.map(name => {
                      const assignedDoc = docsByName.get(name.trim().toLowerCase());
                      const isLocked = Boolean(assignedDoc) && assignedDoc.status !== 'Not Uploaded';
                      const isSelected = assignedDoc ? !reqRemovedIds.includes(assignedDoc.id) : reqPredefinedSelected.includes(name);
                      const toggle = (list, item) => list.includes(item) ? list.filter(i => i !== item) : [...list, item];
                      return (
                        <label
                          key={name}
                          className={`doc-check-chip ${isSelected ? 'selected' : ''} ${isLocked ? 'disabled' : ''}`}
                        >
                          <input
                            type="checkbox"
                            disabled={isLocked}
                            checked={isSelected}
                            onChange={() => {
                              if (assignedDoc) setReqRemovedIds(prev => toggle(prev, assignedDoc.id));
                              else setReqPredefinedSelected(prev => toggle(prev, name));
                            }}
                          />
                          <span>{name}{isOptionalFor(name, empDetail.employee?.role) ? ' (Optional)' : ''}{isLocked ? ' (Uploaded)' : ''}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="doc-form-field">
                  <label>Custom Document Name</label>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <input
                      type="text"
                      className="doc-form-input"
                      placeholder="e.g. Relieving Letter, Medical Fitness Certificate"
                      value={reqCustomInput}
                      onChange={e => setReqCustomInput(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCustomRequirement();
                        }
                      }}
                    />
                    <button type="button" className="doc-btn-secondary" onClick={handleAddCustomRequirement}>
                      + Add
                    </button>
                  </div>
                  {reqCustomList.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginTop: '0.4rem' }}>
                      {reqCustomList.map(c => (
                        <span key={c} className="doc-kind-pill required" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                          {c}
                          <button
                            type="button"
                            onClick={() => setReqCustomList(prev => prev.filter(x => x !== c))}
                            style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', padding: 0 }}
                          >
                            ✕
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <div className="doc-modal-footer">
                <button type="button" className="doc-btn-secondary" disabled={savingReqs} onClick={() => setShowAddReqModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="doc-btn-primary" disabled={savingReqs}>
                  {savingReqs ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reject Document Modal (Mandatory Rejection Reason) */}
      {rejectTargetDoc && (
        <div className="doc-modal-backdrop" onClick={() => !submittingReject && setRejectTargetDoc(null)}>
          <div className="doc-modal-card" onClick={e => e.stopPropagation()}>
            <div className="doc-modal-header">
              <div>
                <h3>Reject Document — {rejectTargetDoc.documentName}</h3>
                <p>Provide a clear reason so the employee can upload a corrected file</p>
              </div>
              <button type="button" className="doc-modal-close" onClick={() => !submittingReject && setRejectTargetDoc(null)}>✕</button>
            </div>
            <form onSubmit={handleRejectSubmit}>
              <div className="doc-modal-body">
                <div className="doc-form-field">
                  <label>Rejection Reason *</label>
                  <textarea
                    rows="3"
                    className="doc-form-textarea"
                    placeholder="e.g. Document text is blurry / expired ID / wrong page uploaded..."
                    value={rejectionReason}
                    onChange={e => setRejectionReason(e.target.value)}
                    autoFocus
                    required
                  />
                </div>
              </div>
              <div className="doc-modal-footer">
                <button
                  type="button"
                  className="doc-btn-secondary"
                  disabled={submittingReject}
                  onClick={() => setRejectTargetDoc(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="doc-btn-danger"
                  disabled={submittingReject || !rejectionReason.trim()}
                  style={{ background: '#dc2626', color: '#ffffff', borderColor: '#dc2626' }}
                >
                  {submittingReject ? 'Rejecting...' : 'Reject Document'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Preview Modal */}
      {previewState && (
        <div className="doc-modal-backdrop" onClick={() => setPreviewState(null)}>
          <div className="doc-modal-card wide" onClick={e => e.stopPropagation()}>
            <div className="doc-modal-header">
              <div>
                <h3>{previewState.fileName}</h3>
                <p>Authorized short-lived document access</p>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                <a className="doc-btn-primary doc-btn-sm" href={previewState.downloadUrl} download={previewState.fileName} style={{ textDecoration: 'none' }}>
                  Download
                </a>
                <button type="button" className="doc-modal-close" onClick={() => setPreviewState(null)}>✕</button>
              </div>
            </div>
            <div className="doc-modal-body">
              <div className="doc-preview-frame">
                {(previewState.mimeType || '').startsWith('image/') ? (
                  <img src={previewState.url} alt={previewState.fileName} />
                ) : (previewState.mimeType || '').includes('pdf') ? (
                  <iframe src={previewState.url} title={previewState.fileName} />
                ) : (
                  <div style={{ textAlign: 'center', padding: '2rem', color: '#475569' }}>
                    <p style={{ margin: '0 0 1rem 0' }}>Inline browser preview is unavailable for this document format.</p>
                    <a className="doc-btn-primary" href={previewState.downloadUrl} download={previewState.fileName} style={{ textDecoration: 'none' }}>
                      Download {previewState.fileName}
                    </a>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {loadingModal && (
        <div className="doc-modal-backdrop" style={{ zIndex: 10000 }}>
          <div className="loading-screen" style={{ color: '#ffffff' }}>Loading...</div>
        </div>
      )}
    </div>
  );
}
