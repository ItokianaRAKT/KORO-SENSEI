CREATE TABLE `decisions` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`question` text NOT NULL,
	`options` text NOT NULL,
	`analysis` text,
	`choice` text,
	`reasons` text,
	`review_at` text,
	`outcome` text,
	`status` text NOT NULL
);
