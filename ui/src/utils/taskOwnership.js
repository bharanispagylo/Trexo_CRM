const lower = (value) => String(value ?? '').trim().toLowerCase();

// A task is someone's own when they created it or it is assigned to them.
// Keep in step with isOwnTask in api/accessRules.js, which is what actually enforces it.
export const isOwnTask = (task, user) => {
  if (!task || !user?.id) return false;
  const id = lower(user.id);
  const name = lower(user.fullName || `${user.firstName || ''} ${user.lastName || ''}`);
  const assignees = String(task.assignees || '').split(',').map(lower).filter(Boolean);
  if (assignees.includes(id) || (name && assignees.includes(name))) return true;
  return task.creatorId ? lower(task.creatorId) === id : Boolean(name) && lower(task.createdBy) === name;
};

// level: the user's 'delete' permission for tasks. Deleting a task moves it to the Archive.
export const canArchiveTask = (level, task, user) =>
  level === 'All' || (level === 'Self' && isOwnTask(task, user));
