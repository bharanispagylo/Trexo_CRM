import React, { useState } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';

const formatDay = (dateKey) =>
  new Date(`${dateKey}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });

const formatDays = (days) => `${days} ${days === 1 ? 'day' : 'days'}`;

const todayKey = () => new Date().toLocaleDateString('en-CA');

// The form an employee uses to ask for a comp-off. Saving refreshes the Leave page by itself.
export function CompOffRequestForm({ onClose }) {
  const { alert } = useAlert();
  const [form, setForm] = useState({ workDate: '', days: '1', reason: '' });
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/leaves/comp-off-requests', { ...form, days: Number(form.days) });
      alert('Comp-off request sent. The days are added once an Admin approves it.', 'success', 'Request Sent');
      onClose();
    } catch (error) {
      alert(error.message, 'error', 'Not Sent');
      setSaving(false);
    }
  };

  return (
    <div className="lv-page-form-wrap">
      <div className="lv-page-form-card" style={{ maxWidth: '520px' }}>
        <div className="lv-modal-header">
          <h3>Request Comp-Off</h3>
          <button type="button" className="lv-page-back-btn" onClick={onClose} disabled={saving}>← Back</button>
        </div>
        <form onSubmit={handleSubmit} className="lv-modal-form">
          <div className="lv-form-group">
            <label htmlFor="comp-off-date">Date Worked <span className="lv-req">*</span></label>
            <input id="comp-off-date" type="date" className="lv-input" max={todayKey()} value={form.workDate} onChange={e => setForm({ ...form, workDate: e.target.value })} required />
            <small style={{ color: '#64748b' }}>Must be a Sunday or a holiday in the Holiday Calendar. A comp-off expires 3 months after the date worked, not the date it is approved.</small>
          </div>
          <div className="lv-form-group">
            <label htmlFor="comp-off-days">Time Worked</label>
            <select id="comp-off-days" className="lv-input" value={form.days} onChange={e => setForm({ ...form, days: e.target.value })}>
              <option value="1">Full day (1 day)</option>
              <option value="0.5">Half day (0.5 day)</option>
            </select>
          </div>
          <div className="lv-form-group">
            <label htmlFor="comp-off-reason">Work Done <span className="lv-req">*</span></label>
            <textarea id="comp-off-reason" rows="3" className="lv-input" maxLength={500} value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })} required />
          </div>
          <div className="lv-modal-footer">
            <button type="button" className="lv-btn lv-btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className="lv-btn lv-btn-primary" disabled={saving}>{saving ? 'Sending...' : 'Send Request'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

// Lists comp-off requests: an employee's own ones, or everyone's with Approve and Reject (canReview)
export default function CompOffRequests({ requests, canReview = false }) {
  const { alert, confirm } = useAlert();
  const [status, setStatus] = useState(canReview ? 'Pending' : '');
  const [rejecting, setRejecting] = useState(null); // { request, reason }
  const [busyId, setBusyId] = useState('');

  const visible = requests.filter(r => !status || r.status === status);

  const run = async (request, action, message) => {
    setBusyId(request.id);
    try {
      await action();
      setRejecting(null);
      alert(message, 'success');
    } catch (error) {
      alert(error.message, 'error', 'Not Done');
    } finally {
      setBusyId('');
    }
  };

  const review = (request, body, message) =>
    run(request, () => api.put(`/leaves/comp-off-requests/${request.id}/status`, body), message);

  const handleCancel = (request) => confirm(
    `Cancel your comp-off request for ${formatDay(request.workDate)}?`,
    () => run(request, () => api.delete(`/leaves/comp-off-requests/${request.id}`), 'Comp-off request cancelled.'),
    'Cancel Comp-Off Request'
  );

  return (
    <div className="lv-section-card">
      <div className="lv-section-header">
        <h3>{canReview ? 'Comp-Off Requests' : 'My Comp-Off Requests'} ({visible.length})</h3>
        {canReview && (
          <select className="lv-select" aria-label="Filter comp-off requests by status" value={status} onChange={e => setStatus(e.target.value)}>
            <option value="">All Statuses</option>
            <option value="Pending">Pending</option>
            <option value="Approved">Approved</option>
            <option value="Rejected">Rejected</option>
          </select>
        )}
      </div>

      {rejecting && (
        <form
          className="lv-modal-form"
          onSubmit={e => {
            e.preventDefault();
            review(rejecting.request, { status: 'Rejected', rejectionReason: rejecting.reason }, 'Comp-off request rejected.');
          }}
        >
          <div className="lv-form-group">
            <label htmlFor="comp-off-reject-reason">Reason for rejecting {rejecting.request.userName}'s comp-off for {formatDay(rejecting.request.workDate)} (optional)</label>
            <textarea id="comp-off-reject-reason" rows="2" className="lv-input" maxLength={500} value={rejecting.reason} onChange={e => setRejecting({ ...rejecting, reason: e.target.value })} autoFocus />
          </div>
          <div className="lv-modal-footer">
            <button type="button" className="lv-btn lv-btn-secondary" onClick={() => setRejecting(null)} disabled={!!busyId}>Cancel</button>
            <button type="submit" className="lv-btn lv-btn-danger" disabled={!!busyId}>Reject Request</button>
          </div>
        </form>
      )}

      <div className="lv-table-wrapper">
        <table className="lv-table">
          <thead>
            <tr>
              {canReview && <th>Employee</th>}
              <th>Date Worked</th>
              <th>Days</th>
              <th>Work Done</th>
              <th>Use By</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr><td colSpan={canReview ? 7 : 6} style={{ textAlign: 'center', padding: '2rem 1rem', color: '#64748b' }}>No comp-off requests{status ? ' with this status' : ' yet'}.</td></tr>
            )}
            {visible.map(r => (
              <tr key={r.id}>
                {canReview && <td><div className="lv-user-name">{r.userName}</div></td>}
                <td style={{ whiteSpace: 'nowrap' }}>{formatDay(r.workDate)}</td>
                <td style={{ whiteSpace: 'nowrap' }}>{formatDays(r.days)}</td>
                <td style={{ maxWidth: '280px', color: '#475569', overflowWrap: 'anywhere' }}>
                  <div>{r.reason}</div>
                  {r.rejectionReason && <div style={{ fontSize: '0.75rem', color: '#dc2626', marginTop: '0.2rem' }}>Rejected: {r.rejectionReason}</div>}
                </td>
                <td style={{ whiteSpace: 'nowrap' }}>{r.status === 'Rejected' ? '—' : formatDay(r.expires)}</td>
                <td>
                  <span className={`lv-status-badge lv-status-${r.status.toLowerCase()}`}>{r.status}</span>
                  {r.actionBy && <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '0.25rem' }}>by {r.actionBy}</div>}
                </td>
                <td>
                  {r.status !== 'Pending' ? '—' : canReview ? (
                    <div style={{ display: 'flex', gap: '0.4rem' }}>
                      <button type="button" className="lv-btn lv-btn-success lv-btn-sm" disabled={busyId === r.id} onClick={() => review(r, { status: 'Approved' }, `${formatDays(r.days)} of comp-off added for ${r.userName}.`)}>Approve</button>
                      <button type="button" className="lv-btn lv-btn-danger lv-btn-sm" disabled={busyId === r.id} onClick={() => setRejecting({ request: r, reason: '' })}>Reject</button>
                    </div>
                  ) : (
                    <button type="button" className="lv-btn lv-btn-danger lv-btn-sm" disabled={busyId === r.id} onClick={() => handleCancel(r)}>Cancel</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
