// Firestore security-rules tests. Run through the emulator:
//   firebase emulators:exec --only firestore --project demo-propithub "npm test"
//
// RULES_MODE=new (default): attacks must be BLOCKED and legitimate actions must WORK.
// RULES_MODE=old: used on the pre-fix rules to PROVE each attack really worked before the fix.
import { readFileSync } from 'node:fs';
import { describe, it, before, after, beforeEach } from 'node:test';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, getDoc, getDocs, collection, query, where, or, deleteDoc } from 'firebase/firestore';

const MODE = process.env.RULES_MODE === 'old' ? 'old' : 'new';
const RULES = process.env.RULES_FILE || '../firestore.rules';

let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-propithub',
    firestore: { rules: readFileSync(RULES, 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});
after(async () => { await env?.cleanup(); });

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'users/SUPER'), { id: 'SUPER', role: 'superadmin', email: 'root@propithub.com' });
    await setDoc(doc(db, 'users/OWNER'), { id: 'OWNER', role: 'owner', email: 'o@x.com', displayName: 'Olive' });
    await setDoc(doc(db, 'owners/OWNER'), { ownerId: 'OWNER', planStatus: 'active' });
    await setDoc(doc(db, 'users/TEN1'), { id: 'TEN1', role: 'tenant', ownerId: 'OWNER', email: 't1@x.com' });
    await setDoc(doc(db, 'tenants/TEN1'), { id: 'TEN1', ownerId: 'OWNER' });
    await setDoc(doc(db, 'users/TEN2'), { id: 'TEN2', role: 'tenant', ownerId: 'OWNER', email: 't2@x.com' });
    await setDoc(doc(db, 'tenants/TEN2'), { id: 'TEN2', ownerId: 'OWNER' });
    await setDoc(doc(db, 'users/MGR'), { id: 'MGR', role: 'manager', ownerId: 'OWNER' });
    await setDoc(doc(db, 'propertyManagers/MGR'), { id: 'MGR', ownerId: 'OWNER' });
    await setDoc(doc(db, 'users/STAFF'), { id: 'STAFF', role: 'staff', ownerId: 'OWNER' });
    await setDoc(doc(db, 'staff/STAFF'), { id: 'STAFF', ownerId: 'OWNER' });
    await setDoc(doc(db, 'units/U1'), { id: 'U1', ownerId: 'OWNER', unitNumber: '101', rent: 1000, status: 'vacant' });
    await setDoc(doc(db, 'properties/P1'), { id: 'P1', ownerId: 'OWNER', name: 'Maple' });
    await setDoc(doc(db, 'invoices/INV1'), { id: 'INV1', ownerId: 'OWNER', tenantId: 'TEN1', total: 1000, status: 'pending' });
    await setDoc(doc(db, 'invoices/INV2'), { id: 'INV2', ownerId: 'OWNER', tenantId: 'TEN2', total: 1000, status: 'pending' });
    // A rival owner with their own tree
    await setDoc(doc(db, 'users/OWNER2'), { id: 'OWNER2', role: 'owner', email: 'o2@x.com' });
    await setDoc(doc(db, 'owners/OWNER2'), { ownerId: 'OWNER2', planStatus: 'active', paymentMethods: { razorpay: { keySecret: 'rzp_secret_2' } } });
    await setDoc(doc(db, 'users/TEN3'), { id: 'TEN3', role: 'tenant', ownerId: 'OWNER2', email: 't3@x.com' });
    await setDoc(doc(db, 'tenants/TEN3'), { id: 'TEN3', ownerId: 'OWNER2' });
    await setDoc(doc(db, 'invoices/INV3'), { id: 'INV3', ownerId: 'OWNER2', tenantId: 'TEN3', total: 900, status: 'pending' });
    await setDoc(doc(db, 'properties/P3'), { id: 'P3', ownerId: 'OWNER2', name: 'Birch' });
    await setDoc(doc(db, 'units/U3'), { id: 'U3', ownerId: 'OWNER2', unitNumber: '9', status: 'vacant', isListedPublicly: true });
    await setDoc(doc(db, 'units/U2'), { id: 'U2', ownerId: 'OWNER', unitNumber: '102', status: 'occupied', currentTenantId: 'TEN1' });
    await setDoc(doc(db, 'tickets/TK0'), { id: 'TK0', ownerId: 'OWNER', tenantId: 'TEN1' });
    await setDoc(doc(db, 'tickets/TK3'), { id: 'TK3', ownerId: 'OWNER2', tenantId: 'TEN3' });
    await setDoc(doc(db, 'owners/OWNER'), { ownerId: 'OWNER', planStatus: 'active', paymentMethods: { razorpay: { keySecret: 'rzp_secret_1' } } });
    await setDoc(doc(db, 'ownerPublic/OWNER'), { ownerId: 'OWNER', displayName: 'Olive' });
    await setDoc(doc(db, 'enquiries/ENQ1'), { id: 'ENQ1', ownerId: 'OWNER', prospectEmail: 'p@x.com', prospectPhone: '999' });
    await setDoc(doc(db, 'enquiries/ENQ3'), { id: 'ENQ3', ownerId: 'OWNER2', prospectEmail: 'q@x.com', prospectPhone: '888' });
    await setDoc(doc(db, 'managerPayouts/MP1'), { id: 'MP1', ownerId: 'OWNER', managerId: 'MGR' });
    await setDoc(doc(db, 'platformInvoices/PI1'), { id: 'PI1', ownerId: 'OWNER' });
    await setDoc(doc(db, 'auditLog/A1'), { id: 'A1', ownerId: 'OWNER' });
    await setDoc(doc(db, 'auditLog/A3'), { id: 'A3', ownerId: 'OWNER2' });
    await setDoc(doc(db, 'notifications/N1'), { id: 'N1', userId: 'TEN1' });
    await setDoc(doc(db, 'notifications/N2'), { id: 'N2', userId: 'OWNER' });
  });
});

const as = (uid) => env.authenticatedContext(uid).firestore();
const anon = () => env.unauthenticatedContext().firestore();

// An attack must succeed on the old rules (proof of the hole) and fail on the fixed rules.
const attack = (name, fn) =>
  it(`ATTACK ${name}  [${MODE === 'old' ? 'expected to WORK on old rules' : 'must be BLOCKED'}]`, () =>
    MODE === 'old' ? assertSucceeds(fn()) : assertFails(fn()));
// A legitimate action must work on both.
const legit = (name, fn) => it(`LEGIT  ${name}`, () => assertSucceeds(fn()));
// Already blocked before the fix; must stay blocked.
const blocked = (name, fn) => it(`BLOCKED ${name}`, () => assertFails(fn()));

describe('superadmin takeover', () => {
  attack('a new account creates its own superadmin profile', () =>
    setDoc(doc(as('NEWUSER'), 'users/NEWUSER'), { id: 'NEWUSER', role: 'superadmin', email: 'evil@x.com' }));
  attack('a new account creates its own admin profile', () =>
    setDoc(doc(as('NEWUSER'), 'users/NEWUSER'), { id: 'NEWUSER', role: 'admin' }));
  attack('an owner promotes themself to superadmin', () =>
    updateDoc(doc(as('OWNER'), 'users/OWNER'), { role: 'superadmin' }));
  attack('an owner promotes a tenant to superadmin', () =>
    updateDoc(doc(as('OWNER'), 'users/TEN1'), { role: 'superadmin' }));
  attack('an owner demotes the real superadmin (lock-out)', () =>
    updateDoc(doc(as('OWNER'), 'users/SUPER'), { role: 'tenant' }));
  attack('a manager promotes a tenant to superadmin', () =>
    updateDoc(doc(as('MGR'), 'users/TEN1'), { role: 'superadmin' }));
  attack('a tenant requests a superadmin claim for themself', () =>
    setDoc(doc(as('TEN1'), 'userClaimRequests/TEN1'), { uid: 'TEN1', role: 'superadmin', processed: false }));
  attack('an owner requests a superadmin claim for a tenant', () =>
    setDoc(doc(as('OWNER'), 'userClaimRequests/TEN1'), { uid: 'TEN1', role: 'superadmin', processed: false }));
  attack('an owner creates a users profile with the superadmin role for someone else', () =>
    setDoc(doc(as('OWNER'), 'users/FAKE'), { id: 'FAKE', role: 'superadmin' }));
  blocked('a tenant changes their own role', () => updateDoc(doc(as('TEN1'), 'users/TEN1'), { role: 'superadmin' }));
  blocked('an unauthenticated visitor creates a users profile', () =>
    setDoc(doc(anon(), 'users/ANON'), { id: 'ANON', role: 'superadmin' }));
});

describe('payments and units', () => {
  attack("a tenant marks ANOTHER tenant's invoice paid", () =>
    updateDoc(doc(as('TEN1'), 'invoices/INV2'), { status: 'paid' }));
  attack("a tenant edits a unit's rent", () => updateDoc(doc(as('TEN1'), 'units/U1'), { rent: 1 }));
  attack('a tenant creates an invoice for someone else', () =>
    setDoc(doc(as('TEN1'), 'invoices/FAKE'), { id: 'FAKE', tenantId: 'TEN2', ownerId: 'OWNER', total: 5 }));
  attack("a tenant rewrites another tenant's payment", () =>
    setDoc(doc(as('TEN1'), 'payments/PAY-X'), { id: 'PAY-X', tenantId: 'TEN2', amount: 1 }));
});

describe('legitimate flows still work', () => {
  legit('a person signs up as an owner', () =>
    setDoc(doc(as('NEW1'), 'users/NEW1'), { id: 'NEW1', role: 'owner', email: 'n@x.com' }));
  legit('a person signs up as a tenant', () =>
    setDoc(doc(as('NEW2'), 'users/NEW2'), { id: 'NEW2', role: 'tenant', email: 'n2@x.com' }));
  legit('an owner onboards a tenant (users profile, role tenant)', () =>
    setDoc(doc(as('OWNER'), 'users/TEN9'), { id: 'TEN9', role: 'tenant', ownerId: 'OWNER' }));
  legit('an owner provisions a staff member', () =>
    setDoc(doc(as('OWNER'), 'users/ST9'), { id: 'ST9', role: 'staff', ownerId: 'OWNER' }));
  legit('an owner provisions a manager', () =>
    setDoc(doc(as('OWNER'), 'users/MG9'), { id: 'MG9', role: 'manager', ownerId: 'OWNER' }));
  legit('an owner requests tenant claims for a new resident', () =>
    setDoc(doc(as('OWNER'), 'userClaimRequests/TEN9'), { uid: 'TEN9', role: 'tenant', ownerId: 'OWNER', processed: false }));
  legit('a user edits their own profile', () =>
    updateDoc(doc(as('TEN1'), 'users/TEN1'), { displayName: 'New Name', phone: '999' }));
  legit('an owner links a tenant to their ownerId (merge update)', () =>
    setDoc(doc(as('OWNER'), 'users/TEN1'), { ownerId: 'OWNER' }, { merge: true }));
  legit("a tenant links themself to an owner after paying a deposit", () =>
    setDoc(doc(as('TEN1'), 'users/TEN1'), { ownerId: 'OWNER' }, { merge: true }));
  legit('a tenant pays their own invoice', () =>
    updateDoc(doc(as('TEN1'), 'invoices/INV1'), { status: 'paid', paidAt: 'now' }));
  legit('a tenant records their own payment', () =>
    setDoc(doc(as('TEN1'), 'payments/PAY1'), { id: 'PAY1', tenantId: 'TEN1', ownerId: 'OWNER', amount: 1000 }));
  legit('a tenant marks the unit occupied after the deposit', () =>
    setDoc(doc(as('TEN1'), 'units/U1'), { status: 'occupied', tenant: 'T', currentTenantId: 'TEN1' }, { merge: true }));
  legit('an owner writes invoices, units and properties', async () => {
    await setDoc(doc(as('OWNER'), 'invoices/INV9'), { id: 'INV9', ownerId: 'OWNER', tenantId: 'TEN2', total: 5 });
    await updateDoc(doc(as('OWNER'), 'units/U1'), { rent: 1200 });
    await setDoc(doc(as('OWNER'), 'properties/P2'), { id: 'P2', ownerId: 'OWNER', name: 'Oak' });
  });
  legit('a manager edits a property and a unit', async () => {
    await updateDoc(doc(as('MGR'), 'properties/P1'), { name: 'Maple Court' });
    await updateDoc(doc(as('MGR'), 'units/U1'), { rent: 1100 });
  });
  legit('staff write schedules and read units', async () => {
    await setDoc(doc(as('STAFF'), 'staffSchedules/S1'), { id: 'S1', staffId: 'STAFF', ownerId: 'OWNER' });
    await getDoc(doc(as('STAFF'), 'units/U1'));
  });
  legit('a tenant raises a maintenance ticket', () =>
    setDoc(doc(as('TEN1'), 'tickets/TK1'), { id: 'TK1', tenantId: 'TEN1', ownerId: 'OWNER' }));
  legit('an owner saves their payment settings', () =>
    setDoc(doc(as('OWNER'), 'owners/OWNER'), { planStatus: 'active', paymentMethods: {} }, { merge: true }));
  legit('the superadmin changes any role', () => updateDoc(doc(as('SUPER'), 'users/TEN2'), { role: 'manager' }));
  legit('the superadmin creates another admin profile', () =>
    setDoc(doc(as('SUPER'), 'users/ADM2'), { id: 'ADM2', role: 'admin' }));
  legit('the superadmin edits plans', () => setDoc(doc(as('SUPER'), 'plans/pro'), { name: 'Pro' }));
  legit('the superadmin edits their own profile', () =>
    updateDoc(doc(as('SUPER'), 'users/SUPER'), { displayName: 'Root' }));
  blocked('an owner edits platform config', () => setDoc(doc(as('OWNER'), 'platformConfig/landing'), { x: 1 }));
  blocked('a tenant edits plans', () => setDoc(doc(as('TEN1'), 'plans/free'), { x: 1 }));
  blocked('anyone reads platform secrets', () => getDoc(doc(as('SUPER'), 'platformSecrets/gateways')));
});

// ------------------------------------------------------------------------------------------------
// ACCESS FOLLOWS THE TREE. Each case replays the exact query shape the apps run for that role.
// Old rules let every signed-in user read every collection, so these are "attacks" in old mode.
// ------------------------------------------------------------------------------------------------
const q = (db, name, ...w) => getDocs(query(collection(db, name), ...w));
const own = (id) => where('ownerId', '==', id);

describe('owner sees only their own tree', () => {
  for (const c of ['tenants', 'properties', 'units', 'agreements', 'invoices', 'payments', 'tickets', 'moveouts',
    'renewals', 'tenancyRequests', 'cashClaims', 'depositSettlements', 'managerPayouts', 'communicationLogs',
    'enquiries', 'staff', 'propertyManagers', 'announcements', 'agreementTemplates', 'platformInvoices', 'auditLog', 'users']) {
    legit(`owner reads own ${c}`, () => q(as('OWNER'), c, own('OWNER')));
  }
  for (const c of ['tenants', 'units', 'invoices', 'tickets', 'enquiries', 'users', 'auditLog', 'managerPayouts']) {
    attack(`owner reads ANOTHER owner's ${c}`, () => q(as('OWNER'), c, own('OWNER2')));
    attack(`owner reads whole ${c} collection`, () => getDocs(collection(as('OWNER'), c)));
  }
  attack("owner reads another owner's settings and gateway secret", () => getDoc(doc(as('OWNER'), 'owners/OWNER2')));
  legit('owner reads their own settings', () => getDoc(doc(as('OWNER'), 'owners/OWNER')));
  attack("owner edits another owner's invoice", () => updateDoc(doc(as('OWNER2'), 'invoices/INV1'), { status: 'paid' }));
  attack("owner overwrites another owner's property", () =>
    setDoc(doc(as('OWNER2'), 'properties/P1'), { id: 'P1', ownerId: 'OWNER2', name: 'Stolen' }));
  attack('owner plants a record in another owner\'s tree', () =>
    setDoc(doc(as('OWNER2'), 'invoices/PLANT'), { id: 'PLANT', ownerId: 'OWNER', tenantId: 'TEN1' }));
  attack("owner edits a tenant that belongs to another owner", () => updateDoc(doc(as('OWNER2'), 'users/TEN1'), { phone: '1' }));
  legit('owner creates a property in their tree', () =>
    setDoc(doc(as('OWNER'), 'properties/PNEW'), { id: 'PNEW', ownerId: 'OWNER', name: 'New' }));
});

describe('manager sees residents, not the owner\'s private data', () => {
  for (const c of ['tenants', 'properties', 'units', 'invoices', 'payments', 'tickets', 'agreements', 'enquiries', 'staff', 'propertyManagers']) {
    legit(`manager reads their owner's ${c}`, () => q(as('MGR'), c, own('OWNER')));
  }
  legit('manager lists the residents of their owner', () => q(as('MGR'), 'users', own('OWNER'), where('role', '==', 'tenant')));
  attack("manager lists ALL users of their owner (owner/staff profiles)", () => q(as('MGR'), 'users', own('OWNER')));
  attack("manager reads the owner's settings and gateway secret", () => getDoc(doc(as('MGR'), 'owners/OWNER')));
  attack("manager reads the owner's platform invoices", () => q(as('MGR'), 'platformInvoices', own('OWNER')));
  attack("manager reads the owner's manager payouts", () => q(as('MGR'), 'managerPayouts', own('OWNER')));
  legit('manager reads their own payouts', () => q(as('MGR'), 'managerPayouts', where('managerId', '==', 'MGR')));
  legit("manager reads the owner's key-free public profile", () => getDoc(doc(as('MGR'), 'ownerPublic/OWNER')));
  attack('manager reads another owner\'s tenants', () => q(as('MGR'), 'tenants', own('OWNER2')));
  attack('manager reads another owner\'s invoices', () => q(as('MGR'), 'invoices', own('OWNER2')));
  attack('manager edits another owner\'s property', () => updateDoc(doc(as('MGR'), 'properties/P3'), { name: 'x' }));
  attack('manager rewrites the audit log', () => updateDoc(doc(as('MGR'), 'auditLog/A1'), { x: 1 }));
  legit('manager edits their owner\'s unit', () => updateDoc(doc(as('MGR'), 'units/U1'), { rent: 1111 }));
  legit('manager records an invoice for their owner\'s tenant', () =>
    setDoc(doc(as('MGR'), 'invoices/INVM'), { id: 'INVM', ownerId: 'OWNER', tenantId: 'TEN1', total: 5 }));
});

describe('staff only see maintenance work', () => {
  legit('staff read their owner\'s tickets', () => q(as('STAFF'), 'tickets', own('OWNER')));
  legit('staff read their owner\'s units and properties', async () => {
    await q(as('STAFF'), 'units', own('OWNER'));
    await q(as('STAFF'), 'properties', own('OWNER'));
  });
  legit('staff update a ticket in their tree', () => updateDoc(doc(as('STAFF'), 'tickets/TK0'), { status: 'in_progress' }));
  attack('staff read invoices', () => q(as('STAFF'), 'invoices', own('OWNER')));
  attack('staff read payments', () => q(as('STAFF'), 'payments', own('OWNER')));
  attack('staff read tenant records', () => q(as('STAFF'), 'tenants', own('OWNER')));
  attack('staff read tenant profiles', () => q(as('STAFF'), 'users', own('OWNER')));
  attack("staff read the owner's settings", () => getDoc(doc(as('STAFF'), 'owners/OWNER')));
  attack('staff edit a unit', () => updateDoc(doc(as('STAFF'), 'units/U1'), { rent: 1 }));
  attack('staff read another owner\'s tickets', () => q(as('STAFF'), 'tickets', own('OWNER2')));
});

describe('a tenant only sees their own records', () => {
  legit('tenant reads own invoices', () => q(as('TEN1'), 'invoices', where('tenantId', '==', 'TEN1')));
  legit('tenant reads own invoices (with owner clause)', () => q(as('TEN1'), 'invoices', own('OWNER'), where('tenantId', '==', 'TEN1')));
  legit('tenant reads own tickets, payments, agreements, requests, move-outs, settlements', async () => {
    for (const c of ['tickets', 'payments', 'agreements', 'tenancyRequests', 'moveouts', 'depositSettlements', 'cashClaims', 'renewals']) {
      await q(as('TEN1'), c, where('tenantId', '==', 'TEN1'));
    }
  });
  legit('tenant reads their own tenant record and profile', async () => {
    await q(as('TEN1'), 'tenants', where('id', '==', 'TEN1'));
    await getDoc(doc(as('TEN1'), 'users/TEN1'));
  });
  legit('tenant reads units: their own plus public listings', () =>
    q(as('TEN1'), 'units', or(where('currentTenantId', '==', 'TEN1'), where('isListedPublicly', '==', true))));
  legit("tenant reads their landlord's key-free public profile", () => getDoc(doc(as('TEN1'), 'ownerPublic/OWNER')));
  legit("tenant reads their landlord's announcements", () => q(as('TEN1'), 'announcements', own('OWNER')));
  legit('tenant reads their own notifications', () => q(as('TEN1'), 'notifications', where('userId', '==', 'TEN1')));
  attack("tenant reads the whole invoices collection", () => getDocs(collection(as('TEN1'), 'invoices')));
  attack("tenant reads every invoice of their owner", () => q(as('TEN1'), 'invoices', own('OWNER')));
  attack("tenant reads another tenant's invoices", () => q(as('TEN1'), 'invoices', where('tenantId', '==', 'TEN2')));
  attack("tenant reads another tenant's profile", () => getDoc(doc(as('TEN1'), 'users/TEN2')));
  attack('tenant lists every user of their owner', () => q(as('TEN1'), 'users', own('OWNER')));
  attack('tenant reads all tenant records of their owner', () => q(as('TEN1'), 'tenants', own('OWNER')));
  attack('tenant reads all units of their owner', () => q(as('TEN1'), 'units', own('OWNER')));
  attack("tenant reads the owner's settings and gateway secrets", () => getDoc(doc(as('TEN1'), 'owners/OWNER')));
  attack("tenant reads another owner's public profile", () => getDoc(doc(as('TEN1'), 'ownerPublic/OWNER2')));
  attack('tenant reads enquirers\' contact details', () => q(as('TEN1'), 'enquiries', own('OWNER')));
  attack("tenant reads someone else's notifications", () => q(as('TEN1'), 'notifications', where('userId', '==', 'OWNER')));
  attack('tenant reads the audit log', () => q(as('TEN1'), 'auditLog', own('OWNER')));
  attack('tenant reads manager payouts', () => q(as('TEN1'), 'managerPayouts', own('OWNER')));
  attack('tenant reads platform invoices', () => q(as('TEN1'), 'platformInvoices', own('OWNER')));
  attack('tenant writes the public profile of their owner', () => setDoc(doc(as('TEN1'), 'ownerPublic/OWNER'), { x: 1 }));
  attack('tenant edits their owner\'s settings', () => updateDoc(doc(as('TEN1'), 'owners/OWNER'), { planStatus: 'expired' }));
  attack('a self-made manager profile pointing at a victim owner', () =>
    setDoc(doc(as('NEWMGR'), 'users/NEWMGR'), { id: 'NEWMGR', role: 'manager', ownerId: 'OWNER' }));
  attack('a self-made staff profile pointing at a victim owner', () =>
    setDoc(doc(as('NEWSTF'), 'users/NEWSTF'), { id: 'NEWSTF', role: 'staff', ownerId: 'OWNER' }));
  attack('a tenant re-points themself at another owner', () => updateDoc(doc(as('TEN1'), 'users/TEN1'), { ownerId: 'OWNER2' }));
  attack('a manager re-points themself at another owner', () => updateDoc(doc(as('MGR'), 'users/MGR'), { ownerId: 'OWNER2' }));
  legit('a tenant with no owner yet attaches to one once', async () => {
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'users/LOOSE'), { id: 'LOOSE', role: 'tenant', email: 'l@x.com' }));
    await updateDoc(doc(as('LOOSE'), 'users/LOOSE'), { ownerId: 'OWNER' });
  });
});

describe('sign-up shapes the apps really use', () => {
  legit('mobile first sign-in creates an owner profile whose ownerId is itself', () =>
    setDoc(doc(as('NEWOWN'), 'users/NEWOWN'), { id: 'NEWOWN', role: 'owner', ownerId: 'NEWOWN', email: 'n@x.com' }));
  legit('web owner sign-up (no ownerId)', () =>
    setDoc(doc(as('NEWOWN2'), 'users/NEWOWN2'), { id: 'NEWOWN2', role: 'owner', email: 'n2@x.com' }));
  attack('a self-made owner profile that claims to belong to another owner', () =>
    setDoc(doc(as('NEWOWN3'), 'users/NEWOWN3'), { id: 'NEWOWN3', role: 'owner', ownerId: 'OWNER', email: 'n3@x.com' }));
});

describe('visitors and prospects', () => {
  legit('anyone can read published listings', () => q(anon(), 'units', where('isListedPublicly', '==', true)));
  attack('anyone reads every unit', () => getDocs(collection(anon(), 'units')));
  legit('a visitor submits an enquiry', () =>
    setDoc(doc(anon(), 'enquiries/NEWENQ'), { id: 'NEWENQ', ownerId: 'OWNER', prospectEmail: 'z@x.com' }));
  attack("a visitor reads enquirers' contact details", () => getDocs(collection(anon(), 'enquiries')));
  attack('a signed-in stranger reads enquiries', () => q(as('STRANGER'), 'enquiries', own('OWNER')));
  legit('anyone reads plans', () => getDocs(collection(anon(), 'plans')));
  legit('an owner reads enquiries sent to them', () => q(as('OWNER'), 'enquiries', own('OWNER')));
});

describe('superadmin sees everything', () => {
  for (const c of ['users', 'tenants', 'owners', 'invoices', 'enquiries', 'auditLog', 'platformInvoices', 'managerPayouts']) {
    legit(`superadmin reads all ${c}`, () => getDocs(collection(as('SUPER'), c)));
  }
  legit("superadmin reads another owner's settings", () => getDoc(doc(as('SUPER'), 'owners/OWNER2')));
});
