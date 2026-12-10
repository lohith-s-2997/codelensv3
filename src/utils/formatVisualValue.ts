/**
 * Formats numeric values for visual display inside 3D data orbs.
 *
 * Rules:
 * 1. Integers: show as-is (e.g., 90 -> "90", 0 -> "0")
 * 2. Decimals: Limit to 3 decimal places (e.g., 2.3333333333333335 -> "2.333", 3.141592653589793 -> "3.142")
 * 3. Remove trailing zeros & trailing decimal point: 2.500 -> "2.5", 10.000 -> "10"
 * 4. Compact scientific notation for extreme values:
 *    - 0.000000123 -> "1.23e-7"
 *    - 123456789 -> "1.23e8"
 *
 * NOTE: Visual presentation ONLY. Does not mutate the raw value in state or runtime logic.
 */

function formatScientific(num: number): string {
  let expStr = num.toExponential(2).replace('e+', 'e');
  // Trim trailing zeros from mantissa: e.g. 1.00e8 -> 1e8, 1.20e8 -> 1.2e8
  expStr = expStr.replace(/\.0+e/, 'e').replace(/(\.\d+?)0+e/, '$1e');
  return expStr;
}

export function formatVisualValue(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'boolean') return value ? 'True' : 'False';

  const num = typeof value === 'number' ? value : Number(value);

  // If string and non-numeric or blank, return cleaned string directly
  if (typeof value === 'string' && (isNaN(num) || value.trim() === '')) {
    return value.replace(/[\r\n]+/g, '');
  }

  // Non-number and not a numeric string
  if (typeof value !== 'number' && isNaN(num)) {
    return String(value);
  }

  if (Number.isNaN(num)) return 'NaN';
  if (!Number.isFinite(num)) return num > 0 ? 'Infinity' : '-Infinity';

  const abs = Math.abs(num);

  // Extreme range: use compact scientific notation
  if ((abs < 0.001 && abs !== 0) || abs >= 1e7) {
    return formatScientific(num);
  }

  // Integer: show as-is
  if (Number.isInteger(num)) {
    return String(num);
  }

  // Decimal: limit to 3 decimal places and remove trailing zeros
  let str = num.toFixed(3);
  if (str.includes('.')) {
    str = str.replace(/0+$/, '').replace(/\.$/, '');
  }
  if (str === '-0') str = '0';
  return str;
}
