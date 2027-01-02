const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const { spawn, execSync } = require('child_process');
const http = require('http');
const net = require('net');
const path = require('path');
const fs = require('fs');

const IS_DEV_MODE = process.argv.includes('--dev');
app.setName('VyapaarFlow');
app.commandLine.appendSwitch('proxy-bypass-list', 'localhost;127.0.0.1;[::1]');
const ROOT_DIR = app.isPackaged ? process.resourcesPath : path.resolve(__dirname, '..');
const BACKEND_DIR = path.join(ROOT_DIR, 'backend');
const FRONTEND_DIST = path.join(ROOT_DIR, 'frontend', 'dist');
const ICON_PATH = path.join(__dirname, 'build', 'icon.png');

let mainWindow = null;
let managedChild = null;

// Enforce single desktop instance so duplicate backends are never spawned
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function httpCheck(url, expectHtml = false) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: 1500 }, (res) => {
      const okStatus = res.statusCode >= 200 && res.statusCode < 400;
      const contentType = String(res.headers['content-type'] || '');
      res.resume();
      if (!okStatus) return resolve(false);
      if (expectHtml) return resolve(contentType.includes('text/html'));
      return resolve(true);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

function findFreePort(preferred) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', () => {
      const fallback = net.createServer();
      fallback.unref();
      fallback.on('error', reject);
      fallback.listen(0, '127.0.0.1', () => {
        const addr = fallback.address();
        const port = typeof addr === 'object' && addr ? addr.port : 5050;
        fallback.close(() => resolve(port));
      });
    });
    server.listen(preferred, '127.0.0.1', () => {
      server.close(() => resolve(preferred));
    });
  });
}

async function waitForUrl(url, timeoutMs = 45000, expectHtml = false) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await httpCheck(url, expectHtml)) return true;
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

function killManagedChild() {
  if (!managedChild || !managedChild.pid) return;
  const pid = managedChild.pid;
  managedChild = null;
  try {
    if (process.platform === 'win32') {
      execSync(`taskkill /pid ${pid} /T /F`, { stdio: 'ignore' });
    } else {
      process.kill(-pid, 'SIGTERM');
    }
  } catch {
    // ignore if already stopped
  }
}

function buildSplashDataUrl(statusText) {
  const html = `<!doctype html>
  <html><head><meta charset="utf-8"><style>
    body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#F7F4EE;color:#1F1B16;font-family:system-ui,-apple-system,sans-serif}
    .card{display:flex;flex-direction:column;align-items:center;gap:14px;padding:32px 40px;border-radius:16px;background:#FDFBF7;border:1px solid rgba(31,27,22,.12);box-shadow:0 8px 30px rgba(31,27,22,.06)}
    .badge{width:48px;height:48px;border-radius:12px;background:#B45309;color:#FDFBF7;display:flex;align-items:center;justify-content:center;font-family:ui-monospace,monospace;font-weight:600;font-size:18px}
    h1{margin:0;font-size:18px;font-weight:600;letter-spacing:-.01em}
    p{margin:0;font-size:13px;color:#665E54}
  </style></head>
  <body><div class="card"><div class="badge">VF</div><h1>VyapaarFlow</h1><p>${statusText}</p></div></body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

async function resolveAppUrl() {
  if (IS_DEV_MODE) {
    const devUp =
      (await httpCheck('http://127.0.0.1:5000/api/health')) &&
      (await httpCheck('http://localhost:3000', true));
    if (devUp) return 'http://localhost:3000';

    const startScript = path.join(ROOT_DIR, 'start.js');
    managedChild = spawn(process.platform === 'win32' ? 'node.exe' : 'node', [startScript], {
      cwd: ROOT_DIR,
      stdio: 'inherit',
      env: { ...process.env }
    });

    const ready =
      (await waitForUrl('http://127.0.0.1:5000/api/health', 45000)) &&
      (await waitForUrl('http://localhost:3000', 30000, true));
    if (!ready) throw new Error('Timed out waiting for VyapaarFlow dev servers');
    return 'http://localhost:3000';
  }

  // Reuse already-running unified server on port 5000 if healthy & serving the frontend
  if (
    (await httpCheck('http://127.0.0.1:5000/api/health')) &&
    (await httpCheck('http://127.0.0.1:5000/', true))
  ) {
    return 'http://localhost:5000';
  }

  const backendEntry = path.join(BACKEND_DIR, 'dist', 'server.js');
  if (!fs.existsSync(backendEntry) || !fs.existsSync(path.join(FRONTEND_DIST, 'index.html'))) {
    throw new Error(
      'App build artifacts not found. Run "pnpm run build" or launch with "pnpm app".'
    );
  }

  const port = await findFreePort(5000);
  const userDataDir = app.getPath('userData');
  fs.mkdirSync(userDataDir, { recursive: true });
  const dataDir = path.join(userDataDir, 'mongodb-data');
  const bundledMongod = path.join(ROOT_DIR, 'mongodb', 'mongod.exe');
  const childEnv = {
    ...process.env,
    PORT: String(port),
    NODE_ENV: 'development',
    SERVE_FRONTEND: 'true',
    FRONTEND_DIST_DIR: FRONTEND_DIST,
    FRONTEND_URL: `http://localhost:${port}`,
    VYAPAAR_DATA_DIR: dataDir,
    ...(fs.existsSync(bundledMongod) ? { MONGOMS_SYSTEM_BINARY: bundledMongod } : {})
  };

  if (app.isPackaged) {
    const logStream = fs.createWriteStream(path.join(userDataDir, 'backend.log'), { flags: 'a' });
    managedChild = spawn(process.execPath, [backendEntry], {
      cwd: BACKEND_DIR,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      env: { ...childEnv, ELECTRON_RUN_AS_NODE: '1' }
    });
    managedChild.stdout?.pipe(logStream);
    managedChild.stderr?.pipe(logStream);
  } else {
    managedChild = spawn(process.platform === 'win32' ? 'node.exe' : 'node', [backendEntry], {
      cwd: BACKEND_DIR,
      stdio: 'inherit',
      env: childEnv
    });
  }

  const ready = await waitForUrl(`http://127.0.0.1:${port}/api/health`, 45000);
  if (!ready) {
    throw new Error(`VyapaarFlow backend failed to start on port ${port}`);
  }
  return `http://localhost:${port}`;
}

function buildAppMenu(win) {
  const template = [
    {
      label: 'File',
      submenu: [
        {
          label: 'New Bill (F2)',
          accelerator: 'F2',
          click: () => win.webContents.executeJavaScript("window.location.assign('/billing')").catch(() => {})
        },
        {
          label: 'Print Receipt / Invoice',
          accelerator: 'CmdOrCtrl+P',
          click: () => win.webContents.print({ silent: false, printBackground: true })
        },
        { type: 'separator' },
        { role: 'reload' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' }
      ]
    },
    {
      label: 'View',
      submenu: [
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { role: 'toggleDevTools' }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

async function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 840,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#F7F4EE',
    title: 'VyapaarFlow — Retail Khata & Billing',
    icon: fs.existsSync(ICON_PATH) ? ICON_PATH : undefined,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  buildAppMenu(mainWindow);

  // Grant camera (barcode scanner) & mic (Bol-ke Bill voice billing) on trusted local app origin
  const ses = mainWindow.webContents.session;
  ses.setPermissionRequestHandler((webContents, permission, callback) => {
    const url = webContents.getURL();
    const isLocalOrigin = url.startsWith('http://localhost:') || url.startsWith('http://127.0.0.1:');
    if (isLocalOrigin && (permission === 'media' || permission === 'clipboard-sanitized-write')) {
      return callback(true);
    }
    return callback(false);
  });

  // Open WhatsApp reminders (wa.me) and external docs in the user's default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://localhost:') || url.startsWith('http://127.0.0.1:')) {
      return { action: 'allow' };
    }
    shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(buildSplashDataUrl('Starting local shop server & ledger...'));
  mainWindow.show();

  try {
    const targetUrl = await resolveAppUrl();
    if (mainWindow && !mainWindow.isDestroyed()) {
      await mainWindow.loadURL(targetUrl);
    }
  } catch (err) {
    dialog.showErrorBox(
      'VyapaarFlow Startup Error',
      err instanceof Error ? err.message : String(err)
    );
    app.quit();
  }
}

app.whenReady().then(createMainWindow);

app.on('before-quit', killManagedChild);
app.on('window-all-closed', () => {
  killManagedChild();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
