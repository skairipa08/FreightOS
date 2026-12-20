const ISO3_TO_ISO2: Readonly<Record<string, string>> = {
  TUR: 'TR',
  BGR: 'BG',
  ROU: 'RO',
  GRC: 'GR',
  HUN: 'HU',
  AUT: 'AT',
  DEU: 'DE',
  ITA: 'IT',
  FRA: 'FR',
  CHE: 'CH',
  NLD: 'NL',
  BEL: 'BE',
  LUX: 'LU',
  POL: 'PL',
  CZE: 'CZ',
  SVK: 'SK',
  SVN: 'SI',
  HRV: 'HR',
  SRB: 'RS',
  BIH: 'BA',
  MKD: 'MK',
  MNE: 'ME',
  ALB: 'AL',
  ESP: 'ES',
  PRT: 'PT',
  GBR: 'GB',
  IRL: 'IE',
  DNK: 'DK',
  SWE: 'SE',
  NOR: 'NO',
  FIN: 'FI',
  EST: 'EE',
  LVA: 'LV',
  LTU: 'LT',
  UKR: 'UA',
  MDA: 'MD',
  GEO: 'GE',
  AZE: 'AZ',
  ARM: 'AM',
};

/**
 * Normalizes ISO 3166-1 alpha-3 (used by HERE Routing v8, e.g. TUR, AUT, SVN, SVK, SRB)
 * or alpha-2 country codes to uppercase ISO 3166-1 alpha-2.
 * Never truncates unknown alpha-3 codes blindly with `.slice(0, 2)` because e.g. TUR -> TU is invalid.
 */
export function normalizeCountryCodeToIso2(
  code: string | null | undefined,
  fallback = 'XX',
): string {
  const normalizedFallback = fallback.trim().toUpperCase().slice(0, 2) || 'XX';
  if (!code) return normalizedFallback;
  const trimmed = code.trim().toUpperCase();
  if (trimmed.length === 2 && /^[A-Z]{2}$/.test(trimmed)) return trimmed;
  if (trimmed.length === 3) return ISO3_TO_ISO2[trimmed] ?? normalizedFallback;
  return normalizedFallback;
}
