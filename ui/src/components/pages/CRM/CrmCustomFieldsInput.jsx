import React from 'react';

export default function CrmCustomFieldsInput({ fields = [], values = {}, onChange }) {
  if (!fields || fields.length === 0) return null;

  const handleFieldChange = (key, val) => {
    onChange({
      ...(values || {}),
      [key]: val
    });
  };

  return (
    <>
      {fields.map((field) => {
        const val = values?.[field.fieldKey] ?? '';
        const options = (field.options || '')
          .split(',')
          .map((o) => o.trim())
          .filter(Boolean);

        return (
          <div key={field.id} className="crm-form-field">
            <label className="crm-field-label">
              {field.label}
              {field.isRequired ? ' *' : ''}
            </label>
            {field.fieldType === 'Select' ? (
              <select
                className="crm-select"
                value={val}
                required={Boolean(field.isRequired)}
                onChange={(e) => handleFieldChange(field.fieldKey, e.target.value)}
              >
                <option value="">-- Select --</option>
                {options.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type={
                  field.fieldType === 'Number'
                    ? 'number'
                    : field.fieldType === 'Date'
                      ? 'date'
                      : field.fieldType === 'Email'
                        ? 'email'
                        : 'text'
                }
                className="crm-input"
                value={val}
                required={Boolean(field.isRequired)}
                onChange={(e) => handleFieldChange(field.fieldKey, e.target.value)}
              />
            )}
          </div>
        );
      })}
    </>
  );
}
