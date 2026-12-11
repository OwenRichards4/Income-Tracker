import { parseLocalDateString, formatDateInputValue } from "./shift-entry";
import {
  GENERAL_SHIFT_LABEL,
  SHIFT_TYPE_LABELS,
  type Shift,
  type ShiftType,
  type WageEntry,
} from "./local-data";

export type Period = "week" | "month" | "year" | "all";

export interface DateRange {
  start: string | null; // null = unbounded
  end: string | null;
}

export function startOfWeek(date: Date, weekStartDay: number): Date {
  const result = new Date(date);
  const diff = (result.getDay() - weekStartDay + 7) % 7;
  result.setDate(result.getDate() - diff);
  return result;
}

function endOfWeek(date: Date, weekStartDay: number): Date {
  const start = startOfWeek(date, weekStartDay);
  start.setDate(start.getDate() + 6);
  return start;
}

// `date` shifted by `delta` months, clamped to the target month's last day
// rather than overflowing (e.g. Jan 31 + 1mo -> Feb 28/29, not Mar 3).
function shiftMonths(date: Date, delta: number): Date {
  const firstOfTargetMonth = new Date(date.getFullYear(), date.getMonth() + delta, 1);
  const daysInTargetMonth = new Date(
    firstOfTargetMonth.getFullYear(),
    firstOfTargetMonth.getMonth() + 1,
    0,
  ).getDate();
  firstOfTargetMonth.setDate(Math.min(date.getDate(), daysInTargetMonth));
  return firstOfTargetMonth;
}

function subtractOneMonth(date: Date): Date {
  return shiftMonths(date, -1);
}

function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function endOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0);
}

function startOfYear(date: Date): Date {
  return new Date(date.getFullYear(), 0, 1);
}

function endOfYear(date: Date): Date {
  return new Date(date.getFullYear(), 11, 31);
}

export function getPeriodRange(
  period: Period,
  referenceDateISO: string,
  weekStartDay = 1, // Monday, matching the actual work week
): DateRange {
  const ref = parseLocalDateString(referenceDateISO);
  if (!ref) return { start: null, end: null };

  switch (period) {
    case "week":
      return {
        start: formatDateInputValue(startOfWeek(ref, weekStartDay)),
        end: formatDateInputValue(endOfWeek(ref, weekStartDay)),
      };
    case "month":
      return {
        start: formatDateInputValue(startOfMonth(ref)),
        end: formatDateInputValue(endOfMonth(ref)),
      };
    case "year":
      return {
        start: formatDateInputValue(startOfYear(ref)),
        end: formatDateInputValue(endOfYear(ref)),
      };
    case "all":
      return { start: null, end: null };
  }
}

// The period immediately before the current one, same length — used for
// the "vs last period" delta on the headline metric card.
export function getPreviousPeriodRange(
  period: Period,
  referenceDateISO: string,
  weekStartDay = 1,
): DateRange | null {
  const ref = parseLocalDateString(referenceDateISO);
  if (!ref) return null;

  switch (period) {
    case "week": {
      const prevRef = new Date(ref);
      prevRef.setDate(prevRef.getDate() - 7);
      return getPeriodRange("week", formatDateInputValue(prevRef), weekStartDay);
    }
    case "month": {
      const prevRef = subtractOneMonth(ref);
      return getPeriodRange("month", formatDateInputValue(prevRef), weekStartDay);
    }
    case "year": {
      const prevRef = new Date(ref.getFullYear() - 1, 0, 1);
      return getPeriodRange("year", formatDateInputValue(prevRef), weekStartDay);
    }
    case "all":
      return null;
  }
}

// Moves the reference date one period step forward (+1) or back (-1) — the
// date fed back into getPeriodRange to browse to the adjacent week/month/year.
export function advancePeriod(
  period: Period,
  referenceDateISO: string,
  direction: 1 | -1,
): string {
  const ref = parseLocalDateString(referenceDateISO);
  if (!ref) return referenceDateISO;

  switch (period) {
    case "week": {
      const next = new Date(ref);
      next.setDate(next.getDate() + direction * 7);
      return formatDateInputValue(next);
    }
    case "month":
      return formatDateInputValue(shiftMonths(ref, direction));
    case "year":
      return formatDateInputValue(
        new Date(ref.getFullYear() + direction, ref.getMonth(), ref.getDate()),
      );
    case "all":
      return referenceDateISO;
  }
}

function formatShortDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

// Human-readable label for the currently viewed range, e.g. "Jul 20 – Jul
// 26, 2026" for a week, or just "2026" for a year.
export function formatRangeLabel(period: Period, range: DateRange): string {
  if (period === "year") {
    return range.start?.slice(0, 4) ?? "";
  }
  if (!range.start || !range.end) return "";

  const startYear = range.start.slice(0, 4);
  const endYear = range.end.slice(0, 4);
  const startLabel = formatShortDate(range.start);
  const endLabel = formatShortDate(range.end);

  return startYear === endYear
    ? `${startLabel} – ${endLabel}, ${endYear}`
    : `${startLabel}, ${startYear} – ${endLabel}, ${endYear}`;
}

export function isWithinRange(dateISO: string, range: DateRange): boolean {
  if (range.start && dateISO < range.start) return false;
  if (range.end && dateISO > range.end) return false;
  return true;
}

export function filterShiftsByRange(
  shifts: Shift[],
  range: DateRange,
): Shift[] {
  return shifts.filter((s) => isWithinRange(s.date, range));
}

export function filterWageEntriesByRange(
  entries: WageEntry[],
  range: DateRange,
): WageEntry[] {
  // A paycheck counts in the one period it was paid in — never in every
  // period its pay period overlaps, which double-counted checks spanning
  // two months/weeks.
  return entries.filter((e) => isWithinRange(paycheckDate(e), range));
}

// When a paycheck was received: its pay date, or for paychecks logged
// before that field existed, the end of its pay period.
export function paycheckDate(entry: WageEntry): string {
  return entry.payDate ?? entry.periodEnd;
}

export function sumTips(shifts: Shift[]): number {
  return shifts.reduce((total, s) => total + s.tipsAmount, 0);
}

// The cash-in-hand portion only — card tips (the rest of tipsAmount) route
// through payroll instead and show up again later in a paycheck's gross
// pay, so they're deliberately excluded here to avoid counting them twice.
// A null cashTipsAmount means "all of it" (every shift logged before this
// field existed, or any shift whose whole tip-out is cash).
export function sumCashTips(shifts: Shift[]): number {
  return shifts.reduce(
    (total, s) => total + (s.cashTipsAmount ?? s.tipsAmount),
    0,
  );
}

// The rest of tipsAmount once cash is taken out — tips that route through
// payroll and land on a paycheck. Zero for any all-cash shift.
export function sumCardTips(shifts: Shift[]): number {
  return sumTips(shifts) - sumCashTips(shifts);
}

// Estimated hourly wages: each shift's hours × its role's base rate from
// Settings. Shifts with no role, or a role that's since been deleted, add
// nothing — there's no rate to multiply by.
export function sumHourlyWages(
  shifts: Shift[],
  roles: { name: string; baseHourlyRate: number }[],
): number {
  const rateByRole = new Map(roles.map((r) => [r.name, r.baseHourlyRate]));
  return shifts.reduce((total, s) => {
    const rate = s.role ? rateByRole.get(s.role) : undefined;
    return rate === undefined ? total : total + s.hoursWorked * rate;
  }, 0);
}

export function sumHours(shifts: Shift[]): number {
  return shifts.reduce((total, s) => total + s.hoursWorked, 0);
}

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// A shift's own shiftType, or "general" for shifts that don't have one set
// (see local-data.ts's GENERAL_SHIFT_LABEL). Fixed order — General last,
// since it isn't a real shift-type peer, just "unclassified" — matches the
// --series-* CSS custom properties in globals.css and is the single source
// both the chart and its legend build from.
export type ShiftSeriesKey = ShiftType | "general";

export const SHIFT_TYPE_SERIES: { key: ShiftSeriesKey; label: string }[] = [
  ...(Object.entries(SHIFT_TYPE_LABELS) as [ShiftType, string][]).map(([key, label]) => ({
    key: key as ShiftSeriesKey,
    label,
  })),
  { key: "general", label: GENERAL_SHIFT_LABEL },
];

export interface ShiftTypeAverage {
  key: ShiftSeriesKey;
  label: string;
  average: number;
  count: number;
}

export interface WeekdayGroup {
  label: string;
  // Fixed order/length — always one entry per SHIFT_TYPE_SERIES slot, even
  // when a day has zero shifts of that type, so groups stay aligned across
  // every weekday and the legend's color-to-position mapping never shifts.
  series: ShiftTypeAverage[];
  totalCount: number;
}

export function averageTipsByWeekdayAndShiftType(
  shifts: Shift[],
  weekStartDay = 1, // Monday, matching the actual work week
): WeekdayGroup[] {
  const buckets = WEEKDAY_LABELS.map(() => new Map<string, { total: number; count: number }>());
  for (const shift of shifts) {
    const date = parseLocalDateString(shift.date);
    if (!date) continue;
    const key = shift.shiftType ?? "general";
    const dayBuckets = buckets[date.getDay()];
    const bucket = dayBuckets.get(key) ?? { total: 0, count: 0 };
    bucket.total += shift.tipsAmount;
    bucket.count += 1;
    dayBuckets.set(key, bucket);
  }

  // Rotate so the week reads in the order it's actually worked, not always
  // calendar-standard Sunday-first.
  const orderedBuckets = [...buckets.slice(weekStartDay), ...buckets.slice(0, weekStartDay)];
  const orderedLabels = [
    ...WEEKDAY_LABELS.slice(weekStartDay),
    ...WEEKDAY_LABELS.slice(0, weekStartDay),
  ];

  return orderedBuckets.map((dayBuckets, i) => {
    const series = SHIFT_TYPE_SERIES.map(({ key, label }) => {
      const bucket = dayBuckets.get(key) ?? { total: 0, count: 0 };
      return {
        key,
        label,
        average: bucket.count > 0 ? Math.round((bucket.total / bucket.count) * 100) / 100 : 0,
        count: bucket.count,
      };
    });
    return {
      label: orderedLabels[i],
      series,
      totalCount: series.reduce((sum, s) => sum + s.count, 0),
    };
  });
}

export interface TrendPoint {
  // Sort key — a day/week-start/month-start ISO date, whichever the bucket
  // granularity below is. Not shown in the UI.
  key: string;
  label: string;
  rate: number;
}

function formatDayLabel(iso: string): string {
  const date = parseLocalDateString(iso);
  return date ? date.toLocaleDateString(undefined, { weekday: "short" }) : "";
}

function formatWeekLabel(iso: string): string {
  const [, month, day] = iso.split("-");
  return `${Number(month)}/${Number(day)}`;
}

function formatMonthLabel(iso: string): string {
  const date = parseLocalDateString(iso);
  return date ? date.toLocaleDateString(undefined, { month: "short" }) : "";
}

// Bucket granularity adapts to the viewed period so there's always a
// meaningful multi-point trend instead of either a single dot (a whole week
// of shifts all landing in one weekly bucket) or a dense, noisy cloud (a
// full year plotted day-by-day): day-by-day within a week, week-by-week
// within a month (unchanged from the original design), month-by-month for a
// year or the all-time view.
export function tipsPerHourTrend(
  shifts: Shift[],
  period: Period,
  weekStartDay = 1,
): TrendPoint[] {
  const granularity = period === "week" ? "day" : period === "month" ? "week" : "month";
  const formatLabel =
    granularity === "day" ? formatDayLabel : granularity === "week" ? formatWeekLabel : formatMonthLabel;

  const buckets = new Map<string, { tips: number; hours: number }>();
  for (const shift of shifts) {
    if (shift.hoursWorked <= 0) continue;
    const date = parseLocalDateString(shift.date);
    if (!date) continue;
    const key =
      granularity === "day"
        ? shift.date
        : granularity === "week"
          ? formatDateInputValue(startOfWeek(date, weekStartDay))
          : formatDateInputValue(startOfMonth(date));
    const bucket = buckets.get(key) ?? { tips: 0, hours: 0 };
    bucket.tips += shift.tipsAmount;
    bucket.hours += shift.hoursWorked;
    buckets.set(key, bucket);
  }
  return [...buckets.entries()]
    .map(([key, { tips, hours }]) => ({
      key,
      label: formatLabel(key),
      rate: hours > 0 ? Math.round((tips / hours) * 100) / 100 : 0,
    }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

export interface IncomeBucket {
  key: string;
  label: string;
  // Full label for tooltips, e.g. "Nov 2026" or "Nov 3 – Nov 9, 2026".
  longLabel: string;
  cashTips: number;
  cardTips: number;
  wages: number;
  total: number;
  // The bucket includes today, so its total is still growing.
  inProgress: boolean;
}

// Total earned per week/month, by the date each shift was worked: all tips
// (cash + card) plus estimated wages (hours × role rate). Uses shift dates
// rather than paycheck dates so a period isn't short just because its
// paycheck hasn't arrived yet — and so nothing is counted twice when a pay
// period straddles two months.
//
// Which buckets depends on the dashboard's period filter, so the chart
// always compares like with like:
//   week  → the 8 weeks ending at the viewed week
//   month → the 6 months ending at the viewed month
//   year  → each month of the viewed year, up to today
//   all   → each month from the first shift to today
export function incomeOverTime(
  shifts: Shift[],
  roles: { name: string; baseHourlyRate: number }[],
  period: Period,
  viewDateISO: string,
  todayISO: string,
  weekStartDay = 1,
): IncomeBucket[] {
  const refs: { granularity: "week" | "month"; ref: string }[] = [];
  if (period === "week") {
    let ref = viewDateISO;
    for (let i = 0; i < 8; i++) {
      refs.unshift({ granularity: "week", ref });
      ref = advancePeriod("week", ref, -1);
    }
  } else if (period === "month") {
    let ref = viewDateISO;
    for (let i = 0; i < 6; i++) {
      refs.unshift({ granularity: "month", ref });
      ref = advancePeriod("month", ref, -1);
    }
  } else {
    const firstShift = shifts.reduce<string | null>(
      (min, s) => (min === null || s.date < min ? s.date : min),
      null,
    );
    const startISO =
      period === "year" ? `${viewDateISO.slice(0, 4)}-01-01` : firstShift ? `${firstShift.slice(0, 7)}-01` : null;
    const lastISO = period === "year" ? `${viewDateISO.slice(0, 4)}-12-01` : todayISO;
    if (startISO) {
      let ref = startISO;
      while (ref.slice(0, 7) <= lastISO.slice(0, 7) && ref.slice(0, 7) <= todayISO.slice(0, 7)) {
        refs.push({ granularity: "month", ref });
        ref = advancePeriod("month", ref, 1);
      }
    }
  }

  const spansYears = period === "all" && refs.length > 0 && refs[0].ref.slice(0, 4) !== todayISO.slice(0, 4);

  return refs.map(({ granularity, ref }) => {
    const range = getPeriodRange(granularity, ref, weekStartDay);
    const inRange = filterShiftsByRange(shifts, range);
    const cashTips = sumCashTips(inRange);
    const cardTips = sumCardTips(inRange);
    const wages = sumHourlyWages(inRange, roles);
    const start = range.start ?? ref;
    const monthLabel = formatMonthLabel(start);
    return {
      key: start,
      label:
        granularity === "week"
          ? formatWeekLabel(start)
          : spansYears
            ? `${monthLabel} '${start.slice(2, 4)}`
            : monthLabel,
      longLabel:
        granularity === "week"
          ? formatRangeLabel("week", range)
          : `${monthLabel} ${start.slice(0, 4)}`,
      cashTips,
      cardTips,
      wages,
      total: cashTips + cardTips + wages,
      inProgress: !!range.end && range.end >= todayISO && (!range.start || range.start <= todayISO),
    };
  });
}
