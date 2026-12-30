CREATE TABLE `plan_status_audit` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`store_id` text NOT NULL,
	`client_id` text NOT NULL,
	`plan_key` text NOT NULL,
	`action` text NOT NULL,
	`before_status` text NOT NULL,
	`after_status` text NOT NULL,
	`subject` text NOT NULL,
	`actor` text NOT NULL,
	`at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `plan_status_audit_lookup` ON `plan_status_audit` (`store_id`,`client_id`,`plan_key`,`id`);--> statement-breakpoint
CREATE TABLE `plan_status_control` (
	`store_id` text NOT NULL,
	`client_id` text NOT NULL,
	`plan_key` text NOT NULL,
	`revision` integer NOT NULL,
	`manual` text,
	`fallback` text NOT NULL,
	`synced` text,
	`snapshot` text NOT NULL,
	PRIMARY KEY(`store_id`, `client_id`, `plan_key`)
);
