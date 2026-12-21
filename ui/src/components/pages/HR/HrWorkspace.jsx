import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import '../CRM/CrmModule.css';

const HOLIDAYS_LIST = [
  { date: '2026-01-01', name: 'New Year Day', type: 'Public Holiday' },
  { date: '2026-01-26', name: 'Republic Day', type: 'National Holiday' },
  { date: '2026-08-15', name: 'Independence Day', type: 'National Holiday' },
  { date: '2026-10-02', name: 'Gandhi Jayanti', type: 'National Holiday' },
  { date: '2026-12-25', name: 'Christmas Day', type: 'Public Holiday' }
];

const ATTENDANCE_STORAGE_KEY = 'hr_attendance_state_v1';
const LEAVES_STORAGE_KEY = 'hr_leave_requests_v1';

const getDisplayName = (u) =>
  u ? u.fullName || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email || 'Employee' : 'Employee';

export default function HrWorkspace({ activeSection = 'hr-home', user, isActive = true, onNavigate }) {
  const isAdmin = (user?.role || '').trim().toLowerCase() === 'admin';
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('All');

  const [clockState, setClockState] = useState(() => {
    try {
      const saved = localStorage.getItem(ATTENDANCE_STORAGE_KEY);
      return saved ? JSON.parse(saved) : { checkedIn: false, checkInTime: null, checkOutTime: null };
    } catch {
      return { checkedIn: false, checkInTime: null, checkOutTime: null };
    }
  });

  const [leaves, setLeaves] = useState(() => {
    try {
      const saved = localStorage.getItem(LEAVES_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [leaveForm, setLeaveForm] = useState({
    leaveType: 'Casual Leave',
    fromDate: '',
    toDate: '',
    reason: ''
  });

  const { toast } = useAlert();

  const fetchEmployees = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/users');
      setUsers(Array.isArray(res) ? res : []);
    } catch (err) {
      console.error('Failed to load HR directory:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isActive) fetchEmployees();
  }, [isActive, fetchEmployees]);

  const activeUsers = useMemo(
    () => users.filter((u) => (u.status || 'Active').trim().toLowerCase() === 'active'),
    [users]
  );

  const rolesList = useMemo(() => {
    const set = new Set(users.map((u) => u.role || 'Employee'));
    return ['All', ...Array.from(set)];
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'All' && (u.role || 'Employee') !== roleFilter) return false;
      if (!q) return true;
      return (
        getDisplayName(u).toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        (u.empId || '').toLowerCase().includes(q) ||
        (u.designation || '').toLowerCase().includes(q)
      );
    });
  }, [users, roleFilter, searchQuery]);

  const saveClockState = (next) => {
    setClockState(next);
    try {
      localStorage.setItem(ATTENDANCE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage error
    }
  };

  const handleCheckIn = () => {
    const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    saveClockState({ checkedIn: true, checkInTime: timeStr, checkOutTime: null });
    toast(`Checked in at ${timeStr}`, 'success');
  };

  const handleCheckOut = () => {
    const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    saveClockState({ ...clockState, checkedIn: false, checkOutTime: timeStr });
    toast(`Checked out at ${timeStr}`, 'info');
  };

  const saveLeaves = (next) => {
    setLeaves(next);
    try {
      localStorage.setItem(LEAVES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage error
    }
  };

  const handleSubmitLeave = (e) => {
    e.preventDefault();
    if (!leaveForm.fromDate || !leaveForm.toDate) {
      toast('Please select start and end dates', 'warning');
      return;
    }
    const newItem = {
      id: `lv_${Date.now()}`,
      userId: user?.id || '',
      employeeName: getDisplayName(user),
      leaveType: leaveForm.leaveType,
      fromDate: leaveForm.fromDate,
      toDate: leaveForm.toDate,
      reason: leaveForm.reason.trim(),
      status: 'Pending',
      createdAt: new Date().toISOString()
    };
    saveLeaves([newItem, ...leaves]);
    setShowLeaveModal(false);
    setLeaveForm({ leaveType: 'Casual Leave', fromDate: '', toDate: '', reason: '' });
    toast('Leave request submitted', 'success');
  };

  const handleLeaveStatus = (id, status) => {
    const next = leaves.map((l) => (l.id === id ? { ...l, status } : l));
    saveLeaves(next);
    toast(`Leave request ${status.toLowerCase()}`, status === 'Approved' ? 'success' : 'info');
  };

  const pendingLeavesCount = leaves.filter((l) => l.status === 'Pending').length;
  const visibleLeaves = isAdmin ? leaves : leaves.filter((l) => !user?.id || l.userId === user.id);

  if (activeSection === 'hr-employees') {
    return (
      <div className="crm-module-page page-container">
        <div className="crm-page-toolbar">
          <div className="crm-toolbar-left">
            <div className="crm-search-box">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                type="text"
                className="crm-search-input"
                placeholder="Search employees..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <select className="crm-filter-select saas-select" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
              {rolesList.map((r) => (
                <option key={r} value={r}>{r === 'All' ? 'All Roles' : r}</option>
              ))}
            </select>
          </div>
          <div className="crm-toolbar-right">
            <span className="crm-pill-badge">{filteredUsers.length} Employees</span>
          </div>
        </div>

        <div className="crm-card">
          <div className="crm-table-scroll">
            <table className="crm-table">
              <thead>
                <tr>
                  <th>Emp ID</th>
                  <th>Employee</th>
                  <th>Designation</th>
                  <th>Role</th>
                  <th>Phone</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan="6" style={{ textAlign: 'center', padding: '2rem', color: '#94a3b8' }}>Loading employees...</td></tr>
                ) : filteredUsers.length === 0 ? (
                  <tr><td colSpan="6" style={{ textAlign: 'center', padding: '2rem', color: '#94a3b8' }}>No matching employees found.</td></tr>
                ) : (
                  filteredUsers.map((u) => (
                    <tr key={u.id}>
                      <td style={{ fontFamily: 'monospace', fontSize: '12px' }}>{u.empId || '—'}</td>
                      <td>
                        <div style={{ fontWeight: 600, color: '#0f172a' }}>{getDisplayName(u)}</div>
                        <div style={{ fontSize: '11.5px', color: '#64748b' }}>{u.email || '—'}</div>
                      </td>
                      <td>{u.designation || u.type || 'Employee'}</td>
                      <td><span className="crm-pill-badge slate">{u.role || 'Employee'}</span></td>
                      <td>{u.phoneNo || '—'}</td>
                      <td>
                        <span className={`crm-pill-badge ${(u.status || 'Active') === 'Active' ? 'green' : 'red'}`}>
                          {u.status || 'Active'}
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

  if (activeSection === 'hr-attendance') {
    return (
      <div className="crm-module-page page-container">
        <div className="crm-page-toolbar">
          <div>
            <h2 className="crm-page-heading">Daily Attendance</h2>
            <p className="crm-page-subheading">Track daily check-ins and team availability.</p>
          </div>
          <div className="crm-toolbar-right">
            {!clockState.checkedIn ? (
              <button type="button" className="crm-btn-primary" onClick={handleCheckIn}>
                Check In
              </button>
            ) : (
              <button type="button" className="crm-btn-secondary" onClick={handleCheckOut}>
                Check Out
              </button>
            )}
          </div>
        </div>

        <div className="crm-kpi-grid">
          <div className="crm-kpi-card">
            <span className="crm-kpi-label">Your Status Today</span>
            <span className="crm-kpi-value" style={{ fontSize: '1.25rem' }}>
              {clockState.checkedIn ? 'Checked In' : clockState.checkOutTime ? 'Checked Out' : 'Not Checked In'}
            </span>
            <span className="crm-kpi-meta">
              {clockState.checkInTime ? `In: ${clockState.checkInTime}` : 'Ready to start shift'}
              {clockState.checkOutTime ? ` • Out: ${clockState.checkOutTime}` : ''}
            </span>
          </div>
          <div className="crm-kpi-card">
            <span className="crm-kpi-label">Active Team Members</span>
            <span className="crm-kpi-value">{activeUsers.length}</span>
            <span className="crm-kpi-meta">Total active staff</span>
          </div>
        </div>

        <div className="crm-card">
          <div className="crm-card-header">
            <h3 className="crm-card-title">Team Roster</h3>
          </div>
          <div className="crm-table-scroll">
            <table className="crm-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Designation</th>
                  <th>Role</th>
                  <th>Shift Status</th>
                </tr>
              </thead>
              <tbody>
                {activeUsers.map((u) => {
                  const isCurrentUser = user?.id === u.id;
                  const statusLabel = isCurrentUser
                    ? clockState.checkedIn
                      ? 'Checked In'
                      : clockState.checkOutTime
                        ? 'Checked Out'
                        : 'Pending'
                    : 'Active';
                  return (
                    <tr key={u.id}>
                      <td style={{ fontWeight: 600 }}>{getDisplayName(u)}</td>
                      <td>{u.designation || 'Employee'}</td>
                      <td><span className="crm-pill-badge slate">{u.role || 'Employee'}</span></td>
                      <td>
                        <span className={`crm-pill-badge ${statusLabel === 'Checked In' || statusLabel === 'Active' ? 'green' : 'amber'}`}>
                          {statusLabel}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  if (activeSection === 'hr-leave') {
    return (
      <div className="crm-module-page page-container">
        <div className="crm-page-toolbar">
          <div>
            <h2 className="crm-page-heading">Leave Requests</h2>
            <p className="crm-page-subheading">Apply for time off and review leave approvals.</p>
          </div>
          <div className="crm-toolbar-right">
            <button type="button" className="crm-btn-primary" onClick={() => setShowLeaveModal(true)}>
              + Apply Leave
            </button>
          </div>
        </div>

        <div className="crm-card">
          <div className="crm-table-scroll">
            <table className="crm-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Type</th>
                  <th>Dates</th>
                  <th>Reason</th>
                  <th>Status</th>
                  {isAdmin && <th style={{ textAlign: 'right' }}>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {visibleLeaves.length === 0 ? (
                  <tr>
                    <td colSpan={isAdmin ? 6 : 5} style={{ textAlign: 'center', padding: '2.5rem', color: '#94a3b8' }}>
                      No leave requests submitted yet. Click "+ Apply Leave" to create one.
                    </td>
                  </tr>
                ) : (
                  visibleLeaves.map((lv) => (
                    <tr key={lv.id}>
                      <td style={{ fontWeight: 600 }}>{lv.employeeName}</td>
                      <td>{lv.leaveType}</td>
                      <td>{lv.fromDate} → {lv.toDate}</td>
                      <td>{lv.reason || '—'}</td>
                      <td>
                        <span className={`crm-pill-badge ${lv.status === 'Approved' ? 'green' : lv.status === 'Rejected' ? 'red' : 'amber'}`}>
                          {lv.status}
                        </span>
                      </td>
                      {isAdmin && (
                        <td style={{ textAlign: 'right' }}>
                          {lv.status === 'Pending' ? (
                            <div style={{ display: 'inline-flex', gap: '0.4rem' }}>
                              <button type="button" className="crm-btn-success" onClick={() => handleLeaveStatus(lv.id, 'Approved')}>
                                Approve
                              </button>
                              <button
                                type="button"
                                className="crm-btn-secondary"
                                style={{ padding: '0.28rem 0.65rem', fontSize: '11.5px', color: '#dc2626', borderColor: '#fecaca' }}
                                onClick={() => handleLeaveStatus(lv.id, 'Rejected')}
                              >
                                Reject
                              </button>
                            </div>
                          ) : (
                            <span style={{ color: '#94a3b8', fontSize: '12px' }}>Reviewed</span>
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

        {showLeaveModal && (
          <div className="crm-modal-backdrop" onClick={() => setShowLeaveModal(false)}>
            <div className="crm-modal-card" onClick={(e) => e.stopPropagation()}>
              <div className="crm-modal-header">
                <h3 className="crm-modal-title">Apply for Leave</h3>
                <button type="button" className="crm-btn-icon-ghost" onClick={() => setShowLeaveModal(false)}>✕</button>
              </div>
              <form onSubmit={handleSubmitLeave}>
                <div className="crm-form-grid">
                  <div className="crm-form-field full">
                    <label className="crm-field-label">Leave Type</label>
                    <select className="crm-select" value={leaveForm.leaveType} onChange={(e) => setLeaveForm({ ...leaveForm, leaveType: e.target.value })}>
                      <option value="Casual Leave">Casual Leave</option>
                      <option value="Sick Leave">Sick Leave</option>
                      <option value="Earned Leave">Earned Leave</option>
                      <option value="Work From Home">Work From Home</option>
                    </select>
                  </div>
                  <div className="crm-form-field">
                    <label className="crm-field-label">From Date *</label>
                    <input type="date" className="crm-input" required value={leaveForm.fromDate} onChange={(e) => setLeaveForm({ ...leaveForm, fromDate: e.target.value })} />
                  </div>
                  <div className="crm-form-field">
                    <label className="crm-field-label">To Date *</label>
                    <input type="date" className="crm-input" required value={leaveForm.toDate} onChange={(e) => setLeaveForm({ ...leaveForm, toDate: e.target.value })} />
                  </div>
                  <div className="crm-form-field full">
                    <label className="crm-field-label">Reason</label>
                    <textarea className="crm-textarea" value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} />
                  </div>
                </div>
                <div className="crm-modal-actions">
                  <button type="button" className="crm-btn-secondary" onClick={() => setShowLeaveModal(false)}>Cancel</button>
                  <button type="submit" className="crm-btn-primary">Submit Request</button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (activeSection === 'hr-holidays') {
    return (
      <div className="crm-module-page page-container">
        <div className="crm-page-toolbar">
          <div>
            <h2 className="crm-page-heading">Company Holidays</h2>
            <p className="crm-page-subheading">Scheduled public and company holidays.</p>
          </div>
        </div>
        <div className="crm-card">
          <div className="crm-table-scroll">
            <table className="crm-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Holiday Name</th>
                  <th>Category</th>
                </tr>
              </thead>
              <tbody>
                {HOLIDAYS_LIST.map((h) => (
                  <tr key={h.date}>
                    <td style={{ fontWeight: 600 }}>{new Date(h.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</td>
                    <td>{h.name}</td>
                    <td><span className="crm-pill-badge">{h.type}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // Default: hr-home (HR Overview)
  return (
    <div className="crm-module-page page-container">
      <div className="crm-page-toolbar">
        <div>
          <h2 className="crm-page-heading">HR Overview</h2>
          <p className="crm-page-subheading">People directory, attendance tracking, leave requests, and holiday calendar.</p>
        </div>
        <div className="crm-toolbar-right">
          {!clockState.checkedIn ? (
            <button type="button" className="crm-btn-primary" onClick={handleCheckIn}>Check In</button>
          ) : (
            <button type="button" className="crm-btn-secondary" onClick={handleCheckOut}>Check Out</button>
          )}
        </div>
      </div>

      <div className="crm-kpi-grid">
        <div className="crm-kpi-card" onClick={() => onNavigate?.('hr-employees')}>
          <span className="crm-kpi-label">Total Staff</span>
          <span className="crm-kpi-value">{users.length}</span>
          <span className="crm-kpi-meta">{activeUsers.length} active employees →</span>
        </div>
        <div className="crm-kpi-card" onClick={() => onNavigate?.('hr-attendance')}>
          <span className="crm-kpi-label">Today's Attendance</span>
          <span className="crm-kpi-value" style={{ fontSize: '1.25rem' }}>
            {clockState.checkedIn ? 'Checked In' : clockState.checkOutTime ? 'Checked Out' : 'Pending'}
          </span>
          <span className="crm-kpi-meta">
            {clockState.checkInTime ? `Checked in at ${clockState.checkInTime}` : 'Click to view attendance →'}
          </span>
        </div>
        <div className="crm-kpi-card" onClick={() => onNavigate?.('hr-leave')}>
          <span className="crm-kpi-label">Leave Requests</span>
          <span className="crm-kpi-value">{visibleLeaves.length}</span>
          <span className="crm-kpi-meta">{pendingLeavesCount} pending approval →</span>
        </div>
        <div className="crm-kpi-card" onClick={() => onNavigate?.('hr-holidays')}>
          <span className="crm-kpi-label">Holidays</span>
          <span className="crm-kpi-value">{HOLIDAYS_LIST.length}</span>
          <span className="crm-kpi-meta">View holiday calendar →</span>
        </div>
      </div>

      <div className="crm-dashboard-grid">
        <div className="crm-card">
          <div className="crm-card-header">
            <h3 className="crm-card-title">Team Members</h3>
            <button type="button" className="crm-link-btn" onClick={() => onNavigate?.('hr-employees')}>View Directory</button>
          </div>
          <div className="crm-table-scroll">
            <table className="crm-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Role</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan="3" style={{ textAlign: 'center', padding: '1.5rem', color: '#94a3b8' }}>Loading...</td></tr>
                ) : (
                  users.slice(0, 6).map((u) => (
                    <tr key={u.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{getDisplayName(u)}</div>
                        <div style={{ fontSize: '11px', color: '#64748b' }}>{u.designation || u.email || ''}</div>
                      </td>
                      <td><span className="crm-pill-badge slate">{u.role || 'Employee'}</span></td>
                      <td><span className={`crm-pill-badge ${(u.status || 'Active') === 'Active' ? 'green' : 'red'}`}>{u.status || 'Active'}</span></td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="crm-card">
          <div className="crm-card-header">
            <h3 className="crm-card-title">Upcoming Holidays</h3>
            <button type="button" className="crm-link-btn" onClick={() => onNavigate?.('hr-holidays')}>View All</button>
          </div>
          <div className="crm-card-body">
            <div className="crm-timeline">
              {HOLIDAYS_LIST.slice(0, 4).map((h) => (
                <div key={h.date} className="crm-timeline-item">
                  <div className="crm-timeline-top">
                    <span className="crm-timeline-subject">{h.name}</span>
                    <span className="crm-timeline-date">
                      {new Date(h.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
                    </span>
                  </div>
                  <div className="crm-timeline-desc">{h.type}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
