-- Add alternate email field for visiting cards with two email addresses
ALTER TABLE "crm_scanned_contacts"
  ADD COLUMN IF NOT EXISTS "alternate_email" TEXT;
