/** Shared formatting helpers (Ukrainian-first). No components here. */

export function formatEventDate(iso: string): string {
  return new Intl.DateTimeFormat("uk-UA", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function formatPrice(price: number): string {
  if (price === 0) return "Безкоштовно";
  return `${new Intl.NumberFormat("uk-UA").format(price)} ₴`;
}

/** Date-only input (yyyy-mm-dd) → start of local day as full ISO with offset. */
export function startOfDayIso(dateOnly: string): string {
  const [y, m, d] = dateOnly.split("-").map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0).toISOString();
}

/** Date-only input (yyyy-mm-dd) → end of local day as full ISO with offset. */
export function endOfDayIso(dateOnly: string): string {
  const [y, m, d] = dateOnly.split("-").map(Number);
  return new Date(y, m - 1, d, 23, 59, 59, 999).toISOString();
}
