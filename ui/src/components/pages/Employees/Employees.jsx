import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import { exportToXlsx } from '../../../utils/exportExcel';
import EmployeeProfile from './EmployeeProfile';
import NewEmployee from './NewEmployee';
import { NewProspect } from './ProspectiveEmployee';
import EmployeeSetup from './EmployeeSetup';
import { Avatar, StatusBadge, formatDate, getStatus, isAdminUser } from './employeeShared';
import './Employees.css';

const STATUS_GROUPS = [
  { id: 'current', label: 'Current', matches: s => !['Pending', 'Prospective', 'Exited', 'Inactive'].includes(s) },
  { id: 'prospective', label: 'Prospective', matches: s => s === 'Prospective' },
  { id: 'pending', label: 'Awaiting approval', matches: s => s === 'Pending' },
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

const NO_FILTERS = { search: '', departmentId: '', groupId: 'current' };

// documents: each employee's document progress by id, or null for anyone who may not see it
// filters: { search, departmentId, groupId }, kept by the page so they survive opening an employee.
// onOpen(id, ids): ids is the list as shown, for stepping through it from the profile.
function Directory({ employees, documents, lists, isAdmin, filters, onFiltersChange, onOpen, onAdd, onAddProspect }) {
  const { alert } = useAlert();
  const { search, departmentId, groupId } = filters;
  const setSearch = value => onFiltersChange({ ...filters, search: value });
  const setDepartmentId = value => onFiltersChange({ ...filters, departmentId: value });
  const setGroupId = value => onFiltersChange({ ...filters, groupId: value });
  const open = id => onOpen(id, visible.map(e => e.id));
  const group = STATUS_GROUPS.find(g => g.id === groupId);

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    return employees.filter(e =>
      group.matches(getStatus(e)) &&
      (!departmentId || e.departmentId === departmentId) &&
      (!query || [e.name, e.empId, e.email, e.designation, e.manager, e.role].some(v => (v || '').toLowerCase().includes(query))));
  }, [employees, search, departmentId, group]);

  const handleExport = () => {
    if (visible.length === 0) return alert('There are no employees to export.');
    const headers = ['Employee ID', 'Name', 'Email', 'Phone', 'Department', 'Designation', 'Role', 'Reports To', 'Employment Type', 'Work Location', 'Work Mode', 'Office Days', 'Join Date', 'Status', 'Last Working Day'];
    exportToXlsx('Employees.xlsx', 'Employees', headers, visible.map(e => [
      e.empId, e.name, e.email, e.phone, e.department, e.designation, e.role, e.manager, e.employmentType, e.workLocation, e.workMode, e.officeDays.join(', '),
      formatDate(e.joinDate), getStatus(e), formatDate(e.lastWorkingDay)
    ]));
  };

  return (
    <>
      <div className="emp-toolbar">
        {isAdmin && (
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
          {isAdmin && (
            <>
              <select className="emp-input" aria-label="Filter by department" value={departmentId} onChange={e => setDepartmentId(e.target.value)}>
                <option value="">All departments</option>
                {lists.department.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              <button type="button" className="emp-btn" onClick={handleExport}>Export Excel</button>
              <button type="button" className="emp-btn" onClick={onAddProspect}>+ Add Prospective Employee</button>
              <button type="button" className="emp-btn emp-btn-primary" onClick={onAdd}>+ Add Employee</button>
            </>
          )}
        </div>
      </div>

      <div className="emp-card emp-table-wrap">
        <table className="emp-table">
          <thead>
            <tr><th>Employee</th><th>ID</th><th>Department</th><th>Designation</th>{isAdmin && <th>Role</th>}<th>Reports to</th><th>Joined</th>{documents && <th>Documents</th>}<th>Status</th></tr>
          </thead>
          <tbody>
            {visible.length === 0 && <tr><td colSpan={7 + (documents ? 1 : 0) + (isAdmin ? 1 : 0)} className="emp-empty">No employees match.</td></tr>}
            {visible.map(e => (
              <tr key={e.id} className="emp-row" onClick={() => open(e.id)}>
                <td>
                  <div className="emp-person">
                    <Avatar employee={e} />
                    <button type="button" className="emp-link" onClick={event => { event.stopPropagation(); open(e.id); }}>{e.name}</button>
                  </div>
                </td>
                <td>{e.empId || '—'}</td>
                <td>{e.department || '—'}</td>
                <td>{e.designation || '—'}</td>
                {isAdmin && <td>{e.role || 'Employee'}</td>}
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

// openRequest: { id, tab, seq, onBack? } asks for one employee's record to be opened, e.g. from the Leave page
// resetSignal: changes on each menu click, to go back to the first tab (the list, for Admins)
export default function Employees({ user, isActive = true, openRequest = null, resetSignal = 0 }) {
  const { alert } = useAlert();
  const isAdmin = isAdminUser(user);
  const [data, setData] = useState(null); // { employees, selfId, isAdmin }
  const [lists, setLists] = useState(null);
  const [documents, setDocuments] = useState(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState(isAdmin ? 'directory' : 'self'); // 'directory' | 'setup' for Admins; 'self' | 'directory' for others
  const [openId, setOpenId] = useState(null);
  const [activeRequest, setActiveRequest] = useState(null); // The openRequest being shown, if any
  const [isAdding, setIsAdding] = useState(false); // false, 'employee' or 'prospect'
  const [filters, setFilters] = useState(NO_FILTERS);
  const [browseIds, setBrowseIds] = useState([]); // The directory list the open employee came from, for the arrows
  const [profileTab, setProfileTab] = useState(''); // Kept while stepping between employees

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
  // Must stay above the openRequest effect, so a record requested before the first render still opens
  useEffect(() => {
    setIsAdding(false);
    setOpenId(null);
    setActiveRequest(null);
    setBrowseIds([]);
    setFilters(NO_FILTERS);
    setTab(isAdmin ? 'directory' : 'self');
  }, [resetSignal, isAdmin]);
  useEffect(() => {
    if (!openRequest) return;
    setIsAdding(false);
    setOpenId(openRequest.id);
    setActiveRequest(openRequest);
    setBrowseIds([]); // Opened from elsewhere: no list to step through
  }, [openRequest]);

  const openFromDirectory = (id, ids) => {
    setOpenId(id);
    setBrowseIds(ids);
    setProfileTab('');
  };

  const closeProfile = () => {
    setOpenId(null);
    setBrowseIds([]);
    setActiveRequest(null);
    activeRequest?.onBack?.();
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

  if (isAdding === 'prospect') {
    return (
      <div className="emp-page">
        <NewProspect onCancel={() => setIsAdding(false)} onCreated={id => { setIsAdding(false); setOpenId(id); }} />
      </div>
    );
  }
  if (isAdding) {
    return (
      <div className="emp-page">
        <NewEmployee lists={lists} people={data.employees} isAdmin={data.isAdmin} onCancel={() => setIsAdding(false)} onCreated={id => { setIsAdding(false); setOpenId(id); }} />
      </div>
    );
  }
  if (openId) {
    // Employees who have since left the list (deleted, say) are skipped
    const ids = browseIds.filter(id => id === openId || data.employees.some(e => e.id === id));
    const position = ids.indexOf(openId);
    const step = (by) => {
      setOpenId(ids[position + by]);
      setActiveRequest(null);
    };
    const nav = position >= 0 && ids.length > 1 && {
      position: position + 1, total: ids.length,
      onPrevious: position > 0 ? () => step(-1) : null,
      onNext: position < ids.length - 1 ? () => step(1) : null
    };
    return (
      <div className="emp-page">
        <EmployeeProfile
          key={`${openId}-${activeRequest?.seq || ''}`} employeeId={openId} initialTab={activeRequest?.tab || profileTab}
          onTabChange={setProfileTab} onBack={closeProfile} nav={nav} {...profileProps}
        />
      </div>
    );
  }

  const tabs = isAdmin
    ? [['directory', 'Directory'], ['setup', 'Setup']]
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
      {currentTab === 'directory' && <Directory employees={data.employees} documents={documents} lists={lists} isAdmin={isAdmin} filters={filters} onFiltersChange={setFilters} onOpen={openFromDirectory} onAdd={() => setIsAdding('employee')} onAddProspect={() => setIsAdding('prospect')} />}
      {currentTab === 'setup' && <EmployeeSetup lists={lists} />}
    </div>
  );
}
