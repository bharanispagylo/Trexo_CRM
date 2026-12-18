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
    "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
    "favorited_by" TEXT DEFAULT '',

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
    "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "estimations" (
    "id" TEXT NOT NULL,
    "estimation_no" TEXT,
    "task_name" TEXT NOT NULL,
    "description" TEXT,
    "estimated_hours" DOUBLE PRECISION DEFAULT 0,
    "client" TEXT,
    "client_id" TEXT,
    "project_id" TEXT,
    "status" TEXT DEFAULT 'Pending',
    "task_id" TEXT,
    "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,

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
    "solved" BOOLEAN DEFAULT false,
    "priority" TEXT DEFAULT 'Medium',
    "projectId" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,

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
    "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task_lists" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "projectId" TEXT,
    "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
    "is_favorite" BOOLEAN DEFAULT false,
    "favorited_by" TEXT,

    CONSTRAINT "task_lists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "teams" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT DEFAULT 'Employee',
    "designation" TEXT,
    "lead" TEXT,
    "members" INTEGER DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,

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
    "dueDate" TIMESTAMPTZ(6),
    "status" TEXT DEFAULT 'To Do',
    "priority" TEXT DEFAULT 'Medium',
    "tag" TEXT,
    "assignedDate" TIMESTAMPTZ(6),
    "delivered_date" TIMESTAMPTZ(6),
    "isBillable" BOOLEAN DEFAULT false,
    "billable_amount" DOUBLE PRECISION DEFAULT 0,
    "estimated_hours" DOUBLE PRECISION DEFAULT 0,
    "approvedHours" DOUBLE PRECISION DEFAULT 0,
    "actualHours" DOUBLE PRECISION DEFAULT 0,
    "employee_hours" DOUBLE PRECISION DEFAULT 0,
    "taskListId" TEXT,
    "attachments" TEXT,
    "parent_id" TEXT,
    "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
    "startDate" TIMESTAMP(6),
    "endDate" TIMESTAMP(6),
    "created_by" TEXT,
    "creator_id" TEXT,
    "recurring_template_id" TEXT,
    "recurrence_frequency" TEXT,
    "recurrence_detail" TEXT,
    "next_occurrence" TIMESTAMP(6),
    "last_occurrence" TIMESTAMP(6),

    CONSTRAINT "tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comments" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "likes" INTEGER DEFAULT 0,
    "reactions" JSONB DEFAULT '{}',
    "parentId" TEXT,
    "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,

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
    "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,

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
    "is_billed" BOOLEAN DEFAULT false,
    "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "work_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "is_read" BOOLEAN DEFAULT false,
    "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,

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
    "billable_hours" DOUBLE PRECISION DEFAULT 0.0,
    "already_billed" DOUBLE PRECISION DEFAULT 0.0,
    "delivered_date" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_projects_client_id" ON "projects"("client_id");

-- CreateIndex
CREATE INDEX "idx_clients_parent_agency_id" ON "clients"("parent_agency_id");

-- CreateIndex
CREATE INDEX "idx_project_queries_project_id" ON "project_queries"("projectId");

-- CreateIndex
CREATE INDEX "idx_project_attachments_project_id" ON "project_attachments"("projectId");

-- CreateIndex
CREATE INDEX "idx_task_lists_project_id" ON "task_lists"("projectId");

-- CreateIndex
CREATE INDEX "idx_tasks_parent_id" ON "tasks"("parent_id");

-- CreateIndex
CREATE INDEX "idx_tasks_project_id" ON "tasks"("project_id");

-- CreateIndex
CREATE INDEX "idx_tasks_status" ON "tasks"("status");

-- CreateIndex
CREATE INDEX "idx_tasks_task_list_id" ON "tasks"("taskListId");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_emp_id_key" ON "users"("emp_id");

-- CreateIndex
CREATE INDEX "idx_work_logs_log_date" ON "work_logs"("log_date");

-- CreateIndex
CREATE INDEX "idx_work_logs_task_id" ON "work_logs"("task_id");

-- CreateIndex
CREATE INDEX "idx_work_logs_user_id" ON "work_logs"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "role_permissions_role_key" ON "role_permissions"("role");

-- CreateIndex
CREATE INDEX "idx_notifications_user_id" ON "notifications"("user_id");

-- CreateIndex
CREATE INDEX "idx_reports_client_id" ON "reports"("client_id");

-- CreateIndex
CREATE INDEX "idx_reports_project_id" ON "reports"("project_id");

-- AddForeignKey
ALTER TABLE "projects" ADD CONSTRAINT "projects_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "clients" ADD CONSTRAINT "clients_parent_agency_id_fkey" FOREIGN KEY ("parent_agency_id") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "estimations" ADD CONSTRAINT "estimations_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "estimations" ADD CONSTRAINT "estimations_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "estimations" ADD CONSTRAINT "estimations_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "project_queries" ADD CONSTRAINT "project_queries_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "project_attachments" ADD CONSTRAINT "project_attachments_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "task_lists" ADD CONSTRAINT "task_lists_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_taskListId_fkey" FOREIGN KEY ("taskListId") REFERENCES "task_lists"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_author_fkey" FOREIGN KEY ("author") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "comments"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "work_logs" ADD CONSTRAINT "work_logs_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "work_logs" ADD CONSTRAINT "work_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

