#!/usr/bin/env node

import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const STATE_DIR = join(ROOT, '.onecoreai');
const LOG_DIR = join(STATE_DIR, 'logs');
const STATE_FILE = join(STATE_DIR, 'services.json');
const LOCK_FILE = join(STATE_DIR, 'services.lock');
const CONFIG_FILE = resolve(ROOT, process.env.BOOTSTRAP_CONFIG ?? 'config/bootstrap.example.json');
const ORDER = ['hub', 'builder', 'runtime', 'main'];
const AUXILIARY_ORDER = ['previewProxy'];
const SERVICES = {
  hub: { entry: 'dist/servers/hub/index.js', env: 'HUB_PORT', fallbackPort: 3100 },
  main: { entry: 'dist/servers/main/index.js', env: 'MAIN_SERVER_PORT', fallbackPort: 3101 },
  builder: { entry: 'dist/servers/builder/index.js', env: 'BUILDER_PORT', fallbackPort: 3102 },
  runtime: { entry: 'dist/servers/runtime/index.js', env: 'RUNTIME_PORT', fallbackPort: 3103 },
  previewProxy: { entry: 'dist/servers/preview-proxy/index.js', env: 'PREVIEW_PORT', fallbackPort: 3130 },
};
const START_TIMEOUT_MS = 15_000;
const STOP_TIMEOUT_MS = 10_000;

function printHelp() {
  console.log('OneCoreAI-M service manager\n\n' +
    'Usage:\n  npm run services -- <command> [service] [options]\n\n' +
    'Commands:\n' +
    '  start [service] [--verify]  Build and start all services or one service\n' +
    '  stop [service]              Stop all managed services or one service\n' +
    '  restart [service] [--verify] Restart all managed services or one service\n' +
    '  status [--json]             Show process and HTTP health status\n' +
    '  logs [service] [--json]     Show recent logs (all services by default)\n' +
    '  check                       Run TypeScript checks\n' +
    '  test                        Run the test suite\n' +
    '  build                       Build all server entry points\n' +
    '  verify                      Run typecheck, tests, and build\n' +
    '  help                        Show this help\n\n' +
    'Services: hub, main, builder, runtime, previewProxy (auxiliary)\n' +
    'Ports: HUB 3100, Main 3101, Builder 3102, Runtime 3103, Preview Proxy 3130 (configurable)\n');
}

function runNpm(script) {
  const result = spawnSync('npm', ['run', script], {
    cwd: ROOT,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: process.env,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = result.status ?? 1;
  return result.status === 0;
}

function readPorts() {
  let config;
  try {
    config = JSON.parse(readFileSync(CONFIG_FILE, 'utf8'));
  } catch (error) {
    throw new Error('Cannot read bootstrap config ' + CONFIG_FILE + ': ' + error.message);
  }
  const configured = config?.ports ?? {};
  const ports = {};
  for (const [service, definition] of Object.entries(SERVICES)) {
    const raw = process.env[definition.env] ?? configured[
      service === 'main' ? 'mainServer' : service
    ] ?? definition.fallbackPort;
    const port = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
    if (typeof port !== 'number' || !Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(definition.env + ' must be an integer between 1 and 65535');
    }
    if (service === 'previewProxy' && port === 3000) {
      throw new Error('PREVIEW_PORT cannot use port 3000; that port is reserved outside OneCoreAI-M');
    }
    ports[service] = port;
  }
  return ports;
}

function ensureDirectories() {
  mkdirSync(LOG_DIR, { recursive: true });
}

function readState() {
  if (!existsSync(STATE_FILE)) return { version: 1, services: {} };
  try {
    const state = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
    if (state?.version !== 1 || typeof state.services !== 'object' || state.services === null) {
      throw new Error('unsupported state format');
    }
    return state;
  } catch (error) {
    throw new Error('Cannot read service state ' + STATE_FILE + ': ' + error.message);
  }
}

function writeState(state) {
  ensureDirectories();
  const temporary = STATE_FILE + '.' + process.pid + '.tmp';
  writeFileSync(temporary, JSON.stringify(state, null, 2) + '\n', 'utf8');
  renameSync(temporary, STATE_FILE);
}

async function withLock(action) {
  ensureDirectories();
  let descriptor;
  try {
    descriptor = openSync(LOCK_FILE, 'wx');
  } catch (error) {
    if (error.code === 'EEXIST') {
      let lockPid = 'unknown';
      try { lockPid = readFileSync(LOCK_FILE, 'utf8').trim() || 'unknown'; } catch {}
      if (/^\d+$/.test(lockPid) && !isProcessAlive(Number(lockPid))) {
        try { unlinkSync(LOCK_FILE); } catch {}
        return withLock(action);
      }
      throw new Error('Another service-manager command is running (lock PID: ' + lockPid + '). If it crashed, remove ' + LOCK_FILE + ' and retry.');
    }
    throw error;
  }
  try {
    writeFileSync(descriptor, String(process.pid));
    return await action();
  } finally {
    closeSync(descriptor);
    try { unlinkSync(LOCK_FILE); } catch {}
  }
}

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error.code === 'ESRCH') return false;
    return true;
  }
}

function normalizeClientHost(rawHost) {
  const trimmed = typeof rawHost === 'string' ? rawHost.trim() : '';
  if (trimmed === '' || trimmed === '0.0.0.0' || trimmed === '::' || trimmed === '[::]') return '127.0.0.1';
  if (trimmed.includes(':') && !trimmed.startsWith('[')) return '[' + trimmed + ']';
  return trimmed;
}

async function health(service, port) {
  const host = service === 'hub' ? normalizeClientHost(process.env.HUB_HOST) : '127.0.0.1';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1_000);
  try {
    const response = await fetch('http://' + host + ':' + port + '/health', { signal: controller.signal });
    if (!response.ok) return { online: false, detail: 'HTTP ' + response.status };
    const body = await response.json();
    return body?.service === (service === 'previewProxy' ? 'main' : service) && body?.status === 'online'
      ? { online: true }
      : { online: false, detail: 'health endpoint belongs to another service' };
  } catch {
    return { online: false, detail: 'not responding' };
  } finally {
    clearTimeout(timer);
  }
}

async function waitForHealth(service, port, pid) {
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) throw new Error(service + ' process exited before becoming healthy');
    const result = await health(service, port);
    if (result.online) return;
    await new Promise(resolveDelay => setTimeout(resolveDelay, 250));
  }
  throw new Error(service + ' did not become healthy on port ' + port + ' within ' + (START_TIMEOUT_MS / 1000) + 's');
}

function processCommand(pid) {
  const command = process.platform === 'win32'
    ? spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
        "(Get-CimInstance Win32_Process -Filter 'ProcessId = " + Number(pid) + "').CommandLine"],
        { encoding: 'utf8', windowsHide: true })
    : spawnSync('ps', ['-p', String(pid), '-o', 'args='], { encoding: 'utf8' });
  if (command.error || command.status !== 0) return '';
  return command.stdout.trim().replaceAll('\\', '/');
}

function isExpectedProcess(service, record) {
  if (!Number.isInteger(record?.pid) || !isProcessAlive(record.pid)) return false;
  const command = processCommand(record.pid);
  return command.includes(SERVICES[service].entry);
}

function launchService(service, port, state) {
  const definition = SERVICES[service];
  const entry = join(ROOT, definition.entry);
  if (!existsSync(entry)) throw new Error('Build output not found: ' + entry);

  const logFile = join(LOG_DIR, service + '.log');
  const descriptor = openSync(logFile, 'a');
  let child;
  try {
    child = spawn(process.execPath, [entry], {
      cwd: ROOT,
      env: { ...process.env, [definition.env]: String(port) },
      detached: true,
      stdio: ['ignore', descriptor, descriptor],
      windowsHide: true,
    });
  } finally {
    closeSync(descriptor);
  }
  if (!child.pid) throw new Error('Could not start ' + service + ': process ID was not assigned');

  child.unref();
  state.services[service] = {
    pid: child.pid,
    port,
    startedAt: new Date().toISOString(),
    logFile,
  };
  writeState(state);
  return child.pid;
}

async function startServices(requested, verify, prepared = false) {
  const ports = readPorts();
  const targets = requested ? (requested === 'previewProxy' ? [] : [requested]) : ORDER;
  const state = readState();
  const startedNow = [];

  if (!prepared) {
    if (verify) {
      if (!runNpm('check')) throw new Error('Verification failed; services were not started');
    } else if (!runNpm('build')) {
      throw new Error('Build failed; services were not started');
    }
  }

  try {
    for (const service of targets) {
      const port = ports[service];
      const existing = state.services[service];
      if (existing && isExpectedProcess(service, existing)) {
        const currentHealth = await health(service, port);
        if (currentHealth.online) {
          console.log(service + ': already running (PID ' + existing.pid + ', port ' + port + ')');
          continue;
        }
        throw new Error(service + ' PID ' + existing.pid + ' exists but its health endpoint is unavailable. Check its log before proceeding.');
      }

      if (existing) {
        delete state.services[service];
        writeState(state);
      }

      const portHealth = await health(service, port);
      if (portHealth.online) {
        console.log(service + ': already online on port ' + port + ', but not managed by this script');
        continue;
      }
      if (portHealth.detail !== 'not responding') {
        throw new Error(service + ': port ' + port + ' is responding but is not the expected service (' + portHealth.detail + ')');
      }

      const pid = launchService(service, port, state);
      startedNow.push(service);
      await waitForHealth(service, port, pid);
      console.log(service + ': started (PID ' + pid + ', port ' + port + ')');
    }
  } catch (error) {
    for (const service of startedNow.reverse()) {
      try {
        await stopOne(service, state);
      } catch {
        const record = state.services[service];
        if (record && isExpectedProcess(service, record)) {
          try { process.kill(record.pid, 'SIGKILL'); } catch {}
        }
        delete state.services[service];
      }
    }
    writeState(state);
    throw error;
  }

  if (!requested || requested === 'main' || requested === 'previewProxy') {
    await startAuxiliaryServices(state, ports);
  }
}

async function startAuxiliaryServices(state, ports) {
  for (const service of AUXILIARY_ORDER) {
    const port = ports[service];
    try {
      const existing = state.services[service];
      if (existing && isExpectedProcess(service, existing)) {
        const currentHealth = await health(service, port);
        if (currentHealth.online) {
          console.log(service + ': already running (PID ' + existing.pid + ', port ' + port + ')');
          continue;
        }
        throw new Error('managed process exists but its health endpoint is unavailable');
      }

      if (existing) {
        delete state.services[service];
        writeState(state);
      }

      const portHealth = await health(service, port);
      if (portHealth.online) {
        console.log(service + ': already online on port ' + port + ', but not managed by this script');
        continue;
      }
      if (portHealth.detail !== 'not responding') {
        throw new Error('port ' + port + ' is responding but is not the expected Preview Proxy (' + portHealth.detail + ')');
      }

      const pid = launchService(service, port, state);
      await waitForHealth(service, port, pid);
      console.log(service + ': started (PID ' + pid + ', port ' + port + ')');
    } catch (error) {
      console.error(service + ': could not start; the four core services remain available. ' + (error instanceof Error ? error.message : String(error)));
      const record = state.services[service];
      if (record && isExpectedProcess(service, record)) {
        try { await stopOne(service, state); } catch {}
      }
    }
  }
}

async function stopOne(service, state) {
  const record = state.services[service];
  if (!record) {
    console.log(service + ': not managed by this script');
    return;
  }
  if (!isProcessAlive(record.pid)) {
    delete state.services[service];
    writeState(state);
    console.log(service + ': process already stopped (stale PID removed)');
    return;
  }
  if (!isExpectedProcess(service, record)) {
    throw new Error(service + ': PID ' + record.pid + ' does not match the expected server command. Refusing to terminate an unrelated process.');
  }

  process.kill(record.pid, 'SIGTERM');
  const deadline = Date.now() + STOP_TIMEOUT_MS;
  while (Date.now() < deadline && isProcessAlive(record.pid)) {
    await new Promise(resolveDelay => setTimeout(resolveDelay, 250));
  }
  if (isProcessAlive(record.pid)) {
    if (!isExpectedProcess(service, record)) {
      throw new Error(service + ': process identity changed while stopping; refusing force termination');
    }
    process.kill(record.pid, 'SIGKILL');
    const forceDeadline = Date.now() + 2_000;
    while (Date.now() < forceDeadline && isProcessAlive(record.pid)) {
      await new Promise(resolveDelay => setTimeout(resolveDelay, 100));
    }
  }
  if (isProcessAlive(record.pid)) throw new Error(service + ': PID ' + record.pid + ' did not stop');
  delete state.services[service];
  writeState(state);
  console.log(service + ': stopped (PID ' + record.pid + ')');
}

async function stopServices(requested) {
  const state = readState();
  const targets = requested
    ? (requested === 'main' ? [...AUXILIARY_ORDER, requested] : [requested])
    : [...AUXILIARY_ORDER, ...ORDER.slice().reverse()];
  const errors = [];
  for (const service of targets) {
    try { await stopOne(service, state); }
    catch (error) { errors.push(error.message); console.error(error.message); }
  }
  if (errors.length) throw new Error(errors.length + ' service(s) could not be stopped');
}

async function showStatus(jsonOutput = false) {
  const ports = readPorts();
  const state = readState();
  const results = [];
  for (const service of ORDER) {
    const record = state.services[service];
    const result = await health(service, ports[service]);
    const managed = Boolean(record && isExpectedProcess(service, record));
    const status = result.online ? (managed ? 'online' : 'external') : 'offline';
    results.push({
      service, status, port: ports[service], pid: managed ? record.pid : null,
      managed, startedAt: managed ? record.startedAt : null,
      uptimeSeconds: managed && record.startedAt ? Math.max(0, Math.floor((Date.now() - Date.parse(record.startedAt)) / 1000)) : null,
      logFile: managed ? record.logFile : join(LOG_DIR, service + '.log'),
      detail: result.detail ?? null,
    });
  }
  const auxiliary = [];
  for (const service of AUXILIARY_ORDER) {
    const record = state.services[service];
    const result = await health(service, ports[service]);
    const managed = Boolean(record && isExpectedProcess(service, record));
    auxiliary.push({
      service, status: result.online ? (managed ? 'online' : 'external') : 'offline',
      port: ports[service], pid: managed ? record.pid : null, managed,
      logFile: managed ? record.logFile : join(LOG_DIR, service + '.log'),
      detail: result.detail ?? null,
    });
  }
  if (jsonOutput) console.log(JSON.stringify({ services: results, auxiliary }));
  else {
    for (const item of [...results, ...auxiliary]) {
      const status = item.status === 'online' ? 'ONLINE' : item.status === 'external' ? 'ONLINE (external)' : 'OFFLINE';
      const pid = item.pid ? 'PID ' + item.pid : '';
      console.log(item.service.padEnd(12) + ' ' + status.padEnd(18) + ' port ' + String(item.port).padEnd(5) + ' ' + pid);
    }
  }
}

function showLogs(requested, jsonOutput = false) {
  const targets = requested ? [requested] : [...ORDER, ...AUXILIARY_ORDER];
  const logs = {};
  for (const service of targets) {
    const logFile = join(LOG_DIR, service + '.log');
    logs[service] = existsSync(logFile)
      ? readFileSync(logFile, 'utf8').split(/\r?\n/).slice(-100).join('\n')
      : '';
  }
  if (jsonOutput) console.log(JSON.stringify({ logs }));
  else for (const service of targets) console.log('\n===== ' + service + ' =====\n' + (logs[service] || '(no log file yet)'));
}

function parseService(value) {
  if (value === undefined) return null;
  if (!Object.hasOwn(SERVICES, value)) throw new Error('Unknown service "' + value + '". Use hub, main, builder, runtime, or previewProxy.');
  return value;
}

async function main() {
  const [command = 'help', ...args] = process.argv.slice(2);
  if (command === 'help' || command === '--help' || command === '-h') {
    printHelp();
    return;
  }
  if (['check', 'test', 'build', 'verify'].includes(command)) {
    const script = command === 'check' ? 'typecheck' : command === 'verify' ? 'check' : command;
    if (!runNpm(script)) process.exitCode = 1;
    return;
  }
  if (!['start', 'stop', 'restart', 'status', 'logs'].includes(command)) {
    throw new Error('Unknown command "' + command + '". Run "npm run services -- help".');
  }
  const options = args.filter(argument => argument.startsWith('--'));
  const positionals = args.filter(argument => !argument.startsWith('--'));
  if (positionals.length > 1) throw new Error('Only one service can be specified at a time.');
  if (options.some(option => !['--verify', '--json'].includes(option))) throw new Error('Unknown option: ' + options.join(' '));
  if (options.includes('--json') && !['status', 'logs'].includes(command)) throw new Error('--json is supported only by status and logs.');
  if (options.includes('--verify') && !['start', 'restart'].includes(command)) {
    throw new Error('--verify is supported only by start and restart.');
  }
  const serviceArg = positionals[0];
  if (command === 'status' && serviceArg !== undefined) throw new Error('status does not accept a service name.');
  const requested = command === 'status' ? null : parseService(serviceArg);
  if (command === 'logs') {
    showLogs(requested, options.includes('--json'));
    return;
  }
  if (command === 'status') {
    await showStatus(options.includes('--json'));
    return;
  }
  const verify = options.includes('--verify');
  if (command === 'start') {
    await withLock(() => startServices(requested, verify));
    return;
  }
  if (command === 'stop') {
    await withLock(() => stopServices(requested));
    return;
  }
  await withLock(async () => {
    const ready = verify ? runNpm('check') : runNpm('build');
    if (!ready) throw new Error('Pre-restart checks failed; running services were left untouched');
    await stopServices(requested);
    await startServices(requested, false, true);
  });
}

main().catch(error => {
  console.error('\nService manager: ' + error.message);
  process.exitCode = 1;
});
