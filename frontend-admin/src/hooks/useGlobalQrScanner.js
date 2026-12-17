import { useEffect, useRef, useState } from 'react'
import socketClient from '../services/socketClient'
import scanApi from '../services/scanApi'
import {
  clearStoredScannerSession,
  getStoredScanSequence,
  getStoredScannerSession,
  isCompleteAutoDispatchQr,
  normalizeQrInput,
  parseAdminQrScan,
  saveStoredScanSequence,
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
    if (lastDispatchedRef.current.key === key && now - lastDispatchedRef.current.time < 800) {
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
        saveStoredScanSequence(event.sessionToken, Number(event.totalScannedCount || 0))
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

  /* 3. Long-Polling phien ghep doi dien thoai qua Backend ngay ca khi chuyen sang trang khac ngoai /scan-station */
  useEffect(() => {
    const token = pairedDevice?.sessionToken
    if (!token) {
      lastSyncedScanCountRef.current = 0
      return undefined
    }

    const storedSeq = getStoredScanSequence(token)
    const fallbackSeq =
      pairedDevice?.totalScannedCount !== undefined && pairedDevice?.totalScannedCount !== null
        ? Number(pairedDevice.totalScannedCount)
        : null
    const initialKnownSeq =
      storedSeq !== null
        ? storedSeq
        : fallbackSeq !== null && Number.isFinite(fallbackSeq) && fallbackSeq >= 0
          ? fallbackSeq
          : null
    lastSyncedScanCountRef.current = initialKnownSeq !== null ? initialKnownSeq : 0
    let cancelled = false
    const controller = new AbortController()

    const processSessionPayload = (session) => {
      if (!session) return false
      if (session.status === 'DISCONNECTED' || session.status === 'EXPIRED') {
        clearStoredScannerSession()
        setPairedDevice(null)
        return false
      }
      const recent = Array.isArray(session.recentScans) ? session.recentScans : []
      const pendingEvents = recent
        .filter((ev) => Number(ev?.sequence || 0) > lastSyncedScanCountRef.current && ev?.code)
        .sort((a, b) => Number(a.sequence) - Number(b.sequence))

      if (pendingEvents.length > 0) {
        for (const ev of pendingEvents) {
          lastSyncedScanCountRef.current = Math.max(
            lastSyncedScanCountRef.current,
            Number(ev.sequence || 0)
          )
          saveStoredScanSequence(token, lastSyncedScanCountRef.current)
          const parsed = parseAdminQrScan(ev.code)
          if (parsed) {
            dispatchScan(parsed, 'REMOTE_SCANNER')
          } else {
            socketClient.publishLocal('/topic/scan-station', {
              event: 'SCAN_DATA_RECEIVED',
              sessionToken: token,
              code: ev.code,
              scanType: ev.scanType || 'UNKNOWN',
            })
          }
        }
        return true
      }

      const count = Number(session.totalScannedCount || 0)
      if (count > lastSyncedScanCountRef.current && session.lastScannedCode) {
        lastSyncedScanCountRef.current = count
        saveStoredScanSequence(token, count)
        const parsed = parseAdminQrScan(session.lastScannedCode)
        if (parsed) {
          dispatchScan(parsed, 'REMOTE_SCANNER')
        } else {
          socketClient.publishLocal('/topic/scan-station', {
            event: 'SCAN_DATA_RECEIVED',
            sessionToken: token,
            code: session.lastScannedCode,
            scanType: session.lastScanType || 'UNKNOWN',
          })
        }
      }
      return true
    }

    async function listenLoop() {
      if (initialKnownSeq === null) {
        try {
          const initSession = await scanApi.getSession(token)
          if (cancelled) return
          if (!initSession || initSession.status === 'DISCONNECTED' || initSession.status === 'EXPIRED') {
            clearStoredScannerSession()
            setPairedDevice(null)
            return
          }
          const syncedCount = Number(initSession.totalScannedCount || 0)
          lastSyncedScanCountRef.current = syncedCount
          saveStoredScanSequence(token, syncedCount)
        } catch (initErr) {
          const initStatus = initErr?.status || initErr?.response?.status
          if (initStatus === 400 || initStatus === 404) {
            clearStoredScannerSession()
            setPairedDevice(null)
            return
          }
        }
      }

      let useFallbackPoll = false
      while (!cancelled) {
        try {
          const session = useFallbackPoll
            ? await scanApi.getSession(token)
            : await scanApi.waitSessionUpdate(token, {
                afterCount: lastSyncedScanCountRef.current,
                lastStatus: 'CONNECTED',
                timeoutMs: 25000,
                signal: controller.signal,
              })
          if (cancelled) break
          const keepGoing = processSessionPayload(session)
          if (!keepGoing) break
          if (useFallbackPoll) {
            await new Promise((r) => setTimeout(r, 1200))
          }
        } catch (err) {
          if (cancelled || err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') {
            break
          }
          const status = err?.status || err?.response?.status
          if (status === 404 && !useFallbackPoll) {
            try {
              const fallbackSession = await scanApi.getSession(token)
              if (cancelled) break
              useFallbackPoll = true
              const keepGoing = processSessionPayload(fallbackSession)
              if (!keepGoing) break
              await new Promise((r) => setTimeout(r, 1200))
              continue
            } catch (fallbackErr) {
              const fbStatus = fallbackErr?.status || fallbackErr?.response?.status
              if (fbStatus === 400 || fbStatus === 404) {
                clearStoredScannerSession()
                setPairedDevice(null)
                break
              }
            }
          }
          if (status === 400 || status === 404) {
            clearStoredScannerSession()
            setPairedDevice(null)
            break
          }
          await new Promise((r) => setTimeout(r, 1500))
        }
      }
    }

    listenLoop()
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [pairedDevice?.sessionToken])

  return { pairedDevice }
}
