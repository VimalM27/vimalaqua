-- Runs once on first start of the separate user-database server.
-- Tenants can never connect to other tenants' databases: provisioner revokes CONNECT from PUBLIC per database.
REVOKE ALL ON DATABASE postgres FROM PUBLIC;
