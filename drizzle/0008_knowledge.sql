CREATE TABLE `knowledge_items` (
	`id` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`url` text,
	`category` text,
	`project_id` text,
	`learning_path_id` text,
	`deleted_at` text,
	`embedding` blob,
	`embedding_model` text
);
--> statement-breakpoint
CREATE INDEX `knowledge_project_idx` ON `knowledge_items` (`project_id`);--> statement-breakpoint
CREATE INDEX `knowledge_url_idx` ON `knowledge_items` (`url`);--> statement-breakpoint
CREATE TABLE `knowledge_tags` (
	`item_id` text NOT NULL,
	`tag_id` text NOT NULL,
	PRIMARY KEY(`item_id`, `tag_id`),
	FOREIGN KEY (`item_id`) REFERENCES `knowledge_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `tags` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tags_name_unique` ON `tags` (`name`);