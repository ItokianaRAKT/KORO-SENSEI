CREATE TABLE `research_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`query` text NOT NULL,
	`provider` text NOT NULL,
	`results` text NOT NULL,
	`summary` text NOT NULL
);
