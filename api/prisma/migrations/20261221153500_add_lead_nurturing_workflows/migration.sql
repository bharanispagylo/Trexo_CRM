-- Lead Nurturing Workflows, Multi-step Sequences & Lead Enrollments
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
CREATE INDEX IF NOT EXISTS "idx_crm_nurturing_steps_workflow_id" ON "crm_nurturing_steps"("workflow_id");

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
CREATE UNIQUE INDEX IF NOT EXISTS "uq_crm_nurturing_enrollment" ON "crm_nurturing_enrollments"("workflow_id", "lead_id");
CREATE INDEX IF NOT EXISTS "idx_crm_nurturing_enrollments_workflow_id" ON "crm_nurturing_enrollments"("workflow_id");
CREATE INDEX IF NOT EXISTS "idx_crm_nurturing_enrollments_lead_id" ON "crm_nurturing_enrollments"("lead_id");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_nurturing_steps_workflow_id_fkey') THEN
    ALTER TABLE "crm_nurturing_steps"
      ADD CONSTRAINT "crm_nurturing_steps_workflow_id_fkey"
      FOREIGN KEY ("workflow_id") REFERENCES "crm_nurturing_workflows"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_nurturing_enrollments_workflow_id_fkey') THEN
    ALTER TABLE "crm_nurturing_enrollments"
      ADD CONSTRAINT "crm_nurturing_enrollments_workflow_id_fkey"
      FOREIGN KEY ("workflow_id") REFERENCES "crm_nurturing_workflows"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_nurturing_enrollments_lead_id_fkey') THEN
    ALTER TABLE "crm_nurturing_enrollments"
      ADD CONSTRAINT "crm_nurturing_enrollments_lead_id_fkey"
      FOREIGN KEY ("lead_id") REFERENCES "crm_leads"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
  END IF;
END $$;
