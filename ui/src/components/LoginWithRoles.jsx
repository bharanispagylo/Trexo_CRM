import { useState, useEffect, useCallback } from "react";
import "./LoginWithRoles.css";
import DashboardLayout from "./DashboardLayout";
import { api } from "../api/client";
import { PermissionProvider, usePermissions } from "../hooks/usePermissions";
import { useAutoRefresh } from "../hooks/useAutoRefresh";
import { canUseHr } from "../utils/hrAccess";
import { CandidatePortal } from './pages/Employees/ProspectiveEmployee';
import OnboardingPortal from './pages/Employees/OnboardingPortal';
import { getSessionUser, saveSessionUser, clearSessionUser, onSignedOutElsewhere } from "../utils/session";


// ── Mock Users Database Removed ──────────────────────────────

const PasswordToggleIcon = ({ show }) => {
  if (show) {
    return (
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ display: 'block' }}>
        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ display: 'block' }}>
      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  );
};




const logDashboardPerformance = (dashboardType, apiTimings, methodTimings, pageStartMs) => {};

// ══════════════════════════════════════════════════════════
//  LOGIN PAGE
// ══════════════════════════════════════════════════════════
function LoginPage({ onLogin, onRegisterClick, onForgotPasswordClick, notice = "" }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [error, setError] = useState(notice);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const emailParam = params.get("email");
    if (emailParam) {
      setEmail(emailParam);
    }
  }, []);

  const handleLogin = async () => {
    setError("");
    if (!email || !password) { setError("Please enter email and password."); return; }
    setLoading(true);
    try {
      const user = await api.post('/login', { email, password });
      onLogin(user);
    } catch (err) {
      setError(err.message || "Invalid email or password. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-container app-container">
      {/* Left panel — branding */}
      <div className="login-left-panel">
        <div className="login-bg-gradient" />
        <div className="login-bg-pattern" />
        <div className="login-bg-glow-1" />
        <div className="login-bg-glow-2" />

        <div className="logo-container">
          <img src="/spagylo-logo.png" alt="Spagylo CRM Logo" style={{ width: '2.75rem', height: 'auto', objectFit: 'contain' }} />
          <div>
            <div className="logo-text">Spagylo CRM</div>
          </div>
        </div>



        <div className="login-footer">© 2026 Spagylo CRM · All rights reserved</div>
      </div>

      {/* Right panel — login form */}
      <div className="login-right-panel">
        <div className="mobile-logo">
          <img src="/spagylo-logo.png" alt="Spagylo CRM Logo" style={{ width: '2.25rem', height: 'auto', objectFit: 'contain' }} />
          <div className="logo-text logo-text-lg">Spagylo CRM</div>
        </div>

        <div className="login-form-container">
          <h1 className="login-heading">Welcome</h1>
          <p className="login-subheading">Sign in to your account to continue</p>

          {error && (
            <div className="error-message">
              <span>⚠️</span> {error}
            </div>
          )}

          <form onSubmit={e => { e.preventDefault(); handleLogin(); }} style={{ display: 'flex', flexDirection: 'column', width: '100%' }}>
            <div className="input-group">
              <label className="input-label">Email Address</label>
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="you@officecrm.in"
                className="input-field"
              />
            </div>

            <div className="input-group input-group-mb-lg">
              <label className="input-label">Password</label>
              <div style={{ position: "relative" }}>
                <input
                  type={showPwd ? "text" : "password"}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="input-field input-field-pwd"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd(v => !v)}
                  className="pwd-toggle-btn"
                >
                  <PasswordToggleIcon show={showPwd} />
                </button>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.35rem' }}>
                <button type="button" onClick={onForgotPasswordClick} style={{ background: 'none', border: 'none', color: '#3b82f6', fontSize: '0.8rem', cursor: 'pointer', padding: 0, fontWeight: 500 }}>Forgot password?</button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="btn-primary"
            >
              {loading ? (
                <><span className="spinner"></span> Signing in...</>
              ) : (
                <><span></span> Sign In</>
              )}
            </button>
          </form>

          <div className="auth-switch-prompt">
            <span className="auth-switch-text">Don't have an account? </span>
            <button className="auth-switch-btn" onClick={onRegisterClick}>Register now</button>
          </div>
        </div>
      </div>
    </div>
  );
}


// ══════════════════════════════════════════════════════════
//  REGISTER PAGE
// ══════════════════════════════════════════════════════════
function RegisterPage({ onRegister, onLoginClick }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");

  const handleRegister = async () => {
    setError("");
    if (!name || !email || !password) { setError("Please fill all fields."); return; }
    setLoading(true);
    try {
      await api.post('/users', {
        firstName: name.split(' ')[0],
        lastName: name.split(' ').slice(1).join(' '),
        email,
        password,
        role: 'Employee',
        status: 'Pending',
        empId: `EMP-${Math.floor(1000 + Math.random() * 9000)}`
      });
      setSuccessMessage("Your registration request was submitted successfully! It is currently pending admin approval. You can sign in once approved.");
    } catch (err) {
      setError(err.message || "Registration failed. Email might already be in use.");
    } finally {
      setLoading(false);
    }
  };

  if (successMessage) {
    return (
      <div className="login-container app-container">
        {/* Left panel */}
        <div className="login-left-panel">
          <div className="login-bg-gradient" />
          <div className="login-bg-pattern" />
          <div className="login-bg-glow-1" />
          <div className="login-bg-glow-2" />

          <div className="logo-container">
            <img src="/spagylo-logo.png" alt="Spagylo CRM Logo" style={{ width: '2.75rem', height: 'auto', objectFit: 'contain' }} />
            <div>
              <div className="logo-text">Spagylo CRM</div>
            </div>
          </div>

          <div className="login-footer">© 2026 Spagylo CRM · All rights reserved</div>
        </div>

        {/* Right panel */}
        <div className="login-right-panel">
          <div className="login-form-container" style={{ textAlign: 'center' }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '56px', height: '56px', background: '#dcfce7', color: '#16a34a', borderRadius: '50%', marginBottom: '1.5rem', fontSize: '1.75rem', fontWeight: 'bold' }}>✓</div>
            <h1 className="login-heading" style={{ fontSize: '1.75rem', color: '#16a34a', marginBottom: '0.75rem' }}>Registration Successful</h1>
            <p className="login-subheading" style={{ color: '#475569', fontSize: '0.92rem', lineHeight: '1.6', marginBottom: '2rem', padding: '0 0.5rem' }}>
              {successMessage}
            </p>
            <button className="btn-primary" onClick={onLoginClick}>Back to Sign In</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="login-container app-container">
      {/* Left panel */}
      <div className="login-left-panel">
        <div className="login-bg-gradient" />
        <div className="login-bg-pattern" />
        <div className="login-bg-glow-1" />
        <div className="login-bg-glow-2" />

        <div className="logo-container">
          <img src="/spagylo-logo.png" alt="Spagylo CRM Logo" style={{ width: '2.75rem', height: 'auto', objectFit: 'contain' }} />
          <div>
            <div className="logo-text">Spagylo CRM</div>
          </div>
        </div>

        <div className="login-footer">© 2026 Spagylo CRM · All rights reserved</div>
      </div>

      {/* Right panel */}
      <div className="login-right-panel">
        <div className="mobile-logo">
          <img src="/spagylo-logo.png" alt="Spagylo CRM Logo" style={{ width: '2.25rem', height: 'auto', objectFit: 'contain' }} />
          <div className="logo-text logo-text-lg">Spagylo CRM</div>
        </div>

        <div className="login-form-container">
          <h1 className="login-heading">Create an account</h1>
          <p className="login-subheading">Sign up to get started</p>

          {error && (
            <div className="error-message">
              <span>⚠️</span> {error}
            </div>
          )}

          <form onSubmit={e => { e.preventDefault(); handleRegister(); }} style={{ display: 'flex', flexDirection: 'column', width: '100%' }}>
            <div className="input-group">
              <label className="input-label">Full Name</label>
              <input
                type="text"
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="John Doe"
                className="input-field"
              />
            </div>

            <div className="input-group">
              <label className="input-label">Email Address</label>
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="you@officecrm.in"
                className="input-field"
              />
            </div>

            <div className="input-group input-group-mb-lg">
              <label className="input-label">Password</label>
              <div style={{ position: "relative" }}>
                <input
                  type={showPwd ? "text" : "password"}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder="Create a password"
                  className="input-field input-field-pwd"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd(v => !v)}
                  className="pwd-toggle-btn"
                >
                  <PasswordToggleIcon show={showPwd} />
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="btn-primary"
            >
              {loading ? (
                <><span className="spinner"></span> Registering...</>
              ) : (
                <>Sign Up</>
              )}
            </button>
          </form>

          <div className="auth-switch-prompt">
            <span className="auth-switch-text">Already have an account? </span>
            <button className="auth-switch-btn" onClick={onLoginClick}>Sign in</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════
//  FIRST SIGN-IN: CHOOSE A NEW PASSWORD
// ══════════════════════════════════════════════════════════
// Shown after signing in with the temporary password from the welcome email. The server refuses
// everything else until the new password is set.
function ChangePasswordPage({ user, onDone, onLogout }) {
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    if (newPassword.length < 6) { setError("Your new password needs at least 6 characters."); return; }
    if (newPassword !== confirmPassword) { setError("The passwords do not match."); return; }
    setLoading(true);
    try {
      const { token } = await api.post('/change-password', { newPassword, confirmPassword });
      onDone(token);
    } catch (err) {
      setError(err.message || "Your password could not be changed. Please try again.");
      setLoading(false);
    }
  };

  const passwordInput = (id, label, value, setValue, hint) => (
    <div className="input-group">
      <label className="input-label" htmlFor={id}>{label}</label>
      <div style={{ position: "relative" }}>
        <input id={id} type={showPwd ? "text" : "password"} value={value} onChange={e => setValue(e.target.value)}
          className="input-field input-field-pwd" autoComplete="new-password" required minLength={6} />
        <button type="button" onClick={() => setShowPwd(v => !v)} className="pwd-toggle-btn" aria-label={showPwd ? "Hide passwords" : "Show passwords"}>
          <PasswordToggleIcon show={showPwd} />
        </button>
      </div>
      {hint && <div className="first-login-hint">{hint}</div>}
    </div>
  );

  return (
    <div className="login-container app-container">
      <div className="login-left-panel">
        <div className="login-bg-gradient" />
        <div className="login-bg-pattern" />
        <div className="login-bg-glow-1" />
        <div className="login-bg-glow-2" />
        <div className="logo-container">
          <img src="/spagylo-logo.png" alt="Spagylo CRM Logo" style={{ width: '2.75rem', height: 'auto', objectFit: 'contain' }} />
          <div><div className="logo-text">Spagylo CRM</div></div>
        </div>
        <div className="login-footer">© 2026 Spagylo CRM · All rights reserved</div>
      </div>

      <div className="login-right-panel">
        <div className="mobile-logo">
          <img src="/spagylo-logo.png" alt="Spagylo CRM Logo" style={{ width: '2.25rem', height: 'auto', objectFit: 'contain' }} />
          <div className="logo-text logo-text-lg">Spagylo CRM</div>
        </div>
        <div className="login-form-container">
          <h1 className="login-heading">Choose a new password</h1>
          {/* Not "login-subheading": the desktop theme makes any class with "heading" in it bold */}
          <p className="first-login-intro">
            Signed in as <strong>{user.email}</strong>. Replace your temporary password with one of your own to continue.
          </p>
          {error && <div className="error-message" role="alert"><span>⚠️</span> {error}</div>}
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', width: '100%' }}>
            {passwordInput("first-new-password", "New password", newPassword, setNewPassword, "At least 6 characters")}
            <div className="input-group-mb-lg">
              {passwordInput("first-confirm-password", "Confirm new password", confirmPassword, setConfirmPassword)}
            </div>
            <button type="submit" disabled={loading} className="btn-primary">
              {loading ? <><span className="spinner"></span> Saving...</> : <>Save and Continue</>}
            </button>
          </form>
          <p className="first-login-switch">
            Not you? <button type="button" onClick={onLogout} className="first-login-link">Sign out</button>
          </p>
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════
//  FORGOT PASSWORD PAGE
// ══════════════════════════════════════════════════════════
function ForgotPasswordPage({ onBackToLogin }) {
  const [step, setStep] = useState(1); // 1: Enter Email/Send OTP, 2: Enter OTP/Verify, 3: Enter New Password/Reset
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [resetToken, setResetToken] = useState(""); // Proves to the server that this browser entered the code
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const handleRequestOtp = async () => {
    setError("");
    setMessage("");
    if (!email) { setError("Please enter your email address."); return; }
    setLoading(true);
    try {
      const res = await api.post('/forgot-password/request-otp', { email });
      setMessage(res.message || "OTP sent successfully.");
      setStep(2);
    } catch (err) {
      setError(err.error || err.message || "Failed to send OTP. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async () => {
    setError("");
    setMessage("");
    if (!otp) { setError("Please enter the OTP verification code."); return; }
    setLoading(true);
    try {
      const res = await api.post('/forgot-password/verify-otp', { email, otp });
      setResetToken(res.resetToken);
      setMessage(res.message || "OTP verified successfully.");
      setStep(3);
    } catch (err) {
      setError(err.error || err.message || "Invalid or expired OTP. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    setError("");
    setMessage("");
    if (!newPassword || !confirmPassword) { setError("Please fill all fields."); return; }
    if (newPassword !== confirmPassword) { setError("Passwords do not match."); return; }
    if (newPassword.length < 6) { setError("Password must be at least 6 characters."); return; }
    setLoading(true);
    try {
      const res = await api.post('/forgot-password/reset-password', { email, resetToken, newPassword, confirmPassword });
      setMessage(res.message || "Password has been successfully reset.");
      setTimeout(() => {
        onBackToLogin();
      }, 2000);
    } catch (err) {
      setError(err.error || err.message || "Failed to reset password. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-container app-container">
      {/* Left panel */}
      <div className="login-left-panel">
        <div className="login-bg-gradient" />
        <div className="login-bg-pattern" />
        <div className="login-bg-glow-1" />
        <div className="login-bg-glow-2" />

        <div className="logo-container">
          <img src="/spagylo-logo.png" alt="Spagylo CRM Logo" style={{ width: '2.75rem', height: 'auto', objectFit: 'contain' }} />
          <div>
            <div className="logo-text">Spagylo CRM</div>
          </div>
        </div>

        <div className="login-footer">© 2026 Spagylo CRM · All rights reserved</div>
      </div>

      {/* Right panel */}
      <div className="login-right-panel">
        <div className="mobile-logo">
          <img src="/spagylo-logo.png" alt="Spagylo CRM Logo" style={{ width: '2.25rem', height: 'auto', objectFit: 'contain' }} />
          <div className="logo-text logo-text-lg">Spagylo CRM</div>
        </div>

        <div className="login-form-container">
          <h1 className="login-heading">Reset Password</h1>
          <p className="login-subheading">
            {step === 1 && "Enter your email address to receive an OTP code"}
            {step === 2 && "Enter the 6-digit OTP code sent to your email"}
            {step === 3 && "Create a secure new password for your account"}
          </p>

          {error && (
            <div className="error-message">
              <span>⚠️</span> {error}
            </div>
          )}

          {message && (
            <div style={{ padding: '0.75rem', background: '#dcfce7', color: '#166534', borderRadius: '8px', marginBottom: '1rem', fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <span>✅</span> {message}
            </div>
          )}

          {step === 1 && (
            <>
              <div className="input-group">
                <label className="input-label">Email Address</label>
                <input
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && handleRequestOtp()}
                  placeholder="you@officecrm.in"
                  className="input-field"
                />
              </div>

              <button
                onClick={handleRequestOtp}
                disabled={loading}
                className="btn-primary"
                style={{ marginTop: '1rem' }}
              >
                {loading ? (
                  <><span className="spinner"></span> Sending OTP...</>
                ) : (
                  <>Send Verification Code</>
                )}
              </button>
            </>
          )}

          {step === 2 && (
            <>
              <div className="input-group" style={{ marginBottom: '0.75rem' }}>
                <label className="input-label">Email Address</label>
                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                  <input
                    type="email"
                    value={email}
                    disabled
                    className="input-field"
                    style={{ background: '#f8fafc', color: '#64748b', cursor: 'not-allowed', flex: 1 }}
                  />
                  <button
                    onClick={() => { setStep(1); setError(""); setMessage(""); }}
                    style={{ background: 'none', border: 'none', color: '#3b82f6', fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}
                  >
                    Change
                  </button>
                </div>
              </div>

              <div className="input-group">
                <label className="input-label">Enter OTP Code</label>
                <input
                  type="text"
                  maxLength={6}
                  value={otp}
                  onChange={e => setOtp(e.target.value.replace(/\D/g, ''))}
                  onKeyDown={e => e.key === "Enter" && handleVerifyOtp()}
                  placeholder="123456"
                  className="input-field"
                  style={{ textAlign: 'center', letterSpacing: '4px', fontSize: '1.25rem', fontWeight: 'bold' }}
                />
              </div>

              <button
                onClick={handleVerifyOtp}
                disabled={loading}
                className="btn-primary"
                style={{ marginTop: '1rem' }}
              >
                {loading ? (
                  <><span className="spinner"></span> Verifying...</>
                ) : (
                  <>Verify Code</>
                )}
              </button>

              <div style={{ textAlign: 'center', marginTop: '1rem' }}>
                <button
                  onClick={handleRequestOtp}
                  disabled={loading}
                  style={{ background: 'none', border: 'none', color: '#64748b', fontSize: '0.85rem', cursor: 'pointer', textDecoration: 'underline' }}
                >
                  Resend Verification Code
                </button>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <div className="input-group">
                <label className="input-label">New Password</label>
                <div style={{ position: "relative" }}>
                  <input
                    type={showPwd ? "text" : "password"}
                    value={newPassword}
                    onChange={e => setNewPassword(e.target.value)}
                    placeholder="Enter new password"
                    className="input-field"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd(v => !v)}
                    className="pwd-toggle-btn"
                    style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer' }}
                  >
                    <PasswordToggleIcon show={showPwd} />
                  </button>
                </div>
              </div>

              <div className="input-group" style={{ marginTop: '1rem' }}>
                <label className="input-label">Confirm New Password</label>
                <div style={{ position: "relative" }}>
                  <input
                    type={showPwd ? "text" : "password"}
                    value={confirmPassword}
                    onChange={e => setConfirmPassword(e.target.value)}
                    onKeyDown={e => e.key === "Enter" && handleResetPassword()}
                    placeholder="Confirm new password"
                    className="input-field"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd(v => !v)}
                    className="pwd-toggle-btn"
                    style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer' }}
                  >
                    <PasswordToggleIcon show={showPwd} />
                  </button>
                </div>
              </div>

              <button
                onClick={handleResetPassword}
                disabled={loading}
                className="btn-primary"
                style={{ marginTop: '1.5rem' }}
              >
                {loading ? (
                  <><span className="spinner"></span> Resetting...</>
                ) : (
                  <>Reset Password</>
                )}
              </button>
            </>
          )}

          <div className="auth-switch-prompt" style={{ marginTop: '1.5rem' }}>
            <span className="auth-switch-text">Remember your password? </span>
            <button className="auth-switch-btn" onClick={onBackToLogin}>Back to login</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════
//  MOBILE HOME DASHBOARD (ClickUp-style)
// ══════════════════════════════════════════════════════════
function MobileHomeDashboard({ user, todayCount, overdueCount, myTasksCount, priorityCount, upcomingCount, setActiveTab, isActive = true }) {
  const [projectTaskCounts, setProjectTaskCounts] = useState({});
  const [myProjects, setMyProjects] = useState([]);
  const [allTasks, setAllTasks] = useState([]);
  const [allProjects, setAllProjects] = useState([]);
  const [allClients, setAllClients] = useState([]);
  const [allUsers, setAllUsers] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearchResults, setShowSearchResults] = useState(false);

  // MHC internal counts computed specifically for the logged-in user
  const [mhdToday, setMhdToday] = useState(0);
  const [mhdOverdue, setMhdOverdue] = useState(0);
  const [mhdPriority, setMhdPriority] = useState(0);
  const [mhdUpcoming, setMhdUpcoming] = useState(0);
  const [mhdMyTasks, setMhdMyTasks] = useState(0);

  const fetchMobileDashboardData = useCallback(async () => {
    const pageStartMs = performance.now();
    const apiTimings = [];
    const methodTimings = [];

    try {
      const fetchRoute = async (name, route) => {
        const t0 = performance.now();
        const data = await api.get(route).catch(() => []);
        const duration = Number((performance.now() - t0).toFixed(2));
        apiTimings.push({ name, duration, items: Array.isArray(data) ? data.length : 0 });
        return data;
      };

      const [tasks, projects] = await Promise.all([
        fetchRoute('GET /tasks', '/tasks?scope=dashboard'),
        fetchRoute('GET /projects', '/projects')
      ]);

      setAllTasks(tasks || []);
      setAllProjects(projects || []);

        const m0 = performance.now();
        // Filter tasks to only those assigned to the logged-in user
        const userName = (user?.fullName || user?.firstName || '').trim().toLowerCase();
        const cleanName = userName.replace(/[^a-z0-9]/g, '');
        const cleanEmail = (user?.email || '').toLowerCase().trim();
        const cleanEmailPrefix = cleanEmail.split('@')[0].replace(/[^a-z0-9]/g, '');
        const userId = user?.id || '';

        const isMyTask = (t) => {
          if (!t.assignees) return false;
          const assigneesList = t.assignees.split(',').map(s => s.trim().toLowerCase());
          return assigneesList.some(assignee => {
            if (userId && assignee === userId.toLowerCase().trim()) return true;
            const cleanAssignee = assignee.replace(/[^a-z0-9]/g, '');
            if (assignee === cleanEmail) return true;
            if (cleanAssignee === cleanEmailPrefix) return true;
            if (cleanName && (cleanAssignee.includes(cleanName) || cleanName.includes(cleanAssignee))) return true;
            return false;
          });
        };

        const myTasks = (tasks || []).filter(isMyTask);
        const activeMyTasks = myTasks.filter(t => t.status !== 'Delivered' && t.status !== 'Prod Verified' && t.status !== 'Not an issue');
        const filterDuration = Number((performance.now() - m0).toFixed(2));
        methodTimings.push({ name: 'User Task Assignee Filtering', duration: filterDuration });

        const m1 = performance.now();
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const todayTime = today.getTime();

        const sevenDaysLater = new Date(today);
        sevenDaysLater.setDate(sevenDaysLater.getDate() + 7);
        const sevenDaysTime = sevenDaysLater.getTime();

        let localToday = 0;
        let localOverdue = 0;
        let localUpcoming = 0;

        activeMyTasks.forEach(task => {
          if (task.dueDate) {
            const d = new Date(task.dueDate);
            d.setHours(0, 0, 0, 0);
            const dueTime = d.getTime();

            if (dueTime < todayTime) {
              localOverdue++;
            } else if (dueTime === todayTime) {
              localToday++;
            } else if (dueTime > todayTime && dueTime <= sevenDaysTime) {
              localUpcoming++;
            }
          }
        });

        setMhdToday(localToday);
        setMhdOverdue(localOverdue);
        setMhdPriority(activeMyTasks.filter(t => t.priority === 'High' || t.priority === 'Critical').length);
        setMhdUpcoming(localUpcoming);
        setMhdMyTasks(activeMyTasks.length);

        const myProjectIds = new Set();
        (projects || []).forEach(p => {
          const memberIds = (p.members || '').split(',').map(m => m.trim().toLowerCase()).filter(Boolean);
          if (userId && memberIds.includes(userId.toLowerCase().trim())) {
            myProjectIds.add(p.id);
          }
        });

        const projCounts = {};
        activeMyTasks.forEach(t => {
          const projId = t.projectId;
          const key = projId || '__personal__';
          projCounts[key] = (projCounts[key] || 0) + 1;
        });
        setProjectTaskCounts(projCounts);

        const allProjIds = new Set([
          ...myProjectIds,
          ...Object.keys(projCounts).filter(k => k !== '__personal__')
        ]);
        setMyProjects((projects || []).filter(p => allProjIds.has(p.id)));

        const calcDuration = Number((performance.now() - m1).toFixed(2));
        methodTimings.push({ name: 'Mobile Dashboard Stats & Project Counts Calculation', duration: calcDuration });

        logDashboardPerformance('Mobile Home Dashboard', apiTimings, methodTimings, pageStartMs);
      } catch (err) {
        console.error('Failed to fetch mobile dashboard data:', err);
      }
  }, [user]);

  useEffect(() => {
    fetchMobileDashboardData();
  }, [fetchMobileDashboardData]);

  useAutoRefresh(fetchMobileDashboardData, isActive, ['/tasks', '/projects', '/clients', '/users', '/wishlists']);

  const q = searchQuery.trim().toLowerCase();

  const searchResults = q ? [
    ...allTasks
      .filter(t => (t.title || '').toLowerCase().includes(q) || (t.taskNo || '').toLowerCase().includes(q))
      .slice(0, 4)
      .map(t => ({
        type: 'task', tab: 'tasks', id: t.id,
        title: t.title,
        sub: `${t.status || 'Task'} · ${t.priority || ''}`,
        badge: 'Task', badgeColor: '#2563eb', badgeBg: '#eff6ff',
        icon: (
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="#2563eb" strokeWidth="2">
            <polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>
          </svg>
        )
      })),
    ...allProjects
      .filter(p => (p.name || '').toLowerCase().includes(q))
      .slice(0, 3)
      .map(p => ({
        type: 'project', tab: 'projects', id: p.id,
        title: p.name,
        sub: `Project · ${p.status || 'Active'}`,
        badge: 'Project', badgeColor: '#7c3aed', badgeBg: '#f5f3ff',
        icon: (
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="#7c3aed" strokeWidth="2">
            <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>
          </svg>
        )
      })),
    ...allClients
      .filter(c => (c.name || c.companyName || '').toLowerCase().includes(q) || (c.email || '').toLowerCase().includes(q))
      .slice(0, 3)
      .map(c => ({
        type: 'client', tab: 'clients', id: c.id,
        title: c.name || c.companyName || c.email,
        sub: `Client · ${c.email || ''}`,
        badge: 'Client', badgeColor: '#0d9488', badgeBg: '#f0fdfa',
        icon: (
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="#0d9488" strokeWidth="2">
            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>
          </svg>
        )
      })),
    ...(canUseHr(user) ? allUsers : []) // These open the Employees page, which is part of HR
      .filter(u => (u.fullName || `${u.firstName || ''} ${u.lastName || ''}`).toLowerCase().includes(q) || (u.email || '').toLowerCase().includes(q))
      .slice(0, 2)
      .map(u => ({
        type: 'user', tab: 'employees', id: u.id,
        title: u.fullName || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email,
        sub: `${u.role ? u.role.charAt(0).toUpperCase() + u.role.slice(1) : 'User'} · ${u.email || ''}`,
        badge: 'User', badgeColor: '#ea580c', badgeBg: '#fff7ed',
        icon: (
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="#ea580c" strokeWidth="2">
            <circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/>
          </svg>
        )
      })),
  ] : [];

  const statCards = [
    {
      label: 'Due today', count: mhdToday, iconBg: '#7c3aed',
      icon: <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="white" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
    },
    {
      label: 'Backlog', count: mhdOverdue, iconBg: '#ef4444', warn: mhdOverdue > 0,
      icon: <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="white" strokeWidth="2"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
    },
    {
      label: 'My Priorities', count: mhdPriority, iconBg: '#f97316',
      icon: <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="white" strokeWidth="2"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/></svg>
    },
    {
      label: 'Due within a week', count: mhdUpcoming, iconBg: '#f59e0b',
      icon: <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="white" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
    },
    {
      label: 'My Tasks', count: mhdMyTasks, iconBg: '#2563eb',
      icon: <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="white" strokeWidth="2"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
    },
    {
      label: 'Reminders', count: 0, iconBg: '#0d9488',
      icon: <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="white" strokeWidth="2"><circle cx="12" cy="12" r="9"/><polyline points="12 6 12 12 16 14"/></svg>
    }
  ];

  return (
    <div className="mhd-wrap">
      {/* Search bar */}
      <div className="mhd-search" style={{ position: 'relative' }}>
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#94a3b8" strokeWidth="2.5" style={{ flexShrink: 0 }}><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input
          className="mhd-search-input"
          value={searchQuery}
          onChange={e => { setSearchQuery(e.target.value); setShowSearchResults(true); }}
          onFocus={() => {
            setShowSearchResults(true);
            if (allClients.length === 0) api.get('/clients').then(d => setAllClients(d || [])).catch(() => {});
            if (allUsers.length === 0) api.get('/users').then(d => setAllUsers(d || [])).catch(() => {});
          }}
          onBlur={() => setTimeout(() => setShowSearchResults(false), 250)}
          placeholder="Search tasks, projects, clients..."
        />
        {showSearchResults && searchQuery.trim() && (
          <div className="mhd-search-results">
            {searchResults.length === 0 ? (
              <div className="mhd-search-no-result">No results for "{searchQuery}"</div>
            ) : (
              searchResults.map((r, i) => (
                <div
                  key={`${r.type}-${r.id}-${i}`}
                  className="mhd-search-result-item"
                  onMouseDown={() => {
                    setSearchQuery('');
                    setShowSearchResults(false);
                    setActiveTab && setActiveTab(r.tab);
                  }}
                >
                  <span className="mhd-search-result-icon" style={{ background: r.badgeBg }}>
                    {r.icon}
                  </span>
                  <div className="mhd-search-result-content">
                    <div className="mhd-search-result-title">{r.title}</div>
                    <div className="mhd-search-result-sub">{r.sub}</div>
                  </div>
                  <span className="mhd-search-result-badge" style={{ color: r.badgeColor, background: r.badgeBg }}>
                    {r.badge}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Stats cards grid */}
      <div className="mhd-stats-grid">
        {statCards.map((card, i) => (
          <button key={i} className={`mhd-stat-card${card.label === 'Reminders' ? ' mhd-stat-card--reminders' : ''}`} onClick={() => setActiveTab && setActiveTab('tasks')}>
            <div className="mhd-stat-card-hdr">
              <div className="mhd-stat-icon" style={{ background: card.iconBg }}>{card.icon}</div>
              <span className={`mhd-stat-count${card.warn ? ' mhd-warn' : ''}`}>{card.count}</span>
            </div>
            <span className={`mhd-stat-label${card.warn ? ' mhd-warn' : ''}`}>{card.label}</span>
          </button>
        ))}
      </div>

      {/* My Lists section — ClickUp format: flat project rows with assigned task count */}
      <div className="mhd-lists-section">
        <div className="mhd-lists-hdr">
          <span className="mhd-lists-title">My Lists</span>
          <button className="mhd-lists-add-btn" onClick={() => setActiveTab && setActiveTab('tasks')}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          </button>
        </div>

        {myProjects.length === 0 && !projectTaskCounts['__personal__'] ? (
          <p className="mhd-lists-empty">No lists yet</p>
        ) : (
          <>
            {/* Personal List — tasks not linked to any project */}
            {projectTaskCounts['__personal__'] > 0 && (
              <button className="mhd-list-row" onClick={() => setActiveTab && setActiveTab('tasks')}>
                <div className="mhd-list-icon-wrap mhd-list-personal-icon">
                  <span>{(user?.firstName || user?.fullName || 'U')[0].toUpperCase()}</span>
                </div>
                <span className="mhd-list-name">Personal List</span>
                <span className="mhd-list-count">{projectTaskCounts['__personal__']}</span>
              </button>
            )}

            {/* One row per project */}
            {myProjects.map(proj => (
              <button key={proj.id} className="mhd-list-row" onClick={() => setActiveTab && setActiveTab('tasks')}>
                <div className="mhd-list-icon-wrap">
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
                </div>
                <span className="mhd-list-name">{proj.name}</span>
                <span className="mhd-list-count">{projectTaskCounts[proj.id] || 0}</span>
              </button>
            ))}
          </>
        )}
      </div>


      {/* What's next CTA */}
      <button className="mhd-whats-next-btn" onClick={() => setActiveTab && setActiveTab('tasks')}>
        <svg viewBox="0 0 24 24" width="20" height="20">
          <defs>
            <linearGradient id="wnGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#6366f1"/>
              <stop offset="50%" stopColor="#ec4899"/>
              <stop offset="100%" stopColor="#f97316"/>
            </linearGradient>
          </defs>
          <circle cx="12" cy="12" r="10" fill="url(#wnGrad)"/>
          <path d="M8 12h8M12 8l4 4-4 4" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
        What's next?
      </button>
    </div>
  );
}

// ══════════════════════════════════════════════════════════
//  ADMIN DASHBOARD
// ══════════════════════════════════════════════════════════

function AdminDashboard({ user, onLogout, setActiveTab, handleTaskClick, isActive = true }) {
  const [tasks, setTasks] = useState({ today: [], upcoming: [], backlog: [] });
  const [projects, setProjects] = useState([]);

  const fetchData = useCallback(async () => {
    const pageStartMs = performance.now();
    const apiTimings = [];
    const methodTimings = [];

    try {
      const tParallel = performance.now();
      const [allTasksRaw, projectsData] = await Promise.all([
        api.get('/tasks?scope=dashboard').catch(() => []),
        api.get('/projects').catch(() => [])
      ]);
      const dParallel = Number((performance.now() - tParallel).toFixed(2));
      apiTimings.push({ name: 'GET /tasks?scope=dashboard', duration: dParallel, items: (allTasksRaw || []).length });
      apiTimings.push({ name: 'GET /projects', duration: dParallel, items: (projectsData || []).length });

        const allTasks = allTasksRaw || [];
        setProjects(projectsData || []);

        const m0 = performance.now();
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const todayTime = today.getTime();

        const sevenDaysLater = new Date(today);
        sevenDaysLater.setDate(sevenDaysLater.getDate() + 7);
        const sevenDaysTime = sevenDaysLater.getTime();

        const todayTasks = [];
        const upcomingTasks = [];
        const backlogTasks = [];

        allTasks.forEach(task => {
          if (task.status === 'Delivered' || task.status === 'Prod Verified' || task.status === 'Not an issue') return;

          if (task.dueDate) {
            const d = new Date(task.dueDate);
            d.setHours(0, 0, 0, 0);
            const dueTime = d.getTime();

            if (dueTime < todayTime) {
              backlogTasks.push(task);
            } else if (dueTime === todayTime) {
              todayTasks.push(task);
            } else if (dueTime > todayTime && dueTime <= sevenDaysTime) {
              upcomingTasks.push(task);
            }
          }
        });
        const dCat = Number((performance.now() - m0).toFixed(2));
        methodTimings.push({ name: 'Task Categorization (Today/Upcoming/Backlog)', duration: dCat });

        const m1 = performance.now();
        // Sort the tasks by Due Date in ascending order (earliest due date first)
        upcomingTasks.sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));
        const dSort = Number((performance.now() - m1).toFixed(2));
        methodTimings.push({ name: 'Task Sorting (Due Date asc)', duration: dSort });

        setTasks({ today: todayTasks, upcoming: upcomingTasks, backlog: backlogTasks });

        const m2 = performance.now();
        const _nowCalc = new Date(); _nowCalc.setHours(0, 0, 0, 0);
        const _allCalc = [...todayTasks, ...upcomingTasks, ...backlogTasks];
        _allCalc.forEach(t => {
          if (t.dueDate) {
            const d = new Date(t.dueDate); d.setHours(0, 0, 0, 0);
          }
        });
        const dMetrics = Number((performance.now() - m2).toFixed(2));
        methodTimings.push({ name: 'Dashboard Metric Cards Calculation', duration: dMetrics });

        logDashboardPerformance('Admin Dashboard', apiTimings, methodTimings, pageStartMs);
      } catch (err) {
        console.error('Failed to fetch dashboard data', err);
      }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useAutoRefresh(fetchData, isActive, ['/tasks', '/projects', '/wishlists']);

  const renderTaskCard = (title, tasksList, type) => {
    const isBacklog = type === 'backlog';
    const displayedTasks = isBacklog ? tasksList : tasksList.slice(0, 5);

    return (
      <div className={`panel-card task-card-${type}`} style={{ flex: 1, minWidth: '300px', display: 'flex', flexDirection: 'column' }}>
        <div className="panel-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
          <h3 className="panel-title">{title}</h3>
          <span style={{ background: '#e2e8f0', padding: '2px 8px', borderRadius: '12px', fontSize: '0.8rem', fontWeight: 600 }}>{tasksList.length}</span>
        </div>
        <div className="list-group" style={{ 
          maxHeight: isBacklog ? 'calc(100vh - 320px)' : '300px', 
          minHeight: isBacklog ? '380px' : undefined, 
          overflowY: 'auto',
          flex: 1
        }}>
          {tasksList.length === 0 ? (
            <p style={{ color: '#94a3b8', padding: '1rem', textAlign: 'center', fontSize: '0.9rem' }}>No tasks found.</p>
          ) : (
            displayedTasks.map((t, i) => (
              <div key={i} className="list-item" style={{ cursor: 'pointer', padding: '0.75rem', borderBottom: '1px solid #f1f5f9', display: 'flex', flexDirection: 'column', gap: '4px' }} onClick={() => handleTaskClick ? handleTaskClick(t) : (setActiveTab && setActiveTab('tasks'))}>
                <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
                  <span style={{ fontWeight: 600, fontSize: '0.9rem', color: isBacklog ? '#ef4444' : '#1e293b' }}>{t.title}</span>
                  <span className={`status-badge status-${t.status.toLowerCase().replace(' ', '-')}`} style={{ fontSize: '0.7rem' }}>{t.status}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                  <span style={{ fontSize: '0.75rem', color: '#64748b' }}>{t.taskNo || `TSK-${t.id?.substring(0, 4)}`} • {t.priority}</span>
                  <span style={{ fontSize: '0.75rem', color: '#64748b' }}>{t.dueDate ? new Date(t.dueDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'No Date'}</span>
                </div>
              </div>
            ))
          )}
          {tasksList.length > 5 && (
            <button 
              onClick={() => handleTaskClick ? handleTaskClick(null) : (setActiveTab && setActiveTab('tasks'))} 
              style={{ 
                width: '100%', 
                padding: '0.6rem', 
                background: '#f8fafc', 
                border: 'none', 
                color: '#2563eb', 
                fontSize: '0.85rem', 
                cursor: 'pointer', 
                fontWeight: 600, 
                borderTop: '1px solid #f1f5f9',
                position: isBacklog ? 'sticky' : 'static',
                bottom: isBacklog ? 0 : undefined
              }}
            >
              View All {tasksList.length} Tasks →
            </button>
          )}
        </div>
      </div>
    );
  };





  // Derived counts for card grid
  const _now = new Date(); _now.setHours(0, 0, 0, 0);
  const _all = [...tasks.today, ...tasks.upcoming, ...tasks.backlog];
  const _overdue = _all.filter(t => { if (!t.dueDate) return false; const d = new Date(t.dueDate); d.setHours(0, 0, 0, 0); return d < _now; }).length;
  const _prio = _all.filter(t => t.priority === 'High' || t.priority === 'Critical').length;

  // eslint-disable-next-line no-unused-vars
  const _cards = [
    {
      label: 'Due today',
      count: tasks.today.length,
      bg: 'linear-gradient(135deg,#7c3aed,#6366f1)',
      icon: (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5">
          <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
          <line x1="16" y1="2" x2="16" y2="6"></line>
          <line x1="8" y1="2" x2="8" y2="6"></line>
          <line x1="3" y1="10" x2="21" y2="10"></line>
        </svg>
      )
    },
    {
      label: 'Backlog',
      count: _overdue,
      bg: 'linear-gradient(135deg,#ef4444,#f97316)',
      icon: (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
          <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
        </svg>
      ),
      warn: true
    },
    {
      label: 'My Priorities',
      count: _prio,
      bg: 'linear-gradient(135deg,#f97316,#fb923c)',
      icon: (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path>
          <line x1="4" y1="22" x2="4" y2="15"></line>
        </svg>
      )
    },
    {
      label: 'Due within a week',
      count: tasks.upcoming.length,
      bg: 'linear-gradient(135deg,#f59e0b,#fbbf24)',
      icon: (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
          <polyline points="14 2 14 8 20 8"></polyline>
          <line x1="16" y1="13" x2="8" y2="13"></line>
          <line x1="16" y1="17" x2="8" y2="17"></line>
          <polyline points="10 9 9 9 8 9"></polyline>
        </svg>
      )
    },
    {
      label: 'My Tasks',
      count: _all.length,
      bg: 'linear-gradient(135deg,#2563eb,#60a5fa)',
      icon: (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5">
          <polyline points="9 11 12 14 22 4"></polyline>
          <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path>
        </svg>
      )
    },
    {
      label: 'Backlog',
      count: tasks.backlog.length,
      bg: 'linear-gradient(135deg,#0d9488,#14b8a6)',
      icon: (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5">
          <circle cx="12" cy="12" r="10"></circle>
          <polyline points="12 6 12 12 16 14"></polyline>
        </svg>
      )
    },
  ];

  // eslint-disable-next-line no-unused-vars
  const recents = [
    ..._all.map(t => ({ type: 'task', id: t.id, name: t.title, date: t.createdAt || '' })),
    ...projects.map(p => ({ type: 'project', id: p.id, name: p.name, date: p.createdAt || '' }))
  ].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 15);

  return (
    <div className="db-overview-page">
      {/* ── Mobile Home (ClickUp-style) ── */}
      <MobileHomeDashboard
        user={user}
        todayCount={tasks.today.length}
        overdueCount={_overdue}
        myTasksCount={_all.length}
        priorityCount={_prio}
        upcomingCount={tasks.upcoming.length}
        setActiveTab={setActiveTab}
        isActive={isActive}
      />

      {/* ── Desktop panel layout ── */}
      <div className="db-desktop-panels" style={{ paddingLeft: '1.5rem', paddingRight: '1.5rem' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', marginBottom: '2rem', marginTop: '1rem' }}>
          <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap' }}>
            <div style={{ flex: '2 1 60%', minWidth: '300px', display: 'flex' }}>
              {renderTaskCard("Due today", tasks.today, "today")}
            </div>
            <div style={{ flex: '1 1 30%', minWidth: '250px', display: 'flex' }}>
              {renderTaskCard("Due within a week", tasks.upcoming, "upcoming")}
            </div>
          </div>
          <div style={{ width: '100%', display: 'flex' }}>
            {renderTaskCard("Backlog Tasks", tasks.backlog, "backlog")}
          </div>
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════
//  EMPLOYEE DASHBOARD
// ══════════════════════════════════════════════════════════
function EmployeeDashboard({ user, onLogout, setActiveTab, handleTaskClick, isActive = true }) {
  const [tasks, setTasks] = useState({ today: [], upcoming: [], backlog: [] });

  const fetchData = useCallback(async () => {
    const pageStartMs = performance.now();
    const apiTimings = [];
    const methodTimings = [];

    try {
        const userName = (user.fullName || user.firstName || '').trim().toLowerCase();

        const tTasks = performance.now();
        const allTasks = await api.get('/tasks?scope=dashboard').catch(() => []);
        const dTasks = Number((performance.now() - tTasks).toFixed(2));
        apiTimings.push({ name: 'GET /tasks', duration: dTasks, items: (allTasks || []).length });

        const m0 = performance.now();
        // Robust assignee matching
        const myTasks = (allTasks || []).filter(t => {
          if (!t.assignees) return false;
          const assigneesList = t.assignees.split(',').map(s => s.trim().toLowerCase());
          const cleanName = userName.replace(/[^a-z0-9]/g, '');
          const cleanEmail = (user.email || '').toLowerCase().trim();
          const cleanEmailPrefix = cleanEmail.split('@')[0].replace(/[^a-z0-9]/g, '');

          return assigneesList.some(assignee => {
            if (user.id && assignee === user.id.toLowerCase().trim()) return true;
            const cleanAssignee = assignee.replace(/[^a-z0-9]/g, '');
            if (assignee === cleanEmail) return true;
            if (cleanAssignee === cleanEmailPrefix) return true;
            if (cleanName && (cleanAssignee.includes(cleanName) || cleanName.includes(cleanAssignee))) return true;
            return false;
          });
        });
        const dMatch = Number((performance.now() - m0).toFixed(2));
        methodTimings.push({ name: 'User Task Assignee Matching', duration: dMatch });

        const m1 = performance.now();
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const todayTime = today.getTime();

        const sevenDaysLater = new Date(today);
        sevenDaysLater.setDate(sevenDaysLater.getDate() + 7);
        const sevenDaysTime = sevenDaysLater.getTime();

        const todayTasks = [];
        const upcomingTasks = [];
        const backlogTasks = [];

        myTasks.forEach(task => {
          if (task.status === 'Delivered' || task.status === 'Prod Verified' || task.status === 'Not an issue') return;

          if (task.dueDate) {
            const d = new Date(task.dueDate);
            d.setHours(0, 0, 0, 0);
            const dueTime = d.getTime();

            if (dueTime < todayTime) {
              backlogTasks.push(task);
            } else if (dueTime === todayTime) {
              todayTasks.push(task);
            } else if (dueTime > todayTime && dueTime <= sevenDaysTime) {
              upcomingTasks.push(task);
            }
          }
        });
        const dCat = Number((performance.now() - m1).toFixed(2));
        methodTimings.push({ name: 'Task Categorization (Today/Upcoming/Backlog)', duration: dCat });

        const m2 = performance.now();
        upcomingTasks.sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));
        const dSort = Number((performance.now() - m2).toFixed(2));
        methodTimings.push({ name: 'Task Sorting (Due Date asc)', duration: dSort });

        setTasks({ today: todayTasks, upcoming: upcomingTasks, backlog: backlogTasks });

        logDashboardPerformance('Employee Dashboard', apiTimings, methodTimings, pageStartMs);

      } catch (error) {
        console.error("Error fetching dashboard data:", error);
      }
  }, [user]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useAutoRefresh(fetchData, isActive, ['/tasks', '/projects', '/wishlists']);

  const renderTaskCard = (title, tasksList, type) => {
    const isBacklog = type === 'backlog';
    const displayedTasks = isBacklog ? tasksList : tasksList.slice(0, 5);

    return (
      <div className={`panel-card task-card-${type}`} style={{ flex: 1, minWidth: '300px', display: 'flex', flexDirection: 'column' }}>
        <div className="panel-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
          <h3 className="panel-title">{title}</h3>
          <span style={{ background: '#e2e8f0', padding: '2px 8px', borderRadius: '12px', fontSize: '0.8rem', fontWeight: 600 }}>{tasksList.length}</span>
        </div>
        <div className="list-group" style={{ 
          maxHeight: isBacklog ? 'calc(100vh - 320px)' : '300px', 
          minHeight: isBacklog ? '380px' : undefined, 
          overflowY: 'auto',
          flex: 1
        }}>
          {tasksList.length === 0 ? (
            <p style={{ color: '#94a3b8', padding: '1rem', textAlign: 'center', fontSize: '0.9rem' }}>No tasks found.</p>
          ) : (
            displayedTasks.map((t, i) => (
              <div key={i} className="list-item" style={{ cursor: 'pointer', padding: '0.75rem', borderBottom: '1px solid #f1f5f9', display: 'flex', flexDirection: 'column', gap: '4px' }} onClick={() => handleTaskClick ? handleTaskClick(t) : (setActiveTab && setActiveTab('tasks'))}>
                <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
                  <span style={{ fontWeight: 600, fontSize: '0.9rem', color: isBacklog ? '#ef4444' : '#1e293b' }}>{t.title}</span>
                  <span className={`status-badge status-${t.status.toLowerCase().replace(' ', '-')}`} style={{ fontSize: '0.7rem' }}>{t.status}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                  <span style={{ fontSize: '0.75rem', color: '#64748b' }}>{t.taskNo || `TSK-${t.id?.substring(0, 4)}`} • {t.priority}</span>
                  <span style={{ fontSize: '0.75rem', color: '#64748b' }}>{t.dueDate ? new Date(t.dueDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'No Date'}</span>
                </div>
              </div>
            ))
          )}
          {tasksList.length > 5 && (
            <button 
              onClick={() => handleTaskClick ? handleTaskClick(null) : (setActiveTab && setActiveTab('tasks'))} 
              style={{ 
                width: '100%', 
                padding: '0.6rem', 
                background: '#f8fafc', 
                border: 'none', 
                color: '#2563eb', 
                fontSize: '0.85rem', 
                cursor: 'pointer', 
                fontWeight: 600, 
                borderTop: '1px solid #f1f5f9',
                position: isBacklog ? 'sticky' : 'static',
                bottom: isBacklog ? 0 : undefined
              }}
            >
              View All {tasksList.length} Tasks →
            </button>
          )}
        </div>
      </div>
    );
  };

  // Employee derived counts
  const _enow = new Date(); _enow.setHours(0, 0, 0, 0);
  const _eall = [...tasks.today, ...tasks.upcoming, ...tasks.backlog];
  const _eovd = _eall.filter(t => { if (!t.dueDate) return false; const d = new Date(t.dueDate); d.setHours(0, 0, 0, 0); return d < _enow; }).length;
  const _eprio = _eall.filter(t => t.priority === 'High' || t.priority === 'Critical').length;

  // eslint-disable-next-line no-unused-vars
  const _ecards = [
    {
      label: 'Due today',
      count: tasks.today.length,
      bg: 'linear-gradient(135deg,#7c3aed,#6366f1)',
      icon: (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5">
          <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
          <line x1="16" y1="2" x2="16" y2="6"></line>
          <line x1="8" y1="2" x2="8" y2="6"></line>
          <line x1="3" y1="10" x2="21" y2="10"></line>
        </svg>
      )
    },
    {
      label: 'Backlog',
      count: _eovd,
      bg: 'linear-gradient(135deg,#ef4444,#f97316)',
      icon: (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
          <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
        </svg>
      ),
      warn: true
    },
    {
      label: 'My Priorities',
      count: _eprio,
      bg: 'linear-gradient(135deg,#f97316,#fb923c)',
      icon: (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"></path>
          <line x1="4" y1="22" x2="4" y2="15"></line>
        </svg>
      )
    },
    {
      label: 'Due within a week',
      count: tasks.upcoming.length,
      bg: 'linear-gradient(135deg,#f59e0b,#fbbf24)',
      icon: (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
          <polyline points="14 2 14 8 20 8"></polyline>
          <line x1="16" y1="13" x2="8" y2="13"></line>
          <line x1="16" y1="17" x2="8" y2="17"></line>
          <polyline points="10 9 9 9 8 9"></polyline>
        </svg>
      )
    },
    {
      label: 'My Tasks',
      count: _eall.length,
      bg: 'linear-gradient(135deg,#2563eb,#60a5fa)',
      icon: (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5">
          <polyline points="9 11 12 14 22 4"></polyline>
          <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"></path>
        </svg>
      )
    },
    {
      label: 'Backlog',
      count: tasks.backlog.length,
      bg: 'linear-gradient(135deg,#0d9488,#14b8a6)',
      icon: (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5">
          <circle cx="12" cy="12" r="10"></circle>
          <polyline points="12 6 12 12 16 14"></polyline>
        </svg>
      )
    },
  ];

  // eslint-disable-next-line no-unused-vars
  const recents = _eall
    .map(t => ({ type: 'task', id: t.id, name: t.title, date: t.createdAt || '' }))
    .sort((a, b) => new Date(b.date) - new Date(a.date))
    .slice(0, 15);

  return (
    <div className="db-overview-page">
      {/* ── Mobile Home (ClickUp-style) ── */}
      <MobileHomeDashboard
        user={user}
        todayCount={tasks.today.length}
        overdueCount={_eovd}
        myTasksCount={_eall.length}
        priorityCount={_eprio}
        upcomingCount={tasks.upcoming.length}
        setActiveTab={setActiveTab}
        isActive={isActive}
      />

      {/* ── Desktop panel layout ── */}
      <div className="db-desktop-panels" style={{ paddingLeft: '1.5rem', paddingRight: '1.5rem' }}>
        <div style={{ marginTop: '1rem', marginBottom: '1.5rem' }}>
          <h3 className="tasks-title" style={{ marginBottom: '1rem' }}>My Tasks</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap' }}>
              <div style={{ flex: '2 1 60%', minWidth: '300px', display: 'flex' }}>
                {renderTaskCard("Due today", tasks.today, "today")}
              </div>
              <div style={{ flex: '1 1 30%', minWidth: '250px', display: 'flex' }}>
                {renderTaskCard("Due within a week", tasks.upcoming, "upcoming")}
              </div>
            </div>
            <div style={{ width: '100%', display: 'flex' }}>
              {renderTaskCard("Backlog Tasks", tasks.backlog, "backlog")}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ══════════════════════════════════════════════════════════
//  ROOT — ENTRY POINT
// ══════════════════════════════════════════════════════════


export default function LoginWithRoles() {
  // Restores the session on hard refresh
  const [user, setUser] = useState(getSessionUser);
  const [isRegistering, setIsRegistering] = useState(false);
  const [isForgotPwd, setIsForgotPwd] = useState(false);
  const [loginNotice, setLoginNotice] = useState('');

  const handleLogin = (u) => {
    setLoginNotice('');
    api.clearCache();
    saveSessionUser(u);
    setUser(u);
  };

  const handleLogout = () => {
    clearSessionUser();
    api.clearCache();
    setUser(null);
    window.history.pushState(null, '', '/');
  };

  useEffect(() => onSignedOutElsewhere(handleLogout), []);

  useEffect(() => {
    const handleExpired = () => {
      setLoginNotice('Your session has expired. Please sign in again.');
      handleLogout();
    };
    window.addEventListener('crmSessionExpired', handleExpired);
    return () => window.removeEventListener('crmSessionExpired', handleExpired);
  }, []);

  // A new employee works only on their onboarding until an Admin finishes it. Admins are never held back.
  const role = (user?.role || '').toLowerCase();
  const mayBeOnboarding = Boolean(user?.token) && !user.mustChangePassword && role !== 'admin' && role !== 'prospective';
  const [checked, setChecked] = useState({ token: null, onboarding: false }); // The answer, and whose login it is for
  const onboarding = !mayBeOnboarding ? false : checked.token === user.token ? checked.onboarding : null; // null while checking
  useEffect(() => {
    if (!mayBeOnboarding) return;
    const token = user.token;
    api.get(`/hr/employees/${user.id}`, { fresh: true })
      .then(employee => setChecked({ token, onboarding: employee.lifecycle === 'Onboarding' }))
      .catch(() => setChecked({ token, onboarding: false })); // The server still blocks what they may not use, and says so below
  }, [mayBeOnboarding, user?.id, user?.token]);
  useEffect(() => {
    const handleBlocked = () => setChecked({ token: getSessionUser()?.token || null, onboarding: true });
    window.addEventListener('crmOnboardingRequired', handleBlocked);
    return () => window.removeEventListener('crmOnboardingRequired', handleBlocked);
  }, []);

  if (!user) {
    if (isRegistering) {
      return <RegisterPage onRegister={handleLogin} onLoginClick={() => setIsRegistering(false)} />;
    }
    if (isForgotPwd) {
      return <ForgotPasswordPage onBackToLogin={() => setIsForgotPwd(false)} />;
    }
    return <LoginPage notice={loginNotice} onLogin={handleLogin} onRegisterClick={() => setIsRegistering(true)} onForgotPasswordClick={() => setIsForgotPwd(true)} />;
  }

  if (user.mustChangePassword) {
    const { mustChangePassword, ...rest } = user;
    return <ChangePasswordPage user={user} onLogout={handleLogout} onDone={token => handleLogin({ ...rest, token })} />;
  }

  // Not joined yet: only their documents and offer letter, which is also all the server allows them
  if ((user.role || '').toLowerCase() === 'prospective') {
    return <CandidatePortal user={user} onLogout={handleLogout} />;
  }

  if (onboarding === null) return <div className="emp-portal" aria-busy="true" />;
  if (onboarding) {
    return <OnboardingPortal user={user} onLogout={handleLogout} onFinished={() => { api.clearCache(); setChecked({ token: user.token, onboarding: false }); }} />;
  }

  return (
    <>
      <PermissionProvider userRole={user.role}>
        <DashboardContainer user={user} onLogout={handleLogout} />
      </PermissionProvider>
    </>
  );
}

function DashboardContainer({ user, onLogout }) {
  const { getLevel } = usePermissions();
  const dashboardView = getLevel('dashboard', 'view');

  const renderOverview = (setActiveTab, handleTaskClick, isActive = true) => {
    if (dashboardView === 'None' && user.role?.toLowerCase() !== 'admin') {
      return (
        <div className="db-overview-page" style={{ padding: '2rem 3rem' }}>
          <h3>Access Denied</h3>
          <p style={{ color: '#64748b', fontSize: '0.9rem', marginTop: '0.5rem' }}>You do not have permission to view the dashboard overview.</p>
        </div>
      );
    }
    if (dashboardView === 'All' || user.role?.toLowerCase() === 'admin') {
      return <AdminDashboard user={user} onLogout={onLogout} setActiveTab={setActiveTab} handleTaskClick={handleTaskClick} isActive={isActive} />;
    }
    return <EmployeeDashboard user={user} onLogout={onLogout} setActiveTab={setActiveTab} handleTaskClick={handleTaskClick} isActive={isActive} />;
  };

  return (
    <DashboardLayout 
      user={user} 
      onLogout={onLogout} 
      renderOverview={renderOverview} 
    />
  );
}

