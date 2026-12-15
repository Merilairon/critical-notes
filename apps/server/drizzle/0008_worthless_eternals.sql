DROP INDEX `property_defs_key`;--> statement-breakpoint
ALTER TABLE `property_defs` ADD `deleted_at` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `property_defs_key_live` ON `property_defs` (`campaign_id`,`key`) WHERE "property_defs"."deleted_at" is null;