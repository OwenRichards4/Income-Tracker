ALTER TABLE "settings" ADD COLUMN "claimed_as_dependent" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "default_cash_tips_reported" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "cash_tips_reported" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "wage_entries" ADD COLUMN "pay_date" date;--> statement-breakpoint
ALTER TABLE "wage_entries" ADD COLUMN "federal_withheld" numeric(10, 2);