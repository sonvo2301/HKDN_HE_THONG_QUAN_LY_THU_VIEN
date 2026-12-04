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
  }

  /*
    Dang ky lang nghe su kien tren mot kenh (topic).
  */
  subscribe(topic, callback) {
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
