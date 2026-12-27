// Whether employees may change their own Personal, Education & Experience and Documents tabs.
// While they are prospects or onboarding they always can: they are filling them in. After that it stays on
// unless an Admin turns it off for that employee (employee_profiles.self_edit). People who have left cannot.
const ALWAYS = ['Prospective', 'Onboarding'];
const BY_SWITCH = ['Active', 'Exiting'];

function mayEditOwnDetails(profile) {
  const lifecycle = profile?.lifecycle || 'Active'; // No profile row yet: an existing employee
  if (ALWAYS.includes(lifecycle)) return true;
  return BY_SWITCH.includes(lifecycle) && profile?.selfEdit !== false;
}

// The column is also added with the rest of the employee schema; this covers a document request coming first
let columnReady = null;
const ensureColumn = (prisma) => {
  if (!columnReady) {
    columnReady = prisma.$executeRawUnsafe('ALTER TABLE IF EXISTS public.employee_profiles ADD COLUMN IF NOT EXISTS self_edit BOOLEAN NOT NULL DEFAULT TRUE')
      .catch(error => { columnReady = null; throw error; });
  }
  return columnReady;
};

async function loadMayEditOwnDetails(prisma, userId) {
  await ensureColumn(prisma);
  const profile = await prisma.employeeProfile.findUnique({ where: { userId }, select: { lifecycle: true, selfEdit: true } });
  return mayEditOwnDetails(profile);
}

const SELF_EDIT_OFF_MESSAGE = 'Your Admin has turned off changes to your details. Ask them if something needs updating.';

module.exports = { mayEditOwnDetails, loadMayEditOwnDetails, SELF_EDIT_OFF_MESSAGE };
