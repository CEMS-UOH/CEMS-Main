-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'EVENT_MESSAGE';

-- AlterTable
ALTER TABLE "categories" ADD COLUMN     "isOther" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "events" ADD COLUMN     "customCategory" TEXT,
ADD COLUMN     "rejectionReason" TEXT;

-- CreateTable
CREATE TABLE "event_files" (
    "id" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "eventId" TEXT NOT NULL,

    CONSTRAINT "event_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "site_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "site_settings_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "event_files_eventId_idx" ON "event_files"("eventId");

-- AddForeignKey
ALTER TABLE "event_files" ADD CONSTRAINT "event_files_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Row Level Security on the new tables, like every other table (no policies: the API is the
-- only client; RLS only closes Supabase's public Data API). See docs/DATABASE.md.
ALTER TABLE "public"."event_files" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."site_settings" ENABLE ROW LEVEL SECURITY;

-- The one "Other" category. The UI shows it in the reader's language and asks the organizer
-- to name their category when they pick it.
INSERT INTO "categories" ("id", "name", "description", "isOther")
VALUES (gen_random_uuid()::text, 'Other', 'Anything that fits no other category - the organizer names it', true)
ON CONFLICT ("name") DO UPDATE SET "isOther" = true;
