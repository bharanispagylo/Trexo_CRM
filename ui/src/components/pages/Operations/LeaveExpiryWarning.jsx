import React from 'react';
import { formatDate } from '../Administration/LeaveHistoryTable';
import './Leaves.css';

const LEAVE_NAMES = { 'Sick Leave': 'Medical Leave' }; // The balance cards call it Medical Leave

// Lists leave that will be lost within the next 2 months. The API works out what to warn about.
export default function LeaveExpiryWarning({ warnings }) {
  if (!warnings?.length) return null;
  return (
    <div className="lv-expiry-warning" role="status">
      <strong>Leave expiring soon</strong>
      <ul>
        {warnings.map(({ leaveType, days, date, reason }) => (
          <li key={`${leaveType}-${date}-${reason}`}>
            {days} {days === 1 ? 'day' : 'days'} of {LEAVE_NAMES[leaveType] || leaveType}: use by {formatDate(date)}
            {reason === 'carryover' && ' (over the year-end carry-over limit)'}
          </li>
        ))}
      </ul>
    </div>
  );
}
