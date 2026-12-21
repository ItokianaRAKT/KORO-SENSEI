CREATE TABLE `audit_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`at` text NOT NULL,
	`actor` text NOT NULL,
	`action` text NOT NULL,
	`capability` text,
	`target_type` text,
	`target_id` text,
	`payload` text,
	`result` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `audit_log_at_idx` ON `audit_log` (`at`);--> statement-breakpoint
CREATE TABLE `pending_confirmations` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`action` text NOT NULL,
	`capability` text NOT NULL,
	`summary` text NOT NULL,
	`payload` text NOT NULL,
	`status` text NOT NULL,
	`expires_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `permissions` (
	`capability` text PRIMARY KEY NOT NULL,
	`level` text NOT NULL,
	`updated_at` text NOT NULL
);
