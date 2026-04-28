'use strict';

/**
 * Electron shell — desktop dev preview of the mobile build. The game now
 * runs entirely in the renderer (no Python backend), so this file only
 * sizes a portrait window and loads the HTML. Python files are kept in
 * the repo for the planned multiplayer server, but are not spawned.
 */

const { app, BrowserWindow } = require('electron');
const path = require('node:path');

let mainWindow = null;

function createMainWindow() {
  try {
    mainWindow = new BrowserWindow({
      width: 540,           // portrait — phone-aspect dev preview
      height: 960,
      resizable: true,
      backgroundColor: '#02020a',
      title: 'Inner Gate',
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });

    const indexPath = path.join(__dirname, '..', 'renderer', 'index.html');
    mainWindow.loadFile(indexPath).catch((err) => {
      console.error('[electron/main.js] [createMainWindow] loadFile failed:', {
        cause: err && err.message ? err.message : err,
        hint: `Verify renderer entry exists at: ${indexPath}`,
      });
    });

    mainWindow.on('closed', () => { mainWindow = null; });
  } catch (err) {
    console.error('[electron/main.js] [createMainWindow] window creation threw:', {
      cause: err && err.message ? err.message : err,
      hint: 'Check Electron version and preload path.',
    });
  }
}

app.whenReady()
  .then(() => {
    createMainWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    });
  })
  .catch((err) => {
    console.error('[electron/main.js] [app.whenReady] init failed:', {
      cause: err && err.message ? err.message : err,
    });
  });

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
