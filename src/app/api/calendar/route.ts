import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildPaymentItems } from "@/lib/dashboard/paymentItems";
import { levelFor, loadSettings, todayISO } from "@/lib/dashboard/projection";

function addDays(date: string, days: number): string {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Seven days of payments from `start`, with each day's totals and closing balance. */
export async function GET(request: NextRequest) {
  const today = todayISO();
  const start = request.nextUrl.searchParams.get("start") ?? today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || Number.isNaN(Date.parse(start))) {
    return NextResponse.json({ error: "start must be a YYYY-MM-DD date" }, { status: 400 });
  }
  const end = addDays(start, 6);

  try {
    const settings = await loadSettings(createAdminClient());
    const { items, plannedDatesAvailable } = await buildPaymentItems(
      today,
      start < today ? start : today,
      end > today ? end : today,
    );
    // Zeroed-out calculated costs ("no FoxESS payment this month") are not payments.
    const real = items.filter((i) => Math.abs(i.amount) >= 0.5);

    const days = Array.from({ length: 7 }, (_, n) => {
      const date = addDays(start, n);
      // From today on, totals match what the balance counts. Past days show what was
      // actually due, leaving out anything still unpaid.
      const onDay = real.filter((i) => i.date === date && (date >= today ? i.counted : i.status !== "overdue"));
      const moneyIn = onDay.reduce((s, i) => s + (i.amount > 0 ? i.amount : 0), 0);
      const moneyOut = onDay.reduce((s, i) => s + (i.amount < 0 ? -i.amount : 0), 0);
      const balance =
        date >= today
          ? real.reduce((s, i) => (i.counted && i.date >= today && i.date <= date ? s + i.amount : s), settings.startingBalance)
          : null;
      return { date, in: moneyIn, out: moneyOut, balance, level: balance == null ? null : levelFor(balance, settings) };
    });

    return NextResponse.json({
      today,
      start,
      days,
      items: real.filter((i) => i.date >= start && i.date <= end),
      overdue: real.filter((i) => i.status === "overdue").sort((a, b) => a.date.localeCompare(b.date)),
      plannedDatesAvailable,
    });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
