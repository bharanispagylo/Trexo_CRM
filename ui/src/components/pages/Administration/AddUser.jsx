import React, { useState, useEffect } from 'react';
import { api } from '../../../api/client';
import './AddUser.css';
import { useAlert } from '../../../context/AlertContext';
import { isOptionalDocument } from '../../../utils/employeeDocuments';

const PREDEFINED_DOCUMENTS = [
  'Aadhaar Card',
  'PAN Card',
  'Educational Certificates',
  'Experience / Relieving Letter',
  'Passport Size Photo',
  'Bank Account / Passbook',
  'Resume / CV'
];

export default function AddUser({ onBack }) {
  const [roles, setRoles] = useState(['Admin', 'Employee']);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState({});
  const [existingUsers, setExistingUsers] = useState([]);
  const [showPassword, setShowPassword] = useState(false);
  const [selectedDocs, setSelectedDocs] = useState([...PREDEFINED_DOCUMENTS]);
  const [customDocInput, setCustomDocInput] = useState('');
  const [customDocs, setCustomDocs] = useState([]);
  const { alert } = useAlert();


  
  const [form, setForm] = useState({ 
    firstName: '',
    lastName: '',
    fullName: '',
    email: '',
    password: '',
    phoneNo: '',
    empId: '',
    designation: '',
    profileImage: '',
    role: 'Employee',
    status: 'Active'
  });

  const handleFirstNameChange = (val) => {
    setForm(prev => ({
      ...prev,
      firstName: val,
      fullName: `${val} ${prev.lastName || ''}`.trim()
    }));
  };

  const handleLastNameChange = (val) => {
    setForm(prev => ({
      ...prev,
      lastName: val,
      fullName: `${prev.firstName || ''} ${val}`.trim()
    }));
  };

  const togglePredefinedDoc = (docName) => {
    setSelectedDocs(prev =>
      prev.includes(docName) ? prev.filter(d => d !== docName) : [...prev, docName]
    );
  };

  const handleAddCustomDoc = () => {
    const clean = customDocInput.trim();
    if (!clean) return;
    const lower = clean.toLowerCase();
    const existsPredefined = PREDEFINED_DOCUMENTS.find(d => d.toLowerCase() === lower);
    if (existsPredefined) {
      if (!selectedDocs.includes(existsPredefined)) {
        setSelectedDocs(prev => [...prev, existsPredefined]);
      }
      setCustomDocInput('');
      return;
    }
    if (!customDocs.some(d => d.toLowerCase() === lower)) {
      setCustomDocs(prev => [...prev, clean]);
    }
    setCustomDocInput('');
  };

  useEffect(() => {
    const fetchRoles = async () => {
      try {
        const roleData = await api.get('/roles/permissions');
        if (roleData) {
          const dynamicRoles = ['Admin', 'Employee'];
          roleData.forEach(r => {
            const rName = r.role.charAt(0).toUpperCase() + r.role.slice(1).toLowerCase();
            if (!dynamicRoles.includes(rName)) dynamicRoles.push(rName);
          });
          setRoles(dynamicRoles.sort((a, b) => a.localeCompare(b)));
        }
      } catch (error) {
        console.error('Fetch roles error:', error);
      }
    };
    fetchRoles();
  }, []);

  // Fetch existing users for duplicate validation
  useEffect(() => {
    const fetchExistingUsers = async () => {
      try {
        const data = await api.get('/users');
        if (Array.isArray(data)) setExistingUsers(data);
      } catch (err) {
        console.error('Fetch users for validation error:', err);
      }
    };
    fetchExistingUsers();
  }, []);

  // Real-time duplicate check on blur
  const validateEmailDuplicate = (email) => {
    if (!email || !email.trim()) return;
    const emailLower = email.trim().toLowerCase();
    const duplicate = existingUsers.find(u => (u.email || '').toLowerCase() === emailLower);
    if (duplicate) {
      setErrors(prev => ({ ...prev, email: 'This email address already exists' }));
    } else {
      setErrors(prev => { const { email: _, ...rest } = prev; return rest; });
    }
  };

  const validatePhoneDuplicate = (phone) => {
    if (!phone || !phone.trim()) return;
    const phoneClean = phone.replace(/[\s-+()]/g, '');
    if (phoneClean.length < 10) return;
    const duplicate = existingUsers.find(u => {
      const existingClean = (u.phoneNo || '').replace(/[\s-+()]/g, '');
      return existingClean && existingClean === phoneClean;
    });
    if (duplicate) {
      setErrors(prev => ({ ...prev, phoneNo: 'This phone number already exists' }));
    } else {
      setErrors(prev => { const { phoneNo: _, ...rest } = prev; return rest; });
    }
  };

  const handleImageUpload = async (file) => {
    if (!file) return null;
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('upload_preset', process.env.REACT_APP_CLOUDINARY_UPLOAD_PRESET || 'img_default');
      
      const response = await fetch(
        `https://api.cloudinary.com/v1_1/${process.env.REACT_APP_CLOUDINARY_CLOUD_NAME}/image/upload`,
        {
          method: 'POST',
          body: formData,
        }
      );

      const data = await response.json();
      if (data.secure_url) {
        return data.secure_url;
      } else {
        throw new Error(data.error?.message || 'Upload failed');
      }
    } catch (error) {
      console.error('Cloudinary Upload error:', error);
      alert('Failed to upload image: ' + error.message, 'error', 'Upload Failed');
      return null;
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async () => {
    const newErrors = {};
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const phoneRegex = /^\+?[\d\s-]{10,}$/;
    const empIdRegex = /^[A-Z0-9-]{3,10}$/i;
    const singleNameRegex = /^[a-z\s]{2,50}$/i;
    const lastNameRegex = /^[a-z\s]{1,50}$/i;

    if (!form.firstName) newErrors.firstName = "First name is required";
    else if (!singleNameRegex.test(form.firstName)) newErrors.firstName = "Letters only, min 2 chars";

    if (!form.lastName) newErrors.lastName = "Last name is required";
    else if (!lastNameRegex.test(form.lastName)) newErrors.lastName = "Letters only, min 1 char";

    if (!form.email) newErrors.email = "Email is required";
    else if (!emailRegex.test(form.email)) newErrors.email = "Invalid email format";

    if (!form.password) newErrors.password = "Password is required";
    else if (form.password.length < 6) newErrors.password = "Min 6 characters";

    if (!form.phoneNo || !form.phoneNo.trim()) newErrors.phoneNo = "Phone number is required";
    else if (!phoneRegex.test(form.phoneNo)) newErrors.phoneNo = "Min 10 digits";

    if (!form.role || !form.role.trim()) newErrors.role = "Role is required";

    if (form.empId && !empIdRegex.test(form.empId)) newErrors.empId = "3-10 alphanumeric chars";

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    // Check for duplicate email/phone before API call
    const emailLower = form.email.trim().toLowerCase();
    const emailDup = existingUsers.find(u => (u.email || '').toLowerCase() === emailLower);
    if (emailDup) {
      setErrors({ email: 'This email address already exists' });
      return;
    }
    const phoneClean = form.phoneNo.replace(/[\s-+()]/g, '');
    const phoneDup = existingUsers.find(u => {
      const existingClean = (u.phoneNo || '').replace(/[\s-+()]/g, '');
      return existingClean && existingClean === phoneClean;
    });
    if (phoneDup) {
      setErrors({ phoneNo: 'This phone number already exists' });
      return;
    }
    
    setErrors({});
    setLoading(true);
    try {
      const requiredDocuments = [
        ...selectedDocs.map(name => ({ documentName: name, isCustom: false })),
        ...customDocs.map(name => ({ documentName: name, isCustom: true }))
      ];
      await api.post('/users', {
        ...form,
        requiredDocuments
      });
      alert('User added successfully!', 'success', 'User Created');
      onBack();
    } catch (error) {
      console.error('Insert error:', error);
      alert('Failed to add user: ' + error.message, 'error', 'Error');
    } finally {
      setLoading(false);
    }
  };



  if (loading || uploading) return <div className="loading-screen">{loading ? 'Saving User...' : 'Uploading Image...'}</div>;

  return (
    <div className="add-user-page">
      <div className="page-header">
        <h2 className="page-title">Create New User</h2>
        <p className="page-subtitle">Add a new team member to your organization.</p>
      </div>

      <div className="saas-form-container">
        <div className="form-grid">
          <div className="saas-field">
            <label className="saas-label">First Name *</label>
            <input 
              className={`saas-input ${errors.firstName ? 'error' : ''}`} 
              placeholder="John" 
              value={form.firstName} 
              autoComplete="off" 
              onChange={e => handleFirstNameChange(e.target.value)} 
            />
            {errors.firstName && <span className="error-text">{errors.firstName}</span>}
          </div>
          <div className="saas-field">
            <label className="saas-label">Last Name *</label>
            <input 
              className={`saas-input ${errors.lastName ? 'error' : ''}`} 
              placeholder="Doe" 
              value={form.lastName} 
              autoComplete="off" 
              onChange={e => handleLastNameChange(e.target.value)} 
            />
            {errors.lastName && <span className="error-text">{errors.lastName}</span>}
          </div>
          <div className="saas-field">
            <label className="saas-label">Email Address *</label>
            <input
              className={`saas-input ${errors.email ? 'error' : ''}`}
              type="email"
              placeholder="john@example.com"
              value={form.email}
              autoComplete="off"
              onChange={e => {
                const val = e.target.value;
                setForm({...form, email: val});
                const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
                if (emailRegex.test(val.trim())) {
                  validateEmailDuplicate(val);
                } else {
                  setErrors(prev => { const { email: _, ...rest } = prev; return rest; });
                }
              }}
            />
            {errors.email && <span className="error-text">{errors.email}</span>}
          </div>
          <div className="saas-field">
            <label className="saas-label">Password *</label>
            <div style={{ position: 'relative', width: '100%' }}>
              <input 
                className={`saas-input ${errors.password ? 'error' : ''}`} 
                type={showPassword ? "text" : "password"} 
                placeholder="••••••••" 
                value={form.password} 
                autoComplete="new-password" 
                onChange={e => setForm({...form, password: e.target.value})} 
                style={{ paddingRight: '2.5rem' }}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                style={{
                  position: 'absolute',
                  right: '12px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: '#64748b',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '4px',
                  outline: 'none'
                }}
              >
                {showPassword ? (
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>
                ) : (
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>
                )}
              </button>
            </div>
            {errors.password && <span className="error-text">{errors.password}</span>}
          </div>
          <div className="saas-field">
            <label className="saas-label">Phone Number *</label>
            <input
              className={`saas-input ${errors.phoneNo ? 'error' : ''}`}
              placeholder="+1 (555) 000-0000"
              value={form.phoneNo}
              autoComplete="off"
              onChange={e => {
                const val = e.target.value;
                setForm({...form, phoneNo: val});
                validatePhoneDuplicate(val);
              }}
            />
            {errors.phoneNo && <span className="error-text">{errors.phoneNo}</span>}
          </div>
          <div className="saas-field">
            <label className="saas-label">Employee ID</label>
            <input 
              className={`saas-input ${errors.empId ? 'error' : ''}`} 
              placeholder="EMP001" 
              value={form.empId} 
              autoComplete="off" 
              onChange={e => setForm({...form, empId: e.target.value})} 
            />
            {errors.empId && <span className="error-text">{errors.empId}</span>}
          </div>

          <div className="saas-field">
            <label className="saas-label">Designation</label>
            <input className="saas-input" placeholder="Software Engineer" value={form.designation} autoComplete="off" onChange={e => setForm({...form, designation: e.target.value})} />
          </div>
          <div className="saas-field">
            <label className="saas-label">Role *</label>
            <select className={`saas-select ${errors.role ? 'error' : ''}`} value={form.role} onChange={e => setForm({...form, role: e.target.value})}>
              <option value="">Select a Role</option>
              {roles.map(r => <option key={r} value={r}>{r}</option>)}
            </select>
            {errors.role && <span className="error-text">{errors.role}</span>}
          </div>
          <div className="saas-field">
            <label className="saas-label">Status</label>
            <select className="saas-select" value={form.status} onChange={e => setForm({...form, status: e.target.value})}>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
              <option value="Pending">Pending</option>
            </select>
          </div>
          <div className="saas-field full-width">
            <label className="saas-label">Profile Image</label>
            <div className="image-upload-wrapper">
              <input 
                type="file" 
                accept="image/*" 
                onChange={async (e) => {
                  const file = e.target.files[0];
                  const url = await handleImageUpload(file);
                  if (url) setForm({...form, profileImage: url});
                }}
              />
              {uploading && <span className="upload-loader">Uploading...</span>}
              {form.profileImage && (
                <div className="preview-container">
                  <img src={form.profileImage} alt="Preview" className="upload-preview" />
                  <button className="remove-img-btn" onClick={() => setForm({...form, profileImage: ''})}>✕</button>
                </div>
              )}
            </div>
          </div>

          <div className="saas-field full-width">
            <div className="doc-req-header">
              <label className="saas-label">Documents Checklist</label>
              <div className="doc-req-quick-actions">
                <button
                  type="button"
                  className="doc-req-link-btn"
                  onClick={() => setSelectedDocs([...PREDEFINED_DOCUMENTS])}
                >
                  Select All
                </button>
                <span style={{ color: '#cbd5e1' }}>•</span>
                <button
                  type="button"
                  className="doc-req-link-btn"
                  onClick={() => { setSelectedDocs([]); setCustomDocs([]); }}
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="doc-req-card">
              <div className="doc-req-grid">
                {PREDEFINED_DOCUMENTS.map(docName => {
                  const checked = selectedDocs.includes(docName);
                  return (
                    <label key={docName} className={`doc-req-item ${checked ? 'checked' : ''}`}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => togglePredefinedDoc(docName)}
                      />
                      <span>{docName}{isOptionalDocument(docName, form.role) ? ' (Optional)' : ''}</span>
                    </label>
                  );
                })}
              </div>

              <div className="doc-req-custom-row">
                <input
                  type="text"
                  className="saas-input doc-req-custom-input"
                  placeholder="Add custom document name (e.g. Police Clearance Certificate)"
                  value={customDocInput}
                  onChange={e => setCustomDocInput(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomDoc();
                    }
                  }}
                />
                <button
                  type="button"
                  className="doc-req-add-btn"
                  onClick={handleAddCustomDoc}
                >
                  + Add Custom
                </button>
              </div>

              {customDocs.length > 0 && (
                <div className="doc-req-custom-tags">
                  {customDocs.map(cDoc => (
                    <span key={cDoc} className="doc-req-custom-tag">
                      <span>{cDoc}</span>
                      <button
                        type="button"
                        onClick={() => setCustomDocs(prev => prev.filter(d => d !== cDoc))}
                        title="Remove"
                      >
                        ✕
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div className="doc-req-summary">
                {selectedDocs.length + customDocs.length === 0
                  ? 'No documents selected yet. You can also add documents later in the Documents tab of the employee record.'
                  : `${selectedDocs.length + customDocs.length} document${selectedDocs.length + customDocs.length > 1 ? 's' : ''} will be assigned to this employee.`}
              </div>
            </div>
          </div>
        </div>

        <div className="form-actions">
          <button className="saas-btn-secondary" onClick={onBack}>Cancel</button>
          <button className="saas-btn-primary" onClick={handleSave} disabled={loading || uploading}>
            {loading ? 'Saving...' : 'Save User'}
          </button>
        </div>
      </div>
    </div>
  );
}

