CREATE TABLE `watch_hits` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`topic_id` text NOT NULL,
	`url` text NOT NULL,
	`title` text NOT NULL,
	`notified` integer NOT NULL,
	FOREIGN KEY (`topic_id`) REFERENCES `watch_topics`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `watch_hits_topic_url_idx` ON `watch_hits` (`topic_id`,`url`);--> statement-breakpoint
CREATE TABLE `watch_topics` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`query` text NOT NULL,
	`frequency` text NOT NULL,
	`hour` integer NOT NULL,
	`active` integer NOT NULL,
	`last_run_at` text
);
