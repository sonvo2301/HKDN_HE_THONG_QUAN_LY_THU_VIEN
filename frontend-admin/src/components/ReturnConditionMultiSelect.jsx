import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Lock } from 'lucide-react'
import {
  BORROW_CONDITION_OPTIONS,
  RETURN_CONDITION_OPTIONS,
  calculateSetDiffDamageFee,
  formatConditionsSummary,
  formatVnd,
  getBookConditionMeta,
  getConditionOptionState,
  getConditionRuleHint,
  getReturnOptionDeltaFee,
  normalizeBorrowConditions,
  normalizeReturnConditions,
  toggleConditionDraft
} from '../utils/bookCondition'

/*
  Component ReturnConditionMultiSelect
  Bo chon nhieu tinh trang sach dung chung cho ca luc muon (mode='borrow') va luc tra (mode='return'):
  - Dung Portal tranh bi cat boi overflow cua bang/modal.
  - Khoa cheo nghiem ngat giua Nguyen ven, nhom loi hu hai (2,3,4) va Mat sach (5).
  - Tu dong khau tru 0d cac loi da co tu luc muon va chi cong phi cho loi phat sinh moi.
*/
export default function ReturnConditionMultiSelect({
  mode = 'return',
  borrowCondition = 'NORMAL',
  borrowConditions = null,
  selectedConditions = [],
  onChange,
  width = '100%',
  disabled = false
}) {
  const effectiveBorrowList = normalizeBorrowConditions(borrowConditions ?? borrowCondition)
  const normalizedProp =
    mode === 'borrow'
      ? normalizeBorrowConditions(selectedConditions)
      : normalizeReturnConditions(effectiveBorrowList, selectedConditions)

  const [isOpen, setIsOpen] = useState(false)
  const [draft, setDraft] = useState(normalizedProp)
  const [coords, setCoords] = useState({ top: 0, left: 0, width: 310, openUp: false, bottom: 0 })
  const triggerRef = useRef(null)
  const popoverRef = useRef(null)
  const draftRef = useRef(draft)
  draftRef.current = draft
  const effectiveBorrowRef = useRef(effectiveBorrowList)
  effectiveBorrowRef.current = effectiveBorrowList
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  function handleOpenToggle() {
    if (disabled) return
    if (!isOpen) {
      setDraft(normalizedProp)
      setIsOpen(true)
    } else {
      closeAndCommit()
    }
  }

  function closeAndCommit() {
    if (draftRef.current.length === 0) {
      const fallback = mode === 'borrow' ? ['NORMAL'] : effectiveBorrowRef.current
      setDraft(fallback)
      if (onChangeRef.current) onChangeRef.current(fallback)
    }
    setIsOpen(false)
  }

  function updatePosition() {
    if (!triggerRef.current || typeof window === 'undefined') return
    const rect = triggerRef.current.getBoundingClientRect()
    const popoverWidth = Math.min(Math.max(rect.width, 310), window.innerWidth - 16)
    const spaceBelow = window.innerHeight - rect.bottom
    const openUp = spaceBelow < 300 && rect.top > 300
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - popoverWidth - 8)
    setCoords({
      top: rect.bottom + 4,
      bottom: window.innerHeight - rect.top + 4,
      left,
      width: popoverWidth,
      openUp
    })
  }

  useLayoutEffect(() => {
    if (!isOpen) return
    updatePosition()
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return undefined
    function handleMouseDown(e) {
      if (triggerRef.current?.contains(e.target) || popoverRef.current?.contains(e.target)) {
        return
      }
      closeAndCommit()
    }
    function handleKeyDown(e) {
      if (e.key === 'Escape') closeAndCommit()
    }
    function handleScrollOrResize(e) {
      if (e?.type === 'scroll' && popoverRef.current?.contains(e.target)) {
        return
      }
      updatePosition()
    }
    document.addEventListener('mousedown', handleMouseDown)
    document.addEventListener('keydown', handleKeyDown)
    window.addEventListener('scroll', handleScrollOrResize, true)
    window.addEventListener('resize', handleScrollOrResize)
    return () => {
      document.removeEventListener('mousedown', handleMouseDown)
      document.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('scroll', handleScrollOrResize, true)
      window.removeEventListener('resize', handleScrollOrResize)
    }
  }, [isOpen, mode])

  function handleOptionClick(optValue) {
    const nextDraft = toggleConditionDraft({
      mode,
      borrowConditions: effectiveBorrowList,
      draftSelection: draft,
      optionValue: optValue
    })
    setDraft(nextDraft)
    if (nextDraft.length > 0 && onChange) {
      onChange(nextDraft)
    }
  }

  const displayedSelection = isOpen ? draft : normalizedProp
  const summaryText =
    displayedSelection.length === 0
      ? 'Chọn tình trạng...'
      : formatConditionsSummary(displayedSelection, effectiveBorrowList, mode)
  const totalFee =
    mode === 'borrow'
      ? 0
      : displayedSelection.length === 0
        ? 0
        : calculateSetDiffDamageFee(effectiveBorrowList, displayedSelection)
  const ruleHint = getConditionRuleHint(mode, effectiveBorrowList)
  const optionsList = mode === 'borrow' ? BORROW_CONDITION_OPTIONS : RETURN_CONDITION_OPTIONS
  const hasLost = displayedSelection.includes('LOST')
  const firstMeta = getBookConditionMeta(displayedSelection[0] || effectiveBorrowList[0] || 'NORMAL')

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        className="date-input"
        onClick={handleOpenToggle}
        title={summaryText}
        style={{
          width,
          padding: '6px 8px',
          fontSize: '11px',
          lineHeight: 1.35,
          boxSizing: 'border-box',
          background: disabled ? '#f8fafc' : '#ffffff',
          opacity: disabled ? 0.65 : 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '6px',
          cursor: disabled ? 'not-allowed' : 'pointer',
          textAlign: 'left',
          borderColor: isOpen ? 'var(--primary, #1d4ed8)' : undefined
        }}
      >
        <span
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '5px',
            minWidth: 0,
            flex: 1
          }}
        >
          <span
            style={{
              width: '7px',
              height: '7px',
              borderRadius: '50%',
              background: displayedSelection.length === 0 ? '#94a3b8' : firstMeta.color,
              flexShrink: 0
            }}
          />
          <span
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              color:
                displayedSelection.length === 0
                  ? '#94a3b8'
                  : hasLost
                    ? '#9f1239'
                    : '#0f172a',
              fontWeight: displayedSelection.length > 1 || hasLost ? 600 : 500
            }}
          >
            {summaryText}
          </span>
        </span>
        {displayedSelection.length > 1 && (
          <span
            style={{
              fontSize: '10px',
              fontWeight: 700,
              padding: '1px 5px',
              borderRadius: '999px',
              background: '#eff6ff',
              color: '#1d4ed8',
              flexShrink: 0
            }}
          >
            {displayedSelection.length}
          </span>
        )}
        <ChevronDown
          size={13}
          style={{
            flexShrink: 0,
            color: '#64748b',
            transform: isOpen ? 'rotate(180deg)' : 'none',
            transition: 'transform 0.15s ease'
          }}
        />
      </button>

      {isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            style={{
              position: 'fixed',
              ...(coords.openUp ? { bottom: `${coords.bottom}px` } : { top: `${coords.top}px` }),
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              background: '#ffffff',
              border: '1px solid #cbd5e1',
              borderRadius: '10px',
              boxShadow: '0 12px 30px rgba(15, 23, 42, 0.18)',
              zIndex: 99999,
              overflow: 'hidden',
              fontSize: '12px'
            }}
          >
            <div
              style={{
                padding: '8px 10px',
                background: '#f8fafc',
                borderBottom: '1px solid #e2e8f0',
                fontSize: '11px',
                color: '#475569',
                lineHeight: 1.4
              }}
            >
              {ruleHint}
            </div>

            <div style={{ maxHeight: '240px', overflowY: 'auto', padding: '6px' }}>
              {optionsList.map((opt) => {
                const state = getConditionOptionState({
                  mode,
                  borrowConditions: effectiveBorrowList,
                  draftSelection: draft,
                  optionValue: opt.value
                })
                const deltaFee =
                  mode === 'borrow' ? 0 : getReturnOptionDeltaFee(effectiveBorrowList, opt.value)
                const isInactive = state.disabled && !state.lockedPreExisting

                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={state.disabled}
                    onClick={() => handleOptionClick(opt.value)}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      padding: '7px 8px',
                      marginBottom: '2px',
                      border: state.checked ? `1px solid ${opt.border}` : '1px solid transparent',
                      borderRadius: '7px',
                      background: state.lockedPreExisting
                        ? '#f8fafc'
                        : isInactive
                          ? '#f8fafc'
                          : state.checked
                            ? opt.bg
                            : 'transparent',
                      opacity: isInactive ? 0.42 : 1,
                      cursor: state.disabled ? 'not-allowed' : 'pointer',
                      textAlign: 'left'
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                      <span
                        style={{
                          width: '15px',
                          height: '15px',
                          borderRadius: '4px',
                          border: state.checked ? `1px solid ${opt.color}` : '1.5px solid #94a3b8',
                          background: state.checked ? opt.color : '#ffffff',
                          color: '#ffffff',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0
                        }}
                      >
                        {state.lockedPreExisting && state.checked ? (
                          <Lock size={9} strokeWidth={2.8} />
                        ) : state.checked ? (
                          <Check size={11} strokeWidth={3} />
                        ) : null}
                      </span>
                      <span style={{ minWidth: 0 }}>
                        <span
                          style={{
                            display: 'block',
                            fontWeight: state.checked ? 700 : 500,
                            color: state.checked ? opt.color : '#0f172a',
                            fontSize: '11.5px'
                          }}
                        >
                          {opt.label}
                        </span>
                        {state.hint && (
                          <span
                            style={{
                              display: 'block',
                              fontSize: '10px',
                              color: state.lockedPreExisting ? '#475569' : '#64748b'
                            }}
                          >
                            {state.hint}
                          </span>
                        )}
                      </span>
                    </span>
                    {mode === 'return' && (
                      <span
                        style={{
                          fontSize: '11px',
                          fontWeight: 600,
                          color: state.lockedPreExisting
                            ? '#64748b'
                            : deltaFee > 0
                              ? opt.color
                              : '#64748b',
                          whiteSpace: 'nowrap',
                          flexShrink: 0
                        }}
                      >
                        {state.lockedPreExisting
                          ? '0 đ (sẵn có)'
                          : deltaFee > 0
                            ? `+${formatVnd(deltaFee)}`
                            : '0 đ'}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>

            <div
              style={{
                padding: '7px 10px',
                background: '#f8fafc',
                borderTop: '1px solid #e2e8f0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px'
              }}
            >
              {mode === 'borrow' ? (
                <span style={{ fontSize: '11px', color: '#475569' }}>
                  Đã chọn:{' '}
                  <strong style={{ color: '#0f172a' }}>
                    {displayedSelection.length === 0 ? 'Chưa chọn' : `${displayedSelection.length} mục`}
                  </strong>
                </span>
              ) : (
                <span style={{ fontSize: '11px', color: '#475569' }}>
                  Phụ thu mới:{' '}
                  <strong style={{ color: totalFee > 0 ? '#b91c1c' : '#15803d' }}>
                    {formatVnd(totalFee)}
                  </strong>
                </span>
              )}
              <button
                type="button"
                onClick={closeAndCommit}
                style={{
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#0f172a',
                  borderRadius: '6px',
                  padding: '3px 10px',
                  fontSize: '11px',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                Xong
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  )
}
