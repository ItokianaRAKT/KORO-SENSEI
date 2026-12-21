CREATE TABLE `commitments` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`description` text NOT NULL,
	`context` text DEFAULT '' NOT NULL,
	`counterpart` text,
	`due_at` text,
	`status` text NOT NULL,
	`done_at` text
);
