// features/adhkar/prayerTimes.ts
// ─────────────────────────────────────────────────────────────────────────────
// Local prayer-time calculation (no network, no paid service) for the
// morning/evening adhkar badge + reminders. Egyptian General Authority
// method (Fajr 19.5°, Isha 17.5°), Shafi'i Asr (shadow factor 1), computed
// for Damietta — Ashraf's city. Pure math, shared by page, home badge and
// the reminder sync.
// ─────────────────────────────────────────────────────────────────────────────

export const DAMIETTA = { lat: 31.4175, lng: 31.8144 };

const FAJR_ANGLE = 19.5;
const ASR_SHADOW_FACTOR = 1; // Shafi'i

const rad = (deg: number) => (deg * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

function julianDay(year: number, month: number, day: number): number {
  if (month <= 2) {
    year -= 1;
    month += 12;
  }
  const a = Math.floor(year / 100);
  const b = 2 - a + Math.floor(a / 4);
  return (
    Math.floor(365.25 * (year + 4716)) +
    Math.floor(30.6001 * (month + 1)) +
    day +
    b -
    1524.5
  );
}

/** Sun declination (deg) and equation of time (hours) for a Julian day. */
function sunPosition(jd: number): { declination: number; equationOfTime: number } {
  const d = jd - 2451545.0;
  const g = rad(((357.529 + 0.98560028 * d) % 360 + 360) % 360);
  const q = ((280.459 + 0.98564736 * d) % 360 + 360) % 360;
  const l = rad(((q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) % 360 + 360) % 360);
  const e = rad(23.439 - 0.00000036 * d);
  const ra = ((deg(Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l))) / 15) % 24 + 24) % 24;
  const declination = deg(Math.asin(Math.sin(e) * Math.sin(l)));
  let eqt = q / 15 - ra;
  if (eqt > 12) eqt -= 24;
  if (eqt < -12) eqt += 24;
  return { declination, equationOfTime: eqt };
}

/** UTC offset (hours) of Africa/Cairo on a given date, DST-aware. */
function cairoOffsetHours(date: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Cairo",
    timeZoneName: "shortOffset",
  }).formatToParts(date);
  const name = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT+2";
  const match = name.match(/GMT([+-]\d+)(?::(\d+))?/);
  if (!match) return 2;
  const sign = match[1].startsWith("-") ? -1 : 1;
  return parseInt(match[1], 10) + sign * (parseInt(match[2] ?? "0", 10) / 60);
}

export interface PrayerTimes {
  fajr: Date;
  asr: Date;
}

/** Fajr and Asr instants for a Cairo calendar date (YYYY-MM-DD parts). */
export function prayerTimesFor(
  year: number,
  month: number,
  day: number,
  lat = DAMIETTA.lat,
  lng = DAMIETTA.lng
): PrayerTimes {
  const jd = julianDay(year, month, day) - lng / (15 * 24);
  const { declination, equationOfTime } = sunPosition(jd);
  const noon = 12 - equationOfTime; // solar noon, local apparent time base

  const hourAngle = (altitudeDeg: number): number => {
    const cosH =
      (Math.sin(rad(altitudeDeg)) - Math.sin(rad(lat)) * Math.sin(rad(declination))) /
      (Math.cos(rad(lat)) * Math.cos(rad(declination)));
    return deg(Math.acos(Math.min(1, Math.max(-1, cosH)))) / 15;
  };

  const fajrHours = noon - hourAngle(-FAJR_ANGLE);
  const asrAltitude = deg(
    Math.atan(1 / (ASR_SHADOW_FACTOR + Math.tan(rad(Math.abs(lat - declination)))))
  );
  const asrHours = noon + hourAngle(asrAltitude);

  // Convert local apparent hours to real instants: clock time in Cairo =
  // apparent time - lng/15 + tzOffset.
  const offset = cairoOffsetHours(new Date(Date.UTC(year, month - 1, day, 12)));
  const toInstant = (hours: number) => {
    const clockHours = hours - lng / 15 + offset;
    return new Date(Date.UTC(year, month - 1, day) + (clockHours - offset) * 3600_000);
  };

  return { fajr: toInstant(fajrHours), asr: toInstant(asrHours) };
}

export type AdhkarPeriod = "morning" | "evening";

export interface CurrentPeriod {
  period: AdhkarPeriod;
  /** Cairo date (YYYY-MM-DD) the period belongs to. */
  dateKey: string;
  fajr: Date;
  asr: Date;
}

function cairoDateParts(now: Date): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (t: string) => parseInt(parts.find((p) => p.type === t)?.value ?? "0", 10);
  return { year: get("year"), month: get("month"), day: get("day") };
}

const keyOf = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/**
 * Which adhkar period we are in: morning from Fajr until Asr, evening from
 * Asr until the next Fajr (so after midnight it still belongs to yesterday).
 */
export function currentAdhkarPeriod(now = new Date()): CurrentPeriod {
  const { year, month, day } = cairoDateParts(now);
  const today = prayerTimesFor(year, month, day);

  if (now >= today.asr) {
    return { period: "evening", dateKey: keyOf(year, month, day), ...today };
  }
  if (now >= today.fajr) {
    return { period: "morning", dateKey: keyOf(year, month, day), ...today };
  }
  const yesterday = new Date(Date.UTC(year, month - 1, day - 1));
  const y = {
    year: yesterday.getUTCFullYear(),
    month: yesterday.getUTCMonth() + 1,
    day: yesterday.getUTCDate(),
  };
  const yTimes = prayerTimesFor(y.year, y.month, y.day);
  return { period: "evening", dateKey: keyOf(y.year, y.month, y.day), ...yTimes };
}

/** Fajr/Asr for the next `days` Cairo dates starting today (for reminders). */
export function upcomingPrayerTimes(days: number, now = new Date()) {
  const { year, month, day } = cairoDateParts(now);
  const out: Array<{ dateKey: string; fajr: Date; asr: Date }> = [];
  for (let i = 0; i < days; i += 1) {
    const d = new Date(Date.UTC(year, month - 1, day + i));
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    const dd = d.getUTCDate();
    out.push({ dateKey: keyOf(y, m, dd), ...prayerTimesFor(y, m, dd) });
  }
  return out;
}
