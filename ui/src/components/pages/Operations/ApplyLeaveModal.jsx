import React, { useState, useMemo } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';

// Helper to count working days excluding Saturdays, Sundays (unless marked working day), and company holidays
export function calculateWorkingDays(startDateStr, endDateStr, dayType = 'Full Day', holidays = []) {
  if (!startDateStr) return 0;
  const effectiveEndStr = (dayType === 'First Half' || dayType === 'Second Half') ? startDateStr : endDateStr;
  if (!effectiveEndStr) return 0;

  const start = new Date(`${startDateStr}T00:00:00`);
  const end = new Date(`${effectiveEndStr}T00:00:00`);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) return 0;

  const holidayMap = new Map();
  (holidays || []).forEach(h => {
    if (h?.date) holidayMap.set(h.date, h);
  });

  let count = 0;
  const cur = new Date(start);
  while (cur <= end) {
    const y = cur.getFullYear();
    const m = String(cur.getMonth() + 1).padStart(2, '0');
    const d = String(cur.getDate()).padStart(2, '0');
    const dateKey = `${y}-${m}-${d}`;
    const hol = holidayMap.get(dateKey);
    const day = cur.getDay();

    if (hol && hol.isWorkingDay) {
      count++;
    } else if (hol && hol.isLeave !== false) {
      // Declared holiday -> not counted
    } else if (day !== 0 && day !== 6) {
      count++;
    }
    cur.setDate(cur.getDate() + 1);
  }

  if (dayType === 'First Half' || dayType === 'Second Half') {
    return count > 0 ? 0.5 : 0;
  }
  return count;
}

export default function ApplyLeaveModal({
  isOpen,
  onClose,
  currentUser,
  usersList = [],
  balances = [],
  leaves = [],
  holidays = [],
  onLeaveApplied,
  initialUserId
}) {
  const { alert } = useAlert();
  const isAdmin = currentUser?.role?.toLowerCase() === 'admin';

  // Target employee (Admin can apply on behalf of any employee)
  const [selectedUserId, setSelectedUserId] = useState(initialUserId || currentUser?.id || '');
  const [leaveType, setLeaveType] = useState('Casual Leave');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [dayType, setDayType] = useState('Full Day'); // 'Full Day' | 'First Half' | 'Second Half'
  const [reason, setReason] = useState('');
  const [contactNo, setContactNo] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // If initialUserId changes, update selectedUserId
  React.useEffect(() => {
    if (initialUserId) setSelectedUserId(initialUserId);
    else if (currentUser?.id) setSelectedUserId(currentUser.id);
  }, [initialUserId, currentUser]);

  // Find target user details
  const targetUser = useMemo(() => {
    if (usersList && usersList.length > 0) {
      const match = usersList.find(u => u.id === selectedUserId);
      if (match) return match;
    }
    return currentUser;
  }, [usersList, selectedUserId, currentUser]);

  // Find balance for target user + deduct any Pending leaves of same category
  const userBalance = useMemo(() => {
    if (!balances || balances.length === 0) return null;
    return balances.find(b => b.userId === selectedUserId) || null;
  }, [balances, selectedUserId]);

  const availableByCategory = useMemo(() => {
    const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
    const currentYear = String(startDate ? startDate.slice(0, 4) : new Date().getFullYear());
    const userPending = (leaves || []).filter(l =>
      (l.userId === selectedUserId) &&
      (l.status || '').toLowerCase() === 'pending' &&
      (!l.startDate || l.startDate.startsWith(currentYear))
    );

    const pendingCasual = userPending.reduce((s, l) => {
      const tl = (l.leaveType || '').toLowerCase();
      return tl.includes('casual') ? s + (parseFloat(l.totalDays) || 0) : s;
    }, 0);

    const pendingSick = userPending.reduce((s, l) => {
      const tl = (l.leaveType || '').toLowerCase();
      return (tl.includes('medical') || tl.includes('sick')) ? s + (parseFloat(l.totalDays) || 0) : s;
    }, 0);

    const pendingCompOff = userPending.reduce((s, l) =>
      (l.leaveType || '').toLowerCase().includes('comp') ? s + (parseFloat(l.totalDays) || 0) : s, 0);

    const rawCL = userBalance?.casualLeave?.balance ?? 0;
    const rawSL = userBalance?.medicalLeave?.balance ?? 0;
    return {
      casual: Math.max(0, round2(rawCL - pendingCasual)),
      sick: Math.max(0, round2(rawSL - pendingSick)),
      compOff: Math.max(0, round2((userBalance?.compOff?.balance ?? 0) - pendingCompOff))
    };
  }, [userBalance, leaves, selectedUserId, startDate]);

  // Computed total working days
  const totalDays = useMemo(() => {
    return calculateWorkingDays(startDate, endDate, dayType, holidays);
  }, [startDate, endDate, dayType, holidays]);

  if (!isOpen) return null;

  const isHalfDay = dayType === 'First Half' || dayType === 'Second Half';
  const effectiveEndDate = isHalfDay ? startDate : endDate;

  const submitLeaveRequest = async () => {
    setIsSubmitting(true);
    try {
      const payload = {
        userId: selectedUserId,
        userName: targetUser?.fullName || `${targetUser?.firstName || ''} ${targetUser?.lastName || ''}`.trim() || targetUser?.name || 'Employee',
        userEmail: targetUser?.email || '',
        leaveType,
        startDate,
        endDate: effectiveEndDate,
        dayType,
        totalDays,
        reason: contactNo ? `${reason.trim()} (Contact: ${contactNo.trim()})` : reason.trim(),
        status: isAdmin && selectedUserId !== currentUser?.id ? 'Approved' : 'Pending',
        actionBy: isAdmin && selectedUserId !== currentUser?.id ? (currentUser?.fullName || 'Admin') : null
      };

      await api.post('/leaves', payload);
      alert(
        payload.status === 'Approved'
          ? `Leave approved and recorded for ${payload.userName} (${totalDays} day${totalDays > 1 ? 's' : ''})!`
          : `Leave request submitted successfully! Your Team Lead / Admin will review it.`,
        'success',
        payload.status === 'Approved' ? 'Leave Approved' : 'Request Submitted'
      );

      if (onLeaveApplied) onLeaveApplied();
      onClose();
      // Reset fields
      setStartDate('');
      setEndDate('');
      setReason('');
      setContactNo('');
      setDayType('Full Day');
    } catch (err) {
      alert('Failed to submit leave: ' + (err.message || err), 'error', 'Error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!startDate || !effectiveEndDate) {
      alert('Please select both Start Date and End Date.', 'warning', 'Missing Dates');
      return;
    }

    if (new Date(startDate) > new Date(effectiveEndDate)) {
      alert('Start date cannot be after end date.', 'error', 'Invalid Date Range');
      return;
    }

    if (totalDays <= 0) {
      alert('The selected range falls entirely on non-working days / holidays. No leave days required!', 'info', 'Non-Working Dates');
      return;
    }

    if (!reason.trim()) {
      alert('Please provide a reason for the leave.', 'warning', 'Reason Required');
      return;
    }

    const typeLower = leaveType.toLowerCase();
    const isCompOff = typeLower.includes('comp');
    if (typeLower.includes('casual') || typeLower.includes('sick') || typeLower.includes('medical') || isCompOff) {
      const available = isCompOff ? availableByCategory.compOff : typeLower.includes('casual') ? availableByCategory.casual : availableByCategory.sick;
      if (totalDays > available) {
        alert(
          `Insufficient ${leaveType} balance. Available: ${available} day(s), Requested: ${totalDays} day(s). Please reduce days or apply under Loss of Pay (LOP).`,
          'error',
          'Insufficient Leave Balance'
        );
        return;
      }
    }

    await submitLeaveRequest();
  };

  return (
    <div className="lv-page-form-wrap">
      <div className="lv-page-form-card">
        <div className="lv-modal-header">
          <div className="lv-modal-title-group">
            <div className="lv-modal-icon">🌴</div>
            <div>
              <h3>Apply for Leave</h3>
            </div>
          </div>
          <button type="button" className="lv-page-back-btn" onClick={onClose}>
            ← Back
          </button>
        </div>

        <form onSubmit={handleSubmit} className="lv-modal-form">
          {/* Admin: Employee Selection */}
          {isAdmin && usersList && usersList.length > 0 && (
            <div className="lv-form-group">
              <label>Applying For Employee <span className="lv-req">*</span></label>
              <select
                className="lv-input"
                value={selectedUserId}
                onChange={e => setSelectedUserId(e.target.value)}
              >
                {usersList.map(u => (
                  <option key={u.id} value={u.id}>
                    {u.fullName || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email} ({u.role || 'Employee'})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Current Balance Mini Bar */}
          {userBalance && (
            <div className="lv-balance-preview-box">
              <div className="lv-balance-preview-title">
                Available Leave Balances for <strong>{userBalance.userName}</strong>:
              </div>
              <div className="lv-balance-pills">
                <span className={`lv-pill ${leaveType === 'Casual Leave' ? 'active' : ''}`}>
                  Casual: <strong>{availableByCategory.casual}</strong> / {userBalance.casualLeave?.total ?? 0} left
                </span>
                <span className={`lv-pill ${(leaveType === 'Sick Leave' || leaveType === 'Medical Leave') ? 'active' : ''}`}>
                  Sick: <strong>{availableByCategory.sick}</strong> / {userBalance.medicalLeave?.total ?? 0} left
                </span>
                <span className={`lv-pill ${leaveType === 'Comp-Off Leave' ? 'active' : ''}`}>
                  Comp-Off: <strong>{availableByCategory.compOff}</strong> / {userBalance.compOff?.total ?? 0} left
                </span>
              </div>
            </div>
          )}

          {/* Leave Category Dropdown */}
          <div className="lv-form-group">
            <label>Leave Category <span className="lv-req">*</span></label>
            <select
              className="lv-input"
              value={leaveType}
              onChange={e => setLeaveType(e.target.value)}
              required
            >
              <option value="Casual Leave">🌴 Casual Leave (CL)</option>
              <option value="Sick Leave">🏥 Sick Leave (SL)</option>
              <option value="Comp-Off Leave">🔄 Comp-Off Leave</option>
              <option value="Loss of Pay">⏳ Loss of Pay (LOP)</option>
            </select>
          </div>

          {/* Dates & Day Type */}
          <div className="lv-form-row">
            <div className="lv-form-group">
              <label>From Date <span className="lv-req">*</span></label>
              <input
                type="date"
                className="lv-input"
                value={startDate}
                onChange={e => {
                  const val = e.target.value;
                  setStartDate(val);
                  if (isHalfDay || !endDate || val > endDate) {
                    setEndDate(val);
                  }
                }}
                required
              />
            </div>
            <div className="lv-form-group">
              <label>To Date <span className="lv-req">*</span></label>
              <input
                type="date"
                className="lv-input"
                min={startDate || undefined}
                value={effectiveEndDate}
                disabled={isHalfDay}
                onChange={e => setEndDate(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="lv-form-row">
            <div className="lv-form-group">
              <label>Duration / Day Type</label>
              <select
                className="lv-input"
                value={dayType}
                onChange={e => {
                  const nextType = e.target.value;
                  setDayType(nextType);
                  if ((nextType === 'First Half' || nextType === 'Second Half') && startDate) {
                    setEndDate(startDate);
                  }
                }}
              >
                <option value="Full Day">Full Day</option>
                <option value="First Half">First Half (Morning 09:30 AM - 01:30 PM)</option>
                <option value="Second Half">Second Half (Afternoon 02:00 PM - 06:30 PM)</option>
              </select>
            </div>

            {/* Calculated Days Display */}
            <div className="lv-form-group">
              <label>Calculated Working Days</label>
              <div className="lv-calc-days-badge">
                <span className="lv-calc-number">{totalDays}</span>
                <span className="lv-calc-label">{totalDays === 1 ? 'Working Day' : 'Working Days'} (Weekends excluded)</span>
              </div>
            </div>
          </div>

          {/* Reason */}
          <div className="lv-form-group">
            <label>Reason for Leave <span className="lv-req">*</span></label>
            <textarea
              className="lv-input lv-textarea"
              rows="3"
              placeholder="Enter reason for leave..."
              value={reason}
              onChange={e => setReason(e.target.value)}
              required
            />
          </div>

          {/* Footer Actions */}
          <div className="lv-modal-footer">
            <button type="button" className="lv-btn lv-btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="lv-btn lv-btn-primary" disabled={isSubmitting}>
              {isSubmitting ? 'Submitting...' : isAdmin && selectedUserId !== currentUser?.id ? 'Approve & Record Leave' : 'Submit Leave Request'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
