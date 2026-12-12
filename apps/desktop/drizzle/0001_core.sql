CREATE TABLE `application` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`job_id` integer NOT NULL,
	`cv_id` integer,
	`target_id` integer,
	`status` text NOT NULL,
	`apply_mode` text NOT NULL,
	`tailored_content` text,
	`tailored_source` text DEFAULT '' NOT NULL,
	`pdf_path` text DEFAULT '' NOT NULL,
	`cover_letter` text DEFAULT '' NOT NULL,
	`cover_letter_pdf_path` text DEFAULT '' NOT NULL,
	`form_answers` text DEFAULT '[]' NOT NULL,
	`checks` text DEFAULT '[]' NOT NULL,
	`lint_hints` text DEFAULT '[]' NOT NULL,
	`error` text DEFAULT '' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`screenshot_path` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`submitted_at` integer,
	FOREIGN KEY (`job_id`) REFERENCES `job`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `cv` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`label` text NOT NULL,
	`language` text DEFAULT 'en' NOT NULL,
	`format` text NOT NULL,
	`source` text NOT NULL,
	`content` text NOT NULL,
	`review` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `job` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`fingerprint` text NOT NULL,
	`alt_key` text NOT NULL,
	`source_id` text NOT NULL,
	`source_job_id` text NOT NULL,
	`url` text NOT NULL,
	`apply_url` text NOT NULL,
	`company` text NOT NULL,
	`title` text NOT NULL,
	`country` text NOT NULL,
	`city` text DEFAULT '' NOT NULL,
	`work_mode` text DEFAULT 'unknown' NOT NULL,
	`employment_type` text DEFAULT 'unknown' NOT NULL,
	`posted_at` integer,
	`salary_text` text DEFAULT '' NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`ats_type` text DEFAULT 'unknown' NOT NULL,
	`apply_mode` text DEFAULT 'manual' NOT NULL,
	`last_run_id` integer,
	`first_seen_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `job_fingerprint_idx` ON `job` (`fingerprint`);--> statement-breakpoint
CREATE TABLE `job_score` (
	`job_id` integer NOT NULL,
	`target_id` integer NOT NULL,
	`prompt_version` text NOT NULL,
	`score` real NOT NULL,
	`grade` text NOT NULL,
	`reasons` text NOT NULL,
	`salary_text` text DEFAULT '' NOT NULL,
	`ad_language` text DEFAULT '' NOT NULL,
	`eligible` integer DEFAULT true NOT NULL,
	`eligibility_note` text DEFAULT '' NOT NULL,
	`model` text DEFAULT '' NOT NULL,
	PRIMARY KEY(`job_id`, `target_id`, `prompt_version`),
	FOREIGN KEY (`job_id`) REFERENCES `job`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`target_id`) REFERENCES `job_target`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `job_target` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`label` text NOT NULL,
	`keywords` text DEFAULT '[]' NOT NULL,
	`exclude_keywords` text DEFAULT '[]' NOT NULL,
	`cv_id` integer,
	FOREIGN KEY (`cv_id`) REFERENCES `cv`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE TABLE `profile` (
	`id` integer PRIMARY KEY NOT NULL,
	`data` text NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `saved_job` (
	`job_id` integer PRIMARY KEY NOT NULL,
	`saved_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`job_id`) REFERENCES `job`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `search_run` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`filters` text NOT NULL,
	`status` text NOT NULL,
	`stats` text DEFAULT '{}' NOT NULL,
	`started_at` integer DEFAULT (unixepoch()) NOT NULL,
	`finished_at` integer
);
--> statement-breakpoint
CREATE TABLE `source` (
	`id` text PRIMARY KEY NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`added_by_user` integer DEFAULT false NOT NULL,
	`config` text DEFAULT '{}' NOT NULL
);
