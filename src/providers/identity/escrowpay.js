// Identity checks through EscrowPay (used whenever PAYMENT_PROVIDER = escrowpay). EscrowPay holds money
// only for people and businesses it has verified itself, so its check replaces Monnify's: each check
// also makes the EscrowPay "party" (PAR_…) that the buyer pays from or the seller is paid to.
//   person:   NIN or BVN with the date of birth on that record (EscrowPay compares the date itself)
//   business: CAC number and company type (rc, bn, it, lp, llp); no date. The email must be exactly the
//             one on the CAC record (in the sandbox: cac-fixture@example.com)
// ₦80 per check, charged once per person. TrustGap never stores the NIN, BVN or full CAC number.
//
// EscrowPay verifies each identity once. Its party is labelled with a keyed fingerprint of the number
// (HMAC with APP_SECRET, not reversible), so the same person checking again (a buyer who later sells,
// a new phone number) is matched to their existing party instead of being refused.
import { createEscrowPayClient, onboardParty } from '../escrowpay/client.js';
import { hmacHex } from '../../lib/crypto.js';

export async function identityReference(appSecret, idType, idNumber) {
  const kind = idType === 'business' ? 'cac' : idType;
  return `tg-${kind}-${(await hmacHex(appSecret, `escrowpay-identity:${kind}:${idNumber}`)).slice(0, 40)}`;
}

export function createEscrowPayIdentity(ctx) {
  const client = createEscrowPayClient(ctx.env);
  return {
    name: 'escrowpay',
    makesParty: true,
    // With a test key, sandbox names ("SIMULATED …") pass TrustGap's own name checks (core/common.js).
    simulatedNames: client.isTest,
    async verify({ idType = 'nin', idNumber, dob, email, phone, name, companyType }) {
      const business = idType === 'business';
      try {
        const r = await onboardParty(client, {
          type: business ? 'business_registration' : idType,
          identifier: business ? `${String(companyType).toUpperCase()}${idNumber}` : idNumber,
          ...(business ? { company_type: companyType } : { date_of_birth: dob }),
          email,
          ...(phone ? { phone } : {}),
          ...(name ? { name } : {}),
          consent: true,
          external_reference: await identityReference(ctx.config.appSecret, idType, idNumber),
          country_code: 'NG',
        });
        if (r.pending) throw Object.assign(new Error('The check is still in progress. Please try again in a few minutes'), { retryable: true, definite: true });
        return { ...r, providerRef: r.partyId };
      } catch (err) {
        if (err.retryable || err.definite === false) {
          throw Object.assign(new Error(err.status || err.definite === false ? 'The identity service could not be reached. Please try again in a few minutes' : err.message), { retryable: true });
        }
        // EscrowPay's refusal in plain words (e.g. the date of birth doesn't match), without the URL.
        throw Object.assign(new Error(String(err.message).replace(/^EscrowPay [A-Z]+ \S+ failed \(\d+\): /, '').replace(/\.$/, '')), { retryable: false });
      }
    },
  };
}
