// Seeds the Firebase emulators with two owners' trees plus a superadmin, exactly as the apps expect them.
import admin from 'firebase-admin';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { buildOwnerPublic } = require('../functions/lib/ownerPublic.js');

process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= '127.0.0.1:9099';
admin.initializeApp({ projectId: 'demo-propithub' });
admin.firestore().settings({ ignoreUndefinedProperties: true });
const db = admin.firestore();
const auth = admin.auth();
import { ACCOUNTS, PASSWORD } from './accounts.mjs';
const now = new Date().toISOString();
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

async function put(path, data) { await db.doc(path).set(data); }

for (const a of Object.values(ACCOUNTS)) {
  await auth.createUser({ uid: a.uid, email: a.email, password: PASSWORD, displayName: a.name, emailVerified: true });
  await put(`users/${a.uid}`, {
    id: a.uid, email: a.email, displayName: a.name, role: a.role, phone: '+91 90000 00000', status: 'active',
    createdAt: now, ...(a.ownerId ? { ownerId: a.ownerId, ownerName: 'Olive Owner' } : {}), plan: a.role === 'owner' ? 'Pro' : undefined,
    hasCompletedTour: true,
  });
}

// Plans
await put('plans/pro', { id: 'pro', name: 'Pro', price: 999, currency: 'INR', billing: 'monthly', properties: 20, units: 200, tenants: 200, staff: 20, managers: 10, status: 'active', features: ['Everything'] });
await put('plans/starter', { id: 'starter', name: 'Starter', price: 0, currency: 'INR', billing: 'monthly', properties: 2, units: 10, tenants: 10, staff: 2, managers: 1, status: 'active', features: ['Basics'] });
await put('platformConfig/trialPolicy', { defaultTrialDays: 14, annualDiscountPercent: 20 });

const seedOwner = async (ownerId, tag, secret) => {
  const ownerDoc = {
    ownerId, planId: 'pro', planName: 'Pro', planStatus: 'active', subscriptionEndsAt: day(300), billingCycle: 'monthly',
    subscriptionMandate: { autoRenew: true, status: 'active', activeGateway: 'razorpay', subscriptionId: `sub_${tag}_PRIVATE`, currentPlanId: 'pro', billingCycle: 'monthly', failureCount: 0 },
    paymentMethods: {
      cash: { enabled: true, instructions: 'Hand to manager' },
      upi: { enabled: true, upiId: `${tag}@upi`, qrImage: null },
      bank: { enabled: true, accountName: `${tag} Estates`, accountNumber: '1234567890', country: 'India', routing: 'HDFC0001' },
      paypal: { enabled: false, email: '', secret: `pp_secret_${secret}` },
      razorpay: { enabled: true, keyId: `rzp_live_${tag}`, keySecret: `rzp_secret_${secret}`, connected: true, mode: 'live' },
      stripe: { enabled: false, pubKey: '', secretKey: `sk_${secret}`, webhookSecret: `whsec_${secret}` },
    },
    lateFeeConfig: { enabled: true, graceDays: 3, type: 'percent', value: 2 },
  };
  await put(`owners/${ownerId}`, ownerDoc);
  await put(`ownerPublic/${ownerId}`, buildOwnerPublic(ownerId, ownerDoc, { displayName: tag === 'o1' ? 'Olive Owner' : 'Rival Owner', email: `${tag}@propithub.test`, phone: '+91 90000 00000' }));
};
await seedOwner('u_owner1', 'o1', 'ONE');
await seedOwner('u_owner2', 'o2', 'TWO');

const tree = async (o) => {
  const { ownerId, p, u1, u2, tenantId, tenantName, tenantEmail, inv, ag, tk, tag } = o;
  await put(`properties/${p}`, { id: p, ownerId, name: `${tag} Heights`, address: { line1: '1 Main Road', city: 'Pune', state: 'MH', country: 'India', postalCode: '411001' }, amenities: ['Lift', 'Parking'], images: [], unitCount: 2, occupied: 1, createdAt: now, country: 'India', currency: 'INR', propertyStructure: 'multi_unit', propertyCategory: 'residential', assignedManagerId: ownerId === 'u_owner1' ? 'u_mgr1' : undefined });
  await put(`units/${u1}`, { id: u1, propertyId: p, propertyName: `${tag} Heights`, ownerId, unitNumber: '101', rent: 25000, deposit: 50000, currency: 'INR', status: 'occupied', isListedPublicly: false, tenant: tenantName, currentTenantId: tenantId, country: 'India' });
  await put(`units/${u2}`, { id: u2, propertyId: p, propertyName: `${tag} Heights`, ownerId, unitNumber: '102', rent: 22000, deposit: 44000, currency: 'INR', status: 'vacant', isListedPublicly: true, tenant: null, country: 'India', furnishing: 'Semi-Furnished', bathrooms: 2, images: [] });
  await put(`tenants/${tenantId}`, { id: tenantId, name: tenantName, email: tenantEmail, phone: '+91 91111 11111', unit: '101', owner: 'Owner', ownerId, leaseStart: day(-60), leaseEnd: day(300), rent: 25000, deposit: 50000, rating: 4.5, unitsRented: [u1], history: [], kycDocuments: [], propertyId: p, propertyName: `${tag} Heights`, currency: 'INR', status: 'active' });
  await put(`agreements/${ag}`, { id: ag, ownerId, propertyId: p, propertyName: `${tag} Heights`, unit: '101', unitId: u1, tenant: tenantName, tenantId, tenantEmail, status: 'active', rent: 25000, deposit: 50000, currency: 'INR', startDate: day(-60), endDate: day(300), createdAt: now });
  await put(`invoices/${inv}1`, { id: `${inv}1`, ownerId, tenantId, tenant: tenantName, tenantEmail, unit: '101', propertyId: p, propertyName: `${tag} Heights`, invoiceType: 'rent', amount: 25000, tax: 0, total: 25000, due: day(5), issueDate: day(-5), status: 'sent', items: [{ description: 'Monthly rent', amount: 25000 }] });
  await put(`invoices/${inv}2`, { id: `${inv}2`, ownerId, tenantId, tenant: tenantName, tenantEmail, unit: '101', propertyId: p, propertyName: `${tag} Heights`, invoiceType: 'rent', amount: 25000, tax: 0, total: 25000, due: day(-25), issueDate: day(-35), paidAt: day(-26), status: 'paid', paymentMethodUsed: 'UPI', receiptNumber: `REC-${tag}-1`, items: [{ description: 'Monthly rent', amount: 25000 }] });
  await put(`payments/${inv}-pay`, { id: `${inv}-pay`, ownerId, tenantId, tenant: tenantName, unit: '101', propertyId: p, amount: 25000, method: 'UPI', status: 'completed', date: day(-26), invoiceId: `${inv}2`, type: 'rent' });
  await put(`tickets/${tk}`, { id: tk, ownerId, tenantId, tenant: tenantName, unit: '101', propertyId: p, title: 'Leaking tap', description: 'Kitchen tap leaks', category: 'plumbing', priority: 'medium', status: 'open', assignedTo: null, createdAt: now });
  await put(`enquiries/ENQ-${tag}`, { id: `ENQ-${tag}`, propertyId: p, unitId: u2, ownerId, prospectName: `Prospect ${tag}`, prospectEmail: `prospect-${tag}@mail.test`, prospectPhone: '+91 98888 88888', message: 'Is it available?', status: 'new', createdAt: now });
  await put(`announcements/AN-${tag}`, { id: `AN-${tag}`, ownerId, title: `Water shutdown ${tag}`, body: 'Tomorrow 10-12', priority: 'normal', category: 'maintenance', status: 'published', createdAt: now, propertyIds: [p] });
  await put(`notifications/N-${tenantId}`, { id: `N-${tenantId}`, userId: tenantId, title: 'Rent due soon', body: 'Rent due in 5 days', category: 'bills', isRead: false, createdAt: now });
  await put(`notifications/N-${ownerId}`, { id: `N-${ownerId}`, userId: ownerId, title: 'New enquiry', body: 'A prospect enquired', category: 'leasing', isRead: false, createdAt: now });
  await put(`auditLog/AUD-${tag}`, { id: `AUD-${tag}`, ownerId, actor: 'Owner', actorRole: 'owner', action: 'Invoice sent', category: 'financial', detail: 'Rent invoice', time: now, timestamp: now });
  await put(`platformInvoices/PI-${tag}`, { id: `PI-${tag}`, ownerId, planName: 'Pro', amount: 999, currency: 'INR', status: 'paid', createdAt: now });
  await put(`managerPayouts/MP-${tag}`, { id: `MP-${tag}`, ownerId, managerId: ownerId === 'u_owner1' ? 'u_mgr1' : 'u_none', amount: 5000, status: 'paid', createdAt: now });
};
await tree({ ownerId: 'u_owner1', p: 'P1', u1: 'U1', u2: 'U2', tenantId: 'u_ten1', tenantName: 'Tia Tenant', tenantEmail: 'tenant1@propithub.test', inv: 'INV-A', ag: 'AG1', tk: 'TK1', tag: 'o1' });
await put('tenants/u_ten2', { id: 'u_ten2', name: 'Theo Tenant', email: 'tenant2@propithub.test', phone: '+91 92222 22222', unit: 'Unassigned', owner: 'Owner', ownerId: 'u_owner1', leaseStart: '', leaseEnd: '', rent: 0, deposit: 0, rating: 5, unitsRented: [], history: [], kycDocuments: [] });
await put('invoices/INV-B1', { id: 'INV-B1', ownerId: 'u_owner1', tenantId: 'u_ten2', tenant: 'Theo Tenant', tenantEmail: 'tenant2@propithub.test', unit: '102', propertyId: 'P1', invoiceType: 'rent', amount: 22000, tax: 0, total: 22000, due: day(3), issueDate: day(-2), status: 'sent', items: [{ description: 'Monthly rent', amount: 22000 }] });
await tree({ ownerId: 'u_owner2', p: 'P2', u1: 'U3', u2: 'U4', tenantId: 'u_ten3', tenantName: 'Rival Tenant', tenantEmail: 'tenant3@propithub.test', inv: 'INV-C', ag: 'AG2', tk: 'TK2', tag: 'o2' });
await put('propertyManagers/u_mgr1', { id: 'u_mgr1', ownerId: 'u_owner1', name: 'Mona Manager', email: 'manager1@propithub.test', phone: '+91 93333 33333', status: 'active', propertyId: 'P1', assignedProperties: ['P1'] });
await put('staff/u_staff1', { id: 'u_staff1', ownerId: 'u_owner1', name: 'Sam Staff', email: 'staff1@propithub.test', phone: '+91 94444 44444', role: 'Plumber', specialty: 'Plumbing', status: 'active' });

// Hierarchy sanity: the key-free copy must never carry a secret
const pub = JSON.stringify((await db.doc('ownerPublic/u_owner1').get()).data());
if (/rzp_secret|pp_secret|sk_ONE|whsec_|sub_o1_PRIVATE/.test(pub)) { console.error('LEAK in ownerPublic:', pub); process.exit(2); }
console.log('seeded ok; ownerPublic carries no secrets');
