import React, { useState, useRef, useEffect, useCallback } from 'react';
import { api } from '../../../api/client';
import { scanVisitingCardImage } from '../../../utils/cardScanner';
import { useAlert } from '../../../context/AlertContext';
import './CrmModule.css';

export default function CrmCardScannerModal({
  isOpen,
  onClose,
  targetLabel = 'Scanned Contacts',
  onSaved,
  onNavigate
}) {
  const [scanMode, setScanMode] = useState('upload'); // 'upload' | 'camera'
  const [previewUrl, setPreviewUrl] = useState('');
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState(0);
  const [extracted, setExtracted] = useState(null);
  const [showRawText, setShowRawText] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');

  const fileInputRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const { toast } = useAlert();

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Camera access is not supported in this browser or context (requires HTTPS/localhost).');
      return;
    }
    stopCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      });
    } catch (err) {
      console.error('Camera start failed:', err);
      setCameraError(
        err.name === 'NotAllowedError'
          ? 'Camera permission denied. Please allow camera access in browser settings or switch to Upload Photo.'
          : err.message || 'Unable to access camera on this device.'
      );
      setCameraActive(false);
    }
  }, [stopCamera]);

  useEffect(() => {
    return () => {
      stopCamera();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      setScanMode('upload');
      setScanning(false);
      setSaving(false);
      setProgress(0);
      setExtracted(null);
      setShowRawText(false);
      setCameraError('');
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        setPreviewUrl('');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && scanMode === 'camera' && !previewUrl) {
      startCamera();
    } else if (scanMode !== 'camera') {
      stopCamera();
    }
  }, [isOpen, scanMode, previewUrl, startCamera, stopCamera]);

  if (!isOpen) return null;

  const handleFileSelected = async (file) => {
    if (!file) return;
    stopCamera();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const nextUrl = URL.createObjectURL(file);
    setPreviewUrl(nextUrl);
    setScanning(true);
    setProgress(0);
    setExtracted(null);
    try {
      const parsed = await scanVisitingCardImage(file, (pct) => setProgress(pct));
      setExtracted(parsed);
      if (!parsed.rawText) {
        toast('Could not detect text on this image. Please try a clearer photo.', 'warning');
      } else {
        toast('Card details extracted! Review and save to Scanned Contacts.', 'success');
      }
    } catch (err) {
      console.error('Visiting card scan failed:', err);
      toast(err.message || 'Failed to scan visiting card', 'error');
    } finally {
      setScanning(false);
    }
  };

  const handleCapturePhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      toast('Camera feed is still initializing. Wait a moment and try again.', 'warning');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          toast('Failed to capture camera frame', 'error');
          return;
        }
        const capturedFile = new File([blob], `visiting-card-${Date.now()}.png`, { type: 'image/png' });
        handleFileSelected(capturedFile);
      },
      'image/png',
      0.95
    );
  };

  const resetCapture = () => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl('');
    }
    setExtracted(null);
    if (scanMode === 'camera') {
      startCamera();
    } else {
      fileInputRef.current?.click();
    }
  };

  const saveScannedCard = async (openScannedSection = false) => {
    if (!extracted) return;
    setSaving(true);
    try {
      const saved = await api.post('/crm/scanned-contacts', {
        name: extracted.name,
        company: extracted.company,
        designation: extracted.designation,
        email: extracted.email,
        phone: extracted.phone,
        alternatePhone: extracted.alternatePhone,
        website: extracted.website,
        address: extracted.address,
        rawText: extracted.rawText,
        scannedFrom: targetLabel || 'Scanned Contacts'
      });
      toast('Saved to Scanned Contacts!', 'success');
      stopCamera();
      if (onSaved) onSaved(saved);
      onClose();
      if (openScannedSection && onNavigate) {
        onNavigate('crm-scanned-contacts');
      }
    } catch (err) {
      toast(err.message || 'Failed to save scanned contact', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="crm-modal-backdrop" onClick={() => { stopCamera(); onClose(); }}>
      <div className="crm-modal-card" style={{ maxWidth: '720px' }} onClick={(e) => e.stopPropagation()}>
        <div className="crm-modal-header">
          <div>
            <h3 className="crm-modal-title">Scan Visiting Card</h3>
            <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
              Upload a photo or use your live camera. Extracted cards are saved to <strong>Scanned Contacts</strong> where you can convert them into Contacts or Leads.
            </div>
          </div>
          <button type="button" className="crm-btn-icon-ghost" onClick={() => { stopCamera(); onClose(); }}>✕</button>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.9rem' }}>
          <button
            type="button"
            className={scanMode === 'upload' ? 'crm-btn-primary' : 'crm-btn-secondary'}
            style={{ fontSize: '12.5px', padding: '0.42rem 0.9rem' }}
            onClick={() => {
              setScanMode('upload');
              setCameraError('');
            }}
          >
            Upload Photo
          </button>
          <button
            type="button"
            className={scanMode === 'camera' ? 'crm-btn-primary' : 'crm-btn-secondary'}
            style={{ fontSize: '12.5px', padding: '0.42rem 0.9rem' }}
            onClick={() => {
              setPreviewUrl('');
              setExtracted(null);
              setScanMode('camera');
            }}
          >
            Use Live Camera
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          style={{ display: 'none' }}
          onChange={(e) => handleFileSelected(e.target.files?.[0])}
        />

        {scanMode === 'camera' && !previewUrl ? (
          <div style={{ background: '#0f172a', borderRadius: '10px', padding: '0.75rem', textAlign: 'center' }}>
            {cameraError ? (
              <div style={{ padding: '2rem 1rem', color: '#fca5a5', fontSize: '13px' }}>
                <div style={{ marginBottom: '0.75rem' }}>{cameraError}</div>
                <button type="button" className="crm-btn-secondary" onClick={startCamera}>
                  Retry Camera
                </button>
              </div>
            ) : (
              <>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  style={{
                    width: '100%',
                    maxHeight: '280px',
                    borderRadius: '8px',
                    background: '#020617',
                    objectFit: 'cover'
                  }}
                />
                <div style={{ display: 'flex', justifyContent: 'center', gap: '0.6rem', marginTop: '0.75rem' }}>
                  <button
                    type="button"
                    className="crm-btn-primary"
                    disabled={!cameraActive || scanning}
                    onClick={handleCapturePhoto}
                  >
                    Capture & Scan Card
                  </button>
                  <button
                    type="button"
                    className="crm-btn-secondary"
                    onClick={() => setScanMode('upload')}
                  >
                    Switch to File Upload
                  </button>
                </div>
              </>
            )}
          </div>
        ) : (
          <div
            className="crm-card-scan-dropzone"
            onClick={() => !scanning && fileInputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (!scanning && e.dataTransfer.files?.[0]) {
                handleFileSelected(e.dataTransfer.files[0]);
              }
            }}
          >
            {previewUrl ? (
              <img src={previewUrl} alt="Visiting card preview" className="crm-card-scan-preview" />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.45rem' }}>
                <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="#2563eb" strokeWidth="1.8">
                  <rect x="3" y="5" width="18" height="14" rx="2" />
                  <circle cx="8.5" cy="10.5" r="1.5" />
                  <path d="M13 10h5M13 14h5M7 15c0-1 1-1.5 1.5-1.5S10 14 10 15" />
                </svg>
                <strong style={{ fontSize: '13px', color: '#0f172a' }}>Click to upload or drop visiting card image</strong>
                <span style={{ fontSize: '11.5px', color: '#64748b' }}>Supports JPG, PNG, WebP photos</span>
              </div>
            )}
          </div>
        )}

        {previewUrl && !scanning && (
          <div style={{ display: 'flex', justifyContent: 'center', gap: '0.5rem', marginTop: '0.6rem' }}>
            <button
              type="button"
              className="crm-btn-secondary"
              style={{ padding: '0.32rem 0.75rem', fontSize: '12px' }}
              onClick={resetCapture}
            >
              {scanMode === 'camera' ? 'Retake Camera Photo' : 'Upload Different Card'}
            </button>
          </div>
        )}

        {scanning && (
          <div style={{ marginTop: '1rem', padding: '0.85rem', borderRadius: '8px', background: '#eff6ff', border: '1px solid #bfdbfe' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', fontWeight: 600, color: '#1d4ed8', marginBottom: '0.45rem' }}>
              <span>Scanning visiting card...</span>
              <span>{progress}%</span>
            </div>
            <div className="crm-stage-track">
              <div className="crm-stage-fill" style={{ width: `${progress}%` }} />
            </div>
          </div>
        )}

        {extracted && !scanning && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveScannedCard(false);
            }}
            style={{ marginTop: '1rem' }}
          >
            <div className="crm-form-grid">
              <div className="crm-form-field">
                <label className="crm-field-label">Extracted Name</label>
                <input
                  className="crm-input"
                  value={extracted.name}
                  onChange={(e) => setExtracted({ ...extracted, name: e.target.value })}
                />
              </div>
              <div className="crm-form-field">
                <label className="crm-field-label">Extracted Company</label>
                <input
                  className="crm-input"
                  value={extracted.company}
                  onChange={(e) => setExtracted({ ...extracted, company: e.target.value })}
                />
              </div>
              <div className="crm-form-field">
                <label className="crm-field-label">Designation / Role</label>
                <input
                  className="crm-input"
                  value={extracted.designation}
                  onChange={(e) => setExtracted({ ...extracted, designation: e.target.value })}
                />
              </div>
              <div className="crm-form-field">
                <label className="crm-field-label">Email</label>
                <input
                  className="crm-input"
                  value={extracted.email}
                  onChange={(e) => setExtracted({ ...extracted, email: e.target.value })}
                />
              </div>
              <div className="crm-form-field">
                <label className="crm-field-label">Phone Number</label>
                <input
                  className="crm-input"
                  value={extracted.phone}
                  onChange={(e) => setExtracted({ ...extracted, phone: e.target.value })}
                />
              </div>
              <div className="crm-form-field">
                <label className="crm-field-label">Website</label>
                <input
                  className="crm-input"
                  value={extracted.website}
                  onChange={(e) => setExtracted({ ...extracted, website: e.target.value })}
                />
              </div>
              <div className="crm-form-field full">
                <label className="crm-field-label">Address</label>
                <input
                  className="crm-input"
                  value={extracted.address}
                  onChange={(e) => setExtracted({ ...extracted, address: e.target.value })}
                />
              </div>
            </div>

            {extracted.rawText && (
              <div style={{ marginTop: '0.65rem' }}>
                <button
                  type="button"
                  className="crm-link-btn"
                  style={{ fontSize: '11.5px' }}
                  onClick={() => setShowRawText((v) => !v)}
                >
                  {showRawText ? 'Hide OCR Raw Text' : 'Show OCR Raw Text'}
                </button>
                {showRawText && <pre className="crm-ocr-raw-box">{extracted.rawText}</pre>}
              </div>
            )}

            <div className="crm-modal-actions">
              <button type="button" className="crm-btn-secondary" onClick={() => { stopCamera(); onClose(); }}>
                Cancel
              </button>
              {onNavigate && targetLabel !== 'Scanned Contacts' && (
                <button
                  type="button"
                  className="crm-btn-secondary"
                  disabled={saving}
                  onClick={() => saveScannedCard(true)}
                >
                  {saving ? 'Saving...' : 'Save & View Scanned Contacts'}
                </button>
              )}
              <button type="submit" className="crm-btn-primary" disabled={saving}>
                {saving ? 'Saving...' : 'Save to Scanned Contacts'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
