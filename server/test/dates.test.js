import assert from "node:assert";
import { test } from "node:test";
import { aggregateDaily } from "../normalizers/index.js";

const days = (...dates) =>
  aggregateDaily(dates.map((date) => ({ date, upiAmount: 1, cashAmount: 1 }))).map((d) => d.date);

test("DD/MM/YYYY days come out in calendar order", () => {
  assert.deepStrictEqual(days("02/01/2026", "01/02/2026", "31-12-2025", "5/1/2026"), [
    "2025-12-31", "2026-01-02", "2026-01-05", "2026-02-01",
  ]);
});

test("ISO dates still work, and one day is one row however it is written", () => {
  assert.deepStrictEqual(days("2026-01-05", "05/01/2026", "2026-01-05T10:30:00Z"), ["2026-01-05"]);
});

test("a date that cannot be put in order is refused, not guessed", () => {
  for (const bad of ["01/25/2026", "05 Jan 2026", "31/02/2026", "yesterday"])
    assert.throws(() => days(bad), { status: 400 }, bad);
});
