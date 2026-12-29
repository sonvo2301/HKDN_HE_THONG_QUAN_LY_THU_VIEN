import { useEffect, useState } from 'react'
import {
  Check,
  CheckCircle2,
  MapPin,
  Printer,
  QrCode,
  RefreshCw,
  Save,
  X,
} from 'lucide-react'
import bookCopyApi from '../services/bookCopyApi'
import ReturnConditionMultiSelect from './ReturnConditionMultiSelect'
import {
  getBookConditionMeta,
  getHighestSeverityCondition,
  normalizeBorrowConditions,
} from '../utils/bookCondition'
import {
  getLockedLibrarianCampus,
  isAdminUser,
} from '../utils/qrScanParser'

const STATUS_BADGES = {
  AVAILABLE: { label: 'Sẵn sàng', bg: '#f0fdf4', color: '#15803d', border: '#bbf7d0' },
  RESERVED: { label: 'Đang giữ chỗ', bg: '#fffbeb', color: '#b45309', border: '#fde68a' },
  BORROWED: { label: 'Đang mượn', bg: '#eff6ff', color: '#1d4ed8', border: '#bfdbfe' },
  UNAVAILABLE: { label: 'Không khả dụng', bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' },
  LOST: { label: 'Báo mất', bg: '#fef2f2', color: '#b91c1c', border: '#fecaca' },
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Mở cửa sổ in tem QR chuẩn khổ giấy A4 nhiều cột để dán lên sách vật lý test quét trực tiếp.
 */
function openQrPrintWindow(labels = []) {
  if (!Array.isArray(labels) || labels.length === 0) return
  const printWin = window.open('', '_blank', 'width=980,height=720')
  if (!printWin) {
    alert('Trình duyệt đang chặn cửa sổ bật lên (popup). Vui lòng cho phép popup để in tem QR.')
    return
  }

  const cardsHtml = labels
    .map((lb) => {
      const conds = Array.isArray(lb.currentConditions) && lb.currentConditions.length > 0
        ? lb.currentConditions
        : [lb.currentCondition || 'NORMAL']
      const condLabels = conds.map((c) => getBookConditionMeta(c).label).join(', ')
      return `
        <div class="qr-sticker">
          <div class="qr-sticker__top">
            <img src="${lb.qrDataUri}" alt="${escapeHtml(lb.copyCode)}" class="qr-sticker__img" />
            <div class="qr-sticker__meta">
              <div class="qr-sticker__brand">UTH LIBRARY · ${escapeHtml(lb.campus)}</div>
              <div class="qr-sticker__code">${escapeHtml(lb.copyCode)}</div>
              <div class="qr-sticker__copy">Bản #${escapeHtml(lb.copyNumber)} · Kệ ${escapeHtml(lb.shelfLocation || 'A1')}</div>
              <div class="qr-sticker__cond">TT: ${escapeHtml(condLabels)}</div>
            </div>
          </div>
          <div class="qr-sticker__title">${escapeHtml(lb.bookTitle || '')}</div>
        </div>
      `
    })
    .join('')

  printWin.document.open()
  printWin.document.write(`<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>In tem QR Bản sao Sách (${labels.length} tem) - UTH Library</title>
  <style>
    * { box-sizing: border-box; }
    body {
      font-family: 'Segoe UI', Arial, sans-serif;
      margin: 0;
      padding: 16px;
      background: #f8fafc;
      color: #0f172a;
    }
    .toolbar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 12px 16px;
      margin-bottom: 16px;
    }
    .toolbar h2 { margin: 0; font-size: 16px; }
    .toolbar p { margin: 2px 0 0; font-size: 12px; color: #64748b; }
    .btn-print {
      background: #2563eb;
      color: #ffffff;
      border: none;
      border-radius: 8px;
      padding: 9px 18px;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px;
    }
    .qr-sticker {
      background: #ffffff;
      border: 1.5px dashed #94a3b8;
      border-radius: 8px;
      padding: 10px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .qr-sticker__top {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .qr-sticker__img {
      width: 104px;
      height: 104px;
      border: 1px solid #e2e8f0;
      border-radius: 4px;
      flex-shrink: 0;
    }
    .qr-sticker__meta { min-width: 0; flex: 1; }
    .qr-sticker__brand {
      font-size: 10px;
      font-weight: 700;
      color: #0369a1;
      letter-spacing: 0.4px;
    }
    .qr-sticker__code {
      font-family: Consolas, monospace;
      font-size: 14px;
      font-weight: 800;
      color: #0f172a;
      margin: 3px 0;
      word-break: break-all;
    }
    .qr-sticker__copy {
      font-size: 11px;
      font-weight: 600;
      color: #334155;
    }
    .qr-sticker__cond {
      font-size: 10.5px;
      color: #475569;
      margin-top: 3px;
    }
    .qr-sticker__title {
      margin-top: 6px;
      padding-top: 5px;
      border-top: 1px solid #f1f5f9;
      font-size: 11px;
      font-weight: 600;
      color: #1e293b;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    @media print {
      body { background: #ffffff; padding: 6mm; }
      .toolbar { display: none !important; }
      .grid { gap: 8px; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <div>
      <h2>Tem QR Bản sao Sách (${labels.length} tem)</h2>
      <p>Cắt theo viền nét đứt để dán trực tiếp lên bìa/gáy từng cuốn sách và test quét QR.</p>
    </div>
    <button class="btn-print" onclick="window.print()">In tem QR ngay</button>
  </div>
  <div class="grid">${cardsHtml}</div>
</body>
</html>`)
  printWin.document.close()
}

export default function BookCopiesModal({ book, onClose, onShowToast }) {
  const isAdmin = isAdminUser()
  const lockedCampus = getLockedLibrarianCampus()
  const [copies, setCopies] = useState([])
  const [loading, setLoading] = useState(true)
  const [campusFilter, setCampusFilter] = useState(() => lockedCampus || 'ALL')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [selectedIds, setSelectedIds] = useState([])
  const [drafts, setDrafts] = useState({})
  const [savingAll, setSavingAll] = useState(false)
  const [printing, setPrinting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  async function fetchCopies() {
    if (!book?.id) return
    setLoading(true)
    setErrorMsg('')
    try {
      const list = await bookCopyApi.getByBook(book.id, {
        campus: campusFilter,
        status: statusFilter,
      })
      setCopies(list)
      const nextDrafts = {}
      list.forEach((c) => {
        const conds = normalizeBorrowConditions(
          Array.isArray(c.currentConditions) && c.currentConditions.length > 0
            ? c.currentConditions
            : [c.currentCondition || 'NORMAL']
        )
        nextDrafts[c.id] = {
          currentConditions: conds,
          conditionNote: c.conditionNote || '',
          dirty: false,
        }
      })
      setDrafts(nextDrafts)
      setSelectedIds((prev) => prev.filter((id) => list.some((c) => c.id === id)))
    } catch (err) {
      setErrorMsg(err.message || 'Không thể tải danh sách bản sao')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchCopies()
  }, [book?.id, campusFilter, statusFilter])

  if (!book) return null

  const allSelected = copies.length > 0 && copies.every((c) => selectedIds.includes(c.id))

  function toggleSelectAll() {
    if (allSelected) {
      setSelectedIds([])
    } else {
      setSelectedIds(copies.map((c) => c.id))
    }
  }

  function toggleSelectOne(id) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  function updateDraft(copyId, field, value) {
    setDrafts((prev) => ({
      ...prev,
      [copyId]: {
        ...(prev[copyId] || { currentConditions: ['NORMAL'], conditionNote: '' }),
        [field]: field === 'currentConditions' ? normalizeBorrowConditions(value) : value,
        dirty: true,
      },
    }))
  }

  const dirtyCopies = copies.filter((c) => {
    const canEditCopy = isAdmin || !lockedCampus || lockedCampus === c.campus
    return canEditCopy && Boolean(drafts[c.id]?.dirty)
  })

  async function handleSaveAllConditions() {
    if (dirtyCopies.length === 0) return
    setSavingAll(true)
    setErrorMsg('')
    let savedCount = 0
    const failedCodes = []
    try {
      for (const copy of dirtyCopies) {
        const draft = drafts[copy.id]
        if (!draft) continue
        try {
          const normalized = normalizeBorrowConditions(draft.currentConditions)
          const updated = await bookCopyApi.updateCondition(copy.id, {
            currentCondition: getHighestSeverityCondition(normalized),
            currentConditions: normalized,
            conditionNote: draft.conditionNote,
          })
          setCopies((prev) => prev.map((c) => (c.id === copy.id ? { ...c, ...updated } : c)))
          setDrafts((prev) => ({
            ...prev,
            [copy.id]: {
              currentConditions: normalized,
              conditionNote: updated.conditionNote || '',
              dirty: false,
            },
          }))
          savedCount += 1
        } catch (err) {
          failedCodes.push(`${copy.copyCode} (${err.message || 'lỗi lưu'})`)
        }
      }
      if (savedCount > 0) {
        onShowToast?.(
          savedCount === 1
            ? 'Đã lưu tình trạng cho 1 bản sao'
            : `Đã lưu tình trạng cho ${savedCount} bản sao`
        )
      }
      if (failedCodes.length > 0) {
        setErrorMsg(`Không thể lưu các bản sao: ${failedCodes.join(', ')}`)
      }
    } finally {
      setSavingAll(false)
    }
  }

  async function handlePrintSelected(idsToPrint) {
    const targetIds = Array.isArray(idsToPrint) ? idsToPrint : selectedIds
    if (!targetIds.length) {
      setErrorMsg('Vui lòng tích chọn ít nhất 1 bản sao để in tem QR.')
      return
    }
    setPrinting(true)
    setErrorMsg('')
    try {
      const labels = await bookCopyApi.getQrLabels(targetIds.slice(0, 100))
      openQrPrintWindow(labels)
    } catch (err) {
      setErrorMsg(err.message || 'Không thể tạo tem QR')
    } finally {
      setPrinting(false)
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.58)',
        display: 'grid',
        placeItems: 'center',
        zIndex: 70,
        padding: '16px',
      }}
    >
      <div
        style={{
          backgroundColor: '#ffffff',
          borderRadius: '14px',
          maxWidth: '1040px',
          width: '100%',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 24px 48px rgba(15, 23, 42, 0.25)',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid #e2e8f0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
            <div
              style={{
                width: '38px',
                height: '38px',
                borderRadius: '10px',
                background: '#eff6ff',
                color: '#2563eb',
                display: 'grid',
                placeItems: 'center',
                flexShrink: 0,
              }}
            >
              <QrCode size={20} />
            </div>
            <div style={{ minWidth: 0 }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                Bản sao vật lý &amp; In tem QR — {book.title}
              </h3>
              <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#64748b' }}>
                Mã tài liệu: <strong>{book.code}</strong> · Kệ <strong>{book.shelfLocation}</strong> · CS1: {book.cs1Quantity ?? 0} · CS2: {book.cs2Quantity ?? 0} · CS3: {book.cs3Quantity ?? 0}
              </p>
            </div>
          </div>
          <button type="button" className="icon-button" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        {/* Toolbar */}
        <div
          style={{
            padding: '12px 20px',
            background: '#f8fafc',
            borderBottom: '1px solid #e2e8f0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {isAdmin ? (
              <select
                className="date-input"
                style={{ padding: '6px 10px', fontSize: '12px' }}
                value={campusFilter}
                onChange={(e) => setCampusFilter(e.target.value)}
              >
                <option value="ALL">Tất cả cơ sở</option>
                <option value="CS1">Cơ sở 1 (CS1)</option>
                <option value="CS2">Cơ sở 2 (CS2)</option>
                <option value="CS3">Cơ sở 3 (CS3)</option>
              </select>
            ) : (
              <span
                style={{
                  fontSize: '12px',
                  fontWeight: 600,
                  padding: '5px 10px',
                  borderRadius: '6px',
                  background: '#eff6ff',
                  color: '#1d4ed8',
                  border: '1px solid #bfdbfe',
                }}
              >
                <MapPin size={12} style={{ verticalAlign: 'middle', marginRight: '4px' }} />
                Cơ sở của bạn: {lockedCampus}
              </span>
            )}

            <select
              className="date-input"
              style={{ padding: '6px 10px', fontSize: '12px' }}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="ALL">Tất cả trạng thái</option>
              <option value="AVAILABLE">Sẵn sàng</option>
              <option value="RESERVED">Đang giữ chỗ</option>
              <option value="BORROWED">Đang mượn</option>
              <option value="UNAVAILABLE">Không khả dụng</option>
              <option value="LOST">Báo mất</option>
            </select>

            <button
              type="button"
              className="button button--secondary"
              style={{ padding: '6px 10px', fontSize: '12px' }}
              onClick={fetchCopies}
            >
              <RefreshCw size={13} /> Tải lại
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '12px', color: '#475569' }}>
              Đã chọn: <strong>{selectedIds.length}</strong> / {copies.length} bản
            </span>
            <button
              type="button"
              className="button button--primary"
              style={{ padding: '7px 14px', fontSize: '12px' }}
              disabled={printing || selectedIds.length === 0}
              onClick={() => handlePrintSelected(selectedIds)}
            >
              <Printer size={14} /> {printing ? 'Đang tạo tem...' : `In tem QR đã chọn (${selectedIds.length})`}
            </button>
          </div>
        </div>

        {errorMsg && (
          <div style={{ margin: '12px 20px 0', padding: '10px 12px', borderRadius: '8px', background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', fontSize: '12px' }}>
            {errorMsg}
          </div>
        )}

        {/* Table */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '14px 20px' }}>
          {loading ? (
            <div style={{ padding: '36px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>
              Đang tải danh sách bản sao vật lý...
            </div>
          ) : copies.length === 0 ? (
            <div style={{ padding: '36px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>
              Chưa có bản sao nào khớp bộ lọc hiện tại.
            </div>
          ) : (
            <table className="order-list-table" style={{ width: '100%', fontSize: '12px', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                  <th style={{ width: '36px', padding: '9px 8px', textAlign: 'center' }}>
                    <input type="checkbox" checked={allSelected} onChange={toggleSelectAll} />
                  </th>
                  <th style={{ width: '20%', padding: '9px 8px', textAlign: 'left' }}>MÃ BẢN SAO (QR)</th>
                  <th style={{ width: '8%', padding: '9px 6px', textAlign: 'center' }}>BẢN</th>
                  <th style={{ width: '8%', padding: '9px 6px', textAlign: 'center' }}>CƠ SỞ</th>
                  <th style={{ width: '15%', padding: '9px 8px', textAlign: 'left' }}>TRẠNG THÁI</th>
                  <th style={{ width: '25%', padding: '9px 8px', textAlign: 'left' }}>TÌNH TRẠNG ĐÃ LƯU</th>
                  <th style={{ width: '18%', padding: '9px 8px', textAlign: 'left' }}>GHI CHÚ</th>
                  <th style={{ width: '8%', padding: '9px 8px', textAlign: 'center' }}>THAO TÁC</th>
                </tr>
              </thead>
              <tbody>
                {copies.map((copy) => {
                  const statusMeta = STATUS_BADGES[copy.displayStatus || copy.status] || STATUS_BADGES.AVAILABLE
                  const draft = drafts[copy.id] || {
                    currentConditions: normalizeBorrowConditions(copy.currentConditions || [copy.currentCondition]),
                    conditionNote: copy.conditionNote || '',
                    dirty: false,
                  }
                  const canEditCopy = isAdmin || !lockedCampus || lockedCampus === copy.campus
                  return (
                    <tr key={copy.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '8px', textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(copy.id)}
                          onChange={() => toggleSelectOne(copy.id)}
                        />
                      </td>
                      <td style={{ padding: '8px', fontFamily: 'monospace', fontWeight: 700, color: '#0f172a' }}>
                        {copy.copyCode}
                      </td>
                      <td style={{ padding: '8px 6px', textAlign: 'center', fontWeight: 700, color: '#1d4ed8' }}>
                        #{copy.copyNumber}
                      </td>
                      <td style={{ padding: '8px 6px', textAlign: 'center' }}>
                        <span style={{ fontSize: '11px', fontWeight: 700, color: '#334155', background: '#f1f5f9', padding: '2px 7px', borderRadius: '4px' }}>
                          {copy.campus}
                        </span>
                      </td>
                      <td style={{ padding: '8px' }}>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '2px 8px',
                            borderRadius: '999px',
                            fontSize: '11px',
                            fontWeight: 600,
                            background: statusMeta.bg,
                            color: statusMeta.color,
                            border: `1px solid ${statusMeta.border}`,
                          }}
                        >
                          {statusMeta.label}
                        </span>
                      </td>
                      <td style={{ padding: '8px' }}>
                        <ReturnConditionMultiSelect
                          mode="borrow"
                          disabled={!canEditCopy}
                          selectedConditions={draft.currentConditions}
                          onChange={(nextConds) => updateDraft(copy.id, 'currentConditions', nextConds)}
                        />
                      </td>
                      <td style={{ padding: '8px' }}>
                        <input
                          type="text"
                          className="date-input"
                          disabled={!canEditCopy}
                          style={{ width: '100%', padding: '5px 7px', fontSize: '11px', boxSizing: 'border-box' }}
                          placeholder="Ghi chú bản sao..."
                          value={draft.conditionNote}
                          onChange={(e) => updateDraft(copy.id, 'conditionNote', e.target.value)}
                        />
                      </td>
                      <td style={{ padding: '8px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                        <button
                          type="button"
                          className="icon-button"
                          title="In 1 tem QR cho bản sao này"
                          style={{ color: '#2563eb' }}
                          disabled={printing}
                          onClick={() => handlePrintSelected([copy.id])}
                        >
                          <Printer size={14} />
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '12px 20px',
            borderTop: '1px solid #e2e8f0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            background: '#f8fafc',
          }}
        >
          <span style={{ fontSize: '11.5px', color: '#64748b' }}>
            Mẹo: Chỉnh tình trạng hoặc ghi chú các bản sao rồi bấm <strong>Lưu</strong> bên dưới để cập nhật đồng loạt.
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              className="button button--primary"
              disabled={savingAll || dirtyCopies.length === 0}
              onClick={handleSaveAllConditions}
              style={{
                background: dirtyCopies.length > 0 ? '#16a34a' : undefined,
                borderColor: dirtyCopies.length > 0 ? '#16a34a' : undefined,
                opacity: savingAll || dirtyCopies.length === 0 ? 0.45 : 1,
                cursor: savingAll || dirtyCopies.length === 0 ? 'not-allowed' : 'pointer',
              }}
            >
              <Save size={14} />{' '}
              {savingAll
                ? 'Đang lưu...'
                : dirtyCopies.length > 0
                  ? `Lưu (${dirtyCopies.length})`
                  : 'Lưu'}
            </button>
            <button type="button" className="button button--secondary" onClick={onClose}>
              Đóng
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
