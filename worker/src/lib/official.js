// Names that could pass for TrustGap itself or its staff, on payment links, SMS and profiles.
// "TrustGap Support NG", "Trust-Gap Payments", "TRU5TGAP", "Customer Care Desk" are refused; ordinary
// shop names are not. Lookalike characters (Cyrillic "а", digits for letters, dots between letters) are
// folded first, so spelling tricks don't get through.
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 9: 'g', '@': 'a', $: 's' };
const CYRILLIC = { а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', т: 't', г: 'r', ѕ: 's', і: 'i', ј: 'j' };
const fold = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/[0-9@$]/g, (c) => LEET[c] || c).replace(/./g, (c) => CYRILLIC[c] || c);

const STAFF_WORDS = /\b(support|customer\s*(care|service|desk)|help\s*desk|helpline|admin|administrator|verification|refunds?\s*(desk|team|unit)|payment\s*(desk|team|unit))\b/;

export function looksOfficial(name) {
  const f = fold(name);
  const letters = f.replace(/[^a-z]/g, '');
  return letters.includes('trustgap') || letters.includes('trustgapp') || STAFF_WORDS.test(f.replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' '));
}
