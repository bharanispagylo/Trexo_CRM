import Tesseract from 'tesseract.js';
import { api } from '../api/client';

const FREE_EMAIL_DOMAINS = new Set([
  'gmail.com', 'yahoo.com', 'yahoo.co.in', 'outlook.com', 'hotmail.com',
  'live.com', 'icloud.com', 'proton.me', 'protonmail.com', 'aol.com', 'rediffmail.com'
]);

const DESIGNATION_REGEX = /\b(ceo|cto|cfo|coo|cmo|cio|founder|co-founder|cofounder|managing\s+director|director|vice\s+president|vp|president|partner|proprietor|owner|head\s+of|head|manager|lead|consultant|architect|engineer|developer|designer|executive|officer|analyst|specialist|coordinator|representative|associate|sales|marketing|advisor|doctor|dr\.?|advocate|ca)\b/i;

const COMPANY_SUFFIX_REGEX = /\b(pvt\.?|private|ltd\.?|limited|llp|llc|inc\.?|corp\.?|corporation|technologies|technology|tech|solutions|systems|software|services|consulting|consultancy|studio|labs|digital|agency|enterprises|industries|group|holdings|ventures|associates|traders|infotech|media|builders|clinic|hospital|academy|exports|imports|logistics|networks|creations|designs|marketing|global|international)\b/i;

const ADDRESS_REGEX = /\b(road|rd|street|st|avenue|ave|lane|ln|cross|main|floor|flr|suite|ste|block|sector|phase|plot|no\.?|building|bldg|tower|plaza|complex|nagar|colony|layout|park|extension|extn|near|opp|opposite|behind|pin|pincode|india|usa|uk|uae|chennai|bengaluru|bangalore|mumbai|delhi|hyderabad|pune|coimbatore|madurai|kolkata|ahmedabad|kochi|tamil\s*nadu|karnataka|maharashtra|telangana|kerala|gstin|gst)\b|\b\d{6}\b/i;

const PHONE_LABEL_PREFIX = /^(\s*(m|mob|mobile|ph|phone|tel|telephone|cell|call|office|off|whatsapp|wa|w|direct|board)\s*[:.-]?\s*)/i;

const titleCaseWord = (w) => {
  if (!w) return '';
  if (w === w.toUpperCase() && w.length <= 3) return w;
  return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
};

const toCleanCompanyFromDomain = (domain) => {
  if (!domain || FREE_EMAIL_DOMAINS.has(domain.toLowerCase())) return '';
  const base = domain.split('.')[0] || '';
  if (!base || base.length < 2) return '';
  return base.split(/[-_]/).map(titleCaseWord).join(' ');
};

const loadFileAsImage = (file) =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read the selected image file'));
    };
    img.src = url;
  });

const isSkinPixel = (r, g, b) => {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (!(r > 95 && g > 40 && b > 20 && max - min > 15 && Math.abs(r - g) > 15 && r > g && r > b)) {
    return false;
  }
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  return cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173;
};

async function detectHumanFace(img) {
  const maxAnalysisW = 360;
  const scale = Math.min(1, maxAnalysisW / Math.max(1, img.width));
  const w = Math.max(60, Math.round(img.width * scale));
  const h = Math.max(60, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);

  if (typeof window !== 'undefined' && typeof window.FaceDetector === 'function') {
    try {
      const detector = new window.FaceDetector({ fastMode: true, maxDetectedFaces: 3 });
      const faces = await detector.detect(canvas);
      if (Array.isArray(faces) && faces.length > 0) {
        const significantFace = faces.some((f) => {
          const box = f?.boundingBox;
          return box && box.width >= w * 0.12 && box.height >= h * 0.12;
        });
        if (significantFace) {
          throw new Error('Human face detected! Please scan a visiting card instead of a person.');
        }
      }
    } catch (err) {
      if (err.message && err.message.includes('Human face detected')) throw err;
    }
  }

  const { data } = ctx.getImageData(0, 0, w, h);
  let centralPixels = 0;
  let centralSkin = 0;
  let totalPixels = 0;
  let totalSkin = 0;
  let sharpTextTransitions = 0;

  const cxMin = Math.floor(w * 0.22);
  const cxMax = Math.floor(w * 0.78);
  const cyMin = Math.floor(h * 0.12);
  const cyMax = Math.floor(h * 0.84);

  for (let y = 0; y < h; y += 2) {
    let prevLum = -1;
    for (let x = 0; x < w; x += 2) {
      const idx = (y * w + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (prevLum >= 0 && Math.abs(lum - prevLum) > 55) {
        sharpTextTransitions += 1;
      }
      prevLum = lum;

      totalPixels += 1;
      const skin = isSkinPixel(r, g, b);
      if (skin) totalSkin += 1;
      if (x >= cxMin && x <= cxMax && y >= cyMin && y <= cyMax) {
        centralPixels += 1;
        if (skin) centralSkin += 1;
      }
    }
  }

  const centralSkinRatio = centralPixels > 0 ? centralSkin / centralPixels : 0;
  const totalSkinRatio = totalPixels > 0 ? totalSkin / totalPixels : 0;
  const sharpEdgeRatio = totalPixels > 0 ? sharpTextTransitions / totalPixels : 0;

  if ((centralSkinRatio > 0.26 || totalSkinRatio > 0.30) && sharpEdgeRatio < 0.085) {
    throw new Error('Human face or portrait photo detected! Please scan a visiting card instead of a face.');
  }
}

/**
 * Upscales the visiting card so both small (8pt) and large (36pt+) letters have crisp pixel height,
 * stretches local contrast per tile so colored/shaded bands keep both large headers and tiny footers sharp,
 * and applies light unsharp sharpening for LSTM OCR clarity.
 */
function preprocessCardCanvas(img, { targetMinWidth = 2200, targetMaxWidth = 2800, invert = false } = {}) {
  const desiredScale = Math.max(1, targetMinWidth / Math.max(1, img.width));
  const clampedW = Math.min(targetMaxWidth, Math.round(img.width * desiredScale));
  const scale = clampedW / Math.max(1, img.width);
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const px = imgData.data;
  const totalPx = w * h;
  const gray = new Uint8Array(totalPx);

  let sumLum = 0;
  for (let i = 0, p = 0; i < px.length; i += 4, p += 1) {
    const lum = Math.round(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]);
    gray[p] = lum;
    sumLum += lum;
  }
  const meanLum = sumLum / Math.max(1, totalPx);

  // Local 6x4 tile contrast stretching so small footer text & large colored headers are both high-contrast
  const cols = 6;
  const rows = 4;
  const tileW = Math.ceil(w / cols);
  const tileH = Math.ceil(h / rows);
  const tileMin = new Float32Array(cols * rows);
  const tileMax = new Float32Array(cols * rows);

  for (let tr = 0; tr < rows; tr += 1) {
    for (let tc = 0; tc < cols; tc += 1) {
      let minV = 255;
      let maxV = 0;
      const y0 = tr * tileH;
      const y1 = Math.min(h, y0 + tileH);
      const x0 = tc * tileW;
      const x1 = Math.min(w, x0 + tileW);
      for (let y = y0; y < y1; y += 2) {
        const rowOff = y * w;
        for (let x = x0; x < x1; x += 2) {
          const v = gray[rowOff + x];
          if (v < minV) minV = v;
          if (v > maxV) maxV = v;
        }
      }
      const idx = tr * cols + tc;
      tileMin[idx] = minV;
      tileMax[idx] = maxV;
    }
  }

  const stretched = new Uint8Array(totalPx);
  for (let y = 0; y < h; y += 1) {
    const fy = (y + 0.5) / tileH - 0.5;
    const r0 = Math.max(0, Math.min(rows - 1, Math.floor(fy)));
    const r1 = Math.max(0, Math.min(rows - 1, r0 + 1));
    const wy = Math.max(0, Math.min(1, fy - r0));
    const rowOff = y * w;

    for (let x = 0; x < w; x += 1) {
      const fx = (x + 0.5) / tileW - 0.5;
      const c0 = Math.max(0, Math.min(cols - 1, Math.floor(fx)));
      const c1 = Math.max(0, Math.min(cols - 1, c0 + 1));
      const wx = Math.max(0, Math.min(1, fx - c0));

      const i00 = r0 * cols + c0;
      const i01 = r0 * cols + c1;
      const i10 = r1 * cols + c0;
      const i11 = r1 * cols + c1;

      const localMin =
        (tileMin[i00] * (1 - wx) + tileMin[i01] * wx) * (1 - wy) +
        (tileMin[i10] * (1 - wx) + tileMin[i11] * wx) * wy;
      const localMax =
        (tileMax[i00] * (1 - wx) + tileMax[i01] * wx) * (1 - wy) +
        (tileMax[i10] * (1 - wx) + tileMax[i11] * wx) * wy;

      const span = Math.max(35, localMax - localMin);
      const raw = gray[rowOff + x];
      let norm = ((raw - localMin) / span) * 255;
      if (invert) norm = 255 - norm;
      stretched[rowOff + x] = Math.max(0, Math.min(255, Math.round(norm)));
    }
  }

  // Light 3x3 sharpening pass so small lowercase glyphs stay distinct
  for (let y = 0; y < h; y += 1) {
    const rowOff = y * w;
    for (let x = 0; x < w; x += 1) {
      let val = stretched[rowOff + x];
      if (x > 0 && x < w - 1 && y > 0 && y < h - 1) {
        const neighbors =
          (stretched[rowOff + x - 1] +
            stretched[rowOff + x + 1] +
            stretched[rowOff - w + x] +
            stretched[rowOff + w + x]) /
          4;
        val = Math.max(0, Math.min(255, Math.round(val + 0.55 * (val - neighbors))));
      }
      const pIdx = (rowOff + x) * 4;
      px[pIdx] = val;
      px[pIdx + 1] = val;
      px[pIdx + 2] = val;
    }
  }
  ctx.putImageData(imgData, 0, 0);
  return { canvas, meanLum };
}

const cleanEmailText = (text) =>
  String(text || '')
    .replace(/\s*@\s*/g, '@')
    .replace(/@([A-Za-z0-9-]+)\s*[.,]\s*([A-Za-z]{2,})/g, '@$1.$2')
    .replace(/\.c0m\b/gi, '.com')
    .replace(/,com\b/gi, '.com')
    .replace(/,in\b/gi, '.in');

const sanitizeOcrPhoneCandidate = (str) =>
  String(str || '')
    .replace(/[OoQD]/g, '0')
    .replace(/[Il|!]/g, '1')
    .replace(/[Ss]/g, '5')
    .replace(/[Bb]/g, '8');

const stripLeadingIconNoise = (line) =>
  String(line || '')
    .replace(/^[©®™•·‣›»*>\-–—@&§¥£€]+\s*/g, '')
    .replace(/^(?:[QOe0]\s+)(?=[+\d(])/g, '')
    .trim();

export function parseVisitingCardText(rawText) {
  const normalizedText = String(rawText || '')
    .replace(/\r/g, '\n')
    .replace(/[|•·]/g, '\n');

  const lines = normalizedText
    .split('\n')
    .map((line) => stripLeadingIconNoise(line.replace(/\s+/g, ' ').trim()))
    .filter((line) => line.length >= 2);

  // 1. Extract ALL Emails (primary + alternate)
  const emailReadyText = cleanEmailText(normalizedText);
  const emailMatches = emailReadyText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [];
  const emails = [];
  for (const em of emailMatches) {
    const cleaned = em.replace(/[.,;:)\]]+$/, '').trim();
    if (cleaned && !emails.some((x) => x.toLowerCase() === cleaned.toLowerCase())) {
      emails.push(cleaned);
    }
  }
  const email = emails[0] || '';
  const alternateEmail = emails[1] || '';

  // 2. Extract Website (skip emails & domains inside email addresses)
  const websiteMatches = normalizedText.match(/(?:https?:\/\/)?(?:www\.)?[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)+(?:\/[^\s,)]*)?/gi);
  let website = '';
  if (websiteMatches) {
    for (const candidate of websiteMatches) {
      const lower = candidate.toLowerCase().replace(/[.,;:)]+$/, '');
      if (lower.includes('@') || emails.some((e) => e.toLowerCase().includes(lower))) continue;
      if (
        /\.(com|in|co\.in|org|net|io|ai|co|biz|info|tech|dev|us|uk|edu|gov)$/i.test(lower) ||
        lower.startsWith('http') ||
        lower.startsWith('www.')
      ) {
        website = lower.startsWith('http') ? candidate.replace(/[.,;:)]+$/, '') : `https://${lower}`;
        break;
      }
    }
  }

  // 3. Extract Phone numbers (primary + alternate, avoiding pincodes/years)
  const phones = [];
  const pushPhoneIfValid = (rawNum, hasPhoneLabel) => {
    const clean = rawNum.trim().replace(/\s+/g, ' ');
    const digits = clean.replace(/\D/g, '');
    if (digits.length < (hasPhoneLabel ? 8 : 10) || digits.length > 15) return;
    if (digits.length === 6) return;
    if (!phones.some((p) => p.replace(/\D/g, '') === digits)) {
      phones.push(clean);
    }
  };

  for (const line of lines) {
    if (/\bfax\b/i.test(line) && !/\b(mob|mobile|cell|ph|tel|phone)\b/i.test(line)) continue;
    if (ADDRESS_REGEX.test(line) && !PHONE_LABEL_PREFIX.test(line) && !/\+\d/.test(line)) {
      continue;
    }
    const hasLabel = PHONE_LABEL_PREFIX.test(line) || /\b(mob|mobile|ph|phone|tel|whatsapp|cell)\b/i.test(line);
    const stripped = line.replace(PHONE_LABEL_PREFIX, '');
    const candidateSource = hasLabel ? sanitizeOcrPhoneCandidate(stripped) : stripped;
    const phoneMatches = candidateSource.match(/(?:\+?\d[\d\s\-().]{7,19}\d)/g);
    if (phoneMatches) {
      for (const m of phoneMatches) {
        pushPhoneIfValid(m, hasLabel);
      }
    }
  }
  const phone = phones[0] || '';
  const alternatePhone = phones[1] || '';

  // Classify lines carefully
  let designation = '';
  let company = '';
  let name = '';
  const addressLines = [];

  const isContactNoiseLine = (line) => {
    const lower = line.toLowerCase();
    if (emails.some((e) => lower.includes(e.toLowerCase()))) return true;
    if (website && lower.includes(website.replace(/^https?:\/\//i, '').toLowerCase())) return true;
    if (/^(www\.|http|email|e-mail|mail|web|mob|mobile|phone|tel|telephone|fax|ph|whatsapp)\b/i.test(line) && /[:@.]/.test(line)) return true;
    const digitsCount = (line.match(/\d/g) || []).length;
    if (digitsCount >= 7 && line.replace(/[\d\s+\-().:/a-z]/gi, '').length <= 3) return true;
    return false;
  };

  for (const line of lines) {
    if (isContactNoiseLine(line)) continue;
    if (ADDRESS_REGEX.test(line) && !COMPANY_SUFFIX_REGEX.test(line)) {
      addressLines.push(line);
      continue;
    }
    if (!company && COMPANY_SUFFIX_REGEX.test(line)) {
      company = line;
      continue;
    }
    if (!designation && DESIGNATION_REGEX.test(line) && line.split(' ').length <= 7) {
      designation = line;
      continue;
    }
  }

  const emailLocalTokens = (email.split('@')[0] || '')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((t) => t.length >= 2);

  const nameCandidates = [];
  lines.forEach((line, idx) => {
    if (isContactNoiseLine(line)) return;
    if (line === company || line === designation || addressLines.includes(line)) return;
    if (/\d/.test(line)) return;
    const words = line.split(' ').filter(Boolean);
    if (words.length >= 1 && words.length <= 5 && /^[A-Za-z.\s'&-]{2,48}$/.test(line)) {
      let score = 10 - Math.min(idx, 8);
      const lowerLine = line.toLowerCase();
      if (words.length >= 2 && words.length <= 3) score += 5;
      if (emailLocalTokens.some((tok) => lowerLine.includes(tok))) score += 20;
      if (idx > 0 && lines[idx - 1] === designation) score += 4;
      if (idx + 1 < lines.length && lines[idx + 1] === designation) score += 8;
      nameCandidates.push({ line, words, score });
    }
  });

  if (nameCandidates.length > 0) {
    nameCandidates.sort((a, b) => b.score - a.score);
    const best = nameCandidates[0];
    name = best.words.every((w) => w === w.toUpperCase() && w.length > 2)
      ? best.words.map(titleCaseWord).join(' ')
      : best.line;

    if (!company) {
      const secondary = nameCandidates.find((c) => c.line !== best.line);
      if (secondary) company = secondary.line;
    }
  }

  if (!company && email) {
    company = toCleanCompanyFromDomain(email.split('@')[1]);
  }
  if (!company && website) {
    const domain = website.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0];
    company = toCleanCompanyFromDomain(domain);
  }

  return {
    name: name.trim(),
    company: company.trim(),
    designation: designation.trim(),
    email: email.trim(),
    alternateEmail: alternateEmail.trim(),
    phone: phone.trim(),
    alternatePhone: alternatePhone.trim(),
    website: website.trim(),
    address: addressLines.join(', ').trim(),
    rawText: normalizedText.trim()
  };
}

function mergeParsedCards(primary, secondary) {
  if (!secondary) return primary;
  const pickLongestOrPrimary = (a, b) => {
    if (a && !b) return a;
    if (b && !a) return b;
    return a || b || '';
  };
  const uniqueEmails = [
    primary.email,
    primary.alternateEmail,
    secondary.email,
    secondary.alternateEmail
  ].filter(Boolean);
  const dedupEmails = [];
  for (const em of uniqueEmails) {
    if (!dedupEmails.some((x) => x.toLowerCase() === em.toLowerCase())) dedupEmails.push(em);
  }
  const uniquePhones = [
    primary.phone,
    primary.alternatePhone,
    secondary.phone,
    secondary.alternatePhone
  ].filter(Boolean);
  const dedupPhones = [];
  for (const ph of uniquePhones) {
    const digits = ph.replace(/\D/g, '');
    if (digits && !dedupPhones.some((x) => x.replace(/\D/g, '') === digits)) dedupPhones.push(ph);
  }

  const primaryAddr = String(primary.address || '').trim();
  const secondaryAddr = String(secondary.address || '').trim();
  const extraAddrList = [...(primary.additionalAddresses || []), ...(secondary.additionalAddresses || [])];
  if (
    primaryAddr &&
    secondaryAddr &&
    primaryAddr.toLowerCase() !== secondaryAddr.toLowerCase() &&
    !extraAddrList.some((a) => a.toLowerCase() === secondaryAddr.toLowerCase())
  ) {
    extraAddrList.push(secondaryAddr);
  }

  return {
    name: pickLongestOrPrimary(primary.name, secondary.name),
    company: pickLongestOrPrimary(primary.company, secondary.company),
    designation: pickLongestOrPrimary(primary.designation, secondary.designation),
    email: dedupEmails[0] || '',
    alternateEmail: dedupEmails[1] || '',
    phone: dedupPhones[0] || '',
    alternatePhone: dedupPhones[1] || '',
    website: pickLongestOrPrimary(primary.website, secondary.website),
    address: primaryAddr || secondaryAddr || '',
    additionalAddresses: extraAddrList,
    rawText: [primary.rawText, secondary.rawText].filter(Boolean).join('\n--- Pass 2 ---\n')
  };
}

const encodeImageForGemini = (img, maxEdge = 3600) => {
  const srcW = img.naturalWidth || img.width || 1000;
  const srcH = img.naturalHeight || img.height || 600;
  const renderScaled = (edgeLimit, quality) => {
    const longest = Math.max(srcW, srcH);
    const scale = longest > edgeLimit ? edgeLimit / longest : 1;
    const w = Math.max(1, Math.round(srcW * scale));
    const h = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    return dataUrl.split(',')[1] || '';
  };

  let base64 = renderScaled(maxEdge, 0.92);
  if (base64.length > 6_500_000) {
    base64 = renderScaled(Math.min(maxEdge, 2800), 0.85);
  }
  return {
    imageBase64: base64,
    mimeType: 'image/jpeg'
  };
};

async function scanWithTesseractFallback(img, onProgress) {
  // Reject selfies / human faces before running local OCR
  await detectHumanFace(img);

  const { canvas: primaryCanvas, meanLum } = preprocessCardCanvas(img, { invert: false });
  const worker = await Tesseract.createWorker('eng', 1, {
    logger: (info) => {
      if (info?.status === 'recognizing text' && typeof onProgress === 'function') {
        onProgress(Math.min(95, Math.round((info.progress || 0) * 100)));
      }
    }
  });

  try {
    await worker.setParameters({
      user_defined_dpi: '300',
      preserve_interword_spaces: '1',
      tessedit_pageseg_mode: '11' // SPARSE_TEXT captures mixed small & large card blocks cleanly
    });

    const pass1 = await worker.recognize(primaryCanvas, { rotateAuto: true });
    const text1 = pass1?.data?.text || '';
    const conf1 = Number(pass1?.data?.confidence) || 0;
    let parsed = parseVisitingCardText(text1);
    let bestConfidence = conf1;

    // Run Pass 2 (inverted for dark/white-on-color cards OR AUTO layout) if fields are incomplete
    const needsSecondPass =
      meanLum < 130 ||
      !parsed.name ||
      !parsed.email ||
      !parsed.phone ||
      conf1 < 72;

    if (needsSecondPass) {
      if (meanLum < 135) {
        const { canvas: invertedCanvas } = preprocessCardCanvas(img, { invert: true });
        await worker.setParameters({ tessedit_pageseg_mode: '11' });
        const pass2Inv = await worker.recognize(invertedCanvas, { rotateAuto: true });
        bestConfidence = Math.max(bestConfidence, Number(pass2Inv?.data?.confidence) || 0);
        parsed = mergeParsedCards(parsed, parseVisitingCardText(pass2Inv?.data?.text || ''));
      } else {
        await worker.setParameters({ tessedit_pageseg_mode: '3' });
        const pass2Auto = await worker.recognize(primaryCanvas, { rotateAuto: true });
        bestConfidence = Math.max(bestConfidence, Number(pass2Auto?.data?.confidence) || 0);
        parsed = mergeParsedCards(parsed, parseVisitingCardText(pass2Auto?.data?.text || ''));
      }
    }

    if (typeof onProgress === 'function') onProgress(100);

    const alphaWords = (parsed.rawText || '').match(/[A-Za-z]{2,}/g) || [];
    const hasContactInfo = Boolean(
      parsed.email || parsed.alternateEmail || parsed.phone || parsed.alternatePhone || parsed.website
    );

    if (!hasContactInfo && (alphaWords.length < 3 || bestConfidence < 45)) {
      throw new Error(
        'Unable to detect valid visiting card details (a face, blank, or blurry image was captured). Please hold the visiting card clearly in frame.'
      );
    }

    return { ...parsed, scanner: 'tesseract' };
  } finally {
    await worker.terminate();
  }
}

export function formatOcrRawText(rawText = '') {
  const text = String(rawText || '').trim();
  if (!text) return '';
  if (text.includes('\n')) return text;
  return text
    .replace(/\s+(?=((?:---)|(?:Mobile|Mob|Phone|Tel|Office|WhatsApp|Email|E-mail|Web|Website|Address|Regd|Corp)\s*:))/gi, '\n')
    .replace(/\s+(?=[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g, '\n')
    .replace(/\s+(?=(?:https?:\/\/|www\.)\S+)/gi, '\n')
    .trim();
}

export async function scanVisitingCardImage(file, onProgress, backFile = null) {
  if (!file) throw new Error('Please choose a visiting card image');
  const frontImg = await loadFileAsImage(file);
  const backImg = backFile ? await loadFileAsImage(backFile) : null;
  if (typeof onProgress === 'function') onProgress(15);

  const normalizeCardShape = (c = {}, scannerTag = 'gemini') => ({
    name: c.name || '',
    company: c.company || '',
    designation: c.designation || '',
    email: c.email || '',
    alternateEmail: c.alternateEmail || '',
    phone: c.phone || '',
    alternatePhone: c.alternatePhone || '',
    website: c.website || '',
    address: c.address || '',
    additionalAddresses: Array.isArray(c.additionalAddresses) ? c.additionalAddresses : [],
    rawText: c.rawText || '',
    scanner: scannerTag
  });

  // Try Google Gemini Vision first for accurate small/large text & single or multi-card extraction
  try {
    const maxEdge = backImg ? 2048 : 3600;
    const frontPayload = encodeImageForGemini(frontImg, maxEdge);
    const backPayload = backImg ? encodeImageForGemini(backImg, maxEdge) : null;
    if (typeof onProgress === 'function') onProgress(40);
    const geminiResult = await api.post('/crm/scanned-contacts/parse-card', {
      ...frontPayload,
      ...(backPayload
        ? { backImageBase64: backPayload.imageBase64, backMimeType: backPayload.mimeType }
        : {})
    });
    if (geminiResult && geminiResult.isVisitingCard === false) {
      const rejectionErr = new Error(
        geminiResult.rejectionReason ||
          'A human face or non-card image was detected. Please upload or capture a visiting card.'
      );
      rejectionErr.isCardValidationRejection = true;
      throw rejectionErr;
    }
    if (geminiResult && geminiResult.isVisitingCard) {
      if (typeof onProgress === 'function') onProgress(100);
      const rawList =
        Array.isArray(geminiResult.cards) && geminiResult.cards.length > 0
          ? geminiResult.cards
          : [geminiResult];
      const normalizedCards = rawList.map((c) => normalizeCardShape(c, 'gemini'));
      return {
        ...normalizedCards[0],
        cards: normalizedCards,
        scanner: 'gemini'
      };
    }
  } catch (err) {
    if (err.isCardValidationRejection) {
      throw err;
    }
    console.warn('[CardScanner] Gemini endpoint unavailable, falling back to local OCR:', err.message);
  }

  const frontParsed = await scanWithTesseractFallback(frontImg, (pct) => {
    if (typeof onProgress === 'function') {
      onProgress(backImg ? Math.round(pct * 0.5) : pct);
    }
  });
  if (!backImg) {
    const single = normalizeCardShape(frontParsed, 'tesseract');
    return { ...single, cards: [single] };
  }

  const backParsed = await scanWithTesseractFallback(backImg, (pct) => {
    if (typeof onProgress === 'function') {
      onProgress(50 + Math.round(pct * 0.5));
    }
  });
  const merged = normalizeCardShape(mergeParsedCards(frontParsed, backParsed), 'tesseract');
  return { ...merged, cards: [merged] };
}
