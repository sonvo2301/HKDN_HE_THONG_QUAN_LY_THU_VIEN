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
  const initial = getBookConditionMeta(borrowCondition)
  const returned = getBookConditionMeta(returnCondition)
  return returned.rank >= initial.rank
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
