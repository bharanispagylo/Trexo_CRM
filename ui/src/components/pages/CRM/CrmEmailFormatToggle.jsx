import React from 'react';

export default function CrmEmailFormatToggle({ value, onChange }) {
  const pillStyle = (active, activeColor) => ({
    border: 'none',
    cursor: 'pointer',
    padding: '0.2rem 0.6rem',
    fontSize: '11.5px',
    fontWeight: 600,
    borderRadius: '4px',
    background: active ? '#ffffff' : 'transparent',
    color: active ? activeColor : '#64748b',
    boxShadow: active ? '0 1px 2px rgba(0,0,0,0.08)' : 'none'
  });

  return (
    <div style={{ display: 'inline-flex', background: '#f1f5f9', padding: '2px', borderRadius: '6px', gap: '2px' }}>
      <button type="button" onClick={() => onChange('text')} style={pillStyle(value === 'text', '#0f172a')}>
        Plain Text
      </button>
      <button type="button" onClick={() => onChange('html')} style={pillStyle(value === 'html', '#2563eb')}>
        HTML
      </button>
    </div>
  );
}
