import fs from 'node:fs';
import os from 'node:os';
import { execFile } from 'node:child_process';

function cpuCounters(cpus) {
  if (!Array.isArray(cpus) || cpus.length === 0) return null;
  return cpus.reduce((sum, cpu) => {
    if (!cpu?.times || !Object.values(cpu.times).every(Number.isFinite)) return sum;
    const total = Object.values(cpu.times).reduce((value, ticks) => value + ticks, 0);
    sum.total += total;
    sum.idle += cpu.times.idle;
    return sum;
  }, { total: 0, idle: 0 });
}

function percent(used, total) {
  return Number.isFinite(used) && Number.isFinite(total) && total > 0
    ? Math.round(Math.min(100, Math.max(0, used / total * 100)) * 10) / 10
    : null;
}

function rateMbps(bytes, elapsedMs) {
  return Number.isFinite(bytes) && bytes >= 0 && elapsedMs > 0
    ? Math.round(bytes * 8000 / elapsedMs / 1e6 * 100) / 100
    : null;
}

export function readLinuxNetworkCounters(content) {
  if (typeof content !== 'string') return null;
  const counters = { rxBytes: 0, txBytes: 0 };
  let interfaces = 0;
  for (const line of content.split(/\r?\n/).slice(2)) {
    const separator = line.indexOf(':');
    if (separator < 0 || line.slice(0, separator).trim() === 'lo') continue;
    const fields = line.slice(separator + 1).trim().split(/\s+/).map(Number);
    if (fields.length < 9 || !Number.isFinite(fields[0]) || !Number.isFinite(fields[8])) continue;
    counters.rxBytes += fields[0];
    counters.txBytes += fields[8];
    interfaces++;
  }
  return interfaces ? counters : null;
}

export function parseWindowsNetworkCounters(content) {
  if (typeof content !== 'string') return null;
  const match = /^\s*Bytes\s+([\d,]+)\s+([\d,]+)\s*$/im.exec(content);
  if (!match) return null;
  const rxBytes = Number(match[1].replaceAll(',', ''));
  const txBytes = Number(match[2].replaceAll(',', ''));
  return Number.isSafeInteger(rxBytes) && Number.isSafeInteger(txBytes) ? { rxBytes, txBytes } : null;
}

function readHostNetwork(platform) {
  if (platform === 'linux') {
    try { return readLinuxNetworkCounters(fs.readFileSync('/proc/net/dev', 'utf8')); } catch { return null; }
  }
  if (platform !== 'win32') return null;
  return new Promise((resolve) => {
    const executable = 'C:\\Windows\\System32\\netstat.exe';
    execFile(executable, ['-e'], { timeout: 1500, windowsHide: true, maxBuffer: 4096 }, (error, stdout) => {
      if (error) return resolve(null);
      resolve(parseWindowsNetworkCounters(stdout));
    });
  });
}

/** Measures gateway-host counters; delta metrics are null until a second sample exists. */
export function createMissionMetrics({
  platform = process.platform,
  now = Date.now,
  readCpus = os.cpus,
  readMemory = () => ({ total: os.totalmem(), free: os.freemem() }),
  readFilesystem = () => fs.statfsSync(process.cwd()),
  readNetwork = () => readHostNetwork(platform),
} = {}) {
  let previous = null;
  let networkSampleAt = -Infinity;
  let previousNetwork = null;
  let networkRates = { downMbps: null, upMbps: null };
  let networkRead = null;
  const sampleNetwork = async () => {
    const startedAt = now();
    if (startedAt - networkSampleAt < 2000) return networkRates;
    if (networkRead) return networkRead;
    networkRead = Promise.resolve().then(readNetwork).then((counters) => {
      const sampledAt = now();
      if (counters && previousNetwork && sampledAt > previousNetwork.at) {
        const elapsed = sampledAt - previousNetwork.at;
        networkRates = {
          downMbps: rateMbps(counters.rxBytes - previousNetwork.counters.rxBytes, elapsed),
          upMbps: rateMbps(counters.txBytes - previousNetwork.counters.txBytes, elapsed),
        };
      } else networkRates = { downMbps: null, upMbps: null };
      previousNetwork = counters ? { counters, at: sampledAt } : null;
      networkSampleAt = sampledAt;
      return networkRates;
    }).catch(() => {
      previousNetwork = null;
      networkRates = { downMbps: null, upMbps: null };
      networkSampleAt = now();
      return networkRates;
    }).finally(() => { networkRead = null; });
    return networkRead;
  };
  return {
    async getSnapshot() {
      const timestamp = now();
      const cpu = cpuCounters(readCpus());
      const rates = await sampleNetwork();
      let memoryPercent = null;
      let storagePercent = null;
      try {
        const memory = readMemory();
        memoryPercent = percent(memory.total - memory.free, memory.total);
      } catch { /* Metric unavailable on this host. */ }
      try {
        const filesystem = readFilesystem();
        storagePercent = percent(Number(filesystem.blocks) - Number(filesystem.bavail), Number(filesystem.blocks));
      } catch { /* Metric unavailable on this filesystem. */ }
      let cpuPercent = null;
      const downMbps = rates.downMbps;
      const upMbps = rates.upMbps;
      if (previous && timestamp > previous.timestamp && cpu && previous.cpu) {
        const totalDelta = cpu.total - previous.cpu.total;
        const idleDelta = cpu.idle - previous.cpu.idle;
        cpuPercent = percent(totalDelta - idleDelta, totalDelta);
      }
      previous = { timestamp, cpu };
      return { checkedAt: new Date(timestamp).toISOString(), cpu: cpuPercent, memory: memoryPercent, storage: storagePercent, downMbps, upMbps };
    },
  };
}
