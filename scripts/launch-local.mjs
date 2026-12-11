#!/usr/bin/env node
/**
 * Cross-platform (Windows-hardened) local launcher for the AI Blogging & Publishing Studio.
 * - Handles folder paths containing "&", spaces, or parentheses (e.g. "found-&-forward-journal-publisher")
 * - Verifies all required dependencies and auto-repairs/installs incomplete node_modules
 * - Creates .env from .env.example if missing
 * - Detects port conflicts and reuses running instance or picks an open port
 * - Invokes tsx directly via node.exe (bypassing broken Windows .bin\tsx.cmd shims)
 * - Polls /api/health until Express + Vite are ready, checks LM Studio / Ollama, then opens Chrome/browser
 */

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

process.chdir(projectRoot);

const REQUIRED_PACKAGE_FILES = [
  'node_modules/tsx/dist/cli.mjs',
  'node_modules/express/package.json',
  'node_modules/vite/package.json',
  'node_modules/react/package.json',
  'node_modules/react-dom/package.json',
  'node_modules/dotenv/package.json',
  'node_modules/basic-ftp/package.json',
  'node_modules/@google/genai/package.json',
  'node_modules/jszip/package.json',
  'node_modules/lucide-react/package.json',
  'node_modules/@vitejs/plugin-react/package.json',
  'node_modules/@tailwindcss/vite/package.json',
  'node_modules/tailwindcss/package.json',
];

function findMissingDeps() {
  return REQUIRED_PACKAGE_FILES.filter(
    (relPath) => !fs.existsSync(path.join(projectRoot, relPath))
  );
}

function findNpmCliJs() {
  const execDir = path.dirname(process.execPath);
  const candidates = [
    path.join(execDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.resolve(execDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.resolve(execDir, '..', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function runNpmInstall() {
  const npmCliJs = findNpmCliJs();
  const args = ['install', '--legacy-peer-deps', '--no-audit', '--no-fund'];

  if (npmCliJs) {
    console.log('[INFO] Running npm install via Node CLI (path-safe)...');
    const res = spawnSync(process.execPath, [npmCliJs, ...args], {
      cwd: projectRoot,
      stdio: 'inherit',
      shell: false,
    });
    return res.status === 0;
  }

  console.log('[INFO] Running npm install...');
  const res = spawnSync('npm', args, {
    cwd: projectRoot,
    stdio: 'inherit',
    shell: true,
  });
  return res.status === 0;
}

function ensureDependencies() {
  let missing = findMissingDeps();
  if (missing.length === 0) {
    console.log('[OK] All required packages verified.');
    return true;
  }

  console.log(`[INFO] Missing or incomplete packages detected (${missing.length} checks failed).`);
  console.log('[INFO] Installing dependencies now. This may take a minute on first launch...');

  let ok = runNpmInstall();
  missing = findMissingDeps();

  if (!ok || missing.length > 0) {
    console.log('[WARN] First install pass was incomplete. Clearing stale lock/partial install and retrying...');
    try {
      const lockPath = path.join(projectRoot, 'package-lock.json');
      if (fs.existsSync(lockPath)) {
        fs.rmSync(lockPath, { force: true });
      }
      const nmPath = path.join(projectRoot, 'node_modules');
      if (fs.existsSync(nmPath)) {
        fs.rmSync(nmPath, { recursive: true, force: true });
      }
    } catch (cleanErr) {
      console.warn('[WARN] Cleanup warning:', cleanErr?.message || cleanErr);
    }

    ok = runNpmInstall();
    missing = findMissingDeps();
  }

  if (!ok || missing.length > 0) {
    console.error('\n[ERROR] Dependency installation failed.');
    console.error('Missing files:', missing.join(', '));
    console.error('Please check your internet connection and verify Node.js + npm permissions.');
    return false;
  }

  console.log('[OK] All dependencies installed cleanly.');
  return true;
}

function ensureEnvFile() {
  const envPath = path.join(projectRoot, '.env');
  const examplePath = path.join(projectRoot, '.env.example');
  if (!fs.existsSync(envPath) && fs.existsSync(examplePath)) {
    try {
      fs.copyFileSync(examplePath, envPath);
      console.log('[INFO] Created .env from .env.example (configured for LM Studio & Ollama).');
    } catch {
      // Non-fatal
    }
  }
}

function readConfiguredPort() {
  if (process.env.PORT && Number(process.env.PORT) > 0) {
    return Number(process.env.PORT);
  }
  try {
    const envPath = path.join(projectRoot, '.env');
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, 'utf-8');
      const match = content.match(/^\s*PORT\s*=\s*(\d+)/m);
      if (match && Number(match[1]) > 0) {
        return Number(match[1]);
      }
    }
  } catch {
    // Ignore
  }
  return 3000;
}

function httpGetJson(url, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      let body = '';
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => {
        try {
          resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, data: JSON.parse(body) });
        } catch {
          resolve({ ok: false, status: res.statusCode, data: null });
        }
      });
    });
    req.on('error', () => resolve({ ok: false, status: 0, data: null }));
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, status: 0, data: null });
    });
  });
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.once('listening', () => {
      server.close(() => resolve(true));
    });
    server.listen(port, '127.0.0.1');
  });
}

async function resolveTargetPort(preferredPort) {
  const health = await httpGetJson(`http://127.0.0.1:${preferredPort}/api/health`, 1200);
  if (health.ok && health.data?.status === 'ok' && health.data?.webSurferReady === true) {
    return { port: preferredPort, alreadyRunning: true };
  }

  for (let candidate = preferredPort; candidate < preferredPort + 15; candidate++) {
    if (await isPortFree(candidate)) {
      return { port: candidate, alreadyRunning: false };
    }
  }
  return { port: preferredPort, alreadyRunning: false };
}

async function checkLocalAiStatus() {
  let detectedAny = false;

  try {
    const savedCfgPath = path.join(projectRoot, 'data', 'ai-config.json');
    if (fs.existsSync(savedCfgPath)) {
      const saved = JSON.parse(fs.readFileSync(savedCfgPath, 'utf-8'));
      const savedUrl = String(saved?.baseUrl || saved?.customLocalUrl || '').trim().replace(/\/+$/, '').replace(/\/v1$/i, '');
      if (savedUrl && /^http:\/\//i.test(savedUrl)) {
        const probe = await httpGetJson(`${savedUrl}/v1/models`, 1200);
        if (probe.ok) {
          detectedAny = true;
          const models = Array.isArray(probe.data?.data) ? probe.data.data.map((m) => m.id).filter(Boolean) : [];
          console.log(`[AI] Saved AI server detected at ${savedUrl} (${models.length ? models.join(', ') : 'ready'}).`);
        }
      }
    }
  } catch {
    // ignore invalid saved config
  }

  const llama = await httpGetJson('http://127.0.0.1:8080/v1/models', 1200);
  if (llama.ok) {
    detectedAny = true;
    const models = Array.isArray(llama.data?.data) ? llama.data.data.map((m) => m.id).filter(Boolean) : [];
    console.log(`[AI] llama.cpp / vLLM detected on :8080 (${models.length ? models.join(', ') : 'server ready'}).`);
  }

  const lm = await httpGetJson('http://127.0.0.1:1234/v1/models', 1200);
  if (lm.ok) {
    detectedAny = true;
    const models = Array.isArray(lm.data?.data) ? lm.data.data.map((m) => m.id).filter(Boolean) : [];
    console.log(`[AI] LM Studio detected on :1234 (${models.length ? models.join(', ') : 'server ready'}).`);
  }

  const ol = await httpGetJson('http://127.0.0.1:11434/api/tags', 1200);
  if (ol.ok) {
    detectedAny = true;
    const models = Array.isArray(ol.data?.models) ? ol.data.models.map((m) => m.name).filter(Boolean) : [];
    console.log(`[AI] Ollama detected on :11434 (${models.length ? models.join(', ') : 'server ready'}).`);
  }

  if (!detectedAny) {
    console.log('[AI] No local AI server running on 127.0.0.1 right now (LAN IPs & servers can be connected in-app).');
    console.log('     Open "AI & Local Setup" in the app to auto-detect LAN servers (e.g. :8080, :1234, :11434).');
  }
}

function openBrowser(url) {
  console.log(`[INFO] Opening browser to ${url} ...`);
  try {
    if (process.platform === 'win32') {
      const chromeCandidates = [
        path.join(process.env['PROGRAMFILES'] || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
        path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
        path.join(process.env['LOCALAPPDATA'] || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      ].filter(Boolean);

      const chromeExe = chromeCandidates.find((p) => fs.existsSync(p));
      if (chromeExe) {
        const child = spawn(chromeExe, [url], { detached: true, stdio: 'ignore', shell: false });
        child.unref();
        return;
      }

      // Open default browser safely without cmd.exe "&" parsing issues
      const child = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], {
        detached: true,
        stdio: 'ignore',
        shell: false,
      });
      child.unref();
      return;
    }

    if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
      return;
    }

    spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  } catch (err) {
    console.warn(`[WARN] Could not auto-open browser. Please open ${url} manually.`, err?.message || '');
  }
}

async function waitForHealthAndOpenBrowser(port, isChildAlive) {
  const healthUrl = `http://127.0.0.1:${port}/api/health`;
  const appUrl = `http://localhost:${port}`;
  const deadline = Date.now() + 60_000;

  while (Date.now() < deadline) {
    if (!isChildAlive()) return;
    const res = await httpGetJson(healthUrl, 1000);
    if (res.ok && res.data?.status === 'ok') {
      console.log(`\n[READY] Studio server is live at ${appUrl}`);
      openBrowser(appUrl);
      return;
    }
    await new Promise((r) => setTimeout(r, 450));
  }

  console.warn(`[WARN] Server took longer than expected to respond; try opening ${appUrl} manually.`);
}

async function main() {
  console.log(`[INFO] Studio folder: ${projectRoot}`);

  if (!ensureDependencies()) {
    process.exit(1);
  }

  ensureEnvFile();

  const preferredPort = readConfiguredPort();
  const { port, alreadyRunning } = await resolveTargetPort(preferredPort);

  await checkLocalAiStatus();

  if (alreadyRunning) {
    const appUrl = `http://localhost:${port}`;
    console.log(`[OK] Studio server is already running at ${appUrl}`);
    openBrowser(appUrl);
    process.exit(0);
  }

  if (port !== preferredPort) {
    console.log(`[INFO] Port ${preferredPort} was busy; using open port ${port} instead.`);
  }

  const tsxCli = path.join(projectRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const serverEntry = path.join(projectRoot, 'server.ts');

  console.log(`[INFO] Starting local server on http://localhost:${port} ...`);
  console.log('[INFO] Keep this window open while using the studio. Press Ctrl+C to stop.\n');

  let childAlive = true;
  const serverChild = spawn(process.execPath, [tsxCli, serverEntry, '--port', String(port)], {
    cwd: projectRoot,
    env: { ...process.env, PORT: String(port) },
    stdio: 'inherit',
    shell: false,
  });

  serverChild.on('exit', (code, signal) => {
    childAlive = false;
    if (code !== 0 && signal !== 'SIGINT' && signal !== 'SIGTERM') {
      console.error(`\n[ERROR] Local server exited unexpectedly (code=${code}, signal=${signal}).`);
      process.exit(code || 1);
    }
    process.exit(0);
  });

  serverChild.on('error', (err) => {
    childAlive = false;
    console.error('\n[ERROR] Failed to launch Node/tsx server process:', err?.message || err);
    process.exit(1);
  });

  const forwardSignal = (sig) => {
    if (childAlive) {
      serverChild.kill(sig);
    }
  };
  process.on('SIGINT', () => forwardSignal('SIGINT'));
  process.on('SIGTERM', () => forwardSignal('SIGTERM'));

  await waitForHealthAndOpenBrowser(port, () => childAlive);
}

main().catch((err) => {
  console.error('[FATAL] Launcher error:', err);
  process.exit(1);
});
