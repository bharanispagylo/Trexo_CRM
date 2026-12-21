import React from 'react';
import '../CRM/CrmModule.css';

const HR_PLANNED_MODULES = [
  {
    key: 'hr-employees',
    title: 'Employee Directory & Profiles',
    description: 'Centralized employee records, emergency contacts, departments, and onboarding documents.',
    status: 'In Development'
  },
  {
    key: 'hr-attendance',
    title: 'Attendance & Leave Management',
    description: 'Daily check-ins, leave balances, holiday calendars, and manager leave approval workflows.',
    status: 'In Development'
  },
  {
    key: 'hr-payroll',
    title: 'Payroll & Compensation',
    description: 'Salary structures, payslips, tax deductions, and monthly payroll cycles.',
    status: 'Planned'
  },
  {
    key: 'hr-recruitment',
    title: 'Recruitment & Onboarding',
    description: 'Job openings, candidate tracking, interview feedback, and new-hire checklists.',
    status: 'Planned'
  }
];

export default function HrWorkspace({ activeSection = 'hr-home', user }) {
  const isAdmin = (user?.role || '').trim().toLowerCase() === 'admin';
  const currentTitleMap = {
    'hr-home': 'HR Workspace',
    'hr-employees': 'Employee Directory',
    'hr-attendance': 'Attendance & Leave',
    'hr-payroll': 'Payroll & Payslips',
    'hr-recruitment': 'Recruitment & Onboarding'
  };

  return (
    <div className="crm-module-page page-container">
      <div className="crm-hero-banner">
        <div className="crm-hero-badge">HR Portal • Coming Soon</div>
        <h2 className="crm-hero-title">{currentTitleMap[activeSection] || 'HR Workspace'}</h2>
        <p className="crm-hero-subtitle">
          The HR module is currently under active development for {isAdmin ? 'Administrators & Employees' : 'Employees'}.
          You can continue managing tasks and projects in <strong>Operations</strong> while HR features are being built.
        </p>
      </div>

      <div className="crm-kpi-grid" style={{ marginTop: '1.25rem' }}>
        {HR_PLANNED_MODULES.map((mod) => (
          <div
            key={mod.key}
            className={`crm-feature-card ${activeSection === mod.key ? 'highlighted' : ''}`}
          >
            <div className="crm-feature-card-top">
              <span className="crm-feature-title">{mod.title}</span>
              <span className={`crm-pill-badge ${mod.status === 'In Development' ? 'amber' : 'slate'}`}>
                {mod.status}
              </span>
            </div>
            <p className="crm-feature-desc">{mod.description}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
