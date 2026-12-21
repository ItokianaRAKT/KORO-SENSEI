CREATE TABLE "detections" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "detections_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"at" text NOT NULL,
	"slot" text NOT NULL,
	"detector" text NOT NULL,
	"subject_type" text NOT NULL,
	"subject_id" text NOT NULL,
	"fingerprint" text NOT NULL,
	"severity" integer NOT NULL,
	"message" text NOT NULL,
	"decision" text NOT NULL,
	"cooldown_until" text,
	CONSTRAINT "detections_fingerprint_unique" UNIQUE("fingerprint")
);
--> statement-breakpoint
CREATE TABLE "monitor_cycles" (
	"slot" text PRIMARY KEY NOT NULL,
	"started_at" text NOT NULL,
	"finished_at" text,
	"findings_count" integer DEFAULT 0 NOT NULL,
	"ai_calls" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX "detections_subject_idx" ON "detections" USING btree ("detector","subject_id");