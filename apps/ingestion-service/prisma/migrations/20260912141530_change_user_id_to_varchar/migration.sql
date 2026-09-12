-- AlterTable
ALTER TABLE "events" ALTER COLUMN "user_id" SET DATA TYPE VARCHAR(255) USING "user_id"::text;

-- AlterTable
ALTER TABLE "attributes" ALTER COLUMN "user_id" SET DATA TYPE VARCHAR(255) USING "user_id"::text;
