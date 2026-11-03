"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import {
  formatDateInputValue,
  getDefaultShiftDate,
  getWeekdayLabel,
  hoursMinutesToDecimal,
  decimalHoursToParts,
} from "@/lib/shift-entry";
import { inputClass } from "@/lib/form-styles";
import { RequiredMark } from "@/components/required-mark";
import { PillSelect } from "@/components/pill-select";
import { useRoles } from "@/lib/use-roles";
import { useShifts } from "@/lib/use-shifts";
import { useTaxSettings } from "@/lib/use-tax-settings";
import { useHomeHref } from "@/lib/demo/context";
import { SHIFT_TYPE_LABELS, type Shift, type ShiftType } from "@/lib/local-data";

// Purely cosmetic — long enough that the spinner reads as "doing something"
// instead of a flicker, short enough not to feel like a real wait.
const SAVE_REDIRECT_DELAY_MS = 600;

const SHIFT_TYPE_OPTIONS = (Object.entries(SHIFT_TYPE_LABELS) as [ShiftType, string][]).map(
  ([value, label]) => ({ value, label }),
);

interface AddTipsFormProps {
  // Present when editing an existing shift rather than logging a new one.
  initialShift?: Shift;
}

export function AddTipsForm({ initialShift }: AddTipsFormProps) {
  const isEditing = !!initialShift;
  const router = useRouter();
  const homeHref = useHomeHref();
  const { roles } = useRoles();
  const { addShift, updateShift, removeShift } = useShifts();
  const { taxSettings } = useTaxSettings();

  // Left blank on first render (server and client agree), then filled in an
  // effect using the browser's local clock — avoids a hydration mismatch
  // from server time/timezone not matching the user's. Skipped entirely
  // when editing, since the shift already has a date.
  const [date, setDate] = useState(initialShift?.date ?? "");
  useEffect(() => {
    if (initialShift) return;
    // Deferring to the client's local clock intentionally — the server has
    // no way to know the user's timezone, so computing this during SSR
    // would produce a wrong default and a hydration mismatch.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDate(formatDateInputValue(getDefaultShiftDate(new Date())));
  }, [initialShift]);

  // "All cash" is the common case (and the only option every shift logged
  // before this existed implicitly used) — "Mixed" is for a shift split
  // between cash in hand and card tips that route through payroll instead,
  // which need to be tracked separately since only the cash portion has no
  // automatic tax withholding.
  const [tipType, setTipType] = useState<"cash" | "mixed">(
    initialShift?.cashTipsAmount != null ? "mixed" : "cash",
  );
  // Applies the saved "Default tip type" (Settings > Tax estimate) to a new
  // shift once it loads — skipped when editing, where the toggle above
  // already derived the right value from the shift itself.
  // Whether this shift's cash was declared to the employer — varies by job,
  // so it's per shift, preselected from Settings for new ones.
  const [cashReported, setCashReported] = useState(initialShift?.cashTipsReported ?? false);
  useEffect(() => {
    if (initialShift || !taxSettings) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTipType(taxSettings.defaultMixedTips ? "mixed" : "cash");
    setCashReported(taxSettings.defaultCashTipsReported);
  }, [initialShift, taxSettings]);
  const initialParts = initialShift ? decimalHoursToParts(initialShift.hoursWorked) : null;
  const [amount, setAmount] = useState(
    initialShift && initialShift.cashTipsAmount == null
      ? String(initialShift.tipsAmount)
      : "",
  );
  const [cardAmount, setCardAmount] = useState(
    initialShift?.cashTipsAmount != null
      ? String(Math.round((initialShift.tipsAmount - initialShift.cashTipsAmount) * 100) / 100)
      : "",
  );
  const [cashAmount, setCashAmount] = useState(
    initialShift?.cashTipsAmount != null ? String(initialShift.cashTipsAmount) : "",
  );
  const [hours, setHours] = useState(initialParts ? String(initialParts.hours) : "");
  const [minutes, setMinutes] = useState(
    initialParts ? String(initialParts.minutes) : "",
  );
  const [roleId, setRoleId] = useState("");
  const [shiftType, setShiftType] = useState<ShiftType | "">(initialShift?.shiftType ?? "");
  const [notes, setNotes] = useState(initialShift?.notes ?? "");
  const [attempted, setAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The roles list loads asynchronously (fetched from Supabase), so match
  // the shift's stored role name to an id once it's available.
  useEffect(() => {
    if (!initialShift?.role) return;
    const match = roles.find((r) => r.name === initialShift.role);
    if (match) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRoleId(match.id);
    }
  }, [initialShift, roles]);

  const amountNum = Number(amount);
  const cardNum = Number(cardAmount || 0);
  const cashNum = Number(cashAmount || 0);
  const mixedTotal = Math.round((cardNum + cashNum) * 100) / 100;
  const hoursNum = Number(hours || 0);
  const minutesNum = Number(minutes || 0);

  const cashModeValid = amount !== "" && amountNum > 0;
  const mixedModeValid =
    cardAmount !== "" && cashAmount !== "" && cardNum >= 0 && cashNum >= 0 && mixedTotal > 0;
  const amountValid = tipType === "cash" ? cashModeValid : mixedModeValid;
  // The number that actually feeds the effective-rate preview and gets
  // saved as tipsAmount — total tips regardless of which mode entered them.
  const totalTipsAmount = tipType === "cash" ? amountNum : mixedTotal;
  const hasCash = tipType === "cash" ? amountNum > 0 : cashNum > 0;
  const durationValid =
    (hoursNum > 0 || minutesNum > 0) &&
    hoursNum >= 0 &&
    hoursNum <= 23 &&
    minutesNum >= 0 &&
    minutesNum <= 59;
  const dateValid = date !== "";

  const weekdayLabel = getWeekdayLabel(date);
  const totalHours = hoursMinutesToDecimal(hoursNum, minutesNum);
  const showRate = amountValid && durationValid;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setAttempted(true);
    setError(null);
    if (!amountValid || !durationValid || !dateValid) return;

    const payload = {
      date,
      hoursWorked: totalHours,
      tipsAmount: Math.round(totalTipsAmount * 100) / 100,
      cashTipsAmount: tipType === "cash" ? null : Math.round(cashNum * 100) / 100,
      cashTipsReported: cashReported,
      role: roles.find((r) => r.id === roleId)?.name ?? null,
      shiftType: shiftType || null,
      notes: notes.trim() === "" ? null : notes.trim(),
    };

    setSubmitting(true);
    try {
      if (initialShift) {
        await updateShift(initialShift.id, payload);
      } else {
        await addShift(payload);
      }
      // Brief delay before returning to the dashboard so the save doesn't
      // feel instant/silent — gives the entry a moment to land before it's
      // back in view at the top of Recent entries.
      await new Promise((resolve) => window.setTimeout(resolve, SAVE_REDIRECT_DELAY_MS));
      router.push(homeHref);
    } catch (err) {
      setSubmitting(false);
      setError(err instanceof Error ? err.message : "Couldn't save — try again.");
    }
  }

  async function handleDelete() {
    if (!initialShift) return;
    if (!window.confirm("Delete this entry? This can't be undone.")) return;
    try {
      await removeShift(initialShift.id);
      router.push(homeHref);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't delete — try again.");
    }
  }

  return (
    <form onSubmit={handleSubmit} className="mt-8 space-y-5">
      <div>
        <span className="text-sm font-medium">Tip type</span>
        <div className="mt-1.5">
          <PillSelect
            ariaLabel="Tip type"
            options={[
              { value: "cash", label: "All cash" },
              { value: "mixed", label: "Mixed" },
            ]}
            value={tipType}
            onChange={(value) => setTipType((value as "cash" | "mixed") ?? "cash")}
          />
        </div>
      </div>

      {tipType === "cash" ? (
        <div>
          <label htmlFor="amount" className="text-sm font-medium">
            Total tips
            <RequiredMark />
          </label>
          <div className="relative mt-1.5">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
              $
            </span>
            <input
              id="amount"
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              placeholder="0.00"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              className={`${inputClass} pl-7`}
              aria-required="true"
            />
          </div>
          {attempted && !amountValid && (
            <p className="mt-1 text-xs text-destructive">Enter an amount greater than $0.</p>
          )}
        </div>
      ) : (
        <div>
          <span className="text-sm font-medium">
            Tips
            <RequiredMark />
          </span>
          <p className="mt-1 text-xs text-muted-foreground">
            Card tips route through payroll — only cash has no automatic tax
            withholding.
          </p>
          <div className="mt-1.5 flex gap-3">
            <div className="flex-1">
              <label htmlFor="card-amount" className="text-xs text-muted-foreground">
                Card
              </label>
              <div className="relative mt-1">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                  $
                </span>
                <input
                  id="card-amount"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  placeholder="0.00"
                  value={cardAmount}
                  onChange={(event) => setCardAmount(event.target.value)}
                  className={`${inputClass} pl-7`}
                  aria-required="true"
                />
              </div>
            </div>
            <div className="flex-1">
              <label htmlFor="cash-amount" className="text-xs text-muted-foreground">
                Cash
              </label>
              <div className="relative mt-1">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                  $
                </span>
                <input
                  id="cash-amount"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  placeholder="0.00"
                  value={cashAmount}
                  onChange={(event) => setCashAmount(event.target.value)}
                  className={`${inputClass} pl-7`}
                  aria-required="true"
                />
              </div>
            </div>
          </div>
          {mixedTotal > 0 && (
            <p className="mt-1.5 text-xs text-muted-foreground">
              Total tip: <span className="font-medium text-foreground">${mixedTotal.toFixed(2)}</span>
            </p>
          )}
          {attempted && !amountValid && (
            <p className="mt-1 text-xs text-destructive">
              Enter a card and a cash amount ($0 or more, with at least one
              greater than $0).
            </p>
          )}
        </div>
      )}

      {hasCash && (
        <div>
          <span className="text-sm font-medium">Cash tips reported to employer?</span>
          <p className="mt-1 text-xs text-muted-foreground">
            If yes, Social Security and Medicare come out of your paycheck. If
            not, you&apos;ll owe them when you file — the Taxes page adds it.
          </p>
          <div className="mt-1.5">
            <PillSelect
              ariaLabel="Cash tips reported to employer"
              options={[
                { value: "yes", label: "Yes" },
                { value: "no", label: "No" },
              ]}
              value={cashReported ? "yes" : "no"}
              onChange={(value) => value && setCashReported(value === "yes")}
            />
          </div>
        </div>
      )}

      <div className="flex gap-4">
        <div className="w-[35%]">
          <span className="text-sm font-medium">
            Hours worked
            <RequiredMark />
          </span>
          <div className="mt-1.5 grid grid-cols-2 gap-2">
            <div className="relative">
              <input
                id="hours"
                type="number"
                inputMode="numeric"
                min="0"
                max="23"
                step="1"
                placeholder="0"
                value={hours}
                onChange={(event) => setHours(event.target.value)}
                className={`${inputClass} px-2 pr-9`}
                aria-label="Hours"
                aria-required="true"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                hr
              </span>
            </div>
            <div className="relative">
              <input
                id="minutes"
                type="number"
                inputMode="numeric"
                min="0"
                max="59"
                step="1"
                placeholder="0"
                value={minutes}
                onChange={(event) => setMinutes(event.target.value)}
                className={`${inputClass} px-2 pr-10`}
                aria-label="Minutes"
                aria-required="true"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                min
              </span>
            </div>
          </div>
          {attempted && !durationValid && (
            <p className="mt-1 text-xs text-destructive">Enter a shift length &gt; 0.</p>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <label htmlFor="date" className="text-sm font-medium">
            Date
            <RequiredMark />
          </label>
          <input
            id="date"
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            className={`${inputClass} mt-1.5 min-w-0 max-w-full`}
            aria-required="true"
          />
          {weekdayLabel && (
            <p className="mt-1.5 text-xs text-muted-foreground">{weekdayLabel}</p>
          )}
        </div>
      </div>

      <div>
        <span className="text-sm font-medium">
          Shift type <span className="text-muted-foreground">(optional)</span>
        </span>
        <p className="mt-1 text-xs text-muted-foreground">
          Leave unset for shifts that don&apos;t fit these windows — shown as
          &quot;General&quot;.
        </p>
        <div className="mt-1.5">
          <PillSelect
            ariaLabel="Shift type"
            options={SHIFT_TYPE_OPTIONS}
            value={shiftType || null}
            onChange={(value) => setShiftType((value as ShiftType) ?? "")}
            allowDeselect
          />
        </div>
      </div>

      <div>
        <span className="text-sm font-medium">
          Role <span className="text-muted-foreground">(optional)</span>
        </span>
        <div className="mt-1.5">
          <PillSelect
            ariaLabel="Role"
            options={roles.map((role) => ({ value: role.id, label: role.name }))}
            value={roleId || null}
            onChange={(value) => setRoleId(value ?? "")}
            allowDeselect
          />
        </div>
        {roles.length === 0 && (
          <p className="mt-1.5 text-xs text-muted-foreground">
            No roles set up yet — add one in{" "}
            <Link href="/settings" className="text-accent hover:underline">
              Settings
            </Link>
            .
          </p>
        )}
      </div>

      <div>
        <label htmlFor="notes" className="text-sm font-medium">
          Notes <span className="text-muted-foreground">(optional)</span>
        </label>
        <textarea
          id="notes"
          rows={2}
          placeholder="Slow night, covered a shift, etc."
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          className={`${inputClass} mt-1.5 resize-none`}
        />
      </div>

      {showRate && (
        <p className="text-sm text-muted-foreground">
          Effective rate:{" "}
          <span className="font-semibold text-foreground">
            ${(totalTipsAmount / totalHours).toFixed(2)}/hr
          </span>{" "}
          in tips over {totalHours} hour{totalHours === 1 ? "" : "s"}
        </p>
      )}

      {error && <p className="text-sm text-destructive">{error}</p>}

      <button
        type="submit"
        disabled={submitting}
        className="w-full cursor-pointer rounded-full bg-accent px-4 py-2.5 text-sm font-semibold text-accent-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-70"
      >
        <span className="inline-flex items-center justify-center gap-2">
          {submitting && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
          {submitting ? "Saving…" : isEditing ? "Save changes" : "Save"}
        </span>
      </button>

      {isEditing && (
        <button
          type="button"
          onClick={handleDelete}
          disabled={submitting}
          className="w-full cursor-pointer rounded-full border border-destructive px-4 py-2.5 text-sm font-semibold text-destructive transition-colors hover:bg-destructive hover:text-destructive-foreground disabled:cursor-not-allowed disabled:opacity-70"
        >
          Delete entry
        </button>
      )}
    </form>
  );
}
