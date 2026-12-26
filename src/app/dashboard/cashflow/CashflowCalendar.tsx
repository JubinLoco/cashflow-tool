"use client";

import { useEffect, useState } from "react";
import { CATEGORY_STYLES, IN_CATEGORIES, OUT_CATEGORIES } from "@/lib/calendar/categories";
import type { PaymentItem } from "@/lib/dashboard/paymentItems";
import { formatSEK } from "@/lib/format";
import ForecastSection from "../../forecast/ForecastSection";
import { addDays, Chip, dayLabel, daysBetween, Modal, mondayOf, send } from "./calendarShared";
import PaymentDialog, { type Change } from "./PaymentDialog";

type Day = { date: string; in: number; out: number; balance: number | null; level: string | null };
type CalendarData = {
  today: string;
  start: string;
  days: Day[];
  items: PaymentItem[];
  overdue: PaymentItem[];
  plannedDatesAvailable: boolean;
};

// One chip on the calendar: a single payment, or one customer's receipts for a day.
type Stack = { key: string; chip: PaymentItem; members: PaymentItem[] };

// A customer can have a dozen small receipts on one day, so those are stacked. Supplier and
// forecast payments stay one per chip, since they are planned individually.
function stack(items: PaymentItem[]): Stack[] {
  const groups = new Map<string, PaymentItem[]>();
  for (const item of items) {
    const key =
      item.source === "customer"
        ? [item.date, item.title, item.part, item.status, item.date !== item.defaultDate].join("|")
        : item.id;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups].map(([key, members]) => {
    const first = members[0];
    const chip =
      members.length === 1
        ? first
        : {
            ...first,
            id: key,
            title: `${first.title} ×${members.length}`,
            amount: members.reduce((sum, m) => sum + m.amount, 0),
            detail: `${members.length} invoices`,
          };
    return { key, chip, members: [...members].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)) };
  });
}

const COLUMNS = "44px repeat(7, minmax(128px, 1fr)) 128px";
const NAV = "rounded border px-2.5 py-1";
const LEVEL_CLASS: Record<string, string> = {
  ok: "",
  tax_buffer: "text-amber-600",
  warning: "text-orange-600",
  bankruptcy: "text-red-600",
};

export default function CashflowCalendar({
  start,
  onStartChange: setStart,
  version,
  onChanged,
}: {
  start: string; // first of the seven days shown; owned by the page so the chart can mark it
  onStartChange: (date: string) => void;
  version: number;
  onChanged: () => void;
}) {
  const [data, setData] = useState<CalendarData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showPaid, setShowPaid] = useState(true);
  const [showOverdue, setShowOverdue] = useState(false);
  const [selected, setSelected] = useState<PaymentItem | null>(null);
  const [openStack, setOpenStack] = useState<Stack | null>(null);
  const [adding, setAdding] = useState<{ side: "in" | "out"; date: string } | null>(null);
  const [change, setChange] = useState<Change | null>(null);
  const [dragging, setDragging] = useState<Stack | null>(null);

  useEffect(() => {
    let stale = false;
    fetch(`/api/calendar?start=${start}`)
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error ?? "Failed to load the calendar");
        return body as CalendarData;
      })
      .then((body) => {
        if (stale) return;
        setData(body);
        setError(null);
      })
      .catch((err: Error) => !stale && setError(err.message));
    return () => {
      stale = true;
    };
  }, [start, version]);

  function canMove(item: PaymentItem): boolean {
    if (item.source === "sales_forecast" || item.source === "purchase_forecast") return true;
    return Boolean(item.moveKey && data?.plannedDatesAvailable);
  }

  // The request that moves one payment to `date`, and the one that puts it back.
  function moveSteps(item: PaymentItem, date: string): { apply: () => Promise<void>; undo: () => Promise<void> } {
    if (item.source === "sales_forecast" && item.forecast) {
      // Moving either receipt moves the sale, so both receipts shift by the same days.
      const url = `/api/forecast/sales/${item.refId}`;
      const from = item.forecast.expectedDate;
      const to = addDays(from, daysBetween(item.date, date));
      return {
        apply: () => send(url, "PATCH", { expected_date: to }),
        undo: () => send(url, "PATCH", { expected_date: from }),
      };
    }
    if (item.source === "purchase_forecast") {
      const url = `/api/forecast/purchase/${item.refId}`;
      return {
        apply: () => send(url, "PATCH", { expected_date: date }),
        undo: () => send(url, "PATCH", { expected_date: item.date }),
      };
    }
    const set = (value: string) =>
      send("/api/calendar/planned-date", "PATCH", { key: item.moveKey, date: value === item.defaultDate ? null : value });
    return { apply: () => set(date), undo: () => set(item.date) };
  }

  async function move(items: PaymentItem[], date: string) {
    const movable = items.filter((i) => canMove(i) && i.date !== date);
    if (!data || movable.length === 0) return;
    if (date < data.today) {
      setError("Pick today or a later date: a payment planned in the past drops out of the balance.");
      return;
    }
    const steps = movable.map((i) => moveSteps(i, date));
    const name = movable.length === 1 ? movable[0].title : `${movable.length} invoices from ${movable[0].title}`;
    try {
      await Promise.all(steps.map((step) => step.apply()));
      setError(null);
      setChange({
        message: `Moved ${name} to ${dayLabel(date)}`,
        undo: async () => {
          await Promise.all(steps.map((step) => step.undo()));
        },
      });
    } catch (err) {
      setError((err as Error).message);
    }
    onChanged();
  }

  async function undoChange() {
    if (!change?.undo) return;
    try {
      await change.undo();
      setChange(null);
      onChanged();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  function done(c: Change) {
    setSelected(null);
    setChange(c);
    onChanged();
  }

  const loadingWeek = data != null && data.start !== start;
  const visible = (data?.items ?? []).filter((i) => showPaid || i.status !== "paid");
  const weekIn = data?.days.reduce((s, d) => s + d.in, 0) ?? 0;
  const weekOut = data?.days.reduce((s, d) => s + d.out, 0) ?? 0;
  const closing = data?.days.at(-1)?.balance ?? null;

  function lane(side: "in" | "out") {
    if (!data) return null;
    return (
      <div className="grid border-b" style={{ gridTemplateColumns: COLUMNS }}>
        <div className="p-2 text-xs font-medium text-zinc-500">{side === "out" ? "Out" : "In"}</div>
        {data.days.map((day) => (
          <div
            key={day.date}
            className={`group flex min-h-24 flex-col gap-1 border-l p-1 ${isWeekend(day.date) ? "bg-zinc-500/5" : ""}`}
            onDragOver={(e) => dragging?.chip.side === side && e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (dragging?.chip.side === side) move(dragging.members, day.date);
              setDragging(null);
            }}
          >
            {stack(visible.filter((i) => i.side === side && i.date === day.date))
              .sort((a, b) => Math.abs(b.chip.amount) - Math.abs(a.chip.amount))
              .map((group) => (
                <Chip
                  key={group.key}
                  item={group.chip}
                  draggable={canMove(group.members[0])}
                  onDragStart={(e) => {
                    e.dataTransfer.setData("text/plain", group.key);
                    setDragging(group);
                  }}
                  onClick={() => (group.members.length === 1 ? setSelected(group.chip) : setOpenStack(group))}
                />
              ))}
            <button
              type="button"
              onClick={() => setAdding({ side, date: day.date })}
              aria-label={`Add ${side === "out" ? "payment" : "sale"} on ${day.date}`}
              className="mt-auto rounded border border-dashed text-xs text-zinc-500 opacity-0 group-hover:opacity-100 focus:opacity-100"
            >
              + Add
            </button>
          </div>
        ))}
        <div className="border-l p-2 text-right text-xs text-zinc-500">
          Week {side}
          <span className="block text-sm font-semibold text-foreground tabular-nums">{formatSEK(side === "in" ? weekIn : weekOut)}</span>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <button type="button" className={NAV} onClick={() => setStart(addDays(start, -7))} aria-label="Previous week">
          «
        </button>
        <button type="button" className={NAV} onClick={() => setStart(addDays(start, -1))} aria-label="Previous day">
          ‹
        </button>
        <button type="button" className={NAV} onClick={() => setStart(mondayOf(new Date().toISOString().slice(0, 10)))}>
          This week
        </button>
        <button type="button" className={NAV} onClick={() => setStart(addDays(start, 1))} aria-label="Next day">
          ›
        </button>
        <button type="button" className={NAV} onClick={() => setStart(addDays(start, 7))} aria-label="Next week">
          »
        </button>
        <input
          type="date"
          aria-label="Jump to date"
          className="border rounded px-2 py-1"
          value={start}
          onChange={(e) => e.target.value && setStart(e.target.value)}
        />
        <span className="font-medium">
          {dayLabel(start)} – {dayLabel(addDays(start, 6))} {addDays(start, 6).slice(0, 4)}
        </span>
        {loadingWeek && <span className="text-zinc-500">Loading…</span>}
        <label className="ml-auto flex items-center gap-1 text-xs">
          <input type="checkbox" checked={showPaid} onChange={(e) => setShowPaid(e.target.checked)} />
          Show paid
        </label>
      </div>

      {error && <p className="mb-2 text-sm text-red-600">{error}</p>}
      {data && !data.plannedDatesAvailable && (
        <p className="mb-2 text-sm text-amber-600">
          Moving invoice and tax payments needs migration 0027 (supabase/migrations). Forecast entries can already be moved.
        </p>
      )}
      {change && (
        <div className="mb-2 flex items-center gap-3 rounded border px-3 py-1.5 text-sm" role="status">
          <span>{change.message}</span>
          {change.undo && (
            <button type="button" className="underline" onClick={undoChange}>
              Undo
            </button>
          )}
          <button type="button" className="ml-auto underline" onClick={() => setChange(null)}>
            Dismiss
          </button>
        </div>
      )}

      {data && data.overdue.length > 0 && (
        <div className="mb-3 rounded border border-red-600 px-3 py-2 text-sm">
          <button type="button" className="underline" onClick={() => setShowOverdue((v) => !v)} aria-expanded={showOverdue}>
            {data.overdue.length} unpaid past their date and not in the balance: {overdueSummary(data.overdue)}
          </button>
          {showOverdue && (
            <div className="mt-2 grid gap-1 sm:grid-cols-3 lg:grid-cols-6">
              {data.overdue.map((item) => (
                <div key={item.id}>
                  <span className="text-xs text-zinc-500">{item.date}</span>
                  <Chip item={item} onClick={() => setSelected(item)} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {!data ? (
        !error && <p className="text-sm">Loading…</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <div className="min-w-[1068px]">
            <div className="grid border-b text-xs" style={{ gridTemplateColumns: COLUMNS }}>
              <div />
              {data.days.map((day) => (
                <div
                  key={day.date}
                  className={`border-l p-2 ${day.date === data.today ? "font-semibold border-b-2 border-b-foreground" : "text-zinc-500"}`}
                >
                  {dayLabel(day.date)}
                  {day.date === data.today && " · today"}
                </div>
              ))}
              <div className="border-l p-2 text-right text-zinc-500">Week</div>
            </div>
            {lane("out")}
            {lane("in")}
            <div className="grid text-xs" style={{ gridTemplateColumns: COLUMNS }}>
              <div className="p-2 text-zinc-500">Bal.</div>
              {data.days.map((day) => (
                <div key={day.date} className="border-l p-2 text-right tabular-nums">
                  <span className="block text-zinc-500">
                    {day.in - day.out >= 0 ? "+" : "−"}
                    {formatSEK(Math.abs(day.in - day.out))}
                  </span>
                  <span className={`block text-sm font-semibold ${LEVEL_CLASS[day.level ?? "ok"]}`}>
                    {day.balance == null ? "—" : formatSEK(day.balance)}
                  </span>
                </div>
              ))}
              <div className="border-l p-2 text-right tabular-nums">
                <span className="block text-zinc-500">
                  Net {weekIn - weekOut >= 0 ? "+" : "−"}
                  {formatSEK(Math.abs(weekIn - weekOut))}
                </span>
                <span className={`block text-sm font-semibold ${LEVEL_CLASS[data.days.at(-1)?.level ?? "ok"]}`}>
                  {closing == null ? "—" : formatSEK(closing)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-zinc-500">
        <Legend title="Out" categories={OUT_CATEGORIES} />
        <Legend title="In" categories={IN_CATEGORIES} />
        <span>Dotted = forecast · ✓ paid · ! overdue · ↔ moved</span>
      </div>

      {openStack && (
        <Modal title={openStack.chip.title} onClose={() => setOpenStack(null)}>
          <p className="mb-2 text-zinc-500">
            {formatSEK(openStack.chip.amount)} SEK on {dayLabel(openStack.chip.date)}. Pick an invoice to open it.
          </p>
          <div className="flex flex-col gap-1">
            {openStack.members.map((item) => (
              <div key={item.id} className="flex items-center gap-2">
                <span className="flex-1 text-xs text-zinc-500">{item.detail}</span>
                <span className="w-36">
                  <Chip
                    item={item}
                    onClick={() => {
                      setOpenStack(null);
                      setSelected(item);
                    }}
                  />
                </span>
              </div>
            ))}
          </div>
        </Modal>
      )}
      {selected && (
        <PaymentDialog
          key={selected.id}
          item={selected}
          canMove={canMove(selected)}
          plannedDatesAvailable={Boolean(data?.plannedDatesAvailable)}
          onMove={(item, date) => move([item], date)}
          onDone={done}
          onClose={() => setSelected(null)}
        />
      )}
      {adding && (
        <Modal title={adding.side === "out" ? "Add expected payment" : "Add expected sale"} onClose={() => setAdding(null)}>
          {adding.side === "in" && (
            <p className="mb-2 text-xs text-zinc-500">The date is when you expect to invoice. The 70% and 30% receipts follow from it.</p>
          )}
          <ForecastSection
            title=""
            apiBase={adding.side === "out" ? "purchase" : "sales"}
            categoryField={adding.side === "out" ? "category" : "product_line"}
            categoryOptions={adding.side === "in" ? ["gmax_ci", "residential", "consultancy"] : undefined}
            initialDate={adding.date}
            onAdded={() => {
              setAdding(null);
              setChange({ message: "Forecast added" });
              onChanged();
            }}
          />
        </Modal>
      )}
    </div>
  );
}

function isWeekend(date: string): boolean {
  const day = new Date(date).getUTCDay();
  return day === 0 || day === 6;
}

function overdueSummary(items: PaymentItem[]): string {
  const out = items.filter((i) => i.side === "out").reduce((s, i) => s - i.amount, 0);
  const moneyIn = items.filter((i) => i.side === "in").reduce((s, i) => s + i.amount, 0);
  return [out ? `${formatSEK(out)} SEK to pay` : "", moneyIn ? `${formatSEK(moneyIn)} SEK to receive` : ""].filter(Boolean).join(", ");
}

function Legend({ title, categories }: { title: string; categories: (keyof typeof CATEGORY_STYLES)[] }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      {title}:
      {categories.map((c) => (
        <span key={c} className="flex items-center gap-1">
          <span className="inline-block h-3 w-3 rounded-sm" style={{ background: CATEGORY_STYLES[c].solid.bg }} />
          {CATEGORY_STYLES[c].label}
        </span>
      ))}
    </span>
  );
}
