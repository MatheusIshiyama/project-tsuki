CREATE TABLE `workspace_channels` (
	`surface` text NOT NULL,
	`guild_id` text NOT NULL,
	`channel_id` text NOT NULL,
	`kind` text NOT NULL,
	`purpose` text NOT NULL,
	`status` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`surface`, `channel_id`),
	CONSTRAINT "workspace_channels_kind_check" CHECK("workspace_channels"."kind" IN ('project', 'area', 'log')),
	CONSTRAINT "workspace_channels_status_check" CHECK("workspace_channels"."status" IN ('active', 'archived')),
	CONSTRAINT "workspace_channels_created_by_check" CHECK("workspace_channels"."created_by" IN ('owner', 'character'))
);
--> statement-breakpoint
CREATE TABLE `workspace_threads` (
	`surface` text NOT NULL,
	`thread_id` text NOT NULL,
	`parent_channel_id` text NOT NULL,
	`purpose` text NOT NULL,
	`status` text NOT NULL,
	`summary` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`surface`, `thread_id`),
	CONSTRAINT "workspace_threads_status_check" CHECK("workspace_threads"."status" IN ('active', 'archived'))
);
--> statement-breakpoint
CREATE TABLE `workspaces` (
	`surface` text NOT NULL,
	`guild_id` text NOT NULL,
	`main_channel_id` text NOT NULL,
	`topics_channel_id` text,
	`audit_channel_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`surface`, `guild_id`)
);
