"use client";

import type { WageEntry } from "@/lib/local-data";
import { useIsDemoMode } from "@/lib/demo/context";
import { EntriesTable } from "./entries-table";
import { paycheckDate } from "@/lib/dashboard";

interface RecentPaychecksTableProps {
  wageEntries: WageEntry[];
}

function formatDisplayDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

export function RecentPaychecksTable({ wageEntries }: RecentPaychecksTableProps) {
  const isDemo = useIsDemoMode();
  return (
    <EntriesTable
      items={wageEntries}
      getKey={(w) => w.id}
      getSortKey={(w) => paycheckDate(w)}
      getHref={(w) => `${isDemo ? "/demo" : ""}/paychecks/${w.id}/edit`}
      getAriaLabel={(w) =>
        `Edit paycheck entry from ${formatDisplayDate(w.periodStart)} to ${formatDisplayDate(w.periodEnd)}`
      }
      emptyMessage="No paychecks logged in this period yet."
      columns={[
        {
          header: "Pay period",
          // Pay date underneath, since that's what decides which week/month
          // a paycheck counts toward on the dashboard.
          render: (w) => (
            <>
              {formatDisplayDate(w.periodStart)} – {formatDisplayDate(w.periodEnd)}
              {w.payDate && (
                <span className="block text-xs text-muted-foreground">
                  Paid {formatDisplayDate(w.payDate)}
                </span>
              )}
            </>
          ),
        },
        {
          header: "Gross pay",
          align: "right",
          render: (w) => `$${w.grossPay.toFixed(2)}`,
        },
        {
          header: "Federal tax",
          align: "right",
          // Optional on the paycheck form — a dash means not entered yet,
          // not $0 withheld.
          render: (w) =>
            w.federalWithheld == null ? (
              <span className="text-muted-foreground">—</span>
            ) : (
              `$${w.federalWithheld.toFixed(2)}`
            ),
        },
        {
          header: "Total taxed",
          align: "right",
          render: (w) => `$${(w.grossPay - w.netPay).toFixed(2)}`,
        },
        {
          header: "Total earned",
          align: "right",
          render: (w) => `$${w.netPay.toFixed(2)}`,
        },
      ]}
    />
  );
}
