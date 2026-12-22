function attachScannedContactsRoutes(
  router,
  prisma,
  { ensureContactForLead, ensureLeadForContact, autoEnrollLeadInWorkflows }
) {
  router.get('/scanned-contacts', async (req, res) => {
    try {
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
      res.json(items);
    } catch (err) {
      console.error('GET /api/crm/scanned-contacts error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/scanned-contacts', async (req, res) => {
    try {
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
          address: address ? String(address).trim() : null,
          rawText: rawText || null,
          scannedFrom: scannedFrom ? String(scannedFrom).trim() : 'Scanned Contacts',
          status: 'Pending',
          notes: notes ? String(notes).trim() : null,
          createdById: req.crmUser.id
        }
      });
      res.status(201).json(created);
    } catch (err) {
      console.error('POST /api/crm/scanned-contacts error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.put('/scanned-contacts/:id', async (req, res) => {
    try {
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
        notes,
        status
      } = req.body || {};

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
          ...(address !== undefined ? { address: address ? String(address).trim() : null } : {}),
          ...(notes !== undefined ? { notes: notes ? String(notes).trim() : null } : {}),
          ...(status !== undefined ? { status } : {})
        }
      });
      res.json(updated);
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

      const combinedNotes = [
        item.notes || '',
        item.designation ? `Designation: ${item.designation}` : '',
        item.alternateEmail ? `Alternate Email: ${item.alternateEmail}` : '',
        item.alternatePhone ? `Alternate Phone: ${item.alternatePhone}` : '',
        item.website ? `Website: ${item.website}` : '',
        item.address ? `Address: ${item.address}` : ''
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
        contact = await ensureContactForLead(prisma, lead, req.crmUser.id);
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
        lead = await ensureLeadForContact(prisma, contact, req.crmUser.id, autoEnrollLeadInWorkflows);
        if (lead && (!lead.source || lead.source === 'Website')) {
          lead = await prisma.crmLead
            .update({
              where: { id: lead.id },
              data: {
                source: 'Visiting Card',
                sourceDetail: `Scanned from ${item.scannedFrom || 'Visiting Card'}`
              }
            })
            .catch(() => lead);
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
