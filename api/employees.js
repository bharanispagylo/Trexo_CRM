const crypto = require('crypto');
const path = require('path');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const { PROSPECTIVE_ROLE, isProspective } = require('./auth');
const { validateUploadedFile, toVisibleDocuments, computeEmployeeDocumentStatus, ensureEmployeeDocumentSchema } = require('./employeeDocuments');
const { ONBOARDING_STEPS, ensureOnboardingStepSchema, sortChecklist } = require('./onboardingSteps');
const STEP_TITLES = Object.fromEntries(ONBOARDING_STEPS.map(step => [step.key, step.title]));
const { ensurePolicySchema } = require('./policies');
const { parseHistory, historyProgress, HistoryError } = require('./employeeHistory');
const { mayEditOwnDetails, SELF_EDIT_OFF_MESSAGE } = require('./selfEdit');

// Employee records: profile details, onboarding and exit.
//
// Logins stay in `users`. Everything personal lives in `employee_profiles`, because GET /api/users
// returns whole user rows to any caller. Every route here requires a signed-in user:
//   - Admins see and manage everyone
//   - managers see the job details of the people who report to them
//   - everyone else sees only their own record

const LIST_KINDS = ['department', 'designation', 'onboarding', 'exit'];
const EMPLOYMENT_TYPES = ['Full-time', 'Part-time', 'Contract', 'Intern', 'Consultant'];
const WORK_MODES = ['Office', 'Remote', 'Hybrid'];
const OFFICE_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']; // Sunday is always off
const EXIT_TYPES = ['Resignation', 'Termination', 'End of contract', 'Retirement', 'Other'];
// Prospective: offered a job, submitting documents and signing the offer letter. Converted to Onboarding when they join.
const LIFECYCLES = { PROSPECTIVE: 'Prospective', ONBOARDING: 'Onboarding', ACTIVE: 'Active', EXITING: 'Exiting', EXITED: 'Exited' };
const CLOSED_TASK_STATUSES = ['delivered', 'completed', 'done', 'closed', 'archive', 'archived'];

const DEFAULT_LISTS = {
  department: ['Web', 'Product', 'Sales', 'Marketing', 'HR'],
  onboarding: [], // Extra items only: the standard steps are in onboardingSteps.js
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

// Text columns an Admin can edit on the profile, with their maximum length
const TEXT_FIELDS = {
  workLocation: 120, gender: 30, bloodGroup: 5, personalEmail: 150,
  street: 200, city: 80, state: 80, pincode: 12, country: 80,
  emergencyName: 100, emergencyRelation: 50, emergencyPhone: 20
};
// What a new employee fills in on the Personal tab during onboarding. All of it is needed except the blood group.
const PERSONAL_FIELDS = {
  dateOfBirth: 'date of birth', gender: 'gender', phone: 'phone number', personalEmail: 'personal email',
  street: 'street address', city: 'city', state: 'state', pincode: 'pincode', country: 'country',
  emergencyName: 'emergency contact name', emergencyRelation: 'emergency contact relationship', emergencyPhone: 'emergency contact phone'
};
const DATE_FIELDS = ['joinDate', 'probationEndDate', 'dateOfBirth'];

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const text = (value) => String(value ?? '').trim();
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Uploads: offer letters are a PDF or a scan, laptop photos are images. Vercel refuses requests and responses over 4.5 MB.
const OFFER_FILE_TYPES = { types: new Set(['.pdf', '.jpg', '.jpeg', '.png']), message: 'Upload a PDF, JPG or PNG file.' };
const PHOTO_FILE_TYPES = { types: new Set(['.jpg', '.jpeg', '.png', '.webp']), message: 'Upload a JPG, PNG or WebP photo.' };
const MAX_OFFER_MB = 4;
const MAX_LAPTOP_PHOTOS = 10;
const OFFER_LINK_PURPOSE = 'offer-letter'; // Keeps these links from being used as a login, and the other way round
const PHOTO_LINK_PURPOSE = 'onboarding-photo';
const offerUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_OFFER_MB * 1024 * 1024, files: 1 },
  defParamCharset: 'utf8'
}).single('file');

async function readUploadedFile(req, { types, message }) {
  await new Promise((resolve, reject) => offerUpload(req, req.res, error => (error ? reject(error) : resolve()))).catch(error => {
    throw new RequestError(400, error.code === 'LIMIT_FILE_SIZE' ? `The file can be up to ${MAX_OFFER_MB} MB.` : 'The file could not be uploaded.');
  });
  const { file } = req;
  if (!file) throw new RequestError(400, 'Choose a file to upload.');
  if (!types.has(path.extname(file.originalname).toLowerCase())) throw new RequestError(400, message);
  const check = validateUploadedFile(file);
  if (!check.valid) throw new RequestError(400, check.error);
  return { name: file.originalname.slice(-200), mime: check.mimeType, size: file.size, data: file.buffer };
}
const roleOf = (user) => text(user?.role).toLowerCase();
const isAdmin = (user) => roleOf(user) === 'admin';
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
  await prisma.$executeRawUnsafe('ALTER TABLE public.employee_profiles ADD COLUMN IF NOT EXISTS work_mode TEXT');
  await prisma.$executeRawUnsafe(`ALTER TABLE public.employee_profiles ADD COLUMN IF NOT EXISTS office_days JSONB NOT NULL DEFAULT '[]'`);
  await prisma.$executeRawUnsafe(`ALTER TABLE public.employee_profiles ADD COLUMN IF NOT EXISTS training JSONB NOT NULL DEFAULT '[]'`);
  await prisma.$executeRawUnsafe('ALTER TABLE public.employee_profiles ADD COLUMN IF NOT EXISTS self_edit BOOLEAN NOT NULL DEFAULT TRUE');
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

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS public.offer_letters (
      user_id TEXT PRIMARY KEY,
      offer_name TEXT NOT NULL,
      offer_mime TEXT NOT NULL,
      offer_size INTEGER NOT NULL,
      offer_data BYTEA NOT NULL,
      offer_uploaded_at TIMESTAMP(3) NOT NULL DEFAULT NOW(),
      offer_uploaded_by TEXT,
      signed_name TEXT,
      signed_mime TEXT,
      signed_size INTEGER,
      signed_data BYTEA,
      signed_uploaded_at TIMESTAMP(3)
    )`);
  // Only this server may read the letters, not Supabase's public API
  await prisma.$executeRawUnsafe('ALTER TABLE public.offer_letters ENABLE ROW LEVEL SECURITY');

  // Standard onboarding steps, and the laptop photos
  await ensureOnboardingStepSchema(prisma);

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
 * @param deps.issueTemporaryPassword (user, personalEmail, { prospective }) => emails a new temporary password; true when sent
 * @param deps.documentStatus     (user) => overall status of their documents, e.g. 'Completed' when all are verified
 * @param deps.sendEmail          (to, subject, { heading, intro, rows, buttonText, buttonUrl, note }) => true when sent
 * @param deps.appUrl             () => the web app's address in this environment, for links in emails (or the address)
 * @param deps.assignDocuments    (userId, adminId) => adds the standard document checklist
 * @param deps.visibleDocuments   (docs, role) => documents that apply to the role
 * @param deps.ensureLeaveSchema  () => makes sure the leave tables exist
 * @param deps.recordLeaveEntry   (entry) => writes a line in the leave assignment history
 * @param deps.getLeaveRecord     (userId) => this year's leave summary, expiry warnings and full leave history
 * @param deps.assignLeaveRule    (user, actor, { ruleId, startDate }) => gives a new employee their leave accrual rule
 * @param deps.resyncLeave        () => recalculates leave balances
 */
function registerEmployeeRoutes(app, prisma, deps) {
  const { JWT_SECRET, createUser, issueTemporaryPassword, documentStatus, sendEmail, appUrl, assignDocuments, visibleDocuments, ensureLeaveSchema, recordLeaveEntry, resyncLeave, getLeaveRecord, assignLeaveRule } = deps;
  const linkToApp = () => (typeof appUrl === 'function' ? appUrl() : appUrl); // A fixed address works too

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

  const route = (method, path, { adminOnly = false }, handler) => app[method](`/api/hr${path}`, async (req, res) => {
    try {
      req.actor = await requireUser(req);
      if (adminOnly && !isAdmin(req.actor)) throw new RequestError(403, 'Only an Admin can do this.');
      await ensureEmployeeSchema(prisma);
      res.json(await handler(req));
    } catch (error) {
      if (error instanceof RequestError) return res.status(error.status).json({ error: error.message });
      if (error.code === 'P2002') return res.status(409).json({ error: 'That value is already in use.' });
      console.error(`${method.toUpperCase()} /api/hr${path} error:`, error);
      res.status(500).json({ error: 'Something went wrong. Please try again.' });
    }
  });

  const ADMIN = { adminOnly: true };
  const ANYONE = {};

  const findEmployee = async (id) => {
    const [user, profile] = await Promise.all([
      prisma.user.findUnique({ where: { id } }),
      prisma.employeeProfile.findUnique({ where: { userId: id } })
    ]);
    if (!user) throw new RequestError(404, 'Employee not found.');
    return { user, profile: profile || { userId: id, lifecycle: LIFECYCLES.ACTIVE, education: [], experience: [] } };
  };

  const updateProfile = (userId, data) =>
    prisma.employeeProfile.upsert({ where: { userId }, create: { userId, ...data }, update: data });

  // 'full' (Admins), 'self', or 'team' (a manager looking at a direct report)
  const accessTo = (actor, { user, profile }) => {
    if (isAdmin(actor)) return 'full';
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
    workMode: profile?.workMode || '',
    officeDays: profile?.officeDays || [],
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
    detail.training = profile.training || [];
    detail.selfEdit = profile.selfEdit !== false; // The Admin's switch
    detail.editsOwn = access === 'self' && mayEditOwnDetails(profile); // Whether this employee may change them now
    detail.checklist = await resolveChecklist(user, profile, await prisma.employeeChecklistItem.findMany({
      where: { userId: id, ...(access === 'self' && { process: 'onboarding' }) },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }]
    }));
    if (access === 'full') {
      const [firstName, ...otherNames] = displayName(user).split(' ');
      Object.assign(detail, {
        firstName: user.firstName || firstName,
        lastName: user.lastName || otherNames.join(' '),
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
    if (body.workMode !== undefined) {
      const mode = text(body.workMode);
      if (mode && !WORK_MODES.includes(mode)) throw new RequestError(400, 'Choose a valid work mode.');
      const chosen = Array.isArray(body.officeDays) ? body.officeDays : [];
      data.workMode = mode || null;
      data.officeDays = mode === 'Hybrid' ? OFFICE_DAYS.filter(day => chosen.includes(day)) : [];
      if (mode === 'Hybrid' && !data.officeDays.length) throw new RequestError(400, 'Choose the days they come to the office.');
    }
    if (body.departmentId !== undefined) {
      const departmentId = text(body.departmentId);
      if (departmentId && !await prisma.employeeListItem.findFirst({ where: { id: departmentId, kind: 'department' } })) {
        throw new RequestError(400, 'The selected department no longer exists.');
      }
      data.departmentId = departmentId || null;
    }
    if (body.managerId !== undefined) data.managerId = await parseManager(text(body.managerId), userId);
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
    if (phone && !(/^\+?[\d\s-]{10,20}$/.test(phone) && phone.replace(/\D/g, '').length >= 10)) throw new RequestError(400, 'The phone number needs at least 10 digits.');
    return phone || null;
  };

  // How far along their documents are: the overall status, and how many required ones are verified
  const documentProgress = async (user) => {
    await ensureEmployeeDocumentSchema(prisma); // Also reloads the standard document list
    const docs = toVisibleDocuments(await prisma.employeeDocument.findMany({ where: { employeeId: user.id } }), user.role);
    const required = docs.filter(d => d.isRequired);
    return { status: computeEmployeeDocumentStatus(docs), required: required.length, verified: required.filter(d => d.status === 'Verified').length };
  };

  // Copies the checklist template to the employee, unless they already have one
  const addChecklist = async (userId, process) => {
    if (await prisma.employeeChecklistItem.count({ where: { userId, process } })) return;
    const template = await prisma.employeeListItem.findMany({ where: { kind: process }, orderBy: { position: 'asc' } });
    const steps = process === 'onboarding' ? ONBOARDING_STEPS : [];
    await prisma.employeeChecklistItem.createMany({
      data: [
        ...steps.map(({ key, title }, position) => ({ id: crypto.randomUUID(), userId, process, title, position, stepKey: key })),
        ...template.map((item, index) => ({ id: crypto.randomUUID(), userId, process, title: item.name, position: steps.length + index }))
      ]
    });
  };

  // The policies every employee signs: all of them
  const signablePolicies = async () => {
    await ensurePolicySchema(prisma);
    return prisma.companyPolicy.findMany({ select: { id: true, title: true, updatedAt: true }, orderBy: { title: 'asc' } });
  };
  // Each policy's latest signature by this employee, and whether it is for the policy as it is now
  const signaturesOf = async (userId, policies) => {
    const rows = await prisma.policySignature.findMany({
      where: { userId }, select: { policyId: true, policyUpdatedAt: true, signedName: true, signedAt: true }, orderBy: { signedAt: 'desc' }
    });
    const latest = new Map();
    for (const row of rows) if (!latest.has(row.policyId)) latest.set(row.policyId, row);
    return policies.map(policy => {
      const signature = latest.get(policy.id);
      return {
        id: policy.id, title: policy.title, updatedAt: policy.updatedAt,
        signature: signature ? { name: signature.signedName, signedAt: signature.signedAt, current: signature.policyUpdatedAt.getTime() >= policy.updatedAt.getTime() } : null
      };
    });
  };
  // How a typed signature is compared with the name on record
  const signatureKey = (name) => text(name).replace(/\s+/g, ' ').toLowerCase();

  // Works out the automatic onboarding steps from the employee's records. `auto` steps cannot be ticked by hand.
  const resolveChecklist = async (user, profile, items) => {
    if (!items.some(i => i.stepKey)) return items;
    // Once onboarding is over, the list stays as it was when it was finished
    if (profile.lifecycle !== LIFECYCLES.ONBOARDING) return sortChecklist(items.map(({ details, ...item }) => (item.stepKey === 'laptop' ? { ...item, laptop: details || null } : item)));
    const [letter, docs, rule, policy] = await Promise.all([
      prisma.offerLetter.findUnique({ where: { userId: user.id }, select: { signedName: true, signedUploadedAt: true } }),
      documentProgress(user),
      prisma.leaveRuleAssignment.findUnique({ where: { userId: user.id }, select: { ruleId: true, rule: { select: { name: true } } } }).catch(() => null),
      items.some(i => i.stepKey === 'policies') ? signablePolicies().then(list => signaturesOf(user.id, list)) : []
    ]);
    const automatic = (item, isDone, detail) => ({ ...item, auto: true, isDone, doneBy: null, doneAt: null, detail });
    return sortChecklist(items.map(item => {
      const { details, ...rest } = item;
      switch (item.stepKey) {
        case 'offer':
          // Employees added directly signed their letter outside the CRM, so an Admin ticks it
          return letter
            ? automatic(rest, Boolean(letter.signedName), letter.signedName ? `Signed copy uploaded on ${letter.signedUploadedAt.toISOString().slice(0, 10)}` : 'Waiting for the signed copy')
            : { ...rest, detail: 'Signed outside the CRM? Tick this once you have the signed letter.' };
        case 'documents': {
          const pending = docs.required - docs.verified;
          return automatic(rest, docs.status === 'Completed', docs.status === 'Completed'
            ? 'All documents verified'
            : docs.required ? `${pending} of ${docs.required} required documents still pending` : 'No required documents are assigned');
        }
        case 'personal': {
          const values = { ...profile, phone: user.phoneNo };
          const missing = Object.keys(PERSONAL_FIELDS).filter(field => !text(values[field])).map(field => PERSONAL_FIELDS[field]);
          return automatic(rest, !missing.length, missing.length ? `Still to fill in: ${missing.join(', ')}` : null);
        }
        case 'history': {
          const { isDone, detail } = historyProgress(profile);
          return automatic(rest, isDone, detail);
        }
        case 'job': {
          const missing = [!profile.departmentId && 'department', !text(user.designation) && 'designation', !profile.managerId && 'manager'].filter(Boolean);
          return automatic(rest, !missing.length, missing.length ? `Not set yet: ${missing.join(', ')}. Set them on the Job tab.` : null);
        }
        case 'leave':
          return automatic(rest, Boolean(rule?.ruleId), rule?.ruleId ? rule.rule?.name || null : 'Assign one in Leave Assignment.');
        case 'policies': {
          const toSign = policy.filter(p => !p.signature?.current);
          return automatic({ ...rest, title: STEP_TITLES.policies, policies: policy }, policy.length > 0 && !toSign.length,
            !policy.length ? 'No policies have been published yet.'
              : toSign.length ? `${policy.length - toSign.length} of ${policy.length} signed. Still to sign: ${toSign.map(p => p.title).join(', ')}` : `All ${policy.length} signed`);
        }
        case 'laptop':
          return { ...rest, laptop: details || null };
        default:
          return rest;
      }
    }));
  };

  const requireChecklistDone = async (userId, process) => {
    let pending;
    if (process === 'onboarding') {
      const { user, profile } = await findEmployee(userId);
      const items = await prisma.employeeChecklistItem.findMany({ where: { userId, process } });
      pending = (await resolveChecklist(user, profile, items)).filter(i => !i.isDone).length;
    } else {
      pending = await prisma.employeeChecklistItem.count({ where: { userId, process, isDone: false } });
    }
    if (pending) {
      throw new RequestError(400, `${pending} checklist item${pending === 1 ? ' is' : 's are'} still open. Tick or remove ${pending === 1 ? 'it' : 'them'} first.`);
    }
  };

  // ── Directory and profile ──
  route('get', '/employees', ANYONE, async ({ actor }) => {
    const admin = isAdmin(actor);
    const profiles = await prisma.employeeProfile.findMany(admin ? {} : { where: { managerId: actor.id } });
    const users = await prisma.user.findMany({
      where: admin ? {} : { id: { in: profiles.map(p => p.userId) } },
      orderBy: { fullName: 'asc' }
    });
    const profileById = new Map(profiles.map(p => [p.userId, p]));
    const lookups = await loadLookups(users.map(u => u.id));
    return {
      scope: admin ? 'all' : 'team',
      selfId: actor.id,
      isAdmin: admin,
      employees: users.map(u => toDirectoryRow(u, profileById.get(u.id), lookups))
    };
  });

  route('get', '/employees/:id', ANYONE, ({ actor, params }) => buildDetail(actor, params.id));

  route('post', '/employees', ADMIN, async ({ actor, body = {} }) => {
    const firstName = text(body.firstName);
    const lastName = text(body.lastName);
    const email = text(body.email).toLowerCase();
    const personalEmail = text(body.personalEmail).toLowerCase();
    const role = text(body.role) || 'Employee';
    if (!firstName || !lastName) throw new RequestError(400, 'Enter the first and last name.');
    if (firstName.length > 50 || lastName.length > 50) throw new RequestError(400, 'Names can be up to 50 characters.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new RequestError(400, 'Enter a valid work email.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(personalEmail)) throw new RequestError(400, 'Enter a valid personal email. Their login details are sent there.');
    if (personalEmail === email) throw new RequestError(400, 'The personal email must be different from the work email.');
    const empId = text(body.empId) || null;
    if (empId && !/^[A-Z0-9-]{3,10}$/i.test(empId)) throw new RequestError(400, 'The employee ID needs 3 to 10 letters, numbers or dashes.');
    const phoneNo = parsePhone(body.phone);
    if (!phoneNo) throw new RequestError(400, 'Enter their phone number.');
    // Validate everything before creating the login, so a mistake does not leave half an employee
    const profile = await parseProfile({ ...body, personalEmail }, null);
    if (!profile.joinDate) throw new RequestError(400, 'Enter the join date.');
    // Empty means the default rule
    const leaveRuleId = text(body.leaveRuleId);
    if (leaveRuleId) {
      await ensureLeaveSchema();
      if (!await prisma.leaveAccrualRule.findUnique({ where: { id: leaveRuleId } })) {
        throw new RequestError(400, 'The selected accrual rule no longer exists.');
      }
    }
    const duplicate = await prisma.user.findFirst({
      where: { OR: [{ email: { equals: email, mode: 'insensitive' } }, ...(empId ? [{ empId }] : [])] }
    });
    if (duplicate) throw new RequestError(409, 'Another user already has this email or employee ID.');

    // No one knows this password. The one they sign in with is emailed below.
    const user = await createUser({
      firstName, lastName, fullName: `${firstName} ${lastName}`, email, password: crypto.randomBytes(24).toString('hex'), empId, phoneNo, role,
      designation: text(body.designation).slice(0, 100) || null, status: 'Active'
    });
    await updateProfile(user.id, { ...profile, lifecycle: LIFECYCLES.ONBOARDING });
    await addChecklist(user.id, 'onboarding');
    await assignDocuments(user.id, actor.id);
    await assignLeaveRule(user, actor, { ruleId: leaveRuleId, startDate: profile.joinDate });
    const loginEmailSent = await issueTemporaryPassword(user, personalEmail).catch(error => {
      console.error('Could not send the login email:', error);
      return false;
    });
    return { ...await buildDetail(actor, user.id), loginEmailSent };
  });

  // Replaces their password with a new temporary one and emails it. The old password works until the email is sent.
  route('post', '/employees/:id/send-login', ADMIN, async ({ actor, params }) => {
    const { user, profile } = await findEmployee(params.id);
    if (user.id === actor.id) throw new RequestError(400, 'You cannot do this for your own account.');
    if (!profile.personalEmail) throw new RequestError(400, 'Add their personal email on the Personal tab first.');
    if (!await issueTemporaryPassword(user, profile.personalEmail)) {
      throw new RequestError(502, 'The email could not be sent, so their password was not changed. Please try again later.');
    }
    return { sentTo: profile.personalEmail };
  });

  route('put', '/employees/:id', ADMIN, async (req) => {
    const { user } = await findEmployee(req.params.id);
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

  // Admins turn an employee's own editing of Personal, Education & Experience and Documents on or off
  route('put', '/employees/:id/self-edit', ADMIN, async ({ actor, params, body }) => {
    if (typeof body?.enabled !== 'boolean') throw new RequestError(400, 'Say whether editing is on or off.');
    const { user } = await findEmployee(params.id);
    await updateProfile(user.id, { selfEdit: body.enabled });
    return buildDetail(actor, user.id);
  });

  // Employees fill in their own personal details: always while onboarding, afterwards unless an Admin turned it off.
  // Admins use the route above.
  route('put', '/employees/:id/personal', ANYONE, async ({ actor, params, body }) => {
    const { user, profile } = await findEmployee(params.id);
    if (actor.id !== user.id) throw new RequestError(403, 'Only an Admin can change another employee\'s details.');
    if (!mayEditOwnDetails(profile)) throw new RequestError(403, SELF_EDIT_OFF_MESSAGE);
    const missing = Object.keys(PERSONAL_FIELDS).find(field => !text(body?.[field]));
    if (missing) throw new RequestError(400, `Enter your ${PERSONAL_FIELDS[missing]}.`);
    // Only these fields: the rest of the profile, such as the manager, is for Admins
    const { phone, ...personal } = Object.fromEntries([...Object.keys(PERSONAL_FIELDS), 'bloodGroup'].map(field => [field, body[field]]));
    const phoneNo = parsePhone(phone);
    const data = await parseProfile(personal, user.id);
    if (data.personalEmail.toLowerCase() === text(user.email).toLowerCase()) throw new RequestError(400, 'The personal email must be different from the work email.');
    await updateProfile(user.id, data);
    await prisma.user.update({ where: { id: user.id }, data: { phoneNo } });
    return buildDetail(actor, user.id);
  });

  // Education, job experience and training. Employees fill these in themselves, with every detail of each entry,
  // unless an Admin turned their editing off. Admins can correct them at any time.
  route('put', '/employees/:id/history', ANYONE, async ({ actor, params, body }) => {
    const employee = await findEmployee(params.id);
    const access = accessTo(actor, employee);
    if (access !== 'full' && !(access === 'self' && mayEditOwnDetails(employee.profile))) {
      throw new RequestError(403, access === 'self' ? SELF_EDIT_OFF_MESSAGE : 'Only an Admin can change another employee\'s details.');
    }
    let history;
    try {
      history = parseHistory(body, { requireAll: access !== 'full' });
    } catch (error) {
      if (error instanceof HistoryError) throw new RequestError(400, error.message);
      throw error;
    }
    await updateProfile(employee.user.id, history);
    return buildDetail(actor, employee.user.id);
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
    return { ...lists, employmentTypes: EMPLOYMENT_TYPES, workModes: WORK_MODES, officeDays: OFFICE_DAYS, exitTypes: EXIT_TYPES };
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

  route('post', '/lists', ADMIN, async ({ body = {} }) => {
    const kind = text(body.kind);
    if (!LIST_KINDS.includes(kind)) throw new RequestError(400, 'Unknown list.');
    const name = parseListName(body.name);
    await requireUniqueName(kind, name);
    const last = await prisma.employeeListItem.aggregate({ where: { kind }, _max: { position: true } });
    return prisma.employeeListItem.create({ data: { id: crypto.randomUUID(), kind, name, position: (last._max.position ?? -1) + 1 } });
  });

  route('put', '/lists/:itemId', ADMIN, async ({ params, body = {} }) => {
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

  route('delete', '/lists/:itemId', ADMIN, async ({ params }) => {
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

  // ── Prospective employees ──
  // Added with their personal email, which they sign in with. They submit their documents, an Admin verifies them
  // and uploads the offer letter, they return it signed, and an Admin converts them to an employee with a work email.
  const requireProspect = (profile) => {
    if (profile.lifecycle !== LIFECYCLES.PROSPECTIVE) throw new RequestError(400, 'This person is not a prospective employee.');
  };

  route('post', '/prospects', ADMIN, async ({ actor, body = {} }) => {
    const firstName = text(body.firstName);
    const lastName = text(body.lastName);
    const personalEmail = text(body.personalEmail).toLowerCase();
    if (!firstName || !lastName) throw new RequestError(400, 'Enter the first and last name.');
    if (firstName.length > 50 || lastName.length > 50) throw new RequestError(400, 'Names can be up to 50 characters.');
    if (!EMAIL_PATTERN.test(personalEmail)) throw new RequestError(400, 'Enter a valid personal email. They sign in with it.');
    const phoneNo = parsePhone(body.phone);
    if (!phoneNo) throw new RequestError(400, 'Enter their phone number.');
    if (await prisma.user.findFirst({ where: { email: { equals: personalEmail, mode: 'insensitive' } } })) {
      throw new RequestError(409, 'Someone already signs in with this email.');
    }

    // No one knows this password. The one they sign in with is emailed below.
    const user = await createUser({
      firstName, lastName, fullName: `${firstName} ${lastName}`, email: personalEmail, password: crypto.randomBytes(24).toString('hex'),
      phoneNo, role: PROSPECTIVE_ROLE, designation: text(body.designation).slice(0, 100) || null, status: 'Active'
    });
    await updateProfile(user.id, { lifecycle: LIFECYCLES.PROSPECTIVE, personalEmail });
    await assignDocuments(user.id, actor.id);
    const loginEmailSent = await issueTemporaryPassword(user, personalEmail, { prospective: true }).catch(error => {
      console.error('Could not send the login email:', error);
      return false;
    });
    return { ...await buildDetail(actor, user.id), loginEmailSent };
  });

  const OFFER_INFO = { offerName: true, offerSize: true, offerUploadedAt: true, offerUploadedBy: true, signedName: true, signedSize: true, signedUploadedAt: true };
  const offerState = async (user, profile) => {
    const letter = await prisma.offerLetter.findUnique({ where: { userId: user.id }, select: OFFER_INFO });
    return {
      lifecycle: profile.lifecycle,
      documentStatus: await documentStatus(user),
      offer: letter && { fileName: letter.offerName, size: letter.offerSize, uploadedAt: letter.offerUploadedAt, uploadedBy: letter.offerUploadedBy },
      signed: letter?.signedName ? { fileName: letter.signedName, size: letter.signedSize, uploadedAt: letter.signedUploadedAt } : null
    };
  };

  // Only prospects see their own offer letter; once they join, only Admins do
  const mayOpenOffer = (access, profile) => access === 'full' || (access === 'self' && profile.lifecycle === LIFECYCLES.PROSPECTIVE);

  // For the candidate and Admins. After joining, the employee still gets their lifecycle (the candidate page
  // uses it to see that they joined), but not the letter.
  route('get', '/employees/:id/offer-letter', ANYONE, async ({ actor, params }) => {
    const employee = await findEmployee(params.id);
    const access = accessTo(actor, employee);
    if (access === 'team') throw new RequestError(403, 'You do not have access to this information.');
    if (!mayOpenOffer(access, employee.profile)) return { lifecycle: employee.profile.lifecycle, offer: null, signed: null };
    return offerState(employee.user, employee.profile);
  });

  // A new letter replaces the old one, and any signed copy of it
  route('post', '/employees/:id/offer-letter', ADMIN, async (req) => {
    const { user, profile } = await findEmployee(req.params.id);
    requireProspect(profile);
    if (await documentStatus(user) !== 'Completed') {
      throw new RequestError(400, 'Verify all of their required documents before sending the offer letter.');
    }
    const file = await readUploadedFile(req, OFFER_FILE_TYPES);
    const data = {
      offerName: file.name, offerMime: file.mime, offerSize: file.size, offerData: file.data, offerUploadedAt: new Date(), offerUploadedBy: displayName(req.actor),
      signedName: null, signedMime: null, signedSize: null, signedData: null, signedUploadedAt: null
    };
    await prisma.offerLetter.upsert({ where: { userId: user.id }, create: { userId: user.id, ...data }, update: data, select: { userId: true } });
    await sendEmail(user.email, 'Your offer letter is ready - Spagylo', {
      heading: `Your offer letter is ready, ${user.firstName || displayName(user)}`,
      intro: 'Sign in to download your offer letter. Sign it, then upload the signed copy on the same page.',
      buttonText: 'Sign in', buttonUrl: linkToApp()
    }).catch(error => console.error('Could not send the offer letter email:', error));
    return offerState(user, profile);
  });

  route('post', '/employees/:id/offer-letter/signed', ANYONE, async (req) => {
    const { user, profile } = await findEmployee(req.params.id);
    if (req.actor.id !== user.id) throw new RequestError(403, 'Only the candidate can upload their signed offer letter.');
    requireProspect(profile);
    if (!await prisma.offerLetter.findUnique({ where: { userId: user.id }, select: { userId: true } })) {
      throw new RequestError(400, 'Your offer letter has not been sent yet.');
    }
    const file = await readUploadedFile(req, OFFER_FILE_TYPES);
    await prisma.offerLetter.update({
      where: { userId: user.id },
      data: { signedName: file.name, signedMime: file.mime, signedSize: file.size, signedData: file.data, signedUploadedAt: new Date() },
      select: { userId: true }
    });
    return offerState(user, profile);
  });

  // A browser tab cannot send the login, so it opens a link that works for 5 minutes.
  // ?download=1: the link saves the file instead of showing it.
  route('get', '/employees/:id/offer-letter/:which/link', ANYONE, async (req) => {
    const employee = await findEmployee(req.params.id);
    if (!mayOpenOffer(accessTo(req.actor, employee), employee.profile)) throw new RequestError(403, 'Ask an Admin for a copy of your offer letter.');
    const which = req.params.which === 'signed' ? 'signed' : 'offer';
    const letter = await prisma.offerLetter.findUnique({ where: { userId: employee.user.id }, select: { offerName: true, signedName: true } });
    if (!letter?.[`${which}Name`]) throw new RequestError(404, 'This file has not been uploaded.');
    const download = ['1', 'true'].includes(text(req.query.download));
    const token = jwt.sign({ purpose: OFFER_LINK_PURPOSE, userId: employee.user.id, which, download }, JWT_SECRET, { expiresIn: 300 });
    const protocol = text(req.headers['x-forwarded-proto']).split(',')[0] || req.protocol;
    return { url: `${protocol}://${req.get('host')}/api/hr/offer-letter-file?token=${encodeURIComponent(token)}` };
  });

  // Public in auth.js: the token in the link is the permission
  app.get('/api/hr/offer-letter-file', async (req, res) => {
    try {
      let link = null;
      try {
        link = jwt.verify(text(req.query.token), JWT_SECRET);
      } catch (_) { /* handled below */ }
      if (link?.purpose !== OFFER_LINK_PURPOSE) return res.status(401).send('This link has expired. Open the offer letter in the CRM again.');
      const letter = await prisma.offerLetter.findUnique({ where: { userId: link.userId } });
      const prefix = link.which === 'signed' ? 'signed' : 'offer';
      if (!letter?.[`${prefix}Data`]) return res.status(404).send('This file is no longer available.');
      const name = encodeURIComponent(letter[`${prefix}Name`]).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16)}`);
      res.set({
        'Content-Type': letter[`${prefix}Mime`],
        'Content-Disposition': `${link.download ? 'attachment' : 'inline'}; filename*=UTF-8''${name}`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff'
      });
      res.send(Buffer.from(letter[`${prefix}Data`]));
    } catch (error) {
      console.error('GET /api/hr/offer-letter-file error:', error);
      res.status(500).send('The file could not be opened. Please try again.');
    }
  });

  // They join: from now on they sign in with their work email, keeping their password
  route('post', '/employees/:id/convert', ADMIN, async ({ actor, params, body = {} }) => {
    const { user, profile } = await findEmployee(params.id);
    requireProspect(profile);
    const letter = await prisma.offerLetter.findUnique({ where: { userId: user.id }, select: { signedName: true } });
    if (!letter?.signedName) throw new RequestError(400, 'They have not uploaded the signed offer letter yet.');

    const email = text(body.email).toLowerCase();
    const personalEmail = text(profile.personalEmail || user.email).toLowerCase();
    if (!EMAIL_PATTERN.test(email)) throw new RequestError(400, 'Enter a valid work email.');
    if (email === personalEmail) throw new RequestError(400, 'The work email must be different from their personal email.');
    const role = text(body.role) || 'Employee';
    if (isProspective({ role })) throw new RequestError(400, 'Choose the role they will have as an employee.');
    const empId = text(body.empId);
    if (!empId) throw new RequestError(400, 'Enter their employee ID.');
    if (!/^[A-Z0-9-]{3,10}$/i.test(empId)) throw new RequestError(400, 'The employee ID needs 3 to 10 letters, numbers or dashes.');
    const { personalEmail: _ignored, ...job } = await parseProfile(body, user.id);
    if (!job.joinDate) throw new RequestError(400, 'Enter the join date.');
    const leaveRuleId = text(body.leaveRuleId);
    if (leaveRuleId) {
      await ensureLeaveSchema();
      if (!await prisma.leaveAccrualRule.findUnique({ where: { id: leaveRuleId } })) {
        throw new RequestError(400, 'The selected accrual rule no longer exists.');
      }
    }
    const duplicate = await prisma.user.findFirst({
      where: { id: { not: user.id }, OR: [{ email: { equals: email, mode: 'insensitive' } }, ...(empId ? [{ empId }] : [])] }
    });
    if (duplicate) throw new RequestError(409, 'Another user already has this email or employee ID.');

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { email, role, empId, ...(body.designation !== undefined && { designation: text(body.designation).slice(0, 100) || null }) }
    });
    await updateProfile(user.id, { ...job, personalEmail, lifecycle: LIFECYCLES.ONBOARDING });
    await addChecklist(user.id, 'onboarding');
    await assignLeaveRule(updated, actor, { ruleId: leaveRuleId, startDate: job.joinDate });
    const emailSent = await sendEmail(personalEmail, 'Your Spagylo CRM account is ready', {
      heading: `Welcome aboard, ${user.firstName || displayName(user)}`,
      intro: 'Your account is now an employee account. From now on, sign in with your work email and the password you chose.',
      rows: [['Work email', email]],
      buttonText: 'Sign in', buttonUrl: linkToApp(),
      note: 'Your personal email no longer works for signing in. If you have forgotten your password, use "Forgot password?" on the sign-in page.'
    }).catch(() => false);
    return { ...await buildDetail(actor, user.id), emailSent };
  });

  // ── Checklists ──
  const requireOpenProcess = (profile, process) => {
    const expected = process === 'onboarding' ? LIFECYCLES.ONBOARDING : LIFECYCLES.EXITING;
    if (profile.lifecycle !== expected) throw new RequestError(400, 'This checklist is closed.');
  };

  route('post', '/employees/:id/checklist', ADMIN, async (req) => {
    const { user, profile } = await findEmployee(req.params.id);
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
    const { profile } = await findEmployee(req.params.id);
    const item = await prisma.employeeChecklistItem.findFirst({ where: { id: req.params.itemId, userId: req.params.id } });
    if (!item) throw new RequestError(404, 'This checklist item no longer exists.');
    requireOpenProcess(profile, item.process);
    return item;
  };

  route('put', '/employees/:id/checklist/:itemId', ADMIN, async (req) => {
    const item = await findChecklistItem(req);
    if (item.stepKey === 'policies') throw new RequestError(400, 'The employee ticks this by agreeing to the policies.');
    if (item.stepKey === 'laptop') throw new RequestError(400, 'Fill in the laptop details to tick this.');
    if (item.stepKey === 'offer' && await prisma.offerLetter.findUnique({ where: { userId: req.params.id }, select: { userId: true } })) {
      throw new RequestError(400, 'This is ticked automatically when they upload the signed offer letter.');
    }
    if (item.stepKey && item.stepKey !== 'offer') throw new RequestError(400, 'This is ticked automatically.');
    const isDone = req.body?.isDone === true;
    await prisma.employeeChecklistItem.update({
      where: { id: item.id },
      data: { isDone, doneAt: isDone ? new Date() : null, doneBy: isDone ? displayName(req.actor) : null }
    });
    return buildDetail(req.actor, req.params.id);
  });

  route('delete', '/employees/:id/checklist/:itemId', ADMIN, async (req) => {
    const item = await findChecklistItem(req);
    if (item.stepKey) throw new RequestError(400, 'This is a standard onboarding step and cannot be removed.');
    await prisma.employeeChecklistItem.delete({ where: { id: item.id } });
    return buildDetail(req.actor, req.params.id);
  });

  // ── Onboarding steps ──
  const findStep = async (userId, stepKey) => {
    const step = await prisma.employeeChecklistItem.findFirst({ where: { userId, process: 'onboarding', stepKey } });
    if (!step) throw new RequestError(404, 'This step is not on their checklist.');
    return step;
  };

  // Employees sign each policy by typing their name. A copy of the text is kept with the signature, so later
  // edits do not change what they signed. Signing all of them ticks the onboarding step.
  const requireSelfOrAdmin = async (actor, id) => {
    const employee = await findEmployee(id);
    if (accessTo(actor, employee) === 'team') throw new RequestError(403, 'Only the employee and Admins can see their signatures.');
    return employee;
  };

  route('get', '/employees/:id/policy-signatures', ANYONE, async ({ actor, params }) => {
    const { user } = await requireSelfOrAdmin(actor, params.id);
    return signaturesOf(user.id, await signablePolicies());
  });

  route('post', '/employees/:id/policy-signatures/:policyId', ANYONE, async ({ actor, params, body = {} }) => {
    const { user } = await findEmployee(params.id);
    if (actor.id !== user.id) throw new RequestError(403, 'Only the employee can sign their policies.');
    if (body.agree !== true) throw new RequestError(400, 'Tick "I have read and agree" first.');
    const name = displayName(user);
    const signedName = text(body.signature).replace(/\s+/g, ' ');
    if (!signedName) throw new RequestError(400, 'Type your full name to sign.');
    if (signedName.length > 150 || signatureKey(signedName) !== signatureKey(name)) throw new RequestError(400, `Type your full name as it is on your profile: ${name}.`);
    await ensurePolicySchema(prisma);
    const policy = await prisma.companyPolicy.findUnique({
      where: { id: params.policyId },
      select: { id: true, title: true, body: true, content: true, updatedAt: true, documents: { select: { fileName: true }, orderBy: { createdAt: 'asc' } } }
    });
    if (!policy) throw new RequestError(404, 'This policy no longer exists.');
    if (Number(body.policyUpdatedAt) !== policy.updatedAt.getTime()) {
      throw new RequestError(409, 'This policy was updated while you were reading it. Read the latest version and sign again.');
    }
    const [mine] = await signaturesOf(user.id, [policy]);
    if (mine.signature?.current) throw new RequestError(400, 'You have already signed this policy.');
    await prisma.policySignature.create({
      data: {
        id: crypto.randomUUID(), userId: user.id, policyId: policy.id, policyUpdatedAt: policy.updatedAt, signedName, signedAt: new Date(),
        title: policy.title, body: policy.body || undefined, content: policy.content, documents: policy.documents.map(d => d.fileName)
      },
      select: { id: true }
    });
    return signaturesOf(user.id, await signablePolicies());
  });

  // The copy the employee signed most recently, with their signature
  route('get', '/employees/:id/policy-signatures/:policyId', ANYONE, async ({ actor, params }) => {
    const { user } = await requireSelfOrAdmin(actor, params.id);
    const copy = await prisma.policySignature.findFirst({ where: { userId: user.id, policyId: params.policyId }, orderBy: { signedAt: 'desc' } });
    if (!copy) throw new RequestError(404, 'There is no signed copy yet.');
    return {
      title: copy.title, body: copy.body, content: copy.content, documents: copy.documents || [],
      signedName: copy.signedName, signedAt: copy.signedAt, policyUpdatedAt: copy.policyUpdatedAt
    };
  });

  // Laptop handover: a company laptop needs its make, model, serial number and photos before it is handed over
  const LAPTOP_LIMITS = { make: 60, model: 80, serial: 60, notes: 2000 };
  const photoLink = (req, photo) => {
    const token = jwt.sign({ purpose: PHOTO_LINK_PURPOSE, photoId: photo.id }, JWT_SECRET, { expiresIn: '1h' });
    const protocol = text(req.headers['x-forwarded-proto']).split(',')[0] || req.protocol;
    return `${protocol}://${req.get('host')}/api/hr/onboarding-photo?token=${encodeURIComponent(token)}`;
  };
  const laptopState = async (req, userId) => {
    const [step, photos] = await Promise.all([
      findStep(userId, 'laptop'),
      prisma.onboardingPhoto.findMany({ where: { userId }, select: { id: true, fileName: true, fileSize: true }, orderBy: { createdAt: 'asc' } })
    ]);
    return {
      ...(step.details || {}),
      handedOver: step.isDone, handedOverAt: step.doneAt, handedOverBy: step.doneBy,
      photos: photos.map(photo => ({ ...photo, url: photoLink(req, photo) }))
    };
  };

  route('get', '/employees/:id/onboarding/laptop', ADMIN, async (req) => {
    const { user } = await findEmployee(req.params.id);
    return laptopState(req, user.id);
  });

  route('put', '/employees/:id/onboarding/laptop', ADMIN, async (req) => {
    const { user, profile } = await findEmployee(req.params.id);
    requireOpenProcess(profile, 'onboarding');
    const body = req.body || {};
    const type = text(body.type);
    if (!['company', 'personal'].includes(type)) throw new RequestError(400, 'Choose a company laptop or a personal laptop.');
    const details = { type };
    for (const [field, max] of Object.entries(LAPTOP_LIMITS)) {
      const value = text(body[field]);
      if (value.length > max) throw new RequestError(400, `The ${field === 'serial' ? 'serial number' : field} can be up to ${max} characters.`);
      if (type === 'company' || field === 'notes') details[field] = value;
    }
    const handedOver = body.handedOver === true;
    if (handedOver && type === 'company') {
      const missing = [!details.make && 'make', !details.model && 'model', !details.serial && 'serial number'].filter(Boolean);
      if (missing.length) throw new RequestError(400, `Enter the ${missing.join(', ')} before handing over a company laptop.`);
      if (!await prisma.onboardingPhoto.count({ where: { userId: user.id } })) {
        throw new RequestError(400, 'Upload at least one photo of the laptop before handing it over.');
      }
    }
    const step = await findStep(user.id, 'laptop');
    await prisma.employeeChecklistItem.update({
      where: { id: step.id },
      data: {
        details, isDone: handedOver,
        doneAt: handedOver ? (step.isDone ? step.doneAt : new Date()) : null,
        doneBy: handedOver ? (step.isDone ? step.doneBy : displayName(req.actor)) : null
      }
    });
    return laptopState(req, user.id);
  });

  route('post', '/employees/:id/onboarding/laptop/photos', ADMIN, async (req) => {
    const { user, profile } = await findEmployee(req.params.id);
    requireOpenProcess(profile, 'onboarding');
    if (await prisma.onboardingPhoto.count({ where: { userId: user.id } }) >= MAX_LAPTOP_PHOTOS) {
      throw new RequestError(400, `You can upload up to ${MAX_LAPTOP_PHOTOS} photos.`);
    }
    const file = await readUploadedFile(req, PHOTO_FILE_TYPES);
    await prisma.onboardingPhoto.create({
      data: { id: crypto.randomUUID(), userId: user.id, fileName: file.name, mimeType: file.mime, fileSize: file.size, data: file.data },
      select: { id: true }
    });
    return laptopState(req, user.id);
  });

  route('delete', '/employees/:id/onboarding/laptop/photos/:photoId', ADMIN, async (req) => {
    const { user, profile } = await findEmployee(req.params.id);
    requireOpenProcess(profile, 'onboarding');
    const step = await findStep(user.id, 'laptop');
    if (step.isDone && step.details?.type === 'company' && await prisma.onboardingPhoto.count({ where: { userId: user.id } }) <= 1) {
      throw new RequestError(400, 'A handed-over company laptop needs at least one photo. Upload another one first.');
    }
    await prisma.onboardingPhoto.deleteMany({ where: { id: req.params.photoId, userId: user.id } });
    return laptopState(req, user.id);
  });

  // Public in auth.js: the token in the link is the permission. Used as the image address, so it lasts an hour.
  app.get('/api/hr/onboarding-photo', async (req, res) => {
    try {
      let link = null;
      try {
        link = jwt.verify(text(req.query.token), JWT_SECRET);
      } catch (_) { /* handled below */ }
      if (link?.purpose !== PHOTO_LINK_PURPOSE) return res.status(401).send('This link has expired. Open the photo in the CRM again.');
      const photo = await prisma.onboardingPhoto.findUnique({ where: { id: link.photoId } });
      if (!photo) return res.status(404).send('This photo was deleted.');
      res.set({ 'Content-Type': photo.mimeType, 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
      res.send(Buffer.from(photo.data));
    } catch (error) {
      console.error('GET /api/hr/onboarding-photo error:', error);
      res.status(500).send('The photo could not be opened. Please try again.');
    }
  });

  // ── Onboarding ──
  // New employees start here automatically; this is for people added through the Users page
  route('post', '/employees/:id/onboarding/complete', ADMIN, async (req) => {
    const { user, profile } = await findEmployee(req.params.id);
    if (profile.lifecycle !== LIFECYCLES.ONBOARDING) throw new RequestError(400, 'This employee is not being onboarded.');
    await requireChecklistDone(user.id, 'onboarding');
    // The automatic steps were worked out, not stored: store them as done, so the finished list keeps them
    await prisma.employeeChecklistItem.updateMany({
      where: { userId: user.id, process: 'onboarding', stepKey: { not: null }, isDone: false },
      data: { isDone: true, doneAt: new Date(), doneBy: 'Automatic' }
    });
    await updateProfile(user.id, { lifecycle: LIFECYCLES.ACTIVE });
    return buildDetail(req.actor, user.id);
  });

  // ── Exit ──
  const requireExiting = (profile) => {
    if (profile.lifecycle !== LIFECYCLES.EXITING) throw new RequestError(400, 'No exit is in progress for this employee.');
  };

  // Starts an exit, or updates the details of one in progress
  route('post', '/employees/:id/exit', ADMIN, async (req) => {
    const { user, profile } = await findEmployee(req.params.id);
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

  route('delete', '/employees/:id/exit', ADMIN, async (req) => {
    const { user, profile } = await findEmployee(req.params.id);
    requireExiting(profile);
    await prisma.$transaction([
      prisma.employeeChecklistItem.deleteMany({ where: { userId: user.id, process: 'exit' } }),
      prisma.employeeProfile.update({ where: { userId: user.id }, data: { lifecycle: LIFECYCLES.ACTIVE, ...CLEARED_EXIT } })
    ]);
    return buildDetail(req.actor, user.id);
  });

  // Moves open tasks and direct reports to someone else
  route('post', '/employees/:id/exit/handover', ADMIN, async (req) => {
    const { user, profile } = await findEmployee(req.params.id);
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

  route('post', '/employees/:id/exit/complete', ADMIN, async (req) => {
    const { user, profile } = await findEmployee(req.params.id);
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
  route('post', '/employees/:id/reinstate', ADMIN, async (req) => {
    const { user, profile } = await findEmployee(req.params.id);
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
