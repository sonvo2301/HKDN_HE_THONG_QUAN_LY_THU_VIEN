/**
 * Logger tập trung chỉ ghi log trong môi trường development (tránh rò rỉ log debug lên production).
 */
const isDev =
  typeof import.meta !== 'undefined' &&
  Boolean(import.meta.env?.DEV);

export function logInfo(...args) {
  if (isDev) console.info(...args);
}

export function logWarn(...args) {
  if (isDev) console.warn(...args);
}

export function logError(...args) {
  if (isDev) console.error(...args);
}
