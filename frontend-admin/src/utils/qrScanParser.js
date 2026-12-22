export const ACTIVE_SCANNER_SESSION_KEY = 'uth_active_scanner_session'
export const ACTIVE_SCANNER_SEQ_PREFIX = 'uth_scanner_last_seq_'
export const STATION_CAMPUS_STORAGE_KEY = 'uth_admin_station_campus'
export const SCAN_HISTORY_STORAGE_KEY = 'uth_admin_scan_station_history'
export const SCAN_HISTORY_UPDATED_EVENT = 'uth:scan-history-updated'

const VALID_CAMPUSES = ['CS1', 'CS2', 'CS3']
const CAMPUS_DISPLAY_NAMES = {
  CS1: 'Cơ sở 1 (Bình Thạnh)',
  CS2: 'Cơ sở 2 (Thủ Đức)',
  CS3: 'Cơ sở 3 (Quận 12)',
}
const MAX_SCAN_HISTORY_ITEMS = 25

export function getCurrentStaffUser() {
  if (typeof window === 'undefined' || !window.localStorage) return null
  try {
    const raw = window.localStorage.getItem('user')
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function isAdminUser() {
  return getCurrentStaffUser()?.role === 'ADMIN'
}

export function getLockedLibrarianCampus() {
  const user = getCurrentStaffUser()
  if (!user || user.role !== 'LIBRARIAN') return null
  const raw = String(user.campus || '').trim().toUpperCase()
  return VALID_CAMPUSES.includes(raw) ? raw : 'CS1'
}

export function getStoredStationCampus() {
  const locked = getLockedLibrarianCampus()
  if (locked) return locked
  if (typeof window === 'undefined' || !window.localStorage) return 'CS1'
  try {
    const saved = window.localStorage.getItem(STATION_CAMPUS_STORAGE_KEY)
    return VALID_CAMPUSES.includes(saved) ? saved : 'CS1'
  } catch {
    return 'CS1'
  }
}

export function getCampusDisplayName(code) {
  const normalized = String(code || '').trim().toUpperCase()
  return CAMPUS_DISPLAY_NAMES[normalized] || normalized || 'Chưa rõ'
}

export function getScanStationHistory() {
  if (typeof window === 'undefined' || !window.localStorage) return []
  try {
    const raw = window.localStorage.getItem(SCAN_HISTORY_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function saveScanStationHistory(list) {
  if (typeof window === 'undefined' || !window.localStorage) return
  try {
    window.localStorage.setItem(
      SCAN_HISTORY_STORAGE_KEY,
      JSON.stringify(list.slice(0, MAX_SCAN_HISTORY_ITEMS))
    )
    window.dispatchEvent(new CustomEvent(SCAN_HISTORY_UPDATED_EVENT))
  } catch {
    /* Bỏ qua nếu localStorage bị hạn chế */
  }
}

export function appendScanStationHistory(entry) {
  if (!entry || !entry.code) return getScanStationHistory()
  const now = Date.now()
  const existing = getScanStationHistory()
  const codeUpper = String(entry.code).trim().toUpperCase()

  /* Tránh ghi trùng 2 bản ghi giống hệt nhau trong vòng 2 giây */
  const latest = existing[0]
  if (
    latest &&
    String(latest.code || '').trim().toUpperCase() === codeUpper &&
    now - Number(latest.timestamp || 0) < 2000
  ) {
    const mergedLatest = {
      ...latest,
      ...entry,
      code: entry.code,
      id: latest.id,
      timestamp: latest.timestamp,
      time: latest.time,
    }
    const next = [mergedLatest, ...existing.slice(1)]
    saveScanStationHistory(next)
    return next
  }

  const record = {
    id: `${now}-${Math.random().toString(36).slice(2, 6)}`,
    code: entry.code,
    type: entry.type || 'UNKNOWN',
    label: entry.label || 'Quét mã tại quầy',
    student: entry.student || 'Đang đối soát thông tin...',
    source: entry.source || '',
    campus: entry.campus || getStoredStationCampus(),
    warning: entry.warning || null,
    status: entry.status || 'SUCCESS',
    timestamp: now,
    time: new Date(now).toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
  }

  const next = [record, ...existing].slice(0, MAX_SCAN_HISTORY_ITEMS)
  saveScanStationHistory(next)
  return next
}

export function updateScanStationHistory(code, patch = {}) {
  if (!code) return getScanStationHistory()
  const codeUpper = String(code).trim().toUpperCase()
  const existing = getScanStationHistory()
  const idx = existing.findIndex(
    (item) => String(item.code || '').trim().toUpperCase() === codeUpper
  )
  if (idx === -1) return existing
  const updated = existing.map((item, i) => (i === idx ? { ...item, ...patch } : item))
  saveScanStationHistory(updated)
  return updated
}

export function clearScanStationHistory() {
  saveScanStationHistory([])
  return []
}

/**
 * Chuẩn hóa chuỗi đầu vào để giảm lỗi khi Unikey/bộ gõ tiếng Việt đang bật
 * trong lúc tay quét Bluetooth/HID giả lập gõ phím nhanh.
 */
export function normalizeQrInput(rawInput) {
  if (!rawInput) return ''
  return String(rawInput)
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
}

/**
 * Phân tích chuỗi QR từ camera, tay quét Bluetooth HID hoặc ô nhập thủ công.
 * Trả về `{ type: 'RETURN_TICKET' | 'BORROW_ORDER', code, orderId, raw }` hoặc `null`.
 */
export function parseAdminQrScan(rawInput) {
  if (!rawInput || typeof rawInput !== 'string') return null
  const raw = rawInput.trim()
  if (!raw) return null

  const normalized = normalizeQrInput(raw)

  if (normalized.startsWith('{') && normalized.endsWith('}')) {
    try {
      const json = JSON.parse(normalized)
      if (json.ticketCode) {
        return {
          type: 'RETURN_TICKET',
          code: String(json.ticketCode).trim().toUpperCase(),
          orderId: null,
          raw,
        }
      }
      if (json.orderCode) {
        return {
          type: 'BORROW_ORDER',
          code: String(json.orderCode).trim().toUpperCase(),
          orderId: json.orderId ? String(json.orderId) : null,
          raw,
        }
      }
      if (json.orderId) {
        return {
          type: 'BORROW_ORDER',
          code: null,
          orderId: String(json.orderId),
          raw,
        }
      }
    } catch {
      /* Tiếp tục xử lý như chuỗi văn bản thường */
    }
  }

  const bookCopyNewMatch = normalized.match(/[A-Z0-9]+(?:-[A-Z0-9]+)*-BC\d{3,}/i)
  if (bookCopyNewMatch) {
    return {
      type: 'BOOK_COPY',
      code: bookCopyNewMatch[0].toUpperCase(),
      orderId: null,
      raw,
    }
  }

  const bookCopyLegacyMatch = normalized.match(/BC-\d+-CS[123]-\d+/i)
  if (bookCopyLegacyMatch) {
    return {
      type: 'BOOK_COPY',
      code: bookCopyLegacyMatch[0].toUpperCase(),
      orderId: null,
      raw,
    }
  }

  const studentCardMatch = normalized.match(/^(?:STU|STUDENT)\|([A-Z0-9._-]+)$/i)
  if (studentCardMatch) {
    return {
      type: 'STUDENT_CARD',
      code: studentCardMatch[1].trim(),
      orderId: null,
      raw,
    }
  }

  const returnMatch = normalized.match(/(?:RT|RET|TK)-[A-Z0-9-]+/i)
  if (returnMatch) {
    return {
      type: 'RETURN_TICKET',
      code: returnMatch[0].toUpperCase(),
      orderId: null,
      raw,
    }
  }

  const borrowMatch = normalized.match(/(?:OD|ORD)-[A-Z0-9-]+/i)
  if (borrowMatch) {
    return {
      type: 'BORROW_ORDER',
      code: borrowMatch[0].toUpperCase(),
      orderId: null,
      raw,
    }
  }

  const legacyBorrowKeyVal = normalized.match(/BORROW\|orderId:(\d+)/i)
  if (legacyBorrowKeyVal) {
    return {
      type: 'BORROW_ORDER',
      code: null,
      orderId: legacyBorrowKeyVal[1],
      raw,
    }
  }

  const legacyBorrowCompact = normalized.match(/BORROW\|(\d+)\|/i)
  if (legacyBorrowCompact) {
    return {
      type: 'BORROW_ORDER',
      code: null,
      orderId: legacyBorrowCompact[1],
      raw,
    }
  }

  return null
}

/**
 * Kiểm tra chuỗi đệm từ máy quét Bluetooth HID đã kết thúc hoàn chỉnh hay chưa
 * (phục vụ tự động nhận diện khi app quét trên điện thoại không gửi ký tự Enter).
 */
export function isCompleteAutoDispatchQr(rawInput) {
  const normalized = normalizeQrInput(rawInput)
  if (!normalized) return false
  if (/BORROW\|.*time:\d{10,}$/i.test(normalized)) return true
  if (/RETURN(?:_TICKET)?\|.*time:\d{10,}$/i.test(normalized)) return true
  if (normalized.startsWith('{') && normalized.endsWith('}')) return true
  if (/^(?:OD|ORD|RT|RET|TK)-\d{4,8}-[A-Z0-9]{3,}$/i.test(normalized)) return true
  if (/^[A-Z0-9]+(?:-[A-Z0-9]+)*-BC\d{3,}$/i.test(normalized)) return true
  if (/^BC-\d+-CS[123]-\d{3,}$/i.test(normalized)) return true
  if (/^(?:STU|STUDENT)\|[A-Z0-9._-]{3,}$/i.test(normalized)) return true
  return false
}

export function getStoredScannerSession() {
  if (typeof window === 'undefined' || !window.sessionStorage) return null
  try {
    const raw = window.sessionStorage.getItem(ACTIVE_SCANNER_SESSION_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function saveStoredScannerSession(session) {
  if (typeof window === 'undefined' || !window.sessionStorage || !session) return
  try {
    window.sessionStorage.setItem(ACTIVE_SCANNER_SESSION_KEY, JSON.stringify(session))
  } catch {
    /* Bỏ qua nếu sessionStorage bị hạn chế */
  }
}

export function getStoredScanSequence(sessionToken) {
  if (!sessionToken || typeof window === 'undefined' || !window.sessionStorage) return null
  try {
    const raw = window.sessionStorage.getItem(`${ACTIVE_SCANNER_SEQ_PREFIX}${sessionToken}`)
    if (raw === null || raw === '') return null
    const parsed = Number(raw)
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null
  } catch {
    return null
  }
}

export function saveStoredScanSequence(sessionToken, sequence) {
  if (!sessionToken || typeof window === 'undefined' || !window.sessionStorage) return
  const nextSeq = Number(sequence)
  if (!Number.isFinite(nextSeq) || nextSeq < 0) return
  try {
    const current = getStoredScanSequence(sessionToken)
    const merged = current !== null ? Math.max(current, nextSeq) : nextSeq
    window.sessionStorage.setItem(`${ACTIVE_SCANNER_SEQ_PREFIX}${sessionToken}`, String(merged))

    const rawSession = window.sessionStorage.getItem(ACTIVE_SCANNER_SESSION_KEY)
    if (rawSession) {
      const parsedSession = JSON.parse(rawSession)
      if (parsedSession?.sessionToken === sessionToken) {
        parsedSession.totalScannedCount = Math.max(
          Number(parsedSession.totalScannedCount || 0),
          merged
        )
        window.sessionStorage.setItem(ACTIVE_SCANNER_SESSION_KEY, JSON.stringify(parsedSession))
      }
    }
  } catch {
    /* Bỏ qua nếu sessionStorage bị hạn chế */
  }
}

export function clearStoredScannerSession() {
  if (typeof window === 'undefined' || !window.sessionStorage) return
  try {
    const current = getStoredScannerSession()
    if (current?.sessionToken) {
      window.sessionStorage.removeItem(`${ACTIVE_SCANNER_SEQ_PREFIX}${current.sessionToken}`)
    }
    window.sessionStorage.removeItem(ACTIVE_SCANNER_SESSION_KEY)
  } catch {
    /* Bỏ qua nếu sessionStorage bị hạn chế */
  }
}
