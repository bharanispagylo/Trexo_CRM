-- CreateTable
CREATE TABLE "attendance" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "emp_id" TEXT,
    "role" TEXT,
    "destination" TEXT,
    "date" DATE NOT NULL,
    "checkIn" TEXT,
    "checkOut" TEXT,
    "break_time" TEXT,
    "total_working_hrs" TEXT,
    "out_time_hrs" TEXT,
    "status" TEXT DEFAULT 'Present',
    "photo_url" TEXT,
    "location" TEXT,
    "out_photo_url" TEXT,
    "out_location" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holidays" (
    "id" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT DEFAULT 'Company Holiday',
    "icon" TEXT DEFAULT '🏢',
    "description" TEXT DEFAULT '',
    "is_leave" BOOLEAN NOT NULL DEFAULT true,
    "is_working_day" BOOLEAN NOT NULL DEFAULT false,
    "is_override" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "holidays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leaves" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "user_name" TEXT NOT NULL DEFAULT 'Employee',
    "user_email" TEXT DEFAULT '',
    "leave_type" TEXT NOT NULL,
    "start_date" TEXT NOT NULL,
    "end_date" TEXT NOT NULL,
    "day_type" TEXT DEFAULT 'Full Day',
    "total_days" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "reason" TEXT DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'Pending',
    "applied_on" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "action_by" TEXT,
    "action_date" TIMESTAMP(3),
    "rejection_reason" TEXT,

    CONSTRAINT "leaves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_balances" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "user_name" TEXT NOT NULL DEFAULT 'Employee',
    "user_email" TEXT DEFAULT '',
    "role" TEXT DEFAULT 'Employee',
    "designation" TEXT DEFAULT '',
    "join_date" TEXT,
    "year" INTEGER NOT NULL DEFAULT 2026,
    "casual_total" DOUBLE PRECISION NOT NULL DEFAULT 6,
    "casual_bf" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "casual_earn" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "casual_bf_manual" BOOLEAN NOT NULL DEFAULT false,
    "casual_used" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "medical_total" DOUBLE PRECISION NOT NULL DEFAULT 6,
    "medical_bf" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "medical_earn" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "medical_bf_manual" BOOLEAN NOT NULL DEFAULT false,
    "medical_used" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "comp_off_total" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "comp_off_used" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "paid_total" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "paid_used" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "lop_days" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_balances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_settings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "casual_per_month" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "sick_per_month" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
    "accrual_start_date" TEXT,
    "accrual_end_date" TEXT,
    "ledger_start_year" INTEGER,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_accrual_rules" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "casual_per_month" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "sick_per_month" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_accrual_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_rule_assignments" (
    "user_id" TEXT NOT NULL,
    "rule_id" TEXT,
    "accrual_start_date" TEXT,
    "accrual_end_date" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_rule_assignments_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "leave_carryover_limits" (
    "year" INTEGER NOT NULL,
    "max_days" DOUBLE PRECISION,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_carryover_limits_pkey" PRIMARY KEY ("year")
);

-- CreateTable
CREATE TABLE "comp_off_requests" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "user_name" TEXT NOT NULL,
    "work_date" TEXT NOT NULL,
    "days" DOUBLE PRECISION NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Pending',
    "rejection_reason" TEXT,
    "action_by" TEXT,
    "action_date" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "comp_off_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leave_assignment_history" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "user_name" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "entry_type" TEXT NOT NULL,
    "leave_type" TEXT,
    "days" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "year" INTEGER NOT NULL,
    "period" TEXT,
    "rule_id" TEXT,
    "rule_name" TEXT,
    "effective_date" TEXT NOT NULL,
    "remarks" TEXT,
    "assigned_by_id" TEXT,
    "assigned_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_assignment_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_document_types" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "optional_roles" JSONB NOT NULL DEFAULT '[]',
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_document_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_documents" (
    "id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "document_name" TEXT NOT NULL,
    "is_required" BOOLEAN NOT NULL DEFAULT true,
    "is_custom" BOOLEAN NOT NULL DEFAULT false,
    "required_override" BOOLEAN,
    "status" TEXT NOT NULL DEFAULT 'Not Uploaded',
    "current_version" INTEGER NOT NULL DEFAULT 0,
    "file_name" TEXT,
    "mime_type" TEXT,
    "file_size" INTEGER,
    "storage_provider" TEXT,
    "storage_path" TEXT,
    "uploaded_by_id" TEXT,
    "uploaded_at" TIMESTAMP(3),
    "reviewed_by_id" TEXT,
    "reviewed_by_name" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "rejection_reason" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_document_versions" (
    "id" TEXT NOT NULL,
    "document_id" TEXT NOT NULL,
    "employee_id" TEXT NOT NULL,
    "version_number" INTEGER NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT,
    "file_size" INTEGER,
    "storage_provider" TEXT NOT NULL,
    "storage_path" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Pending Verification',
    "rejection_reason" TEXT,
    "uploaded_by_id" TEXT,
    "uploaded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_by_id" TEXT,
    "reviewed_by_name" TEXT,
    "reviewed_at" TIMESTAMP(3),

    CONSTRAINT "employee_document_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "password_resets" (
    "email" TEXT NOT NULL,
    "code_hash" TEXT,
    "token_hash" TEXT,
    "guesses" INTEGER NOT NULL DEFAULT 0,
    "codes_sent" INTEGER NOT NULL DEFAULT 1,
    "window_start" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "password_resets_pkey" PRIMARY KEY ("email")
);

-- CreateTable
CREATE TABLE "employee_profiles" (
    "user_id" TEXT NOT NULL,
    "lifecycle" TEXT NOT NULL DEFAULT 'Active',
    "department_id" TEXT,
    "manager_id" TEXT,
    "join_date" TEXT,
    "employment_type" TEXT,
    "work_location" TEXT,
    "work_mode" TEXT,
    "office_days" JSONB NOT NULL DEFAULT '[]',
    "probation_end_date" TEXT,
    "date_of_birth" TEXT,
    "gender" TEXT,
    "blood_group" TEXT,
    "personal_email" TEXT,
    "street" TEXT,
    "city" TEXT,
    "state" TEXT,
    "pincode" TEXT,
    "country" TEXT,
    "emergency_name" TEXT,
    "emergency_relation" TEXT,
    "emergency_phone" TEXT,
    "education" JSONB NOT NULL DEFAULT '[]',
    "experience" JSONB NOT NULL DEFAULT '[]',
    "training" JSONB NOT NULL DEFAULT '[]',
    "self_edit" BOOLEAN NOT NULL DEFAULT true,
    "exit_type" TEXT,
    "resignation_date" TEXT,
    "last_working_day" TEXT,
    "exit_reason" TEXT,
    "exited_at" TIMESTAMP(3),
    "exited_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_profiles_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "company_policies" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "body" JSONB,
    "system_key" TEXT,
    "is_placeholder" BOOLEAN NOT NULL DEFAULT false,
    "updated_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_document_files" (
    "id" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_document_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "onboarding_photos" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "onboarding_photos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policy_signatures" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "policy_id" TEXT NOT NULL,
    "policy_updated_at" TIMESTAMP(3) NOT NULL,
    "signed_name" TEXT NOT NULL,
    "signed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "title" TEXT NOT NULL,
    "body" JSONB,
    "content" TEXT NOT NULL,
    "documents" JSONB,

    CONSTRAINT "policy_signatures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "offer_letters" (
    "user_id" TEXT NOT NULL,
    "offer_name" TEXT NOT NULL,
    "offer_mime" TEXT NOT NULL,
    "offer_size" INTEGER NOT NULL,
    "offer_data" BYTEA NOT NULL,
    "offer_uploaded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "offer_uploaded_by" TEXT,
    "signed_name" TEXT,
    "signed_mime" TEXT,
    "signed_size" INTEGER,
    "signed_data" BYTEA,
    "signed_uploaded_at" TIMESTAMP(3),

    CONSTRAINT "offer_letters_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "policy_documents" (
    "id" TEXT NOT NULL,
    "policy_id" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "file_size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "policy_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_list_items" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_list_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_checklist_items" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "process" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "is_done" BOOLEAN NOT NULL DEFAULT false,
    "done_at" TIMESTAMP(3),
    "done_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "step_key" TEXT,
    "details" JSONB,

    CONSTRAINT "employee_checklist_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "leave_balances_user_id_year_key" ON "leave_balances"("user_id", "year");

-- CreateIndex
CREATE INDEX "comp_off_requests_user_id_idx" ON "comp_off_requests"("user_id");

-- CreateIndex
CREATE INDEX "leave_assignment_history_user_id_year_idx" ON "leave_assignment_history"("user_id", "year");

-- CreateIndex
CREATE INDEX "employee_documents_employee_id_idx" ON "employee_documents"("employee_id");

-- CreateIndex
CREATE INDEX "employee_document_versions_document_id_idx" ON "employee_document_versions"("document_id");

-- CreateIndex
CREATE INDEX "employee_document_versions_employee_id_idx" ON "employee_document_versions"("employee_id");

-- CreateIndex
CREATE INDEX "employee_profiles_manager_id_idx" ON "employee_profiles"("manager_id");

-- CreateIndex
CREATE UNIQUE INDEX "company_policies_system_key_key" ON "company_policies"("system_key");

-- CreateIndex
CREATE INDEX "onboarding_photos_user_id_idx" ON "onboarding_photos"("user_id");

-- CreateIndex
CREATE INDEX "policy_signatures_user_id_policy_id_idx" ON "policy_signatures"("user_id", "policy_id");

-- CreateIndex
CREATE INDEX "policy_documents_policy_id_idx" ON "policy_documents"("policy_id");

-- CreateIndex
CREATE INDEX "employee_checklist_items_user_id_idx" ON "employee_checklist_items"("user_id");

-- AddForeignKey
ALTER TABLE "leave_rule_assignments" ADD CONSTRAINT "leave_rule_assignments_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "leave_accrual_rules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_documents" ADD CONSTRAINT "employee_documents_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_document_versions" ADD CONSTRAINT "employee_document_versions_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "employee_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "policy_documents" ADD CONSTRAINT "policy_documents_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "company_policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

