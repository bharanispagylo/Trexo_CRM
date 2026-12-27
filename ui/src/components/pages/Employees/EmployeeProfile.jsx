import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import LeaveHistoryTable from '../Administration/LeaveHistoryTable';
import LeaveExpiryWarning from '../Operations/LeaveExpiryWarning';
import EmployeeDocuments from './EmployeeDocuments';
import MyDocuments from './MyDocuments';
import { Checklist, ExitPanel } from './EmployeeLifecycle';
import EmployeeAccount from './EmployeeAccount';
import { OfferPanel } from './ProspectiveEmployee';
import { Avatar, EditableTab, FieldInputs, FieldValues, PERSONAL_SECTIONS, StatusBadge, formatDate, getJobFields, getStatus } from './employeeShared';

const HISTORY_SECTIONS = [
  {
    name: 'education', title: 'Education', addLabel: '+ Add education',
    fields: [
      { name: 'degree', label: 'Degree or course', maxLength: 150 }, { name: 'institution', label: 'Institution', maxLength: 150 },
      { name: 'year', label: 'Year of passing', maxLength: 10 }, { name: 'grade', label: 'Grade or %', maxLength: 20 }
    ]
  },
  {
    name: 'experience', title: 'Previous experience', addLabel: '+ Add experience',
    fields: [
      { name: 'company', label: 'Company', maxLength: 150 }, { name: 'title', label: 'Job title', maxLength: 150 },
      { name: 'from', label: 'From', type: 'month' }, { name: 'to', label: 'To', type: 'month' },
      { name: 'description', label: 'Responsibilities', type: 'textarea', wide: true, maxLength: 1000 }
    ]
  }
];

const pickFields = (employee, names) => Object.fromEntries(names.map(n => [n, employee[n] ?? '']));

function HistoryTab({ employee, canEdit, onSave }) {
  return (
    <EditableTab canEdit={canEdit} initial={{ education: employee.education, experience: employee.experience }} onSave={onSave}>
      {(draft, change) => HISTORY_SECTIONS.map(section => {
        const rows = (draft || employee)[section.name] || [];
        const setRows = (next) => change(section.name, next);
        return (
          <section key={section.name} className="emp-card emp-section">
            <h3>{section.title}</h3>
            {rows.length === 0 && <p className="emp-hint">Nothing added yet.</p>}
            {rows.map((row, index) => (
              <div key={index} className="emp-history-row">
                {draft ? (
                  <>
                    <FieldInputs fields={section.fields} values={row} idPrefix={`${section.name}-${index}`} onChange={(name, value) => setRows(rows.map((r, i) => (i === index ? { ...r, [name]: value } : r)))} />
                    <button type="button" className="emp-link emp-link-danger" onClick={() => setRows(rows.filter((_, i) => i !== index))}>Remove</button>
                  </>
                ) : <FieldValues fields={section.fields} values={row} />}
              </div>
            ))}
            {draft && rows.length < 20 && <button type="button" className="emp-btn" onClick={() => setRows([...rows, {}])}>{section.addLabel}</button>}
          </section>
        );
      })}
    </EditableTab>
  );
}

// Loads a read-only tab, and reloads it when its data changes elsewhere
function useTabData(route, isActive, watch) {
  const [state, setState] = useState({ route: '', data: null, error: '' });
  const load = useCallback(async () => {
    try {
      const data = await api.get(route);
      setState({ route, data, error: '' });
    } catch (error) {
      setState({ route, data: null, error: error.message });
    }
  }, [route]);
  useEffect(() => { load(); }, [load]);
  useAutoRefresh(load, isActive, watch);
  return state.route === route ? state : { data: null, error: '' };
}

const TabMessage = ({ error }) => <div className="emp-card emp-empty">{error ? `Could not load this: ${error}` : 'Loading...'}</div>;

function SimpleTable({ headers, rows, empty }) {
  return (
    <div className="emp-card emp-table-wrap">
      <table className="emp-table">
        <thead><tr>{headers.map(h => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={headers.length} className="emp-empty">{empty}</td></tr>}
          {rows.map(({ id, cells }) => <tr key={id}>{cells.map((cell, i) => <td key={i}>{cell || '—'}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

// Approved leave, in the same shape as the leave history entries
const toTakenEntry = (request) => ({
  id: request.id,
  source: 'Leave',
  entryType: 'Leave Taken',
  leaveType: request.leaveType,
  days: -request.totalDays,
  effectiveDate: request.startDate,
  remarks: [request.endDate > request.startDate && `Until ${formatDate(request.endDate)}`, request.reason].filter(Boolean).join(' · '),
  assignedBy: request.actionBy || '—',
  createdAt: request.actionDate || request.appliedOn
});

function LeaveTab({ employeeId, isActive }) {
  const [view, setView] = useState('requests'); // 'requests' | 'history'
  const { data, error } = useTabData(`/hr/employees/${employeeId}/leave`, isActive, ['/leaves']);
  const history = useMemo(() => (data ? [
    ...data.history,
    ...data.requests.filter(r => r.status === 'Approved').map(toTakenEntry)
  ].sort((a, b) => (b.effectiveDate || '').localeCompare(a.effectiveDate || '')) : []), [data]);
  if (!data) return <TabMessage error={error} />;

  const { year, casualLeave: cl, medicalLeave: sl, compOff } = data;
  const add = (a, b) => Math.round((a + b) * 100) / 100;
  const summary = [
    ['Accrued', [
      ['Carried over', add(cl.carriedOver, sl.carriedOver), `CL ${cl.carriedOver} · SL ${sl.carriedOver}`],
      ['Accrued till date', add(add(cl.accrued, sl.accrued), compOff.accrued), `CL ${cl.accrued} · SL ${sl.accrued} · Comp-Off ${compOff.accrued}`]
    ]],
    ['Used', [
      ['Used CL', cl.used],
      ['Used SL', sl.used]
    ]],
    ['Balance', [
      ['Total leave balance', add(add(cl.balance, sl.balance), compOff.balance), `CL ${cl.balance} · SL ${sl.balance} · Comp-Off ${compOff.balance}`, true]
    ]]
  ];

  return (
    <>
      <LeaveExpiryWarning warnings={data.expiryWarnings} />
      <div className="emp-leave-groups" role="group" aria-label={`Leave summary for ${year}`}>
        {summary.map(([group, cards]) => (
          <section key={group} className="emp-leave-group">
            <h3>{group}</h3>
            <div className="emp-leave-summary">
              {cards.map(([label, days, note, highlight]) => (
                <div key={label} className={`emp-card emp-stat${highlight ? ' highlight' : ''}`}>
                  <span>{label}</span>
                  <strong>{days}</strong>
                  {note && <span>{note}</span>}
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
      <div className="emp-tabs">
        {[['requests', 'Requests'], ['history', 'History']].map(([id, label]) => (
          <button key={id} type="button" className={`emp-tab${id === view ? ' selected' : ''}`} aria-current={id === view ? 'page' : undefined} onClick={() => setView(id)}>{label}</button>
        ))}
      </div>
      {view === 'requests' ? (
        <SimpleTable
          headers={['Type', 'From', 'To', 'Days', 'Status', 'Reason']}
          empty="No leave requests."
          rows={data.requests.map(r => ({ id: r.id, cells: [r.leaveType, formatDate(r.startDate), formatDate(r.endDate), r.totalDays, <StatusBadge status={r.status} />, r.reason] }))}
        />
      ) : <div className="emp-card"><LeaveHistoryTable entries={history} emptyText="No leave history yet." /></div>}
    </>
  );
}

function AttendanceTab({ employeeId, isActive }) {
  const now = new Date();
  const [month, setMonth] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
  const { data, error } = useTabData(`/hr/employees/${employeeId}/attendance?month=${month}`, isActive, ['/attendance']);
  return (
    <>
      <div className="emp-tab-actions">
        <input type="month" className="emp-input" aria-label="Month" value={month} onChange={e => e.target.value && setMonth(e.target.value)} />
      </div>
      {data ? (
        <SimpleTable
          headers={['Date', 'In', 'Out', 'Hours', 'Status']}
          empty="No attendance recorded for this month."
          rows={data.records.map(r => ({ id: r.id, cells: [formatDate(r.date.slice(0, 10)), r.checkIn, r.checkOut, r.totalWorkingHrs, r.status] }))}
        />
      ) : <TabMessage error={error} />}
    </>
  );
}

// portal: the onboarding screen of a new employee, who sees only what onboarding needs. onLoaded gets each fresh copy.
export default function EmployeeProfile({ employeeId, lists, people, selfId, isAdmin, isActive, onBack, initialTab = '', portal = false, onLoaded, onOpenPolicy }) {
  const { alert, confirm } = useAlert();
  const [employee, setEmployee] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState(initialTab);
  const base = `/hr/employees/${employeeId}`;

  const load = useCallback(async () => {
    try {
      setEmployee(await api.get(base));
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, [base]);

  useEffect(() => { load(); }, [load]);
  useAutoRefresh(load, isActive, ['/hr', '/users', '/leaves']);
  useEffect(() => { if (employee) onLoaded?.(employee); }, [employee, onLoaded]);

  const back = onBack && <button type="button" className="emp-btn" onClick={onBack}>← Back</button>;
  if (!employee) return <>{back}<TabMessage error={error} /></>;

  const { access } = employee;
  const canEdit = access === 'full';
  const status = getStatus(employee);
  const onboarding = (employee.checklist || []).filter(c => c.process === 'onboarding');
  const jobFields = getJobFields(lists, people, employeeId);
  // Only Admins can look up managers by id, so everyone else reads the name the server sends
  const jobValues = { ...employee, managerId: employee.manager, departmentId: employee.department };

  const save = async (changes) => setEmployee(await api.put(base, changes));
  // Runs an onboarding or exit action. Returns whether it worked.
  const act = async (method, path, body, message) => {
    try {
      setEmployee(await api[method](`${base}${path}`, body));
      if (message) alert(message, 'success');
      return true;
    } catch (err) {
      alert(err.message, 'error', 'Not Done');
      return false;
    }
  };

  const approve = async () => {
    try {
      await api.put(`/users/${employeeId}`, { status: 'Active' });
      await load();
      alert(`${employee.name} can now sign in.`, 'success');
    } catch (err) {
      alert(err.message, 'error', 'Not Approved');
    }
  };

  const isOnboarding = employee.lifecycle === 'Onboarding';
  const isProspective = employee.lifecycle === 'Prospective';
  const showExit = access === 'full' && !isProspective && (['Exiting', 'Exited'].includes(employee.lifecycle) || (canEdit && employeeId !== selfId && status !== 'Pending'));
  // Not joined yet: no job, leave or attendance until they are converted to an employee
  const tabs = portal ? [
    isOnboarding && ['onboarding', 'Onboarding'], ['documents', 'Documents'], ['personal', 'Personal']
  ].filter(Boolean) : isProspective ? [
    access === 'full' && ['offer', 'Offer & Joining'],
    ['personal', 'Personal'], ['documents', 'Documents'],
    access === 'full' && ['account', 'Account']
  ].filter(Boolean) : [
    isOnboarding && access !== 'team' && ['onboarding', 'Onboarding'],
    ['job', 'Job'],
    ...(access === 'team' ? [] : [
      ['personal', 'Personal'], ['history', 'Education & Experience'], ['documents', 'Documents'], ['leave', 'Leave'], ['attendance', 'Attendance']
    ]),
    access === 'full' && ['account', 'Account'],
    showExit && ['exit', 'Exit']
  ].filter(Boolean);
  const currentTab = tabs.some(([id]) => id === tab) ? tab : tabs[0][0];

  return (
    <>
      <header className="emp-card emp-profile-header">
        <Avatar employee={employee} large />
        <div className="emp-profile-title">
          <h2>{employee.name} <StatusBadge status={status} /></h2>
          <p>{[employee.designation, employee.department, employee.empId].filter(Boolean).join(' · ') || 'No job details yet'}</p>
          <p>{[employee.email, employee.phone].filter(Boolean).join(' · ')}</p>
        </div>
        {canEdit && status === 'Active' && (
          <button type="button" className="emp-btn" onClick={() => confirm(`Start onboarding for ${employee.name}? They get a new onboarding checklist.`, () => act('post', '/onboarding', {}, 'Onboarding started.'), 'Start Onboarding')}>Start Onboarding</button>
        )}
        {back}
      </header>

      {canEdit && status === 'Pending' && (
        <section className="emp-card emp-section emp-approval">
          <p>{employee.name} signed up and cannot sign in until you approve the account. To turn it down, delete it on the Account tab.</p>
          <button type="button" className="emp-btn emp-btn-primary" onClick={approve}>Approve</button>
        </section>
      )}

      <div className="emp-tabs">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" className={`emp-tab${id === currentTab ? ' selected' : ''}`} aria-current={id === currentTab ? 'page' : undefined} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>

      {currentTab === 'offer' && (
        <OfferPanel employee={employee} lists={lists} people={people} isActive={isActive} onConverted={converted => { setEmployee(converted); setTab('onboarding'); }} />
      )}

      {currentTab === 'onboarding' && (
        <section className="emp-card emp-section">
          <h3>Onboarding checklist</h3>
          <Checklist items={onboarding} process="onboarding" canEdit={canEdit} isSelf={employeeId === selfId} employeeId={employeeId} act={act} onChanged={load} onOpenTab={setTab} onOpenPolicy={onOpenPolicy} />
          {canEdit && (
            <div className="emp-form-actions">
              <button type="button" className="emp-btn emp-btn-primary" disabled={onboarding.some(c => !c.isDone)} onClick={() => act('post', '/onboarding/complete', {}, `${employee.name} is now active.`)}>Finish Onboarding</button>
            </div>
          )}
        </section>
      )}

      {currentTab === 'job' && (
        <EditableTab canEdit={canEdit} initial={pickFields(employee, jobFields.map(f => f.name))} onSave={save}>
          {(draft, change) => (
            <section className="emp-card emp-section">
              <h3>Job details</h3>
              {draft ? <FieldInputs fields={jobFields} values={draft} onChange={change} /> : <FieldValues fields={jobFields} values={jobValues} />}
            </section>
          )}
        </EditableTab>
      )}

      {currentTab === 'personal' && (
        <EditableTab canEdit={canEdit} initial={pickFields(employee, PERSONAL_SECTIONS.flatMap(s => s.fields.map(f => f.name)))} onSave={save}>
          {(draft, change) => PERSONAL_SECTIONS.map(section => (
            <section key={section.title} className="emp-card emp-section">
              <h3>{section.title}</h3>
              {draft ? <FieldInputs fields={section.fields} values={draft} onChange={change} /> : <FieldValues fields={section.fields} values={employee} />}
            </section>
          ))}
        </EditableTab>
      )}

      {currentTab === 'history' && <HistoryTab employee={employee} canEdit={canEdit} onSave={save} />}
      {currentTab === 'documents' && (isAdmin
        ? <EmployeeDocuments employeeId={employeeId} isActive={isActive} />
        : <MyDocuments isActive={isActive} />)}
      {currentTab === 'leave' && <LeaveTab employeeId={employeeId} isActive={isActive} />}
      {currentTab === 'attendance' && <AttendanceTab employeeId={employeeId} isActive={isActive} />}
      {currentTab === 'account' && <EmployeeAccount employee={employee} people={people} selfId={selfId} onSaved={load} onDeleted={onBack} />}
      {currentTab === 'exit' && <ExitPanel employee={employee} lists={lists} people={people} canEdit={canEdit && employeeId !== selfId} isAdmin={isAdmin} act={act} />}
    </>
  );
}
