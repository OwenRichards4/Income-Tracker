// Federal income tax estimate from what the user has logged. Deliberately
// limited: standard deduction + the qualified tips deduction + brackets,
// compared against federal tax withheld. No credits (EITC, Child Tax
// Credit), no state/local tax, no other income — the Taxes page says so.
//
// Figures change every year. Each supported year gets its own entry in
// TAX_YEARS; a year with no entry is reported as unsupported rather than
// silently reusing another year's numbers.

import type { Shift, WageEntry } from "@/lib/local-data";

export type FilingStatus = "single" | "mfj" | "mfs" | "hoh";

export const FILING_STATUS_LABELS: Record<FilingStatus, string> = {
  single: "Single",
  mfj: "Married filing jointly",
  mfs: "Married filing separately",
  hoh: "Head of household",
};

export function isFilingStatus(value: unknown): value is FilingStatus {
  return typeof value === "string" && value in FILING_STATUS_LABELS;
}

interface TaxYearTable {
  standardDeduction: Record<FilingStatus, number>;
  // Taxable income at which each rate starts, lowest first.
  brackets: Record<FilingStatus, { from: number; rate: number }[]>;
  // Someone claimable as a dependent: greater of `floor` or earned income +
  // `earnedPlus`, capped at their normal standard deduction.
  dependentFloor: number;
  dependentEarnedPlus: number;
  // Qualified tips deduction (2025–2028).
  tipsDeductionCap: number;
  tipsPhaseOutStart: Record<FilingStatus, number>;
}

function brackets(starts: number[]): { from: number; rate: number }[] {
  const rates = [0.1, 0.12, 0.22, 0.24, 0.32, 0.35, 0.37];
  return starts.map((from, i) => ({ from, rate: rates[i] }));
}

// IRS Rev. Proc. 2025-32 (tax year 2026, filed in 2027).
const TAX_YEARS: Record<number, TaxYearTable> = {
  2026: {
    standardDeduction: { single: 16_100, mfj: 32_200, mfs: 16_100, hoh: 24_150 },
    brackets: {
      single: brackets([0, 12_400, 50_400, 105_700, 201_775, 256_225, 640_600]),
      mfj: brackets([0, 24_800, 100_800, 211_400, 403_550, 512_450, 768_700]),
      mfs: brackets([0, 12_400, 50_400, 105_700, 201_775, 256_225, 384_350]),
      hoh: brackets([0, 17_700, 67_450, 105_700, 201_750, 256_200, 640_600]),
    },
    dependentFloor: 1_350,
    dependentEarnedPlus: 450,
    tipsDeductionCap: 25_000,
    tipsPhaseOutStart: { single: 150_000, mfj: 300_000, mfs: 150_000, hoh: 150_000 },
  },
};

export function isSupportedTaxYear(year: number): boolean {
  return year in TAX_YEARS;
}

// Social Security (6.2%) + Medicare (1.45%) owed on cash tips that were
// never reported to an employer (Form 4137).
export const UNREPORTED_TIPS_FICA_RATE = 0.0765;

// Which tax year a paycheck counts toward: the date it was paid (IRS rule),
// falling back to the pay period's end for paychecks logged without one.
export function paycheckTaxDate(entry: WageEntry): string {
  return entry.payDate ?? entry.periodEnd;
}

function taxFromBrackets(taxable: number, table: { from: number; rate: number }[]): number {
  let tax = 0;
  for (let i = 0; i < table.length; i++) {
    const { from, rate } = table[i];
    const to = table[i + 1]?.from ?? Infinity;
    if (taxable <= from) break;
    tax += (Math.min(taxable, to) - from) * rate;
  }
  return tax;
}

export interface FederalEstimateInput {
  year: number;
  shifts: Shift[];
  wageEntries: WageEntry[];
  filingStatus: FilingStatus;
  claimedAsDependent: boolean;
}

export interface FederalEstimate {
  year: number;
  paycheckCount: number;
  // Paychecks this year with no federal withholding entered — the estimate
  // treats them as $0 withheld, so the page flags them.
  paychecksMissingFederal: number;
  grossWages: number;
  cashTips: number;
  cardTips: number;
  totalTips: number;
  unreportedCashTips: number;
  income: number;
  standardDeduction: number;
  tipsDeduction: number;
  tipsDeductionAllowed: boolean;
  taxableIncome: number;
  federalTax: number;
  federalWithheld: number;
  unreportedTipsFica: number;
  // Positive = estimated refund, negative = estimated amount owed.
  balance: number;
}

export function estimateFederal({
  year,
  shifts,
  wageEntries,
  filingStatus,
  claimedAsDependent,
}: FederalEstimateInput): FederalEstimate | null {
  const table = TAX_YEARS[year];
  if (!table) return null;

  const prefix = `${year}-`;
  const yearShifts = shifts.filter((s) => s.date.startsWith(prefix));
  const yearPaychecks = wageEntries.filter((w) => paycheckTaxDate(w).startsWith(prefix));

  const grossWages = yearPaychecks.reduce((sum, w) => sum + w.grossPay, 0);
  const federalWithheld = yearPaychecks.reduce((sum, w) => sum + (w.federalWithheld ?? 0), 0);
  const paychecksMissingFederal = yearPaychecks.filter((w) => w.federalWithheld == null).length;

  let cashTips = 0;
  let totalTips = 0;
  let unreportedCashTips = 0;
  for (const s of yearShifts) {
    const cash = s.cashTipsAmount ?? s.tipsAmount;
    cashTips += cash;
    totalTips += s.tipsAmount;
    if (!s.cashTipsReported) unreportedCashTips += cash;
  }
  const cardTips = totalTips - cashTips;

  // Card tips are already inside paycheck gross, so only cash is added.
  const income = grossWages + cashTips;

  const normalDeduction = table.standardDeduction[filingStatus];
  const standardDeduction = claimedAsDependent
    ? Math.min(normalDeduction, Math.max(table.dependentFloor, income + table.dependentEarnedPlus))
    : normalDeduction;

  // Not allowed at all for married filing separately; otherwise capped,
  // then reduced by $100 for every $1,000 of income over the threshold.
  const tipsDeductionAllowed = filingStatus !== "mfs";
  let tipsDeduction = 0;
  if (tipsDeductionAllowed) {
    const over = Math.max(0, income - table.tipsPhaseOutStart[filingStatus]);
    const reduction = Math.ceil(over / 1_000) * 100;
    tipsDeduction = Math.max(0, Math.min(totalTips, table.tipsDeductionCap) - reduction);
  }

  const taxableIncome = Math.max(0, income - standardDeduction - tipsDeduction);
  const federalTax = taxFromBrackets(taxableIncome, table.brackets[filingStatus]);
  const unreportedTipsFica = unreportedCashTips * UNREPORTED_TIPS_FICA_RATE;

  return {
    year,
    paycheckCount: yearPaychecks.length,
    paychecksMissingFederal,
    grossWages,
    cashTips,
    cardTips,
    totalTips,
    unreportedCashTips,
    income,
    standardDeduction,
    tipsDeduction,
    tipsDeductionAllowed,
    taxableIncome,
    federalTax,
    federalWithheld,
    unreportedTipsFica,
    balance: federalWithheld - federalTax - unreportedTipsFica,
  };
}
