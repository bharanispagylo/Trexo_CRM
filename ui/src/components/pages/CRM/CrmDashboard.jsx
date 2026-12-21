import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../../../api/client';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import CrmSourceAnalysisGrid from './CrmSourceAnalysisGrid';
import './CrmModule.css';

export default function CrmDashboard({ isActive = true, onNavigate }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadDashboard = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.get('/crm/dashboard');
      setData(res);
    } catch (err) {
      console.error('Failed to load CRM dashboard:', err);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard(false);
  }, [loadDashboard]);

  useAutoRefresh(() => loadDashboard(true), isActive, ['/crm']);

  if (loading && !data) {
    return <div className="loading-screen">Loading CRM Dashboard...</div>;
  }

  const stats = data || {
    totalLeads: 0,
    totalContacts: 0,
    totalCompanies: 0,
    totalActivities: 0,
    newLeadsThisMonth: 0,
    opportunitiesCount: 0,
    totalPipelineValue: 0,
    emailCampaignStats: { totalCampaigns: 0, totalEmailsSent: 0, totalFailed: 0, openedCount: 0, clickedCount: 0 },
    leadsByStage: [],
    leadsBySource: [],
    recentActivities: [],
    upcomingFollowUps: []
  };
  const emailStats = stats.emailCampaignStats || {
    totalCampaigns: 0,
    totalEmailsSent: 0,
    totalFailed: 0,
    openedCount: 0,
    clickedCount: 0
  };

  const maxStageCount = Math.max(1, ...stats.leadsByStage.map((s) => s.count));

  return (
    <div className="crm-module-page page-container">
      <div className="crm-page-toolbar">
        <div>
          <h2 className="crm-page-heading">CRM Overview</h2>
          <p className="crm-page-subheading">
            Track leads, central contacts, companies, and sales follow-ups.
          </p>
        </div>
        <div className="crm-toolbar-right">
          <button type="button" className="crm-btn-secondary" onClick={() => onNavigate('crm-activities')}>
            + Log Activity
          </button>
          <button type="button" className="crm-btn-primary" onClick={() => onNavigate('crm-leads')}>
            + New Lead
          </button>
        </div>
      </div>

      <div className="crm-kpi-grid">
        <div className="crm-kpi-card" onClick={() => onNavigate('crm-leads')}>
          <span className="crm-kpi-label">Total Leads</span>
          <span className="crm-kpi-value">{stats.totalLeads}</span>
          <span className="crm-kpi-meta">{stats.newLeadsThisMonth} new this month →</span>
        </div>
        <div className="crm-kpi-card" onClick={() => onNavigate('crm-contacts')}>
          <span className="crm-kpi-label">Total Contacts</span>
          <span className="crm-kpi-value">{stats.totalContacts}</span>
          <span className="crm-kpi-meta">Central contact directory →</span>
        </div>
        <div className="crm-kpi-card" onClick={() => onNavigate('crm-leads')}>
          <span className="crm-kpi-label">Opportunities & Pipeline</span>
          <span className="crm-kpi-value">{(stats.totalPipelineValue || 0).toLocaleString()}</span>
          <span className="crm-kpi-meta">{stats.opportunitiesCount || 0} cost estimations →</span>
        </div>
        <div className="crm-kpi-card" onClick={() => onNavigate('crm-activities')}>
          <span className="crm-kpi-label">Activities & Follow-ups</span>
          <span className="crm-kpi-value">{stats.totalActivities}</span>
          <span className="crm-kpi-meta">{stats.upcomingFollowUps.length} open follow-ups →</span>
        </div>
      </div>

      <div className="crm-dashboard-grid">
        <div className="crm-card">
          <div className="crm-card-header">
            <h3 className="crm-card-title">Leads by Stage</h3>
            <button type="button" className="crm-link-btn" onClick={() => onNavigate('crm-leads')}>
              View All Leads
            </button>
          </div>
          <div className="crm-card-body">
            {stats.leadsByStage.length === 0 ? (
              <div style={{ color: '#94a3b8', fontSize: '12.5px', padding: '1.25rem 0', textAlign: 'center' }}>
                No leads added yet. Click "+ New Lead" to get started.
              </div>
            ) : (
              stats.leadsByStage.map((row) => (
                <div key={row.stage} className="crm-stage-row">
                  <div className="crm-stage-meta">
                    <span>{row.stage}</span>
                    <span>{row.count}</span>
                  </div>
                  <div className="crm-stage-track">
                    <div
                      className="crm-stage-fill"
                      style={{ width: `${Math.round((row.count / maxStageCount) * 100)}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="crm-card">
          <div className="crm-card-header">
            <h3 className="crm-card-title">Email Campaign Performance</h3>
            <button type="button" className="crm-link-btn" onClick={() => onNavigate('crm-campaign-reports')}>
              Full Reports
            </button>
          </div>
          <div className="crm-card-body">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.75rem', marginBottom: '0.9rem' }}>
              <div style={{ padding: '0.65rem 0.85rem', borderRadius: '8px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>CAMPAIGNS</div>
                <div style={{ fontSize: '20px', fontWeight: 800, color: '#0f172a' }}>{emailStats.totalCampaigns}</div>
              </div>
              <div style={{ padding: '0.65rem 0.85rem', borderRadius: '8px', background: '#eff6ff', border: '1px solid #bfdbfe' }}>
                <div style={{ fontSize: '11px', color: '#1d4ed8', fontWeight: 600 }}>EMAILS SENT</div>
                <div style={{ fontSize: '20px', fontWeight: 800, color: '#1d4ed8' }}>{emailStats.totalEmailsSent}</div>
              </div>
              <div style={{ padding: '0.65rem 0.85rem', borderRadius: '8px', background: '#ecfdf5', border: '1px solid #a7f3d0' }}>
                <div style={{ fontSize: '11px', color: '#047857', fontWeight: 600 }}>OPENED</div>
                <div style={{ fontSize: '20px', fontWeight: 800, color: '#047857' }}>{emailStats.openedCount}</div>
              </div>
              <div style={{ padding: '0.65rem 0.85rem', borderRadius: '8px', background: '#fef2f2', border: '1px solid #fecaca' }}>
                <div style={{ fontSize: '11px', color: '#b91c1c', fontWeight: 600 }}>FAILED / BOUNCED</div>
                <div style={{ fontSize: '20px', fontWeight: 800, color: '#b91c1c' }}>{emailStats.totalFailed}</div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
              <button type="button" className="crm-btn-primary" onClick={() => onNavigate('crm-campaigns')}>
                Launch Campaign
              </button>
              <button type="button" className="crm-btn-secondary" onClick={() => onNavigate('crm-templates')}>
                Email Templates
              </button>
              <button type="button" className="crm-btn-secondary" onClick={() => onNavigate('crm-contacts')}>
                Contacts ({stats.totalContacts})
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="crm-dashboard-grid">
        <div className="crm-card">
          <div className="crm-card-header">
            <h3 className="crm-card-title">Recent Activities</h3>
            <button type="button" className="crm-link-btn" onClick={() => onNavigate('crm-activities')}>
              View All
            </button>
          </div>
          <div className="crm-card-body">
            {stats.recentActivities.length === 0 ? (
              <div style={{ color: '#94a3b8', fontSize: '12.5px', textAlign: 'center', padding: '1rem 0' }}>
                No recent activities logged yet.
              </div>
            ) : (
              <div className="crm-timeline">
                {stats.recentActivities.slice(0, 5).map((act) => (
                  <div key={act.id} className="crm-timeline-item">
                    <div className="crm-timeline-top">
                      <span className="crm-timeline-subject">
                        <span className="crm-pill-badge" style={{ marginRight: '0.45rem' }}>{act.type}</span>
                        {act.subject}
                      </span>
                      <span className="crm-timeline-date">
                        {act.createdAt ? new Date(act.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : ''}
                      </span>
                    </div>
                    <div className="crm-timeline-desc">
                      {act.leadRef ? `Lead: ${act.leadRef.name}` : act.contactRef ? `Contact: ${act.contactRef.name}` : act.companyRef ? `Company: ${act.companyRef.name}` : 'General'}
                      {act.description ? ` — ${act.description}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="crm-card">
          <div className="crm-card-header">
            <h3 className="crm-card-title">Open Follow-ups</h3>
            <button type="button" className="crm-link-btn" onClick={() => onNavigate('crm-activities')}>
              Manage Follow-ups
            </button>
          </div>
          <div className="crm-card-body">
            {stats.upcomingFollowUps.length === 0 ? (
              <div style={{ color: '#94a3b8', fontSize: '12.5px', textAlign: 'center', padding: '1rem 0' }}>
                No pending scheduled follow-ups.
              </div>
            ) : (
              <div className="crm-timeline">
                {stats.upcomingFollowUps.map((act) => (
                  <div key={act.id} className="crm-timeline-item">
                    <div className="crm-timeline-top">
                      <span className="crm-timeline-subject">
                        <span className="crm-pill-badge amber" style={{ marginRight: '0.45rem' }}>{act.type}</span>
                        {act.subject}
                      </span>
                      <span className="crm-timeline-date">
                        Due: {act.dueDate ? new Date(act.dueDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : '—'}
                      </span>
                    </div>
                    <div className="crm-timeline-desc">
                      {act.leadRef?.name || act.contactRef?.name || act.companyRef?.name || 'CRM Task'}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="crm-card" style={{ marginTop: '1.15rem' }}>
        <div className="crm-card-header">
          <div>
            <h3 className="crm-card-title">Lead Source & Acquisition Channel Analysis</h3>
            <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '2px' }}>
              Breakdown of where leads come from (Website, Email Click, SEO, ChatGPT, Claude, Referrals, etc.)
            </div>
          </div>
          <button type="button" className="crm-link-btn" onClick={() => onNavigate('crm-leads')}>
            Analyze in Leads →
          </button>
        </div>
        <div className="crm-card-body">
          <CrmSourceAnalysisGrid
            items={stats.leadsBySource}
            totalCount={stats.totalLeads}
            emptyMessage="No lead source data recorded yet."
          />
        </div>
      </div>
    </div>
  );
}
