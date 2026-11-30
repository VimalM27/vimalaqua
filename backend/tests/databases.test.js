'use strict';
const { makeHarness, registerUser } = require('./helpers');

describe('database provisioning', () => {
  let h, u;
  beforeAll(async () => { h = await makeHarness(); u = await registerUser(h.app); });

  test('creates a database, shows the password once, stores it only encrypted', async () => {
    const r = await u.post(`/api/v1/projects/${u.project.id}/databases`, { name: 'main' });
    expect(r.status).toBe(201);
    const pw = r.body.data.password;
    expect(pw.length).toBeGreaterThan(16);
    const meta = (await h.db.query('SELECT * FROM database_credentials_metadata')).rows[0];
    expect(meta.secret_encrypted).not.toContain(pw);
    expect(meta.secret_encrypted.startsWith('v1:')).toBe(true);
    expect(h.provisioner.dbs.size).toBe(1);
    const get = await u.get(`/api/v1/databases/${r.body.data.id}`);
    expect(JSON.stringify(get.body)).not.toContain(pw);
    expect(get.body.data.size_bytes).toBe(8192);
    expect(get.body.data.connection.urlTemplateInternal).toContain('<password>');
  });

  test('rotation changes the password; provisioner failure leaves no orphan row', async () => {
    const d = (await u.get(`/api/v1/projects/${u.project.id}/databases`)).body.data[0];
    const old = [...h.provisioner.dbs.values()][0].password;
    const rot = await u.post(`/api/v1/databases/${d.id}/rotate-credentials`, {});
    expect(rot.body.data.password).not.toBe(old);
    h.provisioner.fail = true;
    expect((await u.post(`/api/v1/projects/${u.project.id}/databases`, { name: 'second' })).status).toBe(502);
    h.provisioner.fail = false;
    expect((await u.get(`/api/v1/projects/${u.project.id}/databases`)).body.data).toHaveLength(1);
  });

  test('quota limits the number of databases (default 2)', async () => {
    expect((await u.post(`/api/v1/projects/${u.project.id}/databases`, { name: 'second' })).status).toBe(201);
    expect((await u.post(`/api/v1/projects/${u.project.id}/databases`, { name: 'third' })).status).toBe(402);
  });

  test('deleting drops the database in the provisioner', async () => {
    const list = (await u.get(`/api/v1/projects/${u.project.id}/databases`)).body.data;
    for (const d of list) expect((await u.del(`/api/v1/databases/${d.id}`)).status).toBe(200);
    expect(h.provisioner.dbs.size).toBe(0);
  });
});
