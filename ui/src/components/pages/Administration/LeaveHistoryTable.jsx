import React, { useState } from 'react';
import './LeaveAssignment.css';

const PAGE_SIZE = 50;

const ENTRY_LABELS = {
  Accrual: 'Monthly accrual',
  Reversal: 'Accrual reversed',
  Manual: 'Manual assignment',
  'Bring Forward': 'Bring forward edit',
  'Rule Change': 'Accrual setup',
  'Leave Taken': 'Leave taken'
};

export const formatDate = (value) => {
  if (!value || !/^\d{4}-\d{2}-\d{2}/.test(value)) return '—';
  const [y, m, d] = value.slice(0, 10).split('-');
  return `${d}-${m}-${y}`;
};

const formatPeriod = (entry) => {
  if (!entry.period) return formatDate(entry.effectiveDate);
  const [y, m] = entry.period.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
};

// Read-only list of leave assignment history entries (shared by the admin page and the employee's own view)
export default function LeaveHistoryTable({ entries, showEmployee = false, emptyText = 'No leave assignments recorded yet.' }) {
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  if (entries.length === 0) return <p className="la-empty">{emptyText}</p>;

  return (
    <>
      <div className="la-table-wrap">
        <table className="la-table">
          <thead>
            <tr>
              {showEmployee && <th>Employee</th>}
              <th>For</th>
              <th>Source</th>
              <th>Leave Type</th>
              <th className="la-num">Days</th>
              <th>Rule</th>
              <th>Details</th>
              <th>Assigned By</th>
              <th>Recorded On</th>
            </tr>
          </thead>
          <tbody>
            {entries.slice(0, visibleCount).map(entry => (
              <tr key={entry.id}>
                {showEmployee && <td className="la-strong">{entry.userName}</td>}
                <td className="la-nowrap">{formatPeriod(entry)}</td>
                <td><span className={`la-source ${entry.source === 'Auto' ? 'la-source-auto' : 'la-source-manual'}`}>{entry.source}</span></td>
                <td className="la-nowrap">{entry.leaveType || '—'}</td>
                <td className={`la-num la-strong ${entry.days < 0 ? 'la-negative' : ''}`}>
                  {entry.entryType === 'Rule Change' ? '—' : `${entry.days > 0 ? '+' : ''}${entry.days}`}
                </td>
                <td>{entry.ruleName || '—'}</td>
                <td className="la-details">
                  {ENTRY_LABELS[entry.entryType] || entry.entryType}
                  {entry.remarks && entry.entryType !== 'Accrual' && <small>{entry.remarks}</small>}
                </td>
                <td>{entry.assignedBy}</td>
                <td className="la-nowrap">{new Date(entry.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {entries.length > visibleCount && (
        <button type="button" className="la-btn la-show-more" onClick={() => setVisibleCount(count => count + PAGE_SIZE)}>
          Show more ({entries.length - visibleCount} remaining)
        </button>
      )}
    </>
  );
}
