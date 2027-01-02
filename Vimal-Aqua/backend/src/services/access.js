'use strict';
const { one } = require('../db');
const { isUuid } = require('../utils/crypto');
const { notFound, forbidden } = require('../utils/errors');

const RANK = { project_member: 1, project_admin: 2, owner: 3 };

// Effective role of a user in a project, or null when they have no access.
async function projectRole(db, userId, project) {
  const tm = await one(db, 'SELECT role FROM tenant_members WHERE tenant_id=$1 AND user_id=$2', [project.tenant_id, userId]);
  if (tm && tm.role === 'owner') return 'owner';
  if (tm && tm.role === 'project_admin') return 'project_admin';
  const pm = await one(db, 'SELECT role FROM project_members WHERE project_id=$1 AND user_id=$2', [project.id, userId]);
  return pm ? pm.role : null;
}

async function tenantRole(db, userId, tenantId) {
  const tm = await one(db, 'SELECT role FROM tenant_members WHERE tenant_id=$1 AND user_id=$2', [tenantId, userId]);
  return tm ? tm.role : null;
}

function need(role, min) {
  if (!role || RANK[role] < RANK[min]) return false;
  return true;
}

// Loads :projectId (or custom param), verifies membership, attaches req.project / req.projectRole.
// Non-members receive 404 so the existence of other tenants' resources is not revealed.
const loadProject = (db, min = 'project_member', param = 'projectId') => async (req, res, next) => {
  try {
    const id = req.params[param];
    if (!isUuid(id)) throw notFound();
    const project = await one(db, 'SELECT * FROM projects WHERE id=$1', [id]);
    if (!project) throw notFound();
    const role = await projectRole(db, req.user.id, project);
    if (!role) throw notFound();
    if (!need(role, min)) throw forbidden('Your role in this project does not allow this action');
    req.project = project;
    req.projectRole = role;
    next();
  } catch (e) { next(e); }
};

const TABLES = new Set(['storage_buckets', 'stored_files', 'compute_instances', 'deployments', 'databases', 'domains']);

// Loads a project-scoped resource by id and enforces ownership through its project.
const loadResource = (db, table, param, min = 'project_member') => async (req, res, next) => {
  try {
    if (!TABLES.has(table)) throw new Error('loadResource: table not allowed');
    const id = req.params[param];
    if (!isUuid(id)) throw notFound();
    const resource = await one(db, `SELECT * FROM ${table} WHERE id=$1`, [id]);
    if (!resource) throw notFound();
    const project = await one(db, 'SELECT * FROM projects WHERE id=$1', [resource.project_id]);
    if (!project || project.tenant_id !== resource.tenant_id) throw notFound();
    const role = await projectRole(db, req.user.id, project);
    if (!role) throw notFound();
    if (!need(role, min)) throw forbidden('Your role in this project does not allow this action');
    req.project = project;
    req.projectRole = role;
    req.resource = resource;
    next();
  } catch (e) { next(e); }
};

module.exports = { RANK, projectRole, tenantRole, loadProject, loadResource, need };
