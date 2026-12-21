CREATE TABLE "reviews" (
	"id" text PRIMARY KEY NOT NULL,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL,
	"period" text NOT NULL,
	"period_start" text NOT NULL,
	"stats" jsonb NOT NULL,
	"content" text NOT NULL,
	"retro" jsonb
);
--> statement-breakpoint
CREATE UNIQUE INDEX "reviews_period_idx" ON "reviews" USING btree ("period","period_start");