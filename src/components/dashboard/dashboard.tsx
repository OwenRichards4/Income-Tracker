"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useShifts } from "@/lib/use-shifts";
import { useWageEntries } from "@/lib/use-wage-entries";
import { useRoles } from "@/lib/use-roles";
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
  sumCardTips,
  averageTipsByWeekdayAndShiftType,
  tipsPerHourTrend,
  incomeOverTime,
} from "@/lib/dashboard";
import { formatDateInputValue } from "@/lib/shift-entry";
import { MetricCard } from "./metric-card";
import { WeekdayBarChart } from "./weekday-bar-chart";
import { TipsTrendChart } from "./tips-trend-chart";
import { RecentShiftsTable } from "./recent-shifts-table";
import { RecentPaychecksTable } from "./recent-paychecks-table";
import { IncomeTrendChart } from "./income-trend-chart";
import { estimateNextPaycheck } from "@/lib/next-paycheck";

function formatShortDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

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
  const { roles, loaded: rolesLoaded } = useRoles();

  if (!todayISO || !shiftsLoaded || !wageEntriesLoaded || !rolesLoaded) {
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
  // avoid counting them twice.
  const totalCashTips = sumCashTips(shifts);

  // Paychecks are real, already-known numbers: gross pay for the income
  // total, and gross − net for tax — exactly what was withheld, nothing
  // estimated. Periods with no paycheck added yet contribute nothing.
  const totalGrossWages = wageEntries.reduce((sum, w) => sum + w.grossPay, 0);
  const totalNetWages = wageEntries.reduce((sum, w) => sum + w.netPay, 0);
  const totalIncome = totalCashTips + totalGrossWages;
  // A literal total, not an estimate: the cash you walked out with plus
  // what actually landed from paychecks (net pay). Card tips aren't added
  // separately — they're already inside the paycheck.
  const takeHome = totalCashTips + totalNetWages;
  const taxWithheld = totalGrossWages - totalNetWages;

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

  // Same three numbers already feeding the cards above, broken out on their
  // own — each has different tax treatment, which the combined totals don't
  // make visible: cash is the only part you have to self-report, card tips
  // and wages both already flow through payroll withholding.
  const cardTips = sumCardTips(shifts);
  const hasIncomeBreakdown = totalCashTips > 0 || cardTips > 0 || totalGrossWages > 0;

  // Always about "now", not the period being viewed — it covers whatever
  // has been worked since the last logged paycheck.
  const nextPaycheck = estimateNextPaycheck(allWageEntries, allShifts, roles);
  const incomeTrend = incomeOverTime(
    allShifts,
    roles,
    period,
    viewDate,
    todayISO,
    WEEK_START_DAY,
  );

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
          label="Take-home total"
          value={`$${takeHome.toFixed(2)}`}
          hint="Cash tips + paycheck (after tax)"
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
          hint="Take-home + tax withheld"
          delta={incomeDelta}
        />
        <MetricCard
          label="Tax withheld"
          value={`$${taxWithheld.toFixed(2)}`}
          tone="negative"
        />
      </div>

      {hasIncomeBreakdown && (
        <div className="rounded-xl border border-border bg-card p-5">
          <h2 className="text-sm font-medium text-foreground">Income breakdown</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            How this period&apos;s income is taxed — cash tips are the only
            part you have to report yourself.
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
              <p className="text-xs text-muted-foreground">Paycheck (after tax)</p>
              <p className="mt-0.5 text-lg font-semibold text-foreground">
                ${totalNetWages.toFixed(2)}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                What actually landed in your account
              </p>
            </div>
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

      <div className="grid gap-4 lg:grid-cols-2">
        {nextPaycheck && (
          <div className="rounded-xl border border-border bg-card p-5">
            <h2 className="text-sm font-medium text-foreground">Next paycheck (est.)</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              From shifts since {formatShortDate(nextPaycheck.since)}, after your last
              logged paycheck.
            </p>
            {nextPaycheck.shiftCount === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">
                No shifts logged since then yet.
              </p>
            ) : (
              <>
                <p className="mt-3 text-2xl font-semibold text-foreground">
                  ${nextPaycheck.net.toFixed(2)}
                  <span className="ml-1.5 text-sm font-normal text-muted-foreground">
                    take-home
                  </span>
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {nextPaycheck.shiftCount} shift{nextPaycheck.shiftCount === 1 ? "" : "s"} ·{" "}
                  {Math.round(nextPaycheck.hours * 100) / 100} hrs
                </p>
                <p className="mt-3 text-xs text-muted-foreground">
                  ${nextPaycheck.hourlyWages.toFixed(2)} hourly + $
                  {nextPaycheck.cardTips.toFixed(2)} card tips = $
                  {nextPaycheck.gross.toFixed(2)} gross, minus{" "}
                  {(nextPaycheck.taxRate * 100).toFixed(1)}% tax (average of your last{" "}
                  {nextPaycheck.paychecksSampled === 1
                    ? "paycheck"
                    : `${nextPaycheck.paychecksSampled} paychecks`}
                  )
                </p>
              </>
            )}
          </div>
        )}
        <div
          className={`rounded-xl border border-border bg-card p-5 ${nextPaycheck ? "" : "lg:col-span-2"}`}
        >
          <h2 className="text-sm font-medium text-foreground">Earned over time</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Tips + estimated wages, by the date you worked.
          </p>
          <div className="mt-3">
            <IncomeTrendChart data={incomeTrend} />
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
