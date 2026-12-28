/**
 * Edit any value (text, list, object) in a text box: text as-is, everything else as JSON.
 */

export function toEditText(value: any): string {
  if (value === undefined || value === null) return '';
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}

function parseJson(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** The value for some edited text. `original` is the value before editing: text stays text, even if it looks like JSON. */
export function fromEditText(text: string, original: any): any {
  if (text === toEditText(original)) return original;
  if (!text.trim()) return undefined;
  if (typeof original === 'string') return text;
  const parsed = parseJson(text);
  // With no original to go by, only take lists and objects as JSON. So 42 is text.
  const isJson = parsed !== undefined && ((parsed && typeof parsed === 'object') || (original !== undefined && original !== null));
  return isJson ? parsed : text;
}

/** One value per line, ignoring blank lines */
export function toLines(text: string): string[] {
  return text.split('\n').map(line => line.trim()).filter(Boolean);
}
