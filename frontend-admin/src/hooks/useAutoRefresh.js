import { useEffect, useRef } from 'react'
import socketClient from '../services/socketClient'

const DEFAULT_TOPICS = ['/topic/orders']

/**
 * Hook tự động làm mới dữ liệu nền không gây nhấp nháy loading trên trang quản trị:
 * 1. Lắng nghe sự kiện WebSocket STOMP / BroadcastChannel (debounce 250ms).
 * 2. Tự làm mới khi tab trình duyệt active trở lại hoặc focus (throttle 2s).
 * 3. Polling dự phòng mỗi intervalMs khi tab đang hiển thị.
 */
export function useAutoRefresh(
  refreshFn,
  { topics = DEFAULT_TOPICS, intervalMs = 12000, enabled = true } = {}
) {
  const refreshRef = useRef(refreshFn)
  refreshRef.current = refreshFn

  const topicsKey = Array.isArray(topics) ? topics.join('|') : String(topics || '')

  useEffect(() => {
    if (!enabled || import.meta.env?.VITEST || typeof window === 'undefined') {
      return undefined
    }

    let debounceTimer = null
    let lastTriggerAt = 0

    const triggerRefresh = (force = false) => {
      const now = Date.now()
      if (!force && now - lastTriggerAt < 2000) return
      lastTriggerAt = now
      try {
        refreshRef.current?.()
      } catch {
        // Bỏ qua lỗi làm mới nền để không làm gián đoạn thao tác của thủ thư
      }
    }

    const scheduleDebounced = () => {
      if (debounceTimer) clearTimeout(debounceTimer)
      debounceTimer = setTimeout(() => {
        triggerRefresh(true)
      }, 250)
    }

    const topicList = topicsKey ? topicsKey.split('|').filter(Boolean) : DEFAULT_TOPICS
    const unsubs = topicList.map((topic) =>
      socketClient.subscribe(topic, () => {
        scheduleDebounced()
      })
    )

    const handleVisibilityOrFocus = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
      triggerRefresh(false)
    }

    window.addEventListener('focus', handleVisibilityOrFocus)
    document.addEventListener('visibilitychange', handleVisibilityOrFocus)

    const intervalId =
      intervalMs > 0
        ? setInterval(() => {
            if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
            triggerRefresh(true)
          }, intervalMs)
        : null

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer)
      if (intervalId) clearInterval(intervalId)
      unsubs.forEach((unsub) => {
        if (typeof unsub === 'function') unsub()
      })
      window.removeEventListener('focus', handleVisibilityOrFocus)
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus)
    }
  }, [topicsKey, intervalMs, enabled])
}

export default useAutoRefresh
