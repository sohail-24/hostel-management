CREATE TYPE "public"."pricing_basis" AS ENUM('PER_BED', 'PER_ROOM');--> statement-breakpoint
ALTER TABLE "rooms" ADD COLUMN "pricing_basis" "pricing_basis" DEFAULT 'PER_BED' NOT NULL;
