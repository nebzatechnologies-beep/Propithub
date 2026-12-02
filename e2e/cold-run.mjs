// COLD RUN: signs in as every role and opens every page, against the Firebase emulators running the real rules.
// Records permission errors, crashes, console errors and a screenshot per page, then probes the hierarchy with real
// tokens (what each role can and cannot read). Writes e2e/report.md + report.json.
import { chromium } from 'playwright';
import fs from 'node:fs';
import { ACCOUNTS, PASSWORD } from './accounts.mjs';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:4173';
const OUT = 'report'; fs.mkdirSync(`${OUT}/shots`, { recursive: true });

const ROUTES = {
  public: ['/', '/homes', '/homes/U2', '/terms', '/privacy', '/refund', '/contact', '/delete-account', '/login', '/admin-login', '/register', '/does-not-exist'],
  superadmin: ['overview', 'users', 'plans', 'invoices', 'connections', 'landing-cms', 'oversight', 'messages', 'settings'].map((r) => `/superadmin/${r}`),
  owner: ['dashboard', 'properties', 'tenants', 'leasing', 'vacates', 'payments', 'messages', 'maintenance', 'team', 'helpdesk', 'reviews', 'plan', 'subscription', 'settings'].map((r) => `/owner/${r}`),
  manager: ['dashboard', 'properties', 'leasing', 'payments', 'maintenance', 'settings'].map((r) => `/manager/${r}`),
  staff: ['dashboard', 'payments', 'ratings', 'settings'].map((r) => `/staff/${r}`),
  tenant: ['dashboard', 'lease', 'payments', 'support', 'trust', 'settings'].map((r) => `/tenant/${r}`),
};
const NOISE = /favicon|Download the React DevTools|net::ERR_ABORTED|googleapis\.com\/maps|maps\.googleapis|fonts\.g|gstatic|analytics|ERR_BLOCKED|Failed to load resource.*(404|net::)/i;
const PERM = /permission-denied|Missing or insufficient permissions|insufficient permissions/i;

const browser = await chromium.launch();
const results = [];

async function visit(page, role, route, sink) {
  sink.length = 0;
  const entry = { role, route, finalUrl: '', permission: [], errors: [], pageErrors: [], crashed: false, bodyStart: '' };
  try {
    await page.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1500);
    entry.finalUrl = page.url().replace(BASE, '');
    const body = (await page.locator('body').innerText().catch(() => '')) || '';
    entry.bodyStart = body.replace(/\s+/g, ' ').slice(0, 160);
    entry.crashed = /something went wrong|application error|unexpected error|cannot read prop/i.test(body);
  } catch (e) { entry.errors.push('navigation: ' + e.message.split('\n')[0]); }
  for (const m of sink) {
    if (m.kind === 'pageerror') entry.pageErrors.push(m.text);
    else if (PERM.test(m.text)) entry.permission.push(m.text.slice(0, 220));
    else if (m.kind === 'error' && !NOISE.test(m.text)) entry.errors.push(m.text.slice(0, 220));
  }
  await page.screenshot({ path: `${OUT}/shots/${role}${route.replace(/\//g, '_') || '_root'}.png`, fullPage: false }).catch(() => {});
  results.push(entry);
}

async function session(role, account, loginPath) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 850 } });
  const page = await ctx.newPage();
  const sink = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) sink.push({ kind: m.type() === 'error' ? 'error' : 'warn', text: m.text() }); });
  page.on('pageerror', (e) => sink.push({ kind: 'pageerror', text: String(e.message || e) }));
  if (account) {
    await page.goto(BASE + loginPath, { waitUntil: 'domcontentloaded' });
    await page.locator('input[type="email"]').first().fill(account.email);
    await page.locator('input[type="password"]').first().fill(PASSWORD);
    await page.locator('button[type="submit"]').first().click();
    await page.waitForTimeout(4000);
    if (role === 'superadmin') {
      // 2nd step is a client-side 6-digit screen; the real protection is the rules, so just satisfy the UI gate
      await page.evaluate(() => sessionStorage.setItem('propithub_admin_pin_verified', 'true'));
    }
    results.push({ role, route: `(login ${loginPath})`, finalUrl: page.url().replace(BASE, ''), permission: sink.filter((m) => PERM.test(m.text)).map((m) => m.text.slice(0, 200)), errors: [], pageErrors: [], crashed: false, bodyStart: '' });
  }
  for (const r of ROUTES[role]) await visit(page, role, r, sink);
  await ctx.close();
}

await session('public', null);
await session('superadmin', ACCOUNTS.superadmin, '/admin-login');
await session('owner', ACCOUNTS.owner, '/login');
await session('manager', ACCOUNTS.manager, '/login');
await session('staff', ACCOUNTS.staff, '/login');
await session('tenant', ACCOUNTS.tenant, '/login');
await browser.close();

// ---------------- hierarchy probe with real ID tokens against the emulator rules ----------------
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo';
const FS = 'http://127.0.0.1:8080/v1/projects/demo-propithub/databases/(default)/documents';
async function token(a) {
  const r = await fetch(AUTH, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: a.email, password: PASSWORD, returnSecureToken: true }) });
  return (await r.json()).idToken;
}
const get = async (tok, path) => {
  const r = await fetch(`${FS}/${path}`, { headers: tok ? { authorization: `Bearer ${tok}` } : {} });
  return { status: r.status, text: await r.text() };
};
const q = async (tok, coll, field, val) => {
  const r = await fetch(`${FS}:runQuery`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) },
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId: coll }], where: { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { stringValue: val } } } } }),
  });
  const j = await r.json().catch(() => null);
  const docs = Array.isArray(j) ? j.filter((x) => x.document).length : 0;
  const denied = Array.isArray(j) ? j.some((x) => x.error) : (j && j.error);
  return { status: r.status, docs, denied: Boolean(denied) || r.status >= 400 };
};
const T = {}; for (const [k, a] of Object.entries(ACCOUNTS)) T[k] = await token(a);
const probes = [];
const expect = (label, cond, detail = '') => probes.push({ label, ok: Boolean(cond), detail });

expect('owner reads own settings', (await get(T.owner, 'owners/u_owner1')).status === 200);
expect("owner CANNOT read rival's settings", (await get(T.owner, 'owners/u_owner2')).status === 403);
expect('owner lists own invoices', (await q(T.owner, 'invoices', 'ownerId', 'u_owner1')).docs >= 3);
expect("owner CANNOT list rival's invoices", (await q(T.owner, 'invoices', 'ownerId', 'u_owner2')).denied);
expect("owner CANNOT read rival's enquiries", (await q(T.owner, 'enquiries', 'ownerId', 'u_owner2')).denied);
expect('owner reads own enquiries', (await q(T.owner, 'enquiries', 'ownerId', 'u_owner1')).docs >= 1);
{ const r = await get(T.manager, 'owners/u_owner1'); expect("manager CANNOT read the owner's settings / gateway keys", r.status === 403); }
{ const r = await get(T.manager, 'ownerPublic/u_owner1'); expect("manager reads the owner's key-free profile", r.status === 200 && !/rzp_secret|sk_ONE|whsec_|sub_o1/.test(r.text), r.text.slice(0, 60)); }
expect("manager CANNOT list the owner's manager payouts", (await q(T.manager, 'managerPayouts', 'ownerId', 'u_owner1')).denied);
expect("manager CANNOT list the owner's platform invoices", (await q(T.manager, 'platformInvoices', 'ownerId', 'u_owner1')).denied);
expect("manager lists the owner's invoices", (await q(T.manager, 'invoices', 'ownerId', 'u_owner1')).docs >= 3);
expect("manager CANNOT list a rival owner's tenants", (await q(T.manager, 'tenants', 'ownerId', 'u_owner2')).denied);
expect('staff CANNOT list invoices', (await q(T.staff, 'invoices', 'ownerId', 'u_owner1')).denied);
expect('staff lists tickets of their owner', (await q(T.staff, 'tickets', 'ownerId', 'u_owner1')).docs >= 1);
expect('staff CANNOT read the owner settings', (await get(T.staff, 'owners/u_owner1')).status === 403);
{ const r = await q(T.tenant, 'invoices', 'tenantId', 'u_ten1'); expect('tenant lists only their own invoices', r.docs === 2 && !r.denied, `${r.docs} docs`); }
expect("tenant CANNOT list every invoice of their owner", (await q(T.tenant, 'invoices', 'ownerId', 'u_owner1')).denied);
expect("tenant CANNOT read another tenant's profile", (await get(T.tenant, 'users/u_ten2')).status === 403);
expect("tenant CANNOT read the owner's settings / gateway keys", (await get(T.tenant, 'owners/u_owner1')).status === 403);
expect("tenant reads the landlord's key-free profile", (await get(T.tenant, 'ownerPublic/u_owner1')).status === 200);
expect("tenant CANNOT read a rival owner's key-free profile", (await get(T.tenant, 'ownerPublic/u_owner2')).status === 403);
expect("tenant CANNOT list enquirers' contact details", (await q(T.tenant, 'enquiries', 'ownerId', 'u_owner1')).denied);
expect('anonymous visitor CANNOT list enquiries', (await q(null, 'enquiries', 'ownerId', 'u_owner1')).denied);
expect('superadmin reads any owner settings', (await get(T.superadmin, 'owners/u_owner2')).status === 200);
expect('superadmin lists any tree', (await q(T.superadmin, 'invoices', 'ownerId', 'u_owner2')).docs >= 3);

// ---------------- report ----------------
const bad = results.filter((r) => r.permission.length || r.pageErrors.length || r.crashed || r.errors.length);
const failedProbes = probes.filter((p) => !p.ok);
let md = `# Cold run report\n\n${results.length} page visits across ${Object.keys(ROUTES).length} roles; ${bad.length} with problems. ${probes.length - failedProbes.length}/${probes.length} hierarchy probes passed.\n\n`;
md += `## Hierarchy probes (real tokens, real rules)\n\n` + probes.map((p) => `- ${p.ok ? 'PASS' : '**FAIL**'} ${p.label}${p.detail ? ` (${p.detail})` : ''}`).join('\n') + '\n\n';
md += `## Pages\n\n| role | page | landed on | permission denied | errors | crash |\n|---|---|---|---|---|---|\n`;
for (const r of results) md += `| ${r.role} | ${r.route} | ${r.finalUrl} | ${r.permission.length} | ${r.errors.length + r.pageErrors.length} | ${r.crashed ? 'YES' : ''} |\n`;
md += `\n## Problems in detail\n\n`;
for (const r of bad) {
  md += `### ${r.role} ${r.route}\n`;
  for (const x of r.permission) md += `- PERMISSION: ${x}\n`;
  for (const x of r.pageErrors) md += `- PAGE ERROR: ${x}\n`;
  for (const x of r.errors) md += `- error: ${x}\n`;
  if (r.crashed) md += `- page shows an error screen: ${r.bodyStart}\n`;
  md += '\n';
}
fs.writeFileSync(`${OUT}/report.md`, md);
fs.writeFileSync(`${OUT}/report.json`, JSON.stringify({ results, probes }, null, 2));
console.log(md.split('## Problems in detail')[0]);
console.log('problems:', bad.length, 'failed probes:', failedProbes.length);
if (failedProbes.length) process.exitCode = 1;
if (process.env.STRICT === '1' && bad.length) process.exitCode = 1;
