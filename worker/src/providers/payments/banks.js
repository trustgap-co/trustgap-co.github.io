// Used by the mock provider. With Flutterwave the live list comes from GET /banks/NG.
export const NIGERIAN_BANKS = [
  { code: '044', name: 'Access Bank' },
  { code: '023', name: 'Citibank Nigeria' },
  { code: '050', name: 'Ecobank Nigeria' },
  { code: '070', name: 'Fidelity Bank' },
  { code: '011', name: 'First Bank of Nigeria' },
  { code: '214', name: 'First City Monument Bank' },
  { code: '058', name: 'Guaranty Trust Bank' },
  { code: '030', name: 'Heritage Bank' },
  { code: '082', name: 'Keystone Bank' },
  { code: '50211', name: 'Kuda Microfinance Bank' },
  { code: '50515', name: 'Moniepoint Microfinance Bank' },
  { code: '999992', name: 'OPay' },
  { code: '999991', name: 'PalmPay' },
  { code: '076', name: 'Polaris Bank' },
  { code: '221', name: 'Stanbic IBTC Bank' },
  { code: '232', name: 'Sterling Bank' },
  { code: '032', name: 'Union Bank of Nigeria' },
  { code: '033', name: 'United Bank for Africa' },
  { code: '215', name: 'Unity Bank' },
  { code: '035', name: 'Wema Bank' },
  { code: '057', name: 'Zenith Bank' },
];

// The same banks' NIBSS transfer (NIP) institution codes, which EscrowPay uses. A payout account saved
// with the 3-digit CBN code (e.g. while on the simulator or Flutterwave) is translated with this, and
// only if EscrowPay lists the result; EscrowPay still checks the account's name before paying anyone.
export const NIP_CODES = {
  '044': '000014', '023': '000009', '050': '000010', '070': '000007', '011': '000016', '214': '000003',
  '058': '000013', '030': '000020', '082': '000002', '50211': '090267', '50515': '090405', '999992': '100004',
  '999991': '100033', '076': '000008', '221': '000012', '232': '000001', '032': '000018', '033': '000004',
  '215': '000011', '035': '000017', '057': '000015',
};
