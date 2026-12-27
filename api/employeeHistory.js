// Education, employment and training, filled in by a new employee during onboarding.
//
//   education:  [{ level: '10th Grade' | '12th Grade', institution, year, grade }
//              | { level: 'Graduation' | 'Post Graduation', degree, institution, from, to }] years, YYYY
//   experience: [{ company, from, to, joiningSalary, exitSalary }]                         months, YYYY-MM
//   training:   [{ institute, course, from, to }]                                          months, YYYY-MM
//
// Records from before this format are kept: education without a level (degree, institution, year, grade),
// and experience with a job title and description.

const TENTH = '10th Grade';
const SCHOOL = { fields: { institution: 'school', year: 'year of completion', grade: 'percentage or CGPA' }, years: ['year'] };
const COLLEGE = { fields: { degree: 'degree', institution: 'college or university', from: 'from year', to: 'to year' }, years: ['from', 'to'] };
const LEVELS = { [TENTH]: SCHOOL, '12th Grade': SCHOOL, Graduation: COLLEGE, 'Post Graduation': COLLEGE };
const ONCE = [TENTH, '12th Grade'];
const OLD_EDUCATION = { fields: { degree: 'degree', institution: 'institution', year: 'year', grade: 'grade' }, optional: ['degree', 'institution', 'year', 'grade'] };
const EMPLOYMENT = {
  fields: { company: 'company', from: 'from month', to: 'to month', joiningSalary: 'joining salary', exitSalary: 'salary at exit', title: 'job title', description: 'responsibilities' },
  months: ['from', 'to'], amounts: ['joiningSalary', 'exitSalary'], optional: ['title', 'description']
};
const TRAINING = { fields: { institute: 'institute', course: 'course', from: 'from month', to: 'to month' }, months: ['from', 'to'] };

const MAX_ROWS = 20;
const MAX_LENGTHS = { description: 1000, grade: 20 };
const MIN_YEAR = 1940;

class HistoryError extends Error {}

const text = (value) => String(value ?? '').trim();

// Returns the cleaned row, or null when nothing was filled in
function parseRow(row, label, { fields, years = [], months = [], amounts = [], optional = [] }, requireAll) {
  const clean = {};
  for (const name of Object.keys(fields)) {
    const value = text(row?.[name]);
    const max = MAX_LENGTHS[name] || 150;
    if (value.length > max) throw new HistoryError(`${label}: the ${fields[name]} can be up to ${max} characters.`);
    if (value) clean[name] = value;
  }
  if (!Object.keys(clean).length) return null;
  const maxYear = new Date().getFullYear() + 10; // Courses that are still going on
  const isYear = (value) => /^\d{4}$/.test(value) && Number(value) >= MIN_YEAR && Number(value) <= maxYear;
  for (const name of Object.keys(fields)) {
    const value = clean[name];
    if (!value) {
      if (requireAll && !optional.includes(name)) throw new HistoryError(`${label}: enter the ${fields[name]}.`);
      continue;
    }
    if (years.includes(name) && !isYear(value)) throw new HistoryError(`${label}: enter the ${fields[name]} as four digits, such as 2020.`);
    if (months.includes(name) && !(/^\d{4}-(0[1-9]|1[0-2])$/.test(value) && isYear(value.slice(0, 4)))) {
      throw new HistoryError(`${label}: enter the ${fields[name]} as YYYY-MM, such as 2020-06.`);
    }
    if (amounts.includes(name) && !/^\d{1,12}(\.\d{1,2})?$/.test(value)) throw new HistoryError(`${label}: enter the ${fields[name]} as a number.`);
  }
  if ((years.length || months.length) && clean.from && clean.to && clean.from > clean.to) throw new HistoryError(`${label}: "From" must be before "To".`);
  return clean;
}

function parseRows(rows, name, parse) {
  if (!Array.isArray(rows) || rows.length > MAX_ROWS) throw new HistoryError(`Enter up to ${MAX_ROWS} ${name} entries.`);
  return rows.map(parse).filter(Boolean);
}

// Only the lists present in the body are returned. requireAll: every detail of an entry must be filled in.
function parseHistory(body, { requireAll }) {
  const data = {};
  if (body?.education !== undefined) {
    data.education = parseRows(body.education, 'education', row => {
      const level = text(row?.level);
      if (!level) return parseRow(row, 'Other education', OLD_EDUCATION, false);
      if (!Object.hasOwn(LEVELS, level)) throw new HistoryError('Choose a valid education level.');
      const clean = parseRow(row, level, LEVELS[level], requireAll);
      return clean && { level, ...clean };
    });
    for (const level of ONCE) {
      if (data.education.filter(row => row.level === level).length > 1) throw new HistoryError(`Enter ${level} only once.`);
    }
    if (requireAll && !data.education.some(row => row.level === TENTH)) throw new HistoryError(`Enter your ${TENTH} details.`);
  }
  if (body?.experience !== undefined) data.experience = parseRows(body.experience, 'job experience', row => parseRow(row, 'Job experience', EMPLOYMENT, requireAll));
  if (body?.training !== undefined) data.training = parseRows(body.training, 'training', row => parseRow(row, 'Training', TRAINING, requireAll));
  return data;
}

// For the onboarding checklist. Only 10th Grade is needed, because the rest does not apply to everyone.
function historyProgress({ education, experience, training }) {
  const levels = Object.keys(LEVELS).filter(level => (education || []).some(row => row.level === level));
  if (!levels.includes(TENTH)) return { isDone: false, detail: `Waiting for at least the ${TENTH} details` };
  const count = (rows, name) => (rows?.length ? [`${rows.length} ${name}${rows.length === 1 ? '' : 's'}`] : []);
  return { isDone: true, detail: `Added: ${[...levels, ...count(experience, 'job'), ...count(training, 'training course')].join(', ')}` };
}

module.exports = { parseHistory, historyProgress, HistoryError };
