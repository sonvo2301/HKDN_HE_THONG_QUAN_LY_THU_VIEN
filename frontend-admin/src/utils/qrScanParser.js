export const ACTIVE_SCANNER_SESSION_KEY = 'uth_active_scanner_session'
export const ACTIVE_SCANNER_SEQ_PREFIX = 'uth_scanner_last_seq_'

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
