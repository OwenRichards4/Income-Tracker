"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useShifts } from "@/lib/use-shifts";
import { useWageEntries } from "@/lib/use-wage-entries";
import { useTaxSettings } from "@/lib/use-tax-settings";
import {
  type Period,
  getPeriodRange,
  getPreviousPeriodRange,
  advancePeriod,
  formatRangeLabel,
  filterShiftsByRange,
  filterWageEntriesByRange,
  sumTips,
  sumCashTips,
  averageTipsByWeekdayAndShiftType,
  tipsPerHourTrend,
  sumTipsByRole,
} from "@/lib/dashboard";
import { formatDateInputValue } from "@/lib/shift-entry";
import { estimateTaxOwed } from "@/lib/tax/estimate";
import { MetricCard } from "./metric-card";
import { WeekdayBarChart } from "./weekday-bar-chart";
import { TipsTrendChart } from "./tips-trend-chart";
import { RecentShiftsTable } from "./recent-shifts-table";
import { RecentPaychecksTable } from "./recent-paychecks-table";

const PERIODS: { key: Period; label: string }[] = [
  { key: "week", label: "Week" },
  { key: "month", label: "Month" },
  { key: "year", label: "Year" },
  { key: "all", label: "All" },
];

const PERIOD_NOUN: Record<Period, string> = {
  week: "last week",
  month: "last month",
  year: "last year",
  all: "",
};

const WEEK_START_DAY = 1; // Monday — the actual work week runs Mon-Sun

// sessionStorage (not localStorage) deliberately — persists across
// navigating away to edit an entry and back, so that doesn't reset the view,
// but still resets to the "month" default on a fresh tab/visit rather than
// following you around forever.
const PERIOD_STORAGE_KEY = "dashboard-period";

function isPeriod(value: string | null): value is Period {
  return value === "week" || value === "month" || value === "year" || value === "all";
}

export function Dashboard() {
  // Deferred to the client's local clock — see the same pattern (and the
  // reason for it) in AddTipsForm.
  const [todayISO, setTodayISO] = useState<string | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTodayISO(formatDateInputValue(new Date()));
  }, []);

  const [period, setPeriodState] = useState<Period>("month");
  useEffect(() => {
    const stored = sessionStorage.getItem(PERIOD_STORAGE_KEY);
    if (isPeriod(stored)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPeriodState(stored);
    }
  }, []);

  function setPeriod(next: Period) {
    setPeriodState(next);
    sessionStorage.setItem(PERIOD_STORAGE_KEY, next);
  }
  // null means "viewing the present" — falls back to todayISO. Set to an
  // explicit date once the user navigates away via the prev/next arrows.
  const [viewDateISO, setViewDateISO] = useState<string | null>(null);

  const { shifts: allShifts, loaded: shiftsLoaded } = useShifts();
  const { wageEntries: allWageEntries, loaded: wageEntriesLoaded } = useWageEntries();
  const { taxSettings, loaded: taxSettingsLoaded } = useTaxSettings();

  if (!todayISO || !shiftsLoaded || !wageEntriesLoaded || !taxSettingsLoaded || !taxSettings) {
    return (
      <div className="mt-6 h-[420px] animate-pulse rounded-xl border border-border bg-card" />
    );
  }

  const viewDate = viewDateISO ?? todayISO;
  const isPresent = viewDate === todayISO;

  const range = getPeriodRange(period, viewDate, WEEK_START_DAY);
  const shifts = filterShiftsByRange(allShifts, range);
  const wageEntries = filterWageEntriesByRange(allWageEntries, range);
  // Disabled once the viewed range reaches today — nothing in the future
  // has happened yet, so there's no valid "next" period beyond the present.
  const nextDisabled = period === "all" || (range.end !== null && range.end >= todayISO);

  // All tips (cash + card) — feeds Effective rate and the tips
  // charts/tables below, which are deliberately about tip *performance*,
  // not payout timing.
  const totalTips = sumTips(shifts);
  // Cash in hand only. Card tips route through payroll instead and show up
  // again later in a paycheck's gross pay, so they're excluded here to
  // avoid counting them twice — cash is also the only portion with no
  // automatic withholding, so it's the only part worth estimating tax on.
  const totalCashTips = sumCashTips(shifts);
  const tax = estimateTaxOwed({
    totalTips: totalCashTips,
    ficaRate: taxSettings.ficaRate,
    estimatedIncomeTaxRate: taxSettings.estimatedIncomeTaxRate,
  });

  // Paychecks add real, already-known numbers on top of the cash-tip
  // estimate: gross pay for the income total, net pay for take-home (no
  // estimating needed there — the paycheck already says what actually
  // landed), and whatever was withheld (gross − net) on top of the cash-tip
  // tax estimate. By construction, Total income == Take-home + Est. tax
  // owed.
  const totalGrossWages = wageEntries.reduce((sum, w) => sum + w.grossPay, 0);
  const totalNetWages = wageEntries.reduce((sum, w) => sum + w.netPay, 0);
  const totalIncome = totalCashTips + totalGrossWages;
  const takeHome = tax.takeHomeEstimate + totalNetWages;
  const totalTaxBurden = tax.totalOwed + (totalGrossWages - totalNetWages);

  const totalHours = shifts.reduce((sum, s) => sum + s.hoursWorked, 0);
  const effectiveRate = totalHours > 0 ? totalTips / totalHours : 0;

  type Delta = { label: string; direction: "up" | "down" | "flat" };
  function pctDelta(current: number, previous: number): Delta | undefined {
    if (previous <= 0) return undefined;
    const changePct = ((current - previous) / previous) * 100;
    return {
      direction: changePct > 0.5 ? "up" : changePct < -0.5 ? "down" : "flat",
      label: `${changePct >= 0 ? "+" : ""}${changePct.toFixed(0)}% vs ${PERIOD_NOUN[period]}`,
    };
  }

  let incomeDelta: Delta | undefined;
  let effectiveRateDelta: Delta | undefined;
  const prevRange = getPreviousPeriodRange(period, viewDate, WEEK_START_DAY);
  if (prevRange) {
    const prevShifts = filterShiftsByRange(allShifts, prevRange);
    const prevTips = sumTips(prevShifts);
    const prevCashTips = sumCashTips(prevShifts);
    const prevHours = prevShifts.reduce((sum, s) => sum + s.hoursWorked, 0);
    const prevGrossWages = filterWageEntriesByRange(allWageEntries, prevRange).reduce(
      (sum, w) => sum + w.grossPay,
      0,
    );
    incomeDelta = pctDelta(totalIncome, prevCashTips + prevGrossWages);
    const prevEffectiveRate = prevHours > 0 ? prevTips / prevHours : 0;
    effectiveRateDelta = pctDelta(effectiveRate, prevEffectiveRate);
  }

  const weekdayGroups = averageTipsByWeekdayAndShiftType(shifts, WEEK_START_DAY);
  const trend = tipsPerHourTrend(shifts, period, WEEK_START_DAY);
  const roleTotals = sumTipsByRole(shifts);

  // Same three numbers already feeding the cards above, broken out on their
  // own — each has different tax treatment, which the combined totals don't
  // make visible: cash is the only part you have to self-report, card tips
  // and wages both already flow through payroll withholding.
  const cardTips = totalTips - totalCashTips;
  const hasIncomeBreakdown = totalCashTips > 0 || cardTips > 0 || totalGrossWages > 0;

  return (
    <div className="mt-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-border p-1">
          {PERIODS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => {
                setPeriod(p.key);
                setViewDateISO(null);
              }}
              aria-pressed={period === p.key}
              className={`cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                period === p.key
                  ? "bg-accent text-accent-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {period !== "all" && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setViewDateISO(advancePeriod(period, viewDate, -1))}
              aria-label={`Previous ${period}`}
              className="cursor-pointer rounded-full border border-border p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <ChevronLeft className="size-4" />
            </button>
            <span className="min-w-[9ch] text-center text-sm font-medium text-foreground">
              {formatRangeLabel(period, range)}
            </span>
            <button
              type="button"
              onClick={() => setViewDateISO(advancePeriod(period, viewDate, 1))}
              disabled={nextDisabled}
              aria-label={`Next ${period}`}
              className="cursor-pointer rounded-full border border-border p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted-foreground"
            >
              <ChevronRight className="size-4" />
            </button>
            {!isPresent && (
              <button
                type="button"
                onClick={() => setViewDateISO(null)}
                className="cursor-pointer text-xs font-medium text-accent hover:underline"
              >
                Today
              </button>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <MetricCard
          label="Take-home estimate"
          value={`$${takeHome.toFixed(2)}`}
        />
        <MetricCard
          label="Effective rate"
          value={totalHours > 0 ? `$${effectiveRate.toFixed(2)}/hr` : "—"}
          delta={effectiveRateDelta}
        />
        <MetricCard
          label="Total income"
          value={`$${totalIncome.toFixed(2)}`}
          tone="positive"
          delta={incomeDelta}
        />
        <MetricCard
          label="Est. tax owed"
          value={`$${totalTaxBurden.toFixed(2)}`}
          tone="negative"
        />
      </div>

      {hasIncomeBreakdown && (
        <div className="rounded-xl border border-border bg-card p-5">
          <h2 className="text-sm font-medium text-foreground">Income breakdown</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Same total as the cards above, split out by how each part gets taxed.
          </p>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-lg bg-muted px-3 py-2.5">
              <p className="text-xs text-muted-foreground">Cash tips</p>
              <p className="mt-0.5 text-lg font-semibold text-foreground">
                ${totalCashTips.toFixed(2)}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Self-reported — no automatic withholding
              </p>
            </div>
            <div className="rounded-lg bg-muted px-3 py-2.5">
              <p className="text-xs text-muted-foreground">Card tips</p>
              <p className="mt-0.5 text-lg font-semibold text-foreground">
                ${cardTips.toFixed(2)}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Routed through payroll
              </p>
            </div>
            <div className="rounded-lg bg-muted px-3 py-2.5">
              <p className="text-xs text-muted-foreground">Paycheck (W-2)</p>
              <p className="mt-0.5 text-lg font-semibold text-foreground">
                ${totalGrossWages.toFixed(2)}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">Already withheld</p>
            </div>
          </div>
        </div>
      )}

      {roleTotals.length > 0 && (
        <div className="rounded-xl border border-border bg-card p-5">
          <h2 className="text-sm font-medium text-foreground">By role</h2>
          <div className="mt-3 flex flex-wrap gap-3">
            {roleTotals.map((r) => (
              <div
                key={r.role}
                className="rounded-lg bg-muted px-3 py-2 text-sm"
              >
                <span className="font-medium text-foreground">{r.role}</span>{" "}
                <span className="text-muted-foreground">
                  · ${r.total.toFixed(2)} · {r.count} shift{r.count === 1 ? "" : "s"}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-border bg-card p-5">
          <h2 className="text-sm font-medium text-foreground">
            Average tips by day of week
          </h2>
          <div className="mt-4">
            <WeekdayBarChart data={weekdayGroups} />
          </div>
        </div>
        <div className="rounded-xl border border-border bg-card p-5">
          <h2 className="text-sm font-medium text-foreground">Tips per hour trend</h2>
          <div className="mt-4">
            <TipsTrendChart data={trend} />
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card p-5">
        <h2 className="text-sm font-medium text-foreground">Recent tips</h2>
        <div className="mt-4">
          <RecentShiftsTable shifts={shifts} />
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card p-5">
        <h2 className="text-sm font-medium text-foreground">Recent paychecks</h2>
        <div className="mt-4">
          <RecentPaychecksTable wageEntries={wageEntries} />
        </div>
      </div>
    </div>
  );
}
