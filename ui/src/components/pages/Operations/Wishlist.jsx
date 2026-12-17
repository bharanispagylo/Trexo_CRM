import React, { useState, useEffect, useRef } from 'react';
import { api } from '../../../api/client';
import { useAlert } from '../../../context/AlertContext';
import { usePermissions } from '../../../hooks/usePermissions';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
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

const sortProjects = (list) =>
  Array.isArray(list)
    ? [...list].sort((a, b) => (a?.name || '').localeCompare(b?.name || ''))
    : [];

const isUserProjectMember = (proj, u) => {
  if (!proj || !u) return false;
  const memberTokens = (proj.members || '').split(',').map(m => m.trim().toLowerCase()).filter(Boolean);
  if (memberTokens.length === 0) return false;
  const uId = (u.id || '').toLowerCase();
  const uFull = (u.fullName || u.name || '').toLowerCase();
  const uFirstLast = `${(u.firstName || '').toLowerCase()} ${(u.lastName || '').toLowerCase()}`.trim();
  const uEmail = (u.email || '').toLowerCase();
  return (
    (uId && memberTokens.includes(uId)) ||
    (uFull && memberTokens.includes(uFull)) ||
    (uFirstLast && memberTokens.includes(uFirstLast)) ||
    (uEmail && memberTokens.includes(uEmail))
  );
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
  const [taskLists, setTaskLists] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  // Inline create state (like Tasks.jsx)
  const [inlineOpen, setInlineOpen] = useState(false);
  const [inlineDescription, setInlineDescription] = useState('');
  const [inlineProjectId, setInlineProjectId] = useState('');
  const [isSavingInline, setIsSavingInline] = useState(false);
  const inlineInputRef = useRef(null);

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
  const [takeForm, setTakeForm] = useState({ projectId: '', taskListId: '' });
  const [isTaking, setIsTaking] = useState(false);
  const [loadingTaskLists, setLoadingTaskLists] = useState(false);

  // Filters & Tabs
  const [activeTab, setActiveTab] = useState('open');
  const [searchQuery, setSearchQuery] = useState('');
  const [projectFilter, setProjectFilter] = useState('All Projects');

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
      const [wishlistRes, projRes] = await Promise.all([
        api.get('/wishlists').catch((err) => {
          console.error('Failed to fetch wishlists:', err);
          return null;
        }),
        api.get('/projects').catch((err) => {
          console.error('Failed to fetch projects:', err);
          return null;
        })
      ]);
      if (Array.isArray(wishlistRes)) {
        setWishlists(wishlistRes);
      }
      if (Array.isArray(projRes)) {
        setProjects(sortProjects(projRes));
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useAutoRefresh(fetchData, isActive, ['/wishlists', '/projects', '/tasks', '/task-lists']);

  const activeProjects = projects.filter(p => (p.status || '').trim().toLowerCase() === 'active');

  const openInlineCreate = () => {
    setInlineDescription('');
    const isFilterActiveProj = projectFilter !== 'All Projects' && activeProjects.some(p => p.id === projectFilter);
    setInlineProjectId(isFilterActiveProj ? projectFilter : '');
    setInlineOpen(true);
    if (projects.length === 0) {
      loadProjects(true);
    }
    setTimeout(() => {
      inlineInputRef.current?.focus();
    }, 30);
  };

  const closeInlineCreate = () => {
    setInlineOpen(false);
    setInlineDescription('');
    setInlineProjectId('');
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
      closeInlineCreate();
      setActiveTab('open');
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

  const openTakeModal = async (item) => {
    setTakeModal({ isOpen: true, item });
    setTakeForm({
      projectId: item.projectId || '',
      taskListId: ''
    });
    setLoadingTaskLists(true);
    try {
      const [projData, listsData] = await Promise.all([
        api.get('/projects', { bypassCache: true }).catch(() => null),
        api.get('/task-lists', { bypassCache: true }).catch(() => null)
      ]);
      if (Array.isArray(projData)) setProjects(sortProjects(projData));
      if (Array.isArray(listsData)) setTaskLists(listsData);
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

    setIsTaking(true);
    try {
      const res = await api.post(`/wishlists/${takeModal.item.id}/take`, {
        projectId: takeForm.projectId,
        taskListId: takeForm.taskListId
      });
      setTakeModal({ isOpen: false, item: null });
      if (viewingItem?.id === takeModal.item.id && res?.wishlist) {
        setViewingItem(res.wishlist);
      }
      alert('Assigned to you and added to your To Do task list!', 'success', 'Added to My Tasks');
      await fetchData(true);
    } catch (err) {
      alert(err.message || 'Failed to take wishlist item', 'error', 'Error');
    } finally {
      setIsTaking(false);
    }
  };

  const isCompletedItem = (item) =>
    (item.status || '').trim().toLowerCase() === 'delivered';

  const isTakenItem = (item) =>
    Boolean(item.takenBy || item.takenById || item.taskId) && !isCompletedItem(item);

  const isOpenItem = (item) =>
    !item.takenBy && !item.takenById && !item.taskId;

  const baseFilteredWishlists = wishlists.filter(item => {
    if (projectFilter !== 'All Projects') {
      const itemProjName = (item.projectRef?.name || item.project || '').toLowerCase();
      const filterProj = projects.find(p => p.id === projectFilter);
      const matchesId = item.projectId === projectFilter;
      const matchesName = filterProj && itemProjName === (filterProj.name || '').toLowerCase();
      if (!matchesId && !matchesName) return false;
    }

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const hay = [
        item.listId,
        item.taskDisplayId,
        item.taskNo,
        item.description,
        item.projectRef?.name || item.project,
        item.createdBy,
        item.status,
        item.takenBy
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });

  const openCount = baseFilteredWishlists.filter(isOpenItem).length;
  const takenCount = baseFilteredWishlists.filter(isTakenItem).length;
  const completedCount = baseFilteredWishlists.filter(isCompletedItem).length;

  const filteredWishlists = baseFilteredWishlists.filter(item => {
    if (activeTab === 'taken') return isTakenItem(item);
    if (activeTab === 'completed') return isCompletedItem(item);
    return isOpenItem(item);
  });

  if (loading || isSaving) {
    return <div className="loading-screen">{isSaving ? 'Saving...' : 'Loading Wishlist...'}</div>;
  }

  const editProjectOptions = projects.filter(
    p => (p.status || '').trim().toLowerCase() === 'active' || p.id === editModal.projectId
  );
  const canTakeItem = can('wishlist', 'edit') || can('tasks', 'create');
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
    if (!item?.projectId) return true;
    const itemProj = item.projectRef || projects.find(p => p.id === item.projectId);
    if (!itemProj) return false;
    return isUserProjectMember(itemProj, user);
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
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              {canUserTakeItem(viewingItem) && (
                <button
                  className="wishlist-taken-btn"
                  style={{ height: '40px', padding: '0 1rem', fontSize: '12px' }}
                  onClick={() => openTakeModal(viewingItem)}
                >
                  Take
                </button>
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
              <input
                type="text"
                className="wishlist-search-input"
                placeholder="Search list ID, description, user..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
              />
              <select
                className="wishlist-filter-select saas-select"
                value={projectFilter}
                onChange={e => setProjectFilter(e.target.value)}
              >
                <option value="All Projects">All Projects</option>
                {projects.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            {can('wishlist', 'create') && (
              <button className="wishlist-btn-primary" onClick={openInlineCreate}>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <line x1="12" y1="5" x2="12" y2="19"></line>
                  <line x1="5" y1="12" x2="19" y2="12"></line>
                </svg>
                <span>Add Wishlist</span>
              </button>
            )}
          </div>

          <div className="wishlist-tabs">
            <button
              type="button"
              className={`wishlist-tab ${activeTab === 'open' ? 'active' : ''}`}
              onClick={() => { setActiveTab('open'); setDraggedId(null); setDragOverId(null); }}
            >
              Open ({openCount})
            </button>
            <button
              type="button"
              className={`wishlist-tab ${activeTab === 'taken' ? 'active' : ''}`}
              onClick={() => { setActiveTab('taken'); setDraggedId(null); setDragOverId(null); }}
            >
              Taken ({takenCount})
            </button>
            <button
              type="button"
              className={`wishlist-tab ${activeTab === 'completed' ? 'active' : ''}`}
              onClick={() => { setActiveTab('completed'); setDraggedId(null); setDragOverId(null); }}
            >
              Completed ({completedCount})
            </button>
          </div>

          <div className="wishlist-table-container">
            {can('wishlist', 'create') && (
              <div className="wishlist-inline-strip">
                {inlineOpen ? (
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
                            if (e.key === 'Escape') closeInlineCreate();
                          }}
                          autoFocus
                        />
                      </div>
                      <div className="wishlist-inline-right">
                        <select
                          className="wishlist-inline-project-select saas-select"
                          value={inlineProjectId}
                          onChange={e => setInlineProjectId(e.target.value)}
                          title="Select Project"
                        >
                          <option value="">Select Project</option>
                          {activeProjects.map(p => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="wishlist-inline-cancel"
                          onClick={closeInlineCreate}
                        >
                          Cancel
                        </button>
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
                ) : (
                  <button type="button" className="wishlist-add-trigger" onClick={openInlineCreate}>
                    <span>+</span>
                    <span>Add Wishlist</span>
                  </button>
                )}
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
                    <th>Status</th>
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
                        {item.projectRef?.name || item.project || '—'}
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
                      <td data-label="Status">
                        <span
                          className={`wishlist-status-pill ${getStatusClass(item.status)}`}
                          title={item.taskId ? 'Status updates automatically from linked task' : 'Click Take to start'}
                        >
                          {item.status || 'Open'}
                        </span>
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
                            <button
                              type="button"
                              className="wishlist-taken-btn"
                              title="Select task group to assign to me and add to My To Do list"
                              onClick={() => openTakeModal(item)}
                            >
                              Take
                            </button>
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
                      <td colSpan={activeTab !== 'open' ? 7 : 6} style={{ textAlign: 'center', padding: '2.5rem 1rem', color: '#64748b' }}>
                        No wishlist items found. Click <strong>+ Add Wishlist</strong> above to create one inline.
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
                    onChange={e => setTakeForm({ projectId: e.target.value, taskListId: '' })}
                  >
                    <option value="">-- Select Project --</option>
                    {activeProjects
                      .filter(p => isUserProjectMember(p, user))
                      .map(p => (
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
                disabled={isTaking || loadingTaskLists || !takeForm.projectId || !takeForm.taskListId}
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
