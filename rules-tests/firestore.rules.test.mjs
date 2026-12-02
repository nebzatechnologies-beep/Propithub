// Firestore security-rules tests. Run through the emulator:
//   firebase emulators:exec --only firestore --project demo-propithub "npm test"
//
// RULES_MODE=new (default): attacks must be BLOCKED and legitimate actions must WORK.
// RULES_MODE=old: used on the pre-fix rules to PROVE each attack really worked before the fix.
import { readFileSync } from 'node:fs';
import { describe, it, before, after, beforeEach } from 'node:test';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, getDoc } from 'firebase/firestore';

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
  legit('first login of a provisioned manager/staff creates their profile', () =>
    setDoc(doc(as('NEW3'), 'users/NEW3'), { id: 'NEW3', role: 'staff', ownerId: 'OWNER' }));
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
    await setDoc(doc(as('OWNER'), 'invoices/INV3'), { id: 'INV3', ownerId: 'OWNER', tenantId: 'TEN2', total: 5 });
    await updateDoc(doc(as('OWNER'), 'units/U1'), { rent: 1200 });
    await setDoc(doc(as('OWNER'), 'properties/P2'), { id: 'P2', ownerId: 'OWNER', name: 'Oak' });
  });
  legit('a manager edits a property and a unit', async () => {
    await updateDoc(doc(as('MGR'), 'properties/P1'), { name: 'Maple Court' });
    await updateDoc(doc(as('MGR'), 'units/U1'), { rent: 1100 });
  });
  legit('staff write schedules and read units', async () => {
    await setDoc(doc(as('STAFF'), 'staffSchedules/S1'), { id: 'S1', staffId: 'STAFF' });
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
