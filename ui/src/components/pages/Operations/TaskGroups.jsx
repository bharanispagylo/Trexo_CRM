import React, { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { usePermissions } from '../../../hooks/usePermissions';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import { TaskDetailView, TaskTitleTooltip, getDisplayId, formatDDMonDate } from './Tasks';
import './TaskGroups.css';
import './Tasks.css'; // import to ensure ClickUp styles are available

// Status style mapping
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
};

const COLUMNS = [
  { id: 'To Do', label: 'To Do' },
  { id: 'In Progress', label: 'In Progress' },
  { id: 'On Hold', label: 'On Hold' },
  { id: 'In Testing', label: 'In Testing' },
  { id: 'Dev Verified', label: 'Dev Verified' },
  { id: 'Re-opened', label: 'Re-opened' },
  { id: 'Prod Deployed', label: 'Prod Deployed' },
  { id: 'Prod Verified', label: 'Prod Verified' },
  { id: 'Delivered', label: 'Delivered' },
  { id: 'Not an issue', label: 'Not an issue' }
];

const PRIORITY_FLAGS = {
  'Critical': { color: '#ef4444', label: 'Critical' },
  'High':     { color: '#f59e0b', label: 'High' },
  'Medium':   { color: '#3b82f6', label: 'Medium' },
  'Low':      { color: '#94a3b8', label: 'Low' },
};

const PriorityFlag = ({ priority }) => {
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

const initials = (name) => {
  if (!name) return '?';
  const parts = name.trim().split(' ');
  if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

export default function TaskGroups({ user, isActive = true, onBack }) {
  const [taskLists, setTaskLists] = useState([]);
  const [loadedGroupIds, setLoadedGroupIds] = useState({});
  const [loadingGroupIds, setLoadingGroupIds] = useState({});
  const expandedListIdsRef = useRef([]);
  const [projects, setProjects] = useState([]);
  const [filterProjectId, setFilterProjectId] = useState('');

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
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const searchQuery = '';
  const [expandedListIds, setExpandedListIds] = useState([]);
  const [expandedSubtasks, setExpandedSubtasks] = useState({});
  
  // Inline edit state
  const [editingListId, setEditingListId] = useState(null);
  const [editingListName, setEditingListName] = useState('');

  // Inline subtask state
  const [inlineSubtaskParentId, setInlineSubtaskParentId] = useState(null);
  const [subtaskTitle, setSubtaskTitle] = useState('');
  const [subtaskAssignee, setSubtaskAssignee] = useState('');
  const [subtaskDueDate, setSubtaskDueDate] = useState('');
  const [subtaskPriority, setSubtaskPriority] = useState('Medium');
  const [inlineSubtaskSaving, setInlineSubtaskSaving] = useState(false);

  // Inline task state
  const [inlineAdd, setInlineAdd] = useState(null);
  const [inlineTitle, setInlineTitle] = useState('');
  const [inlineAssignee, setInlineAssignee] = useState('');
  const [inlineDueDate, setInlineDueDate] = useState('');
  const [inlinePriority, setInlinePriority] = useState('Medium');
  const [inlineTaskType, setInlineTaskType] = useState('Task');
  const [isSavingInline, setIsSavingInline] = useState(false);
  const inlineInputRef = useRef(null);

  // Task group modal (only for add)
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [isSavingGroup, setIsSavingGroup] = useState(false);
  const [groupForm, setGroupForm] = useState({ name: '', projectId: '' });

  // Quick Add Task Modal
  const [showTaskModal, setShowTaskModal] = useState(false);
  const [targetGroup, setTargetGroup] = useState(null);
  const [taskForm, setTaskForm] = useState({ title: '', assignees: '', priority: 'Medium', dueDate: '' });
  const [isCreatingTask, setIsCreatingTask] = useState(false);
  // Side drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTask, setDrawerTask] = useState(null);
  const [taskDetailMode, setTaskDetailMode] = useState(false);

  const openTaskDetail = (task, editMode = false) => {
    setDrawerTask(task);
    setTaskDetailMode(editMode);
    setDrawerOpen(true);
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

  const closeTaskDetail = () => {
    setDrawerOpen(false);
    setDrawerTask(null);
  };

  const [activeTab, setActiveTab] = useState('favourites');
  const [weeklyDropdownOpen, setWeeklyDropdownOpen] = useState(false);
  const [deletingTaskId, setDeletingTaskId] = useState(null);
  const [togglingFavoriteId, setTogglingFavoriteId] = useState(null);
  const [expandedStatusSections, setExpandedStatusSections] = useState({});
  const [favouritesView, setFavouritesView] = useState('list'); // 'list' or 'kanban'
  const [dragOverListId, setDragOverListId] = useState(null);
  const dragTaskId = useRef(null);
  const scrollInterval = useRef(null);
  const autoScrollRef = useRef({ boardEl: null, speed: 0 });
  const toggleStatusSection = (listId, statusId) => {
    setExpandedStatusSections(prev => {
      const current = prev[listId];
      let defaultActive = null;
      if (current === undefined) {
        const list = taskLists.find(l => l.id === listId);
        const allTasks = (list?.tasks || []).filter(t => (t.taskType || '').toLowerCase() !== 'calls/meetings' && t.taskType !== 'Recurring Task' && !t.recurringTemplateId);
        defaultActive = COLUMNS.find(c => allTasks.some(t => (t.status || 'To Do') === c.id))?.id || null;
      }
      const active = current !== undefined ? current : defaultActive;
      return {
        ...prev,
        [listId]: active === statusId ? null : statusId
      };
    });
  };

  const { alert, confirm, toast } = useAlert();
  const { can, getLevel } = usePermissions();

  const isTeamLeadOrAdmin = user?.role?.toLowerCase() === 'team lead' || user?.role?.toLowerCase() === 'admin';
  const tgViewLevel = getLevel('taskGroups', 'view');
  const tgEditLevel = getLevel('taskGroups', 'edit');
  const tgDeleteLevel = getLevel('taskGroups', 'delete');
  const tgCreateLevel = getLevel('taskGroups', 'create');

  const isMemberOfProject = (projectId) => {
    if (!projectId) return false;
    const proj = projects.find(p => p.id === projectId);
    if (!proj) return false;
    const memberIds = (proj.members || '').split(',').map(m => m.trim().toLowerCase()).filter(Boolean);
    const userId = (user?.id || '').trim().toLowerCase();
    return userId && memberIds.includes(userId);
  };

  const isSelfTaskGroup = (list) => {
    return isMemberOfProject(list?.projectId);
  };

  const canViewTG = (list) => {
    return isTeamLeadOrAdmin ||
      tgViewLevel === 'All' || tgEditLevel === 'All' || tgDeleteLevel === 'All' ||
      ((tgViewLevel === 'Self' || tgEditLevel === 'Self' || tgDeleteLevel === 'Self') && isSelfTaskGroup(list));
  };

  const canEditTG = (list) => {
    return isTeamLeadOrAdmin ||
      tgEditLevel === 'All' ||
      (tgEditLevel === 'Self' && isSelfTaskGroup(list));
  };

  // eslint-disable-next-line no-unused-vars
  const canDeleteTG = (list) => {
    return isTeamLeadOrAdmin ||
      tgDeleteLevel === 'All' ||
      (tgDeleteLevel === 'Self' && isSelfTaskGroup(list));
  };

  const canCreateTG = () => {
    return isTeamLeadOrAdmin ||
      tgCreateLevel === 'All' ||
      tgCreateLevel === 'Self';
  };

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

  const canDeleteTask = (task) => {
    if (!task) return false;
    if (user?.role?.toLowerCase() === 'admin') return true;
    const level = getLevel('tasks', 'delete');
    if (level === 'All') return true;
    if (level === 'Self') {
      const taskAssignees = (task.assignees || '').toLowerCase();
      const userId = (user?.id || '').toLowerCase();
      const userName = (user?.fullName || user?.name || '').toLowerCase();
      return (userId && taskAssignees.includes(userId)) || (userName && taskAssignees.includes(userName));
    }
    return false;
  };

  const getFilteredUsersForGroup = (group) => {
    if (!group || !group.projectId) return users;
    const proj = projects.find(p => p.id === group.projectId);
    if (!proj) return users;
    const memberIds = (proj.members || '').split(',').map(m => m.trim().toLowerCase()).filter(Boolean);
    return users.filter(usr => memberIds.includes(usr.id.toLowerCase()));
  };

  const handleInlineSubtaskSave = async (task) => {
    if (!subtaskTitle.trim()) {
      toast('Subtask title is required', 'warning');
      return;
    }
    setInlineSubtaskSaving(true);
    try {
      const payload = {
        title: subtaskTitle.trim(),
        parentId: task.id,
        taskListId: task.taskListId,
        status: 'To Do',
        priority: subtaskPriority || 'Medium',
        assignees: subtaskAssignee || '',
        dueDate: subtaskDueDate || null
      };
      await api.post('/tasks', payload);
      toast('Subtask added successfully', 'success');
      setSubtaskTitle('');
      setSubtaskAssignee('');
      setSubtaskDueDate('');
      setSubtaskPriority('Medium');
      setInlineSubtaskParentId(null);
      fetchInitialData(true);
    } catch (err) {
      console.error('Failed to save subtask:', err);
      toast('Failed to save subtask', 'error');
    } finally {
      setInlineSubtaskSaving(false);
    }
  };

  const openInlineAdd = (listId, statusId) => {
    const list = taskLists.find(l => l.id === listId);
    let projId = null;
    let projName = '';
    if (list) {
      projId = list.projectId;
      const p = projects.find(pr => pr.id === list.projectId);
      if (p) {
        projName = p.name;
      }
    }
    setInlineAdd({
      taskListId: listId,
      statusId: statusId || 'To Do',
      projectId: projId,
      projName: projName
    });
    setInlineTitle('');
    setInlineAssignee(localStorage.getItem('lastTaskAssignee') || '');
    setInlineDueDate('');
    setInlinePriority('Medium');
    setInlineTaskType('Task');
    setTimeout(() => inlineInputRef.current?.focus(), 50);
  };

  const closeInlineAdd = () => {
    setInlineAdd(null);
    setInlineTitle('');
    setInlineAssignee('');
    setInlineDueDate('');
    setInlinePriority('Medium');
    setInlineTaskType('Task');
  };

  const submitInlineAdd = async () => {
    if (isSavingInline) return;
    const title = inlineTitle.trim();
    if (!title) {
      toast('Task name is required', 'warning');
      return;
    }
    if (!inlineAssignee?.trim()) {
      toast('Assignee is required', 'warning');
      return;
    }
    const { taskListId, statusId, projectId, projName } = inlineAdd;
    setIsSavingInline(true);
    try {
      if (inlineAssignee) localStorage.setItem('lastTaskAssignee', inlineAssignee);
      const createdTask = await api.post('/tasks', {
        title,
        status: statusId,
        projectName: projName || '',
        projectId: projectId || null,
        taskListId: taskListId || null,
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
      toast('Task created successfully!', 'success');
      fetchTaskListsOnly();
      closeInlineAdd();
      if (createdTask) {
        openTaskDetail(createdTask, true);
      }
    } catch (err) {
      console.error('Inline add failed:', err);
      toast('Failed to create task: ' + err.message, 'error');
    } finally {
      setIsSavingInline(false);
    }
  };

  const fetchGroupTasks = useCallback(async (groupId) => {
    if (!groupId) return null;
    setLoadingGroupIds(prev => ({ ...prev, [groupId]: true }));
    try {
      const detail = await api.get(`/task-lists/${encodeURIComponent(groupId)}`);
      if (detail) {
        setTaskLists(prev => prev.map(l => (l.id === groupId ? { ...l, ...detail, tasks: detail.tasks || [] } : l)));
        setLoadedGroupIds(prev => ({ ...prev, [groupId]: true }));
      }
      return detail;
    } catch (error) {
      console.error('Error fetching group tasks:', error);
      return null;
    } finally {
      setLoadingGroupIds(prev => ({ ...prev, [groupId]: false }));
    }
  }, []);

  const fetchInitialData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [listsData, projectsData, usersData] = await Promise.all([
        api.get('/task-lists').catch(() => []),
        api.get('/projects').catch(() => []),
        api.get('/users').catch(() => [])
      ]);

      setTaskLists(prevLists => {
        const prevMap = new Map(prevLists.map(l => [l.id, l]));
        return (listsData || []).map(l => {
          const prev = prevMap.get(l.id);
          return prev && prev.tasks && prev.tasks.length > 0 ? { ...l, tasks: prev.tasks } : l;
        });
      });
      setProjects(projectsData || []);
      setUsers(usersData || []);

      const currentExpanded = expandedListIdsRef.current;
      if (currentExpanded.length > 0) {
        currentExpanded.forEach(gid => fetchGroupTasks(gid));
      }
    } catch (error) {
      console.error('Error fetching task groups data:', error);
      if (!silent) toast('Failed to load data', 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [toast, fetchGroupTasks]);

  useEffect(() => {
    expandedListIdsRef.current = expandedListIds;
  }, [expandedListIds]);

  useEffect(() => {
    if (activeTab === 'favourites' && favouritesView === 'kanban') {
      taskLists
        .filter(l => l.isFavorite && !loadedGroupIds[l.id] && !loadingGroupIds[l.id])
        .forEach(l => fetchGroupTasks(l.id));
    }
  }, [activeTab, favouritesView, taskLists, loadedGroupIds, loadingGroupIds, fetchGroupTasks]);

  useAutoRefresh(fetchInitialData, isActive, ['/task-lists', '/tasks', '/projects', '/users', '/estimations']);

  useEffect(() => {
    fetchInitialData();

    const handleTaskUpdated = (e) => {
      if (e.detail) {
        const targetId = e.detail.id || e.detail.taskNo;
        if (targetId) {
          updateTaskOptimistically(targetId, e.detail);
        }
        fetchTaskListsOnly();
      }
    };

    const handlePopState = () => {
      if (!taskLists || taskLists.length === 0) {
        fetchTaskListsOnly();
      }
    };

    window.addEventListener('taskUpdated', handleTaskUpdated);
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('taskUpdated', handleTaskUpdated);
      window.removeEventListener('popstate', handlePopState);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchInitialData]);

  const fetchTaskListsOnly = async () => {
    try {
      const listsData = await api.get('/task-lists');
      setTaskLists(prevLists => {
        const prevMap = new Map(prevLists.map(l => [l.id, l]));
        return (listsData || []).map(l => {
          const prev = prevMap.get(l.id);
          return prev && prev.tasks && prev.tasks.length > 0 ? { ...l, tasks: prev.tasks } : l;
        });
      });
      expandedListIdsRef.current.forEach(gid => fetchGroupTasks(gid));
    } catch (error) {
      console.error('Error refreshing task groups:', error);
    }
  };

  // Toggle Favorite status
  const handleToggleFavorite = async (list) => {
    if (togglingFavoriteId === list.id) return;
    setTogglingFavoriteId(list.id);
    try {
      const updatedStatus = !list.isFavorite;
      await api.put(`/task-lists/${list.id}`, { isFavorite: updatedStatus });
      toast(updatedStatus ? 'Added to Favourites' : 'Removed from Favourites', 'success');
      await fetchTaskListsOnly();
    } catch (error) {
      console.error('Error toggling favorite:', error);
      toast('Failed to update favorite status', 'error');
    } finally {
      setTogglingFavoriteId(null);
    }
  };

  // Expand / collapse accordion (load group tasks lazily on expand)
  const toggleListAccordion = (id) => {
    const isExpanding = !expandedListIds.includes(id);
    setExpandedListIds(prev => 
      isExpanding ? [...prev, id] : prev.filter(item => item !== id)
    );
    if (isExpanding && !loadedGroupIds[id]) {
      fetchGroupTasks(id);
    }
  };

  // Create Task Group
  const handleSaveGroup = async (e) => {
    e.preventDefault();
    if (!canCreateTG()) {
      alert('You do not have permission to create task groups.', 'error');
      return;
    }
    if (isSavingGroup) return;
    if (!groupForm.name.trim()) {
      alert('Task Group Name is required.', 'warning');
      return;
    }
    if (!groupForm.projectId) {
      alert('Please select a project.', 'warning');
      return;
    }

    setIsSavingGroup(true);
    try {
      await api.post('/task-lists', {
        name: groupForm.name.trim(),
        projectId: groupForm.projectId
      });
      toast('Task Group created successfully!', 'success');
      setShowGroupModal(false);
      setGroupForm({ name: '', projectId: '' });
      fetchTaskListsOnly();
    } catch (error) {
      console.error('Error creating task group:', error);
      alert('Failed to create task group', 'error');
    } finally {
      setIsSavingGroup(false);
    }
  };

  // Inline Rename
  const handleRenameList = async (listId) => {
    const list = taskLists.find(l => l.id === listId);
    if (!list || !canEditTG(list)) {
      alert('You do not have permission to rename this task group.', 'error');
      return;
    }
    if (!editingListName.trim()) {
      alert('Task Group name cannot be empty.', 'warning');
      return;
    }
    try {
      await api.put(`/task-lists/${listId}`, { name: editingListName.trim() });
      setEditingListId(null);
      setEditingListName('');
      fetchTaskListsOnly();
      toast('Task Group renamed successfully!', 'success');
    } catch (error) {
      console.error('Rename list error:', error);
      alert('Failed to rename task group.', 'error');
    }
  };

  // Delete Task Group
  // eslint-disable-next-line no-unused-vars
  const handleDeleteGroup = (list) => {
    const listTasks = (list.tasks || []).filter(t => (t.taskType || '').toLowerCase() !== 'calls/meetings' && t.taskType !== 'Recurring Task' && !t.recurringTemplateId);
    if (listTasks.length > 0) {
      alert(`"${list.name}" has ${listTasks.length} task${listTasks.length > 1 ? 's' : ''}. Remove all tasks from this group before deleting it.`, 'warning', 'Cannot Delete');
      return;
    }
    confirm(
      `Delete "${list.name}" task group?`,
      async () => {
        try {
          await api.delete(`/task-lists/${list.id}`);
          toast('Task Group deleted successfully', 'success');
          fetchTaskListsOnly();
        } catch (error) {
          console.error('Error deleting task group:', error);
          alert('Failed to delete task group', 'error');
        }
      },
      'Delete Task Group'
    );
  };

  // Open Edit inline
  const openEditGroup = (list) => {
    setEditingListId(list.id);
    setEditingListName(list.name);
  };

  const openQuickAddTask = (list) => {
    setTargetGroup(list);
    setTaskForm({
      title: '',
      assignees: localStorage.getItem('lastTaskAssignee') || '',
      priority: 'Medium',
      dueDate: '',
      taskType: 'Task',
      recurrenceFrequency: '',
      recurrenceDetail: ''
    });
    setWeeklyDropdownOpen(false);
    setShowTaskModal(true);
  };

  // Save Quick Add Task
  const handleSaveTask = async (e) => {
    e.preventDefault();
    if (isCreatingTask) return;
    if (!taskForm.title.trim()) {
      alert('Task Title is required.', 'warning');
      return;
    }
    if (!taskForm.assignees && taskForm.taskType !== 'calls/meetings') {
      alert('Assignee is required.', 'warning');
      return;
    }

    setIsCreatingTask(true);
    try {
      const assigneesToSave = taskForm.taskType === 'calls/meetings' ? (user?.id || '') : (taskForm.assignees || null);
      if (assigneesToSave) localStorage.setItem('lastTaskAssignee', assigneesToSave);
      const createdTask = await api.post('/tasks', {
        title: taskForm.title.trim(),
        taskListId: targetGroup.id,
        projectId: targetGroup.projectId || null,
        assignees: assigneesToSave,
        priority: taskForm.priority,
        dueDate: taskForm.taskType === 'calls/meetings' ? null : (taskForm.dueDate ? new Date(taskForm.dueDate).toISOString() : null),
        status: 'To Do',
        taskType: taskForm.taskType || 'Task',
        recurrenceFrequency: taskForm.taskType === 'Recurring Task' ? (taskForm.recurrenceFrequency || null) : null,
        recurrenceDetail: taskForm.taskType === 'Recurring Task' ? (taskForm.recurrenceDetail || null) : null
      });
      toast('Task added successfully!', 'success');
      setShowTaskModal(false);
      setTargetGroup(null);
      await fetchTaskListsOnly();
      if (createdTask) {
        openTaskDetail(createdTask, true);
      }
    } catch (error) {
      console.error('Error creating task:', error);
      alert('Failed to add task', 'error');
    } finally {
      setIsCreatingTask(false);
    }
  };

  // Kanban Drag and Drop Handlers
  const handleDragStart = (e, taskId) => {
    dragTaskId.current = taskId;
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e, listId) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDragOverListId(listId);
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
      setDragOverListId(null);
    }
  };

  const handleDragEnd = () => {
    dragTaskId.current = null;
    setDragOverListId(null);
    stopAutoScroll();
  };

  const handleDrop = async (e, targetListId) => {
    e.preventDefault();
    const taskId = dragTaskId.current;
    if (taskId !== null && targetListId) {
      let taskToUpdate = null;
      for (const list of taskLists) {
        const found = (list.tasks || []).find(t => t.id === taskId);
        if (found) {
          taskToUpdate = found;
          break;
        }
      }

      if (taskToUpdate && taskToUpdate.taskListId !== targetListId) {
        // Optimistic UI update
        setTaskLists(prevLists => {
          return prevLists.map(list => {
            let updatedTasks = (list.tasks || []).filter(t => t.id !== taskId);
            if (list.id === targetListId) {
              const updatedTask = { ...taskToUpdate, taskListId: targetListId };
              updatedTasks = [...updatedTasks, updatedTask];
            }
            return { ...list, tasks: updatedTasks };
          });
        });

        try {
          const targetList = taskLists.find(l => l.id === targetListId) || {};
          const payload = {
            taskListId: targetListId,
            projectId: targetList.projectId || null,
            updatedBy: user?.fullName || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.name || user?.email || 'User'
          };
          await api.put(`/tasks/${taskId}`, payload);
          toast('Task Group updated successfully!', 'success');
          fetchTaskListsOnly();
        } catch (error) {
          console.error('Error changing task group via drop:', error);
          toast('Failed to change task group', 'error');
          fetchInitialData(true);
        }
      }
    }
    dragTaskId.current = null;
    setDragOverListId(null);
  };

  const updateTaskOptimistically = (taskId, fields) => {
    if (!taskId) return;
    const targetStr = String(taskId).toLowerCase();
    setTaskLists(prevLists =>
      prevLists.map(list => ({
        ...list,
        tasks: (list.tasks || []).map(t => {
          const match = String(t.id || '').toLowerCase() === targetStr ||
                        String(t.taskNo || '').toLowerCase() === targetStr ||
                        getDisplayId(t).toLowerCase() === targetStr;
          return match ? { ...t, ...fields } : t;
        })
      }))
    );
  };

  const getAvatarColor = (name) => {
    if (!name) return 'av-blue';
    const c = name.charCodeAt(0) % 5;
    if (c === 0) return 'av-red';
    if (c === 1) return 'av-green';
    if (c === 2) return 'av-orange';
    if (c === 3) return 'av-teal';
    return 'av-blue';
  };

  // Delete task inside details drawer / table (move to archive)
  const handleDeleteTask = async (id, skipConfirm = false) => {
    const doDelete = async () => {
      setDeletingTaskId(id);
      try {
        const allTasks = taskLists.flatMap(l => l.tasks || []);
        const targetTask = allTasks.find(t => t.id === id);
        const prevSt = targetTask?.status && targetTask.status !== 'Archived' && targetTask.status !== 'Archive' ? targetTask.status : 'To Do';
        await api.put(`/tasks/${id}`, { status: 'Archived', previousStatus: prevSt });
        toast('Task moved to Archive', 'success');
        await fetchTaskListsOnly();
      } catch (error) {
        console.error('Error archiving task:', error);
        alert('Failed to move task to Archive', 'error');
      } finally {
        setDeletingTaskId(null);
      }
    };

    if (skipConfirm) {
      await doDelete();
    } else {
      confirm(
        'Delete this task? It will be moved to the Archive.',
        doDelete,
        'Delete Task'
      );
    }
  };

  // Sort task groups
  const sortTaskGroups = (lists) => {
    return [...lists].sort((a, b) => {
      const projA = a.project?.name || '';
      const projB = b.project?.name || '';
      const projCompare = projA.localeCompare(projB, undefined, { sensitivity: 'base' });
      if (projCompare !== 0) return projCompare;
      
      const nameA = a.name || '';
      const nameB = b.name || '';
      return nameA.localeCompare(nameB, undefined, { sensitivity: 'base' });
    });
  };

  // Filter groups
  const getFilteredLists = (lists) => {
    if (!searchQuery.trim()) return lists;
    const query = searchQuery.toLowerCase();
    return lists.filter(list => {
      const nameMatch = list.name.toLowerCase().includes(query);
      const projectMatch = list.project?.name?.toLowerCase().includes(query);
      return nameMatch || projectMatch;
    });
  };

  const sortedTaskLists = sortTaskGroups(taskLists);
  const visibleTaskLists = sortedTaskLists.filter(canViewTG);
  const projectFilteredLists = filterProjectId 
    ? visibleTaskLists.filter(l => l.projectId === filterProjectId)
    : visibleTaskLists;
  const favouriteLists = getFilteredLists(projectFilteredLists.filter(l => l.isFavorite));
  const allLists = getFilteredLists(projectFilteredLists);

  if (loading) {
    return <div className="loading-screen">Loading Task Groups...</div>;
  }

  // Common Accordion rendering function
  const renderAccordion = (list, idx) => {
    const isCollapsed = !expandedListIds.includes(list.id);
    const filteredUsersForList = getFilteredUsersForGroup(list);
    const listTasks = (list.tasks || []).filter(t => t.status !== 'Archived' && t.status !== 'Archive' && (t.taskType || '').toLowerCase() !== 'calls/meetings' && t.taskType !== 'Recurring Task' && !t.recurringTemplateId).sort((a, b) => {
      const titleA = a.title || '';
      const titleB = b.title || '';
      return titleA.localeCompare(titleB, undefined, { sensitivity: 'base' });
    });
    const isGroupLoaded = !!loadedGroupIds[list.id];
    const isGroupLoading = !!loadingGroupIds[list.id] && !isGroupLoaded;
    const displayTaskCount = isGroupLoaded ? listTasks.length : (list.taskCount ?? list._count?.tasks ?? listTasks.length);
    const hasTasks = displayTaskCount > 0;

    return (
      <div key={list.id} className="cu-status-section">
        {/* Section Header */}
        <div className="cu-section-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div className="cu-section-left" style={{ display: 'flex', alignItems: 'center', cursor: 'pointer', flex: 1, minWidth: 0 }} onClick={() => {
            if (hasTasks && editingListId !== list.id) {
              toggleListAccordion(list.id);
            }
          }}>
            <span className="cu-section-chevron" style={{ display: 'flex', alignItems: 'center', visibility: hasTasks ? 'visible' : 'hidden', flexShrink: 0 }}>
              <svg viewBox="0 0 10 6" width="10" height="6" fill="currentColor" style={{ transform: (hasTasks && isCollapsed) ? "rotate(-90deg)" : "none", transition: "transform 0.2s", color: "#94a3b8" }}><path d="M0 0l5 6 5-6z"/></svg>
            </span>

            {editingListId === list.id ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }} onClick={(e) => e.stopPropagation()}>
                <input
                  className="saas-input"
                  value={editingListName}
                  onChange={(e) => setEditingListName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      handleRenameList(list.id);
                    } else if (e.key === 'Escape') {
                      setEditingListId(null);
                      setEditingListName('');
                    }
                  }}
                  autoFocus
                  style={{ height: '32px', fontSize: '0.85rem', padding: '0 0.5rem', borderRadius: '6px', border: '1px solid #cbd5e1', width: '100%', maxWidth: '200px' }}
                />
                <button
                  onClick={() => handleRenameList(list.id)}
                  style={{ background: '#2563eb', color: 'white', border: 'none', borderRadius: '6px', width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }}
                  title="Save"
                >
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12"></polyline></svg>
                </button>
                <button
                  onClick={() => { setEditingListId(null); setEditingListName(''); }}
                  style={{ background: '#f1f5f9', color: '#64748b', border: 'none', borderRadius: '6px', width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }}
                  title="Cancel"
                >
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                </button>
              </div>
            ) : (
              <>
                <span className="cu-section-title" style={{ fontWeight: 600, fontSize: '12px', color: '#2563eb' }}>{list.name}</span>
                {list.project && (
                  <span className="tg-project-badge" style={{ fontSize: '0.7rem' }}>
                    {list.project.name}
                  </span>
                )}
                <span className="cu-section-count" style={{ fontSize: '0.75rem', color: '#64748b', background: '#f1f5f9', padding: '0.15rem 0.4rem', borderRadius: '12px', fontWeight: '700', flexShrink: 0 }}>{displayTaskCount}</span>
              </>
            )}
          </div>

          <div className="cu-section-right" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0, marginLeft: '0.5rem' }}>
            <button
              onClick={(e) => {
                e.stopPropagation();
                handleToggleFavorite(list);
              }}
              disabled={togglingFavoriteId === list.id}
              style={{
                background: 'none',
                border: 'none',
                cursor: togglingFavoriteId === list.id ? 'not-allowed' : 'pointer',
                padding: 0,
                display: 'flex',
                alignItems: 'center',
                color: list.isFavorite ? '#eab308' : '#cbd5e1',
                transition: 'transform 0.15s, color 0.15s',
                flexShrink: 0,
                opacity: togglingFavoriteId === list.id ? 0.6 : 1
              }}
              className="tg-accordion-star-btn"
              title={list.isFavorite ? 'Remove from Favourites' : 'Add to Favourites'}
            >
              {togglingFavoriteId === list.id ? (
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ animation: 'spin 1s linear infinite' }}>
                  <circle cx="12" cy="12" r="10" strokeOpacity="0.25"/>
                  <path d="M12 2a10 10 0 0 1 10 10" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" width="16" height="16" fill={list.isFavorite ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2">
                  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
                </svg>
              )}
            </button>
            {can('tasks', 'create') && (
              <button
                style={{ background: 'none', border: 'none', color: '#2563eb', cursor: 'pointer', padding: '0.25rem', display: 'flex', alignItems: 'center' }}
                title="Add Task to Group"
                onClick={(e) => {
                  e.stopPropagation();
                  openQuickAddTask(list);
                }}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
              </button>
            )}
            {canEditTG(list) && editingListId !== list.id && (
              <button
                style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', padding: '0.25rem', display: 'flex', alignItems: 'center' }}
                title="Rename Category"
                onClick={(e) => {
                  e.stopPropagation();
                  openEditGroup(list);
                }}
              >
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
              </button>
            )}
          </div>
        </div>

        {!isCollapsed && isGroupLoading && (
          <div style={{ padding: '0.85rem 2rem', color: '#64748b', fontSize: '0.85rem' }}>Loading tasks...</div>
        )}

        {!isCollapsed && !isGroupLoading && hasTasks && (() => {
          const allTasks = (list.tasks || []).filter(t => (t.taskType || '').toLowerCase() !== 'calls/meetings' && t.taskType !== 'Recurring Task' && !t.recurringTemplateId);
          const firstStatusWithTasks = COLUMNS.find(c => allTasks.some(t => (t.status || 'To Do') === c.id))?.id || null;

          return (
            <div className="cu-list-root task-group-sections" style={{ marginTop: '0.5rem', marginBottom: '1.5rem' }}>
              {COLUMNS.map(col => {
                const meta = STATUS_HEADER_META[col.id] || { bg: '#f1f5f9', fg: '#475569', dotColor: '#94a3b8', isDone: false };
                const statusTasks = allTasks.filter(t => (t.status || 'To Do') === col.id);
                const isStatusExpanded = expandedStatusSections[list.id] !== undefined
                  ? expandedStatusSections[list.id] === col.id
                  : firstStatusWithTasks === col.id;
                const isStatusCollapsed = !isStatusExpanded;

                return (
                  <div key={col.id} className="cu-status-section" style={{ marginBottom: '1rem' }}>
                    {/* Section Header */}
                    <div className="cu-section-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.35rem 0.75rem', paddingLeft: '2rem', background: 'transparent', borderRadius: '0', border: 'none' }}>
                      <div className="cu-section-left" onClick={() => toggleStatusSection(list.id, col.id)} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
                      <span className="cu-section-chevron">
                        <svg viewBox="0 0 10 6" width="10" height="6" fill="currentColor" style={{ transform: isStatusCollapsed ? "rotate(-90deg)" : "none", transition: "transform 0.2s", color: "#94a3b8" }}>
                          <path d="M0 0l5 6 5-6z"/>
                        </svg>
                      </span>
                      <span className="cu-status-pill" style={{ color: meta.bg, fontSize: '0.68rem', fontWeight: '700', padding: '0', background: 'transparent', border: 'none' }}>
                        {col.label}
                      </span>
                      <span className="cu-section-count" style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: '700', background: '#e2e8f0', padding: '0.1rem 0.4rem', borderRadius: '10px' }}>{statusTasks.length}</span>
                    </div>
                  </div>

                  {/* Task Table if section is not collapsed */}
                  {!isStatusCollapsed && (statusTasks.length > 0 || can('tasks', 'create')) && (
                    <div className="cu-table-wrapper" style={{ overflow: 'hidden', background: 'white', marginTop: '0.5rem', marginLeft: '2rem', marginRight: '1rem' }}>
                      <table className="cu-table" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                        <thead>
                          <tr className="cu-thead-row" style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                            <th className="cu-th cu-th-name" style={{ padding: '0.85rem 1.25rem', fontSize: '12px', fontWeight: 600, color: '#475569', width: '60%', textAlign: 'left' }}>Name</th>
                            <th className="cu-th cu-th-delivery" style={{ padding: '0.85rem 1.25rem', fontSize: '12px', fontWeight: 600, color: '#475569', width: '20%', textAlign: 'center' }}>Due Date</th>
                            <th className="cu-th cu-th-actions" style={{ padding: '0.85rem 1.25rem', fontSize: '12px', fontWeight: 600, color: '#475569', width: '20%', textAlign: 'right' }}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(() => {
                            const mainTasks = statusTasks.filter(t => !t.parentId || !statusTasks.some(p => p.id === t.parentId));
                            const sortedMainTasks = [...mainTasks].sort((a, b) => {
                              const titleA = a.title || '';
                              const titleB = b.title || '';
                              return titleA.localeCompare(titleB, undefined, { sensitivity: 'base' });
                            });

                            const renderedTasks = sortedMainTasks.flatMap(task => {
                              const subTasks = allTasks.filter(t => t.parentId === task.id);
                              const isExpanded = !!expandedSubtasks[task.id];
                              const relDate = formatRelativeDueDate(task.dueDate);

                              const parentRow = (
                                <tr key={task.id} className="cu-row" onClick={() => openTaskDetail(task)} style={{ borderBottom: '1px solid #f1f5f9', cursor: 'pointer', transition: 'background 0.15s' }}>
                                  <td className="cu-td cu-td-name">
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flex: 1, minWidth: 0 }}>
                                      {subTasks.length > 0 && (
                                        <button
                                          style={{ background: 'none', border: 'none', padding: '0.25rem', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setExpandedSubtasks(prev => ({ ...prev, [task.id]: !prev[task.id] }));
                                          }}
                                          title={isExpanded ? "Collapse Subtasks" : "Expand Subtasks"}
                                        >
                                          <svg viewBox="0 0 10 6" width="8" height="8" fill="currentColor" style={{ transform: isExpanded ? "none" : "rotate(-90deg)", transition: "transform 0.15s", color: "#64748b" }}><path d="M0 0l5 6 5-6z"/></svg>
                                        </button>
                                      )}
                                      <TaskTitleTooltip text={`${getDisplayId(task)} ${task.title || 'Untitled Task'}`}>
                                        <span className="cu-task-id-prefix">{getDisplayId(task)}</span>
                                        <span className="cu-task-title" style={{ fontSize: '12px', fontWeight: 400, color: '#0f172a' }}>{task.title || 'Untitled Task'}</span>
                                      </TaskTitleTooltip>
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
                                            border: '1px solid #bfdbfe'
                                          }}
                                          title={`${subTasks.length} Subtasks`}
                                        >
                                          {subTasks.length}
                                        </span>
                                      )}
                                      {can('tasks', 'create') && (
                                        <button
                                          className="cu-hover-subtask-btn"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setExpandedSubtasks(prev => ({ ...prev, [task.id]: true }));
                                            setInlineSubtaskParentId(task.id);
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
                                      )}
                                    </div>
                                  </td>
                                   <td className="cu-td cu-td-delivery" onClick={e => e.stopPropagation()} style={{ padding: '0.85rem 1.25rem', textAlign: 'center' }}>
                                     <div className="cu-inline-field-wrapper cu-date-cell" style={{ cursor: canEditTask(task) ? 'pointer' : 'default', justifyContent: 'center' }}>
                                       <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke={task.status === 'Delivered' ? '#16a34a' : relDate?.isOverdue ? '#ea580c' : '#64748b'} strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                                       <span className="cu-date-text" style={{ color: task.status === 'Delivered' ? '#16a34a' : relDate?.isOverdue ? '#ea580c' : '#475569', fontSize: '0.75rem' }}>{task.dueDate ? formatDDMonDate(task.dueDate) : '-'}</span>
                                       <input 
                                         type="date" 
                                         className="cu-date-hidden-input" 
                                         value={task.dueDate ? new Date(task.dueDate).toISOString().split('T')[0] : ''} 
                                         disabled={!canEditTask(task)} 
                                         onClick={(e) => { e.stopPropagation(); if (canEditTask(task)) { try { e.target.showPicker(); } catch (err) {} } }} 
                                         onChange={(e) => { 
                                           e.stopPropagation(); 
                                           const val = e.target.value; 
                                           const newDueDate = val ? new Date(val).toISOString() : null;
                                           updateTaskOptimistically(task.id, { dueDate: newDueDate });
                                           api.put(`/tasks/${task.id}`, { dueDate: newDueDate }).catch(err => console.error(err));
                                         }} 
                                         style={{ cursor: canEditTask(task) ? 'pointer' : 'default' }} 
                                       />
                                     </div>
                                   </td>
                                  <td className="cu-td cu-td-actions" onClick={e => e.stopPropagation()} style={{ padding: '0.85rem 1.25rem' }}>
                                    <div className="cu-row-actions" style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', alignItems: 'center' }}>
                                      {(() => {
                                        const assignVal = task.assignees || '';
                                        const uObj = assignVal ? users.find(u => u.id === assignVal) : null;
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
                                                  updateTaskOptimistically(task.id, { assignees: val });
                                                  api.put(`/tasks/${task.id}`, { assignees: val, updatedBy: updatedByName }).catch(err => console.error(err));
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
                                                <option value="">Unassigned</option>
                                                {filteredUsersForList.map(u => { const n = u.firstName || u.fullName?.split(' ')[0] || 'Unknown'; return <option key={u.id} value={u.id}>{n}</option>; })}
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
                                               updateTaskOptimistically(task.id, { priority: newPriority });
                                               api.put(`/tasks/${task.id}`, { priority: newPriority, updatedBy: updatedByName }).catch(err => console.error(err));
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

                                      {canDeleteTask(task) && (
                                        <button 
                                          className="cu-act-btn danger" 
                                          disabled={deletingTaskId === task.id}
                                          onClick={() => handleDeleteTask(task.id)} 
                                          title="Delete" 
                                          style={{ background: 'none', border: 'none', color: '#ef4444', cursor: deletingTaskId === task.id ? 'not-allowed' : 'pointer', padding: '0.25rem', opacity: deletingTaskId === task.id ? 0.6 : 1 }}
                                        >
                                          {deletingTaskId === task.id ? (
                                            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" style={{ animation: 'spin 1s linear infinite' }}><circle cx="12" cy="12" r="10" strokeOpacity="0.25"/><path d="M12 2a10 10 0 0 1 10 10" /></svg>
                                          ) : (
                                            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                                          )}
                                        </button>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );

                              const rows = [parentRow];

                              // Inline subtask creation row
                              if (inlineSubtaskParentId === task.id) {
                                rows.push(
                                  <tr key={`add-sub-${task.id}`} className="cu-inline-row animate-fade-in" style={{ background: '#f8fafc' }}>
                                    <td colSpan="3" style={{ paddingLeft: '2.5rem' }}>
                                      <div className="new-task-inline-bar" style={{ borderLeft: '2px solid #2563eb', paddingLeft: '8px' }} onClick={e => e.stopPropagation()}>
                                        <div className="ntib-left">
                                          <span className="ntib-dotted-circle"></span>
                                          <input
                                            type="text"
                                            placeholder="Subtask Name or type '/' for commands"
                                            value={subtaskTitle}
                                            onChange={e => setSubtaskTitle(e.target.value)}
                                            onKeyDown={e => { if (e.key === 'Enter' && !inlineSubtaskSaving) handleInlineSubtaskSave(task); if (e.key === 'Escape') setInlineSubtaskParentId(null); }}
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
                                              {filteredUsersForList.map(u => { const n = u.fullName || `${u.firstName||''} ${u.lastName||''}`.trim() || 'Unknown'; return <option key={u.id} value={u.id}>{n}</option>; })}
                                            </select>
                                            {subtaskAssignee && <span className="ntib-badge">{initials((users.find(u => u.id === subtaskAssignee) || {}).fullName || subtaskAssignee)}</span>}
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
                                              <option value="Critical">Critical Priority</option>
                                              <option value="High">High Priority</option>
                                              <option value="Medium">Medium Priority</option>
                                              <option value="Low">Low Priority</option>
                                            </select>
                                            {subtaskPriority && <span className="ntib-badge priority-color">{subtaskPriority}</span>}
                                          </div>
                                          
                                          <button type="button" className="ntib-cancel-btn" onClick={() => setInlineSubtaskParentId(null)}>Cancel</button>
                                          <button type="button" className="ntib-save-btn" disabled={inlineSubtaskSaving} onClick={() => handleInlineSubtaskSave(task)}>{inlineSubtaskSaving ? 'Saving...' : 'Save ↵'}</button>
                                        </div>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              }

                              if (isExpanded) {
                                const sortedSubtasks = [...subTasks].sort((a, b) => {
                                  const titleA = a.title || '';
                                  const titleB = b.title || '';
                                  return titleA.localeCompare(titleB, undefined, { sensitivity: 'base' });
                                });

                                sortedSubtasks.forEach(sub => {
                                  const subRelDate = formatRelativeDueDate(sub.dueDate);

                                  rows.push(
                                    <tr key={sub.id} className="cu-row cu-subtask-row" onClick={() => openTaskDetail(sub)} style={{ borderBottom: '1px solid #f1f5f9', cursor: 'pointer', transition: 'background 0.15s', background: '#f8fafc' }}>
                                      <td className="cu-td cu-td-name">
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flex: 1, minWidth: 0 }}>
                                          <span className="cu-subtask-indicator" style={{ color: '#94a3b8', marginRight: '2px', fontSize: '1rem', fontWeight: 'bold' }}>↳</span>
                                          <TaskTitleTooltip text={`${getDisplayId(sub)} ${sub.title || 'Untitled Subtask'}`}>
                                            <span className="cu-task-id-prefix">{getDisplayId(sub)}</span>
                                            <span className="cu-task-title" style={{ fontSize: '12px', fontWeight: 400, color: '#475569' }}>{sub.title || 'Untitled Subtask'}</span>
                                          </TaskTitleTooltip>
                                        </div>
                                      </td>
                                      <td className="cu-td cu-td-delivery" onClick={e => e.stopPropagation()} style={{ padding: '0.85rem 1.25rem', textAlign: 'center' }}>
                                         <div className="cu-inline-field-wrapper cu-date-cell" style={{ cursor: canEditTask(sub) ? 'pointer' : 'default', justifyContent: 'center' }}>
                                           <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke={sub.status === 'Delivered' ? '#16a34a' : subRelDate?.isOverdue ? '#ea580c' : '#64748b'} strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                                           <span className="cu-date-text" style={{ color: sub.status === 'Delivered' ? '#16a34a' : subRelDate?.isOverdue ? '#ea580c' : '#475569', fontSize: '0.75rem' }}>{sub.dueDate ? formatDDMonDate(sub.dueDate) : '-'}</span>
                                           <input 
                                             type="date" 
                                             className="cu-date-hidden-input" 
                                             value={sub.dueDate ? new Date(sub.dueDate).toISOString().split('T')[0] : ''} 
                                             disabled={!canEditTask(sub)} 
                                             onClick={(e) => { e.stopPropagation(); if (canEditTask(sub)) { try { e.target.showPicker(); } catch (err) {} } }} 
                                             onChange={(e) => { 
                                               e.stopPropagation(); 
                                               const val = e.target.value; 
                                               const newDueDate = val ? new Date(val).toISOString() : null;
                                               updateTaskOptimistically(sub.id, { dueDate: newDueDate });
                                               api.put(`/tasks/${sub.id}`, { dueDate: newDueDate }).catch(err => console.error(err));
                                             }} 
                                             style={{ cursor: canEditTask(sub) ? 'pointer' : 'default' }} 
                                           />
                                         </div>
                                       </td>
                                      <td className="cu-td cu-td-actions" onClick={e => e.stopPropagation()} style={{ padding: '0.85rem 1.25rem' }}>
                                        <div className="cu-row-actions" style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end', alignItems: 'center' }}>
                                          {(() => {
                                            const assignVal = sub.assignees || '';
                                            const uObj = assignVal ? users.find(u => u.id === assignVal) : null;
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
                                                     updateTaskOptimistically(sub.id, { assignees: val });
                                                     api.put(`/tasks/${sub.id}`, { assignees: val, updatedBy: updatedByName }).catch(err => console.error(err));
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
                                                    <option value="">Unassigned</option>
                                                    {filteredUsersForList.map(u => { const n = u.firstName || u.fullName?.split(' ')[0] || 'Unknown'; return <option key={u.id} value={u.id}>{n}</option>; })}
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
                                                   updateTaskOptimistically(sub.id, { priority: newPriority });
                                                   api.put(`/tasks/${sub.id}`, { priority: newPriority, updatedBy: updatedByName }).catch(err => console.error(err));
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
                                          {canDeleteTask(sub) && (
                                            <button 
                                              className="cu-act-btn danger" 
                                              disabled={deletingTaskId === sub.id}
                                              onClick={() => handleDeleteTask(sub.id)} 
                                              title="Delete" 
                                              style={{ background: 'none', border: 'none', color: '#ef4444', cursor: deletingTaskId === sub.id ? 'not-allowed' : 'pointer', padding: '0.25rem', opacity: deletingTaskId === sub.id ? 0.6 : 1 }}
                                            >
                                              {deletingTaskId === sub.id ? (
                                                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" style={{ animation: 'spin 1s linear infinite' }}><circle cx="12" cy="12" r="10" strokeOpacity="0.25"/><path d="M12 2a10 10 0 0 1 10 10" /></svg>
                                              ) : (
                                                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
                                              )}
                                            </button>
                                          )}
                                        </div>
                                      </td>
                                    </tr>
                                  );
                                });
                              }

                              return rows;
                            });

                            const isInline = inlineAdd && inlineAdd.taskListId === list.id && inlineAdd.statusId === col.id;

                            if (isInline) {
                              renderedTasks.push(
                                <tr key="inline-add-row" className="cu-inline-row animate-fade-in">
                                  <td colSpan="3" style={{ padding: '8px' }}>
                                    <div className="new-task-inline-bar" onClick={e => e.stopPropagation()}>
                                      <div className="ntib-left">
                                        <span className="ntib-dotted-circle"></span>
                                        <input
                                          ref={inlineInputRef}
                                          type="text"
                                          placeholder="Task Name or type '/' for commands"
                                          value={inlineTitle}
                                          onChange={e => setInlineTitle(e.target.value)}
                                          onKeyDown={e => { if (e.key === 'Enter' && !isSavingInline) submitInlineAdd(); if (e.key === 'Escape') closeInlineAdd(); }}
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
                                            {filteredUsersForList.map(u => { const n = u.fullName || `${u.firstName||''} ${u.lastName||''}`.trim() || 'Unknown'; return <option key={u.id} value={u.id}>{n}</option>; })}
                                          </select>
                                          {inlineAssignee && <span className="ntib-badge">{initials((users.find(u => u.id === inlineAssignee) || {}).fullName || inlineAssignee)}</span>}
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
                                            {Object.keys(PRIORITY_FLAGS).map(p => <option key={p} value={p}>{p} Priority</option>)}
                                          </select>
                                          {inlinePriority && <span className="ntib-badge priority-color">{inlinePriority}</span>}
                                        </div>

                                        <button type="button" className="ntib-cancel-btn" onClick={closeInlineAdd}>Cancel</button>
                                        <button type="button" className="ntib-save-btn" disabled={isSavingInline} onClick={submitInlineAdd}>{isSavingInline ? 'Saving...' : 'Save ↵'}</button>
                                      </div>
                                    </div>
                                  </td>
                                </tr>
                              );
                            } else if (can('tasks', 'create')) {
                              renderedTasks.push(
                                <tr key="add-task-row" className="cu-add-row" onClick={(e) => { e.stopPropagation(); openInlineAdd(list.id, col.id); }}>
                                  <td colSpan="3">
                                    <span className="cu-add-icon">+</span>
                                    <span className="cu-add-text">Add Task</span>
                                  </td>
                                </tr>
                              );
                            }

                            return renderedTasks;
                          })()}
                      </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
            </div>
          );
        })()}
      </div>
    );
  };

  const renderKanbanBoard = (favouriteLists) => {
    const statusOrder = COLUMNS.map(c => c.id);
    return (
      <div className="kanban-board" onDragOver={handleBoardDragOver} onDragLeave={handleBoardDragLeave}>
        {favouriteLists.map(list => {
          const listTasks = (list.tasks || [])
            .filter(t => t.status !== 'Archived' && t.status !== 'Archive' && (t.taskType || '').toLowerCase() !== 'calls/meetings' && t.taskType !== 'Recurring Task' && !t.recurringTemplateId)
            .sort((a, b) => {
              const idxA = statusOrder.indexOf(a.status || 'To Do');
              const idxB = statusOrder.indexOf(b.status || 'To Do');
              const indexA = idxA === -1 ? 99 : idxA;
              const indexB = idxB === -1 ? 99 : idxB;
              if (indexA !== indexB) return indexA - indexB;
              return (a.title || '').localeCompare(b.title || '', undefined, { sensitivity: 'base' });
            });
          const isDragOver = dragOverListId === list.id;

          return (
            <div
              key={list.id}
              className={`kanban-col-clickup ${isDragOver ? 'drag-over' : ''}`}
              onDragOver={e => handleDragOver(e, list.id)}
              onDrop={e => handleDrop(e, list.id)}
              onDragLeave={handleDragLeave}
            >
              {/* Column Header */}
              <div className="col-clickup-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', paddingBottom: '0.5rem', borderBottom: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}>
                  <span className="col-clickup-label" style={{ fontWeight: 800, fontSize: '0.85rem', color: '#1e293b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={list.name}>
                    {list.name}
                  </span>
                  <span className="col-clickup-count" style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', background: '#e2e8f0', padding: '0.1rem 0.4rem', borderRadius: '10px' }}>
                    {listTasks.length}
                  </span>
                </div>
                {can('tasks', 'create') && (
                  <button
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#2563eb',
                      cursor: 'pointer',
                      fontSize: '1.25rem',
                      fontWeight: 'bold',
                      padding: '0 0.25rem',
                      display: 'flex',
                      alignItems: 'center'
                    }}
                    onClick={() => openQuickAddTask(list)}
                    title="Add Task to Group"
                  >
                    +
                  </button>
                )}
              </div>

              {/* Cards Container */}
              <div className="col-clickup-cards">
                {listTasks.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '3rem 1rem', color: '#94a3b8', fontSize: '0.85rem', fontStyle: 'italic' }}>
                    No tasks yet.
                  </div>
                ) : (
                  listTasks.map(task => {
                    const assignees = task.assignees ? task.assignees.split(',').map(a => a.trim()).filter(Boolean) : [];
                    const relativeDate = formatRelativeDueDate(task.dueDate);
                    const statusMeta = STATUS_HEADER_META[task.status] || { bg: '#f1f5f9', fg: '#475569', dotColor: '#94a3b8', isDone: false };

                    return (
                      <div
                        key={task.id}
                        id={`task-${task.id}`}
                        className="task-card-clickup animate-fade-in"
                        draggable={true}
                        onDragStart={e => handleDragStart(e, task.id)}
                        onDragEnd={handleDragEnd}
                        onClick={() => openTaskDetail(task)}
                        style={{
                          background: 'white',
                          border: '1.5px solid #e2e8f0',
                          borderRadius: '10px',
                          padding: '0.75rem',
                          cursor: 'pointer',
                          transition: 'all 0.15s',
                          boxShadow: '0 1px 3px rgba(0,0,0,0.02)'
                        }}
                      >
                        {/* Card Header: Task ID & Status */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                          <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#94a3b8' }}>
                            {getDisplayId(task)}
                          </span>
                          <span
                            style={{
                              fontSize: '0.62rem',
                              fontWeight: 800,
                              textTransform: 'uppercase',
                              color: statusMeta.bg,
                              background: 'transparent'
                            }}
                          >
                            {task.status}
                          </span>
                        </div>

                        {/* Title */}
                        <div style={{ fontWeight: 600, fontSize: '0.85rem', color: '#0f172a', marginBottom: '0.5rem', wordBreak: 'break-word', lineHeight: '1.4' }}>
                          {task.title}
                        </div>

                        {/* Meta Row: Assignees & Due Date & Priority */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '0.5rem', flexWrap: 'wrap', gap: '0.25rem' }}>
                          {/* Assignees */}
                          <div style={{ display: 'flex', alignItems: 'center' }}>
                            {assignees.length === 0 ? (
                              <div style={{ width: '20px', height: '20px', borderRadius: '50%', background: '#f1f5f9', border: '1px solid #cbd5e1', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#94a3b8' }} title="Unassigned">
                                <svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
                              </div>
                            ) : (
                              <div style={{ display: 'flex', alignItems: 'center', marginLeft: '2px' }}>
                                {assignees.slice(0, 2).map(a => {
                                  const uObj = users.find(u => u.id === a);
                                  const dispName = uObj ? (uObj.fullName || `${uObj.firstName || ''} ${uObj.lastName || ''}`.trim() || 'Unknown') : 'Unknown';
                                  return (
                                    <div
                                      key={a}
                                      className={`card-clickup-avatar ${getAvatarColor(dispName)}`}
                                      style={{ width: '20px', height: '20px', fontSize: '0.65rem', marginLeft: '-4px', border: '1.5px solid white' }}
                                      title={dispName}
                                    >
                                      {initials(dispName)}
                                    </div>
                                  );
                                })}
                                {assignees.length > 2 && (
                                  <div
                                    className="card-clickup-avatar av-blue"
                                    style={{ width: '20px', height: '20px', fontSize: '0.65rem', marginLeft: '-4px', border: '1.5px solid white', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                                    title={`${assignees.length - 2} more`}
                                  >
                                    +{assignees.length - 2}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Due Date & Priority */}
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            {relativeDate && (
                              <span
                                style={{
                                  fontSize: '0.7rem',
                                  fontWeight: 600,
                                  color: task.status === 'Delivered' ? '#10b981' : relativeDate.isOverdue ? '#ef4444' : relativeDate.isToday ? '#f59e0b' : '#64748b',
                                  background: task.status === 'Delivered' ? '#ecfdf5' : relativeDate.isOverdue ? '#fef2f2' : relativeDate.isToday ? '#fffbeb' : '#f1f5f9',
                                  padding: '2px 6px',
                                  borderRadius: '4px',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '2px'
                                }}
                                title={task.dueDate ? `Due date: ${new Date(task.dueDate).toLocaleDateString()}` : ''}
                              >
                                <svg viewBox="0 0 24 24" width="8" height="8" fill="none" stroke="currentColor" strokeWidth="2.5"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                                {relativeDate.text}
                              </span>
                            )}
                            <PriorityFlag priority={task.priority} />
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="tg-page-container">
      <div className="tg-header-row" style={{ marginBottom: '1.5rem' }}>
        <div className="tg-actions-area" style={{ display: 'flex', width: '100%', justifyContent: 'flex-end', flexWrap: 'wrap', gap: '1rem' }}>
          {canCreateTG() && (
            <button className="tg-btn-primary" onClick={() => { setGroupForm({ name: '', projectId: '' }); setShowGroupModal(true); }}>
              <span>+ Add Task Group</span>
            </button>
          )}
        </div>
      </div>

      {/* TABS NAVIGATION & VIEW MODE TOGGLE */}
      <div className="tg-tabs-nav-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
        <div className="tg-tabs-nav" style={{ marginBottom: 0 }}>
          <button
            className={`tg-tab-btn ${activeTab === 'favourites' ? 'active' : ''}`}
            onClick={() => setActiveTab('favourites')}
          >
            Favourites
          </button>
          <button
            className={`tg-tab-btn ${activeTab === 'all' ? 'active' : ''}`}
            onClick={() => setActiveTab('all')}
          >
            All Groups
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
          <div className="tg-filter-group-project" ref={projectDropdownRef} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', position: 'relative' }}>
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
                  {filterProjectId ? (projects.find(p => p.id === filterProjectId)?.name || 'All Projects') : 'All Projects'}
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
                        fontSize: '12px',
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
                        setFilterProjectId('');
                        setProjectDropdownOpen(false);
                        setProjectSearchTerm('');
                      }}
                      style={{
                        padding: '0.4rem 0.75rem',
                        fontSize: '12px',
                        color: filterProjectId === '' ? '#2563eb' : '#475569',
                        fontWeight: filterProjectId === '' ? 600 : 'normal',
                        background: filterProjectId === '' ? '#eff6ff' : 'transparent',
                        cursor: 'pointer',
                        borderRadius: '4px'
                      }}
                    >
                      All Projects
                    </div>
                    {projects
                      .slice()
                      .sort((a, b) => a.name.localeCompare(b.name))
                      .filter(p => p.name.toLowerCase().includes(projectSearchTerm.toLowerCase()))
                      .map(p => (
                        <div
                          key={p.id}
                          className="project-dropdown-item"
                          onClick={() => {
                            setFilterProjectId(p.id);
                            setProjectDropdownOpen(false);
                            setProjectSearchTerm('');
                          }}
                          style={{
                            padding: '0.4rem 0.75rem',
                            fontSize: '12px',
                            color: filterProjectId === p.id ? '#2563eb' : '#475569',
                            fontWeight: filterProjectId === p.id ? 600 : 'normal',
                            background: filterProjectId === p.id ? '#eff6ff' : 'transparent',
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
                    {projects.filter(p => p.name.toLowerCase().includes(projectSearchTerm.toLowerCase())).length === 0 && (
                      <div style={{ padding: '0.5rem 0.75rem', fontSize: '0.8rem', color: '#94a3b8', textAlign: 'center' }}>
                        No projects found
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {activeTab === 'favourites' && visibleTaskLists.filter(l => l.isFavorite).length > 0 && (
            <div className="view-toggle">
              <button className={favouritesView === 'list' ? 'active' : ''} onClick={() => setFavouritesView('list')}>List</button>
              <button className={favouritesView === 'kanban' ? 'active' : ''} onClick={() => setFavouritesView('kanban')}>Kanban</button>
            </div>
          )}
        </div>
      </div>

      {/* TAB CONTENT */}
      {activeTab === 'favourites' ? (
        <div className="tg-section">
          {favouriteLists.length === 0 ? (
            <div className="tg-empty-section-message">
              No favourites added yet. Click the star icon next to any group name to add it here.
            </div>
          ) : favouritesView === 'kanban' ? (
            renderKanbanBoard(favouriteLists)
          ) : (
            <div className="cu-list-root">
              {favouriteLists.map((list, idx) => renderAccordion(list, idx))}
            </div>
          )}
        </div>
      ) : (
        <div className="tg-section">
          {allLists.length === 0 ? (
            <div className="tg-empty-section-message">
              No task groups found. Click "+ Add Task Group" to create one.
            </div>
          ) : (
            <div className="cu-list-root">
              {allLists.map((list, idx) => renderAccordion(list, idx))}
            </div>
          )}
        </div>
      )}

      {/* TASK GROUP FORM MODAL (ADD ONLY) */}
      {showGroupModal && (
        <div className="tg-modal-overlay">
          <div className="tg-modal">
            <div className="tg-modal-header">
              <h3>Add New Task Group</h3>
              <button className="tg-modal-close" onClick={() => setShowGroupModal(false)}>✕</button>
            </div>
            <form onSubmit={handleSaveGroup}>
              <div className="tg-modal-body">
                <div className="tg-form-field">
                  <label>Task Group Name *</label>
                  <input
                    type="text"
                    required
                    value={groupForm.name}
                    onChange={(e) => setGroupForm({ ...groupForm, name: e.target.value })}
                    placeholder="e.g. UI issues, Backend bugs, Marketing, etc."
                  />
                </div>
                <div className="tg-form-field">
                  <label>Associate with Project *</label>
                  <select
                    required
                    value={groupForm.projectId}
                    onChange={(e) => setGroupForm({ ...groupForm, projectId: e.target.value })}
                  >
                    <option value="">-- Select Project --</option>
                    {projects.filter(proj => tgCreateLevel === 'All' || isTeamLeadOrAdmin || isMemberOfProject(proj.id)).map((proj) => (
                      <option key={proj.id} value={proj.id}>
                        {proj.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="tg-modal-footer">
                <button type="button" className="tg-btn-secondary" onClick={() => setShowGroupModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="tg-btn-primary" disabled={isSavingGroup} style={{ opacity: isSavingGroup ? 0.7 : 1, cursor: isSavingGroup ? 'not-allowed' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
                  {isSavingGroup ? (
                    <>
                      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ animation: 'spin 1s linear infinite' }}>
                        <circle cx="12" cy="12" r="10" strokeOpacity="0.25"></circle>
                        <path d="M12 2a10 10 0 0 1 10 10" strokeLinecap="round"></path>
                      </svg>
                      Saving...
                    </>
                  ) : (
                    'Save Group'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* QUICK ADD TASK MODAL */}
      {showTaskModal && targetGroup && (
        <div className="tg-modal-overlay">
          <div className="tg-modal">
            <div className="tg-modal-header">
              <h3>Add Task to "{targetGroup.name}"</h3>
              <button className="tg-modal-close" onClick={() => setShowTaskModal(false)}>✕</button>
            </div>
            <form onSubmit={handleSaveTask}>
              <div className="tg-modal-body">
                <div className="tg-form-field">
                  <label>Task Title *</label>
                  <input
                    type="text"
                    required
                    value={taskForm.title}
                    onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })}
                    placeholder="Enter task description..."
                  />
                </div>
                {taskForm.taskType !== 'calls/meetings' && (
                  <div className="tg-form-field">
                    <label>Assignee *</label>
                    <select
                      required={taskForm.taskType !== 'calls/meetings'}
                      value={taskForm.assignees}
                      onChange={(e) => setTaskForm({ ...taskForm, assignees: e.target.value })}
                    >
                      <option value="">-- Select Assignee --</option>
                      {getFilteredUsersForGroup(targetGroup).map((usr) => (
                        <option key={usr.id} value={usr.id}>
                          {usr.fullName || `${usr.firstName || ''} ${usr.lastName || ''}`}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="tg-form-field">
                  <label>Type</label>
                  <select
                    value={taskForm.taskType || 'Task'}
                    onChange={(e) => {
                      const type = e.target.value;
                      let recurrenceFrequency = '';
                      let recurrenceDetail = '';
                      if (type === 'Recurring Task') {
                        recurrenceFrequency = 'Weekly';
                        recurrenceDetail = 'Monday';
                      }
                      setTaskForm({ ...taskForm, taskType: type, recurrenceFrequency, recurrenceDetail });
                      setWeeklyDropdownOpen(false);
                    }}
                  >
                    <option value="Task">Task</option>
                    <option value="Bug">Bug</option>
                    <option value="calls/meetings">Calls/Meetings</option>
                    <option value="Recurring Task">Recurring Task</option>
                  </select>
                </div>
                {taskForm.taskType === 'Recurring Task' && (
                  <>
                    <div className="tg-form-field">
                      <label>Recurrence</label>
                      <select
                        value={taskForm.recurrenceFrequency || ''}
                        onChange={(e) => {
                          const val = e.target.value || '';
                          let detail = '';
                          if (val === 'Weekly') detail = 'Monday';
                          else if (val === 'Monthly') detail = '1';
                          else if (val === 'Yearly') detail = new Date().toISOString().split('T')[0];
                          setTaskForm({
                            ...taskForm,
                            recurrenceFrequency: val,
                            recurrenceDetail: detail
                          });
                          setWeeklyDropdownOpen(false);
                        }}
                      >
                        <option value="">None (One-time)</option>
                        <option value="Weekly">Weekly</option>
                        <option value="Monthly">Monthly</option>
                        <option value="Yearly">Yearly</option>
                      </select>
                    </div>

                    {['Weekly', 'Monthly', 'Yearly'].includes(taskForm.recurrenceFrequency) && (
                      <div className="tg-form-field">
                        <label>Every</label>
                        {taskForm.recurrenceFrequency === 'Weekly' && (() => {
                          const weeklyDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
                          const selectedDays = taskForm.recurrenceDetail ? taskForm.recurrenceDetail.split(',').map(s => s.trim()).filter(Boolean) : [];
                          const handleDayToggle = (day) => {
                            let newSelected;
                            if (selectedDays.includes(day)) {
                              newSelected = selectedDays.filter(d => d !== day);
                            } else {
                              newSelected = [...selectedDays, day];
                            }
                            newSelected.sort((a, b) => weeklyDays.indexOf(a) - weeklyDays.indexOf(b));
                            const val = newSelected.join(',');
                            setTaskForm({ ...taskForm, recurrenceDetail: val });
                          };
                          
                          const getSelectedDaysDisplay = (days) => {
                            if (days.length === 0) return 'Select Days...';
                            if (days.length === 7) return 'Every day';
                            if (days.length === 5 && days.every(d => ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].includes(d))) return 'Weekdays';
                            if (days.length === 2 && days.every(d => ['Saturday', 'Sunday'].includes(d))) return 'Weekends';
                            return days.map(d => d.slice(0, 3)).join(', ');
                          };

                          return (
                            <div style={{ position: 'relative', width: '100%' }}>
                              <button
                                type="button"
                                onClick={() => setWeeklyDropdownOpen(!weeklyDropdownOpen)}
                                style={{
                                  width: '100%',
                                  padding: '0.6rem 0.75rem',
                                  border: '1px solid #cbd5e1',
                                  borderRadius: '6px',
                                  background: '#ffffff',
                                  cursor: 'pointer',
                                  color: '#334155',
                                  fontWeight: 500,
                                  fontSize: '0.875rem',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: '0.4rem',
                                  textAlign: 'left'
                                }}
                              >
                                <span>{getSelectedDaysDisplay(selectedDays)}</span>
                                <svg viewBox="0 0 10 6" width="10" height="6" fill="#64748b" style={{ flexShrink: 0 }}><path d="M0 0l5 6 5-6z"/></svg>
                              </button>
                              {weeklyDropdownOpen && (
                                <div style={{
                                  position: 'absolute',
                                  top: '100%',
                                  left: 0,
                                  right: 0,
                                  background: '#ffffff',
                                  border: '1px solid #e2e8f0',
                                  borderRadius: '6px',
                                  boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)',
                                  padding: '0.5rem',
                                  zIndex: 50,
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: '0.25rem',
                                  marginTop: '4px'
                                }}>
                                  {weeklyDays.map(day => (
                                    <label key={day} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#334155', fontSize: '0.85rem', cursor: 'pointer', userSelect: 'none', padding: '0.25rem 0.5rem', borderRadius: '4px' }}
                                      onMouseEnter={e => e.currentTarget.style.background = '#f1f5f9'}
                                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={selectedDays.includes(day)}
                                        onChange={() => handleDayToggle(day)}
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

                        {taskForm.recurrenceFrequency === 'Monthly' && (
                          <select
                            value={taskForm.recurrenceDetail || '1'}
                            onChange={(e) => setTaskForm({ ...taskForm, recurrenceDetail: e.target.value })}
                            style={{ width: '100%' }}
                          >
                            {Array.from({ length: 30 }, (_, i) => i + 1).map(d => (
                              <option key={d} value={String(d)}>{d}</option>
                            ))}
                            <option value="Last Day of Month">Last Day of Month</option>
                          </select>
                        )}

                        {taskForm.recurrenceFrequency === 'Yearly' && (() => {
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

                          const displayVal = getDisplayValue(taskForm.recurrenceDetail);
                          const pickerVal = getDatePickerValue(taskForm.recurrenceDetail);

                          return (
                            <div style={{ position: 'relative', width: '100%' }}>
                              <button
                                type="button"
                                style={{
                                  width: '100%',
                                  padding: '0.6rem 0.75rem',
                                  border: '1px solid #cbd5e1',
                                  borderRadius: '6px',
                                  background: '#ffffff',
                                  color: '#334155',
                                  fontWeight: 500,
                                  fontSize: '0.875rem',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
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
                              <input
                                type="date"
                                value={pickerVal}
                                onChange={e => {
                                  const formatted = convertToMonDd(e.target.value);
                                  setTaskForm({ ...taskForm, recurrenceDetail: formatted });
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
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </>
                )}
                {taskForm.taskType !== 'calls/meetings' && (
                  <>
                    <div className="tg-form-field">
                      <label>Priority</label>
                      <select
                        value={taskForm.priority}
                        onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value })}
                      >
                        <option value="Low">Low</option>
                        <option value="Medium">Medium</option>
                        <option value="High">High</option>
                        <option value="Urgent">Urgent</option>
                      </select>
                    </div>
                    <div className="tg-form-field">
                      <label>Due Date</label>
                      <input
                        type="date"
                        value={taskForm.dueDate}
                        onChange={(e) => setTaskForm({ ...taskForm, dueDate: e.target.value })}
                      />
                    </div>
                  </>
                )}
              </div>
              <div className="tg-modal-footer">
                <button type="button" className="tg-btn-secondary" onClick={() => setShowTaskModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="tg-btn-primary" disabled={isCreatingTask} style={{ opacity: isCreatingTask ? 0.7 : 1, cursor: isCreatingTask ? 'not-allowed' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
                  {isCreatingTask ? (
                    <>
                      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ animation: 'spin 1s linear infinite' }}>
                        <circle cx="12" cy="12" r="10" strokeOpacity="0.25"></circle>
                        <path d="M12 2a10 10 0 0 1 10 10" strokeLinecap="round"></path>
                      </svg>
                      Creating...
                    </>
                  ) : (
                    'Create Task'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}


      {drawerOpen && drawerTask && (
        <div className="task-drawer-overlay" style={{ position: 'fixed', inset: 0, zIndex: 99999, background: '#f8fafc', overflowY: 'auto' }}>
          <TaskDetailView
            task={drawerTask}
            tasks={taskLists.flatMap(l => l.tasks || [])}
            onRefresh={fetchTaskListsOnly}
            onSelectTask={(t) => setDrawerTask(t)}
            onSave={async (taskData, silent) => {
              try {
                const updatedByName = user?.fullName || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.name || user?.email || 'User';
                const payload = { ...taskData, updatedBy: updatedByName };
                if (taskData.id) {
                  setDrawerTask(prev => (prev && prev.id === taskData.id ? { ...prev, ...payload } : prev));
                  updateTaskOptimistically(taskData.id, payload);
                }
                let savedTask = null;
                if (taskData.id) {
                  savedTask = await api.put(`/tasks/${taskData.id}`, payload);
                } else {
                  savedTask = await api.post('/tasks', payload);
                }
                if (!silent) toast('Task saved successfully', 'success');
                if (savedTask) {
                  const merged = { ...taskData, ...savedTask };
                  setDrawerTask(merged);
                  updateTaskOptimistically(merged.id, merged);
                  fetchTaskListsOnly();
                }
                return savedTask;
              } catch (err) {
                console.error('Save task error:', err);
                toast('Failed to save task', 'error');
              }
            }}
            onDelete={async (id) => { await handleDeleteTask(id); closeTaskDetail(); }}
            onClose={closeTaskDetail}
            currentUser={user}
            initialEditMode={taskDetailMode}
          />
        </div>
      )}
    </div>
  );
}
