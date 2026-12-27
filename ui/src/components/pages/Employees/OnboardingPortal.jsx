import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../../api/client';
import Policies from '../Operations/Policies';
import EmployeeProfile from './EmployeeProfile';
import './Employees.css';

const NO_LISTS = { department: [], designation: [], employmentTypes: [], workModes: [], officeDays: [], exitTypes: [] }; // If the lists cannot be loaded
const CHECK_EVERY_MS = 60 * 1000; // How often to look whether the Admin has finished the onboarding

// What a new employee sees until an Admin finishes their onboarding: their tasks, documents and personal
// details, and the policies. The server allows them nothing else (see createLoginGate in api/auth.js).
export default function OnboardingPortal({ user, onLogout, onFinished }) {
  const [view, setView] = useState('onboarding');
  const [policyId, setPolicyId] = useState(null); // A policy to open on the Policies page
  const openPolicy = useCallback((id) => { setPolicyId(id || null); setView('policies'); }, []);
  const [lists, setLists] = useState(null);
  const [lifecycle, setLifecycle] = useState('Onboarding');
  const name = user.firstName || (user.fullName || '').split(' ')[0] || 'there';

  useEffect(() => {
    api.get('/hr/lists').then(l => setLists({ ...NO_LISTS, ...l })).catch(() => setLists(NO_LISTS));
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      api.get(`/hr/employees/${user.id}`, { fresh: true }).then(e => setLifecycle(e.lifecycle)).catch(() => {});
    }, CHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [user.id]);

  const onLoaded = useCallback(employee => setLifecycle(employee.lifecycle), []);
  const isDone = lifecycle !== 'Onboarding';

  return (
    <div className="emp-portal">
      <header className="emp-portal-header">
        <div className="emp-portal-brand">
          <img src="/spagylo-logo.png" alt="" width="32" height="30" />
          <span>Spagylo CRM</span>
        </div>
        {!isDone && (
          <nav className="emp-portal-nav" aria-label="Onboarding">
            {[['onboarding', 'My onboarding'], ['policies', 'Policies']].map(([id, label]) => (
              <button key={id} type="button" className={`emp-portal-link${view === id ? ' emp-portal-link-on' : ''}`} aria-current={view === id ? 'page' : undefined} onClick={() => { setPolicyId(null); setView(id); }}>{label}</button>
            ))}
          </nav>
        )}
        <button type="button" className="emp-btn" onClick={onLogout}>Sign out</button>
      </header>
      <main className="emp-page">
        {isDone ? (
          <section className="emp-card emp-section">
            <h2>Welcome aboard, {name}!</h2>
            <p>Your onboarding is complete. You can now use the rest of the CRM.</p>
            <div className="emp-form-actions"><button type="button" className="emp-btn emp-btn-primary" onClick={onFinished}>Continue to the CRM</button></div>
          </section>
        ) : (
          <>
            {view === 'onboarding' && (
              <>
                <p className="emp-portal-intro">Hi {name}, welcome to the team. Finish the tasks below. The rest of the CRM opens once your Admin completes your onboarding.</p>
                {lists
                  ? <EmployeeProfile employeeId={user.id} lists={lists} people={[]} selfId={user.id} isAdmin={false} isActive portal onLoaded={onLoaded} onOpenPolicy={openPolicy} />
                  : <div className="emp-card emp-empty">Loading...</div>}
              </>
            )}
            {view === 'policies' && <Policies key={policyId || 'list'} user={user} isActive initialOpenId={policyId} />}
          </>
        )}
      </main>
    </div>
  );
}
