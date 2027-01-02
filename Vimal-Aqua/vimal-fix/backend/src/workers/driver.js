'use strict';
// Compute driver abstraction. The platform talks to this interface only; DockerDriver is the first implementation.
// A VM or multi-node driver can later implement the same methods without touching the pipeline.
//   ensureImage, buildImage, run, start, stop, restart, remove, inspect, stats, logs, listByLabel, removeImage
const DEMUX_HEADER = 8;

function demux(buf) {
  const lines = [];
  let i = 0;
  while (i + DEMUX_HEADER <= buf.length) {
    const size = buf.readUInt32BE(i + 4);
    const stream = buf[i] === 2 ? 'stderr' : 'stdout';
    lines.push(...buf.slice(i + DEMUX_HEADER, i + DEMUX_HEADER + size).toString('utf8').split('\n').filter(Boolean).map((l) => ({ stream, line: l })));
    i += DEMUX_HEADER + size;
  }
  return lines;
}

class DockerDriver {
  constructor({ host, port, network }) {
    const Docker = require('dockerode');
    this.docker = new Docker({ host, port });
    this.network = network;
  }
  async ping() { await this.docker.ping(); return true; }

  async ensureImage(image) {
    try { await this.docker.getImage(image).inspect(); return; } catch (_) { /* pull */ }
    await new Promise((resolve, reject) => {
      this.docker.pull(image, (err, stream) => {
        if (err) return reject(err);
        this.docker.modem.followProgress(stream, (e) => (e ? reject(e) : resolve()));
      });
    });
  }

  async buildImage({ contextDir, tag, onLog, timeoutMs, memoryMb, labels }) {
    const tar = require('tar');
    const pack = tar.c({ cwd: contextDir, portable: true }, ['.']);
    const mem = memoryMb * 1024 * 1024;
    const stream = await this.docker.buildImage(pack, { t: tag, rm: true, forcerm: true, labels, memory: mem, memswap: mem, cpuperiod: 100000, cpuquota: 100000 });
    await new Promise((resolve, reject) => {
      let failed = null;
      const timer = setTimeout(() => { stream.destroy(); reject(new Error(`Build timed out after ${Math.round(timeoutMs / 1000)}s`)); }, timeoutMs);
      this.docker.modem.followProgress(stream, (err) => { clearTimeout(timer); if (err) reject(err); else if (failed) reject(new Error(failed)); else resolve(); }, (ev) => {
        if (ev.stream) ev.stream.split('\n').map((s) => s.trimEnd()).filter(Boolean).forEach((l) => onLog(l));
        if (ev.error) { failed = String(ev.error).trim(); onLog(failed, 'error'); }
      });
    });
  }

  async run(spec) {
    const net = spec.network || this.network;
    const c = await this.docker.createContainer({
      name: spec.name, Image: spec.image, Cmd: spec.cmd, User: spec.user,
      Env: Object.entries(spec.env || {}).map(([k, v]) => `${k}=${v}`),
      Labels: spec.labels || {},
      HostConfig: {
        NetworkMode: net, Memory: spec.memoryMb * 1024 * 1024, MemorySwap: spec.memoryMb * 1024 * 1024, NanoCpus: Math.round(spec.cpus * 1e9), PidsLimit: 256,
        CapDrop: ['ALL'], CapAdd: spec.capAdd || [], SecurityOpt: ['no-new-privileges:true'], Privileged: false,
        ReadonlyRootfs: !!spec.readonlyRootfs, Tmpfs: { '/tmp': 'rw,nosuid,size=64m' },
        RestartPolicy: { Name: 'unless-stopped' }, LogConfig: { Type: 'json-file', Config: { 'max-size': '5m', 'max-file': '2' } },
        Ulimits: [{ Name: 'nofile', Soft: 4096, Hard: 4096 }],
      },
      NetworkingConfig: { EndpointsConfig: { [net]: {} } },
    });
    await c.start();
    return c.id;
  }

  async _do(ref, fn) { try { await fn(this.docker.getContainer(ref)); } catch (e) { if (![304, 404].includes(e.statusCode)) throw e; } }
  start(ref) { return this._do(ref, (c) => c.start()); }
  stop(ref) { return this._do(ref, (c) => c.stop({ t: 10 })); }
  restart(ref) { return this._do(ref, (c) => c.restart({ t: 10 })); }
  remove(ref) { return this._do(ref, (c) => c.remove({ force: true, v: true })); }
  async removeImage(tag) { try { await this.docker.getImage(tag).remove({ force: false }); } catch (_) { /* in use or gone */ } }

  async inspect(ref) {
    try {
      const i = await this.docker.getContainer(ref).inspect();
      return { exists: true, running: !!i.State.Running, status: i.State.Status, exitCode: i.State.ExitCode, restarting: !!i.State.Restarting };
    } catch (e) { if (e.statusCode === 404) return { exists: false, running: false }; throw e; }
  }

  async stats(ref) {
    const s = await this.docker.getContainer(ref).stats({ stream: false });
    const cpuDelta = s.cpu_stats.cpu_usage.total_usage - s.precpu_stats.cpu_usage.total_usage;
    const sysDelta = s.cpu_stats.system_cpu_usage - s.precpu_stats.system_cpu_usage;
    const cpus = s.cpu_stats.online_cpus || (s.cpu_stats.cpu_usage.percpu_usage || []).length || 1;
    const cpuPercent = sysDelta > 0 && cpuDelta > 0 ? (cpuDelta / sysDelta) * cpus * 100 : 0;
    const st = s.memory_stats.stats || {};
    const used = Math.max(0, (s.memory_stats.usage || 0) - (st.inactive_file || st.total_inactive_file || st.cache || 0));
    const nets = Object.values(s.networks || {});
    return {
      cpuPercent: Math.round(cpuPercent * 100) / 100, memUsageBytes: used, memLimitBytes: s.memory_stats.limit || 0,
      memPercent: s.memory_stats.limit ? Math.round((used / s.memory_stats.limit) * 1000) / 10 : 0,
      netRxBytes: nets.reduce((a, n) => a + n.rx_bytes, 0), netTxBytes: nets.reduce((a, n) => a + n.tx_bytes, 0), pids: (s.pids_stats && s.pids_stats.current) || 0,
    };
  }

  async logs(ref, { since, tail = 300 } = {}) {
    const buf = await this.docker.getContainer(ref).logs({ stdout: true, stderr: true, timestamps: true, tail, since: since ? Math.floor(new Date(since).getTime() / 1000) : undefined });
    return demux(Buffer.isBuffer(buf) ? buf : Buffer.from(buf));
  }

  async listByLabel(label) {
    return (await this.docker.listContainers({ all: true, filters: JSON.stringify({ label: [label] }) })).map((c) => ({ id: c.Id, names: c.Names, state: c.State, labels: c.Labels }));
  }
}
module.exports = { DockerDriver, demux };
