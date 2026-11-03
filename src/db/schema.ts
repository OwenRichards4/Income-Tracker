import {
  pgSchema,
  pgTable,
  pgEnum,
  uuid,
  date,
  numeric,
  text,
  timestamp,
  smallint,
  boolean,
} from "drizzle-orm/pg-core";

// Fixed, app-defined categories — unlike roles, not something a user manages
// themselves, so a Postgres enum (not a lookup table) enforces valid values
// at the DB level. Order here is just declaration order; the app controls
// display order separately. Shifts with no shift type (the column is
// nullable) are treated as a "General" bucket by the app — e.g. servers,
// whose hours don't line up with any of these three at all, so forcing a
// choice would be pure friction with no real signal.
export const shiftTypeEnum = pgEnum("shift_type", ["opening", "bd", "closing"]);

// Supabase manages the `auth` schema; we reference it for FKs and RLS
// (auth.uid()) without owning or migrating it ourselves.
const authSchema = pgSchema("auth");
export const authUsers = authSchema.table("users", {
  id: uuid("id").primaryKey(),
});

// A user-defined position (Bartender, Server, Event Bar, ...), each with its
// own base hourly wage — replaces the single flat rate that used to live on
// `settings`, since different roles are paid differently.
export const roles = pgTable("roles", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => authUsers.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  baseHourlyRate: numeric("base_hourly_rate", { precision: 6, scale: 2 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const shifts = pgTable("shifts", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => authUsers.id, { onDelete: "cascade" }),
  // Nullable — a shift can be logged before any role has been set up.
  roleId: uuid("role_id").references(() => roles.id, { onDelete: "set null" }),
  // Nullable only because shifts logged before this field existed have no
  // value yet — the Add/Edit Tips form itself always requires picking one
  // going forward.
  shiftType: shiftTypeEnum("shift_type"),
  date: date("date").notNull(),
  hoursWorked: numeric("hours_worked", { precision: 5, scale: 2 }).notNull(),
  tipsAmount: numeric("tips_amount", { precision: 10, scale: 2 }).notNull(),
  // Nullable — null means "all of tipsAmount is cash" (every shift logged
  // before this field existed, plus any shift where the whole tip-out is
  // cash going forward). Set only for a "mixed" shift, where some tips are
  // walked out with in cash and the rest are card tips that route through
  // payroll instead — the two get very different tax treatment (cash has
  // no automatic withholding; card's will show up later in a paycheck's
  // gross pay), so the app needs to know the split, not just the total.
  cashTipsAmount: numeric("cash_tips_amount", { precision: 10, scale: 2 }),
  // Whether this shift's cash tips were declared to the employer (so payroll
  // already withheld Social Security/Medicare on them). Unreported cash tips
  // owe that 7.65% at filing time via Form 4137 — the Taxes page adds it.
  // Varies by job, hence per shift (preselected from settings).
  cashTipsReported: boolean("cash_tips_reported").notNull().default(false),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const wageEntries = pgTable("wage_entries", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => authUsers.id, { onDelete: "cascade" }),
  periodStart: date("period_start").notNull(),
  periodEnd: date("period_end").notNull(),
  grossPay: numeric("gross_pay", { precision: 10, scale: 2 }).notNull(),
  netPay: numeric("net_pay", { precision: 10, scale: 2 }).notNull(),
  // The date the check was actually paid — what the IRS uses to decide
  // which tax year a paycheck belongs to. Nullable for paychecks logged
  // before this existed; those fall back to periodEnd.
  payDate: date("pay_date"),
  // Federal income tax withheld on this check (one line of the pay stub,
  // part of gross − net). Optional; feeds the Taxes page's refund estimate.
  federalWithheld: numeric("federal_withheld", { precision: 10, scale: 2 }),
  notes: text("notes"),
  // Set once a user dismisses this entry's payroll-discrepancy warning (see
  // src/lib/payroll-discrepancy.ts) — suppresses it permanently rather than
  // it reappearing on every load.
  discrepancyDismissed: boolean("discrepancy_dismissed").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// One row per user.
export const settings = pgTable("settings", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => authUsers.id, { onDelete: "cascade" }),
  name: text("name"),
  state: text("state"),
  // One of src/lib/tax/federal.ts's FilingStatus values; null = not set yet.
  filingStatus: text("filing_status"),
  // Someone else can claim this user as a dependent — caps their standard
  // deduction (see src/lib/tax/federal.ts).
  claimedAsDependent: boolean("claimed_as_dependent").notNull().default(false),
  // Preselects the Add Tips form's per-shift "reported to employer" choice.
  defaultCashTipsReported: boolean("default_cash_tips_reported").notNull().default(false),
  // No longer used by the app (replaced by bracket math on the Taxes page);
  // kept so existing rows don't need a destructive migration.
  estimatedIncomeTaxRate: numeric("estimated_income_tax_rate", {
    precision: 5,
    scale: 4,
  })
    .notNull()
    .default("0.12"),
  // Fixed statutory rate; stored (not hardcoded) so it survives a law change
  // without a code deploy, but the app should treat it as reference-only.
  ficaRate: numeric("fica_rate", { precision: 5, scale: 4 })
    .notNull()
    .default("0.0765"),
  // Preselects the Add Tips form's per-shift "Tip type" toggle — for
  // someone whose job pays out cash+card every single shift, defaulting to
  // "All cash" and having to switch it every time is pure friction.
  defaultMixedTips: boolean("default_mixed_tips").notNull().default(false),
  weekStartDay: smallint("week_start_day").notNull().default(1), // 0 = Sunday, 1 = Monday
  defaultView: text("default_view").notNull().default("month"),
});
