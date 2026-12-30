// The HR module (Employees, Attendance, Holiday Calendar, Leave, Policies) is hidden from everyone but
// Admins until it is ready to launch. Set this to false to open it to everyone.
// This only hides the screens: the API still decides what each person may read or change.
const HR_ADMIN_ONLY = true;

export const canUseHr = (user) => !HR_ADMIN_ONLY || user?.role?.toLowerCase() === 'admin';
