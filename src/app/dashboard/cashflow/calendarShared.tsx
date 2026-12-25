import { CATEGORY_STYLES } from "@/lib/calendar/categories";
import type { PaymentItem } from "@/lib/dashboard/paymentItems";
import { formatSEK } from "@/lib/format";

export function addDays(date: string, days: number): string {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

export function mondayOf(date: string): string {
  return addDays(date, -((new Date(date).getUTCDay() + 6) % 7));
}

export function dayLabel(date: string): string {
  return new Date(date).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

export async function send(url: string, method: string, body?: unknown): Promise<void> {
  const res = await fetch(url, {
    method,
    ...(body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error ?? `Request failed (${res.status})`);
  }
}

export function isMoved(item: PaymentItem): boolean {
  return item.date !== item.defaultDate;
}

export function chipStyle(item: PaymentItem): React.CSSProperties {
  const style = CATEGORY_STYLES[item.category];
  const base: React.CSSProperties = item.isForecast
    ? { background: style.light.bg, color: style.light.fg, border: `2px dotted ${style.light.border}` }
    : item.status === "paid"
      ? { background: "transparent", border: `2px solid ${style.light.border}` }
      : { background: style.solid.bg, color: style.solid.fg, border: `2px solid ${style.solid.bg}` };
  return item.status === "overdue" ? { ...base, outline: "2px solid #dc2626", outlineOffset: 1 } : base;
}

export function Chip({
  item,
  draggable,
  onClick,
  onDragStart,
}: {
  item: PaymentItem;
  draggable?: boolean;
  onClick: () => void;
  onDragStart?: (e: React.DragEvent) => void;
}) {
  const flags = [item.status === "paid" ? "✓" : "", item.status === "overdue" ? "!" : "", isMoved(item) ? "↔" : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <button
      type="button"
      draggable={draggable}
      onDragStart={onDragStart}
      onClick={onClick}
      title={`${item.title}\n${formatSEK(item.amount)} SEK\n${item.detail}${isMoved(item) ? `\nMoved from ${item.defaultDate}` : ""}`}
      style={chipStyle(item)}
      className={`block w-full text-left rounded-md px-1.5 py-1 text-xs leading-tight ${draggable ? "cursor-grab" : "cursor-pointer"}`}
    >
      <span className="block truncate">
        {flags && <span className="mr-1 font-semibold">{flags}</span>}
        {item.title}
      </span>
      <span className="flex justify-between gap-1">
        <span className="font-semibold tabular-nums">{formatSEK(Math.abs(item.amount))}</span>
        {item.part && <span>{item.part}</span>}
      </span>
    </button>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4 pt-24"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-md rounded-lg border bg-background p-4 text-sm text-foreground">
        <div className="mb-3 flex items-start justify-between gap-3">
          <h3 className="text-base font-semibold">{title}</h3>
          <button type="button" onClick={onClose} autoFocus className="underline">
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
