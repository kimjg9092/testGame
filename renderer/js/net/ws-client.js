'use strict';

const URL_REGEX = /^wss?:\/\/[\w.-]+:\d{1,5}$/;

export class WSClient {
  constructor(url, handlers = {}) {
    if (typeof url !== 'string' || !URL_REGEX.test(url)) {
      throw new TypeError(
        `[ws-client.js] [constructor] invalid url: ${url}. ` +
        `Hint: expected ws://host:port — match ${URL_REGEX}.`,
      );
    }
    if (handlers != null && typeof handlers !== 'object') {
      throw new TypeError(
        '[ws-client.js] [constructor] handlers must be an object or omitted.',
      );
    }
    this.url = url;
    this.handlers = handlers || {};
    this.socket = null;
    this.shouldReconnect = true;
    this._retryDelay = 500;
  }

  connect() {
    let socket;
    try {
      socket = new WebSocket(this.url);
    } catch (err) {
      console.error('[ws-client.js] [connect] WebSocket constructor failed:', {
        cause: err && err.message ? err.message : err,
        hint: `Check that python backend is listening at ${this.url}.`,
      });
      this._scheduleReconnect();
      return;
    }
    this.socket = socket;

    socket.addEventListener('open', () => {
      this._retryDelay = 500;
      this._safe('onOpen');
    });

    socket.addEventListener('message', (ev) => {
      let parsed;
      try {
        parsed = JSON.parse(ev.data);
      } catch (err) {
        console.error('[ws-client.js] [onmessage] JSON parse failed:', {
          cause: err && err.message ? err.message : err,
          hint: 'Backend must send JSON-serialized strings.',
          raw: typeof ev.data === 'string' ? ev.data.slice(0, 200) : '<binary>',
        });
        return;
      }
      this._safe('onMessage', parsed);
    });

    socket.addEventListener('error', () => {
      console.warn('[ws-client.js] [onerror] socket error — reconnect scheduled.');
    });

    socket.addEventListener('close', () => {
      this._safe('onClose');
      this._scheduleReconnect();
    });
  }

  send(obj) {
    if (this.socket == null || this.socket.readyState !== WebSocket.OPEN) {
      console.warn('[ws-client.js] [send] socket not open, dropping message.', {
        readyState: this.socket ? this.socket.readyState : 'null',
      });
      return false;
    }
    if (obj == null || typeof obj !== 'object') {
      console.error('[ws-client.js] [send] payload must be a non-null object.', {
        received: typeof obj,
      });
      return false;
    }
    try {
      this.socket.send(JSON.stringify(obj));
      return true;
    } catch (err) {
      console.error('[ws-client.js] [send] serialize/send failed:', {
        cause: err && err.message ? err.message : err,
        hint: 'Payload likely contains circular refs or non-serializable types.',
      });
      return false;
    }
  }

  close() {
    this.shouldReconnect = false;
    if (this.socket) {
      try { this.socket.close(); } catch (_) { /* ignore */ }
    }
  }

  _safe(name, ...args) {
    const fn = this.handlers[name];
    if (typeof fn !== 'function') return;
    try {
      fn(...args);
    } catch (err) {
      console.error(`[ws-client.js] [_safe] handler '${name}' threw:`, {
        cause: err && err.message ? err.message : err,
      });
    }
  }

  _scheduleReconnect() {
    if (!this.shouldReconnect) return;
    const delay = Math.min(this._retryDelay, 5000);
    setTimeout(() => this.connect(), delay);
    this._retryDelay = Math.min(this._retryDelay * 2, 5000);
  }
}
