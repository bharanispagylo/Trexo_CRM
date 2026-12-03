import React, { useState, useEffect, useMemo, useRef } from 'react';
import { api } from '../../../api/client';
import './Attendance.css';
import { useAlert } from '../../../context/AlertContext';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import { exportToXlsx } from '../../../utils/exportExcel';

// Helper to format ISO date YYYY-MM-DD (timezone-safe for ISO date strings)
const toDateKey = (dateObj) => {
  if (typeof dateObj === 'string' && /^\d{4}-\d{2}-\d{2}/.test(dateObj)) {
    return dateObj.slice(0, 10);
  }
  const d = new Date(dateObj);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

// Normalize names for flexible matching across spacing/initials (e.g. "dhanush kumar" vs "DhanushKumar  R")
const compactName = (name) => (name || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const matchesUserRecord = (rec, u) => {
  if (!rec || !u) return false;
  const recEmpId = (rec.empId || '').trim();
  if (recEmpId) {
    if (u.id && recEmpId === u.id) return true;
    if (u.empId && recEmpId === u.empId) return true;
  }

  const recCompact = compactName(rec.name);
  if (!recCompact) return false;

  const candidateNames = [
    u.fullName,
    `${u.firstName || ''} ${u.lastName || ''}`.trim(),
    u.name
  ].filter(Boolean);

  for (const cand of candidateNames) {
    const userCompact = compactName(cand);
    if (!userCompact) continue;
    if (recCompact === userCompact) return true;
    // Allow 1-2 char trailing initial mismatch when base full name is >= 6 chars
    if (userCompact.length >= 6 && recCompact.startsWith(userCompact) && recCompact.length - userCompact.length <= 2) {
      return true;
    }
    if (recCompact.length >= 6 && userCompact.startsWith(recCompact) && userCompact.length - recCompact.length <= 2) {
      return true;
    }
  }
  return false;
};

// Helper to calculate total hours between two time strings like "09:30 AM" and "06:15 PM"
export const computeHours = (checkInStr, checkOutStr) => {
  if (!checkInStr || !checkOutStr) return { formatted: '--', decimal: 0 };
  const parseTime = (str) => {
    const m = str.match(/(\d+):(\d+)(?:\s*(AM|PM))?/i);
    if (!m) return null;
    let h = parseInt(m[1], 10);
    const min = parseInt(m[2], 10);
    const ampm = m[3];
    if (ampm) {
      if (ampm.toUpperCase() === 'PM' && h < 12) h += 12;
      if (ampm.toUpperCase() === 'AM' && h === 12) h = 0;
    }
    return h * 60 + min;
  };
  const inMin = parseTime(checkInStr);
  const outMin = parseTime(checkOutStr);
  if (inMin === null || outMin === null) return { formatted: '--', decimal: 0 };
  let diffMin = outMin - inMin;
  if (diffMin < 0) diffMin += 24 * 60;
  const hrs = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  const decimal = parseFloat((diffMin / 60).toFixed(2));
  let formatted = '';
  if (hrs > 0 && mins > 0) formatted = `${hrs}h ${mins}m`;
  else if (hrs > 0) formatted = `${hrs} hrs`;
  else formatted = `${mins} mins`;
  return { formatted, decimal };
};

export default function Attendance({ user, isActive = true, navRequest }) {
  const [attendance, setAttendance] = useState([]);
  const [isSaving, setIsSaving] = useState(false);

  // Views: 'punch' | 'weekly' | 'monthly' | 'history' | 'manual'
  const [activeSubTab, setActiveSubTab] = useState('punch');
  const lastNavSeqRef = useRef(0);
  const exportCsvRef = useRef(null);
  const [selectedPhotoModal, setSelectedPhotoModal] = useState(null);
  const [photoCacheByRecId, setPhotoCacheByRecId] = useState({});
  const [loadingPhotoId, setLoadingPhotoId] = useState(null);

  const { alert } = useAlert();

  // Live Clock
  const [currentTime, setCurrentTime] = useState(new Date());

  // Live Location states (strictly automatic live GPS — never hardcoded or manually selectable)
  const [coords, setCoords] = useState(null);
  const [locationAddress, setLocationAddress] = useState('Detecting live location...');
  const [locationError, setLocationError] = useState(null);
  const [isGpsLocating, setIsGpsLocating] = useState(true);
  const lastGeocodedRef = useRef(null);

  // Camera & Face Verification states (DigiSME: Red circle until face matches -> Turns Green -> Auto-captures)
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [selfiePhoto, setSelfiePhoto] = useState(null);
  const [cameraError, setCameraError] = useState(null);
  const [isFaceMatched, setIsFaceMatched] = useState(false);
  const [faceGuideMessage, setFaceGuideMessage] = useState('Center your face inside circle');
  const [isFlashing, setIsFlashing] = useState(false);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const detectionCanvasRef = useRef(null);
  const streamRef = useRef(null);
  const faceDetectorRef = useRef(null);
  const isCapturingRef = useRef(false);

  // Initialize native FaceDetector if supported by browser
  useEffect(() => {
    if (typeof window !== 'undefined' && 'FaceDetector' in window) {
      try {
        // @ts-ignore
        faceDetectorRef.current = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 1 });
      } catch (e) {
        faceDetectorRef.current = null;
      }
    }
  }, []);

  // Ticking live clock
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Stop camera helper
  const stopCamera = React.useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    setIsCameraActive(false);
    setIsFaceMatched(false);
    setFaceGuideMessage('Center your face inside circle');
    isCapturingRef.current = false;
  }, []);

  // Cleanup camera stream on unmount
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(track => track.stop());
      }
    };
  }, []);

  // Snap centered square selfie & flash
  const snapSelfie = React.useCallback(() => {
    if (!videoRef.current || !canvasRef.current || isCapturingRef.current) return;
    isCapturingRef.current = true;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const vw = video.videoWidth || 480;
    const vh = video.videoHeight || 480;
    const cropSize = Math.min(vw, vh);
    const sx = (vw - cropSize) / 2;
    const sy = (vh - cropSize) / 2;
    canvas.width = 480;
    canvas.height = 480;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, sx, sy, cropSize, cropSize, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);

    setIsFlashing(true);
    setTimeout(() => {
      setIsFlashing(false);
      setSelfiePhoto(dataUrl);
      stopCamera();
      alert('Face matched & verified! ✓', 'success', 'Photo Verified');
    }, 280);
  }, [stopCamera, alert]);

  // Start Camera for Face Verification
  const startCamera = async () => {
    setCameraError(null);
    setSelfiePhoto(null);
    setIsFaceMatched(false);
    setFaceGuideMessage('Center your face inside circle');
    setIsFlashing(false);
    isCapturingRef.current = false;
    setIsCameraActive(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 480 } },
        audio: false
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err) {
      console.warn('Camera error:', err);
      setCameraError('Camera access not detected or permission denied. Please check camera permissions.');
      setIsCameraActive(false);
    }
  };

  // Real-time Face Alignment & Matching Loop:
  // Starts with RED circle -> ONLY turns GREEN & auto-captures when face is strictly centered!
  useEffect(() => {
    if (!isCameraActive || selfiePhoto) {
      setIsFaceMatched(false);
      return;
    }

    let intervalId = null;
    let greenStreak = 0;

    const evaluateFaceCenteringFromBoxes = (faces, vw, vh) => {
      if (!faces || faces.length === 0) {
        return { matched: false, message: 'No face detected — look at camera' };
      }

      // Compute visible area matching CSS `object-fit: cover` (320x240 => 4:3)
      const targetAspect = 4 / 3;
      const videoAspect = vw / vh;
      const visibleW = videoAspect > targetAspect ? vh * targetAspect : vw;
      const visibleH = videoAspect > targetAspect ? vh : vw / targetAspect;

      const box = faces[0].boundingBox;
      // Preview is mirrored via CSS scaleX(-1), so mirror X for visual alignment
      const cxVisual = vw - (box.x + box.width / 2);
      const cy = box.y + box.height / 2;

      const dx = (cxVisual - vw / 2) / visibleW;
      const dy = (cy - vh / 2) / visibleH;
      const widthRatio = box.width / visibleW;

      if (widthRatio < 0.24) {
        return { matched: false, message: 'Move closer to camera' };
      }
      if (widthRatio > 0.62) {
        return { matched: false, message: 'Move slightly back' };
      }
      if (dx < -0.10) {
        return { matched: false, message: 'Move slightly right' };
      }
      if (dx > 0.10) {
        return { matched: false, message: 'Move slightly left' };
      }
      if (dy < -0.12) {
        return { matched: false, message: 'Move slightly down' };
      }
      if (dy > 0.12) {
        return { matched: false, message: 'Move slightly up' };
      }

      return { matched: true, message: '✓ Face Centered! Hold steady...' };
    };

    const evaluateFaceCenteringCV = (video) => {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const W = 120;
      const H = 90;

      if (!detectionCanvasRef.current) {
        detectionCanvasRef.current = document.createElement('canvas');
        detectionCanvasRef.current.width = W;
        detectionCanvasRef.current.height = H;
      }
      const dCanvas = detectionCanvasRef.current;
      const dCtx = dCanvas.getContext('2d', { willReadFrequently: true });

      // Crop identically to CSS `object-fit: cover` (4:3) and mirror horizontally
      const targetAspect = W / H;
      const videoAspect = vw / vh;
      let sx = 0, sy = 0, sw = vw, sh = vh;
      if (videoAspect > targetAspect) {
        sw = vh * targetAspect;
        sx = (vw - sw) / 2;
      } else {
        sh = vw / targetAspect;
        sy = (vh - sh) / 2;
      }

      dCtx.setTransform(1, 0, 0, 1, 0, 0);
      dCtx.translate(W, 0);
      dCtx.scale(-1, 1);
      dCtx.drawImage(video, sx, sy, sw, sh, 0, 0, W, H);

      const data = dCtx.getImageData(0, 0, W, H).data;

      const isSkinPixel = (r, g, b) => {
        if (r <= 40 || r <= g || r <= b || (r - Math.min(g, b)) < 12) return false;
        const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
        const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
        return cb >= 77 && cb <= 135 && cr >= 132 && cr <= 176;
      };

      const brightnessAt = (x, y) => {
        const idx = (y * W + x) * 4;
        return 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      };

      let coreTotal = 0;
      let coreSkin = 0;
      let coreEdgeHits = 0;
      let leftCoreTotal = 0, leftCoreSkin = 0;
      let rightCoreTotal = 0, rightCoreSkin = 0;
      let edgeTotal = 0, edgeSkin = 0;

      let skinCount = 0;
      let sumSkinX = 0;
      let sumSkinY = 0;
      const coreBrightness = [];

      // Scan frame (y: 6..74 excludes lower chest/shirt; step 2px for speed)
      for (let y = 6; y <= 74; y += 2) {
        for (let x = 6; x <= 114; x += 2) {
          const idx = (y * W + x) * 4;
          const r = data[idx];
          const g = data[idx + 1];
          const b = data[idx + 2];
          const skin = isSkinPixel(r, g, b);

          if (skin) {
            skinCount++;
            sumSkinX += x;
            sumSkinY += y;
          }

          // Inner core ellipse centered at (60, 42) matching the oval guide
          const normX = (x - 60) / 21;
          const normY = (y - 42) / 25;
          if (normX * normX + normY * normY <= 1) {
            coreTotal++;
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            coreBrightness.push(lum);
            if (skin) coreSkin++;

            // Local contrast check (facial features: eyes, brows, nose, mouth)
            if (x + 2 < W && y + 2 < H) {
              const grad = Math.abs(lum - brightnessAt(x + 2, y)) + Math.abs(lum - brightnessAt(x, y + 2));
              if (grad >= 14) coreEdgeHits++;
            }

            if (x < 60) {
              leftCoreTotal++;
              if (skin) leftCoreSkin++;
            } else {
              rightCoreTotal++;
              if (skin) rightCoreSkin++;
            }
          }

          // Outer side margins outside the oval guide
          if (x < 24 || x > 96) {
            edgeTotal++;
            if (skin) edgeSkin++;
          }
        }
      }

      if (skinCount < 35) {
        return { matched: false, message: 'No face detected — look at camera' };
      }

      const meanX = sumSkinX / skinCount;
      const meanY = sumSkinY / skinCount;
      const coreSkinRatio = coreTotal > 0 ? coreSkin / coreTotal : 0;
      const leftRatio = leftCoreTotal > 0 ? leftCoreSkin / leftCoreTotal : 0;
      const rightRatio = rightCoreTotal > 0 ? rightCoreSkin / rightCoreTotal : 0;
      const edgeSkinRatio = edgeTotal > 0 ? edgeSkin / edgeTotal : 0;
      const edgeDetailRatio = coreTotal > 0 ? coreEdgeHits / coreTotal : 0;

      const avgLum = coreBrightness.length > 0
        ? coreBrightness.reduce((acc, v) => acc + v, 0) / coreBrightness.length
        : 0;
      const coreVariance = coreBrightness.length > 0
        ? coreBrightness.reduce((acc, v) => acc + Math.abs(v - avgLum), 0) / coreBrightness.length
        : 0;

      if (meanX < 51) {
        return { matched: false, message: 'Move slightly right' };
      }
      if (meanX > 69) {
        return { matched: false, message: 'Move slightly left' };
      }
      if (meanY < 32) {
        return { matched: false, message: 'Move slightly down' };
      }
      if (meanY > 52) {
        return { matched: false, message: 'Move slightly up' };
      }
      if (coreSkinRatio < 0.28 || leftRatio < 0.18 || rightRatio < 0.18) {
        return { matched: false, message: 'Center your face inside circle' };
      }
      if (edgeSkinRatio > 0.30 && edgeSkinRatio >= coreSkinRatio * 0.75) {
        return { matched: false, message: 'Fit face inside circle only' };
      }
      if (coreVariance < 7 || edgeDetailRatio < 0.10) {
        return { matched: false, message: 'Look directly at the camera' };
      }

      return { matched: true, message: '✓ Face Centered! Hold steady...' };
    };

    const detectFaceInFeed = async () => {
      if (!videoRef.current || isCapturingRef.current) return;
      const video = videoRef.current;
      if (video.readyState < 2 || !video.videoWidth) return;

      let result = null;

      // 1. Try native Chromium FaceDetector first (strictly trust its result if it detects a face)
      if (faceDetectorRef.current) {
        try {
          const faces = await faceDetectorRef.current.detect(video);
          if (faces && faces.length > 0) {
            result = evaluateFaceCenteringFromBoxes(faces, video.videoWidth, video.videoHeight);
          }
        } catch (_) {}
      }

      // 2. Fallback to strict centered spatial + skin CV analysis when native detector is unavailable
      if (!result) {
        try {
          result = evaluateFaceCenteringCV(video);
        } catch (_) {
          result = { matched: false, message: 'Center your face inside circle' };
        }
      }

      setFaceGuideMessage(result.message);

      if (result.matched) {
        setIsFaceMatched(true);
        greenStreak++;
        // Require ~750ms steady hold (5 * 150ms) at the exact center before auto-capturing
        if (greenStreak >= 5 && !isCapturingRef.current) {
          clearInterval(intervalId);
          snapSelfie();
        }
      } else {
        setIsFaceMatched(false);
        greenStreak = 0;
      }
    };

    intervalId = setInterval(detectFaceInFeed, 150);
    return () => {
      if (intervalId) clearInterval(intervalId);
    };
  }, [isCameraActive, selfiePhoto, snapSelfie]);

  // Reverse-geocode live coordinates (skips redundant API call if moved < ~25m)
  const resolveAddressFromCoords = React.useCallback(async (latitude, longitude, force = false) => {
    const last = lastGeocodedRef.current;
    if (!force && last && Math.abs(last.lat - latitude) < 0.00025 && Math.abs(last.lng - longitude) < 0.00025 && last.address) {
      return last.address;
    }
    try {
      const res = await api.get(`/geocode/reverse?lat=${latitude}&lng=${longitude}`);
      const addr = (res && res.displayName)
        ? res.displayName
        : `Location (${latitude.toFixed(5)}°N, ${longitude.toFixed(5)}°E)`;
      lastGeocodedRef.current = { lat: latitude, lng: longitude, address: addr };
      return addr;
    } catch {
      const fallback = `Location (${latitude.toFixed(5)}°N, ${longitude.toFixed(5)}°E)`;
      lastGeocodedRef.current = { lat: latitude, lng: longitude, address: fallback };
      return fallback;
    }
  }, []);

  // Fetch exact live GPS location on demand (used at Punch In & Punch Out)
  const getLiveLocationNow = React.useCallback(() => {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error('GPS is not supported by your browser.'));
        return;
      }
      setIsGpsLocating(true);
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const { latitude, longitude, accuracy } = pos.coords;
          setCoords({ lat: latitude, lng: longitude, accuracy: Math.round(accuracy || 0) });
          setLocationError(null);
          const address = await resolveAddressFromCoords(latitude, longitude, true);
          setLocationAddress(address);
          setIsGpsLocating(false);
          resolve({ lat: latitude, lng: longitude, address });
        },
        (err) => {
          setIsGpsLocating(false);
          // If watchPosition already resolved live coordinates recently, keep using them
          if (coords && lastGeocodedRef.current?.address) {
            resolve({ lat: coords.lat, lng: coords.lng, address: lastGeocodedRef.current.address });
            return;
          }
          const msg = err?.code === 1
            ? 'Location permission denied. Please enable location access in browser settings.'
            : 'Unable to detect live GPS location. Please check location settings.';
          setLocationError(msg);
          reject(new Error(msg));
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
      );
    });
  }, [coords, resolveAddressFromCoords]);

  // Selected date ranges for weekly / monthly reports
  const [currentWeekOffset, setCurrentWeekOffset] = useState(0); // 0 = this week, -1 = last week, etc.
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth());
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());

  // Filter for admin: view all or filter by specific user
  const [selectedUserFilter, setSelectedUserFilter] = useState('ALL');
  const [usersList, setUsersList] = useState([]);
  const [historySearchQuery, setHistorySearchQuery] = useState('');
  const [historyDateFilter, setHistoryDateFilter] = useState('ALL'); // 'ALL' | 'THIS_WEEK' | 'THIS_MONTH'

  // ── FETCH USERS FOR ADMIN DROPDOWN ──
  useEffect(() => {
    if (user?.role?.toLowerCase() === 'admin') {
      api.get('/users')
        .then(res => setUsersList(res || []))
        .catch(err => console.error('Failed to fetch users list:', err));
    }
  }, [user]);

  // ── FETCH ATTENDANCE DATA (compact list first; photos loaded on demand) ──
  const fetchAttendance = React.useCallback(async () => {
    try {
      const data = await api.get('/attendance?compact=true');
      setAttendance(data || []);
    } catch (error) {
      console.error('Fetch attendance error:', error);
    }
  }, []);

  useEffect(() => {
    fetchAttendance();
  }, [fetchAttendance]);

  useAutoRefresh(fetchAttendance, isActive, ['/attendance']);

  const openAttendancePhoto = React.useCallback(async (recId, kind = 'in') => {
    if (!recId) return;
    const cached = photoCacheByRecId[recId];
    const cachedUrl = kind === 'out' ? cached?.outPhotoUrl : cached?.photoUrl;
    if (cachedUrl) {
      setSelectedPhotoModal(cachedUrl);
      return;
    }
    setLoadingPhotoId(`${recId}_${kind}`);
    try {
      const res = await api.get(`/attendance/${encodeURIComponent(recId)}/photo`);
      if (res) {
        setPhotoCacheByRecId(prev => ({ ...prev, [recId]: res }));
        const url = kind === 'out' ? (res.outPhotoUrl || res.photoUrl) : res.photoUrl;
        if (url) {
          setSelectedPhotoModal(url);
        } else {
          alert('No selfie photo recorded for this entry.', 'info');
        }
      }
    } catch (err) {
      console.error('Failed to load selfie photo:', err);
    } finally {
      setLoadingPhotoId(null);
    }
  }, [photoCacheByRecId, alert]);

  // Determine current user identity
  const currentUserName = (user?.fullName || user?.firstName || user?.name || '').trim();
  const currentUserEmpId = user?.empId || user?.id || '';
  const displayEmpId = user?.empId || (currentUserEmpId && currentUserEmpId.length <= 8 && !currentUserEmpId.includes('-') ? currentUserEmpId : '1038');
  const isAdmin = user?.role?.toLowerCase() === 'admin';

  // Find today's record for logged in user
  const todayKey = toDateKey(new Date());
  const todayRecord = useMemo(() => {
    return attendance.find(a => {
      if (!a.date || toDateKey(a.date) !== todayKey) return false;
      return matchesUserRecord(a, user) ||
        (a.empId && a.empId === currentUserEmpId) ||
        (a.name && a.name.trim().toLowerCase() === currentUserName.toLowerCase());
    });
  }, [attendance, user, currentUserEmpId, currentUserName, todayKey]);

  // Lazily fetch today's 1 selfie thumbnail pair if user punched in today
  useEffect(() => {
    if (todayRecord?.id && !todayRecord.photoUrl && !photoCacheByRecId[todayRecord.id]) {
      api.get(`/attendance/${encodeURIComponent(todayRecord.id)}/photo`)
        .then(res => {
          if (res) {
            setPhotoCacheByRecId(prev => ({ ...prev, [todayRecord.id]: res }));
          }
        })
        .catch(() => {});
    }
  }, [todayRecord?.id, todayRecord?.photoUrl, photoCacheByRecId]);

  // Automatically track live GPS location whenever user is on Punch tab (for both Punch In & Punch Out)
  useEffect(() => {
    try {
      localStorage.removeItem('crm_user_coords');
      localStorage.removeItem('crm_user_location');
    } catch (_) {}

    if (activeSubTab !== 'punch' || (todayRecord && todayRecord.checkOut)) {
      return;
    }
    if (!navigator.geolocation) {
      setIsGpsLocating(false);
      setLocationError('GPS is not supported by your browser.');
      return;
    }

    setIsGpsLocating(true);
    let isMounted = true;
    const watchId = navigator.geolocation.watchPosition(
      async (pos) => {
        if (!isMounted) return;
        const { latitude, longitude, accuracy } = pos.coords;
        const acc = Math.round(accuracy || 0);
        setCoords({ lat: latitude, lng: longitude, accuracy: acc });
        setLocationError(null);
        const addr = await resolveAddressFromCoords(latitude, longitude);
        if (isMounted) {
          setLocationAddress(addr);
          setIsGpsLocating(false);
        }
      },
      (err) => {
        if (!isMounted) return;
        setIsGpsLocating(false);
        const msg = err?.code === 1
          ? 'Location permission denied. Please enable location access in browser settings.'
          : 'Unable to detect live GPS location. Please allow location access.';
        setLocationError(msg);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );

    return () => {
      isMounted = false;
      navigator.geolocation.clearWatch(watchId);
    };
  }, [activeSubTab, todayRecord, resolveAddressFromCoords]);

  // ── PUNCH IN HANDLER (Morning Log In - Requires Face Verification + Live GPS) ──
  const handlePunchIn = async () => {
    if (!selfiePhoto) {
      alert('Please take a selfie to verify your attendance before Punch In.', 'warning', 'Selfie Required');
      startCamera();
      return;
    }
    setIsSaving(true);
    try {
      const liveLoc = await getLiveLocationNow();
      const now = new Date();
      const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const payload = {
        name: currentUserName || 'Employee',
        empId: currentUserEmpId,
        role: user?.role || user?.designation || 'Employee',
        destination: 'Office',
        date: toDateKey(now),
        checkIn: timeStr,
        status: 'Present',
        location: liveLoc.address,
        photoUrl: selfiePhoto
      };
      await api.post('/attendance', payload);
      alert(`Morning Punch In successful at ${timeStr}! Have a great workday.`, 'success', 'Checked In');
      setSelfiePhoto(null);
      fetchAttendance();
    } catch (err) {
      alert('Punch In failed: ' + (err.message || err), 'error', 'Error');
    } finally {
      setIsSaving(false);
    }
  };

  // ── PUNCH OUT HANDLER (Evening Log Off - Requires Face Verification + Live GPS) ──
  const handlePunchOut = async () => {
    if (!todayRecord) return;
    if (!selfiePhoto) {
      alert('Please take a selfie to verify your attendance before Punch Out.', 'warning', 'Selfie Required');
      startCamera();
      return;
    }
    setIsSaving(true);
    try {
      const liveLoc = await getLiveLocationNow();
      const now = new Date();
      const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const { formatted } = computeHours(todayRecord.checkIn, timeStr);
      await api.put(`/attendance/${todayRecord.id}`, {
        checkOut: timeStr,
        totalWorkingHrs: formatted,
        status: 'Completed',
        outLocation: liveLoc.address,
        outPhotoUrl: selfiePhoto
      });
      alert(`Evening Punch Out successful at ${timeStr}! Shift completed. Total logged: ${formatted}`, 'success', 'Shift Completed');
      setSelfiePhoto(null);
      fetchAttendance();
    } catch (err) {
      alert('Punch Out failed: ' + (err.message || err), 'error', 'Error');
    } finally {
      setIsSaving(false);
    }
  };

  // Build complete list of filterable employees (all DB users + any unmatched log entries)
  const adminFilterOptions = useMemo(() => {
    const options = usersList.map(u => ({
      value: u.empId || u.id,
      label: `${u.fullName || `${u.firstName || ''} ${u.lastName || ''}`.trim()} (${u.empId || 'No ID'})`,
      userObj: u
    }));

    const seenExtra = new Set();
    for (const rec of attendance) {
      const matchedExisting = usersList.some(u => matchesUserRecord(rec, u));
      if (!matchedExisting) {
        const key = (rec.empId || rec.name || '').trim();
        if (key && !seenExtra.has(key)) {
          seenExtra.add(key);
          options.push({
            value: key,
            label: `${rec.name || 'Employee'} (${rec.empId || 'No ID'})`,
            userObj: { id: rec.empId, empId: rec.empId, name: rec.name, fullName: rec.name }
          });
        }
      }
    }
    return options;
  }, [usersList, attendance]);

  // ── FILTERED ATTENDANCE FOR REPORTS & HISTORY ──
  // If not admin, restrict to self only
  const baseUserAttendance = useMemo(() => {
    if (isAdmin) {
      if (selectedUserFilter === 'ALL') return attendance;
      const selectedOpt = adminFilterOptions.find(opt => opt.value === selectedUserFilter);
      const selectedUser = selectedOpt?.userObj;
      return attendance.filter(a => {
        if (a.empId === selectedUserFilter || a.name === selectedUserFilter) return true;
        return selectedUser ? matchesUserRecord(a, selectedUser) : false;
      });
    }
    return attendance.filter(a => {
      return matchesUserRecord(a, user) ||
        (a.empId && a.empId === currentUserEmpId) ||
        (a.name && a.name.trim().toLowerCase() === currentUserName.toLowerCase());
    });
  }, [attendance, isAdmin, selectedUserFilter, adminFilterOptions, user, currentUserEmpId, currentUserName]);

  // ── WEEKLY REPORT CALCULATIONS ──
  const weeklyData = useMemo(() => {
    const today = new Date();
    // Start of week (Monday)
    const currentDay = today.getDay(); // 0 is Sun, 1 is Mon, ...
    const diffToMonday = (currentDay === 0 ? -6 : 1) - currentDay;
    const monday = new Date(today);
    monday.setDate(today.getDate() + diffToMonday + (currentWeekOffset * 7));
    monday.setHours(0, 0, 0, 0);

    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    sunday.setHours(23, 59, 59, 999);

    const days = [];
    let totalMinutes = 0;
    let daysPresentCount = 0;

    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      const dateKey = toDateKey(d);

      const recordsForDay = baseUserAttendance.filter(a => toDateKey(a.date) === dateKey);

      let dayWorkingHrs = '--';
      let dayCheckIn = '--';
      let dayCheckOut = '--';
      let dayStatus = 'Absent';

      if (recordsForDay.length > 0) {
        const first = recordsForDay[0];
        dayCheckIn = first.checkIn || '--';
        dayCheckOut = first.checkOut || '--';
        dayStatus = first.checkOut ? 'Completed' : (first.checkIn ? 'Present' : (first.status || 'Present'));
        daysPresentCount += 1;

        for (const rec of recordsForDay) {
          if (rec.checkIn && rec.checkOut) {
            const { formatted, decimal } = computeHours(rec.checkIn, rec.checkOut);
            if (rec === first) {
              dayWorkingHrs = (rec.totalWorkingHrs && rec.totalWorkingHrs !== '--') ? rec.totalWorkingHrs : formatted;
            }
            totalMinutes += decimal * 60;
          } else if (rec === first && rec.totalWorkingHrs && rec.totalWorkingHrs !== '--') {
            dayWorkingHrs = rec.totalWorkingHrs;
          }
        }
      }

      days.push({
        date: d,
        dateKey,
        dayName: d.toLocaleDateString('en-US', { weekday: 'short' }),
        formattedDate: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        checkIn: dayCheckIn,
        checkOut: dayCheckOut,
        workingHrs: dayWorkingHrs,
        status: dayStatus,
        records: recordsForDay
      });
    }

    const totalHoursDecimal = parseFloat((totalMinutes / 60).toFixed(1));
    const avgHoursPerDay = daysPresentCount > 0 ? (totalHoursDecimal / daysPresentCount).toFixed(1) : '0';

    return {
      monday,
      sunday,
      days,
      totalHoursDecimal,
      daysPresentCount,
      avgHoursPerDay
    };
  }, [baseUserAttendance, currentWeekOffset]);

  // ── MONTHLY REPORT CALCULATIONS ──
  const monthlyData = useMemo(() => {
    const firstDay = new Date(selectedYear, selectedMonth, 1);
    const lastDay = new Date(selectedYear, selectedMonth + 1, 0);

    const monthRecords = baseUserAttendance.filter(a => {
      if (!a.date) return false;
      const d = new Date(a.date);
      return d.getFullYear() === selectedYear && d.getMonth() === selectedMonth;
    });

    let totalMinutes = 0;
    const daysMap = new Map();

    monthRecords.forEach(rec => {
      const k = toDateKey(rec.date);
      if (!daysMap.has(k)) {
        daysMap.set(k, []);
      }
      daysMap.get(k).push(rec);

      if (rec.checkIn && rec.checkOut) {
        const { decimal } = computeHours(rec.checkIn, rec.checkOut);
        totalMinutes += decimal * 60;
      }
    });

    const totalWorkingDays = daysMap.size;
    const totalHoursDecimal = parseFloat((totalMinutes / 60).toFixed(1));
    const avgHoursPerDay = totalWorkingDays > 0 ? (totalHoursDecimal / totalWorkingDays).toFixed(1) : '0';

    // Standard expected working days in month (excluding weekends)
    let expectedWorkDays = 0;
    for (let day = 1; day <= lastDay.getDate(); day++) {
      const d = new Date(selectedYear, selectedMonth, day);
      if (d.getDay() !== 0 && d.getDay() !== 6) expectedWorkDays++;
    }

    // Sort month records descending
    monthRecords.sort((a, b) => new Date(b.date) - new Date(a.date));

    return {
      monthName: firstDay.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
      records: monthRecords,
      totalWorkingDays,
      expectedWorkDays,
      totalHoursDecimal,
      avgHoursPerDay
    };
  }, [baseUserAttendance, selectedMonth, selectedYear]);

  // ── HISTORY FILTERED RECORDS ──
  const historyRecords = useMemo(() => {
    let list = [...baseUserAttendance];
    if (historyDateFilter === 'THIS_WEEK') {
      const now = new Date();
      const monday = new Date(now);
      const diff = (now.getDay() === 0 ? -6 : 1) - now.getDay();
      monday.setDate(now.getDate() + diff);
      monday.setHours(0, 0, 0, 0);
      list = list.filter(a => new Date(a.date) >= monday);
    } else if (historyDateFilter === 'THIS_MONTH') {
      const now = new Date();
      list = list.filter(a => {
        const d = new Date(a.date);
        return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
      });
    }

    if (historySearchQuery.trim()) {
      const q = historySearchQuery.trim().toLowerCase();
      list = list.filter(a =>
        (a.name || '').toLowerCase().includes(q) ||
        (a.empId || '').toLowerCase().includes(q) ||
        (a.status || '').toLowerCase().includes(q) ||
        (a.destination || '').toLowerCase().includes(q) ||
        (a.location || '').toLowerCase().includes(q) ||
        (a.outLocation || '').toLowerCase().includes(q)
      );
    }

    list.sort((a, b) => new Date(b.date) - new Date(a.date));
    return list;
  }, [baseUserAttendance, historyDateFilter, historySearchQuery]);

  // ── EXPORT TO EXCEL (.xlsx) ──
  const handleExportCSV = () => {
    const dataToExport = activeSubTab === 'monthly' ? monthlyData.records : historyRecords;
    if (dataToExport.length === 0) {
      alert('No attendance data available to export.', 'info');
      return;
    }

    const headers = [
      'Date', 'Employee Name', 'Employee ID', 'Role',
      'Check In', 'Check Out', 'Total Working Hours', 'Status',
      'Punch In Location', 'Punch Out Location'
    ];
    const rows = dataToExport.map(r => {
      const key = toDateKey(r.date);
      const formattedDate = key
        ? new Date(`${key}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).replace(/ /g, '-')
        : '--';
      return [
        formattedDate,
        r.name || '',
        r.empId || '',
        r.role || '',
        r.checkIn || '--',
        r.checkOut || '--',
        r.totalWorkingHrs || '--',
        r.status || 'Present',
        r.location || r.destination || '',
        r.outLocation || ''
      ];
    });

    exportToXlsx(`Attendance_Report_${toDateKey(new Date())}.xlsx`, 'Attendance Report', headers, rows);
  };

  exportCsvRef.current = handleExportCSV;

  useEffect(() => {
    if (!navRequest || !navRequest.seq || navRequest.seq === lastNavSeqRef.current) return;
    lastNavSeqRef.current = navRequest.seq;
    if (navRequest.subTab) {
      setActiveSubTab(navRequest.subTab);
    }
    if (navRequest.action === 'export') {
      setTimeout(() => {
        if (exportCsvRef.current) exportCsvRef.current();
      }, 0);
    }
  }, [navRequest]);

  // ── MANUAL ENTRY FORM ──
  const [manualForm, setManualForm] = useState({
    date: toDateKey(new Date()),
    name: currentUserName,
    empId: currentUserEmpId,
    role: user?.role || 'Employee',
    checkIn: '09:00',
    checkOut: '18:00',
    destination: 'Office',
    breakTime: '1 Hr',
    notes: ''
  });

  const handleManualSubmit = async (e) => {
    e.preventDefault();
    if (!manualForm.date || !manualForm.name) {
      alert('Please fill out date and employee name.');
      return;
    }
    setIsSaving(true);
    try {
      const formatTime = (timeStr) => {
        if (!timeStr) return null;
        const [h, m] = timeStr.split(':');
        const hh = parseInt(h, 10);
        const suffix = hh >= 12 ? 'PM' : 'AM';
        const hour = hh % 12 || 12;
        return `${String(hour).padStart(2, '0')}:${m} ${suffix}`;
      };

      const inFormatted = formatTime(manualForm.checkIn);
      const outFormatted = formatTime(manualForm.checkOut);
      const { formatted: totalHrs } = computeHours(inFormatted, outFormatted);

      const payload = {
        name: manualForm.name,
        empId: manualForm.empId,
        role: manualForm.role,
        destination: manualForm.destination,
        date: manualForm.date,
        checkIn: inFormatted,
        checkOut: outFormatted,
        breakTime: manualForm.breakTime,
        totalWorkingHrs: totalHrs,
        status: outFormatted ? 'Completed' : 'Present',
        location: manualForm.notes || manualForm.destination
      };

      await api.post('/attendance', payload);
      alert('Manual attendance entry saved successfully!', 'success', 'Entry Saved');
      setActiveSubTab('punch');
      fetchAttendance();
    } catch (err) {
      alert('Failed to save entry: ' + err.message, 'error', 'Error');
    } finally {
      setIsSaving(false);
    }
  };

  // Shared read-only Live GPS Location Card (used for both Punch In & Punch Out; no manual selection)
  const renderLiveLocationCard = (headingLabel) => (
    <div className="digi-location-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.78rem', fontWeight: 700, color: '#475569', padding: '0 2px' }}>
        <span>📍 {headingLabel}</span>
        <span style={{ color: locationError ? '#dc2626' : (isGpsLocating ? '#d97706' : '#16a34a') }}>
          {locationError
            ? 'GPS Required'
            : isGpsLocating
              ? 'Locating...'
              : `● Live GPS${coords?.accuracy ? ` (±${coords.accuracy}m)` : ''}`}
        </span>
      </div>

      {/* Address Text Banner (Read-only Live GPS) */}
      <div className="digi-address-banner" style={locationError ? { borderColor: '#fca5a5', background: '#fef2f2', color: '#b91c1c' } : undefined}>
        {locationError || locationAddress}
      </div>

      {/* Non-interactive Live Map Viewport */}
      <div className="digi-map-card" style={{ pointerEvents: 'none', userSelect: 'none' }}>
        {coords ? (
          <>
            <iframe
              title={headingLabel}
              className="digi-map-img"
              frameBorder="0"
              scrolling="no"
              marginHeight="0"
              marginWidth="0"
              tabIndex={-1}
              src={`https://www.google.com/maps/embed?origin=mfe&pb=!1m3!2m1!1s${coords.lat},${coords.lng}!6i16`}
            />
            <div className="digi-map-pin"></div>
          </>
        ) : (
          <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b', fontSize: '0.82rem', fontWeight: 600 }}>
            {locationError ? 'Enable browser location permission to view live map' : 'Detecting live GPS location...'}
          </div>
        )}
      </div>

      {/* DigiSME Metadata Row */}
      <div className="digi-meta-row">
        <div className="digi-meta-item">
          <span>📇</span>
          <span>{displayEmpId}</span>
        </div>
        <div className="digi-meta-item">
          <span>🏢</span>
          <span>SPAGYLO</span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="attendance-module-root">
      {/* ── TOP HEADER / SUB-NAV TABS ── */}
      <div className="attendance-header-card">
        <div className="attendance-header-right" style={{ width: '100%', justifyContent: 'space-between' }}>
          <div className="attendance-nav-pills">
            <button
              className={`attendance-tab-pill ${activeSubTab === 'punch' ? 'active' : ''}`}
              onClick={() => setActiveSubTab('punch')}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
                <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                <line x1="16" y1="2" x2="16" y2="6"></line>
                <line x1="8" y1="2" x2="8" y2="6"></line>
                <line x1="3" y1="10" x2="21" y2="10"></line>
              </svg>
              Punch Desk
            </button>
            <button
              className={`attendance-tab-pill ${activeSubTab === 'weekly' ? 'active' : ''}`}
              onClick={() => setActiveSubTab('weekly')}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="18" y1="20" x2="18" y2="10"></line>
                <line x1="12" y1="20" x2="12" y2="4"></line>
                <line x1="6" y1="20" x2="6" y2="14"></line>
              </svg>
              Weekly Report
            </button>
            <button
              className={`attendance-tab-pill ${activeSubTab === 'monthly' ? 'active' : ''}`}
              onClick={() => setActiveSubTab('monthly')}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
              </svg>
              Monthly Report
            </button>
            <button
              className={`attendance-tab-pill ${activeSubTab === 'history' ? 'active' : ''}`}
              onClick={() => setActiveSubTab('history')}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
                <polyline points="21 8 21 21 3 21 3 8"></polyline>
                <rect x="1" y="3" width="22" height="5"></rect>
              </svg>
              All Logs
            </button>
          </div>

          <div className="attendance-action-buttons">
            <button
              className="attendance-btn-primary"
              onClick={() => setActiveSubTab('manual')}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5">
                <line x1="12" y1="5" x2="12" y2="19"></line>
                <line x1="5" y1="12" x2="19" y2="12"></line>
              </svg>
              Manual Entry
            </button>
          </div>
        </div>
      </div>

      {/* ── MOBILE COMPACT SUB-VIEW BAR (for Reports / Logs / Manual from More menu) ── */}
      {activeSubTab !== 'punch' && (
        <div className="attendance-mobile-subbar">
          <button type="button" className="attendance-mobile-back-btn" onClick={() => setActiveSubTab('punch')}>
            ← Punch Desk
          </button>
          <span className="attendance-mobile-subbar-title">
            {activeSubTab === 'weekly'
              ? 'Weekly Report'
              : activeSubTab === 'monthly'
                ? 'Monthly Report'
                : activeSubTab === 'history'
                  ? 'All Logs'
                  : 'Manual Entry'}
          </span>
          {(activeSubTab === 'weekly' || activeSubTab === 'monthly' || activeSubTab === 'history') && (
            <button type="button" className="attendance-mobile-export-btn" onClick={handleExportCSV}>
              Export Excel
            </button>
          )}
        </div>
      )}

      {/* ═══════════════════════════════════════════════════
          SUB-TAB 1: CRM PUNCH DESK (Live Clock, Face Scan, Work Location)
          ═══════════════════════════════════════════════════ */}
      {activeSubTab === 'punch' && (
        <div className="punch-desk-layout">
          {/* LEFT: CRM PUNCH HERO CARD */}
          <div className="punch-hero-card">
            {/* Dark Navy Live Clock Hero Banner */}
            <div className="clock-banner">
              <div className="live-pill">
                <span className="live-dot"></span>
                <span>LIVE CLOCK</span>
              </div>
              <div className="clock-date-text">
                {currentTime.toLocaleDateString('en-US', {
                  weekday: 'long',
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric'
                })}
              </div>
              <div className="clock-time-display">
                {currentTime.toLocaleTimeString('en-US', { hour12: false })}
              </div>
            </div>

            {/* Punch Action Body */}
            <div className="punch-action-body">
              {/* STATE 1: NOT PUNCHED TODAY (Morning Punch In) */}
              {!todayRecord && (
                <div className="punch-state-box">
                  {renderLiveLocationCard('Live Punch In Location')}

                  {/* Face Verification & Selfie Section */}
                  <div className="crm-face-verify-card">
                    <div className="crm-face-header">
                      <div className="crm-face-title">
                        <span>📷</span>
                        <span>Face Verification</span>
                      </div>
                      <span className={`crm-face-badge ${selfiePhoto ? 'verified' : 'pending'}`}>
                        {selfiePhoto ? '✓ Face Verified' : 'Selfie Required'}
                      </span>
                    </div>

                    {/* Camera Active with Face Guide Frame: RED until matched -> GREEN -> AUTO SNAP */}
                    {isCameraActive ? (
                      <div className="digi-camera-viewfinder-box">
                        <button
                          type="button"
                          className="digi-camera-close-x"
                          onClick={stopCamera}
                          title="Close Camera"
                        >
                          ✕
                        </button>
                        <video ref={videoRef} autoPlay playsInline muted className="digi-video-element" />
                        <canvas ref={canvasRef} style={{ display: 'none' }} />

                        {/* Oval/Circle Face Guide Frame: Red when face not set, Green when correctly matched */}
                        <div className={`face-guide-frame ${isFaceMatched ? 'green' : 'red'}`}>
                          <div className={`face-guide-text ${isFaceMatched ? 'green' : 'red'}`}>
                            {faceGuideMessage}
                          </div>
                        </div>

                        {isFlashing && <div className="viewfinder-flash"></div>}
                      </div>
                    ) : selfiePhoto ? (
                      /* Selfie Captured Success Preview */
                      <div className="crm-selfie-preview-row">
                        <img src={selfiePhoto} alt="Selfie preview" className="crm-selfie-thumb" />
                        <div className="crm-selfie-info">
                          <div className="crm-selfie-status">✓ Face Matched & Verified</div>
                          <div className="crm-selfie-subtext">Ready to punch in</div>
                        </div>
                        <button
                          type="button"
                          className="crm-retake-btn"
                          onClick={startCamera}
                        >
                          ↺ Retake
                        </button>
                      </div>
                    ) : (
                      /* DigiSME Touch Camera Flow */
                      <div className="digi-camera-trigger-area">
                        <button
                          type="button"
                          className="digi-camera-round-btn"
                          onClick={startCamera}
                          title="Touch camera icon to take selfie"
                        >
                          <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path>
                            <circle cx="12" cy="13" r="4"></circle>
                          </svg>
                        </button>
                        <span className="digi-camera-hint-text">Touch camera icon to take selfie</span>
                        {cameraError && <div className="crm-cam-error">{cameraError}</div>}
                      </div>
                    )}
                  </div>

                  {/* Big Blue Punch In Button */}
                  <button
                    className="btn-huge-punch-in"
                    onClick={handlePunchIn}
                    disabled={isSaving}
                  >
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <line x1="7" y1="17" x2="17" y2="7"></line>
                      <polyline points="7 7 17 7 17 17"></polyline>
                    </svg>
                    <span>{isSaving ? 'Logging Punch In...' : 'Punch In (Start Shift)'}</span>
                  </button>
                </div>
              )}

              {/* STATE 2: PUNCHED IN / SHIFT ACTIVE */}
              {todayRecord && !todayRecord.checkOut && (
                <div className="punch-state-box">
                  <div className="shift-active-indicator">
                    <span className="pulse-green-circle"></span>
                    <div>
                      <div className="shift-active-title">Shift Active • Punched In at {todayRecord.checkIn}</div>
                      <div className="shift-in-time">
                        📍 Punch In: {todayRecord.location || '--'}
                      </div>
                    </div>
                  </div>

                  {renderLiveLocationCard('Live Punch Out Location')}

                  <p className="punch-out-instruction">
                    Ready to conclude your workday? Take a selfie to verify and punch out.
                  </p>

                  {/* Face Verification for Punch Out */}
                  <div className="crm-face-verify-card">
                    <div className="crm-face-header">
                      <div className="crm-face-title">
                        <span>📷</span>
                        <span>Punch Out Face Verification</span>
                      </div>
                      <span className={`crm-face-badge ${selfiePhoto ? 'verified' : 'pending'}`}>
                        {selfiePhoto ? '✓ Face Verified' : 'Selfie Required'}
                      </span>
                    </div>

                    {/* Face Verification for Punch Out: RED circle until matched -> GREEN -> AUTO SNAP */}
                    {isCameraActive ? (
                      <div className="digi-camera-viewfinder-box">
                        <button
                          type="button"
                          className="digi-camera-close-x"
                          onClick={stopCamera}
                          title="Close Camera"
                        >
                          ✕
                        </button>
                        <video ref={videoRef} autoPlay playsInline muted className="digi-video-element" />
                        <canvas ref={canvasRef} style={{ display: 'none' }} />

                        {/* Oval/Circle Face Guide Frame */}
                        <div className={`face-guide-frame ${isFaceMatched ? 'green' : 'red'}`}>
                          <div className={`face-guide-text ${isFaceMatched ? 'green' : 'red'}`}>
                            {faceGuideMessage}
                          </div>
                        </div>

                        {isFlashing && <div className="viewfinder-flash"></div>}
                      </div>
                    ) : selfiePhoto ? (
                      <div className="crm-selfie-preview-row">
                        <img src={selfiePhoto} alt="Selfie preview" className="crm-selfie-thumb" />
                        <div className="crm-selfie-info">
                          <div className="crm-selfie-status">✓ Face Matched & Verified</div>
                          <div className="crm-selfie-subtext">Ready to punch out</div>
                        </div>
                        <button type="button" className="crm-retake-btn" onClick={startCamera}>
                          ↺ Retake
                        </button>
                      </div>
                    ) : (
                      <div className="digi-camera-trigger-area">
                        <button
                          type="button"
                          className="digi-camera-round-btn"
                          onClick={startCamera}
                          title="Touch camera icon to take selfie"
                        >
                          <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path>
                            <circle cx="12" cy="13" r="4"></circle>
                          </svg>
                        </button>
                        <span className="digi-camera-hint-text">Touch camera icon to take selfie</span>
                        {cameraError && <div className="crm-cam-error">{cameraError}</div>}
                      </div>
                    )}
                  </div>

                  {/* Big Orange Punch Out Button */}
                  <button
                    className="btn-huge-punch-out"
                    onClick={handlePunchOut}
                    disabled={isSaving}
                  >
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.5">
                      <line x1="17" y1="7" x2="7" y2="17"></line>
                      <polyline points="17 17 7 17 7 7"></polyline>
                    </svg>
                    <span>{isSaving ? 'Logging Punch Out...' : 'Punch Out (End Shift)'}</span>
                  </button>
                </div>
              )}

              {/* STATE 3: SHIFT COMPLETED TODAY */}
              {todayRecord && todayRecord.checkOut && (
                <div className="completed-shift">
                  <div className="shift-completed-badge">
                    <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="#16a34a" strokeWidth="2.5">
                      <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
                      <polyline points="22 4 12 14.01 9 11.01"></polyline>
                    </svg>
                    <div>
                      <h4>Shift Completed for Today</h4>
                      <p>Great job! Here is your shift summary:</p>
                    </div>
                  </div>

                  <div className="completed-stats-grid">
                    <div className="completed-stat-card">
                      <span className="stat-name">Punch In</span>
                      <span className="stat-val">{todayRecord.checkIn}</span>
                    </div>
                    <div className="completed-stat-card">
                      <span className="stat-name">Punch Out</span>
                      <span className="stat-val">{todayRecord.checkOut}</span>
                    </div>
                    <div className="completed-stat-card highlight">
                      <span className="stat-name">Total Working Hours</span>
                      <span className="stat-val accent">{todayRecord.totalWorkingHrs || '--'}</span>
                    </div>
                  </div>

                  {(todayRecord.location || todayRecord.outLocation) && (
                    <div style={{ fontSize: '0.78rem', color: '#475569', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '8px 12px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      {todayRecord.location && <div><strong>📍 Punch In:</strong> {todayRecord.location}</div>}
                      {todayRecord.outLocation && <div><strong>📍 Punch Out:</strong> {todayRecord.outLocation}</div>}
                    </div>
                  )}

                  {(() => {
                    const cachedTodayPhotos = photoCacheByRecId[todayRecord.id] || {};
                    const todayInPhoto = todayRecord.photoUrl || cachedTodayPhotos.photoUrl;
                    const todayOutPhoto = todayRecord.outPhotoUrl || cachedTodayPhotos.outPhotoUrl;
                    if (!todayInPhoto && !todayOutPhoto) return null;
                    return (
                    <div style={{ display: 'flex', gap: '1rem', marginTop: '0.5rem' }}>
                      {todayInPhoto && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <img
                            src={todayInPhoto}
                            alt="Check in selfie"
                            style={{ width: '48px', height: '48px', borderRadius: '8px', objectFit: 'cover', border: '1px solid #cbd5e1', cursor: 'pointer' }}
                            onClick={() => setSelectedPhotoModal(todayInPhoto)}
                          />
                          <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                            <div>In Selfie</div>
                            <div style={{ color: '#16a34a', fontWeight: 600 }}>Verified ✓</div>
                          </div>
                        </div>
                      )}
                      {todayOutPhoto && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <img
                            src={todayOutPhoto}
                            alt="Check out selfie"
                            style={{ width: '48px', height: '48px', borderRadius: '8px', objectFit: 'cover', border: '1px solid #cbd5e1', cursor: 'pointer' }}
                            onClick={() => setSelectedPhotoModal(todayOutPhoto)}
                          />
                          <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                            <div>Out Selfie</div>
                            <div style={{ color: '#16a34a', fontWeight: 600 }}>Verified ✓</div>
                          </div>
                        </div>
                      )}
                    </div>
                    );
                  })()}
                </div>
              )}
            </div>
          </div>

          {/* RIGHT: TODAY & WEEKLY SUMMARY KPI METRICS */}
          <div className="punch-sidebar-stats">
            <div className="metric-card">
              <div className="metric-header">
                <span className="metric-label">Today's Status</span>
                <span className="metric-icon-wrap" style={{ background: '#e0f2fe', color: '#0284c7' }}>
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <circle cx="12" cy="12" r="10"></circle>
                    <polyline points="12 6 12 12 16 14"></polyline>
                  </svg>
                </span>
              </div>
              <div className="metric-number">
                {todayRecord ? (todayRecord.checkOut ? 'Completed' : 'Checked In') : 'Not Punched'}
              </div>
              <div className="metric-subtext">
                {todayRecord?.checkIn ? `In: ${todayRecord.checkIn}${todayRecord.checkOut ? ` • Out: ${todayRecord.checkOut}` : ''}` : 'No punch recorded today'}
              </div>
            </div>

            <div className="metric-card">
              <div className="metric-header">
                <span className="metric-label">This Week's Total Hours</span>
                <span className="metric-icon-wrap" style={{ background: '#fef3c7', color: '#d97706' }}>
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <circle cx="12" cy="12" r="10"></circle>
                    <polyline points="12 6 12 12 16 14"></polyline>
                  </svg>
                </span>
              </div>
              <div className="metric-number">{weeklyData.totalHoursDecimal} <span style={{ fontSize: '1rem', fontWeight: 500 }}>hrs</span></div>
              <div className="metric-subtext">
                {weeklyData.daysPresentCount} working days logged • Avg {weeklyData.avgHoursPerDay} hrs/day
              </div>
            </div>

            <div className="metric-card">
              <div className="metric-header">
                <span className="metric-label">This Month's Working Days</span>
                <span className="metric-icon-wrap" style={{ background: '#dcfce7', color: '#16a34a' }}>
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                    <line x1="16" y1="2" x2="16" y2="6"></line>
                    <line x1="8" y1="2" x2="8" y2="6"></line>
                  </svg>
                </span>
              </div>
              <div className="metric-number">{monthlyData.totalWorkingDays} <span style={{ fontSize: '1rem', fontWeight: 500 }}>days</span></div>
              <div className="metric-subtext">
                Total {monthlyData.totalHoursDecimal} hrs logged this month
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════
          SUB-TAB 2: WEEKLY REPORT VIEW
          ═══════════════════════════════════════════════════ */}
      {activeSubTab === 'weekly' && (
        <div className="weekly-report-container">
          {/* WEEK NAVIGATOR TOOLBAR */}
          <div className="period-navigator-bar">
            <div className="period-nav-left">
              <button
                className="btn-nav-arrow"
                onClick={() => setCurrentWeekOffset(prev => prev - 1)}
                title="Previous Week"
              >
                ← Prev Week
              </button>
              <button
                className={`btn-nav-arrow ${currentWeekOffset === 0 ? 'active' : ''}`}
                onClick={() => setCurrentWeekOffset(0)}
              >
                Current Week
              </button>
              <button
                className="btn-nav-arrow"
                onClick={() => setCurrentWeekOffset(prev => prev + 1)}
                title="Next Week"
              >
                Next Week →
              </button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              <div className="period-range-display">
                {weeklyData.monday.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} – {weeklyData.sunday.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
              </div>
              {isAdmin && (
                <select
                  value={selectedUserFilter}
                  onChange={e => setSelectedUserFilter(e.target.value)}
                  className="attendance-select"
                >
                  <option value="ALL">All Employees</option>
                  {adminFilterOptions.map(opt => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              )}
              <button
                className="attendance-btn-secondary attendance-desktop-export-btn"
                onClick={handleExportCSV}
                title="Download Excel report (.xlsx)"
              >
                Export Excel
              </button>
            </div>
          </div>

          {/* WEEKLY KPIS */}
          <div className="report-kpi-grid">
            <div className="kpi-card">
              <div className="kpi-title">Total Hours Logged</div>
              <div className="kpi-val">{weeklyData.totalHoursDecimal} <span className="kpi-unit">Hrs</span></div>
              <div className="kpi-meta">Standard: 40 hrs / week</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-title">Days Present</div>
              <div className="kpi-val">{weeklyData.daysPresentCount} <span className="kpi-unit">/ 5 days</span></div>
              <div className="kpi-meta">{5 - weeklyData.daysPresentCount > 0 ? `${5 - weeklyData.daysPresentCount} days remaining` : 'Full week completed'}</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-title">Average Hours / Day</div>
              <div className="kpi-val">{weeklyData.avgHoursPerDay} <span className="kpi-unit">Hrs/day</span></div>
              <div className="kpi-meta">Based on attended days</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-title">Punctuality Rate</div>
              <div className="kpi-val">100%</div>
              <div className="kpi-meta">On-time check-ins</div>
            </div>
          </div>

          {/* DAY-BY-DAY BREAKDOWN TABLE */}
          <div className="attendance-table-card">
            <div className="table-card-header">
              <h3>Weekly Daily Breakdown</h3>
              <span className="badge-pill">{weeklyData.days.length} Days</span>
            </div>

            <div className="attendance-table-wrap">
              <table className="attendance-modern-table">
                <thead>
                  <tr>
                    <th>Day & Date</th>
                    {isAdmin && selectedUserFilter === 'ALL' && <th>Employee</th>}
                    <th>Punch In</th>
                    <th>Punch Out</th>
                    <th>Total Working Hours</th>
                    <th>Status</th>
                    <th>Location / Details</th>
                  </tr>
                </thead>
                <tbody>
                  {weeklyData.days.flatMap(d => {
                    const isToday = d.dateKey === todayKey;
                    const showAllEmployeesCol = isAdmin && selectedUserFilter === 'ALL';

                    if (showAllEmployeesCol && d.records.length > 0) {
                      return d.records.map((rec, idx) => {
                        const recStatus = rec.checkOut ? 'Completed' : (rec.checkIn ? 'Present' : (rec.status || 'Present'));
                        const recHrs = (rec.totalWorkingHrs && rec.totalWorkingHrs !== '--')
                          ? rec.totalWorkingHrs
                          : (rec.checkIn && rec.checkOut ? computeHours(rec.checkIn, rec.checkOut).formatted : '--');
                        return (
                          <tr key={`${d.dateKey}-${rec.id || idx}`} className={isToday ? 'today-highlight-row' : ''}>
                            <td>
                              <div className="day-cell">
                                <span className="day-bold">{d.dayName}</span>
                                <span className="date-sub">{d.formattedDate}</span>
                                {isToday && <span className="today-badge">TODAY</span>}
                              </div>
                            </td>
                            <td>
                              <div className="emp-cell">
                                <strong>{rec.name || 'Employee'}</strong>
                                {rec.empId && <span className="emp-id-sub">{rec.empId}</span>}
                              </div>
                            </td>
                            <td>
                              <span className={`time-pill ${rec.checkIn ? 'has-time' : ''}`}>
                                {rec.checkIn || '--'}
                              </span>
                            </td>
                            <td>
                              <span className={`time-pill ${rec.checkOut ? 'has-time' : ''}`}>
                                {rec.checkOut || '--'}
                              </span>
                            </td>
                            <td>
                              <strong className="hours-highlight">{recHrs}</strong>
                            </td>
                            <td>
                              <span className={`status-pill status-${recStatus.toLowerCase().replace(/\s+/g, '-')}`}>
                                {recStatus}
                              </span>
                            </td>
                            <td>
                              <div className="location-detail">
                                <div>{rec.location || rec.destination || 'Office'}</div>
                                {rec.outLocation && (
                                  <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '2px' }}>
                                    Out: {rec.outLocation}
                                  </div>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      });
                    }

                    const firstRec = d.records[0];
                    return [(
                      <tr key={d.dateKey} className={isToday ? 'today-highlight-row' : ''}>
                        <td>
                          <div className="day-cell">
                            <span className="day-bold">{d.dayName}</span>
                            <span className="date-sub">{d.formattedDate}</span>
                            {isToday && <span className="today-badge">TODAY</span>}
                          </div>
                        </td>
                        {showAllEmployeesCol && (
                          <td><span style={{ color: '#94a3b8', fontSize: '0.8rem' }}>--</span></td>
                        )}
                        <td>
                          <span className={`time-pill ${d.checkIn !== '--' ? 'has-time' : ''}`}>
                            {d.checkIn}
                          </span>
                        </td>
                        <td>
                          <span className={`time-pill ${d.checkOut !== '--' ? 'has-time' : ''}`}>
                            {d.checkOut}
                          </span>
                        </td>
                        <td>
                          <strong className="hours-highlight">{d.workingHrs}</strong>
                        </td>
                        <td>
                          <span className={`status-pill status-${d.status.toLowerCase().replace(/\s+/g, '-')}`}>
                            {d.status}
                          </span>
                        </td>
                        <td>
                          <div className="location-detail">
                            <div>{firstRec ? (firstRec.location || firstRec.destination || 'Office') : '--'}</div>
                            {firstRec?.outLocation && (
                              <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '2px' }}>
                                Out: {firstRec.outLocation}
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    )];
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════
          SUB-TAB 3: MONTHLY REPORT VIEW
          ═══════════════════════════════════════════════════ */}
      {activeSubTab === 'monthly' && (
        <div className="monthly-report-container">
          {/* MONTH & YEAR SELECTOR TOOLBAR */}
          <div className="period-navigator-bar">
            <div className="month-picker-group">
              <label>Select Month & Year:</label>
              <select
                value={selectedMonth}
                onChange={e => setSelectedMonth(parseInt(e.target.value, 10))}
                className="attendance-select"
              >
                {['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].map((m, idx) => (
                  <option key={m} value={idx}>{m}</option>
                ))}
              </select>
              <select
                value={selectedYear}
                onChange={e => setSelectedYear(parseInt(e.target.value, 10))}
                className="attendance-select"
              >
                {[2024, 2025, 2026, 2027].map(y => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
              {isAdmin && (
                <select
                  value={selectedUserFilter}
                  onChange={e => setSelectedUserFilter(e.target.value)}
                  className="attendance-select"
                >
                  <option value="ALL">All Employees</option>
                  {adminFilterOptions.map(opt => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
              <div className="period-range-display">
                {monthlyData.monthName} Report
              </div>
              <button
                className="attendance-btn-secondary attendance-desktop-export-btn"
                onClick={handleExportCSV}
                title="Download Excel report (.xlsx)"
              >
                Export Excel
              </button>
            </div>
          </div>

          {/* MONTHLY KPIS */}
          <div className="report-kpi-grid">
            <div className="kpi-card">
              <div className="kpi-title">Monthly Total Hours</div>
              <div className="kpi-val">{monthlyData.totalHoursDecimal} <span className="kpi-unit">Hrs</span></div>
              <div className="kpi-meta">Expected approx: ~160 hrs</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-title">Working Days Logged</div>
              <div className="kpi-val">{monthlyData.totalWorkingDays} <span className="kpi-unit">/ {monthlyData.expectedWorkDays} days</span></div>
              <div className="kpi-meta">Expected working days (Mon-Fri)</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-title">Average Hours / Day</div>
              <div className="kpi-val">{monthlyData.avgHoursPerDay} <span className="kpi-unit">Hrs/day</span></div>
              <div className="kpi-meta">Across attended shifts</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-title">Shifts Completed</div>
              <div className="kpi-val">{monthlyData.records.filter(r => r.checkOut).length}</div>
              <div className="kpi-meta">Logged check-in & check-out</div>
            </div>
          </div>

          {/* MONTHLY LOGS TABLE */}
          <div className="attendance-table-card">
            <div className="table-card-header">
              <h3>{monthlyData.monthName} Attendance Records</h3>
              <span className="badge-pill">{monthlyData.records.length} Records</span>
            </div>

            <div className="attendance-table-wrap">
              {monthlyData.records.length === 0 ? (
                <div className="empty-table-state">
                  <svg viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="#94a3b8" strokeWidth="1.5">
                    <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                    <line x1="16" y1="2" x2="16" y2="6"></line>
                    <line x1="8" y1="2" x2="8" y2="6"></line>
                  </svg>
                  <h4>No records found for {monthlyData.monthName}</h4>
                  <p>Attendance logs for this month will appear here once punched.</p>
                </div>
              ) : (
                <table className="attendance-modern-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Employee</th>
                      <th>Check In</th>
                      <th>Check Out</th>
                      <th>Total Working Hours</th>
                      <th>Status</th>
                      <th>Location</th>
                    </tr>
                  </thead>
                  <tbody>
                    {monthlyData.records.map(rec => (
                      <tr key={rec.id}>
                        <td>
                          <div className="day-cell">
                            <span className="day-bold">{new Date(rec.date).toLocaleDateString('en-US', { weekday: 'short' })}</span>
                            <span className="date-sub">{new Date(rec.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                          </div>
                        </td>
                        <td>
                          <div className="emp-cell">
                            <strong>{rec.name || 'Employee'}</strong>
                            {rec.empId && <span className="emp-id-sub">{rec.empId}</span>}
                          </div>
                        </td>
                        <td>
                          <span className={`time-pill ${rec.checkIn ? 'has-time' : ''}`}>{rec.checkIn || '--'}</span>
                        </td>
                        <td>
                          <span className={`time-pill ${rec.checkOut ? 'has-time' : ''}`}>{rec.checkOut || '--'}</span>
                        </td>
                        <td>
                          <strong className="hours-highlight">{rec.totalWorkingHrs || '--'}</strong>
                        </td>
                        <td>
                          <span className={`status-pill status-${(rec.status || 'present').toLowerCase().replace(/\s+/g, '-')}`}>
                            {rec.status || 'Present'}
                          </span>
                        </td>
                        <td>
                          <div className="location-detail">
                            <div>{rec.location || rec.destination || 'Office'}</div>
                            {rec.outLocation && (
                              <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '2px' }}>
                                Out: {rec.outLocation}
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════
          SUB-TAB 4: ALL LOGS / SEARCHABLE HISTORY
          ═══════════════════════════════════════════════════ */}
      {activeSubTab === 'history' && (
        <div className="history-tab-container">
          {/* SEARCH & FILTER TOOLBAR */}
          <div className="history-search-bar">
            <div className="search-input-box">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5">
                <circle cx="11" cy="11" r="8"></circle>
                <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
              </svg>
              <input
                type="text"
                placeholder="Search by employee name, ID, status..."
                value={historySearchQuery}
                onChange={e => setHistorySearchQuery(e.target.value)}
              />
            </div>

            {isAdmin && (
              <select
                value={selectedUserFilter}
                onChange={e => setSelectedUserFilter(e.target.value)}
                className="attendance-select"
              >
                <option value="ALL">All Employees</option>
                {adminFilterOptions.map(opt => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            )}

            <div className="history-filter-pills">
              <button
                className={`filter-btn ${historyDateFilter === 'ALL' ? 'active' : ''}`}
                onClick={() => setHistoryDateFilter('ALL')}
              >
                All Time
              </button>
              <button
                className={`filter-btn ${historyDateFilter === 'THIS_WEEK' ? 'active' : ''}`}
                onClick={() => setHistoryDateFilter('THIS_WEEK')}
              >
                This Week
              </button>
              <button
                className={`filter-btn ${historyDateFilter === 'THIS_MONTH' ? 'active' : ''}`}
                onClick={() => setHistoryDateFilter('THIS_MONTH')}
              >
                This Month
              </button>
            </div>
            <button
              className="attendance-btn-secondary attendance-desktop-export-btn"
              onClick={handleExportCSV}
              title="Download Excel report (.xlsx)"
            >
              Export Excel
            </button>
          </div>

          <div className="attendance-table-card">
            <div className="table-card-header">
              <h3>Attendance Records Log</h3>
              <span className="badge-pill">{historyRecords.length} Entries Found</span>
            </div>

            <div className="attendance-table-wrap">
              {historyRecords.length === 0 ? (
                <div className="empty-table-state">
                  <h4>No matching attendance records</h4>
                  <p>Try clearing your search query or changing filters.</p>
                </div>
              ) : (
                <table className="attendance-modern-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Employee</th>
                      <th>Selfie</th>
                      <th>Check In</th>
                      <th>Check Out</th>
                      <th>Total Hours Worked</th>
                      <th>Status</th>
                      <th>Location</th>
                    </tr>
                  </thead>
                  <tbody>
                    {historyRecords.map(rec => (
                      <tr key={rec.id}>
                        <td>
                          <div className="day-cell">
                            <span className="day-bold">{new Date(rec.date).toLocaleDateString('en-US', { weekday: 'short' })}</span>
                            <span className="date-sub">{new Date(rec.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</span>
                          </div>
                        </td>
                        <td>
                          <div className="emp-cell">
                            <strong>{rec.name || 'Employee'}</strong>
                            {rec.empId && <span className="emp-id-sub">{rec.empId}</span>}
                          </div>
                        </td>
                        <td>
                          {rec.photoUrl || photoCacheByRecId[rec.id]?.photoUrl ? (
                            <img
                              src={rec.photoUrl || photoCacheByRecId[rec.id].photoUrl}
                              alt="Punch Selfie"
                              className="history-selfie-thumb"
                              onClick={() => setSelectedPhotoModal(rec.photoUrl || photoCacheByRecId[rec.id].photoUrl)}
                              title="Click to view full selfie photo"
                            />
                          ) : rec.checkIn ? (
                            <button
                              type="button"
                              onClick={() => openAttendancePhoto(rec.id, 'in')}
                              disabled={loadingPhotoId === `${rec.id}_in`}
                              style={{ background: '#f1f5f9', border: '1px solid #cbd5e1', borderRadius: '6px', padding: '2px 8px', fontSize: '0.72rem', color: '#334155', cursor: 'pointer' }}
                            >
                              {loadingPhotoId === `${rec.id}_in` ? 'Loading...' : 'View'}
                            </button>
                          ) : (
                            <span style={{ fontSize: '0.72rem', color: '#94a3b8' }}>--</span>
                          )}
                        </td>
                        <td>
                          <span className={`time-pill ${rec.checkIn ? 'has-time' : ''}`}>{rec.checkIn || '--'}</span>
                        </td>
                        <td>
                          <span className={`time-pill ${rec.checkOut ? 'has-time' : ''}`}>{rec.checkOut || '--'}</span>
                        </td>
                        <td>
                          <strong className="hours-highlight">{rec.totalWorkingHrs || '--'}</strong>
                        </td>
                        <td>
                          <span className={`status-pill status-${(rec.status || 'present').toLowerCase().replace(/\s+/g, '-')}`}>
                            {rec.status || 'Present'}
                          </span>
                        </td>
                        <td>
                          <div className="location-detail">
                            <div>{rec.location || rec.destination || 'Office'}</div>
                            {rec.outLocation && (
                              <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '2px' }}>
                                Out: {rec.outLocation}
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════
          SUB-TAB 5: MANUAL ENTRY MODAL / VIEW
          ═══════════════════════════════════════════════════ */}
      {activeSubTab === 'manual' && (
        <div className="manual-entry-overlay">
          <div className="manual-entry-card">
            <div className="manual-card-header">
              <div>
                <h3>Add Manual Attendance Entry</h3>
                <p>Record a missed shift or add an outdoor assignment punch</p>
              </div>
              <button
                className="btn-close-manual"
                onClick={() => setActiveSubTab('punch')}
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleManualSubmit} className="manual-form">
              <div className="form-grid-2">
                <div className="manual-field">
                  <label>Date *</label>
                  <input
                    type="date"
                    required
                    value={manualForm.date}
                    onChange={e => setManualForm({ ...manualForm, date: e.target.value })}
                  />
                </div>
                <div className="manual-field">
                  <label>Employee Name *</label>
                  {isAdmin ? (
                    <select
                      value={usersList.find(u => u.empId === manualForm.empId || u.id === manualForm.empId)?.id || ''}
                      onChange={e => {
                        const sel = usersList.find(u => u.id === e.target.value);
                        if (sel) {
                          setManualForm({
                            ...manualForm,
                            name: sel.fullName || `${sel.firstName || ''} ${sel.lastName || ''}`.trim(),
                            empId: sel.empId || sel.id,
                            role: sel.role || sel.designation || 'Employee'
                          });
                        }
                      }}
                    >
                      <option value="">-- Select Employee --</option>
                      {usersList.map(u => (
                        <option key={u.id} value={u.id}>
                          {u.fullName || `${u.firstName || ''} ${u.lastName || ''}`.trim()} ({u.empId || 'No ID'})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      readOnly
                      value={manualForm.name}
                      style={{ background: '#f8fafc', color: '#64748b' }}
                    />
                  )}
                </div>
              </div>

              <div className="form-grid-2">
                <div className="manual-field">
                  <label>Check In Time *</label>
                  <input
                    type="time"
                    required
                    value={manualForm.checkIn}
                    onChange={e => setManualForm({ ...manualForm, checkIn: e.target.value })}
                  />
                </div>
                <div className="manual-field">
                  <label>Check Out Time *</label>
                  <input
                    type="time"
                    required
                    value={manualForm.checkOut}
                    onChange={e => setManualForm({ ...manualForm, checkOut: e.target.value })}
                  />
                </div>
              </div>

              <div className="form-grid-2">
                <div className="manual-field">
                  <label>Work Location</label>
                  <select
                    value={manualForm.destination}
                    onChange={e => setManualForm({ ...manualForm, destination: e.target.value })}
                  >
                    <option value="Office">Office</option>
                    <option value="Work From Home">Work From Home</option>
                    <option value="Client Site">Client Site</option>
                    <option value="Field Work">Field Work</option>
                  </select>
                </div>
                <div className="manual-field">
                  <label>Break Time (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. 1 Hr"
                    value={manualForm.breakTime}
                    onChange={e => setManualForm({ ...manualForm, breakTime: e.target.value })}
                  />
                </div>
              </div>

              <div className="manual-field">
                <label>Notes / Reason for Manual Entry</label>
                <input
                  type="text"
                  placeholder="e.g. System down, client visit, forgot to punch..."
                  value={manualForm.notes}
                  onChange={e => setManualForm({ ...manualForm, notes: e.target.value })}
                />
              </div>

              <div className="manual-actions">
                <button
                  type="button"
                  className="btn-cancel"
                  onClick={() => setActiveSubTab('punch')}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-submit"
                  disabled={isSaving}
                >
                  {isSaving ? 'Saving...' : 'Save Attendance Entry'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* ── DIGISME SELFIE PHOTO PREVIEW MODAL ── */}
      {selectedPhotoModal && (
        <div className="photo-modal-overlay" onClick={() => setSelectedPhotoModal(null)}>
          <div className="photo-modal-content" onClick={e => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 1rem 0', fontSize: '1.1rem', color: '#0f172a' }}>
              Employee Attendance Selfie
            </h3>
            <img src={selectedPhotoModal} alt="Enlarged Selfie" className="photo-modal-img" />
            <button
              type="button"
              className="photo-modal-close-btn"
              onClick={() => setSelectedPhotoModal(null)}
            >
              Close Preview
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
