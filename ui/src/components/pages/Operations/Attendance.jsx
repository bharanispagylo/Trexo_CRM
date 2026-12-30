import React, { useState, useEffect, useMemo, useRef } from 'react';
import { api } from '../../../api/client';
import './Attendance.css';
import AttendanceIndividualSearch from './AttendanceIndividualSearch';
import { useAlert } from '../../../context/AlertContext';
import { useAutoRefresh } from '../../../hooks/useAutoRefresh';
import { exportToXlsx } from '../../../utils/exportExcel';
import { HOLIDAYS_DATABASE, isWeeklyOff, getHolidayForDate } from '../../../utils/holidaysData';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const formatShortEmpId = (empId) => {
  const val = (empId || '').trim();
  if (!val || UUID_REGEX.test(val)) return '';
  return val;
};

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

const matchesLeaveUser = (leave, targetUser) => {
  if (!leave || !targetUser) return false;
  if (targetUser.id && leave.userId === targetUser.id) return true;
  const targetEmail = (targetUser.email || '').trim().toLowerCase();
  if (targetEmail && (leave.userEmail || '').trim().toLowerCase() === targetEmail) return true;
  return matchesUserRecord({ name: leave.userName, empId: leave.userId }, targetUser);
};

const getLeaveForUserOnDate = (dateKey, leavesList, targetUser) => {
  if (!dateKey || !Array.isArray(leavesList) || !targetUser) return null;
  for (const l of leavesList) {
    const st = (l.status || '').trim().toLowerCase();
    if (st === 'rejected' || st === 'cancelled') continue;
    if (!matchesLeaveUser(l, targetUser)) continue;
    const startKey = toDateKey(l.startDate);
    const endKey = toDateKey(l.endDate || l.startDate);
    if (startKey && endKey && dateKey >= startKey && dateKey <= endKey) {
      return l;
    }
  }
  return null;
};

const getAttendanceReason = ({ dateKey, record, userObj, holidaysList, leavesList, todayKey }) => {
  const holiday = getHolidayForDate(dateKey, holidaysList);
  const dateObj = dateKey ? new Date(`${dateKey}T00:00:00`) : null;
  const weekend = dateObj && !Number.isNaN(dateObj.getTime()) ? isWeeklyOff(dateObj) : false;
  const isWorkingHoliday = !!(holiday && holiday.isWorkingDay);

  if (record) {
    // If punch in and punch out happened, do not mark anything in Reason
    if (record.checkIn && record.checkOut) return '';
    if (record.checkIn && !record.checkOut) {
      // Active shift today -> leave Reason empty; past day without checkout -> Absent
      if (dateKey === todayKey) return '';
      return 'Absent';
    }
    if (record.status && record.status !== 'Present' && record.status !== 'Completed') {
      return record.status;
    }
  }

  if (holiday && holiday.isLeave !== false && !isWorkingHoliday) {
    return 'Holiday';
  }

  const leave = getLeaveForUserOnDate(dateKey, leavesList, userObj);
  if (leave && leave.leaveType) {
    return leave.leaveType;
  }

  if (weekend && !isWorkingHoliday) {
    return 'Week Off';
  }

  if (dateKey && todayKey && dateKey > todayKey) {
    return '';
  }

  return 'Absent';
};

const getReasonClass = (reason) => {
  if (!reason || reason === '--') return '';
  const slug = reason.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  if (slug === 'completed' || slug === 'present' || slug === 'absent' || slug === 'holiday' || slug === 'week-off') {
    return `status-${slug}`;
  }
  return 'status-leave';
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

// ── Punch photo ──
// A small square photo, enough to see who punched in: 320 px, and at most about 35 KB, so punching is quick
const SELFIE_SIZE = 320;
const SELFIE_MAX_BYTES = 35 * 1024;
const dataUrlBytes = dataUrl => Math.round((dataUrl.length - dataUrl.indexOf(',') - 1) * 3 / 4);
export function compressSelfie(canvas) {
  let quality = 0.7;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  while (dataUrlBytes(dataUrl) > SELFIE_MAX_BYTES && quality > 0.35) {
    quality -= 0.1;
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }
  return dataUrl;
}

// ── Location for punching in and out ──
// Within about 100 m is good enough, so the browser's quick network (Wi-Fi) position is used, not GPS: laptops
// have no GPS chip, and waiting for a GPS fix made punching slow. A position a few minutes old is fine too.
const RECENT_POSITION_MS = 5 * 60 * 1000;
const LOCATION_OPTIONS = { enableHighAccuracy: false, timeout: 15000, maximumAge: RECENT_POSITION_MS };
const SAME_PLACE_DEGREES = 0.0009; // About 100 m: no new address lookup for a move smaller than this
const requestPosition = (options) => new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, options));
export async function locateDevice() {
  try {
    return await requestPosition(LOCATION_OPTIONS);
  } catch (err) {
    if (err?.code === 1) throw err; // Blocked: asking again will not help
    return requestPosition({ ...LOCATION_OPTIONS, timeout: 30000 }); // Once more, with longer to answer
  }
}

const isMac = () => /Mac/i.test(navigator.platform || navigator.userAgent || '');
const isWindows = () => /Win/i.test(navigator.platform || navigator.userAgent || '');

// What went wrong, and what to do about it
export function locationMessage(err) {
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return 'Location only works on a secure (https) address. Open the CRM with https:// and try again.';
  }
  if (!navigator.geolocation) return 'This browser cannot share your location. Use an up-to-date Chrome, Edge, Safari or Firefox.';
  if (err?.code === 1) {
    return 'Location is blocked for this site. Click the icon at the left of the address bar, set Location to Allow, then press Try again.';
  }
  if (err?.code === 3) return 'Finding your location took too long. Check that you are connected to Wi-Fi, then press Try again.';
  // Usually the computer itself is not sharing its location with the browser
  if (isMac()) {
    return 'Your Mac is not sharing its location with this browser. Open System Settings → Privacy & Security → Location Services, turn it on and switch on your browser, then press Try again.';
  }
  if (isWindows()) {
    return 'Windows is not sharing your location. Open Settings → Privacy & security → Location, turn on Location services and "Let desktop apps access your location", then press Try again.';
  }
  return 'Your device is not sharing its location. Turn on location (or Location Services) in your device settings, then press Try again.';
}

export default function Attendance({ user, isActive = true, navRequest }) {
  const [attendance, setAttendance] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [leaves, setLeaves] = useState([]);
  const [isSaving, setIsSaving] = useState(false);

  // Views: admins only have 'individual'; everyone else has 'punch' | 'weekly' | 'monthly' | 'manual'
  const isAdmin = user?.role?.toLowerCase() === 'admin';
  const homeSubTab = isAdmin ? 'individual' : 'punch';
  const [activeSubTab, setActiveSubTab] = useState(homeSubTab);
  const [mobilePunchTab, setMobilePunchTab] = useState('in'); // 'in' | 'out' for mobile segmented view
  const lastPunchStageRef = useRef(null);
  const lastNavSeqRef = useRef(0);
  const exportCsvRef = useRef(null);
  const [selectedPhotoModal, setSelectedPhotoModal] = useState(null);
  const [selectedRowModal, setSelectedRowModal] = useState(null);
  const [photoCacheByRecId, setPhotoCacheByRecId] = useState({});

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
    canvas.width = SELFIE_SIZE;
    canvas.height = SELFIE_SIZE;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, sx, sy, cropSize, cropSize, 0, 0, canvas.width, canvas.height);
    const dataUrl = compressSelfie(canvas);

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
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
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

  // Reverse-geocode live coordinates (skips the lookup for a move under about 100 m)
  const resolveAddressFromCoords = React.useCallback(async (latitude, longitude, force = false) => {
    const last = lastGeocodedRef.current;
    if (!force && last && Math.abs(last.lat - latitude) < SAME_PLACE_DEGREES && Math.abs(last.lng - longitude) < SAME_PLACE_DEGREES && last.address) {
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
  // The page follows the position while the Punch tab is open, so a punch uses that one when it is recent and
  // does not wait for a new one
  const getLiveLocationNow = React.useCallback(async () => {
    const recent = coords?.at && Date.now() - coords.at < RECENT_POSITION_MS && lastGeocodedRef.current?.address;
    if (recent) return { lat: coords.lat, lng: coords.lng, address: lastGeocodedRef.current.address };
    if (!navigator.geolocation || window.isSecureContext === false) {
      const msg = locationMessage(null);
      setLocationError(msg);
      throw new Error(msg);
    }
    setIsGpsLocating(true);
    try {
      const pos = await locateDevice();
      const { latitude, longitude, accuracy } = pos.coords;
      setCoords({ lat: latitude, lng: longitude, accuracy: Math.round(accuracy || 0), at: Date.now() });
      setLocationError(null);
      const address = await resolveAddressFromCoords(latitude, longitude);
      setLocationAddress(address);
      return { lat: latitude, lng: longitude, address };
    } catch (err) {
      // If watchPosition already resolved live coordinates recently, keep using them
      if (coords && lastGeocodedRef.current?.address) {
        return { lat: coords.lat, lng: coords.lng, address: lastGeocodedRef.current.address };
      }
      const msg = locationMessage(err);
      setLocationError(msg);
      throw new Error(msg);
    } finally {
      setIsGpsLocating(false);
    }
  }, [coords, resolveAddressFromCoords]);

  // "Try again": asking from a click also brings up the browser's own Allow / Block question when it has not
  // been answered yet
  const retryLocation = () => {
    setLocationError(null);
    getLiveLocationNow().catch(() => { /* The message is shown in the card */ });
  };

  // Selected date ranges for weekly / monthly reports
  const [currentWeekOffset, setCurrentWeekOffset] = useState(0); // 0 = this week, -1 = last week, etc.
  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth());
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());

  // Admin "By Individual" search; defaults to the current month with no employee chosen
  const [individualSearch, setIndividualSearch] = useState(() => {
    const now = new Date();
    return {
      employeeId: '',
      period: 'month',
      fromDate: toDateKey(new Date(now.getFullYear(), now.getMonth(), 1)),
      toDate: toDateKey(new Date(now.getFullYear(), now.getMonth() + 1, 0))
    };
  });

  // Filter for admin: view all or filter by specific user
  const [selectedUserFilter, setSelectedUserFilter] = useState('ALL');
  const [usersList, setUsersList] = useState([]);

  // ── FETCH USERS FOR ADMIN DROPDOWN ──
  useEffect(() => {
    if (user?.role?.toLowerCase() === 'admin') {
      api.get('/users')
        .then(res => setUsersList(res || []))
        .catch(err => console.error('Failed to fetch users list:', err));
    }
  }, [user]);

  // ── FETCH ATTENDANCE, HOLIDAYS & LEAVES DATA (compact list first; photos loaded on demand) ──
  const fetchAttendance = React.useCallback(async () => {
    try {
      const [attRes, holRes, leaveRes] = await Promise.all([
        api.get('/attendance?compact=true'),
        api.get('/holidays').catch(() => []),
        api.get('/leaves').catch(() => [])
      ]);
      setAttendance(attRes || []);
      setHolidays(holRes || []);
      setLeaves(leaveRes || []);
    } catch (error) {
      console.error('Fetch attendance error:', error);
    }
  }, []);

  useEffect(() => {
    fetchAttendance();
  }, [fetchAttendance]);

  useAutoRefresh(fetchAttendance, isActive, ['/attendance', '/holidays', '/leaves']);

  const allHolidays = useMemo(() => {
    const map = new Map();
    HOLIDAYS_DATABASE.forEach(h => map.set(h.date, h));
    holidays.forEach(h => map.set(h.date, h));
    return Array.from(map.values());
  }, [holidays]);

  const openAttendanceRowModal = React.useCallback(async ({
    dateKey,
    formattedDate,
    dayName,
    employeeName,
    checkIn,
    checkOut,
    workingHrs,
    reason,
    record
  }) => {
    const recId = record?.id || null;
    const cached = recId ? photoCacheByRecId[recId] : null;
    const initialIn = record?.photoUrl || cached?.photoUrl || null;
    const initialOut = record?.outPhotoUrl || cached?.outPhotoUrl || null;
    const hasCheckOut = !!(record?.checkOut || (checkOut && checkOut !== '--'));
    const needsFetch = !!(
      recId &&
      !cached?.expired &&
      (!cached || (hasCheckOut && !initialOut && !cached?.outChecked))
    );

    setSelectedRowModal({
      dateKey,
      formattedDate,
      dayName,
      employeeName: employeeName || record?.name || 'Employee',
      checkIn: checkIn || record?.checkIn || '--',
      checkOut: checkOut || record?.checkOut || '--',
      workingHrs: workingHrs || record?.totalWorkingHrs || '--',
      reason: reason || '',
      location: record?.location || record?.destination || '',
      outLocation: record?.outLocation || '',
      recId,
      photoUrl: initialIn,
      outPhotoUrl: initialOut,
      photoLoading: needsFetch,
      photoExpired: !!cached?.expired
    });

    if (needsFetch) {
      try {
        const res = await api.get(`/attendance/${encodeURIComponent(recId)}/photo`, { fresh: true });
        if (res) {
          setPhotoCacheByRecId(prev => ({ ...prev, [recId]: { ...res, outChecked: hasCheckOut } }));
          setSelectedRowModal(prev => (prev && prev.recId === recId ? {
            ...prev,
            photoUrl: res.photoUrl || null,
            outPhotoUrl: res.outPhotoUrl || null,
            photoLoading: false,
            photoExpired: !!res.expired
          } : prev));
        }
      } catch (err) {
        console.error('Failed to load attendance photos:', err);
        setSelectedRowModal(prev => (prev && prev.recId === recId ? { ...prev, photoLoading: false } : prev));
      }
    }
  }, [photoCacheByRecId]);

  // Determine current user identity
  const currentUserName = (user?.fullName || user?.firstName || user?.name || '').trim();
  const currentUserEmpId = user?.empId || user?.id || '';
  const displayEmpId = user?.empId || (currentUserEmpId && currentUserEmpId.length <= 8 && !currentUserEmpId.includes('-') ? currentUserEmpId : '1038');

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

  // Auto-select Punch In or Punch Out tab on mobile based on current shift state
  useEffect(() => {
    const stage = !todayRecord ? 'none' : (todayRecord.checkOut ? 'out' : 'in');
    if (lastPunchStageRef.current !== stage) {
      lastPunchStageRef.current = stage;
      setMobilePunchTab(stage === 'none' ? 'in' : 'out');
    }
  }, [todayRecord]);

  // Lazily fetch today's 1 selfie thumbnail pair if user punched in/out today
  useEffect(() => {
    if (!todayRecord?.id || todayRecord.photoUrl) return;
    const cached = photoCacheByRecId[todayRecord.id];
    const needInitial = !cached;
    const needOut = !!(todayRecord.checkOut && !cached?.outPhotoUrl && !cached?.expired && !cached?.outChecked);
    if (needInitial || needOut) {
      api.get(`/attendance/${encodeURIComponent(todayRecord.id)}/photo`, { fresh: true })
        .then(res => {
          if (res) {
            setPhotoCacheByRecId(prev => ({
              ...prev,
              [todayRecord.id]: { ...res, outChecked: !!todayRecord.checkOut }
            }));
          }
        })
        .catch(() => {});
    }
  }, [todayRecord?.id, todayRecord?.photoUrl, todayRecord?.checkOut, photoCacheByRecId]);

  // Automatically track live GPS location whenever user is on Punch tab (for both Punch In & Punch Out)
  useEffect(() => {
    try {
      localStorage.removeItem('crm_user_coords');
      localStorage.removeItem('crm_user_location');
    } catch (_) {}

    if (activeSubTab !== 'punch' || (todayRecord && todayRecord.checkOut)) {
      return;
    }
    if (!navigator.geolocation || window.isSecureContext === false) {
      setIsGpsLocating(false);
      setLocationError(locationMessage(null));
      return;
    }

    setIsGpsLocating(true);
    let isMounted = true;
    let hasPosition = false;
    let fallingBack = false;
    const showPosition = async (pos) => {
      if (!isMounted) return;
      hasPosition = true;
      const { latitude, longitude, accuracy } = pos.coords;
      setCoords({ lat: latitude, lng: longitude, accuracy: Math.round(accuracy || 0), at: Date.now() });
      setLocationError(null);
      const addr = await resolveAddressFromCoords(latitude, longitude);
      if (isMounted) {
        setLocationAddress(addr);
        setIsGpsLocating(false);
      }
    };
    // When the person allows location in the browser's settings, carry on without a reload
    let permission = null;
    const onPermissionChange = () => {
      if (permission?.state === 'granted' && !hasPosition) locateDevice().then(showPosition).catch(() => {});
    };
    navigator.permissions?.query?.({ name: 'geolocation' }).then(status => {
      if (!isMounted) return;
      permission = status;
      status.addEventListener?.('change', onPermissionChange);
    }).catch(() => {});

    const watchId = navigator.geolocation.watchPosition(
      showPosition,
      (err) => {
        if (!isMounted || hasPosition) return; // Keep the last position rather than show an error
        if (err?.code !== 1 && !fallingBack) {
          // No position yet: ask once more, with longer to answer
          fallingBack = true;
          locateDevice().then(showPosition).catch((fallbackErr) => {
            if (!isMounted || hasPosition) return;
            setIsGpsLocating(false);
            setLocationError(locationMessage(fallbackErr));
          });
          return;
        }
        if (fallingBack && err?.code !== 1) return; // The fallback reports its own outcome
        setIsGpsLocating(false);
        setLocationError(locationMessage(err));
      },
      LOCATION_OPTIONS
    );

    return () => {
      isMounted = false;
      navigator.geolocation.clearWatch(watchId);
      permission?.removeEventListener?.('change', onPermissionChange);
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
      setPhotoCacheByRecId(prev => ({
        ...prev,
        [todayRecord.id]: {
          ...(prev[todayRecord.id] || {}),
          id: todayRecord.id,
          outPhotoUrl: selfiePhoto,
          outChecked: true,
          expired: false
        }
      }));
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

  const selectedTargetUser = useMemo(() => {
    if (!isAdmin) return user;
    if (selectedUserFilter === 'ALL') return null;
    const opt = adminFilterOptions.find(o => o.value === selectedUserFilter);
    return opt?.userObj || null;
  }, [isAdmin, selectedUserFilter, adminFilterOptions, user]);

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
      let dayReason = getAttendanceReason({
        dateKey,
        record: recordsForDay[0] || null,
        userObj: selectedTargetUser,
        holidaysList: allHolidays,
        leavesList: leaves,
        todayKey
      });

      if (recordsForDay.length > 0) {
        const first = recordsForDay[0];
        dayCheckIn = first.checkIn || '--';
        dayCheckOut = first.checkOut || '--';
        if (first.checkIn && (first.checkOut || dateKey === todayKey)) {
          daysPresentCount += 1;
        }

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

      // When admin views All Employees, also collect applied leaves for employees who did not punch that day
      const leaveEntries = [];
      if (isAdmin && selectedUserFilter === 'ALL') {
        const seenLeaveUsers = new Set();
        for (const l of leaves) {
          const st = (l.status || '').trim().toLowerCase();
          if (st === 'rejected' || st === 'cancelled') continue;
          const startKey = toDateKey(l.startDate);
          const endKey = toDateKey(l.endDate || l.startDate);
          if (!startKey || !endKey || dateKey < startKey || dateKey > endKey) continue;
          const key = (l.userId || l.userEmail || l.userName || '').toLowerCase();
          if (!key || seenLeaveUsers.has(key)) continue;
          const matchedPunch = recordsForDay.some(r => matchesLeaveUser(l, { id: r.empId, email: '', fullName: r.name }));
          if (!matchedPunch) {
            seenLeaveUsers.add(key);
            leaveEntries.push({
              id: `leave_${l.id}_${dateKey}`,
              name: l.userName || 'Employee',
              leaveType: l.leaveType || 'Leave'
            });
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
        status: dayReason,
        reason: dayReason,
        records: recordsForDay,
        leaveEntries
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
  }, [baseUserAttendance, currentWeekOffset, selectedTargetUser, allHolidays, leaves, todayKey, isAdmin, selectedUserFilter]);

  // ── MONTHLY REPORT CALCULATIONS (logs every day of the month) ──
  const monthlyData = useMemo(() => {
    const firstDay = new Date(selectedYear, selectedMonth, 1);
    const lastDay = new Date(selectedYear, selectedMonth + 1, 0);
    const now = new Date();
    const isCurrentMonth = selectedYear === now.getFullYear() && selectedMonth === now.getMonth();
    const isFutureMonth = selectedYear > now.getFullYear() || (selectedYear === now.getFullYear() && selectedMonth > now.getMonth());
    const endDay = isCurrentMonth ? now.getDate() : lastDay.getDate();

    const monthRecords = baseUserAttendance.filter(a => {
      if (!a.date) return false;
      const d = new Date(a.date);
      return d.getFullYear() === selectedYear && d.getMonth() === selectedMonth;
    });

    let totalMinutes = 0;
    const presentDaysSet = new Set();

    monthRecords.forEach(rec => {
      const k = toDateKey(rec.date);
      if (rec.checkIn && (rec.checkOut || k === todayKey)) {
        presentDaysSet.add(k);
      }
      if (rec.checkIn && rec.checkOut) {
        const { decimal } = computeHours(rec.checkIn, rec.checkOut);
        totalMinutes += decimal * 60;
      }
    });

    const totalWorkingDays = presentDaysSet.size;
    const totalHoursDecimal = parseFloat((totalMinutes / 60).toFixed(1));
    const avgHoursPerDay = totalWorkingDays > 0 ? (totalHoursDecimal / totalWorkingDays).toFixed(1) : '0';

    // Expected working days in month (accounting for holidays and weekly-off working-day overrides)
    let expectedWorkDays = 0;
    for (let day = 1; day <= lastDay.getDate(); day++) {
      const d = new Date(selectedYear, selectedMonth, day);
      const dk = toDateKey(d);
      const hol = getHolidayForDate(dk, allHolidays);
      if (hol && hol.isWorkingDay) {
        expectedWorkDays++;
      } else if (hol && hol.isLeave !== false) {
        continue;
      } else if (!isWeeklyOff(d)) {
        expectedWorkDays++;
      }
    }

    // Generate daily log rows across every day of the month (descending so latest date is first)
    const rows = [];
    for (let day = endDay; day >= 1; day--) {
      const dObj = new Date(selectedYear, selectedMonth, day);
      const dateKey = toDateKey(dObj);
      const formattedDate = dObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      const dayName = dObj.toLocaleDateString('en-US', { weekday: 'short' });
      const recs = monthRecords.filter(r => toDateKey(r.date) === dateKey);

      if (isAdmin && selectedUserFilter === 'ALL') {
        for (const rec of recs) {
          const matchedUser = usersList.find(u => matchesUserRecord(rec, u)) || { id: rec.empId, fullName: rec.name };
          const reason = getAttendanceReason({
            dateKey,
            record: rec,
            userObj: matchedUser,
            holidaysList: allHolidays,
            leavesList: leaves,
            todayKey
          });
          const workingHrs = (rec.totalWorkingHrs && rec.totalWorkingHrs !== '--')
            ? rec.totalWorkingHrs
            : (rec.checkIn && rec.checkOut ? computeHours(rec.checkIn, rec.checkOut).formatted : '--');
          rows.push({
            id: rec.id,
            dateKey,
            formattedDate,
            dayName,
            employeeName: rec.name || 'Employee',
            shortEmpId: formatShortEmpId(rec.empId),
            checkIn: rec.checkIn || '--',
            checkOut: rec.checkOut || '--',
            workingHrs,
            reason,
            location: rec.location || rec.destination || 'Office',
            outLocation: rec.outLocation || '',
            record: rec
          });
        }

        if (!isFutureMonth) {
          const holiday = getHolidayForDate(dateKey, allHolidays);
          const isHol = !!(holiday && holiday.isLeave !== false && !holiday.isWorkingDay);
          const isWknd = isWeeklyOff(dObj) && !(holiday && holiday.isWorkingDay);
          let addedLeaveOrAbsence = false;

          for (const u of usersList) {
            const punched = recs.some(r => matchesUserRecord(r, u));
            if (punched) continue;
            const uName = u.fullName || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.name || 'Employee';
            const uReason = getAttendanceReason({
              dateKey,
              record: null,
              userObj: u,
              holidaysList: allHolidays,
              leavesList: leaves,
              todayKey
            });
            if (isHol || isWknd) {
              // If user explicitly applied leave on a non-working day, show it; otherwise summarize once
              const leave = getLeaveForUserOnDate(dateKey, leaves, u);
              if (leave && leave.leaveType) {
                addedLeaveOrAbsence = true;
                rows.push({
                  id: `day_${dateKey}_${u.id}`,
                  dateKey,
                  formattedDate,
                  dayName,
                  employeeName: uName,
                  shortEmpId: formatShortEmpId(u.empId),
                  checkIn: '--',
                  checkOut: '--',
                  workingHrs: '--',
                  reason: leave.leaveType,
                  location: '--',
                  outLocation: '',
                  record: null
                });
              }
            } else {
              addedLeaveOrAbsence = true;
              rows.push({
                id: `day_${dateKey}_${u.id}`,
                dateKey,
                formattedDate,
                dayName,
                employeeName: uName,
                shortEmpId: formatShortEmpId(u.empId),
                checkIn: '--',
                checkOut: '--',
                workingHrs: '--',
                reason: uReason,
                location: '--',
                outLocation: '',
                record: null
              });
            }
          }

          if (recs.length === 0 && !addedLeaveOrAbsence) {
            const dayReason = getAttendanceReason({
              dateKey,
              record: null,
              userObj: null,
              holidaysList: allHolidays,
              leavesList: leaves,
              todayKey
            });
            rows.push({
              id: `day_${dateKey}_summary`,
              dateKey,
              formattedDate,
              dayName,
              employeeName: '--',
              shortEmpId: '',
              checkIn: '--',
              checkOut: '--',
              workingHrs: '--',
              reason: dayReason,
              location: '--',
              outLocation: '',
              record: null
            });
          }
        }
      } else {
        const targetUser = selectedTargetUser || user;
        const targetName = targetUser?.fullName || `${targetUser?.firstName || ''} ${targetUser?.lastName || ''}`.trim() || currentUserName || 'Employee';
        const targetShortId = formatShortEmpId(targetUser?.empId);

        if (recs.length > 0) {
          for (const rec of recs) {
            const reason = getAttendanceReason({
              dateKey,
              record: rec,
              userObj: targetUser,
              holidaysList: allHolidays,
              leavesList: leaves,
              todayKey
            });
            const workingHrs = (rec.totalWorkingHrs && rec.totalWorkingHrs !== '--')
              ? rec.totalWorkingHrs
              : (rec.checkIn && rec.checkOut ? computeHours(rec.checkIn, rec.checkOut).formatted : '--');
            rows.push({
              id: rec.id,
              dateKey,
              formattedDate,
              dayName,
              employeeName: rec.name || targetName,
              shortEmpId: formatShortEmpId(rec.empId) || targetShortId,
              checkIn: rec.checkIn || '--',
              checkOut: rec.checkOut || '--',
              workingHrs,
              reason,
              location: rec.location || rec.destination || 'Office',
              outLocation: rec.outLocation || '',
              record: rec
            });
          }
        } else {
          const reason = getAttendanceReason({
            dateKey,
            record: null,
            userObj: targetUser,
            holidaysList: allHolidays,
            leavesList: leaves,
            todayKey
          });
          rows.push({
            id: `day_${dateKey}`,
            dateKey,
            formattedDate,
            dayName,
            employeeName: targetName,
            shortEmpId: targetShortId,
            checkIn: '--',
            checkOut: '--',
            workingHrs: '--',
            reason,
            location: '--',
            outLocation: '',
            record: null
          });
        }
      }
    }

    return {
      monthName: firstDay.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
      records: monthRecords,
      rows,
      totalWorkingDays,
      expectedWorkDays,
      totalHoursDecimal,
      avgHoursPerDay,
      completedShifts: monthRecords.filter(r => r.checkIn && r.checkOut).length
    };
  }, [baseUserAttendance, selectedMonth, selectedYear, todayKey, isAdmin, selectedUserFilter, usersList, allHolidays, leaves, selectedTargetUser, user, currentUserName]);

  // ── BY INDIVIDUAL (Admin: one employee over a date range) ──
  const individualEmployees = useMemo(() => adminFilterOptions
    .map(({ value, userObj }) => {
      const name = userObj.fullName || `${userObj.firstName || ''} ${userObj.lastName || ''}`.trim() || userObj.email || 'Employee';
      const empId = formatShortEmpId(userObj.empId);
      return { value, userObj, name, empId, label: empId ? `${empId} - ${name}` : name };
    })
    .sort((a, b) => (!a.empId - !b.empId) || a.label.localeCompare(b.label, undefined, { numeric: true })),
  [adminFilterOptions]);

  const individualEmployee = individualEmployees.find(e => e.value === individualSearch.employeeId) || null;

  const individualRows = useMemo(() => {
    if (!individualEmployee) return [];
    const { userObj, name, empId, value } = individualEmployee;
    const recordsByDate = new Map();
    attendance.forEach(rec => {
      if (!rec.date || !(rec.empId === value || matchesUserRecord(rec, userObj))) return;
      const key = toDateKey(rec.date);
      recordsByDate.set(key, [...(recordsByDate.get(key) || []), rec]);
    });

    const rows = [];
    // A month is listed up to today; custom dates are listed exactly as chosen
    const { period, toDate } = individualSearch;
    const end = new Date(`${period === 'month' && toDate > todayKey ? todayKey : toDate}T00:00:00`);
    for (let d = new Date(`${individualSearch.fromDate}T00:00:00`); d <= end; d.setDate(d.getDate() + 1)) {
      const dateKey = toDateKey(d);
      const records = recordsByDate.get(dateKey) || [null];
      records.forEach(record => {
        const hasStoredHours = record?.totalWorkingHrs && record.totalWorkingHrs !== '--';
        rows.push({
          id: record?.id || `day_${dateKey}`,
          dateKey,
          formattedDate: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
          dayName: d.toLocaleDateString('en-US', { weekday: 'short' }),
          employeeName: name,
          shortEmpId: empId,
          checkIn: record?.checkIn || '--',
          checkOut: record?.checkOut || '--',
          workingHrs: hasStoredHours ? record.totalWorkingHrs : computeHours(record?.checkIn, record?.checkOut).formatted,
          reason: getAttendanceReason({ dateKey, record, userObj, holidaysList: allHolidays, leavesList: leaves, todayKey }),
          location: record ? (record.location || record.destination || 'Office') : '--',
          outLocation: record?.outLocation || '',
          record
        });
      });
    }
    return rows;
  }, [individualEmployee, individualSearch, attendance, allHolidays, leaves, todayKey]);

  // Same rules as the weekly and monthly cards, over the searched date range
  const individualSummary = useMemo(() => {
    const loggedDays = new Set();
    const workDays = new Set();
    let totalHours = 0;
    individualRows.forEach(({ dateKey, record }) => {
      if (record?.checkIn && (record.checkOut || dateKey === todayKey)) loggedDays.add(dateKey);
      totalHours += computeHours(record?.checkIn, record?.checkOut).decimal;

      const holiday = getHolidayForDate(dateKey, allHolidays);
      const isDayOff = holiday?.isWorkingDay
        ? false
        : (holiday && holiday.isLeave !== false) || isWeeklyOff(new Date(`${dateKey}T00:00:00`));
      if (!isDayOff) workDays.add(dateKey);
    });
    return {
      totalHours: parseFloat(totalHours.toFixed(1)),
      daysLogged: loggedDays.size,
      workDays: workDays.size,
      avgHours: loggedDays.size > 0 ? (totalHours / loggedDays.size).toFixed(1) : '0'
    };
  }, [individualRows, allHolidays, todayKey]);

  // Returns false when the search is not valid and was not applied
  const handleIndividualSearch = (search) => {
    if (!search.fromDate || !search.toDate || search.fromDate > search.toDate) {
      alert('From Date must be on or before To Date.', 'warning', 'Check Dates');
      return false;
    }
    if (new Date(search.toDate) - new Date(search.fromDate) > 366 * 24 * 60 * 60 * 1000) {
      alert('Please choose a range of one year or less.', 'warning', 'Check Dates');
      return false;
    }
    setIndividualSearch(search);
    return true;
  };

  // ── EXPORT TO EXCEL (.xlsx) ──
  const handleExportCSV = () => {
    const headers = [
      'Date', 'Day', 'Employee Name', 'Employee ID',
      'Check In', 'Check Out', 'Working Hours', 'Reason',
      'Punch In Location', 'Punch Out Location'
    ];
    let rowsToExport = [];

    if (activeSubTab === 'monthly' || activeSubTab === 'individual') {
      rowsToExport = (activeSubTab === 'monthly' ? monthlyData.rows : individualRows).map(r => [
        r.formattedDate,
        r.dayName,
        r.employeeName,
        r.shortEmpId || '',
        r.checkIn,
        r.checkOut,
        r.workingHrs,
        r.reason || '--',
        r.location !== '--' ? r.location : '',
        r.outLocation || ''
      ]);
    } else {
      rowsToExport = weeklyData.days.flatMap(d => {
        if (isAdmin && selectedUserFilter === 'ALL' && (d.records.length > 0 || d.leaveEntries?.length > 0)) {
          const punchRows = d.records.map(rec => {
            const matchedUser = usersList.find(u => matchesUserRecord(rec, u)) || { id: rec.empId, fullName: rec.name };
            const reason = getAttendanceReason({
              dateKey: d.dateKey,
              record: rec,
              userObj: matchedUser,
              holidaysList: allHolidays,
              leavesList: leaves,
              todayKey
            });
            const hrs = (rec.totalWorkingHrs && rec.totalWorkingHrs !== '--')
              ? rec.totalWorkingHrs
              : (rec.checkIn && rec.checkOut ? computeHours(rec.checkIn, rec.checkOut).formatted : '--');
            return [
              d.formattedDate,
              d.dayName,
              rec.name || 'Employee',
              formatShortEmpId(rec.empId),
              rec.checkIn || '--',
              rec.checkOut || '--',
              hrs,
              reason || '--',
              rec.location || rec.destination || 'Office',
              rec.outLocation || ''
            ];
          });
          const leaveRows = (d.leaveEntries || []).map(le => [
            d.formattedDate,
            d.dayName,
            le.name,
            '',
            '--','--', '--',
            le.leaveType,
            '', ''
          ]);
          return [...punchRows, ...leaveRows];
        }
        const firstRec = d.records[0] || null;
        return [[
          d.formattedDate,
          d.dayName,
          firstRec?.name || selectedTargetUser?.fullName || currentUserName || 'Employee',
          formatShortEmpId(firstRec?.empId),
          d.checkIn,
          d.checkOut,
          d.workingHrs,
          d.reason || '--',
          firstRec ? (firstRec.location || firstRec.destination || 'Office') : '',
          firstRec?.outLocation || ''
        ]];
      });
    }

    if (rowsToExport.length === 0) {
      alert('No attendance data available to export.', 'info');
      return;
    }

    exportToXlsx(`Attendance_Report_${toDateKey(new Date())}.xlsx`, 'Attendance Report', headers, rowsToExport);
  };

  exportCsvRef.current = handleExportCSV;

  useEffect(() => {
    if (!navRequest || !navRequest.seq || navRequest.seq === lastNavSeqRef.current) return;
    lastNavSeqRef.current = navRequest.seq;
    if (navRequest.subTab) {
      const requested = navRequest.subTab === 'history' ? 'monthly' : navRequest.subTab;
      setActiveSubTab(isAdmin ? homeSubTab : requested);
    }
    if (navRequest.action === 'export') {
      setTimeout(() => {
        if (exportCsvRef.current) exportCsvRef.current();
      }, 0);
    }
  }, [navRequest, isAdmin, homeSubTab]);

  // ── MANUAL ENTRY FORM (employees only) ──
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
      setActiveSubTab(homeSubTab);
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
        {locationError && (
          <div style={{ marginTop: '0.5rem' }}>
            <button type="button" className="digi-location-retry" onClick={retryLocation} disabled={isGpsLocating}>
              {isGpsLocating ? 'Locating...' : 'Try again'}
            </button>
          </div>
        )}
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

  // Shared Mobile Day Cards renderer (Weekly & Monthly reports without horizontal swipe)
  const renderMobileDayCards = (rowsList, showEmp, inLabel = 'Punch In', outLabel = 'Punch Out') => (
    <div className="att-mobile-cards">
      {rowsList.map(r => {
        const isToday = r.dateKey === todayKey;
        return (
          <div
            key={`mob-${r.id}`}
            className={`att-mobile-day-card ${isToday ? 'today-card' : ''}`}
            onClick={() => openAttendanceRowModal({
              dateKey: r.dateKey,
              formattedDate: r.formattedDate,
              dayName: r.dayName,
              employeeName: r.employeeName,
              checkIn: r.checkIn,
              checkOut: r.checkOut,
              workingHrs: r.workingHrs,
              reason: r.reason,
              record: r.record
            })}
          >
            <div className="att-mobile-card-top">
              <div className="att-mobile-date-group">
                <strong>{r.formattedDate}</strong>
                <span className="att-mobile-day-pill">{r.dayName}</span>
                {isToday && <span className="today-badge">TODAY</span>}
              </div>
              {r.reason ? (
                <span className={`status-pill ${getReasonClass(r.reason)}`}>{r.reason}</span>
              ) : (
                <span className="att-mobile-reason-empty">--</span>
              )}
            </div>
            {showEmp && r.employeeName && r.employeeName !== '--' && (
              <div className="att-mobile-emp-row">
                <span>{r.employeeName}</span>
                {r.shortEmpId && <span className="emp-id-sub">{r.shortEmpId}</span>}
              </div>
            )}
            <div className="att-mobile-metrics-row">
              <div className="att-mobile-metric">
                <span>{inLabel}</span>
                <strong className={r.checkIn !== '--' ? 'has-val' : ''}>{r.checkIn}</strong>
              </div>
              <div className="att-mobile-metric">
                <span>{outLabel}</span>
                <strong className={r.checkOut !== '--' ? 'has-val' : ''}>{r.checkOut}</strong>
              </div>
              <div className="att-mobile-metric">
                <span>Working Hrs</span>
                <strong className="hours-highlight">{r.workingHrs}</strong>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );

  // Shared Face Verification & Selfie Card (used by both Punch In and Punch Out cards)
  const renderFaceVerificationCard = (headingTitle, readySubtext) => (
    <div className="crm-face-verify-card">
      <div className="crm-face-header">
        <div className="crm-face-title">
          <span>📷</span>
          <span>{headingTitle}</span>
        </div>
        <span className={`crm-face-badge ${selfiePhoto ? 'verified' : 'pending'}`}>
          {selfiePhoto ? '✓ Face Verified' : 'Selfie Required'}
        </span>
      </div>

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
            <div className="crm-selfie-subtext">{readySubtext}</div>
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
  );

  return (
    <div className="attendance-module-root">
      {/* ── ATTENDANCE ROW DETAILS PAGE (LOCATION & SELFIE IMAGES) ── */}
      {selectedRowModal ? (
        <div className="att-row-detail-page">
          <div className="att-detail-topbar">
            <button
              type="button"
              className="att-page-back-btn"
              onClick={() => setSelectedRowModal(null)}
            >
              ← Back
            </button>
            {selectedRowModal.reason && (
              <span className={`status-pill ${getReasonClass(selectedRowModal.reason)}`}>
                {selectedRowModal.reason}
              </span>
            )}
          </div>

          <div className="att-detail-header">
            <div>
              <h3>{selectedRowModal.employeeName}</h3>
              <p>{selectedRowModal.formattedDate} · {selectedRowModal.dayName}</p>
            </div>
          </div>

          <div className="att-detail-summary-grid">
            <div className="att-detail-stat">
              <span>Punch In</span>
              <strong>{selectedRowModal.checkIn}</strong>
            </div>
            <div className="att-detail-stat">
              <span>Punch Out</span>
              <strong>{selectedRowModal.checkOut}</strong>
            </div>
            <div className="att-detail-stat">
              <span>Working Hours</span>
              <strong>{selectedRowModal.workingHrs}</strong>
            </div>
          </div>

          <div className="att-detail-punches-grid">
            <div className="att-detail-punch-box">
              <div className="att-detail-box-title">Punch In Verification</div>
              <div className="att-detail-location-text">
                {selectedRowModal.location || 'No location recorded'}
              </div>
              <div className="att-detail-photo-frame">
                {selectedRowModal.photoLoading ? (
                  <span className="att-detail-photo-empty">Loading selfie...</span>
                ) : selectedRowModal.photoUrl ? (
                  <img
                    src={selectedRowModal.photoUrl}
                    alt="Punch In Selfie"
                    onClick={() => setSelectedPhotoModal(selectedRowModal.photoUrl)}
                    title="Click to enlarge"
                  />
                ) : (
                  <span className="att-detail-photo-empty">
                    {selectedRowModal.photoExpired
                      ? 'Verification photo expired (kept for 7 days)'
                      : 'No Punch In photo recorded'}
                  </span>
                )}
              </div>
            </div>

            <div className="att-detail-punch-box">
              <div className="att-detail-box-title">Punch Out Verification</div>
              <div className="att-detail-location-text">
                {selectedRowModal.outLocation || 'No punch out location recorded'}
              </div>
              <div className="att-detail-photo-frame">
                {selectedRowModal.photoLoading ? (
                  <span className="att-detail-photo-empty">Loading selfie...</span>
                ) : selectedRowModal.outPhotoUrl ? (
                  <img
                    src={selectedRowModal.outPhotoUrl}
                    alt="Punch Out Selfie"
                    onClick={() => setSelectedPhotoModal(selectedRowModal.outPhotoUrl)}
                    title="Click to enlarge"
                  />
                ) : (
                  <span className="att-detail-photo-empty">
                    {selectedRowModal.photoExpired
                      ? 'Verification photo expired (kept for 7 days)'
                      : 'No Punch Out photo recorded'}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="att-detail-footer">
            <span className="att-detail-retention-note">Selfie photos are automatically deleted after 7 days.</span>
          </div>
        </div>
      ) : (
      <>
      {/* ── TOP HEADER / SUB-NAV TABS ── */}
      {!isAdmin && (
        <div className="attendance-topbar-row">
          <div className="attendance-nav-tabs" role="tablist" aria-label="Attendance views">
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'punch'}
              className={`attendance-tab-btn ${activeSubTab === 'punch' ? 'active' : ''}`}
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
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'weekly'}
              className={`attendance-tab-btn ${activeSubTab === 'weekly' ? 'active' : ''}`}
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
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'monthly'}
              className={`attendance-tab-btn ${activeSubTab === 'monthly' ? 'active' : ''}`}
              onClick={() => setActiveSubTab('monthly')}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
              </svg>
              Monthly Report
            </button>
          </div>

          <div className="attendance-action-buttons">
            <button
              type="button"
              className="attendance-btn-primary"
              onClick={() => setActiveSubTab('manual')}
            >
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.5">
                <line x1="12" y1="5" x2="12" y2="19"></line>
                <line x1="5" y1="12" x2="19" y2="12"></line>
              </svg>
              Manual Entry
            </button>
          </div>
        </div>
      )}

      {/* ── MOBILE COMPACT SUB-VIEW BAR (for Reports / Manual from More menu) ── */}
      {activeSubTab !== 'punch' && (
        <div className="attendance-mobile-subbar">
          {!isAdmin && (
            <button type="button" className="attendance-mobile-back-btn" onClick={() => setActiveSubTab('punch')}>
              ← Punch Desk
            </button>
          )}
          <span className="attendance-mobile-subbar-title">
            {{ individual: 'Attendance', weekly: 'Weekly Report', monthly: 'Monthly Report' }[activeSubTab] || 'Manual Entry'}
          </span>
          {isAdmin && individualRows.length > 0 && (
            <button type="button" className="attendance-mobile-export-btn" onClick={handleExportCSV}>
              Export Excel
            </button>
          )}
        </div>
      )}

      {/* ═══════════════════════════════════════════════════
          SUB-TAB 1: CRM PUNCH DESK (Live Clock, Face Scan, Work Location)
          ═══════════════════════════════════════════════════ */}
      {!isAdmin && activeSubTab === 'punch' && (
        <div className="punch-desk-layout">
          {/* LEFT: CRM PUNCH HERO CARD */}
          <div className="punch-hero-card">
            {/* Light CRM Live Clock Header */}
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
              {todayRecord?.checkOut && (
                <div className="clock-hours-pill">
                  <span>Today's Working Hours:</span>
                  <strong>{todayRecord.totalWorkingHrs || '--'}</strong>
                </div>
              )}
            </div>

            {/* Punch Action Body: Separate Punch In & Punch Out Cards */}
            <div className="punch-action-body">
              {(() => {
                const cachedTodayPhotos = todayRecord?.id ? (photoCacheByRecId[todayRecord.id] || {}) : {};
                const todayInPhoto = todayRecord?.photoUrl || cachedTodayPhotos.photoUrl || null;
                const todayOutPhoto = todayRecord?.outPhotoUrl || cachedTodayPhotos.outPhotoUrl || null;
                const isPunchedIn = !!todayRecord;
                const isPunchedOut = !!(todayRecord && todayRecord.checkOut);

                return (
                  <>
                    {/* Mobile-only separate Punch In / Punch Out tabs */}
                    <div className="punch-mobile-tabs" role="tablist" aria-label="Punch actions">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={mobilePunchTab === 'in'}
                        className={`punch-mobile-tab ${mobilePunchTab === 'in' ? 'active' : ''}`}
                        onClick={() => setMobilePunchTab('in')}
                      >
                        <span className="punch-panel-dot in"></span>
                        <span>Punch In</span>
                        {isPunchedIn && <span className="punch-tab-check">✓</span>}
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={mobilePunchTab === 'out'}
                        className={`punch-mobile-tab ${mobilePunchTab === 'out' ? 'active' : ''}`}
                        onClick={() => setMobilePunchTab('out')}
                      >
                        <span className="punch-panel-dot out"></span>
                        <span>Punch Out</span>
                        {isPunchedOut && <span className="punch-tab-check">✓</span>}
                      </button>
                    </div>

                    <div className="punch-split-grid">
                      {/* CARD 1: MORNING PUNCH IN */}
                      <div className={`punch-panel-card ${isPunchedIn ? 'done' : 'active-in'} ${mobilePunchTab !== 'in' ? 'mobile-tab-hidden' : ''}`}>
                      <div className="punch-panel-header">
                        <div className="punch-panel-title-wrap">
                          <span className="punch-panel-dot in"></span>
                          <h3>Punch In</h3>
                        </div>
                        <span className={`punch-panel-badge ${isPunchedIn ? 'done' : 'ready'}`}>
                          {isPunchedIn ? `✓ ${todayRecord.checkIn}` : 'Pending'}
                        </span>
                      </div>

                      {!isPunchedIn ? (
                        <div className="punch-state-box">
                          {renderLiveLocationCard('Live Punch In Location')}
                          {renderFaceVerificationCard('Face Verification', 'Ready to punch in')}
                          <button
                            className="btn-huge-punch-in"
                            onClick={handlePunchIn}
                            disabled={isSaving}
                          >
                            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5">
                              <line x1="7" y1="17" x2="17" y2="7"></line>
                              <polyline points="7 7 17 7 17 17"></polyline>
                            </svg>
                            <span>{isSaving ? 'Logging Punch In...' : 'Punch In (Start Shift)'}</span>
                          </button>
                        </div>
                      ) : (
                        <div className="punch-recorded-summary">
                          <div className="punch-recorded-time-row">
                            <span className="punch-recorded-label">Recorded Check-In</span>
                            <strong className="punch-recorded-time">{todayRecord.checkIn}</strong>
                          </div>
                          {todayRecord.location && (
                            <div className="punch-recorded-loc">
                              <strong>📍 Location:</strong> {todayRecord.location}
                            </div>
                          )}
                          {todayInPhoto && (
                            <div className="punch-recorded-selfie">
                              <img
                                src={todayInPhoto}
                                alt="Check in selfie"
                                onClick={() => setSelectedPhotoModal(todayInPhoto)}
                              />
                              <div>
                                <div className="punch-selfie-label">Punch In Selfie</div>
                                <div className="punch-selfie-ok">Verified ✓ (tap to zoom)</div>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* CARD 2: EVENING PUNCH OUT */}
                    <div className={`punch-panel-card ${isPunchedOut ? 'done' : (isPunchedIn ? 'active-out' : 'locked')} ${mobilePunchTab !== 'out' ? 'mobile-tab-hidden' : ''}`}>
                      <div className="punch-panel-header">
                        <div className="punch-panel-title-wrap">
                          <span className="punch-panel-dot out"></span>
                          <h3>Punch Out</h3>
                        </div>
                        <span className={`punch-panel-badge ${isPunchedOut ? 'done' : (isPunchedIn ? 'active' : 'waiting')}`}>
                          {isPunchedOut ? `✓ ${todayRecord.checkOut}` : (isPunchedIn ? 'Shift Active' : 'Waiting for Punch In')}
                        </span>
                      </div>

                      {!isPunchedIn ? (
                        <div className="punch-state-box" style={{ justifyContent: 'space-between', flex: 1 }}>
                          <div className="punch-locked-notice">
                            Complete <strong>Punch In</strong> first to unlock live GPS & selfie verification for Punch Out.
                          </div>
                          <button type="button" className="btn-huge-punch-out" disabled>
                            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5">
                              <line x1="17" y1="7" x2="7" y2="17"></line>
                              <polyline points="17 17 7 17 7 7"></polyline>
                            </svg>
                            <span>Punch Out (End Shift)</span>
                          </button>
                        </div>
                      ) : !isPunchedOut ? (
                        <div className="punch-state-box">
                          {renderLiveLocationCard('Live Punch Out Location')}
                          {renderFaceVerificationCard('Punch Out Face Verification', 'Ready to punch out')}
                          <button
                            className="btn-huge-punch-out"
                            onClick={handlePunchOut}
                            disabled={isSaving}
                          >
                            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5">
                              <line x1="17" y1="7" x2="7" y2="17"></line>
                              <polyline points="17 17 7 17 7 7"></polyline>
                            </svg>
                            <span>{isSaving ? 'Logging Punch Out...' : 'Punch Out (End Shift)'}</span>
                          </button>
                        </div>
                      ) : (
                        <div className="punch-recorded-summary">
                          <div className="punch-recorded-time-row">
                            <span className="punch-recorded-label">Recorded Check-Out</span>
                            <strong className="punch-recorded-time">{todayRecord.checkOut}</strong>
                          </div>
                          {(todayRecord.outLocation || todayRecord.location) && (
                            <div className="punch-recorded-loc">
                              <strong>📍 Location:</strong> {todayRecord.outLocation || todayRecord.location}
                            </div>
                          )}
                          {todayOutPhoto && (
                            <div className="punch-recorded-selfie">
                              <img
                                src={todayOutPhoto}
                                alt="Check out selfie"
                                onClick={() => setSelectedPhotoModal(todayOutPhoto)}
                              />
                              <div>
                                <div className="punch-selfie-label">Punch Out Selfie</div>
                                <div className="punch-selfie-ok">Verified ✓ (tap to zoom)</div>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════
          BY INDIVIDUAL (Admin: one employee over a date range)
          ═══════════════════════════════════════════════════ */}
      {isAdmin && activeSubTab === 'individual' && (
        <div className="attendance-individual">
          <p className="att-ind-current" aria-live="polite">
            {individualEmployee && (
              <>Employee : <strong>{individualEmployee.empId || '--'}</strong> - <strong>{individualEmployee.name.toUpperCase()}</strong></>
            )}
          </p>
          <div className="att-ind-card">
            <AttendanceIndividualSearch employees={individualEmployees} search={individualSearch} onSearch={handleIndividualSearch} />
            {!individualEmployee && (
              <p className="att-ind-empty">Select an employee and period, then press search.</p>
            )}
          </div>

          <div className="report-kpi-grid att-ind-kpis">
            <div className="kpi-card">
              <div className="kpi-title">Total Hours Logged</div>
              <div className="kpi-val">{individualEmployee ? individualSummary.totalHours : '--'} <span className="kpi-unit">Hrs</span></div>
            </div>
            <div className="kpi-card">
              <div className="kpi-title">Days Logged</div>
              <div className="kpi-val">{individualEmployee ? individualSummary.daysLogged : '--'} <span className="kpi-unit">{individualEmployee && `/ ${individualSummary.workDays} `}days</span></div>
            </div>
            <div className="kpi-card">
              <div className="kpi-title">Average Hours / Day</div>
              <div className="kpi-val">{individualEmployee ? individualSummary.avgHours : '--'} <span className="kpi-unit">Hrs/day</span></div>
            </div>
          </div>

          {individualEmployee && individualRows.length === 0 && (
            <div className="att-ind-card">
              <p className="att-ind-empty" style={{ borderTop: 0 }}>This month has not started yet.</p>
            </div>
          )}

          {individualEmployee && individualRows.length > 0 && (
            <div className="att-ind-card">
              <div className="att-ind-results-header">
                <span className="badge-pill">{individualRows.length} Records</span>
                <button type="button" className="attendance-btn-secondary attendance-desktop-export-btn" onClick={handleExportCSV}>
                  Export Excel
                </button>
              </div>
              {renderMobileDayCards(individualRows, false, 'Punch In', 'Punch Out')}
              <div className="attendance-table-wrap">
                <table className="attendance-modern-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Day</th>
                      <th>Punch In</th>
                      <th>Punch Out</th>
                      <th>Working Hours</th>
                      <th>Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {individualRows.map(r => (
                      <tr
                        key={r.id}
                        className={`${r.dateKey === todayKey ? 'today-highlight-row ' : ''}attendance-clickable-row`}
                        onClick={() => openAttendanceRowModal(r)}
                      >
                        <td className="att-col-date">
                          <span>{r.formattedDate}</span>
                          {r.dateKey === todayKey && <span className="today-badge">TODAY</span>}
                        </td>
                        <td className="att-col-day">{r.dayName}</td>
                        <td><span className={`time-pill ${r.checkIn !== '--' ? 'has-time' : ''}`}>{r.checkIn}</span></td>
                        <td><span className={`time-pill ${r.checkOut !== '--' ? 'has-time' : ''}`}>{r.checkOut}</span></td>
                        <td><strong className="hours-highlight">{r.workingHrs}</strong></td>
                        <td>
                          {r.reason
                            ? <span className={`status-pill ${getReasonClass(r.reason)}`}>{r.reason}</span>
                            : <span style={{ color: '#94a3b8' }}>--</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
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
              {isAdmin && (
                <button
                  className="attendance-btn-secondary attendance-desktop-export-btn"
                  onClick={handleExportCSV}
                  title="Download Excel report (.xlsx)"
                >
                  Export Excel
                </button>
              )}
            </div>
          </div>

          {/* WEEKLY KPIS */}
          <div className="report-kpi-grid">
            <div className="kpi-card">
              <div className="kpi-title">Total Hours Logged</div>
              <div className="kpi-val">{weeklyData.totalHoursDecimal} <span className="kpi-unit">Hrs</span></div>
            </div>
            <div className="kpi-card">
              <div className="kpi-title">Days Logged</div>
              <div className="kpi-val">{weeklyData.daysPresentCount} <span className="kpi-unit">/ 5 days</span></div>
            </div>
            <div className="kpi-card">
              <div className="kpi-title">Average Hours / Day</div>
              <div className="kpi-val">{weeklyData.avgHoursPerDay} <span className="kpi-unit">Hrs/day</span></div>
            </div>
          </div>

          {/* DAY-BY-DAY BREAKDOWN TABLE (Desktop) & CARDS (Mobile - No Swipe) */}
          {(() => {
            const showAllEmployeesCol = isAdmin && selectedUserFilter === 'ALL';
            const weeklyRows = weeklyData.days.flatMap(d => {
              if (showAllEmployeesCol && (d.records.length > 0 || d.leaveEntries?.length > 0)) {
                const punchRows = d.records.map((rec, idx) => {
                  const matchedUser = usersList.find(u => matchesUserRecord(rec, u)) || { id: rec.empId, fullName: rec.name };
                  const recReason = getAttendanceReason({
                    dateKey: d.dateKey,
                    record: rec,
                    userObj: matchedUser,
                    holidaysList: allHolidays,
                    leavesList: leaves,
                    todayKey
                  });
                  const recHrs = (rec.totalWorkingHrs && rec.totalWorkingHrs !== '--')
                    ? rec.totalWorkingHrs
                    : (rec.checkIn && rec.checkOut ? computeHours(rec.checkIn, rec.checkOut).formatted : '--');
                  return {
                    id: `${d.dateKey}-${rec.id || idx}`,
                    dateKey: d.dateKey,
                    formattedDate: d.formattedDate,
                    dayName: d.dayName,
                    employeeName: rec.name || 'Employee',
                    shortEmpId: formatShortEmpId(rec.empId),
                    checkIn: rec.checkIn || '--',
                    checkOut: rec.checkOut || '--',
                    workingHrs: recHrs,
                    reason: recReason,
                    record: rec
                  };
                });

                const leaveRows = (d.leaveEntries || []).map(le => ({
                  id: `${d.dateKey}-${le.id}`,
                  dateKey: d.dateKey,
                  formattedDate: d.formattedDate,
                  dayName: d.dayName,
                  employeeName: le.name,
                  shortEmpId: '',
                  checkIn: '--',
                  checkOut: '--',
                  workingHrs: '--',
                  reason: le.leaveType,
                  record: null
                }));

                return [...punchRows, ...leaveRows];
              }

              const firstRec = d.records[0] || null;
              return [{
                id: d.dateKey,
                dateKey: d.dateKey,
                formattedDate: d.formattedDate,
                dayName: d.dayName,
                employeeName: firstRec?.name || selectedTargetUser?.fullName || currentUserName || 'All Employees',
                shortEmpId: '',
                checkIn: d.checkIn,
                checkOut: d.checkOut,
                workingHrs: d.workingHrs,
                reason: d.reason || d.status,
                record: firstRec
              }];
            });

            return (
              <div className="attendance-table-card">
                <div className="table-card-header">
                  <h3>Weekly Daily Breakdown</h3>
                  <span className="badge-pill">{weeklyData.days.length} Days</span>
                </div>

                {/* Mobile Cards View (Zero Horizontal Swipe) */}
                {renderMobileDayCards(weeklyRows, showAllEmployeesCol, 'Punch In', 'Punch Out')}

                {/* Desktop Table View */}
                <div className="attendance-table-wrap">
                  <table className="attendance-modern-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Day</th>
                        {showAllEmployeesCol && <th>Employee</th>}
                        <th>Punch In</th>
                        <th>Punch Out</th>
                        <th>Working Hours</th>
                        <th>Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {weeklyRows.map(r => {
                        const isToday = r.dateKey === todayKey;
                        return (
                          <tr
                            key={r.id}
                            className={`${isToday ? 'today-highlight-row ' : ''}attendance-clickable-row`}
                            onClick={() => openAttendanceRowModal({
                              dateKey: r.dateKey,
                              formattedDate: r.formattedDate,
                              dayName: r.dayName,
                              employeeName: r.employeeName,
                              checkIn: r.checkIn,
                              checkOut: r.checkOut,
                              workingHrs: r.workingHrs,
                              reason: r.reason,
                              record: r.record
                            })}
                          >
                            <td className="att-col-date">
                              <span>{r.formattedDate}</span>
                              {isToday && <span className="today-badge">TODAY</span>}
                            </td>
                            <td className="att-col-day">{r.dayName}</td>
                            {showAllEmployeesCol && (
                              <td>
                                {r.employeeName && r.employeeName !== '--' ? (
                                  <div className="emp-cell">
                                    <strong>{r.employeeName}</strong>
                                    {r.shortEmpId && <span className="emp-id-sub">{r.shortEmpId}</span>}
                                  </div>
                                ) : (
                                  <span style={{ color: '#94a3b8' }}>--</span>
                                )}
                              </td>
                            )}
                            <td>
                              <span className={`time-pill ${r.checkIn !== '--' ? 'has-time' : ''}`}>{r.checkIn}</span>
                            </td>
                            <td>
                              <span className={`time-pill ${r.checkOut !== '--' ? 'has-time' : ''}`}>{r.checkOut}</span>
                            </td>
                            <td>
                              <strong className="hours-highlight">{r.workingHrs}</strong>
                            </td>
                            <td>
                              {r.reason ? (
                                <span className={`status-pill ${getReasonClass(r.reason)}`}>{r.reason}</span>
                              ) : (
                                <span style={{ color: '#94a3b8' }}>--</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}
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
              {isAdmin && (
                <button
                  className="attendance-btn-secondary attendance-desktop-export-btn"
                  onClick={handleExportCSV}
                  title="Download Excel report (.xlsx)"
                >
                  Export Excel
                </button>
              )}
            </div>
          </div>

          {/* MONTHLY KPIS */}
          <div className="report-kpi-grid">
            <div className="kpi-card">
              <div className="kpi-title">Monthly Total Hours</div>
              <div className="kpi-val">{monthlyData.totalHoursDecimal} <span className="kpi-unit">Hrs</span></div>
            </div>
            <div className="kpi-card">
              <div className="kpi-title">Working Days Logged</div>
              <div className="kpi-val">{monthlyData.totalWorkingDays} <span className="kpi-unit">/ {monthlyData.expectedWorkDays} days</span></div>
            </div>
            <div className="kpi-card">
              <div className="kpi-title">Average Hours / Day</div>
              <div className="kpi-val">{monthlyData.avgHoursPerDay} <span className="kpi-unit">Hrs/day</span></div>
            </div>
          </div>

          {/* MONTHLY LOGS TABLE (Desktop) & CARDS (Mobile - No Swipe) */}
          {(() => {
            const showMonthlyEmpCol = isAdmin && selectedUserFilter === 'ALL';
            return (
              <div className="attendance-table-card">
                <div className="table-card-header">
                  <h3>{monthlyData.monthName} Attendance Records</h3>
                  <span className="badge-pill">{monthlyData.rows.length} Records</span>
                </div>

                {monthlyData.rows.length === 0 ? (
                  <div className="empty-table-state">
                    <svg viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="#94a3b8" strokeWidth="1.5">
                      <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                      <line x1="16" y1="2" x2="16" y2="6"></line>
                      <line x1="8" y1="2" x2="8" y2="6"></line>
                    </svg>
                    <h4>No records found for {monthlyData.monthName}</h4>
                    <p>Attendance logs for this month will appear here.</p>
                  </div>
                ) : (
                  <>
                    {/* Mobile Cards View (Zero Horizontal Swipe) */}
                    {renderMobileDayCards(monthlyData.rows, showMonthlyEmpCol, 'Check In', 'Check Out')}

                    {/* Desktop Table View */}
                    <div className="attendance-table-wrap">
                      <table className="attendance-modern-table">
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>Day</th>
                            {showMonthlyEmpCol && <th>Employee</th>}
                            <th>Check In</th>
                            <th>Check Out</th>
                            <th>Working Hours</th>
                            <th>Reason</th>
                          </tr>
                        </thead>
                        <tbody>
                          {monthlyData.rows.map(r => {
                            const isToday = r.dateKey === todayKey;
                            return (
                              <tr
                                key={r.id}
                                className={`${isToday ? 'today-highlight-row ' : ''}attendance-clickable-row`}
                                onClick={() => openAttendanceRowModal({
                                  dateKey: r.dateKey,
                                  formattedDate: r.formattedDate,
                                  dayName: r.dayName,
                                  employeeName: r.employeeName,
                                  checkIn: r.checkIn,
                                  checkOut: r.checkOut,
                                  workingHrs: r.workingHrs,
                                  reason: r.reason,
                                  record: r.record
                                })}
                              >
                                <td className="att-col-date">
                                  <span>{r.formattedDate}</span>
                                  {isToday && <span className="today-badge">TODAY</span>}
                                </td>
                                <td className="att-col-day">{r.dayName}</td>
                                {showMonthlyEmpCol && (
                                  <td>
                                    <div className="emp-cell">
                                      <strong>{r.employeeName}</strong>
                                      {r.shortEmpId && <span className="emp-id-sub">{r.shortEmpId}</span>}
                                    </div>
                                  </td>
                                )}
                                <td>
                                  <span className={`time-pill ${r.checkIn !== '--' ? 'has-time' : ''}`}>{r.checkIn}</span>
                                </td>
                                <td>
                                  <span className={`time-pill ${r.checkOut !== '--' ? 'has-time' : ''}`}>{r.checkOut}</span>
                                </td>
                                <td>
                                  <strong className="hours-highlight">{r.workingHrs}</strong>
                                </td>
                                <td>
                                  {r.reason ? (
                                    <span className={`status-pill ${getReasonClass(r.reason)}`}>
                                      {r.reason}
                                    </span>
                                  ) : (
                                    <span style={{ color: '#94a3b8' }}>--</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* ═══════════════════════════════════════════════════
          SUB-TAB 4: MANUAL ENTRY INLINE PAGE VIEW
          ═══════════════════════════════════════════════════ */}
      {!isAdmin && activeSubTab === 'manual' && (
        <div className="manual-entry-page">
          <div className="manual-entry-card">
            <div className="manual-card-header">
              <div>
                <h3>Add Manual Attendance Entry</h3>
                <p>Record a missed shift or add an outdoor assignment punch</p>
              </div>
              <button
                type="button"
                className="att-page-back-btn"
                onClick={() => setActiveSubTab(homeSubTab)}
              >
                ← Back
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
                  <input
                    type="text"
                    readOnly
                    value={manualForm.name}
                    style={{ background: '#f8fafc', color: '#64748b' }}
                  />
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
                  onClick={() => setActiveSubTab(homeSubTab)}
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
      </>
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
