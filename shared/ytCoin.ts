import Decimal from 'decimal.js';

/**
 * Taska Coin canonical integer sub-unit engine.
 * - Fixed maximum supply: 20,000,000 TSK.
 * - Precision: 1 TSK = 100,000 integer sub-units (BIGINT).
 * - Smallest unit: 0.00001 TSK.
 * - Mining rewards are internal TSK units, not cash or a guaranteed redemption value.
 */

export const YT_SUBUNITS_PER_YT = 100000;
export const YT_MAX_DECIMALS = 5;
export const YT_MAX_SUPPLY_YT = 20_000_000;
export const YT_MAX_SUPPLY_UNITS = 2_000_000_000_000; // 20M * 100,000

export const YT_DEFAULT_DAILY_REWARD_UNITS = 500; // 0.5 YT
export const YT_DEFAULT_AD_CLICK_REWARD_UNITS = 10; // 0.01 YT
export const YT_DEFAULT_AD_VIEW_REWARD_UNITS = 10; // 0.01 YT
export const YT_DEFAULT_TAP_REWARD_UNITS = 10; // 0.01 YT

export type YtJournalSide = 'debit' | 'credit';

export interface YtJournalEntryDraft {
  accountScope: 'treasury' | 'user' | 'control';
  accountKey: string;
  userId?: string | null;
  treasuryKey?: string | null;
  side: YtJournalSide;
  amountUnits: number;
  memo?: string;
}

export interface YtTokenomicsAllocationSpec {
  key: string;
  labelAr: string;
  allocationYt: number;
  allocationUnits: number;
  percentage: number;
  locked: boolean;
  independentAccount: boolean;
  notesAr: string;
}

export const YT_TOKENOMICS_ALLOCATIONS: YtTokenomicsAllocationSpec[] = [
  {
    key: 'TSK-LIQUIDITY',
    labelAr: 'صندوق السيولة',
    allocationYt: 6_000_000,
    allocationUnits: 600_000_000_000,
    percentage: 30,
    locked: true,
    independentAccount: true,
    notesAr: 'مخصص لصندوق السيولة ولا يعد مجمع تداول فعلياً قبل إيداع الأصول على الشبكة',
  },
  {
    key: 'TSK-MINING',
    labelAr: 'التعدين والمكافآت',
    allocationYt: 9_000_000,
    allocationUnits: 900_000_000_000,
    percentage: 45,
    locked: false,
    independentAccount: false,
    notesAr: 'مكافآت داخلية بعملة TSK فقط دون قيمة نقدية مضمونة',
  },
  {
    key: 'TSK-DEVELOPER',
    labelAr: 'محفظة المطور',
    allocationYt: 1_000_000,
    allocationUnits: 100_000_000_000,
    percentage: 5,
    locked: true,
    independentAccount: true,
    notesAr: 'مخصصة لصاحب المشروع بصفته المطور',
  },
  {
    key: 'TSK-OPERATIONS',
    labelAr: 'الإدارة والتشغيل',
    allocationYt: 1_000_000,
    allocationUnits: 100_000_000_000,
    percentage: 5,
    locked: true,
    independentAccount: true,
    notesAr: 'مخصصة لإدارة وتشغيل المشروع',
  },
  {
    key: 'TSK-REFERRALS',
    labelAr: 'صندوق الإحالات',
    allocationYt: 600_000,
    allocationUnits: 60_000_000_000,
    percentage: 3,
    locked: false,
    independentAccount: false,
    notesAr: 'مخصص لمكافآت الإحالات',
  },
  {
    key: 'TSK-RESERVE',
    labelAr: 'الاحتياطي المستقبلي',
    allocationYt: 2_400_000,
    allocationUnits: 240_000_000_000,
    percentage: 12,
    locked: true,
    independentAccount: true,
    notesAr: 'احتياطي للمستقبل والتطوير والطوارئ',
  },
];

export function unitsToYt(units: number | string | bigint | null | undefined): number {
  if (units === null || units === undefined || units === '') return 0;
  try {
    const dec = new Decimal(typeof units === 'bigint' ? units.toString() : String(units).trim());
    if (!dec.isFinite()) return 0;
    return dec.div(YT_SUBUNITS_PER_YT).toDecimalPlaces(YT_MAX_DECIMALS, Decimal.ROUND_HALF_UP).toNumber();
  } catch {
    return 0;
  }
}

export function ytToUnitsStrict(
  input: unknown,
  options: {
    allowZero?: boolean;
    fieldLabel?: string;
    minUnits?: number;
    maxUnits?: number;
  } = {}
): number {
  const {
    allowZero = false,
    fieldLabel = 'كمية YT Coin',
    minUnits = allowZero ? 0 : 1,
    maxUnits = YT_MAX_SUPPLY_UNITS,
  } = options;

  if (input === null || input === undefined || String(input).trim() === '') {
    throw new Error(`${fieldLabel} مطلوبة.`);
  }

  let dec: Decimal;
  try {
    dec = new Decimal(String(input).trim().replace(/,/g, ''));
  } catch {
    throw new Error(`صيغة ${fieldLabel} غير صالحة.`);
  }

  if (!dec.isFinite()) {
    throw new Error(`${fieldLabel} غير صالحة.`);
  }
  if (dec.isNegative()) {
    throw new Error(`${fieldLabel} لا يمكن أن تكون سالبة.`);
  }
  if (!allowZero && dec.isZero()) {
    throw new Error(`${fieldLabel} يجب أن تكون أكبر من صفر.`);
  }

  const fixedCheck = dec.toDecimalPlaces(YT_MAX_DECIMALS, Decimal.ROUND_HALF_UP);
  if (!dec.equals(fixedCheck)) {
    throw new Error(`${fieldLabel} تقبل حتى 3 خانات عشرية فقط (أصغر وحدة 0.001 YT).`);
  }

  const unitsDec = fixedCheck.times(YT_SUBUNITS_PER_YT);
  if (!unitsDec.isInteger()) {
    throw new Error(`${fieldLabel} يجب أن تكون من مضاعفات 0.001 YT.`);
  }

  const units = unitsDec.toNumber();
  if (!Number.isSafeInteger(units) || units < minUnits || units > maxUnits) {
    throw new Error(`${fieldLabel} خارج النطاق المسموح.`);
  }

  return units;
}

/**
 * Validates that a set of YT Coin journal entries is strictly balanced in integer sub-units (BIGINT).
 * Throws `'YT Coin journal transaction is not balanced'` on any mismatch, single-sided entry, or invalid sub-unit.
 */
export function assertBalancedYtJournalEntries(entries: YtJournalEntryDraft[]): {
  totalDebitUnits: number;
  totalCreditUnits: number;
  lineCount: number;
} {
  if (!Array.isArray(entries) || entries.length < 2) {
    throw new Error('YT Coin journal transaction is not balanced');
  }

  let totalDebitUnits = 0;
  let totalCreditUnits = 0;

  for (const entry of entries) {
    if (!entry || (entry.side !== 'debit' && entry.side !== 'credit')) {
      throw new Error('YT Coin journal transaction is not balanced');
    }
    if (!Number.isSafeInteger(entry.amountUnits) || entry.amountUnits <= 0) {
      throw new Error('YT Coin journal transaction is not balanced');
    }
    if (entry.side === 'debit') {
      totalDebitUnits += entry.amountUnits;
    } else {
      totalCreditUnits += entry.amountUnits;
    }
    if (!Number.isSafeInteger(totalDebitUnits) || !Number.isSafeInteger(totalCreditUnits)) {
      throw new Error('YT Coin journal transaction amount overflow.');
    }
  }

  if (totalDebitUnits <= 0 || totalCreditUnits <= 0 || totalDebitUnits !== totalCreditUnits) {
    throw new Error('YT Coin journal transaction is not balanced');
  }

  return {
    totalDebitUnits,
    totalCreditUnits,
    lineCount: entries.length,
  };
}

/**
 * Formats a YT numeric value naturally with no trailing zeros and max 3 decimal places.
 * Examples:
 * - 500 units -> "0.5"
 * - 10 units -> "0.01"
 * - 1 unit -> "0.001"
 * - 10000 units -> "10"
 * - 100000000 YT -> "100,000,000"
 */
/**
 * Formats YT with a fixed number of decimal places (3 by default).
 * Examples:
 * - 700 sub-units -> "0.700"
 * - 500 sub-units -> "0.500"
 * - 10 sub-units -> "0.010"
 * - 1 sub-unit -> "0.001"
 * - 10000 sub-units -> "10.000"
 */
export function formatYt(value: number | string | null | undefined, maxDecimals = YT_MAX_DECIMALS): string {
  if (value === null || value === undefined || value === '') {
    return (0).toFixed(Math.min(YT_MAX_DECIMALS, Math.max(0, maxDecimals)));
  }
  let dec: Decimal;
  try {
    dec = new Decimal(String(value).trim());
  } catch {
    return (0).toFixed(Math.min(YT_MAX_DECIMALS, Math.max(0, maxDecimals)));
  }
  if (!dec.isFinite()) {
    return (0).toFixed(Math.min(YT_MAX_DECIMALS, Math.max(0, maxDecimals)));
  }

  const clampedDecimals = Math.min(YT_MAX_DECIMALS, Math.max(0, maxDecimals));
  const rounded = dec.toDecimalPlaces(clampedDecimals, Decimal.ROUND_HALF_UP);
  const fixed = rounded.toFixed(clampedDecimals);
  const neg = fixed.startsWith('-') && !rounded.isZero();
  const unsigned = fixed.startsWith('-') ? fixed.slice(1) : fixed;
  const [intPart, fracPart = ''] = unsigned.split('.');
  const groupedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}${groupedInt}${clampedDecimals > 0 ? `.${fracPart}` : ''}`;
}

export function formatYtUnits(
  units: number | string | bigint | null | undefined,
  maxDecimals = YT_MAX_DECIMALS
): string {
  if (units === null || units === undefined || units === '') return '0';
  try {
    const dec = new Decimal(typeof units === 'bigint' ? units.toString() : String(units).trim());
    if (!dec.isFinite()) return '0';
    return formatYt(dec.div(YT_SUBUNITS_PER_YT).toFixed(YT_MAX_DECIMALS), maxDecimals);
  } catch {
    return '0';
  }
}

export function ytToIntegerParts(value: number | string | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0;
  try {
    const dec = new Decimal(String(value).trim());
    if (!dec.isFinite()) return 0;
    return dec.times(YT_SUBUNITS_PER_YT).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
  } catch {
    return 0;
  }
}

export function formatPartsLabel(parts: number | string | bigint | null | undefined): string {
  if (parts === null || parts === undefined || parts === '') return '0 جزء';
  try {
    const dec = new Decimal(typeof parts === 'bigint' ? parts.toString() : String(parts).trim());
    if (!dec.isFinite()) return '0 جزء';
    const intVal = Math.trunc(dec.toNumber());
    const grouped = Math.abs(intVal).toLocaleString('en-US');
    const sign = intVal < 0 ? '-' : '';
    const unitWord = Math.abs(intVal) >= 3 && Math.abs(intVal) <= 10 ? 'أجزاء' : 'جزء';
    return `${sign}${grouped} ${unitWord}`;
  } catch {
    return '0 جزء';
  }
}