import { BOT_NAME } from '../data/chatbotKnowledge';

/**
 * Các hằng số và helper dùng chung cho Chatbot AI giữa Desktop (ChatBotWidget)
 * và Mobile (MobileAiFullscreenView trong MobileApp).
 */
export const CHAT_SOURCE_LABELS = {
  ai: 'Trợ lý AI',
  instant: 'Hướng dẫn nhanh',
  personal: 'Tài khoản của bạn',
  fallback: 'Trả lời ngoại tuyến',
  guardrail: 'Phạm vi hỗ trợ',
};

export function createChatRequestId() {
  return (
    globalThis.crypto?.randomUUID?.() ||
    `local-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
}

export function createChatWelcomeMessage() {
  return {
    id: 'welcome',
    role: 'model',
    text: `Chào bạn! 👋 Mình là **${BOT_NAME}**.\n\nHỏi mình nhanh về tìm sách, giờ mở cửa, mượn trả, gia hạn hoặc tiền phạt nhé.`,
    timestamp: new Date(),
  };
}

export function formatChatBookShelf(book) {
  const shelf = book?.shelfLocation || book?.location || 'A1';
  return String(shelf).toLowerCase().includes('kệ') ? shelf : `Kệ ${shelf}`;
}

export function getChatNavigationShortcuts(text = '') {
  const shortcuts = [];
  if (text.includes('/books')) {
    shortcuts.push({ tab: 'catalog', label: 'Kho sách & Giáo trình' });
  }
  if (text.includes('/loans')) {
    shortcuts.push({ tab: 'loans', label: 'Sách đang mượn' });
  }
  if (text.includes('/history')) {
    shortcuts.push({ tab: 'history', label: 'Lịch sử mượn trả' });
  }
  if (text.includes('/checkout')) {
    shortcuts.push({ tab: 'checkout', label: 'Đặt lịch Pick & Go' });
  }
  return shortcuts.slice(0, 2);
}
