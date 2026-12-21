CREATE TABLE `memories` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`kind` text NOT NULL,
	`content` text NOT NULL,
	`importance` integer NOT NULL,
	`source` text NOT NULL,
	`source_ref` text,
	`superseded_by` text,
	`deleted_at` text,
	`embedding` blob,
	`embedding_model` text
);
--> statement-breakpoint
CREATE INDEX `memories_active_idx` ON `memories` (`deleted_at`,`superseded_by`);