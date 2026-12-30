import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { api } from '../../../api/client';
import './Leaves.css';
import ApplyLeaveModal from './ApplyLeaveModal';
import LeaveExpiryWarning from './LeaveExpiryWarning';
import { isAdminUser } from '../Employees/employeeShared';
import CompOffRequests, { CompOffRequestForm } from './CompOffRequests';
import LeaveAssignment from '../Administration/LeaveAssignment';
import LeaveHistoryTable from '../Administration/LeaveHistoryTable';
import { useAlert } from '../../../context/AlertContext';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import { exportToXlsx } from '../../../utils/exportExcel';

export const formatLeaveNum = (val) => (Number(val) || 0).toFixed(2).padStart(5, '0');
export const formatJoinDate = (isoStr) => {
  if (!isoStr || !/^\d{4}-\d{2}-\d{2}/.test(isoStr)) return '--';
  const [y, m, d] = isoStr.slice(0, 10).split('-');
  return `${d}-${m}-${y}`;
};

// Casual, medical and comp-off leave credited for the year, including days brought forward, before any are taken
const getTotalLeaves = (balance) =>
  Math.round(((balance?.casualLeave?.total ?? 0) + (balance?.medicalLeave?.total ?? 0) + (balance?.compOff?.total ?? 0)) * 100) / 100;

// onOpenEmployee(userId) opens the Leave tab of that employee's record
export default function Leaves({ user, isActive = true, onOpenEmployee }) {
  const { alert, confirm } = useAlert();
  const userRole = (user?.role || '').toLowerCase();
  const isAdmin = userRole === 'admin';
  const isTeamLead = userRole.includes('team lead') || userRole.includes('lead') || userRole.includes('tl');
  const canViewAllBalances = isAdmin || isTeamLead;

  // Navigation tab: 'my-balance' | 'my-history' (not for admins) | 'directory' | 'approvals' | 'assignment' (admins only)
  const [selectedTab, setActiveTab] = useState(null);
  const activeTab = selectedTab || (isAdmin ? 'directory' : 'my-balance');

  // Data states
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [balances, setBalances] = useState([]);
  const [leaves, setLeaves] = useState([]);
  const [usersList, setUsersList] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [assignmentHistory, setAssignmentHistory] = useState([]);
  const [compOffRequests, setCompOffRequests] = useState([]); // Everyone's for admins, otherwise the user's own

  // Filters & Search
  const [directorySearch, setDirectorySearch] = useState('');
  const [directoryRoleFilter, setDirectoryRoleFilter] = useState('ALL');
  const [approvalsStatusFilter, setApprovalsStatusFilter] = useState('Pending');
  const [approvalsSearch, setApprovalsSearch] = useState('');

  // Modals & Drawers
  const [isApplyModalOpen, setIsApplyModalOpen] = useState(false);
  const [isCompOffFormOpen, setIsCompOffFormOpen] = useState(false);
  const [applyForUserId, setApplyForUserId] = useState(null);
  const [editingBalanceUser, setEditingBalanceUser] = useState(null);
  const [editQuotaForm, setEditQuotaForm] = useState({ joinDate: '', casualBf: 0, medicalBf: 0 });
  const [rejectTargetLeave, setRejectTargetLeave] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [actionLoadingId, setActionLoadingId] = useState(null);

  const ensureUsersLoaded = useCallback(async () => {
    if (usersList.length > 0) return;
    try {
      const usersRes = await api.get('/users').catch(() => []);
      setUsersList(usersRes || []);
    } catch (_) {}
  }, [usersList.length]);

  // ── FETCH INITIAL DATA ──
  const fetchData = useCallback(async () => {
    try {
      const [balancesRes, leavesRes, holidaysRes, historyRes, compOffRes] = await Promise.all([
        api.get(`/leaves/balances?year=${selectedYear}`).catch(() => []),
        api.get('/leaves').catch(() => []),
        api.get('/holidays').catch(() => []),
        isAdmin ? [] : api.get(`/leaves/assignment-history?userId=${user?.id || ''}`).catch(() => []),
        api.get('/leaves/comp-off-requests').catch(() => [])
      ]);
      setBalances(balancesRes || []);
      setLeaves(leavesRes || []);
      setHolidays(holidaysRes || []);
      setAssignmentHistory(historyRes || []);
      setCompOffRequests(compOffRes || []);
    } catch (err) {
      console.error('Failed to fetch leaves data:', err);
    }
  }, [selectedYear, user?.id, isAdmin]);

  useEffect(() => {
    fetchData();
  }, [user, fetchData]);

  useEffect(() => {
    if (isApplyModalOpen) {
      ensureUsersLoaded();
    }
  }, [isApplyModalOpen, ensureUsersLoaded]);

  useAutoRefresh(fetchData, isActive, ['/leaves', '/users', '/holidays']);

  // Current user's balance (strictly match current user; never fall back to someone else's balance)
  const myBalance = useMemo(() => {
    if (!balances || balances.length === 0 || !user) return null;
    const userEmail = (user.email || '').toLowerCase();
    return balances.find(
      b => (user.id && b.userId === user.id) || (userEmail && b.userEmail && b.userEmail.toLowerCase() === userEmail)
    ) || null;
  }, [balances, user]);

  // Current user's leave requests
  const myLeaves = useMemo(() => {
    if (!leaves || leaves.length === 0) return [];
    return leaves.filter(l => l.userId === user?.id || (l.userEmail && l.userEmail.toLowerCase() === (user?.email || '').toLowerCase()));
  }, [leaves, user]);

  // Pending leaves count for approvals badge
  const pendingCount = useMemo(() => {
    return leaves.filter(l => (l.status || '').toLowerCase() === 'pending').length;
  }, [leaves]);

  const pendingCompOffCount = compOffRequests.filter(r => r.status === 'Pending').length;

  // Filtered employees for directory
  const filteredBalances = useMemo(() => {
    return balances.filter(b => {
      const matchesSearch = !directorySearch ||
        (b.userName && b.userName.toLowerCase().includes(directorySearch.toLowerCase())) ||
        (b.userEmail && b.userEmail.toLowerCase().includes(directorySearch.toLowerCase())) ||
        (b.designation && b.designation.toLowerCase().includes(directorySearch.toLowerCase()));

      const matchesRole = directoryRoleFilter === 'ALL' || (b.role && b.role.toLowerCase() === directoryRoleFilter.toLowerCase());

      return matchesSearch && matchesRole;
    });
  }, [balances, directorySearch, directoryRoleFilter]);

  // Filtered leaves for approvals tab
  const filteredApprovals = useMemo(() => {
    return leaves.filter(l => {
      const matchesStatus = approvalsStatusFilter === 'ALL' || (l.status || '').toLowerCase() === approvalsStatusFilter.toLowerCase();
      const matchesSearch = !approvalsSearch ||
        (l.userName && l.userName.toLowerCase().includes(approvalsSearch.toLowerCase())) ||
        (l.leaveType && l.leaveType.toLowerCase().includes(approvalsSearch.toLowerCase())) ||
        (l.reason && l.reason.toLowerCase().includes(approvalsSearch.toLowerCase()));

      return matchesStatus && matchesSearch;
    });
  }, [leaves, approvalsStatusFilter, approvalsSearch]);

  // ── ACTION: APPROVE LEAVE ──
  const handleApproveLeave = async (leave) => {
    setActionLoadingId(leave.id);
    try {
      await api.put(`/leaves/${leave.id}/status`, {
        status: 'Approved',
        actionBy: user?.fullName || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || 'Admin'
      });
      alert(`Leave request for ${leave.userName} approved successfully!`, 'success', 'Approved');
      fetchData();
    } catch (err) {
      alert('Failed to approve leave: ' + (err.message || err), 'error', 'Error');
    } finally {
      setActionLoadingId(null);
    }
  };

  // ── ACTION: REJECT LEAVE (Opens in-app modal) ──
  const handleRejectLeave = (leave) => {
    setRejectReason('');
    setRejectTargetLeave(leave);
  };

  const confirmRejectLeave = async (e) => {
    e.preventDefault();
    if (!rejectTargetLeave) return;
    setActionLoadingId(rejectTargetLeave.id);
    try {
      await api.put(`/leaves/${rejectTargetLeave.id}/status`, {
        status: 'Rejected',
        rejectionReason: rejectReason.trim() || 'Not approved by management',
        actionBy: user?.fullName || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || 'Admin'
      });
      alert(`Leave request for ${rejectTargetLeave.userName} was rejected.`, 'info', 'Rejected');
      setRejectTargetLeave(null);
      setRejectReason('');
      fetchData();
    } catch (err) {
      alert('Failed to reject leave: ' + (err.message || err), 'error', 'Error');
    } finally {
      setActionLoadingId(null);
    }
  };

  // ── ACTION: CANCEL LEAVE (Self - In-app popup modal) ──
  const handleCancelLeave = (leaveId) => {
    confirm(
      'Are you sure you want to cancel this leave application?',
      async () => {
        try {
          await api.delete(`/leaves/${leaveId}`);
          alert('Leave application cancelled successfully.', 'success', 'Cancelled');
          fetchData();
        } catch (err) {
          alert('Failed to cancel leave: ' + (err.message || err), 'error', 'Error');
        }
      },
      'Cancel Leave Application'
    );
  };

  // ── ACTION: SAVE EMPLOYEE JOIN DATE & BF ADJUSTMENT (Admin) ──
  const handleSaveQuota = async (e) => {
    e.preventDefault();
    if (!editingBalanceUser) return;
    try {
      await api.put(`/leaves/balances/${editingBalanceUser.userId}`, {
        year: selectedYear,
        joinDate: editQuotaForm.joinDate || undefined,
        casualLeave: { bf: Number(editQuotaForm.casualBf) || 0, bfManual: true },
        medicalLeave: { bf: Number(editQuotaForm.medicalBf) || 0, bfManual: true }
      });
      alert(`Leave details updated for ${editingBalanceUser.userName}!`, 'success', 'Updated');
      setEditingBalanceUser(null);
      fetchData();
    } catch (err) {
      alert('Failed to update leave details: ' + (err.message || err), 'error', 'Error');
    }
  };

  // ── EXPORT BALANCES TO EXCEL (.xlsx) ──
  const handleExportCSV = () => {
    if (!balances || balances.length === 0) {
      alert('No leave balance data available to export.', 'info');
      return;
    }
    const headers = [
      'Employee Code', 'Employee Name', 'Join Date',
      'CL Entitlement', 'CL BF', 'CL Earn', 'CL Taken', 'CL Total', 'CL Balance',
      'SL Entitlement', 'SL BF', 'SL Earn', 'SL Taken', 'SL Total', 'SL Balance',
      'Comp-Off Taken', 'Comp-Off Total', 'Comp-Off Balance',
      'Loss of Pay Days'
    ];
    const rows = balances.map(b => [
      b.empId || '--',
      b.userName || '',
      formatJoinDate(b.joinDate),
      b.casualLeave?.entitlement ?? 6,
      b.casualLeave?.bf ?? 0,
      b.casualLeave?.earn ?? 0,
      b.casualLeave?.taken ?? 0,
      b.casualLeave?.total ?? 0,
      b.casualLeave?.balance ?? 0,
      b.medicalLeave?.entitlement ?? 6,
      b.medicalLeave?.bf ?? 0,
      b.medicalLeave?.earn ?? 0,
      b.medicalLeave?.taken ?? 0,
      b.medicalLeave?.total ?? 0,
      b.medicalLeave?.balance ?? 0,
      b.compOff?.used ?? 0,
      b.compOff?.total ?? 0,
      b.compOff?.balance ?? 0,
      b.lossOfPay?.totalDays ?? 0
    ]);

    exportToXlsx(`Spagylo_Employee_Leave_Balances_${selectedYear}.xlsx`, `${selectedYear} Leave Balances`, headers, rows);
  };

  const isSubPageOpen = !!(isApplyModalOpen || isCompOffFormOpen || editingBalanceUser || rejectTargetLeave);

  return (
    <div className="lv-container">
      {/* ── INLINE FORM PAGES (Apply Leave, Edit Balance, Settings, Reject) ── */}
      {isApplyModalOpen ? (
        <ApplyLeaveModal
          isOpen={isApplyModalOpen}
          onClose={() => setIsApplyModalOpen(false)}
          currentUser={user}
          usersList={usersList}
          balances={balances}
          leaves={leaves}
          holidays={holidays}
          initialUserId={applyForUserId}
          onLeaveApplied={fetchData}
        />
      ) : isCompOffFormOpen ? (
        <CompOffRequestForm onClose={() => setIsCompOffFormOpen(false)} />
      ) : editingBalanceUser ? (
        <div className="lv-page-form-wrap">
          <div className="lv-page-form-card" style={{ maxWidth: '520px' }}>
            <div className="lv-modal-header">
              <h3>Edit Leave Balance ({selectedYear})</h3>
              <button type="button" className="lv-page-back-btn" onClick={() => setEditingBalanceUser(null)}>
                ← Back
              </button>
            </div>
            <form onSubmit={handleSaveQuota} className="lv-modal-form">
              <p style={{ margin: 0, fontSize: '0.85rem', color: '#475569' }}>
                Adjust Join Date and Bring Forward (BF) balance for <strong>{editingBalanceUser.userName}</strong>:
              </p>

              <div className="lv-form-group">
                <label>Join Date</label>
                <input
                  type="date"
                  className="lv-input"
                  value={editQuotaForm.joinDate}
                  onChange={e => setEditQuotaForm({ ...editQuotaForm, joinDate: e.target.value })}
                  required
                />
                <small style={{ color: '#64748b' }}>Accrual dates are set separately in the Leave Assignment tab.</small>
              </div>

              <div className="lv-form-group">
                <label>Casual Leave BF (Brought Forward)</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="60"
                  className="lv-input"
                  value={editQuotaForm.casualBf}
                  onChange={e => setEditQuotaForm({ ...editQuotaForm, casualBf: e.target.value })}
                  required
                />
              </div>

              <div className="lv-form-group">
                <label>Sick Leave BF (Brought Forward)</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="60"
                  className="lv-input"
                  value={editQuotaForm.medicalBf}
                  onChange={e => setEditQuotaForm({ ...editQuotaForm, medicalBf: e.target.value })}
                  required
                />
              </div>

              <div className="lv-modal-footer">
                <button type="button" className="lv-btn lv-btn-secondary" onClick={() => setEditingBalanceUser(null)}>
                  Cancel
                </button>
                <button type="submit" className="lv-btn lv-btn-primary">
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : rejectTargetLeave ? (
        <div className="lv-page-form-wrap">
          <div className="lv-page-form-card" style={{ maxWidth: '520px' }}>
            <div className="lv-modal-header">
              <h3>Reject Leave Request</h3>
              <button
                type="button"
                className="lv-page-back-btn"
                disabled={!!actionLoadingId}
                onClick={() => setRejectTargetLeave(null)}
              >
                ← Back
              </button>
            </div>
            <form onSubmit={confirmRejectLeave} className="lv-modal-form">
              <p style={{ margin: 0, fontSize: '0.88rem', color: '#475569', lineHeight: 1.5 }}>
                Provide a rejection reason for <strong>{rejectTargetLeave.userName}</strong> ({rejectTargetLeave.leaveType} • {rejectTargetLeave.totalDays} day{rejectTargetLeave.totalDays === 1 ? '' : 's'}):
              </p>

              <div className="lv-form-group">
                <label>Rejection Reason</label>
                <textarea
                  rows="3"
                  className="lv-input"
                  placeholder="Optional reason (e.g., Project deadline overlap)..."
                  value={rejectReason}
                  onChange={e => setRejectReason(e.target.value)}
                  autoFocus
                />
              </div>

              <div className="lv-modal-footer">
                <button
                  type="button"
                  className="lv-btn lv-btn-secondary"
                  disabled={!!actionLoadingId}
                  onClick={() => setRejectTargetLeave(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="lv-btn lv-btn-danger"
                  disabled={!!actionLoadingId}
                >
                  {actionLoadingId ? 'Rejecting...' : 'Reject Leave'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {!isSubPageOpen && (
      <>
      {/* ── SUB NAVIGATION TABS + PRIMARY CTA ── */}
      <div className="lv-topbar-row">
        <div className="lv-nav-tabs" style={{ marginBottom: 0, flex: 1 }}>
          {!isAdmin && (
            <>
              <button
                className={`lv-tab-btn ${activeTab === 'my-balance' ? 'active' : ''}`}
                onClick={() => setActiveTab('my-balance')}
              >
                <span>Leave Balance</span>
              </button>

              <button
                className={`lv-tab-btn ${activeTab === 'my-history' ? 'active' : ''}`}
                onClick={() => setActiveTab('my-history')}
              >
                <span>Leave History</span>
                {myLeaves.length > 0 && <span className="lv-tab-badge lv-tab-badge-neutral">{myLeaves.length}</span>}
              </button>
            </>
          )}

          {canViewAllBalances && (
            <button
              className={`lv-tab-btn ${activeTab === 'directory' ? 'active' : ''}`}
              onClick={() => setActiveTab('directory')}
            >
              <span>Team Balances</span>
              <span className="lv-tab-badge">{balances.length}</span>
            </button>
          )}

          {isAdmin && (
            <button
              className={`lv-tab-btn ${activeTab === 'approvals' ? 'active' : ''}`}
              onClick={() => setActiveTab('approvals')}
            >
              <span>Approvals</span>
              {pendingCount + pendingCompOffCount > 0 && <span className="lv-tab-badge">{pendingCount + pendingCompOffCount}</span>}
            </button>
          )}

          {isAdmin && (
            <button
              className={`lv-tab-btn ${activeTab === 'assignment' ? 'active' : ''}`}
              onClick={() => setActiveTab('assignment')}
            >
              <span>Leave Assignment</span>
            </button>
          )}
        </div>

        <div className="lv-header-actions">
          <button className="lv-btn lv-btn-secondary" onClick={() => setIsCompOffFormOpen(true)}>Request Comp-Off</button>
          <button
            className="lv-btn lv-btn-primary"
            onClick={() => {
              setApplyForUserId(user?.id);
              setIsApplyModalOpen(true);
            }}
          >
            <span>+</span> Apply Leave
          </button>
        </div>
      </div>

      {/* ══════════════════════════════════════════════════════════════════════ */}
      {/* TAB 1: LEAVE BALANCE                                                   */}
      {/* ══════════════════════════════════════════════════════════════════════ */}
      <LeaveExpiryWarning warnings={myBalance?.expiryWarnings} />

      {activeTab === 'my-balance' && (
          <div className="lv-stats-grid">
            {[
              { name: 'Total Leaves', days: getTotalLeaves(myBalance), note: 'days this year' },
              { name: 'Casual Leave Balance', days: myBalance?.casualLeave?.balance, note: 'days remaining' },
              { name: 'Medical Leave Balance', days: myBalance?.medicalLeave?.balance, note: 'days remaining' },
              { name: 'Comp-Off Leave Balance', days: myBalance?.compOff?.balance, note: 'days remaining', expiry: myBalance?.compOff?.nextExpiry }
            ].map(({ name, days, note, expiry }) => (
              <div key={name} className="lv-stat-card">
                <div className="lv-stat-header">
                  <span className="lv-stat-title">{name}</span>
                </div>
                <div className="lv-stat-numbers">
                  <span className="lv-stat-balance">{days ?? 0}</span>
                  <span className="lv-stat-subtext">{note}</span>
                </div>
                {expiry && <div className="lv-stat-subtext">{expiry.days} {expiry.days === 1 ? 'day' : 'days'} to use by {formatJoinDate(expiry.date)}</div>}
              </div>
            ))}
          </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════ */}
      {/* TAB 2: LEAVE HISTORY                                                   */}
      {/* ══════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'my-history' && (
          <div className="lv-section-card">
            <div className="lv-section-header">
              <h3>My Leave History ({myLeaves.length})</h3>
            </div>
            {myLeaves.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '2.5rem 1rem', color: '#64748b' }}>
                <h4 style={{ margin: '0 0 0.25rem 0', color: '#334155' }}>No leave applications yet</h4>
                <p style={{ margin: 0, fontSize: '0.85rem' }}>Use "+ Apply Leave" above to submit a request.</p>
              </div>
            ) : (
              <div className="lv-table-wrapper">
                <table className="lv-table">
                  <thead>
                    <tr>
                      <th>Leave Type</th>
                      <th>Dates</th>
                      <th>Days</th>
                      <th>Reason</th>
                      <th>Applied</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {myLeaves.map(l => (
                      <tr key={l.id}>
                        <td>
                          <span style={{ fontWeight: 600, color: '#0f172a' }}>
                            {l.leaveType}
                          </span>
                        </td>
                        <td>
                          <div style={{ fontWeight: 500 }}>
                            {l.startDate} {l.endDate && l.endDate !== l.startDate ? `to ${l.endDate}` : ''}
                          </div>
                          <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{l.dayType || 'Full Day'}</div>
                        </td>
                        <td>
                          <strong>{l.totalDays}</strong> {l.totalDays === 1 ? 'day' : 'days'}
                        </td>
                        <td style={{ maxWidth: '280px', color: '#475569' }}>
                          <div>{l.reason}</div>
                          {l.rejectionReason && (
                            <div style={{ fontSize: '0.75rem', color: '#dc2626', marginTop: '0.2rem' }}>
                              Reason: {l.rejectionReason}
                            </div>
                          )}
                        </td>
                        <td style={{ fontSize: '0.8rem', color: '#64748b' }}>
                          {l.appliedOn ? new Date(l.appliedOn).toLocaleDateString() : '—'}
                        </td>
                        <td>
                          <span className={`lv-status-badge lv-status-${(l.status || 'pending').toLowerCase()}`}>
                            {l.status}
                          </span>
                        </td>
                        <td>
                          {l.status === 'Pending' ? (
                            <button
                              className="lv-btn lv-btn-danger lv-btn-sm"
                              onClick={() => handleCancelLeave(l.id)}
                            >
                              Cancel
                            </button>
                          ) : (
                            <span style={{ color: '#94a3b8' }}>—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
      )}

      {activeTab === 'my-history' && <CompOffRequests requests={compOffRequests} />}

      {activeTab === 'my-history' && (
        <div className="lv-section-card">
          <div className="lv-section-header">
            <h3>My Leave Assignment History ({assignmentHistory.length})</h3>
          </div>
          <LeaveHistoryTable entries={assignmentHistory} />
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════ */}
      {/* TAB 2: EMPLOYEE BALANCES DIRECTORY                                    */}
      {/* ══════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'directory' && (
        <div className="lv-section-card">
          <div className="lv-section-header">
            <h3>Team Balances ({filteredBalances.length})</h3>

            <div className="lv-filters-bar">
              <div className="lv-search-box">
                <span className="lv-search-icon">🔍</span>
                <input
                  type="text"
                  placeholder="Search employee..."
                  value={directorySearch}
                  onChange={e => setDirectorySearch(e.target.value)}
                />
              </div>

              <select
                className="lv-select"
                value={directoryRoleFilter}
                onChange={e => setDirectoryRoleFilter(e.target.value)}
              >
                <option value="ALL">All Roles</option>
                <option value="Admin">Admin</option>
                <option value="Employee">Employee</option>
              </select>

              <select
                className="lv-select"
                value={selectedYear}
                onChange={e => setSelectedYear(parseInt(e.target.value, 10))}
                title="Leave Calendar Year"
              >
                {[2025, 2026, 2027, 2028].map(yr => (
                  <option key={yr} value={yr}>{yr}</option>
                ))}
              </select>

              <button className="lv-btn lv-btn-secondary lv-export-btn" onClick={handleExportCSV}>
                Export Excel
              </button>
            </div>
          </div>

          <div className="lv-table-wrapper">
            <table className="lv-table lv-balance-table">
              <thead>
                <tr>
                  <th>Employee Code</th>
                  <th>Employee Name</th>
                  <th>Total Leaves</th>
                  <th>Casual Leave Balance</th>
                  <th>Medical Leave Balance</th>
                  <th>Comp-Off Leave Balance</th>
                  {isAdmin && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {filteredBalances.length === 0 ? (
                  <tr>
                    <td colSpan={isAdmin ? 7 : 6} style={{ textAlign: 'center', padding: '2rem', color: '#64748b' }}>
                      No matching employee records found.
                    </td>
                  </tr>
                ) : (
                  filteredBalances.map(emp => (
                    <tr key={emp.userId || emp.userEmail}>
                      <td className="lv-code-cell">{emp.empId || '--'}</td>
                      <td>
                        <div className="lv-user-name" style={{ whiteSpace: 'nowrap' }}>
                          {isAdminUser(user) || emp.userId === user?.id // Others may not open a colleague's leave record
                            ? <button type="button" className="lv-name-link" onClick={() => onOpenEmployee(emp.userId)}>{emp.userName}</button>
                            : emp.userName}
                          {emp.role === 'Admin' && (
                            <span style={{ fontSize: '0.68rem', background: '#fee2e2', color: '#ef4444', padding: '0.1rem 0.35rem', borderRadius: '4px', marginLeft: '0.4rem', fontWeight: 700 }}>
                              ADMIN
                            </span>
                          )}
                        </div>
                      </td>
                      <td>{formatLeaveNum(getTotalLeaves(emp))}</td>
                      <td>{formatLeaveNum(emp.casualLeave?.balance)}</td>
                      <td>{formatLeaveNum(emp.medicalLeave?.balance)}</td>
                      <td>{formatLeaveNum(emp.compOff?.balance)}</td>

                      {/* Admin Action: Apply on behalf or Edit BF / Join Date */}
                      {isAdmin && (
                        <td>
                          <div style={{ display: 'flex', gap: '0.35rem' }}>
                            <button
                              className="lv-btn lv-btn-secondary lv-btn-sm"
                              title="Apply leave on behalf of employee"
                              onClick={() => {
                                setApplyForUserId(emp.userId);
                                setIsApplyModalOpen(true);
                              }}
                            >
                              Apply
                            </button>
                            <button
                              className="lv-btn lv-btn-secondary lv-btn-sm"
                              title="Edit Join Date & Bring Forward (BF)"
                              onClick={() => {
                                setEditingBalanceUser(emp);
                                setEditQuotaForm({
                                  joinDate: emp.joinDate || '',
                                  casualBf: emp.casualLeave?.bf ?? 0,
                                  medicalBf: emp.medicalLeave?.bf ?? 0
                                });
                              }}
                            >
                              Edit
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════ */}
      {/* TAB 3: LEAVE REQUESTS & APPROVALS */}
      {/* ══════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'approvals' && (
        <div className="lv-section-card">
          <div className="lv-section-header">
            <h3>Leave Requests ({filteredApprovals.length})</h3>

            <div className="lv-filters-bar">
              <div className="lv-search-box">
                <span className="lv-search-icon">🔍</span>
                <input
                  type="text"
                  placeholder="Search employee or reason..."
                  value={approvalsSearch}
                  onChange={e => setApprovalsSearch(e.target.value)}
                />
              </div>

              <select
                className="lv-select"
                value={approvalsStatusFilter}
                onChange={e => setApprovalsStatusFilter(e.target.value)}
              >
                <option value="ALL">All Statuses</option>
                <option value="Pending">Pending ({pendingCount})</option>
                <option value="Approved">Approved</option>
                <option value="Rejected">Rejected</option>
              </select>
            </div>
          </div>

          <div className="lv-table-wrapper">
            <table className="lv-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Leave Type</th>
                  <th>Dates</th>
                  <th>Days</th>
                  <th>Reason</th>
                  <th>Applied</th>
                  <th>Status</th>
                  {approvalsStatusFilter !== 'Approved' && approvalsStatusFilter !== 'Rejected' && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {filteredApprovals.length === 0 ? (
                  <tr>
                    <td
                      colSpan={approvalsStatusFilter !== 'Approved' && approvalsStatusFilter !== 'Rejected' ? 8 : 7}
                      style={{ textAlign: 'center', padding: '2.5rem 1rem', color: '#64748b' }}
                    >
                      No leave requests found for the selected filter.
                    </td>
                  </tr>
                ) : (
                  filteredApprovals.map(req => (
                    <tr key={req.id}>
                      {/* Employee */}
                      <td>
                        <div className="lv-user-cell">
                          <div className="lv-user-avatar">
                            {(req.userName || 'E')[0]}
                          </div>
                          <div>
                            <div className="lv-user-name">{req.userName}</div>
                            <div className="lv-user-sub">{req.userEmail}</div>
                          </div>
                        </div>
                      </td>

                      {/* Leave Type */}
                      <td>
                        <span style={{ fontWeight: 600, color: '#0f172a' }}>
                          {req.leaveType}
                        </span>
                      </td>

                      {/* Dates */}
                      <td>
                        <div style={{ fontWeight: 600 }}>
                          {req.startDate} {req.endDate && req.endDate !== req.startDate ? `to ${req.endDate}` : ''}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{req.dayType || 'Full Day'}</div>
                      </td>

                      {/* Days */}
                      <td>
                        <strong>{req.totalDays}</strong> {req.totalDays === 1 ? 'day' : 'days'}
                      </td>

                      {/* Reason */}
                      <td style={{ maxWidth: '280px', color: '#475569' }}>
                        <div>{req.reason}</div>
                        {req.rejectionReason && (
                          <div style={{ fontSize: '0.75rem', color: '#dc2626', marginTop: '0.2rem' }}>
                            <strong>Rejection Note:</strong> {req.rejectionReason}
                          </div>
                        )}
                      </td>

                      {/* Applied */}
                      <td style={{ fontSize: '0.8rem', color: '#64748b', whiteSpace: 'nowrap' }}>
                        {req.appliedOn ? new Date(req.appliedOn).toLocaleDateString() : '—'}
                      </td>

                      {/* Status */}
                      <td>
                        <span className={`lv-status-badge lv-status-${(req.status || 'pending').toLowerCase()}`}>
                          {req.status}
                        </span>
                        {req.actionBy && (
                          <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '0.25rem' }}>
                            by {req.actionBy}
                          </div>
                        )}
                      </td>

                      {/* Actions (only shown on Pending / All views) */}
                      {approvalsStatusFilter !== 'Approved' && approvalsStatusFilter !== 'Rejected' && (
                        <td>
                          {req.status === 'Pending' ? (
                            <div style={{ display: 'flex', gap: '0.4rem' }}>
                              <button
                                className="lv-btn lv-btn-success lv-btn-sm"
                                disabled={actionLoadingId === req.id}
                                onClick={() => handleApproveLeave(req)}
                                title="Approve Leave"
                              >
                                Approve
                              </button>
                              <button
                                className="lv-btn lv-btn-danger lv-btn-sm"
                                disabled={actionLoadingId === req.id}
                                onClick={() => handleRejectLeave(req)}
                                title="Reject Leave"
                              >
                                Reject
                              </button>
                            </div>
                          ) : (
                            <span style={{ color: '#94a3b8' }}>—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {isAdmin && activeTab === 'approvals' && <CompOffRequests requests={compOffRequests} canReview />}

      {/* TAB 4: LEAVE ASSIGNMENT */}
      {isAdmin && activeTab === 'assignment' && <LeaveAssignment user={user} isActive={isActive} />}
      </>
      )}
    </div>
  );
}
