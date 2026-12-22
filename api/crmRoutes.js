const express = require('express');
const { sendCrmEmail } = require('./emailSender');
const { applyMergeTags, isLikelyHtml, attachEmailMarketingRoutes } = require('./crmEmailMarketingRoutes');
const { attachNurturingRoutes, autoEnrollLeadInWorkflows } = require('./crmNurturingRoutes');
const { attachScannedContactsRoutes } = require('./crmScannedContactsRoutes');

const DEFAULT_LEAD_STAGES = ['New', 'Contacted', 'Qualified', 'Proposal Sent', 'Converted', 'Lost'];
const LEGACY_LEAD_SOURCES_KEY = 'Website|Facebook|Google|Referral|LinkedIn|Email|Other';
const DEFAULT_LEAD_SOURCES = [
  'Website',
  'Email Click',
  'SEO / Organic Search',
  'ChatGPT',
  'Claude',
  'Perplexity / AI Search',
  'Google Ads',
  'Facebook',
  'LinkedIn',
  'Referral',
  'Visiting Card',
  'Other'
];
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

async function ensureContactForLead(prisma, lead, userId) {
  if (!lead) return null;
  let contact = await prisma.crmContact.findFirst({
    where: { sourceLeadId: lead.id }
  });
  if (!contact && lead.convertedContactId) {
    contact = await prisma.crmContact.findUnique({ where: { id: lead.convertedContactId } });
  }
  if (!contact && lead.email) {
    contact = await prisma.crmContact.findFirst({
      where: { email: { equals: String(lead.email).trim(), mode: 'insensitive' } }
    });
  }
  if (contact) {
    if (!contact.sourceLeadId) {
      contact = await prisma.crmContact.update({
        where: { id: contact.id },
        data: { sourceLeadId: lead.id }
      });
    }
    return contact;
  }
  return prisma.crmContact.create({
    data: {
      name: lead.name,
      email: lead.email || null,
      phone: lead.phone || null,
      company: lead.company || null,
      companyId: lead.companyId || null,
      tags: lead.source || null,
      status: 'Subscribed',
      notes: lead.notes || null,
      customFields: lead.customFields || {},
      sourceLeadId: lead.id,
      createdById: userId || lead.createdById || null
    }
  });
}

async function ensureLeadForContact(prisma, contact, userId, autoEnrollFn) {
  if (!contact) return null;
  let lead = null;
  if (contact.sourceLeadId) {
    lead = await prisma.crmLead.findUnique({ where: { id: contact.sourceLeadId } });
  }
  if (!lead) {
    lead = await prisma.crmLead.findFirst({ where: { convertedContactId: contact.id } });
  }
  if (!lead && contact.email) {
    lead = await prisma.crmLead.findFirst({
      where: { email: { equals: String(contact.email).trim(), mode: 'insensitive' } }
    });
  }
  if (lead) {
    if (contact.sourceLeadId !== lead.id) {
      await prisma.crmContact.update({
        where: { id: contact.id },
        data: { sourceLeadId: lead.id }
      }).catch(() => {});
    }
    return lead;
  }
  const newLead = await prisma.crmLead.create({
    data: {
      name: contact.name,
      email: contact.email || null,
      phone: contact.phone || null,
      company: contact.company || null,
      companyId: contact.companyId || null,
      source: 'Website',
      stage: 'New',
      profileTier: 'Standard',
      requirement: contact.designation || null,
      notes: contact.notes || null,
      customFields: contact.customFields || {},
      createdById: userId || contact.createdById || null
    }
  });
  await prisma.crmContact.update({
    where: { id: contact.id },
    data: { sourceLeadId: newLead.id }
  }).catch(() => {});
  if (typeof autoEnrollFn === 'function') {
    await autoEnrollFn(prisma, newLead);
  }
  return newLead;
}

async function reconcileContactsAndLeads(prisma) {
  try {
    const [unlinkedContacts, allLeads] = await Promise.all([
      prisma.crmContact.findMany({ where: { sourceLeadId: null } }),
      prisma.crmLead.findMany({ select: { id: true, name: true, email: true, phone: true, company: true, companyId: true, source: true, notes: true, convertedContactId: true, createdById: true } })
    ]);
    for (const c of unlinkedContacts) {
      await ensureLeadForContact(prisma, c, c.createdById, null);
    }
    const contacts = await prisma.crmContact.findMany({ select: { id: true, sourceLeadId: true, email: true } });
    const linkedLeadIds = new Set(contacts.map((c) => c.sourceLeadId).filter(Boolean));
    for (const l of allLeads) {
      if (!linkedLeadIds.has(l.id)) {
        await ensureContactForLead(prisma, l, l.createdById);
      }
    }
  } catch (e) {
    console.warn('[Self-Healing] Contacts-Leads reconciliation warning:', e.message);
  }
}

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

    await prisma.$executeRawUnsafe('ALTER TABLE "crm_leads" ADD COLUMN IF NOT EXISTS "source_detail" TEXT;');
    await prisma.$executeRawUnsafe('ALTER TABLE "crm_leads" ADD COLUMN IF NOT EXISTS "profile_tier" TEXT DEFAULT \'Standard\';');
    await prisma.$executeRawUnsafe('ALTER TABLE "crm_leads" ADD COLUMN IF NOT EXISTS "requirement" TEXT;');
    await prisma.$executeRawUnsafe('ALTER TABLE "crm_leads" ADD COLUMN IF NOT EXISTS "is_opportunity" BOOLEAN DEFAULT false;');
    await prisma.$executeRawUnsafe('ALTER TABLE "crm_leads" ADD COLUMN IF NOT EXISTS "estimated_value" DOUBLE PRECISION;');
    await prisma.$executeRawUnsafe('ALTER TABLE "crm_leads" ADD COLUMN IF NOT EXISTS "currency" TEXT DEFAULT \'INR\';');
    await prisma.$executeRawUnsafe('ALTER TABLE "crm_leads" ADD COLUMN IF NOT EXISTS "opportunity_notes" TEXT;');

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "crm_email_lists" (
        "id" TEXT NOT NULL,
        "name" TEXT NOT NULL,
        "description" TEXT,
        "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "crm_email_lists_pkey" PRIMARY KEY ("id")
      );
    `);

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "crm_email_list_members" (
        "id" TEXT NOT NULL,
        "list_id" TEXT NOT NULL,
        "contact_id" TEXT NOT NULL,
        "status" TEXT DEFAULT 'Subscribed',
        "added_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "crm_email_list_members_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe('CREATE UNIQUE INDEX IF NOT EXISTS "uq_crm_email_list_member" ON "crm_email_list_members"("list_id", "contact_id");');
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_crm_email_list_members_list_id" ON "crm_email_list_members"("list_id");');
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_crm_email_list_members_contact_id" ON "crm_email_list_members"("contact_id");');

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "crm_segments" (
        "id" TEXT NOT NULL,
        "name" TEXT NOT NULL,
        "description" TEXT,
        "target_entity" TEXT DEFAULT 'Both',
        "profile_tier" TEXT DEFAULT 'All',
        "requirement_keyword" TEXT,
        "stage_filter" TEXT DEFAULT 'All',
        "source_filter" TEXT DEFAULT 'All',
        "tag_filter" TEXT DEFAULT 'All',
        "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "crm_segments_pkey" PRIMARY KEY ("id")
      );
    `);

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "crm_email_templates" (
        "id" TEXT NOT NULL,
        "name" TEXT NOT NULL,
        "category" TEXT DEFAULT 'General',
        "subject" TEXT NOT NULL,
        "html_body" TEXT NOT NULL DEFAULT '',
        "text_body" TEXT,
        "blocks_json" JSONB,
        "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "crm_email_templates_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe('ALTER TABLE "crm_email_templates" ADD COLUMN IF NOT EXISTS "blocks_json" JSONB;');

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "crm_campaigns" (
        "id" TEXT NOT NULL,
        "name" TEXT NOT NULL,
        "subject" TEXT NOT NULL,
        "target_type" TEXT NOT NULL DEFAULT 'all_contacts',
        "template_id" TEXT,
        "list_id" TEXT,
        "segment_id" TEXT,
        "status" TEXT DEFAULT 'Draft',
        "scheduled_at" TIMESTAMPTZ(6),
        "sent_at" TIMESTAMPTZ(6),
        "total_recipients" INTEGER DEFAULT 0,
        "sent_count" INTEGER DEFAULT 0,
        "failed_count" INTEGER DEFAULT 0,
        "opened_count" INTEGER DEFAULT 0,
        "clicked_count" INTEGER DEFAULT 0,
        "created_by_id" TEXT,
        "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "crm_campaigns_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe('ALTER TABLE "crm_campaigns" ADD COLUMN IF NOT EXISTS "target_type" TEXT NOT NULL DEFAULT \'all_contacts\';');
    await prisma.$executeRawUnsafe('ALTER TABLE "crm_campaigns" ADD COLUMN IF NOT EXISTS "scheduled_at" TIMESTAMPTZ(6);');
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_crm_campaigns_status" ON "crm_campaigns"("status");');

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "crm_campaign_events" (
        "id" TEXT NOT NULL,
        "campaign_id" TEXT NOT NULL,
        "contact_id" TEXT,
        "lead_id" TEXT,
        "recipient_email" TEXT NOT NULL,
        "recipient_name" TEXT,
        "event_type" TEXT NOT NULL DEFAULT 'Sent',
        "details" TEXT,
        "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "crm_campaign_events_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe('ALTER TABLE "crm_campaign_events" ADD COLUMN IF NOT EXISTS "event_type" TEXT NOT NULL DEFAULT \'Sent\';');
    await prisma.$executeRawUnsafe('ALTER TABLE "crm_campaign_events" ADD COLUMN IF NOT EXISTS "details" TEXT;');
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_crm_campaign_events_campaign_id" ON "crm_campaign_events"("campaign_id");');
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_crm_campaign_events_event_type" ON "crm_campaign_events"("event_type");');

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "crm_nurturing_workflows" (
        "id" TEXT NOT NULL,
        "name" TEXT NOT NULL,
        "description" TEXT,
        "is_active" BOOLEAN DEFAULT true,
        "trigger_type" TEXT DEFAULT 'manual',
        "profile_tier_filter" TEXT DEFAULT 'All',
        "source_filter" TEXT DEFAULT 'All',
        "stage_filter" TEXT DEFAULT 'All',
        "auto_enroll_new_leads" BOOLEAN DEFAULT false,
        "created_by_id" TEXT,
        "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "crm_nurturing_workflows_pkey" PRIMARY KEY ("id")
      );
    `);

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "crm_nurturing_steps" (
        "id" TEXT NOT NULL,
        "workflow_id" TEXT NOT NULL,
        "step_order" INTEGER NOT NULL DEFAULT 1,
        "title" TEXT NOT NULL,
        "action_type" TEXT NOT NULL DEFAULT 'Email',
        "delay_days" INTEGER NOT NULL DEFAULT 0,
        "template_id" TEXT,
        "subject" TEXT,
        "body" TEXT,
        "target_stage" TEXT,
        "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "crm_nurturing_steps_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_crm_nurturing_steps_workflow_id" ON "crm_nurturing_steps"("workflow_id");');

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "crm_nurturing_enrollments" (
        "id" TEXT NOT NULL,
        "workflow_id" TEXT NOT NULL,
        "lead_id" TEXT NOT NULL,
        "status" TEXT DEFAULT 'Active',
        "current_step_order" INTEGER NOT NULL DEFAULT 1,
        "next_run_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        "last_executed_at" TIMESTAMPTZ(6),
        "last_log" TEXT,
        "enrolled_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "crm_nurturing_enrollments_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe('CREATE UNIQUE INDEX IF NOT EXISTS "uq_crm_nurturing_enrollment" ON "crm_nurturing_enrollments"("workflow_id", "lead_id");');
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_crm_nurturing_enrollments_workflow_id" ON "crm_nurturing_enrollments"("workflow_id");');
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_crm_nurturing_enrollments_lead_id" ON "crm_nurturing_enrollments"("lead_id");');

    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "crm_scanned_contacts" (
        "id" TEXT NOT NULL,
        "name" TEXT NOT NULL,
        "company" TEXT,
        "designation" TEXT,
        "email" TEXT,
        "alternate_email" TEXT,
        "phone" TEXT,
        "alternate_phone" TEXT,
        "website" TEXT,
        "address" TEXT,
        "raw_text" TEXT,
        "scanned_from" TEXT DEFAULT 'Scanned Contacts',
        "status" TEXT DEFAULT 'Pending',
        "linked_lead_id" TEXT,
        "linked_contact_id" TEXT,
        "notes" TEXT,
        "created_by_id" TEXT,
        "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        "updated_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "crm_scanned_contacts_pkey" PRIMARY KEY ("id")
      );
    `);
    await prisma.$executeRawUnsafe('ALTER TABLE "crm_scanned_contacts" ADD COLUMN IF NOT EXISTS "alternate_email" TEXT;');
    await prisma.$executeRawUnsafe('CREATE INDEX IF NOT EXISTS "idx_crm_scanned_contacts_status" ON "crm_scanned_contacts"("status");');

    const constraints = [
      ['crm_leads_company_id_fkey', 'ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "crm_companies"("id") ON DELETE SET NULL ON UPDATE NO ACTION'],
      ['crm_leads_assigned_to_id_fkey', 'ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_assigned_to_id_fkey" FOREIGN KEY ("assigned_to_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION'],
      ['crm_contacts_company_id_fkey', 'ALTER TABLE "crm_contacts" ADD CONSTRAINT "crm_contacts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "crm_companies"("id") ON DELETE SET NULL ON UPDATE NO ACTION'],
      ['crm_activities_lead_id_fkey', 'ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "crm_leads"("id") ON DELETE CASCADE ON UPDATE NO ACTION'],
      ['crm_activities_contact_id_fkey', 'ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "crm_contacts"("id") ON DELETE CASCADE ON UPDATE NO ACTION'],
      ['crm_activities_company_id_fkey', 'ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "crm_companies"("id") ON DELETE CASCADE ON UPDATE NO ACTION'],
      ['crm_activities_owner_id_fkey', 'ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION'],
      ['crm_email_list_members_list_id_fkey', 'ALTER TABLE "crm_email_list_members" ADD CONSTRAINT "crm_email_list_members_list_id_fkey" FOREIGN KEY ("list_id") REFERENCES "crm_email_lists"("id") ON DELETE CASCADE ON UPDATE NO ACTION'],
      ['crm_email_list_members_contact_id_fkey', 'ALTER TABLE "crm_email_list_members" ADD CONSTRAINT "crm_email_list_members_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "crm_contacts"("id") ON DELETE CASCADE ON UPDATE NO ACTION'],
      ['crm_campaigns_list_id_fkey', 'ALTER TABLE "crm_campaigns" ADD CONSTRAINT "crm_campaigns_list_id_fkey" FOREIGN KEY ("list_id") REFERENCES "crm_email_lists"("id") ON DELETE SET NULL ON UPDATE NO ACTION'],
      ['crm_campaigns_segment_id_fkey', 'ALTER TABLE "crm_campaigns" ADD CONSTRAINT "crm_campaigns_segment_id_fkey" FOREIGN KEY ("segment_id") REFERENCES "crm_segments"("id") ON DELETE SET NULL ON UPDATE NO ACTION'],
      ['crm_campaigns_template_id_fkey', 'ALTER TABLE "crm_campaigns" ADD CONSTRAINT "crm_campaigns_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "crm_email_templates"("id") ON DELETE SET NULL ON UPDATE NO ACTION'],
      ['crm_campaign_events_campaign_id_fkey', 'ALTER TABLE "crm_campaign_events" ADD CONSTRAINT "crm_campaign_events_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "crm_campaigns"("id") ON DELETE CASCADE ON UPDATE NO ACTION'],
      ['crm_nurturing_steps_workflow_id_fkey', 'ALTER TABLE "crm_nurturing_steps" ADD CONSTRAINT "crm_nurturing_steps_workflow_id_fkey" FOREIGN KEY ("workflow_id") REFERENCES "crm_nurturing_workflows"("id") ON DELETE CASCADE ON UPDATE NO ACTION'],
      ['crm_nurturing_enrollments_workflow_id_fkey', 'ALTER TABLE "crm_nurturing_enrollments" ADD CONSTRAINT "crm_nurturing_enrollments_workflow_id_fkey" FOREIGN KEY ("workflow_id") REFERENCES "crm_nurturing_workflows"("id") ON DELETE CASCADE ON UPDATE NO ACTION'],
      ['crm_nurturing_enrollments_lead_id_fkey', 'ALTER TABLE "crm_nurturing_enrollments" ADD CONSTRAINT "crm_nurturing_enrollments_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "crm_leads"("id") ON DELETE CASCADE ON UPDATE NO ACTION']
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
    await reconcileContactsAndLeads(prisma);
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
        upcomingFollowUps,
        allCampaigns
      ] = await Promise.all([
        prisma.crmLead.count(),
        prisma.crmContact.count(),
        prisma.crmCompany.count(),
        prisma.crmActivity.count(),
        prisma.crmLead.count({ where: { createdAt: { gte: startOfMonth } } }),
        prisma.crmLead.findMany({
          select: {
            stage: true,
            source: true,
            sourceDetail: true,
            isOpportunity: true,
            estimatedValue: true
          }
        }),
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
        }),
        prisma.crmCampaign.findMany({
          select: { status: true, sentCount: true, failedCount: true, openedCount: true, clickedCount: true }
        }).catch(() => [])
      ]);

      const stageCountsMap = {};
      const sourceStatsMap = {};
      let opportunitiesCount = 0;
      let totalPipelineValue = 0;
      allLeads.forEach((l) => {
        const s = l.stage || 'New';
        const src = l.source || 'Website';
        stageCountsMap[s] = (stageCountsMap[s] || 0) + 1;
        if (!sourceStatsMap[src]) {
          sourceStatsMap[src] = {
            source: src,
            count: 0,
            convertedCount: 0,
            opportunityCount: 0,
            pipelineValue: 0,
            sampleDetails: []
          };
        }
        const entry = sourceStatsMap[src];
        entry.count += 1;
        if (s === 'Converted') entry.convertedCount += 1;
        if (l.isOpportunity) {
          entry.opportunityCount += 1;
          entry.pipelineValue += Number(l.estimatedValue) || 0;
        }
        if (l.sourceDetail && !entry.sampleDetails.includes(l.sourceDetail) && entry.sampleDetails.length < 3) {
          entry.sampleDetails.push(l.sourceDetail);
        }
        if (l.isOpportunity) {
          opportunitiesCount += 1;
          totalPipelineValue += Number(l.estimatedValue) || 0;
        }
      });

      const totalLeadsCountForShare = allLeads.length;
      const leadsBySource = Object.values(sourceStatsMap)
        .map((item) => ({
          ...item,
          percentage: totalLeadsCountForShare > 0 ? Math.round((item.count / totalLeadsCountForShare) * 100) : 0,
          conversionRate: item.count > 0 ? Math.round((item.convertedCount / item.count) * 100) : 0
        }))
        .sort((a, b) => b.count - a.count);

      const emailCampaignStats = allCampaigns.reduce(
        (acc, c) => {
          acc.totalCampaigns += 1;
          acc.totalEmailsSent += c.sentCount || 0;
          acc.totalFailed += c.failedCount || 0;
          acc.openedCount += c.openedCount || 0;
          acc.clickedCount += c.clickedCount || 0;
          return acc;
        },
        { totalCampaigns: 0, totalEmailsSent: 0, totalFailed: 0, openedCount: 0, clickedCount: 0 }
      );

      res.json({
        totalLeads,
        totalContacts,
        totalCompanies,
        totalActivities,
        newLeadsThisMonth,
        opportunitiesCount,
        totalPipelineValue,
        emailCampaignStats,
        leadsByStage: Object.entries(stageCountsMap).map(([stage, count]) => ({ stage, count })),
        leadsBySource,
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
          { phone: { contains: q, mode: 'insensitive' } },
          { source: { contains: q, mode: 'insensitive' } },
          { sourceDetail: { contains: q, mode: 'insensitive' } }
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
      const {
        name,
        company,
        companyId,
        email,
        phone,
        source,
        sourceDetail,
        stage,
        profileTier,
        requirement,
        isOpportunity,
        estimatedValue,
        currency,
        opportunityNotes,
        assignedToId,
        notes,
        customFields
      } = req.body;
      if (!name || !String(name).trim()) {
        return res.status(400).json({ error: 'Lead name is required' });
      }
      let resolvedCompanyName = company ? String(company).trim() : null;
      if (companyId && !resolvedCompanyName) {
        const comp = await prisma.crmCompany.findUnique({ where: { id: String(companyId) } });
        if (comp) resolvedCompanyName = comp.name;
      }

      const numericEstimate =
        estimatedValue !== undefined && estimatedValue !== null && estimatedValue !== ''
          ? Number(estimatedValue)
          : null;

      const created = await prisma.crmLead.create({
        data: {
          name: String(name).trim(),
          company: resolvedCompanyName,
          companyId: companyId || null,
          email: email ? String(email).trim() : null,
          phone: phone ? String(phone).trim() : null,
          source: source || 'Website',
          sourceDetail: sourceDetail ? String(sourceDetail).trim() : null,
          stage: stage || 'New',
          profileTier: profileTier || 'Standard',
          requirement: requirement ? String(requirement).trim() : null,
          isOpportunity: Boolean(isOpportunity) || (numericEstimate !== null && numericEstimate > 0),
          estimatedValue: Number.isFinite(numericEstimate) ? numericEstimate : null,
          currency: currency || 'INR',
          opportunityNotes: opportunityNotes ? String(opportunityNotes).trim() : null,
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
      await ensureContactForLead(prisma, created, req.crmUser.id);
      await autoEnrollLeadInWorkflows(prisma, created);
      res.status(201).json(created);
    } catch (err) {
      console.error('POST /api/crm/leads error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.put('/leads/:id', async (req, res) => {
    try {
      const {
        name,
        company,
        companyId,
        email,
        phone,
        source,
        sourceDetail,
        stage,
        profileTier,
        requirement,
        isOpportunity,
        estimatedValue,
        currency,
        opportunityNotes,
        assignedToId,
        notes,
        customFields
      } = req.body;
      let resolvedCompanyName = company !== undefined ? (company ? String(company).trim() : null) : undefined;
      if (companyId && !resolvedCompanyName) {
        const comp = await prisma.crmCompany.findUnique({ where: { id: String(companyId) } });
        if (comp) resolvedCompanyName = comp.name;
      }
      const numericEstimate =
        estimatedValue === undefined
          ? undefined
          : estimatedValue === null || estimatedValue === ''
            ? null
            : Number(estimatedValue);
      const updated = await prisma.crmLead.update({
        where: { id: req.params.id },
        data: {
          ...(name !== undefined ? { name: String(name).trim() } : {}),
          ...(resolvedCompanyName !== undefined ? { company: resolvedCompanyName } : {}),
          ...(companyId !== undefined ? { companyId: companyId || null } : {}),
          ...(email !== undefined ? { email: email ? String(email).trim() : null } : {}),
          ...(phone !== undefined ? { phone: phone ? String(phone).trim() : null } : {}),
          ...(source !== undefined ? { source } : {}),
          ...(sourceDetail !== undefined ? { sourceDetail: sourceDetail ? String(sourceDetail).trim() : null } : {}),
          ...(stage !== undefined ? { stage } : {}),
          ...(profileTier !== undefined ? { profileTier: profileTier || 'Standard' } : {}),
          ...(requirement !== undefined ? { requirement: requirement ? String(requirement).trim() : null } : {}),
          ...(isOpportunity !== undefined ? { isOpportunity: Boolean(isOpportunity) } : {}),
          ...(numericEstimate !== undefined ? { estimatedValue: Number.isFinite(numericEstimate) ? numericEstimate : null } : {}),
          ...(currency !== undefined ? { currency: currency || 'INR' } : {}),
          ...(opportunityNotes !== undefined ? { opportunityNotes: opportunityNotes ? String(opportunityNotes).trim() : null } : {}),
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
      const linkedContactFilter = updated.convertedContactId
        ? { OR: [{ sourceLeadId: updated.id }, { id: updated.convertedContactId }] }
        : { sourceLeadId: updated.id };
      await prisma.crmContact.updateMany({
        where: linkedContactFilter,
        data: {
          ...(name !== undefined ? { name: String(name).trim() } : {}),
          ...(resolvedCompanyName !== undefined ? { company: resolvedCompanyName } : {}),
          ...(companyId !== undefined ? { companyId: companyId || null } : {}),
          ...(email !== undefined ? { email: email ? String(email).trim() : null } : {}),
          ...(phone !== undefined ? { phone: phone ? String(phone).trim() : null } : {}),
          ...(notes !== undefined ? { notes } : {})
        }
      }).catch(() => {});
      res.json(updated);
    } catch (err) {
      console.error('PUT /api/crm/leads/:id error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/leads/:id/opportunity', async (req, res) => {
    try {
      const { estimatedValue, currency, profileTier, requirement, opportunityNotes, stage } = req.body || {};
      const existing = await prisma.crmLead.findUnique({ where: { id: req.params.id } });
      if (!existing) return res.status(404).json({ error: 'Lead not found' });

      const numericVal =
        estimatedValue !== undefined && estimatedValue !== null && estimatedValue !== ''
          ? Number(estimatedValue)
          : existing.estimatedValue;

      if (!Number.isFinite(numericVal) || numericVal <= 0) {
        return res.status(400).json({ error: 'Please enter a valid positive cost estimation amount' });
      }

      const activeCurrency = currency || existing.currency || 'INR';
      const nextStage = stage || (existing.stage === 'New' || existing.stage === 'Contacted' ? 'Proposal Sent' : existing.stage);

      const updated = await prisma.crmLead.update({
        where: { id: req.params.id },
        data: {
          isOpportunity: true,
          estimatedValue: numericVal,
          currency: activeCurrency,
          ...(profileTier !== undefined ? { profileTier: profileTier || existing.profileTier } : {}),
          ...(requirement !== undefined ? { requirement: requirement ? String(requirement).trim() : null } : {}),
          ...(opportunityNotes !== undefined ? { opportunityNotes: opportunityNotes ? String(opportunityNotes).trim() : null } : {}),
          stage: nextStage
        },
        include: {
          companyRef: { select: { id: true, name: true } },
          assignedTo: { select: SAFE_USER_SELECT },
          activities: { orderBy: { createdAt: 'desc' } }
        }
      });

      await prisma.crmActivity.create({
        data: {
          type: 'Note',
          subject: `Opportunity Cost Estimation: ${activeCurrency} ${numericVal.toLocaleString()}`,
          description: opportunityNotes || requirement || 'Opportunity cost estimate logged for client.',
          leadId: existing.id,
          companyId: existing.companyId || null,
          ownerId: req.crmUser.id,
          createdBy: getUserName(req.crmUser),
          completed: true,
          completedAt: new Date()
        }
      });

      res.json(updated);
    } catch (err) {
      console.error('POST /api/crm/leads/:id/opportunity error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.delete('/leads/:id', async (req, res) => {
    try {
      const existing = await prisma.crmLead.findUnique({ where: { id: req.params.id } });
      if (existing) {
        const contactFilter = existing.convertedContactId
          ? { OR: [{ sourceLeadId: existing.id }, { id: existing.convertedContactId }] }
          : { sourceLeadId: existing.id };
        const linkedContacts = await prisma.crmContact.findMany({ where: contactFilter, select: { id: true } });
        const cIds = linkedContacts.map((c) => c.id);
        if (cIds.length > 0) {
          await prisma.crmEmailListMember.deleteMany({ where: { contactId: { in: cIds } } }).catch(() => {});
          await prisma.crmContact.deleteMany({ where: { id: { in: cIds } } }).catch(() => {});
        }
      }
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

        let contact = await tx.crmContact.findFirst({ where: { sourceLeadId: lead.id } });
        if (!contact && lead.email) {
          contact = await tx.crmContact.findFirst({
            where: { email: { equals: String(lead.email).trim(), mode: 'insensitive' } }
          });
        }
        if (contact) {
          contact = await tx.crmContact.update({
            where: { id: contact.id },
            data: {
              name: lead.name,
              email: lead.email,
              phone: lead.phone,
              ...(designation ? { designation: String(designation).trim() } : {}),
              company: lead.company,
              companyId: targetCompanyId,
              ...(tags ? { tags } : {}),
              sourceLeadId: lead.id
            },
            include: { companyRef: { select: { id: true, name: true } } }
          });
        } else {
          contact = await tx.crmContact.create({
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
        }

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
      await ensureLeadForContact(prisma, created, req.crmUser.id, autoEnrollLeadInWorkflows);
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
      const leadWhere = updated.sourceLeadId
        ? { OR: [{ id: updated.sourceLeadId }, { convertedContactId: updated.id }] }
        : { convertedContactId: updated.id };
      await prisma.crmLead.updateMany({
        where: leadWhere,
        data: {
          ...(name !== undefined ? { name: String(name).trim() } : {}),
          ...(email !== undefined ? { email: email ? String(email).trim() : null } : {}),
          ...(phone !== undefined ? { phone: phone ? String(phone).trim() : null } : {}),
          ...(resolvedCompanyName !== undefined ? { company: resolvedCompanyName } : {}),
          ...(companyId !== undefined ? { companyId: companyId || null } : {}),
          ...(notes !== undefined ? { notes } : {})
        }
      }).catch(() => {});
      res.json(updated);
    } catch (err) {
      console.error('PUT /api/crm/contacts/:id error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.delete('/contacts/:id', async (req, res) => {
    try {
      const existing = await prisma.crmContact.findUnique({ where: { id: req.params.id } });
      await prisma.crmEmailListMember.deleteMany({ where: { contactId: req.params.id } }).catch(() => {});
      if (existing) {
        const leadDeleteFilter = existing.sourceLeadId
          ? { OR: [{ id: existing.sourceLeadId }, { convertedContactId: req.params.id }] }
          : { convertedContactId: req.params.id };
        await prisma.crmLead.deleteMany({ where: leadDeleteFilter }).catch(() => {});
      }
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
      await autoEnrollLeadInWorkflows(prisma, created);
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
      await autoEnrollLeadInWorkflows(prisma, created);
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
      await autoEnrollLeadInWorkflows(prisma, created);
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
      const resolvedLeadSources =
        Array.isArray(settings.leadSources) && settings.leadSources.join('|') !== LEGACY_LEAD_SOURCES_KEY
          ? settings.leadSources
          : DEFAULT_LEAD_SOURCES;
      res.json({
        ...settings,
        leadStages: Array.isArray(settings.leadStages) ? settings.leadStages : DEFAULT_LEAD_STAGES,
        leadSources: resolvedLeadSources,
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

  // ── Send CRM Email to Contact(s) / Lead ───────────────────────────────────
  router.post('/send-email', async (req, res) => {
    try {
      const { contactId, contactIds, leadId, to, subject, message, templateId } = req.body || {};
      let resolvedSubject = subject;
      let resolvedMessage = message;
      if (templateId) {
        const tpl = await prisma.crmEmailTemplate.findUnique({ where: { id: String(templateId) } });
        if (tpl) {
          resolvedSubject = resolvedSubject && String(resolvedSubject).trim() ? resolvedSubject : tpl.subject;
          resolvedMessage =
            resolvedMessage && String(resolvedMessage).trim()
              ? resolvedMessage
              : (tpl.htmlBody && tpl.htmlBody.trim() ? tpl.htmlBody : tpl.textBody);
        }
      }
      if (!resolvedSubject || !String(resolvedSubject).trim() || !resolvedMessage || !String(resolvedMessage).trim()) {
        return res.status(400).json({ error: 'Email subject and message are required' });
      }

      const settings = await prisma.crmSetting.findUnique({ where: { id: 'default' } }).catch(() => null);
      const targets = [];

      if (contactId) {
        const contact = await prisma.crmContact.findUnique({
          where: { id: String(contactId) },
          include: { companyRef: { select: { id: true, name: true } } }
        });
        if (!contact) return res.status(404).json({ error: 'Contact not found' });
        if (contact.status === 'Unsubscribed') {
          return res.status(400).json({ error: `${contact.name} is Unsubscribed from emails` });
        }
        if (!contact.email) {
          return res.status(400).json({ error: `${contact.name} does not have an email address` });
        }
        targets.push({
          email: contact.email,
          name: contact.name,
          company: contact.companyRef?.name || contact.company || '',
          designation: contact.designation || '',
          contactId: contact.id,
          companyId: contact.companyId || null
        });
      } else if (Array.isArray(contactIds) && contactIds.length > 0) {
        const contacts = await prisma.crmContact.findMany({
          where: { id: { in: contactIds.map(String) } },
          include: { companyRef: { select: { id: true, name: true } } }
        });
        contacts.forEach((c) => {
          if (c.email && c.status !== 'Unsubscribed') {
            targets.push({
              email: c.email,
              name: c.name,
              company: c.companyRef?.name || c.company || '',
              designation: c.designation || '',
              contactId: c.id,
              companyId: c.companyId || null
            });
          }
        });
      } else if (leadId) {
        const lead = await prisma.crmLead.findUnique({
          where: { id: String(leadId) },
          include: { companyRef: { select: { id: true, name: true } } }
        });
        if (!lead) return res.status(404).json({ error: 'Lead not found' });
        if (!lead.email) {
          return res.status(400).json({ error: `${lead.name} does not have an email address` });
        }
        targets.push({
          email: lead.email,
          name: lead.name,
          company: lead.companyRef?.name || lead.company || '',
          designation: '',
          leadId: lead.id,
          companyId: lead.companyId || null
        });
      } else if (to) {
        targets.push({ email: String(to).trim(), name: String(to).trim() });
      }

      if (targets.length === 0) {
        return res.status(400).json({ error: 'No eligible subscribed recipients with email addresses found' });
      }

      const sentResults = [];
      const failedResults = [];

      for (const recipient of targets) {
        const personalizedSubject = applyMergeTags(resolvedSubject, recipient);
        const personalizedBody = applyMergeTags(resolvedMessage, recipient);
        try {
          await sendCrmEmail({
            to: recipient.email,
            subject: personalizedSubject,
            ...(isLikelyHtml(personalizedBody) ? { bodyHtml: personalizedBody } : { bodyText: personalizedBody }),
            fromName: settings?.smtpFromName || settings?.companyName || getUserName(req.crmUser),
            fromEmail: settings?.smtpFromEmail || req.crmUser.email,
            replyTo: req.crmUser.email,
            companyName: settings?.companyName || 'Spagylo CRM',
            brandColor: settings?.brandColor || '#2563eb'
          });

          await prisma.crmActivity.create({
            data: {
              type: 'Email',
              subject: personalizedSubject,
              description: `Sent to ${recipient.email}:\n${personalizedBody}`,
              contactId: recipient.contactId || null,
              leadId: recipient.leadId || null,
              companyId: recipient.companyId || null,
              ownerId: req.crmUser.id,
              createdBy: getUserName(req.crmUser),
              completed: true,
              completedAt: new Date()
            }
          });
          sentResults.push(recipient.email);
        } catch (sendErr) {
          console.error(`Failed CRM email to ${recipient.email}:`, sendErr.message);
          failedResults.push({ email: recipient.email, error: sendErr.message });
        }
      }

      if (sentResults.length === 0) {
        return res.status(500).json({
          error: failedResults[0]?.error || 'Failed to send email via AWS SES'
        });
      }

      res.json({
        success: true,
        sentCount: sentResults.length,
        sentTo: sentResults,
        failed: failedResults
      });
    } catch (err) {
      console.error('POST /api/crm/send-email error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  attachEmailMarketingRoutes(router, prisma, {
    sendCrmEmail,
    getUserName,
    onContactSynced: (contact, userId) => ensureLeadForContact(prisma, contact, userId, autoEnrollLeadInWorkflows)
  });
  attachNurturingRoutes(router, prisma);
  attachScannedContactsRoutes(router, prisma, {
    ensureContactForLead,
    ensureLeadForContact,
    autoEnrollLeadInWorkflows
  });

  return router;
}

module.exports = { ensureCrmTables, createCrmRouter };
