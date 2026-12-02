import React, { useState, useEffect, useMemo } from 'react';
import { api } from '../../../api/client';
import './Calendar.css';
import { useAlert } from '../../../context/AlertContext';
import ApplyLeaveModal from './ApplyLeaveModal';
import {
  HOLIDAYS_DATABASE,
  isWeekend,
  getHolidayForDate,
  getLongWeekendInfo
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

export default function Calendar({ user, onNavigateToTask }) {
  const today = new Date();
  const [currentYear, setCurrentYear] = useState(today.getFullYear());
  const [currentMonth, setCurrentMonth] = useState(today.getMonth()); // 0-11
  const [viewMode, setViewMode] = useState('month'); // 'month' | 'list' | 'policy'

  // Selected date for day details drawer
  const [selectedDateKey, setSelectedDateKey] = useState(toDateKey(today.getFullYear(), today.getMonth(), today.getDate()));

  // Company holidays from backend (managed by HR / Admin)
  const [customHolidays, setCustomHolidays] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(false);
  const [filterCategory, setFilterCategory] = useState('ALL');
  const [holidaySearch, setHolidaySearch] = useState('');

  // Modal to add / edit / delete company holiday
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingHolidayId, setEditingHolidayId] = useState(null);
  const [deleteTargetHoliday, setDeleteTargetHoliday] = useState(null);
  const [showApplyLeaveModal, setShowApplyLeaveModal] = useState(false);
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
  const fetchCalendarData = async () => {
    setLoading(true);
    try {
      const [customRes, tasksRes] = await Promise.all([
        api.get('/holidays').catch(() => []),
        api.get('/tasks').catch(() => [])
      ]);
      setCustomHolidays(customRes || []);
      setTasks(tasksRes || []);
    } catch (err) {
      console.error('Error fetching calendar data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCalendarData();
  }, []);

  // ── ALL COMPANY HOLIDAYS (HR / ADMIN MANAGED) ──
  const allHolidays = useMemo(() => {
    const map = new Map();
    HOLIDAYS_DATABASE.forEach(h => map.set(h.date, h));
    customHolidays.forEach(h => map.set(h.date, h));
    return Array.from(map.values()).sort((a, b) => new Date(a.date) - new Date(b.date));
  }, [customHolidays]);

  // Holidays for current selected year
  const yearHolidays = useMemo(() => {
    return allHolidays.filter(h => {
      const y = parseInt(h.date.split('-')[0], 10);
      return y === currentYear;
    });
  }, [allHolidays, currentYear]);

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
        isWeekend: isWeekend(prevDate),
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
        isWeekend: isWeekend(d),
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
        isWeekend: isWeekend(nextDate),
        tasks: tasksByDate.get(key) || []
      });
    }

    return days;
  }, [currentYear, currentMonth, customHolidays, tasksByDate]);

  // ── MONTH STATISTICS ──
  const monthStats = useMemo(() => {
    let workingDays = 0;
    let weekendDays = 0;
    let holidayDays = 0;

    const lastDayOfMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    for (let d = 1; d <= lastDayOfMonth; d++) {
      const dateObj = new Date(currentYear, currentMonth, d);
      const key = toDateKey(currentYear, currentMonth, d);
      const hol = getHolidayForDate(key, customHolidays);
      const weekend = isWeekend(dateObj);

      if (weekend) {
        weekendDays++;
      } else if (hol) {
        holidayDays++;
      } else {
        workingDays++;
      }
    }

    return { workingDays, weekendDays, holidayDays, totalDays: lastDayOfMonth };
  }, [currentYear, currentMonth, customHolidays]);

  // ── UPCOMING 3 HOLIDAYS ──
  const upcomingHolidays = useMemo(() => {
    const now = new Date();
    const todayStr = toDateKey(now.getFullYear(), now.getMonth(), now.getDate());
    return allHolidays
      .filter(h => h.date >= todayStr)
      .slice(0, 4);
  }, [allHolidays]);

  // Selected Day Details
  const selectedDayInfo = useMemo(() => {
    if (!selectedDateKey) return null;
    const parts = selectedDateKey.split('-');
    const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    const holiday = getHolidayForDate(selectedDateKey, customHolidays);
    const weekend = isWeekend(d);
    const dayTasks = tasksByDate.get(selectedDateKey) || [];
    const longWeekendNote = getLongWeekendInfo(selectedDateKey);

    return {
      date: d,
      dateKey: selectedDateKey,
      formattedDate: d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }),
      holiday,
      isWeekend: weekend,
      tasks: dayTasks,
      longWeekendNote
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

  const openAddHolidayModal = (defaultDateKey) => {
    setEditingHolidayId(null);
    setNewHolidayForm({
      date: defaultDateKey || toDateKey(today.getFullYear(), today.getMonth(), today.getDate()),
      name: '',
      category: 'Company Holiday',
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
      alert('Please enter date and holiday title.');
      return;
    }
    setIsSaving(true);
    try {
      if (editingHolidayId) {
        await api.put(`/holidays/${editingHolidayId}`, newHolidayForm);
        alert(`Holiday "${newHolidayForm.name}" updated successfully!`, 'success');
      } else {
        await api.post('/holidays', newHolidayForm);
        alert(`Company holiday "${newHolidayForm.name}" added successfully!`, 'success');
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

  return (
    <div className="crm-calendar-root">
      {/* ── TOP HEADER / TOOLBAR ── */}
      <div className="calendar-header-card">
        <div className="calendar-header-left">
          <div className="calendar-icon-badge">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5">
              <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
              <line x1="16" y1="2" x2="16" y2="6"></line>
              <line x1="8" y1="2" x2="8" y2="6"></line>
              <line x1="3" y1="10" x2="21" y2="10"></line>
            </svg>
          </div>
          <div>
            <h2 className="calendar-title">Company Calendar & Holidays</h2>
            <p className="calendar-subtitle">
              HR & Admin managed holidays • Sat & Sun weekly off {loading ? '• Syncing...' : ''}
            </p>
          </div>
        </div>

        <div className="calendar-header-right">
          <div className="calendar-view-pills">
            <button
              className={`calendar-tab-pill ${viewMode === 'month' ? 'active' : ''}`}
              onClick={() => setViewMode('month')}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="3" width="18" height="18" rx="2"></rect>
                <path d="M3 9h18M9 21V9"></path>
              </svg>
              Month View
            </button>
            <button
              className={`calendar-tab-pill ${viewMode === 'list' ? 'active' : ''}`}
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
            <button
              className={`calendar-tab-pill ${viewMode === 'policy' ? 'active' : ''}`}
              onClick={() => setViewMode('policy')}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="12" y1="16" x2="12" y2="12"></line>
                <line x1="12" y1="8" x2="12.01" y2="8"></line>
              </svg>
              Leave Policy
            </button>
          </div>

          <div className="calendar-actions">
            <button
              className="calendar-btn-secondary"
              onClick={handleExportHolidaysCSV}
              title="Download holidays as Excel (.xlsx)"
            >
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                <polyline points="7 10 12 15 17 10"></polyline>
                <line x1="12" y1="15" x2="12" y2="3"></line>
              </svg>
              Export
            </button>
            <button
              className="calendar-btn-secondary"
              onClick={() => setShowApplyLeaveModal(true)}
              title="Apply for Leave"
              style={{ background: '#fef2f2', borderColor: '#fca5a5', color: '#b91c1c', fontWeight: 600 }}
            >
              🌴 Apply Leave
            </button>
            {canManageHolidays && (
              <button
                className="calendar-btn-primary"
                onClick={() => openAddHolidayModal(selectedDateKey)}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <line x1="12" y1="5" x2="12" y2="19"></line>
                  <line x1="5" y1="12" x2="19" y2="12"></line>
                </svg>
                Add Holiday
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ── KPI BANNER CARDS ── */}
      <div className="calendar-kpi-grid">
        <div className="cal-kpi-card">
          <div className="cal-kpi-header">
            <span className="cal-kpi-title">Selected Month</span>
            <span className="cal-kpi-icon" style={{ background: '#eff6ff', color: '#2563eb' }}>📅</span>
          </div>
          <div className="cal-kpi-val">{MONTH_NAMES[currentMonth]} {currentYear}</div>
          <div className="cal-kpi-meta">{monthStats.workingDays} Working Days • {monthStats.weekendDays} Weekend Offs</div>
        </div>

        <div className="cal-kpi-card">
          <div className="cal-kpi-header">
            <span className="cal-kpi-title">Holidays in {currentYear}</span>
            <span className="cal-kpi-icon" style={{ background: '#fef3c7', color: '#d97706' }}>🗓️</span>
          </div>
          <div className="cal-kpi-val">{yearHolidays.length} <span className="kpi-unit">Days</span></div>
          <div className="cal-kpi-meta">Managed by HR & Admin</div>
        </div>

        <div className="cal-kpi-card">
          <div className="cal-kpi-header">
            <span className="cal-kpi-title">Weekly Off Policy</span>
            <span className="cal-kpi-icon" style={{ background: '#dcfce7', color: '#16a34a' }}>🏖️</span>
          </div>
          <div className="cal-kpi-val">Sat & Sun</div>
          <div className="cal-kpi-meta">Standard weekend offs</div>
        </div>

        <div className="cal-kpi-card">
          <div className="cal-kpi-header">
            <span className="cal-kpi-title">Next Upcoming Holiday</span>
            <span className="cal-kpi-icon" style={{ background: '#f3e8ff', color: '#7c3aed' }}>✨</span>
          </div>
          <div className="cal-kpi-val" style={{ fontSize: '1.15rem', marginTop: '2px' }}>
            {upcomingHolidays[0] ? `${upcomingHolidays[0].icon || '🎉'} ${upcomingHolidays[0].name}` : 'None scheduled'}
          </div>
          <div className="cal-kpi-meta">
            {upcomingHolidays[0] ? new Date(upcomingHolidays[0].date + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', weekday: 'short' }) : 'Add holidays in Holidays tab'}
          </div>
        </div>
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
                  {[2024, 2025, 2026, 2027, 2028].map(y => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* WEEKDAY LABELS HEADER (Mon - Sun) */}
            <div className="calendar-weekdays-row">
              {WEEKDAY_NAMES.map((w, idx) => {
                const isWknd = idx === 5 || idx === 6; // Sat, Sun
                return (
                  <div key={w} className={`weekday-col-header ${isWknd ? 'weekend-col' : ''}`}>
                    <span>{w}</span>
                    {isWknd && <span className="off-pill">Leave</span>}
                  </div>
                );
              })}
            </div>

            {/* 7x5 / 7x6 CALENDAR CELLS GRID */}
            <div className="calendar-cells-grid">
              {calendarGrid.map((dayObj, index) => {
                const isToday = toDateKey(today.getFullYear(), today.getMonth(), today.getDate()) === dayObj.dateKey;
                const isSelected = selectedDateKey === dayObj.dateKey;
                const hasHoliday = !!dayObj.holiday;

                return (
                  <div
                    key={index}
                    onClick={() => setSelectedDateKey(dayObj.dateKey)}
                    className={`cal-day-cell 
                      ${!dayObj.isCurrentMonth ? 'other-month' : ''} 
                      ${dayObj.isWeekend ? 'weekend-day' : ''} 
                      ${hasHoliday ? 'holiday-day' : ''} 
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
                <span>Weekend Off (Sat & Sun)</span>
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
                  {selectedDayInfo.holiday ? (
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
                      {selectedDayInfo.longWeekendNote && (
                        <div className="long-weekend-banner">
                          {selectedDayInfo.longWeekendNote}
                        </div>
                      )}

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
                  ) : selectedDayInfo.isWeekend ? (
                    <div className="weekend-info-card">
                      <span className="weekend-icon">🏖️</span>
                      <div>
                        <h4>Company Weekly Off</h4>
                        <p>Saturday & Sunday are non-working days as per company policy.</p>
                      </div>
                    </div>
                  ) : (
                    <div className="working-day-card">
                      <span className="work-icon">💼</span>
                      <div>
                        <h4>Regular Working Day</h4>
                        <p>Office hours: <span style={{ whiteSpace: 'nowrap' }}>9:00 AM – 6:00 PM</span></p>
                      </div>
                    </div>
                  )}

                  {canManageHolidays && !selectedDayInfo.holiday && (
                    <button
                      type="button"
                      className="btn-add-date-holiday"
                      onClick={() => openAddHolidayModal(selectedDayInfo.dateKey)}
                    >
                      + Declare Holiday on This Date
                    </button>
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

                {/* UPCOMING HOLIDAYS LIST PREVIEW */}
                <div className="inspector-upcoming-section">
                  <div className="inspector-section-header">
                    <h4>Upcoming Company Holidays</h4>
                  </div>
                  <div className="upcoming-mini-list">
                    {upcomingHolidays.map(uh => (
                      <div
                        key={uh.date}
                        className="upcoming-item-card"
                        onClick={() => {
                          const parts = uh.date.split('-');
                          setCurrentYear(parseInt(parts[0], 10));
                          setCurrentMonth(parseInt(parts[1], 10) - 1);
                          setSelectedDateKey(uh.date);
                        }}
                      >
                        <span className="upcoming-icon">{uh.icon || '✨'}</span>
                        <div className="upcoming-text">
                          <div className="upcoming-title">{uh.name}</div>
                          <div className="upcoming-date">
                            {new Date(uh.date + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', weekday: 'short' })}
                          </div>
                        </div>
                        <span className="upcoming-arrow">→</span>
                      </div>
                    ))}
                  </div>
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
          const catMatch = filterCategory === 'ALL' || (h.category || '').toLowerCase() === filterCategory.toLowerCase();
          const q = holidaySearch.trim().toLowerCase();
          const searchMatch = !q ||
            (h.name || '').toLowerCase().includes(q) ||
            (h.description || '').toLowerCase().includes(q) ||
            (h.category || '').toLowerCase().includes(q);
          return catMatch && searchMatch;
        });

        return (
          <div className="holidays-list-container">
            <div className="holidays-list-toolbar">
              <div className="list-toolbar-left">
                <span className="year-title">{currentYear} Company Holidays</span>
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
                  value={filterCategory}
                  onChange={e => setFilterCategory(e.target.value)}
                  className="cal-year-select"
                >
                  <option value="ALL">All Categories</option>
                  <option value="Company Holiday">Company Holiday</option>
                  <option value="Festival Holiday">Festival Holiday</option>
                  <option value="Public Holiday">Public Holiday</option>
                  <option value="Team Event">Team Event</option>
                </select>

                <select
                  value={currentYear}
                  onChange={e => setCurrentYear(parseInt(e.target.value, 10))}
                  className="cal-year-select"
                >
                  {[2024, 2025, 2026, 2027, 2028].map(y => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>

                {canManageHolidays && (
                  <button
                    type="button"
                    className="calendar-btn-primary"
                    onClick={() => openAddHolidayModal(`${currentYear}-01-01`)}
                  >
                    + Add Holiday
                  </button>
                )}
              </div>
            </div>

            <div className="holidays-table-card">
              {filteredList.length === 0 ? (
                <div className="holidays-empty-state">
                  <div style={{ fontSize: '2.2rem', marginBottom: '0.5rem' }}>🗓️</div>
                  <h4>No holidays scheduled for {currentYear}</h4>
                  <p>
                    {canManageHolidays
                      ? 'Click "+ Add Holiday" above to add company holidays for your team.'
                      : 'No company holidays have been published by HR / Admin yet.'}
                  </p>
                  {canManageHolidays && (
                    <button
                      type="button"
                      className="calendar-btn-primary"
                      style={{ margin: '0.85rem auto 0 auto' }}
                      onClick={() => openAddHolidayModal()}
                    >
                      + Add First Holiday
                    </button>
                  )}
                </div>
              ) : (
                <div className="holidays-table-wrap">
                  <table className="cal-holidays-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Day</th>
                        <th>Holiday Name</th>
                        <th>Category</th>
                        <th>Description</th>
                        {canManageHolidays && <th style={{ textAlign: 'right' }}>Actions</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredList.map(h => {
                        const dateObj = new Date(h.date + 'T00:00:00');
                        const isPast = h.date < toDateKey(today.getFullYear(), today.getMonth(), today.getDate());
                        const longWeekendNote = getLongWeekendInfo(h.date);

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
                                  {longWeekendNote && (
                                    <div className="hol-lw-hint">{longWeekendNote}</div>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td>
                              <span className={`card-category-tag ${getCategoryClass(h.category)}`}>
                                {h.category || 'Company Holiday'}
                              </span>
                            </td>
                            <td className="col-desc">
                              {h.description || '--'}
                            </td>
                            {canManageHolidays && (
                              <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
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

      {/* ═══════════════════════════════════════════════════
          VIEW 3: COMPANY LEAVE POLICY
          ═══════════════════════════════════════════════════ */}
      {viewMode === 'policy' && (
        <div className="leave-policy-container">
          <div className="policy-hero-card">
            <div className="policy-hero-badge">🏢 Spagylo Company Leave & Holiday Policy</div>
            <h3>Workweek & Company Holiday Guidelines</h3>
            <p>
              Our company operates on a 5-day work week (Monday to Friday). All company holidays are declared and maintained by HR & Admin in the Holidays directory.
            </p>
          </div>

          <div className="policy-cards-grid">
            <div className="policy-card">
              <div className="policy-icon-circle" style={{ background: '#dcfce7', color: '#16a34a' }}>🏖️</div>
              <h4>Weekend Policy (Saturday & Sunday Off)</h4>
              <p>
                Every <strong>Saturday and Sunday</strong> is a designated weekly leave for all team members. No work or attendance punches are required on weekends unless approved for emergency support.
              </p>
              <ul className="policy-bullets">
                <li>Regular weekly off every Saturday and Sunday.</li>
                <li>Approved weekend work is eligible for compensatory off (Comp-Off).</li>
              </ul>
            </div>

            <div className="policy-card">
              <div className="policy-icon-circle" style={{ background: '#eff6ff', color: '#2563eb' }}>🗓️</div>
              <h4>Company Declared Holidays</h4>
              <p>
                Company holidays, festival leaves, and special team events are published directly by HR & Admin:
              </p>
              <ul className="policy-bullets">
                <li>View the complete list for any year in the <strong>Holidays</strong> tab.</li>
                <li>HR / Admin can add, update, or remove holidays at any time from one place.</li>
              </ul>
            </div>

            <div className="policy-card">
              <div className="policy-icon-circle" style={{ background: '#f3e8ff', color: '#7c3aed' }}>⏰</div>
              <h4>Standard Working Hours</h4>
              <p>
                On regular working days (Monday to Friday):
              </p>
              <ul className="policy-bullets">
                <li><strong>Daily Hours:</strong> 09:00 AM to 06:00 PM (8 working hours + 1 hr break).</li>
                <li><strong>Attendance:</strong> Log in via the Attendance module in the morning and punch out in the evening.</li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════
          MODAL: ADD / EDIT COMPANY HOLIDAY (HR / ADMIN)
          ═══════════════════════════════════════════════════ */}
      {showAddModal && (
        <div className="modal-overlay">
          <div className="modal-card">
            <div className="modal-header">
              <div>
                <h3>{editingHolidayId ? 'Edit Company Holiday' : 'Add Company Holiday'}</h3>
                <p>{editingHolidayId ? 'Update holiday details on the company calendar' : 'Declare a company holiday, festival leave, or team event'}</p>
              </div>
              <button
                className="btn-modal-close"
                onClick={() => {
                  setShowAddModal(false);
                  setEditingHolidayId(null);
                }}
              >
                ✕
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
                <label>Holiday / Event Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Spagylo Annual Day, Founder's Day, Floater Holiday"
                  value={newHolidayForm.name}
                  onChange={e => setNewHolidayForm({ ...newHolidayForm, name: e.target.value })}
                />
              </div>

              <div className="form-grid-2">
                <div className="form-field">
                  <label>Category</label>
                  <select
                    value={newHolidayForm.category}
                    onChange={e => setNewHolidayForm({ ...newHolidayForm, category: e.target.value })}
                  >
                    <option value="Company Holiday">Company Holiday</option>
                    <option value="Festival Holiday">Festival Holiday</option>
                    <option value="Team Event">Team Event / Outing</option>
                    <option value="Public Holiday">Public Holiday</option>
                  </select>
                </div>
                <div className="form-field">
                  <label>Icon / Emoji</label>
                  <select
                    value={newHolidayForm.icon}
                    onChange={e => setNewHolidayForm({ ...newHolidayForm, icon: e.target.value })}
                  >
                    <option value="🏢">🏢 Company Event</option>
                    <option value="🎉">🎉 Celebration</option>
                    <option value="🪔">🪔 Festival / Lights</option>
                    <option value="🌾">🌾 Harvest / Tamil Fest</option>
                    <option value="🌴">🌴 Outing / Picnic</option>
                    <option value="✨">✨ Special Holiday</option>
                  </select>
                </div>
              </div>

              <div className="form-field">
                <label>Description / Details</label>
                <textarea
                  rows="3"
                  placeholder="Additional notes about this holiday..."
                  value={newHolidayForm.description}
                  onChange={e => setNewHolidayForm({ ...newHolidayForm, description: e.target.value })}
                ></textarea>
              </div>

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn-modal-cancel"
                  onClick={() => setShowAddModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-modal-submit"
                  disabled={isSaving}
                >
                  {isSaving ? 'Saving...' : (editingHolidayId ? 'Save Changes' : 'Add Holiday')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* ═══════════════════════════════════════════════════
          MODAL: DELETE HOLIDAY CONFIRMATION POPUP
          ═══════════════════════════════════════════════════ */}
      {deleteTargetHoliday && (
        <div className="modal-overlay" onClick={() => !isSaving && setDeleteTargetHoliday(null)}>
          <div className="modal-card" style={{ maxWidth: '420px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Delete Holiday</h3>
                <p>This action cannot be undone</p>
              </div>
              <button
                type="button"
                className="btn-modal-close"
                disabled={isSaving}
                onClick={() => setDeleteTargetHoliday(null)}
              >
                ✕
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
                    borderRadius: '10px',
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
      )}

      {/* ── APPLY LEAVE MODAL ── */}
      <ApplyLeaveModal
        isOpen={showApplyLeaveModal}
        onClose={() => setShowApplyLeaveModal(false)}
        currentUser={user}
        onLeaveApplied={() => {
          // Trigger refresh if needed
        }}
      />
    </div>
  );
}
