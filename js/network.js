// Zero-CDN Triple-Relay WSS MQTT + BroadcastChannel Online Sync Engine
// Works cleanly on Android content://, iOS Safari, 5G CGNAT/Roaming, China<->Vietnam, and app-switching!
import { t } from "./i18n.js?v=23";

const NET_TOPIC_PREFIX = "capyduo/v9/r/";
const NET_RELAYS = [
  { id: "emqx", name: "EMQX", url: "wss://broker.emqx.io:8084/mqtt" },
  { id: "emqx-cn", name: "EMQX-CN", url: "wss://broker-cn.emqx.io:8084/mqtt" },
  { id: "hivemq", name: "HiveMQ", url: "wss://broker.hivemq.com:8884/mqtt" },
];

const _netTextEnc = new TextEncoder();
const _netTextDec = new TextDecoder();

function _mqttEncodeVarInt(n) {
  const out = [];
  let v = n;
  do {
    let b = v % 128;
    v = Math.floor(v / 128);
    if (v > 0) b |= 0x80;
    out.push(b);
  } while (v > 0);
  return out;
}

function _mqttEncodeStr(str) {
  const bytes = _netTextEnc.encode(str);
  const out = new Uint8Array(bytes.length + 2);
  out[0] = (bytes.length >> 8) & 0xff;
  out[1] = bytes.length & 0xff;
  out.set(bytes, 2);
  return out;
}

function _mqttBuildConnect(clientId) {
  const cid = _mqttEncodeStr(clientId);
  // Protocol "MQTT" (3.1.1 = 0x04), CleanSession = 0x02, KeepAlive = 25s (0x0019)
  const vh = new Uint8Array([0x00, 0x04, 0x4d, 0x51, 0x54, 0x54, 0x04, 0x02, 0x00, 0x19]);
  const rem = _mqttEncodeVarInt(vh.length + cid.length);
  const pkt = new Uint8Array(1 + rem.length + vh.length + cid.length);
  pkt[0] = 0x10;
  pkt.set(rem, 1);
  pkt.set(vh, 1 + rem.length);
  pkt.set(cid, 1 + rem.length + vh.length);
  return pkt;
}

function _mqttBuildSubscribe(pktId, topic) {
  const tBytes = _mqttEncodeStr(topic);
  const rem = _mqttEncodeVarInt(2 + tBytes.length + 1);
  const pkt = new Uint8Array(1 + rem.length + 2 + tBytes.length + 1);
  pkt[0] = 0x82;
  pkt.set(rem, 1);
  const o = 1 + rem.length;
  pkt[o] = (pktId >> 8) & 0xff;
  pkt[o + 1] = pktId & 0xff;
  pkt.set(tBytes, o + 2);
  pkt[o + 2 + tBytes.length] = 0x00; // QoS 0
  return pkt;
}

function _mqttBuildPublish(topic, jsonStr) {
  const tBytes = _mqttEncodeStr(topic);
  const pBytes = _netTextEnc.encode(jsonStr);
  const rem = _mqttEncodeVarInt(tBytes.length + pBytes.length);
  const pkt = new Uint8Array(1 + rem.length + tBytes.length + pBytes.length);
  pkt[0] = 0x30;
  pkt.set(rem, 1);
  pkt.set(tBytes, 1 + rem.length);
  pkt.set(pBytes, 1 + rem.length + tBytes.length);
  return pkt;
}

class MqttWsRelay {
  constructor(spec, topic, clientId, { onReady, onDrop, onMessage }) {
    this.spec = spec;
    this.topic = topic;
    this.clientId = `${clientId}_${spec.id.slice(0, 2)}`;
    this.onReady = onReady;
    this.onDrop = onDrop;
    this.onMessage = onMessage;

    this.ws = null;
    this.state = "idle"; // idle | connecting | ready | failed
    this.stopped = false;
    this.rxBuf = new Uint8Array(0);
    this.pingTimer = null;
    this.connectTimer = null;
    this.retryTimer = null;
    this.retryCount = 0;
  }

  start() {
    this.stopped = false;
    this._connect();
  }

  stop() {
    this.stopped = true;
    this._clearTimers();
    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(new Uint8Array([0xe0, 0x00])); // MQTT DISCONNECT
        }
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        this.ws.close();
      } catch (e) {}
      this.ws = null;
    }
    this.rxBuf = new Uint8Array(0);
    this.state = "idle";
  }

  ensureAlive() {
    if (this.stopped) return;
    if (this.state === "ready" && this.ws && this.ws.readyState === WebSocket.OPEN) {
      try { this.ws.send(new Uint8Array([0xc0, 0x00])); } catch (e) {}
      return;
    }
    if (this.state !== "connecting") {
      this.retryCount = 0;
      if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; }
      this._connect();
    }
  }

  publish(jsonStr) {
    if (this.state !== "ready" || !this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(_mqttBuildPublish(this.topic, jsonStr));
      return true;
    } catch (e) {
      return false;
    }
  }

  _clearTimers() {
    if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
    if (this.connectTimer) { clearTimeout(this.connectTimer); this.connectTimer = null; }
    if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; }
  }

  _connect() {
    if (this.stopped) return;
    this._clearTimers();
    this.rxBuf = new Uint8Array(0);
    this.state = "connecting";

    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        this.ws.close();
      } catch (e) {}
      this.ws = null;
    }

    let ws;
    try {
      ws = new WebSocket(this.spec.url, "mqtt");
      ws.binaryType = "arraybuffer";
    } catch (e) {
      this._handleDrop();
      return;
    }
    this.ws = ws;

    this.connectTimer = setTimeout(() => {
      if (this.ws === ws && this.state !== "ready") {
        try { ws.close(); } catch (e) {}
        this._handleDrop();
      }
    }, 7500);

    ws.onopen = () => {
      if (this.stopped || this.ws !== ws) return;
      try {
        ws.send(_mqttBuildConnect(this.clientId));
      } catch (e) {
        this._handleDrop();
      }
    };

    ws.onmessage = (ev) => {
      if (this.stopped || this.ws !== ws) return;
      if (ev.data instanceof ArrayBuffer) {
        this._appendRx(new Uint8Array(ev.data));
      } else if (ev.data instanceof Blob) {
        ev.data.arrayBuffer().then((buf) => {
          if (!this.stopped && this.ws === ws) this._appendRx(new Uint8Array(buf));
        }).catch(() => {});
      }
    };

    ws.onerror = () => {
      // onclose will handle retry cleanly
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this._handleDrop();
    };
  }

  _handleDrop() {
    const wasReady = this.state === "ready";
    this._clearTimers();
    this.state = "failed";
    if (wasReady && this.onDrop) this.onDrop(this);
    if (this.stopped) return;
    this.retryCount += 1;
    const delay = Math.min(9000, 1400 * this.retryCount);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.stopped) this._connect();
    }, delay);
  }

  _appendRx(chunk) {
    if (!chunk || !chunk.length) return;
    const merged = new Uint8Array(this.rxBuf.length + chunk.length);
    merged.set(this.rxBuf, 0);
    merged.set(chunk, this.rxBuf.length);
    this.rxBuf = merged;

    while (this.rxBuf.length >= 2) {
      const typeByte = this.rxBuf[0];
      let mult = 1;
      let remLen = 0;
      let idx = 1;
      let complete = false;
      while (idx < this.rxBuf.length && idx <= 4) {
        const digit = this.rxBuf[idx++];
        remLen += (digit & 0x7f) * mult;
        if ((digit & 0x80) === 0) {
          complete = true;
          break;
        }
        mult *= 128;
      }
      if (!complete) {
        if (idx > 4) {
          try { this.ws?.close(); } catch (e) {}
          this._handleDrop();
        }
        break;
      }
      const totalLen = idx + remLen;
      if (this.rxBuf.length < totalLen) break;
      const body = this.rxBuf.subarray(idx, totalLen);
      this.rxBuf = totalLen === this.rxBuf.length ? new Uint8Array(0) : this.rxBuf.subarray(totalLen);
      this._dispatchPacket(typeByte, body);
    }
  }

  _dispatchPacket(typeByte, body) {
    const pktType = typeByte >> 4;
    if (pktType === 2) {
      // CONNACK
      if (body.length >= 2 && body[1] === 0x00) {
        try {
          this.ws?.send(_mqttBuildSubscribe(1, this.topic));
        } catch (e) {
          this._handleDrop();
        }
      } else {
        this._handleDrop();
      }
    } else if (pktType === 9) {
      // SUBACK
      if (this.connectTimer) { clearTimeout(this.connectTimer); this.connectTimer = null; }
      this.retryCount = 0;
      this.state = "ready";
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          try { this.ws.send(new Uint8Array([0xc0, 0x00])); } catch (e) {}
        }
      }, 18000);
      if (this.onReady) this.onReady(this);
    } else if (pktType === 3) {
      // PUBLISH
      if (body.length < 2) return;
      const tLen = (body[0] << 8) | body[1];
      let pos = 2 + tLen;
      const qos = (typeByte & 0x06) >> 1;
      if (qos > 0) pos += 2;
      if (pos > body.length) return;
      try {
        const text = _netTextDec.decode(body.subarray(pos));
        const msg = JSON.parse(text);
        if (this.onMessage) this.onMessage(msg, this.spec.name);
      } catch (e) {}
    }
  }
}

class NetworkManager {
  constructor() {
    this.mode = "local"; // "local" | "online"
    this.role = -1;      // -1: local, 0: host (Lulu P1), 1: guest (Lumei P2)
    this.roomCode = "";
    this.clientId = "";
    this.seq = 0;
    this.status = "offline"; // offline | waiting | connecting | connected | reconnecting | error
    this.statusDetail = "";
    this.peerConnected = false;
    this.lastPeerSeenAt = 0;
    this.rttMs = null;
    this.activeRelayName = "";

    this.relays = [];
    this.bc = null;
    this.seenMids = new Set();
    this.outbox = [];

    this.initialKickTimer = null;
    this.helloTimer = null;
    this.heartbeatTimer = null;
    this.noRelayTimer = null;
    this.noHostHintTimer = null;

    this.listeners = {
      status: [],
      message: [],
      connected: [],
      disconnected: [],
    };

    this._bindLifecycleHooks();
  }

  _bindLifecycleHooks() {
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible" && this.mode === "online" && this.roomCode) {
          this._wakeUpNetwork();
        }
      });
    }
    if (typeof window !== "undefined") {
      window.addEventListener("online", () => {
        if (this.mode === "online" && this.roomCode) {
          this._wakeUpNetwork();
        }
      });
    }
  }

  _wakeUpNetwork() {
    this.relays.forEach((r) => r.ensureAlive());
    if (this._getReadyRelays().length > 0) {
      if (this.role === 1) {
        this._publishRaw({ _sys: "HELLO" });
      } else if (this.role === 0) {
        this._publishRaw({ _sys: "HOST_HERE" });
        if (this.peerConnected) this._publishRaw({ _sys: "PING", sentAt: Date.now() });
      }
    }
  }

  on(evt, fn) {
    if (this.listeners[evt]) this.listeners[evt].push(fn);
  }

  _emit(evt, ...args) {
    (this.listeners[evt] || []).forEach((fn) => {
      try { fn(...args); } catch (e) { console.error(`[Net:${evt}]`, e); }
    });
  }

  _setStatus(status, detail = "") {
    this.status = status;
    if (detail) this.statusDetail = detail;
    this._emit("status", status, this.statusDetail);
  }

  _clearTimers() {
    if (this.initialKickTimer) { clearTimeout(this.initialKickTimer); this.initialKickTimer = null; }
    if (this.helloTimer) { clearInterval(this.helloTimer); this.helloTimer = null; }
    if (this.heartbeatTimer) { clearInterval(this.heartbeatTimer); this.heartbeatTimer = null; }
    if (this.noRelayTimer) { clearTimeout(this.noRelayTimer); this.noRelayTimer = null; }
    if (this.noHostHintTimer) { clearTimeout(this.noHostHintTimer); this.noHostHintTimer = null; }
  }

  _getReadyRelays() {
    return this.relays.filter((r) => r.state === "ready");
  }

  _getRelayNamesText() {
    const names = this._getReadyRelays().map((r) => r.spec.name);
    return names.length ? names.join("+") : "";
  }

  _openBroadcastChannel(code) {
    if (this.bc) { try { this.bc.close(); } catch (e) {} this.bc = null; }
    if (typeof BroadcastChannel !== "undefined" && code) {
      try {
        this.bc = new BroadcastChannel(`capy_room_bc_${code}`);
        this.bc.onmessage = (ev) => {
          this._handleIncoming(ev.data, "LocalTab");
        };
      } catch (e) {
        this.bc = null;
      }
    }
  }

  disconnect() {
    this._clearTimers();
    this.relays.forEach((r) => r.stop());
    this.relays = [];
    if (this.bc) { try { this.bc.close(); } catch (e) {} this.bc = null; }
    this.seenMids.clear();
    this.outbox = [];
    this.mode = "local";
    this.role = -1;
    this.roomCode = "";
    this.clientId = "";
    this.peerConnected = false;
    this.lastPeerSeenAt = 0;
    this.rttMs = null;
    this.activeRelayName = "";
    this.statusDetail = "";
    this._setStatus("offline", "");
  }

  setLocalMode() {
    this.disconnect();
    this.mode = "local";
    this.role = -1;
  }

  _startSession(role, code) {
    this.disconnect();
    this.mode = "online";
    this.role = role;
    this.roomCode = code;
    this.clientId = `c9_${role}_${Math.random().toString(36).slice(2, 8)}`;
    this.seq = 0;
    this.peerConnected = false;
    this.rttMs = null;

    this._openBroadcastChannel(code);
    const topic = `${NET_TOPIC_PREFIX}${code}`;

    if (role === 0) {
      this._setStatus("waiting", t(`正在接入云端创建房间 ${code}…`, `Đang tạo phòng ${code}...`));
    } else {
      this._setStatus("connecting", t(`正在接入云端连接房间 ${code}…`, `Đang nối phòng ${code}...`));
    }

    this.relays = NET_RELAYS.map(
      (spec) =>
        new MqttWsRelay(spec, topic, this.clientId, {
          onReady: (relay) => this._onRelayReady(relay),
          onDrop: (relay) => this._onRelayDrop(relay),
          onMessage: (msg, relayName) => this._handleIncoming(msg, relayName),
        })
    );
    this.relays.forEach((r) => r.start());

    // Local BroadcastChannel kick (works immediately for same-device dual tabs even offline)
    this.initialKickTimer = setTimeout(() => {
      this.initialKickTimer = null;
      if (this.mode === "online" && !this.peerConnected) {
        this._publishRaw({ _sys: role === 1 ? "HELLO" : "HOST_HERE" });
      }
    }, 150);

    // Periodic presence beacon until peer connects
    this.helloTimer = setInterval(() => {
      if (this.mode !== "online") return;
      if (!this.peerConnected) {
        if (this.role === 1) this._publishRaw({ _sys: "HELLO" });
        else this._publishRaw({ _sys: "HOST_HERE" });
      }
    }, role === 1 ? 2400 : 4000);

    // Warn clearly if no relay connects after 9s
    this.noRelayTimer = setTimeout(() => {
      if (this.mode === "online" && !this.peerConnected && this._getReadyRelays().length === 0) {
        this._setStatus(
          "error",
          t("未连上云端中继，请检查手机网络后点左上角房号重试", "Không nối được máy chủ, hãy kiểm tra mạng và thử lại")
        );
      }
    }, 9000);

    // Helpful hint if guest reached cloud relays but host hasn't replied after 11s
    if (role === 1) {
      this.noHostHintTimer = setTimeout(() => {
        if (this.mode === "online" && !this.peerConnected && this._getReadyRelays().length > 0) {
          const names = this._getRelayNamesText();
          this._setStatus(
            "connecting",
            t(
              `云端已通(${names})，正等待房主 ${code} 响应（请确认房主停留在游戏页且房号一致）`,
              `Đã nối server (${names}), đang chờ chủ phòng ${code} phản hồi...`
            )
          );
        }
      }, 11000);
    }
  }

  _onRelayReady(relay) {
    if (this.mode !== "online") return;
    if (this.noRelayTimer) { clearTimeout(this.noRelayTimer); this.noRelayTimer = null; }
    const names = this._getRelayNamesText();
    this._flushOutbox();

    if (!this.peerConnected) {
      if (this.role === 0) {
        this._setStatus(
          "waiting",
          t(`房号 ${this.roomCode} 已就绪(${names})，等噜妹加入`, `Phòng ${this.roomCode} sẵn sàng (${names})`)
        );
        this._publishRaw({ _sys: "HOST_HERE" });
      } else {
        this._setStatus(
          "connecting",
          t(`云端已通(${names})，正在呼叫房间 ${this.roomCode}…`, `Đã nối (${names}), đang gọi phòng ${this.roomCode}...`)
        );
        this._publishRaw({ _sys: "HELLO" });
      }
    } else {
      // Refresh diagnostics label while already connected
      this._emit("status", this.status, this.statusDetail);
    }
  }

  _onRelayDrop() {
    if (this.mode !== "online") return;
    const readyCount = this._getReadyRelays().length;
    if (readyCount === 0 && this.peerConnected) {
      this._setStatus("reconnecting", t("网络波动，正在自动重连云端…", "Mạng chập chờn, đang tự động nối lại..."));
    } else {
      this._emit("status", this.status, this.statusDetail);
    }
  }

  _startHeartbeat() {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.lastPeerSeenAt = Date.now();
    this.heartbeatTimer = setInterval(() => {
      if (this.mode !== "online" || !this.peerConnected) return;
      this._publishRaw({ _sys: "PING", sentAt: Date.now() });
      const silentMs = Date.now() - this.lastPeerSeenAt;
      if (silentMs > 25000 && this.status === "connected") {
        this._setStatus(
          "reconnecting",
          t("对方可能切到了后台，正在等待恢复…", "Đối phương có thể đang ẩn ứng dụng, đang chờ...")
        );
        this._emit("disconnected");
      }
    }, 6000);
  }

  _markPeerAlive(sourceName, emitConnected = false) {
    const wasConnected = this.peerConnected;
    const wasNotGreen = this.status !== "connected";
    this.peerConnected = true;
    this.lastPeerSeenAt = Date.now();
    if (sourceName) this.activeRelayName = sourceName;
    if (this.noHostHintTimer) { clearTimeout(this.noHostHintTimer); this.noHostHintTimer = null; }
    if (!this.heartbeatTimer) this._startHeartbeat();

    const rttPart = typeof this.rttMs === "number" ? ` • ${this.rttMs}ms` : "";
    const via = this.activeRelayName ? ` (${this.activeRelayName}${rttPart})` : "";
    if (!wasConnected || wasNotGreen) {
      this._setStatus("connected", t(`已连线${via}`, `Đã kết nối${via}`));
    }
    if (!wasConnected || emitConnected) {
      this._emit("connected", this.role);
    }
  }

  _handleIncoming(msg, sourceName) {
    if (this.mode !== "online" || !msg || typeof msg !== "object") return;
    if (msg._room && msg._room !== this.roomCode) return;
    if (msg._cid === this.clientId || msg._senderRole === this.role) return;

    if (msg._mid) {
      if (this.seenMids.has(msg._mid)) return;
      this.seenMids.add(msg._mid);
      if (this.seenMids.size > 400) {
        const firstKey = this.seenMids.values().next().value;
        this.seenMids.delete(firstKey);
      }
    }

    if (msg._sys === "PING") {
      this._markPeerAlive(sourceName, false);
      this._publishRaw({ _sys: "PONG", sentAt: msg.sentAt });
      return;
    }

    if (msg._sys === "PONG") {
      if (typeof msg.sentAt === "number") {
        this.rttMs = Math.max(1, Math.min(9999, Date.now() - msg.sentAt));
      }
      this._markPeerAlive(sourceName, false);
      return;
    }

    if (msg._sys === "HOST_HERE") {
      if (this.role === 1) {
        this._publishRaw({ _sys: "HELLO" });
      }
      return;
    }

    if (msg._sys === "HELLO") {
      if (this.role === 0) {
        this._publishRaw({ _sys: "WELCOME", to: msg._cid || "" });
        // Always emit connected for host so fresh/reconnected guests get FULL_SYNC!
        this._markPeerAlive(sourceName, true);
      }
      return;
    }

    if (msg._sys === "WELCOME") {
      if (this.role === 1) {
        this._markPeerAlive(sourceName, false);
      }
      return;
    }

    // Normal game payload
    this._markPeerAlive(sourceName, false);
    this._emit("message", msg);
  }

  _publishRaw(payload) {
    if (this.mode !== "online" || !this.roomCode) return;
    const msg = {
      ...payload,
      _mid: `${this.clientId}_${++this.seq}`,
      _cid: this.clientId,
      _senderRole: this.role,
      _room: this.roomCode,
      ts: Date.now(),
    };
    const jsonStr = JSON.stringify(msg);
    let sentAny = false;
    this.relays.forEach((r) => {
      if (r.publish(jsonStr)) sentAny = true;
    });
    if (this.bc) {
      try {
        this.bc.postMessage(msg);
        sentAny = true;
      } catch (e) {}
    }
    if (!sentAny && !payload._sys) {
      this.outbox.push({ jsonStr, ts: Date.now() });
      if (this.outbox.length > 12) this.outbox.shift();
    }
  }

  _flushOutbox() {
    if (!this.outbox.length) return;
    const now = Date.now();
    const pending = this.outbox.splice(0, this.outbox.length);
    pending.forEach((item) => {
      if (now - item.ts > 12000) return;
      this.relays.forEach((r) => r.publish(item.jsonStr));
    });
  }

  createRoom(customCode = null) {
    const code = customCode ? this._normalizeCode(customCode) : String(Math.floor(1000 + Math.random() * 9000));
    this._startSession(0, code);
    return this.roomCode;
  }

  _normalizeCode(rawCode) {
    const raw = String(rawCode || "")
      .trim()
      .replace(/[\uFF10-\uFF19]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
    const digits = raw.match(/\d{4,6}/);
    return digits ? digits[0] : raw.replace(/\s+/g, "");
  }

  joinRoom(code) {
    const clean = this._normalizeCode(code);
    if (!clean) return false;
    this._startSession(1, clean);
    return true;
  }

  manualReconnect() {
    if (this.mode !== "online" || !this.roomCode) return;
    const role = this.role;
    const code = this.roomCode;
    this._startSession(role, code);
  }

  send(payload) {
    if (this.mode !== "online" || !this.roomCode) return;
    this._publishRaw(payload);
  }

  getInviteUrl(gameType = "monopoly") {
    try {
      const u = new URL(window.location.href);
      u.searchParams.set("room", this.roomCode);
      u.searchParams.set("game", gameType);
      return u.toString();
    } catch (e) {
      return "";
    }
  }

  getDiagnostics() {
    return {
      status: this.status,
      detail: this.statusDetail,
      peerConnected: this.peerConnected,
      rttMs: this.rttMs,
      activeRelay: this.activeRelayName,
      relays: this.relays.map((r) => ({
        id: r.spec.id,
        name: r.spec.name,
        state: r.state,
      })),
    };
  }

  isConnected() {
    return this.peerConnected;
  }
}

export const net = new NetworkManager();
