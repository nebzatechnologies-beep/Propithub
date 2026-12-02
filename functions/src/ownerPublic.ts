/**
 * Builds the key-free public copy of an owner account (ownerPublic/{ownerId}).
 *
 * owners/{id} holds gateway secret keys and subscription ids, so only the owner can read it. The owner's
 * residents, managers and staff read this copy instead. It is built with an ALLOW-LIST for payment methods:
 * anything not named here (a secret, a new field nobody reviewed) is never copied.
 */
type Dict = Record<string, any>;

const pick = (src: Dict | undefined, keys: string[]): Dict => {
  const out: Dict = {};
  if (!src) return out;
  for (const k of keys) if (src[k] !== undefined) out[k] = src[k];
  return out;
};

export function sanitizePaymentMethods(pm: Dict | undefined): Dict | undefined {
  if (!pm) return undefined;
  return {
    cash: pick(pm.cash, ['enabled', 'instructions']),
    upi: pick(pm.upi, ['enabled', 'upiId', 'qrImage', 'merchantName']),
    bank: pick(pm.bank, ['enabled', 'accountName', 'accountNumber', 'bankName', 'country', 'routing', 'branch', 'ifsc', 'swift', 'iban']),
    paypal: pick(pm.paypal, ['enabled', 'email', 'clientId', 'connected', 'mode']),
    razorpay: pick(pm.razorpay, ['enabled', 'keyId', 'connected', 'mode']),
    stripe: pick(pm.stripe, ['enabled', 'pubKey', 'connected', 'mode']),
    easebuzz: pick(pm.easebuzz, ['enabled', 'merchantKey', 'subMerchantId', 'connected', 'mode']),
    mock: pick(pm.mock, ['enabled', 'connected']),
    activeGateway: pm.activeGateway,
  };
}

const DROP_TOP_LEVEL = new Set(['subscriptionMandate', 'paymentMethods']);

export function buildOwnerPublic(ownerId: string, owner: Dict | undefined, user: Dict | undefined): Dict {
  const out: Dict = {};
  for (const [k, v] of Object.entries(owner || {})) {
    if (DROP_TOP_LEVEL.has(k)) continue;
    if (/secret|salt|token|password|apikey/i.test(k)) continue;
    out[k] = v;
  }
  out.ownerId = ownerId;
  const pm = sanitizePaymentMethods(owner?.paymentMethods);
  if (pm) out.paymentMethods = pm;
  // Who the landlord is, for the people in their tree
  out.displayName = user?.displayName || user?.name || out.displayName || 'Property Owner';
  out.email = user?.email || out.email || '';
  out.phone = user?.phone || out.phone || '';
  out.updatedAt = new Date().toISOString();
  return out;
}
