const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function isValidTimeZone(timeZone: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

const fieldsFormat = (timeZone: string) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  });

// Local wall-clock time in `timeZone` minus UTC at that instant, in ms (positive east of UTC).
function offsetAt(instantMs: number, timeZone: string) {
  const parts = Object.fromEntries(
    fieldsFormat(timeZone)
      .formatToParts(new Date(instantMs))
      .map((part) => [part.type, Number(part.value)]),
  );
  const asUtc = Date.UTC(
    parts.year!,
    parts.month! - 1,
    parts.day!,
    parts.hour!,
    parts.minute!,
    parts.second!,
  );
  return asUtc - Math.floor(instantMs / 1000) * 1000;
}

const pad = (n: number) => String(n).padStart(2, "0");

// The local calendar date (YYYY-MM-DD) in `timeZone` at the given instant.
export function localDate(instantMs: number, timeZone: string) {
  const shifted = new Date(instantMs + offsetAt(instantMs, timeZone));
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
}

// A calendar date shifted by whole days (pure date arithmetic, so DST never matters).
export function addDays(date: string, days: number) {
  const shifted = new Date(Date.parse(`${date}T00:00:00Z`) + days * MS_PER_DAY);
  return shifted.toISOString().slice(0, 10);
}

// The UTC instant at which the given local calendar date starts in `timeZone`, honouring the
// offset in effect on that date (so ranges that cross a DST change stay correct).
export function startOfLocalDay(date: string, timeZone: string) {
  const wallClockAsUtc = Date.parse(`${date}T00:00:00Z`);
  const first = wallClockAsUtc - offsetAt(wallClockAsUtc, timeZone);
  return wallClockAsUtc - offsetAt(first, timeZone);
}
