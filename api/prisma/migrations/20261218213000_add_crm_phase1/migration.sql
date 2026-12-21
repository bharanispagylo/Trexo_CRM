-- CreateTable
CREATE TABLE "crm_companies" (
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

-- CreateTable
CREATE TABLE "crm_leads" (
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

-- CreateTable
CREATE TABLE "crm_contacts" (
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

-- CreateTable
CREATE TABLE "crm_activities" (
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

-- CreateTable
CREATE TABLE "crm_custom_fields" (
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

-- CreateTable
CREATE TABLE "crm_settings" (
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

-- CreateIndex
CREATE INDEX "idx_crm_companies_name" ON "crm_companies"("name");

-- CreateIndex
CREATE INDEX "idx_crm_leads_stage" ON "crm_leads"("stage");

-- CreateIndex
CREATE INDEX "idx_crm_leads_source" ON "crm_leads"("source");

-- CreateIndex
CREATE INDEX "idx_crm_leads_assigned_to_id" ON "crm_leads"("assigned_to_id");

-- CreateIndex
CREATE INDEX "idx_crm_leads_company_id" ON "crm_leads"("company_id");

-- CreateIndex
CREATE INDEX "idx_crm_contacts_email" ON "crm_contacts"("email");

-- CreateIndex
CREATE INDEX "idx_crm_contacts_company_id" ON "crm_contacts"("company_id");

-- CreateIndex
CREATE INDEX "idx_crm_activities_lead_id" ON "crm_activities"("lead_id");

-- CreateIndex
CREATE INDEX "idx_crm_activities_contact_id" ON "crm_activities"("contact_id");

-- CreateIndex
CREATE INDEX "idx_crm_activities_company_id" ON "crm_activities"("company_id");

-- CreateIndex
CREATE INDEX "idx_crm_activities_type" ON "crm_activities"("type");

-- CreateIndex
CREATE INDEX "idx_crm_custom_fields_entity_type" ON "crm_custom_fields"("entity_type");

-- AddForeignKey
ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "crm_companies"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_assigned_to_id_fkey" FOREIGN KEY ("assigned_to_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "crm_contacts" ADD CONSTRAINT "crm_contacts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "crm_companies"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "crm_leads"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "crm_contacts"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "crm_companies"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
