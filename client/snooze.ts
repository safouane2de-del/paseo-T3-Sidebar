// Agent metadata is shared by every Paseo client connected to the owning host.
export const snoozeKey = "thread-inbox.snoozeUntil";

export function snoozeDeadline(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value)
    && value > 0 && value <= 8.64e15 ? value : null;
}

export function snoozeState(value: unknown, now: number): "snoozed" | "due" | null {
  const until = snoozeDeadline(value);
  return until === null ? null : until > now ? "snoozed" : "due";
}

export function localDateTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate())
    + " " + pad(date.getHours()) + ":" + pad(date.getMinutes());
}

export function parseFutureLocalDateTime(input: string, now: number): number | null {
  const parts = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(input.trim());
  if (!parts) return null;
  const [year, month, day, hour, minute] = parts.slice(1).map(Number);
  const date = new Date(year, month - 1, day, hour, minute);
  return localDateTime(date) === input.trim() && date.getTime() > now ? date.getTime() : null;
}

export function tomorrowAtNine(now: number): number {
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(9, 0, 0, 0);
  return tomorrow.getTime();
}
