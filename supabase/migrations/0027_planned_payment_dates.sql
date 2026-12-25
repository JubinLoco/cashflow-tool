-- When we INTEND to pay (or expect to be paid), where that differs from the date the source
-- data implies. Fortnox keeps the actual due date; this only moves the payment in the
-- cashflow tool. Kept in its own table because cash_events is wiped on every recompute and
-- the Fortnox sync overwrites invoice rows.
--
-- key:  supplier:<fortnox_doc_number>          a supplier invoice
--       customer:<fortnox_doc_number>:<b|c>    a customer's payment (30% tranche / direct)
--       derived:<derived flow key>             a calculated tax or material cost payment
-- Forecast rows need no entry here: moving one edits its expected_date.
create table planned_payment_dates (
  key text primary key,
  planned_date date not null,
  updated_at timestamptz default now()
);

alter table planned_payment_dates enable row level security;
create policy "authenticated read/write" on planned_payment_dates for all to authenticated using (true) with check (true);
