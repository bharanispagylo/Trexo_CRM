import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import LeaveHistoryTable, { formatDate } from './LeaveHistoryTable';
import './LeaveAssignment.css';

const EMPTY_RULE = { id: '', name: '', casualPerMonth: 0.5, sickPerMonth: 0.5 };

const COMP_OFF = 'Comp-Off Leave'; // Can only be deducted here: it is added by approving the employee's request

const todayKey = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

export default function LeaveAssignment({ user, isActive = true }) {
  const { alert, confirm } = useAlert();
  const isAdmin = (user?.role || '').toLowerCase() === 'admin';
  const currentYear = new Date().getFullYear();

  const [activeTab, setActiveTab] = useState('employees'); // 'employees' | 'rules' | 'carryover' | 'history'
  const [employees, setEmployees] = useState([]);
  const [rules, setRules] = useState([]);
  const [history, setHistory] = useState([]);
  const [carryoverLimits, setCarryoverLimits] = useState([]); // [{ year, maxDays }] for this year and the next
  const [historyYear, setHistoryYear] = useState(currentYear);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [employeeSearch, setEmployeeSearch] = useState('');
  const [historyEmployeeId, setHistoryEmployeeId] = useState('');
  const [historySource, setHistorySource] = useState('');

  // At most one form is open at a time
  const [accrualForm, setAccrualForm] = useState(null);
  const [manualForm, setManualForm] = useState(null);
  const [ruleForm, setRuleForm] = useState(null);
  const [carryoverForm, setCarryoverForm] = useState(null);

  const fetchData = useCallback(async () => {
    try {
      const [balances, ruleList, entries, limits] = await Promise.all([
        api.get(`/leaves/balances?year=${currentYear}`),
        api.get('/leaves/accrual-rules'),
        api.get(`/leaves/assignment-history?year=${historyYear}`),
        api.get('/leaves/carryover-limits')
      ]);
      setEmployees([...(balances || [])].sort((a, b) => (a.userName || '').localeCompare(b.userName || '')));
      setRules(ruleList || []);
      setHistory(entries || []);
      setCarryoverLimits(limits || []);
    } catch (error) {
      alert(`Unable to load leave assignments: ${error.message}`, 'error', 'Load Failed');
    } finally {
      setLoading(false);
    }
  }, [alert, currentYear, historyYear]);

  useEffect(() => {
    if (isAdmin) fetchData();
  }, [fetchData, isAdmin]);

  useAutoRefresh(fetchData, isActive && isAdmin, ['/leaves', '/users']);

  const visibleEmployees = useMemo(() => {
    const query = employeeSearch.trim().toLowerCase();
    if (!query) return employees;
    return employees.filter(e => [e.userName, e.empId, e.accrual?.ruleName].some(v => (v || '').toLowerCase().includes(query)));
  }, [employees, employeeSearch]);

  const visibleHistory = useMemo(() => history.filter(entry =>
    (!historyEmployeeId || entry.userId === historyEmployeeId) && (!historySource || entry.source === historySource)
  ), [history, historyEmployeeId, historySource]);

  const unassignedCount = employees.filter(e => !e.accrual?.ruleId).length;

  const closeForms = () => {
    setAccrualForm(null);
    setManualForm(null);
    setRuleForm(null);
    setCarryoverForm(null);
  };

  const switchTab = (tab) => {
    closeForms();
    setActiveTab(tab);
  };

  const openAccrualForm = (employee) => {
    closeForms();
    setAccrualForm({
      userId: employee.userId,
      userName: employee.userName,
      ruleId: employee.accrual?.ruleId || '',
      accrualStartDate: employee.accrual?.startDate || employee.joinDate || '',
      accrualEndDate: employee.accrual?.endDate || ''
    });
  };

  const openManualForm = (userId = '') => {
    closeForms();
    setManualForm({ userId, leaveType: 'Casual Leave', action: 'add', days: '', effectiveDate: todayKey(), remarks: '' });
  };

  const openRuleForm = (rule = EMPTY_RULE) => {
    closeForms();
    setRuleForm({ id: rule.id, name: rule.name, casualPerMonth: rule.casualPerMonth, sickPerMonth: rule.sickPerMonth });
  };

  // Saving triggers useAutoRefresh, which reloads the lists
  const save = async (request, successMessage) => {
    setSaving(true);
    try {
      await request();
      closeForms();
      alert(successMessage, 'success', 'Saved');
    } catch (error) {
      alert(error.message, 'error', 'Save Failed');
    } finally {
      setSaving(false);
    }
  };

  const submitAccrual = (event) => {
    event.preventDefault();
    const { userId, userName, ruleId, accrualStartDate, accrualEndDate } = accrualForm;
    if (accrualEndDate && accrualEndDate < accrualStartDate) {
      alert('The accrual end date must be on or after the start date.', 'warning', 'Check Dates');
      return;
    }
    save(
      () => api.put(`/leaves/employee-assignments/${userId}`, { ruleId, accrualStartDate, accrualEndDate }),
      `Leave accrual updated for ${userName}.`
    );
  };

  const submitManual = (event) => {
    event.preventDefault();
    const { userId, leaveType, action, effectiveDate, remarks } = manualForm;
    const days = Number(manualForm.days) * (action === 'deduct' ? -1 : 1);
    const name = employees.find(e => e.userId === userId)?.userName || 'the employee';
    save(
      () => api.post('/leaves/manual-assignments', { userId, leaveType, days, effectiveDate, remarks }),
      `${Math.abs(days)} day(s) of ${leaveType} ${days < 0 ? 'deducted from' : 'assigned to'} ${name}.`
    );
  };

  const submitRule = (event) => {
    event.preventDefault();
    const { id, name } = ruleForm;
    const body = { name, casualPerMonth: Number(ruleForm.casualPerMonth), sickPerMonth: Number(ruleForm.sickPerMonth) };
    save(
      () => (id ? api.put(`/leaves/accrual-rules/${id}`, body) : api.post('/leaves/accrual-rules', body)),
      `Accrual rule "${name.trim()}" saved.`
    );
  };

  const submitCarryover = (event) => {
    event.preventDefault();
    const { year } = carryoverForm;
    const maxDays = carryoverForm.maxDays === '' ? null : Number(carryoverForm.maxDays);
    const saveLimit = () => save(
      () => api.put(`/leaves/carryover-limits/${year}`, { maxDays }),
      maxDays === null ? `No limit on leave carried into ${year}.` : `Up to ${maxDays} day(s) can be carried into ${year}.`
    );
    if (year > currentYear) saveLimit();
    else confirm(`Change the limit for ${year}? This recalculates everyone's current balances now.`, saveLimit, 'Change Carry-Over Limit');
  };

  const deleteRule = (rule) => {
    confirm(
      `Delete the accrual rule "${rule.name}"? Past history entries are kept.`,
      () => save(() => api.delete(`/leaves/accrual-rules/${rule.id}`), `Accrual rule "${rule.name}" deleted.`),
      'Delete Accrual Rule'
    );
  };

  if (!isAdmin) return null;

  const formActions = (label) => (
    <div className="la-form-actions">
      <button type="button" className="la-btn" onClick={closeForms} disabled={saving}>Cancel</button>
      <button type="submit" className="la-btn la-btn-primary" disabled={saving}>{saving ? 'Saving...' : label}</button>
    </div>
  );

  return (
    <div className="leave-assignment-page">
      <header className="leave-assignment-header">
        <p>Assign accrual rules and dates to employees, or add leave manually.</p>
        {!loading && (
          <div className="leave-assignment-status" aria-live="polite">
            <span className={unassignedCount === 0 ? 'assignment-status-dot active' : 'assignment-status-dot'} />
            {unassignedCount === 0 ? 'All employees have a rule' : `${unassignedCount} employee${unassignedCount === 1 ? '' : 's'} without a rule`}
          </div>
        )}
      </header>

      <section className="la-panel">
        <div className="la-toolbar">
          <nav className="la-tabs" aria-label="Leave assignment sections">
            {[['employees', 'Employees'], ['rules', 'Accrual Rules'], ['carryover', 'Carry-Over'], ['history', 'Assignment History']].map(([id, label]) => (
              <button key={id} type="button" className={activeTab === id ? 'active' : ''} aria-current={activeTab === id ? 'page' : undefined} onClick={() => switchTab(id)}>
                {label}
              </button>
            ))}
          </nav>
          <div className="la-toolbar-actions">
            {activeTab === 'employees' && (
              <>
                <input className="la-input" type="search" aria-label="Search employees" placeholder="Search employee or rule" value={employeeSearch} onChange={e => setEmployeeSearch(e.target.value)} />
                <button type="button" className="la-btn la-btn-primary" onClick={() => openManualForm()}>Assign Leave</button>
              </>
            )}
            {activeTab === 'rules' && (
              <button type="button" className="la-btn la-btn-primary" onClick={() => openRuleForm()}>New Rule</button>
            )}
            {activeTab === 'history' && (
              <>
                <select className="la-input" aria-label="Filter by employee" value={historyEmployeeId} onChange={e => setHistoryEmployeeId(e.target.value)}>
                  <option value="">All employees</option>
                  {employees.map(e => <option key={e.userId} value={e.userId}>{e.userName}</option>)}
                </select>
                <select className="la-input" aria-label="Filter by source" value={historySource} onChange={e => setHistorySource(e.target.value)}>
                  <option value="">Auto and manual</option>
                  <option value="Auto">Auto only</option>
                  <option value="Manual">Manual only</option>
                </select>
                <select className="la-input" aria-label="Filter by year" value={historyYear} onChange={e => setHistoryYear(Number(e.target.value))}>
                  {Array.from({ length: currentYear - 2025 }, (_, i) => currentYear - i).map(y => <option key={y} value={y}>{y}</option>)}
                </select>
              </>
            )}
          </div>
        </div>

        {accrualForm && (
          <form className="la-form" onSubmit={submitAccrual}>
            <h2>Leave accrual for {accrualForm.userName}</h2>
            <div className="la-form-grid">
              <label>
                <span>Accrual rule</span>
                <select className="la-input" value={accrualForm.ruleId} onChange={e => setAccrualForm({ ...accrualForm, ruleId: e.target.value })}>
                  <option value="">No rule (no automatic accrual)</option>
                  {rules.map(r => <option key={r.id} value={r.id}>{r.name} ({r.casualPerMonth} CL, {r.sickPerMonth} SL / month)</option>)}
                </select>
              </label>
              <label>
                <span>Accrual start date</span>
                <input className="la-input" type="date" value={accrualForm.accrualStartDate} onChange={e => setAccrualForm({ ...accrualForm, accrualStartDate: e.target.value })} required />
              </label>
              <label>
                <span>Accrual end date (optional)</span>
                <input className="la-input" type="date" min={accrualForm.accrualStartDate || undefined} value={accrualForm.accrualEndDate} onChange={e => setAccrualForm({ ...accrualForm, accrualEndDate: e.target.value })} />
              </label>
            </div>
            <p className="la-hint">
              The start and end months are credited in full. A new rule applies to months not credited yet. If you change the dates, months now outside them are reversed and missing ones are added.
            </p>
            {formActions('Save Accrual')}
          </form>
        )}

        {manualForm && (
          <form className="la-form" onSubmit={submitManual}>
            <h2>Assign leave manually</h2>
            <div className="la-form-grid">
              <label>
                <span>Employee</span>
                <select className="la-input" value={manualForm.userId} onChange={e => setManualForm({ ...manualForm, userId: e.target.value })} required>
                  <option value="">Select employee</option>
                  {employees.map(e => <option key={e.userId} value={e.userId}>{e.userName}</option>)}
                </select>
              </label>
              <label>
                <span>Leave type</span>
                <select className="la-input" value={manualForm.leaveType} onChange={e => setManualForm({ ...manualForm, leaveType: e.target.value })}>
                  <option>Casual Leave</option>
                  <option>Sick Leave</option>
                  {manualForm.action === 'deduct' && <option>{COMP_OFF}</option>}
                </select>
              </label>
              <label>
                <span>Action</span>
                <select className="la-input" value={manualForm.action} onChange={e => setManualForm({ ...manualForm, action: e.target.value, leaveType: manualForm.leaveType === COMP_OFF ? 'Casual Leave' : manualForm.leaveType })}>
                  <option value="add">Add days</option>
                  <option value="deduct">Deduct days (correction)</option>
                </select>
              </label>
              <label>
                <span>Days</span>
                <input className="la-input" type="number" min="0.01" max="365" step="0.01" value={manualForm.days} onChange={e => setManualForm({ ...manualForm, days: e.target.value })} required />
              </label>
              <label>
                <span>Effective date</span>
                <input className="la-input" type="date" max={`${currentYear}-12-31`} value={manualForm.effectiveDate} onChange={e => setManualForm({ ...manualForm, effectiveDate: e.target.value })} required />
              </label>
              <label>
                <span>Remarks (optional)</span>
                <input className="la-input" type="text" maxLength={500} value={manualForm.remarks} onChange={e => setManualForm({ ...manualForm, remarks: e.target.value })} />
              </label>
            </div>
            {manualForm.action === 'add' && <p className="la-hint">Comp-off days are added by approving the employee's request in the Approvals tab.</p>}
            {formActions(manualForm.action === 'deduct' ? 'Deduct Leave' : 'Assign Leave')}
          </form>
        )}

        {ruleForm && (
          <form className="la-form" onSubmit={submitRule}>
            <h2>{ruleForm.id ? 'Edit accrual rule' : 'New accrual rule'}</h2>
            <div className="la-form-grid">
              <label>
                <span>Rule name</span>
                <input className="la-input" type="text" maxLength={80} placeholder="e.g. Permanent Staff" value={ruleForm.name} onChange={e => setRuleForm({ ...ruleForm, name: e.target.value })} required autoFocus />
              </label>
              <label>
                <span>Casual Leave days / month</span>
                <input className="la-input" type="number" min="0" max="31" step="0.01" value={ruleForm.casualPerMonth} onChange={e => setRuleForm({ ...ruleForm, casualPerMonth: e.target.value })} required />
              </label>
              <label>
                <span>Sick Leave days / month</span>
                <input className="la-input" type="number" min="0" max="31" step="0.01" value={ruleForm.sickPerMonth} onChange={e => setRuleForm({ ...ruleForm, sickPerMonth: e.target.value })} required />
              </label>
            </div>
            {ruleForm.id && <p className="la-hint">New rates apply to months not credited yet. Leave already credited does not change.</p>}
            {formActions('Save Rule')}
          </form>
        )}

        {carryoverForm && (
          <form className="la-form" onSubmit={submitCarryover}>
            <h2>Carry-over limit into {carryoverForm.year}</h2>
            <div className="la-form-grid">
              <label>
                <span>Most days each employee can carry over</span>
                <input className="la-input" type="number" min="0" max="365" step="0.5" placeholder="No limit" value={carryoverForm.maxDays} onChange={e => setCarryoverForm({ ...carryoverForm, maxDays: e.target.value })} autoFocus />
              </label>
            </div>
            <p className="la-hint">Leave this empty for no limit. The same limit applies to later years until you change it.</p>
            {formActions('Save Limit')}
          </form>
        )}

        {loading ? <p className="la-empty">Loading...</p> : (
          <>
            {activeTab === 'employees' && (visibleEmployees.length === 0 ? <p className="la-empty">No matching employees.</p> : (
              <div className="la-table-wrap">
                <table className="la-table">
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Employee</th>
                      <th>Accrual Rule</th>
                      <th>Start Date</th>
                      <th>End Date</th>
                      <th className="la-num">CL Balance</th>
                      <th className="la-num">SL Balance</th>
                      <th className="la-num">Comp-Off Balance</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleEmployees.map(e => (
                      <tr key={e.userId}>
                        <td className="la-nowrap">{e.empId || '—'}</td>
                        <td className="la-strong">{e.userName}</td>
                        <td>{e.accrual?.ruleName || <span className="la-unassigned">Not assigned</span>}</td>
                        <td className="la-nowrap">{formatDate(e.accrual?.startDate)}</td>
                        <td className="la-nowrap">{e.accrual?.startDate && !e.accrual?.endDate ? 'No end date' : formatDate(e.accrual?.endDate)}</td>
                        <td className="la-num">{e.casualLeave?.balance ?? 0}</td>
                        <td className="la-num">{e.medicalLeave?.balance ?? 0}</td>
                        <td className="la-num">{e.compOff?.balance ?? 0}</td>
                        <td>
                          <div className="la-row-actions">
                            <button type="button" className="la-btn" onClick={() => openAccrualForm(e)}>Edit Accrual</button>
                            <button type="button" className="la-btn" onClick={() => openManualForm(e.userId)}>Assign Leave</button>
                            <button type="button" className="la-btn" onClick={() => { setHistoryEmployeeId(e.userId); switchTab('history'); }}>History</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}

            {activeTab === 'rules' && (rules.length === 0 ? <p className="la-empty">No accrual rules yet. Create one to start assigning leave automatically.</p> : (
              <div className="la-table-wrap">
                <table className="la-table">
                  <thead>
                    <tr>
                      <th>Rule Name</th>
                      <th className="la-num">CL / Month</th>
                      <th className="la-num">SL / Month</th>
                      <th className="la-num">CL / Year</th>
                      <th className="la-num">SL / Year</th>
                      <th className="la-num">Employees</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rules.map(r => (
                      <tr key={r.id}>
                        <td className="la-strong">{r.name}{r.isDefault && <small className="la-default-note">Given to new employees</small>}</td>
                        <td className="la-num">{r.casualPerMonth}</td>
                        <td className="la-num">{r.sickPerMonth}</td>
                        <td className="la-num">{Number((r.casualPerMonth * 12).toFixed(2))}</td>
                        <td className="la-num">{Number((r.sickPerMonth * 12).toFixed(2))}</td>
                        <td className="la-num">{r.employeeCount}</td>
                        <td>
                          <div className="la-row-actions">
                            <button type="button" className="la-btn" onClick={() => openRuleForm(r)}>Edit</button>
                            <button type="button" className="la-btn" disabled={saving || r.isDefault || r.employeeCount > 0} title={r.isDefault ? 'New employees are given this rule' : r.employeeCount > 0 ? 'Move its employees to another rule first' : undefined} onClick={() => deleteRule(r)}>Delete</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}

            {activeTab === 'carryover' && (
              <>
                <div className="la-table-wrap">
                  <table className="la-table">
                    <thead>
                      <tr><th>Takes Effect</th><th>Most Days Carried Over</th><th>Actions</th></tr>
                    </thead>
                    <tbody>
                      {carryoverLimits.map(({ year, maxDays }) => (
                        <tr key={year}>
                          <td className="la-nowrap la-strong">1 January {year}</td>
                          <td>{maxDays === null ? 'No limit' : `${maxDays} per employee`}</td>
                          <td>
                            <button type="button" className="la-btn" onClick={() => { closeForms(); setCarryoverForm({ year, maxDays: maxDays ?? '' }); }}>Edit</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="la-hint la-carryover-note">
                  The limit covers unused Casual, Sick and Comp-Off Leave together. It is filled with Casual Leave first, then Sick, then Comp-Off, and anything above it is lost on 1 January. Comp-offs still expire 3 months after the date worked. Bring Forward days you typed in yourself are never reduced.
                </p>
              </>
            )}

            {activeTab === 'history' && (
              <LeaveHistoryTable
                key={`${historyYear}-${historyEmployeeId}-${historySource}`}
                entries={visibleHistory}
                showEmployee
                emptyText="No assignments match these filters."
              />
            )}
          </>
        )}
      </section>
    </div>
  );
}
