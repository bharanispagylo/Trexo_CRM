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
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "projects" (
    "id" TEXT NOT NULL,
    "project_no" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "client" TEXT,
    "client_id" TEXT,
    "status" TEXT DEFAULT 'Active',
    "estimated_hours" DOUBLE PRECISION DEFAULT 0,
    "actual_hours" DOUBLE PRECISION DEFAULT 0,
    "billable_hours" DOUBLE PRECISION DEFAULT 0,
    "members" TEXT DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "projects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clients" (
    "id" TEXT NOT NULL,
    "client_type" TEXT DEFAULT 'Direct',
    "parent_agency_id" TEXT,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "company" TEXT,
    "address" TEXT,
    "status" TEXT DEFAULT 'Active',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "estimations" (
    "id" TEXT NOT NULL,
    "estimation_no" TEXT,
    "task_name" TEXT NOT NULL,
    "description" TEXT,
    "estimated_hours" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "client" TEXT,
    "client_id" TEXT,
    "project_id" TEXT,
    "status" TEXT DEFAULT 'Pending',
    "task_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "estimations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_queries" (
    "id" TEXT NOT NULL,
    "query_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "sent_to" TEXT,
    "status" TEXT DEFAULT 'Open',
    "solved" BOOLEAN NOT NULL DEFAULT false,
    "priority" TEXT DEFAULT 'Medium',
    "projectId" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_queries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_attachments" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "uploaded_by" TEXT NOT NULL,
    "file_size" TEXT,
    "file_url" TEXT,
    "projectId" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task_lists" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "projectId" TEXT,
    "is_favorite" BOOLEAN DEFAULT false,
    "favorited_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_lists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teams" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT DEFAULT 'Employee',
    "designation" TEXT,
    "lead" TEXT,
    "members" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "teams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tasks" (
    "id" TEXT NOT NULL,
    "task_no" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "task_type" TEXT,
    "project_id" TEXT,
    "client_id" TEXT,
    "assignees" TEXT,
    "dueDate" TIMESTAMP(3),
    "status" TEXT DEFAULT 'To Do',
    "priority" TEXT DEFAULT 'Medium',
    "tag" TEXT,
    "assignedDate" TIMESTAMP(3),
    "delivered_date" TIMESTAMP(3),
    "isBillable" BOOLEAN NOT NULL DEFAULT false,
    "billable_amount" DOUBLE PRECISION DEFAULT 0,
    "estimated_hours" DOUBLE PRECISION DEFAULT 0,
    "approvedHours" DOUBLE PRECISION DEFAULT 0,
    "actualHours" DOUBLE PRECISION DEFAULT 0,
    "employee_hours" DOUBLE PRECISION DEFAULT 0,
    "taskListId" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attachments" TEXT,
    "created_by" TEXT,
    "creator_id" TEXT,
    "recurring_template_id" TEXT,
    "recurrence_frequency" TEXT,
    "recurrence_detail" TEXT,
    "next_occurrence" TIMESTAMP(3),
    "last_occurrence" TIMESTAMP(3),
    "parent_id" TEXT,

    CONSTRAINT "tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comments" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "likes" INTEGER NOT NULL DEFAULT 0,
    "reactions" JSONB DEFAULT '{}',
    "parentId" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "firstName" TEXT,
    "lastName" TEXT,
    "fullName" TEXT,
    "email" TEXT,
    "password" TEXT,
    "phone_no" TEXT,
    "emergency_no" TEXT,
    "type" TEXT DEFAULT 'Employee',
    "projectStatus" TEXT DEFAULT 'Inactive',
    "emp_id" TEXT,
    "designation" TEXT,
    "profile_image" TEXT,
    "role" TEXT DEFAULT 'User',
    "status" TEXT DEFAULT 'Active',
    "fcm_token" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_logs" (
    "id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "log_date" DATE NOT NULL,
    "hours_worked" DOUBLE PRECISION NOT NULL,
    "description" TEXT,
    "is_billed" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "work_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reports" (
    "id" TEXT NOT NULL,
    "task_no" TEXT,
    "title" TEXT NOT NULL,
    "company_name" TEXT,
    "project_name" TEXT,
    "project_id" TEXT,
    "client_id" TEXT,
    "assignees" TEXT,
    "billable_hours" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "already_billed" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "delivered_date" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_emp_id_key" ON "users"("emp_id");

-- CreateIndex
CREATE UNIQUE INDEX "role_permissions_role_key" ON "role_permissions"("role");

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clients" ADD CONSTRAINT "clients_parent_agency_id_fkey" FOREIGN KEY ("parent_agency_id") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "estimations" ADD CONSTRAINT "estimations_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "estimations" ADD CONSTRAINT "estimations_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "estimations" ADD CONSTRAINT "estimations_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_queries" ADD CONSTRAINT "project_queries_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_attachments" ADD CONSTRAINT "project_attachments_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_lists" ADD CONSTRAINT "task_lists_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_taskListId_fkey" FOREIGN KEY ("taskListId") REFERENCES "task_lists"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_recurring_template_id_fkey" FOREIGN KEY ("recurring_template_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_author_fkey" FOREIGN KEY ("author") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "comments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_logs" ADD CONSTRAINT "work_logs_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_logs" ADD CONSTRAINT "work_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE IF NOT EXISTS "holidays" (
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
CREATE TABLE IF NOT EXISTS "leaves" (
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
CREATE TABLE IF NOT EXISTS "leave_balances" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "user_name" TEXT NOT NULL DEFAULT 'Employee',
    "user_email" TEXT DEFAULT '',
    "role" TEXT DEFAULT 'Employee',
    "designation" TEXT DEFAULT '',
    "year" INTEGER NOT NULL DEFAULT 2026,
    "casual_total" DOUBLE PRECISION NOT NULL DEFAULT 12,
    "casual_used" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "medical_total" DOUBLE PRECISION NOT NULL DEFAULT 12,
    "medical_used" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "comp_off_total" DOUBLE PRECISION NOT NULL DEFAULT 2,
    "comp_off_used" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "paid_total" DOUBLE PRECISION NOT NULL DEFAULT 6,
    "paid_used" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "lop_days" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_balances_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "leave_balances_user_id_year_key" ON "leave_balances"("user_id", "year");


