'use strict';

const { contextBridge } = require('electron');

try {
  contextBridge.exposeInMainWorld('innerGate', {
    version: '0.2.0',
    platform: 'electron',
  });
} catch (err) {
  console.error('[electron/preload.js] failed to expose innerGate API:', {
    cause: err && err.message ? err.message : err,
    hint: 'Ensure contextIsolation: true in BrowserWindow webPreferences.',
  });
}
