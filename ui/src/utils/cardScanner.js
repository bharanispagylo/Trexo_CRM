import Tesseract from 'tesseract.js';

const FREE_EMAIL_DOMAINS = new Set([
  'gmail.com', 'yahoo.com', 'yahoo.co.in', 'outlook.com', 'hotmail.com',
  'live.com', 'icloud.com', 'proton.me', 'protonmail.com', 'aol.com', 'rediffmail.com'
]);

const DESIGNATION_REGEX = /\b(ceo|cto|cfo|coo|cmo|cio|founder|co-founder|cofounder|managing\s+director|director|vice\s+president|vp|president|partner|proprietor|owner|head\s+of|head|manager|lead|consultant|architect|engineer|developer|designer|executive|officer|analyst|specialist|coordinator|representative|associate|sales|marketing|advisor)\b/i;

const COMPANY_SUFFIX_REGEX = /\b(pvt\.?|private|ltd\.?|limited|llp|llc|inc\.?|corp\.?|corporation|technologies|technology|tech|solutions|systems|software|services|consulting|consultancy|studio|labs|digital|agency|enterprises|industries|group|holdings|ventures|associates|traders|infotech|media)\b/i;

const ADDRESS_REGEX = /\b(road|rd|street|st|avenue|ave|lane|ln|cross|main|floor|flr|suite|ste|block|sector|phase|plot|no\.?|building|bldg|tower|plaza|complex|nagar|colony|layout|park|india|usa|uk|chennai|bengaluru|bangalore|mumbai|delhi|hyderabad|pune|coimbatore|madurai|kolkata|tamil\s*nadu)\b|\b\d{5,6}\b/i;

const PHONE_LABEL_PREFIX = /^(\s*(m|mob|mobile|ph|phone|tel|cell|call|office|whatsapp|w)\s*[:.-]?\s*)/i;

const titleCaseWord = (w) => {
  if (!w) return '';
  if (w === w.toUpperCase() && w.length <= 3) return w;
  return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
};

const toCleanCompanyFromDomain = (domain) => {
  if (!domain || FREE_EMAIL_DOMAINS.has(domain.toLowerCase())) return '';
  const base = domain.split('.')[0] || '';
  if (!base) return '';
  return base.split(/[-_]/).map(titleCaseWord).join(' ');
};

export function parseVisitingCardText(rawText) {
  const normalizedText = String(rawText || '')
    .replace(/\r/g, '\n')
    .replace(/[|•]/g, '\n');

  const lines = normalizedText
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length >= 2);

  // 1. Extract Email
  const emailMatch = normalizedText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  const email = emailMatch ? emailMatch[0].trim() : '';

  // 2. Extract Website
  const websiteMatch = normalizedText.match(/(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi);
  let website = '';
  if (websiteMatch) {
    for (const candidate of websiteMatch) {
      const lower = candidate.toLowerCase();
      if (lower.includes('@') || (email && email.toLowerCase().includes(lower))) continue;
      if (/\.(com|in|co\.in|org|net|io|ai|co|biz|info|tech|dev|us|uk)$/i.test(lower) || lower.startsWith('http') || lower.startsWith('www.')) {
        website = lower.startsWith('http') ? candidate : `https://${candidate}`;
        break;
      }
    }
  }

  // 3. Extract Phone numbers
  const phones = [];
  for (const line of lines) {
    if (/fax/i.test(line) && !/mob|mobile|cell|ph/i.test(line)) continue;
    const stripped = line.replace(PHONE_LABEL_PREFIX, '');
    const phoneMatches = stripped.match(/(?:\+?\d[\d\s\-().]{7,18}\d)/g);
    if (phoneMatches) {
      for (const m of phoneMatches) {
        const digits = m.replace(/\D/g, '');
        if (digits.length >= 8 && digits.length <= 15) {
          const cleanPhone = m.trim().replace(/\s+/g, ' ');
          if (!phones.includes(cleanPhone)) phones.push(cleanPhone);
        }
      }
    }
  }
  const phone = phones[0] || '';

  // Classify remaining lines
  let designation = '';
  let company = '';
  let name = '';
  const addressLines = [];

  const isContactNoiseLine = (line) => {
    const lower = line.toLowerCase();
    if (email && lower.includes(email.toLowerCase())) return true;
    if (website && lower.includes(website.replace(/^https?:\/\//i, '').toLowerCase())) return true;
    if (/^(www\.|http|email|e-mail|mail|web|mob|mobile|phone|tel|fax|ph)\b/i.test(line) && /[:@]/.test(line)) return true;
    const digitsCount = (line.match(/\d/g) || []).length;
    if (digitsCount >= 7 && line.replace(/[\d\s+\-().:/a-z]/gi, '').length <= 3) return true;
    return false;
  };

  for (const line of lines) {
    if (isContactNoiseLine(line)) continue;
    if (ADDRESS_REGEX.test(line)) {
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

  // Pick personal Name from early clean lines not used as company/designation/address
  for (const line of lines) {
    if (isContactNoiseLine(line)) continue;
    if (line === company || line === designation || addressLines.includes(line)) continue;
    if (/\d/.test(line)) continue;
    const words = line.split(' ').filter(Boolean);
    if (words.length >= 1 && words.length <= 5 && /^[A-Za-z.\s'-]{2,45}$/.test(line)) {
      // If line is all caps or title case and looks like a person's name
      if (!name) {
        name = words.every((w) => w === w.toUpperCase() && w.length > 2)
          ? words.map(titleCaseWord).join(' ')
          : line;
        continue;
      }
      if (!company) {
        company = line;
      }
    }
  }

  // Fallbacks from email domain if company still blank
  if (!company && email) {
    const domain = email.split('@')[1];
    company = toCleanCompanyFromDomain(domain);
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
    phone: phone.trim(),
    alternatePhone: phones[1] || '',
    website: website.trim(),
    address: addressLines.join(', ').trim(),
    rawText: normalizedText.trim()
  };
}

export async function scanVisitingCardImage(file, onProgress) {
  if (!file) throw new Error('Please choose a visiting card image');
  const result = await Tesseract.recognize(file, 'eng', {
    logger: (info) => {
      if (info?.status === 'recognizing text' && typeof onProgress === 'function') {
        onProgress(Math.round((info.progress || 0) * 100));
      }
    }
  });
  const rawText = result?.data?.text || '';
  return parseVisitingCardText(rawText);
}
