-- Add source attribution detail field on CRM leads
ALTER TABLE "crm_leads"
  ADD COLUMN IF NOT EXISTS "source_detail" TEXT;
