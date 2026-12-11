// Simulated NIN checks for test mode. Any other number is "not found".
export const MOCK_IDS = {
  '11111111111': { firstName: 'ADEBAYO', middleName: 'OLUWASEUN', lastName: 'JOHN', dob: '1990-01-15' },
  '22222222222': { firstName: 'CHIOMA', middleName: 'NGOZI', lastName: 'OKAFOR', dob: '1994-06-02' },
  '33333333333': { firstName: 'MUSA', middleName: 'IBRAHIM', lastName: 'BELLO', dob: '1988-11-30' },
};

// Simulated BVNs (the same three people) and CAC-registered businesses.
export const MOCK_BVNS = {
  '22211111111': MOCK_IDS['11111111111'],
  '22222222220': MOCK_IDS['22222222222'],
  '22233333333': MOCK_IDS['33333333333'],
};
export const MOCK_BUSINESSES = {
  '1234567': { companyType: 'rc', companyName: 'ADEBAYO STORES LIMITED', registrationDate: '2019-04-10', companyStatus: 'ACTIVE' },
  '7654321': { companyType: 'bn', companyName: 'CHIOMA FASHION ENTERPRISES', registrationDate: '2021-09-01', companyStatus: 'ACTIVE' },
  '1111111': { companyType: 'rc', companyName: 'OLD TRADING COMPANY LIMITED', registrationDate: '2010-01-01', companyStatus: 'INACTIVE' },
};

// Like the payment simulator, it only works in test mode: outside it, no NIN is ever "verified".
export function createMockIdentity(ctx) {
  const blocked = ctx?.config?.testMode === false
    ? 'Identity checks are set to the simulator (IDENTITY_PROVIDER = mock) but TEST_MODE is false. Set IDENTITY_PROVIDER = monnify, or TEST_MODE = true to test.'
    : null;
  return {
    name: 'mock',
    blocked,
    async verify({ idType = 'nin', idNumber, dob, companyType }) {
      if (blocked) throw Object.assign(new Error(blocked), { retryable: true });
      if (idType === 'business') {
        const b = MOCK_BUSINESSES[idNumber];
        if (!b || b.companyType !== companyType) throw new Error('No business found with that registration number and type. In test mode use RC 1234567 or BN 7654321');
        return { ...b, fullName: b.companyName, partyId: 'mock-PAR-B' + idNumber, providerRef: 'mock-PAR-B' + idNumber };
      }
      const person = (idType === 'bvn' ? MOCK_BVNS : MOCK_IDS)[idNumber];
      if (!person) throw new Error(`No record found for that number. In test mode use a test ${idType === 'bvn' ? 'BVN' : 'NIN'}.`);
      const fullName = [person.firstName, person.middleName, person.lastName].join(' ');
      return { ...person, fullName, partyId: `mock-PAR-${idType}-${idNumber.slice(-4)}`, providerRef: 'mock-' + idNumber.slice(-4) };
    },
  };
}
