'use strict';
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const AdmZip = require('adm-zip');
const { ENTRYPOINT_RE } = require('../services/runtimes');

class ValidationError extends Error {}

// Extracts a user-supplied zip with zip-slip, symlink, size and file-count protection.
function safeExtract(buffer, dest, { maxBytes, maxFiles }) {
  const zip = new AdmZip(buffer);
  const entries = zip.getEntries();
  if (entries.length > maxFiles) throw new ValidationError(`Archive contains more than ${maxFiles} files`);
  const root = path.resolve(dest);
  fs.mkdirSync(root, { recursive: true });
  let total = 0;
  for (const e of entries) {
    const name = e.entryName.replace(/\\/g, '/');
    if (name.startsWith('__MACOSX/') || name.endsWith('.DS_Store')) continue;
    const target = path.resolve(root, name);
    if (target !== root && !target.startsWith(root + path.sep)) throw new ValidationError('Archive contains an unsafe path');
    const mode = (e.attr >>> 16) & 0o170000;
    if (mode === 0o120000) throw new ValidationError('Archive contains a symbolic link, which is not allowed');
    if (e.isDirectory) { fs.mkdirSync(target, { recursive: true }); continue; }
    total += e.header.size;
    if (total > maxBytes) throw new ValidationError('Extracted source is larger than the allowed size');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, e.getData(), { mode: 0o644 });
  }
}

// If the zip wraps everything in one folder (common), use that folder as the project root.
function projectRoot(dir) {
  const items = fs.readdirSync(dir).filter((n) => n !== '__MACOSX');
  if (items.length === 1 && fs.statSync(path.join(dir, items[0])).isDirectory()) return path.join(dir, items[0]);
  return dir;
}

function validateSource(dir, runtime, entrypoint) {
  const has = (f) => fs.existsSync(path.join(dir, f));
  const pkg = () => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); } catch { throw new ValidationError('package.json is missing or is not valid JSON'); } };
  if (runtime === 'static') {
    if (!has('index.html')) throw new ValidationError('Static sites need an index.html in the project root');
  } else if (runtime === 'react') {
    const p = pkg();
    if (!p.scripts || !p.scripts.build) throw new ValidationError('package.json must define a "build" script');
  } else if (runtime === 'node') {
    const p = pkg();
    if (!(p.scripts && p.scripts.start) && !p.main && !has('index.js') && !has('server.js')) throw new ValidationError('package.json needs a "start" script (or a main file such as index.js)');
  } else if (runtime === 'flask') {
    if (!has('requirements.txt')) throw new ValidationError('Flask apps need a requirements.txt in the project root');
    const ep = entrypoint || 'app:app';
    if (!ENTRYPOINT_RE.test(ep)) throw new ValidationError('Entrypoint must look like module:variable');
    const modFile = ep.split(':')[0].replace(/\./g, '/');
    if (!has(modFile + '.py') && !has(path.join(modFile, '__init__.py'))) throw new ValidationError(`Entrypoint module "${ep.split(':')[0]}" was not found`);
  } else throw new ValidationError('Unsupported runtime');
}

// Server-side Dockerfiles only: any Dockerfile in the upload is ignored.
function dockerfileFor(runtime, { entrypoint, ignoreScripts }) {
  const ign = ignoreScripts ? ' --ignore-scripts' : '';
  const nginxConf = (spa) => `server {
  listen 8080;
  server_name _;
  root /usr/share/nginx/html;
  index index.html;
  location / { try_files $uri $uri/ ${spa ? '/index.html' : '=404'}; }
}
`;
  const dockerignore = '.git\nnode_modules\n.env\n.env.*\n*.pem\nDockerfile\n.dockerignore\n';
  switch (runtime) {
    case 'static':
      return { dockerfile: `FROM nginxinc/nginx-unprivileged:1.27-alpine\nCOPY --chown=101:101 nginx.uc.conf /etc/nginx/conf.d/default.conf\nCOPY --chown=101:101 . /usr/share/nginx/html\nEXPOSE 8080\n`, files: { 'nginx.uc.conf': nginxConf(false), '.dockerignore': dockerignore.replace('Dockerfile\n', 'Dockerfile\nnginx.uc.conf\n') } };
    case 'react':
      return { dockerfile: `FROM node:20-alpine AS build\nWORKDIR /app\nCOPY package*.json ./\nRUN npm install${ign} --no-audit --no-fund\nCOPY . .\nRUN npm run build && if [ -d dist ]; then mv dist /out; elif [ -d build ]; then mv build /out; else echo "No dist/ or build/ output found" >&2; exit 1; fi\n\nFROM nginxinc/nginx-unprivileged:1.27-alpine\nCOPY --chown=101:101 nginx.uc.conf /etc/nginx/conf.d/default.conf\nCOPY --from=build --chown=101:101 /out /usr/share/nginx/html\nEXPOSE 8080\n`, files: { 'nginx.uc.conf': nginxConf(true), '.dockerignore': dockerignore } };
    case 'node':
      return { dockerfile: `FROM node:20-alpine\nWORKDIR /app\nCOPY package*.json ./\nRUN npm install --omit=dev${ign} --no-audit --no-fund\nCOPY --chown=node:node . .\nENV NODE_ENV=production PORT=3000\nUSER node\nEXPOSE 3000\nCMD ["npm", "start"]\n`, files: { '.dockerignore': dockerignore } };
    case 'flask':
      return { dockerfile: `FROM python:3.12-slim\nENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PORT=5000\nRUN useradd --uid 10001 --create-home app\nWORKDIR /app\nCOPY requirements.txt .\nRUN pip install --no-cache-dir -r requirements.txt gunicorn\nCOPY --chown=app:app . .\nUSER app\nEXPOSE 5000\nCMD ["gunicorn", "--bind", "0.0.0.0:5000", "--workers", "1", "--threads", "4", "--timeout", "60", "${entrypoint || 'app:app'}"]\n`, files: { '.dockerignore': dockerignore } };
    default: throw new ValidationError('Unsupported runtime');
  }
}

function gitClone({ url, branch, dest, timeoutMs = 120000 }) {
  const args = ['clone', '--depth', '1', '--single-branch', '--no-tags', '--config', 'core.symlinks=false', ...(branch ? ['--branch', branch] : []), '--', url, dest];
  return new Promise((resolve, reject) => {
    execFile('git', args, { timeout: timeoutMs, env: { PATH: process.env.PATH, GIT_TERMINAL_PROMPT: '0', HOME: '/tmp' } }, (err, _o, stderr) => {
      if (err) return reject(new ValidationError('Could not clone the repository (is it public and does the branch exist?) ' + String(stderr || '').slice(0, 200)));
      fs.rmSync(path.join(dest, '.git'), { recursive: true, force: true });
      resolve();
    });
  });
}
module.exports = { safeExtract, projectRoot, validateSource, dockerfileFor, gitClone, ValidationError };
