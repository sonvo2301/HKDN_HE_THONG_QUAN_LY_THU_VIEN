export const BOOK_CONDITION_LIST = [
  {
    value: 'NORMAL',
    label: 'Nguyên vẹn, tốt',
    shortDesc: 'Không phụ thu',
    baseFee: 0,
    rank: 0,
    bg: '#ecfdf5',
    color: '#15803d',
    border: '#bbf7d0'
  },
  {
    value: 'TORN_COVER',
    label: 'Rách bìa',
    shortDesc: 'Phụ thu phí sửa chữa',
    baseFee: 20000,
    rank: 1,
    bg: '#fff7ed',
    color: '#c2410c',
    border: '#fed7aa'
  },
  {
    value: 'DIRTY_PAGE',
    label: 'Vẽ bẩn / rách trang',
    shortDesc: 'Phụ thu phí phục hồi',
    baseFee: 30000,
    rank: 2,
    bg: '#fef3c7',
    color: '#b45309',
    border: '#fde68a'
  },
  {
    value: 'WATER_DAMAGED',
    label: 'Ướt nước / ẩm mốc',
    shortDesc: 'Phụ thu phí hư hại nặng',
    baseFee: 50000,
    rank: 3,
    bg: '#fee2e2',
    color: '#dc2626',
    border: '#fecaca'
  },
  {
    value: 'LOST',
    label: 'Mất sách',
    shortDesc: 'Bồi thường 100% giá trị sách',
    baseFee: 120000,
    rank: 4,
    bg: '#fce7f3',
    color: '#9f1239',
    border: '#fbcfe8'
  }
]

export const BORROW_CONDITION_OPTIONS = BOOK_CONDITION_LIST.filter((c) => c.value !== 'LOST')
export const RETURN_CONDITION_OPTIONS = BOOK_CONDITION_LIST

export function normalizeBookCondition(value) {
  if (!value) return 'NORMAL'
  const upper = String(value).trim().toUpperCase()
  if (upper === 'TORN') return 'TORN_COVER'
  if (upper === 'DAMAGED') return 'WATER_DAMAGED'
  const exists = BOOK_CONDITION_LIST.some((c) => c.value === upper)
  return exists ? upper : 'NORMAL'
}

export function getBookConditionMeta(value) {
  const normalized = normalizeBookCondition(value)
  return BOOK_CONDITION_LIST.find((c) => c.value === normalized) || BOOK_CONDITION_LIST[0]
}

export function formatVnd(amount) {
  return `${Number(amount || 0).toLocaleString('vi-VN')} đ`
}

export function calculateDefaultDamageFee(borrowCondition, returnCondition) {
  const initial = getBookConditionMeta(borrowCondition)
  const returned = getBookConditionMeta(returnCondition)
  return Math.max(0, returned.baseFee - initial.baseFee)
}

export function isReturnConditionAllowed(borrowCondition, returnCondition) {
  const initialDamages = normalizeBorrowConditions(borrowCondition).filter((v) => v !== 'NORMAL')
  const returned = getBookConditionMeta(returnCondition)
  if (returned.value === 'NORMAL') {
    return initialDamages.length === 0
  }
  return true
}

function parseRawConditionList(rawConditions) {
  if (Array.isArray(rawConditions)) return rawConditions
  if (typeof rawConditions === 'string' && rawConditions.trim()) {
    return rawConditions.split(',').map((s) => s.trim()).filter(Boolean)
  }
  if (rawConditions) return [rawConditions]
  return []
}

export function normalizeBorrowConditions(rawConditions) {
  const list = parseRawConditionList(rawConditions)
  const seen = new Set()
  const filtered = []
  list.forEach((item) => {
    if (!item) return
    const val = normalizeBookCondition(item)
    if (val === 'LOST' || seen.has(val)) return
    seen.add(val)
    filtered.push(getBookConditionMeta(val))
  })
  filtered.sort((a, b) => a.rank - b.rank)
  const nonNormal = filtered.filter((m) => m.value !== 'NORMAL')
  if (nonNormal.length > 0) {
    return nonNormal.map((m) => m.value)
  }
  return ['NORMAL']
}

export function normalizeReturnConditions(borrowConditionsInput, rawReturnConditions) {
  const initialDamages = normalizeBorrowConditions(borrowConditionsInput).filter(
    (v) => v !== 'NORMAL' && v !== 'LOST'
  )
  const list = parseRawConditionList(rawReturnConditions)
  const seen = new Set()
  const parsed = []
  list.forEach((item) => {
    if (!item) return
    const val = normalizeBookCondition(item)
    if (seen.has(val)) return
    seen.add(val)
    parsed.push(getBookConditionMeta(val))
  })

  if (parsed.some((m) => m.value === 'LOST')) {
    return ['LOST']
  }

  const returnDamages = parsed
    .filter((m) => m.value !== 'NORMAL' && m.value !== 'LOST')
    .map((m) => m.value)

  if (initialDamages.length > 0) {
    const union = Array.from(new Set([...initialDamages, ...returnDamages]))
    union.sort((a, b) => getBookConditionMeta(a).rank - getBookConditionMeta(b).rank)
    return union
  }

  if (returnDamages.length > 0) {
    const uniq = Array.from(new Set(returnDamages))
    uniq.sort((a, b) => getBookConditionMeta(a).rank - getBookConditionMeta(b).rank)
    return uniq
  }
  return ['NORMAL']
}

export function calculateSetDiffDamageFee(borrowConditionsInput, returnConditionsInput) {
  const initialDamages = normalizeBorrowConditions(borrowConditionsInput).filter(
    (v) => v !== 'NORMAL' && v !== 'LOST'
  )
  const initialSet = new Set(initialDamages)
  const returned = normalizeReturnConditions(borrowConditionsInput, returnConditionsInput)
  const preExisting = initialDamages.reduce(
    (acc, v) => acc + getBookConditionMeta(v).baseFee,
    0
  )
  const maxCap = Math.max(0, getBookConditionMeta('LOST').baseFee - preExisting)
  if (returned.includes('LOST')) {
    return maxCap
  }
  const addedFee = returned
    .filter((v) => v !== 'NORMAL' && v !== 'LOST' && !initialSet.has(v))
    .reduce((acc, v) => acc + getBookConditionMeta(v).baseFee, 0)
  return Math.min(maxCap, addedFee)
}

export function calculateMultiDefaultDamageFee(borrowConditionsInput, conditions) {
  return calculateSetDiffDamageFee(borrowConditionsInput, conditions)
}

export function getReturnOptionDeltaFee(borrowConditionsInput, optValue) {
  const val = normalizeBookCondition(optValue)
  if (val === 'NORMAL') return 0
  const initialDamages = normalizeBorrowConditions(borrowConditionsInput).filter(
    (v) => v !== 'NORMAL' && v !== 'LOST'
  )
  const preExisting = initialDamages.reduce(
    (acc, v) => acc + getBookConditionMeta(v).baseFee,
    0
  )
  if (val === 'LOST') {
    return Math.max(0, getBookConditionMeta('LOST').baseFee - preExisting)
  }
  if (initialDamages.includes(val)) {
    return 0
  }
  return getBookConditionMeta(val).baseFee
}

export function getConditionOptionState({
  mode = 'return',
  borrowConditions = ['NORMAL'],
  draftSelection = [],
  optionValue
}) {
  const opt = normalizeBookCondition(optionValue)
  const draft = Array.isArray(draftSelection) ? draftSelection : []
  const checked = draft.includes(opt)

  if (mode === 'borrow') {
    if (opt === 'LOST') {
      return { checked: false, disabled: true, lockedPreExisting: false, hint: 'Không dùng lúc mượn' }
    }
    const hasNormal = draft.includes('NORMAL')
    const hasDamage = draft.some((v) => v !== 'NORMAL' && v !== 'LOST')
    if (opt === 'NORMAL') {
      return {
        checked,
        disabled: hasDamage,
        lockedPreExisting: false,
        hint: hasDamage ? 'Bỏ chọn các lỗi hư hại để chọn Nguyên vẹn' : ''
      }
    }
    return {
      checked,
      disabled: hasNormal,
      lockedPreExisting: false,
      hint: hasNormal ? 'Bỏ tích "Nguyên vẹn, tốt" để chọn lỗi hư hại' : ''
    }
  }

  const initialDamages = normalizeBorrowConditions(borrowConditions).filter(
    (v) => v !== 'NORMAL' && v !== 'LOST'
  )
  const hasPreExisting = initialDamages.length > 0
  const hasLost = draft.includes('LOST')
  const hasNormal = draft.includes('NORMAL')
  const hasAnyDamage = draft.some((v) => v !== 'NORMAL' && v !== 'LOST')

  if (!hasPreExisting) {
    if (opt === 'NORMAL') {
      const disabled = hasAnyDamage || hasLost
      return {
        checked,
        disabled,
        lockedPreExisting: false,
        hint: hasLost
          ? 'Bỏ tích Mất sách để chọn tình trạng khác'
          : hasAnyDamage
            ? 'Bỏ chọn hết lỗi hư hại để chọn Nguyên vẹn'
            : ''
      }
    }
    if (opt === 'LOST') {
      const disabled = hasNormal || hasAnyDamage
      return {
        checked,
        disabled,
        lockedPreExisting: false,
        hint: hasNormal
          ? 'Bỏ tích "Nguyên vẹn, tốt" trước'
          : hasAnyDamage
            ? 'Chỉ được chọn 1 mình (bỏ các lỗi khác để chọn)'
            : 'Chỉ được chọn 1 mình'
      }
    }
    const disabled = hasNormal || hasLost
    return {
      checked,
      disabled,
      lockedPreExisting: false,
      hint: hasNormal
        ? 'Bỏ tích "Nguyên vẹn, tốt" để chọn lỗi hư hại'
        : hasLost
          ? 'Bỏ tích Mất sách để chọn lỗi hư hại'
          : ''
    }
  }

  if (opt === 'NORMAL') {
    return {
      checked: false,
      disabled: true,
      lockedPreExisting: false,
      hint: 'Sách đã có lỗi lúc mượn, không thể chọn Nguyên vẹn'
    }
  }
  if (opt === 'LOST') {
    const hasExtraNewDamage = draft.some(
      (v) => v !== 'NORMAL' && v !== 'LOST' && !initialDamages.includes(v)
    )
    return {
      checked,
      disabled: hasExtraNewDamage,
      lockedPreExisting: false,
      hint: hasExtraNewDamage
        ? 'Bỏ lỗi phát sinh mới để chọn Mất sách'
        : 'Chỉ được chọn 1 mình (thay thế tình trạng hư hại)'
    }
  }
  if (initialDamages.includes(opt)) {
    return {
      checked: !hasLost,
      disabled: true,
      lockedPreExisting: true,
      hint: hasLost ? 'Bỏ tích Mất sách để giữ lỗi ban đầu' : 'Đã có lúc mượn (khấu trừ 0 đ)'
    }
  }
  return {
    checked,
    disabled: hasLost,
    lockedPreExisting: false,
    hint: hasLost ? 'Bỏ tích Mất sách để chọn lỗi phát sinh' : 'Lỗi phát sinh mới'
  }
}

export function toggleConditionDraft({
  mode = 'return',
  borrowConditions = ['NORMAL'],
  draftSelection = [],
  optionValue
}) {
  const opt = normalizeBookCondition(optionValue)
  const state = getConditionOptionState({ mode, borrowConditions, draftSelection, optionValue: opt })
  if (state.disabled) {
    return draftSelection
  }

  const draft = Array.isArray(draftSelection) ? draftSelection : []
  if (mode === 'borrow') {
    if (draft.includes(opt)) {
      return draft.filter((v) => v !== opt)
    }
    if (opt === 'NORMAL') return ['NORMAL']
    const next = [...draft.filter((v) => v !== 'NORMAL' && v !== 'LOST'), opt]
    next.sort((a, b) => getBookConditionMeta(a).rank - getBookConditionMeta(b).rank)
    return next
  }

  const initialDamages = normalizeBorrowConditions(borrowConditions).filter(
    (v) => v !== 'NORMAL' && v !== 'LOST'
  )
  if (initialDamages.length === 0) {
    if (draft.includes(opt)) {
      return draft.filter((v) => v !== opt)
    }
    if (opt === 'NORMAL') return ['NORMAL']
    if (opt === 'LOST') return ['LOST']
    const next = [...draft.filter((v) => v !== 'NORMAL' && v !== 'LOST'), opt]
    next.sort((a, b) => getBookConditionMeta(a).rank - getBookConditionMeta(b).rank)
    return next
  }

  if (opt === 'LOST') {
    return draft.includes('LOST') ? [...initialDamages] : ['LOST']
  }
  const withoutLost = draft.filter((v) => v !== 'LOST' && v !== 'NORMAL')
  const next = withoutLost.includes(opt)
    ? withoutLost.filter((v) => v !== opt)
    : [...withoutLost, opt]
  return normalizeReturnConditions(initialDamages, next)
}

export function toggleReturnCondition(borrowConditionsInput, currentConditions, targetValue) {
  return toggleConditionDraft({
    mode: 'return',
    borrowConditions: borrowConditionsInput,
    draftSelection: normalizeReturnConditions(borrowConditionsInput, currentConditions),
    optionValue: targetValue
  })
}

export function getHighestSeverityCondition(conditions) {
  const list = parseRawConditionList(conditions)
  let best = BOOK_CONDITION_LIST[0]
  list.forEach((item) => {
    if (!item) return
    const meta = getBookConditionMeta(item)
    if (meta.rank > best.rank) {
      best = meta
    }
  })
  return best.value
}

export function getConditionRuleHint(mode = 'return', borrowConditions = ['NORMAL']) {
  if (mode === 'borrow') {
    return 'Chọn Nguyên vẹn (sẽ khóa các lỗi khác), hoặc bỏ Nguyên vẹn để tích nhiều lỗi hư hại (không có Mất sách).'
  }
  const initialDamages = normalizeBorrowConditions(borrowConditions).filter(
    (v) => v !== 'NORMAL' && v !== 'LOST'
  )
  if (initialDamages.length === 0) {
    return 'Ban đầu Nguyên vẹn: giữ Nguyên vẹn (khóa cấp khác), hoặc bỏ Nguyên vẹn để chọn nhiều lỗi (cấp 2, 3, 4) hay Mất sách (1 mình).'
  }
  const labels = initialDamages.map((v) => getBookConditionMeta(v).label).join(' + ')
  return `Lúc mượn đã có: ${labels} (tự động khấu trừ 0 đ). Không thể chọn Nguyên vẹn; tích thêm lỗi phát sinh mới để cộng phí.`
}

export function getReturnConditionRuleHint(borrowConditions = ['NORMAL']) {
  return getConditionRuleHint('return', borrowConditions)
}

export function formatConditionsSummary(conditions, borrowConditions = ['NORMAL'], mode = 'return') {
  if (mode === 'borrow') {
    const normalized = normalizeBorrowConditions(conditions)
    return normalized.map((v) => getBookConditionMeta(v).label).join(' + ')
  }
  const normalized = normalizeReturnConditions(borrowConditions, conditions)
  const fee = calculateSetDiffDamageFee(borrowConditions, normalized)
  const labels = normalized.map((v) => getBookConditionMeta(v).label)
  const feeText = fee > 0 ? `+${formatVnd(fee)}` : '0 đ'
  return `${labels.join(' + ')} (${feeText})`
}

export function getConditionComparison(borrowCondition, returnCondition) {
  const initial = getBookConditionMeta(borrowCondition)
  const returned = getBookConditionMeta(returnCondition)
  const defaultFee = calculateDefaultDamageFee(borrowCondition, returnCondition)

  if (returned.rank > initial.rank) {
    return {
      status: 'WORSE',
      defaultFee,
      label: `Hư hại thêm · mặc định +${formatVnd(defaultFee)}`,
      color: '#b91c1c',
      bg: '#fee2e2'
    }
  }
  if (returned.rank < initial.rank) {
    return {
      status: 'BETTER',
      defaultFee: 0,
      label: 'Tốt hơn / đã khắc phục (0 đ)',
      color: '#0f766e',
      bg: '#f0fdfa'
    }
  }
  return {
    status: 'SAME',
    defaultFee: 0,
    label: 'Giữ nguyên tình trạng lúc mượn (0 đ)',
    color: '#15803d',
    bg: '#ecfdf5'
  }
}
