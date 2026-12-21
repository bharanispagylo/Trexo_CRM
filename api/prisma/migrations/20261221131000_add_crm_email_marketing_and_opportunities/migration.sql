-- AlterTable
ALTER TABLE "crm_leads"
ADD COLUMN IF NOT EXISTS "profile_tier" TEXT DEFAULT 'Standard',
ADD COLUMN IF NOT EXISTS "requirement" TEXT,
ADD COLUMN IF NOT EXISTS "is_opportunity" BOOLEAN DEFAULT false,
ADD COLUMN IF NOT EXISTS "estimated_value" DOUBLE PRECISION DEFAULT 0,
ADD COLUMN IF NOT EXISTS "currency" TEXT DEFAULT 'INR',
ADD COLUMN IF NOT EXISTS "opportunity_notes" TEXT;

-- CreateTable
CREATE TABLE "crm_email_lists" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_email_lists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_email_list_members" (
    "id" TEXT NOT NULL,
    "list_id" TEXT NOT NULL,
    "contact_id" TEXT NOT NULL,
    "status" TEXT DEFAULT 'Subscribed',
    "added_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_email_list_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_segments" (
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

-- CreateTable
CREATE TABLE "crm_email_templates" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT DEFAULT 'General',
    "subject" TEXT NOT NULL,
    "html_body" TEXT NOT NULL,
    "text_body" TEXT,
    "blocks_json" JSONB,
    "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_email_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_campaigns" (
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

-- CreateTable
CREATE TABLE "crm_campaign_events" (
    "id" TEXT NOT NULL,
    "campaign_id" TEXT NOT NULL,
    "contact_id" TEXT,
    "lead_id" TEXT,
    "recipient_email" TEXT NOT NULL,
    "recipient_name" TEXT,
    "event_type" TEXT NOT NULL,
    "details" TEXT,
    "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_campaign_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_crm_email_list_members_list_id" ON "crm_email_list_members"("list_id");

-- CreateIndex
CREATE INDEX "idx_crm_email_list_members_contact_id" ON "crm_email_list_members"("contact_id");

-- CreateIndex
CREATE UNIQUE INDEX "uq_crm_email_list_member" ON "crm_email_list_members"("list_id", "contact_id");

-- CreateIndex
CREATE INDEX "idx_crm_campaigns_status" ON "crm_campaigns"("status");

-- CreateIndex
CREATE INDEX "idx_crm_campaign_events_campaign_id" ON "crm_campaign_events"("campaign_id");

-- CreateIndex
CREATE INDEX "idx_crm_campaign_events_event_type" ON "crm_campaign_events"("event_type");

-- AddForeignKey
ALTER TABLE "crm_email_list_members" ADD CONSTRAINT "crm_email_list_members_list_id_fkey" FOREIGN KEY ("list_id") REFERENCES "crm_email_lists"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "crm_email_list_members" ADD CONSTRAINT "crm_email_list_members_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "crm_contacts"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "crm_campaigns" ADD CONSTRAINT "crm_campaigns_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "crm_email_templates"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "crm_campaigns" ADD CONSTRAINT "crm_campaigns_list_id_fkey" FOREIGN KEY ("list_id") REFERENCES "crm_email_lists"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "crm_campaigns" ADD CONSTRAINT "crm_campaigns_segment_id_fkey" FOREIGN KEY ("segment_id") REFERENCES "crm_segments"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "crm_campaign_events" ADD CONSTRAINT "crm_campaign_events_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "crm_campaigns"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
