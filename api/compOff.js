// Comp-off date rules, with no database access.
//
// Each comp-off credit is its own lot: it can be used from the day worked until it expires, and the
// lot that expires first is used first. On 1 January the year-end carry-over limit may cut what is left.

const COMP_OFF = 'Comp-Off Leave';
const EXPIRY_MONTHS = 3;
const WARNING_MONTHS = 2; // Employees are warned this long before leave is lost

const round = (value) => Math.round((Number(value) || 0) * 100) / 100;
const sum = (items, field) => round(items.reduce((total, item) => total + item[field], 0));
const yearOf = (dateKey) => Number(dateKey.slice(0, 4));

// Same day some months later, or that month's last day, e.g. 2026-12-31 + 2 -> 2027-02-28
function addMonths(dateKey, months) {
  const [year, month, day] = dateKey.split('-').map(Number);
  const lastDayOfMonth = new Date(Date.UTC(year, month - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(day, lastDayOfMonth))).toISOString().slice(0, 10);
}

// The last day a comp-off earned on this day can be used
const getExpiry = (dateKey) => addMonths(dateKey, EXPIRY_MONTHS);

/**
 * Works out what is left of each credit.
 *
 * @param credits    [{ date, days }]
 * @param usages     [{ start, end, days }] leave taken or booked, and corrections. A lot must be valid for the whole period.
 * @param carryRoom  (year) => comp-off days that may be carried into that year (Infinity for no limit)
 * @param uptoYear   the last year whose 1 January limit has taken effect
 * @returns { lots, shortfall } shortfall is the days used that no credit could cover
 */
function applyUsages({ credits, usages, carryRoom, uptoYear }) {
  const lots = credits
    .map(({ date, days }) => ({ date, expires: getExpiry(date), left: days }))
    .sort((a, b) => a.expires.localeCompare(b.expires));
  let shortfall = 0;
  if (lots.length === 0) return { lots, shortfall: sum(usages, 'days') };

  let nextYear = Math.min(...lots.map(lot => yearOf(lot.date))) + 1;
  const applyLimitsUpTo = (year) => {
    for (; nextYear <= Math.min(year, uptoYear); nextYear += 1) {
      const newYear = `${nextYear}-01-01`;
      const carried = lots.filter(lot => lot.date < newYear && lot.expires >= newYear);
      let excess = sum(carried, 'left') - carryRoom(nextYear);
      for (const lot of carried) {
        if (excess <= 0) break;
        const cut = Math.min(lot.left, excess);
        lot.left = round(lot.left - cut);
        excess = round(excess - cut);
      }
    }
  };

  for (const { start, end, days } of [...usages].sort((a, b) => a.start.localeCompare(b.start))) {
    applyLimitsUpTo(yearOf(start));
    let needed = days;
    for (const lot of lots) {
      if (needed <= 0) break;
      if (lot.date > start || lot.expires < end) continue;
      const taken = Math.min(lot.left, needed);
      lot.left = round(lot.left - taken);
      needed = round(needed - taken);
    }
    shortfall = round(shortfall + needed);
  }
  applyLimitsUpTo(uptoYear);
  return { lots, shortfall };
}

/**
 * The comp-off figures shown for a year: total = used + balance, so days that expired are left out.
 * @param leaves       approved comp-off leave
 * @param corrections  days an Admin deducted, in the same shape
 */
function summarizeCompOff({ credits, leaves, corrections, carryRoom, year, today }) {
  const yearEnd = `${year}-12-31`;
  const currentYear = yearOf(today);
  const asOf = year < currentYear ? yearEnd : year > currentYear ? `${year}-01-01` : today;
  // For this year, leave already booked for next year counts as spent
  const inScope = (usage) => year >= currentYear || usage.start <= yearEnd;
  const { lots } = applyUsages({
    credits: credits.filter(c => c.date <= yearEnd),
    usages: [...leaves, ...corrections].filter(inScope),
    carryRoom,
    uptoYear: year
  });
  const open = lots.filter(lot => lot.left > 0 && lot.expires >= asOf);
  const used = sum(leaves.filter(l => yearOf(l.start) === year), 'days');
  const balance = sum(open, 'left');
  return {
    total: round(used + balance),
    used,
    balance,
    nextExpiry: open.length ? { date: open[0].expires, days: sum(open.filter(lot => lot.expires === open[0].expires), 'left') } : null
  };
}

// How many days of a new usage the credits can cover, without taking days other usages rely on
function getAvailableFor({ credits, usages, carryRoom, usage }) {
  const uptoYear = Math.max(...[...usages, usage].map(u => yearOf(u.start)));
  const before = applyUsages({ credits, usages, carryRoom, uptoYear }).shortfall;
  const after = applyUsages({ credits, usages: [...usages, usage], carryRoom, uptoYear }).shortfall;
  return round(Math.max(0, usage.days - (after - before)));
}

/**
 * Splits the year-end limit between casual and sick leave; comp-off gets what remains.
 * Days an Admin typed in (manual) are never cut, but they do use up the limit.
 * @param limit  days, or null for no limit
 */
function limitCarryOver({ casual, sick, limit }) {
  let room = limit === null ? Infinity : Math.max(0, limit - (casual.manual ? casual.days : 0) - (sick.manual ? sick.days : 0));
  const [casualBf, sickBf] = [casual, sick].map(({ days, manual }) => {
    if (manual) return round(days);
    const kept = round(Math.min(Math.max(0, days), room));
    room -= kept;
    return kept;
  });
  return { casualBf, sickBf };
}

/**
 * Leave the employee will lose within WARNING_MONTHS if they do not use it: comp-offs reaching their
 * expiry date, and days above the limit for the coming 1 January. Uses today's balances.
 * @param limit  the carry-over limit into next year, or null for no limit
 * @returns [{ leaveType, days, date, reason }] date is the last day to use them; reason is 'expiry' or 'carryover'
 */
function getExpiryWarnings({ casual, sick, credits, usages, carryRoom, limit, today }) {
  const year = yearOf(today);
  const yearEnd = `${year}-12-31`;
  const warnUntil = addMonths(today, WARNING_MONTHS);
  const { casualBf, sickBf } = limitCarryOver({ casual: { days: casual }, sick: { days: sick }, limit });
  const nextYearRoom = limit === null ? Infinity : Math.max(0, limit - casualBf - sickBf);

  const lotsAfter = (uptoYear) => applyUsages({
    credits, usages, uptoYear, carryRoom: y => (y === year + 1 ? nextYearRoom : carryRoom(y))
  }).lots;
  const lotsNow = lotsAfter(year);
  const lotsNextYear = lotsAfter(year + 1);

  const warnings = [
    { leaveType: 'Casual Leave', days: round(casual - casualBf), date: yearEnd, reason: 'carryover' },
    { leaveType: 'Sick Leave', days: round(sick - sickBf), date: yearEnd, reason: 'carryover' },
    { leaveType: COMP_OFF, days: round(sum(lotsNow, 'left') - sum(lotsNextYear, 'left')), date: yearEnd, reason: 'carryover' },
    ...lotsNextYear.map(lot => ({ leaveType: COMP_OFF, days: lot.left, date: lot.expires, reason: 'expiry' }))
  ];
  return warnings
    .filter(w => w.days > 0 && w.date >= today && w.date <= warnUntil)
    .sort((a, b) => a.date.localeCompare(b.date));
}

module.exports = { COMP_OFF, EXPIRY_MONTHS, getExpiry, summarizeCompOff, getAvailableFor, limitCarryOver, getExpiryWarnings };
