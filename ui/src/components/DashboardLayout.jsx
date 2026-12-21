import React, { useState, useEffect, useRef } from 'react';
import { api } from '../api/client';
import './DashboardLayout.css';
import { usePermissions } from '../hooks/usePermissions';
import Projects from './pages/Operations/Projects';
import TrackTeam from './pages/Operations/TrackTeam';
import Tasks, { getDisplayId } from './pages/Operations/Tasks';
import TaskGroups from './pages/Operations/TaskGroups';
import Archive from './pages/Operations/Archive';
import Estimations from './pages/Operations/Estimations';
import Wishlist from './pages/Operations/Wishlist';
import Clients from './pages/Operations/Clients';
import Users from './pages/Administration/Users';
import Roles from './pages/Administration/Roles';
import AddUser from './pages/Administration/AddUser';
import EditUser from './pages/Administration/EditUser';
import Reports from './pages/Administration/Reports';
import ReportsStatusBased from './pages/Administration/ReportsStatusBased';
import TimesheetOverall from './pages/Administration/TimesheetOverall';
import DailyLoadIndividual from './pages/Administration/DailyLoadIndividual';
import DailyLoadAll from './pages/Administration/DailyLoadAll';
import BugCapture from './pages/Operations/BugCapture';
import PendingApproval from './pages/Administration/PendingApproval';
import HrWorkspace from './pages/HR/HrWorkspace';
import CrmDashboard from './pages/CRM/CrmDashboard';
import CrmLeads from './pages/CRM/CrmLeads';
import CrmContacts from './pages/CRM/CrmContacts';
import CrmCompanies from './pages/CRM/CrmCompanies';
import CrmActivities from './pages/CRM/CrmActivities';
import CrmEmailLists from './pages/CRM/CrmEmailLists';
import CrmSegments from './pages/CRM/CrmSegments';
import CrmEmailTemplates from './pages/CRM/CrmEmailTemplates';
import CrmCampaigns from './pages/CRM/CrmCampaigns';
import CrmCampaignReports from './pages/CRM/CrmCampaignReports';
import CrmNurturing from './pages/CRM/CrmNurturing';
import CrmScannedContacts from './pages/CRM/CrmScannedContacts';
import { CrmUsersRolesView, CrmCustomFieldsView, CrmSettingsView } from './pages/CRM/CrmAdminAndSettings';

const HR_TABS = ['hr-home', 'hr-employees', 'hr-attendance', 'hr-leave', 'hr-holidays'];
const CRM_TABS = [
  'crm-dashboard', 'crm-leads', 'crm-nurturing', 'crm-contacts', 'crm-scanned-contacts', 'crm-companies', 'crm-activities',
  'crm-lists', 'crm-segments', 'crm-campaigns', 'crm-templates', 'crm-campaign-reports',
  'crm-users-roles', 'crm-custom-fields', 'crm-settings'
];


// Helper to parse deep-link paths like /projects/Name or /tasks/abc123
const parseRoutePath = (pathname) => {
  const path = pathname.startsWith('/') ? pathname.substring(1) : pathname;
  const segments = path.split('/');
  if (path === 'tasks-delivery') {
    return { tab: 'reports', projectName: null, taskId: null };
  }
  if (path === 'tasks-worklog') {
    return { tab: 'reports-status-based', projectName: null, taskId: null };
  }
  if (path === 'bug-capture') {
    return { tab: 'bug-capture', projectName: null, taskId: null };
  }
  if (segments[0] === 'projects' && segments.length > 1) {
    const projectName = decodeURIComponent(segments.slice(1).join('/'));
    return { tab: 'projects', projectName, taskId: null };
  }
  if (segments[0] === 'tasks' && segments.length > 1) {
    const taskId = decodeURIComponent(segments[1]);
    return { tab: 'tasks', projectName: null, taskId };
  }
  return { tab: path || 'overview', projectName: null, taskId: null };
};

export default function DashboardLayout({ user, onLogout, renderOverview }) {
  const [activeTab, setActiveTab] = useState(() => {
    const parsed = parseRoutePath(window.location.pathname);
    return parsed.tab;
  });
  // Deep-link state for projects and tasks
  const [initialProjectName, setInitialProjectName] = useState(() => {
    const parsed = parseRoutePath(window.location.pathname);
    return parsed.projectName;
  });
  const [initialTaskId, setInitialTaskId] = useState(() => {
    const parsed = parseRoutePath(window.location.pathname);
    return parsed.taskId;
  });
  const [selectedProjectName, setSelectedProjectName] = useState(() => {
    const parsed = parseRoutePath(window.location.pathname);
    return parsed.projectName;
  });
  const [selectedTaskId, setSelectedTaskId] = useState(() => {
    const parsed = parseRoutePath(window.location.pathname);
    return parsed.taskId;
  });
  const [userToEdit, setUserToEdit] = useState(null);
  const { can, canReport, loading, getLevel } = usePermissions();
  const [isTaskDetailOpen, setIsTaskDetailOpen] = useState(false);
  const [isProfileDropdownOpen, setIsProfileDropdownOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const profileDropdownRef = useRef(null);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [mobileReportsOpen, setMobileReportsOpen] = useState(false);
  const [projectsKey] = useState(0);
  const [projectsResetSignal, setProjectsResetSignal] = useState(0);
  const [tasksKey] = useState(0);
  const [tasksResetSignal, setTasksResetSignal] = useState(0);
  const [trackTeamKey] = useState(0);
  const [estimationsKey] = useState(0);
  const [wishlistKey] = useState(0);
  const [clientsKey] = useState(0);
  const [usersKey] = useState(0);
  const [rolesKey] = useState(0);
  const [taskGroupsKey] = useState(0);
  const lastPathnameRef = useRef(window.location.pathname);
  const [visitedTabs, setVisitedTabs] = useState([activeTab]);
  const [dailyLoadUserId, setDailyLoadUserId] = useState(null);
  const [pendingRequestsCount, setPendingRequestsCount] = useState(0);

  useEffect(() => {
    if (!visitedTabs.includes(activeTab)) {
      setVisitedTabs(prev => [...prev, activeTab]);
    }
  }, [activeTab, visitedTabs]);

  const modulesConfig = [
    {
      id: 'tasks',
      label: 'My Tasks',
      module: 'tasks',
      bottomNavIcon: (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5">
          <polyline points="9 11 12 14 22 4"></polyline>
          <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path>
        </svg>
      ),
      drawerIcon: (
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path>
          <rect x="8" y="2" width="8" height="4" rx="1" ry="1"></rect>
        </svg>
      ),
      drawerBg: '#7c3aed'
    },
    {
      id: 'projects',
      label: 'Projects',
      module: 'projects',
      bottomNavIcon: (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
        </svg>
      ),
      drawerIcon: (
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
        </svg>
      ),
      drawerBg: '#7c3aed'
    },
    {
      id: 'track-team',
      label: 'My Team',
      module: 'teams',
      bottomNavIcon: (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5">
          <circle cx="12" cy="12" r="10"></circle>
          <circle cx="12" cy="12" r="6"></circle>
          <circle cx="12" cy="12" r="2"></circle>
        </svg>
      ),
      drawerIcon: (
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5">
          <circle cx="12" cy="12" r="10"></circle>
          <path d="M8 14s1.5 2 4 2 4-2 4-2"></path>
          <line x1="9" y1="9" x2="9.01" y2="9"></line>
          <line x1="15" y1="9" x2="15.01" y2="9"></line>
        </svg>
      ),
      drawerBg: '#10b981'
    },
    {
      id: 'estimations',
      label: 'Estimations',
      module: 'estimations',
      bottomNavIcon: (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5">
          <circle cx="12" cy="12" r="10"></circle>
          <polyline points="12 6 12 12 16 14"></polyline>
        </svg>
      ),
      drawerIcon: (
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M12 20h9"></path>
          <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
        </svg>
      ),
      drawerBg: '#f59e0b'
    },
    {
      id: 'wishlist',
      label: 'Wishlist',
      module: 'wishlist',
      bottomNavIcon: (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"></path>
          <rect x="9" y="3" width="6" height="4" rx="1"></rect>
          <line x1="9" y1="12" x2="15" y2="12"></line>
          <line x1="9" y1="16" x2="13" y2="16"></line>
        </svg>
      ),
      drawerIcon: (
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"></path>
          <rect x="9" y="3" width="6" height="4" rx="1"></rect>
          <line x1="9" y1="12" x2="15" y2="12"></line>
          <line x1="9" y1="16" x2="13" y2="16"></line>
        </svg>
      ),
      drawerBg: '#6366f1'
    },
    {
      id: 'reports',
      label: 'Reports',
      module: 'reports',
      bottomNavIcon: (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
          <polyline points="14 2 14 8 20 8"></polyline>
          <line x1="16" y1="13" x2="8" y2="13"></line>
          <line x1="16" y1="17" x2="8" y2="17"></line>
          <polyline points="10 9 9 9 8 9"></polyline>
        </svg>
      ),
      drawerIcon: (
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
          <polyline points="14 2 14 8 20 8"></polyline>
          <line x1="16" y1="13" x2="8" y2="13"></line>
          <line x1="16" y1="17" x2="8" y2="17"></line>
        </svg>
      ),
      drawerBg: '#3b82f6'
    },
    {
      id: 'clients',
      label: 'Clients',
      module: 'clients',
      bottomNavIcon: (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
          <circle cx="9" cy="7" r="4"></circle>
        </svg>
      ),
      drawerIcon: (
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path>
        </svg>
      ),
      drawerBg: '#10b981'
    },
    {
      id: 'users',
      label: 'Users',
      module: 'users',
      bottomNavIcon: (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M20 21v-2a4 4 0 0 0-3-3.87"></path>
          <path d="M2 21v-2a4 4 0 0 1 3-3.87"></path>
          <circle cx="12" cy="7" r="4"></circle>
        </svg>
      ),
      drawerIcon: (
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5">
          <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
          <line x1="16" y1="2" x2="16" y2="6"></line>
          <line x1="8" y1="2" x2="8" y2="6"></line>
          <line x1="3" y1="10" x2="21" y2="10"></line>
        </svg>
      ),
      drawerBg: '#ec4899'
    },
    {
      id: 'roles',
      label: 'Roles',
      module: 'roles',
      bottomNavIcon: (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>
        </svg>
      ),
      drawerIcon: (
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5">
          <circle cx="12" cy="12" r="10"></circle>
          <circle cx="12" cy="12" r="4"></circle>
          <line x1="4.93" y1="4.93" x2="19.07" y2="19.07"></line>
        </svg>
      ),
      drawerBg: '#3b82f6'
    },
    {
      id: 'archive',
      label: 'Archive',
      module: 'archive',
      bottomNavIcon: (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5">
          <polyline points="21 8 21 21 3 21 3 8"></polyline>
          <rect x="1" y="3" width="22" height="5"></rect>
          <line x1="10" y1="12" x2="14" y2="12"></line>
        </svg>
      ),
      drawerIcon: (
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5">
          <polyline points="21 8 21 21 3 21 3 8"></polyline>
          <rect x="1" y="3" width="22" height="5"></rect>
          <line x1="10" y1="12" x2="14" y2="12"></line>
        </svg>
      ),
      drawerBg: '#64748b'
    }
  ];

  const permittedModules = modulesConfig.filter(m => {
    if (m.id === 'reports') return canReport('tasks-report') || canReport('reports-status-based') || canReport('timesheet-overall') || canReport('daily-load-all') || canReport('daily-load-individual');
    return can(m.module, 'view');
  });
  const showMoreButton = permittedModules.length > 3;
  const bottomNavItems = showMoreButton ? permittedModules.slice(0, 2) : permittedModules;
  const drawerItems = showMoreButton ? permittedModules.filter(m => !bottomNavItems.some(b => b.id === m.id)) : [];


  useEffect(() => {
    const handlePopState = () => {
      const currentPathname = window.location.pathname;
      if (currentPathname === lastPathnameRef.current) {
        return;
      }
      lastPathnameRef.current = currentPathname;
      const parsed = parseRoutePath(currentPathname);
      setActiveTab(parsed.tab);
      setSelectedProjectName(parsed.projectName);
      setSelectedTaskId(parsed.taskId);
      if (parsed.projectName) setInitialProjectName(parsed.projectName);
      if (parsed.taskId) setInitialTaskId(parsed.taskId);
      
      if (!parsed.projectName && parsed.tab === 'projects') {
        setInitialProjectName(null);
        setProjectsResetSignal(s => s + 1);
      }

      if (!parsed.taskId && parsed.tab === 'tasks') {
        setInitialTaskId(null);
        setIsTaskDetailOpen(false);
        setSearchSelectedTask(null);
        setTasksResetSignal(s => s + 1);
      }

      if (!parsed.taskId && parsed.tab !== 'tasks') {
        setIsTaskDetailOpen(false);
        setSearchSelectedTask(null);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    // Build the correct URL based on activeTab + deep-link state
    let newUrl;
    if (activeTab === 'overview') {
      newUrl = '/';
    } else if (activeTab === 'projects' && selectedProjectName) {
      newUrl = `/projects/${selectedProjectName.replace(/ /g, '-')}`;
    } else if (activeTab === 'tasks' && selectedTaskId) {
      newUrl = `/tasks/${selectedTaskId}`;
    } else if (activeTab === 'reports') {
      newUrl = '/tasks-delivery';
    } else if (activeTab === 'reports-status-based') {
      newUrl = '/tasks-worklog';
    } else {
      newUrl = `/${activeTab}`;
    }
    
    const currentUrl = window.location.pathname;
    if (newUrl !== currentUrl) {
      const stateObj = newUrl.startsWith('/tasks/') && newUrl.length > 7 ? { fromApp: true } : null;
      window.history.pushState(stateObj, '', newUrl);
    }
    lastPathnameRef.current = newUrl;
    
    // Auto-redirect if they try to access a page they don't have permission for
    if (!loading) {
      if (activeTab === 'projects' && !can('projects', 'view') && user?.role?.toLowerCase() !== 'admin') {
        setActiveTab('overview');
      } else if (activeTab === 'users' && !can('users', 'view') && user?.role?.toLowerCase() !== 'admin') {
        setActiveTab('overview');
      } else if (activeTab === 'clients' && !can('clients', 'view') && user?.role?.toLowerCase() !== 'admin') {
        setActiveTab('overview');
      } else if (activeTab === 'track-team' && !can('teams', 'view') && user?.role?.toLowerCase() !== 'admin') {
        setActiveTab('overview');
      } else if (activeTab === 'estimations' && !can('estimations', 'view') && user?.role?.toLowerCase() !== 'admin') {
        setActiveTab('overview');
      } else if (activeTab === 'wishlist' && !can('wishlist', 'view') && user?.role?.toLowerCase() !== 'admin') {
        setActiveTab('overview');
      } else if (activeTab === 'tasks' && !can('tasks', 'view') && user?.role?.toLowerCase() !== 'admin') {
        setActiveTab('overview');
      } else if (activeTab === 'task-groups' && !can('taskGroups', 'view') && user?.role?.toLowerCase() !== 'admin') {
        setActiveTab('overview');
      } else if (activeTab === 'reports' && !canReport('tasks-report')) {
        const reportTabs = [
          { key: 'reports-status-based', action: 'reports-status-based' },
          { key: 'timesheet-overall', action: 'timesheet-overall' },
          { key: 'daily-load-all', action: 'daily-load-all' },
          { key: 'daily-load-individual', action: 'daily-load-individual' }
        ];
        const firstPermitted = reportTabs.find(rt => canReport(rt.action));
        if (firstPermitted) {
          setActiveTab(firstPermitted.key);
        } else {
          setActiveTab('overview');
        }
      } else if (activeTab === 'reports-status-based' && !canReport('reports-status-based')) { setActiveTab('overview');
      } else if (activeTab === 'timesheet-overall'    && !canReport('timesheet-overall'))    { setActiveTab('overview');
      } else if (activeTab === 'daily-load-all'       && !canReport('daily-load-all'))       { setActiveTab('overview');
      } else if (activeTab === 'daily-load-individual' && !canReport('daily-load-individual')) { setActiveTab('overview');
      } else if (activeTab === 'roles' && !can('roles', 'view') && user?.role?.toLowerCase() !== 'admin') {
        setActiveTab('overview');
      } else if (activeTab === 'add-user' && !can('users', 'create') && user?.role?.toLowerCase() !== 'admin') {
        setActiveTab('overview');
      } else if (activeTab === 'edit-user' && !can('users', 'edit') && user?.role?.toLowerCase() !== 'admin') {
        setActiveTab('overview');
      } else if (activeTab === 'pending-approval' && user?.role?.toLowerCase() !== 'admin') {
        setActiveTab('overview');
      } else if (CRM_TABS.includes(activeTab) && user?.role?.toLowerCase() !== 'admin') {
        setActiveTab('overview');
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, selectedProjectName, selectedTaskId, loading, can, canReport, user]);

  // Notifications State
  const [notifications, setNotifications] = useState([]);
  const [isNotificationDropdownOpen, setIsNotificationDropdownOpen] = useState(false);
  const notificationDropdownRef = useRef(null);

  const fetchNotifications = async () => {
    try {
      const id = user?.id;
      if (!id) return;
      const data = await api.get(`/notifications/${encodeURIComponent(id)}`);
      setNotifications(data || []);
    } catch (err) {
      console.error('Failed to fetch notifications:', err);
    }
  };

  const fetchPendingRequestsCount = async () => {
    if (user?.role?.toLowerCase() !== 'admin') {
      setPendingRequestsCount(0);
      return;
    }
    try {
      const data = await api.get('/project-access-requests?status=Pending');
      setPendingRequestsCount(Array.isArray(data) ? data.length : 0);
    } catch (err) {
      // Silently ignore polling errors
    }
  };

  useEffect(() => {
    fetchNotifications();
    fetchPendingRequestsCount();

    const handleDataChanged = (e) => {
      const path = e?.detail?.path || '';
      if (!path || path.includes('/project-access-requests') || path.includes('/projects')) {
        fetchPendingRequestsCount();
      }
    };
    const handleWindowFocus = () => fetchPendingRequestsCount();
    window.addEventListener('crmDataChanged', handleDataChanged);
    window.addEventListener('focus', handleWindowFocus);
    const interval = user?.role?.toLowerCase() === 'admin'
      ? setInterval(fetchPendingRequestsCount, 30000)
      : null;

    return () => {
      window.removeEventListener('crmDataChanged', handleDataChanged);
      window.removeEventListener('focus', handleWindowFocus);
      if (interval) clearInterval(interval);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);





  const handleMarkAsRead = async (id) => {
    try {
      await api.put(`/notifications/${id}/read`);
      fetchNotifications();
    } catch (err) {
      console.error('Failed to mark notification as read:', err);
    }
  };

  const handleMarkAllAsRead = async () => {
    try {
      const id = user?.id;
      if (!id) return;
      await api.put(`/notifications/user/${encodeURIComponent(id)}/read-all`);
      fetchNotifications();
    } catch (err) {
      console.error('Failed to mark all notifications as read:', err);
    }
  };

  // Global Search states
  const [searchQuery, setSearchQuery] = useState('');
  const [allTasks, setAllTasks] = useState([]);
  const [allProjects, setAllProjects] = useState([]);
  const [allUsers, setAllUsers] = useState([]);
  const [allTaskGroups, setAllTaskGroups] = useState([]);
  const [showSearchResults, setShowSearchResults] = useState(false);
  const [searchSelectedTask, setSearchSelectedTask] = useState(null);
  const [searchSelectedProject, setSearchSelectedProject] = useState(null);
  const [teamMemberAssigneeFilter, setTeamMemberAssigneeFilter] = useState(null);
  const [timesheetUserId, setTimesheetUserId] = useState(null);
  const [timesheetInitialFilter, setTimesheetInitialFilter] = useState(null);
  const [timesheetInitialDate, setTimesheetInitialDate] = useState(null);

  const searchContainerRef = useRef(null);

  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target)) {
        setShowSearchResults(false);
      }
      if (profileDropdownRef.current && !profileDropdownRef.current.contains(e.target)) {
        setIsProfileDropdownOpen(false);
      }
      if (notificationDropdownRef.current && !notificationDropdownRef.current.contains(e.target)) {
        setIsNotificationDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleSearchFocus = async () => {
    try {
      setShowSearchResults(true);
      const [tasksData, projectsData, usersData, taskGroupsData] = await Promise.all([
        api.get('/tasks?excludeArchived=true&compact=true'),
        api.get('/projects'),
        api.get('/users'),
        api.get('/task-lists').catch(() => [])
      ]);
      setAllTasks(tasksData || []);
      setAllProjects(projectsData || []);
      setAllUsers(usersData || []);
      setAllTaskGroups(taskGroupsData || []);
    } catch (err) {
      console.error('Failed to pre-fetch search items:', err);
    }
  };

  const q = searchQuery.trim().toLowerCase();

  const filteredTasks = q
    ? allTasks.filter(t => {
        if (user?.role?.toLowerCase() !== 'admin') {
          if (!can('tasks', 'view')) return false;
          const level = getLevel('tasks', 'view');
          if (level === 'Self') {
            const assignees = t.assignees ? t.assignees.split(',').map(a => a.trim().toLowerCase()) : [];
            const targetId = (user?.id || '').trim().toLowerCase();
            const userName = (user?.fullName || user?.name || '').trim().toLowerCase();
            const isAssignee = assignees.includes(targetId) || assignees.includes(userName);
            if (!isAssignee) return false;
          } else if (level !== 'All') {
            return false;
          }
        }

        if ((t.title || '').toLowerCase().includes(q)) return true;
        if ((t.description || '').toLowerCase().includes(q)) return true;
        if ((t.taskNo || '').toLowerCase().includes(q)) return true;
        // Search by display ID (T/S + digits from taskNo, e.g. "T359369")
        const rawNo = t.taskNo || '';
        const digits = rawNo.replace(/\D/g, '');
        const displayId = (t.parentId ? 's' : 't') + digits;
        if (displayId.includes(q)) return true;
        // Also match if user types "TSK-830" → normalize to just digits "830" and check
        const qDigits = q.replace(/\D/g, '');
        if (qDigits && digits.includes(qDigits)) return true;
        if ((t.status || '').toLowerCase().includes(q)) return true;
        if ((t.priority || '').toLowerCase().includes(q)) return true;
        if ((t.projectName || '').toLowerCase().includes(q)) return true;
        // Search by assignee names
        if (t.assignees) {
          const ids = t.assignees.split(',').map(id => id.trim()).filter(Boolean);
          const matchesAssignee = ids.some(id => {
            const u = allUsers.find(user => user.id === id);
            if (!u) return false;
            const name = (u.fullName || `${u.firstName || ''} ${u.lastName || ''}`).toLowerCase();
            return name.includes(q);
          });
          if (matchesAssignee) return true;
        }
        return false;
      })
    : [];

  const filteredProjects = q
    ? allProjects.filter(p => {
        if (user?.role?.toLowerCase() !== 'admin') {
          if (!can('projects', 'view')) return false;
          const level = getLevel('projects', 'view');
          if (level === 'Self') {
            const memberIds = (p.members || '').split(',').map(m => m.trim().toLowerCase()).filter(Boolean);
            const userId = (user?.id || '').trim().toLowerCase();
            const isMember = userId && memberIds.includes(userId);
            if (!isMember) return false;
          } else if (level !== 'All') {
            return false;
          }
        }

        return (
          (p.name || '').toLowerCase().includes(q) ||
          (p.client || '').toLowerCase().includes(q) ||
          (p.status || '').toLowerCase().includes(q) ||
          (p.description || '').toLowerCase().includes(q)
        );
      })
    : [];

  const filteredUsers = q
    ? allUsers.filter(u => {
        if (user?.role?.toLowerCase() !== 'admin') {
          if (!can('users', 'view')) return false;
          const level = getLevel('users', 'view');
          if (level === 'Self') {
            if (u.id !== user?.id) return false;
          } else if (level !== 'All') {
            return false;
          }
        }

        return (
          (u.fullName || `${u.firstName || ''} ${u.lastName || ''}`).toLowerCase().includes(q) ||
          (u.email || '').toLowerCase().includes(q) ||
          (u.empId || '').toLowerCase().includes(q) ||
          (u.role || '').toLowerCase().includes(q)
        );
      })
    : [];

  const filteredTaskGroups = q
    ? allTaskGroups.filter(tg => {
        if (user?.role?.toLowerCase() !== 'admin') {
          if (!can('taskGroups', 'view')) return false;
          const level = getLevel('taskGroups', 'view');
          if (level === 'Self') {
            const memberIds = (tg.project?.members || '').split(',').map(m => m.trim().toLowerCase()).filter(Boolean);
            const userId = (user?.id || '').trim().toLowerCase();
            const isMember = userId && memberIds.includes(userId);
            if (!isMember) return false;
          } else if (level !== 'All') {
            return false;
          }
        }

        return (
          (tg.name || '').toLowerCase().includes(q) ||
          (tg.project?.name || '').toLowerCase().includes(q)
        );
      })
    : [];

  const navigateToTaskDetail = (taskData, sourceTabOverride = null) => {
    const displayId = getDisplayId(taskData);
    const sourceTab = sourceTabOverride || activeTab;
    window.history.pushState(
      { fromApp: true, prevTab: sourceTab, projectName: sourceTab === 'projects' ? selectedProjectName : null },
      '',
      `/tasks/${displayId}`
    );
    lastPathnameRef.current = `/tasks/${displayId}`;
    setSelectedTaskId(displayId);
    setSearchSelectedTask(taskData);
    setIsTaskDetailOpen(true);
    setActiveTab('tasks');
  };

  const handleItemClick = (type, item) => {
    setSearchQuery('');
    setShowSearchResults(false);
    if (type === 'task') {
      navigateToTaskDetail(item);
    } else if (type === 'project') {
      setSearchSelectedProject(item);
      setActiveTab('projects');
    } else if (type === 'user') {
      setActiveTab('users');
    } else if (type === 'task-group') {
      setActiveTab('task-groups');
    }
  };

  if (loading) return <div className="loading-screen">Loading Permissions...</div>;

  const renderContent = () => {
    // Helper to render individual tab component
    const renderTabComponent = (tabId, isTabActive = false) => {
      switch (tabId) {
        case 'projects':
          if (!can('projects', 'view') && user?.role?.toLowerCase() !== 'admin') {
            return renderOverview(setActiveTab, (taskData) => {
              const displayId = getDisplayId(taskData);
              setSelectedTaskId(displayId);
              setSearchSelectedTask(taskData);
              setIsTaskDetailOpen(true);
              setActiveTab('tasks');
            });
          }
          return (
            <Projects
              key={projectsKey}
              user={user}
              isActive={isTabActive}
              resetSignal={projectsResetSignal}
              initialSelectedProject={searchSelectedProject}
              onClearInitialProject={() => setSearchSelectedProject(null)}
              onNavigateToTasks={(taskData) => navigateToTaskDetail(taskData, 'projects')}
              initialProjectName={initialProjectName}
              onProjectSelect={(projectName) => {
                setSelectedProjectName(projectName);
                if (!projectName) setInitialProjectName(null);
              }}
            />
          );
        case 'estimations':
          if (!can('estimations', 'view') && user?.role?.toLowerCase() !== 'admin') {
            return renderOverview(setActiveTab, (taskData) => {
              const displayId = getDisplayId(taskData);
              setSelectedTaskId(displayId);
              setSearchSelectedTask(taskData);
              setIsTaskDetailOpen(true);
              setActiveTab('tasks');
            }, isTabActive);
          }
          return <Estimations key={estimationsKey} user={user} isActive={isTabActive} />;
        case 'wishlist':
          if (!can('wishlist', 'view') && user?.role?.toLowerCase() !== 'admin') {
            return renderOverview(setActiveTab, (taskData) => {
              const displayId = getDisplayId(taskData);
              setSelectedTaskId(displayId);
              setSearchSelectedTask(taskData);
              setIsTaskDetailOpen(true);
              setActiveTab('tasks');
            }, isTabActive);
          }
          return (
            <Wishlist
              key={wishlistKey}
              user={user}
              isActive={isTabActive}
              onNavigateToTask={
                can('tasks', 'view') || user?.role?.toLowerCase() === 'admin'
                  ? (taskData) => navigateToTaskDetail(taskData, 'wishlist')
                  : undefined
              }
            />
          );
        case 'clients':
          if (!can('clients', 'view') && user?.role?.toLowerCase() !== 'admin') {
            return renderOverview(setActiveTab, (taskData) => {
              const displayId = getDisplayId(taskData);
              setSelectedTaskId(displayId);
              setSearchSelectedTask(taskData);
              setIsTaskDetailOpen(true);
              setActiveTab('tasks');
            }, isTabActive);
          }
          return <Clients key={clientsKey} user={user} isActive={isTabActive} />;
        case 'track-team':
          if (!can('teams', 'view') && user?.role?.toLowerCase() !== 'admin') {
            return renderOverview(setActiveTab, (taskData) => {
              const displayId = getDisplayId(taskData);
              setSelectedTaskId(displayId);
              setSearchSelectedTask(taskData);
              setIsTaskDetailOpen(true);
              setActiveTab('tasks');
            }, isTabActive);
          }
          return <TrackTeam key={trackTeamKey} user={user} isActive={isTabActive} onMemberClick={(member) => {
              setTeamMemberAssigneeFilter(member.id);
              setActiveTab('tasks');
            }} />;
        case 'tasks':
          if (!can('tasks', 'view') && user?.role?.toLowerCase() !== 'admin') {
            return renderOverview(setActiveTab, (taskData) => {
              const displayId = getDisplayId(taskData);
              setSelectedTaskId(displayId);
              setSearchSelectedTask(taskData);
              setIsTaskDetailOpen(true);
              setActiveTab('tasks');
            }, isTabActive);
          }
          return (
            <Tasks
              key={tasksKey}
              user={user}
              isActive={isTabActive}
              resetSignal={tasksResetSignal}
              initialSelectedTask={searchSelectedTask}
              onClearInitialTask={() => setSearchSelectedTask(null)}
              onDetailViewChange={(open) => setIsTaskDetailOpen(open)}
              initialTaskId={initialTaskId}
              onTaskSelect={(taskId) => {
                setSelectedTaskId(taskId);
                if (!taskId) setInitialTaskId(null);
              }}
              initialAssigneeFilter={teamMemberAssigneeFilter}
              onClearAssigneeFilter={() => setTeamMemberAssigneeFilter(null)}
              onCancelAssigneeFilter={() => {
                setTeamMemberAssigneeFilter(null);
                setActiveTab('track-team');
              }}
            />
          );
        case 'task-groups':
          if (!can('taskGroups', 'view') && user?.role?.toLowerCase() !== 'admin') {
            return renderOverview(setActiveTab, (taskData) => {
              const displayId = getDisplayId(taskData);
              setSelectedTaskId(displayId);
              setSearchSelectedTask(taskData);
              setIsTaskDetailOpen(true);
              setActiveTab('tasks');
            }, isTabActive);
          }
          return <TaskGroups key={taskGroupsKey} user={user} isActive={isTabActive} onBack={() => setActiveTab('tasks')} />;
        case 'archive':
          if (!can('archive', 'view') && user?.role?.toLowerCase() !== 'admin') {
            return renderOverview(setActiveTab, (taskData) => {
              const displayId = getDisplayId(taskData);
              setSelectedTaskId(displayId);
              setSearchSelectedTask(taskData);
              setIsTaskDetailOpen(true);
              setActiveTab('tasks');
            }, isTabActive);
          }
          return <Archive user={user} isActive={isTabActive} />;
        case 'users':
          if (!can('users', 'view') && user?.role?.toLowerCase() !== 'admin') {
            return renderOverview(setActiveTab, (taskData) => {
              const displayId = getDisplayId(taskData);
              setSelectedTaskId(displayId);
              setSearchSelectedTask(taskData);
              setIsTaskDetailOpen(true);
              setActiveTab('tasks');
            }, isTabActive);
          }
          return <Users key={usersKey} user={user} isActive={isTabActive} onAddUser={() => setActiveTab('add-user')} onEditUser={(u) => { setUserToEdit(u); setActiveTab('edit-user'); }} />;
        case 'roles':
          if (!can('roles', 'view') && user?.role?.toLowerCase() !== 'admin') {
            return renderOverview(setActiveTab, (taskData) => {
              const displayId = getDisplayId(taskData);
              setSelectedTaskId(displayId);
              setSearchSelectedTask(taskData);
              setIsTaskDetailOpen(true);
              setActiveTab('tasks');
            }, isTabActive);
          }
          return <Roles key={rolesKey} user={user} isActive={isTabActive} />;
        case 'add-user':
          if (!can('users', 'create') && user?.role?.toLowerCase() !== 'admin') {
            return renderOverview(setActiveTab, (taskData) => {
              const displayId = getDisplayId(taskData);
              setSelectedTaskId(displayId);
              setSearchSelectedTask(taskData);
              setIsTaskDetailOpen(true);
              setActiveTab('tasks');
            });
          }
          return <AddUser user={user} onBack={() => setActiveTab('users')} />;
        case 'edit-user':
          if (!can('users', 'edit') && user?.role?.toLowerCase() !== 'admin') {
            return renderOverview(setActiveTab, (taskData) => {
              const displayId = getDisplayId(taskData);
              setSelectedTaskId(displayId);
              setSearchSelectedTask(taskData);
              setIsTaskDetailOpen(true);
              setActiveTab('tasks');
            });
          }
          return <EditUser key={userToEdit?.id || 'edit-user'} userToEdit={userToEdit} onBack={() => setActiveTab('users')} />;
        case 'timesheet-overall':
          if (!canReport('timesheet-overall')) return renderOverview(setActiveTab, (taskData) => { const displayId = getDisplayId(taskData); setSelectedTaskId(displayId); setSearchSelectedTask(taskData); setIsTaskDetailOpen(true); setActiveTab('tasks'); });
          return <TimesheetOverall isActive={isTabActive} onUserClick={(userId, initialFilter, initialDate) => { setTimesheetUserId(userId); setTimesheetInitialFilter(initialFilter); setTimesheetInitialDate(initialDate); setActiveTab('reports-status-based'); }} />;
        case 'daily-load-all':
          if (!canReport('daily-load-all')) return renderOverview(setActiveTab, (taskData) => { const displayId = getDisplayId(taskData); setSelectedTaskId(displayId); setSearchSelectedTask(taskData); setIsTaskDetailOpen(true); setActiveTab('tasks'); });
          return <DailyLoadAll isActive={isTabActive} onUserClick={(userId) => { setDailyLoadUserId(userId); setActiveTab('daily-load-individual'); }} />;
        case 'daily-load-individual':
          if (!canReport('daily-load-individual')) return renderOverview(setActiveTab, (taskData) => navigateToTaskDetail(taskData, 'daily-load-individual'));
          return <DailyLoadIndividual isActive={isTabActive} user={user} initialUserId={dailyLoadUserId} onClearInitialUserId={() => setDailyLoadUserId(null)} onTaskClick={(taskData) => navigateToTaskDetail(taskData, 'daily-load-individual')} />;
        case 'reports-status-based':
          if (!canReport('reports-status-based')) return renderOverview(setActiveTab, (taskData) => navigateToTaskDetail(taskData, 'reports-status-based'));
          return <ReportsStatusBased isActive={isTabActive} user={user} initialUserId={timesheetUserId} onClearInitialUser={() => setTimesheetUserId(null)} initialFilter={timesheetInitialFilter} onClearInitialFilter={() => setTimesheetInitialFilter(null)} initialDate={timesheetInitialDate} onClearInitialDate={() => setTimesheetInitialDate(null)} onNavigateToTask={(taskData) => navigateToTaskDetail(taskData, 'reports-status-based')} />;
        case 'reports':
          if (!canReport('tasks-report')) {
            const reportTabs = [
              { key: 'reports-status-based', action: 'reports-status-based' },
              { key: 'timesheet-overall', action: 'timesheet-overall' },
              { key: 'daily-load-all', action: 'daily-load-all' },
              { key: 'daily-load-individual', action: 'daily-load-individual' }
            ];
            const firstPermitted = reportTabs.find(rt => canReport(rt.action));
            if (firstPermitted) {
              return renderTabComponent(firstPermitted.key, isTabActive);
            }
            return renderOverview(setActiveTab, (taskData) => navigateToTaskDetail(taskData, 'reports'));
          }
          return <Reports isActive={isTabActive} user={user} onNavigateToTask={(taskData) => navigateToTaskDetail(taskData, 'reports')} />;
        case 'bug-capture':
          return <BugCapture user={user} />;
        case 'pending-approval':
          return <PendingApproval isActive={isTabActive} />;
        case 'hr-home':
        case 'hr-employees':
        case 'hr-attendance':
        case 'hr-leave':
        case 'hr-holidays':
          return <HrWorkspace activeSection={tabId} user={user} isActive={isTabActive} onNavigate={navigateToTab} />;
        case 'crm-dashboard':
          return <CrmDashboard isActive={isTabActive} onNavigate={navigateToTab} />;
        case 'crm-leads':
          return <CrmLeads isActive={isTabActive} onNavigate={navigateToTab} />;
        case 'crm-nurturing':
          return <CrmNurturing isActive={isTabActive} onNavigate={navigateToTab} />;
        case 'crm-contacts':
          return <CrmContacts isActive={isTabActive} onNavigate={navigateToTab} />;
        case 'crm-scanned-contacts':
          return <CrmScannedContacts isActive={isTabActive} onNavigate={navigateToTab} />;
        case 'crm-companies':
          return <CrmCompanies isActive={isTabActive} onNavigate={navigateToTab} />;
        case 'crm-activities':
          return <CrmActivities isActive={isTabActive} />;
        case 'crm-lists':
          return <CrmEmailLists isActive={activeTab === 'crm-lists'} onNavigate={navigateToTab} />;
        case 'crm-segments':
          return <CrmSegments isActive={activeTab === 'crm-segments'} onNavigate={navigateToTab} />;
        case 'crm-campaigns':
          return <CrmCampaigns isActive={activeTab === 'crm-campaigns'} onNavigate={navigateToTab} />;
        case 'crm-templates':
          return <CrmEmailTemplates isActive={activeTab === 'crm-templates'} onNavigate={navigateToTab} />;
        case 'crm-campaign-reports':
          return <CrmCampaignReports isActive={activeTab === 'crm-campaign-reports'} onNavigate={navigateToTab} />;
        case 'crm-users-roles':
          return <CrmUsersRolesView onSwitchWorkspaceTab={navigateToTab} />;
        case 'crm-custom-fields':
          return <CrmCustomFieldsView />;
        case 'crm-settings':
          return <CrmSettingsView />;
        default:
          return renderOverview(
            setActiveTab,
            (taskData) => navigateToTaskDetail(taskData, 'overview'),
            isTabActive
          );
      }
    };

    // Render all visited tabs wrapper
    const allTabIds = [
      'overview', 'projects', 'estimations', 'wishlist', 'clients', 'track-team', 'tasks', 'task-groups',
      'archive', 'users', 'roles', 'add-user', 'edit-user', 'timesheet-overall', 'daily-load-all',
      'daily-load-individual', 'reports-status-based', 'reports', 'bug-capture', 'pending-approval',
      ...HR_TABS,
      ...CRM_TABS
    ];

    // If activeTab is none of the defined ones, treat it as overview/default
    const currentTabResolved = allTabIds.includes(activeTab) ? activeTab : 'overview';

    return (
      <>
        {allTabIds.map((tabId) => {
          const isVisited = visitedTabs.includes(tabId) || (tabId === 'overview' && visitedTabs.includes(''));
          if (!isVisited) return null;
          return (
            <div
              key={tabId}
              style={{
                display: currentTabResolved === tabId ? 'block' : 'none',
                height: '100%'
              }}
            >
              {renderTabComponent(tabId, currentTabResolved === tabId)}
            </div>
          );
        })}
      </>
    );
  };

  const navigateToTab = (id) => {
    let targetTab = id;
    if (id === 'reports' && !canReport('tasks-report')) {
      const reportTabs = [
        { key: 'reports-status-based', action: 'reports-status-based' },
        { key: 'timesheet-overall', action: 'timesheet-overall' },
        { key: 'daily-load-all', action: 'daily-load-all' },
        { key: 'daily-load-individual', action: 'daily-load-individual' }
      ];
      const firstPermitted = reportTabs.find(rt => canReport(rt.action));
      if (firstPermitted) {
        targetTab = firstPermitted.key;
      }
    }
    if (targetTab !== 'tasks') {
      setIsTaskDetailOpen(false);
      setSearchSelectedTask(null);
      setInitialTaskId(null);
      setSelectedTaskId(null);
    }
    if (targetTab === 'projects') {
      setSearchSelectedProject(null);
      setInitialProjectName(null);
      setSelectedProjectName(null);
      setProjectsResetSignal(s => s + 1);
      if (window.location.hash) {
        window.history.replaceState(null, '', '/projects');
        lastPathnameRef.current = '/projects';
      }
    } else if (targetTab === 'tasks') {
      setSearchSelectedTask(null);
      setInitialTaskId(null);
      setSelectedTaskId(null);
      setIsTaskDetailOpen(false);
      setTasksResetSignal(s => s + 1);
      if (window.location.hash) {
        window.history.replaceState(null, '', '/tasks');
        lastPathnameRef.current = '/tasks';
      }
    } else if (targetTab === 'track-team') {
      setTeamMemberAssigneeFilter(null);
    } else if (targetTab === 'users') {
      setUserToEdit(null);
    } else if (targetTab === 'daily-load-individual') {
      setDailyLoadUserId(null);
    }
    setActiveTab(targetTab);
    setSidebarOpen(false);
    setMobileMoreOpen(false);
  };

  const NavItem = ({ id, label, icon, className = '', badgeCount = 0 }) => (
    <button 
      className={`nav-item ${activeTab === id ? 'active' : ''} ${className}`.trim()} 
      onClick={() => navigateToTab(id)}
    >
      <span className="nav-icon">{icon}</span>
      <span className="nav-label">{label}</span>
      {badgeCount > 0 && <span className="nav-pending-badge">{badgeCount}</span>}
    </button>
  );

  const getHeaderInfo = () => {
    switch (activeTab) {
      case 'salary': return { title: 'Payroll Management', back: 'HR', id: 'Salary' };
      case 'projects': return selectedProjectName
        ? { title: selectedProjectName, back: 'Projects', id: 'ProjectDetail' }
        : { title: 'Projects', back: 'Operations', id: 'Projects' };
      case 'track-team': return { title: 'Track your Team', back: 'Operations', id: 'TrackTeam' };
      case 'estimations': return { title: 'Estimations', back: 'Operations', id: 'Estimations' };
      case 'wishlist': return { title: 'Wishlist', back: 'Operations', id: 'Wishlist' };
      case 'clients': return { title: 'Clients', back: 'Operations', id: 'Clients' };
      case 'tasks': return (isTaskDetailOpen || selectedTaskId)
        ? { title: 'Task Details', back: 'Tasks', id: 'TaskDetails' }
        : { title: 'Tasks', back: 'Operations', id: 'Tasks' };
      case 'task-groups': return { title: 'Task Groups', back: 'Tasks', id: 'TaskGroups' };
      case 'users': return { title: 'User Management', back: 'Admin', id: 'Users' };
      case 'roles': return { title: 'Role Permissions', back: 'Admin', id: 'Roles' };
      case 'add-user': return { title: 'Create New User', back: 'Users', id: 'NewUser' };
      case 'edit-user': return { title: 'Edit User Profile', back: 'Users', id: 'EditUser' };
      case 'reports': return { title: 'Tasks - Delivery', back: 'Reports', id: 'Reports' };
      case 'reports-status-based': return { title: 'Timesheet - Detailed', back: 'Reports', id: 'ReportsStatusBased' };
      case 'timesheet-overall': return { title: 'Timesheet - Summary', back: 'Reports', id: 'TimesheetOverall' };
      case 'daily-load-all': return { title: 'Daily Load - All', back: 'Reports', id: 'DailyLoadAll' };
      case 'daily-load-individual': return { title: 'Daily Load - Individual', back: 'Reports', id: 'DailyLoadIndividual' };
      case 'archive': return { title: 'Archive', back: 'Admin', id: 'Archive' };
      case 'bug-capture': return { title: 'Bug Capture Extension', back: 'Operations', id: 'BugCapture' };
      case 'pending-approval': return { title: 'Pending Approval', back: 'Admin', id: 'PendingApproval' };
      case 'hr-home': return { title: 'HR Overview', back: 'HR', id: 'HR' };
      case 'hr-employees': return { title: 'Employee Directory', back: 'HR', id: 'HREmployees' };
      case 'hr-attendance': return { title: 'Daily Attendance', back: 'HR', id: 'HRAttendance' };
      case 'hr-leave': return { title: 'Leave Requests', back: 'HR', id: 'HRLeave' };
      case 'hr-holidays': return { title: 'Company Holidays', back: 'HR', id: 'HRHolidays' };
      case 'crm-dashboard': return { title: 'CRM Dashboard', back: 'CRM', id: 'CRMDashboard' };
      case 'crm-leads': return { title: 'Leads', back: 'CRM', id: 'CRMLeads' };
      case 'crm-nurturing': return { title: 'Follow-Up Sequences', back: 'CRM', id: 'CRMFollowUp' };
      case 'crm-contacts': return { title: 'Contacts', back: 'CRM', id: 'CRMContacts' };
      case 'crm-scanned-contacts': return { title: 'Scanned Contacts', back: 'CRM', id: 'CRMScannedContacts' };
      case 'crm-companies': return { title: 'Companies', back: 'CRM', id: 'CRMCompanies' };
      case 'crm-activities': return { title: 'Activities', back: 'CRM', id: 'CRMActivities' };
      case 'crm-lists': return { title: 'Email Lists / Audiences', back: 'Email Marketing', id: 'CRMLists' };
      case 'crm-segments': return { title: 'Segments', back: 'Email Marketing', id: 'CRMSegments' };
      case 'crm-campaigns': return { title: 'Campaigns', back: 'Email Marketing', id: 'CRMCampaigns' };
      case 'crm-templates': return { title: 'Email Templates', back: 'Email Marketing', id: 'CRMTemplates' };
      case 'crm-campaign-reports': return { title: 'Campaign Reports', back: 'Email Marketing', id: 'CRMReports' };
      case 'crm-users-roles': return { title: 'Users & Roles', back: 'Administration', id: 'CRMUsersRoles' };
      case 'crm-custom-fields': return { title: 'Custom Fields', back: 'Administration', id: 'CRMCustomFields' };
      case 'crm-settings': return { title: 'CRM Settings', back: 'Administration', id: 'CRMSettings' };

      default: return { title: 'Dashboard', back: 'Main', id: 'Overview' };
    }
  };

  const isAdminUser = user?.role?.toLowerCase() === 'admin';
  const workspaceMode = CRM_TABS.includes(activeTab) && isAdminUser
    ? 'crm'
    : HR_TABS.includes(activeTab)
      ? 'hr'
      : 'operations';

  const switchWorkspace = (mode) => {
    if (mode === 'operations') {
      if (workspaceMode !== 'operations') navigateToTab('overview');
    } else if (mode === 'hr') {
      if (workspaceMode !== 'hr') navigateToTab('hr-home');
    } else if (mode === 'crm' && isAdminUser) {
      if (workspaceMode !== 'crm') navigateToTab('crm-dashboard');
    }
  };

  const header = getHeaderInfo();
  const initials = (name) => name ? name.split(' ').map(w => w[0]).join('').toUpperCase() : '?';


  return (
    <div className="saas-dashboard-layout">
      {sidebarOpen && (
        <div 
          className="saas-sidebar-backdrop" 
          onClick={() => setSidebarOpen(false)}
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(0, 0, 0, 0.4)',
            zIndex: 999
          }}
        />
      )}
      {/* SIDEBAR */}
      <aside className={`saas-sidebar-nav ${sidebarOpen ? 'open' : ''}`}>
        <div className="saas-sidebar-header">
          <div className="saas-brand">
            <img src="/spagylo-logo.png" alt="Spagylo CRM Logo" className="saas-logo" />
            <div className="saas-brand-text">
              <div className="saas-company">Spagylo CRM</div>
            </div>
          </div>
        </div>

        <div className="saas-nav-groups">
          {workspaceMode === 'operations' && (
            <>
          <div className="saas-nav-group">
            <NavItem id="overview" label="Dashboard" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="7" height="7"></rect><rect x="14" y="3" width="7" height="7"></rect><rect x="14" y="14" width="7" height="7"></rect><rect x="3" y="14" width="7" height="7"></rect></svg>} />
            {can('tasks', 'view') && <NavItem id="tasks" label="Tasks" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path><rect x="8" y="2" width="8" height="4" rx="1" ry="1"></rect></svg>} />}
            {can('projects', 'view') && <NavItem id="projects" label="Projects" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>} />}
            {can('teams', 'view') && <NavItem id="track-team" label="My Team" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"></circle><circle cx="12" cy="12" r="6"></circle><circle cx="12" cy="12" r="2"></circle></svg>} />}
            {can('estimations', 'view') && <NavItem id="estimations" label="Estimations" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>} />}
            {can('wishlist', 'view') && <NavItem id="wishlist" label="Wishlist" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"></path><rect x="9" y="3" width="6" height="4" rx="1"></rect><line x1="9" y1="12" x2="15" y2="12"></line><line x1="9" y1="16" x2="13" y2="16"></line></svg>} />}
            {(canReport('tasks-report') || canReport('reports-status-based') || canReport('timesheet-overall') || canReport('daily-load-all') || canReport('daily-load-individual')) && <NavItem id="reports" label="Reports" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>} />}
            {['reports','reports-status-based','timesheet-overall','daily-load-all','daily-load-individual'].includes(activeTab) && (
              <div style={{ paddingLeft: '1.25rem', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                {canReport('tasks-report') && (
                  <button className={`nav-item ${activeTab === 'reports' ? 'active' : ''}`} onClick={() => { setActiveTab('reports'); setSidebarOpen(false); }} style={{ fontSize: '0.8rem', paddingLeft: '1rem' }}>
                    <span className="nav-label">Tasks - Delivery</span>
                  </button>
                )}
                {canReport('reports-status-based') && (
                  <button className={`nav-item ${activeTab === 'reports-status-based' ? 'active' : ''}`} onClick={() => { setActiveTab('reports-status-based'); setSidebarOpen(false); }} style={{ fontSize: '0.8rem', paddingLeft: '1rem' }}>
                    <span className="nav-label">Timesheet - Detailed</span>
                  </button>
                )}
                {canReport('timesheet-overall') && (
                  <button className={`nav-item ${activeTab === 'timesheet-overall' ? 'active' : ''}`} onClick={() => { setActiveTab('timesheet-overall'); setSidebarOpen(false); }} style={{ fontSize: '0.8rem', paddingLeft: '1rem' }}>
                    <span className="nav-label">Timesheet - Summary</span>
                  </button>
                )}
                {canReport('daily-load-all') && (
                  <button className={`nav-item ${activeTab === 'daily-load-all' ? 'active' : ''}`} onClick={() => { setActiveTab('daily-load-all'); setSidebarOpen(false); }} style={{ fontSize: '0.8rem', paddingLeft: '1rem' }}>
                    <span className="nav-label">Daily Load - All</span>
                  </button>
                )}
                {canReport('daily-load-individual') && (
                  <button className={`nav-item ${activeTab === 'daily-load-individual' ? 'active' : ''}`} onClick={() => { setActiveTab('daily-load-individual'); setSidebarOpen(false); }} style={{ fontSize: '0.8rem', paddingLeft: '1rem' }}>
                    <span className="nav-label">Daily Load - Individual</span>
                  </button>
                )}
              </div>
            )}
            {can('clients', 'view') && <NavItem id="clients" label="Clients" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle></svg>} />}
          </div>

          {(can('users', 'view') || can('roles', 'view') || can('archive', 'view')) && (
            <div className="saas-nav-group">
              {can('users', 'view') && <NavItem id="users" label="Users" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 21v-2a4 4 0 0 0-3-3.87"></path><path d="M2 21v-2a4 4 0 0 1 3-3.87"></path><circle cx="12" cy="7" r="4"></circle></svg>} />}
              {can('roles', 'view') && <NavItem id="roles" label="Roles" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>} />}
              {can('archive', 'view') && <NavItem id="archive" label="Archive" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="21 8 21 21 3 21 3 8"></polyline><rect x="1" y="3" width="22" height="5"></rect><line x1="10" y1="12" x2="14" y2="12"></line></svg>} />}
            </div>
          )}

          <div className="saas-nav-group">
            <NavItem id="bug-capture" label="Bug Capture" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>} />
            {isAdminUser && (
              <NavItem
                id="pending-approval"
                label="Pending Approval"
                className={pendingRequestsCount > 0 ? 'nav-item-pending-alert' : ''}
                badgeCount={pendingRequestsCount}
                icon={
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                    <polyline points="22 4 12 14.01 9 11.01" />
                  </svg>
                }
              />
            )}
          </div>
            </>
          )}

          {workspaceMode === 'hr' && (
            <div className="saas-nav-group">
              <div className="saas-nav-section-title">HR</div>
              <NavItem id="hr-home" label="Overview" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="7" height="7"></rect><rect x="14" y="3" width="7" height="7"></rect><rect x="14" y="14" width="7" height="7"></rect><rect x="3" y="14" width="7" height="7"></rect></svg>} />
              <NavItem id="hr-employees" label="Employees" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle></svg>} />
              <NavItem id="hr-attendance" label="Attendance" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>} />
              <NavItem id="hr-leave" label="Leave Requests" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>} />
              <NavItem id="hr-holidays" label="Holidays" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>} />
            </div>
          )}

          {workspaceMode === 'crm' && isAdminUser && (
            <>
              <div className="saas-nav-group">
                <NavItem id="crm-dashboard" label="Dashboard" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="7" height="7"></rect><rect x="14" y="3" width="7" height="7"></rect><rect x="14" y="14" width="7" height="7"></rect><rect x="3" y="14" width="7" height="7"></rect></svg>} />
              </div>

              <div className="saas-nav-group">
                <div className="saas-nav-section-title">CRM</div>
                <NavItem id="crm-leads" label="Leads" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon></svg>} />
                <NavItem id="crm-nurturing" label="Follow-Up Sequences" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 2v6m0 0l3-3m-3 3L9 5"></path><path d="M5 12h14"></path><path d="M5 12a7 7 0 0 0 14 0"></path></svg>} />
                <NavItem id="crm-contacts" label="Contacts" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg>} />
                <NavItem id="crm-scanned-contacts" label="Scanned Contacts" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="5" width="18" height="14" rx="2"></rect><circle cx="8.5" cy="10.5" r="1.5"></circle><path d="M13 10h5M13 14h5M7 15c0-1 1-1.5 1.5-1.5S10 14 10 15"></path></svg>} />
                <NavItem id="crm-companies" label="Companies" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="2"></rect><path d="M9 22V12h6v10"></path></svg>} />
                <NavItem id="crm-activities" label="Activities" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg>} />
              </div>

              <div className="saas-nav-group">
                <div className="saas-nav-section-title">Email Marketing</div>
                <NavItem id="crm-lists" label="Email Lists / Audiences" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line><line x1="3" y1="6" x2="3.01" y2="6"></line><line x1="3" y1="12" x2="3.01" y2="12"></line><line x1="3" y1="18" x2="3.01" y2="18"></line></svg>} />
                <NavItem id="crm-segments" label="Segments" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"></circle><path d="M12 2a10 10 0 0 1 10 10H12z"></path></svg>} />
                <NavItem id="crm-campaigns" label="Campaigns" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path><polyline points="22,6 12,13 2,6"></polyline></svg>} />
                <NavItem id="crm-templates" label="Email Templates" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><line x1="9" y1="21" x2="9" y2="9"></line></svg>} />
                <NavItem id="crm-campaign-reports" label="Campaign Reports" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="20" x2="18" y2="10"></line><line x1="12" y1="20" x2="12" y2="4"></line><line x1="6" y1="20" x2="6" y2="14"></line></svg>} />
              </div>

              <div className="saas-nav-group">
                <div className="saas-nav-section-title">Administration</div>
                <NavItem id="crm-users-roles" label="Users & Roles" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>} />
                <NavItem id="crm-custom-fields" label="Custom Fields" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>} />
                <NavItem id="crm-settings" label="Settings" icon={<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>} />
              </div>
            </>
          )}
        </div>



      </aside>

      {/* MOBILE BOTTOM TAB BAR MORE DRAWER BACKDROP */}
      {mobileMoreOpen && (
        <div 
          className="saas-mobile-more-backdrop" 
          onClick={() => { setMobileMoreOpen(false); setMobileReportsOpen(false); }}
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(0, 0, 0, 0.5)',
            backdropFilter: 'blur(3px)',
            zIndex: 9999
          }}
        />
      )}

      {/* MOBILE BOTTOM TAB BAR MORE POPUP MODULE */}
      {mobileMoreOpen && drawerItems.length > 0 && (
        <div className="saas-mobile-more-drawer">
          {mobileReportsOpen ? (
            /* Reports sub-menu */
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.75rem 1.25rem', borderBottom: '1px solid #e2e8f0' }}>
                <button
                  onClick={() => setMobileReportsOpen(false)}
                  style={{ background: 'none', border: 'none', color: '#2563eb', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.3rem', fontWeight: '600', fontSize: '0.9rem', padding: 0 }}
                >
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="15 18 9 12 15 6"></polyline></svg>
                  Back
                </button>
                <span style={{ fontWeight: '700', color: '#0f172a', fontSize: '1rem' }}>Reports</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {canReport('tasks-report') && (
                  <button onClick={() => { navigateToTab('reports'); setMobileReportsOpen(false); }}
                    style={{ padding: '0.9rem 1.5rem', textAlign: 'left', background: activeTab === 'reports' ? '#eff6ff' : 'none', border: 'none', borderBottom: '1px solid #f1f5f9', fontWeight: activeTab === 'reports' ? '700' : '500', color: activeTab === 'reports' ? '#2563eb' : '#0f172a', cursor: 'pointer', fontSize: '0.95rem' }}>
                    Tasks - Delivery
                  </button>
                )}
                {canReport('reports-status-based') && (
                  <button onClick={() => { navigateToTab('reports-status-based'); setMobileReportsOpen(false); }}
                    style={{ padding: '0.9rem 1.5rem', textAlign: 'left', background: activeTab === 'reports-status-based' ? '#eff6ff' : 'none', border: 'none', borderBottom: '1px solid #f1f5f9', fontWeight: activeTab === 'reports-status-based' ? '700' : '500', color: activeTab === 'reports-status-based' ? '#2563eb' : '#0f172a', cursor: 'pointer', fontSize: '0.95rem' }}>
                    Timesheet - Detailed
                  </button>
                )}
                {canReport('timesheet-overall') && (
                  <button onClick={() => { navigateToTab('timesheet-overall'); setMobileReportsOpen(false); }}
                    style={{ padding: '0.9rem 1.5rem', textAlign: 'left', background: activeTab === 'timesheet-overall' ? '#eff6ff' : 'none', border: 'none', borderBottom: '1px solid #f1f5f9', fontWeight: activeTab === 'timesheet-overall' ? '700' : '500', color: activeTab === 'timesheet-overall' ? '#2563eb' : '#0f172a', cursor: 'pointer', fontSize: '0.95rem' }}>
                    Timesheet - Summary
                  </button>
                )}
                {canReport('daily-load-all') && (
                  <button onClick={() => { navigateToTab('daily-load-all'); setMobileReportsOpen(false); }}
                    style={{ padding: '0.9rem 1.5rem', textAlign: 'left', background: activeTab === 'daily-load-all' ? '#eff6ff' : 'none', border: 'none', borderBottom: '1px solid #f1f5f9', fontWeight: activeTab === 'daily-load-all' ? '700' : '500', color: activeTab === 'daily-load-all' ? '#2563eb' : '#0f172a', cursor: 'pointer', fontSize: '0.95rem' }}>
                    Daily Load - All
                  </button>
                )}
                {canReport('daily-load-individual') && (
                  <button onClick={() => { navigateToTab('daily-load-individual'); setMobileReportsOpen(meta => false); }}
                    style={{ padding: '0.9rem 1.5rem', textAlign: 'left', background: activeTab === 'daily-load-individual' ? '#eff6ff' : 'none', border: 'none', borderBottom: '1px solid #f1f5f9', fontWeight: activeTab === 'daily-load-individual' ? '700' : '500', color: activeTab === 'daily-load-individual' ? '#2563eb' : '#0f172a', cursor: 'pointer', fontSize: '0.95rem' }}>
                    Daily Load - Individual
                  </button>
                )}
              </div>
            </div>
          ) : (
            /* Regular icon grid */
            <div className="more-grid">
              {drawerItems.map(item => (
                <div key={item.id} className="more-item" onClick={() => {
                  if (item.id === 'reports') { setMobileReportsOpen(true); }
                  else { navigateToTab(item.id); }
                }}>
                  <div className="more-icon" style={{ background: item.drawerBg }}>
                    {item.drawerIcon}
                  </div>
                  <span className="more-label">{item.label}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MOBILE BOTTOM FIXED NAVIGATION TAB BAR */}
      <nav className="saas-mobile-bottom-nav">
        <button className={`mobile-nav-btn ${activeTab === 'overview' && !mobileMoreOpen ? 'active' : ''}`} onClick={() => navigateToTab('overview')}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline></svg>
          <span className="mobile-nav-label">Home</span>
        </button>
        {bottomNavItems.map(item => (
          <button key={item.id} className={`mobile-nav-btn ${activeTab === item.id && !mobileMoreOpen ? 'active' : ''}`} onClick={() => navigateToTab(item.id)}>
            {item.bottomNavIcon}
            <span className="mobile-nav-label">{item.label}</span>
          </button>
        ))}
        {showMoreButton && (
          <button className={`mobile-nav-btn ${mobileMoreOpen ? 'active' : ''}`} onClick={() => setMobileMoreOpen(!mobileMoreOpen)}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"></circle><circle cx="12" cy="12" r="1"></circle><circle cx="12" cy="12" r="2"></circle></svg>
            <span className="mobile-nav-label">More</span>
          </button>
        )}
      </nav>

      {/* MAIN CONTENT AREA */}
      <div className="saas-main-area">
        <header className="saas-main-header">
          <div className="saas-header-left-breadcrumbs-group">
            <button className="saas-hamburger-btn" onClick={() => setSidebarOpen(true)}>
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="3" y1="12" x2="21" y2="12"></line><line x1="3" y1="6" x2="21" y2="6"></line><line x1="3" y1="18" x2="21" y2="18"></line></svg>
            </button>
            <div className="saas-workspace-switcher" role="tablist" aria-label="Workspace Switcher">
              <button
                type="button"
                role="tab"
                aria-selected={workspaceMode === 'operations'}
                className={`saas-workspace-pill ${workspaceMode === 'operations' ? 'active' : ''}`}
                onClick={() => switchWorkspace('operations')}
              >
                Operations
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={workspaceMode === 'hr'}
                className={`saas-workspace-pill ${workspaceMode === 'hr' ? 'active' : ''}`}
                onClick={() => switchWorkspace('hr')}
              >
                HR
              </button>
              {isAdminUser && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={workspaceMode === 'crm'}
                  className={`saas-workspace-pill ${workspaceMode === 'crm' ? 'active' : ''}`}
                  onClick={() => switchWorkspace('crm')}
                >
                  CRM
                </button>
              )}
            </div>
            <div className="saas-breadcrumbs">
              <span className="saas-breadcrumb-item active">{header.title}</span>
            </div>
          </div>
          <div style={{ display: 'none' }}>
            <button className="saas-back-link" onClick={() => setActiveTab('overview')}>← {header.back}</button>
            <div className="saas-header-meta">
              <span className="saas-ticket-id">#{header.id}</span>
              <h1 className="saas-header-title">{header.title}</h1>
              <button className="saas-star-btn">☆</button>
            </div></div>
          <div className="saas-header-center-search" ref={searchContainerRef} style={{ position: 'relative' }}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
            <input
              value={searchQuery}
              onChange={e => { setSearchQuery(e.target.value); setShowSearchResults(true); }}
              onFocus={handleSearchFocus}
              placeholder="Search here..."
            />

            {showSearchResults && searchQuery.trim() && (
              <div className="saas-search-results-overlay">
                {filteredTasks.length === 0 && filteredProjects.length === 0 && filteredUsers.length === 0 && filteredTaskGroups.length === 0 && (
                  <div className="no-comments-placeholder" style={{ padding: '1rem', fontSize: '0.85rem' }}>No results found for "{searchQuery}"</div>
                )}                {filteredTasks.length > 0 && (
                  <div className="saas-search-category">
                    <div className="saas-search-category-title">Tasks</div>
                    {filteredTasks.map(t => (
                      <div key={t.id} className="saas-search-item" onClick={() => handleItemClick('task', t)}>
                        <div className="saas-search-item-icon">#</div>
                        <div className="saas-search-item-content">
                          <div className="saas-search-item-title">{t.title}</div>
                          <div className="saas-search-item-subtitle">{getDisplayId(t)} • {t.status} • {t.priority}{t.projectName ? ` • ${t.projectName}` : ''}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {filteredProjects.length > 0 && (
                  <div className="saas-search-category">
                    <div className="saas-search-category-title">Projects</div>
                    {filteredProjects.map(p => (
                      <div key={p.id} className="saas-search-item" onClick={() => handleItemClick('project', p)}>
                        <div className="saas-search-item-icon project-icon">
                          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>
                        </div>
                        <div className="saas-search-item-content">
                          <div className="saas-search-item-title">{p.name}</div>
                          <div className="saas-search-item-subtitle">{p.status}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {filteredUsers.length > 0 && (
                  <div className="saas-search-category">
                    <div className="saas-search-category-title">Users & Employees</div>
                    {filteredUsers.map(u => (
                      <div key={u.id} className="saas-search-item" onClick={() => handleItemClick('user', u)}>
                        <div className="saas-search-item-icon user-icon">
                          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
                        </div>
                        <div className="saas-search-item-content">
                          <div className="saas-search-item-title">{u.fullName || `${u.firstName || ''} ${u.lastName || ''}`}</div>
                          <div className="saas-search-item-subtitle">{u.role || 'Member'}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {filteredTaskGroups.length > 0 && (
                  <div className="saas-search-category">
                    <div className="saas-search-category-title">Task Groups</div>
                    {filteredTaskGroups.map(tg => (
                      <div key={tg.id} className="saas-search-item" onClick={() => handleItemClick('task-group', tg)}>
                        <div className="saas-search-item-icon project-icon" style={{ background: '#f1f5f9', color: '#64748b' }}>
                          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 6h16M4 12h16M4 18h16"></path></svg>
                        </div>
                        <div className="saas-search-item-content">
                          <div className="saas-search-item-title">{tg.name}</div>
                          <div className="saas-search-item-subtitle">{tg.project?.name ? `Project: ${tg.project.name}` : ''}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="saas-header-right">
            {/* Action Icons Group */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
              {/* Notification Bell Icon */}
              <div style={{ position: 'relative' }} ref={notificationDropdownRef}>
                <button
                  className="saas-header-icon-btn notification-btn"
                  title="Notifications"
                  onClick={() => setIsNotificationDropdownOpen(!isNotificationDropdownOpen)}
                >
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>
                  {notifications.filter(n => !n.isRead).length > 0 && (
                    <span className="notification-badge">{notifications.filter(n => !n.isRead).length}</span>
                  )}
                </button>

                {isNotificationDropdownOpen && (
                  <div className="saas-notification-dropdown">
                    <div className="saas-notification-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '1rem', borderBottom: '1px solid #f1f5f9' }}>
                      <h4 style={{ margin: 0, fontSize: '0.95rem', fontWeight: '700', color: '#0f172a' }}>Notifications</h4>
                      <span onClick={handleMarkAllAsRead} style={{ cursor: 'pointer', color: '#0066FF', fontSize: '0.75rem', fontWeight: 600 }}>Mark all read</span>
                    </div>
                    <div className="saas-notification-list" style={{ maxHeight: '350px', overflowY: 'auto' }}>
                      {notifications.length === 0 ? (
                        <div style={{ padding: '2rem 1rem', textAlign: 'center', color: '#64748b', fontSize: '0.85rem' }}>No notifications</div>
                      ) : (
                        notifications.map(n => (
                          <div key={n.id} className={`saas-notification-item ${!n.isRead ? 'unread' : ''}`} onClick={() => handleMarkAsRead(n.id)} style={{ padding: '1rem', borderBottom: '1px solid #f1f5f9', cursor: 'pointer', background: !n.isRead ? '#f0f9ff' : 'white', transition: 'background 0.2s' }}>
                            <div style={{ fontWeight: !n.isRead ? 700 : 600, color: '#0f172a', fontSize: '0.85rem' }}>{n.title}</div>
                            <div style={{ color: '#475569', fontSize: '0.8rem', marginTop: '0.25rem', lineHeight: '1.4' }}>{n.message}</div>
                            <div style={{ color: '#94a3b8', fontSize: '0.7rem', marginTop: '0.5rem', fontWeight: '500' }}>{new Date(n.createdAt).toLocaleString()}</div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Modern Rajesh Kumar style User Profile */}
            <div
              className="saas-user-profile-header"
              onClick={() => setIsProfileDropdownOpen(!isProfileDropdownOpen)}
              style={{ cursor: 'pointer', position: 'relative' }}
              ref={profileDropdownRef}
            >
              <div className="saas-user-avatar">
                {user?.profileImage ? (
                  <img src={user.profileImage} alt="Profile" className="header-avatar-img" />
                ) : (
                  <div className="header-avatar-placeholder">
                    {initials(user?.fullName || user?.name || user?.role || 'User')}
                  </div>
                )}
              </div>

              {/* Dropdown Menu */}
              {isProfileDropdownOpen && (
                <div style={{
                  position: 'absolute',
                  top: 'calc(100% + 10px)',
                  right: 0,
                  width: '200px',
                  background: 'white',
                  border: '1px solid #e2e8f0',
                  borderRadius: '12px',
                  boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
                  zIndex: 100,
                  padding: '0.5rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.25rem'
                }}>
                  <div style={{ padding: '0.5rem 0.75rem', borderBottom: '1px solid #f1f5f9', marginBottom: '0.25rem' }}>
                    <div style={{ fontSize: '0.85rem', fontWeight: '600', color: '#0f172a' }}>{user?.fullName || user?.firstName || user?.name || 'User'}</div>
                    <div style={{ fontSize: '0.75rem', color: '#64748b', fontWeight: '500', marginBottom: '2px' }}>{user?.role ? user?.role.charAt(0).toUpperCase() + user?.role.slice(1) : 'Admin'}</div>
                    <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>{user?.email}</div>
                  </div>
                  <button
                    onClick={onLogout}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      width: '100%',
                      padding: '0.5rem 0.75rem',
                      background: '#fee2e2',
                      color: '#b91c1c',
                      border: 'none',
                      borderRadius: '8px',
                      cursor: 'pointer',
                      fontSize: '0.85rem',
                      fontWeight: '600',
                      textAlign: 'left'
                    }}
                  >
                    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path>
                      <polyline points="16 17 21 12 16 7"></polyline>
                      <line x1="21" y1="12" x2="9" y2="12"></line>
                    </svg>
                    Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
          <div style={{ display: 'none' }}>
            <div className="saas-user-profile-header">
              <div className="saas-user-info">
                <span className="saas-user-name">{user?.fullName || user?.name || user?.role || 'User'}</span>
                <span className="saas-user-email">{user?.email || ''}</span>
              </div>
              <div className="saas-user-avatar">
                {user?.profileImage ? (
                  <img src={user.profileImage} alt="Profile" className="header-avatar-img" />
                ) : (
                  <div className="header-avatar-placeholder">
                    {initials(user?.fullName || user?.name || user?.role || 'User')}
                  </div>
                )}
              </div>

            </div></div>

        </header>

        <div className={`saas-content-area saas-page-content${activeTab === 'tasks' ? ' tasks-page-active' : ''}`}>

          {renderContent()}
        </div>
      </div>
    </div>
  );
}
