import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { isOptionalDocument } from '../../../utils/employeeDocuments';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import './EmployeeDocuments.css';

const ALLOWED_EXTENSIONS = ['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.doc', '.docx'];
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;
const OTHER_DOCUMENT = 'other';

// Listed by name when the employee's own records cannot be loaded (keep in step with api/employeeDocuments.js)
const STANDARD_DOCUMENTS = [
  'Aadhaar Card',
  'PAN Card',
  'Educational Certificates',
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
  return `doc-status-${String(status || 'not-uploaded').toLowerCase().replace(/\s+/g, '-')}`;
}

export default function MyDocuments({ user, isActive = true, onLogout }) {
  const { alert, confirm } = useAlert();
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [authError, setAuthError] = useState('');
  const [docData, setDocData] = useState({
    employee: null,
    completionStatus: 'Not Started',
    requiredCount: 0,
    requiredUploadedCount: 0,
    requiredVerifiedCount: 0,
    additionalCount: 0,
    additionalVerifiedCount: 0,
    pendingVerificationCount: 0,
    rejectedCount: 0,
    documents: []
  });

  // Upload / Replace modal
  const [uploadTargetDoc, setUploadTargetDoc] = useState(null);
  const [selectedFile, setSelectedFile] = useState(null);
  const [submittingUpload, setSubmittingUpload] = useState(false);

  // Add Document modal: additionalChoice is an assigned document's id, or OTHER_DOCUMENT for a typed name
  const [showAddAdditionalModal, setShowAddAdditionalModal] = useState(false);
  const [additionalChoice, setAdditionalChoice] = useState('');
  const [additionalName, setAdditionalName] = useState('');
  const [additionalFile, setAdditionalFile] = useState(null);
  const [submittingAdditional, setSubmittingAdditional] = useState(false);

  // Selected Document Detail View
  const [selectedDocId, setSelectedDocId] = useState(null);
  const [detailPreview, setDetailPreview] = useState(null);
  const [detailHistory, setDetailHistory] = useState([]);
  const [detailMetaLoading, setDetailMetaLoading] = useState(false);

  // Preview Modal (for viewing older versions from History)
  const [previewState, setPreviewState] = useState(null); // { url, fileName, mimeType, downloadUrl }
  const [loadingModal, setLoadingModal] = useState(false);

  const fetchMyDocuments = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await api.get('/employee-documents/my', { bypassCache: true });
      setDocData(data);
      setLoaded(true);
      setAuthError('');
    } catch (err) {
      if ((err.message || '').toLowerCase().includes('sign in') || (err.message || '').toLowerCase().includes('token') || (err.message || '').includes('401')) {
        setAuthError('Your session needs to be refreshed for secure document access. Please sign in again to see your document status and upload files.');
      } else if ((err.message || '').includes('not found or inactive')) {
        setAuthError('This login does not have an active account on this server, so documents cannot be uploaded. Please sign in with the email shown for you in Users, or ask your admin to add you.');
      } else if (!silent) {
        setAuthError(`Your documents could not be loaded, so uploading is turned off. Refresh the page to try again. (${err.message})`);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMyDocuments();
  }, [fetchMyDocuments]);

  useAutoRefresh(() => fetchMyDocuments(true), isActive, ['/employee-documents']);

  const validateFileClient = (file) => {
    if (!file) return 'Please choose a file to upload.';
    const ext = '.' + String(file.name || '').split('.').pop().toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      return `Unsupported file type "${ext}". Allowed: PDF, JPG, JPEG, PNG, WEBP, DOC, DOCX.`;
    }
    if (file.size <= 0) return 'Selected file is empty.';
    if (file.size > MAX_FILE_SIZE_BYTES) return 'File exceeds maximum allowed size of 10 MB.';
    return null;
  };

  const handleUploadSubmit = async (e) => {
    e.preventDefault();
    if (!uploadTargetDoc) return;
    const errMsg = validateFileClient(selectedFile);
    if (errMsg) {
      alert(errMsg, 'warning', 'Invalid File');
      return;
    }

    setSubmittingUpload(true);
    try {
      const fd = new FormData();
      fd.append('file', selectedFile);
      await api.postForm(`/employee-documents/${encodeURIComponent(uploadTargetDoc.id)}/upload`, fd);
      alert(
        uploadTargetDoc.status === 'Rejected'
          ? 'Corrected document uploaded and submitted for verification.'
          : 'Document uploaded and submitted for verification.',
        'success',
        'Uploaded'
      );
      setUploadTargetDoc(null);
      setSelectedFile(null);
      fetchMyDocuments(true);
    } catch (err) {
      alert(err.message || 'Failed to upload document', 'error', 'Upload Failed');
    } finally {
      setSubmittingUpload(false);
    }
  };

  const handleAdditionalSubmit = async (e) => {
    e.preventDefault();
    const isOther = additionalChoice === OTHER_DOCUMENT;
    const cleanName = additionalName.trim();
    if (!additionalChoice) {
      alert('Please select the document name.', 'warning', 'Required');
      return;
    }
    if (isOther && !cleanName) {
      alert('Please enter the document name.', 'warning', 'Required');
      return;
    }
    const errMsg = validateFileClient(additionalFile);
    if (errMsg) {
      alert(errMsg, 'warning', 'Invalid File');
      return;
    }

    setSubmittingAdditional(true);
    try {
      const fd = new FormData();
      if (isOther) fd.append('documentName', cleanName);
      fd.append('file', additionalFile);
      await api.postForm(isOther ? '/employee-documents/additional' : `/employee-documents/${encodeURIComponent(additionalChoice)}/upload`, fd);
      alert('Document uploaded and submitted for verification.', 'success', 'Submitted');
      setShowAddAdditionalModal(false);
      setAdditionalChoice('');
      setAdditionalName('');
      setAdditionalFile(null);
      fetchMyDocuments(true);
    } catch (err) {
      alert(err.message || 'Failed to submit document', 'error', 'Error');
    } finally {
      setSubmittingAdditional(false);
    }
  };

  const selectedDoc = (docData.documents || []).find(d => d.id === selectedDocId) || null;
  const selectedDocStatus = selectedDoc?.status || '';
  const selectedDocVersion = selectedDoc?.currentVersion || 0;
  const selectedDocHasFile = Boolean(selectedDoc?.hasFile);

  useEffect(() => {
    if (!selectedDocId || !selectedDocStatus) {
      setDetailPreview(null);
      setDetailHistory([]);
      return;
    }

    let cancelled = false;
    const loadDocDetail = async () => {
      setDetailMetaLoading(true);
      try {
        const hasFile = selectedDocStatus !== 'Not Uploaded' && selectedDocHasFile;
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
        setDetailHistory(Array.isArray(histRes?.versions) ? histRes.versions : []);
        if (viewRes && dlRes) {
          setDetailPreview({
            url: viewRes.accessUrl,
            downloadUrl: dlRes.accessUrl,
            fileName: viewRes.fileName,
            mimeType: viewRes.mimeType
          });
        } else {
          setDetailPreview(null);
        }
      } finally {
        if (!cancelled) setDetailMetaLoading(false);
      }
    };
    loadDocDetail();
    return () => { cancelled = true; };
  }, [selectedDocId, selectedDocStatus, selectedDocVersion, selectedDocHasFile]);

  const handleDelete = (doc) => {
    if (doc.status === 'Verified') {
      alert('Verified documents cannot be deleted.', 'warning', 'Locked');
      return;
    }
    const keepsSlot = doc.isRequired || doc.isOptional;
    const message = keepsSlot
      ? `Delete the uploaded file for "${doc.documentName}"? The document will reset to Not Uploaded (history preserved).`
      : `Delete additional document "${doc.documentName}"?`;

    confirm(message, async () => {
      try {
        await api.delete(`/employee-documents/${encodeURIComponent(doc.id)}`);
        alert('Document deleted successfully.', 'success', 'Deleted');
        if (!keepsSlot) {
          setSelectedDocId(null);
        }
        fetchMyDocuments(true);
      } catch (err) {
        alert(err.message || 'Failed to delete document', 'error', 'Error');
      }
    }, 'Delete Document');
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

  if (loading) return <div className="loading-screen">Loading My Documents...</div>;

  const allDocs = docData.documents || [];

  const renderDocRow = (doc) => {
    const isUploaded = doc.status !== 'Not Uploaded' && Boolean(doc.fileName || doc.hasFile);

    return (
      <tr key={doc.id} className="doc-clickable-row" onClick={() => setSelectedDocId(doc.id)}>
        <td>
          <div className="doc-row-link-title">{doc.documentName}</div>
          {doc.isCustom && (
            <span style={{ fontSize: '11px', color: '#64748b' }}>Custom</span>
          )}
        </td>
        <td>
          <span className={`doc-kind-pill ${doc.isRequired ? 'required' : 'additional'}`}>
            {doc.isRequired ? 'Required' : doc.isOptional ? 'Optional' : 'Additional'}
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

  return (
    <div className="emp-docs-page">
      {authError && (
        <div className="doc-session-banner">
          <span>{authError}</span>
          {onLogout && (
            <button type="button" className="doc-btn-secondary" onClick={onLogout}>Sign in again</button>
          )}
        </div>
      )}

      {selectedDoc ? (
        <>
          <div className="emp-docs-breadcrumb">
            <button type="button" className="emp-docs-breadcrumb-link" onClick={() => setSelectedDocId(null)}>
              My Documents
            </button>
            <span style={{ color: '#94a3b8' }}>&gt;</span>
            <span style={{ color: '#0f172a' }}>{selectedDoc.documentName}</span>
          </div>

          <div className="emp-docs-summary-card">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <h2 className="emp-docs-emp-name">{selectedDoc.documentName}</h2>
                <span className={`doc-kind-pill ${selectedDoc.isRequired ? 'required' : 'additional'}`}>
                  {selectedDoc.isRequired ? 'Required' : selectedDoc.isOptional ? 'Optional' : 'Additional'}
                </span>
                {selectedDoc.isCustom && (
                  <span className="doc-kind-pill additional">Custom</span>
                )}
              </div>
              <p className="emp-docs-emp-meta" style={{ marginTop: '0.35rem' }}>
                {selectedDoc.fileName
                  ? `${selectedDoc.fileName} (${formatFileSize(selectedDoc.fileSize)})${selectedDoc.currentVersion > 0 ? ` • v${selectedDoc.currentVersion}` : ''}${selectedDoc.uploadedAt ? ` • Uploaded ${formatDateTime(selectedDoc.uploadedAt)}` : ''}`
                  : 'No document file uploaded yet'}
              </p>
              {selectedDoc.status === 'Rejected' && selectedDoc.rejectionReason && (
                <div className="doc-rejection-note" style={{ marginTop: '0.5rem', maxWidth: '520px' }}>
                  <strong>Rejection Reason:</strong> {selectedDoc.rejectionReason}
                </div>
              )}
              {selectedDoc.reviewedByName && selectedDoc.reviewedAt && (
                <div style={{ fontSize: '12px', color: '#64748b', marginTop: '0.35rem' }}>
                  {selectedDoc.status === 'Verified' ? 'Verified' : 'Reviewed'} by {selectedDoc.reviewedByName} on {formatDateTime(selectedDoc.reviewedAt)}
                </div>
              )}
            </div>

            <div className="emp-docs-summary-right">
              <span className={`doc-status-pill ${getStatusClass(selectedDoc.status)}`}>
                {selectedDoc.status}
              </span>
              {selectedDoc.status !== 'Not Uploaded' && selectedDoc.hasFile && (
                <button
                  type="button"
                  className="doc-btn-secondary"
                  onClick={() => handleDownloadDocument(selectedDoc.id)}
                >
                  Download
                </button>
              )}
              <button
                type="button"
                className={`${selectedDoc.status === 'Not Uploaded' || selectedDoc.status === 'Rejected' ? 'doc-btn-primary' : 'doc-btn-secondary'} ${selectedDoc.status === 'Verified' ? 'doc-btn-disabled-hint' : ''}`}
                disabled={selectedDoc.status === 'Verified'}
                onClick={() => { setUploadTargetDoc(selectedDoc); setSelectedFile(null); }}
                title={selectedDoc.status === 'Verified' ? 'Verified documents cannot be replaced' : undefined}
              >
                {selectedDoc.status === 'Not Uploaded'
                  ? 'Upload Document'
                  : selectedDoc.status === 'Rejected'
                    ? 'Upload Corrected'
                    : 'Replace File'}
              </button>
              {selectedDoc.status !== 'Not Uploaded' && (
                <button
                  type="button"
                  className={`doc-btn-danger ${selectedDoc.status === 'Verified' ? 'doc-btn-disabled-hint' : ''}`}
                  disabled={selectedDoc.status === 'Verified'}
                  onClick={() => handleDelete(selectedDoc)}
                  title={selectedDoc.status === 'Verified' ? 'Verified documents cannot be deleted' : 'Delete uploaded file'}
                >
                  Delete
                </button>
              )}
            </div>
          </div>

          {/* Document Preview Section */}
          <div className="emp-docs-card">
            <div className="emp-docs-toolbar">
              <div className="emp-docs-toolbar-title">
                <span>Document Preview</span>
              </div>
            </div>
            <div style={{ padding: '1rem 1.25rem' }}>
              {selectedDoc.status === 'Not Uploaded' ? (
                <div style={{ textAlign: 'center', padding: '2.5rem 1rem', color: '#64748b' }}>
                  <p style={{ margin: '0 0 1rem 0' }}>No file has been uploaded for <strong>{selectedDoc.documentName}</strong> yet.</p>
                  <button
                    type="button"
                    className="doc-btn-primary"
                    onClick={() => { setUploadTargetDoc(selectedDoc); setSelectedFile(null); }}
                  >
                    Upload {selectedDoc.documentName}
                  </button>
                </div>
              ) : detailMetaLoading && !detailPreview ? (
                <div style={{ textAlign: 'center', padding: '2.5rem', color: '#64748b' }}>Loading secure preview...</div>
              ) : detailPreview ? (
                <div className="doc-preview-frame">
                  {(detailPreview.mimeType || '').startsWith('image/') ? (
                    <img src={detailPreview.url} alt={detailPreview.fileName} />
                  ) : (detailPreview.mimeType || '').includes('pdf') ? (
                    <iframe src={detailPreview.url} title={detailPreview.fileName} />
                  ) : (
                    <div style={{ textAlign: 'center', padding: '2rem', color: '#475569' }}>
                      <p style={{ margin: '0 0 1rem 0' }}>Inline browser preview is unavailable for this document format.</p>
                      <button
                        type="button"
                        className="doc-btn-primary"
                        onClick={() => handleDownloadDocument(selectedDoc.id)}
                      >
                        Download {detailPreview.fileName}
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
          {detailHistory.length > 0 && (
            <div className="emp-docs-card">
              <div className="emp-docs-toolbar">
                <div className="emp-docs-toolbar-title">
                  <span>Version History</span>
                  <span className="emp-docs-count-pill">{detailHistory.length}</span>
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
                    {detailHistory.map(v => (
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
                                onClick={() => handleViewDocument(selectedDoc.id, v.id)}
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
                                onClick={() => handleDownloadDocument(selectedDoc.id, v.id)}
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
          {/* Employee Document Summary Header */}
          <div className="emp-docs-summary-card">
            <div className="emp-docs-summary-left">
              <div className="emp-docs-avatar">
                {user?.profileImage ? (
                  <img src={user.profileImage} alt={docData.employee?.fullName || 'Employee'} />
                ) : (
                  (docData.employee?.fullName || user?.fullName || 'E').charAt(0).toUpperCase()
                )}
              </div>
              <div>
                <h2 className="emp-docs-emp-name">{docData.employee?.fullName || user?.fullName || 'Employee'}</h2>
                <p className="emp-docs-emp-meta">
                  {docData.employee?.empId ? `${docData.employee.empId} • ` : ''}
                  {docData.employee?.designation || docData.employee?.role || 'Employee'}
                </p>
              </div>
            </div>

            <div className="emp-docs-summary-right">
              {loaded && (
                <span className={`doc-status-pill ${getStatusClass(docData.completionStatus)}`}>
                  {docData.completionStatus}
                </span>
              )}
              <button
                type="button"
                className="doc-btn-primary"
                disabled={!loaded}
                onClick={() => { setShowAddAdditionalModal(true); setAdditionalChoice(''); setAdditionalName(''); setAdditionalFile(null); }}
              >
                + Add Document
              </button>
            </div>
          </div>

          {/* Unified Documents Table (Required + Additional) */}
          <div className="emp-docs-card">
            <div className="emp-docs-toolbar">
              <div className="emp-docs-toolbar-title">
                <span>Documents</span>
                <span className="emp-docs-count-pill">{loaded ? allDocs.length : STANDARD_DOCUMENTS.length}</span>
              </div>
            </div>
            <div className="emp-docs-table-wrap">
              <table className="emp-docs-table">
                <thead>
                  <tr>
                    <th>Document Name</th>
                    <th>Type</th>
                    <th>Uploaded File</th>
                    <th>Status</th>
                    <th>Uploaded On</th>
                  </tr>
                </thead>
                <tbody>
                  {!loaded ? (
                    STANDARD_DOCUMENTS.map(name => {
                      const optional = isOptionalDocument(name, user?.role);
                      return (
                      <tr key={name}>
                        <td>{name}</td>
                        <td>
                          <span className={`doc-kind-pill ${optional ? 'additional' : 'required'}`}>
                            {optional ? 'Optional' : 'Required'}
                          </span>
                        </td>
                        <td>-</td>
                        <td>-</td>
                        <td>-</td>
                      </tr>
                      );
                    })
                  ) : allDocs.length === 0 ? (
                    <tr>
                      <td colSpan="5" style={{ textAlign: 'center', padding: '2rem', color: '#64748b' }}>
                        No documents found yet. Use "+ Add Document" to upload one.
                      </td>
                    </tr>
                  ) : (
                    allDocs.map(renderDocRow)
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Upload / Replace Document Modal */}
      {uploadTargetDoc && (
        <div className="doc-modal-backdrop" onClick={() => !submittingUpload && setUploadTargetDoc(null)}>
          <div className="doc-modal-card" onClick={e => e.stopPropagation()}>
            <div className="doc-modal-header">
              <div>
                <h3>
                  {uploadTargetDoc.status === 'Not Uploaded'
                    ? `Upload ${uploadTargetDoc.documentName}`
                    : uploadTargetDoc.status === 'Rejected'
                      ? `Upload Corrected: ${uploadTargetDoc.documentName}`
                      : `Replace ${uploadTargetDoc.documentName}`}
                </h3>
                <p>Allowed formats: PDF, JPG, JPEG, PNG, WEBP, DOC, DOCX (Max 10 MB)</p>
              </div>
              <button type="button" className="doc-modal-close" onClick={() => !submittingUpload && setUploadTargetDoc(null)}>✕</button>
            </div>
            <form onSubmit={handleUploadSubmit}>
              <div className="doc-modal-body">
                {uploadTargetDoc.status === 'Rejected' && uploadTargetDoc.rejectionReason && (
                  <div className="doc-rejection-note" style={{ maxWidth: '100%' }}>
                    <strong>Previous Rejection Reason:</strong> {uploadTargetDoc.rejectionReason}
                  </div>
                )}
                <div className="doc-dropzone">
                  <input
                    type="file"
                    accept={ALLOWED_EXTENSIONS.join(',')}
                    onChange={e => setSelectedFile(e.target.files?.[0] || null)}
                  />
                  {selectedFile && (
                    <span style={{ fontSize: '12px', color: '#2563eb', fontWeight: 600 }}>
                      Selected: {selectedFile.name} ({formatFileSize(selectedFile.size)})
                    </span>
                  )}
                </div>
              </div>
              <div className="doc-modal-footer">
                <button
                  type="button"
                  className="doc-btn-secondary"
                  disabled={submittingUpload}
                  onClick={() => setUploadTargetDoc(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="doc-btn-primary" disabled={submittingUpload || !selectedFile}>
                  {submittingUpload ? 'Uploading...' : 'Submit Document'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Document Modal */}
      {showAddAdditionalModal && (
        <div className="doc-modal-backdrop" onClick={() => !submittingAdditional && setShowAddAdditionalModal(false)}>
          <div className="doc-modal-card" onClick={e => e.stopPropagation()}>
            <div className="doc-modal-header">
              <div>
                <h3>Add Document</h3>
                <p>Select a document from the list, or choose Other to enter a name</p>
              </div>
              <button type="button" className="doc-modal-close" onClick={() => !submittingAdditional && setShowAddAdditionalModal(false)}>✕</button>
            </div>
            <form onSubmit={handleAdditionalSubmit}>
              <div className="doc-modal-body">
                <div className="doc-form-field">
                  <label htmlFor="my-doc-name">Document Name *</label>
                  <select
                    id="my-doc-name"
                    className="doc-form-input"
                    value={additionalChoice}
                    onChange={e => setAdditionalChoice(e.target.value)}
                    required
                  >
                    <option value="">Select document</option>
                    {allDocs.filter(d => d.isRequired || d.isOptional).map(d => {
                      const notes = [
                        d.isOptional && 'Optional',
                        d.status === 'Verified' && 'Verified',
                        d.status === 'Rejected' && 'Rejected, upload again',
                        d.status === 'Pending Verification' && 'Uploaded, will be replaced'
                      ].filter(Boolean);
                      return (
                        <option key={d.id} value={d.id} disabled={d.status === 'Verified'}>
                          {d.documentName}{notes.length > 0 ? ` (${notes.join(' - ')})` : ''}
                        </option>
                      );
                    })}
                    <option value={OTHER_DOCUMENT}>Other</option>
                  </select>
                  {additionalChoice === OTHER_DOCUMENT && (
                    <input
                      type="text"
                      className="doc-form-input"
                      aria-label="Other document name"
                      placeholder="e.g. Driving License, Certification"
                      maxLength={100}
                      value={additionalName}
                      onChange={e => setAdditionalName(e.target.value)}
                      required
                    />
                  )}
                </div>
                <div className="doc-form-field">
                  <label>Document File * (PDF, JPG, PNG, WEBP, DOC, DOCX · Max 10 MB)</label>
                  <div className="doc-dropzone">
                    <input
                      type="file"
                      accept={ALLOWED_EXTENSIONS.join(',')}
                      onChange={e => setAdditionalFile(e.target.files?.[0] || null)}
                    />
                    {additionalFile && (
                      <span style={{ fontSize: '12px', color: '#2563eb', fontWeight: 600 }}>
                        Selected: {additionalFile.name} ({formatFileSize(additionalFile.size)})
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="doc-modal-footer">
                <button
                  type="button"
                  className="doc-btn-secondary"
                  disabled={submittingAdditional}
                  onClick={() => setShowAddAdditionalModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="doc-btn-primary" disabled={submittingAdditional || !additionalFile || !additionalChoice || (additionalChoice === OTHER_DOCUMENT && !additionalName.trim())}>
                  {submittingAdditional ? 'Uploading...' : 'Upload Document'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Document Preview Modal */}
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
