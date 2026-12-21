CREATE TABLE `reminders` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`message` text NOT NULL,
	`first_at` text NOT NULL,
	`recurrence` text,
	`target_type` text,
	`target_id` text,
	`status` text NOT NULL
);
