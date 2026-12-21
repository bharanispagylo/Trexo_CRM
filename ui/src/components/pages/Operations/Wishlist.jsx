import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { usePermissions } from '../../../hooks/usePermissions';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import { PROJECT_PILL_PALETTE, buildProjectColorMap } from '../../../utils/projectColors';
import './Wishlist.css';

const getStatusClass = (status) => {
  const s = (status || 'Open').toLowerCase().trim();
  if (s === 'to do') return 'to-do';
  if (s === 'in progress') return 'in-progress';
  if (s === 'on hold') return 'on-hold';
  if (s === 'in testing') return 'in-testing';
  if (s === 'dev verified') return 'dev-verified';
  if (s === 're-opened') return 're-opened';
  if (s === 'prod deployed') return 'prod-deployed';
  if (s === 'prod verified') return 'prod-verified';
  if (s === 'delivered' || s === 'completed') return 'completed';
  if (s === 'taken') return 'taken';
  if (s === 'not an issue' || s === 'cancelled' || s === 'archived' || s === 'archive') return 'cancelled';
  return 'open';
};

const formatDateTime = (dateVal) => {
  if (!dateVal) return '—';
  const d = new Date(dateVal);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
};

const getInitials = (name) => {
  if (!name) return '?';
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase().substring(0, 2);
  }
  return parts[0] ? parts[0].substring(0, 2).toUpperCase() : '?';
};

const WISHLIST_AVATAR_COLORS = [
  'wishlist-av-blue',
  'wishlist-av-pink',
  'wishlist-av-green',
  'wishlist-av-amber',
  'wishlist-av-purple'
];

const getAvatarColor = (name) => {
  const str = String(name || '');
  const charCode = str.charCodeAt(0) || 0;
  return WISHLIST_AVATAR_COLORS[charCode % WISHLIST_AVATAR_COLORS.length];
};

const getUserDisplayName = (u) =>
  (u ? (u.fullName || u.name || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email || '') : '');

const sortUsersByName = (list) =>
  Array.isArray(list)
    ? [...list].sort((a, b) => getUserDisplayName(a).localeCompare(getUserDisplayName(b)))
    : [];

const sortProjects = (list) =>
  Array.isArray(list)
    ? [...list].sort((a, b) => (a?.name || '').localeCompare(b?.name || ''))
    : [];

const findProjectForWishlistItem = (item, allProjects) => {
  if (!item || !Array.isArray(allProjects)) return null;
  if (item.projectId) {
    const byId = allProjects.find(p => p.id === item.projectId);
    if (byId) return byId;
  }
  const itemProjName = (item.projectRef?.name || item.project || '').trim().toLowerCase();
  if (!itemProjName) return null;
  return allProjects.find(p => (p.name || '').trim().toLowerCase() === itemProjName) || null;
};

const LAST_WISHLIST_PROJECT_KEY = 'wishlist_last_project_id';
const DISMISSED_WISHLIST_PINS_KEY = 'wishlist_dismissed_pins';

const loadDismissedPins = () => {
  try {
    const raw = localStorage.getItem(DISMISSED_WISHLIST_PINS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
};

const getLastWishlistedProjectId = (wishlists, activeProjects) => {
  if (!Array.isArray(activeProjects) || activeProjects.length === 0) return '';
  try {
    const savedId = localStorage.getItem(LAST_WISHLIST_PROJECT_KEY);
    if (savedId && activeProjects.some(p => p.id === savedId)) {
      return savedId;
    }
  } catch (e) {
    // Ignore storage access errors
  }

  if (!Array.isArray(wishlists) || wishlists.length === 0) return activeProjects[0]?.id || '';
  const sortedByLatest = [...wishlists].sort(
    (a, b) => new Date(b?.createdAt || 0).getTime() - new Date(a?.createdAt || 0).getTime()
  );
  for (const item of sortedByLatest) {
    const matched = findProjectForWishlistItem(item, activeProjects);
    if (matched) return matched.id;
  }
  return activeProjects[0]?.id || '';
};

const isCompletedItem = (item) =>
  (item.status || '').trim().toLowerCase() === 'delivered';

const isTakenItem = (item) =>
  Boolean(item.takenBy || item.takenById || item.taskId) && !isCompletedItem(item);

const isOpenItem = (item) =>
  !item.takenBy && !item.takenById && !item.taskId;

const isItemInTab = (item, tab) => {
  if (tab === 'taken') return isTakenItem(item);
  if (tab === 'completed') return isCompletedItem(item);
  return isOpenItem(item);
};

const getProjectsForTab = (wishlists, projects, tab) => {
  const ids = new Set();
  wishlists.forEach(item => {
    if (!isItemInTab(item, tab)) return;
    const matched = findProjectForWishlistItem(item, projects);
    if (matched) ids.add(matched.id);
  });
  return projects.filter(p => ids.has(p.id));
};

export default function Wishlist({ user, isActive = true, onNavigateToTask }) {
  const handleWishlistRowClick = async (item) => {
    if (item?.taskId && onNavigateToTask) {
      const knownTaskNo = item.taskDisplayId || item.taskNo;
      if (knownTaskNo) {
        onNavigateToTask({
          id: item.taskId,
          taskNo: knownTaskNo,
          title: item.description,
          projectId: item.projectId,
          projectName: item.projectRef?.name || item.project || '',
          status: item.status,
          assignees: item.takenById || ''
        });
        return;
      }
      try {
        const taskData = await api.get(`/tasks/${item.taskId}`);
        if (taskData && (taskData.id || taskData.taskNo)) {
          onNavigateToTask(taskData);
          return;
        }
      } catch (err) {
        console.error('Failed to fetch linked task metadata:', err);
      }
      onNavigateToTask({
        id: item.taskId,
        title: item.description,
        projectId: item.projectId,
        projectName: item.projectRef?.name || item.project || '',
        status: item.status,
        assignees: item.takenById || ''
      });
      return;
    }
    setViewingItem(item);
  };
  const [wishlists, setWishlists] = useState([]);
  const [projects, setProjects] = useState([]);
  const [users, setUsers] = useState([]);
  const [taskLists, setTaskLists] = useState([]);
  const [rowAssignees, setRowAssignees] = useState({});
  const [loading, setLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  // Inline create state (always visible above table)
  const [inlineDescription, setInlineDescription] = useState('');
  const [inlineProjectId, setInlineProjectId] = useState('');
  const [isSavingInline, setIsSavingInline] = useState(false);
  const [isInlineProjectOpen, setIsInlineProjectOpen] = useState(false);
  const [isPillDropdownOpen, setIsPillDropdownOpen] = useState(false);
  const [dismissedPinIds, setDismissedPinIds] = useState(loadDismissedPins);
  const [maxVisiblePills, setMaxVisiblePills] = useState(null);
  const inlineInputRef = useRef(null);
  const inlineProjectDropdownRef = useRef(null);
  const pillsContainerRef = useRef(null);
  const pillsMeasureRef = useRef(null);
  const pillDropdownRef = useRef(null);
  const hasUserPickedInlineProjectRef = useRef(false);

  useEffect(() => {
    if (!isInlineProjectOpen && !isPillDropdownOpen) return;
    const handleOutsideClick = (e) => {
      if (inlineProjectDropdownRef.current && !inlineProjectDropdownRef.current.contains(e.target)) {
        setIsInlineProjectOpen(false);
      }
      if (pillDropdownRef.current && !pillDropdownRef.current.contains(e.target)) {
        setIsPillDropdownOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsInlineProjectOpen(false);
        setIsPillDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isInlineProjectOpen, isPillDropdownOpen]);

  // Detail & Edit modal state
  const [viewingItem, setViewingItem] = useState(null);
  const [editModal, setEditModal] = useState({
    isOpen: false,
    id: null,
    listId: '',
    description: '',
    projectId: '',
    project: '',
    isTaken: false
  });

  // Take modal state (Task Group is mandatory)
  const [takeModal, setTakeModal] = useState({ isOpen: false, item: null });
  const [takeForm, setTakeForm] = useState({ projectId: '', taskListId: '', assigneeId: '' });
  const [isTaking, setIsTaking] = useState(false);
  const [loadingTaskLists, setLoadingTaskLists] = useState(false);

  // Filters & Tabs
  const [activeTab, setActiveTab] = useState('open');
  const [projectFilter, setProjectFilter] = useState('');

  // Drag-and-drop sorting
  const [draggedId, setDraggedId] = useState(null);
  const [dragOverId, setDragOverId] = useState(null);

  const { alert, confirm } = useAlert();
  const { can } = usePermissions();

  const loadProjects = async (bypassCache = false) => {
    try {
      const projData = await api.get('/projects', { bypassCache });
      if (Array.isArray(projData)) {
        setProjects(sortProjects(projData));
      }
    } catch (err) {
      console.error('Failed to fetch projects:', err);
    }
  };

  const fetchData = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [wishlistRes, projRes, usersRes] = await Promise.all([
        api.get('/wishlists').catch((err) => {
          console.error('Failed to fetch wishlists:', err);
          return null;
        }),
        api.get('/projects').catch((err) => {
          console.error('Failed to fetch projects:', err);
          return null;
        }),
        api.get('/users').catch((err) => {
          console.error('Failed to fetch users:', err);
          return null;
        })
      ]);
      if (Array.isArray(wishlistRes)) {
        setWishlists(wishlistRes);
      }
      if (Array.isArray(projRes)) {
        setProjects(sortProjects(projRes));
      }
      if (Array.isArray(usersRes)) {
        setUsers(sortUsersByName(usersRes));
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!loading && projects.length > 0) {
      const tabProjects = getProjectsForTab(wishlists, projects, activeTab);
      if (tabProjects.length === 0) {
        if (projectFilter !== '') setProjectFilter('');
        return;
      }
      if (!projectFilter || !projects.some(p => p.id === projectFilter)) {
        const counts = new Map();
        wishlists.forEach(item => {
          if (!isItemInTab(item, activeTab)) return;
          const matched = findProjectForWishlistItem(item, projects);
          if (matched) counts.set(matched.id, (counts.get(matched.id) || 0) + 1);
        });
        const sorted = [...tabProjects].sort((a, b) => {
          const countDiff = (counts.get(b.id) || 0) - (counts.get(a.id) || 0);
          if (countDiff !== 0) return countDiff;
          return (a.name || '').localeCompare(b.name || '');
        });
        if (sorted[0]?.id && projectFilter !== sorted[0].id) {
          setProjectFilter(sorted[0].id);
        }
      }
    }
  }, [loading, wishlists, projects, activeTab, projectFilter]);

  useAutoRefresh(fetchData, isActive, ['/wishlists', '/projects', '/tasks', '/task-lists', '/users']);

  useEffect(() => {
    if (hasUserPickedInlineProjectRef.current || projects.length === 0) return;
    const lastProjId = getLastWishlistedProjectId(wishlists, projects);
    if (lastProjId && inlineProjectId !== lastProjId) {
      setInlineProjectId(lastProjId);
    }
  }, [wishlists, projects, inlineProjectId]);

  const clearInlineCreate = () => {
    setInlineDescription('');
  };

  const submitInlineCreate = async () => {
    if (isSavingInline) return;
    const desc = inlineDescription.trim();
    if (!desc) {
      alert('Please enter wishlist task content description.', 'warning', 'Required');
      inlineInputRef.current?.focus();
      return;
    }

    const selectedProj = projects.find(p => p.id === inlineProjectId);
    setIsSavingInline(true);
    try {
      await api.post('/wishlists', {
        description: desc,
        projectId: inlineProjectId || null,
        project: selectedProj ? selectedProj.name : null
      });
      try {
        if (inlineProjectId) {
          localStorage.setItem(LAST_WISHLIST_PROJECT_KEY, inlineProjectId);
        } else {
          localStorage.removeItem(LAST_WISHLIST_PROJECT_KEY);
        }
      } catch (e) {
        // Ignore storage errors
      }
      clearInlineCreate();
      setActiveTab('open');
      if (inlineProjectId) {
        setProjectFilter(inlineProjectId);
      }
      await fetchData(true);
    } catch (err) {
      alert(err.message || 'Failed to create wishlist item', 'error', 'Error');
    } finally {
      setIsSavingInline(false);
    }
  };

  const openEditModal = (item) => {
    const taken = Boolean(item.taskId || item.takenById || item.takenBy);
    setEditModal({
      isOpen: true,
      id: item.id,
      listId: item.listId || '',
      description: item.description || '',
      projectId: item.projectId || '',
      project: item.projectRef?.name || item.project || '',
      isTaken: taken
    });
    if (!taken && projects.length === 0) {
      loadProjects(true);
    }
  };

  const submitEdit = async () => {
    if (!editModal.description?.trim()) {
      alert('Description is required.', 'warning', 'Required');
      return;
    }
    setIsSaving(true);
    try {
      const payload = {
        description: editModal.description.trim()
      };
      if (!editModal.isTaken) {
        const selectedProj = projects.find(p => p.id === editModal.projectId);
        payload.projectId = editModal.projectId || null;
        payload.project = selectedProj ? selectedProj.name : null;
      }
      const updated = await api.put(`/wishlists/${editModal.id}`, payload);
      setEditModal({ isOpen: false, id: null, listId: '', description: '', projectId: '', project: '', isTaken: false });
      if (viewingItem?.id === updated.id) {
        setViewingItem(updated);
      }
      alert('Wishlist item updated successfully', 'success', 'Success');
      fetchData(true);
    } catch (err) {
      alert(err.message || 'Failed to update wishlist item', 'error', 'Error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = (id) => {
    confirm('Are you sure you want to delete this wishlist item?', async () => {
      setIsSaving(true);
      try {
        await api.delete(`/wishlists/${id}`);
        alert('Wishlist item deleted successfully', 'success', 'Deleted');
        if (viewingItem?.id === id) setViewingItem(null);
        fetchData(true);
      } catch (err) {
        alert(err.message || 'Failed to delete wishlist item', 'error', 'Error');
      } finally {
        setIsSaving(false);
      }
    }, 'Delete Wishlist Item');
  };

  const getAssignableUsersForProject = () => {
    return users.filter(u => {
      if ((u.status || '').trim().toLowerCase() !== 'active') return false;
      const name = getUserDisplayName(u).trim();
      return !/^place\s*holder$/i.test(name);
    });
  };

  const openTakeModal = async (item) => {
    const preselectedAssignee = rowAssignees[item.id] || item.creatorId || user?.id || '';
    setTakeModal({ isOpen: true, item });
    setTakeForm({
      projectId: item.projectId || '',
      taskListId: '',
      assigneeId: preselectedAssignee
    });
    setLoadingTaskLists(true);
    try {
      const [projData, listsData, usersData] = await Promise.all([
        api.get('/projects', { bypassCache: true }).catch(() => null),
        api.get('/task-lists', { bypassCache: true }).catch(() => null),
        api.get('/users', { bypassCache: true }).catch(() => null)
      ]);
      if (Array.isArray(projData)) setProjects(sortProjects(projData));
      if (Array.isArray(listsData)) setTaskLists(listsData);
      if (Array.isArray(usersData)) setUsers(sortUsersByName(usersData));
    } finally {
      setLoadingTaskLists(false);
    }
  };

  const projectTaskGroups = (() => {
    if (!takeForm.projectId) return [];
    const matched = taskLists.filter(tl => tl.projectId === takeForm.projectId);
    if (matched.length > 0) return matched;
    return [{ id: `gen_${takeForm.projectId}`, name: 'General Tasks', projectId: takeForm.projectId }];
  })();

  const submitTake = async () => {
    if (!takeModal.item || isTaking) return;
    if (!takeForm.projectId) {
      alert('Please select a Project first.', 'warning', 'Project Required');
      return;
    }
    if (!takeForm.taskListId) {
      alert('Task Group is mandatory. Please select a Task Group.', 'warning', 'Task Group Required');
      return;
    }

    const chosenAssigneeId = takeForm.assigneeId || takeModal.item.creatorId || user?.id || '';
    if (!chosenAssigneeId) {
      alert('Please select an Assignee.', 'warning', 'Assignee Required');
      return;
    }

    setIsTaking(true);
    try {
      const res = await api.post(`/wishlists/${takeModal.item.id}/take`, {
        projectId: takeForm.projectId,
        taskListId: takeForm.taskListId,
        assigneeId: chosenAssigneeId
      });
      setRowAssignees(prev => {
        const next = { ...prev };
        delete next[takeModal.item.id];
        return next;
      });
      setTakeModal({ isOpen: false, item: null });
      if (viewingItem?.id === takeModal.item.id && res?.wishlist) {
        setViewingItem(res.wishlist);
      }
      const assignedUser = users.find(u => u.id === chosenAssigneeId);
      const isSelf = chosenAssigneeId === user?.id;
      const msg = isSelf
        ? 'Assigned to you and added to your To Do task list!'
        : `Assigned to ${getUserDisplayName(assignedUser) || 'selected user'} and added to their To Do task list!`;
      alert(msg, 'success', 'Added to Tasks');
      await fetchData(true);
    } catch (err) {
      alert(err.message || 'Failed to take wishlist item', 'error', 'Error');
    } finally {
      setIsTaking(false);
    }
  };

  const projectColorMap = buildProjectColorMap(projects);
  const projectItemCounts = new Map();
  wishlists.forEach(item => {
    if (!isItemInTab(item, activeTab)) return;
    const matched = findProjectForWishlistItem(item, projects);
    if (matched) {
      projectItemCounts.set(matched.id, (projectItemCounts.get(matched.id) || 0) + 1);
    }
  });
  const filterDropdownProjects = [...getProjectsForTab(wishlists, projects, activeTab)].sort((a, b) => {
    const countDiff = (projectItemCounts.get(b.id) || 0) - (projectItemCounts.get(a.id) || 0);
    if (countDiff !== 0) return countDiff;
    return (a.name || '').localeCompare(b.name || '');
  });

  const dismissedPinSet = new Set(dismissedPinIds);
  const pinnableProjects = filterDropdownProjects.filter(p => !dismissedPinSet.has(p.id));

  const effectiveProjectFilter = projects.some(p => p.id === projectFilter)
    ? projectFilter
    : (pinnableProjects[0]?.id || filterDropdownProjects[0]?.id || '');

  const visiblePillCount =
    maxVisiblePills === null ? pinnableProjects.length : Math.min(maxVisiblePills, pinnableProjects.length);
  const visibleProjectPills = pinnableProjects.slice(0, visiblePillCount);
  const visiblePillIds = new Set(visibleProjectPills.map(p => p.id));
  const nonPillDropdownProjects = projects
    .filter(p => !visiblePillIds.has(p.id))
    .sort((a, b) => {
      const countDiff = (projectItemCounts.get(b.id) || 0) - (projectItemCounts.get(a.id) || 0);
      if (countDiff !== 0) return countDiff;
      return (a.name || '').localeCompare(b.name || '');
    });
  const selectedOverflowProject = nonPillDropdownProjects.find(p => p.id === effectiveProjectFilter) || null;
  const sortedPillOrderKey = pinnableProjects
    .map(p => `${p.id}:${projectItemCounts.get(p.id) || 0}`)
    .join('|');

  const updateDismissedPins = (nextIds) => {
    setDismissedPinIds(nextIds);
    try {
      localStorage.setItem(DISMISSED_WISHLIST_PINS_KEY, JSON.stringify(nextIds));
    } catch (e) {
      // Ignore storage errors
    }
  };

  const handleDismissPin = (e, projectId) => {
    e.stopPropagation();
    if (dismissedPinSet.has(projectId)) return;
    const nextDismissed = [...dismissedPinIds, projectId];
    updateDismissedPins(nextDismissed);
    if (effectiveProjectFilter === projectId) {
      const nextVisible = filterDropdownProjects.find(p => p.id !== projectId && !nextDismissed.includes(p.id));
      if (nextVisible) setProjectFilter(nextVisible.id);
    }
  };

  const handleRestorePin = (e, projectId) => {
    e.stopPropagation();
    const nextDismissed = dismissedPinIds.filter(id => id !== projectId);
    updateDismissedPins(nextDismissed);
  };

  useLayoutEffect(() => {
    if (viewingItem || loading) return;
    const container = pillsContainerRef.current;
    const measureRow = pillsMeasureRef.current;
    if (!container || !measureRow) return;

    const computeFittingPills = () => {
      const containerWidth = container.clientWidth;
      if (!containerWidth) return;
      const dropdownWidth = pillDropdownRef.current ? pillDropdownRef.current.offsetWidth : 95;
      const reservedRight = Math.max(dropdownWidth, 95) + 16;
      const availableWidth = Math.max(0, containerWidth - reservedRight);

      const children = Array.from(measureRow.children);
      let used = 0;
      let count = 0;
      const gapPx = 8;
      for (let i = 0; i < children.length; i += 1) {
        const w = children[i].getBoundingClientRect().width;
        const needed = (i > 0 ? gapPx : 0) + w;
        if (used + needed <= availableWidth) {
          used += needed;
          count += 1;
        } else {
          break;
        }
      }
      if (children.length > 0 && count === 0 && availableWidth > 40) {
        count = 1;
      }
      setMaxVisiblePills(prev => (prev === count ? prev : count));
    };

    computeFittingPills();

    let observer;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(computeFittingPills);
      observer.observe(container);
    }
    window.addEventListener('resize', computeFittingPills);
    return () => {
      if (observer) observer.disconnect();
      window.removeEventListener('resize', computeFittingPills);
    };
  }, [viewingItem, loading, sortedPillOrderKey, projects.length, effectiveProjectFilter, activeTab]);

  const handleTabChange = (nextTab) => {
    setActiveTab(nextTab);
    setDraggedId(null);
    setDragOverId(null);
    setIsPillDropdownOpen(false);
    const nextProjects = getProjectsForTab(wishlists, projects, nextTab);
    if (nextProjects.length === 0) {
      setProjectFilter('');
    } else if (!nextProjects.some(p => p.id === projectFilter)) {
      const nextCounts = new Map();
      wishlists.forEach(item => {
        if (!isItemInTab(item, nextTab)) return;
        const matched = findProjectForWishlistItem(item, projects);
        if (matched) nextCounts.set(matched.id, (nextCounts.get(matched.id) || 0) + 1);
      });
      const sortedNext = [...nextProjects].sort((a, b) => {
        const diff = (nextCounts.get(b.id) || 0) - (nextCounts.get(a.id) || 0);
        if (diff !== 0) return diff;
        return (a.name || '').localeCompare(b.name || '');
      });
      setProjectFilter(sortedNext[0]?.id || '');
    }
  };

  const baseFilteredWishlists = wishlists.filter(item => {
    if (effectiveProjectFilter) {
      const itemProjName = (item.projectRef?.name || item.project || '').toLowerCase();
      const filterProj = projects.find(p => p.id === effectiveProjectFilter);
      const matchesId = item.projectId === effectiveProjectFilter;
      const matchesName = filterProj && itemProjName === (filterProj.name || '').toLowerCase();
      if (!matchesId && !matchesName) return false;
    } else if (filterDropdownProjects.length === 0) {
      return true;
    }

    return true;
  });

  const openCount = baseFilteredWishlists.filter(isOpenItem).length;
  const takenCount = baseFilteredWishlists.filter(isTakenItem).length;
  const completedCount = baseFilteredWishlists.filter(isCompletedItem).length;

  const filteredWishlists = baseFilteredWishlists.filter(item => isItemInTab(item, activeTab));

  if (loading || isSaving) {
    return <div className="loading-screen">{isSaving ? 'Saving...' : 'Loading Wishlist...'}</div>;
  }

  const editProjectOptions = projects;
  const canTakeItem = Boolean(user?.id) || can('wishlist', 'edit') || can('tasks', 'create') || can('wishlist', 'view');
  const canReorder = can('wishlist', 'edit') && activeTab === 'open';

  const handleRowDragStart = (e, id) => {
    if (!canReorder) return;
    setDraggedId(id);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', id);
  };

  const handleRowDragOver = (e, id) => {
    if (!canReorder) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverId !== id) {
      setDragOverId(id);
    }
  };

  const handleRowDrop = async (e, targetId) => {
    e.preventDefault();
    const sourceId = draggedId || e.dataTransfer.getData('text/plain');
    setDraggedId(null);
    setDragOverId(null);
    if (!canReorder || !sourceId || sourceId === targetId) return;

    const visibleIds = filteredWishlists.map(w => w.id);
    const fromIdx = visibleIds.indexOf(sourceId);
    const toIdx = visibleIds.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) return;

    const reorderedVisible = [...filteredWishlists];
    const [moved] = reorderedVisible.splice(fromIdx, 1);
    reorderedVisible.splice(toIdx, 0, moved);

    const visibleIdSet = new Set(visibleIds);
    let cursor = 0;
    const prevWishlists = wishlists;
    const nextWishlists = wishlists.map(item => {
      if (visibleIdSet.has(item.id)) {
        const replacement = reorderedVisible[cursor];
        cursor += 1;
        return replacement;
      }
      return item;
    });

    setWishlists(nextWishlists);
    try {
      await api.put('/wishlists/reorder', {
        orderedIds: nextWishlists.map(w => w.id)
      });
    } catch (err) {
      setWishlists(prevWishlists);
      alert(err.message || 'Failed to save wishlist order', 'error', 'Error');
    }
  };

  const handleRowDragEnd = () => {
    setDraggedId(null);
    setDragOverId(null);
  };
  const canUserTakeItem = (item) => {
    if (!canTakeItem || item?.takenBy || item?.taskId) return false;
    return true;
  };

  const renderAssigneePicker = (item) => {
    const assignable = getAssignableUsersForProject(item.projectId);
    const defaultId = item.creatorId || user?.id || '';
    const candidateId = rowAssignees[item.id] !== undefined ? rowAssignees[item.id] : defaultId;
    const selectedUser = assignable.find(u => u.id === candidateId) || assignable[0] || null;
    const selectedId = selectedUser?.id || '';
    const selectedName = getUserDisplayName(selectedUser);

    return (
      <div className="wishlist-assignee-picker" onClick={e => e.stopPropagation()}>
        <button
          type="button"
          className="wishlist-assignee-btn"
          title={selectedName ? `Assignee: ${selectedName}` : 'Assign person'}
        >
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
            <circle cx="12" cy="7" r="4"></circle>
          </svg>
        </button>
        <select
          className="wishlist-assignee-hidden-select"
          value={selectedId}
          onChange={e => setRowAssignees(prev => ({ ...prev, [item.id]: e.target.value }))}
          title={selectedName ? `Assignee: ${selectedName}` : 'Select Assignee'}
        >
          {assignable.map(u => (
            <option key={u.id} value={u.id}>
              {getUserDisplayName(u)}
            </option>
          ))}
        </select>
        {selectedUser && (
          <span className="wishlist-assignee-badge" title={`Default Assignee: ${selectedName}`}>
            {getInitials(selectedName)}
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="wishlist-page">
      {viewingItem ? (
        <>
          <div className="wishlist-header">
            <button
              onClick={() => setViewingItem(null)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                color: '#2563eb',
                fontWeight: '700',
                fontSize: '0.9rem',
                padding: 0
              }}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5">
                <polyline points="15 18 9 12 15 6"></polyline>
              </svg>
              Back to Wishlist
            </button>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              {canUserTakeItem(viewingItem) && (
                <>
                  {renderAssigneePicker(viewingItem)}
                  <button
                    className="wishlist-taken-btn"
                    style={{ height: '40px', padding: '0 1rem', fontSize: '12px' }}
                    onClick={() => openTakeModal(viewingItem)}
                  >
                    Take
                  </button>
                </>
              )}
              {can('wishlist', 'edit') && (
                <button className="wishlist-btn-primary" onClick={() => openEditModal(viewingItem)}>
                  Edit
                </button>
              )}
            </div>
          </div>

          <div className="wishlist-form-card">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '0.75rem' }}>
              <h2 className="wishlist-form-title" style={{ margin: 0, borderBottom: 'none', paddingBottom: 0 }}>
                Wishlist Item Details
              </h2>
              <span className={`wishlist-status-pill ${getStatusClass(viewingItem.status)}`}>
                {viewingItem.status || 'Open'}
              </span>
            </div>

            <div className="wishlist-form-grid">
              <div className="wishlist-field">
                <label className="wishlist-label">List ID</label>
                <div className="wishlist-detail-value">
                  <span className="wishlist-list-id-badge">{viewingItem.listId}</span>
                </div>
              </div>
              {(viewingItem.taskId || viewingItem.taskDisplayId || viewingItem.taskNo) && (
                <div className="wishlist-field">
                  <label className="wishlist-label">Task ID</label>
                  <div className="wishlist-detail-value">
                    <span className="wishlist-task-id-badge">
                      {viewingItem.taskDisplayId || viewingItem.taskNo || '—'}
                    </span>
                  </div>
                </div>
              )}
              <div className="wishlist-field">
                <label className="wishlist-label">Project</label>
                <div className="wishlist-detail-value">{viewingItem.projectRef?.name || viewingItem.project || '—'}</div>
              </div>
              <div className="wishlist-field">
                <label className="wishlist-label">Created At</label>
                <div className="wishlist-detail-value">{formatDateTime(viewingItem.createdAt)}</div>
              </div>
              <div className="wishlist-field">
                <label className="wishlist-label">Created By</label>
                <div className="wishlist-detail-value">{viewingItem.createdBy || '—'}</div>
              </div>
              <div className="wishlist-field">
                <label className="wishlist-label">Status</label>
                <div className="wishlist-detail-value">{viewingItem.status || 'Open'}</div>
              </div>
              <div className="wishlist-field">
                <label className="wishlist-label">Taken By</label>
                <div className="wishlist-detail-value">{viewingItem.takenBy || 'Not taken yet'}</div>
              </div>
              <div className="wishlist-field wishlist-field-full">
                <label className="wishlist-label">Description (Task Content)</label>
                <div className="wishlist-detail-value" style={{ whiteSpace: 'pre-wrap', minHeight: '3.5rem', lineHeight: '1.5' }}>
                  {viewingItem.description || '—'}
                </div>
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="wishlist-header">
            <div className="wishlist-filters">
              <div className="wishlist-project-pills" ref={pillsContainerRef} role="group" aria-label="Filter by project">
                <div className="wishlist-project-pills-measure" ref={pillsMeasureRef} aria-hidden="true">
                  {pinnableProjects.map(p => (
                    <span key={p.id} className="wishlist-project-pill">
                      <span>{p.name}</span>
                      <span className="wishlist-project-pill-close">×</span>
                    </span>
                  ))}
                </div>
                {visibleProjectPills.map((p, idx) => {
                  const tone = projectColorMap.get(p.id) || PROJECT_PILL_PALETTE[idx % PROJECT_PILL_PALETTE.length];
                  const isSelected = effectiveProjectFilter === p.id;
                  const count = projectItemCounts.get(p.id) || 0;
                  return (
                    <div
                      key={p.id}
                      role="button"
                      tabIndex={0}
                      className={`wishlist-project-pill ${isSelected ? 'active' : ''}`}
                      onClick={() => setProjectFilter(p.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setProjectFilter(p.id);
                        }
                      }}
                      style={{
                        backgroundColor: isSelected ? tone.activeBg : tone.bg,
                        borderColor: isSelected ? tone.activeBg : tone.border,
                        color: isSelected ? '#ffffff' : tone.text
                      }}
                    >
                      <span>{p.name}</span>
                      <button
                        type="button"
                        className="wishlist-project-pill-close"
                        title={`Remove ${p.name} pin (keeps in dropdown)`}
                        aria-label={`Remove ${p.name} pin`}
                        onClick={(e) => handleDismissPin(e, p.id)}
                      >
                        ×
                      </button>
                      <span
                        className="wishlist-project-pill-hover-count"
                        style={{ color: tone.activeBg || tone.text }}
                      >
                        {count}
                      </span>
                    </div>
                  );
                })}
                {(projects.length > 0 || nonPillDropdownProjects.length > 0) && (
                  <div className="wishlist-pills-dropdown" ref={pillDropdownRef}>
                    <button
                      type="button"
                      className={`wishlist-pills-dropdown-btn ${isPillDropdownOpen ? 'open' : ''} ${selectedOverflowProject ? 'has-overflow-active' : ''}`}
                      aria-haspopup="listbox"
                      aria-expanded={isPillDropdownOpen}
                      onClick={() => setIsPillDropdownOpen(prev => !prev)}
                      style={
                        selectedOverflowProject
                          ? {
                              backgroundColor: (projectColorMap.get(selectedOverflowProject.id) || PROJECT_PILL_PALETTE[0]).activeBg,
                              borderColor: (projectColorMap.get(selectedOverflowProject.id) || PROJECT_PILL_PALETTE[0]).activeBg,
                              color: '#ffffff'
                            }
                          : undefined
                      }
                    >
                      <span>{selectedOverflowProject ? selectedOverflowProject.name : 'Projects'}</span>
                      <svg
                        className={`wishlist-pills-dropdown-chevron ${isPillDropdownOpen ? 'open' : ''}`}
                        viewBox="0 0 24 24"
                        width="13"
                        height="13"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                      >
                        <polyline points="6 9 12 15 18 9" />
                      </svg>
                    </button>
                    {isPillDropdownOpen && (
                      <div className="wishlist-pills-dropdown-menu" role="listbox">
                        <button
                          type="button"
                          role="option"
                          aria-selected={!selectedOverflowProject}
                          className={`wishlist-pills-dropdown-option ${!selectedOverflowProject ? 'selected' : ''}`}
                          onClick={() => {
                            setProjectFilter(pinnableProjects[0]?.id || filterDropdownProjects[0]?.id || '');
                            setIsPillDropdownOpen(false);
                          }}
                        >
                          <span>Projects</span>
                        </button>
                        <div className="wishlist-pills-dropdown-divider" />
                        {nonPillDropdownProjects.length === 0 ? (
                          <div style={{ padding: '0.45rem 0.65rem', fontSize: '11.5px', color: '#94a3b8' }}>
                            All projects are pinned above
                          </div>
                        ) : (
                          nonPillDropdownProjects.map((p, idx) => {
                            const tone = projectColorMap.get(p.id) || PROJECT_PILL_PALETTE[idx % PROJECT_PILL_PALETTE.length];
                            const isSelected = effectiveProjectFilter === p.id;
                            const isDismissed = dismissedPinSet.has(p.id);
                            const count = projectItemCounts.get(p.id) || 0;
                            return (
                              <div
                                key={p.id}
                                role="option"
                                aria-selected={isSelected}
                                className={`wishlist-pills-dropdown-option ${isSelected ? 'selected' : ''}`}
                                onClick={() => {
                                  setProjectFilter(p.id);
                                  setIsPillDropdownOpen(false);
                                }}
                              >
                                <span className="wishlist-pills-dropdown-opt-left">
                                  <span
                                    className="wishlist-pills-dropdown-dot"
                                    style={{ backgroundColor: isSelected ? '#ffffff' : tone.activeBg }}
                                  />
                                  <span>{p.name}</span>
                                </span>
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                                  {isDismissed && (
                                    <button
                                      type="button"
                                      className="wishlist-pills-restore-pin-btn"
                                      title="Restore pin to bar"
                                      onClick={(e) => handleRestorePin(e, p.id)}
                                    >
                                      Pin
                                    </button>
                                  )}
                                  <span className="wishlist-pills-dropdown-count">{count}</span>
                                </span>
                              </div>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="wishlist-tabs">
            <button
              type="button"
              className={`wishlist-tab ${activeTab === 'open' ? 'active' : ''}`}
              onClick={() => handleTabChange('open')}
            >
              Open ({openCount})
            </button>
            <button
              type="button"
              className={`wishlist-tab ${activeTab === 'taken' ? 'active' : ''}`}
              onClick={() => handleTabChange('taken')}
            >
              Taken ({takenCount})
            </button>
            <button
              type="button"
              className={`wishlist-tab ${activeTab === 'completed' ? 'active' : ''}`}
              onClick={() => handleTabChange('completed')}
            >
              Completed ({completedCount})
            </button>
          </div>

          <div className="wishlist-table-container">
            {can('wishlist', 'create') && (
              <div className="wishlist-inline-strip">
                <div className="wishlist-inline-wrapper">
                  <div className="wishlist-inline-bar">
                    <div className="wishlist-inline-left">
                      <span className="wishlist-inline-circle"></span>
                      <input
                        ref={inlineInputRef}
                        type="text"
                        className="wishlist-inline-input"
                        placeholder="Enter wishlist task content... (Enter to save)"
                        value={inlineDescription}
                        onChange={e => setInlineDescription(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter' && !isSavingInline) submitInlineCreate();
                          if (e.key === 'Escape') clearInlineCreate();
                        }}
                      />
                    </div>
                    <div className="wishlist-inline-right">
                      <div className="wishlist-inline-project-dropdown" ref={inlineProjectDropdownRef}>
                        <button
                          type="button"
                          className={`wishlist-inline-project-trigger ${isInlineProjectOpen ? 'open' : ''}`}
                          aria-haspopup="listbox"
                          aria-expanded={isInlineProjectOpen}
                          onClick={() => setIsInlineProjectOpen(prev => !prev)}
                        >
                          <span className="wishlist-inline-project-label">
                            {(projects.find(p => p.id === inlineProjectId) || projects[0])?.name || 'No Projects'}
                          </span>
                          <svg
                            className={`wishlist-inline-project-chevron ${isInlineProjectOpen ? 'open' : ''}`}
                            viewBox="0 0 24 24"
                            width="15"
                            height="15"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                          >
                            <polyline points="6 9 12 15 18 9" />
                          </svg>
                        </button>
                        {isInlineProjectOpen && projects.length > 0 && (
                          <div className="wishlist-inline-project-menu" role="listbox">
                            {projects.map(p => {
                              const activeId = (projects.find(proj => proj.id === inlineProjectId) || projects[0])?.id;
                              const isSelected = p.id === activeId;
                              return (
                                <button
                                  key={p.id}
                                  type="button"
                                  role="option"
                                  aria-selected={isSelected}
                                  className={`wishlist-inline-project-option ${isSelected ? 'selected' : ''}`}
                                  onClick={() => {
                                    hasUserPickedInlineProjectRef.current = true;
                                    setInlineProjectId(p.id);
                                    setIsInlineProjectOpen(false);
                                  }}
                                >
                                  <span>{p.name}</span>
                                  {isSelected && (
                                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5">
                                      <polyline points="20 6 9 17 4 12" />
                                    </svg>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                      {inlineDescription && (
                        <button
                          type="button"
                          className="wishlist-inline-cancel"
                          onClick={clearInlineCreate}
                        >
                          Clear
                        </button>
                      )}
                      <button
                        type="button"
                        className="wishlist-inline-save"
                        disabled={isSavingInline}
                        onClick={submitInlineCreate}
                      >
                        {isSavingInline ? 'Saving...' : 'Save ↵'}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="wishlist-table-scroll">
              <table className="wishlist-table">
                <thead>
                  <tr>
                    <th>List ID</th>
                    {activeTab !== 'open' && <th>Task ID</th>}
                    <th>Description</th>
                    <th>Project</th>
                    <th>Created</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredWishlists.map(item => (
                    <tr
                      key={item.id}
                      draggable={canReorder}
                      onDragStart={e => handleRowDragStart(e, item.id)}
                      onDragOver={e => handleRowDragOver(e, item.id)}
                      onDrop={e => handleRowDrop(e, item.id)}
                      onDragEnd={handleRowDragEnd}
                      onClick={() => handleWishlistRowClick(item)}
                      className={`${draggedId === item.id ? 'wishlist-row-dragging' : ''} ${dragOverId === item.id && draggedId !== item.id ? 'wishlist-row-drag-over' : ''}`.trim()}
                      style={{ cursor: 'pointer' }}
                    >
                      <td data-label="List ID">
                        <div className="wishlist-id-cell">
                          {canReorder && (
                            <span
                              className="wishlist-drag-handle"
                              title="Drag to reorder"
                              onClick={e => e.stopPropagation()}
                            >
                              <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor">
                                <circle cx="5" cy="3.5" r="1.2"></circle>
                                <circle cx="11" cy="3.5" r="1.2"></circle>
                                <circle cx="5" cy="8" r="1.2"></circle>
                                <circle cx="11" cy="8" r="1.2"></circle>
                                <circle cx="5" cy="12.5" r="1.2"></circle>
                                <circle cx="11" cy="12.5" r="1.2"></circle>
                              </svg>
                            </span>
                          )}
                          <span className="wishlist-list-id-badge">{item.listId}</span>
                        </div>
                      </td>
                      {activeTab !== 'open' && (
                        <td data-label="Task ID">
                          {item.taskDisplayId || item.taskNo ? (
                            <span className="wishlist-task-id-badge" title="Click row to open Task Details">
                              {item.taskDisplayId || item.taskNo}
                            </span>
                          ) : (
                            <span style={{ color: '#94a3b8' }}>—</span>
                          )}
                        </td>
                      )}
                      <td data-label="Description">
                        <div className="wishlist-desc-cell" title={item.description}>
                          {item.description}
                        </div>
                      </td>
                      <td data-label="Project">
                        {(() => {
                          const projLabel = item.projectRef?.name || item.project;
                          if (!projLabel) return '—';
                          const itemProj = findProjectForWishlistItem(item, projects);
                          const rowTone = itemProj ? projectColorMap.get(itemProj.id) : null;
                          const dotColor = rowTone ? rowTone.activeBg : '#cbd5e1';
                          return (
                            <span className="wishlist-project-cell">
                              <span
                                className="wishlist-project-dot"
                                style={{ backgroundColor: dotColor }}
                              />
                              <span>{projLabel}</span>
                            </span>
                          );
                        })()}
                      </td>
                      <td data-label="Created" style={{ whiteSpace: 'nowrap' }}>
                        <div className="wishlist-created-cell">
                          {item.createdBy ? (
                            <span
                              className={`wishlist-user-avatar ${getAvatarColor(item.createdBy)}`}
                              title={item.createdBy}
                            >
                              {getInitials(item.createdBy)}
                            </span>
                          ) : (
                            <span
                              className="wishlist-user-avatar wishlist-user-avatar-empty"
                              title="Unknown creator"
                            >
                              ?
                            </span>
                          )}
                          <span className="wishlist-created-time">{formatDateTime(item.createdAt)}</span>
                        </div>
                      </td>
                      <td data-label="Actions" style={{ textAlign: 'right' }} onClick={e => e.stopPropagation()}>
                        <div className="wishlist-action-group">
                          {item.takenBy ? (
                            <div className="wishlist-avatar-stack">
                              {item.takenBy
                                .split(',')
                                .map(name => name.trim())
                                .filter(Boolean)
                                .slice(0, 3)
                                .map((name, idx) => (
                                  <span
                                    key={`${name}-${idx}`}
                                    className={`wishlist-user-avatar ${getAvatarColor(name)}`}
                                    title={name}
                                  >
                                    {getInitials(name)}
                                  </span>
                                ))}
                            </div>
                          ) : item.taskId ? (
                            <span
                              className="wishlist-user-avatar wishlist-user-avatar-empty"
                              title="Unassigned"
                            >
                              ?
                            </span>
                          ) : canUserTakeItem(item) ? (
                            <>
                              {renderAssigneePicker(item)}
                              <button
                                type="button"
                                className="wishlist-taken-btn"
                                title="Select task group to assign and add to To Do list"
                                onClick={() => openTakeModal(item)}
                              >
                                Take
                              </button>
                            </>
                          ) : null}
                          {can('wishlist', 'edit') && (
                            <button
                              className="wishlist-action-btn"
                              title="Edit"
                              onClick={() => openEditModal(item)}
                            >
                              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
                                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
                              </svg>
                            </button>
                          )}
                          {can('wishlist', 'delete') && (
                            <button
                              className="wishlist-action-btn delete"
                              title="Delete"
                              onClick={() => handleDelete(item.id)}
                            >
                              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
                                <polyline points="3 6 5 6 21 6"></polyline>
                                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                              </svg>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}

                  {filteredWishlists.length === 0 && (
                    <tr>
                      <td colSpan={activeTab !== 'open' ? 6 : 5} style={{ textAlign: 'center', padding: '2.5rem 1rem', color: '#64748b' }}>
                        No wishlist items found.{can('wishlist', 'create') ? ' Enter a task in the bar above to add one.' : ''}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Take Wishlist Modal (Task Group is mandatory) */}
      {takeModal.isOpen && takeModal.item && (
        <div className="wishlist-modal-overlay" onClick={() => setTakeModal({ isOpen: false, item: null })}>
          <div className="wishlist-modal" onClick={e => e.stopPropagation()}>
            <h3 className="wishlist-modal-title">Take Wishlist Task</h3>
            <p className="wishlist-modal-subtitle">
              Select a mandatory <strong>Task Group</strong> to own this task and add it to your <strong>To Do</strong> task list.
            </p>

            <div className="wishlist-modal-preview">
              <div style={{ marginBottom: '0.35rem' }}>
                <span className="wishlist-list-id-badge">{takeModal.item.listId}</span>
              </div>
              <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.45 }}>
                {takeModal.item.description}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div className="wishlist-field">
                <label className="wishlist-label">Project *</label>
                {takeModal.item.projectId ? (
                  <input
                    type="text"
                    className="wishlist-input"
                    value={takeModal.item.projectRef?.name || takeModal.item.project || 'Selected Project'}
                    disabled
                    style={{ backgroundColor: '#f8fafc', color: '#475569' }}
                  />
                ) : (
                  <select
                    className="wishlist-select saas-select"
                    value={takeForm.projectId}
                    onChange={e => {
                      const nextProjId = e.target.value;
                      const nextAssignable = getAssignableUsersForProject(nextProjId);
                      const keepsAssignee = nextAssignable.some(u => u.id === takeForm.assigneeId);
                      const fallbackSelf = nextAssignable.some(u => u.id === user?.id) ? user.id : '';
                      setTakeForm({
                        projectId: nextProjId,
                        taskListId: '',
                        assigneeId: keepsAssignee ? takeForm.assigneeId : fallbackSelf
                      });
                    }}
                  >
                    <option value="">-- Select Project --</option>
                    {projects.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                  </select>
                )}
              </div>

              <div className="wishlist-field">
                <label className="wishlist-label">Task Group *</label>
                {loadingTaskLists ? (
                  <div style={{ fontSize: '0.82rem', color: '#64748b', padding: '0.55rem 0.75rem', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                    Loading task groups...
                  </div>
                ) : takeForm.projectId && projectTaskGroups.length === 0 ? (
                  <div style={{ fontSize: '0.82rem', color: '#b91c1c', padding: '0.55rem 0.75rem', background: '#fef2f2', borderRadius: '8px', border: '1px solid #fecaca' }}>
                    No task groups found in this project. Please create a task group first before taking this item.
                  </div>
                ) : (
                  <select
                    className="wishlist-select saas-select"
                    value={takeForm.taskListId}
                    disabled={!takeForm.projectId}
                    onChange={e => setTakeForm({ ...takeForm, taskListId: e.target.value })}
                  >
                    <option value="">
                      {takeForm.projectId ? '-- Select Task Group --' : '-- Select a project first --'}
                    </option>
                    {projectTaskGroups.map(tl => (
                      <option key={tl.id} value={tl.id}>
                        {tl.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="wishlist-field">
                <label className="wishlist-label">Assign To *</label>
                <select
                  className="wishlist-select saas-select"
                  value={takeForm.assigneeId}
                  onChange={e => setTakeForm({ ...takeForm, assigneeId: e.target.value })}
                >
                  {!takeForm.assigneeId && <option value="">Select Assignee</option>}
                  {getAssignableUsersForProject(takeForm.projectId).map(u => (
                    <option key={u.id} value={u.id}>
                      {getUserDisplayName(u)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="wishlist-modal-actions">
              <button
                type="button"
                className="wishlist-btn-secondary"
                onClick={() => setTakeModal({ isOpen: false, item: null })}
              >
                Cancel
              </button>
              <button
                type="button"
                className="wishlist-btn-primary"
                disabled={isTaking || loadingTaskLists || !takeForm.projectId || !takeForm.taskListId || !takeForm.assigneeId}
                onClick={submitTake}
              >
                {isTaking ? 'Adding...' : 'Own & Add to To Do'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Wishlist Modal */}
      {editModal.isOpen && (
        <div className="wishlist-modal-overlay" onClick={() => setEditModal({ ...editModal, isOpen: false })}>
          <div className="wishlist-modal" onClick={e => e.stopPropagation()}>
            <h3 className="wishlist-modal-title">Edit Wishlist Item</h3>
            <p className="wishlist-modal-subtitle">
              List ID: <span className="wishlist-list-id-badge">{editModal.listId}</span>
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div className="wishlist-field">
                <label className="wishlist-label">Description (Task Content) *</label>
                <textarea
                  className="wishlist-textarea"
                  value={editModal.description}
                  onChange={e => setEditModal({ ...editModal, description: e.target.value })}
                />
              </div>
              <div className="wishlist-field">
                <label className="wishlist-label">Project</label>
                {editModal.isTaken ? (
                  <>
                    <div
                      className="wishlist-input"
                      style={{ background: '#f8fafc', color: '#64748b', cursor: 'not-allowed' }}
                    >
                      {editModal.project || '—'}
                    </div>
                    <span style={{ fontSize: '0.75rem', color: '#64748b' }}>
                      Project cannot be changed once the wishlist item is taken.
                    </span>
                  </>
                ) : (
                  <select
                    className="wishlist-select saas-select"
                    value={editModal.projectId}
                    onChange={e => {
                      const proj = projects.find(p => p.id === e.target.value);
                      setEditModal({
                        ...editModal,
                        projectId: e.target.value,
                        project: proj ? proj.name : ''
                      });
                    }}
                  >
                    <option value="">-- Select Project --</option>
                    {editProjectOptions.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            <div className="wishlist-modal-actions">
              <button
                type="button"
                className="wishlist-btn-secondary"
                onClick={() => setEditModal({ ...editModal, isOpen: false })}
              >
                Cancel
              </button>
              <button
                type="button"
                className="wishlist-btn-primary"
                onClick={submitEdit}
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
