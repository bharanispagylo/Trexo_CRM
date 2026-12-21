const express = require('express');

const DEFAULT_LEAD_STAGES = ['New', 'Contacted', 'Qualified', 'Proposal Sent', 'Converted', 'Lost'];
const DEFAULT_LEAD_SOURCES = ['Website', 'Facebook', 'Google', 'Referral', 'LinkedIn', 'Email', 'Other'];
const DEFAULT_CONTACT_TAGS = ['VIP', 'Newsletter', 'Customer', 'Partner', 'Hot'];

const SAFE_USER_SELECT = {
  id: true,
  fullName: true,
  firstName: true,
  lastName: true,
  email: true,
  role: true,
  empId: true
};

const toSlugKey = (label) =>
  String(label || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || `field_${Date.now()}`;

const getUserName = (u) => {
  if (!u) return 'Admin';
  return u.fullName || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email || 'Admin';
};

async function ensureCrmTables(prisma) {
  try {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "crm_companies" (
        "id" TEXT NOT NULL,
        "name" TEXT NOT NULL,
        "industry" TEXT,
        "website" TEXT,
        "phone" TEXT,
        "email" TEXT,
        "address" TEXT,
        "city" TEXT,
        "country" TEXT,
        "size" TEXT,
        "notes" TEXT,
        "custom_fields" JSONB,
        "created_by_id" TEXT,
        "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "crm_companies_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_crm_companies_name" ON "crm_companies"("name");');

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "crm_leads" (
        "id" TEXT NOT NULL,
        "name" TEXT NOT NULL,
        "company" TEXT,
        "company_id" TEXT,
        "email" TEXT,
        "phone" TEXT,
        "source" TEXT DEFAULT 'Website',
        "stage" TEXT DEFAULT 'New',
        "assigned_to_id" TEXT,
        "notes" TEXT,
        "custom_fields" JSONB,
        "converted_contact_id" TEXT,
        "converted_at" TIMESTAMPTZ(6),
        "created_by_id" TEXT,
        "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "crm_leads_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_crm_leads_stage" ON "crm_leads"("stage");');
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_crm_leads_source" ON "crm_leads"("source");');
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_crm_leads_assigned_to_id" ON "crm_leads"("assigned_to_id");');
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_crm_leads_company_id" ON "crm_leads"("company_id");');

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "crm_contacts" (
        "id" TEXT NOT NULL,
        "name" TEXT NOT NULL,
        "email" TEXT,
        "phone" TEXT,
        "designation" TEXT,
        "company" TEXT,
        "company_id" TEXT,
        "tags" TEXT,
        "status" TEXT DEFAULT 'Subscribed',
        "notes" TEXT,
        "custom_fields" JSONB,
        "source_lead_id" TEXT,
        "created_by_id" TEXT,
        "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "crm_contacts_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_crm_contacts_email" ON "crm_contacts"("email");');
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_crm_contacts_company_id" ON "crm_contacts"("company_id");');

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "crm_activities" (
        "id" TEXT NOT NULL,
        "type" TEXT NOT NULL DEFAULT 'Note',
        "subject" TEXT NOT NULL,
        "description" TEXT,
        "due_date" TIMESTAMPTZ(6),
        "completed" BOOLEAN DEFAULT false,
        "completed_at" TIMESTAMPTZ(6),
        "lead_id" TEXT,
        "contact_id" TEXT,
        "company_id" TEXT,
        "owner_id" TEXT,
        "created_by" TEXT,
        "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "crm_activities_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_crm_activities_lead_id" ON "crm_activities"("lead_id");');
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_crm_activities_contact_id" ON "crm_activities"("contact_id");');
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_crm_activities_company_id" ON "crm_activities"("company_id");');
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_crm_activities_type" ON "crm_activities"("type");');

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "crm_custom_fields" (
        "id" TEXT NOT NULL,
        "entity_type" TEXT NOT NULL,
        "label" TEXT NOT NULL,
        "field_key" TEXT NOT NULL,
        "field_type" TEXT NOT NULL DEFAULT 'Text',
        "options" TEXT,
        "is_required" BOOLEAN DEFAULT false,
        "sort_order" INTEGER DEFAULT 0,
        "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "crm_custom_fields_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_crm_custom_fields_entity_type" ON "crm_custom_fields"("entity_type");');

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "crm_settings" (
        "id" TEXT NOT NULL DEFAULT 'default',
        "company_name" TEXT DEFAULT 'Spagylo CRM',
        "company_email" TEXT,
        "company_phone" TEXT,
        "company_address" TEXT,
        "brand_color" TEXT DEFAULT '#2563eb',
        "lead_stages" JSONB,
        "lead_sources" JSONB,
        "contact_tags" JSONB,
        "email_provider" TEXT DEFAULT 'AWS SES',
        "smtp_host" TEXT,
        "smtp_port" INTEGER DEFAULT 587,
        "smtp_user" TEXT,
        "smtp_from_name" TEXT,
        "smtp_from_email" TEXT,
        "updated_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "crm_settings_pkey" PRIMARY KEY ("id")
      );
    `);

    const constraints = [
      ['crm_leads_company_id_fkey', 'ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "crm_companies"("id") ON DELETE SET NULL ON UPDATE NO ACTION'],
      ['crm_leads_assigned_to_id_fkey', 'ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_assigned_to_id_fkey" FOREIGN KEY ("assigned_to_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION'],
      ['crm_contacts_company_id_fkey', 'ALTER TABLE "crm_contacts" ADD CONSTRAINT "crm_contacts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "crm_companies"("id") ON DELETE SET NULL ON UPDATE NO ACTION'],
      ['crm_activities_lead_id_fkey', 'ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "crm_leads"("id") ON DELETE CASCADE ON UPDATE NO ACTION'],
      ['crm_activities_contact_id_fkey', 'ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "crm_contacts"("id") ON DELETE CASCADE ON UPDATE NO ACTION'],
      ['crm_activities_company_id_fkey', 'ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "crm_companies"("id") ON DELETE CASCADE ON UPDATE NO ACTION'],
      ['crm_activities_owner_id_fkey', 'ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION']
    ];
    for (const [conname, ddl] of constraints) {
      await prisma.$executeRawUnsafe(`
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = '${conname}') THEN
            ${ddl};
          END IF;
        END $$;
      `);
    }
    console.log('[Self-Healing] CRM Phase 1 tables verified/created successfully.');
  } catch (e) {
    console.warn('[Self-Healing] CRM tables verification warning:', e.message);
  }
}

function createCrmRouter(prisma) {
  const router = express.Router();

  // Admin-only guard for all CRM routes
  router.use(async (req, res, next) => {
    try {
      const userId = req.headers['x-user-id'];
      if (!userId) {
        return res.status(401).json({ error: 'Authentication required for CRM module' });
      }
      const user = await prisma.user.findUnique({
        where: { id: String(userId) },
        select: SAFE_USER_SELECT
      });
      if (!user || (user.role || '').trim().toLowerCase() !== 'admin') {
        return res.status(403).json({ error: 'Only Admins can access the CRM module' });
      }
      req.crmUser = user;
      next();
    } catch (err) {
      console.error('CRM auth guard error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // ── Dashboard summary ──────────────────────────────────────────────────────
  router.get('/dashboard', async (req, res) => {
    try {
      const now = new Date();
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

      const [
        totalLeads,
        totalContacts,
        totalCompanies,
        totalActivities,
        newLeadsThisMonth,
        allLeads,
        recentActivities,
        upcomingFollowUps
      ] = await Promise.all([
        prisma.crmLead.count(),
        prisma.crmContact.count(),
        prisma.crmCompany.count(),
        prisma.crmActivity.count(),
        prisma.crmLead.count({ where: { createdAt: { gte: startOfMonth } } }),
        prisma.crmLead.findMany({ select: { stage: true, source: true } }),
        prisma.crmActivity.findMany({
          take: 10,
          orderBy: { createdAt: 'desc' },
          include: {
            leadRef: { select: { id: true, name: true } },
            contactRef: { select: { id: true, name: true } },
            companyRef: { select: { id: true, name: true } },
            ownerRef: { select: SAFE_USER_SELECT }
          }
        }),
        prisma.crmActivity.findMany({
          where: { completed: false, dueDate: { not: null } },
          take: 8,
          orderBy: { dueDate: 'asc' },
          include: {
            leadRef: { select: { id: true, name: true } },
            contactRef: { select: { id: true, name: true } },
            companyRef: { select: { id: true, name: true } },
            ownerRef: { select: SAFE_USER_SELECT }
          }
        })
      ]);

      const stageCountsMap = {};
      const sourceCountsMap = {};
      allLeads.forEach((l) => {
        const s = l.stage || 'New';
        const src = l.source || 'Website';
        stageCountsMap[s] = (stageCountsMap[s] || 0) + 1;
        sourceCountsMap[src] = (sourceCountsMap[src] || 0) + 1;
      });

      res.json({
        totalLeads,
        totalContacts,
        totalCompanies,
        totalActivities,
        newLeadsThisMonth,
        leadsByStage: Object.entries(stageCountsMap).map(([stage, count]) => ({ stage, count })),
        leadsBySource: Object.entries(sourceCountsMap).map(([source, count]) => ({ source, count })),
        recentActivities,
        upcomingFollowUps
      });
    } catch (err) {
      console.error('GET /api/crm/dashboard error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // ── Leads ──────────────────────────────────────────────────────────────────
  router.get('/leads', async (req, res) => {
    try {
      const { stage, source, search } = req.query;
      const where = {};
      if (stage && stage !== 'All') where.stage = String(stage);
      if (source && source !== 'All') where.source = String(source);
      if (search && String(search).trim()) {
        const q = String(search).trim();
        where.OR = [
          { name: { contains: q, mode: 'insensitive' } },
          { company: { contains: q, mode: 'insensitive' } },
          { email: { contains: q, mode: 'insensitive' } },
          { phone: { contains: q, mode: 'insensitive' } }
        ];
      }
      const leads = await prisma.crmLead.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        include: {
          companyRef: { select: { id: true, name: true } },
          assignedTo: { select: SAFE_USER_SELECT },
          activities: { orderBy: { createdAt: 'desc' } }
        }
      });
      res.json(leads);
    } catch (err) {
      console.error('GET /api/crm/leads error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/leads', async (req, res) => {
    try {
      const { name, company, companyId, email, phone, source, stage, assignedToId, notes, customFields } = req.body;
      if (!name || !String(name).trim()) {
        return res.status(400).json({ error: 'Lead name is required' });
      }
      let resolvedCompanyName = company ? String(company).trim() : null;
      if (companyId && !resolvedCompanyName) {
        const comp = await prisma.crmCompany.findUnique({ where: { id: String(companyId) } });
        if (comp) resolvedCompanyName = comp.name;
      }

      const created = await prisma.crmLead.create({
        data: {
          name: String(name).trim(),
          company: resolvedCompanyName,
          companyId: companyId || null,
          email: email ? String(email).trim() : null,
          phone: phone ? String(phone).trim() : null,
          source: source || 'Website',
          stage: stage || 'New',
          assignedToId: assignedToId || null,
          notes: notes || null,
          customFields: customFields || {},
          createdById: req.crmUser.id
        },
        include: {
          companyRef: { select: { id: true, name: true } },
          assignedTo: { select: SAFE_USER_SELECT },
          activities: true
        }
      });
      res.status(201).json(created);
    } catch (err) {
      console.error('POST /api/crm/leads error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.put('/leads/:id', async (req, res) => {
    try {
      const { name, company, companyId, email, phone, source, stage, assignedToId, notes, customFields } = req.body;
      let resolvedCompanyName = company !== undefined ? (company ? String(company).trim() : null) : undefined;
      if (companyId && !resolvedCompanyName) {
        const comp = await prisma.crmCompany.findUnique({ where: { id: String(companyId) } });
        if (comp) resolvedCompanyName = comp.name;
      }
      const updated = await prisma.crmLead.update({
        where: { id: req.params.id },
        data: {
          ...(name !== undefined ? { name: String(name).trim() } : {}),
          ...(resolvedCompanyName !== undefined ? { company: resolvedCompanyName } : {}),
          ...(companyId !== undefined ? { companyId: companyId || null } : {}),
          ...(email !== undefined ? { email: email ? String(email).trim() : null } : {}),
          ...(phone !== undefined ? { phone: phone ? String(phone).trim() : null } : {}),
          ...(source !== undefined ? { source } : {}),
          ...(stage !== undefined ? { stage } : {}),
          ...(assignedToId !== undefined ? { assignedToId: assignedToId || null } : {}),
          ...(notes !== undefined ? { notes } : {}),
          ...(customFields !== undefined ? { customFields } : {})
        },
        include: {
          companyRef: { select: { id: true, name: true } },
          assignedTo: { select: SAFE_USER_SELECT },
          activities: { orderBy: { createdAt: 'desc' } }
        }
      });
      res.json(updated);
    } catch (err) {
      console.error('PUT /api/crm/leads/:id error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.delete('/leads/:id', async (req, res) => {
    try {
      await prisma.crmLead.delete({ where: { id: req.params.id } });
      res.json({ success: true });
    } catch (err) {
      console.error('DELETE /api/crm/leads/:id error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/leads/:id/convert', async (req, res) => {
    try {
      const lead = await prisma.crmLead.findUnique({ where: { id: req.params.id } });
      if (!lead) return res.status(404).json({ error: 'Lead not found' });
      if (lead.convertedContactId) {
        return res.status(400).json({ error: 'Lead has already been converted to a contact' });
      }

      const { designation, tags } = req.body || {};

      const result = await prisma.$transaction(async (tx) => {
        let targetCompanyId = lead.companyId || null;
        if (!targetCompanyId && lead.company && lead.company.trim()) {
          const existingComp = await tx.crmCompany.findFirst({
            where: { name: { equals: lead.company.trim(), mode: 'insensitive' } }
          });
          if (existingComp) {
            targetCompanyId = existingComp.id;
          } else {
            const newComp = await tx.crmCompany.create({
              data: {
                name: lead.company.trim(),
                createdById: req.crmUser.id
              }
            });
            targetCompanyId = newComp.id;
          }
        }

        const contact = await tx.crmContact.create({
          data: {
            name: lead.name,
            email: lead.email,
            phone: lead.phone,
            designation: designation ? String(designation).trim() : null,
            company: lead.company,
            companyId: targetCompanyId,
            tags: tags || lead.source || null,
            status: 'Subscribed',
            notes: lead.notes,
            customFields: lead.customFields || {},
            sourceLeadId: lead.id,
            createdById: req.crmUser.id
          },
          include: { companyRef: { select: { id: true, name: true } } }
        });

        await tx.crmActivity.updateMany({
          where: { leadId: lead.id },
          data: {
            contactId: contact.id,
            ...(targetCompanyId ? { companyId: targetCompanyId } : {})
          }
        });

        await tx.crmActivity.create({
          data: {
            type: 'Note',
            subject: 'Lead converted to Contact',
            description: `Converted from lead "${lead.name}" by ${getUserName(req.crmUser)}.`,
            leadId: lead.id,
            contactId: contact.id,
            companyId: targetCompanyId,
            ownerId: req.crmUser.id,
            createdBy: getUserName(req.crmUser),
            completed: true,
            completedAt: new Date()
          }
        });

        const updatedLead = await tx.crmLead.update({
          where: { id: lead.id },
          data: {
            stage: 'Converted',
            companyId: targetCompanyId,
            convertedContactId: contact.id,
            convertedAt: new Date()
          },
          include: {
            companyRef: { select: { id: true, name: true } },
            assignedTo: { select: SAFE_USER_SELECT },
            activities: { orderBy: { createdAt: 'desc' } }
          }
        });

        return { lead: updatedLead, contact };
      });

      res.json(result);
    } catch (err) {
      console.error('POST /api/crm/leads/:id/convert error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // ── Contacts ───────────────────────────────────────────────────────────────
  router.get('/contacts', async (req, res) => {
    try {
      const { search, tag, companyId } = req.query;
      const where = {};
      if (companyId) where.companyId = String(companyId);
      if (tag && tag !== 'All') {
        where.tags = { contains: String(tag), mode: 'insensitive' };
      }
      if (search && String(search).trim()) {
        const q = String(search).trim();
        where.OR = [
          { name: { contains: q, mode: 'insensitive' } },
          { email: { contains: q, mode: 'insensitive' } },
          { phone: { contains: q, mode: 'insensitive' } },
          { company: { contains: q, mode: 'insensitive' } },
          { designation: { contains: q, mode: 'insensitive' } }
        ];
      }
      const contacts = await prisma.crmContact.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        include: {
          companyRef: { select: { id: true, name: true } },
          activities: { orderBy: { createdAt: 'desc' } }
        }
      });
      res.json(contacts);
    } catch (err) {
      console.error('GET /api/crm/contacts error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/contacts', async (req, res) => {
    try {
      const { name, email, phone, designation, company, companyId, tags, status, notes, customFields } = req.body;
      if (!name || !String(name).trim()) {
        return res.status(400).json({ error: 'Contact name is required' });
      }
      let resolvedCompanyName = company ? String(company).trim() : null;
      if (companyId && !resolvedCompanyName) {
        const comp = await prisma.crmCompany.findUnique({ where: { id: String(companyId) } });
        if (comp) resolvedCompanyName = comp.name;
      }
      const created = await prisma.crmContact.create({
        data: {
          name: String(name).trim(),
          email: email ? String(email).trim() : null,
          phone: phone ? String(phone).trim() : null,
          designation: designation ? String(designation).trim() : null,
          company: resolvedCompanyName,
          companyId: companyId || null,
          tags: tags || null,
          status: status || 'Subscribed',
          notes: notes || null,
          customFields: customFields || {},
          createdById: req.crmUser.id
        },
        include: { companyRef: { select: { id: true, name: true } }, activities: true }
      });
      res.status(201).json(created);
    } catch (err) {
      console.error('POST /api/crm/contacts error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.put('/contacts/:id', async (req, res) => {
    try {
      const { name, email, phone, designation, company, companyId, tags, status, notes, customFields } = req.body;
      let resolvedCompanyName = company !== undefined ? (company ? String(company).trim() : null) : undefined;
      if (companyId && !resolvedCompanyName) {
        const comp = await prisma.crmCompany.findUnique({ where: { id: String(companyId) } });
        if (comp) resolvedCompanyName = comp.name;
      }
      const updated = await prisma.crmContact.update({
        where: { id: req.params.id },
        data: {
          ...(name !== undefined ? { name: String(name).trim() } : {}),
          ...(email !== undefined ? { email: email ? String(email).trim() : null } : {}),
          ...(phone !== undefined ? { phone: phone ? String(phone).trim() : null } : {}),
          ...(designation !== undefined ? { designation: designation ? String(designation).trim() : null } : {}),
          ...(resolvedCompanyName !== undefined ? { company: resolvedCompanyName } : {}),
          ...(companyId !== undefined ? { companyId: companyId || null } : {}),
          ...(tags !== undefined ? { tags } : {}),
          ...(status !== undefined ? { status } : {}),
          ...(notes !== undefined ? { notes } : {}),
          ...(customFields !== undefined ? { customFields } : {})
        },
        include: {
          companyRef: { select: { id: true, name: true } },
          activities: { orderBy: { createdAt: 'desc' } }
        }
      });
      res.json(updated);
    } catch (err) {
      console.error('PUT /api/crm/contacts/:id error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.delete('/contacts/:id', async (req, res) => {
    try {
      await prisma.crmContact.delete({ where: { id: req.params.id } });
      res.json({ success: true });
    } catch (err) {
      console.error('DELETE /api/crm/contacts/:id error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // ── Companies ──────────────────────────────────────────────────────────────
  router.get('/companies', async (req, res) => {
    try {
      const { search } = req.query;
      const where = {};
      if (search && String(search).trim()) {
        const q = String(search).trim();
        where.OR = [
          { name: { contains: q, mode: 'insensitive' } },
          { industry: { contains: q, mode: 'insensitive' } },
          { email: { contains: q, mode: 'insensitive' } },
          { city: { contains: q, mode: 'insensitive' } }
        ];
      }
      const companies = await prisma.crmCompany.findMany({
        where,
        orderBy: { name: 'asc' },
        include: {
          _count: { select: { leads: true, contacts: true, activities: true } },
          contacts: { select: { id: true, name: true, email: true, designation: true } },
          leads: { select: { id: true, name: true, stage: true, email: true } },
          activities: { orderBy: { createdAt: 'desc' } }
        }
      });
      res.json(companies);
    } catch (err) {
      console.error('GET /api/crm/companies error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/companies', async (req, res) => {
    try {
      const { name, industry, website, phone, email, address, city, country, size, notes, customFields } = req.body;
      if (!name || !String(name).trim()) {
        return res.status(400).json({ error: 'Company name is required' });
      }
      const created = await prisma.crmCompany.create({
        data: {
          name: String(name).trim(),
          industry: industry || null,
          website: website || null,
          phone: phone || null,
          email: email || null,
          address: address || null,
          city: city || null,
          country: country || null,
          size: size || null,
          notes: notes || null,
          customFields: customFields || {},
          createdById: req.crmUser.id
        },
        include: {
          _count: { select: { leads: true, contacts: true, activities: true } },
          contacts: true,
          leads: true,
          activities: true
        }
      });
      res.status(201).json(created);
    } catch (err) {
      console.error('POST /api/crm/companies error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.put('/companies/:id', async (req, res) => {
    try {
      const { name, industry, website, phone, email, address, city, country, size, notes, customFields } = req.body;
      const updated = await prisma.crmCompany.update({
        where: { id: req.params.id },
        data: {
          ...(name !== undefined ? { name: String(name).trim() } : {}),
          ...(industry !== undefined ? { industry } : {}),
          ...(website !== undefined ? { website } : {}),
          ...(phone !== undefined ? { phone } : {}),
          ...(email !== undefined ? { email } : {}),
          ...(address !== undefined ? { address } : {}),
          ...(city !== undefined ? { city } : {}),
          ...(country !== undefined ? { country } : {}),
          ...(size !== undefined ? { size } : {}),
          ...(notes !== undefined ? { notes } : {}),
          ...(customFields !== undefined ? { customFields } : {})
        },
        include: {
          _count: { select: { leads: true, contacts: true, activities: true } },
          contacts: { select: { id: true, name: true, email: true, designation: true } },
          leads: { select: { id: true, name: true, stage: true, email: true } },
          activities: { orderBy: { createdAt: 'desc' } }
        }
      });
      res.json(updated);
    } catch (err) {
      console.error('PUT /api/crm/companies/:id error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.delete('/companies/:id', async (req, res) => {
    try {
      await prisma.crmCompany.delete({ where: { id: req.params.id } });
      res.json({ success: true });
    } catch (err) {
      console.error('DELETE /api/crm/companies/:id error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // ── Activities ─────────────────────────────────────────────────────────────
  router.get('/activities', async (req, res) => {
    try {
      const { type, leadId, contactId, companyId, completed } = req.query;
      const where = {};
      if (type && type !== 'All') where.type = String(type);
      if (leadId) where.leadId = String(leadId);
      if (contactId) where.contactId = String(contactId);
      if (companyId) where.companyId = String(companyId);
      if (completed === 'true') where.completed = true;
      if (completed === 'false') where.completed = false;

      const activities = await prisma.crmActivity.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        include: {
          leadRef: { select: { id: true, name: true } },
          contactRef: { select: { id: true, name: true } },
          companyRef: { select: { id: true, name: true } },
          ownerRef: { select: SAFE_USER_SELECT }
        }
      });
      res.json(activities);
    } catch (err) {
      console.error('GET /api/crm/activities error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/activities', async (req, res) => {
    try {
      const { type, subject, description, dueDate, completed, leadId, contactId, companyId, ownerId } = req.body;
      if (!subject || !String(subject).trim()) {
        return res.status(400).json({ error: 'Activity subject is required' });
      }
      const isDone = Boolean(completed);
      const created = await prisma.crmActivity.create({
        data: {
          type: type || 'Note',
          subject: String(subject).trim(),
          description: description || null,
          dueDate: dueDate ? new Date(dueDate) : null,
          completed: isDone,
          completedAt: isDone ? new Date() : null,
          leadId: leadId || null,
          contactId: contactId || null,
          companyId: companyId || null,
          ownerId: ownerId || req.crmUser.id,
          createdBy: getUserName(req.crmUser)
        },
        include: {
          leadRef: { select: { id: true, name: true } },
          contactRef: { select: { id: true, name: true } },
          companyRef: { select: { id: true, name: true } },
          ownerRef: { select: SAFE_USER_SELECT }
        }
      });
      res.status(201).json(created);
    } catch (err) {
      console.error('POST /api/crm/activities error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.put('/activities/:id', async (req, res) => {
    try {
      const { type, subject, description, dueDate, completed, leadId, contactId, companyId, ownerId } = req.body;
      const data = {
        ...(type !== undefined ? { type } : {}),
        ...(subject !== undefined ? { subject: String(subject).trim() } : {}),
        ...(description !== undefined ? { description } : {}),
        ...(dueDate !== undefined ? { dueDate: dueDate ? new Date(dueDate) : null } : {}),
        ...(leadId !== undefined ? { leadId: leadId || null } : {}),
        ...(contactId !== undefined ? { contactId: contactId || null } : {}),
        ...(companyId !== undefined ? { companyId: companyId || null } : {}),
        ...(ownerId !== undefined ? { ownerId: ownerId || null } : {})
      };
      if (completed !== undefined) {
        data.completed = Boolean(completed);
        data.completedAt = Boolean(completed) ? new Date() : null;
      }
      const updated = await prisma.crmActivity.update({
        where: { id: req.params.id },
        data,
        include: {
          leadRef: { select: { id: true, name: true } },
          contactRef: { select: { id: true, name: true } },
          companyRef: { select: { id: true, name: true } },
          ownerRef: { select: SAFE_USER_SELECT }
        }
      });
      res.json(updated);
    } catch (err) {
      console.error('PUT /api/crm/activities/:id error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.delete('/activities/:id', async (req, res) => {
    try {
      await prisma.crmActivity.delete({ where: { id: req.params.id } });
      res.json({ success: true });
    } catch (err) {
      console.error('DELETE /api/crm/activities/:id error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // ── Custom Fields ──────────────────────────────────────────────────────────
  router.get('/custom-fields', async (req, res) => {
    try {
      const { entityType } = req.query;
      const where = entityType && entityType !== 'All' ? { entityType: String(entityType) } : {};
      const fields = await prisma.crmCustomField.findMany({
        where,
        orderBy: [{ entityType: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }]
      });
      res.json(fields);
    } catch (err) {
      console.error('GET /api/crm/custom-fields error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/custom-fields', async (req, res) => {
    try {
      const { entityType, label, fieldKey, fieldType, options, isRequired, sortOrder } = req.body;
      if (!entityType || !label || !String(label).trim()) {
        return res.status(400).json({ error: 'Entity type and field label are required' });
      }
      const created = await prisma.crmCustomField.create({
        data: {
          entityType: String(entityType),
          label: String(label).trim(),
          fieldKey: toSlugKey(fieldKey || label),
          fieldType: fieldType || 'Text',
          options: options || null,
          isRequired: Boolean(isRequired),
          sortOrder: Number.isFinite(Number(sortOrder)) ? Number(sortOrder) : 0
        }
      });
      res.status(201).json(created);
    } catch (err) {
      console.error('POST /api/crm/custom-fields error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.put('/custom-fields/:id', async (req, res) => {
    try {
      const { entityType, label, fieldKey, fieldType, options, isRequired, sortOrder } = req.body;
      const updated = await prisma.crmCustomField.update({
        where: { id: req.params.id },
        data: {
          ...(entityType !== undefined ? { entityType } : {}),
          ...(label !== undefined ? { label: String(label).trim() } : {}),
          ...(fieldKey !== undefined ? { fieldKey: toSlugKey(fieldKey) } : {}),
          ...(fieldType !== undefined ? { fieldType } : {}),
          ...(options !== undefined ? { options } : {}),
          ...(isRequired !== undefined ? { isRequired: Boolean(isRequired) } : {}),
          ...(sortOrder !== undefined ? { sortOrder: Number(sortOrder) || 0 } : {})
        }
      });
      res.json(updated);
    } catch (err) {
      console.error('PUT /api/crm/custom-fields/:id error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.delete('/custom-fields/:id', async (req, res) => {
    try {
      await prisma.crmCustomField.delete({ where: { id: req.params.id } });
      res.json({ success: true });
    } catch (err) {
      console.error('DELETE /api/crm/custom-fields/:id error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // ── CRM Settings ───────────────────────────────────────────────────────────
  router.get('/settings', async (req, res) => {
    try {
      let settings = await prisma.crmSetting.findUnique({ where: { id: 'default' } });
      if (!settings) {
        settings = await prisma.crmSetting.create({
          data: {
            id: 'default',
            companyName: 'Spagylo CRM',
            brandColor: '#2563eb',
            leadStages: DEFAULT_LEAD_STAGES,
            leadSources: DEFAULT_LEAD_SOURCES,
            contactTags: DEFAULT_CONTACT_TAGS,
            emailProvider: 'AWS SES',
            smtpPort: 587
          }
        });
      }
      res.json({
        ...settings,
        leadStages: Array.isArray(settings.leadStages) ? settings.leadStages : DEFAULT_LEAD_STAGES,
        leadSources: Array.isArray(settings.leadSources) ? settings.leadSources : DEFAULT_LEAD_SOURCES,
        contactTags: Array.isArray(settings.contactTags) ? settings.contactTags : DEFAULT_CONTACT_TAGS
      });
    } catch (err) {
      console.error('GET /api/crm/settings error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.put('/settings', async (req, res) => {
    try {
      const {
        companyName,
        companyEmail,
        companyPhone,
        companyAddress,
        brandColor,
        leadStages,
        leadSources,
        contactTags,
        emailProvider,
        smtpHost,
        smtpPort,
        smtpUser,
        smtpFromName,
        smtpFromEmail
      } = req.body;

      const updated = await prisma.crmSetting.upsert({
        where: { id: 'default' },
        create: {
          id: 'default',
          companyName: companyName || 'Spagylo CRM',
          companyEmail: companyEmail || null,
          companyPhone: companyPhone || null,
          companyAddress: companyAddress || null,
          brandColor: brandColor || '#2563eb',
          leadStages: Array.isArray(leadStages) ? leadStages : DEFAULT_LEAD_STAGES,
          leadSources: Array.isArray(leadSources) ? leadSources : DEFAULT_LEAD_SOURCES,
          contactTags: Array.isArray(contactTags) ? contactTags : DEFAULT_CONTACT_TAGS,
          emailProvider: emailProvider || 'AWS SES',
          smtpHost: smtpHost || null,
          smtpPort: Number(smtpPort) || 587,
          smtpUser: smtpUser || null,
          smtpFromName: smtpFromName || null,
          smtpFromEmail: smtpFromEmail || null
        },
        update: {
          ...(companyName !== undefined ? { companyName } : {}),
          ...(companyEmail !== undefined ? { companyEmail } : {}),
          ...(companyPhone !== undefined ? { companyPhone } : {}),
          ...(companyAddress !== undefined ? { companyAddress } : {}),
          ...(brandColor !== undefined ? { brandColor } : {}),
          ...(leadStages !== undefined ? { leadStages } : {}),
          ...(leadSources !== undefined ? { leadSources } : {}),
          ...(contactTags !== undefined ? { contactTags } : {}),
          ...(emailProvider !== undefined ? { emailProvider } : {}),
          ...(smtpHost !== undefined ? { smtpHost } : {}),
          ...(smtpPort !== undefined ? { smtpPort: Number(smtpPort) || 587 } : {}),
          ...(smtpUser !== undefined ? { smtpUser } : {}),
          ...(smtpFromName !== undefined ? { smtpFromName } : {}),
          ...(smtpFromEmail !== undefined ? { smtpFromEmail } : {})
        }
      });
      res.json(updated);
    } catch (err) {
      console.error('PUT /api/crm/settings error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  return router;
}

module.exports = { ensureCrmTables, createCrmRouter };
