CREATE TABLE `work_drafts` (
	`kind` text NOT NULL,
	`id` text NOT NULL,
	`revision` integer NOT NULL,
	`visible` integer NOT NULL,
	`deleted` integer NOT NULL,
	`document` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`kind`, `id`)
);
--> statement-breakpoint
CREATE TABLE `work_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`work_id` text NOT NULL,
	`document` text NOT NULL,
	`published_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `work_versions_work_idx` ON `work_versions` (`kind`,`work_id`);--> statement-breakpoint
ALTER TABLE `works` ADD `visible` integer DEFAULT true NOT NULL;