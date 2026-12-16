'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, dialog, shell } = require('electron');

let mainWindow = null;
let serverHandle = null;
let isQuitting = false;

function loadOptionalEnvFile(filePath) {
  try {
    if (!fs.existsSync(filePath)) return;
    const raw = fs.readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore optional .env read errors
  }
}

async function startEmbeddedServer() {
  const appPath = app.getAppPath();
  const userDataDir = app.getPath('userData');
  const dataDir = path.join(userDataDir, 'data');
  const workspacesDir = path.join(userDataDir, 'workspaces');
  const tmpDir = path.join(app.getPath('temp'), 'scorm-studio-uploads');
  const distDir = path.join(appPath, 'dist');

  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(workspacesDir, { recursive: true });
  fs.mkdirSync(tmpDir, { recursive: true });

  loadOptionalEnvFile(path.join(userDataDir, '.env'));
  if (process.resourcesPath) {
    loadOptionalEnvFile(path.join(process.resourcesPath, '.env'));
  }

  process.env.NODE_ENV = 'production';
  process.env.SCORM_STUDIO_DESKTOP = '1';
  process.env.SCORM_STUDIO_NO_AUTOSTART = '1';
  process.env.SCORM_STUDIO_HOST = '127.0.0.1';
  process.env.PORT = '0';
  process.env.SCORM_STUDIO_DATA_DIR = dataDir;
  process.env.SCORM_STUDIO_WORKSPACES_DIR = workspacesDir;
  process.env.SCORM_STUDIO_TMP_DIR = tmpDir;
  process.env.SCORM_STUDIO_DIST_DIR = distDir;

  const serverEntry = path.join(appPath, 'dist-desktop', 'server.mjs');
  const mod = await import(pathToFileURL(serverEntry).href);
  if (typeof mod.startServer !== 'function') {
    throw new Error('Không tìm thấy hàm startServer trong gói máy chủ desktop.');
  }
  return await mod.startServer();
}

function createWindow(port) {
  const appUrl = `http://127.0.0.1:${port}`;
  const iconCandidate = path.join(app.getAppPath(), 'favicon.ico');

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    title: 'SKYPEC SCORM Studio 2.0',
    autoHideMenuBar: true,
    icon: fs.existsSync(iconCandidate) ? iconCandidate : undefined,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(appUrl)) {
      return { action: 'allow' };
    }
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.loadURL(appUrl);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const gotSingleLock = app.requestSingleInstanceLock();
if (!gotSingleLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      serverHandle = await startEmbeddedServer();
      createWindow(serverHandle.port);
    } catch (error) {
      const message = error instanceof Error ? error.stack || error.message : String(error);
      dialog.showErrorBox(
        'Lỗi khởi động SKYPEC SCORM Studio',
        `Không thể khởi chạy máy chủ cục bộ:\n\n${message}`
      );
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && serverHandle) {
      createWindow(serverHandle.port);
    }
  });

  app.on('before-quit', async (event) => {
    if (isQuitting || !serverHandle) return;
    isQuitting = true;
    event.preventDefault();
    try {
      await serverHandle.close(false);
    } catch {
      // Ignore shutdown cleanup errors
    } finally {
      serverHandle = null;
      app.exit(0);
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
