import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetchAll";

/** Planned payment dates by key (see migration 0027). `available` is false until that
 * migration has been run, so everything else keeps working without it. */
export async function loadPlannedDates(
  supabase: ReturnType<typeof createAdminClient>,
): Promise<{ dates: Map<string, string>; available: boolean }> {
  try {
    const rows = await fetchAllRows<{ key: string; planned_date: string }>((from, to) =>
      supabase.from("planned_payment_dates").select("key, planned_date").range(from, to),
    );
    return { dates: new Map(rows.map((r) => [r.key, r.planned_date])), available: true };
  } catch {
    return { dates: new Map(), available: false };
  }
}
