/** First name for greetings, skipping titles such as "Dr." or "Mr." */
const TITLES = new Set(['dr', 'mr', 'mrs', 'ms', 'miss', 'prof', 'sir', 'madam']);

export function firstName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  const first = parts.find((p) => !TITLES.has(p.replace(/\.$/, '').toLowerCase()));
  return first ?? parts[0] ?? '';
}
