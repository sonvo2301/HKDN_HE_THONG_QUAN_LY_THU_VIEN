import { useEffect, useRef, useState } from 'react'
import socketClient from '../services/socketClient'
import scanApi from '../services/scanApi'
import {
  clearStoredScannerSession,
  getStoredScannerSession,
  isCompleteAutoDispatchQr,
  normalizeQrInput,
  parseAdminQrScan,
  saveStoredScannerSession,
} from '../utils/qrScanParser'

function isEditableElement(el) {
  if (!el) return false
  const tagName = (el.tagName || '').toUpperCase()
  return (
    tagName === 'INPUT' ||
    tagName === 'TEXTAREA' ||
    tagName === 'SELECT' ||
    Boolean(el.isContentEditable)
  )
}

/**
 * Hook lắng nghe sự kiện quét QR toàn cục trên toàn bộ Admin Portal:
 * 1. Bluetooth / USB HID keyboard-wedge scanner (kể cả khi ứng dụng quét trên điện thoại không gửi Enter).
 * 2. Tay quét điện thoại Wi-Fi (/scanner-remote) qua socketClient và đồng bộ session polling.
 */
export function useGlobalQrScanner({ onQrDetected }) {
  const [pairedDevice, setPairedDevice] = useState(() => getStoredScannerSession())

  const onQrDetectedRef = useRef(onQrDetected)
  onQrDetectedRef.current = onQrDetected

  const bufferRef = useRef('')
  const lastKeyTimeRef = useRef(0)
  const idleTimerRef = useRef(null)
  const lastDispatchedRef = useRef({ key: '', time: 0 })
  const lastSyncedScanCountRef = useRef(0)

  const dispatchScan = (parsed, source) => {
    if (!parsed) return
    const key = `${parsed.type}:${parsed.code || parsed.orderId || ''}`
    const now = Date.now()
    if (lastDispatchedRef.current.key === key && now - lastDispatchedRef.current.time < 1500) {
      return
    }
    lastDispatchedRef.current = { key, time: now }
    onQrDetectedRef.current?.(parsed, source)
  }

  /* 1. Bộ lắng nghe Bluetooth / USB HID Keyboard-Wedge toàn trang */
  useEffect(() => {
    if (typeof window === 'undefined') return undefined

    const clearIdleTimer = () => {
      if (idleTimerRef.current) {
        clearTimeout(idleTimerRef.current)
        idleTimerRef.current = null
      }
    }

    const handleKeyDown = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return

      const activeEl = typeof document !== 'undefined' ? document.activeElement : null
      const editable = isEditableElement(activeEl)

      if (editable) {
        if (e.key === 'Enter') {
          const val =
            typeof activeEl.value === 'string'
              ? activeEl.value
              : activeEl.textContent || ''
          const norm = normalizeQrInput(val).toUpperCase()
          if (
            norm.startsWith('BORROW|') ||
            norm.startsWith('RETURN|') ||
            norm.startsWith('RETURN_TICKET|')
          ) {
            const parsed = parseAdminQrScan(val)
            if (parsed) {
              e.preventDefault()
              dispatchScan(parsed, 'BLUETOOTH_HID')
            }
          }
        }
        return
      }

      if (e.key === 'Enter' || e.key === 'Tab') {
        clearIdleTimer()
        const raw = bufferRef.current
        bufferRef.current = ''
        if (!raw) return
        const parsed = parseAdminQrScan(raw)
        if (parsed) {
          e.preventDefault()
          dispatchScan(parsed, 'BLUETOOTH_HID')
        }
        return
      }

      if (e.key.length === 1) {
        const now = Date.now()
        if (now - lastKeyTimeRef.current > 450) {
          bufferRef.current = ''
        }
        bufferRef.current += e.key
        lastKeyTimeRef.current = now

        clearIdleTimer()
        idleTimerRef.current = setTimeout(() => {
          const pending = bufferRef.current
          if (pending && isCompleteAutoDispatchQr(pending)) {
            const parsed = parseAdminQrScan(pending)
            if (parsed) {
              bufferRef.current = ''
              dispatchScan(parsed, 'BLUETOOTH_HID')
              return
            }
          }
          bufferRef.current = ''
        }, 350)
      }
    }

    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      clearIdleTimer()
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [])

  /* 2. Kênh đồng bộ sự kiện từ /scanner-remote & ScanStationPage */
  useEffect(() => {
    const unsubStation = socketClient.subscribe('/topic/scan-station', (event) => {
      if (event?.event === 'DEVICE_PAIRED') {
        saveStoredScannerSession(event)
        setPairedDevice(event)
      } else if (event?.event === 'DEVICE_DISCONNECTED') {
        clearStoredScannerSession()
        setPairedDevice(null)
      } else if (event?.event === 'SCAN_DATA_RECEIVED' && event?.code) {
        const parsed = parseAdminQrScan(event.code)
        if (parsed) {
          dispatchScan(parsed, 'REMOTE_SCANNER')
        }
      }
    })

    const unsubNav = socketClient.subscribe('/topic/admin-qr-navigate', (event) => {
      if (event?.event === 'NAVIGATE_QR_SCAN' && event?.code) {
        const parsed = parseAdminQrScan(event.code)
        if (parsed) {
          dispatchScan(parsed, event.source || 'SCAN_STATION')
        }
      }
    })

    return () => {
      unsubStation?.()
      unsubNav?.()
    }
  }, [])

  /* 3. Polling phiên ghép đôi điện thoại qua Backend ngay cả khi chuyển sang trang khác ngoài /scan-station */
  useEffect(() => {
    const token = pairedDevice?.sessionToken
    if (!token) {
      lastSyncedScanCountRef.current = 0
      return undefined
    }

    const pollInterval = setInterval(async () => {
      try {
        const session = await scanApi.getSession(token)
        if (session?.status === 'DISCONNECTED' || session?.status === 'EXPIRED') {
          clearStoredScannerSession()
          setPairedDevice(null)
          return
        }
        const count = Number(session?.totalScannedCount || 0)
        if (count > lastSyncedScanCountRef.current && session?.lastScannedCode) {
          lastSyncedScanCountRef.current = count
          const parsed = parseAdminQrScan(session.lastScannedCode)
          if (parsed) {
            dispatchScan(parsed, 'REMOTE_SCANNER')
          }
        }
      } catch {
        /* Bỏ qua lỗi mạng tạm thời hoặc phiên đã hết hạn trên mock */
      }
    }, 1500)

    return () => clearInterval(pollInterval)
  }, [pairedDevice?.sessionToken])

  return { pairedDevice }
}
