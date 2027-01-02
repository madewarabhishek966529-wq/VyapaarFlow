/**
 * Prepares a self-contained, symlink-free production bundle in desktop/staging/ for electron-builder:
 * - Pruned production backend + flat node_modules + compiled dist + shared/dist + .env
 * - Pre-cached Windows mongod.exe (so installed app starts offline with zero DB download)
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

const backendEnv = path.join(ROOT_DIR, 'backend', '.env');
if (fs.existsSync(backendEnv)) {
  fs.cpSync(backendEnv, path.join(BACKEND_STAGE, '.env'), { force: true });
}

// Strip non-runtime folders inside staging backend to keep installer lean
for (const junk of ['src', 'tests', 'tsconfig.json', 'jest.config.js', 'Dockerfile']) {
  fs.rmSync(path.join(BACKEND_STAGE, junk), { recursive: true, force: true });
}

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

console.log('[Bundle] Standalone staging complete.');
