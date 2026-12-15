import React, { useState, useEffect, useMemo, useCallback } from 'react';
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

export default function Calendar({ user, isActive = true, onNavigateToTask }) {
  const today = new Date();
  const [currentYear, setCurrentYear] = useState(today.getFullYear());
  const [currentMonth, setCurrentMonth] = useState(today.getMonth()); // 0-11
  const [viewMode, setViewMode] = useState('month'); // 'month' | 'list' | 'policy'

  // Selected date for day details drawer
  const [selectedDateKey, setSelectedDateKey] = useState(toDateKey(today.getFullYear(), today.getMonth(), today.getDate()));

  // Company holidays from backend (managed by HR / Admin)
  const [customHolidays, setCustomHolidays] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [holidaySearch, setHolidaySearch] = useState('');

  // Modal to add / edit / delete company holiday
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingHolidayId, setEditingHolidayId] = useState(null);
  const [deleteTargetHoliday, setDeleteTargetHoliday] = useState(null);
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

  // ── MONTH GRID MATRIX CALCULATION (Monday-first standard) ──
  const calendarGrid = useMemo(() => {
    const firstDayOfMonth = new Date(currentYear, currentMonth, 1);
    const lastDayOfMonth = new Date(currentYear, currentMonth + 1, 0);

    // Get day of week for 1st of month: 0=Sun, 1=Mon, ..., 6=Sat
    // Convert to Monday=0, ..., Sunday=6
    let startingDay = firstDayOfMonth.getDay() - 1;
    if (startingDay === -1) startingDay = 6;

    const totalDaysInMonth = lastDayOfMonth.getDate();
    const prevMonthLastDay = new Date(currentYear, currentMonth, 0).getDate();

    const days = [];

    // Leading days from previous month
    for (let i = startingDay - 1; i >= 0; i--) {
      const prevDay = prevMonthLastDay - i;
      const prevDate = new Date(currentYear, currentMonth - 1, prevDay);
      const key = toDateKey(prevDate.getFullYear(), prevDate.getMonth(), prevDay);
      days.push({
        date: prevDate,
        dayNumber: prevDay,
        dateKey: key,
        isCurrentMonth: false,
        holiday: getHolidayForDate(key, customHolidays),
        isWeekend: isWeeklyOff(prevDate),
        tasks: tasksByDate.get(key) || []
      });
    }

    // Days of current month
    for (let day = 1; day <= totalDaysInMonth; day++) {
      const d = new Date(currentYear, currentMonth, day);
      const key = toDateKey(currentYear, currentMonth, day);
      days.push({
        date: d,
        dayNumber: day,
        dateKey: key,
        isCurrentMonth: true,
        holiday: getHolidayForDate(key, customHolidays),
        isWeekend: isWeeklyOff(d),
        tasks: tasksByDate.get(key) || []
      });
    }

    // Trailing days from next month to make complete weeks (multiples of 7)
    const remaining = (7 - (days.length % 7)) % 7;
    for (let i = 1; i <= remaining; i++) {
      const nextDate = new Date(currentYear, currentMonth + 1, i);
      const key = toDateKey(nextDate.getFullYear(), nextDate.getMonth(), i);
      days.push({
        date: nextDate,
        dayNumber: i,
        dateKey: key,
        isCurrentMonth: false,
        holiday: getHolidayForDate(key, customHolidays),
        isWeekend: isWeeklyOff(nextDate),
        tasks: tasksByDate.get(key) || []
      });
    }

    return days;
  }, [currentYear, currentMonth, customHolidays, tasksByDate]);

  // Selected Day Details
  const selectedDayInfo = useMemo(() => {
    if (!selectedDateKey) return null;
    const parts = selectedDateKey.split('-');
    const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    const holiday = getHolidayForDate(selectedDateKey, customHolidays);
    const weekend = isWeeklyOff(d);
    const isWorkingOverride = !!(holiday && holiday.isWorkingDay);
    const isDeclaredHoliday = !!(holiday && !isWorkingOverride && holiday.isLeave !== false);
    const dayTasks = tasksByDate.get(selectedDateKey) || [];

    return {
      date: d,
      dateKey: selectedDateKey,
      formattedDate: d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }),
      holiday,
      isDeclaredHoliday,
      isWorkingOverride,
      isWeekend: weekend,
      tasks: dayTasks
    };
  }, [selectedDateKey, customHolidays, tasksByDate]);

  // ── NAVIGATION HANDLERS ──
  const handlePrevMonth = () => {
    if (currentMonth === 0) {
      setCurrentMonth(11);
      setCurrentYear(prev => prev - 1);
    } else {
      setCurrentMonth(prev => prev - 1);
    }
  };

  const handleNextMonth = () => {
    if (currentMonth === 11) {
      setCurrentMonth(0);
      setCurrentYear(prev => prev + 1);
    } else {
      setCurrentMonth(prev => prev + 1);
    }
  };

  const handleJumpToToday = () => {
    const now = new Date();
    setCurrentYear(now.getFullYear());
    setCurrentMonth(now.getMonth());
    setSelectedDateKey(toDateKey(now.getFullYear(), now.getMonth(), now.getDate()));
  };

  // 2024 up to five years ahead, plus the year on screen if the month arrows went further
  const yearOptions = [];
  for (let y = Math.min(2024, currentYear); y <= Math.max(today.getFullYear() + 5, currentYear); y++) yearOptions.push(y);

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

  // ── CHANGE WEEK OFF TO WORKING DAY & REVERT (HR / ADMIN) ──
  const handleMarkAsWorkingDay = async (dateKey) => {
    if (!dateKey || isSaving) return;
    setIsSaving(true);
    try {
      await api.post('/holidays/override', {
        date: dateKey,
        name: 'Working Day',
        category: 'Working Day',
        isWorkingDay: true
      });
      alert('Week off changed to Working Day.', 'success');
      fetchCalendarData();
    } catch (err) {
      alert('Failed to mark as working day: ' + err.message, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleRevertWorkingDay = async (holidayRecord) => {
    if (!holidayRecord?.id || isSaving) return;
    setIsSaving(true);
    try {
      await api.delete(`/holidays/${holidayRecord.id}`);
      alert('Changed back to Week Off.', 'info');
      fetchCalendarData();
    } catch (err) {
      alert('Failed to revert to week off: ' + err.message, 'error');
    } finally {
      setIsSaving(false);
    }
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

  // Helper for category badge styling
  const getCategoryClass = (cat) => {
    if (!cat) return 'cat-general';
    const c = cat.toLowerCase();
    if (c.includes('national')) return 'cat-national';
    if (c.includes('tamil')) return 'cat-tamil';
    if (c.includes('religious') || c.includes('festival')) return 'cat-festival';
    if (c.includes('company')) return 'cat-company';
    return 'cat-general';
  };

  const isCalendarSubPageOpen = !!(showAddModal || deleteTargetHoliday);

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
      ) : deleteTargetHoliday ? (
        <div className="cal-page-form-wrap">
          <div className="cal-page-form-card" style={{ maxWidth: '480px' }}>
            <div className="modal-header">
              <div>
                <h3>Delete Holiday</h3>
                <p>This action cannot be undone</p>
              </div>
              <button
                type="button"
                className="cal-page-back-btn"
                disabled={isSaving}
                onClick={() => setDeleteTargetHoliday(null)}
              >
                ← Back
              </button>
            </div>

            <div className="modal-form" style={{ gap: '0.75rem' }}>
              <p style={{ margin: 0, fontSize: '0.9rem', color: '#334155', lineHeight: 1.5 }}>
                Are you sure you want to remove <strong>{deleteTargetHoliday.name}</strong> from the company holiday calendar?
              </p>

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-modal-cancel"
                  disabled={isSaving}
                  onClick={() => setDeleteTargetHoliday(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={confirmDeleteHoliday}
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
                  {isSaving ? 'Deleting...' : 'Delete Holiday'}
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
            aria-selected={viewMode === 'month'}
            className={`calendar-tab-btn ${viewMode === 'month' ? 'active' : ''}`}
            onClick={() => setViewMode('month')}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="3" width="18" height="18" rx="2"></rect>
              <path d="M3 9h18M9 21V9"></path>
            </svg>
            Month View
          </button>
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
            Holidays ({yearHolidays.length})
          </button>
        </div>
        {canManageHolidays && viewMode === 'list' && (
          <button
            type="button"
            className="calendar-btn-primary calendar-add-holiday-btn"
            onClick={() => openAddHolidayModal(currentYear === today.getFullYear() ? undefined : toDateKey(currentYear, 0, 1))}
          >
            + Add Holiday
          </button>
        )}
      </div>

      {/* ═══════════════════════════════════════════════════
          VIEW 1: MONTHLY INTERACTIVE CALENDAR GRID
          ═══════════════════════════════════════════════════ */}
      {viewMode === 'month' && (
        <div className="calendar-main-layout">
          {/* LEFT: CALENDAR GRID CONTAINER */}
          <div className="calendar-grid-container">
            {/* NAVIGATOR BAR */}
            <div className="calendar-nav-toolbar">
              <div className="nav-toolbar-left">
                <button className="nav-arrow-btn" onClick={handlePrevMonth} title="Previous Month">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <polyline points="15 18 9 12 15 6"></polyline>
                  </svg>
                </button>
                <h3 className="current-month-heading">
                  {MONTH_NAMES[currentMonth]} {currentYear}
                </h3>
                <button className="nav-arrow-btn" onClick={handleNextMonth} title="Next Month">
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <polyline points="9 18 15 12 9 6"></polyline>
                  </svg>
                </button>
                <button className="today-jump-btn" onClick={handleJumpToToday}>
                  Today
                </button>
              </div>

              <div className="nav-toolbar-right">
                <select
                  value={currentMonth}
                  onChange={e => setCurrentMonth(parseInt(e.target.value, 10))}
                  className="cal-month-select"
                >
                  {MONTH_NAMES.map((name, idx) => (
                    <option key={name} value={idx}>{name}</option>
                  ))}
                </select>

                <select
                  value={currentYear}
                  onChange={e => setCurrentYear(parseInt(e.target.value, 10))}
                  className="cal-year-select"
                >
                  {yearOptions.map(y => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* WEEKDAY LABELS HEADER (Mon - Sun) */}
            <div className="calendar-weekdays-row">
              {WEEKDAY_NAMES.map((w, idx) => {
                const isWknd = idx === 6; // Sun
                return (
                  <div key={w} className={`weekday-col-header ${isWknd ? 'weekend-col' : ''}`}>
                    <span>{w}</span>
                    {isWknd && <span className="off-pill">Off</span>}
                  </div>
                );
              })}
            </div>

            {/* 7x5 / 7x6 CALENDAR CELLS GRID */}
            <div className="calendar-cells-grid">
              {calendarGrid.map((dayObj, index) => {
                const isToday = toDateKey(today.getFullYear(), today.getMonth(), today.getDate()) === dayObj.dateKey;
                const isSelected = selectedDateKey === dayObj.dateKey;
                const isWorkingOverride = !!(dayObj.holiday && dayObj.holiday.isWorkingDay);
                const hasHoliday = !!(dayObj.holiday && !isWorkingOverride && dayObj.holiday.isLeave !== false);
                const effectiveWeekend = dayObj.isWeekend && !isWorkingOverride;
                const showWorkingOverride = dayObj.isWeekend && isWorkingOverride;

                return (
                  <div
                    key={index}
                    onClick={() => setSelectedDateKey(dayObj.dateKey)}
                    className={`cal-day-cell 
                      ${!dayObj.isCurrentMonth ? 'other-month' : ''} 
                      ${effectiveWeekend ? 'weekend-day' : ''} 
                      ${hasHoliday ? 'holiday-day' : ''} 
                      ${showWorkingOverride ? 'working-override-day' : ''} 
                      ${isToday ? 'today-day' : ''}
                      ${isSelected ? 'selected-day' : ''}
                    `}
                  >
                    <div className="cell-top-bar">
                      <span className={`day-number ${isToday ? 'today-circle' : ''}`}>
                        {dayObj.dayNumber}
                      </span>
                      {isToday && <span className="today-chip">Today</span>}
                    </div>

                    <div className="cell-content-area">
                      {/* HOLIDAY BADGE */}
                      {hasHoliday && (
                        <div
                          className={`cal-holiday-chip ${getCategoryClass(dayObj.holiday.category)}`}
                          title={`${dayObj.holiday.name} (${dayObj.holiday.category || 'Company Holiday'})`}
                        >
                          <span className="chip-icon">{dayObj.holiday.icon || '🎉'}</span>
                          <span className="chip-text">{dayObj.holiday.name}</span>
                        </div>
                      )}

                      {/* WORKING DAY OVERRIDE BADGE */}
                      {showWorkingOverride && (
                        <div className="cal-working-chip" title="Changed from Weekly Off to Working Day">
                          <span className="chip-text">Working Day</span>
                        </div>
                      )}

                      {/* TASK DEADLINE PILL */}
                      {dayObj.tasks.length > 0 && (
                        <div className="cal-task-chip" title={`${dayObj.tasks.length} task(s) due today`}>
                          <span className="chip-task-dot"></span>
                          <span className="chip-text">{dayObj.tasks.length} Task{dayObj.tasks.length > 1 ? 's' : ''} Due</span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* CALENDAR LEGEND FOOTER */}
            <div className="calendar-legend-bar">
              <div className="legend-item">
                <span className="legend-color-box leg-company"></span>
                <span>Company Holiday</span>
              </div>
              <div className="legend-item">
                <span className="legend-color-box leg-festival"></span>
                <span>Festival Holiday</span>
              </div>
              <div className="legend-item">
                <span className="legend-color-box leg-weekend"></span>
                <span>Weekly Off (Sunday)</span>
              </div>
              <div className="legend-item">
                <span className="legend-color-box leg-task"></span>
                <span>Task Deadline</span>
              </div>
            </div>
          </div>

          {/* RIGHT: DAY DETAILS INSPECTOR DRAWER */}
          <div className="calendar-day-drawer">
            {selectedDayInfo ? (
              <div className="day-inspector-content">
                <div className="day-inspector-header">
                  <div className="inspector-date-display">
                    <span className="insp-day-num">{selectedDayInfo.date.getDate()}</span>
                    <div>
                      <div className="insp-month-year">
                        {MONTH_NAMES[selectedDayInfo.date.getMonth()]} {selectedDayInfo.date.getFullYear()}
                      </div>
                      <div className="insp-weekday">
                        {selectedDayInfo.date.toLocaleDateString('en-US', { weekday: 'long' })}
                      </div>
                    </div>
                  </div>
                  {toDateKey(today.getFullYear(), today.getMonth(), today.getDate()) === selectedDayInfo.dateKey && (
                    <span className="inspector-today-pill">Today</span>
                  )}
                </div>

                {/* DAY STATUS CARD */}
                <div className="inspector-status-box">
                  {selectedDayInfo.isDeclaredHoliday ? (
                    <div className="holiday-info-card">
                      <div className="holiday-card-top">
                        <span className="holiday-large-icon">{selectedDayInfo.holiday.icon || '🎉'}</span>
                        <div>
                          <h4 className="holiday-name">{selectedDayInfo.holiday.name}</h4>
                          <span className={`holiday-category-badge ${getCategoryClass(selectedDayInfo.holiday.category)}`}>
                            {selectedDayInfo.holiday.category || 'Company Holiday'}
                          </span>
                        </div>
                      </div>
                      <p className="holiday-desc">
                        {selectedDayInfo.holiday.description || 'Declared company holiday.'}
                      </p>

                      {canManageHolidays && selectedDayInfo.holiday.id && (
                        <div className="inspector-hol-actions">
                          <button
                            type="button"
                            className="btn-edit-hol"
                            onClick={() => openEditHolidayModal(selectedDayInfo.holiday)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn-delete-custom-hol"
                            onClick={() => handleDeleteHoliday(selectedDayInfo.holiday.id, selectedDayInfo.holiday.name)}
                          >
                            Delete Holiday
                          </button>
                        </div>
                      )}
                    </div>
                  ) : selectedDayInfo.isWorkingOverride && selectedDayInfo.isWeekend ? (
                    <div className="working-day-card override-active">
                      <div>
                        <h4>Working Day</h4>
                        <p>Office hours: <span style={{ whiteSpace: 'nowrap' }}>9:00 AM – 6:00 PM</span> • Weekly off changed to working day.</p>
                      </div>
                    </div>
                  ) : selectedDayInfo.isWeekend ? (
                    <div className="weekend-info-card">
                      <div>
                        <h4>Company Weekly Off</h4>
                        <p>Sunday is a non-working day.</p>
                      </div>
                    </div>
                  ) : (
                    <div className="working-day-card">
                      <div>
                        <h4>Regular Working Day</h4>
                        <p>Office hours: <span style={{ whiteSpace: 'nowrap' }}>9:00 AM – 6:00 PM</span></p>
                      </div>
                    </div>
                  )}

                  {canManageHolidays && !selectedDayInfo.isDeclaredHoliday && (
                    <div className="inspector-day-actions">
                      {selectedDayInfo.isWorkingOverride && selectedDayInfo.isWeekend && (
                        <button
                          type="button"
                          className="btn-revert-weekoff"
                          disabled={isSaving}
                          onClick={() => handleRevertWorkingDay(selectedDayInfo.holiday)}
                        >
                          Change Back to Week Off
                        </button>
                      )}
                      {!selectedDayInfo.isWorkingOverride && selectedDayInfo.isWeekend && (
                        <button
                          type="button"
                          className="btn-mark-working-day"
                          disabled={isSaving}
                          onClick={() => handleMarkAsWorkingDay(selectedDayInfo.dateKey)}
                        >
                          Change to Working Day
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-add-date-holiday"
                        onClick={() => openAddHolidayModal(selectedDayInfo.dateKey)}
                      >
                        + Declare Holiday on This Date
                      </button>
                    </div>
                  )}
                </div>

                {/* TASKS DUE ON THIS DAY */}
                <div className="inspector-tasks-section">
                  <div className="inspector-section-header">
                    <h4>Tasks Due on this Day ({selectedDayInfo.tasks.length})</h4>
                  </div>

                  {selectedDayInfo.tasks.length === 0 ? (
                    <div className="no-tasks-state">
                      No task deadlines scheduled for this date.
                    </div>
                  ) : (
                    <div className="tasks-mini-list">
                      {selectedDayInfo.tasks.map(t => (
                        <div
                          key={t.id}
                          className="task-mini-item"
                          onClick={() => onNavigateToTask && onNavigateToTask(t)}
                        >
                          <div className="task-mini-title">{t.title}</div>
                          <div className="task-mini-meta">
                            <span className={`task-status-tag status-${(t.status || 'todo').toLowerCase().replace(/\s+/g, '-')}`}>
                              {t.status}
                            </span>
                            {t.projectName && <span className="task-proj-tag">{t.projectName}</span>}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : null}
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
                    <option key={y} value={y}>{y}</option>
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

            <div className={`holidays-table-card ${canManageHolidays ? '' : 'is-compact'}`}>
              {filteredList.length === 0 ? (
                <div className="holidays-empty-state">
                  <div style={{ fontSize: '2.2rem', marginBottom: '0.5rem' }}>🗓️</div>
                  <h4>No holidays scheduled for {currentYear}</h4>
                  <p>
                    {canManageHolidays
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
                        {canManageHolidays && <th className="col-actions">Actions</th>}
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
                                  setCurrentMonth(parseInt(parts[1], 10) - 1);
                                  setSelectedDateKey(h.date);
                                  setViewMode('month');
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
                            {canManageHolidays && (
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
