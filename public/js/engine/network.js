export class NetworkClient {
  constructor() {
    this.ws = null;
    this.clientId = null;
    this.room = null;
    this.pingMs = 0;
    this.jitterMs = 0;
    this.isHostClient = false;
    this.clientIp = null;
    this._superseded = false;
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
    return () => this.off(type, fn);
  }

  off(type, fn) {
    const set = this.handlers.get(type);
    if (!set) return;
    set.delete(fn);
    if (set.size === 0) this.handlers.delete(type);
  }

  emit(type, payload) {
    const set = this.handlers.get(type);
    if (set) {
      for (const fn of [...set]) fn(payload);
    }
  }

  connect() {
    this._superseded = false;
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${location.host}/ws`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.emit('connected', true);
      while (this._pendingQueue.length > 0 && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(this._pendingQueue.shift()));
      }
      this.send({ type: 'ping', t: performance.now() });
      if (this._pingTimer) clearInterval(this._pingTimer);
      this._pingTimer = setInterval(() => {
        this.send({ type: 'ping', t: performance.now() });
      }, 2000);
    };

    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (msg.type === 'welcome') {
        this.clientId = msg.clientId;
        if (typeof msg.isHost === 'boolean') this.isHostClient = msg.isHost;
        if (msg.clientIp) this.clientIp = msg.clientIp;
      } else if (msg.type === 'pong') {
        const rtt = Math.max(1, performance.now() - (msg.t || performance.now()));
        if (!this.pingMs) {
          this.pingMs = Math.round(rtt);
          this.jitterMs = 0;
        } else {
          const delta = Math.abs(rtt - this.pingMs);
          this.jitterMs = Math.round(this.jitterMs * 0.75 + delta * 0.25);
          this.pingMs = Math.max(1, Math.round(this.pingMs * 0.7 + rtt * 0.3));
        }
      } else if (msg.type === 'room_created' || msg.type === 'room_joined' || msg.type === 'room_state') {
        this.room = msg.room;
      } else if (msg.type === 'left_room') {
        this.room = null;
      } else if (msg.type === 'session_replaced') {
        this._superseded = true;
        if (this._reconnectTimer) {
          clearTimeout(this._reconnectTimer);
          this._reconnectTimer = null;
        }
        if (this._pingTimer) {
          clearInterval(this._pingTimer);
          this._pingTimer = null;
        }
        this._pendingQueue.length = 0;
      }
      this.emit(msg.type, msg);
    };

    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.emit('connected', false);
      if (this._pingTimer) {
        clearInterval(this._pingTimer);
        this._pingTimer = null;
      }
      if (this._reconnectTimer) {
        clearTimeout(this._reconnectTimer);
        this._reconnectTimer = null;
      }
      if (ev?.code === 4001) {
        const alreadySuperseded = this._superseded;
        this._superseded = true;
        this._pendingQueue.length = 0;
        if (!alreadySuperseded) {
          this.emit('session_replaced', {
            type: 'session_replaced',
            code: 4001,
            message: 'Kết nối mới từ IP của bạn đã mở; phiên cũ đã được đóng.',
          });
        }
        return;
      }
      if (this._superseded) {
        this._pendingQueue.length = 0;
        return;
      }
      this._reconnectTimer = setTimeout(() => {
        if (!this._superseded) this.connect();
      }, 2000);
    };

    ws.onerror = () => {};
  }

  createRoom({ name, agentId, spellF, spellG, mapId = 'summoners_rift' } = {}) {
    return this.send({
      type: 'create_room',
      name,
      agentId,
      spellF,
      spellG,
      mapId: mapId || 'summoners_rift',
    });
  }

  send(obj, { droppable = false } = {}) {
    if (this._superseded) return false;
    const payload = obj && obj.type === 'create_room' && !obj.mapId
      ? { ...obj, mapId: 'summoners_rift' }
      : obj;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      if (droppable && this.ws.bufferedAmount > 32768) {
        return false;
      }
      this.ws.send(JSON.stringify(payload));
      return true;
    }
    if (!droppable && this.ws && this.ws.readyState === WebSocket.CONNECTING && payload?.type !== 'ping') {
      if (this._pendingQueue.length < 16) this._pendingQueue.push(payload);
      return true;
    }
    return false;
  }
}
