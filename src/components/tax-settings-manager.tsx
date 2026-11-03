"use client";

import { useState } from "react";
import { useTaxSettings } from "@/lib/use-tax-settings";
import { PillSelect } from "@/components/pill-select";
import { FILING_STATUS_LABELS, type FilingStatus } from "@/lib/tax/federal";
import type { TaxSettingsPatch } from "@/app/(app)/settings/tax-actions";

const FILING_STATUS_OPTIONS = (Object.entries(FILING_STATUS_LABELS) as [FilingStatus, string][]).map(
  ([value, label]) => ({ value, label }),
);

const YES_NO = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
];

export function TaxSettingsManager() {
  const { taxSettings, loaded, updateTaxSettings } = useTaxSettings();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(patch: TaxSettingsPatch) {
    setSaving(true);
    setError(null);
    try {
      await updateTaxSettings(patch);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save — try again.");
    } finally {
      setSaving(false);
    }
  }

  if (!loaded || !taxSettings) {
    return <div className="h-24 animate-pulse rounded-lg bg-muted" />;
  }

  return (
    <div className="space-y-5">
      <div>
        <p className="text-sm font-medium">Filing status</p>
        <p className="mt-1 text-xs text-muted-foreground">
          How you&apos;ll file your federal return — sets your standard
          deduction and tax brackets on the Taxes page.
        </p>
        <div className="mt-2">
          <PillSelect
            ariaLabel="Filing status"
            options={FILING_STATUS_OPTIONS}
            value={taxSettings.filingStatus}
            onChange={(value) => value && save({ filingStatus: value as FilingStatus })}
          />
        </div>
      </div>

      <div>
        <p className="text-sm font-medium">Can someone claim you as a dependent?</p>
        <p className="mt-1 text-xs text-muted-foreground">
          For example, a parent claiming you on their return. This lowers your
          standard deduction.
        </p>
        <div className="mt-2">
          <PillSelect
            ariaLabel="Claimed as a dependent"
            options={YES_NO}
            value={taxSettings.claimedAsDependent ? "yes" : "no"}
            onChange={(value) => value && save({ claimedAsDependent: value === "yes" })}
          />
        </div>
      </div>

      <div>
        <p className="text-sm font-medium">Default tip type</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Preselects the Add Tips form&apos;s tip type for a new shift — switch
          it per shift there any time. &quot;Mixed&quot; is for jobs where
          card tips route through payroll and only cash is handed to you
          directly.
        </p>
        <div className="mt-2">
          <PillSelect
            ariaLabel="Default tip type"
            options={[
              { value: "cash", label: "All cash" },
              { value: "mixed", label: "Mixed" },
            ]}
            value={taxSettings.defaultMixedTips ? "mixed" : "cash"}
            onChange={(value) => value && save({ defaultMixedTips: value === "mixed" })}
          />
        </div>
      </div>

      <div>
        <p className="text-sm font-medium">Do you report cash tips to your employer?</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Preselects this for each new shift — change it per shift if it
          differs between jobs. Reported cash tips have Social Security and
          Medicare taken out of your paycheck; unreported ones owe it when
          you file.
        </p>
        <div className="mt-2">
          <PillSelect
            ariaLabel="Default cash tips reported"
            options={YES_NO}
            value={taxSettings.defaultCashTipsReported ? "yes" : "no"}
            onChange={(value) => value && save({ defaultCashTipsReported: value === "yes" })}
          />
        </div>
      </div>

      {saving && <p className="text-xs text-muted-foreground">Saving…</p>}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
