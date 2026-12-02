import React, { useState, useEffect, useMemo } from 'react';
import { api } from '../../../api/client';
import './Leaves.css';
import ApplyLeaveModal from './ApplyLeaveModal';
import { useAlert } from '../../../context/AlertContext';
import { exportToXlsx } from '../../../utils/exportExcel';

export default function Leaves({ user }) {
  const { alert, confirm } = useAlert();
  const userRole = (user?.role || '').toLowerCase();
  const isAdmin = userRole === 'admin';
  const isTeamLead = userRole.includes('team lead') || userRole.includes('lead') || userRole.includes('tl');
  const canViewAllBalances = isAdmin || isTeamLead;

  // Navigation tab: 'my-leaves' | 'directory' | 'approvals' | 'policy'
  const [activeTab, setActiveTab] = useState('my-leaves');

  // Data states
  const [balances, setBalances] = useState([]);
  const [leaves, setLeaves] = useState([]);
  const [usersList, setUsersList] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filters & Search
  const [directorySearch, setDirectorySearch] = useState('');
  const [directoryRoleFilter, setDirectoryRoleFilter] = useState('ALL');
  const [approvalsStatusFilter, setApprovalsStatusFilter] = useState('Pending');
  const [approvalsSearch, setApprovalsSearch] = useState('');

  // Modals & Drawers
  const [isApplyModalOpen, setIsApplyModalOpen] = useState(false);
  const [applyForUserId, setApplyForUserId] = useState(null);
  const [editingBalanceUser, setEditingBalanceUser] = useState(null);
  const [editQuotaForm, setEditQuotaForm] = useState({ clTotal: 12, mlTotal: 12, coTotal: 2 });
  const [rejectTargetLeave, setRejectTargetLeave] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [actionLoadingId, setActionLoadingId] = useState(null);

  // ── FETCH INITIAL DATA ──
  const fetchData = async () => {
    setLoading(true);
    try {
      const [balancesRes, leavesRes, usersRes] = await Promise.all([
        api.get('/leaves/balances').catch(() => []),
        api.get('/leaves').catch(() => []),
        api.get('/users').catch(() => [])
      ]);
      setBalances(balancesRes || []);
      setLeaves(leavesRes || []);
      setUsersList(usersRes || []);
    } catch (err) {
      console.error('Failed to fetch leaves data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [user]);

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

  // ── ACTION: SAVE QUOTA ADJUSTMENT (Admin) ──
  const handleSaveQuota = async (e) => {
    e.preventDefault();
    if (!editingBalanceUser) return;
    try {
      await api.put(`/leaves/balances/${editingBalanceUser.userId}`, {
        casualLeave: { ...editingBalanceUser.casualLeave, total: parseInt(editQuotaForm.clTotal, 10) },
        medicalLeave: { ...editingBalanceUser.medicalLeave, total: parseInt(editQuotaForm.mlTotal, 10) },
        compOff: { ...(editingBalanceUser.compOff || { used: 0, balance: 2 }), total: parseInt(editQuotaForm.coTotal, 10) }
      });
      alert(`Leave quota updated for ${editingBalanceUser.userName}!`, 'success', 'Quota Saved');
      setEditingBalanceUser(null);
      fetchData();
    } catch (err) {
      alert('Failed to update quota: ' + (err.message || err), 'error', 'Error');
    }
  };

  // ── EXPORT BALANCES TO EXCEL (.xlsx) ──
  const handleExportCSV = () => {
    if (!balances || balances.length === 0) {
      alert('No leave balance data available to export.', 'info');
      return;
    }
    const year = new Date().getFullYear();
    const headers = [
      'Employee Name', 'Email', 'Role', 'Designation',
      'Casual Used', 'Casual Left', 'Casual Total',
      'Medical Used', 'Medical Left', 'Medical Total',
      'Comp Off Used', 'Comp Off Left', 'Comp Off Total',
      'Loss of Pay Days', 'Total Available Balance'
    ];
    const rows = balances.map(b => [
      b.userName || '',
      b.userEmail || '',
      b.role || '',
      b.designation || '',
      b.casualLeave?.used ?? 0,
      b.casualLeave?.balance ?? 12,
      b.casualLeave?.total ?? 12,
      b.medicalLeave?.used ?? 0,
      b.medicalLeave?.balance ?? 12,
      b.medicalLeave?.total ?? 12,
      b.compOff?.used ?? 0,
      b.compOff?.balance ?? 2,
      b.compOff?.total ?? 2,
      b.lossOfPay?.totalDays ?? 0,
      (b.casualLeave?.balance ?? 0) + (b.medicalLeave?.balance ?? 0) + (b.compOff?.balance ?? 2)
    ]);

    exportToXlsx(`Spagylo_Employee_Leave_Balances_${year}.xlsx`, `${year} Leave Balances`, headers, rows);
  };

  return (
    <div className="lv-container">
      {/* ── TOP HEADER ── */}
      <div className="lv-header">
        <div className="lv-header-left">
          <div className="lv-header-icon">🌴</div>
          <div>
            <h2>Leave Management & Balances</h2>
            <p>Track employee leave quotas, balances, working-day deductions, and approval workflows {loading ? '• Loading...' : ''}</p>
          </div>
        </div>

        <div className="lv-header-actions">
          <button className="lv-btn lv-btn-secondary" onClick={handleExportCSV}>
            <span>📥</span> Export Excel
          </button>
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

      {/* ── SUB NAVIGATION TABS ── */}
      <div className="lv-nav-tabs">
        <button
          className={`lv-tab-btn ${activeTab === 'my-leaves' ? 'active' : ''}`}
          onClick={() => setActiveTab('my-leaves')}
        >
          <span>👤 My Leaves & Balance</span>
        </button>

        {canViewAllBalances && (
          <button
            className={`lv-tab-btn ${activeTab === 'directory' ? 'active' : ''}`}
            onClick={() => setActiveTab('directory')}
          >
            <span>👥 Employee Balances Directory</span>
            <span className="lv-tab-badge">{balances.length}</span>
          </button>
        )}

        {isAdmin && (
          <button
            className={`lv-tab-btn ${activeTab === 'approvals' ? 'active' : ''}`}
            onClick={() => setActiveTab('approvals')}
          >
            <span>📋 Leave Requests & Approvals</span>
            {pendingCount > 0 && <span className="lv-tab-badge">{pendingCount}</span>}
          </button>
        )}

        <button
          className={`lv-tab-btn ${activeTab === 'policy' ? 'active' : ''}`}
          onClick={() => setActiveTab('policy')}
        >
          <span>📜 Leave Policy & Rules</span>
        </button>
      </div>

      {/* ══════════════════════════════════════════════════════════════════════ */}
      {/* TAB 1: MY LEAVES & BALANCE */}
      {/* ══════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'my-leaves' && (
        <>
          {/* STATS CARDS */}
          <div className="lv-stats-grid">
            {/* Casual Leave */}
            <div className="lv-stat-card card-cl">
              <div className="lv-stat-header">
                <span className="lv-stat-title">Casual Leave (CL)</span>
                <span className="lv-stat-icon">🌴</span>
              </div>
              <div className="lv-stat-numbers">
                <span className="lv-stat-balance">{myBalance?.casualLeave?.balance ?? 12}</span>
                <span className="lv-stat-subtext">days remaining</span>
              </div>
              <div className="lv-stat-subtext" style={{ marginBottom: '0.5rem' }}>
                Used: <strong>{myBalance?.casualLeave?.used ?? 0}</strong> of {myBalance?.casualLeave?.total ?? 12} days
              </div>
              <div className="lv-progress-bar-bg">
                <div
                  className="lv-progress-bar-fill"
                  style={{
                    width: `${Math.min(100, (((myBalance?.casualLeave?.used || 0) / (myBalance?.casualLeave?.total || 12)) * 100))}%`
                  }}
                />
              </div>
            </div>

            {/* Medical Leave */}
            <div className="lv-stat-card card-ml">
              <div className="lv-stat-header">
                <span className="lv-stat-title">Medical / Sick Leave (ML)</span>
                <span className="lv-stat-icon">🏥</span>
              </div>
              <div className="lv-stat-numbers">
                <span className="lv-stat-balance">{myBalance?.medicalLeave?.balance ?? 12}</span>
                <span className="lv-stat-subtext">days remaining</span>
              </div>
              <div className="lv-stat-subtext" style={{ marginBottom: '0.5rem' }}>
                Used: <strong>{myBalance?.medicalLeave?.used ?? 0}</strong> of {myBalance?.medicalLeave?.total ?? 12} days
              </div>
              <div className="lv-progress-bar-bg">
                <div
                  className="lv-progress-bar-fill"
                  style={{
                    width: `${Math.min(100, (((myBalance?.medicalLeave?.used || 0) / (myBalance?.medicalLeave?.total || 12)) * 100))}%`
                  }}
                />
              </div>
            </div>

            {/* Comp Off */}
            <div className="lv-stat-card card-pl">
              <div className="lv-stat-header">
                <span className="lv-stat-title">Comp Off (CO)</span>
                <span className="lv-stat-icon">⭐</span>
              </div>
              <div className="lv-stat-numbers">
                <span className="lv-stat-balance">{myBalance?.compOff?.balance ?? 2}</span>
                <span className="lv-stat-subtext">days remaining</span>
              </div>
              <div className="lv-stat-subtext" style={{ marginBottom: '0.5rem' }}>
                Used: <strong>{myBalance?.compOff?.used ?? 0}</strong> of {myBalance?.compOff?.total ?? 2} days
              </div>
              <div className="lv-progress-bar-bg">
                <div
                  className="lv-progress-bar-fill"
                  style={{
                    width: `${Math.min(100, (((myBalance?.compOff?.used || 0) / (myBalance?.compOff?.total || 2)) * 100))}%`
                  }}
                />
              </div>
            </div>

            {/* Loss of Pay */}
            <div className="lv-stat-card card-lop">
              <div className="lv-stat-header">
                <span className="lv-stat-title">Loss of Pay (LOP)</span>
                <span className="lv-stat-icon">⏳</span>
              </div>
              <div className="lv-stat-numbers">
                <span className="lv-stat-balance">{myBalance?.lossOfPay?.totalDays ?? 0}</span>
                <span className="lv-stat-subtext">days taken</span>
              </div>
              <div className="lv-stat-subtext" style={{ marginBottom: '0.5rem' }}>
                Unpaid leaves beyond annual allowance
              </div>
              <div className="lv-progress-bar-bg">
                <div
                  className="lv-progress-bar-fill"
                  style={{ width: `${Math.min(100, (myBalance?.lossOfPay?.totalDays || 0) * 20)}%` }}
                />
              </div>
            </div>

            {/* Total Balance */}
            <div className="lv-stat-card card-total">
              <div className="lv-stat-header">
                <span className="lv-stat-title">Total Available</span>
                <span className="lv-stat-icon">📊</span>
              </div>
              <div className="lv-stat-numbers">
                <span className="lv-stat-balance">
                  {(myBalance?.casualLeave?.balance || 0) + (myBalance?.medicalLeave?.balance || 0) + (myBalance?.compOff?.balance ?? 2)}
                </span>
                <span className="lv-stat-subtext">days left</span>
              </div>
              <div className="lv-stat-subtext" style={{ marginBottom: '0.5rem' }}>
                Out of {(myBalance?.casualLeave?.total || 12) + (myBalance?.medicalLeave?.total || 12) + (myBalance?.compOff?.total ?? 2)} total entitlement
              </div>
              <div className="lv-progress-bar-bg">
                <div
                  className="lv-progress-bar-fill"
                  style={{
                    width: `${Math.min(100, ((((myBalance?.casualLeave?.balance || 0) + (myBalance?.medicalLeave?.balance || 0) + (myBalance?.compOff?.balance ?? 2)) / 26) * 100))}%`
                  }}
                />
              </div>
            </div>
          </div>

          {/* MY RECENT LEAVE APPLICATIONS */}
          <div className="lv-section-card">
            <div className="lv-section-header">
              <h3>My Leave Applications History</h3>
              <button
                className="lv-btn lv-btn-primary lv-btn-sm"
                onClick={() => {
                  setApplyForUserId(user?.id);
                  setIsApplyModalOpen(true);
                }}
              >
                + New Application
              </button>
            </div>

            {myLeaves.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '3rem 1rem', color: '#6b7280' }}>
                <div style={{ fontSize: '2.5rem', marginBottom: '0.5rem' }}>🌴</div>
                <h4 style={{ margin: '0 0 0.25rem 0', color: '#374151' }}>No leave applications yet</h4>
                <p style={{ margin: 0, fontSize: '0.85rem' }}>Click "Apply Leave" above whenever you plan time off!</p>
              </div>
            ) : (
              <div className="lv-table-wrapper">
                <table className="lv-table">
                  <thead>
                    <tr>
                      <th>Leave Type</th>
                      <th>Dates & Duration</th>
                      <th>Days</th>
                      <th>Reason</th>
                      <th>Applied On</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {myLeaves.map(l => (
                      <tr key={l.id}>
                        <td>
                          <span style={{ fontWeight: 600 }}>
                            {l.leaveType === 'Casual Leave' ? '🌴 ' : l.leaveType === 'Medical Leave' ? '🏥 ' : '⭐ '}
                            {l.leaveType}
                          </span>
                        </td>
                        <td>
                          <div style={{ fontWeight: 500 }}>
                            {l.startDate} {l.endDate && l.endDate !== l.startDate ? `to ${l.endDate}` : ''}
                          </div>
                          <div style={{ fontSize: '0.75rem', color: '#6b7280' }}>{l.dayType || 'Full Day'}</div>
                        </td>
                        <td>
                          <strong>{l.totalDays}</strong> {l.totalDays === 1 ? 'day' : 'days'}
                        </td>
                        <td style={{ maxWidth: '280px', color: '#4b5563' }}>
                          <div>{l.reason}</div>
                          {l.rejectionReason && (
                            <div style={{ fontSize: '0.75rem', color: '#dc2626', marginTop: '0.2rem' }}>
                              Reason: {l.rejectionReason}
                            </div>
                          )}
                        </td>
                        <td style={{ fontSize: '0.8rem', color: '#6b7280' }}>
                          {l.appliedOn ? new Date(l.appliedOn).toLocaleDateString() : '--'}
                        </td>
                        <td>
                          <span className={`lv-status-badge lv-status-${(l.status || 'pending').toLowerCase()}`}>
                            {l.status === 'Approved' ? '✓ ' : l.status === 'Rejected' ? '✕ ' : '⏳ '}
                            {l.status}
                          </span>
                        </td>
                        <td>
                          {l.status === 'Pending' && (
                            <button
                              className="lv-btn lv-btn-danger lv-btn-sm"
                              onClick={() => handleCancelLeave(l.id)}
                            >
                              Cancel
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* ══════════════════════════════════════════════════════════════════════ */}
      {/* TAB 2: EMPLOYEE BALANCES DIRECTORY */}
      {/* ══════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'directory' && (
        <div className="lv-section-card">
          <div className="lv-section-header">
            <div>
              <h3>Office Employees Leave Balances & Usage Directory</h3>
              <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.85rem', color: '#6b7280' }}>
                Complete breakdown of Casual, Medical, Paid and LOP leaves for all {balances.length} team members
              </p>
            </div>

            <div className="lv-filters-bar">
              <div className="lv-search-box">
                <span className="lv-search-icon">🔍</span>
                <input
                  type="text"
                  placeholder="Search employee by name, role or email..."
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
            </div>
          </div>

          <div className="lv-table-wrapper">
            <table className="lv-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Casual Leave (12)</th>
                  <th>Medical Leave (12)</th>
                  <th>Comp Off</th>
                  <th>Loss of Pay</th>
                  <th>Total Balance</th>
                  {isAdmin && <th>Admin Actions</th>}
                </tr>
              </thead>
              <tbody>
                {filteredBalances.length === 0 ? (
                  <tr>
                    <td colSpan={isAdmin ? 7 : 6} style={{ textAlign: 'center', padding: '2rem', color: '#6b7280' }}>
                      No matching employee records found.
                    </td>
                  </tr>
                ) : (
                  filteredBalances.map(emp => {
                    const totalRemaining = (emp.casualLeave?.balance || 0) + (emp.medicalLeave?.balance || 0) + (emp.compOff?.balance ?? 2);
                    const totalAllocated = (emp.casualLeave?.total || 12) + (emp.medicalLeave?.total || 12) + (emp.compOff?.total ?? 2);
                    const initials = (emp.userName || emp.userEmail || 'U')
                      .split(' ')
                      .map(p => p[0])
                      .slice(0, 2)
                      .join('')
                      .toUpperCase();

                    return (
                      <tr key={emp.userId || emp.userEmail}>
                        {/* User Cell */}
                        <td>
                          <div className="lv-user-cell">
                            <div className="lv-user-avatar">{initials}</div>
                            <div>
                              <div className="lv-user-name">
                                {emp.userName}
                                {emp.role === 'Admin' && (
                                  <span style={{ fontSize: '0.7rem', background: '#fee2e2', color: '#ef4444', padding: '0.1rem 0.4rem', borderRadius: '4px', marginLeft: '0.4rem', fontWeight: 700 }}>
                                    ADMIN
                                  </span>
                                )}
                              </div>
                              <div className="lv-user-sub">{emp.designation || emp.userEmail}</div>
                            </div>
                          </div>
                        </td>

                        {/* Casual Leave */}
                        <td>
                          <div className="lv-table-metric">
                            <div className="lv-table-metric-text">
                              <span style={{ color: '#1d4ed8', fontWeight: 700 }}>{emp.casualLeave?.balance ?? 12} left</span>
                              <span style={{ color: '#6b7280' }}>{emp.casualLeave?.used ?? 0} used</span>
                            </div>
                            <div className="lv-table-metric-bar">
                              <div
                                className="lv-table-metric-fill"
                                style={{
                                  background: '#3b82f6',
                                  width: `${Math.min(100, (((emp.casualLeave?.used || 0) / (emp.casualLeave?.total || 12)) * 100))}%`
                                }}
                              />
                            </div>
                          </div>
                        </td>

                        {/* Medical Leave */}
                        <td>
                          <div className="lv-table-metric">
                            <div className="lv-table-metric-text">
                              <span style={{ color: '#047857', fontWeight: 700 }}>{emp.medicalLeave?.balance ?? 12} left</span>
                              <span style={{ color: '#6b7280' }}>{emp.medicalLeave?.used ?? 0} used</span>
                            </div>
                            <div className="lv-table-metric-bar">
                              <div
                                className="lv-table-metric-fill"
                                style={{
                                  background: '#10b981',
                                  width: `${Math.min(100, (((emp.medicalLeave?.used || 0) / (emp.medicalLeave?.total || 12)) * 100))}%`
                                }}
                              />
                            </div>
                          </div>
                        </td>

                        {/* Comp Off */}
                        <td>
                          <div className="lv-table-metric">
                            <div className="lv-table-metric-text">
                              <span style={{ color: '#6d28d9', fontWeight: 700 }}>{emp.compOff?.balance ?? 2} left</span>
                              <span style={{ color: '#6b7280' }}>{emp.compOff?.used ?? 0} used</span>
                            </div>
                            <div className="lv-table-metric-bar">
                              <div
                                className="lv-table-metric-fill"
                                style={{
                                  background: '#8b5cf6',
                                  width: `${Math.min(100, (((emp.compOff?.used || 0) / (emp.compOff?.total || 2)) * 100))}%`
                                }}
                              />
                            </div>
                          </div>
                        </td>

                        {/* Loss of Pay */}
                        <td>
                          <span style={{ fontWeight: 600, color: (emp.lossOfPay?.totalDays || 0) > 0 ? '#b45309' : '#6b7280' }}>
                            {emp.lossOfPay?.totalDays || 0} {emp.lossOfPay?.totalDays === 1 ? 'day' : 'days'}
                          </span>
                        </td>

                        {/* Total Available Balance */}
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            <span style={{ fontWeight: 800, fontSize: '1rem', color: totalRemaining > 10 ? '#059669' : '#d97706' }}>
                              {totalRemaining}
                            </span>
                            <span style={{ fontSize: '0.75rem', color: '#6b7280' }}>/ {totalAllocated} days</span>
                          </div>
                        </td>

                        {/* Admin Action: Apply on behalf or Edit Quota */}
                        {isAdmin && (
                          <td>
                            <div style={{ display: 'flex', gap: '0.4rem' }}>
                              <button
                                className="lv-btn lv-btn-secondary lv-btn-sm"
                                title="Apply leave on behalf of employee"
                                onClick={() => {
                                  setApplyForUserId(emp.userId);
                                  setIsApplyModalOpen(true);
                                }}
                              >
                                + Apply
                              </button>
                              <button
                                className="lv-btn lv-btn-secondary lv-btn-sm"
                                title="Adjust annual leave quotas"
                                onClick={() => {
                                  setEditingBalanceUser(emp);
                                  setEditQuotaForm({
                                    clTotal: emp.casualLeave?.total || 12,
                                    mlTotal: emp.medicalLeave?.total || 12,
                                    coTotal: emp.compOff?.total ?? 2
                                  });
                                }}
                              >
                                ⚙️ Quota
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })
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
            <div>
              <h3>Leave Applications & Team Approval Queue</h3>
              <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.85rem', color: '#6b7280' }}>
                Review incoming leave submissions from employees with 1-click Approval & Rejection
              </p>
            </div>

            <div className="lv-filters-bar">
              <div className="lv-search-box">
                <span className="lv-search-icon">🔍</span>
                <input
                  type="text"
                  placeholder="Search by employee, leave type or reason..."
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
                  <th>Dates & Duration</th>
                  <th>Working Days</th>
                  <th>Reason</th>
                  <th>Applied On</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredApprovals.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ textAlign: 'center', padding: '3rem 1rem', color: '#6b7280' }}>
                      <div style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>✓</div>
                      <div>No leave requests found for the selected filter.</div>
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
                        <span style={{ fontWeight: 600 }}>
                          {req.leaveType === 'Casual Leave' ? '🌴 ' : req.leaveType === 'Medical Leave' ? '🏥 ' : '⭐ '}
                          {req.leaveType}
                        </span>
                      </td>

                      {/* Dates */}
                      <td>
                        <div style={{ fontWeight: 600 }}>
                          {req.startDate} {req.endDate && req.endDate !== req.startDate ? `to ${req.endDate}` : ''}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: '#6b7280' }}>{req.dayType || 'Full Day'}</div>
                      </td>

                      {/* Working Days */}
                      <td>
                        <strong>{req.totalDays}</strong> {req.totalDays === 1 ? 'day' : 'days'}
                      </td>

                      {/* Reason */}
                      <td style={{ maxWidth: '280px', color: '#4b5563' }}>
                        <div>{req.reason}</div>
                        {req.rejectionReason && (
                          <div style={{ fontSize: '0.75rem', color: '#dc2626', marginTop: '0.2rem' }}>
                            <strong>Rejection Note:</strong> {req.rejectionReason}
                          </div>
                        )}
                      </td>

                      {/* Applied On */}
                      <td style={{ fontSize: '0.8rem', color: '#6b7280', whiteSpace: 'nowrap' }}>
                        {req.appliedOn ? new Date(req.appliedOn).toLocaleDateString() : '--'}
                      </td>

                      {/* Status */}
                      <td>
                        <span className={`lv-status-badge lv-status-${(req.status || 'pending').toLowerCase()}`}>
                          {req.status === 'Approved' ? '✓ ' : req.status === 'Rejected' ? '✕ ' : '⏳ '}
                          {req.status}
                        </span>
                        {req.actionBy && (
                          <div style={{ fontSize: '0.7rem', color: '#6b7280', marginTop: '0.2rem' }}>
                            by {req.actionBy}
                          </div>
                        )}
                      </td>

                      {/* Actions */}
                      <td>
                        {req.status === 'Pending' ? (
                          <div style={{ display: 'flex', gap: '0.4rem' }}>
                            <button
                              className="lv-btn lv-btn-success lv-btn-sm"
                              disabled={actionLoadingId === req.id}
                              onClick={() => handleApproveLeave(req)}
                              title="Approve Leave"
                            >
                              ✓ Approve
                            </button>
                            <button
                              className="lv-btn lv-btn-danger lv-btn-sm"
                              disabled={actionLoadingId === req.id}
                              onClick={() => handleRejectLeave(req)}
                              title="Reject Leave"
                            >
                              ✕ Reject
                            </button>
                          </div>
                        ) : (
                          <div style={{ fontSize: '0.8rem', color: '#6b7280' }}>
                            {req.status === 'Approved' ? 'Recorded' : 'Closed'}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════ */}
      {/* TAB 4: LEAVE POLICY & RULES */}
      {/* ══════════════════════════════════════════════════════════════════════ */}
      {activeTab === 'policy' && (
        <div className="lv-section-card">
          <div className="lv-section-header">
            <div>
              <h3>Company Leave Policy & Guidelines</h3>
              <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.85rem', color: '#6b7280' }}>
                Official Spagylo CRM holiday and leave entitlement rules for Indian & Tamil Nadu operations
              </p>
            </div>
          </div>

          <div className="lv-policy-grid">
            <div className="lv-policy-card">
              <h4>🌴 Casual Leave (CL) · 12 Days/Year</h4>
              <ul>
                <li>Entitlement: 12 days per calendar year (Jan 1 – Dec 31).</li>
                <li>Credited at 1 day per month or available upfront for permanent employees.</li>
                <li>Intended for personal emergencies, family events, and brief vacations.</li>
                <li>Can be taken as Full Day or Half Day (First Half or Second Half).</li>
                <li>Prior notification of at least 2 working days recommended for planned leaves.</li>
              </ul>
            </div>

            <div className="lv-policy-card">
              <h4>🏥 Medical / Sick Leave (ML) · 12 Days/Year</h4>
              <ul>
                <li>Entitlement: 12 days per calendar year.</li>
                <li>Intended for sudden illness, doctor consultations, recovery, or hospitalization.</li>
                <li>Medical certificate from a registered practitioner required for sick leave exceeding 2 continuous days.</li>
                <li>Unused medical leave cannot be encashed at the end of the year.</li>
              </ul>
            </div>

            <div className="lv-policy-card">
              <h4>⭐ Paid / Privilege Leave (PL) · 6 Days/Year</h4>
              <ul>
                <li>Entitlement: 6 days per calendar year.</li>
                <li>Can be combined with weekends or public holidays for extended annual vacations.</li>
                <li>Must be applied at least 7 days in advance for team workload planning.</li>
              </ul>
            </div>

            <div className="lv-policy-card">
              <h4>📅 Weekend & Holiday Calculation Rule</h4>
              <ul>
                <li><strong>Saturdays & Sundays are permanent weekly offs</strong> for all company staff.</li>
                <li>Weekends falling inside a leave range are automatically excluded from leave deductions (e.g., Friday to Monday = only 2 leave days deducted, not 4).</li>
                <li>Official Indian & Tamil Nadu Public Holidays (Pongal, Diwali, Independence Day, etc.) are paid company holidays and not deducted from employee leave balances.</li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* ── APPLY LEAVE MODAL ── */}
      <ApplyLeaveModal
        isOpen={isApplyModalOpen}
        onClose={() => setIsApplyModalOpen(false)}
        currentUser={user}
        usersList={usersList}
        balances={balances}
        initialUserId={applyForUserId}
        onLeaveApplied={fetchData}
      />

      {/* ── ADMIN: EDIT LEAVE QUOTA MODAL ── */}
      {editingBalanceUser && (
        <div className="lv-modal-backdrop" onClick={() => setEditingBalanceUser(null)}>
          <div className="lv-modal-card" style={{ maxWidth: '440px' }} onClick={e => e.stopPropagation()}>
            <div className="lv-modal-header">
              <h3>Adjust Leave Quotas</h3>
              <button className="lv-modal-close-btn" onClick={() => setEditingBalanceUser(null)}>✕</button>
            </div>
            <form onSubmit={handleSaveQuota} className="lv-modal-form">
              <p style={{ margin: 0, fontSize: '0.85rem', color: '#4b5563' }}>
                Adjusting total annual leave entitlements for <strong>{editingBalanceUser.userName}</strong>:
              </p>

              <div className="lv-form-group">
                <label>Casual Leave Total Quota</label>
                <input
                  type="number"
                  min="0"
                  max="60"
                  className="lv-input"
                  value={editQuotaForm.clTotal}
                  onChange={e => setEditQuotaForm({ ...editQuotaForm, clTotal: e.target.value })}
                  required
                />
              </div>

              <div className="lv-form-group">
                <label>Medical Leave Total Quota</label>
                <input
                  type="number"
                  min="0"
                  max="60"
                  className="lv-input"
                  value={editQuotaForm.mlTotal}
                  onChange={e => setEditQuotaForm({ ...editQuotaForm, mlTotal: e.target.value })}
                  required
                />
              </div>

              <div className="lv-form-group">
                <label>Comp Off Total Quota</label>
                <input
                  type="number"
                  min="0"
                  max="60"
                  className="lv-input"
                  value={editQuotaForm.coTotal}
                  onChange={e => setEditQuotaForm({ ...editQuotaForm, coTotal: e.target.value })}
                  required
                />
              </div>

              <div className="lv-modal-footer">
                <button type="button" className="lv-btn lv-btn-secondary" onClick={() => setEditingBalanceUser(null)}>
                  Cancel
                </button>
                <button type="submit" className="lv-btn lv-btn-primary">
                  Save Quotas
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL: REJECT LEAVE REASON POPUP ── */}
      {rejectTargetLeave && (
        <div className="lv-modal-overlay" onClick={() => !actionLoadingId && setRejectTargetLeave(null)}>
          <div className="lv-modal-card" style={{ maxWidth: '460px' }} onClick={e => e.stopPropagation()}>
            <div className="lv-modal-header">
              <h3>Reject Leave Request</h3>
              <button
                type="button"
                className="lv-modal-close-btn"
                disabled={!!actionLoadingId}
                onClick={() => setRejectTargetLeave(null)}
              >
                ✕
              </button>
            </div>
            <form onSubmit={confirmRejectLeave} className="lv-modal-form">
              <p style={{ margin: 0, fontSize: '0.88rem', color: '#4b5563', lineHeight: 1.5 }}>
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
      )}
    </div>
  );
}
