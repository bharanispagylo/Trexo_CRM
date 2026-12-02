import React, { useState, useMemo } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';

// Helper to count working days excluding Saturdays and Sundays
export function calculateWorkingDays(startDateStr, endDateStr, dayType = 'Full Day') {
  if (!startDateStr || !endDateStr) return 0;
  const start = new Date(startDateStr);
  const end = new Date(endDateStr);
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) return 0;

  if (dayType === 'First Half' || dayType === 'Second Half') {
    return 0.5;
  }

  let count = 0;
  const cur = new Date(start);
  while (cur <= end) {
    const day = cur.getDay();
    // 0 = Sunday, 6 = Saturday
    if (day !== 0 && day !== 6) {
      count++;
    }
    cur.setDate(cur.getDate() + 1);
  }
  return count;
}

export default function ApplyLeaveModal({
  isOpen,
  onClose,
  currentUser,
  usersList = [],
  balances = [],
  onLeaveApplied,
  initialUserId
}) {
  const { alert, confirm } = useAlert();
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

  // Find balance for target user
  const userBalance = useMemo(() => {
    if (!balances || balances.length === 0) return null;
    return balances.find(b => b.userId === selectedUserId) || null;
  }, [balances, selectedUserId]);

  // Computed total working days
  const totalDays = useMemo(() => {
    return calculateWorkingDays(startDate, endDate, dayType);
  }, [startDate, endDate, dayType]);

  if (!isOpen) return null;

  const submitLeaveRequest = async () => {
    setIsSubmitting(true);
    try {
      const payload = {
        userId: selectedUserId,
        userName: targetUser?.fullName || `${targetUser?.firstName || ''} ${targetUser?.lastName || ''}`.trim() || targetUser?.name || 'Employee',
        userEmail: targetUser?.email || '',
        leaveType,
        startDate,
        endDate,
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
    if (!startDate || !endDate) {
      alert('Please select both Start Date and End Date.', 'warning', 'Missing Dates');
      return;
    }

    if (new Date(startDate) > new Date(endDate)) {
      alert('Start date cannot be after end date.', 'error', 'Invalid Date Range');
      return;
    }

    if (totalDays <= 0) {
      alert('The selected range falls entirely on weekends (Saturday / Sunday). No leave days required!', 'info', 'Weekend Dates');
      return;
    }

    if (!reason.trim()) {
      alert('Please provide a reason for the leave.', 'warning', 'Reason Required');
      return;
    }

    // Check balance warning via in-app popup modal
    if (userBalance) {
      let balanceLeft = 0;
      if (leaveType === 'Casual Leave') balanceLeft = userBalance.casualLeave?.balance || 0;
      else if (leaveType === 'Medical Leave') balanceLeft = userBalance.medicalLeave?.balance || 0;
      else if (leaveType === 'Comp Off') balanceLeft = userBalance.compOff?.balance || 0;

      if (leaveType !== 'Loss of Pay' && totalDays > balanceLeft) {
        confirm(
          `Requested days (${totalDays}) exceed your available ${leaveType} balance (${balanceLeft} remaining). Excess days will be counted under Loss of Pay (LOP). Do you wish to proceed?`,
          () => { submitLeaveRequest(); },
          'Exceeds Available Leave Balance'
        );
        return;
      }
    }

    await submitLeaveRequest();
  };

  return (
    <div className="lv-modal-backdrop" onClick={onClose}>
      <div className="lv-modal-card" onClick={e => e.stopPropagation()}>
        <div className="lv-modal-header">
          <div className="lv-modal-title-group">
            <div className="lv-modal-icon">🌴</div>
            <div>
              <h3>Apply for Leave</h3>
            </div>
          </div>
          <button className="lv-modal-close-btn" onClick={onClose} title="Close">✕</button>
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
                  Casual: <strong>{userBalance.casualLeave?.balance ?? 12}</strong> / {userBalance.casualLeave?.total ?? 12} left
                </span>
                <span className={`lv-pill ${leaveType === 'Medical Leave' ? 'active' : ''}`}>
                  Medical: <strong>{userBalance.medicalLeave?.balance ?? 12}</strong> / {userBalance.medicalLeave?.total ?? 12} left
                </span>
                <span className={`lv-pill ${leaveType === 'Comp Off' ? 'active' : ''}`}>
                  Comp Off: <strong>{userBalance.compOff?.balance ?? userBalance.compOff?.total ?? 0}</strong> left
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
              <option value="Medical Leave">🏥 Medical Leave (ML)</option>
              <option value="Comp Off">⭐ Comp Off (Compensatory Off)</option>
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
                  setStartDate(e.target.value);
                  if (!endDate || e.target.value > endDate) {
                    setEndDate(e.target.value);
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
                value={endDate}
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
                onChange={e => setDayType(e.target.value)}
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
