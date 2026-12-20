const crypto = require('crypto');
const jwt = require('jsonwebtoken');

// Employee records: profile details, onboarding and exit.
//
// Logins stay in `users`. Everything personal lives in `employee_profiles`, because GET /api/users
// returns whole user rows to any caller. Every route here requires a signed-in user:
//   - Admins and HR manage everyone (only Admins manage Admin accounts)
//   - managers see the job details of the people who report to them
//   - everyone else sees only their own record

const LIST_KINDS = ['department', 'designation', 'onboarding', 'exit'];
const EMPLOYMENT_TYPES = ['Full-time', 'Part-time', 'Contract', 'Intern', 'Consultant'];
const EXIT_TYPES = ['Resignation', 'Termination', 'End of contract', 'Retirement', 'Other'];
const LIFECYCLES = { ONBOARDING: 'Onboarding', ACTIVE: 'Active', EXITING: 'Exiting', EXITED: 'Exited' };
const CLOSED_TASK_STATUSES = ['delivered', 'completed', 'done', 'closed', 'archive', 'archived'];
const MAX_HISTORY_ROWS = 20;

const DEFAULT_LISTS = {
  onboarding: [
    'Offer letter signed',
    'Required documents collected and verified',
    'Department, designation and manager set',
    'Leave accrual rule assigned',
    'Laptop and equipment handed over',
    'Work accounts created',
    'Introduced to the team'
  ],
  exit: [
    'Resignation or exit letter received',
    'Work handed over',
    'Laptop and equipment returned',
    'Work accounts closed',
    'Leave balance settled',
    'Exit interview done',
    'Experience / relieving letter issued'
  ]
};

// Text columns HR can edit on the profile, with their maximum length
const TEXT_FIELDS = {
  workLocation: 120, gender: 30, bloodGroup: 5, personalEmail: 150,
  street: 200, city: 80, state: 80, pincode: 12, country: 80,
  emergencyName: 100, emergencyRelation: 50, emergencyPhone: 20
};
const DATE_FIELDS = ['joinDate', 'probationEndDate', 'dateOfBirth'];
const HISTORY_FIELDS = {
  education: ['degree', 'institution', 'year', 'grade'],
  experience: ['company', 'title', 'from', 'to', 'description']
};

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const text = (value) => String(value ?? '').trim();
const roleOf = (user) => text(user?.role).toLowerCase();
const isAdmin = (user) => roleOf(user) === 'admin';
const isHr = (user) => isAdmin(user) || /\bhr\b|human resource/.test(roleOf(user));
const displayName = (user) =>
  user?.fullName || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.email || 'Employee';

const todayKey = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(new Date());

const isValidDateKey = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

const parseDate = (value, label, { required = false } = {}) => {
  const date = text(value);
  if (!date && !required) return null;
  if (!isValidDateKey(date)) throw new RequestError(400, `Enter a valid ${label}.`);
  return date;
};

const LABELS = { joinDate: 'join date', probationEndDate: 'probation end date', dateOfBirth: 'date of birth' };

// ── Schema ──
let schemaPromise = null;
function ensureEmployeeSchema(prisma) {
  if (!schemaPromise) {
    schemaPromise = createSchema(prisma).catch(error => {
      schemaPromise = null; // Try again on the next request
      throw error;
    });
  }
  return schemaPromise;
}

async function createSchema(prisma) {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS public.employee_profiles (
      user_id TEXT PRIMARY KEY,
      lifecycle TEXT NOT NULL DEFAULT 'Active',
      department_id TEXT,
      manager_id TEXT,
      join_date TEXT,
      employment_type TEXT,
      work_location TEXT,
      probation_end_date TEXT,
      date_of_birth TEXT,
      gender TEXT,
      blood_group TEXT,
      personal_email TEXT,
      street TEXT,
      city TEXT,
      state TEXT,
      pincode TEXT,
      country TEXT,
      emergency_name TEXT,
      emergency_relation TEXT,
      emergency_phone TEXT,
      education JSONB NOT NULL DEFAULT '[]',
      experience JSONB NOT NULL DEFAULT '[]',
      exit_type TEXT,
      resignation_date TEXT,
      last_working_day TEXT,
      exit_reason TEXT,
      exited_at TIMESTAMP(3),
      exited_by TEXT,
      created_at TIMESTAMP(3) NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP(3) NOT NULL DEFAULT NOW()
    )`);
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS employee_profiles_manager_id_idx ON public.employee_profiles (manager_id)`
  );
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS public.employee_list_items (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      name TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMP(3) NOT NULL DEFAULT NOW()
    )`);
  await prisma.$executeRawUnsafe(
    `CREATE UNIQUE INDEX IF NOT EXISTS employee_list_items_kind_name_ci ON public.employee_list_items (kind, LOWER(name))`
  );
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS public.employee_checklist_items (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      process TEXT NOT NULL,
      title TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      is_done BOOLEAN NOT NULL DEFAULT false,
      done_at TIMESTAMP(3),
      done_by TEXT,
      created_at TIMESTAMP(3) NOT NULL DEFAULT NOW()
    )`);
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS employee_checklist_items_user_id_idx ON public.employee_checklist_items (user_id)`
  );

  // First run only: default checklists, and the designations already in use
  if (await prisma.employeeListItem.count()) return;
  const designations = await prisma.user.findMany({ select: { designation: true }, distinct: ['designation'] });
  const seen = new Set();
  const uniqueDesignations = designations.map(d => text(d.designation)).filter(name => {
    if (!name || seen.has(name.toLowerCase())) return false;
    seen.add(name.toLowerCase());
    return true;
  }).sort((a, b) => a.localeCompare(b));
  const rows = Object.entries({ ...DEFAULT_LISTS, designation: uniqueDesignations })
    .flatMap(([kind, names]) => names.map((name, position) => ({ id: crypto.randomUUID(), kind, name, position })));
  await prisma.employeeListItem.createMany({ data: rows, skipDuplicates: true });
}

// ── Helpers used by the leave and user routes ──

// userId -> join date, for everyone whose profile has one
async function getProfileJoinDates(prisma) {
  await ensureEmployeeSchema(prisma);
  const rows = await prisma.employeeProfile.findMany({
    where: { joinDate: { not: null } },
    select: { userId: true, joinDate: true }
  });
  return new Map(rows.map(r => [r.userId, r.joinDate]));
}

// The profile holds the join date; leave balances keep a copy for the Leave page
async function saveJoinDate(prisma, userId, joinDate) {
  await ensureEmployeeSchema(prisma);
  await prisma.$transaction([
    prisma.employeeProfile.upsert({ where: { userId }, create: { userId, joinDate }, update: { joinDate } }),
    prisma.leaveBalance.updateMany({ where: { userId }, data: { joinDate } })
  ]);
}

// Removes the personal details of a deleted user
async function deleteEmployeeRecords(prisma, userId) {
  await ensureEmployeeSchema(prisma);
  await prisma.$transaction([
    prisma.employeeChecklistItem.deleteMany({ where: { userId } }),
    prisma.employeeProfile.updateMany({ where: { managerId: userId }, data: { managerId: null } }),
    prisma.employeeProfile.deleteMany({ where: { userId } })
  ]);
}

/**
 * @param deps.createUser         (data) => creates a login; data.password is plain text
 * @param deps.assignDocuments    (userId, adminId) => adds the standard document checklist
 * @param deps.visibleDocuments   (docs, role) => documents that apply to the role
 * @param deps.ensureLeaveSchema  () => makes sure the leave tables exist
 * @param deps.recordLeaveEntry   (entry) => writes a line in the leave assignment history
 * @param deps.getLeaveRecord     (userId) => this year's leave summary, expiry warnings and full leave history
 * @param deps.assignLeaveRule    (user, actor, { ruleId, startDate }) => gives a new employee their leave accrual rule
 * @param deps.resyncLeave        () => recalculates leave balances
 */
function registerEmployeeRoutes(app, prisma, deps) {
  const { JWT_SECRET, createUser, assignDocuments, visibleDocuments, ensureLeaveSchema, recordLeaveEntry, resyncLeave, getLeaveRecord, assignLeaveRule } = deps;

  const requireUser = async (req) => {
    const header = req.headers.authorization || '';
    let payload = null;
    try {
      payload = header.startsWith('Bearer ') ? jwt.verify(header.slice(7).trim(), JWT_SECRET) : null;
    } catch (_) { /* handled below */ }
    const user = payload?.userId ? await prisma.user.findUnique({ where: { id: payload.userId } }) : null;
    if (!user || user.status !== 'Active') throw new RequestError(401, 'Please sign in again.');
    return user;
  };

  const route = (method, path, { hrOnly = false }, handler) => app[method](`/api/hr${path}`, async (req, res) => {
    try {
      req.actor = await requireUser(req);
      if (hrOnly && !isHr(req.actor)) throw new RequestError(403, 'Only HR and Admins can do this.');
      await ensureEmployeeSchema(prisma);
      res.json(await handler(req));
    } catch (error) {
      if (error instanceof RequestError) return res.status(error.status).json({ error: error.message });
      if (error.code === 'P2002') return res.status(409).json({ error: 'That value is already in use.' });
      console.error(`${method.toUpperCase()} /api/hr${path} error:`, error);
      res.status(500).json({ error: 'Something went wrong. Please try again.' });
    }
  });

  const HR = { hrOnly: true };
  const ANYONE = {};

  const findEmployee = async (id) => {
    const [user, profile] = await Promise.all([
      prisma.user.findUnique({ where: { id } }),
      prisma.employeeProfile.findUnique({ where: { userId: id } })
    ]);
    if (!user) throw new RequestError(404, 'Employee not found.');
    return { user, profile: profile || { userId: id, lifecycle: LIFECYCLES.ACTIVE, education: [], experience: [] } };
  };

  // For changes: HR may not change an Admin's record
  const findManaged = async (req) => {
    const employee = await findEmployee(req.params.id);
    if (isAdmin(employee.user) && !isAdmin(req.actor)) {
      throw new RequestError(403, "Only an Admin can change an Admin's record.");
    }
    return employee;
  };

  const updateProfile = (userId, data) =>
    prisma.employeeProfile.upsert({ where: { userId }, create: { userId, ...data }, update: data });

  // 'full' (HR), 'self', or 'team' (a manager looking at a direct report)
  const accessTo = (actor, { user, profile }) => {
    if (isHr(actor)) return 'full';
    if (actor.id === user.id) return 'self';
    if (profile.managerId && profile.managerId === actor.id) return 'team';
    throw new RequestError(403, 'You do not have access to this employee.');
  };

  const getOpenTasks = async (userId) => {
    const tasks = await prisma.task.findMany({
      where: { assignees: { contains: userId } },
      select: { id: true, assignees: true, status: true }
    });
    return tasks.filter(t =>
      t.assignees.split(',').map(a => a.trim()).includes(userId) &&
      !CLOSED_TASK_STATUSES.includes(text(t.status).toLowerCase()));
  };

  // People still working who report to this employee
  const getDirectReports = async (userId) => {
    const profiles = await prisma.employeeProfile.findMany({
      where: { managerId: userId, lifecycle: { not: LIFECYCLES.EXITED } },
      select: { userId: true }
    });
    return profiles.length
      ? prisma.user.findMany({ where: { id: { in: profiles.map(p => p.userId) } }, select: { id: true, fullName: true, firstName: true, lastName: true, email: true } })
      : [];
  };

  const toDirectoryRow = (user, profile, { departments, managers, leaveJoinDates }) => ({
    id: user.id,
    name: displayName(user),
    empId: user.empId || '',
    email: user.email || '',
    phone: user.phoneNo || '',
    photo: user.profileImage || '',
    role: user.role || '',
    designation: user.designation || '',
    accountStatus: user.status || 'Active',
    lifecycle: profile?.lifecycle || LIFECYCLES.ACTIVE,
    departmentId: profile?.departmentId || '',
    department: departments.get(profile?.departmentId) || '',
    managerId: profile?.managerId || '',
    manager: managers.get(profile?.managerId) || '',
    joinDate: profile?.joinDate || leaveJoinDates.get(user.id) || '',
    employmentType: profile?.employmentType || '',
    workLocation: profile?.workLocation || '',
    lastWorkingDay: profile?.lastWorkingDay || ''
  });

  const loadLookups = async (userIds) => {
    const [departments, users, balances] = await Promise.all([
      prisma.employeeListItem.findMany({ where: { kind: 'department' } }),
      prisma.user.findMany({ select: { id: true, fullName: true, firstName: true, lastName: true, email: true } }),
      // Employees without a profile yet show the join date the Leave page has
      prisma.leaveBalance.findMany({ where: { userId: { in: userIds } }, orderBy: { year: 'asc' }, select: { userId: true, joinDate: true } })
        .catch(() => [])
    ]);
    return {
      departments: new Map(departments.map(d => [d.id, d.name])),
      managers: new Map(users.map(u => [u.id, displayName(u)])),
      leaveJoinDates: new Map(balances.filter(b => b.joinDate).map(b => [b.userId, b.joinDate]))
    };
  };

  const buildDetail = async (actor, id) => {
    const employee = await findEmployee(id);
    const { user, profile } = employee;
    const access = accessTo(actor, employee);
    const detail = { access, ...toDirectoryRow(user, profile, await loadLookups([id])), probationEndDate: profile.probationEndDate || '' };
    if (access === 'team') return detail;

    for (const field of [...Object.keys(TEXT_FIELDS), 'dateOfBirth']) detail[field] = profile[field] || '';
    detail.education = profile.education || [];
    detail.experience = profile.experience || [];
    detail.checklist = await prisma.employeeChecklistItem.findMany({
      where: { userId: id, ...(access === 'self' && { process: 'onboarding' }) },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }]
    });
    if (access === 'full') {
      Object.assign(detail, {
        canManage: isAdmin(actor) || !isAdmin(user),
        exitType: profile.exitType || '',
        resignationDate: profile.resignationDate || '',
        exitReason: profile.exitReason || '',
        exitedAt: profile.exitedAt || null,
        exitedBy: profile.exitedBy || ''
      });
      if (profile.lifecycle === LIFECYCLES.EXITING) {
        const [tasks, reports] = await Promise.all([getOpenTasks(id), getDirectReports(id)]);
        detail.openTaskCount = tasks.length;
        detail.directReports = reports.map(displayName);
      }
    }
    return detail;
  };

  // Turns a request body into profile columns. Only fields present in the body are changed.
  const parseProfile = async (body, userId) => {
    const data = {};
    for (const [field, max] of Object.entries(TEXT_FIELDS)) {
      if (body[field] === undefined) continue;
      const value = text(body[field]);
      if (value.length > max) throw new RequestError(400, `One of the values is too long (${max} characters at most).`);
      data[field] = value || null;
    }
    for (const field of DATE_FIELDS) {
      if (body[field] !== undefined) data[field] = parseDate(body[field], LABELS[field]);
    }
    if (data.dateOfBirth && data.dateOfBirth >= todayKey()) throw new RequestError(400, 'The date of birth must be in the past.');
    if (data.personalEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.personalEmail)) {
      throw new RequestError(400, 'Enter a valid personal email.');
    }
    if (data.emergencyPhone && !/^\+?[\d\s-]{10,}$/.test(data.emergencyPhone)) {
      throw new RequestError(400, 'The emergency phone number needs at least 10 digits.');
    }
    if (body.employmentType !== undefined) {
      const type = text(body.employmentType);
      if (type && !EMPLOYMENT_TYPES.includes(type)) throw new RequestError(400, 'Choose a valid employment type.');
      data.employmentType = type || null;
    }
    if (body.departmentId !== undefined) {
      const departmentId = text(body.departmentId);
      if (departmentId && !await prisma.employeeListItem.findFirst({ where: { id: departmentId, kind: 'department' } })) {
        throw new RequestError(400, 'The selected department no longer exists.');
      }
      data.departmentId = departmentId || null;
    }
    if (body.managerId !== undefined) data.managerId = await parseManager(text(body.managerId), userId);
    for (const [field, columns] of Object.entries(HISTORY_FIELDS)) {
      if (body[field] === undefined) continue;
      if (!Array.isArray(body[field]) || body[field].length > MAX_HISTORY_ROWS) {
        throw new RequestError(400, `Enter up to ${MAX_HISTORY_ROWS} ${field} entries.`);
      }
      data[field] = body[field]
        .map(row => Object.fromEntries(columns.map(c => [c, text(row?.[c]).slice(0, c === 'description' ? 1000 : 150)])))
        .filter(row => columns.some(c => row[c]));
    }
    return data;
  };

  const parseManager = async (managerId, userId) => {
    if (!managerId) return null;
    const manager = await prisma.user.findUnique({ where: { id: managerId } });
    if (!manager || manager.status !== 'Active') throw new RequestError(400, 'Choose an active employee as the manager.');
    // Walk up from the new manager: meeting this employee would make a loop
    const links = new Map((await prisma.employeeProfile.findMany({ select: { userId: true, managerId: true } }))
      .map(p => [p.userId, p.managerId]));
    const visited = new Set();
    for (let current = managerId; current && !visited.has(current); current = links.get(current)) {
      if (current === userId) throw new RequestError(400, 'An employee cannot report to themselves or to someone in their own team.');
      visited.add(current);
    }
    return managerId;
  };

  const parsePhone = (value) => {
    const phone = text(value);
    if (phone && !/^\+?[\d\s-]{10,20}$/.test(phone)) throw new RequestError(400, 'The phone number needs at least 10 digits.');
    return phone || null;
  };

  // Copies the checklist template to the employee, unless they already have one
  const addChecklist = async (userId, process) => {
    if (await prisma.employeeChecklistItem.count({ where: { userId, process } })) return;
    const template = await prisma.employeeListItem.findMany({ where: { kind: process }, orderBy: { position: 'asc' } });
    await prisma.employeeChecklistItem.createMany({
      data: template.map((item, position) => ({ id: crypto.randomUUID(), userId, process, title: item.name, position }))
    });
  };

  const requireChecklistDone = async (userId, process) => {
    const pending = await prisma.employeeChecklistItem.count({ where: { userId, process, isDone: false } });
    if (pending) {
      throw new RequestError(400, `${pending} checklist item${pending === 1 ? ' is' : 's are'} still open. Tick or remove ${pending === 1 ? 'it' : 'them'} first.`);
    }
  };

  // ── Directory and profile ──
  route('get', '/employees', ANYONE, async ({ actor }) => {
    const hr = isHr(actor);
    const profiles = await prisma.employeeProfile.findMany(hr ? {} : { where: { managerId: actor.id } });
    const users = await prisma.user.findMany({
      where: hr ? {} : { id: { in: profiles.map(p => p.userId) } },
      orderBy: { fullName: 'asc' }
    });
    const profileById = new Map(profiles.map(p => [p.userId, p]));
    const lookups = await loadLookups(users.map(u => u.id));
    return {
      scope: hr ? 'all' : 'team',
      selfId: actor.id,
      isAdmin: isAdmin(actor),
      employees: users.map(u => toDirectoryRow(u, profileById.get(u.id), lookups))
    };
  });

  route('get', '/employees/:id', ANYONE, ({ actor, params }) => buildDetail(actor, params.id));

  route('post', '/employees', HR, async ({ actor, body = {} }) => {
    const firstName = text(body.firstName);
    const lastName = text(body.lastName);
    const email = text(body.email).toLowerCase();
    const password = text(body.password);
    const role = text(body.role) || 'Employee';
    if (!firstName || !lastName) throw new RequestError(400, 'Enter the first and last name.');
    if (firstName.length > 50 || lastName.length > 50) throw new RequestError(400, 'Names can be up to 50 characters.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new RequestError(400, 'Enter a valid work email.');
    if (password.length < 6) throw new RequestError(400, 'The temporary password needs at least 6 characters.');
    if (role !== 'Employee' && !isAdmin(actor)) throw new RequestError(403, 'Only an Admin can choose a role.');
    const empId = text(body.empId) || null;
    if (empId && !/^[A-Z0-9-]{3,10}$/i.test(empId)) throw new RequestError(400, 'The employee ID needs 3 to 10 letters, numbers or dashes.');
    const phoneNo = parsePhone(body.phone);
    // Validate everything before creating the login, so a mistake does not leave half an employee
    const profile = await parseProfile(body, null);
    if (!profile.joinDate) throw new RequestError(400, 'Enter the join date.');
    // Empty means the default rule
    const leaveRuleId = text(body.leaveRuleId);
    if (leaveRuleId) {
      if (!isAdmin(actor)) throw new RequestError(403, 'Only an Admin can choose the leave accrual rule.');
      await ensureLeaveSchema();
      if (!await prisma.leaveAccrualRule.findUnique({ where: { id: leaveRuleId } })) {
        throw new RequestError(400, 'The selected accrual rule no longer exists.');
      }
    }
    const duplicate = await prisma.user.findFirst({
      where: { OR: [{ email: { equals: email, mode: 'insensitive' } }, ...(empId ? [{ empId }] : [])] }
    });
    if (duplicate) throw new RequestError(409, 'Another user already has this email or employee ID.');

    const user = await createUser({
      firstName, lastName, fullName: `${firstName} ${lastName}`, email, password, empId, phoneNo, role,
      designation: text(body.designation).slice(0, 100) || null, status: 'Active'
    });
    await updateProfile(user.id, { ...profile, lifecycle: LIFECYCLES.ONBOARDING });
    await addChecklist(user.id, 'onboarding');
    await assignDocuments(user.id, actor.id);
    await assignLeaveRule(user, actor, { ruleId: leaveRuleId, startDate: profile.joinDate });
    return buildDetail(actor, user.id);
  });

  route('put', '/employees/:id', HR, async (req) => {
    const { user } = await findManaged(req);
    const body = req.body || {};
    const { joinDate, ...profile } = await parseProfile(body, user.id);
    const account = {};
    if (body.phone !== undefined) account.phoneNo = parsePhone(body.phone);
    if (body.designation !== undefined) account.designation = text(body.designation).slice(0, 100) || null;

    await updateProfile(user.id, profile);
    if (Object.keys(account).length) await prisma.user.update({ where: { id: user.id }, data: account });
    if (joinDate) await saveJoinDate(prisma, user.id, joinDate);
    return buildDetail(req.actor, user.id);
  });

  // ── Read-only tabs ──
  const requireFullAccess = async ({ actor, params }) => {
    const employee = await findEmployee(params.id);
    if (accessTo(actor, employee) === 'team') throw new RequestError(403, 'You do not have access to this information.');
    return employee;
  };

  route('get', '/employees/:id/leave', ANYONE, async (req) => {
    const { user } = await requireFullAccess(req);
    const [record, requests] = await Promise.all([
      getLeaveRecord(user.id),
      prisma.leaveRequest.findMany({ where: { userId: user.id }, orderBy: { startDate: 'desc' }, take: 500 })
    ]);
    return { ...record, requests };
  });

  route('get', '/employees/:id/attendance', ANYONE, async (req) => {
    const { user } = await requireFullAccess(req);
    const month = text(req.query.month) || todayKey().slice(0, 7);
    if (!isValidDateKey(`${month}-01`)) throw new RequestError(400, 'Choose a valid month.');
    const start = new Date(`${month}-01T00:00:00Z`);
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
    // Attendance has no link to the user, so match the employee ID, or the name on rows without one
    const byName = { name: { equals: displayName(user), mode: 'insensitive' }, OR: [{ empId: null }, { empId: '' }] };
    const records = await prisma.attendance.findMany({
      where: { date: { gte: start, lt: end }, OR: [byName, ...(user.empId ? [{ empId: user.empId }] : [])] },
      orderBy: { date: 'desc' },
      select: { id: true, date: true, checkIn: true, checkOut: true, totalWorkingHrs: true, status: true }
    });
    return { month, records };
  });

  route('get', '/employees/:id/documents', ANYONE, async (req) => {
    const { user } = await requireFullAccess(req);
    const documents = await prisma.employeeDocument.findMany({
      where: { employeeId: user.id },
      orderBy: { createdAt: 'asc' },
      select: { id: true, documentName: true, isRequired: true, isCustom: true, status: true, uploadedAt: true, reviewedByName: true }
    });
    return visibleDocuments(documents, user.role);
  });

  // ── Departments, designations and checklist templates ──
  route('get', '/lists', ANYONE, async () => {
    const items = await prisma.employeeListItem.findMany({ orderBy: [{ position: 'asc' }, { name: 'asc' }] });
    const lists = Object.fromEntries(LIST_KINDS.map(kind => [kind, []]));
    items.forEach(item => lists[item.kind]?.push({ id: item.id, name: item.name }));
    for (const kind of ['department', 'designation']) lists[kind].sort((a, b) => a.name.localeCompare(b.name));
    return { ...lists, employmentTypes: EMPLOYMENT_TYPES, exitTypes: EXIT_TYPES };
  });

  const parseListName = (value) => {
    const name = text(value).replace(/\s+/g, ' ');
    if (!name || name.length > 100) throw new RequestError(400, 'Enter a name of up to 100 characters.');
    return name;
  };

  const requireUniqueName = async (kind, name, exceptId) => {
    const duplicate = await prisma.employeeListItem.findFirst({
      where: { kind, name: { equals: name, mode: 'insensitive' }, ...(exceptId && { id: { not: exceptId } }) }
    });
    if (duplicate) throw new RequestError(409, `"${duplicate.name}" already exists.`);
  };

  const findListItem = async (id) => {
    const item = await prisma.employeeListItem.findUnique({ where: { id } });
    if (!item) throw new RequestError(404, 'This entry no longer exists.');
    return item;
  };

  route('post', '/lists', HR, async ({ body = {} }) => {
    const kind = text(body.kind);
    if (!LIST_KINDS.includes(kind)) throw new RequestError(400, 'Unknown list.');
    const name = parseListName(body.name);
    await requireUniqueName(kind, name);
    const last = await prisma.employeeListItem.aggregate({ where: { kind }, _max: { position: true } });
    return prisma.employeeListItem.create({ data: { id: crypto.randomUUID(), kind, name, position: (last._max.position ?? -1) + 1 } });
  });

  route('put', '/lists/:itemId', HR, async ({ params, body = {} }) => {
    const item = await findListItem(params.itemId);
    const name = parseListName(body.name);
    await requireUniqueName(item.kind, name, item.id);
    const [updated] = await prisma.$transaction([
      prisma.employeeListItem.update({ where: { id: item.id }, data: { name } }),
      // Designations are stored on the user as text, so a rename carries over to them
      ...(item.kind === 'designation'
        ? [prisma.user.updateMany({ where: { designation: { equals: item.name, mode: 'insensitive' } }, data: { designation: name } })]
        : [])
    ]);
    return updated;
  });

  route('delete', '/lists/:itemId', HR, async ({ params }) => {
    const item = await findListItem(params.itemId);
    const inUse = item.kind === 'department'
      ? await prisma.employeeProfile.count({ where: { departmentId: item.id } })
      : item.kind === 'designation'
        ? await prisma.user.count({ where: { designation: { equals: item.name, mode: 'insensitive' } } })
        : 0;
    if (inUse) throw new RequestError(409, `"${item.name}" is used by ${inUse} employee${inUse === 1 ? '' : 's'}. Change them first.`);
    await prisma.employeeListItem.delete({ where: { id: item.id } });
    return { success: true };
  });

  // ── Checklists ──
  const requireOpenProcess = (profile, process) => {
    const expected = process === 'onboarding' ? LIFECYCLES.ONBOARDING : LIFECYCLES.EXITING;
    if (profile.lifecycle !== expected) throw new RequestError(400, 'This checklist is closed.');
  };

  route('post', '/employees/:id/checklist', HR, async (req) => {
    const { user, profile } = await findManaged(req);
    const process = text(req.body?.process);
    if (!['onboarding', 'exit'].includes(process)) throw new RequestError(400, 'Unknown checklist.');
    requireOpenProcess(profile, process);
    const title = parseListName(req.body?.title);
    const last = await prisma.employeeChecklistItem.aggregate({ where: { userId: user.id, process }, _max: { position: true } });
    await prisma.employeeChecklistItem.create({
      data: { id: crypto.randomUUID(), userId: user.id, process, title, position: (last._max.position ?? -1) + 1 }
    });
    return buildDetail(req.actor, user.id);
  });

  const findChecklistItem = async (req) => {
    const { profile } = await findManaged(req);
    const item = await prisma.employeeChecklistItem.findFirst({ where: { id: req.params.itemId, userId: req.params.id } });
    if (!item) throw new RequestError(404, 'This checklist item no longer exists.');
    requireOpenProcess(profile, item.process);
    return item;
  };

  route('put', '/employees/:id/checklist/:itemId', HR, async (req) => {
    const item = await findChecklistItem(req);
    const isDone = req.body?.isDone === true;
    await prisma.employeeChecklistItem.update({
      where: { id: item.id },
      data: { isDone, doneAt: isDone ? new Date() : null, doneBy: isDone ? displayName(req.actor) : null }
    });
    return buildDetail(req.actor, req.params.id);
  });

  route('delete', '/employees/:id/checklist/:itemId', HR, async (req) => {
    const item = await findChecklistItem(req);
    await prisma.employeeChecklistItem.delete({ where: { id: item.id } });
    return buildDetail(req.actor, req.params.id);
  });

  // ── Onboarding ──
  // New employees start here automatically; this is for people added through the Users page
  route('post', '/employees/:id/onboarding', HR, async (req) => {
    const { user, profile } = await findManaged(req);
    if (profile.lifecycle !== LIFECYCLES.ACTIVE) throw new RequestError(400, 'Onboarding can only be started for an active employee.');
    await prisma.employeeChecklistItem.deleteMany({ where: { userId: user.id, process: 'onboarding' } });
    await addChecklist(user.id, 'onboarding');
    await updateProfile(user.id, { lifecycle: LIFECYCLES.ONBOARDING });
    return buildDetail(req.actor, user.id);
  });

  route('post', '/employees/:id/onboarding/complete', HR, async (req) => {
    const { user, profile } = await findManaged(req);
    if (profile.lifecycle !== LIFECYCLES.ONBOARDING) throw new RequestError(400, 'This employee is not being onboarded.');
    await requireChecklistDone(user.id, 'onboarding');
    await updateProfile(user.id, { lifecycle: LIFECYCLES.ACTIVE });
    return buildDetail(req.actor, user.id);
  });

  // ── Exit ──
  const requireExiting = (profile) => {
    if (profile.lifecycle !== LIFECYCLES.EXITING) throw new RequestError(400, 'No exit is in progress for this employee.');
  };

  // Starts an exit, or updates the details of one in progress
  route('post', '/employees/:id/exit', HR, async (req) => {
    const { user, profile } = await findManaged(req);
    if (user.id === req.actor.id) throw new RequestError(400, 'Someone else has to process your own exit.');
    if (profile.lifecycle === LIFECYCLES.EXITED) throw new RequestError(400, 'This employee has already left.');
    const exitType = text(req.body?.exitType);
    if (!EXIT_TYPES.includes(exitType)) throw new RequestError(400, 'Choose the type of exit.');
    const resignationDate = parseDate(req.body?.resignationDate, 'notice date', { required: true });
    const lastWorkingDay = parseDate(req.body?.lastWorkingDay, 'last working day', { required: true });
    if (lastWorkingDay < resignationDate) throw new RequestError(400, 'The last working day cannot be before the notice date.');
    if (profile.joinDate && lastWorkingDay < profile.joinDate) throw new RequestError(400, 'The last working day cannot be before the join date.');
    await addChecklist(user.id, 'exit');
    await updateProfile(user.id, {
      lifecycle: LIFECYCLES.EXITING, exitType, resignationDate, lastWorkingDay,
      exitReason: text(req.body?.exitReason).slice(0, 1000) || null
    });
    return buildDetail(req.actor, user.id);
  });

  const CLEARED_EXIT = { exitType: null, resignationDate: null, lastWorkingDay: null, exitReason: null, exitedAt: null, exitedBy: null };

  route('delete', '/employees/:id/exit', HR, async (req) => {
    const { user, profile } = await findManaged(req);
    requireExiting(profile);
    await prisma.$transaction([
      prisma.employeeChecklistItem.deleteMany({ where: { userId: user.id, process: 'exit' } }),
      prisma.employeeProfile.update({ where: { userId: user.id }, data: { lifecycle: LIFECYCLES.ACTIVE, ...CLEARED_EXIT } })
    ]);
    return buildDetail(req.actor, user.id);
  });

  // Moves open tasks and direct reports to someone else
  route('post', '/employees/:id/exit/handover', HR, async (req) => {
    const { user, profile } = await findManaged(req);
    requireExiting(profile);
    const { user: receiver, profile: receiverProfile } = await findEmployee(text(req.body?.toUserId));
    if (receiver.id === user.id || receiver.status !== 'Active' ||
        [LIFECYCLES.EXITING, LIFECYCLES.EXITED].includes(receiverProfile.lifecycle)) {
      throw new RequestError(400, 'Choose an active employee who is not leaving.');
    }
    const tasks = await getOpenTasks(user.id);
    await prisma.$transaction([
      ...tasks.map(t => prisma.task.update({
        where: { id: t.id },
        data: { assignees: [...new Set(t.assignees.split(',').map(a => a.trim()).filter(Boolean).map(a => (a === user.id ? receiver.id : a)))].join(',') }
      })),
      // If the receiver is in the leaver's team, they take the leaver's place under the leaver's manager
      prisma.employeeProfile.updateMany({ where: { userId: receiver.id, managerId: user.id }, data: { managerId: profile.managerId || null } }),
      prisma.employeeProfile.updateMany({ where: { managerId: user.id, userId: { not: receiver.id } }, data: { managerId: receiver.id } })
    ]);
    return buildDetail(req.actor, user.id);
  });

  route('post', '/employees/:id/exit/complete', HR, async (req) => {
    const { user, profile } = await findManaged(req);
    requireExiting(profile);
    if (user.id === req.actor.id) throw new RequestError(400, 'Someone else has to process your own exit.');
    if (profile.lastWorkingDay > todayKey()) throw new RequestError(400, 'The exit can be completed on or after the last working day.');
    await requireChecklistDone(user.id, 'exit');
    const [tasks, reports] = await Promise.all([getOpenTasks(user.id), getDirectReports(user.id)]);
    if (tasks.length || reports.length) throw new RequestError(400, 'Hand over the open tasks and team members first.');
    await ensureLeaveSchema();

    const assignment = await prisma.leaveRuleAssignment.findUnique({ where: { userId: user.id } });
    const stopAccrual = assignment && (!assignment.accrualEndDate || assignment.accrualEndDate > profile.lastWorkingDay);
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { status: 'Inactive' } }),
      prisma.employeeProfile.update({
        where: { userId: user.id },
        data: { lifecycle: LIFECYCLES.EXITED, exitedAt: new Date(), exitedBy: displayName(req.actor) }
      }),
      ...(stopAccrual
        ? [prisma.leaveRuleAssignment.update({ where: { userId: user.id }, data: { accrualEndDate: profile.lastWorkingDay } })]
        : [])
    ]);
    if (stopAccrual) {
      // The employee has left either way; a failure here only delays the balance update
      try {
        await recordLeaveEntry({
          user, admin: req.actor, entryType: 'Rule Change', year: Number(todayKey().slice(0, 4)), ruleId: assignment.ruleId,
          effectiveDate: profile.lastWorkingDay, remarks: `Accrual ended on the last working day, ${profile.lastWorkingDay}`
        });
        await resyncLeave();
      } catch (error) {
        console.error('[Employees] Leave update after exit failed:', error.message);
      }
    }
    return buildDetail(req.actor, user.id);
  });

  // Undoes a completed exit, for a mistake or a rejoining employee
  route('post', '/employees/:id/reinstate', HR, async (req) => {
    if (!isAdmin(req.actor)) throw new RequestError(403, 'Only an Admin can reinstate an employee.');
    const { user, profile } = await findManaged(req);
    if (profile.lifecycle !== LIFECYCLES.EXITED) throw new RequestError(400, 'This employee has not left.');
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { status: 'Active' } }),
      prisma.employeeChecklistItem.deleteMany({ where: { userId: user.id, process: 'exit' } }),
      prisma.employeeProfile.update({ where: { userId: user.id }, data: { lifecycle: LIFECYCLES.ACTIVE, ...CLEARED_EXIT } })
    ]);
    return buildDetail(req.actor, user.id);
  });
}

module.exports = {
  ensureEmployeeSchema,
  getProfileJoinDates,
  saveJoinDate,
  deleteEmployeeRecords,
  registerEmployeeRoutes
};
