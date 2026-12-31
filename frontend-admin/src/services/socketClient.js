/*
  Quan ly ket noi va truyen tin thoi gian thuc danh cho tram quet.
  Ho tro BroadcastChannel va localStorage de dong bo da tab va da cua so tuc thi,
  dong thoi ho tro co che Event Hub du phong khi may chu backend offline.
*/

class SocketClient {
  constructor() {
    this.subscribers = new Map()
    this.connected = true
    this.client = null
    this.ws = null
    this.wsConnected = false
    this.wsConnecting = false
    this.wsReconnectTimer = null
    this.wsHeartbeatTimer = null
    this.wsRetryDelayMs = 2000
    this.wsRxBuffer = ''

    // Kenh truyen tin da tab trong trinh duyet
    this.channel = null
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        this.channel = new BroadcastChannel('uth_library_socket_channel')
        this.channel.onmessage = (event) => {
          if (event?.data?.topic && event?.data?.payload) {
            this.publishLocal(event.data.topic, event.data.payload)
          }
        }
      } catch (err) {
        console.warn('Khong the khoi tao BroadcastChannel:', err)
      }
    }

    // Co che dong bo du phong bang storage event tren localStorage
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (event) => {
        if (event.key === 'uth_socket_cross_tab' && event.newValue) {
          try {
            const parsed = JSON.parse(event.newValue)
            if (parsed?.topic && parsed?.payload) {
              this.publishLocal(parsed.topic, parsed.payload)
            }
          } catch {
            // Bo qua loi phan tich json
          }
        }
      })
    }

    this.connectBackendStomp()
  }

  resolveBackendWsUrl() {
    if (typeof window === 'undefined') return null
    const rawBase = String(
      import.meta.env?.VITE_API_URL ||
      import.meta.env?.VITE_API_BASE_URL ||
      '/api'
    ).trim()

    if (/^https?:\/\//i.test(rawBase)) {
      const wsBase = rawBase.replace(/^http/i, 'ws').replace(/\/api\/?$/i, '')
      return `${wsBase}/ws-raw`
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    return `${protocol}//${window.location.host}/ws-raw`
  }

  connectBackendStomp() {
    if (
      import.meta.env?.VITEST ||
      typeof window === 'undefined' ||
      typeof WebSocket === 'undefined'
    ) {
      return
    }
    if (this.wsConnected || this.wsConnecting) return

    const url = this.resolveBackendWsUrl()
    if (!url) return

    this.wsConnecting = true
    try {
      const ws = new WebSocket(url)
      this.ws = ws

      ws.onopen = () => {
        if (this.ws !== ws) return
        this.wsRxBuffer = ''
        ws.send('CONNECT\naccept-version:1.2,1.1,1.0\nheart-beat:15000,15000\n\n\0')
      }

      ws.onmessage = (event) => {
        if (typeof event?.data !== 'string') return
        this.handleStompChunk(event.data)
      }

      ws.onerror = () => {
        // Tu reconnect trong onclose
      }

      ws.onclose = () => {
        if (this.ws === ws) {
          this.ws = null
        }
        this.wsConnected = false
        this.wsConnecting = false
        this.clearWsHeartbeat()
        this.scheduleWsReconnect()
      }
    } catch {
      this.wsConnected = false
      this.wsConnecting = false
      this.scheduleWsReconnect()
    }
  }

  handleStompChunk(chunk) {
    if (chunk === '\n' || chunk === '\r\n') return
    this.wsRxBuffer += chunk

    let nullIdx = this.wsRxBuffer.indexOf('\0')
    while (nullIdx !== -1) {
      const rawFrame = this.wsRxBuffer.slice(0, nullIdx).replace(/^\r?\n+/, '')
      this.wsRxBuffer = this.wsRxBuffer.slice(nullIdx + 1)
      if (rawFrame) {
        this.processStompFrame(rawFrame)
      }
      nullIdx = this.wsRxBuffer.indexOf('\0')
    }
  }

  processStompFrame(frame) {
    const splitIdx = frame.indexOf('\n\n')
    const headerPart = splitIdx >= 0 ? frame.slice(0, splitIdx) : frame
    const bodyPart = splitIdx >= 0 ? frame.slice(splitIdx + 2) : ''
    const command = headerPart.split(/\r?\n/)[0]?.trim()

    if (command === 'CONNECTED') {
      this.wsConnected = true
      this.wsConnecting = false
      this.wsRetryDelayMs = 2000
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send('SUBSCRIBE\nid:admin-orders\ndestination:/topic/orders\n\n\0')
      }
      this.startWsHeartbeat()
      return
    }

    if (command === 'MESSAGE' && bodyPart) {
      let payload = null
      try {
        payload = JSON.parse(bodyPart)
      } catch {
        payload = { raw: bodyPart }
      }
      this.publishLocal('/topic/orders', payload)
    }
  }

  startWsHeartbeat() {
    this.clearWsHeartbeat()
    this.wsHeartbeatTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send('\n')
        } catch {
          // Bo qua loi ping
        }
      }
    }, 20000)
  }

  clearWsHeartbeat() {
    if (this.wsHeartbeatTimer) {
      clearInterval(this.wsHeartbeatTimer)
      this.wsHeartbeatTimer = null
    }
  }

  scheduleWsReconnect() {
    if (import.meta.env?.VITEST || this.wsReconnectTimer) return
    const delay = this.wsRetryDelayMs
    this.wsRetryDelayMs = Math.min(15000, Math.round(this.wsRetryDelayMs * 1.6))
    this.wsReconnectTimer = setTimeout(() => {
      this.wsReconnectTimer = null
      this.connectBackendStomp()
    }, delay)
  }

  /*
    Dang ky lang nghe su kien tren mot kenh (topic).
  */
  subscribe(topic, callback) {
    if (!import.meta.env?.VITEST && !this.wsConnected && !this.wsConnecting) {
      this.connectBackendStomp()
    }
    if (!this.subscribers.has(topic)) {
      this.subscribers.set(topic, new Set())
    }
    this.subscribers.get(topic).add(callback)

    return () => {
      const set = this.subscribers.get(topic)
      if (set) {
        set.delete(callback)
        if (set.size === 0) {
          this.subscribers.delete(topic)
        }
      }
    }
  }

  /*
    Phat su kien noi bo trong tab hien tai.
  */
  publishLocal(topic, data) {
    const listeners = this.subscribers.get(topic)
    if (listeners) {
      listeners.forEach((callback) => {
        try {
          callback(data)
        } catch (err) {
          console.error(`Lỗi thực thi listener trên kênh ${topic}:`, err)
        }
      })
    }
  }

  /*
    Phat su kien den tat ca cac ham lang nghe da dang ky tren kenh
    va dong bo ngay sang cac tab khac tren trinh duyet.
  */
  publish(topic, data) {
    // 1. Phat tai tab hien tai
    this.publishLocal(topic, data)

    // 2. Truyen qua BroadcastChannel sang cac tab khac
    if (this.channel) {
      try {
        this.channel.postMessage({ topic, payload: data })
      } catch (err) {
        console.warn('Loi postMessage BroadcastChannel:', err)
      }
    }

    // 3. Fallback dong bo qua localStorage
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        localStorage.setItem(
          'uth_socket_cross_tab',
          JSON.stringify({
            topic,
            payload: data,
            _timestamp: Date.now() + Math.random()
          })
        )
      } catch {
        // Bo qua neu localStorage bi gioi han
      }
    }
  }

  /*
    Kiem tra trang thai ket noi mang thoi gian thuc.
  */
  isConnected() {
    return this.connected
  }
}

const socketClient = new SocketClient()
export default socketClient
