import React, { useRef, useState } from 'react';

const openPicker = (inputRef) => {
  const input = inputRef.current;
  if (!input) return;
  if (typeof input.showPicker === 'function') input.showPicker();
  else input.focus();
};

function DateField({ label, value, onChange }) {
  const inputRef = useRef(null);
  return (
    <div className="att-ind-field">
      <label>
        <span className="att-ind-label">{label}</span>
        <input ref={inputRef} type="date" className="att-ind-date" value={value} onChange={e => onChange(e.target.value)} required />
      </label>
      <button type="button" className="att-ind-calendar-btn" aria-label={`Choose ${label}`} onClick={() => openPicker(inputRef)}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <rect x="3" y="4" width="18" height="18" rx="2"></rect>
          <path d="M3 10h18M8 2v4M16 2v4M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01"></path>
        </svg>
      </button>
    </div>
  );
}

/**
 * Employee + date range search for the admin Attendance page.
 * employees: [{ value, label }]; search: the last applied { employeeId, fromDate, toDate }.
 */
export default function AttendanceIndividualSearch({ employees, search, onSearch }) {
  const [draft, setDraft] = useState(search);
  const index = employees.findIndex(e => e.value === draft.employeeId);

  // The arrows step through the employee list and show that employee straight away
  const step = (offset) => {
    const nextIndex = index === -1 ? (offset > 0 ? 0 : employees.length - 1) : index + offset;
    const next = { ...draft, employeeId: employees[nextIndex].value };
    if (onSearch(next)) setDraft(next);
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    onSearch(draft);
  };

  return (
    <form className="att-ind-search" onSubmit={handleSubmit}>
      <div className="att-ind-field att-ind-employee">
        <label>
          <span className="att-ind-label">Select Employee</span>
          <select value={draft.employeeId} onChange={e => setDraft({ ...draft, employeeId: e.target.value })} required>
            <option value=""></option>
            {employees.map(e => <option key={e.value} value={e.value}>{e.label}</option>)}
          </select>
        </label>
        {draft.employeeId && (
          <button type="button" className="att-ind-clear-btn" aria-label="Clear employee" onClick={() => setDraft({ ...draft, employeeId: '' })}>×</button>
        )}
      </div>

      <div className="att-ind-arrows">
        <button type="button" className="att-ind-round-btn" aria-label="Previous employee" disabled={employees.length === 0 || index === 0} onClick={() => step(-1)}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"></path></svg>
        </button>
        <button type="button" className="att-ind-round-btn" aria-label="Next employee" disabled={employees.length === 0 || index === employees.length - 1} onClick={() => step(1)}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"></path></svg>
        </button>
      </div>

      <DateField label="From Date" value={draft.fromDate} onChange={fromDate => setDraft({ ...draft, fromDate })} />
      <DateField label="To Date" value={draft.toDate} onChange={toDate => setDraft({ ...draft, toDate })} />

      <button type="submit" className="att-ind-round-btn att-ind-search-btn" aria-label="Search">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"></circle><path d="M20 20l-4.8-4.8"></path></svg>
      </button>
    </form>
  );
}
