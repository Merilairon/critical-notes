DROP INDEX "property_defs_key";--> statement-breakpoint
ALTER TABLE "property_defs" ADD COLUMN "deleted_at" bigint;--> statement-breakpoint
CREATE UNIQUE INDEX "property_defs_key_live" ON "property_defs" USING btree ("campaign_id","key") WHERE "property_defs"."deleted_at" is null;