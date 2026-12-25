import { createAdminClient } from "@/lib/supabase/admin";
import { buildPaymentItems } from "@/lib/dashboard/paymentItems";

export type DangerLevel = "ok" | "tax_buffer" | "warning" | "bankruptcy";

export type LineItem = { amount: number; description: string };

export type ProjectionPoint = {
  date: string;
  balance: number;
  inflow: number;
  outflow: number;
  inflowItems: LineItem[];
  outflowItems: LineItem[];
  level: DangerLevel;
};

export type ProjectionResult = {
  points: ProjectionPoint[];
  thresholds: { taxBuffer: number; warning: number; bankruptcy: number };
  startingBalance: number;
};

const MS_PER_DAY = 1000 * 60 * 60 * 24;

function addDays(date: string, days: number): string {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function levelFor(balance: number, thresholds: ProjectionResult["thresholds"]): DangerLevel {
  if (balance < thresholds.bankruptcy) return "bankruptcy";
  if (balance < thresholds.warning) return "warning";
  if (balance < thresholds.taxBuffer) return "tax_buffer";
  return "ok";
}

export async function loadSettings(supabase: ReturnType<typeof createAdminClient>) {
  const { data, error } = await supabase.from("settings").select("key, value");
  if (error) throw new Error(`Failed to load settings: ${error.message}`);
  const map = new Map((data ?? []).map((row) => [row.key, row.value]));
  return {
    startingBalance: map.get("starting_balance") ?? 0,
    taxBuffer: map.get("tax_buffer_threshold") ?? 0,
    warning: map.get("danger_warning_threshold") ?? 0,
    bankruptcy: map.get("danger_bankruptcy_threshold") ?? 0,
  };
}

export async function computeProjection(
  asOfDate: string,
  horizonDays: number,
  granularity: "day" | "week",
): Promise<ProjectionResult> {
  const supabase = createAdminClient();
  const settings = await loadSettings(supabase);
  const endDate = addDays(asOfDate, horizonDays);

  const flowByDate = new Map<
    string,
    { inflow: number; outflow: number; inflowItems: LineItem[]; outflowItems: LineItem[] }
  >();
  function addFlow(date: string, amount: number, description: string) {
    if (date < asOfDate || date > endDate) return;
    const existing = flowByDate.get(date) ?? { inflow: 0, outflow: 0, inflowItems: [], outflowItems: [] };
    if (amount >= 0) {
      existing.inflow += amount;
      existing.inflowItems.push({ amount, description });
    } else {
      existing.outflow += -amount;
      existing.outflowItems.push({ amount: -amount, description });
    }
    flowByDate.set(date, existing);
  }

  // The same list the cashflow calendar shows, including any planned payment dates.
  const { items } = await buildPaymentItems(asOfDate, asOfDate, endDate);
  for (const item of items) {
    if (item.counted) addFlow(item.date, item.amount, item.label);
  }

  const step = granularity === "day" ? 1 : 7;
  const points: ProjectionPoint[] = [];
  let balance = settings.startingBalance;
  let cursor = asOfDate;

  while (cursor <= endDate) {
    const bucketEnd = addDays(cursor, step - 1);
    let inflow = 0;
    let outflow = 0;
    const inflowItems: LineItem[] = [];
    const outflowItems: LineItem[] = [];
    let d = cursor;
    while (d <= bucketEnd && d <= endDate) {
      const flow = flowByDate.get(d);
      if (flow) {
        inflow += flow.inflow;
        outflow += flow.outflow;
        inflowItems.push(...flow.inflowItems);
        outflowItems.push(...flow.outflowItems);
      }
      d = addDays(d, 1);
    }
    balance += inflow - outflow;
    points.push({ date: cursor, balance, inflow, outflow, inflowItems, outflowItems, level: levelFor(balance, settings) });
    cursor = addDays(cursor, step);
  }

  return {
    points,
    thresholds: { taxBuffer: settings.taxBuffer, warning: settings.warning, bankruptcy: settings.bankruptcy },
    startingBalance: settings.startingBalance,
  };
}

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}
