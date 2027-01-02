/**
 * Prepares a self-contained, hardened production bundle for electron-builder:
 * - Pruned production backend + flat hoisted node_modules + compiled dist + shared/dist
 * - ZERO plaintext .env file placed in resources/ (public Supabase client config goes inside app.asar)
 * - Pre-cached Windows mongod.exe so installed app runs offline with zero DB download
 */

const { execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DESKTOP_DIR = path.resolve(__dirname, '..');
const ROOT_DIR = path.resolve(DESKTOP_DIR, '..');
const STAGING_DIR = path.join(DESKTOP_DIR, 'staging');
const BACKEND_STAGE = path.join(STAGING_DIR, 'backend');
const MONGO_STAGE = path.join(STAGING_DIR, 'mongodb');
const RUNTIME_CFG_PATH = path.join(DESKTOP_DIR, 'runtime-config.json');

function parseSimpleEnv(filePath) {
  const out = {};
  if (!fs.existsSync(filePath)) return out;
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    out[key] = val;
  }
  return out;
}

console.log('[Bundle] Cleaning staging directory...');
fs.rmSync(STAGING_DIR, { recursive: true, force: true });
fs.mkdirSync(STAGING_DIR, { recursive: true });

console.log('[Bundle] Deploying pruned production @vyapaarflow/backend (flat hoisted)...');
execSync(
  `pnpm --filter @vyapaarflow/backend --prod --config.node-linker=hoisted deploy --legacy "${BACKEND_STAGE}"`,
  { cwd: ROOT_DIR, stdio: 'inherit' }
);

// Copy compiled dist/ artifacts (ignored by .gitignore during pnpm deploy)
fs.cpSync(path.join(ROOT_DIR, 'backend', 'dist'), path.join(BACKEND_STAGE, 'dist'), {
  recursive: true,
  force: true
});

// Replace workspace symlink/junction for @vyapaarflow/shared with real standalone files
const sharedTarget = path.join(BACKEND_STAGE, 'node_modules', '@vyapaarflow', 'shared');
fs.rmSync(sharedTarget, { recursive: true, force: true });
fs.mkdirSync(sharedTarget, { recursive: true });
fs.cpSync(path.join(ROOT_DIR, 'shared', 'package.json'), path.join(sharedTarget, 'package.json'), {
  force: true
});
fs.cpSync(path.join(ROOT_DIR, 'shared', 'dist'), path.join(sharedTarget, 'dist'), {
  recursive: true,
  force: true
});

// Strip non-runtime folders & NEVER copy any .env file into loose resources/
for (const junk of ['src', 'tests', 'tsconfig.json', 'jest.config.js', 'Dockerfile', '.env', '.env.local']) {
  fs.rmSync(path.join(BACKEND_STAGE, junk), { recursive: true, force: true });
}

// Write ONLY public (non-secret) Supabase client config into runtime-config.json (packed inside app.asar)
const backendEnv = parseSimpleEnv(path.join(ROOT_DIR, 'backend', '.env'));
const runtimeConfig = {
  supabaseUrl: process.env.SUPABASE_URL || backendEnv.SUPABASE_URL || '',
  supabasePublishableKey:
    process.env.SUPABASE_PUBLISHABLE_KEY || backendEnv.SUPABASE_PUBLISHABLE_KEY || ''
};
fs.writeFileSync(RUNTIME_CFG_PATH, JSON.stringify(runtimeConfig, null, 2), 'utf8');

// Bundle cached Windows mongod binary if present so installed app runs completely standalone
fs.mkdirSync(MONGO_STAGE, { recursive: true });
const cacheDir = path.join(os.homedir(), '.cache', 'mongodb-binaries');
if (fs.existsSync(cacheDir)) {
  const mongodExe = fs
    .readdirSync(cacheDir)
    .find((f) => f.toLowerCase().startsWith('mongod') && f.toLowerCase().endsWith('.exe'));
  if (mongodExe) {
    console.log(`[Bundle] Including embedded MongoDB binary: ${mongodExe}`);
    fs.cpSync(path.join(cacheDir, mongodExe), path.join(MONGO_STAGE, 'mongod.exe'), {
      force: true
    });
  }
}

console.log('[Bundle] Hardened standalone staging complete (zero .env files in resources).');
