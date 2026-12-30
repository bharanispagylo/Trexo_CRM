const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { COMP_OFF, EXPIRY_MONTHS, getExpiry, summarizeCompOff, getAvailableFor, getExpiryWarnings } = require('./compOff');

// Leave assignment ledger: named accrual rules, per-employee rule + accrual window, and an
// append-only history of every leave credit. An employee's earned leave for a year is the sum
// of that year's history entries, so the history always reconciles with the balance.

const CASUAL = 'Casual Leave';
const SICK = 'Sick Leave';
const LEAVE_TYPES = [CASUAL, SICK]; // Types that accrue monthly
const EARNED_ENTRY_TYPES = ['Accrual', 'Reversal', 'Manual'];
const DEFAULT_RULE = { id: 'rule_standard', name: 'Standard Accrual' }; // Given to every new employee
const MAX_RATE_PER_MONTH = 31;
const MAX_MANUAL_DAYS = 365;
const MAX_CARRYOVER_DAYS = 365;

const roundDays = (value) => Math.round((Number(value) || 0) * 100) / 100;

const isValidDateKey = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

// Comp-off expiry depends on the exact day, so it follows the office's date rather than the server's
const todayKey = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(new Date());

// The first day of the month after a date (YYYY-MM-DD)
const nextMonthStart = (dateKey) => {
  const [year, month] = dateKey.slice(0, 7).split('-').map(Number);
  return month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`;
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
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS public.leave_carryover_limits (
      year INTEGER PRIMARY KEY,
      max_days DOUBLE PRECISION,
      updated_by TEXT,
      updated_at TIMESTAMP(3) NOT NULL DEFAULT NOW()
    )`);
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS public.comp_off_requests (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      work_date TEXT NOT NULL,
      days DOUBLE PRECISION NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending',
      rejection_reason TEXT,
      action_by TEXT,
      action_date TIMESTAMP(3),
      created_at TIMESTAMP(3) NOT NULL DEFAULT NOW()
    )`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS comp_off_requests_user_id_idx ON public.comp_off_requests (user_id)`);
  // One open or approved request per employee and date worked
  await prisma.$executeRawUnsafe(
    `CREATE UNIQUE INDEX IF NOT EXISTS comp_off_requests_one_per_day ON public.comp_off_requests (user_id, work_date) WHERE status <> 'Rejected'`
  );

  // One-time move from the single global policy to rules: the old rates become "Standard Accrual",
  // assigned to every existing employee with the dates that applied to them until now. Runs in one
  // transaction and is guarded by ledger_start_year, so it never repeats.
  const settings = await prisma.leaveSettings.findUnique({ where: { id: 'default' } });
  if (!settings || settings.ledgerStartYear) return;
  await prisma.$transaction([
    prisma.$executeRawUnsafe(`
      INSERT INTO public.leave_accrual_rules (id, name, casual_per_month, sick_per_month)
      SELECT '${DEFAULT_RULE.id}', '${DEFAULT_RULE.name}', casual_per_month, sick_per_month
      FROM public.leave_settings WHERE id = 'default' AND ledger_start_year IS NULL
      ON CONFLICT DO NOTHING`),
    prisma.$executeRawUnsafe(`
      INSERT INTO public.leave_rule_assignments (user_id, rule_id, accrual_start_date, accrual_end_date)
      SELECT u.id::text, '${DEFAULT_RULE.id}',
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

// Returns (year) => the most days an employee may carry into that year, or null for no limit.
// A limit stays in force for later years until another one is set.
async function getCarryoverLimits(prisma) {
  const limits = await prisma.leaveCarryoverLimit.findMany({ orderBy: { year: 'desc' } });
  return (year) => limits.find(l => l.year <= year)?.maxDays ?? null;
}

// Comp-off credits, corrections and leave for one employee, or for everyone
async function loadCompOffRecords(prisma, userId) {
  const where = userId ? { userId } : {};
  const [entries, requests, limitFor, balances] = await Promise.all([
    prisma.leaveAssignmentHistory.findMany({
      where: { ...where, entryType: 'Manual', leaveType: COMP_OFF },
      select: { userId: true, days: true, effectiveDate: true }
    }),
    prisma.leaveRequest.findMany({
      where: { ...where, status: { in: ['Approved', 'Pending'] }, leaveType: { contains: 'comp', mode: 'insensitive' } },
      select: { userId: true, startDate: true, endDate: true, totalDays: true, status: true }
    }),
    getCarryoverLimits(prisma),
    prisma.leaveBalance.findMany({ where, select: { userId: true, year: true, casualBf: true, medicalBf: true } })
  ]);
  const carriedByUserYear = new Map(balances.map(b => [`${b.userId}|${b.year}`, b.casualBf + b.medicalBf]));
  const toUsage = (r) => ({ start: r.startDate, end: r.endDate || r.startDate, days: r.totalDays });

  return (id) => {
    const own = entries.filter(e => e.userId === id);
    const ownRequests = requests.filter(r => r.userId === id);
    return {
      credits: own.filter(e => e.days > 0).map(e => ({ date: e.effectiveDate, days: e.days })),
      corrections: own.filter(e => e.days < 0).map(e => ({ start: e.effectiveDate, end: e.effectiveDate, days: -e.days })),
      approved: ownRequests.filter(r => r.status === 'Approved').map(toUsage),
      nextYearLimit: (year) => limitFor(year + 1),
      pending: ownRequests.filter(r => r.status === 'Pending').map(toUsage),
      // Comp-off may use whatever casual and sick leave left of the limit
      carryRoom: (year) => {
        const limit = limitFor(year);
        return limit === null ? Infinity : Math.max(0, limit - (carriedByUserYear.get(`${id}|${year}`) || 0));
      }
    };
  };
}

// Adds the comp-off figures, and this year's expiry warnings, to balance rows. Worked out on every
// read, because days expire daily. Pass userId when the rows are for one employee.
async function withCompOff(prisma, balances, year, userId) {
  const recordsFor = await loadCompOffRecords(prisma, userId);
  const today = todayKey();
  return balances.map(balance => {
    const { credits, corrections, approved, carryRoom, nextYearLimit } = recordsFor(balance.userId);
    return {
      ...balance,
      compOff: summarizeCompOff({ credits, corrections, leaves: approved, carryRoom, year, today }),
      expiryWarnings: year !== Number(today.slice(0, 4)) ? [] : getExpiryWarnings({
        casual: balance.casualLeave.balance,
        sick: balance.medicalLeave.balance,
        credits,
        usages: [...approved, ...corrections],
        carryRoom,
        limit: nextYearLimit(year),
        today
      })
    };
  });
}

// One employee's leave for this year, with every entry ever made in their leave history
async function getLeaveRecord(prisma, userId) {
  const year = Number(todayKey().slice(0, 4));
  const [row, history] = await Promise.all([
    prisma.leaveBalance.findUnique({ where: { userId_year: { userId, year } } }),
    prisma.leaveAssignmentHistory.findMany({ where: { userId }, orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }] })
  ]);
  const summarize = (leaveType, bf = 0, earned = 0, used = 0) => {
    const accrued = roundDays(history
      .filter(e => e.year === year && e.source === 'Auto' && e.leaveType === leaveType)
      .reduce((total, e) => total + e.days, 0));
    const total = roundDays(bf + earned);
    return { carriedOver: bf, accrued, manual: roundDays(earned - accrued), total, used, balance: roundDays(Math.max(0, total - used)) };
  };
  const casualLeave = summarize(CASUAL, row?.casualBf, row?.casualEarn, row?.casualUsed);
  const medicalLeave = summarize(SICK, row?.medicalBf, row?.medicalEarn, row?.medicalUsed);
  const [{ compOff, expiryWarnings }] = await withCompOff(prisma, [{ userId, casualLeave, medicalLeave }], year, userId);
  // Every comp-off earned so far this year, including days that were used or have expired since
  const today = todayKey();
  const compOffAccrued = roundDays(history
    .filter(e => e.entryType === 'Manual' && e.leaveType === COMP_OFF && e.days > 0 && e.effectiveDate.startsWith(`${year}-`) && e.effectiveDate <= today)
    .reduce((total, e) => total + e.days, 0));
  return { year, casualLeave, medicalLeave, compOff: { ...compOff, accrued: compOffAccrued }, expiryWarnings, history };
}

// The id survives a rename; the name covers a database where an Admin had already made a rule with that name
async function getDefaultRule(prisma) {
  return await prisma.leaveAccrualRule.findUnique({ where: { id: DEFAULT_RULE.id } }) ||
    prisma.leaveAccrualRule.findFirst({ where: { name: { equals: DEFAULT_RULE.name, mode: 'insensitive' } } });
}

/**
 * Gives a new employee an accrual rule. Does nothing if an Admin has already set one up for them.
 * Leave accrues from the first day of the month after they join; an Admin adds the joining month's leave by hand.
 * @param ruleId     the rule an Admin chose, or empty for the default rule
 * @param startDate  their join date, YYYY-MM-DD (today if empty)
 * @param actor      who added or approved the employee
 * @returns whether a rule was assigned
 */
async function assignInitialRule(prisma, { user, ruleId, startDate, actor }) {
  const rule = ruleId
    ? await prisma.leaveAccrualRule.findUnique({ where: { id: ruleId } })
    : await getDefaultRule(prisma);
  if (!rule) return false;
  const joinDate = isValidDateKey(startDate || '') ? startDate : todayKey();
  const accrualStartDate = nextMonthStart(joinDate);
  const { count } = await prisma.leaveRuleAssignment.createMany({
    data: [{ userId: user.id, ruleId: rule.id, accrualStartDate }],
    skipDuplicates: true
  });
  if (count === 0) return false;
  await recordManualEntry(prisma, {
    user,
    admin: actor,
    entryType: 'Rule Change',
    year: Number(todayKey().slice(0, 4)),
    ruleId: rule.id,
    ruleName: rule.name,
    effectiveDate: accrualStartDate,
    remarks: `${ruleId ? 'Assigned' : 'Assigned by default:'} rule "${rule.name}" for a new employee who joined on ${joinDate}, accruing from ${accrualStartDate}. Leave for the joining month is added by hand.`
  });
  return true;
}

// Puts each expiry warning in the employee's notifications once. There is no scheduled job, so this
// runs when they open the app. The id is derived from the warning, so it is never repeated and stays read.
const EXPIRY_NOTICE_TITLE = 'Leave expiring soon';
async function syncExpiryNotifications(prisma, userId, warnings) {
  const notices = warnings.map(({ leaveType, days, date, reason }) => {
    const hash = crypto.createHash('sha256').update(`leave-expiry|${userId}|${leaveType}|${date}|${reason}`).digest('hex');
    return {
      id: `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`,
      message: `Use ${days} ${days === 1 ? 'day' : 'days'} of ${leaveType === SICK ? 'Medical Leave' : leaveType} by ${date.split('-').reverse().join('-')}${reason === 'carryover' ? '. This is over the year-end carry-over limit' : ''}.`
    };
  });
  // Leave that has since been used or has expired no longer needs a notice
  await prisma.notification.deleteMany({ where: { userId, title: EXPIRY_NOTICE_TITLE, id: { notIn: notices.map(n => n.id) } } });
  await prisma.notification.createMany({ data: notices.map(n => ({ ...n, userId, title: EXPIRY_NOTICE_TITLE })), skipDuplicates: true });
  for (const { id, message } of notices) {
    await prisma.notification.updateMany({ where: { id, message: { not: message } }, data: { message } });
  }
}

// How many of the requested days the employee's comp-offs can cover on those dates
async function getCompOffAvailable(prisma, userId, usage) {
  const { credits, corrections, approved, pending, carryRoom } = (await loadCompOffRecords(prisma, userId))(userId);
  return getAvailableFor({ credits, usages: [...approved, ...pending, ...corrections], carryRoom, usage });
}

// Same rule as the Holiday Calendar: Sundays and listed holidays are off, unless marked as a working day
async function isNonWorkingDay(prisma, dateKey) {
  const entry = await prisma.holiday.findFirst({ where: { date: dateKey } });
  if (entry?.isWorkingDay) return false;
  if (entry && entry.isLeave !== false) return true;
  return new Date(`${dateKey}T00:00:00Z`).getUTCDay() === 0;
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
 * @param deps.refreshYear      (year) => recalculates that year, which may be a future one, and every later year up to now
 */
function registerLeaveAssignmentRoutes(app, prisma, { requireUser, requireAdmin, ensureSchema, refreshBalances, resyncFromYear, refreshYear }) {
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
    const [rules, defaultRule] = await Promise.all([
      prisma.leaveAccrualRule.findMany({
        orderBy: { name: 'asc' },
        include: { _count: { select: { assignments: true } } }
      }),
      getDefaultRule(prisma)
    ]);
    res.json(rules.map(({ _count, ...rule }) => ({ ...rule, employeeCount: _count.assignments, isDefault: rule.id === defaultRule?.id })));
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
    if (rule.id === (await getDefaultRule(prisma))?.id) {
      return res.status(409).json({ error: `"${rule.name}" is given to new employees, so it cannot be deleted.` });
    }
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

  // The limit for this year and the next, for the Leave Assignment and Policy pages
  app.get('/api/leaves/carryover-limits', requireUser, handle(async (req, res) => {
    const limitFor = await getCarryoverLimits(prisma);
    const currentYear = Number(todayKey().slice(0, 4));
    res.json([currentYear, currentYear + 1].map(year => ({ year, maxDays: limitFor(year) })));
  }));

  app.put('/api/leaves/carryover-limits/:year', requireAdmin, handle(async (req, res) => {
    const year = Number(req.params.year);
    const currentYear = Number(todayKey().slice(0, 4));
    if (![currentYear, currentYear + 1].includes(year)) {
      return res.status(400).json({ error: `The limit can be set for ${currentYear} or ${currentYear + 1}.` });
    }
    const value = req.body?.maxDays;
    const maxDays = value === null || value === '' ? null : roundDays(value);
    if (value === undefined || (maxDays !== null && (!Number.isFinite(Number(value)) || maxDays < 0 || maxDays > MAX_CARRYOVER_DAYS))) {
      return res.status(400).json({ error: `Enter a limit between 0 and ${MAX_CARRYOVER_DAYS} days, or leave it empty for no limit.` });
    }
    // Changing this year's limit must not change next year's, if that was already set
    const data = { maxDays, updatedBy: displayName(req.leaveUser) };
    await prisma.leaveCarryoverLimit.upsert({ where: { year }, create: { year, ...data }, update: data });
    await refreshYear(year);
    res.json({ year, maxDays });
  }));

  // The signed-in user's own warnings. The app calls this when it opens, so it also updates their notifications.
  app.get('/api/leaves/expiry-warnings', requireUser, handle(async (req, res) => {
    await refreshBalances();
    const { expiryWarnings } = await getLeaveRecord(prisma, req.leaveUser.id);
    await syncExpiryNotifications(prisma, req.leaveUser.id, expiryWarnings);
    res.json(expiryWarnings);
  }));

  const withExpiry = (request) => ({ ...request, expires: getExpiry(request.workDate) });

  // Admins see everyone's comp-off requests; other employees only ever get their own
  app.get('/api/leaves/comp-off-requests', requireUser, handle(async (req, res) => {
    const requests = await prisma.compOffRequest.findMany({
      where: req.isLeaveAdmin ? {} : { userId: req.leaveUser.id },
      orderBy: { createdAt: 'desc' }
    });
    res.json(requests.map(withExpiry));
  }));

  // Always for the signed-in user, whoever the request body names
  app.post('/api/leaves/comp-off-requests', requireUser, handle(async (req, res) => {
    const workDate = String(req.body?.workDate || '');
    const days = Number(req.body?.days);
    const reason = String(req.body?.reason || '').trim().slice(0, 500);
    if (!isValidDateKey(workDate)) return res.status(400).json({ error: 'Enter the date you worked.' });
    if (workDate > todayKey()) return res.status(400).json({ error: 'The date worked cannot be in the future.' });
    if (getExpiry(workDate) < todayKey()) {
      return res.status(400).json({ error: `Comp-offs expire after ${EXPIRY_MONTHS} months, so one for that date has already expired.` });
    }
    if (!(await isNonWorkingDay(prisma, workDate))) {
      return res.status(400).json({ error: 'That date is a working day. Comp-off can only be requested for a Sunday or a holiday in the Holiday Calendar.' });
    }
    if (![0.5, 1].includes(days)) return res.status(400).json({ error: 'Choose a full day or a half day.' });
    if (!reason) return res.status(400).json({ error: 'Describe the work you did.' });
    try {
      const request = await prisma.compOffRequest.create({
        data: { userId: req.leaveUser.id, userName: displayName(req.leaveUser), workDate, days, reason }
      });
      res.status(201).json(withExpiry(request));
    } catch (error) {
      if (error.code !== 'P2002') throw error;
      res.status(409).json({ error: 'You already have a comp-off request for that date.' });
    }
  }));

  app.put('/api/leaves/comp-off-requests/:id/status', requireAdmin, handle(async (req, res) => {
    const { id } = req.params;
    const status = req.body?.status;
    if (!['Approved', 'Rejected'].includes(status)) return res.status(400).json({ error: 'Choose Approve or Reject.' });
    const request = await prisma.compOffRequest.findUnique({ where: { id } });
    if (!request) return res.status(404).json({ error: 'Comp-off request not found. It may have been cancelled.' });
    const isApproved = status === 'Approved';
    const expiry = getExpiry(request.workDate);
    if (isApproved && expiry < todayKey()) {
      return res.status(400).json({ error: `This comp-off expired after ${expiry.split('-').reverse().join('-')}, so it can only be rejected.` });
    }

    // The status change and the credit succeed or fail together, and only one Admin's decision counts
    const updated = await prisma.$transaction(async (tx) => {
      const { count } = await tx.compOffRequest.updateMany({
        where: { id, status: 'Pending' },
        data: {
          status,
          rejectionReason: isApproved ? null : String(req.body?.rejectionReason || '').trim().slice(0, 500) || null,
          actionBy: displayName(req.leaveUser),
          actionDate: new Date()
        }
      });
      if (count === 0) return null;
      if (isApproved) {
        await recordManualEntry(tx, {
          user: { id: request.userId, fullName: request.userName },
          admin: req.leaveUser,
          entryType: 'Manual',
          leaveType: COMP_OFF,
          days: request.days,
          year: Number(request.workDate.slice(0, 4)),
          effectiveDate: request.workDate,
          remarks: `Approved request: ${request.reason}. Expires after ${expiry.split('-').reverse().join('-')}`
        });
      }
      return tx.compOffRequest.findUnique({ where: { id } });
    });
    if (!updated) return res.status(409).json({ error: 'This request has already been approved, rejected or cancelled.' });
    res.json(withExpiry(updated));
  }));

  // Employees can cancel their own request until it is reviewed
  app.delete('/api/leaves/comp-off-requests/:id', requireUser, handle(async (req, res) => {
    const { count } = await prisma.compOffRequest.deleteMany({
      where: { id: req.params.id, userId: req.leaveUser.id, status: 'Pending' }
    });
    if (count === 0) return res.status(409).json({ error: 'Only your own pending requests can be cancelled.' });
    res.json({ success: true });
  }));

  app.post('/api/leaves/manual-assignments', requireAdmin, handle(async (req, res) => {
    const userId = String(req.body?.userId || '');
    const leaveType = String(req.body?.leaveType || '');
    const days = roundDays(req.body?.days);
    const effectiveDate = String(req.body?.effectiveDate || '');
    const isCompOff = leaveType === COMP_OFF;
    const remarks = String(req.body?.remarks || '').trim().slice(0, 500);

    const user = userId ? await prisma.user.findUnique({ where: { id: userId } }) : null;
    if (!user) return res.status(404).json({ error: 'Employee not found.' });
    if (!isCompOff && !LEAVE_TYPES.includes(leaveType)) return res.status(400).json({ error: 'Choose Casual, Sick or Comp-Off Leave.' });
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

    if (isCompOff && days > 0) {
      return res.status(400).json({ error: 'Comp-off days are added by approving the employee\'s comp-off request.' });
    } else if (isCompOff) {
      const available = await getCompOffAvailable(prisma, userId, { start: effectiveDate, end: effectiveDate, days: -days });
      if (available < -days) {
        return res.status(400).json({ error: `Cannot deduct ${-days} day(s). ${displayName(user)} has ${available} Comp-Off day(s) available on that date.` });
      }
    } else if (days < 0) {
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
  nextMonthStart,
  getCarryoverLimits,
  withCompOff,
  getLeaveRecord,
  assignInitialRule,
  getCompOffAvailable,
  ensureLeaveAssignmentSchema,
  postAutoAccruals,
  recordManualEntry,
  createLeaveAuth,
  getLedgerStartYear,
  getAssignmentsByUser,
  registerLeaveAssignmentRoutes
};
