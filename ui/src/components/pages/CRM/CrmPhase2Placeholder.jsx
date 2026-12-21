import React from 'react';
import './CrmModule.css';

const PHASE2_DETAILS = {
  'crm-lists': {
    title: 'Email Lists / Audiences',
    subtitle: 'Create subscriber audiences linked directly to your central Contacts database (one contact can belong to multiple lists without duplicating data).',
    highlights: [
      'Create & organize targeted Email Lists / Audiences',
      'Import & map Contacts from CSV / Excel directly into central Contacts',
      'Manage Subscribed vs Unsubscribed preferences per contact'
    ]
  },
  'crm-segments': {
    title: 'Audience Segments',
    subtitle: 'Build dynamic filters over your central Contacts by tags, company, designation, lead source, or custom fields.',
    highlights: [
      'Combine rules on Contact tags, company, and custom fields',
      'Auto-updating contact counts without manual exports',
      'Reuse saved segments across multiple Email Campaigns'
    ]
  },
  'crm-campaigns': {
    title: 'Email Campaigns',
    subtitle: 'Create, schedule, and send email campaigns using your pre-configured AWS SES / SMTP provider settings.',
    highlights: [
      'Pick an audience list or segment and reusable Email Template',
      'Schedule send date & time or send immediately',
      'Automatic unsubscribe footer & tracking event capture'
    ]
  },
  'crm-templates': {
    title: 'Email Templates',
    subtitle: 'Design reusable campaign templates with a drag-and-drop block editor, raw HTML mode, and dynamic personalisation tokens.',
    highlights: [
      'Drag-and-drop visual editor + HTML source editor',
      'Predefined responsive starter layouts',
      'Personalisation fields ({{name}}, {{company}}) with preview & test email'
    ]
  },
  'crm-campaign-reports': {
    title: 'Campaign Reports',
    subtitle: 'Measure delivery health and engagement across every campaign event.',
    highlights: [
      'Track Sent, Delivered, Opened, Clicked, and Bounced emails',
      'Monitor unsubscribe trends per audience list',
      'Export campaign engagement summaries'
    ]
  }
};

export default function CrmPhase2Placeholder({ sectionId, onNavigate }) {
  const info = PHASE2_DETAILS[sectionId] || PHASE2_DETAILS['crm-campaigns'];

  return (
    <div className="crm-module-page page-container">
      <div className="crm-hero-banner">
        <div className="crm-hero-badge">Phase 2 • Email Marketing (Next Phase)</div>
        <h2 className="crm-hero-title">{info.title}</h2>
        <p className="crm-hero-subtitle">{info.subtitle}</p>
        <div style={{ display: 'flex', gap: '0.65rem', marginTop: '1rem', flexWrap: 'wrap' }}>
          <button type="button" className="crm-btn-primary" onClick={() => onNavigate('crm-contacts')}>
            Manage Central Contacts
          </button>
          <button type="button" className="crm-btn-secondary" onClick={() => onNavigate('crm-settings')}>
            Configure Email / SMTP Settings
          </button>
        </div>
      </div>

      <div className="crm-kpi-grid" style={{ marginTop: '1.25rem' }}>
        {info.highlights.map((text, idx) => (
          <div key={idx} className="crm-feature-card">
            <div className="crm-feature-card-top">
              <span className="crm-feature-title">Planned Feature #{idx + 1}</span>
              <span className="crm-pill-badge slate">Phase 2</span>
            </div>
            <p className="crm-feature-desc">{text}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
