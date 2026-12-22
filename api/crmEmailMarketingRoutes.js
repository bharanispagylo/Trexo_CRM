const TRANSPARENT_GIF = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64'
);

const applyMergeTags = (str, ctx = {}) =>
  String(str || '')
    .replace(/\{\{\s*name\s*\}\}/gi, ctx.name || '')
    .replace(/\{\{\s*company\s*\}\}/gi, ctx.company || '')
    .replace(/\{\{\s*designation\s*\}\}/gi, ctx.designation || '')
    .replace(/\{\{\s*email\s*\}\}/gi, ctx.email || '');

const isLikelyHtml = (str = '') => /<[a-z][\s\S]*>/i.test(String(str));

const normalizeFilterValue = (val) => {
  const s = String(val || '').trim();
  return !s || s.toLowerCase() === 'all' ? '' : s.toLowerCase();
};

const parseTagsString = (tagsValue) => {
  if (Array.isArray(tagsValue)) return tagsValue.map((t) => String(t).trim()).filter(Boolean);
  return String(tagsValue || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
};

const STARTER_CAMPAIGN_TEMPLATES = [
  {
    name: 'Product Launch & Demo Campaign',
    category: 'Campaign',
    subject: 'Exclusive showcase for {{name}} at {{company}}',
    textBody:
      'Hi {{name}},\n\nWe are excited to share our newest capabilities tailored for growing teams like {{company}}.\n\nReply directly to this campaign email to book a personalized walkthrough for your team.\n\nBest regards,\nSpagylo Team',
    htmlBody:
      '<p>Hi <strong>{{name}}</strong>,</p><p>We are excited to share our newest capabilities tailored for growing teams like <strong>{{company}}</strong>.</p><p>Reply directly to this campaign email to book a personalized walkthrough for your team.</p><p>Best regards,<br/>Spagylo Team</p>'
  },
  {
    name: 'Promotional Offer & Segment Campaign',
    category: 'Campaign',
    subject: 'Special partnership plan for {{company}}',
    textBody:
      'Hi {{name}},\n\nFor a limited window, we are offering priority onboarding and custom pricing packages for {{company}}.\n\nLet us know your preferred time this week to review how this fits your goals.\n\nWarm regards,\nSpagylo Team',
    htmlBody:
      '<p>Hi <strong>{{name}}</strong>,</p><p>For a limited window, we are offering priority onboarding and custom pricing packages for <strong>{{company}}</strong>.</p><p>Let us know your preferred time this week to review how this fits your goals.</p><p>Warm regards,<br/>Spagylo Team</p>'
  }
];

const STARTER_TEMPLATES = [
  ...STARTER_CAMPAIGN_TEMPLATES,
  {
    name: 'Personalised Introduction',
    category: 'Outreach',
    subject: 'Quick introduction for {{name}} at {{company}}',
    textBody:
      'Hi {{name}},\n\nHope you are doing well.\n\nWe work with growing teams like {{company}} to streamline operations and accelerate delivery. Only your name and company change in this outreach—our core proposal stays concise and focused on results.\n\nWould you be open to a quick 15-minute walkthrough this week?\n\nBest regards,\nSpagylo Team',
    htmlBody:
      '<p>Hi <strong>{{name}}</strong>,</p><p>Hope you are doing well.</p><p>We work with growing teams like <strong>{{company}}</strong> to streamline operations and accelerate delivery. Would you be open to a quick 15-minute walkthrough this week?</p><p>Best regards,<br/>Spagylo Team</p>'
  },
  {
    name: 'Proposal & Cost Estimation Follow-Up',
    category: 'Sales Follow-Up',
    subject: 'Cost estimation & next steps for {{company}}',
    textBody:
      'Hi {{name}},\n\nThank you for sharing your requirements with us. We have prepared an estimated scope and timeline tailored for {{company}}.\n\nReply to this email or let us know a convenient time to review the quote together.\n\nWarm regards,\nSpagylo Team',
    htmlBody:
      '<p>Hi <strong>{{name}}</strong>,</p><p>Thank you for sharing your requirements with us. We have prepared an estimated scope and timeline tailored for <strong>{{company}}</strong>.</p><p>Reply to this email or let us know a convenient time to review the quote together.</p><p>Warm regards,<br/>Spagylo Team</p>'
  },
  {
    name: 'Product Update & Monthly Newsletter',
    category: 'Newsletter',
    subject: 'What is new this month for {{name}}',
    textBody:
      'Hi {{name}},\n\nHere are our latest product updates and client highlights for {{company}}:\n- Faster workflow automation & tracking\n- Dedicated team visibility & reporting\n- Improved onboarding experience\n\nReach out anytime if your team wants a custom demo.\n\nCheers,\nSpagylo Team',
    htmlBody:
      '<p>Hi <strong>{{name}}</strong>,</p><p>Here are our latest product updates and client highlights for <strong>{{company}}</strong>:</p><ul><li>Faster workflow automation &amp; tracking</li><li>Dedicated team visibility &amp; reporting</li><li>Improved onboarding experience</li></ul><p>Reach out anytime if your team wants a custom demo.</p><p>Cheers,<br/>Spagylo Team</p>'
  }
];

const parseCsvRows = (csvText) => {
  const lines = String(csvText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const splitCsvLine = (line) => {
    const out = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if ((ch === ',' || ch === '\t') && !inQuotes) {
        out.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    out.push(current.trim());
    return out;
  };

  const firstCells = splitCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z]/g, ''));
  const hasHeader = firstCells.some((h) => ['name', 'fullname', 'email', 'company', 'phone', 'designation'].includes(h));
  const headerMap = hasHeader ? firstCells : ['name', 'email', 'phone', 'company', 'designation', 'tags'];
  const startIdx = hasHeader ? 1 : 0;
  const rows = [];

  for (let i = startIdx; i < lines.length; i += 1) {
    const cells = splitCsvLine(lines[i]);
    if (cells.every((c) => !c)) continue;
    const obj = {};
    headerMap.forEach((key, idx) => {
      if (cells[idx] !== undefined) obj[key] = cells[idx];
    });
    const name = obj.name || obj.fullname || obj.contactname || (obj.email ? obj.email.split('@')[0] : '');
    const email = obj.email || obj.emailaddress || '';
    const phone = obj.phone || obj.phonenumber || obj.mobile || '';
    const company = obj.company || obj.companyname || obj.organization || '';
    const designation = obj.designation || obj.title || obj.role || '';
    const tagsRaw = obj.tags || '';
    if (!name && !email) continue;
    rows.push({
      name: String(name).trim() || String(email).trim(),
      email: email ? String(email).trim() : null,
      phone: phone ? String(phone).trim() : null,
      company: company ? String(company).trim() : null,
      designation: designation ? String(designation).trim() : null,
      tags: tagsRaw
        ? tagsRaw
            .split(/[;|]/)
            .map((t) => t.trim())
            .filter(Boolean)
            .join(', ')
        : null
    });
  }
  return rows;
};

async function evaluateSegmentMembers(prisma, segment) {
  const targetEntity = segment.targetEntity || 'Both';
  const profileTier = normalizeFilterValue(segment.profileTier);
  const keyword = (segment.requirementKeyword || '').trim().toLowerCase();
  const stageFilter = normalizeFilterValue(segment.stageFilter);
  const sourceFilter = normalizeFilterValue(segment.sourceFilter);
  const tagFilter = normalizeFilterValue(segment.tagFilter);

  const members = [];
  const seenLeadIds = new Set();
  const seenEmails = new Set();

  if (targetEntity === 'Both' || targetEntity === 'Leads') {
    const leads = await prisma.crmLead.findMany({
      include: { companyRef: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' }
    });
    leads.forEach((l) => {
      if (profileTier && (l.profileTier || 'Standard').toLowerCase() !== profileTier) return;
      if (stageFilter && (l.stage || '').toLowerCase() !== stageFilter) return;
      if (sourceFilter && (l.source || '').toLowerCase() !== sourceFilter) return;
      if (keyword) {
        const hay = `${l.requirement || ''} ${l.notes || ''} ${l.opportunityNotes || ''} ${l.company || ''} ${l.name || ''}`.toLowerCase();
        if (!hay.includes(keyword)) return;
      }
      if (tagFilter) {
        const hay = `${l.profileTier || ''} ${l.requirement || ''}`.toLowerCase();
        if (!hay.includes(tagFilter)) return;
      }
      seenLeadIds.add(l.id);
      if (l.email) seenEmails.add(String(l.email).trim().toLowerCase());
      members.push({
        entityType: 'Lead',
        id: l.id,
        name: l.name,
        email: l.email,
        phone: l.phone,
        company: l.companyRef?.name || l.company || '',
        companyId: l.companyId || null,
        profileTier: l.profileTier || 'Standard',
        requirement: l.requirement || l.notes || '',
        stage: l.stage,
        source: l.source,
        isOpportunity: Boolean(l.isOpportunity),
        estimatedValue: l.estimatedValue,
        currency: l.currency || 'INR'
      });
    });
  }

  if (targetEntity === 'Both' || targetEntity === 'Contacts') {
    const contacts = await prisma.crmContact.findMany({
      include: { companyRef: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' }
    });
    contacts.forEach((c) => {
      if (c.status === 'Unsubscribed') return;
      if (targetEntity === 'Both') {
        if (c.sourceLeadId && seenLeadIds.has(c.sourceLeadId)) return;
        if (c.email && seenEmails.has(String(c.email).trim().toLowerCase())) return;
      }
      const tags = parseTagsString(c.tags);
      if (profileTier && profileTier !== 'standard') {
        const matchesTagTier = tags.some((t) => t.toLowerCase() === profileTier);
        const matchesDesignation = (c.designation || '').toLowerCase().includes(profileTier);
        if (!matchesTagTier && !matchesDesignation) return;
      }
      if (tagFilter && !tags.some((t) => t.toLowerCase().includes(tagFilter))) return;
      if (keyword) {
        const hay = `${c.designation || ''} ${c.notes || ''} ${c.company || ''} ${c.name || ''} ${tags.join(' ')}`.toLowerCase();
        if (!hay.includes(keyword)) return;
      }
      if (stageFilter && targetEntity === 'Contacts') return;
      members.push({
        entityType: 'Contact',
        id: c.id,
        name: c.name,
        email: c.email,
        phone: c.phone,
        company: c.companyRef?.name || c.company || '',
        companyId: c.companyId || null,
        designation: c.designation || '',
        tags
      });
    });
  }

  return members;
}

const handleCampaignOpenPixel = (prisma) => async (req, res) => {
  try {
    const eventId = req.params.eventId;
    if (eventId) {
      const ev = await prisma.crmCampaignEvent.findUnique({ where: { id: String(eventId) } });
      if (ev && ev.eventType !== 'Opened') {
        await prisma.$transaction([
          prisma.crmCampaignEvent.update({
            where: { id: ev.id },
            data: { eventType: 'Opened', details: `Opened at ${new Date().toISOString()}` }
          }),
          prisma.crmCampaign.update({
            where: { id: ev.campaignId },
            data: { openedCount: { increment: 1 } }
          })
        ]);
      }
    }
  } catch (e) {
    // Always return pixel cleanly
  }
  res.set({
    'Content-Type': 'image/gif',
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    Pragma: 'no-cache',
    Expires: '0'
  });
  res.send(TRANSPARENT_GIF);
};

const {
  SCANNED_LIST_NAME,
  isScannedEmailList,
  ensureScannedEmailList,
  fetchScannedListSubscribers,
  getScannedFlaggedListIds
} = require('./crmScannedListHelper');

function attachEmailMarketingRoutes(router, prisma, { sendCrmEmail, getUserName, onContactSynced }) {
  // ── Contacts CSV/Bulk Import into central Contacts DB ─────────────────────
  router.post('/contacts/import-csv', async (req, res) => {
    try {
      const { csvText, rows: providedRows, listId } = req.body || {};
      const parsed = Array.isArray(providedRows) ? providedRows : parseCsvRows(csvText);
      if (!parsed || parsed.length === 0) {
        return res.status(400).json({ error: 'No valid contact rows found in CSV input' });
      }

      let createdCount = 0;
      let updatedCount = 0;
      const savedContactIds = [];

      for (const row of parsed) {
        let existing = null;
        if (row.email) {
          existing = await prisma.crmContact.findFirst({
            where: { email: { equals: row.email, mode: 'insensitive' } }
          });
        }
        if (existing) {
          const updated = await prisma.crmContact.update({
            where: { id: existing.id },
            data: {
              name: row.name || existing.name,
              phone: row.phone || existing.phone,
              company: row.company || existing.company,
              designation: row.designation || existing.designation
            }
          });
          if (typeof onContactSynced === 'function') await onContactSynced(updated, req.crmUser.id);
          savedContactIds.push(updated.id);
          updatedCount += 1;
        } else {
          const created = await prisma.crmContact.create({
            data: {
              name: row.name,
              email: row.email || null,
              phone: row.phone || null,
              company: row.company || null,
              designation: row.designation || null,
              tags: row.tags || null,
              status: 'Subscribed',
              createdById: req.crmUser.id
            }
          });
          if (typeof onContactSynced === 'function') await onContactSynced(created, req.crmUser.id);
          savedContactIds.push(created.id);
          createdCount += 1;
        }
      }

      let addedToList = 0;
      if (listId && savedContactIds.length > 0) {
        const scannedIds = await getScannedFlaggedListIds(prisma);
        if (!scannedIds.has(String(listId))) {
          for (const cid of savedContactIds) {
            try {
              await prisma.crmEmailListMember.upsert({
                where: { listId_contactId: { listId: String(listId), contactId: cid } },
                update: { status: 'Subscribed' },
                create: { listId: String(listId), contactId: cid, status: 'Subscribed' }
              });
              addedToList += 1;
            } catch (e) {
              // ignore
            }
          }
        }
      }

      res.status(201).json({
        success: true,
        totalProcessed: parsed.length,
        createdCount,
        updatedCount,
        addedToList
      });
    } catch (err) {
      console.error('POST /api/crm/contacts/import-csv error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // ── Email Lists / Audiences ───────────────────────────────────────────────
  router.get('/lists', async (req, res) => {
    try {
      const [lists, scannedIds] = await Promise.all([
        prisma.crmEmailList.findMany({
          orderBy: { createdAt: 'desc' },
          include: {
            members: {
              include: {
                contactRef: {
                  include: { companyRef: { select: { id: true, name: true } } }
                }
              },
              orderBy: { addedAt: 'desc' }
            }
          }
        }),
        getScannedFlaggedListIds(prisma)
      ]);
      const enriched = await Promise.all(
        lists.map(async (list) => {
          if (scannedIds.has(list.id) || isScannedEmailList(list)) {
            const scannedMembers = await fetchScannedListSubscribers(prisma, { listId: list.id });
            return { ...list, isScannedList: true, members: scannedMembers };
          }
          return { ...list, isScannedList: false };
        })
      );
      enriched.sort((a, b) => (a.isScannedList === b.isScannedList ? 0 : a.isScannedList ? -1 : 1));
      res.json(enriched);
    } catch (err) {
      console.error('GET /api/crm/lists error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/lists', async (req, res) => {
    try {
      const { name, description, contactIds } = req.body || {};
      if (!name || !String(name).trim()) {
        return res.status(400).json({ error: 'List name is required' });
      }
      if (String(name).trim().toLowerCase() === SCANNED_LIST_NAME.toLowerCase()) {
        const scannedList = await ensureScannedEmailList(prisma);
        return res.json({ ...scannedList, isScannedList: true });
      }
      const created = await prisma.crmEmailList.create({
        data: {
          name: String(name).trim(),
          description: description ? String(description).trim() : null,
          ...(Array.isArray(contactIds) && contactIds.length > 0
            ? {
                members: {
                  create: contactIds.map((cid) => ({ contactId: String(cid), status: 'Subscribed' }))
                }
              }
            : {})
        },
        include: { members: { include: { contactRef: true } } }
      });
      res.status(201).json(created);
    } catch (err) {
      console.error('POST /api/crm/lists error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.put('/lists/:id', async (req, res) => {
    try {
      const { name, description } = req.body || {};
      const existing = await prisma.crmEmailList.findUnique({ where: { id: req.params.id } });
      if (!existing) return res.status(404).json({ error: 'Email list not found' });
      const updated = await prisma.crmEmailList.update({
        where: { id: req.params.id },
        data: {
          ...(name !== undefined ? { name: String(name).trim() } : {}),
          ...(description !== undefined ? { description: description ? String(description).trim() : null } : {})
        },
        include: { members: { include: { contactRef: true } } }
      });
      res.json(updated);
    } catch (err) {
      console.error('PUT /api/crm/lists/:id error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.delete('/lists/:id', async (req, res) => {
    try {
      const scannedIds = await getScannedFlaggedListIds(prisma);
      if (scannedIds.has(req.params.id)) {
        await prisma.$executeRawUnsafe('UPDATE "crm_scanned_contacts" SET "in_scanned_list" = FALSE');
      }
      await prisma.crmEmailList.delete({ where: { id: req.params.id } });
      res.json({ success: true });
    } catch (err) {
      console.error('DELETE /api/crm/lists/:id error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/lists/:id/members', async (req, res) => {
    try {
      const targetList = await prisma.crmEmailList.findUnique({ where: { id: req.params.id } });
      if (!targetList) return res.status(404).json({ error: 'Email list not found' });
      const scannedIds = await getScannedFlaggedListIds(prisma);
      if (scannedIds.has(targetList.id) || isScannedEmailList(targetList)) {
        return res.status(400).json({ error: `"${targetList.name}" only holds scanned visiting cards.` });
      }
      const { contactId, contactIds } = req.body || {};
      const ids = Array.isArray(contactIds)
        ? contactIds.map(String)
        : contactId
          ? [String(contactId)]
          : [];
      if (ids.length === 0) {
        return res.status(400).json({ error: 'At least one contactId is required' });
      }
      for (const cid of ids) {
        await prisma.crmEmailListMember.upsert({
          where: { listId_contactId: { listId: req.params.id, contactId: cid } },
          update: { status: 'Subscribed' },
          create: { listId: req.params.id, contactId: cid, status: 'Subscribed' }
        });
      }
      const updated = await prisma.crmEmailList.findUnique({
        where: { id: req.params.id },
        include: { members: { include: { contactRef: true } } }
      });
      res.json(updated);
    } catch (err) {
      console.error('POST /api/crm/lists/:id/members error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.put('/lists/:id/members/:contactId', async (req, res) => {
    try {
      const { status } = req.body || {};
      const nextStatus = status === 'Unsubscribed' ? 'Unsubscribed' : 'Subscribed';
      const scannedIds = await getScannedFlaggedListIds(prisma);
      if (scannedIds.has(req.params.id)) {
        await prisma.$executeRawUnsafe(
          'UPDATE "crm_scanned_contacts" SET "list_status" = $1 WHERE "id" = $2',
          nextStatus,
          req.params.contactId
        );
        return res.json({ id: `scanned_${req.params.contactId}`, listId: req.params.id, contactId: req.params.contactId, status: nextStatus });
      }
      const updated = await prisma.crmEmailListMember.update({
        where: { listId_contactId: { listId: req.params.id, contactId: req.params.contactId } },
        data: { status: nextStatus }
      });
      res.json(updated);
    } catch (err) {
      console.error('PUT /api/crm/lists/:id/members/:contactId error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.delete('/lists/:id/members/:contactId', async (req, res) => {
    try {
      const scannedIds = await getScannedFlaggedListIds(prisma);
      if (scannedIds.has(req.params.id)) {
        await prisma.$executeRawUnsafe(
          'UPDATE "crm_scanned_contacts" SET "in_scanned_list" = FALSE WHERE "id" = $1',
          req.params.contactId
        );
        return res.json({ success: true });
      }
      await prisma.crmEmailListMember.delete({
        where: { listId_contactId: { listId: req.params.id, contactId: req.params.contactId } }
      });
      res.json({ success: true });
    } catch (err) {
      console.error('DELETE /api/crm/lists/:id/members/:contactId error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // ── Audience Segments ─────────────────────────────────────────────────────
  router.get('/segments', async (req, res) => {
    try {
      let segments = await prisma.crmSegment.findMany({ orderBy: { createdAt: 'desc' } });
      if (segments.length === 0) {
        await prisma.crmSegment.createMany({
          data: [
            {
              name: 'High Profile Leads',
              description: 'Priority high-value prospects & enterprise leads',
              targetEntity: 'Leads',
              profileTier: 'High Profile'
            },
            {
              name: 'Website Inbound Leads',
              description: 'Website inquiries ready for automated outreach',
              targetEntity: 'Leads',
              sourceFilter: 'Website'
            }
          ]
        });
        segments = await prisma.crmSegment.findMany({ orderBy: { createdAt: 'desc' } });
      }

      const enriched = await Promise.all(
        segments.map(async (seg) => {
          const members = await evaluateSegmentMembers(prisma, seg);
          return {
            ...seg,
            profileTier: seg.profileTier === 'All' ? '' : seg.profileTier,
            stageFilter: seg.stageFilter === 'All' ? '' : seg.stageFilter,
            sourceFilter: seg.sourceFilter === 'All' ? '' : seg.sourceFilter,
            tagFilter: seg.tagFilter === 'All' ? '' : seg.tagFilter,
            matchCount: members.length,
            emailableCount: members.filter((m) => m.email).length
          };
        })
      );
      res.json(enriched);
    } catch (err) {
      console.error('GET /api/crm/segments error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/segments', async (req, res) => {
    try {
      const { name, description, targetEntity, profileTier, requirementKeyword, stageFilter, sourceFilter, tagFilter } = req.body || {};
      if (!name || !String(name).trim()) {
        return res.status(400).json({ error: 'Segment name is required' });
      }
      const created = await prisma.crmSegment.create({
        data: {
          name: String(name).trim(),
          description: description ? String(description).trim() : null,
          targetEntity: targetEntity || 'Both',
          profileTier: profileTier || 'All',
          requirementKeyword: requirementKeyword ? String(requirementKeyword).trim() : null,
          stageFilter: stageFilter || 'All',
          sourceFilter: sourceFilter || 'All',
          tagFilter: tagFilter ? String(tagFilter).trim() : 'All'
        }
      });
      const members = await evaluateSegmentMembers(prisma, created);
      res.status(201).json({
        ...created,
        profileTier: created.profileTier === 'All' ? '' : created.profileTier,
        stageFilter: created.stageFilter === 'All' ? '' : created.stageFilter,
        sourceFilter: created.sourceFilter === 'All' ? '' : created.sourceFilter,
        tagFilter: created.tagFilter === 'All' ? '' : created.tagFilter,
        matchCount: members.length,
        emailableCount: members.filter((m) => m.email).length
      });
    } catch (err) {
      console.error('POST /api/crm/segments error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.put('/segments/:id', async (req, res) => {
    try {
      const { name, description, targetEntity, profileTier, requirementKeyword, stageFilter, sourceFilter, tagFilter } = req.body || {};
      const updated = await prisma.crmSegment.update({
        where: { id: req.params.id },
        data: {
          ...(name !== undefined ? { name: String(name).trim() } : {}),
          ...(description !== undefined ? { description: description ? String(description).trim() : null } : {}),
          ...(targetEntity !== undefined ? { targetEntity: targetEntity || 'Both' } : {}),
          ...(profileTier !== undefined ? { profileTier: profileTier || 'All' } : {}),
          ...(requirementKeyword !== undefined ? { requirementKeyword: requirementKeyword ? String(requirementKeyword).trim() : null } : {}),
          ...(stageFilter !== undefined ? { stageFilter: stageFilter || 'All' } : {}),
          ...(sourceFilter !== undefined ? { sourceFilter: sourceFilter || 'All' } : {}),
          ...(tagFilter !== undefined ? { tagFilter: tagFilter ? String(tagFilter).trim() : 'All' } : {})
        }
      });
      const members = await evaluateSegmentMembers(prisma, updated);
      res.json({
        ...updated,
        profileTier: updated.profileTier === 'All' ? '' : updated.profileTier,
        stageFilter: updated.stageFilter === 'All' ? '' : updated.stageFilter,
        sourceFilter: updated.sourceFilter === 'All' ? '' : updated.sourceFilter,
        tagFilter: updated.tagFilter === 'All' ? '' : updated.tagFilter,
        matchCount: members.length,
        emailableCount: members.filter((m) => m.email).length
      });
    } catch (err) {
      console.error('PUT /api/crm/segments/:id error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.delete('/segments/:id', async (req, res) => {
    try {
      await prisma.crmSegment.delete({ where: { id: req.params.id } });
      res.json({ success: true });
    } catch (err) {
      console.error('DELETE /api/crm/segments/:id error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.get('/segments/:id/members', async (req, res) => {
    try {
      const segment = await prisma.crmSegment.findUnique({ where: { id: req.params.id } });
      if (!segment) return res.status(404).json({ error: 'Segment not found' });
      const members = await evaluateSegmentMembers(prisma, segment);
      res.json({ segment, members });
    } catch (err) {
      console.error('GET /api/crm/segments/:id/members error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // ── Reusable Email Templates ──────────────────────────────────────────────
  router.get('/templates', async (req, res) => {
    try {
      let templates = await prisma.crmEmailTemplate.findMany({ orderBy: { createdAt: 'desc' } });
      if (templates.length === 0) {
        await prisma.crmEmailTemplate.createMany({ data: STARTER_TEMPLATES });
        templates = await prisma.crmEmailTemplate.findMany({ orderBy: { createdAt: 'desc' } });
      } else if (!templates.some((t) => (t.category || '').toLowerCase() === 'campaign')) {
        await prisma.crmEmailTemplate.createMany({ data: STARTER_CAMPAIGN_TEMPLATES });
        templates = await prisma.crmEmailTemplate.findMany({ orderBy: { createdAt: 'desc' } });
      }
      res.json(templates);
    } catch (err) {
      console.error('GET /api/crm/templates error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/templates', async (req, res) => {
    try {
      const { name, category, subject, htmlBody, textBody, blocksJson } = req.body || {};
      if (!name || !String(name).trim() || !subject || !String(subject).trim()) {
        return res.status(400).json({ error: 'Template name and subject are required' });
      }
      const created = await prisma.crmEmailTemplate.create({
        data: {
          name: String(name).trim(),
          category: category || 'General',
          subject: String(subject).trim(),
          htmlBody: htmlBody || `<p>${String(textBody || '').replace(/\n/g, '<br/>')}</p>`,
          textBody: textBody || '',
          blocksJson: blocksJson || null
        }
      });
      res.status(201).json(created);
    } catch (err) {
      console.error('POST /api/crm/templates error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.put('/templates/:id', async (req, res) => {
    try {
      const { name, category, subject, htmlBody, textBody, blocksJson } = req.body || {};
      const updated = await prisma.crmEmailTemplate.update({
        where: { id: req.params.id },
        data: {
          ...(name !== undefined ? { name: String(name).trim() } : {}),
          ...(category !== undefined ? { category } : {}),
          ...(subject !== undefined ? { subject: String(subject).trim() } : {}),
          ...(htmlBody !== undefined ? { htmlBody } : {}),
          ...(textBody !== undefined ? { textBody } : {}),
          ...(blocksJson !== undefined ? { blocksJson } : {})
        }
      });
      res.json(updated);
    } catch (err) {
      console.error('PUT /api/crm/templates/:id error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.delete('/templates/:id', async (req, res) => {
    try {
      await prisma.crmEmailTemplate.delete({ where: { id: req.params.id } });
      res.json({ success: true });
    } catch (err) {
      console.error('DELETE /api/crm/templates/:id error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/templates/:id/test', async (req, res) => {
    try {
      const { to, sampleName, sampleCompany } = req.body || {};
      if (!to || !String(to).trim()) {
        return res.status(400).json({ error: 'Test recipient email is required' });
      }
      const template = await prisma.crmEmailTemplate.findUnique({ where: { id: req.params.id } });
      if (!template) return res.status(404).json({ error: 'Template not found' });

      const settings = await prisma.crmSetting.findUnique({ where: { id: 'default' } }).catch(() => null);
      const ctx = {
        name: sampleName || 'Alex Johnson',
        company: sampleCompany || 'Acme Corp',
        designation: 'Decision Maker',
        email: String(to).trim()
      };
      const subj = `[Test] ${applyMergeTags(template.subject, ctx)}`;
      const rawBody = template.htmlBody && template.htmlBody.trim() ? template.htmlBody : template.textBody;
      const merged = applyMergeTags(rawBody, ctx);
      const mergedText = template.textBody && template.textBody.trim()
        ? applyMergeTags(template.textBody, ctx)
        : '';

      await sendCrmEmail({
        to: String(to).trim(),
        subject: subj,
        ...(isLikelyHtml(merged)
          ? { bodyHtml: merged, ...(mergedText ? { bodyText: mergedText } : {}) }
          : { bodyText: merged }),
        fromName: settings?.smtpFromName || settings?.companyName || getUserName(req.crmUser),
        fromEmail: settings?.smtpFromEmail || req.crmUser.email,
        replyTo: req.crmUser.email,
        companyName: settings?.companyName || 'Spagylo CRM',
        brandColor: settings?.brandColor || '#2563eb'
      });

      res.json({ success: true, sentTo: String(to).trim() });
    } catch (err) {
      console.error('POST /api/crm/templates/:id/test error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // ── Email Campaigns ───────────────────────────────────────────────────────
  router.get('/campaigns', async (req, res) => {
    try {
      const campaigns = await prisma.crmCampaign.findMany({
        orderBy: { createdAt: 'desc' },
        include: {
          templateRef: { select: { id: true, name: true, subject: true } },
          listRef: { select: { id: true, name: true } },
          segmentRef: { select: { id: true, name: true } }
        }
      });
      res.json(campaigns);
    } catch (err) {
      console.error('GET /api/crm/campaigns error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/campaigns', async (req, res) => {
    try {
      const {
        name,
        subject,
        targetType,
        audienceType,
        listId,
        segmentId,
        templateId,
        htmlBody,
        textBody
      } = req.body || {};
      if (!name || !String(name).trim() || !subject || !String(subject).trim()) {
        return res.status(400).json({ error: 'Campaign name and subject are required' });
      }
      const resolvedTargetType = targetType || audienceType || 'all_contacts';

      // If custom body passed without a saved template, create a clean template behind the scenes or attach to chosen templateId
      let resolvedTemplateId = templateId || null;
      if (!resolvedTemplateId && (textBody || htmlBody)) {
        const inlineTpl = await prisma.crmEmailTemplate.create({
          data: {
            name: `${String(name).trim()} Content`,
            category: 'Campaign',
            subject: String(subject).trim(),
            htmlBody: htmlBody || `<p>${String(textBody || '').replace(/\n/g, '<br/>')}</p>`,
            textBody: textBody || ''
          }
        });
        resolvedTemplateId = inlineTpl.id;
      }

      const created = await prisma.crmCampaign.create({
        data: {
          name: String(name).trim(),
          subject: String(subject).trim(),
          targetType: resolvedTargetType,
          listId: resolvedTargetType === 'list' ? listId || null : null,
          segmentId: resolvedTargetType === 'segment' ? segmentId || null : null,
          templateId: resolvedTemplateId,
          status: 'Draft',
          createdById: req.crmUser.id
        },
        include: {
          templateRef: { select: { id: true, name: true } },
          listRef: { select: { id: true, name: true } },
          segmentRef: { select: { id: true, name: true } }
        }
      });
      res.status(201).json(created);
    } catch (err) {
      console.error('POST /api/crm/campaigns error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.put('/campaigns/:id', async (req, res) => {
    try {
      const { name, subject, targetType, audienceType, listId, segmentId, templateId, status } = req.body || {};
      const resolvedTargetType = targetType !== undefined ? targetType : audienceType;
      const updated = await prisma.crmCampaign.update({
        where: { id: req.params.id },
        data: {
          ...(name !== undefined ? { name: String(name).trim() } : {}),
          ...(subject !== undefined ? { subject: String(subject).trim() } : {}),
          ...(resolvedTargetType !== undefined ? { targetType: resolvedTargetType } : {}),
          ...(listId !== undefined ? { listId: listId || null } : {}),
          ...(segmentId !== undefined ? { segmentId: segmentId || null } : {}),
          ...(templateId !== undefined ? { templateId: templateId || null } : {}),
          ...(status !== undefined ? { status } : {})
        }
      });
      res.json(updated);
    } catch (err) {
      console.error('PUT /api/crm/campaigns/:id error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.delete('/campaigns/:id', async (req, res) => {
    try {
      await prisma.crmCampaign.delete({ where: { id: req.params.id } });
      res.json({ success: true });
    } catch (err) {
      console.error('DELETE /api/crm/campaigns/:id error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/campaigns/:id/send', async (req, res) => {
    try {
      const campaign = await prisma.crmCampaign.findUnique({
        where: { id: req.params.id },
        include: { templateRef: true }
      });
      if (!campaign) return res.status(404).json({ error: 'Campaign not found' });

      const recipientMap = new Map();
      const pushRecipient = (r) => {
        if (!r || !r.email) return;
        const key = String(r.email).trim().toLowerCase();
        if (!key || recipientMap.has(key)) return;
        recipientMap.set(key, {
          email: String(r.email).trim(),
          name: r.name || String(r.email).trim(),
          company: r.company || '',
          designation: r.designation || '',
          contactId: r.contactId || null,
          leadId: r.leadId || null,
          companyId: r.companyId || null
        });
      };

      if (campaign.targetType === 'segment' && campaign.segmentId) {
        const segment = await prisma.crmSegment.findUnique({ where: { id: campaign.segmentId } });
        if (!segment) return res.status(404).json({ error: 'Target segment not found' });
        const members = await evaluateSegmentMembers(prisma, segment);
        members.forEach((m) =>
          pushRecipient({
            email: m.email,
            name: m.name,
            company: m.company,
            designation: m.designation,
            contactId: m.entityType === 'Contact' ? m.id : null,
            leadId: m.entityType === 'Lead' ? m.id : null,
            companyId: m.companyId
          })
        );
      } else if (campaign.targetType === 'list' && campaign.listId) {
        const [targetList, scannedIds] = await Promise.all([
          prisma.crmEmailList.findUnique({ where: { id: campaign.listId } }),
          getScannedFlaggedListIds(prisma)
        ]);
        if (targetList && (scannedIds.has(targetList.id) || isScannedEmailList(targetList))) {
          const scannedMembers = await fetchScannedListSubscribers(prisma, {
            listId: targetList.id,
            subscribedOnly: true
          });
          scannedMembers.forEach((m) => {
            const c = m.contactRef;
            if (!c?.email) return;
            pushRecipient({
              email: c.email,
              name: c.name,
              company: c.company || '',
              designation: c.designation || '',
              contactId: null,
              leadId: null,
              companyId: null
            });
          });
        } else {
          const members = await prisma.crmEmailListMember.findMany({
            where: { listId: campaign.listId, status: 'Subscribed' },
            include: { contactRef: { include: { companyRef: { select: { name: true } } } } }
          });
          members.forEach((m) => {
            const c = m.contactRef;
            if (!c || c.status === 'Unsubscribed') return;
            pushRecipient({
              email: c.email,
              name: c.name,
              company: c.companyRef?.name || c.company || '',
              designation: c.designation || '',
              contactId: c.id,
              companyId: c.companyId
            });
          });
        }
      } else {
        const contacts = await prisma.crmContact.findMany({
          where: { status: 'Subscribed', email: { not: null } },
          include: { companyRef: { select: { name: true } } }
        });
        contacts.forEach((c) =>
          pushRecipient({
            email: c.email,
            name: c.name,
            company: c.companyRef?.name || c.company || '',
            designation: c.designation || '',
            contactId: c.id,
            companyId: c.companyId
          })
        );
      }

      const recipients = Array.from(recipientMap.values());
      if (recipients.length === 0) {
        return res.status(400).json({ error: 'No eligible subscribed recipients with email addresses found for this audience.' });
      }

      const settings = await prisma.crmSetting.findUnique({ where: { id: 'default' } }).catch(() => null);
      const rawSubject = campaign.subject || campaign.templateRef?.subject || 'Update from Spagylo';
      const rawBody =
        (req.body?.htmlBody && String(req.body.htmlBody).trim()) ||
        (req.body?.textBody && String(req.body.textBody).trim()) ||
        (campaign.templateRef?.htmlBody && campaign.templateRef.htmlBody.trim()) ||
        campaign.templateRef?.textBody ||
        `<p>${rawSubject}</p>`;

      const publicBaseUrl = process.env.PUBLIC_API_URL || '';
      let sentCount = 0;
      let failedCount = 0;
      const errors = [];

      for (const recipient of recipients) {
        const personalizedSubject = applyMergeTags(rawSubject, recipient);
        const personalizedBody = applyMergeTags(rawBody, recipient);
        const ev = await prisma.crmCampaignEvent.create({
          data: {
            campaignId: campaign.id,
            contactId: recipient.contactId,
            leadId: recipient.leadId,
            recipientEmail: recipient.email,
            recipientName: recipient.name,
            eventType: 'Sending'
          }
        });

        try {
          const pixelHtml =
            publicBaseUrl && !publicBaseUrl.includes('localhost')
              ? `<img src="${publicBaseUrl.replace(/\/$/, '')}/api/crm-track/open/${ev.id}" width="1" height="1" alt="" style="display:none;" />`
              : '';
          const injectTrackingPixel = (htmlStr) => {
            if (!pixelHtml) return htmlStr;
            if (/<\/body>/i.test(htmlStr)) return htmlStr.replace(/<\/body>/i, `${pixelHtml}</body>`);
            if (/<\/html>/i.test(htmlStr)) return htmlStr.replace(/<\/html>/i, `${pixelHtml}</html>`);
            return `${htmlStr}${pixelHtml}`;
          };
          const fallbackPlainText = campaign.templateRef?.textBody
            ? applyMergeTags(campaign.templateRef.textBody, recipient)
            : '';
          const payload = isLikelyHtml(personalizedBody)
            ? {
                bodyHtml: injectTrackingPixel(personalizedBody),
                ...(fallbackPlainText ? { bodyText: fallbackPlainText } : {})
              }
            : { bodyText: personalizedBody };

          await sendCrmEmail({
            to: recipient.email,
            subject: personalizedSubject,
            ...payload,
            fromName: settings?.smtpFromName || settings?.companyName || getUserName(req.crmUser),
            fromEmail: settings?.smtpFromEmail || req.crmUser.email,
            replyTo: req.crmUser.email,
            companyName: settings?.companyName || 'Spagylo CRM',
            brandColor: settings?.brandColor || '#2563eb'
          });

          await prisma.crmCampaignEvent.update({
            where: { id: ev.id },
            data: { eventType: 'Sent', details: 'Delivered via AWS SES' }
          });

          await prisma.crmActivity.create({
            data: {
              type: 'Email',
              subject: `[Campaign: ${campaign.name}] ${personalizedSubject}`,
              description: `Sent campaign email to ${recipient.email}`,
              contactId: recipient.contactId,
              leadId: recipient.leadId,
              companyId: recipient.companyId,
              ownerId: req.crmUser.id,
              createdBy: getUserName(req.crmUser),
              completed: true,
              completedAt: new Date()
            }
          });
          sentCount += 1;
        } catch (sendErr) {
          failedCount += 1;
          errors.push({ email: recipient.email, error: sendErr.message });
          await prisma.crmCampaignEvent.update({
            where: { id: ev.id },
            data: { eventType: 'Failed', details: sendErr.message }
          });
        }
      }

      const updatedCampaign = await prisma.crmCampaign.update({
        where: { id: campaign.id },
        data: {
          status: sentCount > 0 ? 'Sent' : 'Failed',
          sentAt: sentCount > 0 ? new Date() : campaign.sentAt,
          totalRecipients: { increment: recipients.length },
          sentCount: { increment: sentCount },
          failedCount: { increment: failedCount }
        }
      });

      if (sentCount === 0) {
        return res.status(500).json({
          error: errors[0]?.error || 'All campaign emails failed to send',
          campaign: updatedCampaign,
          errors
        });
      }

      res.json({
        success: true,
        campaign: updatedCampaign,
        sentCount,
        failedCount,
        errors
      });
    } catch (err) {
      console.error('POST /api/crm/campaigns/:id/send error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // ── Campaign Analytics & Reports ──────────────────────────────────────────
  router.get('/campaign-reports', async (req, res) => {
    try {
      const [campaigns, recentEvents] = await Promise.all([
        prisma.crmCampaign.findMany({
          orderBy: { createdAt: 'desc' },
          include: {
            listRef: { select: { id: true, name: true } },
            segmentRef: { select: { id: true, name: true } },
            templateRef: { select: { id: true, name: true } }
          }
        }),
        prisma.crmCampaignEvent.findMany({
          take: 50,
          orderBy: { createdAt: 'desc' },
          include: { campaignRef: { select: { id: true, name: true } } }
        })
      ]);

      const totals = campaigns.reduce(
        (acc, c) => {
          acc.totalCampaigns += 1;
          if (c.status === 'Sent') acc.sentCampaigns += 1;
          acc.totalRecipients += c.totalRecipients || 0;
          acc.totalSent += c.sentCount || 0;
          acc.totalFailed += c.failedCount || 0;
          acc.totalOpened += c.openedCount || 0;
          acc.totalClicked += c.clickedCount || 0;
          return acc;
        },
        {
          totalCampaigns: 0,
          sentCampaigns: 0,
          totalRecipients: 0,
          totalSent: 0,
          totalFailed: 0,
          totalOpened: 0,
          totalClicked: 0
        }
      );

      res.json({
        summary: {
          ...totals,
          deliveryRate:
            totals.totalRecipients > 0
              ? Math.round((totals.totalSent / totals.totalRecipients) * 100)
              : 0,
          openRate:
            totals.totalSent > 0 ? Math.round((totals.totalOpened / totals.totalSent) * 100) : 0
        },
        campaigns,
        recentEvents
      });
    } catch (err) {
      console.error('GET /api/crm/campaign-reports error:', err);
      res.status(500).json({ error: err.message });
    }
  });
}

module.exports = {
  applyMergeTags,
  isLikelyHtml,
  attachEmailMarketingRoutes,
  handleCampaignOpenPixel
};
