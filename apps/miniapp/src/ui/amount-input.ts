/** Keep only digits and a single decimal point (iOS decimal keypad can still emit letters). */
export function sanitizeDecimal(value: string): string {
  const digits = value.replace(/[^0-9.]/g, '');
  const firstDot = digits.indexOf('.');
  if (firstDot === -1) return digits;
  return `${digits.slice(0, firstDot + 1)}${digits.slice(firstDot + 1).replace(/\./g, '')}`;
}
