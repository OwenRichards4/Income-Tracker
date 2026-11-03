"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { useShifts } from "@/lib/use-shifts";
import { useWageEntries } from "@/lib/use-wage-entries";
import { useTaxSettings } from "@/lib/use-tax-settings";
import { useIsDemoMode } from "@/lib/demo/context";
import {
  estimateFederal,
  FILING_STATUS_LABELS,
  isSupportedTaxYear,
  type FederalEstimate,
} from "@/lib/tax/federal";

// Same green/red as the dashboard's metric-card tones (contrast-checked
// there against both card surfaces).
const POSITIVE = "text-[#0ca30c]";
const NEGATIVE = "text-[#ef4444]";
const WARNING_COLOR = "#d97706";

function money(n: number): string {
  return `$${n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function Row({
  label,
  value,
  sign,
  strong,
}: {
  label: string;
  value: number;
  sign?: "+" | "−" | "=";
  strong?: boolean;
}) {
  return (
    <div
      className={`flex items-baseline justify-between gap-4 py-1.5 text-sm ${
        strong ? "border-t border-border pt-2.5 font-semibold text-foreground" : "text-muted-foreground"
      }`}
    >
      <span>
        {sign && <span className="mr-1.5 inline-block w-3 text-center">{sign}</span>}
        {label}
      </span>
      <span className={strong ? "text-foreground" : "text-foreground/90"}>{money(value)}</span>
    </div>
  );
}

export function TaxesView() {
  const isDemo = useIsDemoMode();
  const { shifts, loaded: shiftsLoaded } = useShifts();
  const { wageEntries, loaded: wageEntriesLoaded } = useWageEntries();
  const { taxSettings, loaded: taxSettingsLoaded } = useTaxSettings();

  // Browser's own clock, filled after mount (no server/client mismatch).
  const [year, setYear] = useState<number | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setYear(new Date().getFullYear());
  }, []);

  if (!year || !shiftsLoaded || !wageEntriesLoaded || !taxSettingsLoaded || !taxSettings) {
    return <div className="mt-6 h-[420px] animate-pulse rounded-xl border border-border bg-card" />;
  }

  if (!isSupportedTaxYear(year)) {
    return (
      <div className="mt-6 rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
        Tax figures for {year} aren&apos;t available in the app yet — they&apos;re
        added once the IRS publishes them for the year.
      </div>
    );
  }

  const filingStatus = taxSettings.filingStatus ?? "single";
  const estimate = estimateFederal({
    year,
    shifts,
    wageEntries,
    filingStatus,
    claimedAsDependent: taxSettings.claimedAsDependent,
  }) as FederalEstimate;

  const refund = estimate.balance >= 0;
  const capPct = Math.min(100, (estimate.totalTips / 25_000) * 100);
  const settingsHref = isDemo ? null : "/settings";

  return (
    <div className="mt-6 space-y-6">
      {/* Filing setup */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <span>
          {FILING_STATUS_LABELS[filingStatus]}
          {taxSettings.claimedAsDependent && " · claimed as a dependent"}
        </span>
        {settingsHref && (
          <Link href={settingsHref} className="font-medium text-accent hover:underline">
            Change in Settings
          </Link>
        )}
      </div>

      {!taxSettings.filingStatus && settingsHref && (
        <p className="rounded-lg bg-muted px-4 py-3 text-sm text-foreground">
          You haven&apos;t picked a filing status yet, so this assumes Single.{" "}
          <Link href={settingsHref} className="font-medium text-accent hover:underline">
            Set it in Settings
          </Link>
          .
        </p>
      )}

      {/* Headline */}
      <div className="rounded-xl border border-border bg-card p-6">
        <p className="text-sm text-muted-foreground">
          {refund ? "Estimated federal refund" : "Estimated federal amount owed"}
        </p>
        <p className={`mt-1.5 text-3xl font-semibold ${refund ? POSITIVE : NEGATIVE}`}>
          {money(Math.abs(estimate.balance))}
        </p>
        <p className="mt-2 text-xs text-muted-foreground">
          From what you&apos;ve entered for {year} so far. Your standard deduction
          covers the whole year, so early in the year this leans toward a refund
          and shrinks as you log more income.
        </p>
      </div>

      {(estimate.paychecksMissingFederal > 0 || estimate.unreportedCashTips > 0) && (
        <div className="space-y-2">
          {estimate.paychecksMissingFederal > 0 && (
            <p className="flex items-start gap-2 rounded-lg bg-muted px-4 py-3 text-sm text-foreground">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" style={{ color: WARNING_COLOR }} />
              <span>
                {estimate.paychecksMissingFederal} of {estimate.paycheckCount} paychecks this
                year {estimate.paychecksMissingFederal === 1 ? "has" : "have"} no federal
                income tax entered, so {estimate.paychecksMissingFederal === 1 ? "it counts" : "they count"} as
                $0 withheld. Edit them from the dashboard to add it from your pay stubs.
              </span>
            </p>
          )}
          {estimate.unreportedCashTips > 0 && (
            <p className="flex items-start gap-2 rounded-lg bg-muted px-4 py-3 text-sm text-foreground">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" style={{ color: WARNING_COLOR }} />
              <span>
                {money(estimate.unreportedCashTips)} in cash tips weren&apos;t reported to an
                employer. You&apos;ll owe about {money(estimate.unreportedTipsFica)} in Social
                Security and Medicare on them (Form 4137) — included above.
              </span>
            </p>
          )}
        </div>
      )}

      {/* Tips deduction */}
      <div className="rounded-xl border border-border bg-card p-5">
        <h2 className="text-sm font-medium text-foreground">No tax on tips deduction</h2>
        {estimate.tipsDeductionAllowed ? (
          <>
            <p className="mt-1 text-xs text-muted-foreground">
              Up to $25,000 of tips a year isn&apos;t subject to federal income tax.
              Social Security, Medicare, and state tax still apply.
            </p>
            <div
              className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-muted"
              role="meter"
              aria-label="Tips toward the $25,000 deduction cap"
              aria-valuemin={0}
              aria-valuemax={25_000}
              aria-valuenow={Math.round(estimate.totalTips)}
            >
              <div className="h-full rounded-full bg-accent" style={{ width: `${capPct}%` }} />
            </div>
            <p className="mt-2 text-sm text-foreground">
              {money(estimate.totalTips)}{" "}
              <span className="text-muted-foreground">of $25,000 in tips this year</span>
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {money(estimate.cashTips)} cash · {money(estimate.cardTips)} card
            </p>
          </>
        ) : (
          <p className="mt-1 text-sm text-muted-foreground">
            Not available when married filing separately — couples have to file
            jointly to claim it.
          </p>
        )}
      </div>

      {/* How it's figured */}
      <div className="rounded-xl border border-border bg-card p-5">
        <h2 className="text-sm font-medium text-foreground">How it&apos;s figured</h2>
        <div className="mt-3">
          <Row label="Paycheck gross (incl. card tips)" value={estimate.grossWages} />
          <Row label="Cash tips" value={estimate.cashTips} sign="+" />
          <Row label="Income" value={estimate.income} sign="=" strong />
          <Row
            label={`Standard deduction${taxSettings.claimedAsDependent ? " (dependent)" : ""}`}
            value={estimate.standardDeduction}
            sign="−"
          />
          <Row label="Tips deduction" value={estimate.tipsDeduction} sign="−" />
          <Row label="Taxable income" value={estimate.taxableIncome} sign="=" strong />
        </div>
        <div className="mt-4">
          <Row label="Federal income tax withheld" value={estimate.federalWithheld} />
          <Row label="Federal income tax on taxable income" value={estimate.federalTax} sign="−" />
          {estimate.unreportedTipsFica > 0 && (
            <Row
              label="Social Security/Medicare on unreported tips"
              value={estimate.unreportedTipsFica}
              sign="−"
            />
          )}
          <div className="flex items-baseline justify-between gap-4 border-t border-border pt-2.5 text-sm font-semibold">
            <span>
              <span className="mr-1.5 inline-block w-3 text-center">=</span>
              {refund ? "Estimated refund" : "Estimated amount owed"}
            </span>
            <span className={refund ? POSITIVE : NEGATIVE}>{money(Math.abs(estimate.balance))}</span>
          </div>
        </div>
        <p className="mt-4 text-xs text-muted-foreground">
          Federal only, and only from what&apos;s logged here. Not included: state
          and local tax, other income, and credits like the Earned Income Credit or
          Child Tax Credit — which can make a real refund bigger. Paychecks count
          toward the year of their pay date.
        </p>
      </div>

      {/* Filing checklist */}
      <div className="rounded-xl border border-border bg-card p-5">
        <h2 className="text-sm font-medium text-foreground">When you file</h2>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
          <li>Get a W-2 from every employer you worked for this year — including past jobs.</li>
          <li>
            Claim the tips deduction on Schedule 1-A. Tips you reported to an employer show
            up on your W-2.
          </li>
          <li>
            Cash tips you didn&apos;t report to an employer go on Form 4137, which is where the
            Social Security and Medicare on them is figured.
          </li>
          <li>Keep your tip log — this app — in case you&apos;re ever asked to back up your tips.</li>
        </ul>
      </div>
    </div>
  );
}
