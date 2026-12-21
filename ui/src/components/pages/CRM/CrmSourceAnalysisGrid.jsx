import React from 'react';
import './CrmModule.css';

export default function CrmSourceAnalysisGrid({
  items = [],
  totalCount = 0,
  selectedSource = null,
  onSelectSource = null,
  emptyMessage = 'No lead source data recorded yet.'
}) {
  if (!items || items.length === 0) {
    return (
      <div style={{ color: '#94a3b8', fontSize: '12.5px', textAlign: 'center', padding: '0.85rem 0' }}>
        {emptyMessage}
      </div>
    );
  }

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(215px, 1fr))',
        gap: '0.75rem'
      }}
    >
      {items.map((item) => {
        const pct =
          item.percentage !== undefined
            ? item.percentage
            : item.sharePct !== undefined
              ? item.sharePct
              : Math.round((item.count / Math.max(1, totalCount)) * 100);
        const converted = item.convertedCount !== undefined ? item.convertedCount : item.converted || 0;
        const convRate =
          item.conversionRate !== undefined
            ? item.conversionRate
            : item.convPct !== undefined
              ? item.convPct
              : item.count > 0
                ? Math.round((converted / item.count) * 100)
                : 0;
        const active = Boolean(onSelectSource && selectedSource === item.source);

        return (
          <div
            key={item.source}
            onClick={onSelectSource ? () => onSelectSource(item.source) : undefined}
            style={{
              padding: '0.75rem 0.9rem',
              borderRadius: '10px',
              cursor: onSelectSource ? 'pointer' : 'default',
              border: `1px solid ${active ? '#2563eb' : '#e2e8f0'}`,
              background: active ? '#eff6ff' : '#f8fafc',
              transition: 'border-color 0.15s'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
              <strong style={{ fontSize: '12.5px', color: '#0f172a' }}>{item.source}</strong>
              <span className="crm-pill-badge">{pct}%</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginTop: '0.35rem' }}>
              <span style={{ fontSize: '20px', fontWeight: 800, color: '#1d4ed8' }}>{item.count}</span>
              <span style={{ fontSize: '11px', color: '#475569' }}>
                {converted} converted ({convRate}%)
              </span>
            </div>
            <div className="crm-stage-track" style={{ marginTop: '0.4rem' }}>
              <div className="crm-stage-fill" style={{ width: `${pct}%` }} />
            </div>
            {item.pipelineValue > 0 && (
              <div style={{ fontSize: '11px', color: '#047857', fontWeight: 600, marginTop: '0.35rem' }}>
                Pipeline: {item.pipelineValue.toLocaleString()}
              </div>
            )}
            {Array.isArray(item.sampleDetails) && item.sampleDetails.length > 0 && (
              <div
                style={{
                  fontSize: '10.5px',
                  color: '#64748b',
                  marginTop: '0.25rem',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis'
                }}
                title={item.sampleDetails.join(', ')}
              >
                {item.sampleDetails.join(', ')}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
