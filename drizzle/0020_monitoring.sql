CREATE TABLE `detections` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`at` text NOT NULL,
	`slot` text NOT NULL,
	`detector` text NOT NULL,
	`subject_type` text NOT NULL,
	`subject_id` text NOT NULL,
	`fingerprint` text NOT NULL,
	`severity` integer NOT NULL,
	`message` text NOT NULL,
	`decision` text NOT NULL,
	`cooldown_until` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `detections_fingerprint_unique` ON `detections` (`fingerprint`);--> statement-breakpoint
CREATE INDEX `detections_subject_idx` ON `detections` (`detector`,`subject_id`);--> statement-breakpoint
CREATE TABLE `monitor_cycles` (
	`slot` text PRIMARY KEY NOT NULL,
	`started_at` text NOT NULL,
	`finished_at` text,
	`findings_count` integer DEFAULT 0 NOT NULL,
	`ai_calls` integer DEFAULT 0 NOT NULL
);
