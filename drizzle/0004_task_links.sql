CREATE TABLE "external_links" (
	"provider" text NOT NULL,
	"entity_id" text NOT NULL,
	"external_id" text NOT NULL,
	"remote_updated_at" text NOT NULL,
	"local_updated_at" text NOT NULL,
	"synced_at" text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "external_links_entity_idx" ON "external_links" USING btree ("provider","entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "external_links_external_idx" ON "external_links" USING btree ("provider","external_id");