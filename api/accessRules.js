// Who may create and delete projects, change who has access to them, and archive or restore tasks.
//
// Runs before the project and task routes. What a role may do comes from the role_permissions table
// ('All', 'Self' or 'None' for each action); Admins can do everything.

const text = (value) => String(value ?? '').trim();
const lower = (value) => text(value).toLowerCase();
const toList = (value) => text(value).split(',').map(lower).filter(Boolean);
const isArchived = (status) => ['archived', 'archive'].includes(lower(status));
const nameOf = (user) => lower(user.fullName || `${text(user.firstName)} ${text(user.lastName)}`);

// A task is someone's own when they created it or it is assigned to them.
// Keep in step with isOwnTask in ui/src/utils/taskOwnership.js. Old tasks hold names instead of ids.
function isOwnTask(task, user) {
  const id = lower(user.id);
  const name = nameOf(user);
  const assignees = toList(task.assignees);
  if (assignees.includes(id) || (name && assignees.includes(name))) return true;
  return task.creatorId ? lower(task.creatorId) === id : Boolean(name) && lower(task.createdBy) === name;
}

const sameMembers = (a, b) => {
  const [first, second] = [a, b].map(v => [...new Set(toList(v))].sort().join());
  return first === second;
};

function registerAccessRules(app, prisma) {
  // check({ req, user, levelFor }) returns an error message, or nothing to let the request through
  const rule = (method, path, check) => app[method](path, async (req, res, next) => {
    try {
      const user = await prisma.user.findUnique({ where: { id: text(req.headers['x-user-id']) } });
      if (!user) return res.status(401).json({ error: 'Please sign in again.' });
      if (lower(user.role) === 'admin') return next();
      const levelFor = async (module, action) => {
        const row = await prisma.rolePermission.findFirst({ where: { role: { equals: text(user.role), mode: 'insensitive' } } });
        return row?.data?.[module]?.[action] || 'None';
      };
      const error = await check({ req, user, levelFor });
      return error ? res.status(403).json({ error }) : next();
    } catch (error) {
      console.error(`[Access] ${method.toUpperCase()} ${path} check failed:`, error.message);
      return res.status(500).json({ error: 'Something went wrong. Please try again.' });
    }
  });

  // 'Self' covers the projects the user is a member of
  const coversProject = (level, project, user) =>
    level === 'All' || (level === 'Self' && toList(project.members).includes(lower(user.id)));

  rule('post', '/api/projects', async ({ levelFor }) => {
    if (await levelFor('projects', 'create') === 'None') return 'You do not have permission to create projects.';
  });

  rule('put', '/api/projects/:id', async ({ req, user, levelFor }) => {
    if (req.body?.members === undefined) return;
    const project = await prisma.project.findUnique({ where: { id: req.params.id }, select: { members: true } });
    if (!project || sameMembers(project.members, req.body.members)) return;
    if (!coversProject(await levelFor('projects', 'assign'), project, user)) {
      return 'You do not have permission to change who has access to this project.';
    }
  });

  rule('delete', '/api/projects/:id', async ({ req, user, levelFor }) => {
    const project = await prisma.project.findUnique({ where: { id: req.params.id }, select: { members: true } });
    if (project && !coversProject(await levelFor('projects', 'delete'), project, user)) {
      return 'You do not have permission to delete projects.';
    }
  });

  const findTask = (id) => prisma.task.findUnique({
    where: { id },
    select: { status: true, assignees: true, creatorId: true, createdBy: true }
  });

  // Archiving and restoring are both status changes
  rule('put', '/api/tasks/:id', async ({ req, user, levelFor }) => {
    if (req.body?.status === undefined) return;
    const task = await findTask(req.params.id);
    if (!task) return;
    const archiving = isArchived(req.body.status);
    if (archiving === isArchived(task.status)) return;
    const level = archiving ? await levelFor('tasks', 'delete') : await levelFor('archive', 'restore');
    if (level === 'All' || (level === 'Self' && isOwnTask(task, user))) return;
    return `You can only ${archiving ? 'archive' : 'restore'} tasks you created or that are assigned to you.`;
  });

  // Deletes the task for good
  rule('delete', '/api/tasks/:id', async ({ req, user, levelFor }) => {
    const task = await findTask(req.params.id);
    if (!task) return;
    const level = await levelFor('archive', 'delete');
    if (level === 'All' || (level === 'Self' && isOwnTask(task, user))) return;
    return 'You do not have permission to permanently delete tasks.';
  });
}

module.exports = { isOwnTask, registerAccessRules };
