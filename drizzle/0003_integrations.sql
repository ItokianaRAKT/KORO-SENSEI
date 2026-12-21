CREATE TABLE "integration_accounts" (
	"provider" text PRIMARY KEY NOT NULL,
	"secret" text NOT NULL,
	"scopes" text NOT NULL,
	"status" text NOT NULL,
	"last_error" text,
	"connected_at" text NOT NULL,
	"updated_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "oauth_pending" (
	"provider" text PRIMARY KEY NOT NULL,
	"state" text NOT NULL,
	"verifier" text NOT NULL,
	"expires_at" text NOT NULL
);
