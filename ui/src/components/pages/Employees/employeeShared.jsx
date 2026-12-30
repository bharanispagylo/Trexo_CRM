import React, { useState } from 'react';
import { useAlert } from '../../../context/AlertContext';

// Keep in step with isAdmin in api/employees.js, which is what actually enforces access
export const isAdminUser = (user) => (user?.role || '').trim().toLowerCase() === 'admin';

export const formatDate = (value) => {
  if (!value) return '';
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

// Pending: signed up and waiting for approval. Inactive: cannot sign in, without having gone through an exit.
export const getStatus = ({ lifecycle, accountStatus }) => {
  if (lifecycle !== 'Active' || accountStatus === 'Active') return lifecycle;
  return accountStatus === 'Pending' ? 'Pending' : 'Inactive';
};

export function StatusBadge({ status }) {
  return <span className={`emp-badge emp-badge-${status.toLowerCase().replace(/\s+/g, '-')}`}>{status}</span>;
}

export function Avatar({ employee, large }) {
  const className = `emp-avatar${large ? ' emp-avatar-large' : ''}`;
  return employee.photo
    ? <img className={className} src={employee.photo} alt="" />
    : <span className={className} aria-hidden="true">{(employee.name || '?').charAt(0).toUpperCase()}</span>;
}

// Checkboxes for picking weekdays, kept in week order. At least one is needed.
function DayInputs({ id, label, options, value, onChange }) {
  const selected = Array.isArray(value) ? value : [];
  return (
    <div className="emp-field emp-field-wide" role="group" aria-labelledby={id}>
      <span id={id} className="emp-days-label">{label} *</span>
      <div className="emp-days">
        {options.map(day => (
          <label key={day}>
            <input
              type="checkbox" checked={selected.includes(day)} required={!selected.length}
              onChange={e => onChange(options.filter(d => (d === day ? e.target.checked : selected.includes(d))))}
            />
            {day}
          </label>
        ))}
      </div>
    </div>
  );
}

const toOption = (option) => (typeof option === 'string' ? { value: option, label: option } : option);

/**
 * A grid of labelled inputs.
 * fields: [{ name, label, type?, options?, required?, wide?, ...input attributes }]
 * type 'days' is a set of weekday checkboxes. showIf(values) hides a field that does not apply.
 * format(value) changes how a value is shown when it is not being edited.
 * An option list keeps the current value even if it is no longer on the list.
 */
export function FieldInputs({ fields, values, onChange, idPrefix = 'emp' }) {
  return (
    <div className="emp-grid">
      {fields.filter(f => !f.showIf || f.showIf(values)).map(({ name, label, type = 'text', options, wide, showIf, format, ...input }) => {
        const id = `${idPrefix}-${name}`;
        if (type === 'days') return <DayInputs key={name} id={id} label={label} options={options} value={values[name]} onChange={days => onChange(name, days)} />;
        const value = values[name] ?? '';
        const common = { id, value, className: 'emp-input', onChange: e => onChange(name, e.target.value), ...input };
        const choices = options?.map(toOption);
        return (
          <div key={name} className={`emp-field${wide ? ' emp-field-wide' : ''}`}>
            <label htmlFor={id}>{label}{input.required && ' *'}</label>
            {choices ? (
              <select {...common}>
                <option value="">Select</option>
                {value && !choices.some(o => o.value === value) && <option value={value}>{value}</option>}
                {choices.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            ) : type === 'textarea' ? <textarea rows={3} {...common} /> : <input type={type} {...common} />}
          </div>
        );
      })}
    </div>
  );
}

export function FieldValues({ fields, values }) {
  return (
    <dl className="emp-grid">
      {fields.filter(f => !f.showIf || f.showIf(values)).map(({ name, label, type, options, wide, format }) => {
        const raw = Array.isArray(values[name]) ? values[name].join(', ') : values[name];
        const option = options?.find(o => typeof o === 'object' && o.value === raw);
        return (
          <div key={name} className={`emp-field${wide ? ' emp-field-wide' : ''}`}>
            <dt>{label}</dt>
            <dd>{(type === 'date' ? formatDate(raw) : format && raw ? format(raw) : option?.label || raw) || '—'}</dd>
          </div>
        );
      })}
    </dl>
  );
}

// Shows its content read-only, and switches to a form when Edit is pressed
export function EditableTab({ canEdit, initial, onSave, children }) {
  const { alert } = useAlert();
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave(draft);
      setDraft(null);
      alert('Details saved.', 'success');
    } catch (error) {
      alert(error.message, 'error', 'Not Saved');
    } finally {
      setSaving(false);
    }
  };

  if (!draft) {
    return (
      <>
        {canEdit && <div className="emp-tab-actions"><button type="button" className="emp-btn" onClick={() => setDraft(initial)}>Edit</button></div>}
        {children(null)}
      </>
    );
  }
  return (
    <form onSubmit={handleSubmit}>
      {children(draft, (name, value) => setDraft(prev => ({ ...prev, [name]: value })))}
      <div className="emp-form-actions">
        <button type="button" className="emp-btn" onClick={() => setDraft(null)} disabled={saving}>Cancel</button>
        <button type="submit" className="emp-btn emp-btn-primary" disabled={saving}>{saving ? 'Saving...' : 'Save'}</button>
      </div>
    </form>
  );
}

const GENDERS = ['Female', 'Male', 'Other', 'Prefer not to say'];
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

export const PERSONAL_SECTIONS = [
  {
    title: 'Personal details',
    fields: [
      { name: 'dateOfBirth', label: 'Date of birth', type: 'date' },
      { name: 'gender', label: 'Gender', options: GENDERS },
      { name: 'bloodGroup', label: 'Blood group', options: BLOOD_GROUPS },
      { name: 'phone', label: 'Phone', type: 'tel', maxLength: 20 },
      { name: 'personalEmail', label: 'Personal email', type: 'email', maxLength: 150 }
    ]
  },
  {
    title: 'Address',
    fields: [
      { name: 'street', label: 'Street address', wide: true, maxLength: 200 },
      { name: 'city', label: 'City', maxLength: 80 },
      { name: 'state', label: 'State', maxLength: 80 },
      { name: 'pincode', label: 'Pincode', maxLength: 12 },
      { name: 'country', label: 'Country', maxLength: 80 }
    ]
  },
  {
    title: 'Emergency contact',
    fields: [
      { name: 'emergencyName', label: 'Name', maxLength: 100 },
      { name: 'emergencyRelation', label: 'Relationship', maxLength: 50 },
      { name: 'emergencyPhone', label: 'Phone', type: 'tel', maxLength: 20 }
    ]
  }
];

// people: directory rows; excludeId: the employee being edited
export const getJobFields = (lists, people, excludeId) => [
  { name: 'joinDate', label: 'Join date', type: 'date', required: true },
  { name: 'departmentId', label: 'Department', options: lists.department.map(d => ({ value: d.id, label: d.name })) },
  { name: 'designation', label: 'Designation', options: lists.designation.map(d => d.name) },
  {
    name: 'managerId',
    label: 'Reports to',
    options: people
      .filter(p => p.id !== excludeId && ['Active', 'Onboarding'].includes(getStatus(p)))
      .map(p => ({ value: p.id, label: p.name }))
  },
  { name: 'employmentType', label: 'Employment type', options: lists.employmentTypes },
  { name: 'workLocation', label: 'Work location', maxLength: 120 },
  { name: 'probationEndDate', label: 'Probation ends', type: 'date' },
  { name: 'workMode', label: 'Work mode', options: lists.workModes },
  { name: 'officeDays', label: 'Days in the office', type: 'days', options: lists.officeDays, wide: true, showIf: values => values.workMode === 'Hybrid' }
];
