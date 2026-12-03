/* eslint-disable no-unused-vars */
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../../api/client';
import './Tasks.css';
import { usePermissions } from '../../../hooks/usePermissions';
import { useAlert } from '../../../context/AlertContext';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';

function PromptModal({ isOpen, title, onSave, onCancel }) {
  const [value, setValue] = useState('');
  useEffect(() => { if (isOpen) setValue(''); }, [isOpen]);
  
  if (!isOpen) return null;
  return (
    <div className="task-drawer-overlay" style={{ zIndex: 100000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ background: '#fff', padding: '1.5rem', borderRadius: '12px', width: '400px', boxShadow: '0 10px 25px rgba(0,0,0,0.1)' }}>
        <h3 style={{ margin: '0 0 1rem 0', color: '#1e293b', fontSize: '1.1rem' }}>{title}</h3>
        <input 
          type="text" autoFocus className="saas-input" style={{ width: '100%', marginBottom: '1.5rem' }} 
          value={value} onChange={e => setValue(e.target.value)} 
          onKeyDown={e => { if (e.key === 'Enter') onSave(value); }}
        />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
          <button className="saas-btn-cancel" onClick={onCancel}>Cancel</button>
          <button className="saas-btn-submit" onClick={() => onSave(value)}>Save</button>
        </div>
      </div>
    </div>
  );
}
const COLUMNS = [
  { id: 'To Do',         label: 'To Do',         color: 'col-todo' },
  { id: 'In Progress',   label: 'In Progress',   color: 'col-progress' },
  { id: 'On Hold',       label: 'On Hold',       color: 'col-onhold' },
  { id: 'In Testing',    label: 'In Testing',    color: 'col-testing' },
  { id: 'Dev Verified',  label: 'Dev Verified',  color: 'col-dev-verified' },
  { id: 'Re-opened',     label: 'Re-opened',     color: 'col-reopened' },
  { id: 'Prod Deployed', label: 'Prod Deployed', color: 'col-prod-deployed' },
  { id: 'Prod Verified', label: 'Prod Verified', color: 'col-prod-verified' },
  { id: 'Delivered',     label: 'Delivered',     color: 'col-delivered' },
  { id: 'Not an issue',  label: 'Not an issue',  color: 'col-not-issue' },
];

export const STATUS_OPTIONS = [
  ...COLUMNS,
  { id: 'Archived', label: 'Archived', color: 'col-archive' }
];

const PRIORITIES = ['Critical', 'High', 'Medium', 'Low'];

const STATUS_ORDER_MAP = {
  'To Do': 0,
  'In Progress': 1,
  'On Hold': 2,
  'In Testing': 3,
  'Dev Verified': 4,
  'Re-opened': 5,
  'Prod Deployed': 6,
  'Prod Verified': 7,
  'Delivered': 8,
  'Not an issue': 9,
  'Archived': 10
};

const sortTasksByStatusThenDueDate = (a, b) => {
  const orderA = STATUS_ORDER_MAP[a.status] !== undefined ? STATUS_ORDER_MAP[a.status] : 99;
  const orderB = STATUS_ORDER_MAP[b.status] !== undefined ? STATUS_ORDER_MAP[b.status] : 99;
  if (orderA !== orderB) return orderA - orderB;
  if (!a.dueDate) return 1;
  if (!b.dueDate) return -1;
  return new Date(a.dueDate) - new Date(b.dueDate);
};



const STATUS_HEADER_META = {
  'To Do':         { bg: '#78350f', fg: '#ffffff', border: '1px solid #5c2c06', dotColor: '#78350f', isDone: false },
  'In Progress':   { bg: '#2563eb', fg: '#ffffff', dotColor: '#bfdbfe', isDone: false },
  'On Hold':       { bg: '#d97706', fg: '#ffffff', dotColor: '#fef3c7', isDone: false },
  'In Testing':    { bg: '#7c3aed', fg: '#ffffff', dotColor: '#e9d5ff', isDone: false },
  'Dev Verified':   { bg: '#0891b2', fg: '#ffffff', dotColor: '#a5f3fc', isDone: false },
  'Re-opened':     { bg: '#db2777', fg: '#ffffff', dotColor: '#fecdd3', isDone: false },
  'Prod Deployed': { bg: '#ea580c', fg: '#ffffff', dotColor: '#fde68a', isDone: false },
  'Prod Verified': { bg: '#0d9488', fg: '#ffffff', dotColor: '#bbf7d0', isDone: false },
  'Delivered':     { bg: '#16a34a', fg: '#ffffff', dotColor: '#99f6e4', isDone: true  },
  'Not an issue':  { bg: '#64748b', fg: '#ffffff', dotColor: '#cbd5e1', isDone: true  },
  'Archived':      { bg: '#475569', fg: '#ffffff', dotColor: '#94a3b8', isDone: false },
  'Archive':       { bg: '#475569', fg: '#ffffff', dotColor: '#94a3b8', isDone: false },
};

const PRIORITY_FLAGS = {
  'Critical': { color: '#ef4444', label: 'Critical' },
  'High':     { color: '#f59e0b', label: 'High' },
  'Medium':   { color: '#3b82f6', label: 'Medium' },
  'Low':      { color: '#94a3b8', label: 'Low' },
};

const getStatusString = (statusVal) => {
  if (!statusVal) return 'To Do';
  if (typeof statusVal === 'string') return statusVal;
  if (typeof statusVal === 'object') {
    return statusVal.id || statusVal.label || statusVal.name || statusVal.value || 'To Do';
  }
  return String(statusVal);
};

const getYearlyMonthAndDay = (detail) => {
  if (!detail) {
    const d = new Date();
    return { month: d.getMonth() + 1, day: d.getDate() };
  }
  const parts = detail.split('-');
  if (parts.length === 3) {
    return { month: parseInt(parts[1], 10) || 1, day: parseInt(parts[2], 10) || 1 };
  } else if (parts.length === 2) {
    const mStr = parts[0].toLowerCase();
    const monthsShort = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const monthIdx = monthsShort.indexOf(mStr);
    if (monthIdx !== -1) {
      return { month: monthIdx + 1, day: parseInt(parts[1], 10) || 1 };
    }
    return { month: parseInt(parts[0], 10) || 1, day: parseInt(parts[1], 10) || 1 };
  }
  const d = new Date();
  return { month: d.getMonth() + 1, day: d.getDate() };
};

const getSelectedDaysDisplay = (days) => {
  if (!days || days.length === 0) return 'Select Day(s)...';
  if (days.length === 7) return 'Every Day';
  
  const hasMonToFri = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].every(d => days.includes(d));
  const hasSatSun = ['Saturday', 'Sunday'].every(d => days.includes(d));
  
  if (days.length === 5 && hasMonToFri) return 'Weekdays';
  if (days.length === 2 && hasSatSun) return 'Weekends';
  
  const abbrMap = {
    'Monday': 'Mon',
    'Tuesday': 'Tue',
    'Wednesday': 'Wed',
    'Thursday': 'Thu',
    'Friday': 'Fri',
    'Saturday': 'Sat',
    'Sunday': 'Sun'
  };
  return days.map(d => abbrMap[d] || d).join(', ');
};

export const formatWorklogHours = (hoursDecimal) => {
  const val = parseFloat(hoursDecimal);
  if (isNaN(val) || val <= 0) return '0 hrs';
  const rounded = Math.round(val * 100) / 100;
  return `${rounded} hrs`;
};

export const PriorityFlag = ({ priority }) => {
  const meta = PRIORITY_FLAGS[priority] || PRIORITY_FLAGS['Medium'];
  return (
    <svg 
      viewBox="0 0 24 24" 
      width="14" 
      height="14" 
      fill="currentColor" 
      stroke="currentColor" 
      strokeWidth="2" 
      strokeLinecap="round" 
      strokeLinejoin="round"
      style={{ color: meta.color, display: 'inline-block', flexShrink: 0 }}
      title={`Priority: ${meta.label}`}
    >
      <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path>
      <line x1="4" y1="22" x2="4" y2="15"></line>
    </svg>
  );
};

const formatRelativeDueDate = (dateStr) => {
  if (!dateStr) return null;
  const dueDate = new Date(dateStr);
  if (isNaN(dueDate.getTime())) return null;
  
  const today = new Date();
  today.setHours(0,0,0,0);
  dueDate.setHours(0,0,0,0);
  
  const diffTime = dueDate - today;
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  
  if (diffDays < 0) {
    const absoluteDays = Math.abs(diffDays);
    if (absoluteDays === 1) return { text: 'Yesterday', isOverdue: true };
    return { text: `${absoluteDays} days ago`, isOverdue: true };
  } else if (diffDays === 0) {
    return { text: 'Today', isOverdue: false, isToday: true };
  } else if (diffDays === 1) {
    return { text: 'Tomorrow', isOverdue: false };
  } else {
    return { 
      text: dueDate.toLocaleDateString('en-US', { day: 'numeric', month: 'short' }), 
      isOverdue: false 
    };
  }
};

const formatMobileDueDate = (dateStr) => {
  if (!dateStr) return null;
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return null;
  
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  const formatted = `${day}-${month}-${year}`;
  
  const today = new Date();
  today.setHours(0,0,0,0);
  const due = new Date(dateStr);
  due.setHours(0,0,0,0);
  const isOverdue = due < today;
  
  return { text: formatted, isOverdue };
};

export const formatDDMonDate = (dateStr) => {
  if (!dateStr) return '—';
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return '—';
  const day = String(date.getDate()).padStart(2, '0');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = months[date.getMonth()];
  return `${day}/${month}`;
};

const initials = (name) => {
  if (!name) return '?';
  const parts = name.trim().split(' ').filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase().substring(0, 2);
  }
  return parts[0].substring(0, 2).toUpperCase();
};

const AVATAR_COLORS_LIST = ['av-blue', 'av-pink', 'av-green', 'av-amber', 'av-purple'];
const getAvatarColor = (name) => {
  const charCode = name?.charCodeAt(0) || 0;
  return AVATAR_COLORS_LIST[charCode % AVATAR_COLORS_LIST.length];
};

const decimalToTimeStr = (decimalValue) => {
  if (decimalValue === undefined || decimalValue === null || isNaN(decimalValue)) return '00:00';
  const hours = Math.floor(decimalValue);
  const minutes = Math.round((decimalValue - hours) * 60);
  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
};

const timeStrToDecimal = (timeStr) => {
  if (!timeStr) return 0;
  const parts = timeStr.split(':');
  if (parts.length === 1) {
    return parseFloat(parts[0]) || 0;
  }
  const hours = parseInt(parts[0], 10) || 0;
  const minutes = parseInt(parts[1], 10) || 0;
  return hours + (minutes / 60);
};

const splitAttachments = (attachmentsString) => {
  if (!attachmentsString) return [];
  const results = [];
  let current = '';
  for (let i = 0; i < attachmentsString.length; i++) {
    const char = attachmentsString[i];
    if (char === ',') {
      if (current.includes('data:') || current.endsWith('base64')) {
        current += char;
      } else {
        results.push(current);
        current = '';
      }
    } else {
      current += char;
    }
  }
  if (current) {
    results.push(current);
  }
  return results;
};

export const getDisplayId = (f) => {
  if (!f) return '';
  const no = f.taskNo || '';
  const digits = no.replace(/\D/g, '');
  
  if (f.parentId) {
    if (digits) return `S${digits}`;
    const idSlug = (f.id || '').replace(/-/g, '').substring(0, 8);
    return `S${idSlug}`;
  }
  
  let prefix = 'T';
  const type = (f.taskType || '').toLowerCase();
  if (type === 'recurring task' || f.recurringTemplateId) {
    prefix = 'R';
  } else if (type === 'bug') {
    prefix = 'B';
  } else if (type === 'calls/meetings') {
    prefix = 'C';
  } else if (no && /^[A-Za-z]/.test(no) && !no.startsWith('TSK-')) {
    prefix = no.charAt(0).toUpperCase();
  }
  
  if (digits) return `${prefix}${digits}`;
  
  // Fallback: use the task's UUID id (strip hyphens) so the URL is never just the prefix
  const idSlug = (f.id || '').replace(/-/g, '').substring(0, 8);
  return `${prefix}${idSlug}`;
};

export function TaskTitleTooltip({ text, children }) {
  const [visible, setVisible] = useState(false);
  const [coords, setCoords] = useState({ top: 0, left: 0 });
  const triggerRef = useRef(null);

  const handleMouseEnter = () => {
    if (!triggerRef.current || !text) return;
    const rect = triggerRef.current.getBoundingClientRect();
    setCoords({
      top: rect.top + window.scrollY - 8,
      left: rect.left + window.scrollX + rect.width / 2
    });
    setVisible(true);
  };

  const handleMouseLeave = () => {
    setVisible(false);
  };

  useEffect(() => {
    if (!visible) return;
    const handleScroll = () => {
      setVisible(false);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleScroll);
    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleScroll);
    };
  }, [visible]);

  return (
    <>
      <div
        ref={triggerRef}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        className="cu-task-title-wrapper"
        style={{ display: 'inline-flex', minWidth: 0, flex: 1 }}
      >
        {children}
      </div>
      {visible && createPortal(
        <div 
          className="cu-clickup-tooltip"
          style={{
            position: 'absolute',
            top: `${coords.top}px`,
            left: `${coords.left}px`,
            pointerEvents: 'none'
          }}
        >
          <div className="cu-clickup-tooltip-content">
            {text}
          </div>
          <div className="cu-clickup-tooltip-arrow" />
        </div>,
        document.body
      )}
    </>
  );
}

// ── ── Task Detail View (Separate Page) ── ── ── ── ── ── ── ── ── ── ── ── ── ── ── ── ── ── ── ── ── ── ── ── ── ── ── ── ── ──
export function TaskDetailView({ task, onSave, onDelete, onClose, currentUser, initialEditMode = false, tasks = [], onRefresh, onSelectTask, initialUsers = null, initialProjects = null, initialTaskLists = null }) {

  const isEdit = !!(task && task.id);
  const [isEditing, setIsEditing] = useState(initialEditMode);
  const { alert, confirm } = useAlert();

  useEffect(() => {
    setIsEditing(initialEditMode);
  }, [initialEditMode, task?.id]);
  
  const [activeTab, setActiveTab] = useState('general');
  const [users, setUsers] = useState([]);
  const [clients, setClients] = useState([]);
  const [taskLists, setTaskLists] = useState([]);
  const [projects, setProjects] = useState([]);
  const [errors, setErrors] = useState({});
  const [promptState, setPromptState] = useState({ isOpen: false, title: '', onSubmit: null });
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [newSubtaskAssignee, setNewSubtaskAssignee] = useState('');
  const [newSubtaskDueDate, setNewSubtaskDueDate] = useState('');
  const [newSubtaskPriority, setNewSubtaskPriority] = useState('Medium');
  const [subtaskSaving, setSubtaskSaving] = useState(false);
  const [subtasks, setSubtasks] = useState([]);
  const [parentTask, setParentTask] = useState(null);
  const [previewImageUrl, setPreviewImageUrl] = useState(null);
  const [previewImageName, setPreviewImageName] = useState('');
  const [previewPdfUrl, setPreviewPdfUrl] = useState(null);
  const [previewPdfName, setPreviewPdfName] = useState('');
  const [weeklyDropdownOpen, setWeeklyDropdownOpen] = useState(false);

  const [form, setForm] = useState(() => {
    const defaults = {
      taskNo: '',
      title: '',
      description: '',
      assignees: isEdit ? '' : (currentUser?.id || ''),
      dueDate: '',
      startDate: '',
      endDate: '',
      assignedDate: new Date().toISOString(),
      deliveredDate: '',
      priority: 'Medium',
      status: 'To Do',
      tag: 'Engineering',
      taskType: isEdit ? 'Feature' : 'Task',
      projectName: '',
      isBillable: false,
      billableAmount: '',
      estimatedHours: '',
      approvedHours: '',
      actualHours: '',
      actualHoursStr: '0',
      approvedHoursStr: '0',
      taskListId: '',
      attachments: ''
    };

    const getNextSequentialTaskNoForType = (type) => {
      let maxNo = 0;
      let prefix = 'T';
      if (type === 'Bug') {
        prefix = 'B';
      } else if (type === 'calls/meetings' || type === 'Calls/Meetings') {
        prefix = 'C';
      }
      if (Array.isArray(tasks)) {
        for (const t of tasks) {
          if (t.taskNo) {
            const digits = parseInt(t.taskNo.replace(/\D/g, ''), 10);
            if (!isNaN(digits) && digits > maxNo && digits < 50000) {
              maxNo = digits;
            }
          }
        }
      }
      return `${prefix}${maxNo + 1}`;
    };

    const fallbackNo = getNextSequentialTaskNoForType(task?.taskType || 'Task');

    if (task) {
      const parentTemplate = task.recurringTemplateId ? (tasks || []).find(t => t.id === task.recurringTemplateId) : null;
      return {
        ...defaults,
        ...task,
        assignees: task.assignees || defaults.assignees,
        taskType: parentTemplate ? 'Recurring Task' : ((task.taskType && task.taskType !== 'Feature') ? task.taskType : defaults.taskType),
        recurrenceFrequency: parentTemplate 
          ? (parentTemplate.recurrenceFrequency === 'Weekday' ? '' : (parentTemplate.recurrenceFrequency || ''))
          : (task.recurrenceFrequency === 'Weekday' ? '' : (task.recurrenceFrequency || '')),
        recurrenceDetail: parentTemplate
          ? (parentTemplate.recurrenceDetail || '')
          : (task.recurrenceDetail || ''),
        status: getStatusString(task.status),
        taskNo: task.taskNo || (task.id ? `TSK-${task.id.substring(0, 6).toUpperCase()}` : fallbackNo)
      };
    }
    return {
      ...defaults,
      taskNo: ''
    };
  });

  const formatCreatedDate = (dateStr) => {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '';
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `Created ${months[d.getMonth()]} ${d.getDate()} ${d.getFullYear()}`;
  };

  const createdDateToDisplay = isEdit && task?.createdAt 
    ? formatCreatedDate(task.createdAt) 
    : formatCreatedDate(new Date());

  const [initialForm, setInitialForm] = useState(null);

  useEffect(() => {
    if (task) {
      const getNextSequentialTaskNoForType = (type) => {
        let maxNo = 0;
        let prefix = 'T';
        if (type === 'Bug') {
          prefix = 'B';
        } else if (type === 'calls/meetings' || type === 'Calls/Meetings') {
          prefix = 'C';
        }
        if (Array.isArray(tasks)) {
          for (const t of tasks) {
            if (t.taskNo) {
              const digits = parseInt(t.taskNo.replace(/\D/g, ''), 10);
              if (!isNaN(digits) && digits > maxNo && digits < 50000) {
                maxNo = digits;
              }
            }
          }
        }
        return `${prefix}${maxNo + 1}`;
      };

      const fallbackNo = getNextSequentialTaskNoForType(task.taskType || 'Task');

      const parentTemplate = task.recurringTemplateId
        ? (Array.isArray(tasks) ? tasks.find(t => t.id === task.recurringTemplateId) : null)
        : null;

      const loadedForm = {
        ...form,
        ...task,
        taskType: parentTemplate ? 'Recurring Task' : ((task.taskType && task.taskType !== 'Feature') ? task.taskType : 'Task'),
        status: getStatusString(task.status),
        recurrenceFrequency: parentTemplate
          ? (parentTemplate.recurrenceFrequency === 'Weekday' ? '' : (parentTemplate.recurrenceFrequency || ''))
          : (task.recurrenceFrequency === 'Weekday' ? '' : (task.recurrenceFrequency || '')),
        recurrenceDetail: parentTemplate
          ? (parentTemplate.recurrenceDetail || '')
          : (task.recurrenceDetail || ''),
        taskNo: task.taskNo || (task.id ? `TSK-${task.id.substring(0, 6).toUpperCase()}` : fallbackNo),
        approvedHoursStr: task.approvedHours !== undefined && task.approvedHours !== null ? String(task.approvedHours) : '0'
      };
      if (!isEdit && task.taskType === 'calls/meetings') {
        loadedForm.assignees = currentUser?.id || '';
      }
      setForm(loadedForm);
      setInitialForm(loadedForm);
      if (task.parentId) {
        if (activeTab !== 'general' && activeTab !== 'worklog') {
          setActiveTab('general');
        }
      }
    } else {
      setInitialForm(form);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [task]);

  useEffect(() => {
    if (form.taskType === 'calls/meetings' && (activeTab === 'attachments' || activeTab === 'subtasks')) {
      setActiveTab('general');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.taskType, activeTab]);

  const isChanged = () => {
    if (!task || !task.id) return true; // New tasks are always saveable
    if (!initialForm) return false;
    
    const keysToCompare = [
      'title', 'description', 'status', 'assignees', 'dueDate', 'deliveredDate', 'priority',
      'tag', 'taskType', 'isBillable', 'billableAmount', 'estimatedHours', 'approvedHours', 'actualHours', 'attachments',
      'projectId', 'taskListId'
    ];
    
    for (const key of keysToCompare) {
      let v1 = form[key];
      let v2 = initialForm[key];
      
      // Normalize dates
      if (key === 'dueDate' || key === 'deliveredDate') {
        v1 = v1 ? new Date(v1).toISOString().split('T')[0] : '';
        v2 = v2 ? new Date(v2).toISOString().split('T')[0] : '';
      }
      if (v1 === null || v1 === undefined) v1 = '';
      if (v2 === null || v2 === undefined) v2 = '';
      
      if (String(v1) !== String(v2)) {
        return true;
      }
    }
    return false;
  };



  const generateTaskNoForType = (type) => {
    let maxNo = 0;
    let prefix = 'T';
    if (type === 'Bug') {
      prefix = 'B';
    } else if (type === 'calls/meetings' || type === 'Calls/Meetings') {
      prefix = 'C';
    }
    if (Array.isArray(tasks)) {
      for (const t of tasks) {
        if (t.taskNo) {
          const digits = parseInt(t.taskNo.replace(/\D/g, ''), 10);
          if (!isNaN(digits) && digits > maxNo && digits < 50000) {
            maxNo = digits;
          }
        }
      }
    }
    return `${prefix}${maxNo + 1}`;
  };

  const fetchSubtasks = useCallback(() => {
    if (isEdit && task?.id) {
      if (Array.isArray(tasks) && tasks.length > 0) {
        setSubtasks(tasks.filter(t => t.parentId === task.id));
        setParentTask(task.parentId ? (tasks.find(t => t.id === task.parentId) || null) : null);
        return;
      }
      api.get('/tasks?excludeArchived=true&compact=true').then(allTasks => {
        const children = (allTasks || []).filter(t => t.parentId === task.id);
        setSubtasks(children);
        
        if (task.parentId) {
          const parent = (allTasks || []).find(t => t.id === task.parentId);
          setParentTask(parent || null);
        } else {
          setParentTask(null);
        }
      }).catch(console.error);
    } else {
      setParentTask(null);
    }
  }, [isEdit, task?.id, task?.parentId, tasks]);

  const resolvedProjectId = form.projectId 
    || (task && task.projectId)
    || (projects.length > 0 && form.projectName && projects.find(p => p.name?.trim().toLowerCase() === form.projectName?.trim().toLowerCase())?.id)
    || (projects.length > 0 && task?.projectName && projects.find(p => p.name?.trim().toLowerCase() === task.projectName?.trim().toLowerCase())?.id)
    || (taskLists.length > 0 && (form.taskListId || task?.taskListId) && taskLists.find(tl => tl.id === (form.taskListId || task?.taskListId))?.projectId)
    || '';

  const activeProject = resolvedProjectId ? projects.find(p => p.id === resolvedProjectId) : null;
  const projectMemberTokens = activeProject ? (activeProject.members || '').split(',').map(m => m.trim().toLowerCase()).filter(Boolean) : [];
  
  const filteredUsers = (activeProject
    ? (projectMemberTokens.length > 0
      ? users.filter(u => 
          projectMemberTokens.includes((u.id || '').toLowerCase()) ||
          projectMemberTokens.includes((u.fullName || '').toLowerCase()) ||
          projectMemberTokens.includes(`${(u.firstName || '').toLowerCase()} ${(u.lastName || '').toLowerCase()}`.trim()) ||
          projectMemberTokens.includes((u.email || '').toLowerCase())
        )
      : []
    )
    : users
  ).filter(u => u.status !== 'Inactive');

  const finalUsers = activeProject
    ? filteredUsers
    : users.filter(u => u.status !== 'Inactive');

  useEffect(() => {
    if (activeProject && form.assignees) {
      const isMember = finalUsers.some(u => u.id === form.assignees);
      if (!isMember) {
        setForm(prev => ({ ...prev, assignees: '' }));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProject?.id, form.assignees, finalUsers]);


  const [comments, setComments] = useState([]);
  const [newComment, setNewComment] = useState('');
  const [mentionState, setMentionState] = useState({ isOpen: false, filter: '' });
  const [replyingTo, setReplyingTo] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [editingCommentId, setEditingCommentId] = useState(null);
  const [editingCommentText, setEditingCommentText] = useState('');
  const [editCommentSaving, setEditCommentSaving] = useState(false);
  const [workLogs, setWorkLogs] = useState([]);
  const [workLogForm, setWorkLogForm] = useState({
    logDate: new Date().toISOString().split('T')[0],
    hoursWorked: '',
    description: '',
    isBilled: false
  });
  const [workLogSaving, setWorkLogSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [commentAttachment, setCommentAttachment] = useState(null);
  const [commentUploading, setCommentUploading] = useState(false);
  const [commentPosting, setCommentPosting] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [taskSaving, setTaskSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const fileInputRef = useRef(null);
  const commentFileInputRef = useRef(null);
  const commentTextareaRef = useRef(null);
  const commentPostingRef = useRef(false);
  const taskSavingRef = useRef(false);
  const { getLevel, can } = usePermissions();
  
  const isAssigned = () => {
    if (!task) return true;
    const userName = (currentUser?.fullName || currentUser?.name || '').trim().toLowerCase();
    if (!userName) return false;
    const assignees = (task.assignees || '').split(',').map(a => a.trim().toLowerCase());
    return assignees.includes(userName) || (currentUser?.id && assignees.includes(currentUser.id.toLowerCase().trim()));
  };

  const canEdit = !isEdit
    ? can('tasks', 'create')
    : (getLevel('tasks', 'edit') === 'All' || (getLevel('tasks', 'edit') === 'Self' && isAssigned()));
  const canDelete = getLevel('tasks', 'delete') === 'All' || (getLevel('tasks', 'delete') === 'Self' && isAssigned());

  const isTeamLeadOrAdmin = currentUser?.role?.toLowerCase() === 'team lead' || currentUser?.role?.toLowerCase() === 'admin';

  const isWorkLogToday = (log) => {
    if (!log) return false;
    const rawDate = log.logDate || log.createdAt;
    if (!rawDate) return false;

    const todayObj = new Date();
    const todayLocalYMD = `${todayObj.getFullYear()}-${String(todayObj.getMonth() + 1).padStart(2, '0')}-${String(todayObj.getDate()).padStart(2, '0')}`;
    const todayUTCYMD = todayObj.toISOString().split('T')[0];

    if (typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(rawDate)) {
      const ymd = rawDate.substring(0, 10);
      if (ymd === todayLocalYMD || ymd === todayUTCYMD) return true;
    }

    const d = new Date(rawDate);
    if (!isNaN(d.getTime())) {
      const logLocalYMD = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const logUTCYMD = d.toISOString().split('T')[0];
      if (
        logLocalYMD === todayLocalYMD ||
        logLocalYMD === todayUTCYMD ||
        logUTCYMD === todayLocalYMD ||
        logUTCYMD === todayUTCYMD
      ) {
        return true;
      }
    }

    return false;
  };

  const isOwnWorkLog = (log) => {
    if (!log || !currentUser) return false;
    const currentUserId = String(currentUser.id || '').toLowerCase().trim();
    const currentUserName = (currentUser.fullName || currentUser.name || `${currentUser.firstName || ''} ${currentUser.lastName || ''}`).trim().toLowerCase();

    const logUserId = String(log.userId || log.user?.id || '').toLowerCase().trim();
    const logUserName = (log.user?.fullName || log.user?.name || `${log.user?.firstName || ''} ${log.user?.lastName || ''}`).trim().toLowerCase();

    if (currentUserId && logUserId && currentUserId === logUserId) return true;
    if (currentUserName && logUserName && currentUserName === logUserName) return true;
    return false;
  };

  const canEditWorkLog = (log) => {
    if (!log) return false;
    if (log.isBilled) return isTeamLeadOrAdmin || canEdit;
    return isTeamLeadOrAdmin || canEdit || isOwnWorkLog(log) || isAssigned();
  };

  const canDeleteWorkLog = (log) => {
    if (!log) return false;
    if (log.isBilled) return isTeamLeadOrAdmin || canDelete;
    return isTeamLeadOrAdmin || canDelete || isOwnWorkLog(log) || isAssigned();
  };

  const canDeleteAttachment = (meta) => {
    return isAssigned() || isTeamLeadOrAdmin;
  };

  const closePdfModal = () => {
    if (previewPdfUrl && previewPdfUrl.startsWith('blob:')) {
      try {
        window.URL.revokeObjectURL(previewPdfUrl);
      } catch (e) {}
    }
    setPreviewPdfUrl(null);
    setPreviewPdfName('');
  };

  const handleViewFile = async (url, fileName) => {
    if (!url) return;
    const isImage = /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(fileName || '') || url.startsWith('data:image/');
    if (isImage) {
      setPreviewImageUrl(url);
      setPreviewImageName(fileName || 'Image Preview');
      return;
    }

    // Check Cloudinary PDFs first (Cloudinary restricts direct .pdf delivery with 401, but allows .jpg rendering)
    if (url.includes('cloudinary.com') && /\.pdf($|\?)/i.test(url)) {
      const jpgUrl = url.replace(/\.pdf(\?.*)?$/i, '.jpg$1');
      setPreviewImageUrl(jpgUrl);
      setPreviewImageName(fileName || 'Document Preview');
      return;
    }

    const isPdfByName = /\.pdf$/i.test(fileName || '') || url.includes('application/pdf') || url.startsWith('data:application/pdf');

    // For base64 encoded files
    if (url.startsWith('data:') || url.startsWith('JVBERi0') || url.startsWith('/9j/')) {
      try {
        let base64Data = url;
        let mime = 'application/pdf';
        if (url.startsWith('data:')) {
          const arr = url.split(',');
          mime = arr[0].match(/:(.*?);/)?.[1] || 'application/pdf';
          base64Data = arr.slice(1).join(',') || '';
        }

        const cleanB64 = base64Data.replace(/\s/g, '');
        const bstr = atob(cleanB64);
        const len = bstr.length;
        const u8arr = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          u8arr[i] = bstr.charCodeAt(i);
        }

        // Magic byte inspection:
        // JPEG magic bytes: 0xFF 0xD8 0xFF (e.g. if a JPG was uploaded with .pdf filename)
        if (u8arr.length >= 3 && u8arr[0] === 0xFF && u8arr[1] === 0xD8 && u8arr[2] === 0xFF) {
          const imgBlob = new Blob([u8arr], { type: 'image/jpeg' });
          const imgUrl = window.URL.createObjectURL(imgBlob);
          setPreviewImageUrl(imgUrl);
          setPreviewImageName(fileName || 'Image Preview');
          return;
        }

        // PNG magic bytes: 0x89 0x50 0x4E 0x47 (\x89PNG)
        if (u8arr.length >= 4 && u8arr[0] === 0x89 && u8arr[1] === 0x50 && u8arr[2] === 0x4E && u8arr[3] === 0x47) {
          const imgBlob = new Blob([u8arr], { type: 'image/png' });
          const imgUrl = window.URL.createObjectURL(imgBlob);
          setPreviewImageUrl(imgUrl);
          setPreviewImageName(fileName || 'Image Preview');
          return;
        }

        // PDF magic bytes: 0x25 0x50 0x44 0x46 (%PDF)
        if (u8arr.length >= 4 && u8arr[0] === 0x25 && u8arr[1] === 0x50 && u8arr[2] === 0x44 && u8arr[3] === 0x46) {
          const blob = new Blob([u8arr], { type: 'application/pdf' });
          const blobUrl = window.URL.createObjectURL(blob);
          setPreviewPdfUrl(blobUrl);
          setPreviewPdfName(fileName || 'Document Preview');
          return;
        }

        // If filename ends in .pdf, render in PDF modal
        if (isPdfByName) {
          const blob = new Blob([u8arr], { type: 'application/pdf' });
          const blobUrl = window.URL.createObjectURL(blob);
          setPreviewPdfUrl(blobUrl);
          setPreviewPdfName(fileName || 'Document Preview');
          return;
        }

        // Non-PDF binary data (e.g. Word, Excel) -> trigger download
        const blob = new Blob([u8arr], { type: mime });
        const blobUrl = window.URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = fileName || 'download';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => window.URL.revokeObjectURL(blobUrl), 2000);
        return;
      } catch (err) {
        console.error('Error opening base64 file:', err);
      }
    }

    // For any remote URL (PDF)
    if (isPdfByName) {
      try {
        const response = await fetch(url);
        const contentType = response.headers.get('content-type') || '';
        // If the URL returned HTML (SPA fallback), do NOT treat as PDF!
        if (response.ok && !contentType.includes('text/html')) {
          const blob = await response.blob();
          const buffer = await blob.arrayBuffer();
          const u8 = new Uint8Array(buffer);
          // Check for JPEG disguised as PDF
          if (u8.length >= 3 && u8[0] === 0xFF && u8[1] === 0xD8 && u8[2] === 0xFF) {
            const imgUrl = window.URL.createObjectURL(blob);
            setPreviewImageUrl(imgUrl);
            setPreviewImageName(fileName || 'Image Preview');
            return;
          }
          if (u8.length >= 4 && u8[0] === 0x25 && u8[1] === 0x50 && u8[2] === 0x44 && u8[3] === 0x46) {
            const pdfBlob = new Blob([u8], { type: 'application/pdf' });
            const blobUrl = window.URL.createObjectURL(pdfBlob);
            setPreviewPdfUrl(blobUrl);
            setPreviewPdfName(fileName || 'Document Preview');
            return;
          }
        }
      } catch (e) {}

      // Direct fallback
      setPreviewPdfUrl(url);
      setPreviewPdfName(fileName || 'Document Preview');
      return;
    }

    window.open(url, '_blank');
  };

  const handleDownloadFile = async (url, fileName) => {
    if (!url) return;
    try {
      if (url.startsWith('blob:')) {
        const link = document.createElement('a');
        link.href = url;
        link.download = fileName || 'document.pdf';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        return;
      }

      if (url.startsWith('data:')) {
        const arr = url.split(',');
        const mime = arr[0].match(/:(.*?);/)?.[1] || 'application/octet-stream';
        const bstr = atob(arr.slice(1).join(',') || '');
        const len = bstr.length;
        const u8arr = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          u8arr[i] = bstr.charCodeAt(i);
        }
        const blob = new Blob([u8arr], { type: mime });
        const blobUrl = window.URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = fileName || 'download';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => window.URL.revokeObjectURL(blobUrl), 2000);
        return;
      }

      // If it's a Cloudinary PDF, download the rendered JPG
      let downloadUrl = url;
      let finalFileName = fileName || 'download';
      if (url.includes('cloudinary.com') && /\.pdf($|\?)/i.test(url)) {
        downloadUrl = url.replace(/\.pdf(\?.*)?$/i, '.jpg$1');
        // Ensure downloaded image file extension matches actual image content
        if (finalFileName.toLowerCase().endsWith('.pdf')) {
          finalFileName = finalFileName.replace(/\.pdf$/i, '.jpg');
        }
      } else if (url.includes('cloudinary.com') && url.includes('/upload/')) {
        const cleanName = (fileName || 'download').replace(/[,\s/\\?%*:|"<>]/g, '_');
        downloadUrl = url.replace('/upload/', `/upload/fl_attachment:${encodeURIComponent(cleanName)}/`);
      }

      try {
        const response = await fetch(downloadUrl);
        if (response.ok) {
          const blob = await response.blob();
          const blobUrl = window.URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = blobUrl;
          link.download = finalFileName;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          setTimeout(() => window.URL.revokeObjectURL(blobUrl), 2000);
          return;
        }
      } catch (fetchErr) {}

      const link = document.createElement('a');
      link.href = downloadUrl;
      link.download = finalFileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      console.error('Error downloading file:', err);
      window.open(url, '_blank');
    }
  };

  const isWorkLogFormAllowed = !workLogForm.id || canEditWorkLog(workLogs.find(l => l.id === workLogForm.id));
  const viewLvl = getLevel('tasks', 'view');
  const editLvl = getLevel('tasks', 'edit');
  const deleteLvl = getLevel('tasks', 'delete');
  const canView = isEdit 
    ? (isTeamLeadOrAdmin || viewLvl === 'All' || editLvl === 'All' || deleteLvl === 'All' || ((viewLvl === 'Self' || editLvl === 'Self' || deleteLvl === 'Self') && isAssigned()))
    : (isTeamLeadOrAdmin || getLevel('tasks', 'create') === 'All' || getLevel('tasks', 'create') === 'Self');

  const isSubtaskAssigned = (sub) => {
    if (!sub) return true;
    const userName = (currentUser?.fullName || currentUser?.name || '').trim().toLowerCase();
    if (!userName) return false;
    const assignees = (sub.assignees || '').split(',').map(a => a.trim().toLowerCase());
    return assignees.includes(userName) || (currentUser?.id && assignees.includes(currentUser.id.toLowerCase().trim()));
  };

  const canViewSubtask = (sub) => {
    return isTeamLeadOrAdmin ||
      viewLvl === 'All' || editLvl === 'All' || deleteLvl === 'All' ||
      ((viewLvl === 'Self' || editLvl === 'Self' || deleteLvl === 'Self') && isSubtaskAssigned(sub));
  };

  const canDeleteSubtask = (sub) => {
    return isTeamLeadOrAdmin ||
      deleteLvl === 'All' ||
      (deleteLvl === 'Self' && isSubtaskAssigned(sub));
  };

  const visibleSubtasks = subtasks.filter(canViewSubtask);

  const fetchComments = useCallback(() => {
    if (isEdit && task?.id) {
      api.get(`/tasks/${task.id}/comments`).then(setComments).catch(console.error);
    }
  }, [isEdit, task?.id]);

  const fetchWorkLogs = useCallback(() => {
    if (isEdit && task?.id) {
      api.get(`/tasks/${task.id}/worklogs`).then(setWorkLogs).catch(console.error);
    }
  }, [isEdit, task?.id]);

  const uploadFile = async (file, onUploadSuccess) => {
    if (!file) return;
    setUploading(true);

    const isImageFile = file.type ? file.type.startsWith('image/') : /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(file.name || '');

    // For image files, upload to Cloudinary
    if (isImageFile && process.env.REACT_APP_CLOUDINARY_CLOUD_NAME && process.env.REACT_APP_CLOUDINARY_CLOUD_NAME !== 'undefined') {
      try {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('upload_preset', process.env.REACT_APP_CLOUDINARY_UPLOAD_PRESET || 'img_default');
        
        const response = await fetch(
          `https://api.cloudinary.com/v1_1/${process.env.REACT_APP_CLOUDINARY_CLOUD_NAME}/image/upload`,
          { method: 'POST', body: formData }
        );
        const data = await response.json();
        if (data.secure_url) {
          const current = form.attachments ? splitAttachments(form.attachments) : [];
          const uploaderName = currentUser
            ? (currentUser.fullName || `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || currentUser.name || currentUser.username || currentUser.email || 'Admin')
            : 'Admin';
          const uploadTimestamp = new Date().toISOString();
          const uploaderId = currentUser?.id || 'UnknownId';
          const newEntry = `${data.secure_url}|${uploaderName}|${uploadTimestamp}|${file.name}|${uploaderId}`;
          const updatedAttachments = [...current, newEntry].join(',');
          set('attachments', updatedAttachments);
          setUploading(false);
          if (isEdit) {
            try {
              const updatedTask = { ...form, attachments: updatedAttachments };
              const { comments, taskList, ...payload } = updatedTask;
              await onSave(payload, true);
            } catch (err) {
              console.error('Failed to save uploaded file:', err);
            }
          }
          if (onUploadSuccess) onUploadSuccess(data.secure_url, file.name);
          return;
        }
      } catch (err) {
        console.warn('Cloudinary upload failed, falling back to local base64 reader:', err);
      }
    }

    // For PDFs and documents, use FileReader Base64 stored in database TEXT column (100% robust, no Cloudinary 401 restrictions)
    try {
      const reader = new FileReader();
      reader.onloadend = async () => {
        const current = form.attachments ? splitAttachments(form.attachments) : [];
        const uploaderName = currentUser
          ? (currentUser.fullName || `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || currentUser.name || currentUser.username || currentUser.email || 'Admin')
          : 'Admin';
        const uploadTimestamp = new Date().toISOString();
        const uploaderId = currentUser?.id || 'UnknownId';
        const newEntry = `${reader.result}|${uploaderName}|${uploadTimestamp}|${file.name}|${uploaderId}`;
        const updatedAttachments = [...current, newEntry].join(',');
        set('attachments', updatedAttachments);
        setUploading(false);
        if (isEdit) {
          try {
            const updatedTask = { ...form, attachments: updatedAttachments };
            const { comments, taskList, ...payload } = updatedTask;
            await onSave(payload, true);
          } catch (err) {
            console.error('Failed to save uploaded file:', err);
          }
        }
        if (onUploadSuccess) onUploadSuccess(reader.result, file.name);
      };
      reader.onerror = () => {
        alert('Failed to read file.', 'error', 'Error');
        setUploading(false);
      };
      reader.readAsDataURL(file);
    } catch (err) {
      alert('File read failed: ' + err.message, 'error', 'Error');
      setUploading(false);
    }
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files[0];
    if (file) {
      await uploadFile(file);
    }
  };

  const insertAttachmentAtCursor = (url, fileName) => {
    const textarea = document.querySelector('.saas-grid-textarea');
    const attachmentText = `[ATTACHMENT:${fileName}]`;
    if (!textarea) {
      set('description', `${form.description || ''} ${attachmentText}`.trim());
      return;
    }
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const text = form.description || '';
    const before = text.substring(0, start);
    const after = text.substring(end);
    const newText = before + (before.endsWith(' ') || before === '' ? '' : ' ') + attachmentText + (after.startsWith(' ') || after === '' ? '' : ' ') + after;
    set('description', newText);
    
    setTimeout(() => {
      textarea.focus();
      const newCursorPos = start + (before.endsWith(' ') || before === '' ? 0 : 1) + attachmentText.length + (after.startsWith(' ') || after === '' ? 0 : 1);
      textarea.setSelectionRange(newCursorPos, newCursorPos);
    }, 50);
  };

  // --- Rich Text (HTML) to Markdown converter for paste support ---
  const convertHtmlToMarkdown = (html) => {
    if (!html) return '';
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');
    const processNode = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        return node.textContent;
      }
      let childrenText = '';
      node.childNodes.forEach(child => {
        childrenText += processNode(child);
      });
      const tag = node.nodeName.toLowerCase();
      switch (tag) {
        case 'b':
        case 'strong':
          return childrenText.trim() ? `**${childrenText.trim()}**` : '';
        case 'i':
        case 'em':
          return childrenText.trim() ? `*${childrenText.trim()}*` : '';
        case 'u':
          return childrenText.trim() ? `__${childrenText.trim()}__` : '';
        case 'p':
        case 'div':
          return `\n${childrenText}\n`;
        case 'br':
          return '\n';
        case 'li':
          return `\n- ${childrenText.trim()}`;
        case 'ul':
        case 'ol':
          return `\n${childrenText}\n`;
        case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6':
          return childrenText.trim() ? `\n**${childrenText.trim()}**\n` : '';
        case 'a': {
          const href = node.getAttribute('href');
          if (href && childrenText.trim()) {
            return `${childrenText.trim()} (${href})`;
          }
          return childrenText;
        }
        default:
          return childrenText;
      }
    };
    let markdown = processNode(doc.body);
    markdown = markdown.replace(/\n{3,}/g, '\n\n').trim();
    return markdown;
  };

  const hasRichHtmlTags = (htmlData) => {
    if (!htmlData) return false;
    return /<(b|strong|i|em|u|p|ul|ol|li|h[1-6]|br|div|a)\b/i.test(htmlData);
  };

  const handleRichTextPaste = (e, htmlData, setTextFn) => {
    const markdown = convertHtmlToMarkdown(htmlData);
    if (!markdown) return false;
    e.preventDefault();
    const el = e.target;
    const start = el.selectionStart || 0;
    const end = el.selectionEnd || 0;
    const val = el.value || '';
    const before = val.substring(0, start);
    const after = val.substring(end);
    const newText = before + markdown + after;
    setTextFn(newText);
    setTimeout(() => {
      el.focus();
      const newCursorPos = start + markdown.length;
      el.setSelectionRange(newCursorPos, newCursorPos);
    }, 50);
    return true;
  };

  const handleDescriptionPaste = async (e) => {
    const clipboardData = e.clipboardData;
    if (!clipboardData || !clipboardData.items) return;
    if (uploading) return;

    for (let i = 0; i < clipboardData.items.length; i++) {
      const item = clipboardData.items[i];
      if (item.type.startsWith('image/')) {
        e.preventDefault();
        const file = item.getAsFile();
        if (file) {
          const fileName = `pasted-image-${Date.now()}.${item.type.split('/')[1] || 'png'}`;
          const renamedFile = new File([file], fileName, { type: file.type });
          await uploadFile(renamedFile, (url, name) => insertAttachmentAtCursor(url, name));
        }
        return;
      }
    }

    const htmlData = clipboardData.getData('text/html');
    if (htmlData) {
      const imgMatch = htmlData.match(/<img[^>]+src=["']([^"']+)["']/i);
      if (imgMatch && imgMatch[1]) {
        const imgUrl = imgMatch[1];
        if (imgUrl.startsWith('data:') && imgUrl.length < 50) return;
        e.preventDefault();
        setUploading(true);
        try {
          const response = await fetch(imgUrl);
          const blob = await response.blob();
          if (blob && blob.size > 0 && blob.type.startsWith('image/')) {
            const ext = blob.type.split('/')[1] || 'png';
            const file = new File([blob], `pasted-image-${Date.now()}.${ext}`, { type: blob.type });
            setUploading(false);
            await uploadFile(file, (url, name) => insertAttachmentAtCursor(url, name));
          } else {
            const fileName = `pasted-image-${Date.now()}.png`;
            const current = form.attachments ? splitAttachments(form.attachments) : [];
            const uploaderName = currentUser
              ? (currentUser.fullName || `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || currentUser.name || currentUser.username || currentUser.email || 'Admin')
              : 'Admin';
            const uploadTimestamp = new Date().toISOString();
            const uploaderId = currentUser?.id || 'UnknownId';
            const newEntry = `${imgUrl}|${uploaderName}|${uploadTimestamp}|${fileName}|${uploaderId}`;
            const updatedAttachments = [...current, newEntry].join(',');
            set('attachments', updatedAttachments);
            setUploading(false);
            if (isEdit) {
              const updatedTask = { ...form, attachments: updatedAttachments };
              const { comments, taskList, ...payload } = updatedTask;
              await onSave(payload, true);
            }
            insertAttachmentAtCursor(imgUrl, fileName);
          }
        } catch (err) {
          console.warn('Failed to fetch pasted image URL, attaching as link:', err);
          const fileName = `pasted-image-${Date.now()}.png`;
          const current = form.attachments ? splitAttachments(form.attachments) : [];
          const uploaderName = currentUser
            ? (currentUser.fullName || `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || currentUser.name || currentUser.username || currentUser.email || 'Admin')
            : 'Admin';
          const uploadTimestamp = new Date().toISOString();
          const uploaderId = currentUser?.id || 'UnknownId';
          const newEntry = `${imgUrl}|${uploaderName}|${uploadTimestamp}|${fileName}|${uploaderId}`;
          const updatedAttachments = [...current, newEntry].join(',');
          set('attachments', updatedAttachments);
          setUploading(false);
          if (isEdit) {
            const updatedTask = { ...form, attachments: updatedAttachments };
            const { comments, taskList, ...payload } = updatedTask;
            await onSave(payload, true);
          }
          insertAttachmentAtCursor(imgUrl, fileName);
        }
        return;
      }
      // Rich text formatting (no image) — convert HTML to markdown
      if (hasRichHtmlTags(htmlData)) {
        const handled = handleRichTextPaste(e, htmlData, (val) => set('description', val));
        if (handled) return;
      }
    }

    const textData = clipboardData.getData('text/plain');
    if (textData && /^https?:\/\/.+\.(png|jpe?g|gif|webp|svg|bmp)(\?.*)?$/i.test(textData.trim())) {
      e.preventDefault();
      const imgUrl = textData.trim();
      const fileName = `pasted-image-${Date.now()}.png`;
      const current = form.attachments ? splitAttachments(form.attachments) : [];
      const uploaderName = currentUser
        ? (currentUser.fullName || `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || currentUser.name || currentUser.username || currentUser.email || 'Admin')
        : 'Admin';
      const uploadTimestamp = new Date().toISOString();
      const uploaderId = currentUser?.id || 'UnknownId';
      const newEntry = `${imgUrl}|${uploaderName}|${uploadTimestamp}|${fileName}|${uploaderId}`;
      const updatedAttachments = [...current, newEntry].join(',');
      set('attachments', updatedAttachments);
      if (isEdit) {
        const updatedTask = { ...form, attachments: updatedAttachments };
        const { comments, taskList, ...payload } = updatedTask;
        await onSave(payload, true);
      }
      insertAttachmentAtCursor(imgUrl, fileName);
      return;
    }
  };

  const renderTextWithLinks = (text) => {
    if (!text) return '';
    const urlRegex = /(https?:\/\/[^\s]+)/g;
    const parts = text.split(urlRegex);
    return parts.map((part, idx) => {
      if (urlRegex.test(part)) {
        return (
          <a
            key={idx}
            href={part}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: '#2563eb', textDecoration: 'underline', wordBreak: 'break-all' }}
            onClick={(e) => e.stopPropagation()}
          >
            {part}
          </a>
        );
      }
      // Parse markdown: **bold**, __underline__, then *italic*
      const boldUnderlineRegex = /(\*\*[^*]+\*\*|__[^_]+__)/g;
      const subParts = part.split(boldUnderlineRegex);
      return subParts.map((subPart, subIdx) => {
        if (!subPart) return null;
        if (subPart.startsWith('**') && subPart.endsWith('**')) {
          return <strong key={subIdx} style={{ fontWeight: '600' }}>{subPart.slice(2, -2)}</strong>;
        }
        if (subPart.startsWith('__') && subPart.endsWith('__')) {
          return <span key={subIdx} style={{ textDecoration: 'underline' }}>{subPart.slice(2, -2)}</span>;
        }
        // Second pass: parse *italic* in remaining plain text
        const italicRegex = /(\*[^*]+\*)/g;
        const italicParts = subPart.split(italicRegex);
        return italicParts.map((ip, ipIdx) => {
          if (!ip) return null;
          if (ip.startsWith('*') && ip.endsWith('*') && ip.length > 2) {
            return <em key={`${subIdx}-${ipIdx}`}>{ip.slice(1, -1)}</em>;
          }
          return ip;
        });
      });
    });
  };

  const renderDescriptionWithPreviews = (text) => {
    if (!text) return 'Add description, or write with AI...';
    
    const regex = /\[ATTACHMENT:([^|\]]+)(?:\|([^\]]+))?\]/g;
    const parts = [];
    let lastIndex = 0;
    let match;

    regex.lastIndex = 0;
    while ((match = regex.exec(text)) !== null) {
      const matchIndex = match.index;
      let url = match[1];
      let fileName = match[2];

      if (!fileName) {
        fileName = match[1];
        url = '';
        const items = form.attachments ? splitAttachments(form.attachments).filter(Boolean) : [];
        for (const item of items) {
          const parts = item.split('|');
          const itemUrl = parts[0];
          const itemName = parts[3];
          if (itemName === fileName || itemUrl.split('/').pop() === fileName) {
            url = itemUrl;
            break;
          }
        }
        if (!url) {
          url = fileName;
        }
      }

      if (matchIndex > lastIndex) {
        parts.push(text.substring(lastIndex, matchIndex));
      }

      const isPdf = fileName.toLowerCase().endsWith('.pdf') || url.startsWith('data:application/pdf');
      const isImage = (() => {
        const imageExtensions = ['png', 'jpeg', 'jpg', 'gif', 'webp', 'svg', 'bmp'];
        const ext = fileName.split('.').pop()?.toLowerCase();
        if (imageExtensions.includes(ext)) return true;
        if (url.startsWith('data:image/')) return true;
        return false;
      })();

      parts.push({
        url,
        fileName,
        isPdf,
        isImage
      });

      lastIndex = regex.lastIndex;
    }

    if (lastIndex < text.length) {
      parts.push(text.substring(lastIndex));
    }

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        {parts.map((part, idx) => {
          if (typeof part === 'string') {
            return <span key={idx} style={{ whiteSpace: 'pre-wrap' }}>{renderTextWithLinks(part)}</span>;
          }
          
          if (part.isImage) {
            return (
              <div key={idx} style={{ margin: '0.5rem 0', maxWidth: '100%' }} onClick={(e) => e.stopPropagation()}>
                <div style={{ fontSize: '0.75rem', color: '#64748b', marginBottom: '0.25rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                  <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>
                  {part.fileName} (Inline Preview)
                </div>
                <img 
                  src={part.url} 
                  alt={part.fileName} 
                  style={{ maxWidth: '100%', maxHeight: '400px', borderRadius: '8px', border: '1px solid #e2e8f0', objectFit: 'contain', cursor: 'pointer', display: 'block' }}
                  onClick={(e) => { e.stopPropagation(); setPreviewImageUrl(part.url); setPreviewImageName(part.fileName); }}
                />
              </div>
            );
          } else {
            return (
              <div key={idx} style={{ margin: '0.25rem 0' }} onClick={(e) => e.stopPropagation()}>
                <button 
                  type="button"
                  onClick={(e) => { 
                    e.stopPropagation(); 
                    handleDownloadFile(part.url, part.fileName); 
                  }}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    padding: '0.4rem 0.8rem',
                    background: '#f1f5f9',
                    border: '1px solid #e2e8f0',
                    borderRadius: '6px',
                    color: '#2563eb',
                    fontSize: '0.8rem',
                    fontWeight: 500,
                    cursor: 'pointer',
                    outline: 'none',
                    fontFamily: 'inherit'
                  }}
                >
                  <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                  {part.fileName}
                </button>
              </div>
            );
          }
        })}
      </div>
    );
  };

  useEffect(() => {
    fetchComments();
    fetchWorkLogs();
    fetchSubtasks();
    if (Array.isArray(initialUsers) && initialUsers.length > 0) {
      setUsers(initialUsers);
    } else {
      api.get('/users').then(data => setUsers(data || [])).catch(console.error);
    }
    api.get('/clients').then(data => setClients(data || [])).catch(console.error);
    if (Array.isArray(initialTaskLists) && initialTaskLists.length > 0) {
      setTaskLists(initialTaskLists);
    } else {
      api.get('/task-lists').then(data => setTaskLists(data || [])).catch(console.error);
    }
    if (Array.isArray(initialProjects) && initialProjects.length > 0) {
      setProjects(initialProjects);
    } else {
      api.get('/projects').then(data => setProjects(data || [])).catch(console.error);
    }
  }, [task, isEdit, fetchComments, fetchWorkLogs, fetchSubtasks, initialUsers, initialProjects, initialTaskLists]);


  useEffect(() => {
    const billedHours = workLogs.filter(log => log.isBilled).reduce((acc, log) => acc + (Number(log.hoursWorked) || 0), 0);
    const employeeTime = workLogs.filter(log => !log.isBilled).reduce((acc, log) => acc + (Number(log.hoursWorked) || 0), 0);
    
    setForm(prev => {
      if (prev.actualHours !== billedHours || prev.employeeHours !== employeeTime) {
        return {
          ...prev,
          actualHours: billedHours,
          actualHoursStr: String(billedHours),
          employeeHours: employeeTime
        };
      }
      return prev;
    });
  }, [workLogs]);

  const handleCommentFileUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    uploadCommentFile(file);
  };

  const uploadCommentFile = async (file) => {
    if (!file) return;
    setCommentUploading(true);

    const isImageFile = file.type ? file.type.startsWith('image/') : /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(file.name || '');

    // Try Cloudinary for images
    if (isImageFile && process.env.REACT_APP_CLOUDINARY_CLOUD_NAME && process.env.REACT_APP_CLOUDINARY_CLOUD_NAME !== 'undefined') {
      try {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('upload_preset', process.env.REACT_APP_CLOUDINARY_UPLOAD_PRESET || 'img_default');
        
        const response = await fetch(
          `https://api.cloudinary.com/v1_1/${process.env.REACT_APP_CLOUDINARY_CLOUD_NAME}/image/upload`,
          { method: 'POST', body: formData }
        );
        const data = await response.json();
        if (data.secure_url) {
          setCommentAttachment({ url: data.secure_url, name: file.name });
          setCommentUploading(false);
          setTimeout(() => commentTextareaRef.current?.focus(), 50);
          return;
        }
      } catch (err) {
        console.warn('Cloudinary upload failed, falling back to local base64 reader:', err);
      }
    }

    // For PDFs/docs or fallback, use Base64 reader
    try {
      const reader = new FileReader();
      reader.onloadend = () => {
        setCommentAttachment({ url: reader.result, name: file.name });
        setCommentUploading(false);
        setTimeout(() => commentTextareaRef.current?.focus(), 50);
      };
      reader.onerror = () => {
        alert('Failed to read comment file.', 'error', 'Error');
        setCommentUploading(false);
      };
      reader.readAsDataURL(file);
    } catch (err) {
      alert('Comment file read failed: ' + err.message, 'error', 'Error');
      setCommentUploading(false);
    }
  };

  const handleCommentPaste = async (e) => {
    const clipboardData = e.clipboardData;
    if (!clipboardData || !clipboardData.items) return;
    if (commentUploading) return;

    // 1. Check for direct image blob (screenshots, snipping tool, etc.)
    for (let i = 0; i < clipboardData.items.length; i++) {
      const item = clipboardData.items[i];
      if (item.type.startsWith('image/')) {
        e.preventDefault();
        const file = item.getAsFile();
        if (file) {
          const fileName = `pasted-image-${Date.now()}.${item.type.split('/')[1] || 'png'}`;
          const renamedFile = new File([file], fileName, { type: file.type });
          uploadCommentFile(renamedFile);
        }
        return;
      }
    }

    // 2. Check for HTML content with <img> tag (browser "Copy Image")
    const htmlData = clipboardData.getData('text/html');
    if (htmlData) {
      const imgMatch = htmlData.match(/<img[^>]+src=["']([^"']+)["']/i);
      if (imgMatch && imgMatch[1]) {
        const imgUrl = imgMatch[1];
        // Skip data: URLs that are too short (likely broken)
        if (imgUrl.startsWith('data:') && imgUrl.length < 50) return;
        e.preventDefault();
        setCommentUploading(true);
        try {
          const response = await fetch(imgUrl);
          const blob = await response.blob();
          if (blob && blob.size > 0 && blob.type.startsWith('image/')) {
            const ext = blob.type.split('/')[1] || 'png';
            const file = new File([blob], `pasted-image-${Date.now()}.${ext}`, { type: blob.type });
            setCommentUploading(false);
            uploadCommentFile(file);
          } else {
            // If fetch didn't return a valid image, just attach the URL directly
            setCommentAttachment({ url: imgUrl, name: 'pasted-image.png' });
            setCommentUploading(false);
            setTimeout(() => commentTextareaRef.current?.focus(), 50);
          }
        } catch (err) {
          console.warn('Failed to fetch pasted image URL, attaching as link:', err);
          // If fetching fails (CORS), just attach the URL directly
          setCommentAttachment({ url: imgUrl, name: 'pasted-image.png' });
          setCommentUploading(false);
          setTimeout(() => commentTextareaRef.current?.focus(), 50);
        }
        return;
      }
      // Rich text formatting (no image) — convert HTML to markdown
      if (hasRichHtmlTags(htmlData)) {
        const handled = handleRichTextPaste(e, htmlData, (val) => setNewComment(val));
        if (handled) return;
      }
    }

    // 3. Check for plain text URL that looks like an image
    const textData = clipboardData.getData('text/plain');
    if (textData && /^https?:\/\/.+\.(png|jpe?g|gif|webp|svg|bmp)(\?.*)?$/i.test(textData.trim())) {
      e.preventDefault();
      setCommentAttachment({ url: textData.trim(), name: 'pasted-image.png' });
      setTimeout(() => commentTextareaRef.current?.focus(), 50);
      return;
    }

    // 4. If none of the above, allow default text paste behavior
  };

  const parseCommentAttachment = (text) => {
    if (!text) return { cleanText: '', attachment: null };
    const regex = /\[ATTACHMENT:([^|]+)\|([^\]]+)\]/;
    const match = text.match(regex);
    if (match) {
      return {
        cleanText: text.replace(regex, '').trim(),
        attachment: {
          url: match[1],
          name: match[2]
        }
      };
    }
    return { cleanText: text, attachment: null };
  };

  const renderCommentAttachmentPill = (attachment) => {
    const isPdf = attachment.name.toLowerCase().endsWith('.pdf') || attachment.url.startsWith('data:application/pdf');
    const isImage = (() => {
      const imageExtensions = ['png', 'jpeg', 'jpg', 'gif', 'webp', 'svg', 'bmp'];
      const ext = attachment.name.split('.').pop()?.toLowerCase();
      if (imageExtensions.includes(ext)) return true;
      if (attachment.url.startsWith('data:image/')) return true;
      return false;
    })();

    if (isImage) {
      return (
        <div style={{ marginTop: '0.5rem', display: 'block' }}>
          <img 
            src={attachment.url} 
            alt={attachment.name}
            onClick={() => {
              setPreviewImageUrl(attachment.url);
              setPreviewImageName(attachment.name);
            }}
            style={{ 
              maxWidth: '300px', 
              maxHeight: '300px', 
              borderRadius: '8px', 
              border: '1px solid #cbd5e1', 
              cursor: 'pointer',
              display: 'block',
              boxShadow: '0 2px 4px rgba(0,0,0,0.05)'
            }} 
          />
        </div>
      );
    }
    
    const label = isPdf ? 'PDF' : 'FILE';
    const iconColor = isPdf ? '#ef4444' : '#64748b';
    const iconBg = isPdf ? '#fef2f2' : '#f8fafc';
    const iconBorder = isPdf ? '#fee2e2' : '#e2e8f0';
    
    return (
      <div style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.5rem',
        marginTop: '0.5rem',
        padding: '0.4rem 0.75rem',
        background: '#f8fafc',
        border: '1px solid #e2e8f0',
        borderRadius: '8px',
        maxWidth: '100%',
        boxShadow: '0 1px 2px rgba(0,0,0,0.02)'
      }}>
        <div style={{
          width: '24px',
          height: '24px',
          borderRadius: '4px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '0.55rem',
          fontWeight: '800',
          background: iconBg,
          color: iconColor,
          border: `1px solid ${iconBorder}`
        }}>
          {label}
        </div>
        <button 
          type="button"
          onClick={(e) => { 
            handleViewFile(attachment.url, attachment.name); 
          }}
          style={{ 
            fontSize: '0.8rem', 
            fontWeight: '600', 
            color: '#2563eb', 
            background: 'none',
            border: 'none',
            padding: 0,
            cursor: 'pointer',
            textDecoration: 'none', 
            textOverflow: 'ellipsis', 
            overflow: 'hidden', 
            whiteSpace: 'nowrap',
            maxWidth: '180px',
            textAlign: 'left',
            fontFamily: 'inherit'
          }}
          title={attachment.name}
        >
          {attachment.name}
        </button>
      </div>
    );
  };

  const handleAddComment = async (parentId = null, text = null) => {
    if (commentPostingRef.current || commentPosting) return;
    let commentText = text !== null ? text : newComment;
    if (!commentText.trim() && !commentAttachment) return;
    
    if (!parentId && commentAttachment) {
      commentText = `${commentText} [ATTACHMENT:${commentAttachment.url}|${commentAttachment.name}]`.trim();
    }

    commentPostingRef.current = true;
    setCommentPosting(true);
    try {
      await api.post(`/tasks/${task.id}/comments`, {
        text: commentText,
        author: currentUser?.fullName || currentUser?.name || 'User',
        authorId: currentUser?.id,
        parentId
      });

      fetchComments();
      if (parentId) {
        setReplyingTo(null);
        setReplyText('');
      } else {
        setNewComment('');
        setCommentAttachment(null);
      }
    } catch (err) {
      console.error('Comment error:', err);
    } finally {
      commentPostingRef.current = false;
      setCommentPosting(false);
    }
  };

  const handleReact = async (commentId, emoji = '👍') => {
    try {
      await api.put(`/tasks/${task.id}/comments/${commentId}/react`, {
        emoji,
        user: currentUser?.fullName || currentUser?.name || 'User'
      });
      fetchComments();
    } catch (err) {
      console.error('React error:', err);
    }
  };

  const handleStartEditComment = (commentId, currentText) => {
    const { cleanText } = parseCommentAttachment(currentText);
    setEditingCommentId(commentId);
    setEditingCommentText(cleanText);
  };

  const handleSaveEditComment = async (commentId, originalText) => {
    if (editCommentSaving) return;
    const attachmentMatch = originalText.match(/\[ATTACHMENT:[^\]]+\]/);
    if (!editingCommentText.trim() && !attachmentMatch) return;
    let updatedText = editingCommentText.trim();
    if (attachmentMatch) {
      updatedText = `${updatedText} ${attachmentMatch[0]}`.trim();
    }
    setEditCommentSaving(true);
    try {
      await api.put(`/comments/${commentId}`, { text: updatedText });
      setEditingCommentId(null);
      setEditingCommentText('');
      fetchComments();
    } catch (err) {
      console.error('Edit comment error:', err);
    } finally {
      setEditCommentSaving(false);
    }
  };

  const handleDeleteComment = async (commentId) => {
    confirm('Are you sure you want to delete this comment?', async () => {
      try {
        await api.delete(`/comments/${commentId}`);
        fetchComments();
      } catch (err) {
        console.error('Delete comment error:', err);
      }
    }, 'Delete Comment');
  };
  
  const handleAddWorkLog = async (isBilledArg = false) => {
    if (workLogForm.id) {
      const existingLog = workLogs.find(log => log.id === workLogForm.id);
      if (!canEditWorkLog(existingLog)) {
        alert("You do not have permission to modify this work log.", "error", "Permission Denied");
        return;
      }
    }
    if (!workLogForm.hoursWorked) {
      alert("Please fill in Hours.", "warning", "Required");
      return;
    }
    const todayDate = new Date().toISOString().split('T')[0];
    setWorkLogSaving(true);
    try {
      if (workLogForm.id) {
        await api.put(`/worklogs/${workLogForm.id}`, {
          logDate: workLogForm.logDate || todayDate,
          hoursWorked: workLogForm.hoursWorked,
          description: workLogForm.description,
          isBilled: isBilledArg
        });
      } else {
        await api.post(`/tasks/${task.id}/worklogs`, {
          userId: currentUser?.id,
          logDate: todayDate,
          hoursWorked: workLogForm.hoursWorked,
          description: workLogForm.description,
          isBilled: isBilledArg
        });
      }
      fetchWorkLogs();
      setWorkLogForm({
        logDate: todayDate,
        hoursWorked: '',
        description: '',
        isBilled: false,
        id: null
      });
      alert(`Work log ${workLogForm.id ? 'updated' : 'added'} successfully!`, 'success', 'Saved');
      window.dispatchEvent(new CustomEvent('workLogUpdated', { detail: { taskId: task?.id } }));
      window.dispatchEvent(new CustomEvent('taskUpdated', { detail: { id: task?.id } }));
      if (onRefresh) onRefresh();
    } catch (err) {
      alert('Failed to add work log: ' + err.message, 'error', 'Error');
    } finally {
      setWorkLogSaving(false);
    }
  };

  const handleDeleteWorkLog = async (logId) => {
    const existingLog = workLogs.find(log => log.id === logId);
    if (!canDeleteWorkLog(existingLog)) {
      alert("You do not have permission to delete this work log.", "error", "Permission Denied");
      return;
    }
    confirm("Delete this work log?", async () => {
      setWorkLogSaving(true);
      try {
        await api.delete(`/worklogs/${logId}`);
        fetchWorkLogs();
        alert('Work log deleted', 'success', 'Deleted');
        window.dispatchEvent(new CustomEvent('workLogUpdated', { detail: { taskId: task?.id } }));
        window.dispatchEvent(new CustomEvent('taskUpdated', { detail: { id: task?.id } }));
        if (onRefresh) onRefresh();
      } catch (err) {
        alert('Delete failed', 'error', 'Error');
      } finally {
        setWorkLogSaving(false);
      }
    }, 'Delete Log');
  };

  const handleAddSubtaskDrawer = async () => {
    if (!can('tasks', 'create') || !canEdit) {
      alert("You do not have permission to create subtasks.", "error", "Permission Denied");
      return;
    }
    if (!newSubtaskTitle.trim()) {
      alert("Subtask title is required", "warning", "Required");
      return;
    }
    if (!newSubtaskAssignee?.trim()) {
      alert("Assignee is required", "warning", "Required");
      return;
    }
    setSubtaskSaving(true);
    try {
      await api.post('/tasks', {
        title: newSubtaskTitle.trim(),
        status: 'To Do',
        projectName: form.projectName || '',
        projectId: form.projectId || null,
        taskListId: form.taskListId || null,
        priority: newSubtaskPriority || 'Medium',
        assignees: newSubtaskAssignee || '',
        assignedDate: new Date().toISOString(),
        dueDate: newSubtaskDueDate ? new Date(newSubtaskDueDate).toISOString() : null,
        tag: form.tag || '',
        taskType: 'Task',
        isBillable: false,
        description: '',
        parentId: task.id
      });
      setNewSubtaskTitle('');
      setNewSubtaskAssignee('');
      setNewSubtaskDueDate('');
      setNewSubtaskPriority('Medium');
      fetchSubtasks();
      if (onRefresh) {
        await onRefresh();
      }
      alert("Subtask created successfully!", "success", "Success");
    } catch (err) {
      console.error(err);
      alert("Failed to create subtask: " + err.message, "error", "Error");
    } finally {
      setSubtaskSaving(false);
    }
  };

  const handleDeleteSubtaskDrawer = async (subtaskId) => {
    const sub = subtasks.find(s => s.id === subtaskId);
    if (!sub || !canDeleteSubtask(sub)) {
      alert("You do not have permission to delete this subtask.", "error", "Permission Denied");
      return;
    }
    confirm("Move this subtask to Archive?", async () => {
      try {
        const sub = subtasks.find(s => s.id === subtaskId);
        const prevSt = sub?.status && sub.status !== 'Archived' && sub.status !== 'Archive' ? sub.status : 'To Do';
        await api.put(`/tasks/${subtaskId}`, { status: 'Archived', previousStatus: prevSt });
        fetchSubtasks();
        if (onRefresh) {
          await onRefresh();
        }
        alert("Subtask moved to Archive successfully.", "success", "Archived");
      } catch (err) {
        console.error(err);
        alert("Failed to move subtask to Archive.", "error", "Error");
      }
    }, "Archive Subtask");
  };

  const handleOpenSubtask = (subtask) => {
    if (onSelectTask) {
      onSelectTask(subtask);
    }
  };

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const handleInlineSave = async (updatedForm) => {
    if (!updatedForm.assignees || !updatedForm.assignees.trim()) {
      alert("Assignee is required", "warning", "Validation Error");
      setForm(form);
      return;
    }
    if (updatedForm.status === 'Delivered' && (!updatedForm.deliveredDate || !updatedForm.deliveredDate.toString().trim())) {
      updatedForm.deliveredDate = new Date().toISOString();
    }
    try {
      const { comments, taskList, ...payload } = updatedForm;
      if (onSelectTask && task) onSelectTask({ ...task, ...payload });
      onSave(payload, true);
    } catch (err) {
      console.error('Failed inline save:', err);
      setForm(form);
    }
  };

  const getCombinedProjectTaskGroup = (proj, group) => {
    const p = (proj && proj !== '-') ? proj.trim() : '';
    const g = (group && group !== '-') ? group.trim() : '';
    if (p && g) {
      if (p.toLowerCase() === g.toLowerCase()) return p;
      return `${p} - ${g}`;
    }
    if (p) return p;
    if (g) return g;
    return '';
  };

  const resolvedTaskListId = form.taskListId 
    || (task && task.taskListId)
    || (taskLists.length > 0 && form.taskGroupName && taskLists.find(tl => tl.name?.trim().toLowerCase() === form.taskGroupName?.trim().toLowerCase())?.id)
    || (taskLists.length > 0 && task?.taskGroupName && taskLists.find(tl => tl.name?.trim().toLowerCase() === task.taskGroupName?.trim().toLowerCase())?.id)
    || '';

  const resolvedProjectName = form.projectName 
    || (task && task.projectName)
    || (projects.length > 0 && resolvedProjectId && projects.find(p => p.id === resolvedProjectId)?.name)
    || (projects.length > 0 && form.projectId && projects.find(p => p.id === form.projectId)?.name)
    || (projects.length > 0 && task?.projectId && projects.find(p => p.id === task.projectId)?.name)
    || (taskLists.length > 0 && (form.taskListId || task?.taskListId) && projects.length > 0 && projects.find(p => p.id === taskLists.find(l => l.id === (form.taskListId || task?.taskListId))?.projectId)?.name)
    || '';

  const resolvedTaskGroup = form.taskGroupName
    || (task && task.taskGroupName)
    || (taskLists.length > 0 && resolvedTaskListId && taskLists.find(tl => tl.id === resolvedTaskListId)?.name)
    || (taskLists.length > 0 && (form.taskListId || task?.taskListId) && taskLists.find(tl => tl.id === (form.taskListId || task?.taskListId))?.name)
    || '';

  const combinedProjectTaskGroup = getCombinedProjectTaskGroup(resolvedProjectName, resolvedTaskGroup);

  const availableTaskLists = resolvedProjectId
    ? taskLists.filter(tl => !tl.projectId || tl.projectId === resolvedProjectId)
    : taskLists;

  const handleProjectChange = (e) => {
    const newProjId = e.target.value;
    const selectedProj = projects.find(p => p.id === newProjId);
    const newProjName = selectedProj ? selectedProj.name : '';

    const currentTL = taskLists.find(tl => tl.id === (form.taskListId || resolvedTaskListId));
    const belongsToNewProject = currentTL && (!newProjId || currentTL.projectId === newProjId);

    // Validate that current assignee belongs to the selected project
    let updatedAssignees = form.assignees;
    if (selectedProj) {
      const memberTokens = (selectedProj.members || '').split(',').map(m => m.trim().toLowerCase()).filter(Boolean);
      const isMember = users.some(u => 
        u.id === form.assignees && (
          memberTokens.includes((u.id || '').toLowerCase()) ||
          memberTokens.includes((u.fullName || '').toLowerCase()) ||
          memberTokens.includes(`${(u.firstName || '').toLowerCase()} ${(u.lastName || '').toLowerCase()}`.trim()) ||
          memberTokens.includes((u.email || '').toLowerCase())
        )
      );
      if (!isMember) {
        updatedAssignees = '';
      }
    }

    const updated = {
      ...form,
      projectId: newProjId,
      projectName: newProjName,
      assignees: updatedAssignees,
      ...(!belongsToNewProject ? { taskListId: '', taskGroupName: '' } : {})
    };
    setForm(updated);
    if (!isEditing || isEdit) handleInlineSave(updated);
  };

  const handleTaskGroupChange = (e) => {
    const newTLId = e.target.value;
    const selectedTL = taskLists.find(tl => tl.id === newTLId);
    const newTLName = selectedTL ? selectedTL.name : '';

    let updated = {
      ...form,
      taskListId: newTLId,
      taskGroupName: newTLName
    };

    if (selectedTL && selectedTL.projectId && selectedTL.projectId !== (form.projectId || resolvedProjectId)) {
      const parentProj = projects.find(p => p.id === selectedTL.projectId);
      updated.projectId = selectedTL.projectId;
      if (parentProj) {
        updated.projectName = parentProj.name;
        const memberTokens = (parentProj.members || '').split(',').map(m => m.trim().toLowerCase()).filter(Boolean);
        const isMember = users.some(u => 
          u.id === form.assignees && (
            memberTokens.includes((u.id || '').toLowerCase()) ||
            memberTokens.includes((u.fullName || '').toLowerCase()) ||
            memberTokens.includes(`${(u.firstName || '').toLowerCase()} ${(u.lastName || '').toLowerCase()}`.trim()) ||
            memberTokens.includes((u.email || '').toLowerCase())
          )
        );
        if (!isMember) {
          updated.assignees = '';
        }
      }
    }

    setForm(updated);
    if (!isEditing || isEdit) handleInlineSave(updated);
  };

  const submit = async () => {
    if (taskSavingRef.current || taskSaving) return;
    if (isEdit && !isChanged()) {
      onClose();
      return;
    }
    const newErrors = {};
    const titleRegex = /^.{3,100}$/;
    
    if (!form.taskNo || !form.taskNo.trim()) {
      newErrors.taskNo = "Task ID is required";
    }

    if (!form.title || !form.title.trim()) {
      newErrors.title = "Title is required";
    } else if (!titleRegex.test(form.title)) {
      newErrors.title = "Title must be 3-100 characters";
    }

    if (form.taskType !== 'calls/meetings' && (!form.assignees || !form.assignees.trim())) {
      newErrors.assignees = "Assignee is required";
    }

    if (form.status === 'Delivered' && (!form.deliveredDate || !form.deliveredDate.toString().trim())) {
      form.deliveredDate = new Date().toISOString();
    }

    if (form.isBillable && (form.approvedHours < 0 || form.actualHours < 0)) {
      newErrors.billing = "Hours cannot be negative";
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      const firstError = Object.values(newErrors)[0];
      alert(firstError, 'warning', 'Validation Error');
      return;
    }

    setErrors({});

    // Sanitize data for API
    const { comments, taskList, ...payload } = form;
    if (resolvedProjectId && !payload.projectId) {
      payload.projectId = resolvedProjectId;
    }
    if (resolvedTaskListId && !payload.taskListId) {
      payload.taskListId = resolvedTaskListId;
    }
    if (payload.projectId) {
      payload.projectName = projects.find(p => p.id === payload.projectId)?.name || payload.projectName;
    }
    if (payload.taskListId) {
      payload.taskGroupName = taskLists.find(tl => tl.id === payload.taskListId)?.name || payload.taskGroupName;
    }
    if (!payload.taskListId || payload.taskListId === 'unassigned' || String(payload.taskListId).startsWith('gen_')) {
      payload.taskListId = null;
    }
    if (!payload.projectId || payload.projectId === 'unassigned_proj' || String(payload.projectId).startsWith('gen_')) {
      payload.projectId = null;
    }

    // Persist last selected project and task group for future common New task creation
    if (payload.projectId) localStorage.setItem('lastTaskProjectId', payload.projectId);
    if (payload.projectName) localStorage.setItem('lastTaskProjectName', payload.projectName);
    if (payload.taskListId) localStorage.setItem('lastTaskTaskListId', payload.taskListId);
    if (payload.taskGroupName) localStorage.setItem('lastTaskTaskGroupName', payload.taskGroupName);

    if (form.taskType === 'calls/meetings') {
      payload.assignees = currentUser?.id || '';
      payload.dueDate = null;
      payload.deliveredDate = null;
    }
    if (!payload.id) {
      payload.createdBy = currentUser?.fullName || `${currentUser?.firstName || ''} ${currentUser?.lastName || ''}`.trim() || currentUser?.name || currentUser?.email || 'User';
    }

    taskSavingRef.current = true;
    setTaskSaving(true);
    try {
      await onSave(payload);
    } catch (err) {
      console.error('Task save error:', err);
    } finally {
      taskSavingRef.current = false;
      setTaskSaving(false);
    }
  };

  const formatDate = (dateStr, timeStr = null) => {
    if (!dateStr) return '-';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '-';
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    
    const timeSource = timeStr ? new Date(timeStr) : d;
    let hours = timeSource.getHours();
    const minutes = String(timeSource.getMinutes()).padStart(2, '0');
    const ampm = hours >= 12 ? 'pm' : 'am';
    hours = hours % 12;
    hours = hours ? hours : 12;
    const formattedHours = String(hours).padStart(2, '0');
    
    return `${day}-${month}-${year}, ${formattedHours}:${minutes} ${ampm}`;
  };

  // SVGs for Fields

  const IconPriority = () => (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="12 2 22 8.5 22 15.5 12 22 2 15.5 2 8.5 12 2"></polygon><circle cx="12" cy="12" r="3"></circle></svg>
  );
  const IconStatus = () => (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"></circle><circle cx="12" cy="12" r="1"></circle></svg>
  );
  const IconAssignee = () => (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
  );
  const IconProject = () => (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
  );
  const IconTaskGroup = () => (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"></path></svg>
  );


  const IconCalendar = () => (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
  );
  const IconType = () => (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><line x1="9" y1="9" x2="15" y2="9"></line><line x1="9" y1="13" x2="15" y2="13"></line><line x1="9" y1="17" x2="13" y2="17"></line></svg>
  );


  const getAttachmentMetadata = (item, index) => {
    if (!item) return null;
    const parts = item.split('|');
    const url = parts[0];
    const encodedUploader = parts[1] || '';
    const encodedTime = parts[2] || '';
    const encodedFileName = parts[3] || '';
    const encodedUserId = parts[4] || '';

    const isBase64 = url.startsWith('data:');
    let fileName = 'Attachment File';
    let isPdf = false;
    
    if (encodedFileName) {
      fileName = encodedFileName;
      isPdf = fileName.toLowerCase().endsWith('.pdf');
    } else if (!isBase64) {
      fileName = url.split('/').pop() || 'file';
      isPdf = fileName.toLowerCase().endsWith('.pdf');
    } else {
      const mimeMatch = url.match(/data:([^;]+);/);
      const mimeType = mimeMatch ? mimeMatch[1] : '';
      isPdf = mimeType.includes('pdf');
      const ext = mimeType.split('/')[1] || 'bin';
      fileName = `attachment_file.${ext}`;
    }

    const isImage = (() => {
      const imageExtensions = ['png', 'jpeg', 'jpg', 'gif', 'webp', 'svg', 'bmp'];
      const ext = fileName.split('.').pop()?.toLowerCase();
      if (imageExtensions.includes(ext)) return true;
      if (url.startsWith('data:image/')) return true;
      return false;
    })();

    // Attempt to find the uploader from comments or encoded metadata
    const formatAttachmentDate = (dateStr) => {
      if (!dateStr) return '';
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return '';
      const day = String(d.getDate()).padStart(2, '0');
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const year = d.getFullYear();
      let hours = d.getHours();
      const minutes = String(d.getMinutes()).padStart(2, '0');
      const ampm = hours >= 12 ? 'pm' : 'am';
      hours = hours % 12 || 12;
      return `${day}/${month}/${year}, ${hours}:${minutes} ${ampm}`;
    };

    let uploaderName = encodedUploader;
    let uploadedTime = encodedTime ? formatAttachmentDate(encodedTime) : '';
    
    if (!uploaderName || !uploadedTime) {
      if (comments && comments.length > 0) {
        const matchingComment = comments.find(c => c.text && c.text.includes(url));
        if (matchingComment) {
          if (!uploaderName) uploaderName = matchingComment.author;
          if (!uploadedTime) {
            uploadedTime = formatAttachmentDate(matchingComment.createdAt);
          }
        }
      }
    }

    // Try to extract timestamp from Cloudinary version prefix if still not set
    if (!uploadedTime && !isBase64) {
      const versionMatch = url.match(/\/v([0-9]{10})\//);
      if (versionMatch) {
        const timestamp = parseInt(versionMatch[1], 10) * 1000;
        if (!isNaN(timestamp)) {
          uploadedTime = formatAttachmentDate(new Date(timestamp).toISOString());
        }
      }
    }

    if (!uploaderName) {
      uploaderName = currentUser
        ? (currentUser.fullName || `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || currentUser.name || currentUser.username || currentUser.email || 'Admin')
        : 'Admin';
    }

    const uploadedBy = uploaderName;
    const uploadedOn = uploadedTime || (task?.createdAt
      ? formatAttachmentDate(task.createdAt)
      : '12/05/2026, 10:30 am');
    
    const sizeInKb = (fileName.length * 17) % 950 + 50;
    const fileSize = sizeInKb > 500 ? `${(sizeInKb / 1000).toFixed(1)} MB` : `${sizeInKb} KB`;

    return {
      url,
      fileName,
      isPdf,
      isImage,
      uploadedBy,
      uploadedOn,
      fileSize,
      userId: encodedUserId
    };
  };



  const commentTree = [];
  const commentMap = {};
  
  // Sort comments oldest first to match traditional thread order in screenshot
  const sortedComments = [...comments].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));

  sortedComments.forEach(c => commentMap[c.id] = { ...c, children: [] });
  sortedComments.forEach(c => {
    if (c.parentId && commentMap[c.parentId]) {
      commentMap[c.parentId].children.push(commentMap[c.id]);
    } else {
      commentTree.push(commentMap[c.id]);
    }
  });

  const renderComment = (c, isReply = false) => {
    const { cleanText, attachment } = parseCommentAttachment(c.text);
    const isOwnComment = 
      (c.authorId && currentUser?.id && c.authorId.toLowerCase() === currentUser.id.toLowerCase()) ||
      (c.author && (currentUser?.fullName || currentUser?.name) && c.author.trim().toLowerCase() === (currentUser?.fullName || currentUser?.name).trim().toLowerCase());

    return (
      <div key={c.id} className={`saas-comment-card ${isReply ? 'is-reply' : ''}`}>
        <div className="comment-header">
          <div className={`comment-avatar-circle ${getAvatarColor(c.author)}`}>
            {initials(c.author)}
          </div>
          <div className="comment-content-block" style={{ width: '100%' }}>
            <div className="comment-author-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <span className="comment-author-name">
                  {c.author}
                  {isReply && <span style={{ color: '#94a3b8', fontSize: '0.7rem', fontWeight: '500', marginLeft: '0.4rem', fontStyle: 'italic' }}>replied</span>}
                </span>
                <span className="comment-post-time">
                  {new Date(c.createdAt).toLocaleDateString('en-GB', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric'
                  })}, {new Date(c.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
              {isOwnComment && (
                <div className="comment-meta-actions" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <button
                    type="button"
                    title="Edit Comment"
                    onClick={() => handleStartEditComment(c.id, c.text)}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: '2px',
                      color: '#64748b',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transition: 'color 0.15s'
                    }}
                    onMouseEnter={e => e.currentTarget.style.color = '#2563eb'}
                    onMouseLeave={e => e.currentTarget.style.color = '#64748b'}
                  >
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                      <path d="M18.5 2.5a2.121 2.121 0 1 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
                    </svg>
                  </button>
                  <button
                    type="button"
                    title="Delete Comment"
                    onClick={() => handleDeleteComment(c.id)}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: '2px',
                      color: '#64748b',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transition: 'color 0.15s'
                    }}
                    onMouseEnter={e => e.currentTarget.style.color = '#ef4444'}
                    onMouseLeave={e => e.currentTarget.style.color = '#64748b'}
                  >
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="3 6 5 6 21 6"></polyline>
                      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                    </svg>
                  </button>
                </div>
              )}
            </div>
            {editingCommentId === c.id ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginTop: '0.4rem', marginBottom: '0.4rem' }}>
                <textarea
                  value={editingCommentText}
                  onChange={e => setEditingCommentText(e.target.value)}
                  className="reply-inline-input"
                  disabled={editCommentSaving}
                  style={{
                    width: '100%',
                    boxSizing: 'border-box',
                    minHeight: '50px',
                    padding: '0.4rem 0.6rem',
                    fontSize: '0.85rem',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    resize: 'vertical',
                    opacity: editCommentSaving ? 0.6 : 1,
                    pointerEvents: editCommentSaving ? 'none' : 'auto'
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSaveEditComment(c.id, c.text);
                    }
                  }}
                  onPaste={e => {
                    const clipboardData = e.clipboardData;
                    if (!clipboardData) return;
                    const htmlData = clipboardData.getData('text/html');
                    if (htmlData && hasRichHtmlTags(htmlData)) {
                      handleRichTextPaste(e, htmlData, (val) => setEditingCommentText(val));
                    }
                  }}
                />
                <div style={{ display: 'flex', gap: '0.4rem', justifyContent: 'flex-end' }}>
                  <button
                    onClick={() => {
                      setEditingCommentId(null);
                      setEditingCommentText('');
                    }}
                    disabled={editCommentSaving}
                    style={{
                      padding: '0.2rem 0.5rem',
                      fontSize: '0.72rem',
                      borderRadius: '4px',
                      border: '1px solid #cbd5e1',
                      background: 'white',
                      cursor: editCommentSaving ? 'not-allowed' : 'pointer',
                      fontWeight: '600',
                      color: '#475569',
                      opacity: editCommentSaving ? 0.5 : 1
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => handleSaveEditComment(c.id, c.text)}
                    disabled={editCommentSaving}
                    style={{
                      padding: '0.2rem 0.5rem',
                      fontSize: '0.72rem',
                      borderRadius: '4px',
                      border: 'none',
                      background: '#2563eb',
                      color: 'white',
                      cursor: editCommentSaving ? 'not-allowed' : 'pointer',
                      fontWeight: '600',
                      opacity: editCommentSaving ? 0.7 : 1,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.3rem'
                    }}
                  >
                    {editCommentSaving && (
                      <span style={{ width: '12px', height: '12px', border: '2px solid rgba(255,255,255,0.3)', borderTopColor: 'white', borderRadius: '50%', display: 'inline-block', animation: 'spin 0.6s linear infinite' }} />
                    )}
                    {editCommentSaving ? 'Saving...' : 'Save'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="comment-text-body">
                {cleanText.split('\n').map((line, i) => {
                  const parts = line.split(/(@[a-zA-Z0-9_-]+)/g);
                  return (
                    <div key={i} style={{ minHeight: '1.2em' }}>
                      {parts.map((part, idx) => {
                        if (part.startsWith('@') && part.length > 1) {
                          return <strong key={idx} style={{ fontWeight: '700' }}>{part}</strong>;
                        }
                        return renderTextWithLinks(part);
                      })}
                    </div>
                  );
                })}
                {attachment && renderCommentAttachmentPill(attachment)}
              </div>
            )}
          <div className="comment-actions-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', marginTop: '0.25rem', position: 'relative' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.78rem', fontWeight: '600', color: '#64748b' }}>
              <div 
                className="reaction-trigger" 
                style={{ position: 'relative', display: 'inline-block' }}
                onMouseEnter={e => {
                  const popup = e.currentTarget.querySelector('.reaction-picker-popup');
                  if (popup) popup.style.display = 'flex';
                }}
                onMouseLeave={e => {
                  const popup = e.currentTarget.querySelector('.reaction-picker-popup');
                  if (popup) popup.style.display = 'none';
                }}
              >
                <span className="comment-action-btn-link" style={{ cursor: 'pointer' }} onClick={() => handleReact(c.id,'👍')}>👍</span>

                <div className="reaction-picker-popup" style={{ display: 'none', position: 'absolute', bottom: '100%', left: '0', background: 'white', padding: '0.25rem 0.5rem', borderRadius: '24px', boxShadow: '0 4px 12px rgba(0,0,0,0.15)', gap: '0.5rem', zIndex: 10, border: '1px solid #e2e8f0', marginBottom: '4px' }}>
                   {['👍', '❤️', '😊', '👏', '😮'].map(emoji => (
                     <span key={emoji} style={{ cursor: 'pointer', fontSize: '1rem', transition: 'transform 0.2s' }} onMouseEnter={e => e.currentTarget.style.transform = 'scale(1.2)'} onMouseLeave={e => e.currentTarget.style.transform = 'scale(1)'} onClick={(e) => { e.stopPropagation(); handleReact(c.id, emoji); }}>{emoji}</span>
                   ))}
                </div>
              </div>
              <span style={{ color: '#cbd5e1', userSelect: 'none' }}>·</span>
              <span className="comment-action-btn-link" style={{ cursor: 'pointer' }} onClick={() => setReplyingTo(replyingTo === c.id ? null : c.id)}>Reply</span>
            </div>
            <div style={{ display: 'flex', gap: '0.25rem', flexWrap: 'wrap' }}>
              {(() => {
                let reacts = c.reactions || {};
                if (typeof reacts === 'string') {
                  try { reacts = JSON.parse(reacts); } catch(e) { reacts = {}; }
                }
                const count = Object.values(reacts).reduce((sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0), 0);
                
                if (count > 0) {
                  return Object.entries(reacts).map(([emoji, users]) => {
                    if (!Array.isArray(users) || users.length === 0) return null;
                    return (
                      <span 
                        key={emoji}
                        title={users.join(', ')} 
                        className="comment-likes-badge" 
                        style={{ 
                          display: 'inline-flex', 
                          alignItems: 'center', 
                          gap: '0.25rem', 
                          background: '#eff6ff', 
                          color: '#1d4ed8', 
                          border: '1px solid #bfdbfe', 
                          borderRadius: '12px', 
                          padding: '0.15rem 0.5rem', 
                          fontSize: '0.72rem', 
                          fontWeight: '700', 
                          cursor: 'pointer',
                          userSelect: 'none' 
                        }} 
                        onClick={() => handleReact(c.id, emoji)}
                      >
                        {emoji} {users.length}
                      </span>
                    );
                  });
                }
                
                if (c.likes > 0) {
                  return (
                    <span 
                      title="Legacy Likes"
                      className="comment-likes-badge" 
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe', borderRadius: '12px', padding: '0.15rem 0.5rem', fontSize: '0.72rem', fontWeight: '700', cursor: 'pointer', userSelect: 'none' }} 
                      onClick={() => handleReact(c.id, '👍')}
                    >
                      👍 {c.likes}
                    </span>
                  );
                }
                return null;
              })()}
            </div>
          </div>
        </div>
      </div>

      {replyingTo === c.id && (
        <div className="comment-reply-input-wrapper animate-fade-in" style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '0.5rem' }}>
          <input 
            placeholder={commentPosting ? "Posting..." : "Write a reply..."} 
            value={replyText} 
            onChange={e => setReplyText(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') handleAddComment(c.id, replyText); }}
            onPaste={e => {
              const clipboardData = e.clipboardData;
              if (!clipboardData) return;
              const htmlData = clipboardData.getData('text/html');
              if (htmlData && hasRichHtmlTags(htmlData)) {
                handleRichTextPaste(e, htmlData, (val) => setReplyText(val));
              }
            }}
            autoFocus
            className="reply-inline-input"
            style={{ flex: 1 }}
            disabled={commentPosting}
          />
          <button 
            type="button" 
            className="reply-submit-btn"
            onClick={() => handleAddComment(c.id, replyText)}
            disabled={!replyText.trim() || commentPosting}
          >
            Reply
          </button>
        </div>
      )}

      {c.children && c.children.length > 0 && (
        <div className="comment-replies-list">
          {c.children.map(child => renderComment(child, true))}
        </div>
      )}
    </div>
  );
};

  if (!canView) {
    return (
      <div className="saas-task-page">
        <div className="saas-nav">
          <div className="saas-nav-left">
            <button className="saas-back-btn" onClick={onClose}>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="19" y1="12" x2="5" y2="12"></line><polyline points="12 19 5 12 12 5"></polyline></svg>
            </button>
            <span className="saas-breadcrumb-active">Access Denied</span>
          </div>
          <div className="saas-nav-right">
            <button className="saas-btn-nav saas-btn-secondary" onClick={onClose}>Close</button>
          </div>
        </div>
        <div className="saas-main-container" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '400px', width: '100%', color: '#64748b' }}>
          <svg viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="currentColor" strokeWidth="2" style={{ marginBottom: '1rem', color: '#ef4444' }}>
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
            <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
          </svg>
          <h3 style={{ color: '#0f172a', margin: '0 0 0.5rem 0', fontSize: '1.25rem', fontWeight: 600 }}>Access Denied</h3>
          <p style={{ margin: 0, textAlign: 'center', fontSize: '0.9rem' }}>You do not have permission to access this task.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="saas-task-page">
      {/* Top Navigation Bar */}
      <div className="saas-nav">
        <div className="saas-nav-left">
          <button className="saas-back-btn" onClick={onClose}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="19" y1="12" x2="5" y2="12"></line><polyline points="12 19 5 12 12 5"></polyline></svg>
          </button>
          <span className="saas-breadcrumb-active">{getDisplayId(form)}</span>
        </div>
        
        <div className="saas-nav-right" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          {createdDateToDisplay && (
            <span className="saas-nav-created-date" style={{ color: '#64748b', fontSize: '0.82rem', marginRight: '0.5rem', fontWeight: 500 }}>
              {createdDateToDisplay}
            </span>
          )}
          {isEdit && canDelete && (
            <button
              className="saas-btn-nav saas-btn-danger"
              disabled={isDeleting}
              style={{ opacity: isDeleting ? 0.7 : 1, cursor: isDeleting ? 'not-allowed' : 'pointer' }}
              onClick={() => confirm('Delete this task? It will be moved to the Archive.', async () => {
                setIsDeleting(true);
                try { await onDelete(task.id); onClose(); } finally { setIsDeleting(false); }
              }, 'Delete Task')}
            >
              {isDeleting ? (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" style={{ animation: 'spin 1s linear infinite' }}><circle cx="12" cy="12" r="10" strokeOpacity="0.25"/><path d="M12 2a10 10 0 0 1 10 10" /></svg>
                  <span className="saas-btn-delete-text">Archiving...</span>
                </span>
              ) : (
                <>
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                  <span className="saas-btn-delete-text">Delete</span>
                </>
              )}
            </button>
          )}



          {canEdit ? (
            <>
              <button className="saas-btn-nav saas-btn-secondary saas-nav-cancel-btn" onClick={onClose}>
                Cancel
              </button>
              <button
                className="saas-btn-nav saas-btn-primary"
                onClick={submit}
                disabled={taskSaving}
                style={{
                  cursor: taskSaving ? 'not-allowed' : 'pointer',
                  opacity: taskSaving ? 0.7 : 1
                }}
              >
                {taskSaving ? (
                  <span>{isEdit ? 'Saving...' : 'Creating...'}</span>
                ) : (
                  <>
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg>
                    {isEdit ? 'Save' : 'Create Task'}
                  </>
                )}
              </button>
            </>
          ) : (
            <button className="saas-btn-nav saas-btn-secondary saas-nav-cancel-btn" onClick={onClose}>
              Close
            </button>
          )}
        </div>
      </div>

      <div className="saas-main-container">
        {/* Left Side Content Pane */}
        <div className="saas-content-pane">
          {/* Header area with ID & Status */}
          <div className="saas-detail-title-block" style={{ marginBottom: '1.5rem', marginTop: '0.5rem' }}>
            {task?.parentId && (
              <div style={{ fontSize: '0.82rem', color: '#64748b', marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                <span style={{ fontWeight: 600 }}>Subtask of:</span>
                <button 
                  onClick={() => {
                    const parent = parentTask || tasks.find(t => t.id === task.parentId);
                    if (parent && onSelectTask) onSelectTask(parent);
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#2563eb',
                    fontWeight: 700,
                    cursor: 'pointer',
                    padding: 0,
                    textDecoration: 'underline',
                    fontSize: '0.82rem'
                  }}
                >
                  {parentTask?.title || tasks.find(t => t.id === task.parentId)?.title || 'Parent Task'}
                </button>
              </div>
            )}
            {isEditing && canEdit ? (
              <>
                <textarea
                  value={form.title}
                  onChange={e => { set('title', e.target.value.slice(0, 100)); if (errors.title) setErrors(prev => { const { title: _, ...rest } = prev; return rest; }); }}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      submit();
                    }
                  }}
                  className="saas-title-input"
                  placeholder="Task Title *"
                  maxLength={100}
                  rows={2}
                  style={{
                    border: 'none',
                    borderBottom: errors.title ? '2px solid #ef4444' : '1px solid #e2e8f0',
                    paddingBottom: '0.5rem',
                    fontSize: '1.15rem',
                    fontWeight: '600',
                    width: '100%',
                    outline: 'none',
                    resize: 'none',
                    fontFamily: 'inherit',
                    lineHeight: '1.4',
                    background: 'transparent',
                    boxSizing: 'border-box'
                  }}
                />
                {errors.title && <span style={{ fontSize: '0.75rem', color: '#ef4444', fontWeight: 600, marginTop: '2px', display: 'block' }}>{errors.title}</span>}
              </>
            ) : (
              <h1 
                className="saas-detail-title" 
                style={{ fontSize: '1.15rem', fontWeight: '600', margin: 0, lineHeight: '1.4', wordBreak: 'break-word', cursor: canEdit ? 'text' : 'default' }}
                onClick={() => canEdit && setIsEditing(true)}
              >
                {form.title || 'Untitled Task'}
              </h1>
            )}
          </div>

          {/* Tabs */}
          <div className="saas-tabs-header-row" style={{ marginBottom: '1.5rem' }}>
            <button 
              className={`saas-tab-header-btn ${activeTab === 'general' ? 'active' : ''}`}
              onClick={() => setActiveTab('general')}
            >
              General
            </button>
            <button 
              className={`saas-tab-header-btn ${activeTab === 'worklog' ? 'active' : ''}`}
              onClick={() => setActiveTab('worklog')}
            >
              Work Log ({workLogs.filter(log => !log.isBilled && Number(log.hoursWorked) > 0).length})
            </button>
            {currentUser?.role?.toLowerCase() === 'admin' && !task?.parentId && (
              <button 
                className={`saas-tab-header-btn ${activeTab === 'billing' ? 'active' : ''}`}
                onClick={() => setActiveTab('billing')}
              >
                Billing ({form.isBillable ? 'Y' : 'N'})
              </button>
            )}
            {form.taskType !== 'calls/meetings' && (
              <button 
                className={`saas-tab-header-btn ${activeTab === 'attachments' ? 'active' : ''}`}
                onClick={() => setActiveTab('attachments')}
              >
                Attachments ({form.attachments ? splitAttachments(form.attachments).filter(Boolean).length : 0})
              </button>
            )}
            {isEdit && !task?.parentId && form.taskType !== 'calls/meetings' && (
              <button 
                className={`saas-tab-header-btn ${activeTab === 'subtasks' ? 'active' : ''}`}
                onClick={() => setActiveTab('subtasks')}
              >
                Subtasks ({visibleSubtasks.length})
              </button>
            )}
            {currentUser?.role?.toLowerCase() === 'admin' && !task?.parentId && (
              <button 
                className={`saas-tab-header-btn ${activeTab === 'worklogs' ? 'active' : ''}`}
                onClick={() => setActiveTab('worklogs')}
              >
                Billed Logs
              </button>
            )}
          </div>

          {/* Tab Content */}
          <div className="saas-tab-pane-content">
            {activeTab === 'general' && (
              <>
              <div className="saas-meta-grid animate-fade-in" style={{ paddingBottom: '2rem' }}>
                
                {/* Row 1: Status & Project / Task Group Dropdowns on Right Side */}
                {/* Row 1: Status & Project / Task Group Dropdowns on Right Side */}
                {form.taskType !== 'calls/meetings' ? (
                  <div className="saas-meta-row saas-meta-row-2col" style={{ gap: '1rem', alignItems: 'center', marginBottom: '0.75rem' }}>
                    <span className="saas-meta-label" style={{ color: '#64748b', fontSize: '12px', fontWeight: 400, display: 'flex', alignItems: 'center', gap: '0.5rem', whiteSpace: 'nowrap', flexShrink: 0 }}><IconStatus /> Status</span>
                    <span className="saas-meta-value saas-status-project-group-row" style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', width: '100%', flexWrap: 'nowrap', whiteSpace: 'nowrap' }}>
                      <select 
                        value={form.status} 
                        onChange={e => { 
                          const newSt = e.target.value; 
                          const updated = { ...form, status: newSt }; 
                          if (newSt === 'Archived' || newSt === 'Archive') { 
                            updated.previousStatus = (form.status !== 'Archived' && form.status !== 'Archive') ? form.status : (form.previousStatus || 'To Do'); 
                          } 
                          setForm(updated); 
                          if (!isEditing || isEdit) handleInlineSave(updated); 
                        }} 
                        disabled={!canEdit} 
                        className="saas-grid-select" 
                        style={{ width: 'fit-content', padding: '0.4rem', border: '1px solid transparent', background: 'transparent', cursor: canEdit ? 'pointer' : 'default', color: '#64748b', fontSize: '12px', fontWeight: 400, flexShrink: 0 }}
                      >
                        {STATUS_OPTIONS.map(col => <option key={col.id} value={col.id}>{col.label}</option>)}
                      </select>

                      {/* Project and Task Group matching Due -> Delivery UI */}
                      <div className="saas-project-group-container" style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', flexWrap: 'nowrap', whiteSpace: 'nowrap', flexShrink: 0 }}>
                        <div className="saas-project-field-item" style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexShrink: 0, whiteSpace: 'nowrap' }}>
                          <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 400, whiteSpace: 'nowrap', flexShrink: 0 }}>Project:</span>
                          <select
                            value={resolvedProjectId}
                            onChange={handleProjectChange}
                            disabled={!canEdit}
                            className="saas-detail-date-input saas-detail-field-select saas-project-select"
                            style={{ border: '1px solid #e2e8f0', borderRadius: '4px', background: '#f8fafc', padding: '0.15rem 0.35rem', fontSize: '12px', color: resolvedProjectId ? '#0f172a' : '#64748b', minWidth: '100px', maxWidth: '180px', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap', cursor: canEdit ? 'pointer' : 'default', fontWeight: 400, outline: 'none' }}
                            title={projects.find(p => p.id === resolvedProjectId)?.name || "Project"}
                          >
                            <option value="">Select Project...</option>
                            {projects.map(p => (
                              <option key={p.id} value={p.id}>{p.name}</option>
                            ))}
                          </select>
                        </div>

                        <div className="saas-taskgroup-field-item" style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexShrink: 0, whiteSpace: 'nowrap' }}>
                          <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 400, whiteSpace: 'nowrap', flexShrink: 0 }}>Task Group:</span>
                          <select
                            value={resolvedTaskListId}
                            onChange={handleTaskGroupChange}
                            disabled={!canEdit}
                            className="saas-detail-date-input saas-detail-field-select saas-taskgroup-select"
                            style={{ border: '1px solid #e2e8f0', borderRadius: '4px', background: '#f8fafc', padding: '0.15rem 0.35rem', fontSize: '12px', color: resolvedTaskListId ? '#0f172a' : '#64748b', minWidth: '110px', maxWidth: '200px', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap', cursor: canEdit ? 'pointer' : 'default', fontWeight: 400, outline: 'none' }}
                            title={availableTaskLists.find(tl => tl.id === resolvedTaskListId)?.name || "Task Group"}
                          >
                            <option value="">Select Task Group...</option>
                            {availableTaskLists.map(tl => {
                              const projName = !resolvedProjectId && tl.projectId ? (projects.find(p => p.id === tl.projectId)?.name) : null;
                              return (
                                <option key={tl.id} value={tl.id}>
                                  {tl.name}{projName ? ` (${projName})` : ''}
                                </option>
                              );
                            })}
                          </select>
                        </div>
                      </div>
                    </span>
                  </div>
                ) : (
                  <div className="saas-meta-row saas-meta-row-2col" style={{ gap: '1rem', alignItems: 'center', marginBottom: '0.75rem' }}>
                    <span className="saas-meta-label" style={{ color: '#64748b', fontSize: '12px', fontWeight: 400, display: 'flex', alignItems: 'center', gap: '0.5rem', whiteSpace: 'nowrap', flexShrink: 0 }}><IconProject /> Project & Group</span>
                    <span className="saas-meta-value saas-project-group-container" style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', width: '100%', flexWrap: 'nowrap', whiteSpace: 'nowrap' }}>
                      <div className="saas-project-field-item" style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexShrink: 0, whiteSpace: 'nowrap' }}>
                        <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 400, whiteSpace: 'nowrap', flexShrink: 0 }}>Project:</span>
                        <select
                          value={resolvedProjectId}
                          onChange={handleProjectChange}
                          disabled={!canEdit}
                          className="saas-detail-date-input saas-detail-field-select saas-project-select"
                          style={{ border: '1px solid #e2e8f0', borderRadius: '4px', background: '#f8fafc', padding: '0.15rem 0.35rem', fontSize: '12px', color: resolvedProjectId ? '#0f172a' : '#64748b', minWidth: '100px', maxWidth: '180px', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap', cursor: canEdit ? 'pointer' : 'default', fontWeight: 400, outline: 'none' }}
                          title={projects.find(p => p.id === resolvedProjectId)?.name || "Project"}
                        >
                          <option value="">Select Project...</option>
                          {projects.map(p => (
                            <option key={p.id} value={p.id}>{p.name}</option>
                          ))}
                        </select>
                      </div>

                      <div className="saas-taskgroup-field-item" style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexShrink: 0, whiteSpace: 'nowrap' }}>
                        <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 400, whiteSpace: 'nowrap', flexShrink: 0 }}>Task Group:</span>
                        <select
                          value={resolvedTaskListId}
                          onChange={handleTaskGroupChange}
                          disabled={!canEdit}
                          className="saas-detail-date-input saas-detail-field-select saas-taskgroup-select"
                          style={{ border: '1px solid #e2e8f0', borderRadius: '4px', background: '#f8fafc', padding: '0.15rem 0.35rem', fontSize: '12px', color: resolvedTaskListId ? '#0f172a' : '#64748b', minWidth: '110px', maxWidth: '200px', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap', cursor: canEdit ? 'pointer' : 'default', fontWeight: 400, outline: 'none' }}
                          title={availableTaskLists.find(tl => tl.id === resolvedTaskListId)?.name || "Task Group"}
                        >
                          <option value="">Select Task Group...</option>
                          {availableTaskLists.map(tl => {
                            const projName = !resolvedProjectId && tl.projectId ? (projects.find(p => p.id === tl.projectId)?.name) : null;
                            return (
                              <option key={tl.id} value={tl.id}>
                                {tl.name}{projName ? ` (${projName})` : ''}
                              </option>
                            );
                          })}
                        </select>
                      </div>
                    </span>
                  </div>
                )}

                {/* Row 1b: Assignees & Type */}
                <div className={`saas-meta-row ${form.taskType === 'calls/meetings' ? 'saas-meta-row-2col' : 'saas-meta-row-4col'}`} style={{ gap: '1rem', alignItems: 'center', marginBottom: '0.75rem' }}>
                  {form.taskType !== 'calls/meetings' && (
                    <>
                      <span className="saas-meta-label" style={{ color: errors.assignees ? '#ef4444' : '#64748b', fontSize: '12px', fontWeight: 400, display: 'flex', alignItems: 'center', gap: '0.5rem' }}><IconAssignee /> Assignee *</span>
                      <span className="saas-meta-value">
                        <select value={form.assignees || ''} onChange={e => { const updated = { ...form, assignees: e.target.value }; setForm(updated); if (errors.assignees) setErrors(prev => { const { assignees: _, ...rest } = prev; return rest; }); if (!isEditing) handleInlineSave(updated); }} disabled={!canEdit} className="saas-grid-select" style={{ width: 'fit-content', padding: '0.4rem', border: errors.assignees ? '1px solid #ef4444' : '1px solid transparent', borderRadius: '4px', background: 'transparent', cursor: canEdit ? 'pointer' : 'default', color: '#64748b', fontSize: '12px', fontWeight: 400 }}>
                          <option value="">Select Assignee...</option>
                          {finalUsers.map(u => {
                            const displayName = u.fullName || `${u.firstName || ''} ${u.lastName || ''}`.trim() || 'Unknown';
                            return <option key={u.id} value={u.id}>{displayName}</option>;
                          })}
                        </select>
                        {errors.assignees && <span style={{ fontSize: '0.72rem', color: '#ef4444', fontWeight: 600, marginTop: '2px', display: 'block' }}>{errors.assignees}</span>}
                      </span>
                    </>
                  )}

                  <span className="saas-meta-label" style={{ color: '#64748b', fontSize: '12px', fontWeight: 400, display: 'flex', alignItems: 'center', gap: '0.5rem' }}><IconType /> Type</span>
                  <span className="saas-meta-value">
                    <select value={form.taskType || 'Task'} onChange={e => { const newType = e.target.value; const updated = { ...form, taskType: newType }; if (!isEdit) { updated.taskNo = generateTaskNoForType(newType); if (newType === 'calls/meetings') { updated.assignees = currentUser?.id || ''; } } setForm(updated); if (!isEditing) handleInlineSave(updated); }} disabled={!canEdit} className="saas-grid-select" style={{ width: 'fit-content', padding: '0.4rem', border: '1px solid transparent', background: 'transparent', cursor: canEdit ? 'pointer' : 'default', color: '#64748b', fontSize: '12px', fontWeight: 400 }}>
                      <option value="Task">Task</option>
                      <option value="Bug">Bug</option>
                      <option value="calls/meetings">Calls/Meetings</option>
                      <option value="Recurring Task">Recurring Task</option>
                    </select>
                  </span>
                </div>

                {(form.taskType === 'Recurring Task' || form.recurringTemplateId) && (
                  <div className="saas-meta-row saas-meta-row-2col" style={{ gap: '1rem', alignItems: 'center', marginBottom: '0.75rem' }}>
                    <span className="saas-meta-label" style={{ color: '#64748b', fontSize: '12px', fontWeight: 400, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/></svg>
                      Recurrence
                    </span>
                    <span className="saas-meta-value" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <select 
                        value={form.recurrenceFrequency || ''} 
                        onChange={e => {
                          const val = e.target.value || null;
                          let detail = '';
                          if (val === 'Weekday') detail = 'Monday';
                          else if (val === 'Weekly') detail = 'Monday';
                          else if (val === 'Monthly') detail = '1';
                          else if (val === 'Yearly') detail = new Date().toISOString().split('T')[0];
                          const updated = { ...form, recurrenceFrequency: val, recurrenceDetail: detail };
                          setForm(updated);
                          setWeeklyDropdownOpen(false);
                          if (!isEditing) handleInlineSave(updated);
                        }} 
                        disabled={!canEdit} 
                        className="saas-grid-select" 
                        style={{ width: 'fit-content', padding: '0.4rem', border: '1px solid transparent', background: 'transparent', cursor: canEdit ? 'pointer' : 'default', color: '#64748b', fontSize: '12px', fontWeight: 400 }}
                      >
                        <option value="">None (One-time)</option>
                        <option value="Weekly">Weekly</option>
                        <option value="Monthly">Monthly</option>
                        <option value="Yearly">Yearly</option>
                      </select>

                      {['Weekly', 'Monthly', 'Yearly'].includes(form.recurrenceFrequency) && (
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', marginLeft: '1.5rem' }}>
                          <span className="saas-meta-label" style={{ color: '#64748b', fontSize: '12px', fontWeight: 400, whiteSpace: 'nowrap' }}>
                            Every
                          </span>

                          {/* Weekday: single weekday dropdown (Mon-Fri) */}
                          {form.recurrenceFrequency === 'Weekday' && (
                            <select
                              value={form.recurrenceDetail || 'Monday'}
                              onChange={e => {
                                const updated = { ...form, recurrenceDetail: e.target.value };
                                setForm(updated);
                                if (!isEditing) handleInlineSave(updated);
                              }}
                              disabled={!canEdit}
                              className="saas-grid-select"
                              style={{ width: 'fit-content', padding: '0.4rem', border: '1px solid transparent', background: 'transparent', cursor: canEdit ? 'pointer' : 'default', color: '#64748b', fontWeight: 600 }}
                            >
                              {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map(day => (
                                <option key={day} value={day}>{day}</option>
                              ))}
                            </select>
                          )}

                          {/* Weekly: multi-select checkbox dropdown (Mon-Sun) */}
                          {form.recurrenceFrequency === 'Weekly' && (() => {
                            const weeklyDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
                            const selectedDays = form.recurrenceDetail ? form.recurrenceDetail.split(',').map(s => s.trim()).filter(Boolean) : [];
                            const handleDayToggle = (day) => {
                              let newSelected;
                              if (selectedDays.includes(day)) {
                                newSelected = selectedDays.filter(d => d !== day);
                              } else {
                                newSelected = [...selectedDays, day];
                              }
                              newSelected.sort((a, b) => weeklyDays.indexOf(a) - weeklyDays.indexOf(b));
                              const val = newSelected.join(',');
                              const updated = { ...form, recurrenceDetail: val };
                              setForm(updated);
                              if (!isEditing) handleInlineSave(updated);
                            };
                            return (
                              <div style={{ position: 'relative', display: 'inline-block' }}>
                                <button
                                  type="button"
                                  onClick={() => setWeeklyDropdownOpen(!weeklyDropdownOpen)}
                                  disabled={!canEdit}
                                  style={{
                                    padding: '0.4rem 0.6rem',
                                    border: '1px solid transparent',
                                    borderRadius: '4px',
                                    background: 'transparent',
                                    cursor: canEdit ? 'pointer' : 'default',
                                    color: '#64748b',
                                    fontWeight: 400,
                                    fontSize: '12px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '0.4rem',
                                    textAlign: 'left',
                                    minWidth: '120px'
                                  }}
                                >
                                  <span>
                                    {getSelectedDaysDisplay(selectedDays)}
                                  </span>
                                  <svg viewBox="0 0 10 6" width="8" height="5" fill="#64748b" style={{ flexShrink: 0 }}><path d="M0 0l5 6 5-6z"/></svg>
                                </button>
                                {weeklyDropdownOpen && (
                                  <div style={{
                                    position: 'absolute',
                                    top: '100%',
                                    left: 0,
                                    background: '#fff',
                                    border: '1px solid #e2e8f0',
                                    borderRadius: '6px',
                                    boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)',
                                    padding: '0.5rem',
                                    zIndex: 50,
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '0.25rem',
                                    minWidth: '160px',
                                    marginTop: '2px'
                                  }}>
                                    {weeklyDays.map(day => (
                                      <label key={day} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#334155', fontSize: '12px', cursor: 'pointer', userSelect: 'none', padding: '0.2rem 0.3rem', borderRadius: '3px' }}
                                        onMouseEnter={e => e.currentTarget.style.background = '#f1f5f9'}
                                        onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                                      >
                                        <input
                                          type="checkbox"
                                          checked={selectedDays.includes(day)}
                                          onChange={() => handleDayToggle(day)}
                                          disabled={!canEdit}
                                          style={{ cursor: 'pointer', accentColor: '#2563eb' }}
                                        />
                                        <span>{day}</span>
                                      </label>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })()}

                          {/* Monthly: dropdown with dates 1-30 + Last Day of Month */}
                          {form.recurrenceFrequency === 'Monthly' && (
                            <select
                              value={form.recurrenceDetail || '1'}
                              onChange={e => {
                                const updated = { ...form, recurrenceDetail: e.target.value };
                                setForm(updated);
                                if (!isEditing) handleInlineSave(updated);
                              }}
                              disabled={!canEdit}
                              className="saas-grid-select"
                              style={{ width: 'fit-content', padding: '0.4rem', border: '1px solid transparent', background: 'transparent', cursor: canEdit ? 'pointer' : 'default', color: '#64748b', fontSize: '12px', fontWeight: 400 }}
                            >
                              {Array.from({ length: 30 }, (_, i) => i + 1).map(d => (
                                <option key={d} value={String(d)}>{d}</option>
                              ))}
                              <option value="Last Day of Month">Last Day of Month</option>
                            </select>
                          )}

                          {/* Yearly: date picker for month and day */}
                          {form.recurrenceFrequency === 'Yearly' && (() => {
                            const monthsShort = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
                            
                            const getDisplayValue = (detail) => {
                              if (!detail) return 'Select Date...';
                              const parts = detail.split('-');
                              if (parts.length === 2) {
                                const mStr = parts[0].toLowerCase();
                                const mIdx = monthsShort.indexOf(mStr);
                                if (mIdx !== -1) {
                                  return `${parts[0].charAt(0).toUpperCase() + parts[0].slice(1)}-${parts[1]}`;
                                }
                              } else if (parts.length === 3) {
                                const mIdx = parseInt(parts[1], 10) - 1;
                                const dVal = parseInt(parts[2], 10);
                                if (mIdx >= 0 && mIdx < 12) {
                                  const mName = monthsShort[mIdx];
                                  return `${mName.charAt(0).toUpperCase() + mName.slice(1)}-${dVal}`;
                                }
                              }
                              return detail;
                            };

                            const convertToMonDd = (dateStr) => {
                              if (!dateStr) return '';
                              const parts = dateStr.split('-');
                              if (parts.length === 3) {
                                const mIdx = parseInt(parts[1], 10) - 1;
                                const dVal = parseInt(parts[2], 10);
                                if (mIdx >= 0 && mIdx < 12) {
                                  return `${monthsShort[mIdx]}-${dVal}`;
                                }
                              }
                              return dateStr;
                            };

                            const getDatePickerValue = (detail) => {
                              if (!detail) return '';
                              const parts = detail.split('-');
                              if (parts.length === 3) return detail;
                              if (parts.length === 2) {
                                const mStr = parts[0].toLowerCase();
                                const mIdx = monthsShort.indexOf(mStr);
                                if (mIdx !== -1) {
                                  const mm = String(mIdx + 1).padStart(2, '0');
                                  const dd = String(parseInt(parts[1], 10)).padStart(2, '0');
                                  const yyyy = new Date().getFullYear();
                                  return `${yyyy}-${mm}-${dd}`;
                                }
                              }
                              return '';
                            };

                            const displayVal = getDisplayValue(form.recurrenceDetail);
                            const pickerVal = getDatePickerValue(form.recurrenceDetail);

                            return (
                              <div style={{ position: 'relative', display: 'inline-block' }}>
                                <button
                                  type="button"
                                  disabled={!canEdit}
                                  style={{
                                    padding: '0.4rem 0.6rem',
                                    border: '1px solid transparent',
                                    borderRadius: '4px',
                                    background: 'transparent',
                                    cursor: canEdit ? 'pointer' : 'default',
                                    color: '#64748b',
                                    fontWeight: 400,
                                    fontSize: '12px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '0.4rem',
                                    textAlign: 'left'
                                  }}
                                >
                                  <span>{displayVal}</span>
                                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ color: '#64748b', flexShrink: 0 }}>
                                    <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                                    <line x1="16" y1="2" x2="16" y2="6"></line>
                                    <line x1="8" y1="2" x2="8" y2="6"></line>
                                    <line x1="3" y1="10" x2="21" y2="10"></line>
                                  </svg>
                                </button>
                                {canEdit && (
                                  <input
                                    type="date"
                                    value={pickerVal}
                                    onClick={e => {
                                      try {
                                        e.target.showPicker();
                                      } catch (err) {}
                                    }}
                                    onChange={e => {
                                      const formatted = convertToMonDd(e.target.value);
                                      const updated = { ...form, recurrenceDetail: formatted };
                                      setForm(updated);
                                      if (!isEditing) handleInlineSave(updated);
                                    }}
                                    style={{
                                      position: 'absolute',
                                      top: 0,
                                      left: 0,
                                      width: '100%',
                                      height: '100%',
                                      opacity: 0,
                                      cursor: 'pointer',
                                      zIndex: 10
                                    }}
                                  />
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      )}
                    </span>
                  </div>
                )}

                {/* Row 2: Dates (Due Date -> Delivery Date) */}
                {form.taskType !== 'calls/meetings' && (
                  <div className="saas-meta-row saas-meta-row-2col" style={{ gap: '1rem', alignItems: 'center', marginBottom: '0.75rem' }}>
                    <span className="saas-meta-label" style={{ color: '#64748b', fontSize: '12px', fontWeight: 400, display: 'flex', alignItems: 'center', gap: '0.5rem' }}><IconCalendar /> Dates</span>
                    <span className="saas-meta-value">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 400 }}>Due:</span>
                        <div className="saas-date-input-wrapper">
                          <input 
                            type="date" 
                            className="saas-detail-date-input"
                            value={form.dueDate ? new Date(form.dueDate).toISOString().split('T')[0] : ''} 
                            onChange={e => set('dueDate', e.target.value)} 
                            disabled={!canEdit}
                            style={{ border: '1px solid #e2e8f0', borderRadius: '4px', background: '#f8fafc', padding: '0.15rem 0.3rem', fontSize: '12px', color: '#64748b', width: '120px', cursor: canEdit ? 'pointer' : 'default', fontWeight: 400 }} 
                            title="Due Date"
                          />
                          <span className={`saas-date-display-overlay${!form.dueDate ? ' saas-date-empty' : ''}`}>
                            {form.dueDate ? new Date(form.dueDate).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }) : 'dd/mm/yyyy'}
                          </span>
                        </div>
                        
                        {form.taskType !== 'calls/meetings' && (
                          <>
                            <span className="saas-date-arrow" style={{ color: '#94a3b8', fontSize: '12px' }}>→</span>

                            <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 400 }}>Delivery:</span>
                            <div className="saas-date-input-wrapper">
                              <input 
                                type="date" 
                                className="saas-detail-date-input"
                                value={form.deliveredDate ? new Date(form.deliveredDate).toISOString().split('T')[0] : ''} 
                                onChange={e => { set('deliveredDate', e.target.value); if (errors.deliveredDate) setErrors(prev => { const { deliveredDate: _, ...rest } = prev; return rest; }); }} 
                                disabled={!canEdit}
                                style={{ border: errors.deliveredDate ? '1px solid #ef4444' : '1px solid #e2e8f0', borderRadius: '4px', background: '#f8fafc', padding: '0.15rem 0.3rem', fontSize: '12px', color: '#64748b', width: '120px', cursor: canEdit ? 'pointer' : 'default', fontWeight: 400 }} 
                                title="Delivery Date"
                              />
                              <span className={`saas-date-display-overlay${!form.deliveredDate ? ' saas-date-empty' : ''}`}>
                                {form.deliveredDate ? new Date(form.deliveredDate).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }) : 'dd/mm/yyyy'}
                              </span>
                            </div>
                          </>
                        )}
                      </div>
                    </span>
                  </div>
                )}


                {/* Row 3: Priority */}
                {form.taskType !== 'calls/meetings' && (
                  <div className="saas-meta-row saas-meta-row-2col" style={{ gap: '1rem', alignItems: 'center', marginBottom: '0.75rem' }}>
                    <span className="saas-meta-label" style={{ color: '#64748b', fontSize: '12px', fontWeight: 400, display: 'flex', alignItems: 'center', gap: '0.5rem' }}><IconPriority /> Priority</span>
                    <span className="saas-meta-value">
                      <select value={form.priority} onChange={e => set('priority', e.target.value)} disabled={!canEdit} className="saas-grid-select" style={{ width: 'fit-content', padding: '0.4rem', border: '1px solid transparent', background: 'transparent', cursor: canEdit ? 'pointer' : 'default', color: '#64748b', fontSize: '12px', fontWeight: 400 }}>
                        <option value="">Empty</option>
                        {PRIORITIES.map(p => <option key={p} value={p}>{p}</option>)}
                      </select>
                    </span>
                  </div>
                )}

                {/* Row 3b: Created Date (Mobile Only) */}
                {createdDateToDisplay && (
                  <div className="saas-meta-row saas-meta-row-2col saas-meta-created-row" style={{ gap: '1rem', alignItems: 'center', marginBottom: '0.75rem' }}>
                    <span className="saas-meta-label" style={{ color: '#64748b', fontSize: '12px', fontWeight: 400, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <IconCalendar /> Created
                    </span>
                    <span className="saas-meta-value">
                      <span style={{ padding: '0.4rem 0', display: 'inline-block', fontSize: '12px', fontWeight: 400 }}>
                        {createdDateToDisplay.replace('Created ', '')}
                      </span>
                    </span>
                  </div>
                )}

                <div className="saas-meta-divider" style={{ borderBottom: '1px solid #f1f5f9', margin: '1.5rem 0' }}></div>

                <div style={{ padding: '0.5rem 0' }}>
                  <div style={{ color: '#64748b', fontSize: '12px', fontWeight: 400, marginBottom: '0.5rem' }}>Description</div>
                  {isEditing && canEdit ? (
                    <textarea value={form.description} onChange={e => set('description', e.target.value)} onPaste={handleDescriptionPaste} className="saas-grid-textarea" style={{ minHeight: '120px', width: '100%', maxWidth: '100%', border: 'none', background: '#f8fafc', outline: 'none', fontSize: '0.95rem', padding: '1rem', borderRadius: '8px', boxSizing: 'border-box' }} placeholder="Add description, or write with AI..." />
                  ) : (
                    <div style={{ color: form.description ? '#334155' : '#94a3b8', whiteSpace: 'normal', fontSize: '0.95rem', minHeight: '60px', cursor: canEdit ? 'text' : 'default', padding: '0.5rem', wordBreak: 'break-word', overflowWrap: 'break-word', maxWidth: '100%' }} onClick={() => canEdit && setIsEditing(true)}>
                      {renderDescriptionWithPreviews(form.description)}
                    </div>
                  )}
                </div>

                {/* Image Previews right below Description */}
                {form.attachments && splitAttachments(form.attachments).filter(Boolean).some(item => {
                  const meta = getAttachmentMetadata(item);
                  return meta && meta.isImage;
                }) && (
                  <div style={{ marginTop: '1rem', borderTop: '1px dashed #e2e8f0', paddingTop: '1rem' }}>
                    <span style={{ fontSize: '12px', fontWeight: 400, color: '#64748b', display: 'block', marginBottom: '0.5rem' }}>
                      Image Previews ({splitAttachments(form.attachments).filter(Boolean).filter(item => getAttachmentMetadata(item)?.isImage).length})
                    </span>
                    <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                      {splitAttachments(form.attachments).filter(Boolean).map((item, idx) => {
                        const meta = getAttachmentMetadata(item, idx);
                        if (!meta || !meta.isImage) return null;
                        return (
                          <div key={meta.url} style={{ position: 'relative', border: '1px solid #e2e8f0', borderRadius: '8px', overflow: 'hidden', background: '#f8fafc', padding: '4px' }} onClick={(e) => e.stopPropagation()}>
                            {canDeleteAttachment(meta) && (
                              <button
                                type="button"
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  confirm('Are you sure you want to remove this attachment?', async () => {
                                    const current = form.attachments ? splitAttachments(form.attachments) : [];
                                    const filtered = current.filter(u => u !== item).join(',');
                                    
                                    set('attachments', filtered);
                                    if (isEdit) {
                                      try {
                                        const updatedTask = { ...form, attachments: filtered };
                                        const { comments, taskList, ...payload } = updatedTask;
                                        await onSave(payload, true);
                                      } catch (error) {
                                        console.error('Failed to remove attachment:', error);
                                        alert('Failed to remove attachment: ' + error.message, 'error', 'Error');
                                      }
                                    }
                                  });
                                }}
                                style={{
                                  position: 'absolute',
                                  top: '6px',
                                  right: '6px',
                                  width: '20px',
                                  height: '20px',
                                  borderRadius: '50%',
                                  background: 'rgba(239, 68, 68, 0.9)',
                                  border: 'none',
                                  color: '#ffffff',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  cursor: 'pointer',
                                  boxShadow: '0 1px 3px rgba(0,0,0,0.15)',
                                  zIndex: 10,
                                  fontSize: '10px',
                                  fontWeight: 'bold',
                                  lineHeight: 1,
                                  padding: 0,
                                  transition: 'transform 0.1s ease, background-color 0.1s ease'
                                }}
                                title="Delete Image"
                                onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#dc2626'; e.currentTarget.style.transform = 'scale(1.1)'; }}
                                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'rgba(239, 68, 68, 0.9)'; e.currentTarget.style.transform = 'scale(1)'; }}
                              >
                                ✕
                              </button>
                            )}
                            <img 
                              src={meta.url} 
                              alt={meta.fileName} 
                              style={{ width: '120px', height: '90px', objectFit: 'cover', borderRadius: '6px', cursor: 'pointer', display: 'block' }}
                              onClick={() => { setPreviewImageUrl(meta.url); setPreviewImageName(meta.fileName); }}
                              title={meta.fileName}
                            />
                            <div style={{ fontSize: '0.7rem', color: '#475569', maxWidth: '120px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', padding: '4px 2px 2px', textAlign: 'center' }}>
                              {meta.fileName}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

              </div>
          </>
        )}

            {activeTab === 'billing' && currentUser?.role?.toLowerCase() === 'admin' && (
              <div className="saas-billing-pane animate-fade-in" style={{ padding: '0.25rem 0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '0 0 2rem 0' }}>
                  <h2 style={{ fontSize: '1.25rem', fontWeight: '700', margin: 0, color: '#0f172a' }}>
                    Billing Information
                  </h2>
                </div>
                
                <div className="billing-fields-container" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                  
                  {/* Estimated Hours */}
                  <div className="billing-field-row" style={{ display: 'grid', gridTemplateColumns: '200px 1fr', alignItems: 'center' }}>
                    <label className="billing-label" style={{ fontWeight: 400, color: '#475569', fontSize: '12px' }}>
                      Estimated Hours
                    </label>
                    <div>
                      <input
                        type="text"
                        value={form.estimatedHoursStr !== undefined ? form.estimatedHoursStr : (form.estimatedHours !== undefined && form.estimatedHours !== null ? String(form.estimatedHours) : '0')}
                        onChange={e => {
                          const val = e.target.value;
                          if (val === '' || /^\d*\.?\d*$/.test(val)) {
                            setForm(f => ({
                              ...f,
                              estimatedHoursStr: val,
                              estimatedHours: val === '' || val === '.' ? 0 : parseFloat(val) || 0
                            }));
                          }
                        }}
                        disabled={!canEdit}
                        className="saas-grid-input"
                        placeholder="e.g. 20"
                      />
                    </div>
                  </div>

                  {/* Billable Row with Radio Buttons */}
                  <div className="billing-field-row" style={{ display: 'grid', gridTemplateColumns: '200px 1fr', alignItems: 'center' }}>
                    <label className="billing-label" style={{ fontWeight: 400, color: '#475569', fontSize: '12px' }}>
                      Billable
                    </label>
                    <div style={{ display: 'flex', gap: '2rem', alignItems: 'center' }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: canEdit ? 'pointer' : 'default', fontSize: '12px', fontWeight: 400, color: '#0f172a' }}>
                        <input 
                          type="radio" 
                          name="isBillable"
                          checked={form.isBillable === true}
                          onChange={() => canEdit && set('isBillable', true)}
                          disabled={!canEdit}
                          style={{ width: '16px', height: '16px', cursor: canEdit ? 'pointer' : 'default', accentColor: '#2563eb' }}
                        />
                        Yes
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: canEdit ? 'pointer' : 'default', fontSize: '12px', fontWeight: 400, color: '#0f172a' }}>
                        <input 
                          type="radio" 
                          name="isBillable"
                          checked={form.isBillable === false}
                          onChange={() => {
                            if (canEdit) {
                              setForm(f => ({
                                ...f,
                                isBillable: false,
                                approvedHours: 0,
                                actualHours: 0,
                                approvedHoursStr: '0',
                                actualHoursStr: '0'
                              }));
                              setErrors(errs => {
                                const { billing, ...rest } = errs;
                                return rest;
                              });
                            }
                          }}
                          disabled={!canEdit}
                          style={{ width: '16px', height: '16px', cursor: canEdit ? 'pointer' : 'default', accentColor: '#2563eb' }}
                        />
                        No
                      </label>
                    </div>
                  </div>

                  {form.isBillable && (
                    <>
                      {/* Billable Hours */}
                      <div className="billing-field-row" style={{ display: 'grid', gridTemplateColumns: '200px 1fr', alignItems: 'center' }}>
                        <label className="billing-label" style={{ fontWeight: 400, color: '#475569', fontSize: '12px' }}>
                          Billable Hours
                        </label>
                        <div>
                          <input 
                            type="text" 
                            value={form.approvedHoursStr !== undefined ? form.approvedHoursStr : (form.approvedHours !== undefined && form.approvedHours !== null ? String(form.approvedHours) : '0')}
                            onChange={e => {
                              const val = e.target.value;
                              if (val === '' || /^\d*\.?\d*$/.test(val)) {
                                setForm(f => ({
                                  ...f,
                                  approvedHoursStr: val,
                                  approvedHours: val === '' || val === '.' ? 0 : parseFloat(val) || 0
                                }));
                              }
                            }}
                            disabled={!canEdit}
                            className="saas-grid-input"
                            placeholder="e.g. 40"
                          />
                        </div>
                      </div>

                      {/* Billed Hours */}
                      <div className="billing-field-row" style={{ display: 'grid', gridTemplateColumns: '200px 1fr', alignItems: 'center' }}>
                        <label className="billing-label" style={{ fontWeight: 400, color: '#475569', fontSize: '12px' }}>
                          Already Billed
                        </label>
                        <div>
                          <span style={{ fontSize: '12px', color: '#0f172a', fontWeight: 400 }}>
                            {String(form.actualHours || 0)}
                          </span>
                        </div>
                      </div>


                      {/* Remaining Billable Hours */}
                      <div className="billing-field-row" style={{ display: 'grid', gridTemplateColumns: '200px 1fr', alignItems: 'center' }}>
                        <label className="billing-label" style={{ fontWeight: 400, color: '#475569', fontSize: '12px' }}>
                          Remaining Billable Hours
                        </label>
                        <div>
                          <span style={{ 
                            fontSize: '12px', 
                            fontWeight: 400, 
                            color: '#0f172a'
                          }}>
                            {String(Math.max(0, (form.approvedHours || 0) - (form.actualHours || 0)))}
                            {((form.approvedHours || 0) - (form.actualHours || 0)) < 0 && ' (Over Budget)'}
                          </span>
                        </div>
                      </div>
                    </>
                  )}

                  {errors.billing && (
                    <div style={{ color: '#ef4444', fontSize: '0.8rem', fontWeight: '600', marginTop: '0.5rem' }}>
                      {errors.billing}
                    </div>
                  )}
                </div>
              </div>
            )}


            {activeTab === 'worklog' && (
              <div className="saas-details-grid animate-fade-in" style={{ display: 'block' }}>
                {!isEdit ? (
                  <div style={{ textAlign: 'center', padding: '3rem 1rem', color: '#64748b', background: '#f8fafc', borderRadius: '8px', border: '1px dashed #cbd5e1' }}>
                    <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="2" style={{ marginBottom: '1rem', opacity: 0.5 }}><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
                    <p style={{ margin: 0, fontSize: '0.95rem' }}>Please create and save the task first before adding work logs.</p>
                  </div>
                ) : (
                  <>
                    <div className="worklog-section-row" style={{ marginBottom: '1.5rem', display: 'flex', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap' }}>
                    <div className="worklog-add-card" style={{ background: '#f8fafc', padding: '1rem', borderRadius: '8px', border: '1px solid #e2e8f0', maxWidth: '420px', flex: '1', boxSizing: 'border-box' }}>
                      <h4 style={{ margin: '0 0 1rem 0', color: '#0f172a', fontSize: '0.95rem', fontWeight: '700' }}>Add Work Log</h4>
                      <div style={{ marginBottom: '0.75rem' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                          <label className="saas-field-label" style={{ fontWeight: 600, color: '#475569', fontSize: '0.78rem' }}>Timespent</label>
                          <input type="number" step="0.25" className="saas-input" placeholder="e.g. 2.5" value={workLogForm.hoursWorked} onChange={e => setWorkLogForm({...workLogForm, hoursWorked: e.target.value})} style={{ width: '100%', boxSizing: 'border-box', height: '36px', padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1' }} disabled={!isWorkLogFormAllowed} />
                        </div>
                      </div>
                      <div className="worklog-btn-row" style={{ display: 'flex', gap: '0.5rem' }}>
                        <button className="saas-btn-primary" onClick={() => handleAddWorkLog(false)} disabled={workLogSaving || !isWorkLogFormAllowed} style={{ padding: '0.5rem 1rem', background: '#2563eb', color: '#fff', border: 'none', borderRadius: '6px', fontWeight: '600', cursor: isWorkLogFormAllowed ? 'pointer' : 'default', opacity: isWorkLogFormAllowed ? 1 : 0.6 }}>
                          {workLogSaving ? 'Saving...' : (workLogForm.id ? 'Update Work Log' : 'Add Work Log')}
                        </button>
                        {workLogForm.id && (
                          <button
                            className="saas-btn-secondary"
                            onClick={() => {
                              const taskDate = task?.createdAt ? new Date(task.createdAt).toISOString().split('T')[0] : new Date().toISOString().split('T')[0];
                              setWorkLogForm({ logDate: taskDate, hoursWorked: '', description: '', isBilled: false, id: null });
                            }}
                            disabled={workLogSaving || !isWorkLogFormAllowed}
                            style={{ padding: '0.5rem 1rem', background: '#f1f5f9', color: '#475569', border: '1px solid #cbd5e1', borderRadius: '6px', cursor: isWorkLogFormAllowed ? 'pointer' : 'default' }}
                          >
                            Cancel Edit
                          </button>
                        )}
                      </div>
                    </div>
                      <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '0.75rem 1rem', background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '8px', width: 'fit-content', minWidth: '140px', maxWidth: '180px' }}>
                        <span style={{ fontSize: '0.75rem', color: '#0369a1', fontWeight: '600', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Total hrs spent</span>
                        <span style={{ fontSize: '1.5rem', fontWeight: '800', color: '#0f172a', marginTop: '0.25rem' }}>
                          {formatWorklogHours(workLogs.filter(log => !log.isBilled && Number(log.hoursWorked) > 0).reduce((sum, log) => sum + Number(log.hoursWorked), 0))}
                        </span>
                      </div>
                    </div>

                    <div>
                      <h4 style={{ margin: '0 0 1rem 0', color: '#0f172a', fontSize: '0.95rem', fontWeight: '700' }}>Recent Work Logs</h4>
                      {workLogs.filter(log => !log.isBilled && Number(log.hoursWorked) > 0).length === 0 ? (
                        <p style={{ color: '#64748b', fontSize: '0.85rem' }}>No work logs found for this task.</p>
                      ) : (
                        <div className="table-responsive worklog-table-responsive" style={{ overflowX: 'auto', width: '100%', WebkitOverflowScrolling: 'touch' }}>
                          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem', minWidth: '550px' }}>
                            <thead>
                              <tr style={{ background: '#f8fafc', color: '#64748b', textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>
                                <th style={{ padding: '0.85rem 1rem', fontSize: '12px', fontWeight: 600 }}>Date</th>
                                <th style={{ padding: '0.85rem 1rem', fontSize: '12px', fontWeight: 600 }}>User</th>
                                <th style={{ padding: '0.85rem 1rem', fontSize: '12px', fontWeight: 600 }}>Timespent</th>
                                <th style={{ padding: '0.85rem 1rem', fontSize: '12px', fontWeight: 600, textAlign: 'right' }}>Actions</th>
                              </tr>
                            </thead>
                            <tbody>
                              {workLogs.filter(log => !log.isBilled && Number(log.hoursWorked) > 0).map(log => (
                                <tr key={log.id} style={{ borderBottom: '1px solid #f1f5f9', transition: 'background 0.1s' }} className="attachment-table-row">
                                  <td style={{ padding: '0.85rem 1rem', fontSize: '12px', color: '#475569', fontWeight: 400 }}>
                                    <span className="worklog-cell-value">{formatDate(log.logDate, log.createdAt)}</span>
                                  </td>
                                  <td style={{ padding: '0.85rem 1rem', fontSize: '12px', color: '#475569', fontWeight: 400 }}>
                                    <span className="worklog-cell-value">{log.user?.fullName || log.user?.firstName || 'Unknown'}</span>
                                  </td>
                                  <td style={{ padding: '0.85rem 1rem', fontWeight: 400, color: '#0f172a', fontSize: '12px' }}>
                                    <span className="worklog-cell-value" style={{ fontWeight: 600 }}>{formatWorklogHours(log.hoursWorked)}</span>
                                  </td>
                                  <td style={{ padding: '0.85rem 1rem', textAlign: 'right' }}>
                                    <div style={{ display: 'inline-flex', gap: '0.5rem', justifyContent: 'flex-end', alignItems: 'center' }}>
                                      {canEditWorkLog(log) && (
                                        <button title="Edit" style={{ width: '32px', height: '32px', borderRadius: '6px', border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#2563eb', background: 'white', cursor: 'pointer' }} onClick={() => {
                                          const logDateVal = log.logDate || log.createdAt;
                                          let formattedLogDate = new Date().toISOString().split('T')[0];
                                          if (typeof logDateVal === 'string' && /^\d{4}-\d{2}-\d{2}/.test(logDateVal)) {
                                            formattedLogDate = logDateVal.substring(0, 10);
                                          } else {
                                            const d = new Date(logDateVal);
                                            if (!isNaN(d.getTime())) {
                                              formattedLogDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                                            }
                                          }
                                          setWorkLogForm({
                                            id: log.id,
                                            logDate: formattedLogDate,
                                            hoursWorked: String(log.hoursWorked),
                                            description: log.description || '',
                                            isBilled: false
                                          });
                                        }}>
                                          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
                                        </button>
                                      )}
                                      {canDeleteWorkLog(log) && (
                                        <button title="Delete" style={{ width: '32px', height: '32px', borderRadius: '6px', border: '1px solid #fee2e2', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#ef4444', background: '#fef2f2', cursor: 'pointer' }} onClick={() => handleDeleteWorkLog(log.id)}>
                                          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                                        </button>
                                      )}
                                      {!canEditWorkLog(log) && !canDeleteWorkLog(log) && (
                                        <span style={{ color: '#94a3b8', fontSize: '12px' }}>-</span>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {activeTab === 'worklogs' && currentUser?.role?.toLowerCase() === 'admin' && (
              <div className="saas-details-grid animate-fade-in" style={{ display: 'block' }}>
                {!isEdit ? (
                  <div style={{ textAlign: 'center', padding: '3rem 1rem', color: '#64748b', background: '#f8fafc', borderRadius: '8px', border: '1px dashed #cbd5e1' }}>
                    <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="2" style={{ marginBottom: '1rem', opacity: 0.5 }}><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
                    <p style={{ margin: 0, fontSize: '0.95rem' }}>Please create and save the task first before adding work logs.</p>
                  </div>
                ) : (
                  <>
                    <div style={{ marginBottom: '1.5rem', background: '#f8fafc', padding: '1rem', borderRadius: '8px', border: '1px solid #e2e8f0', maxWidth: '420px', boxSizing: 'border-box' }}>
                      <h4 style={{ margin: '0 0 1rem 0', color: '#0f172a', fontSize: '0.95rem' }}>Add New Work Log</h4>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '0.75rem' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                      <label className="saas-field-label" style={{ fontWeight: 600, color: '#475569', fontSize: '0.78rem' }}>Date</label>
                      <input 
                        type="date" 
                        className="saas-input" 
                        value={workLogForm.logDate} 
                        onChange={e => setWorkLogForm({...workLogForm, logDate: e.target.value})} 
                        style={{ width: '100%', boxSizing: 'border-box', height: '36px', padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1' }} 
                        disabled={!canEdit}
                      />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                      <label className="saas-field-label" style={{ fontWeight: 600, color: '#475569', fontSize: '0.78rem' }}>Hours</label>
                      <input type="number" step="0.25" className="saas-input" placeholder="e.g. 2.5" value={workLogForm.hoursWorked} onChange={e => setWorkLogForm({...workLogForm, hoursWorked: e.target.value})} style={{ width: '100%', boxSizing: 'border-box', height: '36px', padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1' }} disabled={!canEdit} />
                    </div>
                  </div>
                  <div style={{ marginBottom: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                    <label className="saas-field-label" style={{ fontWeight: 600, color: '#475569', fontSize: '0.78rem' }}>Description</label>
                    <input type="text" className="saas-input" placeholder="What did you work on?" value={workLogForm.description} onChange={e => setWorkLogForm({...workLogForm, description: e.target.value})} style={{ width: '100%', boxSizing: 'border-box' }} disabled={!canEdit} />
                  </div>
                  <section style={{ display: 'flex', gap: '0.5rem' }}>
                    <button className="saas-btn-primary" onClick={() => handleAddWorkLog(true)} disabled={workLogSaving || !canEdit} style={{ width: 'auto', minWidth: '150px', padding: '0.5rem 1rem', background: '#2563eb', color: '#fff', border: 'none', borderRadius: '6px', fontWeight: '600', cursor: canEdit ? 'pointer' : 'default', opacity: canEdit ? 1 : 0.6 }}>
                      {workLogSaving ? 'Saving...' : (workLogForm.id ? 'Update Billing Log' : 'Add Billing Log')}
                    </button>
                    {workLogForm.id && (
                      <button
                        className="saas-btn-secondary"
                        onClick={() => {
                          const taskDate = task?.createdAt ? new Date(task.createdAt).toISOString().split('T')[0] : new Date().toISOString().split('T')[0];
                          setWorkLogForm({ logDate: taskDate, hoursWorked: '', description: '', isBilled: false, id: null });
                        }}
                        disabled={workLogSaving || !canEdit}
                        style={{ padding: '0.5rem 1rem', background: '#f1f5f9', color: '#475569', border: '1px solid #cbd5e1', borderRadius: '6px', cursor: canEdit ? 'pointer' : 'default' }}
                      >
                        Cancel Edit
                      </button>
                    )}
                  </section>
                </div>

                <div>
                  <h4 style={{ margin: '0 0 1rem 0', color: '#0f172a', fontSize: '0.95rem' }}>Recent Billing Logs</h4>
                  {workLogs.filter(log => log.isBilled).length === 0 ? (
                    <p style={{ color: '#64748b', fontSize: '0.85rem' }}>No billing logs found for this task.</p>
                  ) : (
                    <div className="table-responsive billed-table-responsive" style={{ overflowX: 'auto', width: '100%', WebkitOverflowScrolling: 'touch' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem', minWidth: '600px' }}>
                      <thead>
                        <tr style={{ background: '#f8fafc', color: '#64748b', textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>
                          <th style={{ padding: '0.85rem 1rem', fontSize: '12px', fontWeight: 600 }}>Date</th>
                          <th style={{ padding: '0.85rem 1rem', fontSize: '12px', fontWeight: 600 }}>User</th>
                          <th style={{ padding: '0.85rem 1rem', fontSize: '12px', fontWeight: 600 }}>Billed Hours</th>
                          <th style={{ padding: '0.85rem 1rem', fontSize: '12px', fontWeight: 600 }}>Description</th>
                          <th style={{ padding: '0.85rem 1rem', fontSize: '12px', fontWeight: 600, textAlign: 'right' }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {workLogs.filter(log => log.isBilled).map(log => (
                          <tr key={log.id} style={{ borderBottom: '1px solid #f1f5f9', transition: 'background 0.1s' }} className="attachment-table-row">
                            <td style={{ padding: '0.85rem 1rem', fontSize: '12px', color: '#475569', fontWeight: 400 }}>
                              <span className="worklog-cell-value">{formatDate(log.logDate, log.createdAt)}</span>
                            </td>
                            <td style={{ padding: '0.85rem 1rem', fontSize: '12px', color: '#475569', fontWeight: 400 }}>
                              <span className="worklog-cell-value">{log.user?.fullName || log.user?.firstName || 'Unknown'}</span>
                            </td>
                            <td style={{ padding: '0.85rem 1rem', fontWeight: 400, color: '#0f172a', fontSize: '12px' }}>
                              <span className="worklog-cell-value" style={{ fontWeight: 600 }}>{formatWorklogHours(log.hoursWorked)}</span>
                            </td>
                            <td style={{ padding: '0.85rem 1rem', fontSize: '12px', color: '#475569', fontWeight: 400 }}>
                              <span className="worklog-cell-value">{log.description || '-'}</span>
                            </td>
                            <td style={{ padding: '0.85rem 1rem', textAlign: 'right' }}>
                              <div style={{ display: 'inline-flex', gap: '0.5rem', justifyContent: 'flex-end', alignItems: 'center' }}>
                                {canEdit && (
                                  <button title="Edit" style={{ width: '32px', height: '32px', borderRadius: '6px', border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#2563eb', background: 'white', cursor: 'pointer' }} onClick={() => {
                                    const logDateVal = log.logDate || log.createdAt;
                                    let formattedLogDate = new Date().toISOString().split('T')[0];
                                    if (typeof logDateVal === 'string' && /^\d{4}-\d{2}-\d{2}/.test(logDateVal)) {
                                      formattedLogDate = logDateVal.substring(0, 10);
                                    } else {
                                      const d = new Date(logDateVal);
                                      if (!isNaN(d.getTime())) {
                                        formattedLogDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                                      }
                                    }
                                    setWorkLogForm({
                                      id: log.id,
                                      logDate: formattedLogDate,
                                      hoursWorked: String(log.hoursWorked),
                                      description: log.description || '',
                                      isBilled: true
                                    });
                                  }}>
                                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
                                  </button>
                                )}
                                {canDelete && (
                                  <button title="Delete" style={{ width: '32px', height: '32px', borderRadius: '6px', border: '1px solid #fee2e2', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#ef4444', background: '#fef2f2', cursor: 'pointer' }} onClick={() => handleDeleteWorkLog(log.id)}>
                                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                                  </button>
                                )}
                                {!canEdit && !canDelete && (
                                  <span style={{ color: '#94a3b8', fontSize: '12px' }}>-</span>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
</div>
                  )}
                </div>
                </>
                )}
              </div>
            )}


            {activeTab === 'attachments' && form.taskType !== 'calls/meetings' && (
              <div className="saas-attachments-pane animate-fade-in" style={{ padding: '0.25rem 0' }}>
                
                {/* Header row with Title and Add Button */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', maxWidth: '100%', margin: '0 auto 1.5rem' }}>
                  <h2 style={{ fontSize: '1.15rem', fontWeight: '700', color: '#0f172a', margin: 0 }}>
                    Attachments ({form.attachments ? splitAttachments(form.attachments).filter(Boolean).length : 0})
                  </h2>
                  <button 
                    type="button" 
                    onClick={() => fileInputRef.current && fileInputRef.current.click()}
                    disabled={uploading}
                    style={{
                      background: 'white',
                      border: '1px solid #e2e8f0',
                      borderRadius: '8px',
                      padding: '0.5rem 1rem',
                      fontSize: '0.85rem',
                      fontWeight: '600',
                      color: '#0f172a',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
                      transition: 'all 0.15s ease'
                    }}
                    className="saas-add-attachment-btn"
                  >
                    <span>+</span> {uploading ? 'Uploading...' : 'Add Attachment'}
                  </button>
                </div>

                {/* Table Block */}
                <div style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: '12px', overflow: 'hidden', maxWidth: '100%', margin: '0 auto' }}>
                  <div className="table-responsive attachment-table-responsive">
<table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', tableLayout: 'fixed' }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                        <th style={{ width: '28%', padding: '0.85rem 1rem', fontSize: '0.7rem', fontWeight: '700', color: '#64748b' }}>File Name</th>
                        <th style={{ width: '18%', padding: '0.85rem 1rem', fontSize: '0.7rem', fontWeight: '700', color: '#64748b' }}>Uploaded By</th>
                        <th style={{ width: '28%', padding: '0.85rem 1rem', fontSize: '0.7rem', fontWeight: '700', color: '#64748b' }}>Uploaded On</th>
                        <th style={{ width: '11%', padding: '0.85rem 1rem', fontSize: '0.7rem', fontWeight: '700', color: '#64748b' }}>File Size</th>
                        <th style={{ width: '15%', padding: '0.85rem 0.5rem', fontSize: '0.7rem', fontWeight: '700', color: '#64748b', textAlign: 'right' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {!form.attachments || splitAttachments(form.attachments).filter(Boolean).length === 0 ? (
                        <tr>
                          <td colSpan="5" style={{ padding: '3rem 1rem', textAlign: 'center', color: '#94a3b8', fontSize: '0.88rem' }}>
                            No files attached to this task yet.
                          </td>
                        </tr>
                      ) : (
                        splitAttachments(form.attachments).filter(Boolean).map((item, index) => {
                          const meta = getAttachmentMetadata(item, index);
                          if (!meta) return null;
                          const url = meta.url;
                          return (
                            <tr key={url} style={{ borderBottom: '1px solid #f1f5f9', transition: 'background 0.1s' }} className="attachment-table-row">
                              
                              {/* File Name with beautiful Icon */}
                              <td style={{ padding: '0.85rem 1rem', overflow: 'hidden' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', width: '100%' }}>
                                  {(() => {
                                    let typeLabel = 'FILE';
                                    let bg = '#f8fafc';
                                    let fg = '#64748b';
                                    let border = '#e2e8f0';
                                    
                                    if (meta.isPdf) {
                                      typeLabel = 'PDF';
                                      bg = '#fef2f2';
                                      fg = '#ef4444';
                                      border = '#fee2e2';
                                    } else if (meta.isImage) {
                                      typeLabel = 'IMG';
                                      bg = '#eff6ff';
                                      fg = '#3b82f6';
                                      border = '#dbeafe';
                                    } else {
                                      const ext = meta.fileName.split('.').pop()?.toUpperCase() || 'FILE';
                                      typeLabel = ext.length <= 4 ? ext : 'FILE';
                                    }
                                    
                                    return (
                                      <div style={{
                                        flexShrink: 0,
                                        width: '28px',
                                        height: '28px',
                                        borderRadius: '6px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        fontSize: '0.62rem',
                                        fontWeight: '800',
                                        background: bg,
                                        color: fg,
                                        border: `1px solid ${border}`
                                      }}>
                                        {typeLabel}
                                      </div>
                                    );
                                  })()}
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', overflow: 'hidden', width: '100%' }}>
                                    <button 
                                      type="button"
                                      onClick={() => { 
                                        handleViewFile(meta.url, meta.fileName); 
                                      }}
                                      style={{ 
                                        fontSize: '0.75rem', 
                                        fontWeight: '500', 
                                        color: '#2563eb', 
                                        background: 'none',
                                        border: 'none',
                                        padding: 0,
                                        cursor: 'pointer',
                                        textDecoration: 'none', 
                                        textOverflow: 'ellipsis', 
                                        overflow: 'hidden', 
                                        whiteSpace: 'nowrap', 
                                        display: 'block',
                                        textAlign: 'left',
                                        width: '100%',
                                        fontFamily: 'inherit'
                                      }}
                                      className="file-name-link"
                                      title={meta.fileName}
                                    >
                                      {meta.fileName}
                                    </button>
                                    {meta.isImage && (
                                      <div style={{ marginTop: '0.25rem' }}>
                                        <img 
                                          src={meta.url} 
                                          alt={meta.fileName} 
                                          style={{ maxWidth: '120px', maxHeight: '80px', borderRadius: '4px', border: '1px solid #e2e8f0', objectFit: 'contain', cursor: 'pointer', display: 'block' }}
                                          onClick={() => handleViewFile(meta.url, meta.fileName)}
                                        />
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </td>

                              {/* Uploaded By */}
                              <td style={{ padding: '0.85rem 1rem', fontSize: '0.75rem', color: '#475569', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }} title={meta.uploadedBy}>
                                {meta.uploadedBy}
                              </td>

                              {/* Uploaded On */}
                              <td style={{ padding: '0.85rem 1rem', fontSize: '0.75rem', color: '#475569' }}>
                                {meta.uploadedOn}
                              </td>

                              {/* File Size */}
                              <td style={{ padding: '0.85rem 1rem', fontSize: '0.75rem', color: '#475569', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                                {meta.fileSize}
                              </td>

                              {/* Actions */}
                              <td style={{ padding: '0.85rem 0.5rem', textAlign: 'right' }}>
                                <div style={{ display: 'inline-flex', gap: '0.5rem', justifyContent: 'flex-end', alignItems: 'center' }}>
                                  
                                  {/* View Icon Button */}
                                  <button 
                                    type="button"
                                    onClick={() => handleViewFile(meta.url, meta.fileName)}
                                    style={{
                                      width: '28px',
                                      height: '28px',
                                      borderRadius: '6px',
                                      border: '1px solid #e2e8f0',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      color: '#64748b',
                                      background: 'white',
                                      cursor: 'pointer'
                                    }}
                                    title={meta.isImage ? "View Image" : meta.isPdf ? "View PDF" : "View File"}
                                    className="action-icon-btn"
                                  >
                                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>
                                  </button>

                                  {/* Download Icon Button */}
                                  <button 
                                    type="button"
                                    onClick={() => handleDownloadFile(meta.url, meta.fileName)}
                                    style={{
                                      width: '28px',
                                      height: '28px',
                                      borderRadius: '6px',
                                      border: '1px solid #e2e8f0',
                                      display: 'flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      color: '#64748b',
                                      background: 'white',
                                      cursor: 'pointer'
                                    }}
                                    title="Download"
                                    className="action-icon-btn"
                                  >
                                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                                  </button>

                                  {/* Delete/Action Button */}
                                  {canDeleteAttachment(meta) && (
                                    <button 
                                      type="button" 
                                      onClick={async () => {
                                        confirm('Are you sure you want to remove this attachment?', async () => {
                                          const current = form.attachments ? splitAttachments(form.attachments) : [];
                                          const filtered = current.filter(u => u !== item).join(',');
                                          
                                          set('attachments', filtered);
                                          if (isEdit) {
                                            try {
                                              const updatedTask = { ...form, attachments: filtered };
                                              const { comments, taskList, ...payload } = updatedTask;
                                              await onSave(payload, true);
                                            } catch (error) {
                                              console.error('Failed to remove attachment:', error);
                                              alert('Failed to remove attachment: ' + error.message, 'error', 'Error');
                                            }
                                          }
                                        }, 'Remove Attachment');
                                      }}
                                      style={{
                                        width: '28px',
                                        height: '28px',
                                        borderRadius: '6px',
                                        border: '1px solid #fee2e2',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        color: '#ef4444',
                                        background: '#fef2f2',
                                        cursor: 'pointer'
                                      }}
                                      title="Delete Attachment"
                                      className="action-icon-btn delete"
                                    >
                                      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                                    </button>
                                  )}
                                </div>
                              </td>

                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
</div>
                  
                  {/* End of list Footer block centered */}
                  {form.attachments && splitAttachments(form.attachments).filter(Boolean).length > 0 && (
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.5rem',
                      padding: '1rem',
                      fontSize: '0.85rem',
                      color: '#64748b',
                      background: '#f8fafc',
                      borderTop: '1px solid #e2e8f0'
                    }}>
                      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ color: '#94a3b8' }}><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg> End of list
                    </div>
                  )}

                </div>
              </div>
            )}

            {activeTab === 'subtasks' && isEdit && form.taskType !== 'calls/meetings' && (
              <div className="saas-subtasks-pane animate-fade-in" style={{ padding: '0.25rem 0' }}>
                <h2 style={{ fontSize: '1.15rem', fontWeight: '700', margin: '0 0 1.5rem 0', color: '#0f172a' }}>
                  Subtasks ({visibleSubtasks.length})
                </h2>
                
                {/* Form to add subtask */}
                {can('tasks', 'create') && canEdit && (
                  <div style={{ marginBottom: '1.5rem', background: '#f8fafc', padding: '1rem', borderRadius: '12px', border: '1px solid #e2e8f0', boxSizing: 'border-box' }}>
                  <h4 style={{ margin: '0 0 1rem 0', color: '#0f172a', fontSize: '0.9rem', fontWeight: '700' }}>Add New Subtask</h4>
                  <div className="subtask-form-grid-1">
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                      <label style={{ fontWeight: 600, color: '#475569', fontSize: '0.75rem' }}>Subtask Title</label>
                      <input 
                        type="text" 
                        className="saas-input" 
                        placeholder="Subtask name..." 
                        value={newSubtaskTitle} 
                        onChange={e => setNewSubtaskTitle(e.target.value)} 
                        onKeyDown={e => { if (e.key === 'Enter') handleAddSubtaskDrawer(); }}
                        style={{ width: '100%', boxSizing: 'border-box', height: '36px', padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1' }} 
                      />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                      <label style={{ fontWeight: 600, color: '#475569', fontSize: '0.75rem' }}>Assignee</label>
                      <select 
                        className="saas-input" 
                        value={newSubtaskAssignee} 
                        onChange={e => setNewSubtaskAssignee(e.target.value)}
                        style={{ width: '100%', boxSizing: 'border-box', height: '36px', padding: '0 2.0rem 0 0.45rem', borderRadius: '6px', border: '1px solid #cbd5e1', appearance: 'none', WebkitAppearance: 'none', backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23475569' stroke-width='2.5'%3E%3Cpolyline points='6 9 12 15 18 9'%3E%3C/polyline%3E%3C/svg%3E\")", backgroundRepeat: 'no-repeat', backgroundPosition: 'right 1.2rem center', backgroundSize: '10px' }}
                      >
                        <option value="">Unassigned</option>
                        {filteredUsers.map(u => {
                          const n = u.fullName || `${u.firstName||''} ${u.lastName||''}`.trim() || 'Unknown';
                          return <option key={u.id} value={u.id}>{n}</option>;
                        })}
                      </select>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                      <label style={{ fontWeight: 600, color: '#475569', fontSize: '0.75rem' }}>Priority</label>
                      <select 
                        className="saas-input" 
                        value={newSubtaskPriority} 
                        onChange={e => setNewSubtaskPriority(e.target.value)}
                        style={{ width: '100%', boxSizing: 'border-box', height: '36px', padding: '0 2.0rem 0 0.45rem', borderRadius: '6px', border: '1px solid #cbd5e1', appearance: 'none', WebkitAppearance: 'none', backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23475569' stroke-width='2.5'%3E%3Cpolyline points='6 9 12 15 18 9'%3E%3C/polyline%3E%3C/svg%3E\")", backgroundRepeat: 'no-repeat', backgroundPosition: 'right 1.2rem center', backgroundSize: '10px' }}
                      >
                        {PRIORITIES.map(p => <option key={p} value={p}>{p}</option>)}
                      </select>
                    </div>
                  </div>
                  <div className="subtask-form-grid-2">
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                      <label style={{ fontWeight: 600, color: '#475569', fontSize: '0.75rem' }}>Due Date</label>
                      <input 
                        type="date" 
                        className="saas-input" 
                        value={newSubtaskDueDate} 
                        onChange={e => setNewSubtaskDueDate(e.target.value)} 
                        style={{ width: '100%', boxSizing: 'border-box', height: '36px', padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid #cbd5e1' }} 
                      />
                    </div>
                    <div className="subtask-form-btn-wrap" style={{ display: 'flex', alignItems: 'flex-end' }}>
                      <button 
                        className="saas-btn-primary" 
                        onClick={handleAddSubtaskDrawer} 
                        disabled={subtaskSaving}
                        style={{ width: 'auto', minWidth: '150px', height: '36px', padding: '0 1.5rem', borderRadius: '6px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem' }}
                      >
                        {subtaskSaving ? 'Adding...' : 'Add Subtask'}
                      </button>
                    </div>
                  </div>
                </div>
                )}

                {/* Subtask List Table */}
                <div style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: '12px', overflow: 'hidden' }}>
                  <div className="table-responsive subtask-table-responsive">
                    <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                      <thead>
                        <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                          <th style={{ padding: '0.85rem 1rem', fontSize: '0.7rem', fontWeight: '700', color: '#64748b' }}>Subtask Title</th>
                          <th style={{ padding: '0.85rem 1rem', fontSize: '0.7rem', fontWeight: '700', color: '#64748b' }}>Assignee</th>
                          <th style={{ padding: '0.85rem 1rem', fontSize: '0.7rem', fontWeight: '700', color: '#64748b' }}>Status</th>
                          <th style={{ padding: '0.85rem 1rem', fontSize: '0.7rem', fontWeight: '700', color: '#64748b' }}>Due Date</th>
                          <th style={{ padding: '0.85rem 1rem', fontSize: '0.7rem', fontWeight: '700', color: '#64748b' }}>Priority</th>
                          <th style={{ padding: '0.85rem 1rem', fontSize: '0.7rem', fontWeight: '700', color: '#64748b', textAlign: 'right' }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleSubtasks.length === 0 ? (
                          <tr>
                            <td colSpan="6" style={{ padding: '3rem 1rem', textAlign: 'center', color: '#94a3b8', fontSize: '0.88rem' }}>
                              No subtasks created for this task yet.
                            </td>
                          </tr>
                        ) : (
                          visibleSubtasks.map(sub => {
                            const subAssigneeObj = users.find(u => u.id === sub.assignees);
                            const subAssigneeName = subAssigneeObj ? (subAssigneeObj.fullName || `${subAssigneeObj.firstName || ''} ${subAssigneeObj.lastName || ''}`.trim() || 'Unknown') : 'Unassigned';
                            const subRelDate = formatRelativeDueDate(sub.dueDate);
                            const subMeta = STATUS_HEADER_META[sub.status] || { bg: '#f1f5f9', fg: '#475569', dotColor: '#94a3b8', isDone: false };

                            return (
                              <tr key={sub.id} style={{ borderBottom: '1px solid #f1f5f9', transition: 'background 0.1s' }} className="attachment-table-row">
                                <td style={{ padding: '0.85rem 1rem' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                    <button
                                      onClick={() => handleOpenSubtask(sub)}
                                      style={{
                                        background: 'none',
                                        border: 'none',
                                        color: '#2563eb',
                                        fontWeight: '600',
                                        cursor: 'pointer',
                                        textAlign: 'left',
                                        padding: 0,
                                        fontSize: '0.82rem',
                                        textDecoration: 'underline'
                                      }}
                                      title="Open subtask details"
                                    >
                                      {sub.title || 'Untitled Subtask'}
                                    </button>
                                    {sub.taskNo && <span style={{ color: '#94a3b8', fontSize: '0.72rem' }}>({getDisplayId(sub)})</span>}
                                  </div>
                                </td>
                                <td style={{ padding: '0.85rem 1rem', fontSize: '0.82rem', color: '#475569' }}>
                                  {subAssigneeName}
                                </td>
                                <td style={{ padding: '0.85rem 1rem' }}>
                                  <span style={{
                                    display: 'inline-block',
                                    padding: '0.15rem 0.45rem',
                                    borderRadius: '4px',
                                    fontSize: '0.72rem',
                                    fontWeight: '700',
                                    background: subMeta.bg,
                                    color: subMeta.fg
                                  }}>
                                    {sub.status || 'To Do'}
                                  </span>
                                </td>
                                <td style={{ padding: '0.85rem 1rem', fontSize: '0.82rem', color: sub.status === 'Delivered' ? '#16a34a' : subRelDate?.isOverdue ? '#ef4444' : '#475569' }}>
                                  {sub.dueDate ? new Date(sub.dueDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '-'}
                                </td>
                                <td style={{ padding: '0.85rem 1rem', fontSize: '0.82rem' }}>
                                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                                    <PriorityFlag priority={sub.priority} />
                                    {sub.priority}
                                  </span>
                                </td>
                                <td style={{ padding: '0.85rem 1rem', textAlign: 'right' }}>
                                  <div style={{ display: 'inline-flex', gap: '0.5rem', justifyContent: 'flex-end', alignItems: 'center' }}>
                                    <button
                                      title="Edit Subtask"
                                      style={{ width: '28px', height: '28px', borderRadius: '6px', border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#2563eb', background: 'white', cursor: 'pointer' }}
                                      onClick={() => handleOpenSubtask(sub)}
                                    >
                                      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                                        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
                                      </svg>
                                    </button>
                                    {canDeleteSubtask(sub) && (
                                      <button 
                                        title="Delete Subtask" 
                                        style={{ width: '28px', height: '28px', borderRadius: '6px', border: '1px solid #fee2e2', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#ef4444', background: '#fef2f2', cursor: 'pointer' }} 
                                        onClick={() => handleDeleteSubtaskDrawer(sub.id)}
                                      >
                                        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
          <input type="file" ref={fileInputRef} style={{ display: 'none' }} onChange={handleFileUpload} />
        </div>

        {/* Right Side Sidebar (Comments Section) */}
        <div className="saas-sidebar">
          <div className="comments-section-header">
            <span className="comments-header-title">Comments ({comments.length})</span>
          </div>

          <div className="comments-feed-container">
            {!isEdit ? (
              <div className="no-comments-placeholder">Save the task first to start commenting.</div>
            ) : commentTree.length === 0 ? (
              <div className="no-comments-placeholder">No comments yet. Start the conversation!</div>
            ) : (
              commentTree.map(c => renderComment(c))
            )}
          </div>

          <div className="comment-post-input-box">
            {commentAttachment && (() => {
              const isImage = (() => {
                const imageExtensions = ['png', 'jpeg', 'jpg', 'gif', 'webp', 'svg', 'bmp'];
                const ext = commentAttachment.name.split('.').pop()?.toLowerCase();
                if (imageExtensions.includes(ext)) return true;
                if (commentAttachment.url.startsWith('data:image/')) return true;
                return false;
              })();

              if (isImage) {
                return (
                  <div style={{
                    position: 'relative',
                    display: 'inline-block',
                    marginBottom: '0.5rem',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    overflow: 'hidden'
                  }} className="animate-fade-in">
                    <img 
                      src={commentAttachment.url} 
                      alt={commentAttachment.name} 
                      style={{ maxWidth: '120px', maxHeight: '120px', display: 'block' }} 
                    />
                    <button 
                      type="button" 
                      onClick={() => setCommentAttachment(null)}
                      style={{
                        position: 'absolute',
                        top: '4px',
                        right: '4px',
                        background: 'rgba(239, 68, 68, 0.9)',
                        border: 'none',
                        color: 'white',
                        width: '20px',
                        height: '20px',
                        borderRadius: '50%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '0.75rem',
                        cursor: 'pointer',
                        fontWeight: '700',
                        padding: 0,
                        lineHeight: 1
                      }}
                      title="Remove image"
                    >
                      ✕
                    </button>
                  </div>
                );
              }

              return (
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '0.4rem 0.75rem',
                  background: '#f8fafc',
                  border: '1px solid #cbd5e1',
                  borderRadius: '8px',
                  marginBottom: '0.5rem',
                  fontSize: '0.8rem'
                }} className="animate-fade-in">
                  <span style={{ fontWeight: '600', color: '#1e293b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '240px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"></path></svg>
                    {commentAttachment.name}
                  </span>
                  <button 
                    type="button" 
                    onClick={() => setCommentAttachment(null)}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: '#ef4444',
                      fontSize: '1rem',
                      cursor: 'pointer',
                      fontWeight: '700',
                      padding: '0 0.2rem'
                    }}
                  >
                    ✕
                  </button>
                </div>
              );
            })()}
            <div className="comment-box-flex-row" style={{ alignItems: 'flex-end' }}>
              <div className="comment-input-field-wrapper" style={{ position: 'relative' }}>
                <textarea 
                  ref={commentTextareaRef}
                  value={newComment} 
                  onChange={e => {
                    const val = e.target.value;
                    setNewComment(val);
                    const match = val.match(/(?:^|\s)@([a-zA-Z0-9_]*)$/);
                    if (match) {
                      setMentionState({ isOpen: true, filter: match[1].toLowerCase() });
                    } else {
                      setMentionState({ isOpen: false, filter: '' });
                    }
                  }} 
                  onKeyDown={e => { 
                    if (mentionState?.isOpen) {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const searchStr = mentionState.filter.toLowerCase();
                        const filteredUsers = users.filter(u => {
                          const name = (u.fullName || `${u.firstName || ''} ${u.lastName || ''}`).toLowerCase();
                          return name.includes(searchStr);
                        });
                        if (filteredUsers.length > 0) {
                          const chosenUser = filteredUsers[0];
                          const chosenName = (chosenUser.fullName || `${chosenUser.firstName || ''} ${chosenUser.lastName || ''}`).replace(/\s+/g, '_');
                          const val = newComment.replace(/(?:^|\s)@[a-zA-Z0-9_]*$/, ` @${chosenName} `);
                          setNewComment(val);
                          setMentionState({ isOpen: false, filter: '' });
                        }
                      }
                      return;
                    }
                    if (e.key === 'Enter' && !e.shiftKey) { 
                      e.preventDefault();
                      if (!commentUploading && !commentPosting) {
                        handleAddComment(); 
                      }
                    } 
                  }} 
                  onPaste={handleCommentPaste}
                  placeholder={!isEdit ? "Save the task first to comment..." : commentUploading ? "Uploading..." : commentPosting ? "Posting..." : "Write a comment..."}
                  className="comment-main-text-input"
                  style={{
                    paddingRight: '4.5rem',
                    resize: 'none',
                    height: '80px',
                    minHeight: '80px',
                    boxSizing: 'border-box',
                    paddingTop: '10px',
                    paddingBottom: '10px',
                    borderRadius: '12px'
                  }}
                  disabled={!isEdit || commentUploading || commentPosting}
                />
                
                {mentionState?.isOpen && (
                  <div className="mention-dropdown animate-fade-in" style={{
                    position: 'absolute',
                    bottom: '100%',
                    left: '0',
                    background: 'white',
                    border: '1px solid #e2e8f0',
                    borderRadius: '8px',
                    boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
                    maxHeight: '150px',
                    overflowY: 'auto',
                    zIndex: 20,
                    width: '200px',
                    marginBottom: '8px'
                  }}>
                    {users.filter(u => {
                      const name = (u.fullName || `${u.firstName || ''} ${u.lastName || ''}`).toLowerCase();
                      return name.includes(mentionState.filter.toLowerCase());
                    }).map(u => {
                      const displayName = u.fullName || `${u.firstName || ''} ${u.lastName || ''}`.trim() || 'Unknown';
                      return (
                      <div 
                        key={u.id}
                        onClick={() => {
                          const chosenName = displayName.replace(/\s+/g, '_');
                          const val = newComment.replace(/(?:^|\s)@[a-zA-Z0-9_]*$/, ` @${chosenName} `);
                          setNewComment(val);
                          setMentionState({ isOpen: false, filter: '' });
                        }}
                        style={{
                          padding: '0.5rem 0.75rem',
                          cursor: 'pointer',
                          fontSize: '0.85rem',
                          borderBottom: '1px solid #f1f5f9',
                          color: '#1e293b'
                        }}
                        onMouseEnter={e => e.target.style.background = '#f8fafc'}
                        onMouseLeave={e => e.target.style.background = 'white'}
                      >
                        {displayName}
                      </div>
                    );
                  })}
                    {users.filter(u => {
                      const name = (u.fullName || `${u.firstName || ''} ${u.lastName || ''}`).toLowerCase();
                      return name.includes(mentionState.filter.toLowerCase());
                    }).length === 0 && (
                      <div style={{ padding: '0.5rem 0.75rem', fontSize: '0.8rem', color: '#94a3b8' }}>No users found</div>
                    )}
                  </div>
                )}
                <div style={{ position: 'absolute', right: '0.75rem', bottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '1rem' }}>
                  <span 
                    className="comment-emoji-icon" 
                    title="Insert Emoji"
                    onClick={() => isEdit && !commentPosting && !commentUploading && setShowEmojiPicker(!showEmojiPicker)}
                    style={{ cursor: (!isEdit || commentPosting || commentUploading) ? 'not-allowed' : 'pointer', userSelect: 'none', opacity: (!isEdit || commentPosting || commentUploading) ? 0.3 : 0.6, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                  >
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"></circle><path d="M8 14s1.5 2 4 2 4-2 4-2"></path><line x1="9" y1="9" x2="9.01" y2="9"></line><line x1="15" y1="9" x2="15.01" y2="9"></line></svg>
                  </span>
                  
                  {/* Paperclip button */}
                  <span 
                    className="comment-paperclip-icon" 
                    title="Attach File to Comment"
                    onClick={() => isEdit && !commentPosting && !commentUploading && commentFileInputRef.current && commentFileInputRef.current.click()}
                    style={{ cursor: (!isEdit || commentPosting || commentUploading) ? 'not-allowed' : 'pointer', userSelect: 'none', opacity: (!isEdit || commentPosting || commentUploading) ? 0.3 : 0.6, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                  >
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"></path></svg>
                  </span>

                  {showEmojiPicker && (
                    <div className="emoji-picker-bubble animate-fade-in" style={{
                      position: 'absolute',
                      bottom: '40px',
                      right: '0',
                      background: 'white',
                      border: '1px solid #e2e8f0',
                      borderRadius: '8px',
                      padding: '0.5rem',
                      display: 'flex',
                      gap: '0.5rem',
                      boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
                      zIndex: 10
                    }}>
                      {['😍', '👍', '👏', '❤️', '😮'].map(emoji => (
                        <span 
                          key={emoji}
                          onClick={() => {
                            setNewComment(prev => prev + emoji);
                            setShowEmojiPicker(false);
                          }}
                          style={{ cursor: 'pointer', fontSize: '1.2rem', transition: 'transform 0.1s' }}
                          className="emoji-picker-item"
                        >
                          {emoji}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <button 
                type="button"
                className="comment-submit-paper-btn" 
                onClick={() => handleAddComment()} 
                disabled={!isEdit || (!newComment.trim() && !commentAttachment) || commentUploading || commentPosting}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>
              </button>
            </div>
            <input type="file" ref={commentFileInputRef} style={{ display: 'none' }} onChange={handleCommentFileUpload} />
          </div>
        </div>
      </div>
      
      <PromptModal
        isOpen={promptState.isOpen}
        title={promptState.title}
        onSave={promptState.onSubmit}
        onCancel={() => setPromptState({ isOpen: false, title: '', onSubmit: null })}
      />

      {previewImageUrl && (
        <div 
          className="animate-fade-in"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.75)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 99999
          }}
          onClick={() => {
            setPreviewImageUrl(null);
            setPreviewImageName('');
          }}
        >
          <div 
            style={{
              position: 'relative',
              backgroundColor: 'white',
              borderRadius: '16px',
              padding: '1.5rem',
              maxWidth: '90vw',
              maxHeight: '90vh',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '1rem'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', borderBottom: '1px solid #f1f5f9', paddingBottom: '0.75rem', gap: '2rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: '700', color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '300px' }}>
                {previewImageName || 'Image Preview'}
              </h3>
              <button 
                onClick={() => {
                  setPreviewImageUrl(null);
                  setPreviewImageName('');
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  fontSize: '1.25rem',
                  color: '#94a3b8',
                  cursor: 'pointer',
                  padding: '4px',
                  lineHeight: 1
                }}
              >
                ✕
              </button>
            </div>
            <img 
              src={previewImageUrl} 
              alt={previewImageName || 'Preview'} 
              style={{
                maxWidth: '100%',
                maxHeight: '70vh',
                objectFit: 'contain',
                borderRadius: '8px',
                border: '1px solid #e2e8f0'
              }} 
            />
          </div>
        </div>
      )}

      {/* ── PDF Preview Inline Modal (permanent fix: no window.open blob URL, works in production) ── */}
      {previewPdfUrl && (
        <div
          className="animate-fade-in"
          style={{
            position: 'fixed',
            top: 0, left: 0, right: 0, bottom: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.82)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 99999
          }}
          onClick={closePdfModal}
        >
          <div
            style={{
              position: 'relative',
              backgroundColor: 'white',
              borderRadius: '16px',
              padding: '1.25rem',
              width: '90vw',
              maxWidth: '960px',
              height: '90vh',
              boxShadow: '0 25px 50px -12px rgba(0,0,0,0.35)',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.75rem'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* PDF Modal Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #f1f5f9', paddingBottom: '0.75rem', gap: '1rem' }}>
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: '700', color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '70%', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                📄 {previewPdfName || 'Document Preview'}
              </h3>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexShrink: 0 }}>
                <button
                  type="button"
                  onClick={() => handleDownloadFile(previewPdfUrl, previewPdfName)}
                  style={{ background: '#2563eb', color: 'white', border: 'none', borderRadius: '7px', padding: '0.4rem 0.9rem', fontSize: '0.78rem', fontWeight: '600', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
                  title="Download PDF"
                >
                  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                  Download
                </button>
                <button
                  type="button"
                  onClick={closePdfModal}
                  style={{ background: 'none', border: '1px solid #e2e8f0', borderRadius: '7px', fontSize: '1rem', color: '#64748b', cursor: 'pointer', padding: '0.35rem 0.65rem', lineHeight: 1 }}
                  title="Close"
                >
                  ✕
                </button>
              </div>
            </div>
            {/* PDF Viewer: Single clean iframe with same-origin Blob URL */}
            <div style={{ flex: 1, width: '100%', height: 'calc(100% - 60px)', position: 'relative', borderRadius: '8px', overflow: 'hidden', background: '#f8fafc' }}>
              <iframe
                src={previewPdfUrl}
                title={previewPdfName || 'PDF Viewer'}
                style={{ width: '100%', height: '100%', border: 'none', display: 'block' }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ Task Card (Kanban) ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬
function TaskCard({ task, onDragStart, onClick, onDelete, currentUser, listUsers }) {
  const { getLevel } = usePermissions();
  const { confirm: showConfirm } = useAlert();
  const assignees = task.assignees ? task.assignees.split(',').map(a => a.trim()).filter(Boolean) : [];
  const relativeDate = formatRelativeDueDate(task.dueDate);

  return (
    <div
      className="task-card-clickup animate-fade-in"
      draggable={true}
      onDragStart={e => onDragStart(e, task.id)}
      onClick={() => onClick(task)}
    >
      <div className="card-clickup-header">
        <span className="card-clickup-title">{task.title || 'Untitled Task'}</span>
        
        {(getLevel('tasks', 'delete') === 'All' || (getLevel('tasks', 'delete') === 'Self' && (assignees.map(a => a.toLowerCase()).includes(currentUser?.id?.toLowerCase()) || ((currentUser?.fullName || currentUser?.name) && assignees.map(a => a.toLowerCase()).includes((currentUser?.fullName || currentUser?.name).toLowerCase()))))) && (
          <button 
            className="card-clickup-delete-btn" 
            title="Delete Task" 
            onClick={(e) => { 
              e.stopPropagation(); 
              showConfirm('Delete this task?', () => onDelete(task.id), 'Delete Task'); 
            }}
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
          </button>
        )}
      </div>

      {task.description && task.description.trim() && (
        <div className="card-clickup-description-indicator" title="Task description available">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5">
            <line x1="21" y1="10" x2="3" y2="10"></line>
            <line x1="21" y1="6" x2="3" y2="6"></line>
            <line x1="21" y1="14" x2="3" y2="14"></line>
            <line x1="21" y1="18" x2="3" y2="18"></line>
          </svg>
        </div>
      )}

      <div className="card-clickup-meta">
        <div className="card-clickup-left">
          {/* Overlapping Assignees */}
          <div className="card-clickup-avatars">
            {assignees.length === 0 ? (
              <div className="card-clickup-avatar-empty" title="Unassigned">
                <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                  <circle cx="12" cy="7" r="4"></circle>
                </svg>
              </div>
            ) : (
              <>
                {assignees.slice(0, 3).map(a => {
                  const uObj = listUsers.find(u => u.id === a);
                  const dispName = uObj ? (uObj.fullName || `${uObj.firstName || ''} ${uObj.lastName || ''}`.trim() || 'Unknown') : 'Unknown';
                  const avCls = getAvatarColor(dispName);
                  return (
                    <div key={a} className={`card-clickup-avatar ${avCls}`} title={dispName}>
                      {initials(dispName)}
                    </div>
                  );
                })}
                {assignees.length > 3 && (
                  <div className="card-clickup-avatar av-blue" title={`${assignees.length - 3} more`}>
                    +{assignees.length - 3}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Due date */}
          <div className={`card-clickup-meta-item ${task.status === 'Delivered' ? 'delivered' : relativeDate ? (relativeDate.isOverdue ? 'overdue' : (relativeDate.isToday ? 'today' : '')) : 'empty'}`} title={task.dueDate ? `Due date: ${new Date(task.dueDate).toLocaleDateString()}` : 'No due date'}>
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
              <line x1="16" y1="2" x2="16" y2="6"></line>
              <line x1="8" y1="2" x2="8" y2="6"></line>
              <line x1="3" y1="10" x2="21" y2="10"></line>
            </svg>
            {relativeDate && <span className="meta-text">{relativeDate.text}</span>}
          </div>

          {/* Priority flag */}
          <div className="card-clickup-meta-item priority" title={`Priority: ${task.priority || 'Medium'}`}>
            <PriorityFlag priority={task.priority} />
            <span className="meta-text">{task.priority}</span>
          </div>

          {/* Project Name */}
          {task.projectName && (
            <div className="card-clickup-meta-item tag" title={`Project: ${task.projectName}`}>
              <span className="meta-text" style={{ maxWidth: '80px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{task.projectName}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ Kanban Column ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬
function KanbanColumn({ col, tasks, onDragStart, onDrop, onDragOver, onDragLeave, isDragOver, onTaskClick, onDelete, currentUser, listUsers, onAddTaskClick, showAdd = true }) {
  const meta = STATUS_HEADER_META[col.label] || { bg: '#f1f5f9', fg: '#475569', dotColor: '#94a3b8', isDone: false };

  return (
    <div
      className={`kanban-col-clickup ${isDragOver ? 'drag-over' : ''}`}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragLeave={onDragLeave}
    >
      <div className="col-clickup-header">
        <div className="col-clickup-badge" style={{ backgroundColor: meta.bg, color: meta.fg, border: meta.border || 'none' }}>
          <span className="col-clickup-label">{col.label}</span>
          <span className="col-clickup-count">{tasks.length}</span>
        </div>
        
        {showAdd && (
          <div className="col-clickup-actions">
            <button className="col-clickup-action-btn" title="Add Task" onClick={() => onAddTaskClick(col.id)}>+</button>
          </div>
        )}
      </div>

      {isDragOver && <div className="drop-indicator">Drop here</div>}

      <div className="col-clickup-cards">
        {tasks.length === 0 && !isDragOver && (
          <div className="col-clickup-empty">No tasks yet.</div>
        )}
        {tasks.map(task => (
          <TaskCard
            key={task.id}
            task={task}
            onDragStart={onDragStart}
            onClick={onTaskClick}
            onDelete={onDelete}
            currentUser={currentUser}
            listUsers={listUsers || []}
          />
        ))}
      </div>

      {showAdd && (
        <button className="col-clickup-add-task-btn" onClick={() => onAddTaskClick(col.id)}>
          <span style={{ fontSize: '1.1rem', marginRight: '0.25rem' }}>+</span> Add Task
        </button>
      )}
    </div>
  );
}

const parseDate = (dStr) => {
  if (!dStr) return null;
  const d = new Date(dStr);
  if (isNaN(d.getTime())) return null;
  return d;
};

const getLocalDateString = (d) => {
  if (!d) return null;
  const dateObj = new Date(d);
  if (isNaN(dateObj.getTime())) return null;
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const date = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${date}`;
};

const compareLocalDays = (d1, d2) => {
  if (!d1 || !d2) return 0;
  const y1 = d1.getFullYear();
  const m1 = d1.getMonth();
  const date1 = d1.getDate();
  const y2 = d2.getFullYear();
  const m2 = d2.getMonth();
  const date2 = d2.getDate();
  if (y1 !== y2) return y1 > y2 ? 1 : -1;
  if (m1 !== m2) return m1 > m2 ? 1 : -1;
  if (date1 !== date2) return date1 > date2 ? 1 : -1;
  return 0;
};

const categorizeTask = (task, today) => {
  const start = parseDate(task.startDate);
  const delivery = parseDate(task.dueDate);
  const delivered = parseDate(task.deliveredDate);

  // If delivered is set and it's in the past or today:
  if (delivered && compareLocalDays(delivered, today) <= 0) {
    if (compareLocalDays(delivered, today) === 0) {
      return 'today';
    } else {
      return 'backlog';
    }
  }

  // If not delivered OR delivered is in the future:
  if (start && compareLocalDays(start, today) > 0) {
    return 'upcoming';
  }
  if (delivery && compareLocalDays(delivery, today) < 0) {
    return 'backlog';
  }
  if (!start && !delivery) {
    return 'backlog';
  }
  if (start && compareLocalDays(start, today) <= 0) {
    return 'today';
  }
  if (!start && delivery && compareLocalDays(delivery, today) >= 0) {
    return 'today';
  }

  return 'backlog';
};

function TaskCardWithDates({ task, onDragStart, onClick, onDelete, currentUser, listUsers }) {
  const { getLevel } = usePermissions();
  const { confirm: showConfirm } = useAlert();
  const assignees = task.assignees ? task.assignees.split(',').map(a => a.trim()).filter(Boolean) : [];
  
  const formatDateForCard = (dateStr) => {
    if (!dateStr) return null;
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return null;
    return d.toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
  };

  const startVal = formatDateForCard(task.startDate);
  const deliveryVal = formatDateForCard(task.dueDate);
  const deliveredVal = formatDateForCard(task.deliveredDate);

  return (
    <div
      className="task-card-clickup animate-fade-in"
      draggable={true}
      onDragStart={e => onDragStart(e, task.id)}
      onClick={() => onClick(task)}
      style={{ borderLeft: task.priority === 'Critical' ? '4px solid #ef4444' : task.priority === 'High' ? '4px solid #f59e0b' : '1px solid #e2e8f0' }}
    >
      <div className="card-clickup-header">
        <span className="card-clickup-title">{task.title || 'Untitled Task'}</span>
        
        {(getLevel('tasks', 'delete') === 'All' || (getLevel('tasks', 'delete') === 'Self' && (assignees.map(a => a.toLowerCase()).includes(currentUser?.id?.toLowerCase()) || ((currentUser?.fullName || currentUser?.name) && assignees.map(a => a.toLowerCase()).includes((currentUser?.fullName || currentUser?.name).toLowerCase()))))) && (
          <button 
            className="card-clickup-delete-btn" 
            title="Delete Task" 
            onClick={(e) => { 
              e.stopPropagation(); 
              showConfirm('Delete this task?', () => onDelete(task.id), 'Delete Task'); 
            }}
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
          </button>
        )}
      </div>

      {task.description && task.description.trim() && (
        <div style={{ fontSize: '0.75rem', color: '#64748b', marginBottom: '0.5rem', textOverflow: 'ellipsis', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', lineHeight: 1.3 }}>
          {task.description}
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', margin: '0.4rem 0', padding: '0.4rem 0.5rem', background: '#f8fafc', borderRadius: '6px', border: '1px solid #f1f5f9', fontSize: '0.72rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span style={{ color: '#64748b' }}>Delivery (Due):</span>
          <span style={{ fontWeight: 600, color: deliveryVal ? '#334155' : '#94a3b8' }}>{deliveryVal || 'No deadline'}</span>
        </div>
        {deliveredVal && (
          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#16a34a' }}>
            <span>Delivered:</span>
            <span style={{ fontWeight: 700 }}>{deliveredVal}</span>
          </div>
        )}
      </div>

      <div className="card-clickup-meta" style={{ marginTop: '0.2rem', paddingTop: '0.4rem' }}>
        <div className="card-clickup-left">
          <div className="card-clickup-avatars">
            {assignees.length === 0 ? (
              <div className="card-clickup-avatar-empty" title="Unassigned">
                <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                  <circle cx="12" cy="7" r="4"></circle>
                </svg>
              </div>
            ) : (
              <>
                {assignees.slice(0, 3).map(a => {
                  const uObj = listUsers.find(u => u.id === a);
                  const dispName = uObj ? (uObj.fullName || `${uObj.firstName || ''} ${uObj.lastName || ''}`.trim() || 'Unknown') : 'Unknown';
                  const avCls = getAvatarColor(dispName);
                  return (
                    <div key={a} className={`card-clickup-avatar ${avCls}`} title={dispName}>
                      {initials(dispName)}
                    </div>
                  );
                })}
                {assignees.length > 3 && (
                  <div className="card-clickup-avatar av-blue" title={`${assignees.length - 3} more`}>
                    +{assignees.length - 3}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="card-clickup-meta-item priority" title={`Priority: ${task.priority || 'Medium'}`}>
            <PriorityFlag priority={task.priority} />
            <span className="meta-text">{task.priority}</span>
          </div>

          {task.projectName && (
            <div className="card-clickup-meta-item tag" title={`Project: ${task.projectName}`}>
              <span className="meta-text" style={{ maxWidth: '80px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{task.projectName}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ScheduleColumn({ title, count, tasks, onDragStart, onDrop, onDragOver, onDragLeave, isDragOver, onTaskClick, onDelete, currentUser, listUsers, onAddTaskClick, colorMeta, showAdd = true }) {
  return (
    <div
      className={`kanban-col-clickup ${isDragOver ? 'drag-over' : ''}`}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragLeave={onDragLeave}
      style={{ flex: '1 1 300px', minWidth: '290px' }}
    >
      <div className="col-clickup-header">
        <div className="col-clickup-badge" style={{ backgroundColor: colorMeta.bg, color: colorMeta.fg }}>
          <span className="col-clickup-label">{title}</span>
          <span className="col-clickup-count">{count}</span>
        </div>
        {showAdd && (
          <div className="col-clickup-actions">
            <button className="col-clickup-action-btn" title="Add Task" onClick={onAddTaskClick}>+</button>
          </div>
        )}
      </div>

      {isDragOver && <div className="drop-indicator">Drop here</div>}

      <div className="col-clickup-cards">
        {tasks.length === 0 && !isDragOver && (
          <div className="col-clickup-empty">No tasks in this category.</div>
        )}
        {tasks.map(task => (
          <TaskCardWithDates
            key={task.id}
            task={task}
            onDragStart={onDragStart}
            onClick={onTaskClick}
            onDelete={onDelete}
            currentUser={currentUser}
            listUsers={listUsers || []}
          />
        ))}
      </div>

      {showAdd && (
        <button className="col-clickup-add-task-btn" onClick={onAddTaskClick}>
          <span style={{ fontSize: '1.1rem', marginRight: '0.25rem' }}>+</span> Add Task
        </button>
      )}
    </div>
  );
}



// ÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚Â
//  MAIN TASKS COMPONENT
// ÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚ÂÃƒÂ¢Ã¢â‚¬Â¢Ã‚Â
export default function Tasks({ user, isActive = true, initialSelectedTask, onClearInitialTask, onDetailViewChange, initialAssigneeFilter, onClearAssigneeFilter, onCancelAssigneeFilter, initialTaskId, onTaskSelect }) {
  const isTeamLeadOrAdmin = user?.role?.toLowerCase() === 'team lead' || user?.role?.toLowerCase() === 'admin';
  const [tasks, setTasks]       = useState([]);
  const [loading, setLoading]   = useState(true);
  const [isMobileViewport, setIsMobileViewport] = useState(() => (typeof window !== 'undefined' ? window.innerWidth <= 768 : false));
  const [sectionRowLimits, setSectionRowLimits] = useState({});
  const allTasksLoadedRef = useRef(false);
  const fullFetchPromiseRef = useRef(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(max-width: 768px)');
    const onChange = (e) => setIsMobileViewport(e.matches);
    setIsMobileViewport(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const subTasksByParentId = useMemo(() => {
    const map = new Map();
    for (let i = 0; i < tasks.length; i++) {
      const t = tasks[i];
      if (t.parentId) {
        let arr = map.get(t.parentId);
        if (!arr) {
          arr = [];
          map.set(t.parentId, arr);
        }
        arr.push(t);
      }
    }
    return map;
  }, [tasks]);
  const [openingInitialTask, setOpeningInitialTask] = useState(!!(initialTaskId || initialSelectedTask));
  const [isSaving, setIsSaving] = useState(false);
  const [viewMode, setViewMode] = useState('list');
  const [subTab, setSubTab]     = useState('my');
  const [expandedSubtaskIds, setExpandedSubtaskIds] = useState({});
  const [addingSubtaskParentId, setAddingSubtaskParentId] = useState(null);
  const [subtaskTitle, setSubtaskTitle] = useState('');
  const [subtaskAssignee, setSubtaskAssignee] = useState('');
  const [subtaskDueDate, setSubtaskDueDate] = useState('');
  const [subtaskPriority, setSubtaskPriority] = useState('Medium');

  const toggleSubtaskExpand = (taskId) => {
    setExpandedSubtaskIds(prev => ({ ...prev, [taskId]: !prev[taskId] }));
  };
  const mobileSortBy = 'dueDate';
  const [assigneeFilter, setAssigneeFilter] = useState(initialAssigneeFilter);
  const [recurringToggle, setRecurringToggle] = useState('my');
  const [myTasksToggle, setMyTasksToggle] = useState('assigned');
  const [readRecurringTasks, setReadRecurringTasks] = useState([]);



  useEffect(() => {
    setAssigneeFilter(initialAssigneeFilter);
    if (initialAssigneeFilter) {
      setSubTab('my');
    }
  }, [initialAssigneeFilter]); 
  const [dragOver, setDragOver] = useState(null);
  const [taskDetailMode, setTaskDetailMode] = useState(false); // false=view, true=edit
  const [promptState, setPromptState] = useState({ isOpen: false, title: '', onSubmit: null });
  const setView = () => {};
  const setSelectedTask = () => {};

  const [expandedGroupId, setExpandedGroupId] = useState('To Do');
  // Inline add state
  const [inlineAdd, setInlineAdd] = useState(null);
  const [inlineTitle, setInlineTitle] = useState('');
  const [inlineAssignee, setInlineAssignee] = useState('');
  const [inlinePriority, setInlinePriority] = useState('Medium');
  const [inlineDueDate, setInlineDueDate] = useState('');
  const [inlineTaskType, setInlineTaskType] = useState('Task');
  const inlineInputRef = useRef(null);
  // Side drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTask, setDrawerTask] = useState(null);

  useEffect(() => {
    if (user?.id) {
      const readKey = `read_recurring_tasks_${user.id}`;
      try {
        const stored = JSON.parse(localStorage.getItem(readKey) || '[]');
        setReadRecurringTasks(stored);
      } catch (e) {
        setReadRecurringTasks([]);
      }
    }
  }, [user?.id]);

  useEffect(() => {
    if (drawerTask && drawerTask.recurringTemplateId && user?.id) {
      const readKey = `read_recurring_tasks_${user.id}`;
      try {
        const stored = JSON.parse(localStorage.getItem(readKey) || '[]');
        if (!stored.includes(drawerTask.id)) {
          const updated = [...stored, drawerTask.id];
          localStorage.setItem(readKey, JSON.stringify(updated));
          setReadRecurringTasks(updated);
        }
      } catch (e) {
        console.error('Failed to update read recurring tasks in localStorage:', e);
      }
    }
  }, [drawerTask, user?.id]);

  const fetchAllTasksPageData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const scopedUserId = initialAssigneeFilter || user?.id;
      const scopedUserName = (!initialAssigneeFilter && (user?.fullName || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.name)) || '';
      const useScopedFirstPaint = !silent && !allTasksLoadedRef.current && !!scopedUserId && subTab !== 'all';

      if (useScopedFirstPaint) {
        const scopedParams = new URLSearchParams({ excludeArchived: 'true', compact: 'true', userScope: scopedUserId });
        if (scopedUserName) scopedParams.set('userName', scopedUserName);

        const [usersData, projectsData, scopedTasks] = await Promise.all([
          api.get('/users').catch(() => []),
          api.get('/projects').catch(() => []),
          api.get(`/tasks?${scopedParams.toString()}`).catch(() => [])
        ]);

        setListUsers(usersData || []);
        setTaskProjects(projectsData || []);
        if (!allTasksLoadedRef.current) {
          setTasks(scopedTasks || []);
        }
        if (projectsData && projectsData.length > 0) {
          setExpandedProj({ [projectsData[0].id]: true });
        }
        setLoading(false);

        if (!fullFetchPromiseRef.current) {
          fullFetchPromiseRef.current = Promise.all([
            api.get('/task-lists').catch(() => []),
            api.get('/tasks?excludeArchived=true&compact=true').catch(() => null)
          ]).then(([listsData, fullTasksData]) => {
            if (Array.isArray(listsData)) setTaskListsData(listsData);
            if (Array.isArray(fullTasksData)) {
              setTasks(fullTasksData);
              allTasksLoadedRef.current = true;
            }
          }).finally(() => {
            fullFetchPromiseRef.current = null;
          });
        }
        return;
      }

      const [usersData, projectsData, listsData, tasksData] = await Promise.all([
        api.get('/users').catch(() => []),
        api.get('/projects').catch(() => []),
        api.get('/task-lists').catch(() => []),
        api.get('/tasks?excludeArchived=true&compact=true').catch(() => [])
      ]);

      setListUsers(usersData || []);
      setTaskProjects(projectsData || []);
      setTaskListsData(listsData || []);
      setTasks(tasksData || []);
      allTasksLoadedRef.current = true;

      if (!silent) {
        const exp = (projectsData && projectsData.length > 0) ? { [projectsData[0].id]: true } : {};
        setExpandedProj(exp);
      }
    } catch (err) {
      console.error('Fetch error:', err);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [initialAssigneeFilter, user?.id, user?.fullName, user?.firstName, user?.lastName, user?.name, subTab]);

  useEffect(() => {
    fetchAllTasksPageData(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (subTab === 'all' && !allTasksLoadedRef.current && !fullFetchPromiseRef.current) {
      fetchAllTasksPageData(false);
    }
  }, [subTab, fetchAllTasksPageData]);

  useAutoRefresh(fetchAllTasksPageData, isActive, ['/tasks', '/projects', '/task-lists', '/users', '/worklogs', '/estimations']);

  useEffect(() => {
    const handleTaskUpdated = (e) => {
      if (e.detail && e.detail.id) {
        setTasks(prevTasks => prevTasks.map(t => t.id === e.detail.id ? { ...t, ...e.detail } : t));
        setDrawerTask(prev => (prev && prev.id === e.detail.id ? { ...prev, ...e.detail } : prev));
      }
    };
    window.addEventListener('taskUpdated', handleTaskUpdated);
    return () => window.removeEventListener('taskUpdated', handleTaskUpdated);
  }, []);

  const [listUsers, setListUsers] = useState([]);
  const toggleGroup = (key) => {
    setExpandedGroupId(prev => prev === key ? null : key);
  };
  // Accordion state for All Tasks grouped by task list (null = collapsed list-first, string = open list id)
  const [expandedListId, setExpandedListId] = useState(null);
  const toggleListAccordion = (id) => {
    setExpandedListId(prev => prev === id ? null : id);
  };

  const [expandedMobileStatusKey, setExpandedMobileStatusKey] = useState('__first__');
  const toggleMobileStatusGroup = (key) => {
    setExpandedMobileStatusKey(prev => prev === key ? null : key);
  };

  // Instantly open task when initialSelectedTask or initialTaskId is provided
  useEffect(() => {
    if (initialSelectedTask) {
      setDrawerTask(initialSelectedTask);
      setDrawerOpen(true);
      setTaskDetailMode(!!window.history.state?.editMode);
      setOpeningInitialTask(false);
      if (onTaskSelect) onTaskSelect(getDisplayId(initialSelectedTask));
      if (onClearInitialTask) onClearInitialTask();

      if (initialSelectedTask.id) {
        api.get(`/tasks/${initialSelectedTask.id}`)
          .then(task => { if (task) setDrawerTask(task); })
          .catch(console.error);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSelectedTask]);

  const lastHandledTaskId = useRef(null);
  useEffect(() => {
    if (!initialTaskId) return;

    // Check if task already exists in tasks list
    const existing = (tasks || []).find(t => 
      t.id === initialTaskId || 
      getDisplayId(t).toLowerCase() === initialTaskId.toLowerCase() || 
      (t.taskNo && t.taskNo.toLowerCase() === initialTaskId.toLowerCase())
    );

    if (existing) {
      setDrawerTask(prev => {
        if (prev && prev.id === existing.id && prev.status !== existing.status) {
          return prev;
        }
        return existing;
      });
      setDrawerOpen(true);
      setTaskDetailMode(!!window.history.state?.editMode);
      setOpeningInitialTask(false);
      if (lastHandledTaskId.current !== initialTaskId) {
        lastHandledTaskId.current = initialTaskId;
        api.get(`/tasks/${initialTaskId}`)
          .then(task => { if (task) setDrawerTask(task); })
          .catch(console.error);
      }
      return;
    }

    if (lastHandledTaskId.current !== initialTaskId) {
      lastHandledTaskId.current = initialTaskId;
      setOpeningInitialTask(true);
      api.get(`/tasks/${initialTaskId}`)
        .then(task => {
          if (task) {
            setDrawerTask(task);
            setDrawerOpen(true);
            setTaskDetailMode(!!window.history.state?.editMode);
          }
          setOpeningInitialTask(false);
        })
        .catch(err => {
          console.error('Failed to load task from deep-link:', err);
          setOpeningInitialTask(false);
        });
    }
  }, [initialTaskId, tasks]);

  useEffect(() => {
    if (onDetailViewChange) {
      onDetailViewChange(drawerOpen);
    }
  }, [drawerOpen, onDetailViewChange]);

  // Sidebar: projects + task lists
  const [taskProjects, setTaskProjects] = useState([]);
  const [taskListsData, setTaskListsData] = useState([]);
  const [selectedListId, setSelectedListId] = useState(null);
  const [selectedProjId, setSelectedProjId] = useState(null);
  const [expandedProj, setExpandedProj] = useState({});
  
  // Explicit filters
  const [filterProjectName, setFilterProjectName] = useState('');
  const [filterType, setFilterType] = useState('');
  const [filterFromDate, setFilterFromDate] = useState('');
  const [filterToDate, setFilterToDate] = useState('');

  const projectDropdownRef = useRef(null);
  const [projectDropdownOpen, setProjectDropdownOpen] = useState(false);
  const [projectSearchTerm, setProjectSearchTerm] = useState('');

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (projectDropdownRef.current && !projectDropdownRef.current.contains(event.target)) {
        setProjectDropdownOpen(false);
        setProjectSearchTerm('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const toggleProjExpand = (id) => setExpandedProj(prev => ({ ...prev, [id]: !prev[id] }));

  // Derive names for breadcrumb
  const selectedProj = taskProjects.find(p => p.id === selectedProjId);
  const selectedList = taskListsData.find(l => l.id === selectedListId);
  const selectedListProj = selectedListId ? taskProjects.find(p => p.id === selectedList?.projectId) : null;

  const dragId = useRef(null);
  const scrollInterval = useRef(null);
  const autoScrollRef = useRef({ boardEl: null, speed: 0 });
  const { can, getLevel } = usePermissions();
  const viewLevel = getLevel('tasks', 'view');
  const editLevel = getLevel('tasks', 'edit');
  const deleteLevel = getLevel('tasks', 'delete');
  const hasAllAccess = viewLevel === 'All' || editLevel === 'All' || deleteLevel === 'All' || isTeamLeadOrAdmin;
  const canEditTask = (task) => {
    if (!task) return false;
    if (user?.role?.toLowerCase() === 'admin') return true;
    const level = getLevel('tasks', 'edit');
    if (level === 'All') return true;
    if (level === 'Self') {
      const taskAssignees = (task.assignees || '').toLowerCase();
      const userId = (user?.id || '').toLowerCase();
      const userName = (user?.fullName || user?.name || '').toLowerCase();
      return (userId && taskAssignees.includes(userId)) || (userName && taskAssignees.includes(userName));
    }
    return false;
  };
  const { alert, confirm: showConfirm, toast } = useAlert();

  // ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ FETCH from API ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬
  const fetchTasks = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await api.get('/tasks?excludeArchived=true&compact=true');
      setTasks(data || []);
    } catch (error) {
      console.error('Fetch error:', error);
    }
    if (!silent) setLoading(false);
  };

  // ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ Drag handlers ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬
  const handleDragStart = (e, id) => {
    dragId.current = id;
    e.dataTransfer.effectAllowed = 'move';
    setTimeout(() => {
      document.getElementById(`task-${id}`)?.classList.add('dragging');
    }, 0);
  };

  const handleDragOver = (e, colId) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDragOver(colId);
  };

  const closeInlineAdd = () => {
    setInlineAdd(null);
    setInlineTitle(''); setInlineAssignee(''); setInlinePriority('Medium'); setInlineDueDate(''); setInlineTaskType('Task');
  };

  const submitInlineAdd = async () => {
    if (isSaving) return;
    const title = inlineTitle.trim();
    if (!title) {
      toast('Task name is required', 'warning');
      return;
    }
    if (!inlineAssignee?.trim()) {
      toast('Assignee is required', 'warning');
      return;
    }
    const { projName, projId, taskListId, statusId } = inlineAdd;
    setIsSaving(true);
    try {
      if (inlineAssignee) localStorage.setItem('lastTaskAssignee', inlineAssignee);
      await api.post('/tasks', {
        title,
        status: statusId,
        projectName: projName || '',
        projectId: projId || null,
        taskListId: (taskListId && !String(taskListId).startsWith('gen_') && taskListId !== 'unassigned') ? taskListId : null,
        priority: inlinePriority || 'Medium',
        assignees: inlineAssignee || '',
        assignedDate: new Date().toISOString(),
        dueDate: inlineDueDate ? new Date(inlineDueDate).toISOString() : null,
        tag: '',
        taskType: inlineTaskType || 'Task',
        isBillable: false,
        description: '',
        createdBy: user?.fullName || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.name || user?.email || 'User'
      });
      const data = await api.get('/tasks?excludeArchived=true&compact=true');
      setTasks(data || []);
      toast('Task created successfully!', 'success');
      closeInlineAdd();
    } catch (err) {
      console.error('Inline add failed:', err);
    } finally {
      setIsSaving(false);
    }
  };

  const submitSubtask = async (parentTask) => {
    if (isSaving) return;
    const title = subtaskTitle.trim();
    if (!title) {
      toast('Subtask name is required', 'warning');
      return;
    }
    if (!subtaskAssignee?.trim()) {
      toast('Assignee is required', 'warning');
      return;
    }
    setIsSaving(true);
    try {
      await api.post('/tasks', {
        title,
        status: 'To Do',
        projectName: parentTask.projectName || '',
        projectId: parentTask.projectId || null,
        taskListId: parentTask.taskListId || null,
        priority: subtaskPriority || 'Medium',
        assignees: subtaskAssignee || '',
        assignedDate: new Date().toISOString(),
        dueDate: subtaskDueDate ? new Date(subtaskDueDate).toISOString() : null,
        tag: parentTask.tag || '',
        taskType: 'Task',
        isBillable: false,
        description: '',
        parentId: parentTask.id,
        createdBy: user?.fullName || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.name || user?.email || 'User'
      });
      const data = await api.get('/tasks?excludeArchived=true&compact=true');
      setTasks(data || []);
      setAddingSubtaskParentId(null);
      setSubtaskTitle('');
      setSubtaskAssignee('');
      setSubtaskDueDate('');
      setSubtaskPriority('Medium');
      toast('Subtask created successfully!', 'success');
    } catch (err) {
      console.error('Subtask add failed:', err);
      alert('Failed to create subtask: ' + err.message, 'error', 'Error');
    } finally {
      setIsSaving(false);
    }
  };

  const openTaskDetail = (task, editMode = false) => {
    setDrawerTask(task);
    setTaskDetailMode(editMode);
    setDrawerOpen(true);
    if (onTaskSelect) onTaskSelect(getDisplayId(task));
    if (task?.id) {
      api.get(`/tasks/${task.id}`)
        .then(fullTask => {
          if (fullTask) {
            setDrawerTask(prev => (prev && prev.id === fullTask.id ? { ...prev, ...fullTask } : prev));
          }
        })
        .catch(console.error);
    }
  };

  const handleDrop = async (e, colId) => {
    e.preventDefault();
    const id = dragId.current;
    if (id !== null) {
      const updateData = { status: colId };
      if (colId === 'Delivered') {
        const existingTask = tasks.find(t => t.id === id);
        if (existingTask && !existingTask.deliveredDate) {
          updateData.deliveredDate = new Date().toISOString();
        }
      }
      setTasks(ts => ts.map(t => t.id === id ? { ...t, ...updateData } : t));
      setDrawerTask(prev => (prev && prev.id === id ? { ...prev, ...updateData } : prev));
      window.dispatchEvent(new CustomEvent('taskUpdated', { detail: { id, ...updateData } }));
      try {
        await api.put(`/tasks/${id}`, updateData);
      } catch (error) {
        console.error('Update error:', error);
        fetchTasks();
      }
    }
    dragId.current = null;
    setDragOver(null);
  };

  const stopAutoScroll = () => {
    if (scrollInterval.current) {
      clearInterval(scrollInterval.current);
      scrollInterval.current = null;
    }
    autoScrollRef.current.speed = 0;
  };

  const handleBoardDragOver = (e) => {
    e.preventDefault();
    const board = e.currentTarget;
    autoScrollRef.current.boardEl = board;

    const rect = board.getBoundingClientRect();
    const x = e.clientX;
    const threshold = 100; // pixels from edge

    let speed = 0;
    if (x < rect.left + threshold) {
      const intensity = (rect.left + threshold - x) / threshold;
      speed = -15 * Math.min(intensity, 1.5);
    } else if (x > rect.right - threshold) {
      const intensity = (x - (rect.right - threshold)) / threshold;
      speed = 15 * Math.min(intensity, 1.5);
    }

    autoScrollRef.current.speed = speed;

    if (speed !== 0) {
      if (!scrollInterval.current) {
        scrollInterval.current = setInterval(() => {
          const { boardEl, speed: curSpeed } = autoScrollRef.current;
          if (boardEl && curSpeed !== 0) {
            boardEl.scrollLeft += curSpeed;
          }
        }, 16);
      }
    } else {
      stopAutoScroll();
    }
  };

  const handleBoardDragLeave = () => {
    stopAutoScroll();
  };

  const handleDragLeave = (e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) {
      setDragOver(null);
    }
  };

  const handleDragEnd = () => {
    dragId.current = null;
    setDragOver(null);
    stopAutoScroll();
    document.querySelectorAll('.task-card').forEach(el => el.classList.remove('dragging'));
  };

  const handleSaveTask = async (taskData, silent = false) => {
    if (taskData.status === 'Delivered' && (!taskData.deliveredDate || !taskData.deliveredDate.toString().trim())) {
      taskData.deliveredDate = new Date().toISOString();
    }
    if (!silent) setIsSaving(true);
    try {
      let savedTask = null;
      if (taskData.id) {
        setTasks(prevTasks => prevTasks.map(t => t.id === taskData.id ? { ...t, ...taskData } : t));
        setDrawerTask(prev => (prev && prev.id === taskData.id ? { ...prev, ...taskData } : prev));
        window.dispatchEvent(new CustomEvent('taskUpdated', { detail: taskData }));

        const updatedByName = user?.fullName || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.name || user?.email || 'User';
        savedTask = await api.put(`/tasks/${taskData.id}`, { ...taskData, updatedBy: updatedByName });
        if (savedTask) {
          const mergedTask = { ...taskData, ...savedTask };
          setTasks(prevTasks => prevTasks.map(t => t.id === mergedTask.id ? { ...t, ...mergedTask } : t));
          setDrawerTask(prev => (prev && prev.id === mergedTask.id ? { ...prev, ...mergedTask } : prev));
          window.dispatchEvent(new CustomEvent('taskUpdated', { detail: mergedTask }));
        }
        if (!silent) toast('Task updated successfully!', 'success');
      } else {
        if (taskData.assignees) localStorage.setItem('lastTaskAssignee', taskData.assignees);
        if (taskData.projectId) localStorage.setItem('lastTaskProjectId', taskData.projectId);
        if (taskData.projectName) localStorage.setItem('lastTaskProjectName', taskData.projectName);
        if (taskData.taskListId) localStorage.setItem('lastTaskTaskListId', taskData.taskListId);
        if (taskData.taskGroupName) localStorage.setItem('lastTaskTaskGroupName', taskData.taskGroupName);
        savedTask = await api.post('/tasks', taskData);
        if (savedTask) {
          if (savedTask.projectId) localStorage.setItem('lastTaskProjectId', savedTask.projectId);
          if (savedTask.projectName) localStorage.setItem('lastTaskProjectName', savedTask.projectName);
          if (savedTask.taskListId) localStorage.setItem('lastTaskTaskListId', savedTask.taskListId);
          if (savedTask.taskGroupName) localStorage.setItem('lastTaskTaskGroupName', savedTask.taskGroupName || '');
          setTasks(prevTasks => [savedTask, ...prevTasks]);
          window.dispatchEvent(new CustomEvent('taskUpdated', { detail: savedTask }));
        }
        toast('Task created successfully!', 'success');
      }
      if (!taskData.id) {
        api.get('/tasks?excludeArchived=true&compact=true').then(data => {
          if (data && Array.isArray(data)) {
            setTasks(prevTasks => {
              const prevMap = new Map(prevTasks.map(pt => [pt.id, pt]));
              return data.map(dt => {
                const pt = prevMap.get(dt.id);
                if (pt && pt.status !== dt.status) {
                  return { ...dt, status: pt.status };
                }
                return dt;
              });
            });
          }
        }).catch(console.error);
      }
      return savedTask;
    } catch (error) {
      console.error('Save error:', error);
      alert('Failed to save task: ' + error.message, 'error', 'Error');
    } finally {
      if (!silent) setIsSaving(false);
    }
  };

  const handleDeleteTask = async (id) => {
    setIsSaving(true);
    try {
      const targetTask = tasks.find(t => t.id === id);
      const prevSt = targetTask?.status && targetTask.status !== 'Archived' && targetTask.status !== 'Archive' ? targetTask.status : 'To Do';
      await api.put(`/tasks/${id}`, { status: 'Archived', previousStatus: prevSt });
      setTasks(prev => prev.filter(t => t.id !== id));
      toast('Task moved to Archive', 'success');
      fetchTasks();
    } catch (error) {
      console.error('Archive error:', error);
      alert('Failed to move task to Archive.', 'error', 'Error');
    } finally {
      setIsSaving(false);
    }
  };

  const getLastAssignee = (fallback) => {
    return localStorage.getItem('lastTaskAssignee') || fallback || '';
  };

  const openNewTask = (presetStatus = 'To Do', presetProject = '', presetProjectId = null, presetTaskListId = null, presetClientId = null) => {
    const cleanTLId = (presetTaskListId && !String(presetTaskListId).startsWith('gen_') && presetTaskListId !== 'unassigned') ? presetTaskListId : null;
    const cleanProjId = (presetProjectId && presetProjectId !== 'unassigned_proj' && !String(presetProjectId).startsWith('gen_')) ? presetProjectId : null;

    let initialAssignee = getLastAssignee(user?.id);
    if (cleanProjId) {
      const targetProj = taskProjects.find(p => p.id === cleanProjId);
      if (targetProj) {
        const memberTokens = (targetProj.members || '').split(',').map(m => m.trim().toLowerCase()).filter(Boolean);
        const isMember = memberTokens.includes((initialAssignee || '').toLowerCase()) || (user && user.id === initialAssignee && memberTokens.includes(user.id.toLowerCase()));
        if (!isMember) {
          initialAssignee = '';
        }
      }
    }

    setDrawerTask({
      status: presetStatus,
      projectName: presetProject,
      projectId: cleanProjId,
      taskListId: cleanTLId,
      clientId: presetClientId,
      priority: 'Medium',
      title: '',
      description: '',
      assignees: initialAssignee,
      isBillable: false,
      tag: 'Engineering',
      taskType: 'Task'
    });
    setTaskDetailMode(true);
    setDrawerOpen(true);
  };

  const handleCommonNewTask = () => {
    const lastProjectId = localStorage.getItem('lastTaskProjectId') || null;
    const lastProjectName = localStorage.getItem('lastTaskProjectName') || '';
    const lastTaskListId = localStorage.getItem('lastTaskTaskListId') || null;

    // Verify project exists in taskProjects
    const verifiedProject = lastProjectId
      ? taskProjects.find(p => p.id === lastProjectId)
      : (lastProjectName ? taskProjects.find(p => p.name?.toLowerCase() === lastProjectName.toLowerCase()) : null);

    const finalProjId = verifiedProject ? verifiedProject.id : null;
    const finalProjName = verifiedProject ? verifiedProject.name : '';

    // Verify task group belongs to project
    const verifiedTL = lastTaskListId ? taskListsData.find(tl => tl.id === lastTaskListId) : null;
    const finalTLId = (verifiedTL && (!finalProjId || verifiedTL.projectId === finalProjId)) ? verifiedTL.id : null;

    openNewTask('To Do', finalProjName, finalProjId, finalTLId, verifiedProject?.clientId || null);
  };

  const closeDrawer = () => {
    setDrawerOpen(false);
    setDrawerTask(null);
    if (onTaskSelect) onTaskSelect(null);
    
    const state = window.history.state;
    if (state && state.prevTab) {
      let targetUrl = `/${state.prevTab}`;
      if (state.prevTab === 'projects' && state.projectName) {
        targetUrl = `/projects/${state.projectName.replace(/ /g, '-')}`;
      } else if (state.prevTab === 'reports-status-based') {
        targetUrl = '/tasks-worklog';
      } else if (state.prevTab === 'reports') {
        targetUrl = '/tasks-delivery';
      } else if (state.prevTab === 'overview') {
        targetUrl = '/';
      }
      window.history.pushState(null, '', targetUrl);
      window.dispatchEvent(new Event('popstate'));
    } else {
      if (window.history.state && window.history.state.fromApp) {
        window.history.back();
      } else {
        window.history.pushState(null, '', '/tasks');
        window.dispatchEvent(new Event('popstate'));
      }
    }
  };

  const openInlineAdd = (proj, statusId, taskListId = null) => {
    let finalProjId = null;
    let finalProjName = '';
    if (taskListId) {
      if (String(taskListId).startsWith('gen_')) {
        const derivedProjId = taskListId.substring(4);
        const p = taskProjects.find(pr => pr.id === derivedProjId);
        if (p) {
          finalProjId = p.id;
          finalProjName = p.name;
        }
      } else {
        const list = taskListsData.find(l => l.id === taskListId);
        if (list && list.projectId) {
          const p = taskProjects.find(pr => pr.id === list.projectId);
          if (p) {
            finalProjId = p.id;
            finalProjName = p.name;
          }
        }
      }
    }
    setInlineAdd({ 
      proj: finalProjName || proj, 
      projName: finalProjName || proj, 
      projId: finalProjId, 
      taskListId, 
      statusId: statusId || 'To Do' 
    });
    setInlineTitle(''); setInlineAssignee(localStorage.getItem('lastTaskAssignee') || ''); setInlinePriority('Medium'); setInlineDueDate('');
    setTimeout(() => inlineInputRef.current?.focus(), 50);
  };

  const getTaskProjectId = (t) => {
    if (t.taskListId) {
      const list = taskListsData.find(l => l.id === t.taskListId);
      if (list && list.projectId) return list.projectId;
    }
    if (t.projectId) {
      const p = taskProjects.find(p => p.id === t.projectId);
      if (p) return p.id;
    }
    if (t.projectName) {
      const p = taskProjects.find(p => p.name === t.projectName);
      if (p) return p.id;
    }
    return null;
  };

  const getFilteredUsersForProject = (projId, currentAssigneeId = null) => {
    const activeListUsers = listUsers.filter(u => u.status !== 'Inactive');
    if (!projId) return activeListUsers;
    const project = taskProjects.find(p => p.id === projId);
    if (!project) return activeListUsers;
    const memberIds = (project.members || '').split(',').map(m => m.trim()).filter(Boolean);
    if (memberIds.length === 0) return [];
    
    const filtered = listUsers.filter(u => memberIds.includes(u.id) && u.status !== 'Inactive');
    if (currentAssigneeId) {
      const ids = currentAssigneeId.split(',').map(i => i.trim()).filter(Boolean);
      let list = [...filtered];
      ids.forEach(id => {
        if (!list.some(u => u.id === id)) {
          const extraUser = listUsers.find(u => u.id === id);
          if (extraUser) {
            list.push(extraUser);
          }
        }
      });
      return list;
    }
    return filtered;
  };

  const filteredTasks = tasks.filter(t => {
    if (t.status === 'Archived' || t.status === 'Archive') return false;

    // 0. Task Type filter based on subTab
    const type = t.taskType || 'Task';
    if (subTab === 'calls') {
      if (type !== 'calls/meetings') return false;
      const assigneesList = t.assignees ? t.assignees.split(',').map(a => a.trim().toLowerCase()) : [];
      const currentUserId = (user?.id || '').trim().toLowerCase();
      if (!currentUserId || !assigneesList.includes(currentUserId)) return false;
    } else if (subTab === 'recurring') {
      if (type !== 'Recurring Task' && !t.recurringTemplateId) return false;
    } else {
      if (type === 'calls/meetings') return false;
      if (type === 'Recurring Task' || t.recurringTemplateId) return false; // hide recurring templates and task instances from normal tabs
    }

    // 1. Type Filter
    if (filterType) {
      if (filterType === 'Task') {
        if (t.parentId || (t.taskType && t.taskType.toLowerCase() === 'bug')) return false;
      } else if (filterType === 'Sub Task') {
        if (!t.parentId) return false;
      } else if (filterType === 'Bug') {
        if (t.parentId || !t.taskType || t.taskType.toLowerCase() !== 'bug') return false;
      }
    }

    // 2. Project Filter
    if (subTab !== 'calls' && subTab !== 'recurring' && filterProjectName && t.projectName !== filterProjectName) {
      return false;
    }

    // 2. Date Filter
    if (subTab !== 'calls' && subTab !== 'recurring' && (filterFromDate || filterToDate)) {
      const getLocalDateStr = (dateStr) => {
        if (!dateStr) return null;
        const d = new Date(dateStr);
        if (isNaN(d.getTime())) return null;
        return d.toISOString().split('T')[0];
      };

      const matchRange = (dateStr) => {
        if (!dateStr) return false;
        const localStr = getLocalDateStr(dateStr);
        if (!localStr) return false;
        
        if (filterFromDate && localStr < filterFromDate) return false;
        if (filterToDate && localStr > filterToDate) return false;
        return true;
      };
      
      const hasMatch = matchRange(t.startDate) || matchRange(t.dueDate) || matchRange(t.deliveredDate);
      if (!hasMatch) return false;
    }

    // 3. User Permission / SubTab Filter
    if (hasAllAccess && subTab === 'all' && !assigneeFilter) return true;
    if (isTeamLeadOrAdmin && subTab === 'recurring' && recurringToggle === 'all' && !assigneeFilter) return true;
    
    // For 'my' tab, 'Self' level, or specified assigneeFilter:
    if (subTab === 'my' && myTasksToggle === 'created' && !assigneeFilter) {
      const currentUserName = (user?.fullName || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.name || '').trim().toLowerCase();
      const targetId = (user?.id || '').trim().toLowerCase();
      return t.creatorId?.toLowerCase() === targetId || (t.createdBy && t.createdBy.toLowerCase() === currentUserName);
    }

    const assignees = t.assignees ? t.assignees.split(',').map(a => a.trim().toLowerCase()) : [];
    const targetId = (assigneeFilter || user?.id || '').trim().toLowerCase();
    
    return assignees.includes(targetId);
  });

  const unreadRecurringCount = tasks.filter(t => {
    if (t.status === 'Archived' || t.status === 'Archive') return false;
    if (!t.recurringTemplateId) return false;
    const assigneesList = t.assignees ? t.assignees.split(',').map(a => a.trim().toLowerCase()) : [];
    const currentUserId = (user?.id || '').trim().toLowerCase();
    const isAssigned = currentUserId && assigneesList.includes(currentUserId);
    return isAssigned && !readRecurringTasks.includes(t.id);
  }).length;

  const pageTitle = subTab === 'my' ? '' : subTab === 'calls' ? 'Calls/Meeting' : subTab === 'recurring' ? `Recurring (${unreadRecurringCount})` : 'All Tasks';
  const showAssigneeCol = subTab === 'recurring' && isTeamLeadOrAdmin && recurringToggle === 'all';

  if (loading && tasks.length === 0) {
    return (
      <div className="loading-screen" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', background: '#f8fafc', flexDirection: 'column', gap: '1.2rem' }}>
        <div style={{ color: '#64748b', fontWeight: 600, fontSize: '0.95rem' }}>
          Loading tasks...
        </div>
      </div>
    );
  }

  const renderRecurringTable = (taskList, isTemplateList = false) => {
    if (taskList.length === 0) {
      return (
        <div style={{ padding: '2rem', textAlign: 'center', color: '#94a3b8', background: '#ffffff', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
          No tasks found.
        </div>
      );
    }
    return (
      <div className="cu-table-wrapper" style={{ border: '1px solid #e2e8f0', borderRadius: '12px', overflow: 'hidden', background: '#ffffff' }}>
        <div className="table-responsive">
          <table className="cu-table" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: '900px' }}>
            <thead>
              <tr className="cu-thead-row">
                <th className="cu-th cu-th-name">Name</th>
                <th className="cu-th cu-th-status" style={{ width: '120px' }}>Status</th>
                {showAssigneeCol && <th className="cu-th cu-th-assignee" style={{ width: '150px', textAlign: 'left' }}>Assignee</th>}
                <th className="cu-th cu-th-project" style={{ width: '150px', textAlign: 'left' }}>Project</th>
                {isTemplateList ? (
                  <th className="cu-th cu-th-frequency" style={{ width: '150px', textAlign: 'left' }}>Frequency</th>
                ) : (
                  <th className="cu-th cu-th-delivery" style={{ width: '150px', textAlign: 'left' }}>Due Date</th>
                )}
                <th className="cu-th cu-th-actions" style={{ width: '80px' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {taskList.flatMap(task => {
                const subTasks = subTasksByParentId.get(task.id) || [];
                const isExpanded = !!expandedSubtaskIds[task.id];
                const isAddingSubtask = addingSubtaskParentId === task.id;
                const relDate = formatRelativeDueDate(task.dueDate);
                const taskGroupName = task.taskListId ? (taskListsData.find(l => l.id === task.taskListId)?.name || '') : '';
                const meta = STATUS_HEADER_META[task.status || 'To Do'] || { bg: '#64748b', fg: '#ffffff', dotColor: '#94a3b8' };

                const parentRow = (
                  <tr key={task.id} className="cu-row" onClick={() => openTaskDetail(task, false)}>
                    <td className="cu-td cu-td-name">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flex: 1, minWidth: 0 }}>
                        <button
                          style={{ background: 'none', border: 'none', padding: '0.25rem', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', visibility: subTasks.length > 0 ? 'visible' : 'hidden' }}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSubtaskExpand(task.id);
                          }}
                          title={isExpanded ? "Collapse Subtasks" : "Expand Subtasks"}
                        >
                          <svg viewBox="0 0 10 6" width="8" height="8" fill="currentColor" style={{ transform: isExpanded ? "none" : "rotate(-90deg)", transition: "transform 0.15s", color: "#64748b" }}><path d="M0 0l5 6 5-6z"/></svg>
                        </button>
                        <div className="cu-name-content">
                          <TaskTitleTooltip text={`${getDisplayId(task)} ${task.title || 'Untitled Task'}`}>
                            <span className="cu-task-id-prefix">{getDisplayId(task)}</span><span className="cu-task-title">{task.title || 'Untitled Task'}</span>
                          </TaskTitleTooltip>
                          {taskGroupName && (
                            <div className="cu-mobile-task-sub">
                              <span className="cu-mobile-in-list">In {taskGroupName}</span>
                            </div>
                          )}
                        </div>
                        {subTasks.length > 0 && (
                          <span 
                            style={{ 
                              display: 'inline-flex', 
                              alignItems: 'center', 
                              gap: '4px', 
                              marginLeft: '8px', 
                              fontSize: '0.7rem', 
                              fontWeight: '700', 
                              color: '#2563eb', 
                              background: '#eff6ff', 
                              padding: '2px 6px', 
                              borderRadius: '4px',
                              border: '1px solid #bfdbfe',
                              cursor: 'pointer'
                            }}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleSubtaskExpand(task.id);
                            }}
                            title={`${subTasks.length} Subtasks`}
                          >
                            <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path><line x1="4" y1="22" x2="4" y2="15"></line></svg>
                            {subTasks.length}
                          </span>
                        )}
                        <button
                          className="cu-hover-subtask-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            setExpandedSubtaskIds(prev => ({ ...prev, [task.id]: true }));
                            setAddingSubtaskParentId(task.id);
                            setSubtaskTitle('');
                            setSubtaskAssignee('');
                            setSubtaskDueDate('');
                            setSubtaskPriority('Medium');
                          }}
                          title="Add Subtask"
                        >
                          <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                            <line x1="12" y1="5" x2="12" y2="19"></line>
                            <line x1="5" y1="12" x2="19" y2="12"></line>
                          </svg>
                        </button>
                      </div>
                    </td>
                    <td className="cu-td" style={{ fontSize: '0.82rem', fontWeight: '600', color: meta.bg }}>
                      {task.status || 'To Do'}
                    </td>
                    {showAssigneeCol && (
                      <td className="cu-td cu-td-assignee" style={{ textAlign: 'left' }} onClick={e => e.stopPropagation()}>
                        <div className="cu-inline-field-wrapper" style={{ cursor: canEditTask(task) ? 'pointer' : 'default' }}>
                          <select className="cu-inline-dropdown" value={task.assignees || ''} disabled={!canEditTask(task)} onChange={(e) => { e.stopPropagation(); const val = e.target.value; const updatedByName = user?.fullName || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.name || user?.email || 'User'; setTasks(ts => ts.map(t => t.id === task.id ? { ...t, assignees: val } : t)); api.put(`/tasks/${task.id}`, { assignees: val, updatedBy: updatedByName }).catch(console.error); }} style={{ cursor: canEditTask(task) ? 'pointer' : 'default' }}>
                            <option value="">Unassigned</option>
                            {getFilteredUsersForProject(getTaskProjectId(task), task.assignees).map(u => { const n = u.firstName || u.fullName?.split(' ')[0] || 'Unknown'; return <option key={u.id} value={u.id}>{n}</option>; })}
                          </select>
                        </div>
                      </td>
                    )}
                    <td className="cu-td cu-td-project" style={{ textAlign: 'left' }}>
                      {task.projectName ? (
                        <span className="cu-project-text">{task.projectName}</span>
                      ) : <span className="cu-empty-cell">-</span>}
                    </td>
                    {isTemplateList ? (
                      <td className="cu-td cu-td-frequency" style={{ textAlign: 'left' }}>
                        {task.recurrenceFrequency ? (
                          <span className="cu-project-badge" style={{ textTransform: 'capitalize', background: '#f1f5f9', color: '#475569', border: '1px solid #e2e8f0', fontWeight: '600' }}>
                            {task.recurrenceFrequency}
                          </span>
                        ) : <span className="cu-empty-cell">-</span>}
                      </td>
                    ) : (
                      <td className="cu-td cu-td-delivery" style={{ textAlign: 'left' }} onClick={e => e.stopPropagation()}>
                        <div className="cu-inline-field-wrapper cu-date-cell" style={{ cursor: canEditTask(task) ? 'pointer' : 'default' }}>
                          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke={task.status === 'Delivered' ? '#16a34a' : relDate?.isOverdue ? '#ea580c' : relDate?.isToday ? '#2563eb' : '#64748b'} strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                          <span className="cu-date-text" style={{ color: task.status === 'Delivered' ? '#16a34a' : relDate?.isOverdue ? '#ea580c' : relDate?.isToday ? '#2563eb' : '#475569' }}>{formatDDMonDate(task.dueDate)}</span>
                          <input type="date" className="cu-date-hidden-input" value={task.dueDate ? new Date(task.dueDate).toISOString().split('T')[0] : ''} disabled={!canEditTask(task)} onClick={(e) => { e.stopPropagation(); if (canEditTask(task)) { try { e.target.showPicker(); } catch (err) {} } }} onChange={(e) => { e.stopPropagation(); const val = e.target.value; const newDueDate = val ? new Date(val).toISOString() : null; setTasks(ts => ts.map(t => t.id === task.id ? { ...t, dueDate: newDueDate } : t)); api.put(`/tasks/${task.id}`, { dueDate: newDueDate }).catch(console.error); }} style={{ cursor: canEditTask(task) ? 'pointer' : 'default' }} />
                        </div>
                      </td>
                    )}
                    <td className="cu-td cu-td-actions" onClick={e => e.stopPropagation()}>
                      <div className="cu-row-actions">
                        <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                          <PriorityFlag priority={task.priority} />
                          {canEditTask(task) && (
                            <select
                              value={task.priority || 'Medium'}
                              onClick={e => e.stopPropagation()}
                              onChange={(e) => {
                                e.stopPropagation();
                                const newPriority = e.target.value;
                                const updatedByName = user?.fullName || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.name || user?.email || 'User';
                                setTasks(ts => ts.map(t => t.id === task.id ? { ...t, priority: newPriority } : t));
                                api.put(`/tasks/${task.id}`, { priority: newPriority, updatedBy: updatedByName }).catch(console.error);
                              }}
                              style={{
                                position: 'absolute',
                                top: 0,
                                left: 0,
                                width: '100%',
                                height: '100%',
                                opacity: 0,
                                cursor: 'pointer',
                                border: 'none',
                                outline: 'none'
                              }}
                            >
                              {Object.keys(PRIORITY_FLAGS).map(p => (
                                <option key={p} value={p}>{p}</option>
                              ))}
                            </select>
                          )}
                        </div>
                        {(getLevel('tasks', 'delete') === 'All' || (getLevel('tasks', 'delete') === 'Self' && ((user?.id && (task.assignees || '').toLowerCase().includes(user.id.toLowerCase())) || ((user?.fullName || user?.name) && (task.assignees || '').toLowerCase().includes((user?.fullName || user?.name).toLowerCase()))))) && (
                          <button className="cu-act-btn danger" onClick={(e) => { e.stopPropagation(); showConfirm('Delete this task?', () => handleDeleteTask(task.id), 'Delete Task'); }} title="Delete">
                            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );

                const rows = [parentRow];

                if (isExpanded) {
                  subTasks.forEach(sub => {
                    const subRelDate = formatRelativeDueDate(sub.dueDate);
                    const subMeta = STATUS_HEADER_META[sub.status || 'To Do'] || { bg: '#64748b', fg: '#ffffff', dotColor: '#94a3b8' };

                    rows.push(
                      <tr key={sub.id} className="cu-row subtask-row" onClick={() => openTaskDetail(sub, false)} style={{ background: '#f8fafc' }}>
                        <td className="cu-td cu-td-name" style={{ paddingLeft: '2.5rem' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: 0 }}>
                            <span style={{ color: '#cbd5e1', fontSize: '0.85rem', fontWeight: 'bold', userSelect: 'none' }}>└</span>
                            <TaskTitleTooltip text={`${getDisplayId(sub)} ${sub.title || 'Untitled Subtask'}`}>
                              <span className="cu-task-id-prefix">{getDisplayId(sub)}</span><span className="cu-task-title" style={{ color: '#475569', fontSize: '12px', fontWeight: 400 }}>{sub.title || 'Untitled Subtask'}</span>
                            </TaskTitleTooltip>
                          </div>
                        </td>
                        <td className="cu-td" style={{ fontSize: '12px', fontWeight: 400, color: subMeta.bg }}>
                          {sub.status || 'To Do'}
                        </td>
                        {showAssigneeCol && (
                          <td className="cu-td cu-td-assignee" style={{ textAlign: 'left' }} onClick={e => e.stopPropagation()}>
                            <div className="cu-inline-field-wrapper" style={{ cursor: canEditTask(sub) ? 'pointer' : 'default' }}>
                              <select className="cu-inline-dropdown" value={sub.assignees || ''} disabled={!canEditTask(sub)} onChange={(e) => { e.stopPropagation(); const val = e.target.value; const updatedByName = user?.fullName || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.name || user?.email || 'User'; setTasks(ts => ts.map(t => t.id === sub.id ? { ...t, assignees: val } : t)); api.put(`/tasks/${sub.id}`, { assignees: val, updatedBy: updatedByName }).catch(console.error); }} style={{ cursor: canEditTask(sub) ? 'pointer' : 'default' }}>
                                <option value="">Unassigned</option>
                                {getFilteredUsersForProject(getTaskProjectId(sub) || getTaskProjectId(task), sub.assignees).map(u => { const n = u.firstName || u.fullName?.split(' ')[0] || 'Unknown'; return <option key={u.id} value={u.id}>{n}</option>; })}
                              </select>
                            </div>
                          </td>
                        )}
                        <td className="cu-td cu-td-project" style={{ textAlign: 'left' }}>
                          {sub.projectName ? (
                            <span className="cu-project-text">{sub.projectName}</span>
                          ) : <span className="cu-empty-cell">-</span>}
                        </td>
                        {isTemplateList ? (
                          <td className="cu-td cu-td-frequency" style={{ textAlign: 'left' }}>
                            <span className="cu-empty-cell">-</span>
                          </td>
                        ) : (
                          <td className="cu-td cu-td-delivery" style={{ textAlign: 'left' }} onClick={e => e.stopPropagation()}>
                            <div className="cu-inline-field-wrapper cu-date-cell" style={{ cursor: canEditTask(sub) ? 'pointer' : 'default' }}>
                              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke={sub.status === 'Delivered' ? '#16a34a' : subRelDate?.isOverdue ? '#ea580c' : subRelDate?.isToday ? '#2563eb' : '#64748b'} strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                              <span className="cu-date-text" style={{ color: sub.status === 'Delivered' ? '#16a34a' : subRelDate?.isOverdue ? '#ea580c' : subRelDate?.isToday ? '#2563eb' : '#475569' }}>{formatDDMonDate(sub.dueDate)}</span>
                              <input type="date" className="cu-date-hidden-input" value={sub.dueDate ? new Date(sub.dueDate).toISOString().split('T')[0] : ''} disabled={!canEditTask(sub)} onClick={(e) => { e.stopPropagation(); if (canEditTask(sub)) { try { e.target.showPicker(); } catch (err) {} } }} onChange={(e) => { e.stopPropagation(); const val = e.target.value; const newDueDate = val ? new Date(val).toISOString() : null; setTasks(ts => ts.map(t => t.id === sub.id ? { ...t, dueDate: newDueDate } : t)); api.put(`/tasks/${sub.id}`, { dueDate: newDueDate }).catch(console.error); }} style={{ cursor: canEditTask(sub) ? 'pointer' : 'default' }} />
                            </div>
                          </td>
                        )}
                        <td className="cu-td cu-td-actions" onClick={e => e.stopPropagation()}>
                          <div className="cu-row-actions">
                            <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                              <PriorityFlag priority={sub.priority} />
                              {canEditTask(sub) && (
                                <select
                                  value={sub.priority || 'Medium'}
                                  onClick={e => e.stopPropagation()}
                                  onChange={(e) => {
                                    e.stopPropagation();
                                    const newPriority = e.target.value;
                                    const updatedByName = user?.fullName || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.name || user?.email || 'User';
                                    setTasks(ts => ts.map(t => t.id === sub.id ? { ...t, priority: newPriority } : t));
                                    api.put(`/tasks/${sub.id}`, { priority: newPriority, updatedBy: updatedByName }).catch(console.error);
                                  }}
                                  style={{
                                    position: 'absolute',
                                    top: 0,
                                    left: 0,
                                    width: '100%',
                                    height: '100%',
                                    opacity: 0,
                                    cursor: 'pointer',
                                    border: 'none',
                                    outline: 'none'
                                  }}
                                >
                                  {Object.keys(PRIORITY_FLAGS).map(p => (
                                    <option key={p} value={p}>{p}</option>
                                  ))}
                                </select>
                              )}
                            </div>
                            {(getLevel('tasks', 'delete') === 'All' || (getLevel('tasks', 'delete') === 'Self' && ((user?.id && (sub.assignees || '').toLowerCase().includes(user.id.toLowerCase())) || ((user?.fullName || user?.name) && (sub.assignees || '').toLowerCase().includes((user?.fullName || user?.name).toLowerCase()))))) && (
                              <button className="cu-act-btn danger" onClick={(e) => { e.stopPropagation(); showConfirm('Delete this subtask?', () => handleDeleteTask(sub.id), 'Delete Subtask'); }} title="Delete">
                                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  });
                }

                if (isAddingSubtask) {
                  rows.push(
                    <tr key={`add-sub-${task.id}`} className="cu-inline-row animate-fade-in" style={{ background: '#f8fafc' }}>
                      <td colSpan={showAssigneeCol ? 6 : 5} style={{ paddingLeft: '2.5rem' }}>
                        <div className="new-task-inline-bar" style={{ borderLeft: '2px solid #2563eb', paddingLeft: '8px' }}>
                          <div className="ntib-left">
                            <span className="ntib-dotted-circle"></span>
                            <input
                              type="text"
                              placeholder="Subtask Name or type '/' for commands"
                              value={subtaskTitle}
                              onChange={e => setSubtaskTitle(e.target.value)}
                              onKeyDown={e => { if (e.key === 'Enter' && !isSaving) submitSubtask(task); if (e.key === 'Escape') setAddingSubtaskParentId(null); }}
                              autoFocus
                              className="ntib-input"
                            />
                          </div>
                          <div className="ntib-right">
                            <div className="ntib-dropdown-wrapper">
                              <button type="button" className="ntib-btn-icon" title="Assignee">
                                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
                              </button>
                              <select className="ntib-hidden-select" value={subtaskAssignee} onChange={e => setSubtaskAssignee(e.target.value)}>
                                <option value="">Assignee</option>
                                {getFilteredUsersForProject(getTaskProjectId(task)).map(u => { const n = u.fullName || `${u.firstName||''} ${u.lastName||''}`.trim() || 'Unknown'; return <option key={u.id} value={u.id}>{n}</option>; })}
                              </select>
                              {subtaskAssignee && <span className="ntib-badge">{initials((listUsers.find(u => u.id === subtaskAssignee) || {}).fullName || subtaskAssignee)}</span>}
                            </div>
                            
                            <div className="ntib-dropdown-wrapper ntib-hide-mobile">
                              <button type="button" className="ntib-btn-icon" title="Due Date">
                                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                              </button>
                              <input type="date" className="ntib-hidden-date" value={subtaskDueDate} onChange={e => setSubtaskDueDate(e.target.value)} />
                              {subtaskDueDate && <span className="ntib-badge">{new Date(subtaskDueDate).toLocaleDateString(undefined, {month:'short', day:'numeric'})}</span>}
                            </div>
                            
                            <div className="ntib-dropdown-wrapper ntib-hide-mobile">
                              <button type="button" className="ntib-btn-icon" title="Priority">
                                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path><line x1="4" y1="22" x2="4" y2="15"></line></svg>
                              </button>
                              <select className="ntib-hidden-select" value={subtaskPriority} onChange={e => setSubtaskPriority(e.target.value)}>
                                {PRIORITIES.map(p => <option key={p} value={p}>{p} Priority</option>)}
                              </select>
                              {subtaskPriority && <span className="ntib-badge priority-color">{subtaskPriority}</span>}
                            </div>
                            
                            <button type="button" className="ntib-cancel-btn" onClick={() => setAddingSubtaskParentId(null)}>Cancel</button>
                            <button type="button" className="ntib-save-btn" disabled={isSaving} onClick={() => submitSubtask(task)}>{isSaving ? 'Saving...' : 'Save ↵'}</button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                }

                return rows;
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  return (
    <div className="tasks-3col-layout">


      {/* Ã¢â€¢ÂÃ¢â€¢Â MAIN CONTENT Ã¢â€¢ÂÃ¢â€¢Â */}
      <div className={`tasks-main-content ${viewMode === 'kanban' || viewMode === 'schedule' ? 'kanban-mode-active' : ''}`}>
      <div className={`kanban-root ${viewMode === 'kanban' || viewMode === 'schedule' ? 'kanban-scroll-layout' : ''}`} onDragEnd={handleDragEnd}>
      {!assigneeFilter && (
        <div className="saas-tabs" style={{ marginBottom: '1.5rem', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', gap: '2rem' }}>
            <button 
              className={`saas-tab ${subTab === 'my' ? 'active' : ''}`} 
              onClick={() => {
                setSubTab('my');
                setMyTasksToggle('assigned');
                setAssigneeFilter(null);
                if (onClearAssigneeFilter) onClearAssigneeFilter();
                setFilterProjectName('');
                setFilterType('');
                setFilterFromDate('');
                setFilterToDate('');
              }}
            >
              My Tasks
            </button>
            {hasAllAccess && (
              <button 
                className={`saas-tab ${subTab === 'all' ? 'active' : ''}`} 
                onClick={() => {
                  setSubTab('all');
                  setMyTasksToggle('assigned');
                  setAssigneeFilter(null);
                  if (onClearAssigneeFilter) onClearAssigneeFilter();
                  setFilterProjectName('');
                  setFilterType('');
                  setFilterFromDate('');
                  setFilterToDate('');
                }}
              >
                All Tasks
              </button>
            )}
            <button 
              className={`saas-tab ${subTab === 'calls' ? 'active' : ''}`} 
              onClick={() => {
                setSubTab('calls');
                setMyTasksToggle('assigned');
                setAssigneeFilter(null);
                if (onClearAssigneeFilter) onClearAssigneeFilter();
                setFilterProjectName('');
                setFilterType('');
                setFilterFromDate('');
                setFilterToDate('');
              }}
            >
              Calls/Meeting
            </button>
            <button 
              className={`saas-tab ${subTab === 'recurring' ? 'active' : ''}`} 
              onClick={() => {
                setSubTab('recurring');
                setMyTasksToggle('assigned');
                setRecurringToggle('my');
                setAssigneeFilter(null);
                if (onClearAssigneeFilter) onClearAssigneeFilter();
                setFilterProjectName('');
                setFilterType('');
                setFilterFromDate('');
                setFilterToDate('');
                api.post('/tasks/check-recurring').then(() => {
                  fetchTasks();
                }).catch(() => {});
              }}
            >
              Recurring ({unreadRecurringCount})
            </button>
          </div>
          {subTab !== 'calls' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', marginBottom: '8px' }}>
              <div className="view-toggle view-toggle-desktop" style={{ marginBottom: 0 }}>
                <button className={viewMode === 'list' ? 'active' : ''} onClick={() => setViewMode('list')}>List</button>
                <button className={viewMode === 'kanban' ? 'active' : ''} onClick={() => setViewMode('kanban')}>Kanban</button>
              </div>
              {can('tasks', 'create') && (
                <button
                  className="kanban-new-btn"
                  title="Create New Task"
                  style={{
                    padding: '0.35rem 0.85rem',
                    borderRadius: '8px',
                    fontSize: '0.8rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.25rem',
                    boxShadow: 'none',
                    fontWeight: 600,
                    cursor: 'pointer',
                    height: '28px'
                  }}
                  onClick={handleCommonNewTask}
                >
                  New
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {assigneeFilter && (
        <div style={{ 
          display: 'flex', 
          alignItems: 'center', 
          gap: '0.6rem', 
          background: '#eff6ff', 
          border: '1px solid #bfdbfe', 
          padding: '0.4rem 0.85rem', 
          borderRadius: '8px', 
          fontSize: '0.85rem', 
          color: '#1d4ed8', 
          fontWeight: 600, 
          marginBottom: '1rem', 
          width: 'fit-content' 
        }}>
          <span>Viewing tasks for: <strong>{listUsers.find(u => u.id === assigneeFilter)?.fullName || assigneeFilter}</strong></span>
          <button 
            style={{ 
              background: '#dbeafe', 
              border: 'none', 
              color: '#1d4ed8', 
              cursor: 'pointer', 
              fontWeight: '700', 
              borderRadius: '50%', 
              width: '18px', 
              height: '18px', 
              display: 'flex', 
              alignItems: 'center', 
              justifyContent: 'center',
              fontSize: '0.75rem',
              padding: 0
            }} 
            onClick={() => { 
              setAssigneeFilter(null); 
              if (onCancelAssigneeFilter) {
                onCancelAssigneeFilter();
              } else if (onClearAssigneeFilter) {
                onClearAssigneeFilter();
              }
            }}
            title="Clear employee filter"
          >
            ✕
          </button>
        </div>
      )}



      {/* ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ Header ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ */}
      <div className="kanban-header">
        <div className="kanban-header-left">
          {subTab === 'recurring' && isTeamLeadOrAdmin && (
            <div className="filter-group-toggle" style={{ display: 'flex', alignItems: 'center' }}>
              <div className="view-toggle">
                <button 
                  className={recurringToggle === 'my' ? 'active' : ''} 
                  onClick={() => setRecurringToggle('my')}
                >
                  My
                </button>
                <button 
                  className={recurringToggle === 'all' ? 'active' : ''} 
                  onClick={() => setRecurringToggle('all')}
                >
                  All
                </button>
              </div>
            </div>
          )}
          {subTab === 'my' && (
            <div className="filter-group-toggle" style={{ display: 'flex', alignItems: 'center' }}>
              <div className="view-toggle">
                <button 
                  className={myTasksToggle === 'assigned' ? 'active' : ''} 
                  onClick={() => setMyTasksToggle('assigned')}
                  style={{ whiteSpace: 'nowrap' }}
                >
                  Assigned to me
                </button>
                <button 
                  className={myTasksToggle === 'created' ? 'active' : ''} 
                  onClick={() => setMyTasksToggle('created')}
                  style={{ whiteSpace: 'nowrap' }}
                >
                  Created by me
                </button>
              </div>
            </div>
          )}
        </div>
        <div className="kanban-controls">
          {subTab !== 'calls' && (
            <div className="tasks-filter-row">
              {subTab !== 'recurring' && (
                <div className="filter-group-type">
                  <label style={{ fontSize: '12px', fontWeight: 400, color: '#64748b', whiteSpace: 'nowrap' }}>Type</label>
                  <select 
                    value={filterType} 
                    onChange={e => setFilterType(e.target.value)}
                    style={{ padding: '0.4rem 0.75rem', borderRadius: '6px', border: '1px solid #e2e8f0', fontSize: '12px', fontWeight: 400, color: '#475569', background: '#f8fafc', outline: 'none', cursor: 'pointer' }}
                  >
                    <option value="">All Types</option>
                    <option value="Task">Task</option>
                    <option value="Sub Task">Sub Task</option>
                    <option value="Bug">Bug</option>
                  </select>
                </div>
              )}
              <div className="filter-group-project" ref={projectDropdownRef} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', position: 'relative' }}>
                <label style={{ fontSize: '12px', fontWeight: 400, color: '#64748b', whiteSpace: 'nowrap' }}>Projects</label>
                <div style={{ position: 'relative', display: 'inline-block' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setProjectDropdownOpen(!projectDropdownOpen);
                      setProjectSearchTerm('');
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '0.4rem 0.75rem',
                      borderRadius: '6px',
                      border: '1px solid #e2e8f0',
                      fontSize: '12px',
                      fontWeight: 400,
                      color: '#475569',
                      background: '#f8fafc',
                      outline: 'none',
                      cursor: 'pointer',
                      minWidth: '150px',
                      maxWidth: '220px',
                      textAlign: 'left',
                      height: '35px',
                      boxSizing: 'border-box'
                    }}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginRight: '0.5rem', flex: 1 }}>
                      {filterProjectName || 'All Projects'}
                    </span>
                    <span style={{ color: '#94a3b8', fontSize: '0.6rem', flexShrink: 0 }}>▼</span>
                  </button>

                  {projectDropdownOpen && (
                    <div
                      style={{
                        position: 'absolute',
                        top: '100%',
                        left: 0,
                        zIndex: 9999,
                        minWidth: '220px',
                        maxHeight: '260px',
                        background: '#ffffff',
                        border: '1px solid #cbd5e1',
                        borderRadius: '8px',
                        boxShadow: '0 4px 6px -1px rgba(0,0,0,0.1), 0 2px 4px -1px rgba(0,0,0,0.06)',
                        marginTop: '4px',
                        padding: '4px',
                        display: 'flex',
                        flexDirection: 'column'
                      }}
                    >
                      {/* Search box */}
                      <div style={{ padding: '4px', borderBottom: '1px solid #f1f5f9', marginBottom: '4px' }}>
                        <input
                          type="text"
                          placeholder="Search project..."
                          value={projectSearchTerm}
                          onChange={e => setProjectSearchTerm(e.target.value)}
                          autoFocus
                          style={{
                            width: '100%',
                            padding: '0.4rem 0.6rem',
                            borderRadius: '4px',
                            border: '1px solid #cbd5e1',
                            fontSize: '0.8rem',
                            outline: 'none',
                            boxSizing: 'border-box'
                          }}
                        />
                      </div>

                      {/* List options */}
                      <div style={{ overflowY: 'auto', flex: 1 }}>
                        <div
                          className="project-dropdown-item"
                          onClick={() => {
                            setFilterProjectName('');
                            setProjectDropdownOpen(false);
                            setProjectSearchTerm('');
                          }}
                          style={{
                            padding: '0.4rem 0.75rem',
                            fontSize: '0.85rem',
                            color: filterProjectName === '' ? '#2563eb' : '#475569',
                            fontWeight: filterProjectName === '' ? 600 : 'normal',
                            background: filterProjectName === '' ? '#eff6ff' : 'transparent',
                            cursor: 'pointer',
                            borderRadius: '4px'
                          }}
                        >
                          All Projects
                        </div>
                        {taskProjects
                          .slice()
                          .sort((a, b) => a.name.localeCompare(b.name))
                          .filter(p => p.name.toLowerCase().includes(projectSearchTerm.toLowerCase()))
                          .map(p => (
                            <div
                              key={p.id}
                              className="project-dropdown-item"
                              onClick={() => {
                                setFilterProjectName(p.name);
                                setProjectDropdownOpen(false);
                                setProjectSearchTerm('');
                              }}
                              style={{
                                padding: '0.4rem 0.75rem',
                                fontSize: '0.85rem',
                                color: filterProjectName === p.name ? '#2563eb' : '#475569',
                                fontWeight: filterProjectName === p.name ? 600 : 'normal',
                                background: filterProjectName === p.name ? '#eff6ff' : 'transparent',
                                cursor: 'pointer',
                                borderRadius: '4px',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap'
                              }}
                              title={p.name}
                            >
                              {p.name}
                            </div>
                          ))}
                        {taskProjects.filter(p => p.name.toLowerCase().includes(projectSearchTerm.toLowerCase())).length === 0 && (
                          <div style={{ padding: '0.5rem 0.75rem', fontSize: '0.8rem', color: '#94a3b8', textAlign: 'center' }}>
                            No projects found
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
              <div className="filter-group-date">
                <span style={{ fontSize: '12px', fontWeight: 400, color: '#64748b', whiteSpace: 'nowrap' }}>From</span>
                <input 
                  type={filterFromDate ? "date" : "text"} 
                  placeholder="Date"
                  value={filterFromDate} 
                  onFocus={(e) => { 
                    e.target.type = 'date'; 
                    if (!filterFromDate) {
                      const today = new Date();
                      const yyyy = today.getFullYear();
                      const mm = String(today.getMonth() + 1).padStart(2, '0');
                      const dd = String(today.getDate()).padStart(2, '0');
                      setFilterFromDate(`${yyyy}-${mm}-${dd}`);
                    }
                  }}
                  onBlur={(e) => { if (!e.target.value) e.target.type = 'text'; }}
                  onChange={e => setFilterFromDate(e.target.value)}
                  title="From date filter"
                  style={{ padding: '0.4rem 0.75rem', borderRadius: '6px', border: '1px solid #e2e8f0', fontSize: '12px', fontWeight: 400, color: '#475569', background: '#f8fafc', outline: 'none', cursor: 'pointer' }}
                />
                <span style={{ fontSize: '12px', fontWeight: 400, color: '#64748b', whiteSpace: 'nowrap' }}>To</span>
                <input 
                  type={filterToDate ? "date" : "text"} 
                  placeholder="Date"
                  value={filterToDate} 
                  onFocus={(e) => { 
                    e.target.type = 'date'; 
                    if (!filterToDate) {
                      const today = new Date();
                      const yyyy = today.getFullYear();
                      const mm = String(today.getMonth() + 1).padStart(2, '0');
                      const dd = String(today.getDate()).padStart(2, '0');
                      setFilterToDate(`${yyyy}-${mm}-${dd}`);
                    }
                  }}
                  onBlur={(e) => { if (!e.target.value) e.target.type = 'text'; }}
                  onChange={e => setFilterToDate(e.target.value)}
                  title="To date filter"
                  style={{ padding: '0.4rem 0.75rem', borderRadius: '6px', border: '1px solid #e2e8f0', fontSize: '12px', fontWeight: 400, color: '#475569', background: '#f8fafc', outline: 'none', cursor: 'pointer' }}
                />
                {(filterProjectName || filterType || filterFromDate || filterToDate) && (
                  <button 
                    onClick={() => { setFilterProjectName(''); setFilterType(''); setFilterFromDate(''); setFilterToDate(''); }}
                    style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600 }}
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          )}
          {subTab !== 'calls' && (
            <div className="view-toggle view-toggle-mobile">
              <button className={viewMode === 'list' ? 'active' : ''} onClick={() => setViewMode('list')}>List</button>
              <button className={viewMode === 'kanban' ? 'active' : ''} onClick={() => setViewMode('kanban')}>Kanban</button>
            </div>
          )}



        </div>
      </div>



      {/* ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ Views ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ */}
      {viewMode === 'schedule' && (() => {
        const today = new Date();
        today.setHours(0,0,0,0);

        const backlogTasks = [];
        const todayTasks = [];
        const upcomingTasks = [];

        filteredTasks.forEach(task => {
          const category = categorizeTask(task, today);
          if (category === 'today') {
            todayTasks.push(task);
          } else if (category === 'upcoming') {
            upcomingTasks.push(task);
          } else {
            backlogTasks.push(task);
          }
        });

        const handleScheduleDrop = async (e, category) => {
          e.preventDefault();
          const id = dragId.current;
          if (id !== null) {
            const todayStr = getLocalDateString(new Date());
            const tomorrow = new Date();
            tomorrow.setDate(tomorrow.getDate() + 1);
            const tomorrowStr = getLocalDateString(tomorrow);

            let updateData = {};
            if (category === 'backlog') {
              updateData = { startDate: null, dueDate: null };
            } else if (category === 'today') {
              updateData = { startDate: new Date(todayStr).toISOString() };
              const t = tasks.find(x => x.id === id);
              if (t && t.dueDate) {
                const due = parseDate(t.dueDate);
                const todayVal = new Date();
                if (due && compareLocalDays(due, todayVal) < 0) {
                  updateData.dueDate = new Date(todayStr).toISOString();
                }
              }
            } else if (category === 'upcoming') {
              updateData = { startDate: new Date(tomorrowStr).toISOString() };
            }

            setTasks(ts => ts.map(t => t.id === id ? { ...t, ...updateData } : t));
            try {
              await api.put(`/tasks/${id}`, updateData);
            } catch (error) {
              console.error('Schedule update error:', error);
              fetchTasks();
            }
          }
          dragId.current = null;
          setDragOver(null);
        };

        const scheduleColumns = [
          {
            id: 'backlog',
            title: 'Backlog Tasks',
            tasks: backlogTasks,
            colorMeta: { bg: '#fff7ed', fg: '#c2410c', dotColor: '#ea580c' },
            onAddTask: () => {
              const projName = filterProjectName || '';
              const proj = projName ? taskProjects.find(p => p.name === projName) : null;
              openNewTask('To Do', projName, proj?.id || null);
            }
          },
          {
            id: 'today',
            title: "Today's Tasks",
            tasks: todayTasks,
            colorMeta: { bg: '#eff6ff', fg: '#1d4ed8', dotColor: '#3b82f6' },
            onAddTask: () => {
              const todayStr = getLocalDateString(new Date());
              const projName = filterProjectName || '';
              const proj = projName ? taskProjects.find(p => p.name === projName) : null;
              setDrawerTask({
                status: 'To Do',
                projectName: projName,
                projectId: proj?.id || null,
                priority: 'Medium',
                title: '',
                description: '',
                assignees: getLastAssignee(''),
                isBillable: false,
                tag: 'Engineering',
                taskType: 'Feature',
                startDate: new Date(todayStr).toISOString(),
                dueDate: new Date(todayStr).toISOString()
              });
              setTaskDetailMode(true);
              setDrawerOpen(true);
            }
          },
          {
            id: 'upcoming',
            title: 'Upcoming Tasks',
            tasks: upcomingTasks,
            colorMeta: { bg: '#f5f3ff', fg: '#6d28d9', dotColor: '#8b5cf6' },
            onAddTask: () => {
              const tomorrow = new Date();
              tomorrow.setDate(tomorrow.getDate() + 1);
              const tomorrowStr = getLocalDateString(tomorrow);
              const projName = filterProjectName || '';
              const proj = projName ? taskProjects.find(p => p.name === projName) : null;
              setDrawerTask({
                status: 'To Do',
                projectName: projName,
                projectId: proj?.id || null,
                priority: 'Medium',
                title: '',
                description: '',
                assignees: getLastAssignee(''),
                isBillable: false,
                tag: 'Engineering',
                taskType: 'Feature',
                startDate: new Date(tomorrowStr).toISOString()
              });
              setTaskDetailMode(true);
              setDrawerOpen(true);
            }
          }
        ];

        return (
          <div className="kanban-board schedule-board" onDragOver={handleBoardDragOver} onDragLeave={handleBoardDragLeave}>
            {scheduleColumns.map(col => (
              <ScheduleColumn
                key={col.id}
                title={col.title}
                count={col.tasks.length}
                tasks={col.tasks}
                onDragStart={handleDragStart}
                onDrop={e => handleScheduleDrop(e, col.id)}
                onDragOver={e => handleDragOver(e, col.id)}
                onDragLeave={handleDragLeave}
                isDragOver={dragOver === col.id}
                onTaskClick={openTaskDetail}
                onDelete={handleDeleteTask}
                currentUser={user}
                listUsers={listUsers}
                onAddTaskClick={col.onAddTask}
                colorMeta={col.colorMeta}
                showAdd={false}
              />
            ))}
          </div>
        );
      })()}

      {/* ── Views ── */}
      {viewMode === 'kanban' && (
        <div className="kanban-board" onDragOver={handleBoardDragOver} onDragLeave={handleBoardDragLeave}>
          {COLUMNS.map(col => (
            <KanbanColumn
              key={col.id}
              col={col}
              tasks={filteredTasks.filter(t => t.status === col.id)}
              onDragStart={handleDragStart}
              onDrop={e => handleDrop(e, col.id)}
              onDragOver={e => handleDragOver(e, col.id)}
              onDragLeave={handleDragLeave}
              isDragOver={dragOver === col.id}
              onTaskClick={openTaskDetail}
              onDelete={handleDeleteTask}
              currentUser={user}
              listUsers={listUsers}
              onAddTaskClick={(statusId) => {
                const projName = filterProjectName || '';
                const proj = projName ? taskProjects.find(p => p.name === projName) : null;
                openNewTask(statusId, projName, proj?.id || null);
              }}
              showAdd={false}
            />

          ))}
        </div>

      )}

      {viewMode === 'list' && (() => {
        if (subTab === 'recurring') {
          return (
            <div className="recurring-custom-lists" style={{ display: 'flex', flexDirection: 'column', gap: '2rem', padding: '1rem 0' }}>
              {/* Heading 1: Tasks */}
              <div className="recurring-group-section">
                <h3 style={{ margin: '0px 0px 1rem', fontSize: '12px', fontWeight: 600, color: '#0f172a' }}>Tasks</h3>
                {renderRecurringTable(filteredTasks.filter(t => t.taskType !== 'Recurring Task'))}
              </div>

              {/* Heading 2: Templates */}
              <div className="recurring-group-section">
                <h3 style={{ margin: '0px 0px 1rem', fontSize: '12px', fontWeight: 600, color: '#0f172a' }}>Templates</h3>
                {renderRecurringTable(filteredTasks.filter(t => t.taskType === 'Recurring Task'), true)}
              </div>
            </div>
          );
        }

        if (subTab === 'calls') {
          // Group by project
          const projectGroupsMap = {};
          
          taskProjects.forEach(proj => {
            projectGroupsMap[proj.id] = {
              id: proj.id,
              name: proj.name,
              tasks: []
            };
          });
          
          projectGroupsMap['unassigned_proj'] = {
            id: 'unassigned_proj',
            name: 'General / No Project',
            tasks: []
          };

          filteredTasks.forEach(task => {
            const projId = getTaskProjectId(task);
            if (projId && projectGroupsMap[projId]) {
              projectGroupsMap[projId].tasks.push(task);
            } else {
              projectGroupsMap['unassigned_proj'].tasks.push(task);
            }
          });

          let finalProjectGroups = Object.values(projectGroupsMap)
            .filter(projGroup => projGroup.tasks.length > 0);

          // Sort project groups: alphabetically by project name, with "General / No Project" at the end
          finalProjectGroups.sort((a, b) => {
            if (a.id === 'unassigned_proj') return 1;
            if (b.id === 'unassigned_proj') return -1;
            return a.name.localeCompare(b.name);
          });

          // Sort tasks within each project group by due date
          finalProjectGroups.forEach(projGroup => {
            projGroup.tasks.sort((a, b) => {
              if (!a.dueDate) return 1;
              if (!b.dueDate) return -1;
              return new Date(a.dueDate) - new Date(b.dueDate);
            });
          });

          const hasActiveFilter = !!(filterProjectName || filterFromDate || filterToDate || assigneeFilter);
          
          return (
            <>
              {/* Desktop view */}
              {!isMobileViewport && (
              <div className="cu-list-root all-tasks-list">
                {finalProjectGroups.length === 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '4rem 2rem', color: '#94a3b8' }}>
                    <svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="#cbd5e1" strokeWidth="1.5" style={{ marginBottom: '1rem' }}>
                      <rect x="3" y="3" width="18" height="18" rx="3"/>
                      <line x1="8" y1="8" x2="16" y2="8"/>
                      <line x1="8" y1="12" x2="14" y2="12"/>
                    </svg>
                    <p style={{ fontSize: '0.95rem', fontWeight: 600, color: '#64748b', marginBottom: '0.25rem' }}>
                      {hasActiveFilter ? 'No calls/meetings found' : 'No calls/meetings yet'}
                    </p>
                    <p style={{ fontSize: '0.82rem', color: '#94a3b8', marginBottom: '0.5rem' }}>
                      {hasActiveFilter ? 'Try adjusting your filters' : 'Create your first call/meeting to get started'}
                    </p>
                    {!hasActiveFilter && can('tasks', 'create') && (
                      <button
                        onClick={() => {
                          setDrawerTask({
                            status: 'To Do',
                            projectName: filterProjectName || '',
                            projectId: filterProjectName ? taskProjects.find(p => p.name === filterProjectName)?.id || null : null,
                            priority: 'Medium',
                            title: '',
                            description: '',
                            assignees: getLastAssignee(user?.id),
                            isBillable: false,
                            tag: 'Engineering',
                            taskType: 'calls/meetings'
                          });
                          setTaskDetailMode(true);
                          setDrawerOpen(true);
                        }}
                        className="calls-add-btn"
                      >
                        <span className="calls-add-btn-desktop">+ Add Calls/Meeting</span>
                        <span className="calls-add-btn-mobile">+ Calls/Meeting</span>
                      </button>
                    )}
                  </div>
                )}
                {finalProjectGroups.length > 0 && finalProjectGroups.map(projGroup => (
                  <div key={projGroup.id} className="project-group-container" style={{ marginBottom: '2.5rem' }}>
                    {/* Project Group Header */}
                    <div className="project-group-header" style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '0.65rem 1rem',
                      background: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      borderRadius: '8px',
                      marginBottom: '0.75rem',
                      boxShadow: '0 1px 2px rgba(0,0,0,0.02)'
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="#475569" strokeWidth="2.5" style={{ flexShrink: 0 }}>
                          <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
                        </svg>
                        <span style={{
                          fontWeight: 600,
                          fontSize: '12px',
                          color: '#334155',
                          letterSpacing: '0.5px'
                        }}>
                          {projGroup.name}
                        </span>
                        <span style={{
                          background: '#e2e8f0',
                          color: '#475569',
                          padding: '0.1rem 0.45rem',
                          borderRadius: '5px',
                          fontSize: '12px',
                          fontWeight: 400
                        }}>
                          {projGroup.tasks.length} {projGroup.tasks.length === 1 ? 'Call/Meeting' : 'Calls/Meetings'}
                        </span>
                      </div>
                      {can('tasks', 'create') && (
                        <button className="kanban-new-btn" title="Create New Call/Meeting"
                          style={{ padding: '0.35rem 0.75rem', borderRadius: '8px', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.25rem', boxShadow: 'none', width: 'auto', flexShrink: 0 }}
                          onClick={(e) => {
                            e.stopPropagation();
                            let projId = projGroup.id !== 'unassigned_proj' ? projGroup.id : null;
                            let projName = projGroup.id !== 'unassigned_proj' ? projGroup.name : '';
                            let clientId = null;
                            if (projId) {
                              const p = taskProjects.find(pr => pr.id === projId);
                              if (p) clientId = p.clientId;
                            }
                            setDrawerTask({
                              status: 'To Do',
                              projectName: projName,
                              projectId: projId,
                              priority: 'Medium',
                              title: '',
                              description: '',
                              assignees: getLastAssignee(user?.id),
                              isBillable: false,
                              tag: 'Engineering',
                              taskType: 'calls/meetings',
                              clientId
                            });
                            setTaskDetailMode(true);
                            setDrawerOpen(true);
                          }}>
                          New
                        </button>
                      )}
                    </div>

                    <div className="cu-table-wrapper">
                      <div className="table-responsive">
                        <table className="cu-table">
                          <thead>
                            <tr className="cu-thead-row">
                              <th className="cu-th cu-th-name">Name</th>
                              <th className="cu-th cu-th-actions"></th>
                            </tr>
                          </thead>
                          <tbody>
                            {projGroup.tasks.map(task => {
                              return (
                                <tr key={task.id} className="cu-row" onClick={() => openTaskDetail(task, false)}>
                                  <td className="cu-td cu-td-name">
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flex: 1, minWidth: 0 }}>
                                      <TaskTitleTooltip text={`${getDisplayId(task)} ${task.title || 'Untitled Task'}`}>
                                        <span className="cu-task-id-prefix">{getDisplayId(task)}</span>
                                        <span className="cu-task-title">{task.title || 'Untitled Task'}</span>
                                      </TaskTitleTooltip>
                                    </div>
                                  </td>
                                  <td className="cu-td cu-td-actions" onClick={e => e.stopPropagation()}>
                                    <div className="cu-row-actions">
                                      {(getLevel('tasks', 'delete') === 'All' || (getLevel('tasks', 'delete') === 'Self' && ((user?.id && (task.assignees || '').toLowerCase().includes(user.id.toLowerCase())) || ((user?.fullName || user?.name) && (task.assignees || '').toLowerCase().includes((user?.fullName || user?.name).toLowerCase()))))) && (
                                        <button className="cu-act-btn danger" onClick={(e) => { e.stopPropagation(); showConfirm('Delete this task?', () => handleDeleteTask(task.id), 'Delete Task'); }} title="Delete">
                                          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              )}

              {/* Mobile view grouped by project and status, matching All Tasks mobile UI */}
              {isMobileViewport && (
              <div className="cu-mobile-alltasks-list" style={{ padding: '0.5rem 0' }}>
                {finalProjectGroups.length === 0 && (
                  <div className="cu-mob-empty-state">
                    <svg viewBox="0 0 24 24" width="38" height="38" fill="none" stroke="#cbd5e1" strokeWidth="1.5" style={{ marginBottom: '0.75rem' }}>
                      <rect x="3" y="3" width="18" height="18" rx="3"/><line x1="8" y1="8" x2="16" y2="8"/><line x1="8" y1="12" x2="14" y2="12"/>
                    </svg>
                    <p className="cu-mob-empty-title">
                      {hasActiveFilter ? 'No calls/meetings found' : 'No calls/meetings yet'}
                    </p>
                    <p className="cu-mob-empty-sub">
                      {hasActiveFilter ? 'Try adjusting your filters' : 'Create your first call/meeting to get started'}
                    </p>
                  </div>
                )}
                {(() => {
                  let firstKey = finalProjectGroups[0]?.id || null;

                  return finalProjectGroups.map(projGroup => {
                    const key = projGroup.id;
                    const isMobCollapsed = expandedMobileStatusKey === '__first__'
                      ? key !== firstKey
                      : expandedMobileStatusKey !== key;

                    return (
                      <div key={projGroup.id} className="cu-mob-proj-section" style={{ background: '#ffffff', borderRadius: '12px', border: '1px solid #e2e8f0', padding: '0.5rem', marginBottom: '1.5rem', boxShadow: '0 1px 3px rgba(0,0,0,0.02)' }}>
                        <div className="cu-mob-status-group">
                          <div className="cu-mob-status-header" style={{ background: 'transparent', borderTop: 'none', borderBottom: 'none', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.75rem 0.5rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }} onClick={() => toggleMobileStatusGroup(key)}>
                              <svg viewBox="0 0 10 6" width="9" height="9" fill="#94a3b8" style={{ transform: isMobCollapsed ? 'rotate(-90deg)' : 'none', transition: 'transform 0.2s', flexShrink: 0 }}><path d="M0 0l5 6 5-6z"/></svg>
                              <span className="cu-mob-status-pill" style={{ color: '#2563eb', fontWeight: '700', padding: '0', background: 'transparent', border: 'none', fontSize: '0.82rem', letterSpacing: '0.5px' }}>
                                {projGroup.name}
                              </span>
                              <span className="cu-mob-status-count" style={{ background: '#f1f5f9', color: '#64748b', padding: '1px 6px', borderRadius: '10px', fontSize: '0.7rem', fontWeight: 600 }}>{projGroup.tasks.length}</span>
                            </div>
                            {can('tasks', 'create') && (
                              <button className="cu-mob-add-btn" style={{ background: 'none', border: 'none', color: '#2563eb', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer' }} onClick={e => {
                                e.stopPropagation();
                                let projId = projGroup.id !== 'unassigned_proj' ? projGroup.id : null;
                                let projName = projGroup.id !== 'unassigned_proj' ? projGroup.name : '';
                                let clientId = null;
                                if (projId) {
                                  const p = taskProjects.find(pr => pr.id === projId);
                                  if (p) clientId = p.clientId;
                                }
                                setDrawerTask({
                                  status: 'To Do',
                                  projectName: projName,
                                  projectId: projId,
                                  priority: 'Medium',
                                  title: '',
                                  description: '',
                                  assignees: getLastAssignee(user?.id),
                                  isBillable: false,
                                  tag: 'Engineering',
                                  taskType: 'calls/meetings',
                                  clientId
                                });
                                setTaskDetailMode(true);
                                setDrawerOpen(true);
                              }}>+ Add</button>
                            )}
                          </div>
                          {!isMobCollapsed && (
                            <div className="cu-mobile-mytasks-flat" style={{ padding: '0.25rem 0.5rem 0.75rem 0.5rem' }}>
                              {projGroup.tasks.map(task => {
                                return (
                                  <div 
                                    key={task.id} 
                                    className="cu-flat-task-row" 
                                    onClick={() => openTaskDetail(task, false)} 
                                    style={{ 
                                      display: 'flex', 
                                      justifyContent: 'space-between', 
                                      alignItems: 'center', 
                                      gap: '0.5rem',
                                      padding: '0.65rem 0',
                                      borderBottom: '1px solid #f8fafc',
                                      background: 'transparent',
                                      cursor: 'pointer'
                                    }}
                                  >
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flex: 1, minWidth: 0 }}>
                                      <span className="cu-flat-task-title" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', fontSize: '0.85rem' }}>
                                        <span className="cu-task-id-prefix" style={{ color: '#94a3b8', marginRight: '6px', fontWeight: 600 }}>{getDisplayId(task)}</span>
                                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#334155', fontWeight: 500 }}>
                                          {task.title || 'Untitled Task'}
                                        </span>
                                      </span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
              )}
            </>
          );
        }

        if (subTab === 'all') {
          // Group by Task List
          const byList = {};
          taskListsData.forEach(list => {
            byList[list.id] = [];
          });
          byList['unassigned'] = [];

          filteredTasks.forEach(task => {
            const listId = task.taskListId;
            if (listId && byList[listId] !== undefined) {
              byList[listId].push(task);
            } else {
              byList['unassigned'].push(task);
            }
          });

          // Map task lists to their project
          const projectGroupsMap = {};
          
          taskProjects.forEach(proj => {
            projectGroupsMap[proj.id] = {
              id: proj.id,
              name: proj.name,
              lists: []
            };
          });
          
          taskListsData.forEach(list => {
            const listTasks = byList[list.id] || [];
            
            const sortedTasks = [...listTasks].sort(sortTasksByStatusThenDueDate);
            
            const listGroup = {
              id: list.id,
              name: list.name,
              tasks: sortedTasks
            };
            
            const projId = list.projectId;
            if (projId && projectGroupsMap[projId]) {
              projectGroupsMap[projId].lists.push(listGroup);
            } else {
              if (!projectGroupsMap['unassigned_proj']) {
                projectGroupsMap['unassigned_proj'] = {
                  id: 'unassigned_proj',
                  name: 'General / No Project',
                  lists: []
                };
              }
              projectGroupsMap['unassigned_proj'].lists.push(listGroup);
            }
          });
          
          const unassignedTasks = [...(byList['unassigned'] || [])].sort(sortTasksByStatusThenDueDate);
          
          if (unassignedTasks.length > 0) {
            unassignedTasks.forEach(task => {
              const projId = getTaskProjectId(task);
              if (projId && projectGroupsMap[projId]) {
                let genList = projectGroupsMap[projId].lists.find(l => l.id === `gen_${projId}`);
                if (!genList) {
                  genList = {
                    id: `gen_${projId}`,
                    name: 'General Tasks',
                    tasks: []
                  };
                  projectGroupsMap[projId].lists.push(genList);
                }
                genList.tasks.push(task);
              } else {
                if (!projectGroupsMap['unassigned_proj']) {
                  projectGroupsMap['unassigned_proj'] = {
                    id: 'unassigned_proj',
                    name: 'General / No Project',
                    lists: []
                  };
                }
                let genList = projectGroupsMap['unassigned_proj'].lists.find(l => l.id === 'unassigned');
                if (!genList) {
                  genList = {
                    id: 'unassigned',
                    name: 'General / Unassigned',
                    tasks: []
                  };
                  projectGroupsMap['unassigned_proj'].lists.push(genList);
                }
                genList.tasks.push(task);
              }
            });
          }
          
          let finalProjectGroups = Object.values(projectGroupsMap)
            .filter(projGroup => projGroup.lists.length > 0);

          if (filterProjectName) {
            finalProjectGroups = finalProjectGroups.filter(projGroup => projGroup.name === filterProjectName);
          }

          // Sort project groups: alphabetically by project name, with "General / No Project" at the end
          finalProjectGroups.sort((a, b) => {
            if (a.id === 'unassigned_proj') return 1;
            if (b.id === 'unassigned_proj') return -1;
            return a.name.localeCompare(b.name);
          });

          finalProjectGroups.forEach(projGroup => {
            projGroup.lists.forEach(list => {
              list.tasks.sort(sortTasksByStatusThenDueDate);
            });
          });

          const firstListId = finalProjectGroups[0]?.lists[0]?.id;
          const hasActiveFilter = !!(filterProjectName || filterType || filterFromDate || filterToDate || assigneeFilter);

          return (
            <>
            {/* ── Mobile ClickUp-style All Tasks (only rendered on mobile viewport) ── */}
            {isMobileViewport && (
            <div className="cu-mobile-alltasks-list">
              {finalProjectGroups.length === 0 && (
                <div className="cu-mob-empty-state">
                  <svg viewBox="0 0 24 24" width="38" height="38" fill="none" stroke="#cbd5e1" strokeWidth="1.5" style={{ marginBottom: '0.75rem' }}>
                    <rect x="3" y="3" width="18" height="18" rx="3"/><line x1="8" y1="8" x2="16" y2="8"/><line x1="8" y1="12" x2="14" y2="12"/>
                  </svg>
                  <p className="cu-mob-empty-title">
                    {hasActiveFilter ? 'No tasks found' : 'No tasks yet'}
                  </p>
                  <p className="cu-mob-empty-sub">
                    {hasActiveFilter ? 'Try adjusting your filters' : 'Create your first task to get started'}
                  </p>
                  {!hasActiveFilter && can('tasks', 'create') && (
                    <button className="cu-mob-empty-add-btn" onClick={() => openNewTask('To Do')}>
                      + Add Task
                    </button>
                  )}
                </div>
              )}
              {(() => {
                let firstKey = null;
                for (const projGroup of finalProjectGroups) {
                  const allProjTasks = projGroup.lists.flatMap(l => l.tasks);
                  if (allProjTasks.length > 0) {
                    for (const col of COLUMNS) {
                      const statusTasks = allProjTasks.filter(t => (t.status || 'To Do') === col.id);
                      if (statusTasks.length > 0) {
                        firstKey = `${projGroup.id}_${col.id}`;
                        break;
                      }
                    }
                  }
                  if (firstKey) break;
                }

                return finalProjectGroups.map(projGroup => {
                  const allProjTasks = projGroup.lists.flatMap(l => l.tasks);
                  if (allProjTasks.length === 0) return null;
                  return (
                    <div key={projGroup.id} className="cu-mob-proj-section">
                      {COLUMNS.map(col => {
                        const statusTasks = allProjTasks.filter(t => (t.status || 'To Do') === col.id);
                        if (statusTasks.length === 0) return null;
                        const meta = STATUS_HEADER_META[col.id] || { bg: '#f1f5f9', fg: '#ffffff', dotColor: '#94a3b8' };
                        const key = `${projGroup.id}_${col.id}`;
                        const isMobCollapsed = expandedMobileStatusKey === '__first__'
                          ? key !== firstKey
                          : expandedMobileStatusKey !== key;

                        return (
                          <div key={col.id} className="cu-mob-status-group">
                            {(() => {
                              return (
                                <>
                                  <div className="cu-mob-status-header" style={{ background: 'transparent', borderTop: 'none', borderBottom: 'none' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }} onClick={() => toggleMobileStatusGroup(key)}>
                                    <svg viewBox="0 0 10 6" width="9" height="9" fill="#94a3b8" style={{ transform: isMobCollapsed ? 'rotate(-90deg)' : 'none', transition: 'transform 0.2s', flexShrink: 0 }}><path d="M0 0l5 6 5-6z"/></svg>
                                    <span className="cu-mob-status-pill" style={{ color: meta.bg, fontWeight: col.id === 'To Do' ? '700' : '600', padding: '0', background: 'transparent', border: 'none' }}>
                                      {col.label.toUpperCase()}
                                    </span>
                                    <span className="cu-mob-status-count">{statusTasks.length} Task{statusTasks.length !== 1 ? 's' : ''}</span>
                                  </div>
                                  {can('tasks', 'create') && (
                                    <button className="cu-mob-add-btn" onClick={e => {
                                      e.stopPropagation();
                                      const list = projGroup.lists[0];
                                      const p = taskProjects.find(pr => pr.id === projGroup.id);
                                      openNewTask(col.id, projGroup.name, projGroup.id, list && !String(list.id).startsWith('gen_') && list.id !== 'unassigned' ? list.id : null, p ? p.clientId : null);
                                    }}>+ Add</button>
                                  )}
                                </div>
                                {!isMobCollapsed && (() => {
                                   const statusIdSet = new Set(statusTasks.map(p => p.id));
                                   const mainTasks = statusTasks.filter(t => !t.parentId || !statusIdSet.has(t.parentId));
                             
                             return mainTasks.flatMap(task => {
                               const subTasks = subTasksByParentId.get(task.id) || [];
                               const isExpanded = !!expandedSubtaskIds[task.id];
                               
                               const parentRow = (
                                 <div key={task.id} className="cu-mob-task-row" onClick={() => openTaskDetail(task, false)} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                                   <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flex: 1, minWidth: 0 }}>
                                     {subTasks.length > 0 ? (
                                        <button
                                          style={{ background: 'none', border: 'none', padding: '0.25rem', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            toggleSubtaskExpand(task.id);
                                          }}
                                        >
                                          <svg viewBox="0 0 10 6" width="7" height="7" fill="currentColor" style={{ transform: isExpanded ? "none" : "rotate(-90deg)", transition: "transform 0.15s", color: "#64748b" }}><path d="M0 0l5 6 5-6z"/></svg>
                                        </button>
                                      ) : (
                                        <button
                                          style={{ background: 'none', border: 'none', padding: '0.25rem', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, visibility: 'hidden' }}
                                          disabled
                                        >
                                          <svg viewBox="0 0 10 6" width="7" height="7"><path d="M0 0l5 6 5-6z"/></svg>
                                        </button>
                                      )}
                                     <span className="cu-mob-task-title" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center' }}><span className="cu-task-id-prefix">{getDisplayId(task)}</span><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                       {task.title || 'Untitled Task'}
                                     </span></span>
                                     {subTasks.length > 0 && (
                                       <span 
                                         style={{ 
                                           display: 'inline-flex', 
                                           alignItems: 'center', 
                                           gap: '2px', 
                                           fontSize: '0.65rem', 
                                           fontWeight: '700', 
                                           color: '#2563eb', 
                                           background: '#eff6ff', 
                                           padding: '1px 4px', 
                                           borderRadius: '3px',
                                           border: '1px solid #bfdbfe'
                                         }}
                                         onClick={(e) => {
                                           e.stopPropagation();
                                           toggleSubtaskExpand(task.id);
                                         }}
                                       >
                                         {subTasks.length}
                                       </span>
                                     )}
                                   </div>
                                   <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexShrink: 0 }}>
                                     <button
                                        className="cu-mob-hover-subtask-btn"
                                        onClick={(e) => {
                                         e.stopPropagation();
                                         setExpandedSubtaskIds(prev => ({ ...prev, [task.id]: true }));
                                         setAddingSubtaskParentId(task.id);
                                         setSubtaskTitle('');
                                         setSubtaskAssignee('');
                                         setSubtaskDueDate('');
                                         setSubtaskPriority('Medium');
                                       }}
                                       title="Add Subtask"
                                     >
                                       <svg viewBox="0 0 24 24" width="8" height="8" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                                         <line x1="12" y1="5" x2="12" y2="19"></line>
                                         <line x1="5" y1="12" x2="19" y2="12"></line>
                                       </svg>
                                     </button>
                                   </div>
                                 </div>
                               );
                               
                               const rows = [parentRow];
                               
                               if (isExpanded) {
                                 subTasks.forEach(sub => {
                                   rows.push(
                                     <div key={sub.id} className="cu-mob-task-row subtask-row" onClick={() => openTaskDetail(sub, false)} style={{ paddingLeft: '1.25rem', background: '#f8fafc', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                       <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flex: 1, minWidth: 0 }}>
                                         <span style={{ color: '#cbd5e1', fontSize: '0.8rem', fontWeight: 'bold', userSelect: 'none' }}>└</span>
                                         <span className="cu-mob-task-title" style={{ color: '#475569', fontSize: '0.85rem', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center' }}><span className="cu-task-id-prefix">{getDisplayId(sub)}</span><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                           {sub.title || 'Untitled Subtask'}
                                         </span></span>
                                       </div>
                                     </div>
                                   );
                                 });
                               }
                               
                               const isAddingSubtask = addingSubtaskParentId === task.id;
                               if (isAddingSubtask) {
                                  rows.push(
                                    <div key={`mob-add-sub-${task.id}`} className="cu-mob-task-row" style={{ paddingLeft: '1.25rem', background: '#f8fafc' }}>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', width: '100%', flexWrap: 'wrap' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flex: 1, minWidth: '160px' }}>
                                          <span style={{ color: '#cbd5e1', fontSize: '0.8rem', fontWeight: 'bold', userSelect: 'none' }}>└</span>
                                          <input
                                            type="text"
                                            placeholder="Subtask name..."
                                            value={subtaskTitle}
                                            onChange={e => setSubtaskTitle(e.target.value)}
                                            onKeyDown={e => {
                                              if (e.key === 'Enter') submitSubtask(task);
                                              if (e.key === 'Escape') setAddingSubtaskParentId(null);
                                            }}
                                            autoFocus
                                            style={{
                                              flex: 1,
                                              border: '1px solid #cbd5e1',
                                              borderRadius: '4px',
                                              padding: '2px 6px',
                                              fontSize: '0.82rem',
                                              outline: 'none',
                                              background: '#ffffff'
                                            }}
                                          />
                                        </div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexShrink: 0 }}>
                                          <div className="ntib-dropdown-wrapper" style={{ flexShrink: 0 }}>
                                            <button type="button" className="ntib-btn-icon" title="Assignee" style={{ width: '26px', height: '26px' }}>
                                              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
                                            </button>
                                            <select className="ntib-hidden-select" value={subtaskAssignee} onChange={e => setSubtaskAssignee(e.target.value)}>
                                              <option value="">Assignee</option>
                                              {getFilteredUsersForProject(getTaskProjectId(task)).map(u => { const n = u.fullName || `${u.firstName||''} ${u.lastName||''}`.trim() || 'Unknown'; return <option key={u.id} value={u.id}>{n}</option>; })}
                                            </select>
                                            {subtaskAssignee && <span className="ntib-badge">{initials((listUsers.find(u => u.id === subtaskAssignee) || {}).fullName || subtaskAssignee)}</span>}
                                          </div>
                                          <button 
                                            style={{ background: '#2563eb', color: '#ffffff', border: 'none', borderRadius: '3px', padding: '2px 6px', fontSize: '0.75rem', cursor: 'pointer' }}
                                            onClick={() => submitSubtask(task)}
                                          >
                                            Save
                                          </button>
                                          <button 
                                            style={{ background: 'none', color: '#64748b', border: 'none', padding: '2px 4px', fontSize: '0.75rem', cursor: 'pointer' }}
                                            onClick={() => setAddingSubtaskParentId(null)}
                                          >
                                            Cancel
                                          </button>
                                        </div>
                                      </div>
                                    </div>
                                  );
                                }
                                return rows;
                              });
                            })()}
                              </>
                            );
                          })()}
                        </div>
                      );
                    })}
                  </div>
                );
              });
            })()}
          </div>
            )}

            {/* ── Desktop: project → task list view (only rendered on desktop viewport) ── */}
            {!isMobileViewport && (
            <div className="cu-list-root all-tasks-list">
              {finalProjectGroups.length === 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '4rem 2rem', color: '#94a3b8' }}>
                  <svg viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="#cbd5e1" strokeWidth="1.5" style={{ marginBottom: '1rem' }}>
                    <rect x="3" y="3" width="18" height="18" rx="3"/>
                    <line x1="8" y1="8" x2="16" y2="8"/>
                    <line x1="8" y1="12" x2="14" y2="12"/>
                  </svg>
                  <p style={{ fontSize: '0.95rem', fontWeight: 600, color: '#64748b', marginBottom: '0.25rem' }}>
                    {hasActiveFilter ? 'No tasks found' : 'No tasks yet'}
                  </p>
                  <p style={{ fontSize: '0.82rem', color: '#94a3b8', marginBottom: '0.5rem' }}>
                    {hasActiveFilter ? 'Try adjusting your filters' : 'Create your first task to get started'}
                  </p>
                  {!hasActiveFilter && can('tasks', 'create') && (
                    <button
                      onClick={() => openNewTask('To Do')}
                      style={{ marginTop: '0.5rem', padding: '0.5rem 1.25rem', background: '#2563eb', color: '#fff', border: 'none', borderRadius: '6px', fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer' }}
                    >
                      + Add Task
                    </button>
                  )}
                </div>
              )}
              {finalProjectGroups.map(projGroup => {
                return (
                  <div key={projGroup.id} className="project-group-container" style={{ marginBottom: '2.5rem' }}>
                    {/* Project Group Header */}
                    <div className="project-group-header" style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.6rem',
                      padding: '0.65rem 1rem',
                      background: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      borderRadius: '8px',
                      marginBottom: '0.75rem',
                      boxShadow: '0 1px 2px rgba(0,0,0,0.02)'
                    }}>
                      <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="#475569" strokeWidth="2.5" style={{ flexShrink: 0 }}>
                        <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
                      </svg>
                      <span style={{
                        fontWeight: 600,
                        fontSize: '12px',
                        color: '#334155',
                        letterSpacing: '0.5px'
                      }}>
                        {projGroup.name}
                      </span>
                      <span style={{
                        background: '#e2e8f0',
                        color: '#475569',
                        padding: '0.1rem 0.45rem',
                        borderRadius: '5px',
                        fontSize: '12px',
                        fontWeight: 400
                      }}>
                        {projGroup.lists.reduce((sum, l) => sum + l.tasks.length, 0)} Tasks
                      </span>
                    </div>

                    {/* Task Lists belonging to this Project */}
                    <div className="project-task-lists-wrapper">
                      {projGroup.lists.map(list => {
                        const isCollapsed = expandedListId === '__first__'
                          ? list.id !== firstListId
                          : expandedListId !== list.id;
                        const isInline = inlineAdd && (inlineAdd.taskListId === list.id || (list.id === 'unassigned' && !inlineAdd.taskListId));

                        return (
                          <div key={list.id} className="cu-status-section" style={{ marginBottom: '1rem' }}>
                            {/* Section Header */}
                            <div className="cu-section-header">
                              <div className="cu-section-left" onClick={() => {
                                if (expandedListId === '__first__') {
                                  setExpandedListId(list.id === firstListId ? null : list.id);
                                } else {
                                  toggleListAccordion(list.id);
                                }
                              }}>
                                <span className="cu-section-chevron">
                                  <svg viewBox="0 0 10 6" width="10" height="6" fill="currentColor" style={{ transform: isCollapsed ? "rotate(-90deg)" : "none", transition: "transform 0.2s", color: "#94a3b8" }}><path d="M0 0l5 6 5-6z"/></svg>
                                </span>
                                <span style={{ fontWeight: 600, fontSize: '12px', color: '#64748b', marginLeft: '0.5rem' }}>
                                  {list.name}
                                </span>
                                <span className="cu-section-count" style={{ marginLeft: '0.5rem', background: '#e2e8f0', color: '#475569', padding: '0.1rem 0.45rem', borderRadius: '5px', fontSize: '12px', fontWeight: 400 }}>
                                  {list.tasks.length}
                                </span>
                              </div>
                              <div className="cu-section-right" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                {can('tasks', 'create') && (
                                    <button className="kanban-new-btn" title="Create New Task"
                                      style={{ padding: '0.35rem 0.75rem', borderRadius: '8px', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.25rem', boxShadow: 'none' }}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        let projId = projGroup.id !== 'unassigned_proj' ? projGroup.id : null;
                                        let projName = projGroup.id !== 'unassigned_proj' ? projGroup.name : '';
                                        let clientId = null;
                                        if (projId) {
                                          const p = taskProjects.find(pr => pr.id === projId);
                                          if (p) clientId = p.clientId;
                                        }
                                        const isVirtual = String(list.id).startsWith('gen_') || list.id === 'unassigned';
                                        openNewTask('To Do', projName, projId, isVirtual ? null : list.id, clientId);
                                      }}>
                                      New
                                    </button>
                                )}
                              </div>
                            </div>

                            {/* Task Table */}
                            {!isCollapsed && (
                              <div className="cu-table-wrapper">
                                <div className="table-responsive">
<table className="cu-table">
                                  <thead>
                                    <tr className="cu-thead-row">
                                      <th className="cu-th cu-th-name">Name</th>
                                      <th className="cu-th cu-th-list">Status</th>
                                      <th className="cu-th cu-th-delivery">Due Date</th>
                                      <th className="cu-th cu-th-actions">Actions</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {(() => {
                                      const listIdSet = new Set(list.tasks.map(p => p.id));
                                      const mainTasks = list.tasks.filter(t => !t.parentId || !listIdSet.has(t.parentId));
                                      const rowLimit = sectionRowLimits[`list_${list.id}`] || 50;
                                      const visibleMainTasks = mainTasks.slice(0, rowLimit);
                                      const remainingCount = mainTasks.length - visibleMainTasks.length;

                                      const rowsOut = visibleMainTasks.flatMap(task => {
                                        const subTasks = subTasksByParentId.get(task.id) || [];
                                        const isExpanded = !!expandedSubtaskIds[task.id];
                                        const isAddingSubtask = addingSubtaskParentId === task.id;
                                        const relDate = formatRelativeDueDate(task.dueDate);
                                        const meta = STATUS_HEADER_META[task.status] || { bg: '#f1f5f9', fg: '#475569', dotColor: '#94a3b8', isDone: false };

                                        const parentRow = (
                                          <tr key={task.id} className="cu-row" onClick={() => openTaskDetail(task, false)}>
                                            <td className="cu-td cu-td-name">
                                              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flex: 1, minWidth: 0 }}>
                                                {/* Expand/Collapse Chevron */}
                                                <button
                                                  style={{ background: 'none', border: 'none', padding: '0.25rem', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', visibility: subTasks.length > 0 ? 'visible' : 'hidden' }}
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    toggleSubtaskExpand(task.id);
                                                  }}
                                                  title={isExpanded ? "Collapse Subtasks" : "Expand Subtasks"}
                                                >
                                                  <svg viewBox="0 0 10 6" width="8" height="8" fill="currentColor" style={{ transform: isExpanded ? "none" : "rotate(-90deg)", transition: "transform 0.15s", color: "#64748b" }}><path d="M0 0l5 6 5-6z"/></svg>
                                                </button>
                                                
                                                <TaskTitleTooltip text={`${getDisplayId(task)} ${task.title || 'Untitled Task'}`}>
                                                  <span className="cu-task-id-prefix">{getDisplayId(task)}</span>
                                                  <span className="cu-task-title">{task.title || 'Untitled Task'}</span>
                                                </TaskTitleTooltip>
                                                
                                                
                                                {/* Subtask count badge */}
                                                {subTasks.length > 0 && (
                                                  <span 
                                                    style={{ 
                                                      display: 'inline-flex', 
                                                      alignItems: 'center', 
                                                      gap: '4px', 
                                                      marginLeft: '8px', 
                                                      fontSize: '0.7rem', 
                                                      fontWeight: '700', 
                                                      color: '#2563eb', 
                                                      background: '#eff6ff', 
                                                      padding: '2px 6px', 
                                                      borderRadius: '4px',
                                                      border: '1px solid #bfdbfe',
                                                      cursor: 'pointer'
                                                    }}
                                                    onClick={(e) => {
                                                      e.stopPropagation();
                                                      toggleSubtaskExpand(task.id);
                                                    }}
                                                    title={`${subTasks.length} Subtasks`}
                                                  >
                                                    <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path><line x1="4" y1="22" x2="4" y2="15"></line></svg>
                                                    {subTasks.length}
                                                  </span>
                                                )}
                                                
                                                {/* Add subtask trigger */}
                                                <button
                                                  className="cu-hover-subtask-btn"
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    setExpandedSubtaskIds(prev => ({ ...prev, [task.id]: true }));
                                                    setAddingSubtaskParentId(task.id);
                                                    setSubtaskTitle('');
                                                    setSubtaskAssignee('');
                                                    setSubtaskDueDate('');
                                                    setSubtaskPriority('Medium');
                                                  }}
                                                  title="Add Subtask"
                                                >
                                                  <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                                                    <line x1="12" y1="5" x2="12" y2="19"></line>
                                                    <line x1="5" y1="12" x2="19" y2="12"></line>
                                                  </svg>
                                                </button>
                                              </div>
                                            </td>

                                            <td className="cu-td cu-td-list" onClick={e => e.stopPropagation()}>
                                              <div className="cu-inline-field-wrapper" style={{ cursor: canEditTask(task) ? 'pointer' : 'default' }}>
                                                <select className="cu-inline-dropdown" value={task.status || 'To Do'} disabled={!canEditTask(task)} onChange={(e) => { e.stopPropagation(); const newStatus = e.target.value; const updateData = { status: newStatus }; if (newStatus === 'Delivered' && !task.deliveredDate) { updateData.deliveredDate = new Date().toISOString(); } if (newStatus === 'Archived' || newStatus === 'Archive') { updateData.previousStatus = (task.status !== 'Archived' && task.status !== 'Archive') ? task.status : (task.previousStatus || 'To Do'); } setTasks(ts => ts.map(t => t.id === task.id ? { ...t, ...updateData } : t)); setDrawerTask(prev => (prev && prev.id === task.id ? { ...prev, ...updateData } : prev)); window.dispatchEvent(new CustomEvent('taskUpdated', { detail: { id: task.id, ...updateData } })); api.put(`/tasks/${task.id}`, updateData).catch(err => console.error(err)); }} style={{ color: meta.dotColor, fontSize: '12px', fontWeight: 600, padding: '0px', background: 'transparent', border: 'none', cursor: canEditTask(task) ? 'pointer' : 'default' }}>
                                                  {STATUS_OPTIONS.map(col => <option key={col.id} value={col.id}>{col.label}</option>)}
                                                </select>
                                              </div>
                                            </td>
                                            <td className="cu-td cu-td-delivery" onClick={e => e.stopPropagation()}>
                                              <div className="cu-inline-field-wrapper cu-date-cell" style={{ cursor: canEditTask(task) ? 'pointer' : 'default' }}>
                                                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke={task.status === 'Delivered' ? '#16a34a' : relDate?.isOverdue ? '#ea580c' : relDate?.isToday ? '#2563eb' : '#64748b'} strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                                                <span className="cu-date-text" style={{ color: task.status === 'Delivered' ? '#16a34a' : relDate?.isOverdue ? '#ea580c' : relDate?.isToday ? '#2563eb' : '#475569' }}>{formatDDMonDate(task.dueDate)}</span>
                                                <input type="date" className="cu-date-hidden-input" value={task.dueDate ? new Date(task.dueDate).toISOString().split('T')[0] : ''} disabled={!canEditTask(task)} onClick={(e) => { e.stopPropagation(); if (canEditTask(task)) { try { e.target.showPicker(); } catch (err) {} } }} onChange={(e) => { e.stopPropagation(); const val = e.target.value; const newDueDate = val ? new Date(val).toISOString() : null; setTasks(ts => ts.map(t => t.id === task.id ? { ...t, dueDate: newDueDate } : t)); api.put(`/tasks/${task.id}`, { dueDate: newDueDate }).catch(console.error); }} style={{ cursor: canEditTask(task) ? 'pointer' : 'default' }} />
                                              </div>
                                            </td>
                                            <td className="cu-td cu-td-actions" onClick={e => e.stopPropagation()}>
                                              <div className="cu-row-actions" style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', alignItems: 'center' }}>
                                                {(() => {
                                                  const assignVal = task.assignees || '';
                                                  const uObj = assignVal ? listUsers.find(u => u.id === assignVal) : null;
                                                  const fullName = uObj ? (uObj.fullName || `${uObj.firstName || ''} ${uObj.lastName || ''}`.trim()) : '';
                                                  const init = fullName ? initials(fullName) : '';
                                                  return (
                                                    <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                                                      {init ? (
                                                        <span 
                                                          className="card-clickup-avatar" 
                                                          style={{ 
                                                            fontSize: '12px', 
                                                            fontWeight: '700', 
                                                            color: '#1e293b', 
                                                            background: '#f1f5f9',
                                                            width: '24px',
                                                            height: '24px',
                                                            borderRadius: '50%',
                                                            border: '1px solid #cbd5e1',
                                                            boxShadow: 'none',
                                                            display: 'inline-flex',
                                                            alignItems: 'center',
                                                            justifyContent: 'center',
                                                            marginRight: '6px',
                                                            marginLeft: 0,
                                                            flexShrink: 0
                                                          }}
                                                          title={fullName}
                                                        >
                                                          {init}
                                                        </span>
                                                      ) : (
                                                        <span 
                                                          className="card-clickup-avatar" 
                                                          style={{ 
                                                            fontSize: '12px', 
                                                            fontWeight: '700', 
                                                            color: '#94a3b8', 
                                                            background: '#f1f5f9',
                                                            width: '24px',
                                                            height: '24px',
                                                            borderRadius: '50%',
                                                            border: '1.5px dashed #cbd5e1',
                                                            boxShadow: 'none',
                                                            display: 'inline-flex',
                                                            alignItems: 'center',
                                                            justifyContent: 'center',
                                                            marginRight: '6px',
                                                            marginLeft: 0,
                                                            flexShrink: 0
                                                          }}
                                                          title="Unassigned"
                                                        >
                                                          ?
                                                        </span>
                                                      )}
                                                      {canEditTask(task) && (
                                                        <select
                                                          value={task.assignees || ''}
                                                          onClick={e => e.stopPropagation()}
                                                          onChange={(e) => {
                                                            e.stopPropagation();
                                                            const val = e.target.value;
                                                            const updatedByName = user?.fullName || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.name || user?.email || 'User';
                                                            setTasks(ts => ts.map(t => t.id === task.id ? { ...t, assignees: val } : t));
                                                            api.put(`/tasks/${task.id}`, { assignees: val, updatedBy: updatedByName }).catch(console.error);
                                                          }}
                                                          style={{
                                                            position: 'absolute',
                                                            top: 0,
                                                            left: 0,
                                                            width: '100%',
                                                            height: '100%',
                                                            opacity: 0,
                                                            cursor: 'pointer'
                                                          }}
                                                        >
                                                          <option value="">Unassigned</option>
                                                          {getFilteredUsersForProject(getTaskProjectId(task), task.assignees).map(u => {
                                                            const n = u.fullName || `${u.firstName || ''} ${u.lastName || ''}`.trim();
                                                            return <option key={u.id} value={u.id}>{n}</option>;
                                                          })}
                                                        </select>
                                                      )}
                                                    </div>
                                                  );
                                                })()}
                                                <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                                                  <PriorityFlag priority={task.priority} />
                                                  {canEditTask(task) && (
                                                    <select
                                                      value={task.priority || 'Medium'}
                                                      onClick={e => e.stopPropagation()}
                                                      onChange={(e) => {
                                                        e.stopPropagation();
                                                        const newPriority = e.target.value;
                                                        const updatedByName = user?.fullName || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.name || user?.email || 'User';
                                                        setTasks(ts => ts.map(t => t.id === task.id ? { ...t, priority: newPriority } : t));
                                                        api.put(`/tasks/${task.id}`, { priority: newPriority, updatedBy: updatedByName }).catch(console.error);
                                                      }}
                                                      style={{
                                                        position: 'absolute',
                                                        top: 0,
                                                        left: 0,
                                                        width: '100%',
                                                        height: '100%',
                                                        opacity: 0,
                                                        cursor: 'pointer',
                                                        border: 'none',
                                                        outline: 'none'
                                                      }}
                                                    >
                                                      {Object.keys(PRIORITY_FLAGS).map(p => (
                                                        <option key={p} value={p}>{p}</option>
                                                      ))}
                                                    </select>
                                                  )}
                                                </div>
                                                {(getLevel('tasks', 'delete') === 'All' || (getLevel('tasks', 'delete') === 'Self' && ((user?.id && (task.assignees || '').toLowerCase().includes(user.id.toLowerCase())) || ((user?.fullName || user?.name) && (task.assignees || '').toLowerCase().includes((user?.fullName || user?.name).toLowerCase()))))) && (
                                                  <button className="cu-act-btn danger" onClick={(e) => { e.stopPropagation(); showConfirm('Delete this task?', () => handleDeleteTask(task.id), 'Delete Task'); }} title="Delete">
                                                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                                                  </button>
                                                )}
                                              </div>
                                            </td>
                                          </tr>
                                        );

                                        const rows = [parentRow];

                                        if (isExpanded) {
                                          subTasks.forEach(sub => {
                                            const subRelDate = formatRelativeDueDate(sub.dueDate);
                                            const subMeta = STATUS_HEADER_META[sub.status] || { bg: '#f1f5f9', fg: '#475569', dotColor: '#94a3b8', isDone: false };

                                            rows.push(
                                              <tr key={sub.id} className="cu-row subtask-row" onClick={() => openTaskDetail(sub, false)} style={{ background: '#f8fafc' }}>
                                                <td className="cu-td cu-td-name" style={{ paddingLeft: '2.5rem' }}>
                                                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: 0 }}>
                                                    <span style={{ color: '#cbd5e1', fontSize: '0.85rem', fontWeight: 'bold', userSelect: 'none' }}>└</span>
                                                    <TaskTitleTooltip text={`${getDisplayId(sub)} ${sub.title || 'Untitled Subtask'}`}>
                                                      <span className="cu-task-id-prefix">{getDisplayId(sub)}</span><span className="cu-task-title" style={{ color: '#475569', fontSize: '12px', fontWeight: 400 }}>{sub.title || 'Untitled Subtask'}</span>
                                                    </TaskTitleTooltip>
                                                  </div>
                                                </td>

                                                <td className="cu-td cu-td-list" onClick={e => e.stopPropagation()}>
                                                  <div className="cu-inline-field-wrapper" style={{ cursor: canEditTask(sub) ? 'pointer' : 'default' }}>
                                                    <select className="cu-inline-dropdown" value={sub.status || 'To Do'} disabled={!canEditTask(sub)} onChange={(e) => { e.stopPropagation(); const newStatus = e.target.value; const updateData = { status: newStatus }; if (newStatus === 'Delivered' && !sub.deliveredDate) { updateData.deliveredDate = new Date().toISOString(); } if (newStatus === 'Archived' || newStatus === 'Archive') { updateData.previousStatus = (sub.status !== 'Archived' && sub.status !== 'Archive') ? sub.status : (sub.previousStatus || 'To Do'); } setTasks(ts => ts.map(t => t.id === sub.id ? { ...t, ...updateData } : t)); setDrawerTask(prev => (prev && prev.id === sub.id ? { ...prev, ...updateData } : prev)); window.dispatchEvent(new CustomEvent('taskUpdated', { detail: { id: sub.id, ...updateData } })); api.put(`/tasks/${sub.id}`, updateData).catch(err => console.error(err)); }} style={{ color: subMeta.dotColor, fontSize: '12px', fontWeight: 600, padding: '0px', background: 'transparent', border: 'none', cursor: canEditTask(sub) ? 'pointer' : 'default' }}>
                                                      {STATUS_OPTIONS.map(col => <option key={col.id} value={col.id}>{col.label}</option>)}
                                                    </select>
                                                  </div>
                                                </td>
                                                <td className="cu-td cu-td-delivery" onClick={e => e.stopPropagation()}>
                                                  <div className="cu-inline-field-wrapper cu-date-cell" style={{ cursor: canEditTask(sub) ? 'pointer' : 'default' }}>
                                                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke={sub.status === 'Delivered' ? '#16a34a' : subRelDate?.isOverdue ? '#ea580c' : subRelDate?.isToday ? '#2563eb' : '#64748b'} strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                                                    <span className="cu-date-text" style={{ color: sub.status === 'Delivered' ? '#16a34a' : subRelDate?.isOverdue ? '#ea580c' : subRelDate?.isToday ? '#2563eb' : '#475569' }}>{formatDDMonDate(sub.dueDate)}</span>
                                                    <input type="date" className="cu-date-hidden-input" value={sub.dueDate ? new Date(sub.dueDate).toISOString().split('T')[0] : ''} disabled={!canEditTask(sub)} onClick={(e) => { e.stopPropagation(); if (canEditTask(sub)) { try { e.target.showPicker(); } catch (err) {} } }} onChange={(e) => { e.stopPropagation(); const val = e.target.value; const newDueDate = val ? new Date(val).toISOString() : null; setTasks(ts => ts.map(t => t.id === sub.id ? { ...t, dueDate: newDueDate } : t)); api.put(`/tasks/${sub.id}`, { dueDate: newDueDate }).catch(console.error); }} style={{ cursor: canEditTask(sub) ? 'pointer' : 'default' }} />
                                                  </div>
                                                </td>
                                                <td className="cu-td cu-td-actions" onClick={e => e.stopPropagation()}>
                                                  <div className="cu-row-actions" style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', alignItems: 'center' }}>
                                                    {(() => {
                                                      const assignVal = sub.assignees || '';
                                                      const uObj = assignVal ? listUsers.find(u => u.id === assignVal) : null;
                                                      const fullName = uObj ? (uObj.fullName || `${uObj.firstName || ''} ${uObj.lastName || ''}`.trim()) : '';
                                                      const init = fullName ? initials(fullName) : '';
                                                      return (
                                                        <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                                                          {init ? (
                                                            <span 
                                                              className="card-clickup-avatar" 
                                                              style={{ 
                                                                fontSize: '12px', 
                                                                fontWeight: '700', 
                                                                color: '#1e293b', 
                                                                background: '#f1f5f9',
                                                                width: '24px',
                                                                height: '24px',
                                                                borderRadius: '50%',
                                                                border: '1px solid #cbd5e1',
                                                                boxShadow: 'none',
                                                                display: 'inline-flex',
                                                                alignItems: 'center',
                                                                justifyContent: 'center',
                                                                marginRight: '6px',
                                                                marginLeft: 0,
                                                                flexShrink: 0
                                                              }}
                                                              title={fullName}
                                                            >
                                                              {init}
                                                            </span>
                                                          ) : (
                                                            <span 
                                                              className="card-clickup-avatar" 
                                                              style={{ 
                                                                fontSize: '12px', 
                                                                fontWeight: '700', 
                                                                color: '#94a3b8', 
                                                                background: '#f1f5f9',
                                                                width: '24px',
                                                                height: '24px',
                                                                borderRadius: '50%',
                                                                border: '1.5px dashed #cbd5e1',
                                                                boxShadow: 'none',
                                                                display: 'inline-flex',
                                                                alignItems: 'center',
                                                                justifyContent: 'center',
                                                                marginRight: '6px',
                                                                marginLeft: 0,
                                                                flexShrink: 0
                                                              }}
                                                              title="Unassigned"
                                                            >
                                                              ?
                                                            </span>
                                                          )}
                                                          {canEditTask(sub) && (
                                                            <select
                                                              value={sub.assignees || ''}
                                                              onClick={e => e.stopPropagation()}
                                                              onChange={(e) => {
                                                                e.stopPropagation();
                                                                const val = e.target.value;
                                                                const updatedByName = user?.fullName || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.name || user?.email || 'User';
                                                                setTasks(ts => ts.map(t => t.id === sub.id ? { ...t, assignees: val } : t));
                                                                api.put(`/tasks/${sub.id}`, { assignees: val, updatedBy: updatedByName }).catch(console.error);
                                                              }}
                                                              style={{
                                                                position: 'absolute',
                                                                top: 0,
                                                                left: 0,
                                                                width: '100%',
                                                                height: '100%',
                                                                opacity: 0,
                                                                cursor: 'pointer'
                                                              }}
                                                            >
                                                              <option value="">Unassigned</option>
                                                              {getFilteredUsersForProject(getTaskProjectId(sub) || getTaskProjectId(task), sub.assignees).map(u => {
                                                                const n = u.fullName || `${u.firstName || ''} ${u.lastName || ''}`.trim();
                                                                return <option key={u.id} value={u.id}>{n}</option>;
                                                              })}
                                                            </select>
                                                          )}
                                                        </div>
                                                      );
                                                    })()}
                                                    <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                                                      <PriorityFlag priority={sub.priority} />
                                                      {canEditTask(sub) && (
                                                        <select
                                                          value={sub.priority || 'Medium'}
                                                          onClick={e => e.stopPropagation()}
                                                          onChange={(e) => {
                                                            e.stopPropagation();
                                                            const newPriority = e.target.value;
                                                            const updatedByName = user?.fullName || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.name || user?.email || 'User';
                                                            setTasks(ts => ts.map(t => t.id === sub.id ? { ...t, priority: newPriority } : t));
                                                            api.put(`/tasks/${sub.id}`, { priority: newPriority, updatedBy: updatedByName }).catch(console.error);
                                                          }}
                                                          style={{
                                                            position: 'absolute',
                                                            top: 0,
                                                            left: 0,
                                                            width: '100%',
                                                            height: '100%',
                                                            opacity: 0,
                                                            cursor: 'pointer',
                                                            border: 'none',
                                                            outline: 'none'
                                                          }}
                                                        >
                                                          {Object.keys(PRIORITY_FLAGS).map(p => (
                                                            <option key={p} value={p}>{p}</option>
                                                          ))}
                                                        </select>
                                                      )}
                                                    </div>
                                                    {(getLevel('tasks', 'delete') === 'All' || (getLevel('tasks', 'delete') === 'Self' && ((user?.id && (sub.assignees || '').toLowerCase().includes(user.id.toLowerCase())) || ((user?.fullName || user?.name) && (sub.assignees || '').toLowerCase().includes((user?.fullName || user?.name).toLowerCase()))))) && (
                                                      <button className="cu-act-btn danger" onClick={(e) => { e.stopPropagation(); showConfirm('Delete this subtask?', () => handleDeleteTask(sub.id), 'Delete Subtask'); }} title="Delete">
                                                        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                                                      </button>
                                                    )}
                                                  </div>
                                                </td>
                                              </tr>
                                            );
                                          });

                                          if (isAddingSubtask) {
                                            rows.push(
                                              <tr key={`add-sub-${task.id}`} className="cu-inline-row animate-fade-in" style={{ background: '#f8fafc' }}>
                                                <td colSpan="4" style={{ paddingLeft: '2.5rem' }}>
                                                  <div className="new-task-inline-bar" style={{ borderLeft: '2px solid #2563eb', paddingLeft: '8px' }}>
                                                    <div className="ntib-left">
                                                      <span className="ntib-dotted-circle"></span>
                                                      <input
                                                        type="text"
                                                        placeholder="Subtask Name or type '/' for commands"
                                                        value={subtaskTitle}
                                                        onChange={e => setSubtaskTitle(e.target.value)}
                                                        onKeyDown={e => { if (e.key === 'Enter' && !isSaving) submitSubtask(task); if (e.key === 'Escape') setAddingSubtaskParentId(null); }}
                                                        autoFocus
                                                        className="ntib-input"
                                                      />
                                                    </div>
                                                    <div className="ntib-right">
                                                      <div className="ntib-dropdown-wrapper">
                                                        <button type="button" className="ntib-btn-icon" title="Assignee">
                                                          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
                                                        </button>
                                                        <select className="ntib-hidden-select" value={subtaskAssignee} onChange={e => setSubtaskAssignee(e.target.value)}>
                                                          <option value="">Assignee</option>
                                                          {getFilteredUsersForProject(getTaskProjectId(task)).map(u => { const n = u.fullName || `${u.firstName||''} ${u.lastName||''}`.trim() || 'Unknown'; return <option key={u.id} value={u.id}>{n}</option>; })}
                                                        </select>
                                                        {subtaskAssignee && <span className="ntib-badge">{initials((listUsers.find(u => u.id === subtaskAssignee) || {}).fullName || subtaskAssignee)}</span>}
                                                      </div>
                                                      
                                                      <div className="ntib-dropdown-wrapper ntib-hide-mobile">
                                                        <button type="button" className="ntib-btn-icon" title="Due Date">
                                                          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                                                        </button>
                                                        <input type="date" className="ntib-hidden-date" value={subtaskDueDate} onChange={e => setSubtaskDueDate(e.target.value)} />
                                                        {subtaskDueDate && <span className="ntib-badge">{new Date(subtaskDueDate).toLocaleDateString(undefined, {month:'short', day:'numeric'})}</span>}
                                                      </div>
                                                      
                                                      <div className="ntib-dropdown-wrapper ntib-hide-mobile">
                                                        <button type="button" className="ntib-btn-icon" title="Priority">
                                                          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path><line x1="4" y1="22" x2="4" y2="15"></line></svg>
                                                        </button>
                                                        <select className="ntib-hidden-select" value={subtaskPriority} onChange={e => setSubtaskPriority(e.target.value)}>
                                                          {PRIORITIES.map(p => <option key={p} value={p}>{p} Priority</option>)}
                                                        </select>
                                                        {subtaskPriority && <span className="ntib-badge priority-color">{subtaskPriority}</span>}
                                                      </div>
                                                      
                                                      <button type="button" className="ntib-cancel-btn" onClick={() => setAddingSubtaskParentId(null)}>Cancel</button>
                                                      <button type="button" className="ntib-save-btn" disabled={isSaving} onClick={() => submitSubtask(task)}>{isSaving ? 'Saving...' : 'Save ↵'}</button>
                                                    </div>
                                                  </div>
                                                </td>
                                              </tr>
                                            );
                                          }
                                        }

                                        return rows;
                                      });
                                      if (remainingCount > 0) {
                                        rowsOut.push(
                                          <tr key={`load-more-${list.id}`} className="cu-add-row" style={{ background: '#f8fafc' }}>
                                            <td colSpan="4" style={{ textAlign: 'center', padding: '0.6rem' }}>
                                              <button
                                                type="button"
                                                onClick={() => setSectionRowLimits(prev => ({ ...prev, [`list_${list.id}`]: rowLimit + 50 }))}
                                                style={{ background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '6px', padding: '0.35rem 0.9rem', fontSize: '12px', fontWeight: 600, color: '#2563eb', cursor: 'pointer', marginRight: '0.5rem' }}
                                              >
                                                Show 50 more ({remainingCount} remaining)
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => setSectionRowLimits(prev => ({ ...prev, [`list_${list.id}`]: mainTasks.length }))}
                                                style={{ background: 'none', border: 'none', fontSize: '12px', color: '#64748b', cursor: 'pointer', textDecoration: 'underline' }}
                                              >
                                                Show all {mainTasks.length}
                                              </button>
                                            </td>
                                          </tr>
                                        );
                                      }
                                      return rowsOut;
                                    })()}

                                    {/* Inline Add Row */}
                                    {isInline ? (
                                      <tr className="cu-inline-row animate-fade-in">
                                        <td colSpan="5" style={{ padding: '8px' }}>
                                          <div className="new-task-inline-bar">
                                            <div className="ntib-left">
                                              <span className="ntib-dotted-circle"></span>
                                              <input
                                                ref={inlineInputRef}
                                                type="text"
                                                placeholder="Task Name or type '/' for commands"
                                                value={inlineTitle}
                                                onChange={e => setInlineTitle(e.target.value)}
                                                onKeyDown={e => { if (e.key === 'Enter' && !isSaving) submitInlineAdd(); if (e.key === 'Escape') closeInlineAdd(); }}
                                                autoFocus
                                                className="ntib-input"
                                              />
                                            </div>
                                            <div className="ntib-right">

                                              
                                              <div className="ntib-dropdown-wrapper">
                                                <button type="button" className="ntib-btn-icon" title="Assignee">
                                                  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
                                                </button>
                                                <select className="ntib-hidden-select" value={inlineAssignee} onChange={e => setInlineAssignee(e.target.value)}>
                                                  <option value="">Assignee</option>
                                                  {getFilteredUsersForProject(inlineAdd?.projId).map(u => { const n = u.fullName || `${u.firstName||''} ${u.lastName||''}`.trim() || 'Unknown'; return <option key={u.id} value={u.id}>{n}</option>; })}
                                                </select>
                                                {inlineAssignee && <span className="ntib-badge">{initials((listUsers.find(u => u.id === inlineAssignee) || {}).fullName || inlineAssignee)}</span>}
                                              </div>
                                              
                                              <div className="ntib-dropdown-wrapper">
                                                <button type="button" className="ntib-btn-icon" title="Due Date">
                                                  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                                                </button>
                                                <input type="date" className="ntib-hidden-date" value={inlineDueDate} onChange={e => setInlineDueDate(e.target.value)} />
                                                {inlineDueDate && <span className="ntib-badge">{new Date(inlineDueDate).toLocaleDateString(undefined, {month:'short', day:'numeric'})}</span>}
                                              </div>
                                              
                                              <div className="ntib-dropdown-wrapper">
                                                <button type="button" className="ntib-btn-icon" title="Priority">
                                                  <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path><line x1="4" y1="22" x2="4" y2="15"></line></svg>
                                                </button>
                                                <select className="ntib-hidden-select" value={inlinePriority} onChange={e => setInlinePriority(e.target.value)}>
                                                  {PRIORITIES.map(p => <option key={p} value={p}>{p} Priority</option>)}
                                                </select>
                                                {inlinePriority && <span className="ntib-badge priority-color">{inlinePriority}</span>}
                                              </div>
                                              
                                              <button type="button" className="ntib-cancel-btn" onClick={closeInlineAdd}>Cancel</button>
                                              <button type="button" className="ntib-save-btn" disabled={isSaving} onClick={submitInlineAdd}>{isSaving ? 'Saving...' : 'Save ↵'}</button>
                                            </div>
                                          </div>
                                        </td>
                                      </tr>
                                    ) : (
                                      can('tasks', 'create') && (
                                        <tr className="cu-add-row" onClick={() => openInlineAdd('', 'To Do', list.id)}>
                                          <td colSpan="5">
                                            <span className="cu-add-icon">+</span>
                                            <span className="cu-add-text">Add Task</span>
                                          </td>
                                        </tr>
                                      )
                                    )}
                                  </tbody>
                                </table>
</div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
            )}
            </>
          );
        }

        // Group by status (for My Tasks or general default fallback)
        const byStatus = {};
        COLUMNS.forEach(col => { byStatus[col.id] = []; });
        filteredTasks.forEach(task => {
          const st = task.status || 'To Do';
          if (!byStatus[st]) byStatus[st] = [];
          byStatus[st].push(task);
        });

        const flatSorted = [...filteredTasks].sort((a, b) => {
          if (mobileSortBy === 'dueDate') {
            if (!a.dueDate) return 1; if (!b.dueDate) return -1;
            return new Date(a.dueDate) - new Date(b.dueDate);
          }
          if (mobileSortBy === 'priority') {
            const order = { Critical: 0, High: 1, Medium: 2, Low: 3, '': 4 };
            return (order[a.priority] ?? 4) - (order[b.priority] ?? 4);
          }
          if (mobileSortBy === 'title') {
            return (a.title || '').localeCompare(b.title || '');
          }
          return 0;
        });
        return (
          <>
            {/* ── Mobile ClickUp-style flat list (only rendered on mobile viewport) ── */}
            {isMobileViewport && (
            <div className="cu-mobile-mytasks-flat">
              {flatSorted.length === 0 ? (
                <div className="cu-flat-empty">No tasks assigned to you.</div>
              ) : (() => {
                const sortedCols = COLUMNS;
                return sortedCols.map(col => {
                const groupTasks = flatSorted.filter(t => (t.status || 'To Do') === col.id);
                if (groupTasks.length === 0) return null;
                const meta = STATUS_HEADER_META[col.id] || { bg: '#f1f5f9', fg: '#ffffff', dotColor: '#94a3b8' };
                const isCollapsed = expandedGroupId !== col.id;
                return (
                  <div key={col.id} className="cu-mobile-status-group">
                    {/* Status group header */}
                    <div className="cu-mobile-group-header" style={{ background: 'transparent', borderTop: 'none', borderBottom: 'none', cursor: 'pointer' }} onClick={() => toggleGroup(col.id)}>
                      <span className="cu-section-chevron" style={{ display: 'flex', alignItems: 'center', marginRight: '4px' }}>
                        <svg viewBox="0 0 10 6" width="9" height="9" fill="#94a3b8" style={{ transform: isCollapsed ? "rotate(-90deg)" : "none", transition: "transform 0.2s" }}><path d="M0 0l5 6 5-6z"/></svg>
                      </span>
                      <span className="cu-mobile-group-pill" style={{ color: meta.bg, fontWeight: col.id === 'To Do' ? '700' : '600', padding: '0', background: 'transparent', border: 'none' }}>
                        {col.label}
                      </span>
                      <span className="cu-mobile-group-count">{groupTasks.length}</span>
                    </div>
                    {/* Tasks in this group */}
                    {!isCollapsed && (() => {
                      const groupIdSet = new Set(groupTasks.map(p => p.id));
                      const mainTasks = groupTasks.filter(t => !t.parentId || !groupIdSet.has(t.parentId));
                      
                      return mainTasks.flatMap(task => {
                        const subTasks = subTasksByParentId.get(task.id) || [];
                        const isExpanded = !!expandedSubtaskIds[task.id];
                        const dueDateInfo = formatMobileDueDate(task.dueDate);
                        
                        const parentRow = (
                          <div key={task.id} className="cu-flat-task-row" onClick={() => openTaskDetail(task, false)} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flex: 1, minWidth: 0 }}>
                              {subTasks.length > 0 ? (
                                        <button
                                          style={{ background: 'none', border: 'none', padding: '0.25rem', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            toggleSubtaskExpand(task.id);
                                          }}
                                        >
                                          <svg viewBox="0 0 10 6" width="7" height="7" fill="currentColor" style={{ transform: isExpanded ? "none" : "rotate(-90deg)", transition: "transform 0.15s", color: "#64748b" }}><path d="M0 0l5 6 5-6z"/></svg>
                                        </button>
                                      ) : (
                                        <button
                                          style={{ background: 'none', border: 'none', padding: '0.25rem', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, visibility: 'hidden' }}
                                          disabled
                                        >
                                          <svg viewBox="0 0 10 6" width="7" height="7"><path d="M0 0l5 6 5-6z"/></svg>
                                        </button>
                                      )}
                              <span className="cu-flat-task-title" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center' }}><span className="cu-task-id-prefix">{getDisplayId(task)}</span><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {task.title || 'Untitled Task'}
                              </span></span>
                              {showAssigneeCol && (() => {
                                const assigneeId = task.assignees;
                                const assigneeUser = listUsers.find(u => u.id === assigneeId);
                                const initialsStr = assigneeUser ? initials(assigneeUser.fullName) : '?';
                                return (
                                  <span className="cu-mobile-assignee-badge" style={{
                                    background: '#e2e8f0',
                                    color: '#475569',
                                    padding: '1px 6px',
                                    borderRadius: '10px',
                                    fontSize: '0.7rem',
                                    fontWeight: 700,
                                    marginLeft: '6px',
                                    flexShrink: 0
                                  }} title={assigneeUser?.fullName || 'Unassigned'}>
                                    {initialsStr}
                                  </span>
                                );
                              })()}
                              {subTasks.length > 0 && (
                                <span 
                                  style={{ 
                                    display: 'inline-flex', 
                                    alignItems: 'center', 
                                    gap: '2px', 
                                    fontSize: '0.65rem', 
                                    fontWeight: '700', 
                                    color: '#2563eb', 
                                    background: '#eff6ff', 
                                    padding: '1px 4px', 
                                    borderRadius: '3px',
                                    border: '1px solid #bfdbfe'
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleSubtaskExpand(task.id);
                                  }}
                                >
                                  {subTasks.length}
                                </span>
                              )}
                            </div>
                            
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexShrink: 0 }}>
                              <button
                                className="cu-mob-hover-subtask-btn"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setExpandedSubtaskIds(prev => ({ ...prev, [task.id]: true }));
                                  setAddingSubtaskParentId(task.id);
                                  setSubtaskTitle('');
                                  setSubtaskAssignee('');
                                  setSubtaskDueDate('');
                                  setSubtaskPriority('Medium');
                                }}
                                title="Add Subtask"
                              >
                                <svg viewBox="0 0 24 24" width="8" height="8" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                                  <line x1="12" y1="5" x2="12" y2="19"></line>
                                  <line x1="5" y1="12" x2="19" y2="12"></line>
                                </svg>
                              </button>
                            </div>
                          </div>
                        );

                        const rows = [parentRow];

                        if (isExpanded) {
                          subTasks.forEach(sub => {
                            rows.push(
                              <div key={sub.id} className="cu-flat-task-row subtask-row" onClick={() => openTaskDetail(sub, false)} style={{ paddingLeft: '1.25rem', background: '#f8fafc', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flex: 1, minWidth: 0 }}>
                                  <span style={{ color: '#cbd5e1', fontSize: '0.8rem', fontWeight: 'bold', userSelect: 'none' }}>└</span>
                                  <span className="cu-flat-task-title" style={{ color: '#475569', fontSize: '0.82rem', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center' }}><span className="cu-task-id-prefix">{getDisplayId(sub)}</span><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {sub.title || 'Untitled Subtask'}
                                  </span></span>
                                  {showAssigneeCol && (() => {
                                    const assigneeId = sub.assignees;
                                    const assigneeUser = listUsers.find(u => u.id === assigneeId);
                                    const initialsStr = assigneeUser ? initials(assigneeUser.fullName) : '?';
                                    return (
                                      <span className="cu-mobile-assignee-badge" style={{
                                        background: '#cbd5e1',
                                        color: '#475569',
                                        padding: '1px 6px',
                                        borderRadius: '10px',
                                        fontSize: '0.65rem',
                                        fontWeight: 700,
                                        marginLeft: '6px',
                                        flexShrink: 0
                                      }}>
                                        {initialsStr}
                                      </span>
                                    );
                                  })()}
                                </div>
                              </div>
                            );
                          });
                        }
                        
                        const isAddingSubtask = addingSubtaskParentId === task.id;
                        if (isAddingSubtask) {
                          rows.push(
                            <div key={`mob-add-sub-${task.id}`} className="cu-flat-task-row" style={{ paddingLeft: '1.25rem', background: '#f8fafc' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', width: '100%', flexWrap: 'wrap' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flex: 1, minWidth: '160px' }}>
                                  <span style={{ color: '#cbd5e1', fontSize: '0.8rem', fontWeight: 'bold', userSelect: 'none' }}>└</span>
                                  <input
                                    type="text"
                                    placeholder="Subtask name..."
                                    value={subtaskTitle}
                                    onChange={e => setSubtaskTitle(e.target.value)}
                                    onKeyDown={e => {
                                      if (e.key === 'Enter' && !isSaving) submitSubtask(task);
                                      if (e.key === 'Escape') setAddingSubtaskParentId(null);
                                    }}
                                    autoFocus
                                    style={{
                                      flex: 1,
                                      border: '1px solid #cbd5e1',
                                      borderRadius: '4px',
                                      padding: '2px 6px',
                                      fontSize: '0.82rem',
                                      outline: 'none',
                                      background: '#ffffff'
                                    }}
                                  />
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexShrink: 0 }}>
                                  <div className="ntib-dropdown-wrapper" style={{ flexShrink: 0 }}>
                                    <button type="button" className="ntib-btn-icon" title="Assignee" style={{ width: '26px', height: '26px' }}>
                                      <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
                                    </button>
                                    <select className="ntib-hidden-select" value={subtaskAssignee} onChange={e => setSubtaskAssignee(e.target.value)}>
                                      <option value="">Assignee</option>
                                      {getFilteredUsersForProject(getTaskProjectId(task)).map(u => { const n = u.fullName || `${u.firstName||''} ${u.lastName||''}`.trim() || 'Unknown'; return <option key={u.id} value={u.id}>{n}</option>; })}
                                    </select>
                                    {subtaskAssignee && <span className="ntib-badge">{initials((listUsers.find(u => u.id === subtaskAssignee) || {}).fullName || subtaskAssignee)}</span>}
                                  </div>
                                  <button 
                                    style={{ background: isSaving ? '#93c5fd' : '#2563eb', color: '#ffffff', border: 'none', borderRadius: '3px', padding: '2px 6px', fontSize: '0.75rem', cursor: isSaving ? 'not-allowed' : 'pointer' }}
                                    disabled={isSaving}
                                    onClick={() => submitSubtask(task)}
                                  >
                                    {isSaving ? 'Saving...' : 'Save'}
                                  </button>
                                  <button 
                                    style={{ background: 'none', color: '#64748b', border: 'none', padding: '2px 4px', fontSize: '0.75rem', cursor: 'pointer' }}
                                    onClick={() => setAddingSubtaskParentId(null)}
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        }
                        
                        return rows;
                      });
                    })()}
                  </div>
                );
              }); })()}
            </div>
            )}

            {/* ── Desktop: status-grouped list (only rendered on desktop viewport) ── */}
            {!isMobileViewport && (
            <div className={`cu-list-root my-tasks-list ${subTab === 'recurring' ? 'has-assignee' : ''}`}>
            {COLUMNS.map(col => {
              const meta = STATUS_HEADER_META[col.id] || { bg: '#f1f5f9', fg: '#475569', dotColor: '#94a3b8', isDone: false };
              const statusTasks = [...(byStatus[col.id] || [])].sort((a, b) => {
                if (!a.dueDate) return 1;
                if (!b.dueDate) return -1;
                return new Date(a.dueDate) - new Date(b.dueDate);
              });
              const isCollapsed = expandedGroupId !== col.id;
              const isInline = inlineAdd && inlineAdd.statusId === col.id && !inlineAdd.taskListId;

              return (
                <div key={col.id} className="cu-status-section">
                  <div className="cu-section-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.35rem 0.75rem', background: 'transparent', borderRadius: '0', border: 'none' }}>
                    <div className="cu-section-left" onClick={() => toggleGroup(col.id)}>
                      <span className="cu-section-chevron">
                        <svg viewBox="0 0 10 6" width="10" height="6" fill="currentColor" style={{ transform: isCollapsed ? "rotate(-90deg)" : "none", transition: "transform 0.2s", color: "#94a3b8" }}><path d="M0 0l5 6 5-6z"/></svg>
                      </span>
                      <span className="cu-status-pill" style={{ color: meta.bg, fontSize: '0.68rem', fontWeight: '700', padding: '0', background: 'transparent', border: 'none' }}>
                        {col.label}
                      </span>
                      <span className="cu-section-count">{statusTasks.length}</span>
                    </div>
                    <div className="cu-section-right">
                      {can('tasks', 'create') && subTab !== 'my' && subTab !== 'recurring' && (
                        <button className="cu-section-add-btn" title={`Add task to ${col.label}`}
                          onClick={() => openInlineAdd('', col.id)}>+</button>
                      )}
                    </div>
                  </div>

                  {/* Task Table */}
                  {!isCollapsed && (
                    <div className="cu-table-wrapper">
                      <div className="table-responsive">
<table className="cu-table">
                        <thead>
                          <tr className="cu-thead-row">
                            <th className="cu-th cu-th-name">Name</th>
                            {showAssigneeCol && <th className="cu-th cu-th-assignee">Assignee</th>}
                            <th className="cu-th cu-th-project">Project</th>
                            <th className="cu-th cu-th-delivery">Due Date</th>
                            <th className="cu-th cu-th-actions">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                           {(() => {
                                      const statusIdSet = new Set(statusTasks.map(p => p.id));
                                      const mainTasks = statusTasks.filter(t => !t.parentId || !statusIdSet.has(t.parentId));
                                      const myRowLimit = sectionRowLimits[`status_${col.id}`] || 50;
                                      const visibleMainTasks = mainTasks.slice(0, myRowLimit);
                                      const remainingMyCount = mainTasks.length - visibleMainTasks.length;

                                      const rowsOut = visibleMainTasks.flatMap(task => {
                                        const subTasks = subTasksByParentId.get(task.id) || [];
                                        const isExpanded = !!expandedSubtaskIds[task.id];
                                        const isAddingSubtask = addingSubtaskParentId === task.id;
                                        const relDate = formatRelativeDueDate(task.dueDate);
                                        const taskGroupName = task.taskListId ? (taskListsData.find(l => l.id === task.taskListId)?.name || '') : '';
                                        const dueDateLabel = task.dueDate ? (() => { const d = new Date(task.dueDate); return `${String(d.getDate()).padStart(2,'0')}-${String(d.getMonth()+1).padStart(2,'0')}-${d.getFullYear()}`; })() : null;

                                        const parentRow = (
                                          <tr key={task.id} className="cu-row" onClick={() => openTaskDetail(task, false)}>
                                            <td className="cu-td cu-td-name">
                                              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flex: 1, minWidth: 0 }}>
                                                {/* Expand/Collapse Chevron */}
                                                <button
                                                  style={{ background: 'none', border: 'none', padding: '0.25rem', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', visibility: subTasks.length > 0 ? 'visible' : 'hidden' }}
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    toggleSubtaskExpand(task.id);
                                                  }}
                                                  title={isExpanded ? "Collapse Subtasks" : "Expand Subtasks"}
                                                >
                                                  <svg viewBox="0 0 10 6" width="8" height="8" fill="currentColor" style={{ transform: isExpanded ? "none" : "rotate(-90deg)", transition: "transform 0.15s", color: "#64748b" }}><path d="M0 0l5 6 5-6z"/></svg>
                                                </button>
                                                
                                                <div className="cu-name-content">
                                                  <TaskTitleTooltip text={`${getDisplayId(task)} ${task.title || 'Untitled Task'}`}>
                                                    <span className="cu-task-id-prefix">{getDisplayId(task)}</span><span className="cu-task-title">{task.title || 'Untitled Task'}</span>
                                                  </TaskTitleTooltip>
                                                  {(dueDateLabel || taskGroupName) && (
                                                    <div className="cu-mobile-task-sub">
                                                      {dueDateLabel && (
                                                        <span className={`cu-mobile-due${task.status === 'Delivered' ? ' cu-due-delivered' : relDate?.isOverdue ? ' cu-due-overdue' : relDate?.isToday ? ' cu-due-today' : ''}`}>
                                                          <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                                                          {dueDateLabel}
                                                        </span>
                                                      )}
                                                      {taskGroupName && (
                                                        <span className="cu-mobile-in-list">
                                                          {dueDateLabel ? ' • ' : ''}In {taskGroupName}
                                                        </span>
                                                      )}
                                                    </div>
                                                  )}
                                                </div>
                                                
                                                {/* Subtask count badge */}
                                                {subTasks.length > 0 && (
                                                  <span 
                                                    style={{ 
                                                      display: 'inline-flex', 
                                                      alignItems: 'center', 
                                                      gap: '4px', 
                                                      marginLeft: '8px', 
                                                      fontSize: '0.7rem', 
                                                      fontWeight: '700', 
                                                      color: '#2563eb', 
                                                      background: '#eff6ff', 
                                                      padding: '2px 6px', 
                                                      borderRadius: '4px',
                                                      border: '1px solid #bfdbfe',
                                                      cursor: 'pointer'
                                                    }}
                                                    onClick={(e) => {
                                                      e.stopPropagation();
                                                      toggleSubtaskExpand(task.id);
                                                    }}
                                                    title={`${subTasks.length} Subtasks`}
                                                  >
                                                    <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path><line x1="4" y1="22" x2="4" y2="15"></line></svg>
                                                    {subTasks.length}
                                                  </span>
                                                )}
                                                
                                                {/* Add subtask trigger */}
                                                <button
                                                  className="cu-hover-subtask-btn"
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    setExpandedSubtaskIds(prev => ({ ...prev, [task.id]: true }));
                                                    setAddingSubtaskParentId(task.id);
                                                    setSubtaskTitle('');
                                                    setSubtaskAssignee('');
                                                    setSubtaskDueDate('');
                                                    setSubtaskPriority('Medium');
                                                  }}
                                                  title="Add Subtask"
                                                >
                                                  <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                                                    <line x1="12" y1="5" x2="12" y2="19"></line>
                                                    <line x1="5" y1="12" x2="19" y2="12"></line>
                                                  </svg>
                                                </button>
                                              </div>
                                            </td>
                                            {showAssigneeCol && (
                                              <td className="cu-td cu-td-assignee" onClick={e => e.stopPropagation()}>
                                                <div className="cu-inline-field-wrapper" style={{ cursor: canEditTask(task) ? 'pointer' : 'default' }}>
                                                  <select className="cu-inline-dropdown" value={task.assignees || ''} disabled={!canEditTask(task)} onChange={async (e) => { e.stopPropagation(); const updated = { ...task, assignees: e.target.value }; try { const updatedByName = user?.fullName || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.name || user?.email || 'User'; await api.put(`/tasks/${task.id}`, { assignees: e.target.value, updatedBy: updatedByName }); setTasks(ts => ts.map(t => t.id === task.id ? updated : t)); } catch(err) { console.error(err); } }} style={{ cursor: canEditTask(task) ? 'pointer' : 'default' }}>
                                                    <option value="">Unassigned</option>
                                                    {getFilteredUsersForProject(getTaskProjectId(task), task.assignees).map(u => { const n = u.firstName || u.fullName?.split(' ')[0] || 'Unknown'; return <option key={u.id} value={u.id}>{n}</option>; })}
                                                  </select>
                                                </div>
                                              </td>
                                            )}
                                            <td className="cu-td cu-td-project">
                                              {task.projectName ? (
                                                <span className="cu-project-text">{task.projectName}</span>
                                              ) : <span className="cu-empty-cell">-</span>}
                                            </td>
                                            <td className="cu-td cu-td-delivery" onClick={e => e.stopPropagation()}>
                                              <div className="cu-inline-field-wrapper cu-date-cell" style={{ cursor: canEditTask(task) ? 'pointer' : 'default' }}>
                                                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke={task.status === 'Delivered' ? '#16a34a' : relDate?.isOverdue ? '#ea580c' : relDate?.isToday ? '#2563eb' : '#64748b'} strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                                                <span className="cu-date-text" style={{ color: task.status === 'Delivered' ? '#16a34a' : relDate?.isOverdue ? '#ea580c' : relDate?.isToday ? '#2563eb' : '#475569' }}>{formatDDMonDate(task.dueDate)}</span>
                                                <input type="date" className="cu-date-hidden-input" value={task.dueDate ? new Date(task.dueDate).toISOString().split('T')[0] : ''} disabled={!canEditTask(task)} onClick={(e) => { e.stopPropagation(); if (canEditTask(task)) { try { e.target.showPicker(); } catch (err) {} } }} onChange={async (e) => { e.stopPropagation(); const val = e.target.value; try { await api.put(`/tasks/${task.id}`, { dueDate: val ? new Date(val).toISOString() : null }); setTasks(ts => ts.map(t => t.id === task.id ? { ...t, dueDate: val ? new Date(val).toISOString() : null } : t)); } catch(err) { console.error(err); } }} style={{ cursor: canEditTask(task) ? 'pointer' : 'default' }} />
                                              </div>
                                            </td>
                                            <td className="cu-td cu-td-actions" onClick={e => e.stopPropagation()}>
                                              <div className="cu-row-actions">
                                                <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                                                  <PriorityFlag priority={task.priority} />
                                                  {canEditTask(task) && (
                                                    <select
                                                      value={task.priority || 'Medium'}
                                                      onClick={e => e.stopPropagation()}
                                                      onChange={(e) => {
                                                        e.stopPropagation();
                                                        const newPriority = e.target.value;
                                                        const updatedByName = user?.fullName || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.name || user?.email || 'User';
                                                        setTasks(ts => ts.map(t => t.id === task.id ? { ...t, priority: newPriority } : t));
                                                        api.put(`/tasks/${task.id}`, { priority: newPriority, updatedBy: updatedByName }).catch(console.error);
                                                      }}
                                                      style={{
                                                        position: 'absolute',
                                                        top: 0,
                                                        left: 0,
                                                        width: '100%',
                                                        height: '100%',
                                                        opacity: 0,
                                                        cursor: 'pointer',
                                                        border: 'none',
                                                        outline: 'none'
                                                      }}
                                                    >
                                                      {Object.keys(PRIORITY_FLAGS).map(p => (
                                                        <option key={p} value={p}>{p}</option>
                                                      ))}
                                                    </select>
                                                  )}
                                                </div>
                                                {(getLevel('tasks', 'delete') === 'All' || (getLevel('tasks', 'delete') === 'Self' && ((user?.id && (task.assignees || '').toLowerCase().includes(user.id.toLowerCase())) || ((user?.fullName || user?.name) && (task.assignees || '').toLowerCase().includes((user?.fullName || user?.name).toLowerCase()))))) && (
                                                  <button className="cu-act-btn danger" onClick={(e) => { e.stopPropagation(); showConfirm('Delete this task?', () => handleDeleteTask(task.id), 'Delete Task'); }} title="Delete">
                                                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                                                  </button>
                                                )}
                                              </div>
                                            </td>
                                          </tr>
                                        );

                                        const rows = [parentRow];

                                        if (isExpanded) {
                                          subTasks.forEach(sub => {
                                            const subRelDate = formatRelativeDueDate(sub.dueDate);
                                            const subMeta = STATUS_HEADER_META[sub.status] || { bg: '#f1f5f9', fg: '#475569', dotColor: '#94a3b8', isDone: false };
                                            
                                            rows.push(
                                              <tr key={sub.id} className="cu-row subtask-row" onClick={() => openTaskDetail(sub, false)} style={{ background: '#f8fafc' }}>
                                                <td className="cu-td cu-td-name" style={{ paddingLeft: '2.5rem' }}>
                                                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: 0 }}>
                                                    <span style={{ color: '#cbd5e1', fontSize: '0.85rem', fontWeight: 'bold', userSelect: 'none' }}>└</span>
                                                    <TaskTitleTooltip text={`${getDisplayId(sub)} ${sub.title || 'Untitled Subtask'}`}>
                                                      <span className="cu-task-id-prefix">{getDisplayId(sub)}</span><span className="cu-task-title" style={{ color: '#475569', fontSize: '12px', fontWeight: 400 }}>{sub.title || 'Untitled Subtask'}</span>
                                                    </TaskTitleTooltip>
                                                  </div>
                                                </td>
                                                {showAssigneeCol && (
                                                  <td className="cu-td cu-td-assignee" onClick={e => e.stopPropagation()}>
                                                    <div className="cu-inline-field-wrapper" style={{ cursor: canEditTask(sub) ? 'pointer' : 'default' }}>
                                                      <select className="cu-inline-dropdown" value={sub.assignees || ''} disabled={!canEditTask(sub)} onChange={(e) => { e.stopPropagation(); const val = e.target.value; const updatedByName = user?.fullName || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.name || user?.email || 'User'; setTasks(ts => ts.map(t => t.id === sub.id ? { ...t, assignees: val } : t)); api.put(`/tasks/${sub.id}`, { assignees: val, updatedBy: updatedByName }).catch(console.error); }} style={{ cursor: canEditTask(sub) ? 'pointer' : 'default' }}>
                                                        <option value="">Unassigned</option>
                                                        {getFilteredUsersForProject(getTaskProjectId(sub) || getTaskProjectId(task), sub.assignees).map(u => { const n = u.firstName || u.fullName?.split(' ')[0] || 'Unknown'; return <option key={u.id} value={u.id}>{n}</option>; })}
                                                      </select>
                                                    </div>
                                                  </td>
                                                )}
                                                <td className="cu-td cu-td-project">
                                                  {sub.projectName ? (
                                                    <span className="cu-project-text">{sub.projectName}</span>
                                                  ) : <span className="cu-empty-cell">-</span>}
                                                </td>
                                                <td className="cu-td cu-td-delivery" onClick={e => e.stopPropagation()}>
                                                  <div className="cu-inline-field-wrapper cu-date-cell" style={{ cursor: canEditTask(sub) ? 'pointer' : 'default' }}>
                                                    <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke={sub.status === 'Delivered' ? '#16a34a' : subRelDate?.isOverdue ? '#ea580c' : subRelDate?.isToday ? '#2563eb' : '#64748b'} strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                                                    <span className="cu-date-text" style={{ color: sub.status === 'Delivered' ? '#16a34a' : subRelDate?.isOverdue ? '#ea580c' : subRelDate?.isToday ? '#2563eb' : '#475569' }}>{formatDDMonDate(sub.dueDate)}</span>
                                                    <input type="date" className="cu-date-hidden-input" value={sub.dueDate ? new Date(sub.dueDate).toISOString().split('T')[0] : ''} disabled={!canEditTask(sub)} onClick={(e) => { e.stopPropagation(); if (canEditTask(sub)) { try { e.target.showPicker(); } catch (err) {} } }} onChange={async (e) => { e.stopPropagation(); const val = e.target.value; try { await api.put(`/tasks/${sub.id}`, { dueDate: val ? new Date(val).toISOString() : null }); setTasks(ts => ts.map(t => t.id === sub.id ? { ...t, dueDate: val ? new Date(val).toISOString() : null } : t)); } catch(err) { console.error(err); } }} style={{ cursor: canEditTask(sub) ? 'pointer' : 'default' }} />
                                                  </div>
                                                </td>
                                                <td className="cu-td cu-td-actions" onClick={e => e.stopPropagation()}>
                                                  <div className="cu-row-actions">
                                                    <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                                                      <PriorityFlag priority={sub.priority} />
                                                      {canEditTask(sub) && (
                                                        <select
                                                          value={sub.priority || 'Medium'}
                                                          onClick={e => e.stopPropagation()}
                                                          onChange={(e) => {
                                                            e.stopPropagation();
                                                            const newPriority = e.target.value;
                                                            const updatedByName = user?.fullName || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.name || user?.email || 'User';
                                                            setTasks(ts => ts.map(t => t.id === sub.id ? { ...t, priority: newPriority } : t));
                                                            api.put(`/tasks/${sub.id}`, { priority: newPriority, updatedBy: updatedByName }).catch(console.error);
                                                          }}
                                                          style={{
                                                            position: 'absolute',
                                                            top: 0,
                                                            left: 0,
                                                            width: '100%',
                                                            height: '100%',
                                                            opacity: 0,
                                                            cursor: 'pointer',
                                                            border: 'none',
                                                            outline: 'none'
                                                          }}
                                                        >
                                                          {Object.keys(PRIORITY_FLAGS).map(p => (
                                                            <option key={p} value={p}>{p}</option>
                                                          ))}
                                                        </select>
                                                      )}
                                                    </div>
                                                    {(getLevel('tasks', 'delete') === 'All' || (getLevel('tasks', 'delete') === 'Self' && ((user?.id && (sub.assignees || '').toLowerCase().includes(user.id.toLowerCase())) || ((user?.fullName || user?.name) && (sub.assignees || '').toLowerCase().includes((user?.fullName || user?.name).toLowerCase()))))) && (
                                                      <button className="cu-act-btn danger" onClick={(e) => { e.stopPropagation(); showConfirm('Delete this subtask?', () => handleDeleteTask(sub.id), 'Delete Subtask'); }} title="Delete">
                                                        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                                                      </button>
                                                    )}
                                                  </div>
                                                </td>
                                              </tr>
                                            );
                                          });

                                          if (isAddingSubtask) {
                                            rows.push(
                                              <tr key={`add-sub-${task.id}`} className="cu-inline-row animate-fade-in" style={{ background: '#f8fafc' }}>
                                                <td colSpan={showAssigneeCol ? 5 : 4} style={{ paddingLeft: '2.5rem' }}>
                                                  <div className="new-task-inline-bar" style={{ borderLeft: '2px solid #2563eb', paddingLeft: '8px' }}>
                                                    <div className="ntib-left">
                                                      <span className="ntib-dotted-circle"></span>
                                                      <input
                                                        type="text"
                                                        placeholder="Subtask Name or type '/' for commands"
                                                        value={subtaskTitle}
                                                        onChange={e => setSubtaskTitle(e.target.value)}
                                                        onKeyDown={e => { if (e.key === 'Enter' && !isSaving) submitSubtask(task); if (e.key === 'Escape') setAddingSubtaskParentId(null); }}
                                                        autoFocus
                                                        className="ntib-input"
                                                      />
                                                    </div>
                                                    <div className="ntib-right">
                                                      <div className="ntib-dropdown-wrapper">
                                                        <button type="button" className="ntib-btn-icon" title="Assignee">
                                                          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
                                                        </button>
                                                        <select className="ntib-hidden-select" value={subtaskAssignee} onChange={e => setSubtaskAssignee(e.target.value)}>
                                                          <option value="">Assignee</option>
                                                          {getFilteredUsersForProject(getTaskProjectId(task)).map(u => { const n = u.fullName || `${u.firstName||''} ${u.lastName||''}`.trim() || 'Unknown'; return <option key={u.id} value={u.id}>{n}</option>; })}
                                                        </select>
                                                        {subtaskAssignee && <span className="ntib-badge">{initials((listUsers.find(u => u.id === subtaskAssignee) || {}).fullName || subtaskAssignee)}</span>}
                                                      </div>
                                                      
                                                      <div className="ntib-dropdown-wrapper ntib-hide-mobile">
                                                        <button type="button" className="ntib-btn-icon" title="Due Date">
                                                          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                                                        </button>
                                                        <input type="date" className="ntib-hidden-date" value={subtaskDueDate} onChange={e => setSubtaskDueDate(e.target.value)} />
                                                        {subtaskDueDate && <span className="ntib-badge">{new Date(subtaskDueDate).toLocaleDateString(undefined, {month:'short', day:'numeric'})}</span>}
                                                      </div>
                                                      
                                                      <div className="ntib-dropdown-wrapper ntib-hide-mobile">
                                                        <button type="button" className="ntib-btn-icon" title="Priority">
                                                          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path><line x1="4" y1="22" x2="4" y2="15"></line></svg>
                                                        </button>
                                                        <select className="ntib-hidden-select" value={subtaskPriority} onChange={e => setSubtaskPriority(e.target.value)}>
                                                          {PRIORITIES.map(p => <option key={p} value={p}>{p} Priority</option>)}
                                                        </select>
                                                        {subtaskPriority && <span className="ntib-badge priority-color">{subtaskPriority}</span>}
                                                      </div>
                                                      
                                                      <button type="button" className="ntib-cancel-btn" onClick={() => setAddingSubtaskParentId(null)}>Cancel</button>
                                                      <button type="button" className="ntib-save-btn" disabled={isSaving} onClick={() => submitSubtask(task)}>{isSaving ? 'Saving...' : 'Save ↵'}</button>
                                                    </div>
                                                  </div>
                                                </td>
                                              </tr>
                                            );
                                          }
                                        }

                                        return rows;
                                      });
                                      if (remainingMyCount > 0) {
                                        rowsOut.push(
                                          <tr key={`load-more-status-${col.id}`} className="cu-add-row" style={{ background: '#f8fafc' }}>
                                            <td colSpan={showAssigneeCol ? 5 : 4} style={{ textAlign: 'center', padding: '0.6rem' }}>
                                              <button
                                                type="button"
                                                onClick={() => setSectionRowLimits(prev => ({ ...prev, [`status_${col.id}`]: myRowLimit + 50 }))}
                                                style={{ background: '#ffffff', border: '1px solid #cbd5e1', borderRadius: '6px', padding: '0.35rem 0.9rem', fontSize: '12px', fontWeight: 600, color: '#2563eb', cursor: 'pointer', marginRight: '0.5rem' }}
                                              >
                                                Show 50 more ({remainingMyCount} remaining)
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => setSectionRowLimits(prev => ({ ...prev, [`status_${col.id}`]: mainTasks.length }))}
                                                style={{ background: 'none', border: 'none', fontSize: '12px', color: '#64748b', cursor: 'pointer', textDecoration: 'underline' }}
                                              >
                                                Show all {mainTasks.length}
                                              </button>
                                            </td>
                                          </tr>
                                        );
                                      }
                                      return rowsOut;
                                    })()}

                          {/* Inline Add Row */}
                          {isInline ? (
                            <tr className="cu-inline-row animate-fade-in">
                              <td colSpan={showAssigneeCol ? 5 : 4} style={{ padding: '8px' }}>
                                <div className="new-task-inline-bar">
                                  <div className="ntib-left">
                                    <span className="ntib-dotted-circle"></span>
                                    <input
                                      ref={inlineInputRef}
                                      type="text"
                                      placeholder="Task Name or type '/' for commands"
                                      value={inlineTitle}
                                      onChange={e => setInlineTitle(e.target.value)}
                                      onKeyDown={e => { if (e.key === 'Enter' && !isSaving) submitInlineAdd(); if (e.key === 'Escape') closeInlineAdd(); }}
                                      autoFocus
                                      className="ntib-input"
                                    />
                                  </div>
                                  <div className="ntib-right">

                                    
                                    <div className="ntib-dropdown-wrapper">
                                      <button type="button" className="ntib-btn-icon" title="Assignee">
                                        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
                                      </button>
                                      <select className="ntib-hidden-select" value={inlineAssignee} onChange={e => setInlineAssignee(e.target.value)}>
                                        <option value="">Assignee</option>
                                        {getFilteredUsersForProject(inlineAdd?.projId).map(u => { const n = u.fullName || `${u.firstName||''} ${u.lastName||''}`.trim() || 'Unknown'; return <option key={u.id} value={u.id}>{n}</option>; })}
                                      </select>
                                      {inlineAssignee && <span className="ntib-badge">{initials((listUsers.find(u => u.id === inlineAssignee) || {}).fullName || inlineAssignee)}</span>}
                                    </div>
                                    
                                    <div className="ntib-dropdown-wrapper">
                                      <button type="button" className="ntib-btn-icon" title="Due Date">
                                        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                                      </button>
                                      <input type="date" className="ntib-hidden-date" value={inlineDueDate} onChange={e => setInlineDueDate(e.target.value)} />
                                      {inlineDueDate && <span className="ntib-badge">{new Date(inlineDueDate).toLocaleDateString(undefined, {month:'short', day:'numeric'})}</span>}
                                    </div>
                                    
                                    <div className="ntib-dropdown-wrapper">
                                      <button type="button" className="ntib-btn-icon" title="Priority">
                                        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path><line x1="4" y1="22" x2="4" y2="15"></line></svg>
                                      </button>
                                      <select className="ntib-hidden-select" value={inlinePriority} onChange={e => setInlinePriority(e.target.value)}>
                                        {PRIORITIES.map(p => <option key={p} value={p}>{p} Priority</option>)}
                                      </select>
                                      {inlinePriority && <span className="ntib-badge priority-color">{inlinePriority}</span>}
                                    </div>
                                    
                                    <button type="button" className="ntib-cancel-btn" onClick={closeInlineAdd}>Cancel</button>
                                    <button type="button" className="ntib-save-btn" disabled={isSaving} onClick={submitInlineAdd}>{isSaving ? 'Saving...' : 'Save ↵'}</button>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          ) : (
                            can('tasks', 'create') && subTab !== 'my' && subTab !== 'recurring' && (
                              <tr className="cu-add-row" onClick={() => openInlineAdd('', col.id)}>
                                <td colSpan={showAssigneeCol ? 5 : 4}>
                                  <span className="cu-add-icon">+</span>
                                  <span className="cu-add-text">Add Task</span>
                                </td>
                              </tr>
                            )
                          )}
                        </tbody>
                      </table>
</div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
            )}
          </>
        );
      })()}

      {/* ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ Side Drawer ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ */}

      {/* ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ Side Drawer ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ */}

      
      {drawerOpen && drawerTask && (
        <div className="task-drawer-overlay" style={{ position: 'fixed', inset: 0, zIndex: 99999, background: '#f8fafc', overflowY: 'auto' }}>
          <TaskDetailView
            task={drawerTask}
            tasks={tasks}
            initialUsers={listUsers}
            initialProjects={taskProjects}
            initialTaskLists={taskListsData}
            onRefresh={() => fetchTasks(true)}
            onSelectTask={(t) => setDrawerTask(t)}
            onSave={async (taskData, silent) => {
              const saved = await handleSaveTask(taskData, silent);
              if (saved) {
                setDrawerTask(saved);
                setTaskDetailMode(true);
              }
            }}
            onDelete={async (id) => { await handleDeleteTask(id); closeDrawer(); }}
            onClose={closeDrawer}
            currentUser={user}
            initialEditMode={taskDetailMode}
          />
        </div>
      )}
      </div>
      </div>
    </div>
  );
}
