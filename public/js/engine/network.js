export class NetworkClient {
  constructor() {
    this.ws = null;
    this.clientId = null;
    this.room = null;
    this.pingMs = 0;
    this.handlers = new Map();
    this._pingTimer = null;
    this._reconnectTimer = null;
    this._pendingQueue = [];
  }

  get roomId() {
    return this.room?.roomId || null;
  }

  get isHost() {
    return Boolean(this.room && this.clientId && this.room.hostId === this.clientId);
  }

  on(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type).add(fn);
  }

  emit(type, payload) {
    const set = this.handlers.get(type);
    if (set) {
      for (const fn of set) fn(payload);
    }
  }

  connect() {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${location.host}/ws`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.emit('connected', true);
      while (this._pendingQueue.length > 0 && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(this._pendingQueue.shift()));
      }
      if (this._pingTimer) clearInterval(this._pingTimer);
      this._pingTimer = setInterval(() => {
        this.send({ type: 'ping', t: performance.now() });
      }, 2500);
    };

    ws.onmessage = (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (msg.type === 'welcome') {
        this.clientId = msg.clientId;
      } else if (msg.type === 'pong') {
        this.pingMs = Math.max(1, Math.round(performance.now() - (msg.t || performance.now())));
      } else if (msg.type === 'room_created' || msg.type === 'room_joined' || msg.type === 'room_state') {
        this.room = msg.room;
      } else if (msg.type === 'left_room') {
        this.room = null;
      }
      this.emit(msg.type, msg);
    };

    ws.onclose = () => {
      this.emit('connected', false);
      if (this._pingTimer) clearInterval(this._pingTimer);
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = setTimeout(() => this.connect(), 2000);
    };

    ws.onerror = () => {};
  }

  send(obj) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(obj));
      return true;
    }
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING && obj?.type !== 'ping') {
      if (this._pendingQueue.length < 16) this._pendingQueue.push(obj);
      return true;
    }
    return false;
  }
}
