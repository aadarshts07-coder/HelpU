export type SalaryPeriod = 'hour' | 'month' | 'week' | 'year';

export type SalaryConversionStatus =
  | 'converted'
  | 'native_inr'
  | 'unknown_currency'
  | 'undisclosed';

export interface NormalizedSalaryInfo {
  status: SalaryConversionStatus;
  inrHeadline: string;
  inrMonthlySubtext: string | null;
  originalLine: string | null;
  disclaimer: string | null;
  rateDate: string | null;
  isFallbackRate: boolean;
  period: SalaryPeriod;
  sourceCurrency: string | null;
  annualMinInr: number | null;
  annualMaxInr: number | null;
}

export interface SalaryParseInput {
  raw?: string | null;
  min?: number | null;
  max?: number | null;
  currency?: string | null;
  period?: string | null;
}

export interface ExchangeRateMapLike {
  inrPerUnit: Record<string, number>;
  rateDate: string;
  isFallback?: boolean;
}

const NON_MONETARY_PATTERN =
  /^(competitive|market\s*rate|negotiable|tbd|not\s*specified|not\s*disclosed|n\/a|na|unknown|salary\s*not\s*disclosed|industry\s*leading|standard)/i;

const MULTIPLIER_HOURS_PER_YEAR = 2080; // 40 hrs/week * 52 weeks

/**
 * Formats an integer amount using Indian digit grouping (e.g. 379167 -> "3,79,167").
 */
export function formatIndianNumber(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
}

function formatInrLpa(annualInr: number): string {
  const lpa = annualInr / 100000;
  const rounded = lpa >= 100 ? Math.round(lpa).toLocaleString('en-IN') : lpa.toFixed(1).replace(/\.0$/, '');
  return `₹${rounded} LPA`;
}

function formatInrCompactUnit(amount: number, period: SalaryPeriod): string {
  if (period === 'year') {
    if (amount >= 100000) {
      return formatInrLpa(amount);
    }
    return `₹${formatIndianNumber(amount)} per year`;
  }
  if (period === 'month') {
    if (amount >= 100000) {
      return `₹${(amount / 100000).toFixed(2).replace(/\.?0+$/, '')} L / month`;
    }
    return `₹${formatIndianNumber(amount)} / month`;
  }
  if (period === 'week') {
    return `₹${formatIndianNumber(amount)} / week`;
  }
  return `₹${formatIndianNumber(amount)} / hr`;
}

function detectExplicitCurrencyCode(rawText: string, explicitCurrency?: string | null): string | 'AMBIGUOUS_DOLLAR' | null {
  if (explicitCurrency && explicitCurrency.trim()) {
    const clean = explicitCurrency.trim().toUpperCase();
    if (clean === '₹' || clean === 'RS' || clean === 'RS.' || clean === 'INR') return 'INR';
    if (clean === '€' || clean === 'EUR') return 'EUR';
    if (clean === '£' || clean === 'GBP') return 'GBP';
    if (clean === 'US$' || clean === 'USD') return 'USD';
    if (clean === 'CA$' || clean === 'C$' || clean === 'CAD') return 'CAD';
    if (clean === 'AU$' || clean === 'A$' || clean === 'AUD') return 'AUD';
    if (clean === 'SG$' || clean === 'S$' || clean === 'SGD') return 'SGD';
    if (/^[A-Z]{3}$/.test(clean)) return clean;
  }

  const t = rawText.trim();
  if (!t) return null;

  // Unambiguous currency indicators checked before generic "$"
  if (/(?:₹|\bINR\b|\bRs\.?\b|\bLPA\b|\bLakhs?\b|\bCrores?\b)/i.test(t)) return 'INR';
  if (/(?:CA\$|C\$|\bCAD\b)/i.test(t)) return 'CAD';
  if (/(?:AU\$|A\$|\bAUD\b)/i.test(t)) return 'AUD';
  if (/(?:SG\$|S\$|\bSGD\b)/i.test(t)) return 'SGD';
  if (/(?:NZ\$|\bNZD\b)/i.test(t)) return 'NZD';
  if (/(?:HK\$|\bHKD\b)/i.test(t)) return 'HKD';
  if (/(?:US\$|\bUSD\b)/i.test(t)) return 'USD';
  if (/(?:€|\bEUR\b)/i.test(t)) return 'EUR';
  if (/(?:£|\bGBP\b)/i.test(t)) return 'GBP';
  if (/\bCHF\b/i.test(t)) return 'CHF';
  if (/(?:¥|\bJPY\b)/i.test(t)) return 'JPY';
  if (/\bAED\b/i.test(t)) return 'AED';
  if (/\bSAR\b/i.test(t)) return 'SAR';
  if (/\bSEK\b/i.test(t)) return 'SEK';
  if (/\bNOK\b/i.test(t)) return 'NOK';
  if (/\bDKK\b/i.test(t)) return 'DKK';

  // Bare "$" without country-guessing is ambiguous (could be USD, CAD, AUD, or SGD)
  if (t.includes('$')) {
    return 'AMBIGUOUS_DOLLAR';
  }

  return null;
}

function detectPeriod(rawText: string, explicitPeriod?: string | null): SalaryPeriod {
  const combined = `${explicitPeriod || ''} ${rawText}`.toLowerCase();
  if (/\b(hr|hrs|hour|hourly)\b|\/\s*h\b|per\s+hour/.test(combined)) return 'hour';
  if (/\b(mo|mon|month|monthly|pcm)\b|\/\s*mo?\b|per\s+month/.test(combined)) return 'month';
  if (/\b(wk|week|weekly)\b|\/\s*w\b|per\s+week/.test(combined)) return 'week';
  if (/\b(yr|year|yearly|annual|annually|annum|p\.?a\.?|lpa)\b|\/\s*y\b|per\s+year/.test(combined)) return 'year';
  return 'year';
}

function parseNumericToken(token: string, wholeText: string): number | null {
  const cleaned = token.replace(/,/g, '').trim();
  const match = cleaned.match(/^(\d+(?:\.\d+)?)\s*(k|l|lakh|lakhs|cr|crore|crores)?$/i);
  if (!match) return null;
  let value = parseFloat(match[1]);
  if (!Number.isFinite(value)) return null;

  const suffix = (match[2] || '').toLowerCase();
  if (suffix === 'k') {
    value *= 1000;
  } else if (suffix === 'l' || suffix === 'lakh' || suffix === 'lakhs') {
    value *= 100000;
  } else if (suffix === 'cr' || suffix === 'crore' || suffix === 'crores') {
    value *= 10000000;
  } else if (/\blpa\b/i.test(wholeText) && value < 500) {
    // Handles strings like "12 - 18 LPA" where the suffix is after the second number
    value *= 100000;
  }
  return value;
}

function extractMinMaxFromText(rawText: string): { min: number; max: number | null } | null {
  // Ignore trailing notes like "per year" or numbers inside non-salary tokens like "5+ years"
  const scrubbed = rawText.replace(/\d+\s*\+?\s*(?:years?|yrs?)\s+(?:exp|experience)/gi, '');
  const matches = scrubbed.match(/\d[\d,]*(?:\.\d+)?\s*(?:k|lakh|lakhs|crore|crores|cr|l)?/gi);
  if (!matches || matches.length === 0) return null;

  const parsed: number[] = [];
  for (const m of matches) {
    const val = parseNumericToken(m, scrubbed);
    if (val !== null && val > 0) {
      parsed.push(val);
    }
    if (parsed.length === 2) break;
  }
  if (parsed.length === 0) return null;
  if (parsed.length === 1) return { min: parsed[0], max: null };
  const min = Math.min(parsed[0], parsed[1]);
  const max = Math.max(parsed[0], parsed[1]);
  return { min, max: max === min ? null : max };
}

function annualize(amount: number, period: SalaryPeriod): number {
  if (period === 'hour') return amount * MULTIPLIER_HOURS_PER_YEAR;
  if (period === 'month') return amount * 12;
  if (period === 'week') return amount * 52;
  return amount;
}

function formatPeriodWord(period: SalaryPeriod): string {
  if (period === 'hour') return 'per hour';
  if (period === 'month') return 'per month';
  if (period === 'week') return 'per week';
  return 'per year';
}

function formatOriginalAmount(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
  }).format(amount);
}

/**
 * Converts a job's raw salary text or structured salary metadata into INR using
 * daily cached exchange rates, without ever guessing currency from country alone.
 */
export function convertSalaryToInr(
  input: SalaryParseInput,
  rates?: ExchangeRateMapLike | null
): NormalizedSalaryInfo {
  const raw = (input.raw || '').trim();
  const hasStructuredMin = typeof input.min === 'number' && Number.isFinite(input.min) && input.min > 0;

  if (!hasStructuredMin && (!raw || NON_MONETARY_PATTERN.test(raw))) {
    return {
      status: 'undisclosed',
      inrHeadline: 'Salary not disclosed',
      inrMonthlySubtext: null,
      originalLine: null,
      disclaimer: null,
      rateDate: rates?.rateDate || null,
      isFallbackRate: Boolean(rates?.isFallback),
      period: 'year',
      sourceCurrency: null,
      annualMinInr: null,
      annualMaxInr: null,
    };
  }

  const detectedCurrency = detectExplicitCurrencyCode(raw, input.currency);
  const period = detectPeriod(raw, input.period);

  if (!detectedCurrency || detectedCurrency === 'AMBIGUOUS_DOLLAR') {
    return {
      status: 'unknown_currency',
      inrHeadline: raw || 'Salary not disclosed',
      inrMonthlySubtext: null,
      originalLine: null,
      disclaimer: null,
      rateDate: rates?.rateDate || null,
      isFallbackRate: Boolean(rates?.isFallback),
      period,
      sourceCurrency: null,
      annualMinInr: null,
      annualMaxInr: null,
    };
  }

  let min = hasStructuredMin ? (input.min as number) : null;
  let max =
    typeof input.max === 'number' && Number.isFinite(input.max) && input.max > 0
      ? (input.max as number)
      : null;

  if (min === null) {
    const extracted = extractMinMaxFromText(raw);
    if (!extracted) {
      return {
        status: 'undisclosed',
        inrHeadline: 'Salary not disclosed',
        inrMonthlySubtext: null,
        originalLine: null,
        disclaimer: null,
        rateDate: rates?.rateDate || null,
        isFallbackRate: Boolean(rates?.isFallback),
        period,
        sourceCurrency: null,
        annualMinInr: null,
        annualMaxInr: null,
      };
    }
    min = extracted.min;
    max = extracted.max;
  }

  if (max !== null && max < min) {
    const tmp = min;
    min = max;
    max = tmp;
  } else if (max !== null && max === min) {
    max = null;
  }

  // Native INR needs zero currency conversion
  if (detectedCurrency === 'INR') {
    const annualMinInr = Math.round(annualize(min, period));
    const annualMaxInr = max !== null ? Math.round(annualize(max, period)) : null;

    let inrHeadline: string;
    if (period === 'year') {
      inrHeadline =
        annualMaxInr !== null
          ? `${formatInrLpa(annualMinInr)} – ${formatInrLpa(annualMaxInr)}`
          : formatInrLpa(annualMinInr);
    } else {
      inrHeadline =
        max !== null
          ? `${formatInrCompactUnit(min, period)} – ${formatInrCompactUnit(max, period)}`
          : formatInrCompactUnit(min, period);
    }

    const inrMonthlySubtext =
      period === 'year'
        ? annualMaxInr !== null
          ? `≈ ₹${formatIndianNumber(annualMinInr / 12)} – ₹${formatIndianNumber(annualMaxInr / 12)} / month`
          : `≈ ₹${formatIndianNumber(annualMinInr / 12)} / month`
        : null;

    return {
      status: 'native_inr',
      inrHeadline,
      inrMonthlySubtext,
      originalLine: null,
      disclaimer: null,
      rateDate: null,
      isFallbackRate: false,
      period,
      sourceCurrency: 'INR',
      annualMinInr,
      annualMaxInr,
    };
  }

  // Foreign currency: look up rate from cached exchange-rate map (never invent if missing)
  const fxRate = rates?.inrPerUnit?.[detectedCurrency];
  if (!fxRate || !Number.isFinite(fxRate) || fxRate <= 0) {
    return {
      status: 'unknown_currency',
      inrHeadline: raw || `${detectedCurrency} ${formatOriginalAmount(min)}${max ? ` – ${formatOriginalAmount(max)}` : ''} ${formatPeriodWord(period)}`,
      inrMonthlySubtext: null,
      originalLine: null,
      disclaimer: null,
      rateDate: rates?.rateDate || null,
      isFallbackRate: Boolean(rates?.isFallback),
      period,
      sourceCurrency: detectedCurrency,
      annualMinInr: null,
      annualMaxInr: null,
    };
  }

  const inrMin = min * fxRate;
  const inrMax = max !== null ? max * fxRate : null;

  const annualMinInr = Math.round(annualize(inrMin, period));
  const annualMaxInr = inrMax !== null ? Math.round(annualize(inrMax, period)) : null;

  let inrHeadline: string;
  if (period === 'year') {
    inrHeadline =
      annualMaxInr !== null
        ? `≈ ${formatInrLpa(annualMinInr)} – ${formatInrLpa(annualMaxInr)}`
        : `≈ ${formatInrLpa(annualMinInr)}`;
  } else {
    inrHeadline =
      inrMax !== null
        ? `≈ ${formatInrCompactUnit(inrMin, period)} – ${formatInrCompactUnit(inrMax, period)}`
        : `≈ ${formatInrCompactUnit(inrMin, period)}`;
  }

  const inrMonthlySubtext =
    period === 'year'
      ? annualMaxInr !== null
        ? `≈ ₹${formatIndianNumber(annualMinInr / 12)} – ₹${formatIndianNumber(annualMaxInr / 12)} / month`
        : `≈ ₹${formatIndianNumber(annualMinInr / 12)} / month`
      : null;

  const originalLine = `Original: ${detectedCurrency} ${formatOriginalAmount(min)}${
    max !== null ? ` – ${formatOriginalAmount(max)}` : ''
  } ${formatPeriodWord(period)}`;

  const dateLabel = rates?.rateDate || 'latest available rate';
  const disclaimer = `Approximate gross pay, converted at the rate on ${dateLabel}. Taxes and living costs differ by country.`;

  return {
    status: 'converted',
    inrHeadline,
    inrMonthlySubtext,
    originalLine,
    disclaimer,
    rateDate: rates?.rateDate || null,
    isFallbackRate: Boolean(rates?.isFallback),
    period,
    sourceCurrency: detectedCurrency,
    annualMinInr,
    annualMaxInr,
  };
}
