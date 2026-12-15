const { createDatabase } = require('./packages/database/dist/index.cjs');
const db = createDatabase('postgresql://aiem:aiem_dev_password@localhost:5432/aiem').db;
const { AdminTeamService } = require('./apps/api/dist/modules/admin/admin-team.service.js');
const { AdminAuditService } = require('./apps/api/dist/modules/admin/admin-audit.service.js');

async function main() {
  const audit = new AdminAuditService(db);
  const svc = new AdminTeamService(db, audit);
  const orgId = 'org_nordic_gear';
  const adminUserId = 'usr_org_nordic_gear';
  const actor = { userId: 'usr_org_nordic_gear', email: 'admin@example.com', name: 'Admin', platformRole: 'super_admin' };
  const ctx = { actor, ipAddress: '127.0.0.1' };

  const slug = 'test-team-' + Date.now();
  const created = await svc.createTeam({ organizationId: orgId, name: 'Test Team', slug, description: 'd', adminUserId }, ctx);
  console.log('created:', created);

  const list = await svc.listTeams({ organizationId: orgId, search: 'Test' });
  console.log('list total:', list.total, 'items:', list.items.map((i) => i.name));

  const listNoSearch = await svc.listTeams({ organizationId: orgId });
  console.log('list no search total:', listNoSearch.total);

  const detail = await svc.getTeam(created.id, orgId);
  console.log('detail members:', JSON.stringify(detail.members));

  const members = await svc.listTeamMembers({ teamId: created.id, organizationId: orgId });
  console.log('members total:', members.total);

  await svc.updateTeamMember({ teamId: created.id, organizationId: orgId, userId: adminUserId, role: 'member' }, ctx);
  const afterRole = await svc.getTeam(created.id, orgId);
  console.log('after role:', afterRole.members.map((m) => m.role));

  await svc.removeTeamMember({ teamId: created.id, organizationId: orgId, userId: adminUserId }, ctx);
  try {
    await svc.removeTeamMember({ teamId: created.id, organizationId: orgId, userId: adminUserId }, ctx);
    console.log('ERROR: removed twice');
  } catch (e) {
    console.log('expected error:', e.constructor.name, e.message);
  }

  // wrong org should not find the team
  try {
    await svc.getTeam(created.id, 'org_velvet_roast');
    console.log('ERROR: found team in wrong org');
  } catch (e) {
    console.log('expected error:', e.constructor.name, e.message);
  }

  // search should not leak other org teams
  const otherList = await svc.listTeams({ organizationId: orgId, search: 'Velvet' });
  console.log('search across org total:', otherList.total);

  await svc.deleteTeam({ teamId: created.id, organizationId: orgId }, ctx);
  console.log('team deleted');
}

main().catch((e) => { console.error(e); process.exit(1); });
