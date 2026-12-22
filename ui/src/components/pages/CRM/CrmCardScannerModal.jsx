import React, { useState, useRef, useEffect, useCallback } from 'react';
import { api } from '../../../api/client';
import { scanVisitingCardImage, formatOcrRawText } from '../../../utils/cardScanner';
import { useAlert } from '../../../context/AlertContext';
import { getModalBackdropProps } from './crmModalUtils';
import './CrmModule.css';

export default function CrmCardScannerModal({
  isOpen,
  onClose,
  targetLabel = 'Scanned Contacts',
  onSaved,
  onNavigate
}) {
  const [scanMode, setScanMode] = useState('upload'); // 'upload' | 'camera'
  const [frontFile, setFrontFile] = useState(null);
  const [frontPreviewUrl, setFrontPreviewUrl] = useState('');
  const [backFile, setBackFile] = useState(null);
  const [backPreviewUrl, setBackPreviewUrl] = useState('');
  const [cameraSide, setCameraSide] = useState('front'); // 'front' | 'back' | null
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState(0);
  const [extracted, setExtracted] = useState(null);
  const [scanError, setScanError] = useState('');
  const [showRawText, setShowRawText] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [scanStatusLabel, setScanStatusLabel] = useState('Scanning visiting card with Gemini AI...');
  const [batchCards, setBatchCards] = useState([]);
  const [batchPreviews, setBatchPreviews] = useState([]);
  const [singleDuplicate, setSingleDuplicate] = useState(null);

  const fileInputRef = useRef(null);
  const backFileInputRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const cameraTokenRef = useRef(0);
  const isOpenRef = useRef(isOpen);
  const scanModeRef = useRef(scanMode);
  const { toast } = useAlert();

  useEffect(() => {
    isOpenRef.current = isOpen;
  }, [isOpen]);

  useEffect(() => {
    scanModeRef.current = scanMode;
  }, [scanMode]);

  const stopCamera = useCallback(() => {
    cameraTokenRef.current += 1;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch (e) {
          // ignore track stop error
        }
      });
      streamRef.current = null;
    }
    const videoEl = videoRef.current;
    if (videoEl) {
      if (videoEl.srcObject && typeof videoEl.srcObject.getTracks === 'function') {
        videoEl.srcObject.getTracks().forEach((track) => {
          try {
            track.stop();
          } catch (e) {
            // ignore
          }
        });
      }
      try {
        videoEl.pause();
        videoEl.srcObject = null;
        videoEl.removeAttribute('src');
        videoEl.load();
      } catch (e) {
        // ignore video cleanup error
      }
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
    const requestToken = ++cameraTokenRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false
      });
      // Immediately release hardware if modal was closed or switched mode while prompt was open
      if (
        requestToken !== cameraTokenRef.current ||
        !isOpenRef.current ||
        scanModeRef.current !== 'camera'
      ) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      setCameraActive(true);
    } catch (err) {
      if (requestToken !== cameraTokenRef.current) return;
      console.error('Camera start failed:', err);
      setCameraError(
        err.name === 'NotAllowedError'
          ? 'Camera permission denied. Please allow camera access in browser settings or switch to Upload Photo.'
          : err.message || 'Unable to access camera on this device.'
      );
      setCameraActive(false);
    }
  }, [stopCamera]);

  const showingLiveCameraFeed = scanMode === 'camera' && Boolean(cameraSide);

  // Attach active MediaStream reliably whenever <video> renders
  useEffect(() => {
    if (isOpen && showingLiveCameraFeed && cameraActive && streamRef.current && videoRef.current) {
      if (videoRef.current.srcObject !== streamRef.current) {
        videoRef.current.srcObject = streamRef.current;
      }
    }
  }, [isOpen, showingLiveCameraFeed, cameraActive]);

  useEffect(() => {
    return () => {
      stopCamera();
      if (frontPreviewUrl) URL.revokeObjectURL(frontPreviewUrl);
      if (backPreviewUrl) URL.revokeObjectURL(backPreviewUrl);
      batchPreviews.forEach((url) => URL.revokeObjectURL(url));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      setScanMode('upload');
      setCameraSide('front');
      setScanning(false);
      setSaving(false);
      setProgress(0);
      setExtracted(null);
      setBatchCards([]);
      setSingleDuplicate(null);
      setScanError('');
      setShowRawText(false);
      setCameraError('');
      setScanStatusLabel('Scanning visiting card with Gemini AI...');
      setFrontFile(null);
      setBackFile(null);
      if (frontPreviewUrl) {
        URL.revokeObjectURL(frontPreviewUrl);
        setFrontPreviewUrl('');
      }
      if (backPreviewUrl) {
        URL.revokeObjectURL(backPreviewUrl);
        setBackPreviewUrl('');
      }
      if (batchPreviews.length > 0) {
        batchPreviews.forEach((url) => URL.revokeObjectURL(url));
        setBatchPreviews([]);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && showingLiveCameraFeed) {
      startCamera();
    } else {
      stopCamera();
    }
  }, [isOpen, showingLiveCameraFeed, cameraSide, startCamera, stopCamera]);

  const handleClose = () => {
    stopCamera();
    onClose();
  };

  if (!isOpen) return null;

  const toBatchEntry = (card, idx, dupInfo = null) => ({
    ...card,
    _batchId: `card_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
    isDuplicate: Boolean(dupInfo?.isDuplicate),
    duplicateName: dupInfo?.matchedName || '',
    duplicateBy: dupInfo?.matchedBy || '',
    selected: !dupInfo?.isDuplicate,
    expanded: idx === 0 && !dupInfo?.isDuplicate
  });

  const checkCardDuplicates = async (cards) => {
    try {
      const res = await api.post('/crm/scanned-contacts/check-duplicates', { cards });
      return Array.isArray(res?.results) ? res.results : [];
    } catch {
      return [];
    }
  };

  const runScan = async (nextFrontFile, nextBackFile) => {
    if (!nextFrontFile) return;
    setScanning(true);
    setProgress(0);
    setScanError('');
    setSingleDuplicate(null);
    setScanStatusLabel(
      nextBackFile
        ? 'Scanning Front & Back sides with Gemini AI...'
        : 'Scanning visiting card with Gemini AI...'
    );
    try {
      const parsed = await scanVisitingCardImage(nextFrontFile, (pct) => setProgress(pct), nextBackFile);
      const detectedList = Array.isArray(parsed?.cards) && parsed.cards.length > 0 ? parsed.cards : [parsed];
      const dupResults = await checkCardDuplicates(detectedList);
      if (!nextBackFile && detectedList.length > 1) {
        setExtracted(null);
        const annotated = detectedList.map((card, i) => toBatchEntry(card, i, dupResults[i]));
        setBatchCards(annotated);
        const newCount = annotated.filter((c) => !c.isDuplicate).length;
        const dupCount = annotated.length - newCount;
        toast(
          dupCount > 0
            ? `Detected ${annotated.length} card(s): ${newCount} new, ${dupCount} already scanned.`
            : `Detected ${annotated.length} visiting cards in this photo! Review and save all.`,
          dupCount > 0 && newCount === 0 ? 'warning' : 'success'
        );
      } else {
        setBatchCards([]);
        setExtracted(parsed);
        const firstDup = dupResults[0]?.isDuplicate ? dupResults[0] : null;
        setSingleDuplicate(firstDup);
        if (firstDup) {
          toast(`Already scanned: "${firstDup.matchedName}" is already in Scanned Contacts.`, 'warning');
        } else {
          toast(
            nextBackFile
              ? 'Both sides extracted! Review details and save.'
              : 'Card details extracted! Review and save to Scanned Contacts.',
            'success'
          );
        }
      }
    } catch (err) {
      console.error('Visiting card scan failed:', err);
      const errMsg = err.message || 'Failed to scan visiting card';
      setScanError(errMsg);
      toast(errMsg, 'error');
    } finally {
      setScanning(false);
    }
  };

  const handleBatchFilesSelected = async (fileList) => {
    const files = Array.from(fileList || []).filter(
      (f) => f && (f.type?.startsWith('image/') || /\.(jpg|jpeg|png|webp|heic|gif)$/i.test(f.name || ''))
    );
    if (files.length === 0) return;
    if (files.length === 1) {
      await handleFrontSelected(files[0]);
      return;
    }

    stopCamera();
    setCameraSide(null);
    if (frontPreviewUrl) URL.revokeObjectURL(frontPreviewUrl);
    if (backPreviewUrl) URL.revokeObjectURL(backPreviewUrl);
    batchPreviews.forEach((url) => URL.revokeObjectURL(url));

    const urls = files.map((f) => URL.createObjectURL(f));
    setFrontFile(null);
    setFrontPreviewUrl('');
    setBackFile(null);
    setBackPreviewUrl('');
    setExtracted(null);
    setSingleDuplicate(null);
    setBatchPreviews(urls);
    setBatchCards([]);
    setScanning(true);
    setProgress(0);
    setScanError('');

    const rawCollected = [];
    const failedFiles = [];
    for (let i = 0; i < files.length; i += 1) {
      setScanStatusLabel(`Scanning image ${i + 1} of ${files.length} with Gemini AI...`);
      try {
        const res = await scanVisitingCardImage(files[i], (pct) => {
          const overall = Math.round(((i + pct / 100) / files.length) * 100);
          setProgress(overall);
        });
        const list = Array.isArray(res?.cards) && res.cards.length > 0 ? res.cards : [res];
        list.forEach((card) => rawCollected.push(card));
      } catch (err) {
        failedFiles.push(`${files[i].name}: ${err.message || 'Scan failed'}`);
      }
    }

    setScanning(false);
    setProgress(100);
    if (rawCollected.length === 0) {
      const msg = failedFiles[0] || 'Could not extract any visiting cards from the selected images.';
      setScanError(msg);
      toast(msg, 'error');
      return;
    }

    const dupResults = await checkCardDuplicates(rawCollected);
    const annotated = rawCollected.map((card, idx) => toBatchEntry(card, idx, dupResults[idx]));
    const newCount = annotated.filter((c) => !c.isDuplicate).length;
    const dupCount = annotated.length - newCount;

    setBatchCards(annotated);
    if (failedFiles.length > 0) {
      setScanError(`Skipped ${failedFiles.length} image(s): ${failedFiles[0]}`);
    }
    toast(
      dupCount > 0
        ? `Extracted ${annotated.length} card(s): ${newCount} new, ${dupCount} already scanned.`
        : `Extracted ${annotated.length} visiting card(s)! Review and save.`,
      dupCount > 0 && newCount === 0 ? 'warning' : 'success'
    );
  };

  const handleFrontSelected = async (file) => {
    if (!file) return;
    stopCamera();
    setCameraSide(null);
    if (frontPreviewUrl) URL.revokeObjectURL(frontPreviewUrl);
    batchPreviews.forEach((url) => URL.revokeObjectURL(url));
    setBatchPreviews([]);
    setBatchCards([]);
    const nextUrl = URL.createObjectURL(file);
    setFrontFile(file);
    setFrontPreviewUrl(nextUrl);
    await runScan(file, backFile);
  };

  const handleBackSelected = async (file) => {
    if (!file) return;
    stopCamera();
    setCameraSide(null);
    if (backPreviewUrl) URL.revokeObjectURL(backPreviewUrl);
    const nextUrl = URL.createObjectURL(file);
    setBackFile(file);
    setBackPreviewUrl(nextUrl);
    if (frontFile) {
      await runScan(frontFile, file);
    }
  };

  const handleCapturePhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      toast('Camera feed is still initializing. Wait a moment and try again.', 'warning');
      return;
    }
    const targetSide = cameraSide || 'front';
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    stopCamera();
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          toast('Failed to capture camera frame', 'error');
          return;
        }
        const capturedFile = new File([blob], `visiting-card-${targetSide}-${Date.now()}.png`, { type: 'image/png' });
        if (targetSide === 'back') {
          handleBackSelected(capturedFile);
        } else {
          handleFrontSelected(capturedFile);
        }
      },
      'image/png',
      0.95
    );
  };

  const retakeSide = (side) => {
    setScanError('');
    if (scanMode === 'camera') {
      setCameraSide(side);
    } else if (side === 'back') {
      backFileInputRef.current?.click();
    } else {
      fileInputRef.current?.click();
    }
  };

  const removeBackSide = async () => {
    if (backPreviewUrl) URL.revokeObjectURL(backPreviewUrl);
    setBackPreviewUrl('');
    setBackFile(null);
    if (frontFile) {
      await runScan(frontFile, null);
    }
  };

  const clearAllCaptures = () => {
    if (frontPreviewUrl) URL.revokeObjectURL(frontPreviewUrl);
    if (backPreviewUrl) URL.revokeObjectURL(backPreviewUrl);
    batchPreviews.forEach((url) => URL.revokeObjectURL(url));
    setFrontPreviewUrl('');
    setFrontFile(null);
    setBackPreviewUrl('');
    setBackFile(null);
    setBatchPreviews([]);
    setBatchCards([]);
    setExtracted(null);
    setSingleDuplicate(null);
    setScanError('');
  };

  const updateBatchCard = (batchId, updater) => {
    setBatchCards((prev) => prev.map((c) => (c._batchId === batchId ? updater(c) : c)));
  };

  const removeBatchCard = (batchId) => {
    setBatchCards((prev) => prev.filter((c) => c._batchId !== batchId));
  };

  const saveScannedCard = async (openScannedSection = false) => {
    const selectedBatch = batchCards.filter((c) => c.selected && !c.isDuplicate);
    const cardsToSave = batchCards.length > 0 ? selectedBatch : extracted && !singleDuplicate ? [extracted] : [];
    if (cardsToSave.length === 0) {
      toast('No new non-duplicate cards selected to save.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const savedResults = [];
      let skippedDuplicates = 0;
      for (const card of cardsToSave) {
        try {
          const saved = await api.post('/crm/scanned-contacts', {
            name: card.name,
            company: card.company,
            designation: card.designation,
            email: card.email,
            alternateEmail: card.alternateEmail,
            phone: card.phone,
            alternatePhone: card.alternatePhone,
            website: card.website,
            address: card.address,
            additionalAddresses: (card.additionalAddresses || []).map((a) => a.trim()).filter(Boolean),
            rawText: card.rawText,
            scannedFrom: targetLabel || 'Scanned Contacts'
          });
          savedResults.push(saved);
        } catch (itemErr) {
          if (/already scanned|duplicate/i.test(itemErr.message || '')) {
            skippedDuplicates += 1;
            if (batchCards.length === 0) {
              toast(itemErr.message, 'warning');
              return;
            }
          } else {
            throw itemErr;
          }
        }
      }
      if (savedResults.length === 0 && skippedDuplicates > 0) {
        toast('All scanned cards already exist in Scanned Contacts.', 'warning');
        return;
      }
      toast(
        skippedDuplicates > 0
          ? `Saved ${savedResults.length} new card(s), skipped ${skippedDuplicates} duplicate(s).`
          : savedResults.length > 1
            ? `Saved ${savedResults.length} cards to Scanned Contacts & Scanned List!`
            : 'Saved to Scanned Contacts!',
        'success'
      );
      stopCamera();
      if (onSaved && savedResults.length > 0) {
        onSaved(savedResults.length === 1 ? savedResults[0] : savedResults);
      }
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
    <div {...getModalBackdropProps(handleClose)}>
      <div className="crm-modal-card" style={{ maxWidth: '740px' }} onClick={(e) => e.stopPropagation()}>
        <div className="crm-modal-header">
          <div>
            <h3 className="crm-modal-title">Scan Visiting Card</h3>
            <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
              Upload a photo or use your live camera. Saved cards go to <strong>Scanned Contacts</strong> and the <strong>Scanned List</strong> email list.
            </div>
          </div>
          <button type="button" className="crm-btn-icon-ghost" onClick={handleClose}>✕</button>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.9rem' }}>
          {!showingLiveCameraFeed && (
            <button
              type="button"
              className={scanMode === 'upload' ? 'crm-btn-primary' : 'crm-btn-secondary'}
              style={{ fontSize: '12.5px', padding: '0.42rem 0.9rem' }}
              disabled={scanning}
              onClick={() => {
                stopCamera();
                setCameraSide(null);
                setCameraError('');
                if (scanMode !== 'upload') {
                  setScanMode('upload');
                }
                if (fileInputRef.current) {
                  fileInputRef.current.click();
                }
              }}
            >
              Upload Photo
            </button>
          )}
          <button
            type="button"
            className={scanMode === 'camera' ? 'crm-btn-primary' : 'crm-btn-secondary'}
            style={{ fontSize: '12.5px', padding: '0.42rem 0.9rem' }}
            onClick={() => {
              clearAllCaptures();
              setCameraSide('front');
              setScanMode('camera');
            }}
          >
            Use Live Camera
          </button>
        </div>

        <input
          id="crm-card-upload-input"
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          style={{
            position: 'absolute',
            width: '1px',
            height: '1px',
            padding: 0,
            margin: '-1px',
            overflow: 'hidden',
            clip: 'rect(0, 0, 0, 0)',
            whiteSpace: 'nowrap',
            border: 0
          }}
          onChange={(e) => {
            const picked = Array.from(e.target.files || []);
            e.target.value = '';
            if (picked.length > 0) {
              handleBatchFilesSelected(picked);
            }
          }}
        />
        <input
          id="crm-card-back-upload-input"
          ref={backFileInputRef}
          type="file"
          accept="image/*"
          style={{
            position: 'absolute',
            width: '1px',
            height: '1px',
            padding: 0,
            margin: '-1px',
            overflow: 'hidden',
            clip: 'rect(0, 0, 0, 0)',
            whiteSpace: 'nowrap',
            border: 0
          }}
          onChange={(e) => {
            const picked = e.target.files?.[0];
            e.target.value = '';
            if (picked) {
              handleBackSelected(picked);
            }
          }}
        />

        {showingLiveCameraFeed ? (
          <div style={{ background: '#0f172a', borderRadius: '10px', padding: '0.75rem', textAlign: 'center' }}>
            <div style={{ marginBottom: '0.5rem' }}>
              <span className="crm-pill-badge" style={{ background: '#1e293b', color: '#e2e8f0' }}>
                {cameraSide === 'back' ? 'Step 2: Capture Back Side of Card' : 'Capture Front Side of Card'}
              </span>
            </div>
            {cameraError ? (
              <div style={{ padding: '2rem 1rem', color: '#fca5a5', fontSize: '13px' }}>
                <div style={{ marginBottom: '0.75rem' }}>{cameraError}</div>
                <div style={{ display: 'flex', justifyContent: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <button type="button" className="crm-btn-secondary" onClick={startCamera}>
                    Retry Camera
                  </button>
                  {cameraSide === 'back' && frontPreviewUrl && (
                    <button
                      type="button"
                      className="crm-btn-secondary"
                      onClick={() => {
                        stopCamera();
                        setCameraError('');
                        setCameraSide(null);
                      }}
                    >
                      Back to Front Result
                    </button>
                  )}
                  <button
                    type="button"
                    className="crm-btn-secondary"
                    onClick={() => {
                      stopCamera();
                      setCameraError('');
                      setCameraSide(null);
                      setScanMode('upload');
                    }}
                  >
                    Switch to File Upload
                  </button>
                </div>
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
                <div style={{ display: 'flex', justifyContent: 'center', gap: '0.6rem', marginTop: '0.75rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="crm-btn-primary"
                    disabled={!cameraActive || scanning}
                    onClick={handleCapturePhoto}
                  >
                    {cameraSide === 'back' ? 'Capture & Scan Back Side' : 'Capture & Scan Front Side'}
                  </button>
                  {cameraSide === 'back' && frontPreviewUrl ? (
                    <button
                      type="button"
                      className="crm-btn-secondary"
                      onClick={() => {
                        stopCamera();
                        setCameraSide(null);
                      }}
                    >
                      Cancel Back Side
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="crm-btn-secondary"
                      onClick={() => {
                        stopCamera();
                        setCameraSide(null);
                        setScanMode('upload');
                      }}
                    >
                      Switch to File Upload
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        ) : (
          <div
            className="crm-card-scan-dropzone"
            onClick={() => !scanning && !frontPreviewUrl && batchPreviews.length === 0 && fileInputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (!scanning && e.dataTransfer.files?.length) {
                if (e.dataTransfer.files.length > 1 || (!frontFile && batchPreviews.length === 0)) {
                  handleBatchFilesSelected(e.dataTransfer.files);
                } else {
                  handleBackSelected(e.dataTransfer.files[0]);
                }
              }
            }}
            style={frontPreviewUrl || batchPreviews.length > 0 ? { cursor: 'default', padding: '0.75rem' } : undefined}
          >
            {batchPreviews.length > 0 ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: '0.6rem', width: '100%' }}>
                {batchPreviews.map((url, idx) => (
                  <div key={`batch-prev-${idx}`} style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: '11px', fontWeight: 600, color: '#475569', marginBottom: '0.2rem' }}>
                      Photo {idx + 1}
                    </div>
                    <img
                      src={url}
                      alt={`Uploaded card ${idx + 1}`}
                      className="crm-card-scan-preview"
                      style={{ maxHeight: '105px', objectFit: 'cover' }}
                    />
                  </div>
                ))}
              </div>
            ) : frontPreviewUrl ? (
              <div style={{ display: 'grid', gridTemplateColumns: backPreviewUrl ? '1fr 1fr' : '1fr', gap: '0.75rem', width: '100%' }}>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '11px', fontWeight: 700, color: '#475569', marginBottom: '0.3rem' }}>
                    Front Side
                  </div>
                  <img
                    src={frontPreviewUrl}
                    alt="Visiting card front preview"
                    className="crm-card-scan-preview"
                    style={{ maxHeight: '190px', objectFit: 'contain' }}
                  />
                </div>
                {backPreviewUrl && (
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: '#475569', marginBottom: '0.3rem' }}>
                      Back Side
                    </div>
                    <img
                      src={backPreviewUrl}
                      alt="Visiting card back preview"
                      className="crm-card-scan-preview"
                      style={{ maxHeight: '190px', objectFit: 'contain' }}
                    />
                  </div>
                )}
              </div>
            ) : (
              <label
                htmlFor="crm-card-upload-input"
                style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.45rem', cursor: 'pointer', width: '100%' }}
                onClick={(e) => e.stopPropagation()}
              >
                <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="#2563eb" strokeWidth="1.8">
                  <rect x="3" y="5" width="18" height="14" rx="2" />
                  <circle cx="8.5" cy="10.5" r="1.5" />
                  <path d="M13 10h5M13 14h5M7 15c0-1 1-1.5 1.5-1.5S10 14 10 15" />
                </svg>
                <strong style={{ fontSize: '13px', color: '#0f172a' }}>Click to upload or drop visiting card image(s)</strong>
                <span style={{ fontSize: '11.5px', color: '#64748b' }}>Supports 1 photo (including multiple cards in 1 shot), Front + Back, or batch photo selection</span>
              </label>
            )}
          </div>
        )}

        {(frontPreviewUrl || batchPreviews.length > 0) && !showingLiveCameraFeed && !scanning && (
          <div style={{ display: 'flex', justifyContent: 'center', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.65rem' }}>
            {batchCards.length > 0 ? (
              <button
                type="button"
                className="crm-btn-secondary"
                style={{ padding: '0.32rem 0.75rem', fontSize: '12px' }}
                onClick={() => {
                  clearAllCaptures();
                  if (scanMode === 'camera') setCameraSide('front');
                  else fileInputRef.current?.click();
                }}
              >
                Scan Different Cards
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="crm-btn-secondary"
                  style={{ padding: '0.32rem 0.75rem', fontSize: '12px' }}
                  onClick={() => retakeSide('front')}
                >
                  {scanMode === 'camera' ? 'Retake Front' : 'Change Front Photo'}
                </button>
                <button
                  type="button"
                  className="crm-btn-primary"
                  style={{ padding: '0.32rem 0.8rem', fontSize: '12px' }}
                  onClick={() => retakeSide('back')}
                >
                  {backPreviewUrl
                    ? scanMode === 'camera'
                      ? 'Retake Back Side'
                      : 'Change Back Photo'
                    : scanMode === 'camera'
                      ? '+ Scan Back Side'
                      : '+ Add Back Side'}
                </button>
                {backPreviewUrl && (
                  <button
                    type="button"
                    className="crm-btn-secondary"
                    style={{ padding: '0.32rem 0.75rem', fontSize: '12px', color: '#dc2626', borderColor: '#fecaca' }}
                    onClick={removeBackSide}
                  >
                    Remove Back
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {scanError && !scanning && (
          <div
            style={{
              marginTop: '0.9rem',
              padding: '0.85rem 1rem',
              borderRadius: '8px',
              background: '#fef2f2',
              border: '1px solid #fecaca',
              color: '#b91c1c',
              fontSize: '12.5px',
              fontWeight: 600
            }}
          >
            {scanError}
          </div>
        )}

        {scanning && (
          <div style={{ marginTop: '1rem', padding: '0.85rem', borderRadius: '8px', background: '#eff6ff', border: '1px solid #bfdbfe' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', fontWeight: 600, color: '#1d4ed8', marginBottom: '0.45rem' }}>
              <span>{scanStatusLabel}</span>
              <span>{progress}%</span>
            </div>
            <div className="crm-stage-track">
              <div className="crm-stage-fill" style={{ width: `${progress}%` }} />
            </div>
          </div>
        )}

        {batchCards.length > 0 && !scanning && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveScannedCard(false);
            }}
            style={{ marginTop: '1rem' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.65rem' }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                <span className="crm-pill-badge">{batchCards.length} cards detected</span>
                <span className="crm-pill-badge green">Extracted with Google Gemini</span>
                {batchCards.some((c) => c.isDuplicate) && (
                  <span className="crm-pill-badge amber">
                    {batchCards.filter((c) => c.isDuplicate).length} already scanned (skipped)
                  </span>
                )}
              </div>
              <button
                type="button"
                className="crm-link-btn"
                style={{ fontSize: '12px' }}
                onClick={() => {
                  const nonDup = batchCards.filter((c) => !c.isDuplicate);
                  const allSelected = nonDup.length > 0 && nonDup.every((c) => c.selected);
                  setBatchCards((prev) =>
                    prev.map((c) => (c.isDuplicate ? { ...c, selected: false } : { ...c, selected: !allSelected }))
                  );
                }}
              >
                {batchCards.some((c) => !c.isDuplicate) && batchCards.filter((c) => !c.isDuplicate).every((c) => c.selected)
                  ? 'Deselect New'
                  : 'Select All New'}
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', maxHeight: '360px', overflowY: 'auto', paddingRight: '2px' }}>
              {batchCards.map((card, idx) => (
                <div
                  key={card._batchId}
                  style={{
                    border: `1px solid ${card.isDuplicate ? '#fde68a' : card.selected ? '#93c5fd' : '#e2e8f0'}`,
                    borderRadius: '8px',
                    padding: '0.7rem 0.85rem',
                    background: card.isDuplicate ? '#fffbeb' : card.selected ? '#f8fafc' : '#ffffff',
                    opacity: card.isDuplicate ? 0.85 : 1
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', cursor: card.isDuplicate ? 'not-allowed' : 'pointer', flex: 1 }}>
                      <input
                        type="checkbox"
                        checked={card.selected && !card.isDuplicate}
                        disabled={card.isDuplicate}
                        onChange={() =>
                          updateBatchCard(card._batchId, (c) => ({ ...c, selected: !c.selected }))
                        }
                      />
                      <span className="crm-pill-badge slate">#{idx + 1}</span>
                      {card.isDuplicate && (
                        <span className="crm-pill-badge amber" title={`Matches "${card.duplicateName}" by ${card.duplicateBy}`}>
                          Already Scanned ({card.duplicateBy})
                        </span>
                      )}
                      <div style={{ fontSize: '12.5px', color: '#0f172a' }}>
                        <strong>{card.name || card.company || 'Unnamed Card'}</strong>
                        {card.company && card.name && (
                          <span style={{ color: '#475569' }}> • {card.company}</span>
                        )}
                        {(card.email || card.phone) && (
                          <div style={{ fontSize: '11.5px', color: '#64748b' }}>
                            {[card.email, card.phone].filter(Boolean).join(' • ')}
                          </div>
                        )}
                      </div>
                    </label>
                    <div style={{ display: 'inline-flex', gap: '0.45rem', alignItems: 'center' }}>
                      <button
                        type="button"
                        className="crm-link-btn"
                        style={{ fontSize: '11.5px' }}
                        onClick={() =>
                          updateBatchCard(card._batchId, (c) => ({ ...c, expanded: !c.expanded }))
                        }
                      >
                        {card.expanded ? 'Hide Fields' : 'Edit Fields'}
                      </button>
                      <button
                        type="button"
                        className="crm-btn-danger-ghost"
                        title="Remove card"
                        onClick={() => removeBatchCard(card._batchId)}
                      >
                        ✕
                      </button>
                    </div>
                  </div>

                  {card.expanded && (
                    <div className="crm-form-grid" style={{ marginTop: '0.65rem' }}>
                      <div className="crm-form-field">
                        <label className="crm-field-label">Name</label>
                        <input
                          className="crm-input"
                          value={card.name}
                          onChange={(e) =>
                            updateBatchCard(card._batchId, (c) => ({ ...c, name: e.target.value }))
                          }
                        />
                      </div>
                      <div className="crm-form-field">
                        <label className="crm-field-label">Company</label>
                        <input
                          className="crm-input"
                          value={card.company}
                          onChange={(e) =>
                            updateBatchCard(card._batchId, (c) => ({ ...c, company: e.target.value }))
                          }
                        />
                      </div>
                      <div className="crm-form-field">
                        <label className="crm-field-label">Designation</label>
                        <input
                          className="crm-input"
                          value={card.designation}
                          onChange={(e) =>
                            updateBatchCard(card._batchId, (c) => ({ ...c, designation: e.target.value }))
                          }
                        />
                      </div>
                      <div className="crm-form-field">
                        <label className="crm-field-label">Website</label>
                        <input
                          className="crm-input"
                          value={card.website}
                          onChange={(e) =>
                            updateBatchCard(card._batchId, (c) => ({ ...c, website: e.target.value }))
                          }
                        />
                      </div>
                      <div className="crm-form-field">
                        <label className="crm-field-label">Primary Email</label>
                        <input
                          className="crm-input"
                          value={card.email}
                          onChange={(e) =>
                            updateBatchCard(card._batchId, (c) => ({ ...c, email: e.target.value }))
                          }
                        />
                      </div>
                      <div className="crm-form-field">
                        <label className="crm-field-label">Additional Email (2nd)</label>
                        <input
                          className="crm-input"
                          value={card.alternateEmail || ''}
                          onChange={(e) =>
                            updateBatchCard(card._batchId, (c) => ({ ...c, alternateEmail: e.target.value }))
                          }
                        />
                      </div>
                      <div className="crm-form-field">
                        <label className="crm-field-label">Primary Phone</label>
                        <input
                          className="crm-input"
                          value={card.phone}
                          onChange={(e) =>
                            updateBatchCard(card._batchId, (c) => ({ ...c, phone: e.target.value }))
                          }
                        />
                      </div>
                      <div className="crm-form-field">
                        <label className="crm-field-label">Additional Phone (2nd)</label>
                        <input
                          className="crm-input"
                          value={card.alternatePhone || ''}
                          onChange={(e) =>
                            updateBatchCard(card._batchId, (c) => ({ ...c, alternatePhone: e.target.value }))
                          }
                        />
                      </div>
                      <div className="crm-form-field full">
                        <label className="crm-field-label">Address</label>
                        <input
                          className="crm-input"
                          value={card.address}
                          onChange={(e) =>
                            updateBatchCard(card._batchId, (c) => ({ ...c, address: e.target.value }))
                          }
                        />
                      </div>
                      {(card.additionalAddresses || []).map((addr, aIdx) => (
                        <div key={`${card._batchId}-addr-${aIdx}`} className="crm-form-field full">
                          <label className="crm-field-label">Address {aIdx + 2}</label>
                          <input
                            className="crm-input"
                            value={addr}
                            onChange={(e) =>
                              updateBatchCard(card._batchId, (c) => ({
                                ...c,
                                additionalAddresses: (c.additionalAddresses || []).map((v, i) =>
                                  i === aIdx ? e.target.value : v
                                )
                              }))
                            }
                          />
                        </div>
                      ))}
                      {card.rawText && (
                        <div className="crm-form-field full">
                          <div style={{ fontSize: '11px', fontWeight: 600, color: '#64748b' }}>OCR Raw Text</div>
                          <pre className="crm-ocr-raw-box">{formatOcrRawText(card.rawText)}</pre>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="crm-modal-actions">
              <button type="button" className="crm-btn-secondary" onClick={handleClose}>
                Cancel
              </button>
              {onNavigate && targetLabel !== 'Scanned Contacts' && (
                <button
                  type="button"
                  className="crm-btn-secondary"
                  disabled={saving || batchCards.filter((c) => c.selected).length === 0}
                  onClick={() => saveScannedCard(true)}
                >
                  {saving ? 'Saving...' : `Save (${batchCards.filter((c) => c.selected).length}) & View Scanned Contacts`}
                </button>
              )}
              <button
                type="submit"
                className="crm-btn-primary"
                disabled={saving || batchCards.filter((c) => c.selected).length === 0}
              >
                {saving ? 'Saving...' : `Save All (${batchCards.filter((c) => c.selected).length}) to Scanned Contacts`}
              </button>
            </div>
          </form>
        )}

        {extracted && batchCards.length === 0 && !scanning && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveScannedCard(false);
            }}
            style={{ marginTop: '1rem' }}
          >
            {singleDuplicate && (
              <div
                style={{
                  marginBottom: '0.75rem',
                  padding: '0.75rem 0.9rem',
                  borderRadius: '8px',
                  background: '#fffbeb',
                  border: '1px solid #fde68a',
                  color: '#92400e',
                  fontSize: '12.5px',
                  fontWeight: 600
                }}
              >
                Already Scanned: <strong>{singleDuplicate.matchedName}</strong> is already in Scanned Contacts (matched by {singleDuplicate.matchedBy}). Duplicate cards cannot be added again.
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '0.5rem' }}>
              <span className={`crm-pill-badge ${extracted.scanner === 'gemini' ? 'green' : 'slate'}`}>
                {extracted.scanner === 'gemini' ? 'Extracted with Google Gemini' : 'Extracted via Local OCR'}
              </span>
            </div>
            <div className="crm-form-grid">
              <div className="crm-form-field">
                <label className="crm-field-label">Extracted Name</label>
                <input
                  className="crm-input"
                  value={extracted.name}
                  onChange={(e) => {
                    setSingleDuplicate(null);
                    setExtracted({ ...extracted, name: e.target.value });
                  }}
                />
              </div>
              <div className="crm-form-field">
                <label className="crm-field-label">Extracted Company</label>
                <input
                  className="crm-input"
                  value={extracted.company}
                  onChange={(e) => {
                    setSingleDuplicate(null);
                    setExtracted({ ...extracted, company: e.target.value });
                  }}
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
                <label className="crm-field-label">Website</label>
                <input
                  className="crm-input"
                  value={extracted.website}
                  onChange={(e) => setExtracted({ ...extracted, website: e.target.value })}
                />
              </div>
              <div className="crm-form-field">
                <label className="crm-field-label">Primary Email</label>
                <input
                  className="crm-input"
                  value={extracted.email}
                  onChange={(e) => {
                    setSingleDuplicate(null);
                    setExtracted({ ...extracted, email: e.target.value });
                  }}
                />
              </div>
              <div className="crm-form-field">
                <label className="crm-field-label">Additional Email (2nd)</label>
                <input
                  className="crm-input"
                  placeholder="Optional second email"
                  value={extracted.alternateEmail || ''}
                  onChange={(e) => {
                    setSingleDuplicate(null);
                    setExtracted({ ...extracted, alternateEmail: e.target.value });
                  }}
                />
              </div>
              <div className="crm-form-field">
                <label className="crm-field-label">Primary Phone Number</label>
                <input
                  className="crm-input"
                  value={extracted.phone}
                  onChange={(e) => {
                    setSingleDuplicate(null);
                    setExtracted({ ...extracted, phone: e.target.value });
                  }}
                />
              </div>
              <div className="crm-form-field">
                <label className="crm-field-label">Additional Phone Number (2nd)</label>
                <input
                  className="crm-input"
                  placeholder="Optional second contact number"
                  value={extracted.alternatePhone || ''}
                  onChange={(e) => {
                    setSingleDuplicate(null);
                    setExtracted({ ...extracted, alternatePhone: e.target.value });
                  }}
                />
              </div>
              <div className="crm-form-field full">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.25rem' }}>
                  <label className="crm-field-label" style={{ margin: 0 }}>Address</label>
                  <button
                    type="button"
                    className="crm-link-btn"
                    style={{ fontSize: '11.5px' }}
                    onClick={() =>
                      setExtracted({
                        ...extracted,
                        additionalAddresses: [...(extracted.additionalAddresses || []), '']
                      })
                    }
                  >
                    + Add Extra Address
                  </button>
                </div>
                <input
                  className="crm-input"
                  value={extracted.address}
                  onChange={(e) => setExtracted({ ...extracted, address: e.target.value })}
                />
              </div>
              {(extracted.additionalAddresses || []).map((extraAddr, idx) => (
                <div key={`scan-addr-${idx}`} className="crm-form-field full">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.25rem' }}>
                    <label className="crm-field-label" style={{ margin: 0 }}>Address {idx + 2}</label>
                    <button
                      type="button"
                      className="crm-link-btn"
                      style={{ fontSize: '11.5px', color: '#dc2626' }}
                      onClick={() =>
                        setExtracted({
                          ...extracted,
                          additionalAddresses: (extracted.additionalAddresses || []).filter((_, i) => i !== idx)
                        })
                      }
                    >
                      Remove
                    </button>
                  </div>
                  <input
                    className="crm-input"
                    placeholder={`Enter address ${idx + 2}...`}
                    value={extraAddr}
                    onChange={(e) =>
                      setExtracted({
                        ...extracted,
                        additionalAddresses: (extracted.additionalAddresses || []).map((val, i) =>
                          i === idx ? e.target.value : val
                        )
                      })
                    }
                  />
                </div>
              ))}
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
                {showRawText && <pre className="crm-ocr-raw-box">{formatOcrRawText(extracted.rawText)}</pre>}
              </div>
            )}

            <div className="crm-modal-actions">
              <button type="button" className="crm-btn-secondary" onClick={handleClose}>
                Cancel
              </button>
              {onNavigate && targetLabel !== 'Scanned Contacts' && (
                <button
                  type="button"
                  className="crm-btn-secondary"
                  disabled={saving || Boolean(singleDuplicate)}
                  onClick={() => saveScannedCard(true)}
                >
                  {saving ? 'Saving...' : 'Save & View Scanned Contacts'}
                </button>
              )}
              <button type="submit" className="crm-btn-primary" disabled={saving || Boolean(singleDuplicate)}>
                {saving ? 'Saving...' : singleDuplicate ? 'Already Scanned' : 'Save to Scanned Contacts'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
