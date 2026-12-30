CREATE TABLE `sku_category` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sku_category_name_key_unique` ON `sku_category` (`name_key`);--> statement-breakpoint
CREATE TABLE `sku_category_product` (
	`store_id` text NOT NULL,
	`client_id` text NOT NULL,
	`sku` text NOT NULL,
	`offer` text NOT NULL,
	`name` text NOT NULL,
	`category_id` text,
	PRIMARY KEY(`store_id`, `client_id`, `sku`),
	FOREIGN KEY (`category_id`) REFERENCES `sku_category`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `sku_category_product_category` ON `sku_category_product` (`category_id`);