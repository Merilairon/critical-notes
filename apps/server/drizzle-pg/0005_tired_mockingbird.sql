CREATE TABLE "character_sheets" (
	"page_id" text PRIMARY KEY NOT NULL,
	"ruleset" text NOT NULL,
	"sheet_version" integer DEFAULT 1 NOT NULL,
	"build" jsonb NOT NULL,
	"derived" jsonb NOT NULL,
	"level_up_log" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"death_saves" jsonb DEFAULT '{"successes":0,"failures":0}'::jsonb NOT NULL,
	"conditions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"exhaustion" integer DEFAULT 0 NOT NULL,
	"concentration" text DEFAULT '' NOT NULL,
	"gm_notes" text DEFAULT '' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "players_can_create_characters" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "page_revisions" ADD COLUMN "sheet_payload" jsonb;--> statement-breakpoint
ALTER TABLE "character_sheets" ADD CONSTRAINT "character_sheets_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;