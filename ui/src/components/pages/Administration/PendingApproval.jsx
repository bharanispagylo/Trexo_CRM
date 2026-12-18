import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import { buildProjectColorMap } from '../../../utils/projectColors';
import './PendingApproval.css';

const STATUS_TABS = ['Pending', 'Approved', 'Rejected', 'All'];

const getInitials = (name) => {
  if (!name) return '?';
  const parts = name.trim().split(' ').filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return parts[0].substring(0, 2).toUpperCase();
};

const getEmployeeDisplayName = (userRef) => {
  if (!userRef) return 'Unknown Employee';
  return (
    userRef.fullName ||
    `${userRef.firstName || ''} ${userRef.lastName || ''}`.trim() ||
    userRef.email ||
    'Unknown Employee'
  );
};

export default function PendingApproval({ isActive = true }) {
  const [requests, setRequests] = useState([]);
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeStatusTab, setActiveStatusTab] = useState('Pending');
  const [searchQuery, setSearchQuery] = useState('');
  const [processingId, setProcessingId] = useState(null);
  const { confirm, toast } = useAlert();

  const fetchRequests = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [reqData, projData] = await Promise.all([
        api.get('/project-access-requests'),
        api.get('/projects').catch(() => [])
      ]);
      setRequests(Array.isArray(reqData) ? reqData : []);
      if (Array.isArray(projData)) {
        setProjects(projData);
      }
    } catch (err) {
      console.error('Failed to fetch pending approvals:', err);
      if (!silent) toast('Failed to load access requests', 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    fetchRequests(false);
  }, [fetchRequests]);

  useAutoRefresh(
    () => fetchRequests(true),
    isActive,
    ['/project-access-requests', '/projects']
  );

  const projectColorMap = useMemo(() => buildProjectColorMap(projects), [projects]);

  const countsByStatus = useMemo(() => {
    const counts = { Pending: 0, Approved: 0, Rejected: 0, All: requests.length };
    requests.forEach((r) => {
      if (r.status === 'Pending') counts.Pending += 1;
      else if (r.status === 'Approved') counts.Approved += 1;
      else if (r.status === 'Rejected') counts.Rejected += 1;
    });
    return counts;
  }, [requests]);

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return requests.filter((req) => {
      if (activeStatusTab !== 'All' && req.status !== activeStatusTab) return false;
      if (!q) return true;
      const empName = getEmployeeDisplayName(req.userRef).toLowerCase();
      const empEmail = (req.userRef?.email || '').toLowerCase();
      const empId = (req.userRef?.empId || '').toLowerCase();
      const projName = (req.projectRef?.name || '').toLowerCase();
      return empName.includes(q) || empEmail.includes(q) || empId.includes(q) || projName.includes(q);
    });
  }, [requests, activeStatusTab, searchQuery]);

  const handleApprove = async (reqItem) => {
    if (!reqItem || processingId) return;
    setProcessingId(reqItem.id);
    try {
      const updated = await api.put(`/project-access-requests/${reqItem.id}/approve`, {});
      setRequests((prev) => prev.map((r) => (r.id === reqItem.id ? updated : r)));
      const empName = getEmployeeDisplayName(reqItem.userRef);
      const projName = reqItem.projectRef?.name || 'project';
      toast(`Approved access for ${empName} to ${projName}`, 'success');
    } catch (err) {
      console.error('Approve request error:', err);
      toast(err?.message || 'Failed to approve request', 'error');
    } finally {
      setProcessingId(null);
    }
  };

  const handleReject = async (reqItem) => {
    if (!reqItem || processingId) return;
    const empName = getEmployeeDisplayName(reqItem.userRef);
    const projName = reqItem.projectRef?.name || 'this project';
    const ok = await confirm(`Reject access request from ${empName} for "${projName}"?`);
    if (!ok) return;

    setProcessingId(reqItem.id);
    try {
      const updated = await api.put(`/project-access-requests/${reqItem.id}/reject`, {});
      setRequests((prev) => prev.map((r) => (r.id === reqItem.id ? updated : r)));
      toast(`Rejected request from ${empName}`, 'info');
    } catch (err) {
      console.error('Reject request error:', err);
      toast(err?.message || 'Failed to reject request', 'error');
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <div className="pending-approval-page page-container">
      <div className="pending-approval-tabs" role="tablist" aria-label="Approval request statuses">
        {STATUS_TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={activeStatusTab === tab}
            className={`pending-tab-btn ${activeStatusTab === tab ? 'active' : ''}`}
            onClick={() => setActiveStatusTab(tab)}
          >
            <span>{tab}</span>
            <span className={`pending-tab-count ${tab === 'Pending' && countsByStatus.Pending > 0 ? 'has-alert' : ''}`}>
              {countsByStatus[tab]}
            </span>
          </button>
        ))}
      </div>

      <div className="saas-table-container pending-table-card">
        <div className="pending-table-toolbar">
          <span className="pending-table-title">
            {activeStatusTab === 'All' ? 'All Project Access Requests' : `${activeStatusTab} Requests`}: {filteredRequests.length}
          </span>
          <div className="pending-toolbar-controls">
            <div className="pending-search-wrap">
              <svg className="pending-search-icon" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                type="text"
                className="pending-search-input"
                placeholder="Search employee or project..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <button
              type="button"
              className="pending-refresh-btn"
              title="Refresh requests"
              onClick={() => fetchRequests(false)}
            >
              <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2">
                <polyline points="23 4 23 10 17 10" />
                <polyline points="1 20 1 14 7 14" />
                <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
              </svg>
            </button>
          </div>
        </div>

        <div className="pending-table-scroll">
          <table className="saas-table pending-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Employee</th>
                <th>Requested Project</th>
                <th>Requested On</th>
                <th>Status</th>
                <th style={{ textAlign: 'center' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="6" className="pending-empty-cell">Loading access requests...</td>
                </tr>
              ) : filteredRequests.length === 0 ? (
                <tr>
                  <td colSpan="6" className="pending-empty-cell">
                    {activeStatusTab === 'Pending'
                      ? 'No pending project access requests.'
                      : 'No matching project access requests.'}
                  </td>
                </tr>
              ) : (
                filteredRequests.map((reqItem, idx) => {
                  const empName = getEmployeeDisplayName(reqItem.userRef);
                  const projName = reqItem.projectRef?.name || 'Unknown Project';
                  const dotColor = projectColorMap.get(reqItem.projectId)?.activeBg || '#94a3b8';
                  const createdStr = reqItem.createdAt
                    ? new Date(reqItem.createdAt).toLocaleString('en-GB', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit'
                      })
                    : '-';
                  const isPending = reqItem.status === 'Pending';
                  const isBusy = processingId === reqItem.id;

                  return (
                    <tr key={reqItem.id}>
                      <td className="pending-index-cell">{idx + 1}</td>
                      <td>
                        <div className="pending-emp-cell">
                          <div className="pending-emp-avatar">{getInitials(empName)}</div>
                          <div className="pending-emp-meta">
                            <span className="pending-emp-name">{empName}</span>
                            <span className="pending-emp-sub">
                              {reqItem.userRef?.empId ? `${reqItem.userRef.empId} • ` : ''}
                              {reqItem.userRef?.email || reqItem.userRef?.role || ''}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="pending-project-cell">
                          <span className="pending-project-dot" style={{ backgroundColor: dotColor }} />
                          <span className="pending-project-name">{projName}</span>
                        </span>
                      </td>
                      <td className="pending-date-cell">{createdStr}</td>
                      <td>
                        <span className={`pending-status-pill status-${(reqItem.status || 'Pending').toLowerCase()}`}>
                          {reqItem.status}
                        </span>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        {isPending ? (
                          <div className="pending-action-group">
                            <button
                              type="button"
                              className="pending-btn-accept"
                              disabled={isBusy}
                              onClick={() => handleApprove(reqItem)}
                            >
                              {isBusy ? '...' : 'Accept'}
                            </button>
                            <button
                              type="button"
                              className="pending-btn-reject"
                              disabled={isBusy}
                              onClick={() => handleReject(reqItem)}
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          <span className="pending-processed-text">
                            {reqItem.status === 'Approved' ? 'Access Granted' : 'Declined'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
