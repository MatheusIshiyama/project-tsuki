CREATE TABLE `channel_configs` (
	`surface` text NOT NULL,
	`guild_id` text NOT NULL,
	`channel_id` text NOT NULL,
	`mode` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`surface`, `channel_id`),
	CONSTRAINT "channel_configs_mode_check" CHECK("channel_configs"."mode" IN ('personal', 'live', 'public'))
);
