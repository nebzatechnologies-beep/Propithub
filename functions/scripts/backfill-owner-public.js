// One-off / idempotent: (re)builds ownerPublic/{ownerId} for every owner. Run after deploy with admin credentials.
// Uses the Firestore client directly: firebase-admin's credential loader rejects the keyless (workload identity)
// credential file the deploy workflow uses, while google-auth-library accepts it.
const { Firestore } = require('@google-cloud/firestore');
const { buildOwnerPublic } = require('../lib/ownerPublic');

(async () => {
  const db = new Firestore({ projectId: process.env.GCLOUD_PROJECT || 'propithub', ignoreUndefinedProperties: true });
  const owners = await db.collection('owners').get();
  let n = 0;
  for (const o of owners.docs) {
    const u = await db.collection('users').doc(o.id).get();
    await db.collection('ownerPublic').doc(o.id).set(buildOwnerPublic(o.id, o.data(), u.exists ? u.data() : undefined));
    n++;
  }
  console.log(`ownerPublic written for ${n} owner(s)`);
})().catch((e) => { console.error(e); process.exit(1); });
