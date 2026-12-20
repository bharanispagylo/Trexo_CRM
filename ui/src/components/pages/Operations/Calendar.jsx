import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { api } from '../../../api/client';
import './Calendar.css';
import { useAlert } from '../../../context/AlertContext';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import {
  HOLIDAYS_DATABASE,
  isWeeklyOff,
  getHolidayForDate
} from '../../../utils/holidaysData';
import { exportToXlsx } from '../../../utils/exportExcel';

// Helper to format ISO date YYYY-MM-DD
const toDateKey = (year, month, day) => {
  const m = String(month + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}`;
};

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

const WEEKDAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function Calendar({ user, isActive = true }) {
  const today = new Date();
  const [currentYear, setCurrentYear] = useState(today.getFullYear());
  const [viewMode, setViewMode] = useState('list'); // 'list' | 'year'

  // Date outlined on the calendar after it is opened from the list
  const [selectedDateKey, setSelectedDateKey] = useState(null);
  const selectedDayRef = useRef(null);

  // The year is taller than the screen, so bring the chosen date into view
  useEffect(() => {
    if (viewMode === 'year' && selectedDateKey) {
      selectedDayRef.current?.scrollIntoView({ block: 'center' });
    }
  }, [viewMode, selectedDateKey]);

  // Company holidays from backend (managed by HR / Admin)
  const [customHolidays, setCustomHolidays] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [holidaySearch, setHolidaySearch] = useState('');

  // Modal to add / edit / delete company holiday
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingHolidayId, setEditingHolidayId] = useState(null);
  const [deleteTargetHoliday, setDeleteTargetHoliday] = useState(null);
  const [deleteTargetYear, setDeleteTargetYear] = useState(null); // year whose whole calendar is being deleted
  const [newHolidayForm, setNewHolidayForm] = useState({
    date: toDateKey(today.getFullYear(), today.getMonth(), today.getDate()),
    name: '',
    category: 'Company Holiday',
    icon: '🏢',
    description: '',
    isLeave: true
  });
  const [isSaving, setIsSaving] = useState(false);

  const { alert } = useAlert();
  const userRole = (user?.role || '').toLowerCase();
  const canManageHolidays = userRole.includes('admin') || userRole.includes('hr');

  // ── FETCH COMPANY HOLIDAYS & TASKS ──
  const fetchCalendarData = useCallback(async () => {
    try {
      const [customRes, tasksRes] = await Promise.all([
        api.get('/holidays').catch(() => []),
        api.get('/tasks?scope=calendar').catch(() => [])
      ]);
      setCustomHolidays(customRes || []);
      setTasks(tasksRes || []);
    } catch (err) {
      console.error('Error fetching calendar data:', err);
    }
  }, []);

  useEffect(() => {
    fetchCalendarData();
  }, [fetchCalendarData]);

  useAutoRefresh(fetchCalendarData, isActive, ['/holidays', '/tasks']);

  // ── ALL COMPANY HOLIDAYS (HR / ADMIN MANAGED) ──
  const allHolidays = useMemo(() => {
    const map = new Map();
    HOLIDAYS_DATABASE.forEach(h => map.set(h.date, h));
    customHolidays.forEach(h => map.set(h.date, h));
    return Array.from(map.values()).sort((a, b) => new Date(a.date) - new Date(b.date));
  }, [customHolidays]);

  const holidayListOnly = useMemo(() => {
    return allHolidays.filter(h => !h.isWorkingDay && h.isLeave !== false);
  }, [allHolidays]);

  // Holidays for current selected year
  const yearHolidays = useMemo(() => {
    return holidayListOnly.filter(h => {
      const y = parseInt(h.date.split('-')[0], 10);
      return y === currentYear;
    });
  }, [holidayListOnly, currentYear]);

  // Tasks mapped by dueDate (YYYY-MM-DD)
  const tasksByDate = useMemo(() => {
    const map = new Map();
    tasks.forEach(t => {
      if (!t.dueDate) return;
      const dateStr = new Date(t.dueDate).toISOString().split('T')[0];
      if (!map.has(dateStr)) {
        map.set(dateStr, []);
      }
      map.get(dateStr).push(t);
    });
    return map;
  }, [tasks]);

  // ── ALL 12 MONTHS OF THE SELECTED YEAR (Monday-first) ──
  const yearMonths = useMemo(() => MONTH_NAMES.map((name, month) => {
    const totalDays = new Date(currentYear, month + 1, 0).getDate();
    const days = [];
    for (let day = 1; day <= totalDays; day++) {
      const dateKey = toDateKey(currentYear, month, day);
      const entry = getHolidayForDate(dateKey, customHolidays);
      const isWeekend = isWeeklyOff(new Date(currentYear, month, day));
      const isWorkingDay = !!entry?.isWorkingDay;
      days.push({
        day,
        dateKey,
        holiday: entry && !isWorkingDay && entry.isLeave !== false ? entry : null,
        isWeeklyOffDay: isWeekend && !isWorkingDay,
        isWorkingOverride: isWeekend && isWorkingDay,
        tasks: tasksByDate.get(dateKey) || []
      });
    }
    return {
      name,
      // Blank cells before the 1st: Monday = 0 ... Sunday = 6
      leadingBlanks: (new Date(currentYear, month, 1).getDay() + 6) % 7,
      days,
      holidays: days.filter(d => d.holiday)
    };
  }), [currentYear, customHolidays, tasksByDate]);

  // ── NAVIGATION HANDLERS ──
  const todayKey = toDateKey(today.getFullYear(), today.getMonth(), today.getDate());

  const handleJumpToToday = () => {
    setCurrentYear(today.getFullYear());
    setSelectedDateKey(todayKey);
  };

  // Two calendars are maintained at a time: this year's and next year's (the API enforces the same rule).
  // Other years that have holidays can still be viewed.
  const thisYear = today.getFullYear();
  const managedYears = [thisYear, thisYear + 1];
  const canEditYear = canManageHolidays && managedYears.includes(currentYear);
  const yearOptions = [...new Set([
    ...holidayListOnly.map(h => parseInt(h.date.split('-')[0], 10)),
    ...managedYears,
    currentYear
  ])].sort((a, b) => a - b);
  const canDeleteCalendar = userRole.includes('admin') && canEditYear &&
    customHolidays.some(h => h.date.startsWith(`${currentYear}-`));
  const yearIndex = yearOptions.indexOf(currentYear);
  const yearLabel = (y) => (canManageHolidays && !managedYears.includes(y) ? `${y} (view only)` : y);

  const openAddHolidayModal = (defaultDateKey) => {
    setEditingHolidayId(null);
    setNewHolidayForm({
      date: defaultDateKey || toDateKey(today.getFullYear(), today.getMonth(), today.getDate()),
      name: '',
      category: 'Public Holiday',
      icon: '🏢',
      description: '',
      isLeave: true
    });
    setShowAddModal(true);
  };

  const openEditHolidayModal = (holiday) => {
    setEditingHolidayId(holiday.id || null);
    setNewHolidayForm({
      date: holiday.date,
      name: holiday.name || '',
      category: holiday.category || 'Company Holiday',
      icon: holiday.icon || '🏢',
      description: holiday.description || '',
      isLeave: holiday.isLeave !== false
    });
    setShowAddModal(true);
  };

  // ── ADD / UPDATE COMPANY HOLIDAY HANDLER (HR / ADMIN) ──
  const handleSaveHoliday = async (e) => {
    e.preventDefault();
    if (!newHolidayForm.date || !newHolidayForm.name.trim()) {
      alert('Please enter the date and description.');
      return;
    }
    setIsSaving(true);
    try {
      if (editingHolidayId) {
        await api.put(`/holidays/${editingHolidayId}`, newHolidayForm);
        alert(`Holiday "${newHolidayForm.name}" updated successfully!`, 'success');
      } else {
        await api.post('/holidays', newHolidayForm);
        alert(`Public holiday "${newHolidayForm.name}" added successfully!`, 'success');
      }
      setShowAddModal(false);
      setEditingHolidayId(null);
      fetchCalendarData();
    } catch (err) {
      alert('Failed to save holiday: ' + err.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // ── DELETE COMPANY HOLIDAY (HR / ADMIN) ──
  const handleDeleteHoliday = (holidayId, holidayName) => {
    if (!holidayId) return;
    setDeleteTargetHoliday({ id: holidayId, name: holidayName || 'this holiday' });
  };

  const confirmDeleteHoliday = async () => {
    if (!deleteTargetHoliday?.id) return;
    setIsSaving(true);
    try {
      await api.delete(`/holidays/${deleteTargetHoliday.id}`);
      setDeleteTargetHoliday(null);
      alert('Holiday deleted.', 'info');
      fetchCalendarData();
    } catch (err) {
      alert('Failed to delete holiday: ' + err.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // ── DELETE A WHOLE YEAR'S CALENDAR (ADMIN) ──
  const confirmDeleteCalendar = async () => {
    setIsSaving(true);
    try {
      await api.delete(`/holidays/year/${deleteTargetYear}`);
      alert(`${deleteTargetYear} calendar deleted.`, 'info');
      setDeleteTargetYear(null);
      fetchCalendarData();
    } catch (err) {
      alert('Failed to delete calendar: ' + err.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const closeDeletePage = () => {
    setDeleteTargetHoliday(null);
    setDeleteTargetYear(null);
  };

  // ── EXPORT HOLIDAYS TO EXCEL (.xlsx) ──
  const handleExportHolidaysCSV = () => {
    const list = yearHolidays;
    if (list.length === 0) {
      alert('No holidays available to export.');
      return;
    }
    const headers = ['Date', 'Day of Week', 'Holiday Name', 'Category', 'Description'];
    const rows = list.map(h => {
      const d = new Date(h.date + 'T00:00:00');
      const dayName = d.toLocaleDateString('en-US', { weekday: 'long' });
      const formattedDate = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).replace(/ /g, '-');
      return [
        formattedDate,
        dayName,
        h.name || '',
        h.category || 'Company Holiday',
        h.description || ''
      ];
    });

    exportToXlsx(`Company_Holidays_${currentYear}.xlsx`, `${currentYear} Holidays`, headers, rows);
  };

  const isCalendarSubPageOpen = !!(showAddModal || deleteTargetHoliday || deleteTargetYear);

  return (
    <div className="crm-calendar-root">
      {/* ── INLINE PAGES: DECLARE / EDIT / DELETE HOLIDAY ── */}
      {showAddModal ? (
        <div className="cal-page-form-wrap">
          <div className="cal-page-form-card">
            <div className="modal-header">
              <div>
                <h3>{editingHolidayId ? 'Edit Public Holiday' : 'Declare Public Holiday'}</h3>
                <p>{editingHolidayId ? 'Update holiday details on the company calendar' : 'Add a public holiday to the company calendar'}</p>
              </div>
              <button
                type="button"
                className="cal-page-back-btn"
                onClick={() => {
                  setShowAddModal(false);
                  setEditingHolidayId(null);
                }}
              >
                ← Back
              </button>
            </div>

            <form onSubmit={handleSaveHoliday} className="modal-form">
              <div className="form-field">
                <label>Date *</label>
                <input
                  type="date"
                  required
                  min={`${managedYears[0]}-01-01`}
                  max={`${managedYears[1]}-12-31`}
                  value={newHolidayForm.date}
                  onChange={e => setNewHolidayForm({ ...newHolidayForm, date: e.target.value })}
                />
              </div>

              <div className="form-field">
                <label>Day</label>
                <input
                  type="text"
                  readOnly
                  tabIndex={-1}
                  aria-label="Day"
                  style={{ background: '#f8fafc', color: '#64748b' }}
                  value={newHolidayForm.date ? new Date(`${newHolidayForm.date}T00:00:00`).toLocaleDateString('en-US', { weekday: 'long' }) : ''}
                />
              </div>

              {/* Saved as the holiday's name, which the calendar and attendance show. A new holiday gets the
                  default category and icon; editing keeps the category, icon and notes it already has. */}
              <div className="form-field">
                <label>Description *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. New Year's Day, Pongal, Diwali"
                  value={newHolidayForm.name}
                  onChange={e => setNewHolidayForm({ ...newHolidayForm, name: e.target.value })}
                />
              </div>

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-modal-cancel"
                  onClick={() => {
                    setShowAddModal(false);
                    setEditingHolidayId(null);
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-modal-submit"
                  disabled={isSaving}
                >
                  {isSaving ? 'Saving...' : (editingHolidayId ? 'Save Changes' : 'Save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : (deleteTargetHoliday || deleteTargetYear) ? (
        <div className="cal-page-form-wrap">
          <div className="cal-page-form-card" style={{ maxWidth: '480px' }}>
            <div className="modal-header">
              <div>
                <h3>{deleteTargetYear ? `Delete ${deleteTargetYear} Calendar` : 'Delete Holiday'}</h3>
                <p>This action cannot be undone</p>
              </div>
              <button
                type="button"
                className="cal-page-back-btn"
                disabled={isSaving}
                onClick={closeDeletePage}
              >
                ← Back
              </button>
            </div>

            <div className="modal-form" style={{ gap: '0.75rem' }}>
              <p style={{ margin: 0, fontSize: '0.9rem', color: '#334155', lineHeight: 1.5 }}>
                {deleteTargetYear ? (
                  <>
                    Are you sure you want to delete the <strong>{deleteTargetYear}</strong> calendar? This removes
                    all {yearHolidays.length} holiday{yearHolidays.length === 1 ? '' : 's'} and any working-day changes
                    for the year. Attendance will no longer count those dates as holidays.
                  </>
                ) : (
                  <>Are you sure you want to remove <strong>{deleteTargetHoliday.name}</strong> from the company holiday calendar?</>
                )}
              </p>

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-modal-cancel"
                  disabled={isSaving}
                  onClick={closeDeletePage}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={deleteTargetYear ? confirmDeleteCalendar : confirmDeleteHoliday}
                  style={{
                    background: '#dc2626',
                    border: 'none',
                    color: '#ffffff',
                    borderRadius: '8px',
                    padding: '8px 18px',
                    fontSize: '0.85rem',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  {isSaving ? 'Deleting...' : (deleteTargetYear ? 'Delete Calendar' : 'Delete Holiday')}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {!isCalendarSubPageOpen && (
      <>
      {/* ── TOP HEADER / SUB-NAV TABS ── */}
      <div className="calendar-topbar-row">
        <div className="calendar-nav-tabs" role="tablist" aria-label="Calendar views">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'list'}
            className={`calendar-tab-btn ${viewMode === 'list' ? 'active' : ''}`}
            onClick={() => setViewMode('list')}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="8" y1="6" x2="21" y2="6"></line>
              <line x1="8" y1="12" x2="21" y2="12"></line>
              <line x1="8" y1="18" x2="21" y2="18"></line>
              <line x1="3" y1="6" x2="3.01" y2="6"></line>
              <line x1="3" y1="12" x2="3.01" y2="12"></line>
              <line x1="3" y1="18" x2="3.01" y2="18"></line>
            </svg>
            List View
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'year'}
            className={`calendar-tab-btn ${viewMode === 'year' ? 'active' : ''}`}
            onClick={() => setViewMode('year')}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="3" width="18" height="18" rx="2"></rect>
              <path d="M3 9h18M9 21V9"></path>
            </svg>
            Calendar View
          </button>
        </div>
        {canEditYear && viewMode === 'list' && (
          <div className="calendar-actions calendar-topbar-actions">
            {canDeleteCalendar && (
              <button
                type="button"
                className="calendar-btn-secondary calendar-delete-btn"
                onClick={() => setDeleteTargetYear(currentYear)}
              >
                Delete {currentYear} Calendar
              </button>
            )}
            <button
              type="button"
              className="calendar-btn-primary calendar-add-holiday-btn"
              onClick={() => openAddHolidayModal(currentYear === today.getFullYear() ? undefined : toDateKey(currentYear, 0, 1))}
            >
              + Add Holiday
            </button>
          </div>
        )}
      </div>

      {/* ═══════════════════════════════════════════════════
          VIEW 1: FULL YEAR, 12 MONTHS IN A 4 x 3 GRID
          ═══════════════════════════════════════════════════ */}
      {viewMode === 'year' && (
        <div className="calendar-main-layout">
          <div className="calendar-grid-container">
            <div className="calendar-nav-toolbar">
              <div className="nav-toolbar-left">
                <button type="button" className="nav-arrow-btn" disabled={yearIndex === 0} onClick={() => setCurrentYear(yearOptions[yearIndex - 1])} title="Previous Year" aria-label="Previous Year">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <polyline points="15 18 9 12 15 6"></polyline>
                  </svg>
                </button>
                <h3 className="current-year-heading">{currentYear}</h3>
                <button type="button" className="nav-arrow-btn" disabled={yearIndex === yearOptions.length - 1} onClick={() => setCurrentYear(yearOptions[yearIndex + 1])} title="Next Year" aria-label="Next Year">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <polyline points="9 18 15 12 9 6"></polyline>
                  </svg>
                </button>
                <button type="button" className="today-jump-btn" onClick={handleJumpToToday}>
                  Today
                </button>
              </div>

              <div className="nav-toolbar-right">
                <select
                  value={currentYear}
                  onChange={e => setCurrentYear(parseInt(e.target.value, 10))}
                  className="cal-year-select"
                  aria-label="Year"
                >
                  {yearOptions.map(y => (
                    <option key={y} value={y}>{yearLabel(y)}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="cal-year-grid">
              {yearMonths.map(month => (
                <section key={month.name} className="cal-month" aria-label={`${month.name} ${currentYear}`}>
                  <h4 className="cal-month-title">{month.name}</h4>

                  <div className="cal-month-days">
                    {WEEKDAY_NAMES.map(w => (
                      <span key={w} className={`cal-month-weekday ${w === 'Sun' ? 'is-off' : ''}`}>{w.slice(0, 2)}</span>
                    ))}
                    {month.days.map(d => {
                      const details = [
                        d.holiday && d.holiday.name,
                        d.isWorkingOverride && 'Working Day',
                        d.tasks.length > 0 && `${d.tasks.length} Task${d.tasks.length > 1 ? 's' : ''} Due:\n${d.tasks.map(t => t.title).join('\n')}`
                      ].filter(Boolean).join('\n');
                      const classes = [
                        'cal-month-day',
                        d.isWeeklyOffDay && 'is-off',
                        d.isWorkingOverride && 'is-working',
                        d.holiday && 'is-holiday',
                        d.dateKey === todayKey && 'is-today',
                        d.dateKey === selectedDateKey && 'is-selected'
                      ].filter(Boolean).join(' ');

                      return (
                        <span
                          key={d.dateKey}
                          ref={d.dateKey === selectedDateKey ? selectedDayRef : undefined}
                          className={classes}
                          style={d.day === 1 ? { gridColumnStart: month.leadingBlanks + 1 } : undefined}
                          title={details || undefined}
                        >
                          {d.day}
                          {d.tasks.length > 0 && <span className="cal-month-task-dot" />}
                        </span>
                      );
                    })}
                  </div>

                  {month.holidays.length > 0 && (
                    <ul className="cal-month-holidays">
                      {month.holidays.map(d => (
                        <li key={d.dateKey}>
                          <span className="cal-month-holiday-day">{d.day}</span>
                          <span>{d.holiday.name}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              ))}
            </div>

            {/* CALENDAR LEGEND FOOTER */}
            <div className="calendar-legend-bar">
              <div className="legend-item">
                <span className="legend-color-box leg-company"></span>
                <span>Company Holiday</span>
              </div>
              <div className="legend-item">
                <span className="legend-color-box leg-weekend"></span>
                <span>Weekly Off (Sunday)</span>
              </div>
              <div className="legend-item">
                <span className="legend-color-box leg-working"></span>
                <span>Working Sunday</span>
              </div>
              <div className="legend-item">
                <span className="cal-month-task-dot"></span>
                <span>Task Due</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════
          VIEW 2: HOLIDAYS MANAGEMENT TABLE (SINGLE PLACE FOR HR / ADMIN)
          ═══════════════════════════════════════════════════ */}
      {viewMode === 'list' && (() => {
        const filteredList = yearHolidays.filter(h => {
          const q = holidaySearch.trim().toLowerCase();
          const searchMatch = !q ||
            (h.name || '').toLowerCase().includes(q) ||
            (h.description || '').toLowerCase().includes(q) ||
            (h.category || '').toLowerCase().includes(q);
          return searchMatch;
        });

        return (
          <div className="holidays-list-container">
            <div className="holidays-list-toolbar">
              <div className="list-toolbar-left">
                <span className="year-title">{currentYear} {canManageHolidays ? 'Public' : 'Company'} Holidays</span>
                <span className="count-pill">{filteredList.length} Holiday{filteredList.length === 1 ? '' : 's'}</span>
              </div>

              <div className="list-toolbar-right">
                <div className="cal-search-wrap">
                  <span className="cal-search-icon">🔍</span>
                  <input
                    type="text"
                    className="cal-search-input"
                    placeholder="Search holiday..."
                    value={holidaySearch}
                    onChange={e => setHolidaySearch(e.target.value)}
                  />
                </div>

                <select
                  value={currentYear}
                  onChange={e => setCurrentYear(parseInt(e.target.value, 10))}
                  className="cal-year-select"
                >
                  {yearOptions.map(y => (
                    <option key={y} value={y}>{yearLabel(y)}</option>
                  ))}
                </select>

                <button
                  type="button"
                  className="calendar-btn-secondary calendar-export-btn"
                  onClick={handleExportHolidaysCSV}
                  title="Download holidays as Excel (.xlsx)"
                >
                  Export Excel
                </button>
              </div>
            </div>

            <div className={`holidays-table-card ${canEditYear ? '' : 'is-compact'}`}>
              {filteredList.length === 0 ? (
                <div className="holidays-empty-state">
                  <div style={{ fontSize: '2.2rem', marginBottom: '0.5rem' }}>🗓️</div>
                  <h4>No holidays scheduled for {currentYear}</h4>
                  <p>
                    {canEditYear
                      ? 'Click "+ Add Holiday" to schedule one.'
                      : 'No company holidays have been published by HR / Admin yet.'}
                  </p>
                </div>
              ) : (
                <div className="holidays-table-wrap">
                  <table className="cal-holidays-table">
                    <thead>
                      <tr>
                        <th className="col-date">Date</th>
                        <th className="col-day">Day</th>
                        <th className="col-name">Description</th>
                        {canEditYear && <th className="col-actions">Actions</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredList.map(h => {
                        const dateObj = new Date(h.date + 'T00:00:00');
                        const isPast = h.date < toDateKey(today.getFullYear(), today.getMonth(), today.getDate());

                        return (
                          <tr
                            key={h.id || h.date}
                            className={isPast ? 'is-past-row' : ''}
                          >
                            <td className="col-date">
                              <span
                                className="hol-date-link"
                                onClick={() => {
                                  const parts = h.date.split('-');
                                  setCurrentYear(parseInt(parts[0], 10));
                                  setSelectedDateKey(h.date);
                                  setViewMode('year');
                                }}
                                title="View on calendar"
                              >
                                {dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                              </span>
                            </td>
                            <td className="col-day">
                              {dateObj.toLocaleDateString('en-US', { weekday: 'long' })}
                            </td>
                            <td className="col-name">
                              <div className="hol-name-cell">
                                <span className="hol-emoji">{h.icon || '🎉'}</span>
                                <div>
                                  <div className="hol-title-text">{h.name}</div>
                                  {h.description && <div className="hol-notes-text">{h.description}</div>}
                                </div>
                              </div>
                            </td>
                            {canEditYear && (
                              <td className="col-actions">
                                <div className="hol-row-actions">
                                  <button
                                    type="button"
                                    className="hol-btn-edit"
                                    onClick={() => openEditHolidayModal(h)}
                                    title="Edit holiday"
                                  >
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    className="hol-btn-delete"
                                    onClick={() => handleDeleteHoliday(h.id, h.name)}
                                    title="Delete holiday"
                                  >
                                    Delete
                                  </button>
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        );
      })()}
      </>
      )}
    </div>
  );
}
