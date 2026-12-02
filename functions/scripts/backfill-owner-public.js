// One-off / idempotent: (re)builds ownerPublic/{ownerId} for every owner. Run after deploy with admin credentials.
const admin = require('firebase-admin');
const { buildOwnerPublic } = require('../lib/ownerPublic');

(async () => {
  admin.initializeApp();
  const db = admin.firestore();
  const owners = await db.collection('owners').get();
  let n = 0;
  for (const o of owners.docs) {
    const u = await db.collection('users').doc(o.id).get();
    await db.collection('ownerPublic').doc(o.id).set(buildOwnerPublic(o.id, o.data(), u.exists ? u.data() : undefined));
    n++;
  }
  console.log(`ownerPublic written for ${n} owner(s)`);
})().catch((e) => { console.error(e); process.exit(1); });
