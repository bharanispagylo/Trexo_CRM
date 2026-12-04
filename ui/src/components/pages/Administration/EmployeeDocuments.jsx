import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import '../Operations/EmployeeDocuments.css';

const PREDEFINED_DOCUMENTS = [
  'Aadhaar Card',
  'PAN Card',
  'Educational Certificates',
  'Passport',
  'Experience / Relieving Letter',
  'Passport Size Photo',
  'Bank Account / Passbook',
  'Resume / CV'
];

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

export default function EmployeeDocuments({ user, isActive = true }) {
  const { alert, confirm } = useAlert();
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState('');
  const [employees, setEmployees] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');

  // Detail view for a selected employee & selected document
  const [selectedEmpId, setSelectedEmpId] = useState(null);
  const [empDetail, setEmpDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [selectedDocId, setSelectedDocId] = useState(null);
  const [docPreview, setDocPreview] = useState(null);
  const [docHistory, setDocHistory] = useState([]);
  const [docDetailLoading, setDocDetailLoading] = useState(false);

  // Add Required Documents Modal (for existing employee)
  const [showAddReqModal, setShowAddReqModal] = useState(false);
  const [reqPredefinedSelected, setReqPredefinedSelected] = useState([]);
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

  const fetchEmployeesList = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const list = await api.get('/employee-documents/employees', { bypassCache: true });
      setEmployees(Array.isArray(list) ? list : []);
      setAuthError('');
    } catch (err) {
      if ((err.message || '').toLowerCase().includes('sign in') || (err.message || '').toLowerCase().includes('token') || (err.message || '').includes('401')) {
        setAuthError('Your session needs to be refreshed for secure document management. Please sign out and sign in again.');
      } else if (!silent) {
        alert('Failed to load employee document list: ' + err.message, 'error', 'Error');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [alert]);

  const fetchEmployeeDetail = useCallback(async (employeeId, silent = false) => {
    if (!employeeId) return;
    if (!silent) setDetailLoading(true);
    try {
      const data = await api.get(`/employee-documents/employees/${encodeURIComponent(employeeId)}`, { bypassCache: true });
      setEmpDetail(data);
      setAuthError('');
    } catch (err) {
      if (!silent) alert('Failed to load employee documents: ' + err.message, 'error', 'Error');
    } finally {
      if (!silent) setDetailLoading(false);
    }
  }, [alert]);

  useEffect(() => {
    fetchEmployeesList();
  }, [fetchEmployeesList]);

  useAutoRefresh(() => {
    fetchEmployeesList(true);
    if (selectedEmpId) fetchEmployeeDetail(selectedEmpId, true);
  }, isActive, ['/employee-documents', '/users']);

  const openEmployeeDocuments = (emp) => {
    setSelectedEmpId(emp.id);
    setSelectedDocId(null);
    fetchEmployeeDetail(emp.id);
  };

  const handleBackToList = () => {
    setSelectedDocId(null);
    setSelectedEmpId(null);
    setEmpDetail(null);
    fetchEmployeesList(true);
  };

  const selectedAdminDoc = (empDetail?.documents || []).find(d => d.id === selectedDocId) || null;
  const selectedAdminDocStatus = selectedAdminDoc?.status || '';
  const selectedAdminDocVersion = selectedAdminDoc?.currentVersion || 0;
  const selectedAdminDocHasFile = Boolean(selectedAdminDoc?.hasFile);

  useEffect(() => {
    if (!selectedEmpId || !selectedDocId || !selectedAdminDocStatus) {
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
  }, [selectedEmpId, selectedDocId, selectedAdminDocStatus, selectedAdminDocVersion, selectedAdminDocHasFile]);

  const handleVerifyDoc = (doc) => {
    confirm(`Verify "${doc.documentName}" for ${empDetail?.employee?.fullName}?`, async () => {
      try {
        await api.post(`/employee-documents/${encodeURIComponent(doc.id)}/verify`, {});
        alert(`"${doc.documentName}" verified.`, 'success', 'Verified');
        fetchEmployeeDetail(selectedEmpId, true);
        fetchEmployeesList(true);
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
      fetchEmployeeDetail(selectedEmpId, true);
      fetchEmployeesList(true);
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
    const existingPredef = PREDEFINED_DOCUMENTS.find(d => d.toLowerCase() === lower);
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
    if (documents.length === 0) {
      alert('Select or enter at least one document requirement.', 'warning', 'Required');
      return;
    }
    setSavingReqs(true);
    try {
      await api.post(`/employee-documents/employees/${encodeURIComponent(selectedEmpId)}/requirements`, { documents });
      alert('Required document(s) added.', 'success', 'Requirements Added');
      setShowAddReqModal(false);
      setReqPredefinedSelected([]);
      setReqCustomInput('');
      setReqCustomList([]);
      fetchEmployeeDetail(selectedEmpId, true);
      fetchEmployeesList(true);
    } catch (err) {
      alert(err.message || 'Failed to add requirements', 'error', 'Error');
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

  if (loading) return <div className="loading-screen">Loading Employee Documents...</div>;

  const filteredEmployees = employees.filter(emp => {
    if (statusFilter !== 'All' && emp.completionStatus !== statusFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      return (
        (emp.fullName || '').toLowerCase().includes(q) ||
        (emp.email || '').toLowerCase().includes(q) ||
        (emp.empId || '').toLowerCase().includes(q) ||
        (emp.designation || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  // ── DETAIL VIEW FOR SELECTED EMPLOYEE ──
  if (selectedEmpId) {
    if (detailLoading || !empDetail) {
      return <div className="loading-screen">Loading Employee Document Checklist...</div>;
    }

    const docs = empDetail.documents || [];
    const existingDocNamesLower = new Set(docs.map(d => (d.documentName || '').trim().toLowerCase()));

    const renderAdminDocRow = (doc) => {
      const isUploaded = doc.status !== 'Not Uploaded' && Boolean(doc.fileName || doc.hasFile);

      return (
        <tr key={doc.id} className="doc-clickable-row" onClick={() => setSelectedDocId(doc.id)}>
          <td>
            <div className="doc-row-link-title">{doc.documentName}</div>
            {doc.isCustom && <span style={{ fontSize: '11px', color: '#64748b' }}>Custom</span>}
          </td>
          <td>
            <span className={`doc-kind-pill ${doc.isRequired ? 'required' : 'additional'}`}>
              {doc.isRequired ? 'Required' : 'Additional'}
            </span>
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
        <div className="emp-docs-breadcrumb">
          <button type="button" className="emp-docs-breadcrumb-link" onClick={handleBackToList}>
            Employee Documents
          </button>
          <span style={{ color: '#94a3b8' }}>&gt;</span>
          {activeDoc ? (
            <>
              <button type="button" className="emp-docs-breadcrumb-link" onClick={() => setSelectedDocId(null)}>
                {empDetail.employee?.fullName}
              </button>
              <span style={{ color: '#94a3b8' }}>&gt;</span>
              <span style={{ color: '#0f172a' }}>{activeDoc.documentName}</span>
            </>
          ) : (
            <span style={{ color: '#0f172a' }}>{empDetail.employee?.fullName}</span>
          )}
        </div>

        {activeDoc ? (
          <>
            <div className="emp-docs-summary-card">
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <h2 className="emp-docs-emp-name">{activeDoc.documentName}</h2>
                  <span className={`doc-kind-pill ${activeDoc.isRequired ? 'required' : 'additional'}`}>
                    {activeDoc.isRequired ? 'Required' : 'Additional'}
                  </span>
                  {activeDoc.isCustom && (
                    <span className="doc-kind-pill additional">Custom</span>
                  )}
                </div>
                <p className="emp-docs-emp-meta" style={{ marginTop: '0.35rem' }}>
                  {empDetail.employee?.fullName}
                  {activeDoc.fileName
                    ? ` • ${activeDoc.fileName} (${formatFileSize(activeDoc.fileSize)})${activeDoc.currentVersion > 0 ? ` • v${activeDoc.currentVersion}` : ''}${activeDoc.uploadedAt ? ` • Uploaded ${formatDateTime(activeDoc.uploadedAt)}` : ''}`
                    : ' • Not uploaded yet'}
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
            <div className="emp-docs-summary-card">
              <div className="emp-docs-summary-left">
                <div className="emp-docs-avatar">
                  {empDetail.employee?.profileImage ? (
                    <img src={empDetail.employee.profileImage} alt={empDetail.employee.fullName} />
                  ) : (
                    (empDetail.employee?.fullName || 'E').charAt(0).toUpperCase()
                  )}
                </div>
                <div>
                  <h2 className="emp-docs-emp-name">{empDetail.employee?.fullName}</h2>
                  <p className="emp-docs-emp-meta">
                    {empDetail.employee?.empId ? `${empDetail.employee.empId} • ` : ''}
                    {empDetail.employee?.email}
                    {empDetail.employee?.designation ? ` • ${empDetail.employee.designation}` : ''}
                  </p>
                </div>
              </div>
              <div className="emp-docs-summary-right">
                <span className={`doc-status-pill ${getStatusClass(empDetail.completionStatus)}`}>
                  {empDetail.completionStatus}
                </span>
                <button
                  type="button"
                  className="doc-btn-primary"
                  onClick={() => { setShowAddReqModal(true); setReqPredefinedSelected([]); setReqCustomInput(''); setReqCustomList([]); }}
                >
                  + Add Required Document
                </button>
              </div>
            </div>

            {/* Unified Documents Table (Required + Additional) */}
            <div className="emp-docs-card">
              <div className="emp-docs-toolbar">
                <div className="emp-docs-toolbar-title">
                  <span>Documents</span>
                  <span className="emp-docs-count-pill">{docs.length}</span>
                </div>
              </div>
              <div className="emp-docs-table-wrap">
                <table className="emp-docs-table">
                  <thead>
                    <tr>
                      <th>Document Name</th>
                      <th>Type</th>
                      <th>Submitted File</th>
                      <th>Status</th>
                      <th>Uploaded On</th>
                    </tr>
                  </thead>
                  <tbody>
                    {docs.length === 0 ? (
                      <tr>
                        <td colSpan="5" style={{ textAlign: 'center', padding: '2rem', color: '#64748b' }}>
                          No documents assigned or uploaded yet. Click "+ Add Required Document" to assign requirements.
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
                  <h3>Add Required Documents</h3>
                  <p>Assign predefined or custom document requirements to {empDetail.employee?.fullName}</p>
                </div>
                <button type="button" className="doc-modal-close" onClick={() => !savingReqs && setShowAddReqModal(false)}>✕</button>
              </div>
              <form onSubmit={handleSaveRequirements}>
                <div className="doc-modal-body">
                  <div className="doc-form-field">
                    <label>Predefined Documents</label>
                    <div className="doc-checklist-grid">
                      {PREDEFINED_DOCUMENTS.map(name => {
                        const alreadyAssigned = existingDocNamesLower.has(name.toLowerCase());
                        const isSelected = reqPredefinedSelected.includes(name);
                        return (
                          <label
                            key={name}
                            className={`doc-check-chip ${isSelected ? 'selected' : ''} ${alreadyAssigned ? 'disabled' : ''}`}
                          >
                            <input
                              type="checkbox"
                              disabled={alreadyAssigned}
                              checked={alreadyAssigned || isSelected}
                              onChange={() => {
                                if (alreadyAssigned) return;
                                setReqPredefinedSelected(prev =>
                                  prev.includes(name) ? prev.filter(i => i !== name) : [...prev, name]
                                );
                              }}
                            />
                            <span>{name}{alreadyAssigned ? ' (Assigned)' : ''}</span>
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
                    {savingReqs ? 'Saving...' : 'Save Requirements'}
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

  // ── MASTER LIST OF ALL EMPLOYEES ──
  return (
    <div className="emp-docs-page">
      {authError && <div className="doc-session-banner">{authError}</div>}

      <div className="emp-docs-card">
        <div className="emp-docs-toolbar">
          <div className="emp-docs-toolbar-title">
            <span>Employee Document Directory</span>
            <span className="emp-docs-count-pill">{filteredEmployees.length}</span>
          </div>

          <div className="emp-docs-filters">
            <div className="emp-docs-search-wrap">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="11" cy="11" r="8"></circle>
                <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
              </svg>
              <input
                type="text"
                className="emp-docs-search-input"
                placeholder="Search employee name, ID, email..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
              />
            </div>

            <select
              className="emp-docs-select"
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
            >
              <option value="All">All Statuses</option>
              <option value="Pending Upload">Pending Upload</option>
              <option value="Uploaded">Uploaded</option>
              <option value="Verification Pending">Verification Pending</option>
              <option value="Verification Complete">Verification Complete</option>
            </select>

            <button
              type="button"
              className="doc-btn-secondary"
              onClick={() => fetchEmployeesList()}
              title="Refresh"
            >
              Refresh
            </button>
          </div>
        </div>

        <div className="emp-docs-table-wrap">
          <table className="emp-docs-table">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Emp ID</th>
                <th>Role</th>
                <th>Required Docs</th>
                <th>Additional Docs</th>
                <th>Completion Status</th>
              </tr>
            </thead>
            <tbody>
              {filteredEmployees.length === 0 ? (
                <tr>
                  <td colSpan="6" style={{ textAlign: 'center', padding: '2.5rem', color: '#64748b' }}>
                    No employees match the current search or filter.
                  </td>
                </tr>
              ) : (
                filteredEmployees.map(emp => (
                  <tr key={emp.id} className="doc-clickable-row" onClick={() => openEmployeeDocuments(emp)}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                        <div className="emp-docs-avatar" style={{ width: '32px', height: '32px', fontSize: '12px' }}>
                          {emp.profileImage ? (
                            <img src={emp.profileImage} alt={emp.fullName} />
                          ) : (
                            (emp.fullName || 'E').charAt(0).toUpperCase()
                          )}
                        </div>
                        <div>
                          <div className="doc-row-link-title">
                            {emp.fullName}
                          </div>
                          <div style={{ fontSize: '11px', color: '#64748b' }}>{emp.email}</div>
                        </div>
                      </div>
                    </td>
                    <td>{emp.empId || '-'}</td>
                    <td>{emp.role || 'Employee'}</td>
                    <td>
                      <span style={{ fontWeight: 600 }}>{emp.requiredVerifiedCount}</span> / {emp.requiredCount} verified
                      {emp.requiredCount > 0 && (
                        <div style={{ fontSize: '11px', color: '#64748b' }}>{emp.requiredUploadedCount} uploaded</div>
                      )}
                    </td>
                    <td>
                      <span style={{ fontWeight: 600 }}>{emp.additionalVerifiedCount}</span> / {emp.additionalCount} verified
                    </td>
                    <td>
                      <span className={`doc-status-pill ${getStatusClass(emp.completionStatus)}`}>
                        {emp.completionStatus}
                      </span>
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
