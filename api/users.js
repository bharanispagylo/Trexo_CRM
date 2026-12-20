const crypto = require('crypto');
const jwt = require('jsonwebtoken');

// User accounts and role permissions.
//
// Every route needs a signed-in user except sign-up, which can only create a pending Employee.
// What a role may do comes from the Roles page (role_permissions); Admins can do everything.

// Columns the Users pages may write. Anything else in a request body is ignored.
const ACCOUNT_FIELDS = [
  'email', 'password', 'phoneNo', 'emergencyNo', 'type', 'projectStatus',
  'empId', 'designation', 'profileImage', 'role', 'status'
];
const MIN_PASSWORD_LENGTH = 6;

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const text = (value) => String(value ?? '').trim();
const isAdminRole = (role) => text(role).toLowerCase() === 'admin';
const pick = (source, keys) => Object.fromEntries(keys.filter(k => source[k] !== undefined).map(k => [k, source[k]]));

function omitPassword(user) {
  if (!user || typeof user !== 'object') return user;
  const { password, ...safe } = user;
  return safe;
}

function parseNames({ fullName, firstName, lastName }) {
  const name = text(fullName) || `${text(firstName)} ${text(lastName)}`.trim();
  return {
    fullName: name,
    firstName: text(firstName) || name.split(' ')[0] || '',
    lastName: text(lastName) || name.split(' ').slice(1).join(' ') || ''
  };
}

// Creates a login; data.password must already be hashed
async function createUserRecord(prisma, data) {
  try {
    return await prisma.user.create({ data });
  } catch (createErr) {
    // Legacy `public.users` tables may have a NOT NULL `name` column not mapped in schema.prisma
    if (createErr?.code !== 'P2011') throw createErr;
    const newId = crypto.randomUUID();
    const fallbackName = data.fullName || data.email || 'User';
    await prisma.$executeRaw`
      INSERT INTO "public"."users" (
        "id", "name", "email", "password", "role", "emp_id", "designation",
        "phone_no", "emergency_no", "type", "projectStatus", "status",
        "profile_image", "firstName", "lastName", "fullName"
      ) VALUES (
        ${newId}, ${fallbackName}, ${data.email}, ${data.password || null},
        ${data.role || 'User'}, ${data.empId || null}, ${data.designation || null},
        ${data.phoneNo || null}, ${data.emergencyNo || null}, ${data.type || 'Employee'},
        ${data.projectStatus || 'Inactive'}, ${data.status || 'Active'},
        ${data.profileImage || null}, ${data.firstName}, ${data.lastName}, ${data.fullName}
      )
    `;
    return prisma.user.findUnique({ where: { id: newId } });
  }
}

/**
 * @param deps.hashPassword           (plain) => hash
 * @param deps.assignDocuments        (userId, documents | undefined, adminId) => adds the document checklist
 * @param deps.assignLeaveRule        (user, actor) => gives a new employee the default leave accrual rule
 * @param deps.deleteEmployeeRecords  (userId) => removes a deleted user's personal details
 */
function registerUserRoutes(app, prisma, { JWT_SECRET, hashPassword, assignDocuments, assignLeaveRule, deleteEmployeeRecords }) {
  const getActor = async (req) => {
    const header = req.headers.authorization || '';
    let payload = null;
    try {
      payload = header.startsWith('Bearer ') ? jwt.verify(header.slice(7).trim(), JWT_SECRET) : null;
    } catch (_) { /* handled below */ }
    const user = payload?.userId ? await prisma.user.findUnique({ where: { id: payload.userId } }) : null;
    if (!user || user.status !== 'Active') throw new RequestError(401, 'Your session has expired. Please sign in again.');
    return user;
  };

  const route = (method, path, handler, { isPublic = false } = {}) => app[method](`/api${path}`, async (req, res) => {
    try {
      // Public routes still identify the caller when a login is sent
      req.actor = isPublic && !req.headers.authorization ? null : await getActor(req);
      res.json(await handler(req));
    } catch (error) {
      if (error instanceof RequestError) return res.status(error.status).json({ error: error.message });
      if (error.code === 'P2002') return res.status(409).json({ error: 'Another user already has this email or employee ID.' });
      if (error.code === 'P2003') return res.status(409).json({ error: 'This user has records that must be kept. Set them to Inactive instead.' });
      if (error.code === 'P2025') return res.status(404).json({ error: 'User not found.' });
      console.error(`${method.toUpperCase()} /api${path} error:`, error);
      res.status(500).json({ error: 'Something went wrong. Please try again.' });
    }
  });

  // Mirrors can() in ui/src/hooks/usePermissions.js, except that 'Self' only covers the caller's own account
  const requireUserPermission = async (actor, action, targetId) => {
    if (isAdminRole(actor.role)) return;
    const row = await prisma.rolePermission.findFirst({ where: { role: { equals: text(actor.role), mode: 'insensitive' } } });
    const level = row?.data?.users?.[action];
    if (level === 'All' || (level === 'Self' && targetId === actor.id)) return;
    throw new RequestError(403, 'You do not have permission to do this.');
  };

  const requireAdmin = (actor) => {
    if (!isAdminRole(actor.role)) throw new RequestError(403, 'Only an Admin can do this.');
  };

  // Loads the account to change. Only Admins may touch an Admin's account.
  const findTarget = async (actor, id) => {
    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) throw new RequestError(404, 'User not found.');
    if (isAdminRole(target.role) && !isAdminRole(actor.role)) {
      throw new RequestError(403, "Only an Admin can change an Admin's account.");
    }
    return target;
  };

  // Keeps at least one Admin who can sign in
  const requireAnotherAdmin = async (target) => {
    if (!isAdminRole(target.role) || target.status !== 'Active') return;
    const others = await prisma.user.count({
      where: { id: { not: target.id }, status: 'Active', role: { equals: 'admin', mode: 'insensitive' } }
    });
    if (!others) throw new RequestError(400, 'This is the only active Admin. Make someone else an Admin first.');
  };

  const parseAccount = (body) => {
    const data = pick(body, ACCOUNT_FIELDS);
    // Empty strings would break the unique constraints
    if (data.empId !== undefined) data.empId = text(data.empId) || null;
    if (data.email !== undefined) data.email = text(data.email) || null;
    return data;
  };

  route('get', '/users', async () => {
    const users = await prisma.user.findMany({ orderBy: { createdAt: 'desc' } });
    return users.map(omitPassword);
  });

  // Sign-up from the login page. The role and status are fixed here, whatever the request says.
  const signUp = async (body) => {
    const names = parseNames(body);
    const email = text(body.email).toLowerCase();
    const password = text(body.password);
    if (!names.fullName || names.fullName.length > 100) throw new RequestError(400, 'Enter your name.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new RequestError(400, 'Enter a valid email.');
    if (password.length < MIN_PASSWORD_LENGTH) throw new RequestError(400, `The password needs at least ${MIN_PASSWORD_LENGTH} characters.`);
    if (await prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } } })) {
      throw new RequestError(409, 'This email is already registered.');
    }
    const user = await createUserRecord(prisma, {
      ...names, email, password: await hashPassword(password), role: 'Employee', status: 'Pending',
      empId: `EMP-${crypto.randomInt(100000, 1000000)}`
    });
    await assignDocuments(user.id, undefined, null);
    return { success: true };
  };

  route('post', '/users', async ({ actor, body = {} }) => {
    if (!actor) return signUp(body);

    await requireUserPermission(actor, 'create');
    const isAdmin = isAdminRole(actor.role);
    const data = { ...parseNames(body), ...parseAccount(body) };
    if (!data.fullName || !data.email) throw new RequestError(400, 'Enter a name and email.');
    if (isAdminRole(data.role) && !isAdmin) throw new RequestError(403, 'Only an Admin can create an Admin.');
    const { requiredDocuments } = body;
    if (requiredDocuments?.length && !isAdmin) throw new RequestError(403, 'Only active Admins can assign document requirements.');
    const password = text(data.password);
    if (password.length < MIN_PASSWORD_LENGTH) throw new RequestError(400, `The password needs at least ${MIN_PASSWORD_LENGTH} characters.`);

    const user = await createUserRecord(prisma, { ...data, password: await hashPassword(password) });
    const documents = await assignDocuments(user.id, requiredDocuments, actor.id);
    if (user.status === 'Active') await assignLeaveRule(user, actor);
    return { ...omitPassword(user), requiredDocumentsCount: documents.length };
  }, { isPublic: true });

  route('put', '/users/:id', async ({ actor, params, body = {} }) => {
    await requireUserPermission(actor, 'edit', params.id);
    const target = await findTarget(actor, params.id);
    const data = parseAccount(body);
    if (body.fullName || body.firstName || body.lastName) Object.assign(data, parseNames(body));

    const roleChanges = data.role !== undefined && text(data.role) !== text(target.role);
    const statusChanges = data.status !== undefined && data.status !== target.status;
    if (!isAdminRole(actor.role)) {
      if (roleChanges && isAdminRole(data.role)) throw new RequestError(403, 'Only an Admin can make someone an Admin.');
      if ((roleChanges || statusChanges) && target.id === actor.id) throw new RequestError(403, 'You cannot change your own role or status.');
    }
    if ((roleChanges && !isAdminRole(data.role)) || (statusChanges && data.status !== 'Active')) await requireAnotherAdmin(target);

    const password = text(data.password);
    delete data.password;
    if (password) {
      if (password.length < MIN_PASSWORD_LENGTH) throw new RequestError(400, `The password needs at least ${MIN_PASSWORD_LENGTH} characters.`);
      data.password = await hashPassword(password);
    }
    const updated = await prisma.user.update({ where: { id: target.id }, data });
    // Someone who signed up starts accruing leave once they are approved
    if (target.status === 'Pending' && updated.status === 'Active') await assignLeaveRule(updated, actor);
    return omitPassword(updated);
  });

  route('delete', '/users/:id', async ({ actor, params }) => {
    await requireUserPermission(actor, 'delete', params.id);
    const target = await findTarget(actor, params.id);
    await requireAnotherAdmin(target);
    await prisma.$transaction([
      prisma.comment.deleteMany({ where: { authorId: target.id } }),
      prisma.projectQuery.updateMany({ where: { sentToId: target.id }, data: { sentToId: null } }),
      prisma.user.delete({ where: { id: target.id } })
    ]);
    await deleteEmployeeRecords(target.id);
    return { success: true };
  });

  const getAssignedTasks = async (userId) => {
    const tasks = await prisma.task.findMany({ where: { assignees: { contains: userId } } });
    return tasks.filter(t => t.assignees.split(',').map(a => a.trim()).includes(userId));
  };

  route('get', '/users/:id/tasks', ({ params }) => getAssignedTasks(params.id));

  // Moves all of one user's tasks to another. Offered when editing or deleting a user.
  route('post', '/users/:id/reassign-tasks', async ({ actor, params, body = {} }) => {
    await requireUserPermission(actor, 'edit', params.id)
      .catch(() => requireUserPermission(actor, 'delete', params.id));
    const newUserId = text(body.newUserId);
    if (!newUserId || !await prisma.user.findUnique({ where: { id: newUserId } })) {
      throw new RequestError(400, 'Choose who should get the tasks.');
    }
    const tasks = await getAssignedTasks(params.id);
    for (const task of tasks) {
      const assignees = task.assignees.split(',').map(a => a.trim()).map(a => (a === params.id ? newUserId : a));
      await prisma.task.update({ where: { id: task.id }, data: { assignees: [...new Set(assignees)].join(',') } });
    }
    return { success: true, updatedCount: tasks.length };
  });

  // ── Role permissions ──
  // Every page reads these to decide what to show. Only Admins change them, because
  // anyone who could would be able to give themselves any permission.
  route('get', '/roles/permissions', () => prisma.rolePermission.findMany());

  route('post', '/roles/permissions', ({ actor, body = {} }) => {
    requireAdmin(actor);
    const role = text(body.role);
    const { data } = body;
    if (!role || !data || typeof data !== 'object') throw new RequestError(400, 'Choose a role and its permissions.');
    return prisma.rolePermission.upsert({ where: { role }, update: { data }, create: { role, data } });
  });

  route('delete', '/roles/permissions/:role', async ({ actor, params }) => {
    requireAdmin(actor);
    await prisma.rolePermission.deleteMany({ where: { role: params.role } });
    return { message: `Role ${params.role} deleted` };
  });
}

module.exports = { omitPassword, createUserRecord, registerUserRoutes };
