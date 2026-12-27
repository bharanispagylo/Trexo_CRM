-- CreateTable
CREATE TABLE IF NOT EXISTS "wishlists" (
    "id" TEXT NOT NULL,
    "list_id" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "project_id" TEXT,
    "project" TEXT,
    "created_at" TIMESTAMPTZ(6) DEFAULT CURRENT_TIMESTAMP,
    "created_by" TEXT,
    "creator_id" TEXT,
    "status" TEXT DEFAULT 'Open',
    "taken_by" TEXT,
    "taken_by_id" TEXT,
    "task_id" TEXT,
    "sort_order" INTEGER DEFAULT 0,

    CONSTRAINT "wishlists_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_wishlists_list_id" ON "wishlists"("list_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_wishlists_project_id" ON "wishlists"("project_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_wishlists_status" ON "wishlists"("status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "idx_wishlists_sort_order" ON "wishlists"("sort_order");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'wishlists_project_id_fkey'
    ) THEN
        ALTER TABLE "wishlists" ADD CONSTRAINT "wishlists_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
    END IF;
END $$;
