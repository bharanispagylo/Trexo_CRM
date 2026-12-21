import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../../../api/client';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import './CrmModule.css';

export default function CrmCampaignReports({ isActive = true, onNavigate }) {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadReports = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.get('/crm/campaign-reports');
      setReport(res);
    } catch (err) {
      console.error('Failed to load campaign reports:', err);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReports(false);
  }, [loadReports]);

  useAutoRefresh(() => loadReports(true), isActive, ['/crm']);

  if (loading && !report) {
    return <div className="loading-screen">Loading Campaign Analytics...</div>;
  }

  const summary = report?.summary || {
    totalCampaigns: 0,
    sentCampaigns: 0,
    totalRecipients: 0,
    totalSent: 0,
    totalFailed: 0,
    totalOpened: 0,
    deliveryRate: 0,
    openRate: 0
  };
  const campaigns = report?.campaigns || [];
  const recentEvents = report?.recentEvents || [];

  return (
    <div className="crm-module-page page-container">
      <div className="crm-page-toolbar">
        <div>
          <h2 className="crm-page-heading">Campaign Analytics & Reports</h2>
          <p className="crm-page-subheading">
            Real-time delivery rates, opens, failures, and recipient activity logs across every CRM email campaign.
          </p>
        </div>
        <div className="crm-toolbar-right">
          <button type="button" className="crm-btn-primary" onClick={() => onNavigate('crm-campaigns')}>
            Manage Campaigns →
          </button>
        </div>
      </div>

      <div className="crm-kpi-grid">
        <div className="crm-kpi-card">
          <span className="crm-kpi-label">Total Campaigns</span>
          <span className="crm-kpi-value">{summary.totalCampaigns}</span>
          <span className="crm-kpi-meta">{summary.sentCampaigns} completed</span>
        </div>
        <div className="crm-kpi-card">
          <span className="crm-kpi-label">Emails Delivered</span>
          <span className="crm-kpi-value">{summary.totalSent}</span>
          <span className="crm-kpi-meta">{summary.deliveryRate}% delivery rate</span>
        </div>
        <div className="crm-kpi-card">
          <span className="crm-kpi-label">Tracked Opens</span>
          <span className="crm-kpi-value">{summary.totalOpened}</span>
          <span className="crm-kpi-meta">{summary.openRate}% open rate</span>
        </div>
        <div className="crm-kpi-card">
          <span className="crm-kpi-label">Failed / Bounced</span>
          <span className="crm-kpi-value">{summary.totalFailed}</span>
          <span className="crm-kpi-meta">Across {summary.totalRecipients} targeted</span>
        </div>
      </div>

      <div className="crm-card" style={{ marginBottom: '1.25rem' }}>
        <div className="crm-card-header">
          <h3 className="crm-card-title">Per-Campaign Breakdown</h3>
        </div>
        <div className="crm-table-scroll">
          <table className="crm-table">
            <thead>
              <tr>
                <th>Campaign</th>
                <th>Audience</th>
                <th>Sent</th>
                <th>Opened</th>
                <th>Failed</th>
                <th>Delivery Rate</th>
              </tr>
            </thead>
            <tbody>
              {campaigns.length === 0 ? (
                <tr>
                  <td colSpan="6" style={{ textAlign: 'center', padding: '2rem', color: '#94a3b8' }}>
                    No campaigns recorded yet.
                  </td>
                </tr>
              ) : (
                campaigns.map((c) => {
                  const rate = c.totalRecipients > 0 ? Math.round((c.sentCount / c.totalRecipients) * 100) : 0;
                  return (
                    <tr key={c.id}>
                      <td>
                        <strong>{c.name}</strong>
                        <div style={{ fontSize: '11.5px', color: '#64748b' }}>{c.subject}</div>
                      </td>
                      <td>
                        {c.segmentRef?.name
                          ? `Segment: ${c.segmentRef.name}`
                          : c.listRef?.name
                            ? `List: ${c.listRef.name}`
                            : 'All Contacts'}
                      </td>
                      <td>{c.sentCount || 0}</td>
                      <td>{c.openedCount || 0}</td>
                      <td style={{ color: c.failedCount > 0 ? '#dc2626' : '#64748b' }}>{c.failedCount || 0}</td>
                      <td style={{ minWidth: '140px' }}>
                        <div style={{ fontSize: '11.5px', fontWeight: 600, marginBottom: '0.2rem' }}>{rate}%</div>
                        <div className="crm-stage-track">
                          <div className="crm-stage-fill" style={{ width: `${rate}%` }} />
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="crm-card">
        <div className="crm-card-header">
          <h3 className="crm-card-title">Recent Recipient Delivery Logs</h3>
        </div>
        <div className="crm-table-scroll">
          <table className="crm-table">
            <thead>
              <tr>
                <th>Campaign</th>
                <th>Recipient</th>
                <th>Status</th>
                <th>Timestamp</th>
              </tr>
            </thead>
            <tbody>
              {recentEvents.length === 0 ? (
                <tr>
                  <td colSpan="4" style={{ textAlign: 'center', padding: '2rem', color: '#94a3b8' }}>
                    Send a campaign to view delivery logs per recipient.
                  </td>
                </tr>
              ) : (
                recentEvents.map((ev) => {
                  const statusLabel = ev.eventType || ev.status || 'Sent';
                  return (
                  <tr key={ev.id}>
                    <td>{ev.campaignRef?.name || ev.campaign?.name || 'Campaign'}</td>
                    <td>
                      <strong>{ev.recipientName || ev.recipientEmail}</strong>
                      <div style={{ fontSize: '11px', color: '#64748b' }}>{ev.recipientEmail}</div>
                    </td>
                    <td>
                      <span
                        className={`crm-pill-badge ${
                          statusLabel === 'Opened' || statusLabel === 'Sent'
                            ? 'green'
                            : statusLabel === 'Failed'
                              ? 'red'
                              : 'amber'
                        }`}
                      >
                        {statusLabel}
                      </span>
                      {(ev.details || ev.errorMessage) && (
                        <div style={{ fontSize: '11px', color: statusLabel === 'Failed' ? '#dc2626' : '#64748b', marginTop: '2px' }}>
                          {ev.details || ev.errorMessage}
                        </div>
                      )}
                    </td>
                    <td>
                      {ev.createdAt
                        ? new Date(ev.createdAt).toLocaleString('en-GB', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit'
                          })
                        : '—'}
                    </td>
                  </tr>
                );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
