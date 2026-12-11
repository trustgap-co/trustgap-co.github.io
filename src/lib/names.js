// Bank account names rarely match what people type exactly: order differs,
// middle names are dropped, initials are used. We require overlap, not equality.

const tokens = (name) =>
  String(name || '')
    .toUpperCase()
    .replace(/[^A-Z\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((t) => t.length > 1);

export function namesMatch(typedName, accountName) {
  const typed = tokens(typedName);
  const account = new Set(tokens(accountName));
  if (typed.length < 2 || account.size === 0) return false;
  const overlap = typed.filter((t) => account.has(t)).length;
  return overlap >= Math.min(2, account.size);
}

// Business names: bank accounts and the CAC record often differ in the company-type words
// ("ADEBAYO STORES LTD" vs "Adebayo Stores Limited", "… ENTERPRISES" vs "… ENT"). Those words are
// dropped; what is left must agree (all of it, or at least two words when there are more).
const BUSINESS_WORDS = new Set(['LTD', 'LIMITED', 'PLC', 'NIG', 'NIGERIA', 'ENTERPRISE', 'ENTERPRISES', 'ENT', 'VENTURE', 'VENTURES',
  'COMPANY', 'CO', 'INC', 'LLP', 'LP', 'GLOBAL', 'INTL', 'INTERNATIONAL', 'AND', 'THE', 'SERVICES', 'RC', 'BN']);
const businessTokens = (name) => tokens(String(name || '').replace(/&/g, ' AND ')).filter((t) => !BUSINESS_WORDS.has(t));

export function businessNamesMatch(registeredName, accountName) {
  const reg = businessTokens(registeredName);
  const acct = new Set(businessTokens(accountName));
  if (!reg.length || !acct.size) return false;
  const overlap = reg.filter((t) => acct.has(t)).length;
  return overlap >= Math.min(2, reg.length, acct.size);
}
