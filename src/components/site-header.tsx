import Link from "next/link";
import { Landmark, Plus, Settings } from "lucide-react";
import { PayrollWarning } from "@/components/payroll-warning";
import { ShareQrButton } from "@/components/share-qr-button";
import { createClient } from "@/lib/supabase/server";

export async function SiteHeader() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    <header className="border-b border-border bg-card">
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <Link href="/" className="text-lg font-semibold">
          Finance Tracker
        </Link>

        {user && (
          <>
            {/* On phones, the two Add buttons get their own full-width row
                below the title, so the icon buttons (which grow by one when
                the payroll warning appears) never wrap Settings onto a line
                of its own. From sm up, everything shares one row. */}
            <div className="order-last flex w-full gap-2 sm:order-none sm:ml-auto sm:w-auto">
              <Link
                href="/shifts/new"
                className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-accent px-4 py-2.5 text-sm font-semibold text-accent-foreground transition-opacity hover:opacity-90 sm:flex-none"
              >
                <Plus className="size-4" />
                Add Tips
              </Link>
              <Link
                href="/paychecks/new"
                className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-border px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-muted sm:flex-none"
              >
                <Plus className="size-4" />
                Add Paycheck
              </Link>
            </div>
            <div className="flex items-center gap-1">
              <PayrollWarning />
              <ShareQrButton />
              <Link
                href="/taxes"
                aria-label="Taxes"
                className="inline-flex size-10 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Landmark className="size-5" />
              </Link>
              <Link
                href="/settings"
                aria-label="Settings"
                className="inline-flex size-10 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Settings className="size-5" />
              </Link>
            </div>
          </>
        )}
        {!user && (
          <Link
            href="/login"
            className="inline-flex cursor-pointer items-center rounded-full border border-border px-4 py-2.5 text-sm font-semibold text-foreground transition-colors hover:bg-muted"
          >
            Sign in
          </Link>
        )}
      </div>
    </header>
  );
}
