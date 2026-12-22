const { ensureScannedEmailList } = require('./crmScannedListHelper');

let scannedColsReadyPromise = null;
function ensureScannedExtraColumns(prisma) {
  if (!scannedColsReadyPromise) {
    scannedColsReadyPromise = Promise.all([
      prisma.$executeRawUnsafe('ALTER TABLE "crm_scanned_contacts" ADD COLUMN IF NOT EXISTS "additional_addresses" TEXT;'),
      prisma.$executeRawUnsafe('ALTER TABLE "crm_scanned_contacts" ADD COLUMN IF NOT EXISTS "in_scanned_list" BOOLEAN DEFAULT TRUE;'),
      prisma.$executeRawUnsafe('ALTER TABLE "crm_scanned_contacts" ADD COLUMN IF NOT EXISTS "list_status" TEXT DEFAULT \'Subscribed\';')
    ]).catch((err) => {
      scannedColsReadyPromise = null;
      console.warn('[ScannedContacts] Column ensure warning:', err.message);
    });
  }
  return scannedColsReadyPromise;
}

const GEMINI_SINGLE_CARD_PROPERTIES = {
  name: { type: 'STRING' },
  company: { type: 'STRING' },
  designation: { type: 'STRING' },
  email: { type: 'STRING' },
  alternateEmail: { type: 'STRING' },
  phone: { type: 'STRING' },
  alternatePhone: { type: 'STRING' },
  website: { type: 'STRING' },
  address: { type: 'STRING' },
  additionalAddresses: {
    type: 'ARRAY',
    items: { type: 'STRING' }
  },
  rawText: { type: 'STRING' }
};

const GEMINI_CARD_SCHEMA = {
  type: 'OBJECT',
  properties: {
    isVisitingCard: { type: 'BOOLEAN' },
    rejectionReason: { type: 'STRING' },
    cards: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: GEMINI_SINGLE_CARD_PROPERTIES,
        required: [
          'name',
          'company',
          'designation',
          'email',
          'alternateEmail',
          'phone',
          'alternatePhone',
          'website',
          'address',
          'additionalAddresses',
          'rawText'
        ]
      }
    }
  },
  required: ['isVisitingCard', 'rejectionReason', 'cards']
};

const GEMINI_CARD_PROMPT = `You are a high-precision visiting/business card OCR and contact parser.
Carefully examine the entire image, including BOTH very small fine print (6-8pt emails, websites, addresses, phone numbers) AND large stylized brand headings or logos.

Rules:
1. First decide isVisitingCard:
   - Return false ONLY if the photo is a human face/selfie/portrait without a business card, or clearly a blank/unreadable or unrelated object.
   - Return true if one OR multiple business cards / visiting cards / digital contact cards appear in the image (even if small headshot photos or logos appear on the cards).
   - If isVisitingCard is false, explain clearly in rejectionReason (e.g. "Human face portrait detected instead of a visiting card.") and return cards: [].
2. When isVisitingCard is true, set rejectionReason to "" and populate the cards array:
   - If there is 1 visiting card in the image, return 1 item in cards.
   - If there are MULTIPLE visiting cards arranged in the same photo (e.g. 2 to 9 cards laid out side-by-side or in a grid), extract EACH separate visiting card as its own distinct item in cards (ordered top-to-bottom, left-to-right). NEVER mix fields from neighboring cards into one item.
   - For each card, extract all fields verbatim without guessing missing values:
     * name: Full name of the person on that card (not the company name). Empty string if only a company card.
     * company: Company / business / organization name.
     * designation: Job title, role, or position.
     * email: Primary email address (lowercase cleanly).
     * alternateEmail: Second distinct email address on that card if present; otherwise "".
     * phone: Primary phone / mobile number (preserve country code like +91 and exact digits).
     * alternatePhone: Second distinct phone / office / landline / WhatsApp number on that card if present; otherwise "".
     * website: Company or personal website URL (empty string if none).
     * address: Primary / Head office full address joined neatly with commas; empty string if none.
     * additionalAddresses: Array of any extra distinct branch / corporate / factory / regional addresses on that card; otherwise [].
     * rawText: Line-by-line transcription of ALL visible text on that card, using newline characters (\n) between each line/detail (and "--- Front ---" / "--- Back ---" headings if two sides are provided). Do NOT flatten everything onto one line.`;

function parseExtraAddresses(raw) {
  if (Array.isArray(raw)) {
    return raw.map((a) => String(a || '').trim()).filter(Boolean);
  }
  if (!raw || typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.map((a) => String(a || '').trim()).filter(Boolean);
    }
  } catch {
    // ignore JSON error
  }
  return [];
}

function normalizeAddressList(primary, extras) {
  const seen = new Set();
  const list = [];
  for (const val of [primary, ...(Array.isArray(extras) ? extras : [])]) {
    const clean = String(val || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase().replace(/\s+/g, ' ');
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(clean);
  }
  return {
    address: list[0] || '',
    additionalAddresses: list.slice(1)
  };
}

function normalizePhoneDigits(val) {
  return String(val || '').replace(/\D/g, '');
}

const normalizeMatchText = (val) =>
  String(val || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

function getCardEmailSet(card = {}) {
  const set = new Set();
  for (const raw of [card.email, card.alternateEmail]) {
    const clean = normalizeMatchText(raw);
    if (clean) set.add(clean);
  }
  return set;
}

function getCardPhoneKeys(card = {}) {
  const keys = new Set();
  for (const raw of [card.phone, card.alternatePhone]) {
    const digits = normalizePhoneDigits(raw);
    if (digits.length >= 7) {
      keys.add(digits);
      if (digits.length >= 10) {
        keys.add(digits.slice(-10));
      }
    }
  }
  return keys;
}

function matchDuplicateAgainstRecords(records, candidate = {}, { excludeId = null } = {}) {
  const candEmails = getCardEmailSet(candidate);
  const candPhones = getCardPhoneKeys(candidate);
  const candName = normalizeMatchText(candidate.name);
  const candCompany = normalizeMatchText(candidate.company);

  for (const existing of records) {
    if (!existing) continue;
    if (excludeId && existing.id === excludeId) continue;

    const exEmails = getCardEmailSet(existing);
    for (const em of candEmails) {
      if (exEmails.has(em)) {
        return { existing, matchedBy: 'email' };
      }
    }

    const exPhones = getCardPhoneKeys(existing);
    for (const ph of candPhones) {
      if (exPhones.has(ph)) {
        return { existing, matchedBy: 'phone' };
      }
    }

    const exName = normalizeMatchText(existing.name);
    const exCompany = normalizeMatchText(existing.company);
    if (candName && exName && candName === exName) {
      if (candCompany && exCompany && candCompany === exCompany) {
        return { existing, matchedBy: 'name & company' };
      }
      if (!candCompany && !exCompany && candEmails.size === 0 && candPhones.size === 0) {
        return { existing, matchedBy: 'name' };
      }
    }
  }
  return null;
}

function normalizeImageInput(imageBase64, mimeType) {
  const cleanMime = /^image\/(jpeg|jpg|png|webp|heic|gif)$/i.test(String(mimeType || ''))
    ? String(mimeType).toLowerCase() === 'image/jpg'
      ? 'image/jpeg'
      : String(mimeType).toLowerCase()
    : 'image/jpeg';

  const cleanBase64 = String(imageBase64 || '')
    .replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '')
    .trim();

  return { cleanBase64, cleanMime };
}

async function parseVisitingCardWithGemini({ imageBase64, mimeType, backImageBase64, backMimeType }) {
  const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY is not configured');
    err.statusCode = 503;
    throw err;
  }

  const model = (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
  const front = normalizeImageInput(imageBase64, mimeType);
  const back = backImageBase64 ? normalizeImageInput(backImageBase64, backMimeType) : null;

  if (!front.cleanBase64 || front.cleanBase64.length + (back?.cleanBase64.length || 0) > 18_000_000) {
    const err = new Error('Invalid or oversized card image payload');
    err.statusCode = 400;
    throw err;
  }

  const promptText = back?.cleanBase64
    ? `${GEMINI_CARD_PROMPT}\n\nIMPORTANT TWO-SIDED CARD NOTE: Image 1 is the FRONT side and Image 2 is the BACK side of the same visiting/business card. Read BOTH images thoroughly and return 1 unified card object inside cards combining all details from both sides.`
    : GEMINI_CARD_PROMPT;

  const parts = [
    { text: promptText },
    {
      inlineData: {
        mimeType: front.cleanMime,
        data: front.cleanBase64
      }
    }
  ];
  if (back?.cleanBase64) {
    parts.push({
      inlineData: {
        mimeType: back.cleanMime,
        data: back.cleanBase64
      }
    });
  }

  const sanitizeSingleCard = (card = {}) => {
    const emailList = [];
    for (const em of [card.email, card.alternateEmail]) {
      const clean = String(em || '').trim();
      if (clean && !emailList.some((e) => e.toLowerCase() === clean.toLowerCase())) {
        emailList.push(clean);
      }
    }

    const phoneList = [];
    for (const ph of [card.phone, card.alternatePhone]) {
      const clean = String(ph || '').trim();
      const digits = normalizePhoneDigits(clean);
      if (clean && digits.length >= 6 && !phoneList.some((p) => normalizePhoneDigits(p) === digits)) {
        phoneList.push(clean);
      }
    }

    const normalizedAddr = normalizeAddressList(card.address, card.additionalAddresses);

    return {
      name: String(card.name || '').trim(),
      company: String(card.company || '').trim(),
      designation: String(card.designation || '').trim(),
      email: emailList[0] || '',
      alternateEmail: emailList[1] || '',
      phone: phoneList[0] || '',
      alternatePhone: phoneList[1] || '',
      website: String(card.website || '').trim(),
      address: normalizedAddr.address,
      additionalAddresses: normalizedAddr.additionalAddresses,
      rawText: String(card.rawText || '').trim(),
      scanner: 'gemini'
    };
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
          responseSchema: GEMINI_CARD_SCHEMA
        }
      })
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      const err = new Error(`Gemini API request failed (${response.status}): ${errText.slice(0, 200)}`);
      err.statusCode = 502;
      throw err;
    }

    const data = await response.json();
    const rawJsonText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const parsed = JSON.parse(rawJsonText);

    if (parsed.isVisitingCard === false) {
      return {
        isVisitingCard: false,
        rejectionReason:
          String(parsed.rejectionReason || '').trim() ||
          'A human face or non-card image was detected instead of a visiting card.',
        cards: []
      };
    }

    const rawCards = Array.isArray(parsed.cards) && parsed.cards.length > 0 ? parsed.cards : [parsed];
    const normalizedCards = rawCards
      .map(sanitizeSingleCard)
      .filter((c) => Boolean(c.name || c.company || c.email || c.alternateEmail || c.phone || c.alternatePhone || c.rawText));

    if (normalizedCards.length === 0) {
      return {
        isVisitingCard: false,
        rejectionReason: 'No readable visiting card details were found in the image.',
        cards: []
      };
    }

    return {
      isVisitingCard: true,
      rejectionReason: '',
      cards: normalizedCards,
      ...normalizedCards[0],
      scanner: 'gemini'
    };
  } finally {
    clearTimeout(timer);
  }
}

function attachScannedContactsRoutes(
  router,
  prisma,
  { autoEnrollLeadInWorkflows }
) {
  router.post('/scanned-contacts/parse-card', async (req, res) => {
    try {
      const { imageBase64, mimeType, backImageBase64, backMimeType } = req.body || {};
      if (!imageBase64) {
        return res.status(400).json({ error: 'imageBase64 is required' });
      }
      const result = await parseVisitingCardWithGemini({
        imageBase64,
        mimeType,
        backImageBase64,
        backMimeType
      });
      res.json(result);
    } catch (err) {
      console.error('POST /api/crm/scanned-contacts/parse-card error:', err.message);
      res.status(err.statusCode || 500).json({ error: err.message });
    }
  });
  router.post('/scanned-contacts/check-duplicates', async (req, res) => {
    try {
      const cards = Array.isArray(req.body?.cards) ? req.body.cards : [];
      const existing = await prisma.crmScannedContact.findMany({
        select: {
          id: true,
          name: true,
          company: true,
          email: true,
          alternateEmail: true,
          phone: true,
          alternatePhone: true
        }
      });

      const seen = [...existing];
      const results = cards.map((card, idx) => {
        const match = matchDuplicateAgainstRecords(seen, card);
        if (match) {
          return {
            isDuplicate: true,
            matchedName: match.existing.name || match.existing.company || 'Existing card',
            matchedBy: match.matchedBy
          };
        }
        seen.push({ id: `__batch_${idx}`, ...card });
        return { isDuplicate: false, matchedName: '', matchedBy: '' };
      });

      res.json({ results });
    } catch (err) {
      console.error('POST /api/crm/scanned-contacts/check-duplicates error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.get('/scanned-contacts', async (req, res) => {
    try {
      await ensureScannedExtraColumns(prisma);
      const { status, search } = req.query;
      const where = {};
      if (status && status !== 'All') where.status = String(status);
      if (search && String(search).trim()) {
        const q = String(search).trim();
        where.OR = [
          { name: { contains: q, mode: 'insensitive' } },
          { company: { contains: q, mode: 'insensitive' } },
          { email: { contains: q, mode: 'insensitive' } },
          { alternateEmail: { contains: q, mode: 'insensitive' } },
          { phone: { contains: q, mode: 'insensitive' } },
          { alternatePhone: { contains: q, mode: 'insensitive' } },
          { designation: { contains: q, mode: 'insensitive' } }
        ];
      }
      const items = await prisma.crmScannedContact.findMany({
        where,
        orderBy: { createdAt: 'desc' }
      });
      const extraRows = await prisma.$queryRawUnsafe(
        'SELECT "id", "additional_addresses" AS "additionalAddressesRaw" FROM "crm_scanned_contacts"'
      ).catch(() => []);
      const extraMap = new Map(
        (Array.isArray(extraRows) ? extraRows : []).map((r) => [r.id, parseExtraAddresses(r.additionalAddressesRaw)])
      );
      res.json(
        items.map((item) => ({
          ...item,
          additionalAddresses: extraMap.get(item.id) || []
        }))
      );
    } catch (err) {
      console.error('GET /api/crm/scanned-contacts error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/scanned-contacts', async (req, res) => {
    try {
      await ensureScannedExtraColumns(prisma);
      const {
        name,
        company,
        designation,
        email,
        alternateEmail,
        phone,
        alternatePhone,
        website,
        address,
        additionalAddresses,
        rawText,
        scannedFrom,
        notes
      } = req.body || {};

      const resolvedName =
        (name && String(name).trim()) ||
        (company && String(company).trim()) ||
        (email && String(email).trim()) ||
        (alternateEmail && String(alternateEmail).trim()) ||
        '';

      if (!resolvedName) {
        return res.status(400).json({ error: 'Name, company, or email is required to save a scanned card' });
      }

      const existingCards = await prisma.crmScannedContact.findMany({
        select: {
          id: true,
          name: true,
          company: true,
          email: true,
          alternateEmail: true,
          phone: true,
          alternatePhone: true
        }
      });
      const duplicateMatch = matchDuplicateAgainstRecords(existingCards, {
        name: resolvedName,
        company,
        email,
        alternateEmail,
        phone,
        alternatePhone
      });
      if (duplicateMatch) {
        return res.status(409).json({
          error: `Card already scanned: "${duplicateMatch.existing.name}" already exists in Scanned Contacts (${duplicateMatch.matchedBy}).`,
          isDuplicate: true,
          duplicate: duplicateMatch.existing
        });
      }

      const normalizedAddr = normalizeAddressList(address, parseExtraAddresses(additionalAddresses));

      const created = await prisma.crmScannedContact.create({
        data: {
          name: resolvedName,
          company: company ? String(company).trim() : null,
          designation: designation ? String(designation).trim() : null,
          email: email ? String(email).trim() : null,
          alternateEmail: alternateEmail ? String(alternateEmail).trim() : null,
          phone: phone ? String(phone).trim() : null,
          alternatePhone: alternatePhone ? String(alternatePhone).trim() : null,
          website: website ? String(website).trim() : null,
          address: normalizedAddr.address || null,
          rawText: rawText || null,
          scannedFrom: scannedFrom ? String(scannedFrom).trim() : 'Scanned Contacts',
          status: 'Pending',
          notes: notes ? String(notes).trim() : null,
          createdById: req.crmUser.id
        }
      });
      await prisma.$executeRawUnsafe(
        'UPDATE "crm_scanned_contacts" SET "in_scanned_list" = TRUE, "list_status" = \'Subscribed\', "additional_addresses" = $1 WHERE "id" = $2',
        normalizedAddr.additionalAddresses.length > 0 ? JSON.stringify(normalizedAddr.additionalAddresses) : null,
        created.id
      );
      await ensureScannedEmailList(prisma);
      res.status(201).json({ ...created, additionalAddresses: normalizedAddr.additionalAddresses });
    } catch (err) {
      console.error('POST /api/crm/scanned-contacts error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.put('/scanned-contacts/:id', async (req, res) => {
    try {
      await ensureScannedExtraColumns(prisma);
      const {
        name,
        company,
        designation,
        email,
        alternateEmail,
        phone,
        alternatePhone,
        website,
        address,
        additionalAddresses,
        notes,
        status
      } = req.body || {};

      const hasExtraAddresses = additionalAddresses !== undefined;
      let normalizedAddr = null;
      if (address !== undefined || hasExtraAddresses) {
        const existingItem =
          address === undefined || !hasExtraAddresses
            ? await prisma.crmScannedContact.findUnique({ where: { id: req.params.id } })
            : null;
        let currentAddress = address;
        if (address === undefined) {
          currentAddress = existingItem?.address || '';
        }
        let currentExtras = hasExtraAddresses ? parseExtraAddresses(additionalAddresses) : [];
        if (!hasExtraAddresses) {
          const curExtraRows = await prisma.$queryRawUnsafe(
            'SELECT "additional_addresses" AS "additionalAddressesRaw" FROM "crm_scanned_contacts" WHERE "id" = $1',
            req.params.id
          ).catch(() => []);
          currentExtras = parseExtraAddresses(curExtraRows?.[0]?.additionalAddressesRaw);
        }
        normalizedAddr = normalizeAddressList(currentAddress, currentExtras);
      }

      const updated = await prisma.crmScannedContact.update({
        where: { id: req.params.id },
        data: {
          ...(name !== undefined ? { name: String(name).trim() || 'Scanned Card' } : {}),
          ...(company !== undefined ? { company: company ? String(company).trim() : null } : {}),
          ...(designation !== undefined ? { designation: designation ? String(designation).trim() : null } : {}),
          ...(email !== undefined ? { email: email ? String(email).trim() : null } : {}),
          ...(alternateEmail !== undefined ? { alternateEmail: alternateEmail ? String(alternateEmail).trim() : null } : {}),
          ...(phone !== undefined ? { phone: phone ? String(phone).trim() : null } : {}),
          ...(alternatePhone !== undefined ? { alternatePhone: alternatePhone ? String(alternatePhone).trim() : null } : {}),
          ...(website !== undefined ? { website: website ? String(website).trim() : null } : {}),
          ...(normalizedAddr !== null ? { address: normalizedAddr.address || null } : {}),
          ...(notes !== undefined ? { notes: notes ? String(notes).trim() : null } : {}),
          ...(status !== undefined ? { status } : {})
        }
      });
      if (hasExtraAddresses) {
        await prisma.$executeRawUnsafe(
          'UPDATE "crm_scanned_contacts" SET "additional_addresses" = $1 WHERE "id" = $2',
          normalizedAddr.additionalAddresses.length > 0 ? JSON.stringify(normalizedAddr.additionalAddresses) : null,
          updated.id
        );
      }
      const extraRows = await prisma.$queryRawUnsafe(
        'SELECT "additional_addresses" AS "additionalAddressesRaw" FROM "crm_scanned_contacts" WHERE "id" = $1',
        updated.id
      ).catch(() => []);
      res.json({
        ...updated,
        additionalAddresses: parseExtraAddresses(extraRows?.[0]?.additionalAddressesRaw)
      });
    } catch (err) {
      console.error('PUT /api/crm/scanned-contacts/:id error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.delete('/scanned-contacts/:id', async (req, res) => {
    try {
      await prisma.crmScannedContact.delete({ where: { id: req.params.id } });
      res.json({ success: true });
    } catch (err) {
      console.error('DELETE /api/crm/scanned-contacts/:id error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/scanned-contacts/:id/promote', async (req, res) => {
    try {
      await ensureScannedExtraColumns(prisma);
      const target = String(req.body?.target || '').toLowerCase(); // 'lead' | 'contact'
      if (target !== 'lead' && target !== 'contact') {
        return res.status(400).json({ error: 'Promotion target must be "lead" or "contact"' });
      }

      const item = await prisma.crmScannedContact.findUnique({ where: { id: req.params.id } });
      if (!item) return res.status(404).json({ error: 'Scanned contact not found' });

      let companyId = null;
      if (item.company && item.company.trim()) {
        const existingComp = await prisma.crmCompany.findFirst({
          where: { name: { equals: item.company.trim(), mode: 'insensitive' } }
        });
        if (existingComp) {
          companyId = existingComp.id;
        } else {
          const newComp = await prisma.crmCompany.create({
            data: {
              name: item.company.trim(),
              website: item.website || null,
              address: item.address || null,
              createdById: req.crmUser.id
            }
          });
          companyId = newComp.id;
        }
      }

      const primaryEmail = item.email || item.alternateEmail || null;
      const primaryPhone = item.phone || item.alternatePhone || null;

      const extraAddrRows = await prisma.$queryRawUnsafe(
        'SELECT "additional_addresses" AS "additionalAddressesRaw" FROM "crm_scanned_contacts" WHERE "id" = $1',
        item.id
      ).catch(() => []);
      const extraAddrs = parseExtraAddresses(extraAddrRows?.[0]?.additionalAddressesRaw);

      const combinedNotes = [
        item.notes || '',
        item.designation ? `Designation: ${item.designation}` : '',
        item.alternateEmail ? `Alternate Email: ${item.alternateEmail}` : '',
        item.alternatePhone ? `Alternate Phone: ${item.alternatePhone}` : '',
        item.website ? `Website: ${item.website}` : '',
        item.address ? `Address: ${item.address}` : '',
        ...extraAddrs.map((addr, idx) => `Address ${idx + 2}: ${addr}`)
      ]
        .filter(Boolean)
        .join('\n');

      let lead = null;
      let contact = null;

      if (target === 'lead') {
        if (item.linkedLeadId) {
          lead = await prisma.crmLead.findUnique({ where: { id: item.linkedLeadId } }).catch(() => null);
        }
        if (!lead && primaryEmail) {
          lead = await prisma.crmLead.findFirst({
            where: { email: { equals: primaryEmail, mode: 'insensitive' } }
          });
        }
        if (!lead) {
          lead = await prisma.crmLead.create({
            data: {
              name: item.name,
              company: item.company || null,
              companyId,
              email: primaryEmail,
              phone: primaryPhone,
              source: 'Visiting Card',
              sourceDetail: `Scanned from ${item.scannedFrom || 'Visiting Card'}`,
              stage: 'New',
              profileTier: req.body?.profileTier || 'Standard',
              requirement: req.body?.requirement || item.designation || null,
              notes: combinedNotes || null,
              createdById: req.crmUser.id
            }
          });
          await autoEnrollLeadInWorkflows(prisma, lead);
        }
      } else {
        if (item.linkedContactId) {
          contact = await prisma.crmContact.findUnique({ where: { id: item.linkedContactId } }).catch(() => null);
        }
        if (!contact && primaryEmail) {
          contact = await prisma.crmContact.findFirst({
            where: { email: { equals: primaryEmail, mode: 'insensitive' } }
          });
        }
        if (!contact) {
          contact = await prisma.crmContact.create({
            data: {
              name: item.name,
              email: primaryEmail,
              phone: primaryPhone,
              designation: item.designation || null,
              company: item.company || null,
              companyId,
              tags: 'Visiting Card',
              status: 'Subscribed',
              notes: combinedNotes || null,
              createdById: req.crmUser.id
            }
          });
        }
      }

      const updated = await prisma.crmScannedContact.update({
        where: { id: item.id },
        data: {
          status: target === 'lead' ? 'Added to Leads' : 'Added to Contacts',
          linkedLeadId: lead?.id || item.linkedLeadId || null,
          linkedContactId: contact?.id || item.linkedContactId || null
        }
      });

      res.json({ success: true, scannedContact: updated, lead, contact });
    } catch (err) {
      console.error('POST /api/crm/scanned-contacts/:id/promote error:', err);
      res.status(500).json({ error: err.message });
    }
  });
}

module.exports = { attachScannedContactsRoutes };
