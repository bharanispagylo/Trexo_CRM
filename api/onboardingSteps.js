// Onboarding steps the CRM handles itself, shown first on every onboarding checklist in this order.
// Ordinary items from the onboarding template (Employees > Setup) follow them and are ticked by hand.
const ONBOARDING_STEPS = [
  { key: 'offer', title: 'Offer letter signed' }, // Automatic when the signed copy was uploaded in the CRM
  { key: 'personal', title: 'Personal details added' }, // Automatic: the employee fills them in
  { key: 'history', title: 'Education and experience added' }, // Automatic: the employee fills them in
  { key: 'documents', title: 'Required documents collected and verified' }, // Automatic
  { key: 'job', title: 'Department, designation and manager set' }, // Automatic
  { key: 'leave', title: 'Leave accrual rule assigned' }, // Automatic
  { key: 'policies', title: 'Signed all company policies' }, // Automatic: every policy that is not a placeholder
  { key: 'laptop', title: 'Laptop and equipment handed over' } // An Admin fills in the laptop details
];
const STEP_ORDER = new Map(ONBOARDING_STEPS.map((step, index) => [step.key, index]));

// Removed from the onboarding checklist
const RETIRED_ONBOARDING_ITEMS = ['Work accounts created', 'Introduced to the team'];

const newId = "md5(random()::text || clock_timestamp()::text)";

async function ensureOnboardingStepSchema(prisma) {
  const [{ found }] = await prisma.$queryRawUnsafe(`
    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'employee_checklist_items' AND column_name = 'step_key'
    ) AS found`);
  await prisma.$executeRawUnsafe('ALTER TABLE public.employee_checklist_items ADD COLUMN IF NOT EXISTS step_key TEXT');
  await prisma.$executeRawUnsafe('ALTER TABLE public.employee_checklist_items ADD COLUMN IF NOT EXISTS details JSONB');
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS public.onboarding_photos (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      data BYTEA NOT NULL,
      created_at TIMESTAMP(3) NOT NULL DEFAULT NOW()
    )`);
  await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS onboarding_photos_user_id_idx ON public.onboarding_photos (user_id)');
  // Only this server may read the photos, not Supabase's public API
  await prisma.$executeRawUnsafe('ALTER TABLE public.onboarding_photos ENABLE ROW LEVEL SECURITY');
  // Once only, when the column is added: later changes to the template in Setup are left alone
  if (!found) await migrateOnboardingSteps(prisma);
  // Checklists that were already open when these steps were introduced. The fixed id stops two servers adding one twice.
  for (const { key, title } of ONBOARDING_STEPS.filter(s => ['personal', 'history'].includes(s.key))) {
    await prisma.$executeRawUnsafe(
      `INSERT INTO public.employee_checklist_items (id, user_id, process, title, position, is_done, step_key)
       SELECT $1::text || '-' || p.user_id, p.user_id, 'onboarding', $2::text, $3::int, false, $1::text
       FROM public.employee_profiles p
       WHERE p.lifecycle = 'Onboarding'
         AND EXISTS (SELECT 1 FROM public.employee_checklist_items c WHERE c.user_id = p.user_id AND c.process = 'onboarding')
         AND NOT EXISTS (SELECT 1 FROM public.employee_checklist_items c WHERE c.user_id = p.user_id AND c.process = 'onboarding' AND c.step_key = $1::text)
       ON CONFLICT (id) DO NOTHING`,
      key, title, STEP_ORDER.get(key)
    );
  }
}

// The steps used to be ordinary checklist items with the same titles, copied from the template
async function migrateOnboardingSteps(prisma) {
  const lower = (titles) => titles.map(t => t.toLowerCase());
  for (const { key, title } of ONBOARDING_STEPS) {
    await prisma.$executeRawUnsafe(
      `UPDATE public.employee_checklist_items SET step_key = $1
       WHERE process = 'onboarding' AND step_key IS NULL AND lower(title) = $2`,
      key, title.toLowerCase()
    );
  }
  // Open checklists lose the retired items, if not done already. Finished ones are kept as a record.
  await prisma.$executeRawUnsafe(
    `DELETE FROM public.employee_checklist_items c USING public.employee_profiles p
     WHERE c.user_id = p.user_id AND p.lifecycle = 'Onboarding' AND c.process = 'onboarding'
       AND c.step_key IS NULL AND NOT c.is_done AND lower(c.title) = ANY($1::text[])`,
    lower(RETIRED_ONBOARDING_ITEMS)
  );
  // Open checklists get the steps they are missing, such as the policies agreement
  for (const { key, title } of ONBOARDING_STEPS) {
    await prisma.$executeRawUnsafe(
      `INSERT INTO public.employee_checklist_items (id, user_id, process, title, position, is_done, step_key)
       SELECT ${newId}, p.user_id, 'onboarding', $2, $3, false, $1
       FROM public.employee_profiles p
       WHERE p.lifecycle = 'Onboarding'
         AND NOT EXISTS (
           SELECT 1 FROM public.employee_checklist_items c
           WHERE c.user_id = p.user_id AND c.process = 'onboarding' AND c.step_key = $1
         )`,
      key, title, STEP_ORDER.get(key)
    );
  }
  // The template keeps only the ordinary items
  await prisma.$executeRawUnsafe(
    `DELETE FROM public.employee_list_items WHERE kind = 'onboarding' AND lower(name) = ANY($1::text[])`,
    lower([...ONBOARDING_STEPS.map(s => s.title), 'Laptop and equipment handed over', ...RETIRED_ONBOARDING_ITEMS])
  );
}

// Steps first, in their order, then the ordinary items in theirs
const sortChecklist = (items) => [...items].sort((a, b) =>
  (a.stepKey ? STEP_ORDER.get(a.stepKey) ?? 50 : 100) - (b.stepKey ? STEP_ORDER.get(b.stepKey) ?? 50 : 100) || a.position - b.position);

module.exports = { ONBOARDING_STEPS, ensureOnboardingStepSchema, migrateOnboardingSteps, sortChecklist };
