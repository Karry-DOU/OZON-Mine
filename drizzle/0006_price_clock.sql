CREATE TABLE `price_clock_queue` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`due` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `price_clock_due` ON `price_clock_queue` (`due`);--> statement-breakpoint
CREATE INDEX `price_clock_owner` ON `price_clock_queue` (`owner`,`due`);--> statement-breakpoint
CREATE TABLE `price_clock_ticket` (
	`scope` text PRIMARY KEY NOT NULL,
	`ticket` text NOT NULL,
	`expires` text NOT NULL
);
