import { useEffect, useRef } from 'react';
import axiosClient from './axiosClient';

const REALTIME_EVENT_NAME = 'uth-realtime-sync';

class StudentRealtimeClient {
  constructor() {
    this.ws = null;
    this.connected = false;
    this.connecting = false;
    this.reconnectTimer = null;
    this.heartbeatTimer = null;
    this.debounceTimer = null;
    this.retryDelayMs = 2000;
    this.rxBuffer = '';
  }

  resolveWsUrl() {
    if (typeof window === 'undefined') return null;
    const rawBase = String(
      axiosClient?.defaults?.baseURL ||
        import.meta.env?.VITE_API_BASE_URL ||
        import.meta.env?.VITE_API_URL ||
        '/api'
    ).trim();

    if (/^https?:\/\//i.test(rawBase)) {
      const wsBase = rawBase.replace(/^http/i, 'ws').replace(/\/api\/?$/i, '');
      return `${wsBase}/ws-raw`;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/ws-raw`;
  }

  ensureConnected() {
    if (
      import.meta.env?.VITEST ||
      typeof window === 'undefined' ||
      typeof WebSocket === 'undefined'
    ) {
      return;
    }
    if (this.connected || this.connecting) return;

    const url = this.resolveWsUrl();
    if (!url) return;

    this.connecting = true;
    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        if (this.ws !== ws) return;
        this.rxBuffer = '';
        ws.send('CONNECT\naccept-version:1.2,1.1,1.0\nheart-beat:15000,15000\n\n\0');
      };

      ws.onmessage = (event) => {
        if (typeof event?.data !== 'string') return;
        this.handleRawChunk(event.data);
      };

      ws.onerror = () => {
        // Sẽ tự reconnect trong onclose
      };

      ws.onclose = () => {
        if (this.ws === ws) {
          this.ws = null;
        }
        this.connected = false;
        this.connecting = false;
        this.clearHeartbeat();
        this.scheduleReconnect();
      };
    } catch {
      this.connected = false;
      this.connecting = false;
      this.scheduleReconnect();
    }
  }

  handleRawChunk(chunk) {
    if (chunk === '\n' || chunk === '\r\n') return;
    this.rxBuffer += chunk;

    let nullIdx = this.rxBuffer.indexOf('\0');
    while (nullIdx !== -1) {
      const rawFrame = this.rxBuffer.slice(0, nullIdx).replace(/^\r?\n+/, '');
      this.rxBuffer = this.rxBuffer.slice(nullIdx + 1);
      if (rawFrame) {
        this.processFrame(rawFrame);
      }
      nullIdx = this.rxBuffer.indexOf('\0');
    }
  }

  processFrame(frame) {
    const splitIdx = frame.indexOf('\n\n');
    const headerPart = splitIdx >= 0 ? frame.slice(0, splitIdx) : frame;
    const bodyPart = splitIdx >= 0 ? frame.slice(splitIdx + 2) : '';
    const command = headerPart.split(/\r?\n/)[0]?.trim();

    if (command === 'CONNECTED') {
      this.connected = true;
      this.connecting = false;
      this.retryDelayMs = 2000;
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send('SUBSCRIBE\nid:student-orders\ndestination:/topic/orders\n\n\0');
      }
      this.startHeartbeat();
      return;
    }

    if (command === 'MESSAGE' && bodyPart) {
      let payload = null;
      try {
        payload = JSON.parse(bodyPart);
      } catch {
        payload = { raw: bodyPart };
      }
      this.dispatchRealtimeEvent(payload);
    }
  }

  dispatchRealtimeEvent(payload) {
    if (typeof window === 'undefined') return;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      window.dispatchEvent(new CustomEvent(REALTIME_EVENT_NAME, { detail: payload }));
    }, 250);
  }

  startHeartbeat() {
    this.clearHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send('\n');
        } catch {
          // Bỏ qua lỗi ping
        }
      }
    }, 20000);
  }

  clearHeartbeat() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  scheduleReconnect() {
    if (import.meta.env?.VITEST || this.reconnectTimer) return;
    const delay = this.retryDelayMs;
    this.retryDelayMs = Math.min(15000, Math.round(this.retryDelayMs * 1.6));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.ensureConnected();
    }, delay);
  }
}

const studentRealtimeClient = new StudentRealtimeClient();

export function ensureRealtimeConnected() {
  studentRealtimeClient.ensureConnected();
}

/**
 * Hook tự động cập nhật dữ liệu nền (không gây nhấp nháy loading) cho Cổng Sinh viên:
 * 1. Nhận sự kiện STOMP thời gian thực qua /ws-raw (kênh /topic/orders).
 * 2. Làm mới khi tab trở lại hiển thị hoặc focus (throttle 2s).
 * 3. Polling dự phòng mỗi intervalMs khi tab đang visible.
 */
export function useRealtimeSync(
  onSync,
  { intervalMs = 12000, enabled = true, listenOrdersChanged = false } = {}
) {
  const callbackRef = useRef(onSync);
  callbackRef.current = onSync;

  useEffect(() => {
    if (!enabled || import.meta.env?.VITEST || typeof window === 'undefined') {
      return undefined;
    }

    ensureRealtimeConnected();

    let lastTriggerAt = 0;
    let debounceTimer = null;

    const runSync = (detail = null, force = false) => {
      const now = Date.now();
      if (!force && now - lastTriggerAt < 2000) return;
      lastTriggerAt = now;
      try {
        callbackRef.current?.(detail);
      } catch {
        // Bỏ qua lỗi làm mới nền để giữ UX mượt mà
      }
    };

    const handleRealtime = (event) => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        runSync(event?.detail || null, true);
      }, 250);
    };

    const handleOrdersChanged = () => {
      runSync({ event: 'LOCAL_ORDERS_CHANGED' }, true);
    };

    const handleVisibilityOrFocus = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      runSync(null, false);
    };

    window.addEventListener(REALTIME_EVENT_NAME, handleRealtime);
    if (listenOrdersChanged) {
      window.addEventListener('uth-orders-changed', handleOrdersChanged);
    }
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    const intervalId =
      intervalMs > 0
        ? setInterval(() => {
            if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
            runSync(null, true);
          }, intervalMs)
        : null;

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      if (intervalId) clearInterval(intervalId);
      window.removeEventListener(REALTIME_EVENT_NAME, handleRealtime);
      if (listenOrdersChanged) {
        window.removeEventListener('uth-orders-changed', handleOrdersChanged);
      }
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [intervalMs, enabled, listenOrdersChanged]);
}

export default studentRealtimeClient;
