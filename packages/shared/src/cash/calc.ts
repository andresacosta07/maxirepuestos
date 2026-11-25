/** Shop days are Bogotá calendar days ("2026-11-24"); Colombia has no daylight saving time (always UTC-5). */
const BOGOTA_OFFSET_MS = 5 * 3600_000;

export const bogotaDay = (date: Date | string): string => new Date(new Date(date).getTime() - BOGOTA_OFFSET_MS).toISOString().slice(0, 10);

export function addDays(day: string, amount: number): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

/** On Saturdays the lunch is for the salesperson and the mechanic. */
export const isSaturday = (day: string): boolean => new Date(`${day}T12:00:00.000Z`).getUTCDay() === 6;

/** Every day from `from` to `to`, both included (empty when `from` is after `to`). */
export function daysBetween(from: string, to: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= to && days.length < 3660; day = addDays(day, 1)) days.push(day);
  return days;
}

/** What one account did in a day. `out` is positive (what left). */
export interface AccountFlow {
  openingBalance: number;
  /** Sale payments and credit payments received. */
  salesIn: number;
  /** Money that came in by other means (a transfer in, a positive discrepancy…). */
  otherIn: number;
  out: number;
}

/** What the books say the account should hold at the end of the day. */
export const expectedBalance = (flow: AccountFlow): number => flow.openingBalance + flow.salesIn + flow.otherIn - flow.out;

/** counted - expected: negative = money is missing, positive = there is extra. */
export const discrepancyOf = (expected: number, counted: number): number => counted - expected;

/** The lunch the shop pays: the salesperson's every day, the mechanic's too on Saturdays. */
export const lunchCount = (day: string, options: { seller: boolean; mechanic: boolean }): number =>
  (options.seller ? 1 : 0) + (options.mechanic && isSaturday(day) ? 1 : 0);
