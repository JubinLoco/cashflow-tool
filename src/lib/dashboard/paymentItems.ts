import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetchAll";
import {
  loadDerivationSettings,
  loadDerivedForecastOverrides,
  loadInvoicedTotalsByMonth,
  deriveTaxFlows,
  deriveMaterialCostFlows,
} from "@/lib/dashboard/derivedForecast";
import { loadPlannedDates } from "@/lib/dashboard/plannedDates";
import { paymentCategory, type PaymentCategory } from "@/lib/calendar/categories";

export type PaymentSource = "supplier" | "customer" | "sales_forecast" | "purchase_forecast" | "tax" | "material";

// One expected (or past) movement of cash. The balance projection and the calendar are both
// built from this one list, so a payment always sits on the same date in both.
export type PaymentItem = {
  id: string;
  side: "in" | "out";
  source: PaymentSource;
  date: string; // effective date: the planned date when set, otherwise defaultDate
  defaultDate: string;
  amount: number; // signed cash effect: positive = money in
  title: string;
  detail: string;
  label: string; // text used in the balance chart's tooltip
  status: "open" | "paid" | "overdue";
  isForecast: boolean;
  counted: boolean; // included in the balance (if the date is inside the horizon)
  category: PaymentCategory;
  moveKey: string | null; // planned_payment_dates key; null for forecast rows and fixed payments
  refId: string | null; // invoice or forecast row id, for edit / paid actions
  forecast?: {
    fullAmount: number;
    expectedDate: string;
    description: string;
    recurringGroupId: string | null;
    marginPct: number | null;
  };
  isOverridden?: boolean;
  part?: string; // "70%", "30%" or "direct" for money in
  manualPaid?: boolean; // customer invoice marked paid here rather than in Fortnox
};

const TRANCHE_LABEL: Record<string, string> = { a: "70% D+1", b: "30% on payment", c: "excluded, paid direct" };

function addDays(date: string, days: number): string {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

async function loadFactoringSplit(supabase: ReturnType<typeof createAdminClient>) {
  const { data: rules, error: rulesError } = await supabase
    .from("factoring_rules")
    .select("tranche_a_pct, tranche_a_days_after_invoice, tranche_b_pct")
    .order("effective_from", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (rulesError) throw new Error(`Failed to load factoring rules: ${rulesError.message}`);

  const { data: delayStats } = await supabase
    .from("payment_delay_stats")
    .select("avg_days_due_to_paid")
    .order("computed_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  return {
    trancheAPct: rules?.tranche_a_pct ?? 0.7,
    trancheADays: rules?.tranche_a_days_after_invoice ?? 1,
    trancheBPct: rules?.tranche_b_pct ?? 0.3,
    avgDaysDueToPaid: delayStats?.avg_days_due_to_paid ?? 0,
  };
}

/** Every payment dated within [from, to], plus unpaid ones from any date (to spot overdue).
 * `asOfDate` is "today": anything unpaid and dated before it is overdue. */
export async function buildPaymentItems(
  asOfDate: string,
  from: string,
  to: string,
): Promise<{ items: PaymentItem[]; plannedDatesAvailable: boolean }> {
  const supabase = createAdminClient();
  const split = await loadFactoringSplit(supabase);
  const { dates: planned, available: plannedDatesAvailable } = await loadPlannedDates(supabase);
  const items: PaymentItem[] = [];

  // ---- Customer invoices (factoring cash events) ----
  const customerInvoices = await fetchAllRows<{
    id: string;
    customer_name: string;
    fortnox_doc_number: string;
    due_date: string;
    manual_paid: boolean | null;
  }>((a, b) =>
    supabase.from("customer_invoices").select("id, customer_name, fortnox_doc_number, due_date, manual_paid").range(a, b),
  );
  const invoiceById = new Map(customerInvoices.map((c) => [c.id, c]));

  // A moved payment's original date may be outside the window, but unpaid ones are always
  // loaded (is_estimated), so moves into the window are still picked up.
  const cashEvents = await fetchAllRows<{
    id: string;
    event_date: string;
    amount: number;
    tranche: "a" | "b" | "c";
    source_invoice_id: string;
    is_estimated: boolean;
  }>((a, b) =>
    supabase
      .from("cash_events")
      .select("id, event_date, amount, tranche, source_invoice_id, is_estimated")
      .or(`and(event_date.gte.${from},event_date.lte.${to}),is_estimated.eq.true`)
      .order("id")
      .range(a, b),
  );
  for (const e of cashEvents) {
    const inv = invoiceById.get(e.source_invoice_id);
    const name = inv?.customer_name ?? "Unknown customer";
    // The factoring company's 70% is fixed; only the customer's own payment can be moved.
    const customerPays = e.tranche !== "a";
    const paid = customerPays ? !e.is_estimated || Boolean(inv?.manual_paid) : e.event_date < asOfDate;
    const moveKey = inv && customerPays && !paid ? `customer:${inv.fortnox_doc_number}:${e.tranche}` : null;
    const date = (moveKey && planned.get(moveKey)) || e.event_date;
    items.push({
      id: `ce:${e.id}`,
      side: "in",
      source: "customer",
      date,
      defaultDate: e.event_date,
      amount: e.amount,
      title: name,
      detail: `${inv ? `Invoice ${inv.fortnox_doc_number} · due ${inv.due_date} · ` : ""}${TRANCHE_LABEL[e.tranche] ?? e.tranche}`,
      label: `${name} — ${TRANCHE_LABEL[e.tranche] ?? e.tranche}${e.is_estimated ? " (est.)" : ""}`,
      status: paid ? "paid" : date < asOfDate ? "overdue" : "open",
      isForecast: false,
      counted: true,
      category: paymentCategory({ side: "in", name }),
      moveKey,
      refId: e.source_invoice_id,
      part: { a: "70%", b: "30%", c: "direct" }[e.tranche],
      manualPaid: Boolean(inv?.manual_paid),
    });
  }

  // ---- Supplier invoices ----
  const supplierInvoices = await fetchAllRows<{
    id: string;
    fortnox_doc_number: string;
    total: number;
    balance: number;
    due_date: string;
    paid_date: string | null;
    manual_paid: boolean | null;
    supplier_name: string;
  }>((a, b) =>
    supabase
      .from("supplier_invoices")
      .select("id, fortnox_doc_number, total, balance, due_date, paid_date, manual_paid, supplier_name")
      .range(a, b),
  );
  for (const inv of supplierInvoices) {
    const paid = inv.manual_paid ?? inv.balance <= 0;
    const moveKey = !paid && !inv.paid_date ? `supplier:${inv.fortnox_doc_number}` : null;
    const defaultDate = inv.paid_date ?? inv.due_date;
    const date = (moveKey && planned.get(moveKey)) || defaultDate;
    items.push({
      id: `si:${inv.id}`,
      side: "out",
      source: "supplier",
      date,
      defaultDate,
      amount: -inv.total,
      title: inv.supplier_name,
      detail: `Invoice ${inv.fortnox_doc_number} · due ${inv.due_date}`,
      label: inv.supplier_name,
      status: paid ? "paid" : date < asOfDate ? "overdue" : "open",
      isForecast: false,
      // manual_paid overrides the Fortnox-synced state when the sync hasn't caught up yet:
      // already paid means it is not a pending outflow at all.
      counted: !inv.manual_paid,
      category: paymentCategory({ side: "out", name: inv.supplier_name }),
      moveKey,
      refId: inv.id,
    });
  }

  // ---- Sales forecast ----
  const salesForecast = await fetchAllRows<{
    id: string;
    amount: number;
    probability: number;
    expected_date: string;
    description: string;
    recurring_group_id: string | null;
    expected_margin_pct: number | null;
  }>((a, b) =>
    supabase
      .from("sales_forecast")
      .select("id, amount, probability, expected_date, description, recurring_group_id, expected_margin_pct")
      .eq("status", "forecast")
      .range(a, b),
  );
  for (const f of salesForecast) {
    const expected = f.amount * f.probability;
    // Mirrors real invoice cash timing: a forecast entry represents the full order value,
    // not cash landing at once. 70% lands like a real tranche A, the other 30% only later.
    const parts = [
      { pct: split.trancheAPct, days: Math.round(split.trancheADays), name: "70%" },
      { pct: split.trancheBPct, days: Math.round(split.avgDaysDueToPaid), name: "30%" },
    ];
    for (const part of parts) {
      const date = addDays(f.expected_date, part.days);
      items.push({
        id: `sf:${f.id}:${part.name}`,
        side: "in",
        source: "sales_forecast",
        date,
        defaultDate: date,
        amount: expected * part.pct,
        title: f.description,
        detail: `Sales forecast ${part.name} · invoice expected ${f.expected_date}`,
        label: `${f.description} — forecast ${part.name}`,
        status: "open",
        isForecast: true,
        counted: true,
        category: paymentCategory({ side: "in", name: f.description }),
        moveKey: null,
        refId: f.id,
        part: part.name,
        forecast: {
          fullAmount: f.amount,
          expectedDate: f.expected_date,
          description: f.description,
          recurringGroupId: f.recurring_group_id,
          marginPct: f.expected_margin_pct,
        },
      });
    }
  }

  // ---- Tax and material cost, derived live from the sales forecast ----
  const derivationSettings = await loadDerivationSettings(supabase);
  const overrides = await loadDerivedForecastOverrides(supabase);
  const invoicedByMonth = await loadInvoicedTotalsByMonth(supabase);
  const derived = [
    ...deriveTaxFlows(salesForecast, derivationSettings, overrides, invoicedByMonth, asOfDate).map((flow) => ({
      flow,
      source: "tax" as const,
    })),
    ...deriveMaterialCostFlows(salesForecast, derivationSettings, overrides).map((flow) => ({
      flow,
      source: "material" as const,
    })),
  ];
  for (const { flow, source } of derived) {
    const moveKey = `derived:${flow.key}`;
    const date = planned.get(moveKey) ?? flow.date;
    const isFoxess = source === "material" && flow.key.endsWith(":foxess");
    const title = source === "tax" ? "Tax" : isFoxess ? "FoxESS material" : "Other material";
    items.push({
      id: moveKey,
      side: "out",
      source,
      date,
      defaultDate: flow.date,
      amount: flow.amount,
      title,
      detail: flow.description,
      label: flow.description,
      status: "open",
      isForecast: true,
      counted: true,
      category: source === "tax" ? "tax" : isFoxess ? "foxess" : "other",
      moveKey,
      refId: flow.key,
      isOverridden: overrides.has(flow.key),
    });
  }

  // ---- Purchase forecast ----
  const purchaseForecast = await fetchAllRows<{
    id: string;
    amount: number;
    expected_date: string;
    description: string;
    category: string | null;
    recurring_group_id: string | null;
  }>((a, b) =>
    supabase
      .from("purchase_forecast")
      .select("id, amount, expected_date, description, category, recurring_group_id")
      .eq("status", "forecast")
      .range(a, b),
  );
  for (const f of purchaseForecast) {
    items.push({
      id: `pf:${f.id}`,
      side: "out",
      source: "purchase_forecast",
      date: f.expected_date,
      defaultDate: f.expected_date,
      amount: -f.amount,
      title: f.description,
      detail: `Purchase forecast${f.category ? ` · ${f.category}` : ""}`,
      label: `${f.description} — forecast`,
      status: f.expected_date < asOfDate ? "overdue" : "open",
      isForecast: true,
      counted: true,
      category: paymentCategory({ side: "out", name: f.description, forecastCategory: f.category }),
      moveKey: null,
      refId: f.id,
      forecast: {
        fullAmount: f.amount,
        expectedDate: f.expected_date,
        description: f.description,
        recurringGroupId: f.recurring_group_id,
        marginPct: null,
      },
    });
  }

  return { items, plannedDatesAvailable };
}
