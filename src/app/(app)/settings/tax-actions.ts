"use server";

import { eq } from "drizzle-orm";
import { db } from "@/db";
import { settings } from "@/db/schema";
import { createClient } from "@/lib/supabase/server";
import { isFilingStatus, type FilingStatus } from "@/lib/tax/federal";

export interface TaxSettings {
  // Null until the user picks one in Settings — the Taxes page asks for it.
  filingStatus: FilingStatus | null;
  claimedAsDependent: boolean;
  // Preselects the Add Tips form's per-shift "Tip type" toggle.
  defaultMixedTips: boolean;
  // Preselects the Add Tips form's per-shift "reported to employer" choice.
  defaultCashTipsReported: boolean;
}

export type TaxSettingsPatch = Partial<TaxSettings>;

const DEFAULT_TAX_SETTINGS: TaxSettings = {
  filingStatus: null,
  claimedAsDependent: false,
  defaultMixedTips: false,
  defaultCashTipsReported: false,
};

async function getCurrentUserId(): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

function toTaxSettings(row: typeof settings.$inferSelect | undefined): TaxSettings {
  if (!row) return DEFAULT_TAX_SETTINGS;
  return {
    filingStatus: isFilingStatus(row.filingStatus) ? row.filingStatus : null,
    claimedAsDependent: row.claimedAsDependent,
    defaultMixedTips: row.defaultMixedTips,
    defaultCashTipsReported: row.defaultCashTipsReported,
  };
}

export async function getTaxSettings(): Promise<TaxSettings> {
  const userId = await getCurrentUserId();
  if (!userId) return DEFAULT_TAX_SETTINGS;

  const [row] = await db.select().from(settings).where(eq(settings.userId, userId));
  return toTaxSettings(row);
}

export async function updateTaxSettings(patch: TaxSettingsPatch): Promise<TaxSettings> {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error("Not signed in");
  if (patch.filingStatus !== undefined && patch.filingStatus !== null && !isFilingStatus(patch.filingStatus)) {
    throw new Error("Invalid filing status");
  }

  // Only the fields actually being changed — never overwrite the rest.
  const values: Partial<typeof settings.$inferInsert> = {};
  if (patch.filingStatus !== undefined) values.filingStatus = patch.filingStatus;
  if (patch.claimedAsDependent !== undefined) values.claimedAsDependent = patch.claimedAsDependent;
  if (patch.defaultMixedTips !== undefined) values.defaultMixedTips = patch.defaultMixedTips;
  if (patch.defaultCashTipsReported !== undefined) {
    values.defaultCashTipsReported = patch.defaultCashTipsReported;
  }
  if (Object.keys(values).length === 0) return getTaxSettings();

  const [row] = await db
    .insert(settings)
    .values({ userId, ...values })
    .onConflictDoUpdate({ target: settings.userId, set: values })
    .returning();

  return toTaxSettings(row);
}
