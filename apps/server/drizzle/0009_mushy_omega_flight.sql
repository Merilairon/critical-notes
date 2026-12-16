CREATE TABLE `character_sheets` (
	`page_id` text PRIMARY KEY NOT NULL,
	`ruleset` text NOT NULL,
	`sheet_version` integer DEFAULT 1 NOT NULL,
	`build` text NOT NULL,
	`derived` text NOT NULL,
	`level_up_log` text DEFAULT '[]' NOT NULL,
	`death_saves` text DEFAULT '{"successes":0,"failures":0}' NOT NULL,
	`conditions` text DEFAULT '[]' NOT NULL,
	`exhaustion` integer DEFAULT 0 NOT NULL,
	`concentration` text DEFAULT '' NOT NULL,
	`gm_notes` text DEFAULT '' NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`page_id`) REFERENCES `pages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `campaigns` ADD `players_can_create_characters` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `page_revisions` ADD `sheet_payload` text;