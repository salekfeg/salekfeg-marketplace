const pounds = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "GBP",
});

// Prices are stored as a whole number of pence, so 850 becomes "£8.50".
export function formatPence(pence: number): string {
  return pounds.format(pence / 100);
}

// Sample records are named with "(demo)" at the end, so they are never mistaken for real ones.
export function isDemoName(name: string): boolean {
  return /\(demo\)\s*$/i.test(name);
}