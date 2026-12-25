"use client";

import { useState } from "react";
import type { PaymentItem } from "@/lib/dashboard/paymentItems";
import { formatSEK } from "@/lib/format";
import { isMoved, Modal, send } from "./calendarShared";

export type Change = { message: string; undo?: () => Promise<void> };

const PRIMARY = "rounded bg-foreground text-background px-3 py-1.5 disabled:opacity-50";
const SECONDARY = "rounded border px-3 py-1.5 disabled:opacity-50";
const INPUT = "border rounded px-2 py-1 w-full";

export default function PaymentDialog({
  item,
  canMove,
  plannedDatesAvailable,
  onMove,
  onDone,
  onClose,
}: {
  item: PaymentItem;
  canMove: boolean;
  plannedDatesAvailable: boolean;
  onMove: (item: PaymentItem, date: string) => Promise<void>;
  onDone: (change: Change) => void;
  onClose: () => void;
}) {
  const forecast = item.forecast;
  const [moveDate, setMoveDate] = useState(item.date);
  const [description, setDescription] = useState(forecast?.description ?? "");
  const [amount, setAmount] = useState(String(forecast?.fullAmount ?? Math.round(Math.abs(item.amount))));
  const [expectedDate, setExpectedDate] = useState(forecast?.expectedDate ?? "");
  const [margin, setMargin] = useState(forecast?.marginPct != null ? String(forecast.marginPct * 100) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<void>, change: Change) {
    setBusy(true);
    setError(null);
    try {
      await action();
      onDone(change);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const isSales = item.source === "sales_forecast";
  const forecastApi = `/api/forecast/${isSales ? "sales" : "purchase"}/${item.refId}`;
  const isDerived = item.source === "tax" || item.source === "material";

  async function saveForecast() {
    const marginFields = isSales ? { expected_margin_pct: margin === "" ? null : Number(margin) / 100 } : {};
    const shared = { description, amount: Number(amount), ...marginFields };
    const future =
      Boolean(forecast?.recurringGroupId) &&
      confirm("Apply the description/amount change to all remaining future occurrences too? (The date changes for this one only.)");
    if (future) {
      await send(`${forecastApi}?scope=single`, "PATCH", { expected_date: expectedDate });
      await send(`${forecastApi}?scope=future`, "PATCH", shared);
    } else {
      await send(`${forecastApi}?scope=single`, "PATCH", { ...shared, expected_date: expectedDate });
    }
  }

  function setStatus(status: "matched" | "dropped", message: string) {
    run(() => send(forecastApi, "PATCH", { status }), {
      message,
      undo: () => send(forecastApi, "PATCH", { status: "forecast" }),
    });
  }

  function remove() {
    const series = Boolean(forecast?.recurringGroupId);
    if (!confirm(`Delete "${forecast?.description}"? This cannot be undone.`)) return;
    const scope = series && confirm("Also delete all remaining future occurrences in this series?") ? "future" : "single";
    run(() => send(`${forecastApi}?scope=${scope}`, "DELETE"), { message: "Forecast deleted" });
  }

  function setSupplierPaid(paid: boolean) {
    const url = `/api/supplier-invoices/${item.refId}`;
    run(() => send(url, "PATCH", { manual_paid: paid }), {
      message: paid ? "Marked as paid" : "Marked as unpaid",
      undo: () => send(url, "PATCH", { manual_paid: paid ? null : true }),
    });
  }

  // Customer cash timing is precomputed (cash_events), so rebuild it straight away.
  function setCustomerPaid(paid: boolean) {
    const apply = async (value: boolean | null) => {
      await send(`/api/customer-invoices/${item.refId}`, "PATCH", { manual_paid: value });
      await send("/api/factoring/recompute", "GET");
    };
    run(() => apply(paid), {
      message: paid ? "Invoice marked as paid" : "Invoice marked as unpaid",
      undo: () => apply(paid ? null : true),
    });
  }

  function setDerivedAmount(value: number | null, message: string) {
    const previous = item.isOverridden ? Math.abs(item.amount) : null;
    const patch = (v: number | null) => send("/api/forecast/derived-overrides", "PATCH", { key: item.refId, amount: v });
    run(() => patch(value), { message, undo: () => patch(previous) });
  }

  return (
    <Modal title={item.title} onClose={onClose}>
      <p className="text-lg font-semibold tabular-nums">
        {item.side === "out" ? "Pay" : "Receive"} {formatSEK(Math.abs(item.amount))} SEK
      </p>
      <p className="text-zinc-500">{item.detail}</p>
      <p className="mb-3 text-zinc-500">
        {item.date}
        {isMoved(item) && ` (moved from ${item.defaultDate})`}
        {item.status !== "open" && ` · ${item.status}`}
      </p>

      {canMove && (
        <div className="mb-4">
          <label className="mb-1 block font-medium" htmlFor="move-date">
            {item.side === "out" ? "Planned payment date" : "Expected receipt date"}
          </label>
          <div className="flex flex-wrap gap-2">
            <input id="move-date" type="date" className="border rounded px-2 py-1" value={moveDate} onChange={(e) => setMoveDate(e.target.value)} />
            <button
              type="button"
              className={SECONDARY}
              disabled={busy || !moveDate || moveDate === item.date}
              onClick={async () => {
                setBusy(true);
                await onMove(item, moveDate);
                onClose();
              }}
            >
              Move
            </button>
            {item.moveKey && isMoved(item) && (
              <button
                type="button"
                className={SECONDARY}
                disabled={busy}
                onClick={() =>
                  run(() => send("/api/calendar/planned-date", "PATCH", { key: item.moveKey, date: null }), {
                    message: `Back to ${item.defaultDate}`,
                  })
                }
              >
                Reset to {item.defaultDate}
              </button>
            )}
          </div>
          {isSales && <p className="mt-1 text-xs text-zinc-500">Moves the whole sale: both the 70% and the 30% receipt.</p>}
          {item.moveKey && <p className="mt-1 text-xs text-zinc-500">Only changes the plan here. Fortnox keeps its own date.</p>}
        </div>
      )}

      {!canMove && item.moveKey && !plannedDatesAvailable && (
        <p className="mb-3 text-amber-600">Run migration 0027 in Supabase to move invoice payments.</p>
      )}

      {item.source === "supplier" && (
        <button type="button" className={PRIMARY} disabled={busy} onClick={() => setSupplierPaid(item.status !== "paid")}>
          {item.status === "paid" ? "Mark unpaid" : "Mark paid"}
        </button>
      )}

      {item.source === "customer" && item.part === "70%" && (
        <p className="text-zinc-500">The factoring company&apos;s 70% follows the invoice date and cannot be moved.</p>
      )}
      {item.source === "customer" && item.part !== "70%" && (
        <>
          {item.status !== "paid" && (
            <button type="button" className={PRIMARY} disabled={busy} onClick={() => setCustomerPaid(true)}>
              Mark invoice paid
            </button>
          )}
          {item.status === "paid" && item.manualPaid && (
            <button type="button" className={SECONDARY} disabled={busy} onClick={() => setCustomerPaid(false)}>
              Undo mark paid
            </button>
          )}
          {item.status === "paid" && !item.manualPaid && <p className="text-zinc-500">Paid according to Fortnox.</p>}
        </>
      )}

      {forecast && (
        <form
          className="flex flex-col gap-2 border-t pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            run(saveForecast, { message: "Forecast saved" });
          }}
        >
          <label>
            Description
            <input className={INPUT} value={description} onChange={(e) => setDescription(e.target.value)} required />
          </label>
          <label>
            {isSales ? "Full sale amount incl VAT (SEK)" : "Amount (SEK)"}
            <input className={INPUT} type="number" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} required />
          </label>
          <label>
            {isSales ? "Expected invoice date" : "Payment date"}
            <input className={INPUT} type="date" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} required />
          </label>
          {isSales && (
            <label>
              Expected margin %
              <input className={INPUT} type="number" step="0.1" value={margin} onChange={(e) => setMargin(e.target.value)} />
            </label>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            <button type="submit" className={PRIMARY} disabled={busy}>
              Save
            </button>
            <button
              type="button"
              className={SECONDARY}
              disabled={busy}
              onClick={() => setStatus("matched", isSales ? "Forecast matched" : "Marked as paid")}
            >
              {isSales ? "Match (invoiced)" : "Mark paid"}
            </button>
            <button type="button" className={SECONDARY} disabled={busy} onClick={() => setStatus("dropped", "Forecast dropped")}>
              Drop
            </button>
            <button type="button" className={`${SECONDARY} text-red-600`} disabled={busy} onClick={remove}>
              Delete
            </button>
          </div>
        </form>
      )}

      {isDerived && (
        <div className="flex flex-col gap-2 border-t pt-3">
          <p className="text-xs text-zinc-500">Calculated from the sales forecast. Enter the real amount when you know it.</p>
          <label>
            Amount (SEK)
            <input className={INPUT} type="number" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={PRIMARY} disabled={busy || amount === ""} onClick={() => setDerivedAmount(Number(amount), "Amount updated")}>
              Save
            </button>
            <button type="button" className={SECONDARY} disabled={busy} onClick={() => setDerivedAmount(0, "Marked as paid")}>
              Mark paid
            </button>
            {item.isOverridden && (
              <button type="button" className={SECONDARY} disabled={busy} onClick={() => setDerivedAmount(null, "Back to the estimate")}>
                Reset to estimate
              </button>
            )}
          </div>
        </div>
      )}

      {error && <p className="mt-3 text-red-600">{error}</p>}
      {busy && <p className="mt-3 text-zinc-500">Working…</p>}
    </Modal>
  );
}
