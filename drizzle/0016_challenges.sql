CREATE TABLE `challenges` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`category` text NOT NULL,
	`title` text NOT NULL,
	`description` text NOT NULL,
	`difficulty` integer NOT NULL,
	`estimate_min` integer,
	`due_at` text,
	`status` text NOT NULL,
	`result` text,
	`score` integer,
	`feedback` text,
	`completed_at` text,
	`path_id` text,
	FOREIGN KEY (`path_id`) REFERENCES `learning_paths`(`id`) ON UPDATE no action ON DELETE set null
);
