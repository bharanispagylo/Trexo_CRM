const crypto = require('crypto');
const jwt = require('jsonwebtoken');

// Leave assignment ledger: named accrual rules, per-employee rule + accrual window, and an
// append-only history of every leave credit. An employee's earned leave for a year is the sum
// of that year's history entries, so the history always reconciles with the balance.

const CASUAL = 'Casual Leave';
const SICK = 'Sick Leave';
const LEAVE_TYPES = [CASUAL, SICK];
const EARNED_ENTRY_TYPES = ['Accrual', 'Reversal', 'Manual'];
const MAX_RATE_PER_MONTH = 31;
const MAX_MANUAL_DAYS = 365;

const roundDays = (value) => Math.round((Number(value) || 0) * 100) / 100;

const isValidDateKey = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

const displayName = (user) =>
  user.fullName || `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.email || 'Employee';

async function ensureLeaveAssignmentSchema(prisma) {
  await prisma.$executeRawUnsafe(`ALTER TABLE public.leave_settings ADD COLUMN IF NOT EXISTS ledger_start_year INTEGER`);
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS public.leave_accrual_rules (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      casual_per_month DOUBLE PRECISION NOT NULL DEFAULT 0,
      sick_per_month DOUBLE PRECISION NOT NULL DEFAULT 0,
      created_at TIMESTAMP(3) NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP(3) NOT NULL DEFAULT NOW()
    )`);
  await prisma.$executeRawUnsafe(
    `CREATE UNIQUE INDEX IF NOT EXISTS leave_accrual_rules_name_ci ON public.leave_accrual_rules (LOWER(name))`
  );
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS public.leave_rule_assignments (
      user_id TEXT PRIMARY KEY,
      rule_id TEXT REFERENCES public.leave_accrual_rules(id) ON DELETE RESTRICT ON UPDATE CASCADE,
      accrual_start_date TEXT,
      accrual_end_date TEXT,
      updated_at TIMESTAMP(3) NOT NULL DEFAULT NOW()
    )`);
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS public.leave_assignment_history (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      source TEXT NOT NULL,
      entry_type TEXT NOT NULL,
      leave_type TEXT,
      days DOUBLE PRECISION NOT NULL DEFAULT 0,
      year INTEGER NOT NULL,
      period TEXT,
      rule_id TEXT,
      rule_name TEXT,
      effective_date TEXT NOT NULL,
      remarks TEXT,
      assigned_by_id TEXT,
      assigned_by TEXT NOT NULL,
      created_at TIMESTAMP(3) NOT NULL DEFAULT NOW()
    )`);
  await prisma.$executeRawUnsafe(
    `CREATE INDEX IF NOT EXISTS leave_assignment_history_user_id_year_idx ON public.leave_assignment_history (user_id, year)`
  );

  // One-time move from the single global policy to rules: the old rates become "Standard Accrual",
  // assigned to every existing employee with the dates that applied to them until now. Runs in one
  // transaction and is guarded by ledger_start_year, so it never repeats.
  const settings = await prisma.leaveSettings.findUnique({ where: { id: 'default' } });
  if (!settings || settings.ledgerStartYear) return;
  await prisma.$transaction([
    prisma.$executeRawUnsafe(`
      INSERT INTO public.leave_accrual_rules (id, name, casual_per_month, sick_per_month)
      SELECT 'rule_standard', 'Standard Accrual', casual_per_month, sick_per_month
      FROM public.leave_settings WHERE id = 'default' AND ledger_start_year IS NULL
      ON CONFLICT DO NOTHING`),
    prisma.$executeRawUnsafe(`
      INSERT INTO public.leave_rule_assignments (user_id, rule_id, accrual_start_date, accrual_end_date)
      SELECT u.id::text, 'rule_standard',
        GREATEST(
          COALESCE(
            (SELECT b.join_date FROM public.leave_balances b
             WHERE b.user_id = u.id::text AND b.join_date <> '' ORDER BY b.year DESC LIMIT 1),
            TO_CHAR(u.created_at, 'YYYY-MM-DD')
          ),
          COALESCE(s.accrual_start_date, '')
        ),
        NULLIF(s.accrual_end_date, '')
      FROM public.users u CROSS JOIN public.leave_settings s
      WHERE s.id = 'default' AND s.ledger_start_year IS NULL
      ON CONFLICT DO NOTHING`),
    prisma.$executeRaw`
      UPDATE public.leave_settings SET ledger_start_year = ${new Date().getFullYear()}
      WHERE id = 'default' AND ledger_start_year IS NULL`
  ]);
}

async function getLedgerStartYear(prisma) {
  const settings = await prisma.leaveSettings.findUnique({ where: { id: 'default' } });
  return settings?.ledgerStartYear || new Date().getFullYear();
}

// Months ('YYYY-MM') of targetYear inside the employee's window that have already begun.
// The months containing the start and end dates both count in full.
function getEligiblePeriods(assignment, targetYear, now) {
  const start = (assignment.accrualStartDate || '').slice(0, 7);
  if (!start) return [];
  const end = (assignment.accrualEndDate || '').slice(0, 7);
  const current = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const periods = [];
  for (let month = 1; month <= 12; month += 1) {
    const period = `${targetYear}-${String(month).padStart(2, '0')}`;
    if (period >= start && period <= current && (!end || period <= end)) periods.push(period);
  }
  return periods;
}

// userId -> the employee's rule, rates and accrual dates
async function getAssignmentsByUser(prisma) {
  const assignments = await prisma.leaveRuleAssignment.findMany({ include: { rule: true } });
  return new Map(assignments.map(a => [a.userId, {
    ruleId: a.ruleId || '',
    ruleName: a.rule?.name || '',
    accrualStartDate: a.accrualStartDate || '',
    accrualEndDate: a.accrualEndDate || '',
    casualPerMonth: a.rule?.casualPerMonth ?? 0,
    sickPerMonth: a.rule?.sickPerMonth ?? 0
  }]));
}

/**
 * Posts any automatic credits still due for targetYear, then returns each employee's earned days
 * and assignment. A month already credited is never re-rated when a rule changes; if the
 * employee's dates change so that it falls outside the window, a reversal entry is added instead.
 *
 * Entry ids are derived from employee + type + month + sequence, so two servers running this at
 * the same time cannot credit the same month twice.
 *
 * `frozen` is true for years before the ledger existed: their stored earned days must be kept.
 */
async function postAutoAccruals(prisma, users, targetYear, now = new Date()) {
  const ledgerStartYear = await getLedgerStartYear(prisma);
  const assignmentsByUser = await getAssignmentsByUser(prisma);
  if (targetYear < ledgerStartYear) return { frozen: true, earnedByUser: new Map(), assignmentsByUser };

  const loadEntries = () => prisma.leaveAssignmentHistory.findMany({
    where: { year: targetYear, entryType: { in: EARNED_ENTRY_TYPES } },
    select: { userId: true, leaveType: true, days: true, period: true, source: true }
  });
  let entries = await loadEntries();

  const posted = new Map(); // "user|type|period" -> { count, net }
  for (const e of entries) {
    if (e.source !== 'Auto') continue;
    const key = `${e.userId}|${e.leaveType}|${e.period}`;
    const current = posted.get(key) || { count: 0, net: 0 };
    posted.set(key, { count: current.count + 1, net: roundDays(current.net + e.days) });
  }

  const usersById = new Map(users.map(u => [u.id, u]));
  const due = [];
  for (const [userId, assignment] of assignmentsByUser) {
    const user = usersById.get(userId);
    if (!user) continue;
    const eligible = new Set(getEligiblePeriods(assignment, targetYear, now));
    for (let month = 1; month <= 12; month += 1) {
      const period = `${targetYear}-${String(month).padStart(2, '0')}`;
      for (const leaveType of LEAVE_TYPES) {
        const { count, net } = posted.get(`${user.id}|${leaveType}|${period}`) || { count: 0, net: 0 };
        const rate = roundDays(leaveType === CASUAL ? assignment.casualPerMonth : assignment.sickPerMonth);
        let entry = null;
        if (eligible.has(period) && net === 0 && rate > 0) {
          entry = { entryType: 'Accrual', days: rate, remarks: 'Monthly accrual' };
        } else if (!eligible.has(period) && net !== 0) {
          entry = { entryType: 'Reversal', days: -net, remarks: 'Month is outside the updated accrual dates' };
        }
        if (!entry) continue;
        due.push({
          id: `auto_${user.id}_${leaveType === CASUAL ? 'CL' : 'SL'}_${period}_${count}`,
          userId: user.id,
          userName: displayName(user),
          source: 'Auto',
          leaveType,
          year: targetYear,
          period,
          ruleId: assignment.ruleId || null,
          ruleName: assignment.ruleName || null,
          effectiveDate: `${period}-01`,
          assignedBy: 'System',
          ...entry
        });
      }
    }
  }
  if (due.length > 0) {
    await prisma.leaveAssignmentHistory.createMany({ data: due, skipDuplicates: true });
    entries = await loadEntries();
  }

  const earnedByUser = new Map();
  for (const e of entries) {
    const earned = earnedByUser.get(e.userId) || { casual: 0, sick: 0 };
    if (e.leaveType === CASUAL) earned.casual = roundDays(earned.casual + e.days);
    else if (e.leaveType === SICK) earned.sick = roundDays(earned.sick + e.days);
    earnedByUser.set(e.userId, earned);
  }
  return { frozen: false, earnedByUser, assignmentsByUser };
}

// Records an admin action. Entries with a type outside EARNED_ENTRY_TYPES are informational and
// do not count towards earned leave (bring-forward is stored on the balance itself).
async function recordManualEntry(prisma, { user, admin, ...entry }) {
  return prisma.leaveAssignmentHistory.create({
    data: {
      id: crypto.randomUUID(),
      userId: user.id,
      userName: displayName(user),
      source: 'Manual',
      assignedById: admin.id,
      assignedBy: displayName(admin),
      ...entry
    }
  });
}

function createLeaveAuth(prisma, JWT_SECRET) {
  const requireUser = async (req, res, next) => {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required. Please sign in again.' });
    }
    let payload;
    try {
      payload = jwt.verify(authHeader.slice(7).trim(), JWT_SECRET);
    } catch (_) {
      return res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
    }
    try {
      const user = payload?.userId ? await prisma.user.findUnique({ where: { id: payload.userId } }) : null;
      if (!user || user.status !== 'Active') {
        return res.status(403).json({ error: 'Your account is not active.' });
      }
      req.leaveUser = user;
      req.isLeaveAdmin = (user.role || '').toLowerCase() === 'admin';
      next();
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  };
  const requireAdmin = (req, res, next) => requireUser(req, res, () => {
    if (!req.isLeaveAdmin) return res.status(403).json({ error: 'Only active Admins can manage leave assignments.' });
    next();
  });
  return { requireUser, requireAdmin };
}

/**
 * @param deps.refreshBalances  () => posts this month's accruals if that has not happened yet
 * @param deps.resyncFromYear   (year) => recalculates balances from that year to now and returns the current year's
 */
function registerLeaveAssignmentRoutes(app, prisma, { requireUser, requireAdmin, ensureSchema, refreshBalances, resyncFromYear }) {
  const handle = (fn) => async (req, res) => {
    try {
      await ensureSchema();
      await fn(req, res);
    } catch (error) {
      if (error.code === 'P2002') return res.status(409).json({ error: 'A rule with this name already exists.' });
      res.status(500).json({ error: error.message });
    }
  };

  const parseRule = (body) => {
    const name = String(body?.name || '').trim().replace(/\s+/g, ' ');
    const casualPerMonth = Number(body?.casualPerMonth);
    const sickPerMonth = Number(body?.sickPerMonth);
    if (!name || name.length > 80) return { error: 'Enter a rule name of up to 80 characters.' };
    if ([casualPerMonth, sickPerMonth].some(rate => !Number.isFinite(rate) || rate < 0 || rate > MAX_RATE_PER_MONTH)) {
      return { error: `Monthly rates must be between 0 and ${MAX_RATE_PER_MONTH} days.` };
    }
    return { data: { name, casualPerMonth: roundDays(casualPerMonth), sickPerMonth: roundDays(sickPerMonth) } };
  };

  const findDuplicateRule = (name, exceptId) => prisma.leaveAccrualRule.findFirst({
    where: { name: { equals: name, mode: 'insensitive' }, ...(exceptId && { id: { not: exceptId } }) }
  });

  app.get('/api/leaves/accrual-rules', requireAdmin, handle(async (req, res) => {
    const rules = await prisma.leaveAccrualRule.findMany({
      orderBy: { name: 'asc' },
      include: { _count: { select: { assignments: true } } }
    });
    res.json(rules.map(({ _count, ...rule }) => ({ ...rule, employeeCount: _count.assignments })));
  }));

  app.post('/api/leaves/accrual-rules', requireAdmin, handle(async (req, res) => {
    const { data, error } = parseRule(req.body);
    if (error) return res.status(400).json({ error });
    if (await findDuplicateRule(data.name)) return res.status(409).json({ error: 'A rule with this name already exists.' });
    res.status(201).json(await prisma.leaveAccrualRule.create({ data }));
  }));

  app.put('/api/leaves/accrual-rules/:id', requireAdmin, handle(async (req, res) => {
    const { id } = req.params;
    const { data, error } = parseRule(req.body);
    if (error) return res.status(400).json({ error });
    if (!(await prisma.leaveAccrualRule.findUnique({ where: { id } }))) {
      return res.status(404).json({ error: 'Accrual rule not found.' });
    }
    if (await findDuplicateRule(data.name, id)) return res.status(409).json({ error: 'A rule with this name already exists.' });
    // Credit months already due at the old rate before the new one takes effect
    await refreshBalances();
    const updated = await prisma.leaveAccrualRule.update({ where: { id }, data });
    await resyncFromYear(new Date().getFullYear());
    res.json(updated);
  }));

  app.delete('/api/leaves/accrual-rules/:id', requireAdmin, handle(async (req, res) => {
    const { id } = req.params;
    const rule = await prisma.leaveAccrualRule.findUnique({
      where: { id },
      include: { _count: { select: { assignments: true } } }
    });
    if (!rule) return res.status(404).json({ error: 'Accrual rule not found.' });
    if (rule._count.assignments > 0) {
      return res.status(409).json({ error: `"${rule.name}" is assigned to ${rule._count.assignments} employee(s). Move them to another rule first.` });
    }
    await prisma.leaveAccrualRule.delete({ where: { id } });
    res.json({ success: true });
  }));

  app.put('/api/leaves/employee-assignments/:userId', requireAdmin, handle(async (req, res) => {
    const { userId } = req.params;
    const ruleId = String(req.body?.ruleId || '') || null;
    const accrualStartDate = String(req.body?.accrualStartDate || '') || null;
    const accrualEndDate = String(req.body?.accrualEndDate || '') || null;

    const [user, rule, previous] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId } }),
      ruleId ? prisma.leaveAccrualRule.findUnique({ where: { id: ruleId } }) : null,
      prisma.leaveRuleAssignment.findUnique({ where: { userId } })
    ]);
    if (!user) return res.status(404).json({ error: 'Employee not found.' });
    if (ruleId && !rule) return res.status(400).json({ error: 'The selected accrual rule no longer exists.' });
    if (!accrualStartDate || !isValidDateKey(accrualStartDate)) {
      return res.status(400).json({ error: 'Enter a valid accrual start date.' });
    }
    if (accrualEndDate && (!isValidDateKey(accrualEndDate) || accrualEndDate < accrualStartDate)) {
      return res.status(400).json({ error: 'The accrual end date must be valid and on or after the start date.' });
    }

    const changed = !previous || previous.ruleId !== ruleId ||
      previous.accrualStartDate !== accrualStartDate || previous.accrualEndDate !== accrualEndDate;
    if (changed) {
      // Credit months already due under the old rule before the new one takes effect
      await refreshBalances();
      const data = { ruleId, accrualStartDate, accrualEndDate };
      await prisma.leaveRuleAssignment.upsert({ where: { userId }, create: { userId, ...data }, update: data });
      const now = new Date();
      await recordManualEntry(prisma, {
        user,
        admin: req.leaveUser,
        entryType: 'Rule Change',
        year: now.getFullYear(),
        ruleId,
        ruleName: rule?.name || null,
        effectiveDate: accrualStartDate,
        remarks: `${rule ? `Assigned rule "${rule.name}"` : 'Removed accrual rule'}; accrual dates ${accrualStartDate} to ${accrualEndDate || 'no end date'}`
      });
    }
    const balances = await resyncFromYear(await getLedgerStartYear(prisma));
    res.json(balances.find(b => b.userId === userId) || null);
  }));

  app.post('/api/leaves/manual-assignments', requireAdmin, handle(async (req, res) => {
    const userId = String(req.body?.userId || '');
    const leaveType = String(req.body?.leaveType || '');
    const days = roundDays(req.body?.days);
    const effectiveDate = String(req.body?.effectiveDate || '');
    const remarks = String(req.body?.remarks || '').trim().slice(0, 500);

    const user = userId ? await prisma.user.findUnique({ where: { id: userId } }) : null;
    if (!user) return res.status(404).json({ error: 'Employee not found.' });
    if (!LEAVE_TYPES.includes(leaveType)) return res.status(400).json({ error: 'Choose Casual Leave or Sick Leave.' });
    if (days === 0 || Math.abs(days) > MAX_MANUAL_DAYS) {
      return res.status(400).json({ error: `Days must be non-zero and no more than ${MAX_MANUAL_DAYS}.` });
    }
    if (!isValidDateKey(effectiveDate)) return res.status(400).json({ error: 'Enter a valid effective date.' });
    const year = Number(effectiveDate.slice(0, 4));
    const currentYear = new Date().getFullYear();
    const ledgerStartYear = await getLedgerStartYear(prisma);
    if (year < ledgerStartYear || year > currentYear) {
      return res.status(400).json({
        error: ledgerStartYear === currentYear
          ? `The effective date must be in ${currentYear}.`
          : `The effective date must be between ${ledgerStartYear} and ${currentYear}.`
      });
    }

    if (days < 0) {
      const current = (await resyncFromYear(year)).find(b => b.userId === userId);
      const available = (leaveType === CASUAL ? current?.casualLeave?.balance : current?.medicalLeave?.balance) ?? 0;
      if (available + days < 0) {
        return res.status(400).json({ error: `Cannot deduct ${-days} day(s). ${displayName(user)} has ${available} ${leaveType} day(s) available.` });
      }
    }

    const entry = await recordManualEntry(prisma, {
      user,
      admin: req.leaveUser,
      entryType: 'Manual',
      leaveType,
      days,
      year,
      effectiveDate,
      remarks: remarks || null
    });
    const balances = await resyncFromYear(year);
    res.status(201).json({ entry, balance: balances.find(b => b.userId === userId) || null });
  }));

  // Admins can read everyone's history; other employees only ever get their own
  app.get('/api/leaves/assignment-history', requireUser, handle(async (req, res) => {
    await refreshBalances();
    const requestedUserId = String(req.query.userId || '');
    const userId = req.isLeaveAdmin ? requestedUserId : req.leaveUser.id;
    const year = parseInt(req.query.year, 10);
    res.json(await prisma.leaveAssignmentHistory.findMany({
      where: { ...(userId && { userId }), ...(year && { year }) },
      orderBy: [{ createdAt: 'desc' }, { effectiveDate: 'desc' }, { userName: 'asc' }, { leaveType: 'asc' }]
    }));
  }));
}

module.exports = {
  ensureLeaveAssignmentSchema,
  postAutoAccruals,
  recordManualEntry,
  createLeaveAuth,
  getLedgerStartYear,
  getAssignmentsByUser,
  registerLeaveAssignmentRoutes
};
