'use strict';
// Single source of truth for supported application runtimes.
const RUNTIMES = {
  static: { label: 'Static site (HTML/CSS/JS)', port: 8080 },
  react: { label: 'React (Vite / CRA build)', port: 8080 },
  node: { label: 'Node.js server', port: 3000 },
  flask: { label: 'Python Flask', port: 5000 },
};
const RESERVED_ENV = new Set(['PORT', 'PATH', 'HOME', 'USER', 'HOSTNAME', 'LD_PRELOAD', 'LD_LIBRARY_PATH', 'NODE_OPTIONS', 'PYTHONPATH', 'DATABASE_URL']);
const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const GITHUB_RE = /^https:\/\/github\.com\/[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}(\.git)?\/?$/;
const BRANCH_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$/;
const ENTRYPOINT_RE = /^[A-Za-z_][\w.]*:[A-Za-z_]\w*$/;
module.exports = { RUNTIMES, RESERVED_ENV, ENV_KEY, GITHUB_RE, BRANCH_RE, ENTRYPOINT_RE };
