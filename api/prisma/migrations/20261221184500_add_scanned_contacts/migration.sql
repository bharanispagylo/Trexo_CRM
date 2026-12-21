-- Staging repository for scanned visiting cards before converting to Contacts or Leads
CREATE TABLE IF NOT EXISTS "crm_scanned_contacts" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "company" TEXT,
  "designation" TEXT,
  "email" TEXT,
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
CREATE INDEX IF NOT EXISTS "idx_crm_scanned_contacts_status" ON "crm_scanned_contacts"("status");
