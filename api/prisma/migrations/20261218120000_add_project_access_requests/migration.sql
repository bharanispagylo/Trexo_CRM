-- CreateTable
CREATE TABLE IF NOT EXISTS "project_access_requests" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'Pending',
    "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_access_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_project_access_requests_project_id" ON "project_access_requests"("project_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_project_access_requests_user_id" ON "project_access_requests"("user_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_project_access_requests_status" ON "project_access_requests"("status");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'project_access_requests_project_id_fkey'
    ) THEN
        ALTER TABLE "project_access_requests" ADD CONSTRAINT "project_access_requests_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
    END IF;
END $$;

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'project_access_requests_user_id_fkey'
    ) THEN
        ALTER TABLE "project_access_requests" ADD CONSTRAINT "project_access_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
    END IF;
END $$;
