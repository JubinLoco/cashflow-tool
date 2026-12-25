import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

// date: null removes the planned date (back to the source date). Nothing is written to Fortnox.
export async function PATCH(request: NextRequest) {
  const { key, date } = (await request.json()) as { key: string; date: string | null };
  if (!/^(supplier|customer|derived):/.test(key ?? "") || (date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(date ?? ""))) {
    return NextResponse.json({ error: "Invalid key or date" }, { status: 400 });
  }

  const supabase = createAdminClient();
  const { error } =
    date === null
      ? await supabase.from("planned_payment_dates").delete().eq("key", key)
      : await supabase
          .from("planned_payment_dates")
          .upsert({ key, planned_date: date, updated_at: new Date().toISOString() }, { onConflict: "key" });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
