function localIso(value: Date, timeZone: string) {
  const date = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const parts = Object.fromEntries(date.formatToParts(value).map(({ type, value }) => [type, value]));
  return parts.year + '-' + parts.month + '-' + parts.day + 'T' + parts.hour + ':' + parts.minute;
}

export function organizationLocalTime(value: string, timeZone: string) {
  return localIso(new Date(value), timeZone);
}

export function organizationInstant(value: string, timeZone: string) {
  // Probe offsets on both sides of the date so a DST gap or repeated local minute is distinguishable.
  const local = Date.parse(value + 'Z');
  if (!Number.isFinite(local)) return null;
  const day = 86_400_000;
  const matches = new Set<number>();
  for (const delta of [-day, 0, day]) {
    const probe = local + delta;
    const offset = Date.parse(localIso(new Date(probe), timeZone) + 'Z') - probe;
    const candidate = local - offset;
    if (localIso(new Date(candidate), timeZone) === value) matches.add(candidate);
  }
  return matches.size === 1 ? new Date([...matches][0]).toISOString() : null;
}

export function formatOperationTime(value: string, locale: string, timeZone: string) {
  return new Intl.DateTimeFormat(locale, locale === 'tr'
    ? { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }
    : { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(value));
}
