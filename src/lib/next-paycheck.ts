import type { Shift, WageEntry } from "./local-data";
import { sumCardTips, sumHourlyWages, sumHours } from "./dashboard";

// How many recent paychecks the tax-rate average draws from — few enough
// to catch up within a couple of pay periods after a job change, enough to
// smooth out one odd check.
const TAX_RATE_SAMPLE = 3;

export interface NextPaycheckEstimate {
  // First day not covered by any logged paycheck (day after the latest
  // pay period's end) — every shift from here on is still unpaid.
  since: string;
  shiftCount: number;
  hours: number;
  hourlyWages: number;
  cardTips: number;
  gross: number;
  // Withheld ÷ gross across the sampled paychecks, so a bigger check
  // weighs more than a small one (withholding rises with check size).
  taxRate: number;
  paychecksSampled: number;
  net: number;
}

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y, m - 1, d + days);
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${mm}-${dd}`;
}

// Guess at the next paycheck from shifts worked since the last logged one:
// card tips + hours × role rate for gross, minus the recent average tax
// rate for take-home. Null until at least one paycheck is logged — without
// one there's no "since" and no tax rate to go on.
export function estimateNextPaycheck(
  wageEntries: WageEntry[],
  shifts: Shift[],
  roles: { name: string; baseHourlyRate: number }[],
): NextPaycheckEstimate | null {
  if (wageEntries.length === 0) return null;

  const recent = [...wageEntries].sort((a, b) => (a.periodEnd < b.periodEnd ? 1 : -1));
  const since = addDays(recent[0].periodEnd, 1);

  const sample = recent.slice(0, TAX_RATE_SAMPLE);
  const sampleGross = sample.reduce((sum, w) => sum + w.grossPay, 0);
  const sampleWithheld = sample.reduce((sum, w) => sum + (w.grossPay - w.netPay), 0);
  const taxRate = sampleGross > 0 ? sampleWithheld / sampleGross : 0;

  const unpaid = shifts.filter((s) => s.date >= since);
  const hourlyWages = sumHourlyWages(unpaid, roles);
  const cardTips = sumCardTips(unpaid);
  const gross = hourlyWages + cardTips;

  return {
    since,
    shiftCount: unpaid.length,
    hours: sumHours(unpaid),
    hourlyWages,
    cardTips,
    gross,
    taxRate,
    paychecksSampled: sample.length,
    net: gross * (1 - taxRate),
  };
}
