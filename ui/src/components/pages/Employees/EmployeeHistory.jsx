import React from 'react';
import { EditableTab, FieldInputs, FieldValues } from './employeeShared';

// Education, job experience and training. The server checks the same rules (see api/employeeHistory.js).

const formatMonth = (value) => {
  const date = new Date(`${value}-01T00:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
};
const formatAmount = (value) => (Number.isFinite(Number(value)) ? Number(value).toLocaleString('en-IN') : value);

const YEAR = { inputMode: 'numeric', maxLength: 4, pattern: '[0-9]{4}', title: 'Four digits, such as 2020', placeholder: 'YYYY' };
// Safari and Firefox show a month field as plain text, so it says what to type
const MONTH = { type: 'month', pattern: '[0-9]{4}-(0[1-9]|1[0-2])', title: 'Year and month, such as 2020-06', placeholder: 'YYYY-MM', format: formatMonth };
const AMOUNT = { type: 'number', min: 0, step: 'any', format: formatAmount };
const onlyIfFilled = (name) => (row) => Boolean(row[name]); // Details that only older records have

const SCHOOL_FIELDS = [
  { name: 'institution', label: 'School', maxLength: 150 },
  { name: 'year', label: 'Year of completion', ...YEAR },
  { name: 'grade', label: 'Percentage / CGPA', maxLength: 20 }
];
const COLLEGE_FIELDS = [
  { name: 'degree', label: 'Degree', maxLength: 150, placeholder: 'Such as B.Tech or MBA' },
  { name: 'institution', label: 'College / University', maxLength: 150 },
  { name: 'from', label: 'From (year)', ...YEAR },
  { name: 'to', label: 'To (year)', ...YEAR }
];

// once: a single entry whose fields are always shown. level: the education entries that belong here.
const SECTIONS = [
  { list: 'education', level: '10th Grade', title: '10th Grade', once: true, always: true, fields: SCHOOL_FIELDS },
  { list: 'education', level: '12th Grade', title: '12th Grade', once: true, fields: SCHOOL_FIELDS },
  { list: 'education', level: 'Graduation', title: 'Graduation', addLabel: '+ Add graduation', fields: COLLEGE_FIELDS },
  { list: 'education', level: 'Post Graduation', title: 'Post Graduation', addLabel: '+ Add post graduation', fields: COLLEGE_FIELDS },
  {
    list: 'education', level: '', title: 'Other education', old: true, // Added before the levels above existed
    fields: [
      { name: 'degree', label: 'Degree or course', maxLength: 150 }, { name: 'institution', label: 'Institution', maxLength: 150 },
      { name: 'year', label: 'Year of passing', maxLength: 10 }, { name: 'grade', label: 'Grade or %', maxLength: 20 }
    ]
  },
  {
    list: 'experience', title: 'Job Experience', addLabel: '+ Add employment',
    fields: [
      { name: 'company', label: 'Company', maxLength: 150 },
      { name: 'from', label: 'From (month and year)', ...MONTH }, { name: 'to', label: 'To (month and year)', ...MONTH },
      { name: 'joiningSalary', label: 'Joining salary (per year)', ...AMOUNT }, { name: 'exitSalary', label: 'Salary at exit (per year)', ...AMOUNT },
      { name: 'title', label: 'Job title', maxLength: 150, optional: true, showIf: onlyIfFilled('title') },
      { name: 'description', label: 'Responsibilities', type: 'textarea', wide: true, maxLength: 1000, optional: true, showIf: onlyIfFilled('description') }
    ]
  },
  {
    list: 'training', title: 'Training', addLabel: '+ Add training',
    fields: [
      { name: 'institute', label: 'Institute', maxLength: 150 }, { name: 'course', label: 'Course', maxLength: 150 },
      { name: 'from', label: 'From (month and year)', ...MONTH }, { name: 'to', label: 'To (month and year)', ...MONTH }
    ]
  }
];

const MAX_ROWS = 20; // In each list, as on the server

function Section({ section, all, editing, requireAll, onChange }) {
  const { level, fields, once, always, old, title, addLabel } = section;
  const blank = level ? { level } : {};
  // Rows keep their place in the whole list, because all education levels share one
  const rows = all.map((row, index) => ({ row, index })).filter(({ row }) => level === undefined || (row.level || '') === level);
  if (old && !rows.length) return null;
  if (editing && once && !rows.length) rows.push({ row: blank, index: all.length });

  const inputsFor = (row) => {
    const started = fields.some(f => row[f.name]);
    const required = requireAll && !old && (!once || always || started);
    return fields.map(({ optional, ...field }) => ({ ...field, required: required && !optional }));
  };
  const setField = (index, row, name, value) => {
    const next = [...all];
    next[index] = { ...row, [name]: value };
    onChange(next);
  };

  return (
    <section className="emp-card emp-section">
      <h3>{title}</h3>
      {editing && requireAll && once && !always && <p className="emp-hint">Leave this empty if it does not apply to you.</p>}
      {rows.length === 0 && <p className="emp-hint">Nothing added yet.</p>}
      {rows.map(({ row, index }) => (
        <div key={once ? 'once' : index} className="emp-history-row">
          {editing
            ? <FieldInputs fields={inputsFor(row)} values={row} idPrefix={`${section.list}-${once ? level : index}`} onChange={(name, value) => setField(index, row, name, value)} />
            : <FieldValues fields={fields} values={row} />}
          {editing && !once && <button type="button" className="emp-link emp-link-danger" onClick={() => onChange(all.filter((_, i) => i !== index))}>Remove</button>}
        </div>
      ))}
      {editing && addLabel && all.length < MAX_ROWS && <button type="button" className="emp-btn" onClick={() => onChange([...all, blank])}>{addLabel}</button>}
    </section>
  );
}

// isOwn: a new employee filling in their own details, who must complete every entry they add
export default function EmployeeHistory({ employee, isOwn, canEdit, onSave }) {
  const initial = { education: employee.education || [], experience: employee.experience || [], training: employee.training || [] };
  return (
    <>
      {isOwn && canEdit && <p className="emp-policy-note">Press Edit to add your details. 10th Grade is needed; add the rest if they apply to you. You can change them until your onboarding is finished.</p>}
      <EditableTab canEdit={canEdit} initial={initial} onSave={onSave}>
        {(draft, change) => SECTIONS.map(section => (
          <Section
            key={section.title} section={section} all={(draft || initial)[section.list]} editing={Boolean(draft)} requireAll={isOwn}
            onChange={next => change(section.list, next)}
          />
        ))}
      </EditableTab>
    </>
  );
}
