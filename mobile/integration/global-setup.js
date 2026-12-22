// Starts the REAL compiled API (backend/dist/server.js) against the local Supabase stack, for the
// mobile integration tests. Nothing is mocked: the app's own client talks HTTP to this server.
const { execSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 3997;
const STATE = path.join(os.tmpdir(), 'cpm-mobile-integration.json');

function supabaseStatus(backendDir) {
  const out = execSync('npx supabase status -o env', { cwd: backendDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const env = {};
  for (const line of out.split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)="?(.*?)"?$/.exec(line.trim());
    if (match) env[match[1]] = match[2];
  }
  if (!env.API_URL || !env.ANON_KEY) throw new Error('The local Supabase stack is not running (npm run db:start -w backend).');
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(env.API_URL)) throw new Error(`Refusing a non-local Supabase URL: ${env.API_URL}`);
  return env;
}

module.exports = async function globalSetup() {
  const backendDir = path.resolve(__dirname, '..', '..', 'backend');
  const server = path.join(backendDir, 'dist', 'server.js');
  if (!fs.existsSync(server)) throw new Error('backend/dist is missing: run `npm run build -w backend` first.');
  const status = supabaseStatus(backendDir);

  const child = spawn(process.execPath, [server], {
    cwd: backendDir,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      PORT: String(PORT),
      HOST: '127.0.0.1',
      LOG_LEVEL: 'warn',
      SUPABASE_URL: status.API_URL,
      SUPABASE_ANON_KEY: status.ANON_KEY,
      CORS_ORIGINS: '',
    },
    stdio: 'ignore',
    detached: false,
  });

  const base = `http://127.0.0.1:${PORT}`;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(`${base}/health`);
      if (response.ok) break;
    } catch {
      // not up yet
    }
    if (attempt === 59) {
      child.kill();
      throw new Error('The API did not start within 30 s.');
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  fs.writeFileSync(STATE, JSON.stringify({ pid: child.pid, base, supabaseUrl: status.API_URL, anonKey: status.ANON_KEY }));
  process.env.CPM_API_BASE = base;
};
