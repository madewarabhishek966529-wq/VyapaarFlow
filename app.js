/**
 * VyapaarFlow — Universal One-Command App Runner
 *
 * Usage:
 *   pnpm app              -> Launch Desktop App (auto-builds if needed + starts local backend)
 *   pnpm app:dev          -> Launch Desktop App with Vite + Express hot reload
 *   pnpm app:mobile       -> Start backend + LAN web/PWA server with phone Wi-Fi URL
 *   pnpm app:android      -> Build frontend, sync Capacitor Android, and launch Android app
 *   pnpm build:desktop    -> Build Windows Desktop App (.exe installer & portable)
 *   pnpm build:android    -> Build Android Debug APK
 */

const { spawn, execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = __dirname;
const isWin = process.platform === 'win32';
const mode = process.argv[2] || '--desktop';

let pm = 'npm';
try {
  execSync(isWin ? 'where pnpm' : 'which pnpm', { stdio: 'ignore' });
  pm = 'pnpm';
} catch {
  pm = 'npm';
}

function runSync(cmd, cwd = ROOT, env = process.env) {
  execSync(cmd, { cwd, stdio: 'inherit', env });
}

function newestMtime(dir) {
  if (!fs.existsSync(dir)) return 0;
  let max = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'android') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      max = Math.max(max, newestMtime(full));
    } else {
      const stat = fs.statSync(full);
      if (stat.mtimeMs > max) max = stat.mtimeMs;
    }
  }
  return max;
}

function needsBuild(srcDir, artifactPath) {
  if (!fs.existsSync(artifactPath)) return true;
  return newestMtime(srcDir) > fs.statSync(artifactPath).mtimeMs;
}

function ensureBuilt(force = false) {
  const sharedOut = path.join(ROOT, 'shared', 'dist', 'index.js');
  const backendOut = path.join(ROOT, 'backend', 'dist', 'server.js');
  const frontendOut = path.join(ROOT, 'frontend', 'dist', 'index.html');

  if (force || needsBuild(path.join(ROOT, 'shared', 'src'), sharedOut)) {
    console.log('[VyapaarFlow] Building @vyapaarflow/shared...');
    runSync(`${pm} --filter @vyapaarflow/shared build`);
  }
  if (force || needsBuild(path.join(ROOT, 'backend', 'src'), backendOut)) {
    console.log('[VyapaarFlow] Building @vyapaarflow/backend...');
    runSync(`${pm} --filter @vyapaarflow/backend build`);
  }
  if (force || needsBuild(path.join(ROOT, 'frontend', 'src'), frontendOut)) {
    console.log('[VyapaarFlow] Building @vyapaarflow/frontend...');
    runSync(`${pm} --filter @vyapaarflow/frontend build`);
  }
}

function getLanIp() {
  const nets = os.networkInterfaces();
  for (const iface of Object.values(nets)) {
    for (const net of iface || []) {
      if (net.family === 'IPv4' && !net.internal) return net.address;
    }
  }
  return 'localhost';
}

function launchElectron(devMode) {
  if (!devMode) {
    ensureBuilt(false);
  } else {
    const sharedOut = path.join(ROOT, 'shared', 'dist', 'index.js');
    if (!fs.existsSync(sharedOut)) {
      runSync(`${pm} --filter @vyapaarflow/shared build`);
    }
  }

  console.log(
    devMode
      ? '[VyapaarFlow] Opening Desktop App in hot-reload dev mode...'
      : '[VyapaarFlow] Launching VyapaarFlow Desktop App...'
  );

  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;

  const args = [path.join(ROOT, 'desktop', 'run.js')];
  if (devMode) args.push('--dev');

  const child = spawn(process.execPath, args, {
    cwd: ROOT,
    stdio: 'inherit',
    env
  });
  child.on('exit', (code) => process.exit(code ?? 0));
}

function launchMobileLan() {
  const lanIp = getLanIp();
  console.log('================================================================');
  console.log('  VyapaarFlow Mobile / Pocket Dukaan (Wi-Fi PWA Mode)');
  console.log('================================================================');
  console.log(`  Phone URL (same Wi-Fi):  http://${lanIp}:3000`);
  console.log(`  Backend API (LAN):       http://${lanIp}:5000/api`);
  console.log('  Tip: In Chrome/Safari on your phone, tap "Add to Home Screen"');
  console.log('       to install VyapaarFlow as a standalone mobile app.');
  console.log('================================================================\n');

  const children = [];
  const killAll = () => {
    for (const c of children) {
      if (!c?.pid) continue;
      try {
        if (isWin) execSync(`taskkill /pid ${c.pid} /T /F`, { stdio: 'ignore' });
        else process.kill(-c.pid, 'SIGTERM');
      } catch {
        // ignore
      }
    }
    process.exit(0);
  };
  process.on('SIGINT', killAll);
  process.on('SIGTERM', killAll);

  const sharedOut = path.join(ROOT, 'shared', 'dist', 'index.js');
  if (!fs.existsSync(sharedOut)) {
    runSync(`${pm} --filter @vyapaarflow/shared build`);
  }

  const pmExec = isWin ? `${pm}.cmd` : pm;
  children.push(
    spawn(pmExec, ['--filter', '@vyapaarflow/backend', 'run', 'dev'], {
      cwd: ROOT,
      stdio: 'inherit',
      shell: isWin,
      env: { ...process.env, PORT: '5000', NODE_ENV: 'development' }
    })
  );
  children.push(
    spawn(pmExec, ['--filter', '@vyapaarflow/frontend', 'exec', 'vite', '--host', '--port', '3000'], {
      cwd: ROOT,
      stdio: 'inherit',
      shell: isWin
    })
  );
}

function getAndroidEnv(androidDir) {
  const env = { ...process.env };
  if (isWin) {
    const defaultSdk = path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk');
    if (!env.ANDROID_HOME && fs.existsSync(defaultSdk)) {
      env.ANDROID_HOME = defaultSdk;
      env.ANDROID_SDK_ROOT = defaultSdk;
    }
    const localProps = path.join(androidDir, 'local.properties');
    if (!fs.existsSync(localProps) && env.ANDROID_HOME) {
      const escaped = env.ANDROID_HOME.replace(/\\/g, '\\\\').replace(/:/g, '\\:');
      fs.writeFileSync(localProps, `sdk.dir=${escaped}\n`);
    }
    const studioJbr = 'C:\\Program Files\\Android\\Android Studio\\jbr';
    if (!env.JAVA_HOME && fs.existsSync(path.join(studioJbr, 'bin', 'java.exe'))) {
      env.JAVA_HOME = studioJbr;
      const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') || 'Path';
      env[pathKey] = `${path.join(studioJbr, 'bin')};${env[pathKey] || ''}`;
    }
  }
  return env;
}

function launchAndroid(buildApkOnly) {
  const frontendDir = path.join(ROOT, 'frontend');
  const androidDir = path.join(frontendDir, 'android');
  const lanIp = getLanIp();
  const defaultMobileApi =
    process.env.VITE_API_URL ||
    process.env.VITE_DEFAULT_MOBILE_API_URL ||
    (lanIp && lanIp !== 'localhost' ? `http://${lanIp}:5000/api` : 'http://10.0.2.2:5000/api');

  console.log('[VyapaarFlow] Building frontend & syncing Capacitor Android project...');
  console.log(`[VyapaarFlow] Default mobile shop server URL: ${defaultMobileApi}`);
  runSync(`${pm} --filter @vyapaarflow/shared build`);
  runSync(`${pm} --filter @vyapaarflow/frontend build`, ROOT, {
    ...process.env,
    VITE_DEFAULT_MOBILE_API_URL: defaultMobileApi
  });

  if (!fs.existsSync(androidDir)) {
    runSync(`${pm} --filter @vyapaarflow/frontend exec cap add android`);
  }
  runSync(`${pm} --filter @vyapaarflow/frontend exec cap sync android`);

  const androidEnv = getAndroidEnv(androidDir);

  if (buildApkOnly) {
    const gradlew = isWin ? `"${path.join(androidDir, 'gradlew.bat')}"` : './gradlew';
    console.log('[VyapaarFlow] Compiling Android Debug APK...');
    runSync(`${gradlew} assembleDebug`, androidDir, androidEnv);
    const apkSrc = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
    const apkOut = path.join(ROOT, 'VyapaarFlow.apk');
    if (fs.existsSync(apkSrc)) {
      fs.copyFileSync(apkSrc, apkOut);
    }
    console.log(`\n[VyapaarFlow] APK ready:`);
    console.log(`  • ${apkOut}`);
    console.log(`  • ${apkSrc}`);
    return;
  }

  try {
    runSync(`${pm} --filter @vyapaarflow/frontend exec cap run android`, ROOT, androidEnv);
  } catch {
    console.log('\n[VyapaarFlow] No running Android emulator/device found — opening Android Studio...');
    runSync(`${pm} --filter @vyapaarflow/frontend exec cap open android`, ROOT, androidEnv);
  }
}

function buildDesktopWin() {
  ensureBuilt(true);
  console.log('[VyapaarFlow] Packaging compressed Windows Desktop Setup Installer (.exe)...');
  runSync(`${pm} --filter @vyapaarflow/desktop run build:win`);
  const releaseDir = path.join(ROOT, 'desktop', 'release');
  const setupExe = fs
    .readdirSync(releaseDir)
    .find((f) => f.startsWith('VyapaarFlow-Setup') && f.endsWith('.exe'));
  if (setupExe) {
    const src = path.join(releaseDir, setupExe);
    const dst = path.join(ROOT, 'VyapaarFlow-Setup.exe');
    fs.copyFileSync(src, dst);
    console.log(`\n[VyapaarFlow] Windows Setup Installer ready:`);
    console.log(`  • ${dst}`);
    console.log(`  • ${src}`);
  } else {
    console.log(`\n[VyapaarFlow] Desktop installer ready in: ${releaseDir}`);
  }
}

switch (mode) {
  case '--dev':
    launchElectron(true);
    break;
  case '--mobile':
    launchMobileLan();
    break;
  case '--android':
    launchAndroid(false);
    break;
  case '--build-android':
    launchAndroid(true);
    break;
  case '--build-desktop':
    buildDesktopWin();
    break;
  default:
    launchElectron(false);
    break;
}
