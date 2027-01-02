INSERT INTO roles (name, scope, description) VALUES
  ('super_admin', 'global', 'Platform operator with access to the administration panel'),
  ('user', 'global', 'Regular customer with an individual workspace'),
  ('project_admin', 'project', 'Can create and delete resources inside a project'),
  ('project_member', 'project', 'Can view and use resources inside a project');
