// Shared helpers + format registry for transaction-history uploads.
import { UploadError } from "./errors.js";

export { UploadError };

export const MAX_UPLOAD_ROWS = 100000;

const REQUIRED_FIELDS = ["date", "upiAmount", "cashAmount"];

function toNumber(value, field) {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new UploadError(400, `Invalid number for "${field}": ${JSON.stringify(value)}`);
  return n;
}

// Rows are sorted by this text, so every date becomes YYYY-MM-DD. Numeric dates
// are day first, as in the Google Pay normalizer.
function toIsoDay(value) {
  const text = String(value).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})(?!\d)/.exec(text);
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
  const iso = m ? m[0] : dmy && `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  const day = new Date(`${iso}T00:00:00Z`);
  if (!iso || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== iso) {
    throw new UploadError(400, `Unrecognised date ${JSON.stringify(value)}. Use YYYY-MM-DD or DD/MM/YYYY.`);
  }
  return iso;
}

// Validates one already-normalized daily row and fills defaults.
export function validateDailyRow(row) {
  for (const field of REQUIRED_FIELDS) {
    if ((row?.[field] ?? "") === "") {
      throw new UploadError(400, `Missing required field "${field}"`);
    }
  }
  const upiAmount = Math.max(0, toNumber(row.upiAmount, "upiAmount"));
  const cashAmount = Math.max(0, toNumber(row.cashAmount, "cashAmount"));
  return {
    date: toIsoDay(row.date),
    upiAmount,
    cashAmount,
    totalAmount: upiAmount + cashAmount,
    upiTxnCount: Math.max(0, Math.round(toNumber(row.upiTxnCount ?? 0, "upiTxnCount"))),
    cashTxnCount: Math.max(0, Math.round(toNumber(row.cashTxnCount ?? 0, "cashTxnCount"))),
  };
}

// Merge normalized rows into one record per calendar day (an export may
// contain multiple entries for the same day). Output is sorted by date so
// trend/bad-patch features behave like generated data.
export function aggregateDaily(rows) {
  const byDate = new Map();
  for (const raw of rows.slice(0, MAX_UPLOAD_ROWS)) {
    const row = validateDailyRow(raw);
    const existing = byDate.get(row.date);
    if (existing) {
      existing.upiAmount += row.upiAmount;
      existing.cashAmount += row.cashAmount;
      existing.totalAmount += row.totalAmount;
      existing.upiTxnCount += row.upiTxnCount;
      existing.cashTxnCount += row.cashTxnCount;
    } else {
      byDate.set(row.date, row);
    }
  }
  if (byDate.size === 0) throw new UploadError(400, "Upload contained no usable transactions");
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

// Canonical KiranaLens daily-aggregate CSV — our own documented column set,
// also the output shape every vendor normalizer must produce.
const dailyCsv = {
  name: "kiranalens-daily",
  description: "KiranaLens canonical daily aggregates (date, upiAmount, cashAmount, upiTxnCount, cashTxnCount)",
  matches(headers) {
    const lower = headers.map((h) => h.trim().toLowerCase());
    return ["date", "upiamount", "cashamount"].every((c) => lower.includes(c));
  },
  normalize(rows) {
    return rows.map((r) => ({
      date: r.date,
      upiAmount: r.upiAmount,
      cashAmount: r.cashAmount,
      upiTxnCount: r.upiTxnCount ?? 0,
      cashTxnCount: r.cashTxnCount ?? 0,
    }));
  },
};

// Vendor normalizers are registered here as they gain real column mappings.
export const NORMALIZERS = [dailyCsv];

// Route parsed CSV rows to the right normalizer based on header names.
export function normalizeRows(headers, rows) {
  const match = NORMALIZERS.find((n) => n.matches(headers));
  if (!match) {
    throw new UploadError(
      415,
      `Unsupported CSV format (headers: ${headers.join(", ")}). Supported: ` +
        NORMALIZERS.map((n) => n.name).join(", ") +
        ". PhonePe/GPay statement import is not wired yet — paste a sample export to add it."
    );
  }
  return aggregateDaily(match.normalize(rows));
}
