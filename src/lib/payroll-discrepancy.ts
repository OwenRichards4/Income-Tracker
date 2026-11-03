import type { Shift, WageEntry } from "./local-data";
import { sumCardTips, sumHourlyWages } from "./dashboard";

// How far actual gross pay can drift from what the logged hours would
// predict before it's worth flagging — loose enough to absorb normal
// payroll rounding/rate quirks, tight enough to catch a missed clock-in or
// a paycheck that's genuinely wrong.
const DEFAULT_THRESHOLD_PCT = 15;

export interface PayrollDiscrepancy {
  wageEntryId: string;
  periodStart: string;
  periodEnd: string;
  expectedGross: number;
  // The two pieces expectedGross is built from, kept separately so the
  // warning can show its work: hourly wages (hours × role rate) plus the
  // card tips logged in the period, which payroll pays out on the check.
  expectedWages: number;
  expectedCardTips: number;
  actualGross: number;
  percentDiff: number;
}

interface RoleRate {
  name: string;
  baseHourlyRate: number;
}

// Compares each paycheck's actual gross pay against what the shifts logged
// in that same pay period would predict: hours × the shift's role's base
// rate, plus every card tip from the period (card tips route through
// payroll, so they land on the paycheck too). Flags anything off by more
// than `thresholdPct` — a likely sign of a missed clock-in/out or a payroll
// error, not proof of one.
export function detectPayrollDiscrepancies(
  wageEntries: WageEntry[],
  shifts: Shift[],
  roles: RoleRate[],
  thresholdPct = DEFAULT_THRESHOLD_PCT,
): PayrollDiscrepancy[] {
  const results: PayrollDiscrepancy[] = [];

  for (const entry of wageEntries) {
    if (entry.discrepancyDismissed) continue;

    const periodShifts = shifts.filter(
      (s) => s.date >= entry.periodStart && s.date <= entry.periodEnd,
    );

    const expectedWages = sumHourlyWages(periodShifts, roles);
    const expectedCardTips = sumCardTips(periodShifts);
    const expectedGross = expectedWages + expectedCardTips;

    // Nothing to compare against — no rated hours or card tips this period.
    if (expectedGross <= 0) continue;

    const percentDiff = (Math.abs(entry.grossPay - expectedGross) / expectedGross) * 100;
    if (percentDiff > thresholdPct) {
      results.push({
        wageEntryId: entry.id,
        periodStart: entry.periodStart,
        periodEnd: entry.periodEnd,
        expectedGross: Math.round(expectedGross * 100) / 100,
        expectedWages: Math.round(expectedWages * 100) / 100,
        expectedCardTips: Math.round(expectedCardTips * 100) / 100,
        actualGross: entry.grossPay,
        percentDiff: Math.round(percentDiff * 10) / 10,
      });
    }
  }

  return results.sort((a, b) => (a.periodEnd < b.periodEnd ? 1 : -1));
}
