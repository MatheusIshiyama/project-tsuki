CREATE TABLE `voice_channels` (
	`surface` text NOT NULL,
	`guild_id` text NOT NULL,
	`voice_channel_id` text NOT NULL,
	`text_channel_id` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`surface`, `voice_channel_id`)
);
