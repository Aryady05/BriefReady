import "server-only";

interface Bucket {
  minute: number;
  day: number;
  minuteCount: number;
  dayCount: number;
}

export function createIpThrottle() {
  const buckets = new Map<string, Bucket>();
  return (ip: string, now = Date.now()) => {
    function limit(name: string, fallback: number) {
      const value = process.env[name]?.trim();
      if (!value) return fallback;
      const number = Number(value);
      if (!Number.isSafeInteger(number) || number < 1)
        throw new Error(`${name} must be a positive integer.`);
      return number;
    }
    const minuteLimit = limit("ANALYZE_RATE_LIMIT_MINUTE", 5);
    const dayLimit = limit("ANALYZE_RATE_LIMIT_DAY", 30);
    const minute = Math.floor(now / 60_000);
    const day = Math.floor(now / 86_400_000);
    for (const [address, entry] of buckets)
      if (entry.day !== day) buckets.delete(address);
    const bucket = buckets.get(ip) ?? {
      minute,
      day,
      minuteCount: 0,
      dayCount: 0,
    };
    if (bucket.minute !== minute) {
      bucket.minute = minute;
      bucket.minuteCount = 0;
    }
    if (bucket.day !== day) {
      bucket.day = day;
      bucket.dayCount = 0;
    }
    const daily = bucket.dayCount >= dayLimit;
    if (daily || bucket.minuteCount >= minuteLimit) {
      return {
        allowed: false,
        daily,
        retryAfter: Math.ceil(
          ((daily ? (day + 1) * 86_400_000 : (minute + 1) * 60_000) - now) /
            1000,
        ),
      };
    }
    bucket.minuteCount++;
    bucket.dayCount++;
    buckets.set(ip, bucket);
    return { allowed: true, daily: false, retryAfter: 0 };
  };
}

export const throttleIp = createIpThrottle();
