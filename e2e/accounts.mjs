export const PASSWORD = 'Test@12345';
const now = new Date().toISOString();
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

export const ACCOUNTS = {
  superadmin: { uid: 'u_super', email: 'admin@propithub.test', name: 'Platform Admin', role: 'superadmin' },
  owner: { uid: 'u_owner1', email: 'owner1@propithub.test', name: 'Olive Owner', role: 'owner' },
  owner2: { uid: 'u_owner2', email: 'owner2@propithub.test', name: 'Rival Owner', role: 'owner' },
  manager: { uid: 'u_mgr1', email: 'manager1@propithub.test', name: 'Mona Manager', role: 'manager', ownerId: 'u_owner1' },
  staff: { uid: 'u_staff1', email: 'staff1@propithub.test', name: 'Sam Staff', role: 'staff', ownerId: 'u_owner1' },
  tenant: { uid: 'u_ten1', email: 'tenant1@propithub.test', name: 'Tia Tenant', role: 'tenant', ownerId: 'u_owner1' },
  tenant2: { uid: 'u_ten2', email: 'tenant2@propithub.test', name: 'Theo Tenant', role: 'tenant', ownerId: 'u_owner1' },
  tenant3: { uid: 'u_ten3', email: 'tenant3@propithub.test', name: 'Rival Tenant', role: 'tenant', ownerId: 'u_owner2' },
};

