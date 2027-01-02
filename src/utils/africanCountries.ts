export interface CountryCurrencyInfo {
  code: string;
  name: string;
  currency: string;
  symbol: string;
  /** Approximate units of local currency equal to 1 ZMW (display estimate). */
  ratePerZmw: number;
  dialCode: string;
  region: 'africa' | 'international';
  timezones?: string[];
}

export const AFRICAN_AND_GLOBAL_COUNTRIES: CountryCurrencyInfo[] = [
  // Zambia first (home market: Mobile Money + Visa/Mastercard)
  { code: 'ZM', name: 'Zambia', currency: 'ZMW', symbol: 'K', ratePerZmw: 1, dialCode: '+260', region: 'africa', timezones: ['Africa/Lusaka'] },
  // All other African nations (alphabetical)
  { code: 'DZ', name: 'Algeria', currency: 'DZD', symbol: 'DA', ratePerZmw: 5.1, dialCode: '+213', region: 'africa', timezones: ['Africa/Algiers'] },
  { code: 'AO', name: 'Angola', currency: 'AOA', symbol: 'Kz', ratePerZmw: 34.5, dialCode: '+244', region: 'africa', timezones: ['Africa/Luanda'] },
  { code: 'BJ', name: 'Benin', currency: 'XOF', symbol: 'CFA', ratePerZmw: 23.0, dialCode: '+229', region: 'africa', timezones: ['Africa/Porto-Novo'] },
  { code: 'BW', name: 'Botswana', currency: 'BWP', symbol: 'P', ratePerZmw: 0.52, dialCode: '+267', region: 'africa', timezones: ['Africa/Gaborone'] },
  { code: 'BF', name: 'Burkina Faso', currency: 'XOF', symbol: 'CFA', ratePerZmw: 23.0, dialCode: '+226', region: 'africa', timezones: ['Africa/Ouagadougou'] },
  { code: 'BI', name: 'Burundi', currency: 'BIF', symbol: 'FBu', ratePerZmw: 109.0, dialCode: '+257', region: 'africa', timezones: ['Africa/Bujumbura'] },
  { code: 'CV', name: 'Cabo Verde', currency: 'CVE', symbol: 'Esc', ratePerZmw: 3.85, dialCode: '+238', region: 'africa', timezones: ['Atlantic/Cape_Verde'] },
  { code: 'CM', name: 'Cameroon', currency: 'XAF', symbol: 'FCFA', ratePerZmw: 23.0, dialCode: '+237', region: 'africa', timezones: ['Africa/Douala'] },
  { code: 'CF', name: 'Central African Republic', currency: 'XAF', symbol: 'FCFA', ratePerZmw: 23.0, dialCode: '+236', region: 'africa', timezones: ['Africa/Bangui'] },
  { code: 'TD', name: 'Chad', currency: 'XAF', symbol: 'FCFA', ratePerZmw: 23.0, dialCode: '+235', region: 'africa', timezones: ['Africa/Ndjamena'] },
  { code: 'KM', name: 'Comoros', currency: 'KMF', symbol: 'CF', ratePerZmw: 17.2, dialCode: '+269', region: 'africa', timezones: ['Indian/Comoro'] },
  { code: 'CG', name: 'Congo (Republic)', currency: 'XAF', symbol: 'FCFA', ratePerZmw: 23.0, dialCode: '+242', region: 'africa', timezones: ['Africa/Brazzaville'] },
  { code: 'CD', name: 'Congo (DRC)', currency: 'CDF', symbol: 'FC', ratePerZmw: 107.0, dialCode: '+243', region: 'africa', timezones: ['Africa/Kinshasa', 'Africa/Lubumbashi'] },
  { code: 'CI', name: "Cote d'Ivoire", currency: 'XOF', symbol: 'CFA', ratePerZmw: 23.0, dialCode: '+225', region: 'africa', timezones: ['Africa/Abidjan'] },
  { code: 'DJ', name: 'Djibouti', currency: 'DJF', symbol: 'Fdj', ratePerZmw: 6.75, dialCode: '+253', region: 'africa', timezones: ['Africa/Djibouti'] },
  { code: 'EG', name: 'Egypt', currency: 'EGP', symbol: 'E£', ratePerZmw: 1.85, dialCode: '+20', region: 'africa', timezones: ['Africa/Cairo'] },
  { code: 'GQ', name: 'Equatorial Guinea', currency: 'XAF', symbol: 'FCFA', ratePerZmw: 23.0, dialCode: '+240', region: 'africa', timezones: ['Africa/Malabo'] },
  { code: 'ER', name: 'Eritrea', currency: 'ERN', symbol: 'Nfk', ratePerZmw: 0.57, dialCode: '+291', region: 'africa', timezones: ['Africa/Asmara'] },
  { code: 'SZ', name: 'Eswatini', currency: 'SZL', symbol: 'E', ratePerZmw: 0.69, dialCode: '+268', region: 'africa', timezones: ['Africa/Mbabane'] },
  { code: 'ET', name: 'Ethiopia', currency: 'ETB', symbol: 'Br', ratePerZmw: 4.6, dialCode: '+251', region: 'africa', timezones: ['Africa/Addis_Ababa'] },
  { code: 'GA', name: 'Gabon', currency: 'XAF', symbol: 'FCFA', ratePerZmw: 23.0, dialCode: '+241', region: 'africa', timezones: ['Africa/Libreville'] },
  { code: 'GM', name: 'Gambia', currency: 'GMD', symbol: 'D', ratePerZmw: 2.65, dialCode: '+220', region: 'africa', timezones: ['Africa/Banjul'] },
  { code: 'GH', name: 'Ghana', currency: 'GHS', symbol: 'GH₵', ratePerZmw: 0.58, dialCode: '+233', region: 'africa', timezones: ['Africa/Accra'] },
  { code: 'GN', name: 'Guinea', currency: 'GNF', symbol: 'FG', ratePerZmw: 325.0, dialCode: '+224', region: 'africa', timezones: ['Africa/Conakry'] },
  { code: 'GW', name: 'Guinea-Bissau', currency: 'XOF', symbol: 'CFA', ratePerZmw: 23.0, dialCode: '+245', region: 'africa', timezones: ['Africa/Bissau'] },
  { code: 'KE', name: 'Kenya', currency: 'KES', symbol: 'KSh', ratePerZmw: 4.9, dialCode: '+254', region: 'africa', timezones: ['Africa/Nairobi'] },
  { code: 'LS', name: 'Lesotho', currency: 'LSL', symbol: 'L', ratePerZmw: 0.69, dialCode: '+266', region: 'africa', timezones: ['Africa/Maseru'] },
  { code: 'LR', name: 'Liberia', currency: 'LRD', symbol: 'L$', ratePerZmw: 7.3, dialCode: '+231', region: 'africa', timezones: ['Africa/Monrovia'] },
  { code: 'LY', name: 'Libya', currency: 'LYD', symbol: 'LD', ratePerZmw: 0.18, dialCode: '+218', region: 'africa', timezones: ['Africa/Tripoli'] },
  { code: 'MG', name: 'Madagascar', currency: 'MGA', symbol: 'Ar', ratePerZmw: 173.0, dialCode: '+261', region: 'africa', timezones: ['Indian/Antananarivo'] },
  { code: 'MW', name: 'Malawi', currency: 'MWK', symbol: 'MK', ratePerZmw: 66.0, dialCode: '+265', region: 'africa', timezones: ['Africa/Blantyre'] },
  { code: 'ML', name: 'Mali', currency: 'XOF', symbol: 'CFA', ratePerZmw: 23.0, dialCode: '+223', region: 'africa', timezones: ['Africa/Bamako'] },
  { code: 'MR', name: 'Mauritania', currency: 'MRU', symbol: 'UM', ratePerZmw: 1.5, dialCode: '+222', region: 'africa', timezones: ['Africa/Nouakchott'] },
  { code: 'MU', name: 'Mauritius', currency: 'MUR', symbol: 'Rs', ratePerZmw: 1.75, dialCode: '+230', region: 'africa', timezones: ['Indian/Mauritius'] },
  { code: 'MA', name: 'Morocco', currency: 'MAD', symbol: 'DH', ratePerZmw: 0.38, dialCode: '+212', region: 'africa', timezones: ['Africa/Casablanca'] },
  { code: 'MZ', name: 'Mozambique', currency: 'MZN', symbol: 'MT', ratePerZmw: 2.42, dialCode: '+258', region: 'africa', timezones: ['Africa/Maputo'] },
  { code: 'NA', name: 'Namibia', currency: 'NAD', symbol: 'N$', ratePerZmw: 0.69, dialCode: '+264', region: 'africa', timezones: ['Africa/Windhoek'] },
  { code: 'NE', name: 'Niger', currency: 'XOF', symbol: 'CFA', ratePerZmw: 23.0, dialCode: '+227', region: 'africa', timezones: ['Africa/Niamey'] },
  { code: 'NG', name: 'Nigeria', currency: 'NGN', symbol: '₦', ratePerZmw: 59.0, dialCode: '+234', region: 'africa', timezones: ['Africa/Lagos'] },
  { code: 'RW', name: 'Rwanda', currency: 'RWF', symbol: 'FRw', ratePerZmw: 52.0, dialCode: '+250', region: 'africa', timezones: ['Africa/Kigali'] },
  { code: 'ST', name: 'Sao Tome and Principe', currency: 'STN', symbol: 'Db', ratePerZmw: 0.86, dialCode: '+239', region: 'africa', timezones: ['Africa/Sao_Tome'] },
  { code: 'SN', name: 'Senegal', currency: 'XOF', symbol: 'CFA', ratePerZmw: 23.0, dialCode: '+221', region: 'africa', timezones: ['Africa/Dakar'] },
  { code: 'SC', name: 'Seychelles', currency: 'SCR', symbol: 'SR', ratePerZmw: 0.53, dialCode: '+248', region: 'africa', timezones: ['Indian/Mahe'] },
  { code: 'SL', name: 'Sierra Leone', currency: 'SLE', symbol: 'Le', ratePerZmw: 0.86, dialCode: '+232', region: 'africa', timezones: ['Africa/Freetown'] },
  { code: 'SO', name: 'Somalia', currency: 'SOS', symbol: 'Sh', ratePerZmw: 21.7, dialCode: '+252', region: 'africa', timezones: ['Africa/Mogadishu'] },
  { code: 'ZA', name: 'South Africa', currency: 'ZAR', symbol: 'R', ratePerZmw: 0.69, dialCode: '+27', region: 'africa', timezones: ['Africa/Johannesburg'] },
  { code: 'SS', name: 'South Sudan', currency: 'SSP', symbol: 'SS£', ratePerZmw: 50.0, dialCode: '+211', region: 'africa', timezones: ['Africa/Juba'] },
  { code: 'SD', name: 'Sudan', currency: 'SDG', symbol: 'SDG', ratePerZmw: 22.8, dialCode: '+249', region: 'africa', timezones: ['Africa/Khartoum'] },
  { code: 'TZ', name: 'Tanzania', currency: 'TZS', symbol: 'TSh', ratePerZmw: 100.0, dialCode: '+255', region: 'africa', timezones: ['Africa/Dar_es_Salaam'] },
  { code: 'TG', name: 'Togo', currency: 'XOF', symbol: 'CFA', ratePerZmw: 23.0, dialCode: '+228', region: 'africa', timezones: ['Africa/Lome'] },
  { code: 'TN', name: 'Tunisia', currency: 'TND', symbol: 'DT', ratePerZmw: 0.12, dialCode: '+216', region: 'africa', timezones: ['Africa/Tunis'] },
  { code: 'UG', name: 'Uganda', currency: 'UGX', symbol: 'USh', ratePerZmw: 140.0, dialCode: '+256', region: 'africa', timezones: ['Africa/Kampala'] },
  { code: 'ZW', name: 'Zimbabwe', currency: 'USD', symbol: '$', ratePerZmw: 0.038, dialCode: '+263', region: 'africa', timezones: ['Africa/Harare'] },
  // Common diaspora / international options
  { code: 'GB', name: 'United Kingdom', currency: 'GBP', symbol: '£', ratePerZmw: 0.03, dialCode: '+44', region: 'international', timezones: ['Europe/London'] },
  { code: 'US', name: 'United States', currency: 'USD', symbol: '$', ratePerZmw: 0.038, dialCode: '+1', region: 'international', timezones: ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles'] },
  { code: 'CA', name: 'Canada', currency: 'CAD', symbol: 'CA$', ratePerZmw: 0.052, dialCode: '+1', region: 'international', timezones: ['America/Toronto', 'America/Vancouver'] },
  { code: 'EU', name: 'Europe (Eurozone)', currency: 'EUR', symbol: '€', ratePerZmw: 0.035, dialCode: '+49', region: 'international', timezones: ['Europe/Paris', 'Europe/Berlin', 'Europe/Amsterdam'] },
  { code: 'OTHER', name: 'Other Country', currency: 'USD', symbol: '$', ratePerZmw: 0.038, dialCode: '+', region: 'international' },
];

export const ZAMBIA_COUNTRY = AFRICAN_AND_GLOBAL_COUNTRIES[0];

export function findCountryInfo(codeOrName?: string | null): CountryCurrencyInfo {
  if (!codeOrName) return ZAMBIA_COUNTRY;
  const q = codeOrName.trim().toLowerCase();
  if (!q) return ZAMBIA_COUNTRY;
  return (
    AFRICAN_AND_GLOBAL_COUNTRIES.find((c) => c.code.toLowerCase() === q) ||
    AFRICAN_AND_GLOBAL_COUNTRIES.find((c) => c.name.toLowerCase() === q) ||
    AFRICAN_AND_GLOBAL_COUNTRIES.find((c) => q.includes(c.name.toLowerCase())) ||
    ZAMBIA_COUNTRY
  );
}

export function isZambiaCountry(codeOrName?: string | null): boolean {
  if (!codeOrName) return true;
  const q = codeOrName.trim().toLowerCase();
  return q === 'zm' || q === 'zambia' || q === 'zmw';
}

export function convertZmwToLocal(amountZmw: number, country: CountryCurrencyInfo): number {
  if (!Number.isFinite(amountZmw) || amountZmw <= 0) return 0;
  const raw = amountZmw * (country.ratePerZmw || 1);
  if (raw >= 100) return Math.round(raw);
  return Math.round(raw * 100) / 100;
}

export function convertLocalToZmw(amountLocal: number, country: CountryCurrencyInfo): number {
  if (!Number.isFinite(amountLocal) || amountLocal <= 0) return 0;
  const rate = country.ratePerZmw || 1;
  return Math.max(1, Math.round((amountLocal / rate) * 100) / 100);
}

export function formatZmwWithLocal(amountZmw: number, country: CountryCurrencyInfo): string {
  const zmwStr = `K${amountZmw.toLocaleString()} ZMW`;
  if (country.code === 'ZM' || country.currency === 'ZMW') return zmwStr;
  const localVal = convertZmwToLocal(amountZmw, country);
  return `${zmwStr} (≈ ${country.symbol}${localVal.toLocaleString()} ${country.currency})`;
}

export function formatLocalAmount(amount: number, country: CountryCurrencyInfo): string {
  return `${country.symbol}${amount.toLocaleString()} ${country.currency}`;
}

export function detectBrowserCountryInfo(): CountryCurrencyInfo {
  if (typeof window === 'undefined') return ZAMBIA_COUNTRY;
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (tz) {
      const tzMatch = AFRICAN_AND_GLOBAL_COUNTRIES.find((c) => c.timezones?.includes(tz));
      if (tzMatch) return tzMatch;
    }
    const lang = navigator.language || '';
    const parts = lang.split('-');
    if (parts.length >= 2) {
      const regionCode = parts[1].toUpperCase();
      const regionMatch = AFRICAN_AND_GLOBAL_COUNTRIES.find((c) => c.code === regionCode);
      if (regionMatch) return regionMatch;
    }
  } catch {
    // Fallback to Zambia
  }
  return ZAMBIA_COUNTRY;
}

export async function fetchDetectedCountryInfo(preferred?: string): Promise<CountryCurrencyInfo> {
  if (preferred && preferred.trim()) {
    const info = findCountryInfo(preferred);
    if (info) return info;
  }
  try {
    const res = await fetch('/api/geo/detect', { cache: 'no-store' });
    if (res.ok) {
      const data = (await res.json().catch(() => null)) as { countryCode?: string } | null;
      if (data?.countryCode && data.countryCode !== 'UNKNOWN') {
        const match = AFRICAN_AND_GLOBAL_COUNTRIES.find((c) => c.code === data.countryCode.toUpperCase());
        if (match) return match;
      }
    }
  } catch {
    // Fall through to browser timezone/locale detection
  }
  return detectBrowserCountryInfo();
}

const COUNTRIES_BY_DIAL_LENGTH = [...AFRICAN_AND_GLOBAL_COUNTRIES]
  .filter((c) => c.dialCode && c.dialCode !== '+' && /^\+\d+$/.test(c.dialCode))
  .sort((a, b) => b.dialCode.length - a.dialCode.length);

/**
 * Detects a country from an entered/pasted phone number starting with +, 00, or
 * a full international dial code (e.g. "260971234567", "+254712345678").
 * Returns null for local numbers starting with a single "0" (e.g. "0971234567").
 */
export function detectCountryByPhone(raw?: string | null): CountryCurrencyInfo | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const compact = trimmed.replace(/[\s\-().]/g, '');

  // Explicit international prefix (+ or 00)
  let intlDigits: string | null = null;
  if (compact.startsWith('+')) {
    intlDigits = compact.slice(1).replace(/\D/g, '');
  } else if (compact.startsWith('00')) {
    intlDigits = compact.slice(2).replace(/\D/g, '');
  } else if (/^\d{10,15}$/.test(compact) && !compact.startsWith('0')) {
    // Bare digits long enough to include a country code (e.g. 260971234567)
    intlDigits = compact;
  }

  if (!intlDigits || intlDigits.length < 2) return null;

  for (const country of COUNTRIES_BY_DIAL_LENGTH) {
    const dialDigits = country.dialCode.slice(1);
    if (intlDigits.startsWith(dialDigits)) {
      // Avoid misclassifying 10-digit local numbers starting with "1" unless explicit +/00
      if (!compact.startsWith('+') && !compact.startsWith('00') && dialDigits.length === 1) {
        continue;
      }
      // Avoid misclassifying 9-digit local Zambian numbers (e.g. 971234567) or short prefixes
      if (!compact.startsWith('+') && !compact.startsWith('00') && intlDigits.length - dialDigits.length < 7) {
        continue;
      }
      return country;
    }
  }
  return null;
}

/**
 * Splits a phone string into its country and local national digits (without leading 0).
 */
export function splitPhoneIntoCountryAndLocal(
  raw: string,
  fallbackCountry: CountryCurrencyInfo = ZAMBIA_COUNTRY
): { country: CountryCurrencyInfo; localDigits: string; detected: boolean } {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { country: fallbackCountry, localDigits: '', detected: false };
  }
  const detectedCountry = detectCountryByPhone(trimmed);
  const compact = trimmed.replace(/[\s\-().]/g, '');

  if (detectedCountry) {
    const dialDigits = detectedCountry.dialCode.slice(1);
    let digits = compact.replace(/^\+/, '').replace(/^00/, '').replace(/\D/g, '');
    if (digits.startsWith(dialDigits)) {
      digits = digits.slice(dialDigits.length);
    }
    digits = digits.replace(/^0+/, '');
    return { country: detectedCountry, localDigits: digits, detected: true };
  }

  const fbDialDigits = (fallbackCountry.dialCode || '+260').replace(/\D/g, '');
  let digits = compact.replace(/^\+/, '').replace(/\D/g, '');
  if (fbDialDigits && digits.startsWith(fbDialDigits) && digits.length > fbDialDigits.length + 5) {
    digits = digits.slice(fbDialDigits.length);
  }
  digits = digits.replace(/^0+/, '');
  return { country: fallbackCountry, localDigits: digits, detected: false };
}

/**
 * Always returns the phone number with its country code attached (e.g. "+260971234567").
 */
export function ensureCountryCode(
  raw: string,
  fallbackCountry: CountryCurrencyInfo = ZAMBIA_COUNTRY
): { formatted: string; digits: string; localDigits: string; country: CountryCurrencyInfo; detected: boolean } {
  const { country, localDigits, detected } = splitPhoneIntoCountryAndLocal(raw, fallbackCountry);
  const dialCode = country.dialCode && country.dialCode !== '+' ? country.dialCode : fallbackCountry.dialCode || '+260';
  const dialDigits = dialCode.replace(/\D/g, '');
  const formatted = localDigits ? `+${dialDigits}${localDigits}` : '';
  const digits = localDigits ? `${dialDigits}${localDigits}` : '';
  return { formatted, digits, localDigits, country, detected };
}

export function detectZambianMobileNetwork(
  raw?: string | null
): 'MTN Mobile Money' | 'Airtel Money' | 'Zamtel Money' | null {
  if (!raw) return null;
  const digits = raw.replace(/\D/g, '');
  let local = digits;
  if (local.startsWith('00260')) local = local.slice(5);
  else if (local.startsWith('260')) local = local.slice(3);
  if (local.startsWith('0')) local = local.slice(1);
  if (/^(96|76)/.test(local)) return 'MTN Mobile Money';
  if (/^(97|77)/.test(local)) return 'Airtel Money';
  if (/^(95|75)/.test(local)) return 'Zamtel Money';
  return null;
}

export function getDialCodeForCountry(codeOrName?: string | null): string {
  const info = findCountryInfo(codeOrName);
  return info.dialCode && info.dialCode !== '+' ? info.dialCode : '+260';
}

