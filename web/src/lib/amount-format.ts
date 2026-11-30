/**
 * Live formatting for amount inputs in Argentine format: dots group thousands and the comma
 * separates decimals. It only formats what the person typed; validation stays in `parseArgt`.
 */
export function formatAmountDraft(raw: string, maxDecimals = 18): string {
  const cleaned = raw.replace(/[^\d,]/g, "");
  const comma = cleaned.indexOf(",");
  const hasComma = comma !== -1;
  const integerDigits = hasComma ? cleaned.slice(0, comma) : cleaned;
  const fraction = hasComma ? cleaned.slice(comma + 1).replaceAll(",", "").slice(0, maxDecimals) : "";
  const integer = integerDigits.replace(/^0+(?=\d)/, "") || (hasComma ? "0" : "");
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return hasComma ? `${grouped},${fraction}` : grouped;
}

/** Where the caret goes after formatting: right after the same number of digits and comma. */
export function caretAfterFormat(raw: string, caret: number, formatted: string): number {
  let significant = 0;
  let commaSeen = false;
  for (const char of raw.slice(0, caret)) {
    if (/\d/.test(char)) significant++;
    else if (char === "," && !commaSeen) { significant++; commaSeen = true; }
  }
  if (significant === 0) return 0;
  let seen = 0;
  for (let index = 0; index < formatted.length; index++) {
    if (formatted[index] !== ".") seen++;
    if (seen === significant) return index + 1;
  }
  return formatted.length;
}

/** `0x3f12…a91c`: enough characters to compare at a glance; the full address goes in the title. */
export function shortAddress(address: string, visible = 4): string {
  return address.length > visible * 2 + 4 ? `${address.slice(0, visible + 2)}…${address.slice(-visible)}` : address;
}
