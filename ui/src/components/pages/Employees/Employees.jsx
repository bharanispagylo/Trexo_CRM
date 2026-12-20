import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import { exportToXlsx } from '../../../utils/exportExcel';
import EmployeeProfile from './EmployeeProfile';
import NewEmployee from './NewEmployee';
import EmployeeSetup from './EmployeeSetup';
import { Avatar, StatusBadge, formatDate, getStatus, isHrUser } from './employeeShared';
import './Employees.css';

const STATUS_GROUPS = [
  { id: 'current', label: 'Current', matches: s => !['Exited', 'Inactive'].includes(s) },
  { id: 'onboarding', label: 'Onboarding', matches: s => s === 'Onboarding' },
  { id: 'exiting', label: 'Exiting', matches: s => s === 'Exiting' },
  { id: 'left', label: 'Exited or inactive', matches: s => ['Exited', 'Inactive'].includes(s) }
];

function DocumentProgress({ documents }) {
  if (!documents) return '—'; // Admins do not submit documents
  return (
    <>
      {documents.requiredUploadedCount} of {documents.requiredCount}
      {documents.pendingVerificationCount > 0 && <span className="emp-to-verify">{documents.pendingVerificationCount} to verify</span>}
    </>
  );
}

// documents: each employee's document progress by id, or null for anyone who may not see it
function Directory({ employees, documents, lists, isHr, onOpen, onAdd }) {
  const { alert } = useAlert();
  const [search, setSearch] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [groupId, setGroupId] = useState('current');
  const group = STATUS_GROUPS.find(g => g.id === groupId);

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    return employees.filter(e =>
      group.matches(getStatus(e)) &&
      (!departmentId || e.departmentId === departmentId) &&
      (!query || [e.name, e.empId, e.email, e.designation, e.manager].some(v => (v || '').toLowerCase().includes(query))));
  }, [employees, search, departmentId, group]);

  const handleExport = () => {
    if (visible.length === 0) return alert('There are no employees to export.');
    const headers = ['Employee ID', 'Name', 'Email', 'Phone', 'Department', 'Designation', 'Reports To', 'Employment Type', 'Work Location', 'Join Date', 'Status', 'Last Working Day'];
    exportToXlsx('Employees.xlsx', 'Employees', headers, visible.map(e => [
      e.empId, e.name, e.email, e.phone, e.department, e.designation, e.manager, e.employmentType, e.workLocation,
      formatDate(e.joinDate), getStatus(e), formatDate(e.lastWorkingDay)
    ]));
  };

  return (
    <>
      <div className="emp-toolbar">
        {isHr && (
          <div className="emp-chips" role="group" aria-label="Filter by status">
            {STATUS_GROUPS.map(g => (
              <button key={g.id} type="button" className={`emp-chip${g.id === groupId ? ' selected' : ''}`} aria-pressed={g.id === groupId} onClick={() => setGroupId(g.id)}>
                {g.label} ({employees.filter(e => g.matches(getStatus(e))).length})
              </button>
            ))}
          </div>
        )}
        <div className="emp-toolbar-actions">
          <input type="search" className="emp-input" aria-label="Search employees" placeholder="Search employees" value={search} onChange={e => setSearch(e.target.value)} />
          {isHr && (
            <>
              <select className="emp-input" aria-label="Filter by department" value={departmentId} onChange={e => setDepartmentId(e.target.value)}>
                <option value="">All departments</option>
                {lists.department.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              <button type="button" className="emp-btn" onClick={handleExport}>Export Excel</button>
              <button type="button" className="emp-btn emp-btn-primary" onClick={onAdd}>+ Add Employee</button>
            </>
          )}
        </div>
      </div>

      <div className="emp-card emp-table-wrap">
        <table className="emp-table">
          <thead>
            <tr><th>Employee</th><th>ID</th><th>Department</th><th>Designation</th><th>Reports to</th><th>Joined</th>{documents && <th>Documents</th>}<th>Status</th></tr>
          </thead>
          <tbody>
            {visible.length === 0 && <tr><td colSpan={documents ? 8 : 7} className="emp-empty">No employees match.</td></tr>}
            {visible.map(e => (
              <tr key={e.id} className="emp-row" onClick={() => onOpen(e.id)}>
                <td>
                  <div className="emp-person">
                    <Avatar employee={e} />
                    <button type="button" className="emp-link" onClick={event => { event.stopPropagation(); onOpen(e.id); }}>{e.name}</button>
                  </div>
                </td>
                <td>{e.empId || '—'}</td>
                <td>{e.department || '—'}</td>
                <td>{e.designation || '—'}</td>
                <td>{e.manager || '—'}</td>
                <td className="emp-nowrap">{formatDate(e.joinDate) || '—'}</td>
                {documents && <td className="emp-nowrap"><DocumentProgress documents={documents[e.id]} /></td>}
                <td><StatusBadge status={getStatus(e)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

// openRequest: { id, tab, seq, onBack } asks for one employee's record to be opened, e.g. from the Leave page
export default function Employees({ user, isActive = true, openRequest = null }) {
  const { alert } = useAlert();
  const isHr = isHrUser(user);
  const [data, setData] = useState(null); // { employees, selfId, isAdmin }
  const [lists, setLists] = useState(null);
  const [documents, setDocuments] = useState(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState(isHr ? 'directory' : 'self'); // 'directory' | 'setup' | 'self' for HR; 'self' | 'directory' for others
  const [openId, setOpenId] = useState(null);
  const [activeRequest, setActiveRequest] = useState(null); // The openRequest being shown, if any
  const [isAdding, setIsAdding] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      const [directory, allLists] = await Promise.all([api.get('/hr/employees'), api.get('/hr/lists')]);
      setData(directory);
      setLists(allLists);
      setFailed(false);
      if (directory.isAdmin) {
        // The directory still works without the document progress
        const progress = await api.get('/employee-documents/employees').catch(() => null);
        setDocuments(progress && Object.fromEntries(progress.map(p => [p.id, p])));
      }
    } catch (error) {
      setFailed(true);
      alert(`Could not load employees: ${error.message}`, 'error', 'Load Failed');
    }
  }, [alert]);

  useEffect(() => { fetchData(); }, [fetchData]);
  useEffect(() => {
    if (!openRequest) return;
    setIsAdding(false);
    setOpenId(openRequest.id);
    setActiveRequest(openRequest);
  }, [openRequest]);

  const closeProfile = () => {
    setOpenId(null);
    setActiveRequest(null);
    activeRequest?.onBack();
  };

  useAutoRefresh(fetchData, isActive, ['/hr', '/users', '/leaves', '/employee-documents']);

  if (!data || !lists) {
    return (
      <div className="emp-page">
        {failed
          ? <div className="emp-card emp-empty">Employees could not be loaded. <button type="button" className="emp-link" onClick={fetchData}>Try again</button></div>
          : <div className="loading-screen">Loading...</div>}
      </div>
    );
  }

  const profileProps = { lists, people: data.employees, selfId: data.selfId, isAdmin: data.isAdmin, isActive };

  if (isAdding) {
    return (
      <div className="emp-page">
        <NewEmployee lists={lists} people={data.employees} isAdmin={data.isAdmin} onCancel={() => setIsAdding(false)} onCreated={id => { setIsAdding(false); setOpenId(id); }} />
      </div>
    );
  }
  if (openId) {
    return <div className="emp-page"><EmployeeProfile key={`${openId}-${activeRequest?.seq || ''}`} employeeId={openId} initialTab={activeRequest?.tab} onBack={closeProfile} {...profileProps} /></div>;
  }

  const tabs = isHr
    ? [['directory', 'Directory'], ['setup', 'Setup'], ...(data.isAdmin ? [] : [['self', 'My Profile']])]
    : [['self', 'My Profile'], ...(data.employees.length ? [['directory', `My Team (${data.employees.length})`]] : [])];
  const currentTab = tabs.some(([id]) => id === tab) ? tab : tabs[0][0];

  return (
    <div className="emp-page">
      {tabs.length > 1 && (
        <div className="emp-tabs">
          {tabs.map(([id, label]) => (
            <button key={id} type="button" className={`emp-tab${id === currentTab ? ' selected' : ''}`} aria-current={id === currentTab ? 'page' : undefined} onClick={() => setTab(id)}>{label}</button>
          ))}
        </div>
      )}
      {currentTab === 'self' && <EmployeeProfile employeeId={data.selfId} {...profileProps} />}
      {currentTab === 'directory' && <Directory employees={data.employees} documents={documents} lists={lists} isHr={isHr} onOpen={setOpenId} onAdd={() => setIsAdding(true)} />}
      {currentTab === 'setup' && <EmployeeSetup lists={lists} />}
    </div>
  );
}
