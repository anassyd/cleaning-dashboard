// Stops the API server started by global-setup.js (only that process, by its pid).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const STATE = path.join(os.tmpdir(), 'cpm-mobile-integration.json');

module.exports = async function globalTeardown() {
  if (!fs.existsSync(STATE)) return;
  const { pid } = JSON.parse(fs.readFileSync(STATE, 'utf8'));
  try {
    process.kill(pid);
  } catch {
    // already stopped
  }
  fs.rmSync(STATE, { force: true });
};
