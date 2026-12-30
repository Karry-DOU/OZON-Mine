CREATE TABLE `page_visit` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`event_id` text NOT NULL,
	`visited_at` integer NOT NULL,
	`user_id` text,
	`account` text,
	`module` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `page_visit_event_id_unique` ON `page_visit` (`event_id`);--> statement-breakpoint
CREATE INDEX `page_visit_time` ON `page_visit` (`visited_at`,`id`);--> statement-breakpoint
CREATE INDEX `page_visit_account_time` ON `page_visit` (`account`,`visited_at`,`id`);--> statement-breakpoint
CREATE INDEX `page_visit_module_time` ON `page_visit` (`module`,`visited_at`,`id`);