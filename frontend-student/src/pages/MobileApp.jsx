import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Award,
  BookOpen,
  Bookmark,
  Bot,
  Plus,
  X,
  ShoppingBag,
  MapPin,
  Phone,
  Headphones,
  QrCode,
  RefreshCw,
  RotateCcw,
  Send,
  ChevronRight,
  HelpCircle,
  KeyRound,
  Bell,
  LogOut,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Share2,
  ThumbsDown,
  ThumbsUp,
  UserRound,
  WifiOff,
} from "lucide-react";
import BookDetailPageMobile from "./BookDetailPageMobile";
import HomePage from "./HomePage";
import BookListPageMobile from "./BookListPageMobile";
import LoansCardListMobile from "../components/responsive/LoansCardListMobile";
import LoanHistoryPage from "./LoanHistoryPage";
import CartDrawerMobile from "../components/responsive/CartDrawerMobile";
import BottomNavMobile from "../components/layout/BottomNavMobile";
import ReturnQrModal from "../components/common/ReturnQrModal";
import CheckoutSchedulePage from "./CheckoutSchedulePage";
import UserProfilePage from "./UserProfilePage";
import authApi from "../services/authApi";
import bookApi from "../services/bookApi";
import {
  borrowApi,
  extractActiveBorrowedBookIds,
  MAX_BOOKS_PER_STUDENT,
} from "../services/borrowApi";
import paymentApi from "../services/paymentApi";
import { useRealtimeSync } from "../services/realtimeSync";
import {
  sendMessageToAI,
  submitChatFeedback,
} from "../services/aiChatService";
import { QUICK_SUGGESTIONS, BOT_NAME } from "../data/chatbotKnowledge";
import { normalizeCampusCode, getCampusInfo } from "../utils/campusStock";
import {
  loadCartItems,
  saveCartItems,
  getStoredStudentProfile,
  hasValidAuthToken,
  clearAuthSession,
  mapLoanFromApi,
  loadBookmarkedIds,
  saveBookmarkedIds,
} from "../utils/studentSession";
import mockBooks from "../mockPCBooks.json";

const MOBILE_AI_SOURCE_LABELS = {
  ai: "Trợ lý AI",
  instant: "Hướng dẫn nhanh",
  personal: "Tài khoản của bạn",
  fallback: "Trả lời ngoại tuyến",
  guardrail: "Phạm vi hỗ trợ",
};

function createMobileAiRequestId() {
  return (
    globalThis.crypto?.randomUUID?.() ||
    `local-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
}

function createMobileAiWelcomeMessage() {
  return {
    id: "welcome",
    role: "model",
    text: `Chào bạn! 👋 Mình là **${BOT_NAME}**.\n\nHỏi mình nhanh về tìm sách, giờ mở cửa, mượn trả, gia hạn hoặc tiền phạt nhé.`,
    timestamp: new Date(),
  };
}

function formatMobileAiBookShelf(book) {
  const shelf = book?.shelfLocation || book?.location || "A1";
  return String(shelf).toLowerCase().includes("kệ") ? shelf : `Kệ ${shelf}`;
}

function getMobileAiNavShortcuts(text = "") {
  const shortcuts = [];
  if (text.includes("/books")) {
    shortcuts.push({ tab: "catalog", label: "Kho sách & Giáo trình" });
  }
  if (text.includes("/loans")) {
    shortcuts.push({ tab: "loans", label: "Sách đang mượn" });
  }
  if (text.includes("/history")) {
    shortcuts.push({ tab: "history", label: "Lịch sử mượn trả" });
  }
  if (text.includes("/checkout")) {
    shortcuts.push({ tab: "checkout", label: "Đặt lịch Pick & Go" });
  }
  return shortcuts.slice(0, 2);
}

function MobileAiFullscreenView({
  isOpen,
  onClose,
  messages,
  setMessages,
  onNavigateToBook,
  onNavigateToTab,
}) {
  const [inputMessage, setInputMessage] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const messagesContainerRef = useRef(null);
  const inputRef = useRef(null);
  const chatGenerationRef = useRef(0);

  useEffect(() => {
    if (!isOpen) return undefined;
    const prevOverflow =
      typeof document !== "undefined" ? document.body.style.overflow : "";
    if (typeof document !== "undefined") {
      document.body.style.overflow = "hidden";
    }
    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        onClose?.();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      if (typeof document !== "undefined") {
        document.body.style.overflow = prevOverflow;
      }
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const focusTimer = setTimeout(() => {
      inputRef.current?.focus?.({ preventScroll: true });
    }, 120);
    return () => clearTimeout(focusTimer);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const container = messagesContainerRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  }, [isOpen, messages.length, isLoading]);

  const handleSendMessage = async (textToSend) => {
    const text = (textToSend ?? inputMessage).trim();
    if (!text || isLoading) return;

    const requestGen = chatGenerationRef.current;
    const userMsg = {
      id: `user-${Date.now()}`,
      role: "user",
      text,
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputMessage("");
    setIsLoading(true);

    try {
      const conversationHistory = messages
        .map((m) => ({
          role: m.role,
          text: m.text,
          isPrivate: m.isPrivate,
        }))
        .filter((message) => !message.isPrivate);

      const response = await sendMessageToAI(conversationHistory, text);
      if (chatGenerationRef.current !== requestGen) return;
      if (response?.isPrivate) {
        setMessages((prev) =>
          prev.map((message) =>
            message.id === userMsg.id
              ? { ...message, isPrivate: true }
              : message,
          ),
        );
      }

      const aiMsg = {
        id: `ai-${Date.now()}`,
        requestId: response?.requestId || createMobileAiRequestId(),
        role: "model",
        text: response?.text || "",
        matchedBooks: response?.matchedBooks,
        isFallback: response?.isFallback,
        isPrivate: response?.isPrivate,
        source: response?.source,
        generatedAt: response?.generatedAt,
        timestamp: new Date(),
      };
      setMessages((prev) => [...prev, aiMsg]);
    } catch {
      if (chatGenerationRef.current !== requestGen) return;
      setMessages((prev) => [
        ...prev,
        {
          id: `error-${Date.now()}`,
          requestId: createMobileAiRequestId(),
          role: "model",
          text: "Xin lỗi bạn, có sự cố tạm thời khi xử lý tin nhắn. Bạn thử lại giúp mình nhé! 🙏",
          source: "fallback",
          timestamp: new Date(),
        },
      ]);
    } finally {
      if (chatGenerationRef.current === requestGen) {
        setIsLoading(false);
      }
    }
  };

  const handleResetChat = () => {
    chatGenerationRef.current += 1;
    setIsLoading(false);
    setMessages([createMobileAiWelcomeMessage()]);
  };

  const handleMessageFeedback = async (message, helpful) => {
    if (
      !message.requestId ||
      ["sending", "sent"].includes(message.feedbackStatus)
    ) {
      return;
    }
    setMessages((current) =>
      current.map((item) =>
        item.id === message.id ? { ...item, feedbackStatus: "sending" } : item,
      ),
    );
    try {
      await submitChatFeedback({
        requestId: message.requestId,
        helpful,
        source: message.source || "fallback",
      });
      setMessages((current) =>
        current.map((item) =>
          item.id === message.id
            ? { ...item, feedbackStatus: "sent", helpful }
            : item,
        ),
      );
    } catch {
      setMessages((current) =>
        current.map((item) =>
          item.id === message.id ? { ...item, feedbackStatus: "error" } : item,
        ),
      );
    }
  };

  const renderFormattedText = (text) => {
    if (!text) return null;
    return text.split("\n").map((line, idx) => {
      const trimmed = line.trim();
      const isBullet = trimmed.startsWith("- ") || trimmed.startsWith("* ");
      const displayLine = isBullet ? trimmed.slice(2) : line;
      const parts = displayLine.split(/(\*\*.*?\*\*|`.*?`)/g);
      return (
        <span
          key={idx}
          className={`block leading-relaxed ${
            isBullet
              ? 'pl-3 relative before:content-["•"] before:absolute before:left-0 before:text-[#00666B] before:font-bold'
              : ""
          } ${trimmed === "" ? "h-2" : "min-h-[1.25rem]"}`}
        >
          {parts.map((part, pIdx) => {
            if (part.startsWith("**") && part.endsWith("**")) {
              return (
                <strong key={pIdx} className="font-bold text-teal-950">
                  {part.slice(2, -2)}
                </strong>
              );
            }
            if (part.startsWith("`") && part.endsWith("`")) {
              return (
                <code
                  key={pIdx}
                  className="bg-teal-100/70 text-[#00666B] px-1 py-0.5 rounded text-[11px] font-mono font-semibold"
                >
                  {part.slice(1, -1)}
                </code>
              );
            }
            return part;
          })}
        </span>
      );
    });
  };

  if (!isOpen) return null;

  const overlayNode = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Trợ lý ảo AI Thư viện UTH"
      className="fixed inset-0 z-[90] h-[100dvh] w-full overflow-hidden bg-white flex flex-col font-sans print:hidden"
    >
      {/* Header toàn màn hình */}
      <div className="bg-gradient-to-r from-[#00666B] via-[#007379] to-[#005155] px-4 py-3.5 pt-[max(0.875rem,env(safe-area-inset-top))] text-white flex items-center justify-between gap-2 shadow-md shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="relative shrink-0">
            <div className="w-10 h-10 rounded-2xl bg-white/15 backdrop-blur-sm flex items-center justify-center border border-white/20 shadow-inner">
              <Bot className="w-6 h-6 text-white" />
            </div>
            <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-400 border-2 border-[#00666B]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="font-bold text-sm text-white truncate">
                {BOT_NAME}
              </h2>
              <span className="px-1.5 py-0.5 bg-amber-400 text-slate-950 text-[9px] font-black rounded-md border border-white/30 uppercase shrink-0">
                AI
              </span>
            </div>
            <p className="text-[11px] text-teal-200/90 flex items-center gap-1 truncate">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              <span className="truncate">
                Sẵn sàng giải đáp &amp; tư vấn giáo trình
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleResetChat}
            className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/90 hover:text-white transition-colors cursor-pointer"
            title="Bắt đầu lại cuộc trò chuyện"
            aria-label="Bắt đầu lại cuộc trò chuyện"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center text-white transition-colors cursor-pointer"
            title="Đóng Trợ lý AI"
            aria-label="Đóng Trợ lý AI"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Vùng hiển thị tin nhắn */}
      <div
        ref={messagesContainerRef}
        className="flex-1 overflow-y-auto p-4 space-y-4 bg-gradient-to-b from-teal-50/30 via-slate-50/50 to-white text-xs select-text"
      >
        {messages.map((msg) => {
          const isUser = msg.role === "user";
          return (
            <div
              key={msg.id}
              className={`flex flex-col ${isUser ? "items-end" : "items-start"} space-y-1.5`}
            >
              <div
                className={`max-w-[88%] rounded-2xl p-3.5 shadow-sm ${
                  isUser
                    ? "bg-[#00666B] text-white rounded-br-sm font-medium"
                    : "bg-white border border-teal-100/80 text-slate-800 rounded-bl-sm"
                }`}
              >
                {isUser ? msg.text : renderFormattedText(msg.text)}

                {!isUser &&
                  Array.isArray(msg.matchedBooks) &&
                  msg.matchedBooks.length > 0 && (
                    <div className="mt-3 pt-2.5 border-t border-teal-100 space-y-1.5">
                      <p className="text-[10px] font-bold text-teal-800 uppercase tracking-wider flex items-center gap-1">
                        <BookOpen className="w-3 h-3 text-[#00666B]" /> Sách gợi
                        ý trong thư viện:
                      </p>
                      {msg.matchedBooks.map((book) => (
                        <button
                          key={book.id}
                          type="button"
                          onClick={() => {
                            onClose?.();
                            onNavigateToBook?.(book.id);
                          }}
                          className="w-full text-left bg-teal-50/70 hover:bg-teal-100/70 border border-teal-200/80 rounded-xl p-2 flex items-center justify-between transition-colors cursor-pointer group"
                        >
                          <div className="min-w-0 pr-2">
                            <h4 className="font-bold text-slate-900 truncate text-[11px] group-hover:text-[#00666B]">
                              {book.title}
                            </h4>
                            <p className="text-[10px] text-slate-500 truncate">
                              {formatMobileAiBookShelf(book)} • Còn{" "}
                              {book.availableQuantity ?? 0} cuốn
                              {book.documentType
                                ? ` • ${book.documentType}`
                                : ""}
                            </p>
                          </div>
                          <ArrowRight className="w-3.5 h-3.5 text-[#00666B] shrink-0 group-hover:translate-x-0.5 transition-transform" />
                        </button>
                      ))}
                    </div>
                  )}

                {!isUser &&
                  onNavigateToTab &&
                  getMobileAiNavShortcuts(msg.text).length > 0 && (
                    <div className="mt-2.5 pt-2 border-t border-slate-100 flex flex-wrap gap-1.5">
                      {getMobileAiNavShortcuts(msg.text).map((shortcut) => (
                        <button
                          key={shortcut.tab}
                          type="button"
                          onClick={() => {
                            onClose?.();
                            onNavigateToTab(shortcut.tab);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-[#00666B] text-[10px] font-bold border border-teal-200/80 transition-colors cursor-pointer"
                        >
                          <span>{shortcut.label}</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      ))}
                    </div>
                  )}

                {!isUser && msg.id !== "welcome" && (
                  <div className="mt-2.5 pt-2 border-t border-slate-100">
                    <p className="text-[9px] text-slate-500">
                      Nguồn:{" "}
                      {MOBILE_AI_SOURCE_LABELS[msg.source] ||
                        "Trợ lý thư viện"}
                      {msg.source === "ai" && msg.generatedAt
                        ? ` · ${new Date(msg.generatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                        : ""}
                    </p>
                    {msg.feedbackStatus === "sent" ? (
                      <p
                        className="mt-1 text-[10px] text-emerald-700"
                        role="status"
                      >
                        Cảm ơn bạn đã góp ý!
                      </p>
                    ) : (
                      <div className="mt-1 flex items-center gap-2">
                        <span className="text-[10px] text-slate-500">
                          Hữu ích không?
                        </span>
                        <button
                          type="button"
                          aria-label="Phản hồi hữu ích"
                          title="Câu trả lời hữu ích"
                          disabled={msg.feedbackStatus === "sending"}
                          onClick={() => handleMessageFeedback(msg, true)}
                          className="p-1 text-slate-500 hover:text-emerald-700 disabled:opacity-50 cursor-pointer"
                        >
                          <ThumbsUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label="Phản hồi chưa hữu ích"
                          title="Câu trả lời chưa hữu ích"
                          disabled={msg.feedbackStatus === "sending"}
                          onClick={() => handleMessageFeedback(msg, false)}
                          className="p-1 text-slate-500 hover:text-rose-700 disabled:opacity-50 cursor-pointer"
                        >
                          <ThumbsDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                    {msg.feedbackStatus === "error" && (
                      <p className="text-[10px] text-rose-700" role="alert">
                        Chưa gửi được phản hồi. Bạn có thể thử lại.
                      </p>
                    )}
                  </div>
                )}
              </div>
              <span className="text-[9px] text-slate-400 px-1">
                {new Date(msg.timestamp).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            </div>
          );
        })}

        {isLoading && (
          <div className="flex items-center gap-2 text-slate-500 bg-white border border-teal-100 rounded-2xl px-4 py-2.5 w-fit shadow-sm">
            <Loader2 className="w-4 h-4 text-[#00666B] animate-spin" />
            <span className="text-[11px] font-medium text-slate-600">
              Đang trả lời...
            </span>
          </div>
        )}
      </div>

      {/* Gợi ý nhanh */}
      <div className="px-3 py-2 bg-slate-50/90 border-t border-slate-100 overflow-x-auto flex gap-1.5 no-scrollbar shrink-0">
        {QUICK_SUGGESTIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => handleSendMessage(item.label.replace(/^.*? /, ""))}
            disabled={isLoading}
            className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-teal-50 border border-teal-200/80 text-[11px] font-semibold text-slate-700 hover:text-[#00666B] shrink-0 transition-colors shadow-sm disabled:opacity-50 cursor-pointer"
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Ô nhập tin nhắn */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSendMessage();
        }}
        className="p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-white border-t border-teal-100 flex items-center gap-2 select-text shrink-0"
      >
        <input
          ref={inputRef}
          type="text"
          value={inputMessage}
          onChange={(e) => setInputMessage(e.target.value)}
          placeholder="Hỏi về sách, quy định, 3 cơ sở UTH..."
          disabled={isLoading}
          className="flex-1 bg-slate-100/80 focus:bg-white border border-transparent focus:border-[#00666B] rounded-xl px-3.5 py-2.5 text-xs text-slate-900 outline-none transition-all placeholder:text-slate-400"
        />
        <button
          type="submit"
          disabled={!inputMessage.trim() || isLoading}
          className="w-10 h-10 rounded-xl bg-[#00666B] hover:bg-[#004f53] disabled:bg-slate-200 text-white disabled:text-slate-400 flex items-center justify-center transition-all shadow-sm cursor-pointer disabled:cursor-not-allowed shrink-0"
          title="Gửi câu hỏi"
          aria-label="Gửi câu hỏi"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );

  if (typeof document !== "undefined") {
    return createPortal(overlayNode, document.body);
  }
  return overlayNode;
}

function formatIsoDateVi(dateStr) {
  if (!dateStr) return "";
  const match = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return String(dateStr);
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function resolveMobileTabFromPath(pathname = "/") {
  if (
    pathname === "/books" ||
    pathname === "/catalog" ||
    pathname.startsWith("/books/")
  ) {
    return "search";
  }
  if (pathname === "/loans") return "loans";
  if (pathname === "/history") return "history";
  return "home";
}

function extractBookIdFromPath(pathname = "") {
  const match = pathname.match(/^\/books\/([^/]+)\/?$/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

const RECENTLY_VIEWED_KEY = "uth_mobile_recently_viewed";
const EMAIL_REMINDER_KEY = "uth_mobile_email_reminder";

function readEmailReminderEnabled() {
  try {
    const raw = localStorage.getItem(EMAIL_REMINDER_KEY);
    return raw === null ? true : raw === "true";
  } catch {
    return true;
  }
}

function readRecentlyViewed() {
  try {
    const raw = localStorage.getItem(RECENTLY_VIEWED_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 5) : [];
  } catch {
    return [];
  }
}

function saveRecentlyViewed(ids) {
  try {
    localStorage.setItem(RECENTLY_VIEWED_KEY, JSON.stringify(ids.slice(0, 5)));
  } catch {
    // Bỏ qua lỗi bộ nhớ trình duyệt
  }
}

export default function MobileApp({ onLogout } = {}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [studentProfile, setStudentProfile] = useState(() =>
    getStoredStudentProfile(),
  );
  const [studentQrData, setStudentQrData] = useState(null);
  const [studentQrLoading, setStudentQrLoading] = useState(false);
  const [studentQrError, setStudentQrError] = useState("");
  const [books, setBooks] = useState(mockBooks);
  const [isLoadingBooks, setIsLoadingBooks] = useState(true);
  const [booksError, setBooksError] = useState("");
  const [booksReloadTick, setBooksReloadTick] = useState(0);
  const loadStudentSummaryRef = useRef(() => {});
  const activeTab = resolveMobileTabFromPath(location.pathname);
  const routeBookId = extractBookIdFromPath(location.pathname);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [isAiOpen, setIsAiOpen] = useState(false);
  const [aiMessages, setAiMessages] = useState(() => [
    createMobileAiWelcomeMessage(),
  ]);
  const [isCatalogFilterOpen, setIsCatalogFilterOpen] = useState(false);
  const [isSubModalOpen, setIsSubModalOpen] = useState(false);
  const [isRulesModalOpen, setIsRulesModalOpen] = useState(false);
  const [emailReminderEnabled, setEmailReminderEnabled] = useState(() =>
    readEmailReminderEnabled(),
  );
  const [notificationsRead, setNotificationsRead] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const prevNotifSigRef = useRef("");
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [bookmarkedIds, setBookmarkedIds] = useState(() =>
    loadBookmarkedIds(),
  );
  const [recentlyViewedIds, setRecentlyViewedIds] = useState(() =>
    readRecentlyViewed(),
  );
  const [activeLoansCount, setActiveLoansCount] = useState(0);
  const [borrowedBookIds, setBorrowedBookIds] = useState([]);
  const borrowedBookIdSet = useMemo(
    () => new Set(borrowedBookIds.map(String)),
    [borrowedBookIds],
  );
  const [overdueCount, setOverdueCount] = useState(0);
  const [unpaidFinesTotal, setUnpaidFinesTotal] = useState(0);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("ALL");
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [selectedType, setSelectedType] = useState("ALL");
  const [selectedCampus, setSelectedCampus] = useState("ALL");
  const [sortBy, setSortBy] = useState("default");

  const resetMobileFilters = () => {
    setSearchQuery("");
    setSelectedCategory("ALL");
    setOnlyAvailable(false);
    setSelectedType("ALL");
    setSelectedCampus("ALL");
    setSortBy("default");
  };

  const [prevActiveTab, setPrevActiveTab] = useState(activeTab);
  if (prevActiveTab !== activeTab) {
    setPrevActiveTab(activeTab);
    if (activeTab !== "search") {
      resetMobileFilters();
    }
  }
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [cartItems, setCartItems] = useState(() =>
    loadCartItems([], mockBooks.slice(0, 2).map((book) => book.id)),
  );
  const [toastMessage, setToastMessage] = useState("");
  const toastTimerRef = useRef(null);
  const [fetchedRouteBook, setFetchedRouteBook] = useState(null);
  const [mobileQrOrder, setMobileQrOrder] = useState(null);
  const [pendingOrders, setPendingOrders] = useState([]);
  const latestPendingOrder = pendingOrders[0] || null;
  const [scheduleData, setScheduleData] = useState(null); // { mode: 'pickup' | 'return', items: [] }

  // Đồng bộ URL khi chuyển tab trên Mobile <-> Desktop (xóa bộ lọc khi rời Kho sách)
  const setActiveTab = (tab) => {
    const normalized = tab === "catalog" ? "search" : tab;
    if (['loans', 'history'].includes(normalized) && !hasValidAuthToken()) {
      navigate('/login', { state: { from: `/${normalized}` } });
      return;
    }
    if (normalized !== "search") {
      resetMobileFilters();
    }
    const targetPath =
      normalized === "search"
        ? "/books"
        : normalized === "loans"
          ? "/loans"
          : normalized === "history"
            ? "/history"
            : "/";
    if (location.pathname !== targetPath) {
      navigate(targetPath);
    }
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }
  };

  // Tự động cuộn lên đầu trang khi đổi route hoặc tab trên Mobile (nhấn Xem tất cả / nhóm chuyên ngành...)
  useEffect(() => {
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }
  }, [location.pathname, activeTab]);

  // Tải chi tiết sách bất đồng bộ nếu deep-link /books/:id chưa có trong danh sách local
  useEffect(() => {
    if (!routeBookId) return undefined;
    const localMatch = books.find((b) => String(b.id) === String(routeBookId));
    if (localMatch) return undefined;

    let cancelled = false;
    bookApi
      .getBookById(routeBookId)
      .then((found) => {
        if (!cancelled && found) {
          setFetchedRouteBook({ id: String(routeBookId), book: found });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [routeBookId, books]);

  const mobileDetailBook = routeBookId
    ? books.find((b) => String(b.id) === String(routeBookId)) ||
      (fetchedRouteBook?.id === String(routeBookId)
        ? fetchedRouteBook.book
        : null)
    : null;

  const effectiveScheduleData =
    scheduleData ||
    (location.pathname === "/checkout" && cartItems.length > 0
      ? { mode: "pickup", items: cartItems }
      : null);
  const hasEffectiveSchedule = Boolean(effectiveScheduleData);

  // Chuẩn hóa URL trên Mobile khớp với Desktop (<Routes> trong App.jsx)
  useEffect(() => {
    const path = location.pathname;
    if (path === "/home") {
      navigate("/", { replace: true });
      return;
    }
    if (path === "/catalog") {
      navigate("/books", { replace: true });
      return;
    }
    if (path === "/checkout" && !hasEffectiveSchedule) {
      navigate("/books", { replace: true });
      return;
    }
    const isKnownRoute =
      [
        "/",
        "/books",
        "/loans",
        "/history",
        "/checkout",
        "/profile",
        "/login",
        "/register",
      ].includes(path) || Boolean(extractBookIdFromPath(path));
    if (!isKnownRoute) {
      navigate("/", { replace: true });
    }
  }, [location.pathname, hasEffectiveSchedule, navigate]);

  const handleOpenMobileDetail = (book) => {
    if (!book?.id) return;
    setRecentlyViewedIds((prev) => {
      const next = [
        book.id,
        ...prev.filter((id) => String(id) !== String(book.id)),
      ].slice(0, 5);
      saveRecentlyViewed(next);
      return next;
    });
    if (location.pathname !== `/books/${book.id}`) {
      navigate(`/books/${book.id}`);
    }
  };

  const recentlyViewedBooks = recentlyViewedIds
    .map((id) => books.find((b) => String(b.id) === String(id)))
    .filter(Boolean);

  // Đồng bộ giỏ mượn vào localStorage dùng chung với Desktop
  useEffect(() => {
    saveCartItems(cartItems);
  }, [cartItems]);

  // Tải danh sách sách động (fallback mockBooks khi Backend offline)
  useEffect(() => {
    let cancelled = false;
    bookApi
      .getBooks({ size: 50 })
      .then((res) => {
        if (cancelled) return;
        const isFallback = Boolean(res?.isFallback || res?.isOfflineFallback);
        const list = Array.isArray(res?.content) ? res.content : [];
        setBooks(list.length > 0 ? list : isFallback ? mockBooks : []);
        setBooksError("");
        setIsLoadingBooks(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setBooksError(err?.message || "Không thể tải danh sách tài liệu.");
        setBooks(mockBooks);
        setIsLoadingBooks(false);
      });
    return () => {
      cancelled = true;
    };
  }, [booksReloadTick]);

  const handleRetryBooks = () => {
    setIsLoadingBooks(true);
    setBooksError("");
    setBooksReloadTick((prev) => prev + 1);
  };

  useRealtimeSync(
    () => {
      bookApi
        .getBooks({ size: 50 })
        .then((res) => {
          const isFallback = Boolean(res?.isFallback || res?.isOfflineFallback);
          const list = Array.isArray(res?.content) ? res.content : [];
          if (!isFallback && list.length > 0) {
            setBooks(list);
          }
        })
        .catch(() => {});
      if (hasValidAuthToken()) {
        loadStudentSummaryRef.current?.();
      }
    },
    { intervalMs: 15000 }
  );

  // Nạp mã QR thẻ sinh viên thật từ backend khi bật thẻ QR (gọi từ event handler)
  const fetchStudentCardQr = (force = false) => {
    if (!hasValidAuthToken()) {
      setStudentQrData(null);
      setStudentQrError("Chế độ ngoại tuyến — Quét mã MSSV tại quầy");
      return;
    }
    if (!force && studentQrData?.dataUri) return;
    setStudentQrLoading(true);
    setStudentQrError("");
    paymentApi
      .getMyStudentCardQr()
      .then((res) => {
        setStudentQrData(res || null);
        if (!res?.dataUri) {
          setStudentQrError("Chưa nhận được ảnh QR từ máy chủ.");
        }
      })
      .catch(() => {
        setStudentQrData(null);
        setStudentQrError(
          "Không thể tải mã QR trực tuyến — dùng mã MSSV dự phòng.",
        );
      })
      .finally(() => {
        setStudentQrLoading(false);
      });
  };

  // Tự động nạp mã QR thẻ sinh viên khi mở trang Thông tin tài khoản
  useEffect(() => {
    if (!isDrawerOpen || !hasValidAuthToken() || studentQrData?.dataUri) {
      return undefined;
    }
    let cancelled = false;
    paymentApi
      .getMyStudentCardQr()
      .then((res) => {
        if (cancelled) return;
        setStudentQrData(res || null);
        setStudentQrError(
          res?.dataUri ? "" : "Chưa nhận được ảnh QR từ máy chủ.",
        );
      })
      .catch(() => {
        if (cancelled) return;
        setStudentQrData(null);
        setStudentQrError(
          "Không thể tải mã QR trực tuyến — dùng mã MSSV dự phòng.",
        );
      });
    return () => {
      cancelled = true;
    };
  }, [isDrawerOpen, studentQrData?.dataUri]);

  // Nạp thông báo nhắc hạn trả sách động khi đã đăng nhập + lắng nghe sự kiện đồng bộ đơn & tài khoản
  useEffect(() => {
    let cancelled = false;

    const loadStudentSummary = () => {
      if (!hasValidAuthToken()) {
        setNotifications([]);
        setActiveLoansCount(0);
        setOverdueCount(0);
        setUnpaidFinesTotal(0);
        setPendingOrders([]);
        setBorrowedBookIds([]);
        return;
      }

      Promise.all([
        borrowApi.getMyLoans(),
        borrowApi.getMyFines(),
        borrowApi.getMyOrders(),
      ])
        .then(([list, finesList, ordersList]) => {
          if (cancelled) return;
          const mapped = Array.isArray(list)
            ? list.map(mapLoanFromApi).filter(Boolean)
            : [];
          const activeLoans = mapped.filter(
            (l) => l.status !== "RETURNED" && l.status !== "LOST",
          );
          const loanAlerts = activeLoans
            .filter(
              (l) =>
                l.status === "OVERDUE" ||
                l.status === "WARNING" ||
                l.status === "GRACE_24H",
            )
            .map((l) => ({
              id: `loan-${l.id}`,
              type: "warning",
              title:
                l.status === "OVERDUE"
                  ? `Quá hạn trả ${Math.abs(l.daysLeft ?? l.daysRemaining ?? 0)} ngày`
                  : l.status === "GRACE_24H"
                    ? "Đang trong thời gian ân hạn 24h"
                    : "Sách sắp đến hạn trả!",
              message:
                l.status === "GRACE_24H"
                  ? `Cuốn "${l.title || l.bookTitle}" — vui lòng trả sách hoặc gia hạn trước khi hết ân hạn.`
                  : `Cuốn "${l.title || l.bookTitle}" — bấm để xem chi tiết hoặc gia hạn trực tuyến.`,
              time: `Hạn: ${l.dueDate || "Đang cập nhật"}`,
              tab: "loans",
            }));

          const unpaidFines = Array.isArray(finesList)
            ? finesList.filter((f) => f.status === "UNPAID")
            : [];
          const totalUnpaid = unpaidFines.reduce(
            (sum, f) => sum + (Number(f.totalAmount ?? f.amount ?? 0) || 0),
            0,
          );
          setUnpaidFinesTotal(totalUnpaid);
          setOverdueCount(
            activeLoans.filter((l) => l.status === "OVERDUE").length,
          );

          // Ưu tiên cảnh báo nợ phạt BR01 lên đầu trước khi cắt tối đa 4 thông báo
          const dynamicAlerts = [];
          if (unpaidFines.length > 0) {
            dynamicAlerts.push({
              id: "unpaid-fines",
              type: "warning",
              title: `Có ${unpaidFines.length} khoản phạt chưa nộp (${totalUnpaid.toLocaleString("vi-VN")} đ)`,
              message:
                "Vui lòng kiểm tra mục Phiếu mượn hoặc thanh toán để mở khóa quyền mượn.",
              time: "Cần xử lý",
              tab: "loans",
            });
          }
          dynamicAlerts.push(...loanAlerts);
          const finalAlerts = dynamicAlerts.slice(0, 4);
          const nextSig = finalAlerts.map((n) => n.id).join("|");
          if (nextSig !== prevNotifSigRef.current) {
            prevNotifSigRef.current = nextSig;
            setNotificationsRead(false);
          }

          setNotifications(finalAlerts);

          const pendingList = Array.isArray(ordersList)
            ? ordersList.filter((o) =>
                ["NEW", "PROCESSING", "PREPARING", "READY_FOR_PICKUP"].includes(
                  o?.status,
                ),
              )
            : [];
          setActiveLoansCount(activeLoans.length);
          const activeBorrowedIds = extractActiveBorrowedBookIds(list);
          setBorrowedBookIds(activeBorrowedIds);
          if (activeBorrowedIds.length > 0) {
            const activeBorrowedSet = new Set(activeBorrowedIds.map(String));
            setCartItems((prev) => {
              const filtered = prev.filter(
                (item) =>
                  !activeBorrowedSet.has(String(item.id ?? item.bookId)),
              );
              return filtered.length === prev.length ? prev : filtered;
            });
          }
          const normalizedPending = pendingList.map((order) => {
            const details = Array.isArray(order.borrowDetails)
              ? order.borrowDetails
              : [];
            const orderBooks = Array.isArray(order.books)
              ? order.books
              : details.map((d) => ({
                  title: d.book?.title || d.title || "Giáo trình UTH",
                  code: d.book?.documentCode || d.book?.code || "UTH",
                }));
            const code = order.orderCode || order.code || `DH-UTH-${order.id}`;
            const campusCode =
              normalizeCampusCode(
                order.pickupCampus || order.campus || order.note,
              ) || "CS1";
            const campusInfo = getCampusInfo(campusCode);
            const rawPickupDate = order.pickupDate
              ? String(order.pickupDate).slice(0, 10)
              : "";
            return {
              mode: "pickup",
              orderId: order.id,
              orderCode: code,
              code,
              pickupCampus: campusCode,
              pickupCampusLabel: campusInfo.fullName,
              campus: campusInfo.fullName,
              pickupDate: rawPickupDate
                ? formatIsoDateVi(rawPickupDate)
                : "Trong vòng 48h",
              books: orderBooks,
              status: order.status,
              qrCodeBase64: order.qrCodeBase64 || null,
            };
          });
          setPendingOrders(normalizedPending);
        })
        .catch(() => {
          if (cancelled) return;
          setNotifications([
            {
              id: "student-data-unavailable",
              type: "warning",
              title: "Không thể cập nhật dữ liệu tài khoản",
              message:
                "Hồ sơ mượn, đơn đặt và tiền phạt chưa xác minh được. Vui lòng thử lại sau.",
              time: "Dữ liệu chưa khả dụng",
              tab: "loans",
            },
          ]);
        });
    };

    const syncAuthAndSummary = () => {
      setStudentProfile(getStoredStudentProfile());
      setBookmarkedIds(loadBookmarkedIds());
      setStudentQrData(null);
      loadStudentSummaryRef.current = loadStudentSummary;
    loadStudentSummary();
    };
    const syncBookmarksOnly = () => {
      setBookmarkedIds(loadBookmarkedIds());
    };

    loadStudentSummaryRef.current = loadStudentSummary;
    loadStudentSummary();
    window.addEventListener("uth-orders-changed", loadStudentSummary);
    window.addEventListener("uth-auth-changed", syncAuthAndSummary);
    window.addEventListener("uth-bookmarks-changed", syncBookmarksOnly);

    return () => {
      cancelled = true;
      window.removeEventListener("uth-orders-changed", loadStudentSummary);
      window.removeEventListener("uth-auth-changed", syncAuthAndSummary);
      window.removeEventListener("uth-bookmarks-changed", syncBookmarksOnly);
    };
  }, []);

  // Khóa cuộn nền & đóng nhanh các Sheet / Ngăn kéo / Modal bằng phím Escape
  useEffect(() => {
    const hasOverlay =
      (isDrawerOpen && location.pathname !== "/profile") ||
      isNotifOpen ||
      isRulesModalOpen;
    if (!hasOverlay) return undefined;

    const prevOverflow =
      typeof document !== "undefined" ? document.body.style.overflow : "";
    if (typeof document !== "undefined") {
      document.body.style.overflow = "hidden";
    }

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        setIsDrawerOpen(false);
        setIsNotifOpen(false);
        setIsRulesModalOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      if (typeof document !== "undefined") {
        document.body.style.overflow = prevOverflow;
      }
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isDrawerOpen, isNotifOpen, isRulesModalOpen, location.pathname]);

  // Đồng bộ hồ sơ sinh viên thật qua authApi.getMe() nếu có JWT hợp lệ
  useEffect(() => {
    if (!hasValidAuthToken()) return undefined;

    let cancelled = false;
    authApi
      .getMe()
      .then(() => {
        if (!cancelled) {
          setStudentProfile(getStoredStudentProfile());
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showMobileToast = (msg) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMessage(""), 2500);
  };

  // Theo dõi trạng thái mạng (Offline / Online) trên thiết bị di động
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleOffline = () => setIsOnline(false);
    const handleOnline = () => {
      setIsOnline(true);
      setToastMessage("Đã khôi phục kết nối mạng!");
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => setToastMessage(""), 2500);
    };
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  // Hiện nút Lên đầu trang (Back-to-Top) khi cuộn xuống > 280px
  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleScroll = () => {
      setShowBackToTop(window.scrollY > 280);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const handleRemoveBookmark = (bookId) => {
    const next = bookmarkedIds.filter((id) => String(id) !== String(bookId));
    setBookmarkedIds(next);
    saveBookmarkedIds(next);
    showMobileToast("Đã bỏ lưu tài liệu khỏi danh mục quan tâm.");
  };

  const bookmarkedIdSet = new Set(bookmarkedIds.map(String));
  const savedBooks = books.filter((b) => bookmarkedIdSet.has(String(b.id)));

  const handleShareSavedBooks = async () => {
    if (savedBooks.length === 0) return;
    const summaryText =
      `Danh sách giáo trình UTH quan tâm (${savedBooks.length} cuốn):\n` +
      savedBooks
        .map(
          (b, idx) => `${idx + 1}. ${b.title}${b.code ? ` [${b.code}]` : ""}`,
        )
        .join("\n");

    if (
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function"
    ) {
      try {
        await navigator.share({
          title: "Danh sách sách quan tâm - Thư viện UTH",
          text: summaryText,
        });
        return;
      } catch {
        // Fallback sang clipboard nếu người dùng đóng bảng chia sẻ
      }
    }
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(summaryText).catch(() => {});
    }
    showMobileToast(
      `Đã sao chép danh sách ${savedBooks.length} sách quan tâm!`,
    );
  };

  const handleAddToCart = (book) => {
    if (!book) return;
    if (!hasValidAuthToken()) {
      navigate('/login', { state: { from: '/checkout' } });
      return;
    }
    const rawId = book.bookId ?? book.id;
    const numericIdStr =
      rawId !== undefined && rawId !== null && /^\d+$/.test(String(rawId))
        ? String(rawId)
        : "";
    const bookDocCode = book.documentCode || book.code || "";
    const normalizedTitle = book.title
      ? String(book.title).trim().toLowerCase()
      : "";

    const catalogMatch = books.find(
      (b) =>
        (numericIdStr && String(b.id) === numericIdStr) ||
        (bookDocCode &&
          (b.documentCode === bookDocCode || b.code === bookDocCode)) ||
        (normalizedTitle &&
          String(b.title || "")
            .trim()
            .toLowerCase() === normalizedTitle),
    );

    if (!catalogMatch && !numericIdStr) {
      setSearchQuery(book.title || "");
      setActiveTab("search");
      showMobileToast(
        `Đang tìm "${book.title || "tài liệu"}" trong kho sách UTH...`,
      );
      return;
    }

    const normalizedBook = catalogMatch || book;
    const bookIdKey = String(normalizedBook.id ?? normalizedBook.bookId ?? "");

    if (bookIdKey && borrowedBookIdSet.has(bookIdKey)) {
      showMobileToast(
        `Bạn hiện đang mượn hoặc đã đặt giữ cuốn "${normalizedBook.title}" — không thể thêm vào giỏ!`,
      );
      return;
    }

    if (
      normalizedBook.availableQuantity !== undefined &&
      Number(normalizedBook.availableQuantity) <= 0
    ) {
      showMobileToast(
        "Tài liệu này hiện đã tạm hết bản sao tại các cơ sở UTH.",
      );
      return;
    }

    if (
      cartItems.some(
        (item) =>
          String(item.id ?? item.bookId ?? "") === bookIdKey ||
          (normalizedBook.code && item.code === normalizedBook.code),
      )
    ) {
      showMobileToast(`"${normalizedBook.title}" đã có sẵn trong giỏ sách!`);
      return;
    }
    if (cartItems.length >= MAX_BOOKS_PER_STUDENT) {
      showMobileToast(
        `Giỏ mượn đã đạt tối đa ${MAX_BOOKS_PER_STUDENT} cuốn theo quy định UTH.`,
      );
      return;
    }
    const nextCartLength = cartItems.length + 1;
    setCartItems((prev) => [...prev, normalizedBook]);
    if (activeLoansCount + nextCartLength > MAX_BOOKS_PER_STUDENT) {
      showMobileToast(
        `Đã thêm "${normalizedBook.title}". Lưu ý: đang mượn ${activeLoansCount} + giỏ ${nextCartLength} vượt hạn mức ${MAX_BOOKS_PER_STUDENT} cuốn — mở giỏ để chọn bớt sách!`,
      );
    } else {
      showMobileToast(`Đã thêm "${normalizedBook.title}" vào giỏ sách!`);
    }
  };

  const handleAddBatchToCart = (batchBooks = [], comboTitle = "") => {
    if (!Array.isArray(batchBooks) || batchBooks.length === 0) return;
    const remainingSlots = Math.max(
      0,
      MAX_BOOKS_PER_STUDENT - activeLoansCount - cartItems.length,
    );
    if (remainingSlots === 0) {
      showMobileToast(
        activeLoansCount > 0
          ? `Đã đạt giới hạn 20 cuốn (đang mượn ${activeLoansCount} + giỏ ${cartItems.length}) theo quy định UTH.`
          : "Giỏ mượn đã đạt tối đa 20 cuốn theo quy định UTH.",
      );
      return;
    }
    const newItems = batchBooks
      .map(
        (b) =>
          books.find(
            (item) =>
              String(item.id) === String(b.id) ||
              (b.code && item.code === b.code),
          ) || b,
      )
      .filter(
        (b) =>
          b &&
          (b.availableQuantity === undefined ||
            Number(b.availableQuantity) > 0) &&
          !borrowedBookIdSet.has(String(b.id ?? b.bookId)) &&
          !cartItems.some(
            (item) =>
              String(item.id) === String(b.id) ||
              (b.code && item.code === b.code),
          ),
      );
    if (newItems.length === 0) {
      showMobileToast(
        `Các sách trong ${comboTitle || "combo"} đều đang mượn, hết sách hoặc đã có sẵn trong giỏ!`,
      );
      return;
    }
    const added = newItems.slice(0, remainingSlots);
    setCartItems((prev) => [...prev, ...added]);
    const cappedNote =
      newItems.length > remainingSlots ? " (đạt trần 20 cuốn)" : "";
    showMobileToast(
      `Đã thêm ${added.length} cuốn từ ${comboTitle || "combo học phần"} vào giỏ mượn${cappedNote}!`,
    );
  };

  const handleRemoveCartItem = (id) => {
    setCartItems((prev) =>
      prev.filter((item) => String(item.id) !== String(id)),
    );
  };

  const handleRemoveFromCartWithToast = (bookOrId) => {
    if (!bookOrId) return;
    const targetId = typeof bookOrId === "object" ? bookOrId.id : bookOrId;
    const targetCode = typeof bookOrId === "object" ? bookOrId.code : null;
    const matched = cartItems.find(
      (item) =>
        String(item.id) === String(targetId) ||
        (targetCode && item.code === targetCode),
    );
    setCartItems((prev) =>
      prev.filter(
        (item) =>
          String(item.id) !== String(targetId) &&
          (!targetCode || item.code !== targetCode),
      ),
    );
    if (matched) {
      showMobileToast(`Đã hủy chọn "${matched.title}" khỏi giỏ mượn.`);
    }
  };

  const handleClearCart = () => {
    setCartItems([]);
    showMobileToast("Đã làm trống giỏ mượn giáo trình.");
  };

  const handleMobileCheckoutSuccess = (newOrder) => {
    const borrowedIds = Array.isArray(newOrder?.books)
      ? new Set(newOrder.books.map((b) => String(b.id ?? b.bookId)))
      : null;
    if (borrowedIds && borrowedIds.size > 0) {
      setCartItems((prev) =>
        prev.filter((item) => !borrowedIds.has(String(item.id))),
      );
    } else {
      setCartItems([]);
    }
    setIsCartOpen(false);
    setMobileQrOrder(newOrder);
    if (newOrder) {
      setPendingOrders((prev) => [{ mode: "pickup", ...newOrder }, ...prev]);
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("uth-orders-changed"));
    }
    const orderCodeText = newOrder?.code || newOrder?.orderCode || "";
    showMobileToast(
      orderCodeText
        ? `Đặt mượn thành công! Mã đơn: ${orderCodeText}`
        : "Đặt mượn thành công!",
    );
  };

  const isErrorToast =
    /(lỗi|không thể|chặn|khóa|vui lòng|vượt|bắt buộc|sai|hết|quá hạn|đã có sẵn)/i.test(
      toastMessage,
    );
  const toastNode = toastMessage ? (
    <div
      role={isErrorToast ? "alert" : "status"}
      aria-live="polite"
      className={`fixed top-16 left-4 right-4 z-[110] bg-slate-900/95 text-white px-4 py-2.5 rounded-xl shadow-xl flex items-center gap-2 text-xs font-semibold max-w-sm mx-auto ${
        isErrorToast ? "border border-rose-500/50" : ""
      }`}
    >
      {isErrorToast ? (
        <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
      ) : (
        <Check className="w-4 h-4 text-emerald-400 shrink-0" />
      )}
      <span>{toastMessage}</span>
    </div>
  ) : null;

  const aiOverlayNode = (
    <MobileAiFullscreenView
      isOpen={isAiOpen}
      onClose={() => setIsAiOpen(false)}
      messages={aiMessages}
      setMessages={setAiMessages}
      onNavigateToBook={(bookId) => {
        const book = books.find((b) => String(b.id) === String(bookId));
        if (book) {
          handleOpenMobileDetail(book);
        } else {
          navigate(`/books/${bookId}`);
        }
      }}
      onNavigateToTab={(tab) => {
        if (tab === "checkout") {
          if (cartItems.length > 0) {
            setScheduleData({ mode: "pickup", items: cartItems });
          } else {
            setIsCartOpen(true);
          }
          window.scrollTo({ top: 0, behavior: "smooth" });
          return;
        }
        setActiveTab(
          tab === "catalog" ? "search" : tab === "home" ? "home" : tab,
        );
        window.scrollTo({ top: 0, behavior: "smooth" });
      }}
    />
  );

  if (location.pathname === "/profile") {
    const tabParam = new URLSearchParams(location.search).get("tab") || "card";
    const fromAccountDrawer = Boolean(location.state?.fromAccountDrawer);
    const isPasswordOnly = fromAccountDrawer || tabParam === "password";
    const handleProfileBack = () => {
      if (fromAccountDrawer) {
        const returnPath = location.state?.returnPath || "/";
        setIsDrawerOpen(true);
        navigate(returnPath);
      } else {
        navigate("/");
      }
    };

    return (
      <div className="min-h-screen bg-[#f4f8f7] pb-24">
        <header className="sticky top-0 z-30 h-14 bg-[#00666b] text-white px-3 sm:px-6 flex items-center justify-between gap-2 shadow-md">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={handleProfileBack}
              className="p-1.5 rounded-xl hover:bg-white/10 active:bg-white/20 text-white cursor-pointer transition-colors"
              aria-label="Quay lại"
              title="Quay lại"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <span className="text-sm font-bold text-white truncate">
              {isPasswordOnly ? "Đổi mật khẩu" : "Tài khoản sinh viên UTH"}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setIsAiOpen(true)}
            className="h-9 px-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs inline-flex items-center justify-center gap-1 shadow-sm active:scale-95 transition-all cursor-pointer shrink-0"
            aria-label="Mở Trợ lý AI"
            title="Trợ lý ảo AI Thư viện UTH"
          >
            <Bot className="w-4 h-4 shrink-0" />
            <span>AI</span>
          </button>
        </header>
        <div className="p-4">
          <UserProfilePage
            initialTab={isPasswordOnly ? "password" : tabParam}
            passwordOnly={isPasswordOnly}
            onShowToast={showMobileToast}
            onBack={handleProfileBack}
            onAddToCart={handleAddToCart}
            onViewDetail={handleOpenMobileDetail}
            cartItems={cartItems}
            borrowedBookIds={borrowedBookIds}
          />
        </div>
        {aiOverlayNode}
        {toastNode}
      </div>
    );
  }

  // Ưu tiên màn hình đặt lịch (kể cả khi mở từ CartDrawerMobile bên trong /books/:id)
  if (effectiveScheduleData) {
    return (
      <div className="min-h-screen bg-[#f4f8f7]">
        <CheckoutSchedulePage
          cartItems={effectiveScheduleData.items}
          mode={effectiveScheduleData.mode}
          activeBorrowCount={activeLoansCount}
          onBack={() => {
            setScheduleData(null);
            if (location.pathname === "/checkout") {
              navigate("/books");
            }
          }}
          onOpenAi={() => setIsAiOpen(true)}
          onConfirm={(order) => {
            if (effectiveScheduleData.mode === "pickup") {
              const borrowedIds = Array.isArray(order?.books)
                ? new Set(order.books.map((b) => String(b.id ?? b.bookId)))
                : null;
              if (borrowedIds && borrowedIds.size > 0) {
                setCartItems((prev) =>
                  prev.filter((item) => !borrowedIds.has(String(item.id))),
                );
              } else {
                setCartItems([]);
              }
              if (order) {
                setPendingOrders((prev) => [
                  { mode: "pickup", ...order },
                  ...prev,
                ]);
              }
            }
            if (typeof window !== "undefined") {
              window.dispatchEvent(new Event("uth-orders-changed"));
            }
            const codeText = order?.code || order?.orderCode || "";
            showMobileToast(
              codeText
                ? `Đặt lịch thành công! Mã: ${codeText}`
                : "Đặt lịch thành công!",
            );
            // Giữ nguyên màn hình xác nhận (confirmedOrder kèm QR & nút .ics)
            // cho tới khi người dùng bấm Quay lại danh sách (onBack).
          }}
          onShowToast={showMobileToast}
        />
        {aiOverlayNode}
        {toastNode}
      </div>
    );
  }

  if (mobileDetailBook) {
    return (
      <div className="min-h-screen bg-[#f4f8f7]">
        <BookDetailPageMobile
          book={mobileDetailBook}
          onBack={() => {
            navigate("/books");
          }}
          onGoHome={() => {
            setIsCartOpen(false);
            setActiveTab("home");
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
          onAddToCart={handleAddToCart}
          onRemoveFromCart={handleRemoveFromCartWithToast}
          isInCart={cartItems.some(
            (item) => String(item.id) === String(mobileDetailBook.id),
          )}
          isAlreadyBorrowed={borrowedBookIdSet.has(
            String(mobileDetailBook.id ?? mobileDetailBook.bookId),
          )}
          borrowedBookIds={borrowedBookIds}
          onOpenCart={() => setIsCartOpen(true)}
          onOpenAi={() => {
            setIsCartOpen(false);
            setIsAiOpen(true);
          }}
          allBooks={books}
          cartItems={cartItems}
          onSelectBook={handleOpenMobileDetail}
          cartCount={cartItems.length}
          hideFloatingActions={isCartOpen || Boolean(mobileQrOrder) || isAiOpen}
          onShowToast={showMobileToast}
          activeLoansCount={activeLoansCount}
        />
        <CartDrawerMobile
          isOpen={isCartOpen}
          onClose={() => setIsCartOpen(false)}
          cartItems={cartItems}
          activeBorrowCount={activeLoansCount}
          borrowedBookIds={borrowedBookIds}
          onRemoveItem={handleRemoveCartItem}
          onAddItem={handleAddToCart}
          onClearCart={handleClearCart}
          allBooks={books}
          onSelectBook={handleOpenMobileDetail}
          onBrowseCatalog={() => {
            setActiveTab("search");
          }}
          onCheckoutSuccess={handleMobileCheckoutSuccess}
          onShowToast={showMobileToast}
          onOpenSchedulePage={(items) => {
            if (!hasValidAuthToken()) {
              navigate('/login', { state: { from: '/checkout' } });
              return;
            }
            setIsCartOpen(false);
            setScheduleData({ mode: "pickup", items });
          }}
        />
        <ReturnQrModal
          isOpen={Boolean(mobileQrOrder)}
          onClose={() => setMobileQrOrder(null)}
          order={mobileQrOrder}
        />
        {aiOverlayNode}
        {toastNode}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f4f8f7] flex flex-col justify-between text-slate-800">
      <header className="sticky top-0 z-30 h-14 bg-[#00666b] text-white px-3 sm:px-6 md:px-8 flex items-center justify-between shadow-md">
        {/* Vùng logo góc trái: bấm để quay về Trang chủ từ bất kỳ tab nào */}
        <button
          type="button"
          onClick={() => {
            setActiveTab("home");
            setIsDrawerOpen(false);
            setIsCartOpen(false);
            setIsNotifOpen(false);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
          className="flex items-center gap-2.5 text-left cursor-pointer rounded-xl -m-1 p-1 hover:bg-white/10 active:scale-95 transition-all"
          aria-label="Về trang chủ"
          title="Về trang chủ"
        >
          <div className="w-8 h-8 rounded-xl bg-white/10 border border-white/20 flex items-center justify-center text-lg shadow-inner">
            <BookOpen className="w-4 h-4 text-white" />
          </div>
          <h1 className="text-sm font-bold leading-tight flex items-center gap-1.5 whitespace-nowrap shrink-0">
            Thư viện{" "}
            <span className="text-[10px] text-teal-200 px-1 py-0.5 bg-white/15 rounded">
              UTH
            </span>
          </h1>
        </button>

        <div className="flex items-center gap-1.5">
          {/* Nút Trợ lý AI riêng biệt mở toàn màn hình */}
          <button
            type="button"
            onClick={() => {
              setIsAiOpen(true);
              setIsDrawerOpen(false);
              setIsNotifOpen(false);
              setIsCartOpen(false);
            }}
            className="h-9 px-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-black text-xs inline-flex items-center justify-center gap-1 shadow-sm active:scale-95 transition-all cursor-pointer shrink-0"
            aria-label="Mở Trợ lý AI"
            title="Trợ lý ảo AI Thư viện UTH"
          >
            <Bot className="w-4 h-4 shrink-0" />
            <span>AI</span>
          </button>

          {/* Nút Chuông Thông Báo (Đồng bộ NavbarPC TV3) */}
          <button
            type="button"
            onClick={() => {
              setIsNotifOpen((prev) => !prev);
              setIsDrawerOpen(false);
              setIsCartOpen(false);
            }}
            className={`relative w-9 h-9 rounded-xl flex items-center justify-center transition-all duration-200 cursor-pointer border ${
              isNotifOpen
                ? "bg-white text-[#00666b] border-white shadow-md scale-95"
                : "bg-white/10 hover:bg-white/20 text-white border-white/20"
            }`}
            aria-label="Thông báo thư viện"
            title="Thông báo nhắc hạn & đơn mượn"
          >
            <Bell className="w-4 h-4" />
            {!notificationsRead && notifications.length > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 bg-rose-500 text-white text-[9px] font-bold rounded-full flex items-center justify-center shadow">
                {notifications.length}
              </span>
            )}
          </button>

          {/* VỊ TRÍ 2 TỪ PHẢI: Nút giỏ sách mượn */}
          <button
            type="button"
            onClick={() => {
              setIsCartOpen(true);
              setIsDrawerOpen(false);
              setIsNotifOpen(false);
            }}
            className="relative p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
            aria-label="Giỏ mượn sách"
            title="Giỏ mượn sách"
          >
            <ShoppingBag className="w-4 h-4 text-white stroke-[2]" />
            {cartItems.length > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] bg-amber-400 text-slate-900 text-[9px] font-bold rounded-full flex items-center justify-center shadow">
                {cartItems.length}
              </span>
            )}
          </button>

          {/* VỊ TRÍ 1 TỪ PHẢI (ngoài cùng): Avatar User – Mở thông tin tài khoản & đăng xuất */}
          <button
            type="button"
            onClick={() => {
              if (!hasValidAuthToken()) {
                navigate('/login');
                return;
              }
              setBookmarkedIds(loadBookmarkedIds());
              setIsDrawerOpen((prev) => !prev);
              setIsNotifOpen(false);
            }}
            className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold transition-all cursor-pointer border ${
              isDrawerOpen
                ? "bg-white text-[#00666b] border-white ring-2 ring-white/50 shadow-md"
                : "bg-teal-800 border-teal-300/40 text-teal-100 hover:ring-2 hover:ring-white shadow-sm"
            }`}
            title="Tài khoản sinh viên & Đăng xuất"
            aria-label="Tài khoản sinh viên"
          >
            {studentProfile.initials}
          </button>
        </div>
      </header>

      {/* Thanh cảnh báo chế độ Ngoại tuyến (Offline) trên thiết bị di động */}
      {!isOnline && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 flex items-center justify-center gap-2 text-[11px] font-semibold text-amber-800">
          <WifiOff className="w-3.5 h-3.5 text-amber-600 shrink-0" />
          <span>
            Đang ở chế độ ngoại tuyến — Dữ liệu hiển thị từ bộ nhớ dự phòng an
            toàn.
          </span>
        </div>
      )}

      {/* TAB TRANG CHỦ: SỬ DỤNG HOMEPAGE CHUẨN RESPONSIVE ĐỒNG BỘ TV3 PC */}
      {activeTab === "home" && (
        <HomePage
          onAddToCart={handleAddToCart}
          onRemoveFromCart={handleRemoveFromCartWithToast}
          onAddBatchToCart={handleAddBatchToCart}
          onViewDetail={handleOpenMobileDetail}
          cartItems={cartItems}
          borrowedBookIds={borrowedBookIds}
          onClearCart={handleClearCart}
          onOpenCart={() => setIsCartOpen(true)}
          recentlyViewedBooks={recentlyViewedBooks}
          onNavigateTab={setActiveTab}
          onQuickSearch={(kw) => {
            setSearchQuery(kw);
            setActiveTab("search");
          }}
          onSelectCategory={(catId) => {
            setSelectedCategory(catId);
            setActiveTab("search");
          }}
          onSelectCampus={(campusCode) => {
            setSelectedCampus(campusCode);
            setActiveTab("search");
          }}
          preloadedBooks={books}
          isLoadingBooks={isLoadingBooks}
          booksError={booksError}
          onRetryBooks={handleRetryBooks}
          onShowToast={showMobileToast}
          studentInfo={studentProfile}
        />
      )}

      {/* CÁC TAB KHÁC: GIAO DIỆN CO GIÃN TỰ ĐỘNG THEO TABLET VÀ MOBILE */}
      {activeTab !== "home" && (
        <main className="flex-1 p-3.5 sm:p-6 max-w-md sm:max-w-2xl md:max-w-4xl mx-auto w-full pb-24 space-y-3.5">
          {activeTab === "search" && (
            <BookListPageMobile
              preloadedBooks={books}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              selectedCategory={selectedCategory}
              onSelectCategory={setSelectedCategory}
              onlyAvailable={onlyAvailable}
              onToggleOnlyAvailable={setOnlyAvailable}
              selectedType={selectedType}
              onSelectType={setSelectedType}
              selectedCampus={selectedCampus}
              onSelectCampus={setSelectedCampus}
              sortBy={sortBy}
              onChangeSortBy={setSortBy}
              onAddToCart={handleAddToCart}
              onRemoveFromCart={handleRemoveFromCartWithToast}
              onClearCart={handleClearCart}
              onOpenCart={() => setIsCartOpen(true)}
              onViewDetail={handleOpenMobileDetail}
              cartItems={cartItems}
              borrowedBookIds={borrowedBookIds}
              onNavigateTab={setActiveTab}
              onFilterOpenChange={setIsCatalogFilterOpen}
              isLoadingBooks={isLoadingBooks}
              booksError={booksError}
              onRetryBooks={handleRetryBooks}
              onShowToast={showMobileToast}
            />
          )}

          {activeTab === "loans" && (
            <LoansCardListMobile
              onOpenQrModal={(order) => setMobileQrOrder(order)}
              onShowToast={showMobileToast}
              onOpenScheduleReturn={(books) =>
                setScheduleData({ mode: "return", items: books })
              }
              onModalOpenChange={setIsSubModalOpen}
            />
          )}

          {activeTab === "history" && (
            <LoanHistoryPage
              onBorrowAgain={handleAddToCart}
              onShowToast={showMobileToast}
              onModalOpenChange={setIsSubModalOpen}
              onNavigateLoans={() => {
                setActiveTab("loans");
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
            />
          )}
        </main>
      )}

      {/* ============================================================
          FOOTER – THÔNG TIN LIÊN HỆ & BẢN QUYỀN THƯ VIỆN UTH
      ============================================================ */}
      {activeTab === "home" && (
        <footer className="bg-[#00444a] text-white mt-2 pb-24">
          {/* Dải màu phân cách */}
          <div className="h-1 bg-gradient-to-r from-teal-400 via-emerald-400 to-teal-500" />

          <div className="max-w-lg mx-auto px-4 pt-6 space-y-5">
            {/* Logo + Mô tả */}
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-white/10 border border-white/20 flex items-center justify-center shrink-0">
                <BookOpen className="w-5 h-5 text-teal-300" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white leading-tight">
                  Thư viện Đại học Giao thông Vận tải TP.HCM
                </h3>
                <p className="text-teal-300/80 text-[11px] mt-0.5 leading-relaxed">
                  Hệ thống mượn trả sách trực tuyến · Pick &amp; Go nhận sách
                  &lt; 30 giây
                </p>
              </div>
            </div>

            {/* Lưới liên kết + liên hệ */}
            <div className="grid grid-cols-2 gap-4">
              {/* Cột: Điều hướng */}
              <div>
                <p className="text-[10px] font-bold text-teal-400 uppercase tracking-wider mb-2">
                  Điều hướng
                </p>
                <ul className="space-y-1.5">
                  {[
                    { label: "Trang chủ", tab: "home" },
                    { label: "Kho sách", tab: "search" },
                    { label: "Phiếu mượn", tab: "loans" },
                    { label: "Lịch sử mượn", tab: "history" },
                  ].map((link) => (
                    <li key={link.tab}>
                      <button
                        type="button"
                        onClick={() => setActiveTab(link.tab)}
                        className="text-[12px] text-teal-100/70 hover:text-white transition-colors cursor-pointer text-left"
                      >
                        {link.label}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Cột: Liên hệ */}
              <div>
                <p className="text-[10px] font-bold text-teal-400 uppercase tracking-wider mb-2">
                  Liên hệ
                </p>
                <ul className="space-y-2">
                  <li className="flex items-start gap-1.5">
                    <MapPin className="w-3 h-3 text-teal-400 mt-0.5 shrink-0" />
                    <span className="text-[11px] text-teal-100/70 leading-tight">
                      Số 2, Võ Oanh, Bình Thạnh, TP.HCM
                    </span>
                  </li>
                  <li className="flex items-center gap-1.5">
                    <Phone className="w-3 h-3 text-teal-400 shrink-0" />
                    <span className="text-[11px] text-teal-100/70">
                      (028) 3899 2862
                    </span>
                  </li>
                  <li className="flex items-center gap-1.5">
                    <Headphones className="w-3 h-3 text-teal-400 shrink-0" />
                    <span className="text-[11px] text-teal-100/70">
                      thuvienuth@gmail.com
                    </span>
                  </li>
                </ul>
              </div>
            </div>

            {/* Quy tắc nhanh */}
            <div className="bg-white/5 border border-white/10 rounded-2xl p-3 space-y-1.5">
              <p className="text-[10px] font-bold text-teal-400 uppercase tracking-wider">
                Quy định nhanh
              </p>
              <div className="grid grid-cols-2 gap-1.5 text-[11px] text-teal-100/70">
                <span>
                  📚 Tối đa <strong className="text-white">20 cuốn</strong>/lần
                </span>
                <span>
                  ⏱ Mượn tối đa <strong className="text-white">45 ngày</strong>
                </span>
                <span>
                  🔄 Gia hạn <strong className="text-white">1 lần</strong> (+45
                  ngày)
                </span>
                <span>
                  💰 Phạt <strong className="text-white">5.000đ</strong>
                  /ngày/cuốn
                </span>
              </div>
            </div>

            {/* Phân cách + Bản quyền */}
            <div className="border-t border-white/10 pt-4 flex items-center justify-between">
              <span className="text-[10px] text-teal-100/40">
                © 2026 Thư viện UTH · v1.0.0
              </span>
              <span className="text-[10px] text-teal-100/40">
                Đồ án HKDN · Nhóm 6 TV
              </span>
            </div>
          </div>
        </footer>
      )}

      {/* ============================================================
          2. THÔNG TIN TÀI KHOẢN TOÀN MÀN HÌNH (Khi ấn Avatar User)
      ============================================================ */}
      {isDrawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Thông tin tài khoản"
          className="fixed inset-0 z-[70] h-[100dvh] w-full bg-[#f4f8f7] flex flex-col overflow-hidden"
        >
          {/* Header cố định trên cùng */}
          <div className="bg-white border-b border-slate-200 px-4 py-3.5 pt-[max(0.875rem,env(safe-area-inset-top))] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#00666b]" />
              <h2 className="text-base font-bold text-slate-800">
                Thông tin tài khoản
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setIsDrawerOpen(false)}
              className="w-9 h-9 rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200 flex items-center justify-center transition-all cursor-pointer"
              aria-label="Đóng"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Thân trang cuộn toàn chiều cao */}
          <div className="flex-1 overflow-y-auto px-4 py-4 pb-[max(2rem,env(safe-area-inset-bottom))] space-y-4 max-w-2xl w-full mx-auto">
            {/* Card Thẻ Sinh Viên UTH */}
            <div className="p-4 bg-gradient-to-br from-[#00666b] via-teal-700 to-teal-800 text-white rounded-2xl shadow-sm relative overflow-hidden space-y-3.5">
              <div className="absolute -right-6 -bottom-6 w-24 h-24 rounded-full bg-white/5 pointer-events-none" />

              {/* Avatar + Tên sinh viên căn giữa cùng hàng */}
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-2xl bg-white/20 border-2 border-white/30 text-white flex items-center justify-center font-bold text-lg shadow-inner shrink-0">
                  {studentProfile.initials}
                </div>
                <h3 className="text-base font-bold text-white truncate min-w-0">
                  {studentProfile.fullName}
                </h3>
              </div>

              {/* Khối Mã QR Thẻ Sinh Viên luôn hiển thị sẵn */}
              <div className="p-3.5 rounded-xl bg-white text-slate-900 flex items-center justify-between gap-3 shadow-sm">
                <div className="flex items-center gap-3 min-w-0">
                  {studentQrLoading ? (
                    <div className="w-24 h-24 rounded-xl bg-[#f4f8f7] border border-teal-200 flex items-center justify-center shrink-0">
                      <Loader2 className="w-7 h-7 text-[#00666b] animate-spin" />
                    </div>
                  ) : studentQrData?.dataUri ? (
                    <img
                      src={studentQrData.dataUri}
                      alt={`Mã QR thẻ sinh viên ${studentQrData?.studentCode || studentProfile.studentId}`}
                      className="w-24 h-24 rounded-xl border border-teal-200 bg-white p-1 object-contain shrink-0"
                    />
                  ) : (
                    <div className="w-24 h-24 rounded-xl bg-[#f4f8f7] border border-teal-200 flex items-center justify-center shrink-0">
                      <QrCode className="w-11 h-11 text-[#00666b]" />
                    </div>
                  )}
                  <div className="min-w-0 space-y-0.5">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#00666b] block">
                      Thẻ Thư Viện Số UTH
                    </span>
                    <strong className="font-mono text-sm font-black text-slate-900 block truncate tabular-nums">
                      {studentQrData?.studentCode ||
                        studentQrData?.studentId ||
                        studentProfile.studentId ||
                        "—"}
                    </strong>
                    <span className="text-[10.5px] text-slate-500 block leading-snug">
                      {studentQrLoading
                        ? "Đang tạo mã QR thẻ sinh viên..."
                        : studentQrError ||
                          "Quét tại cổng thư viện & quầy Pick & Go"}
                    </span>
                  </div>
                </div>
                <div className="flex flex-col items-center gap-1.5 shrink-0">
                  {hasValidAuthToken() && (
                    <button
                      type="button"
                      onClick={() => fetchStudentCardQr(true)}
                      disabled={studentQrLoading}
                      aria-label="Làm mới mã QR thẻ sinh viên"
                      title="Làm mới mã QR"
                      className="p-2 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-4 h-4 ${studentQrLoading ? "animate-spin" : ""}`}
                      />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const code =
                        studentQrData?.studentCode ||
                        studentQrData?.studentId ||
                        studentProfile.studentId;
                      if (!code) return;
                      navigator.clipboard?.writeText(code).catch(() => {});
                      showMobileToast(`Đã sao chép MSSV: ${code}`);
                    }}
                    aria-label="Sao chép MSSV"
                    title="Sao chép MSSV"
                    className="p-2 rounded-lg bg-teal-50 hover:bg-teal-100 text-[#00666b] border border-teal-200 shrink-0 cursor-pointer"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {latestPendingOrder && (
                <button
                  type="button"
                  onClick={() => {
                    setIsDrawerOpen(false);
                    setMobileQrOrder({ mode: "pickup", ...latestPendingOrder });
                  }}
                  className="w-full px-3 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold flex items-center justify-between gap-2 shadow-sm active:scale-[0.99] transition-all cursor-pointer"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <QrCode className="w-4 h-4 shrink-0" />
                    <span className="truncate">
                      Mở QR đơn chờ nhận (
                      {latestPendingOrder.orderCode || latestPendingOrder.code})
                    </span>
                  </span>
                  <ChevronRight className="w-4 h-4 shrink-0" />
                </button>
              )}

              {/* Chỉ số Giỏ mượn & Tiền phạt (đã bỏ ô Cơ sở chính) */}
              <div className="grid grid-cols-2 gap-2.5 pt-3 border-t border-white/15 text-center">
                <div className="bg-white/10 rounded-xl py-2 px-2">
                  <div className="text-[10px] text-teal-200">Giỏ mượn</div>
                  <div className="text-xs font-bold text-white mt-0.5">
                    {cartItems.length} / 20 cuốn
                  </div>
                </div>
                <div className="bg-white/10 rounded-xl py-2 px-2">
                  <div className="text-[10px] text-teal-200">Tiền phạt</div>
                  <div
                    className={`text-xs font-bold mt-0.5 ${
                      unpaidFinesTotal > 0 ? "text-rose-300" : "text-emerald-300"
                    }`}
                  >
                    {unpaidFinesTotal > 0
                      ? `${unpaidFinesTotal.toLocaleString("vi-VN")} đ`
                      : "0 VNĐ"}
                  </div>
                </div>
              </div>

              {/* Huy hiệu Bạn đọc UTH / Cảnh báo quá hạn nổi bật */}
              <div
                className={`px-3 py-2.5 rounded-xl border flex items-center justify-between gap-2 text-[11px] ${
                  overdueCount === 0 && unpaidFinesTotal === 0
                    ? "bg-emerald-400/15 border-emerald-300/30 text-emerald-100"
                    : "bg-rose-600/90 border-rose-300/70 text-white shadow-sm"
                }`}
              >
                <span className="flex items-center gap-1.5 font-bold min-w-0">
                  {overdueCount === 0 && unpaidFinesTotal === 0 ? (
                    <Award className="w-4 h-4 text-amber-300 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-100 shrink-0" />
                  )}
                  <span className="truncate">
                    {overdueCount === 0 && unpaidFinesTotal === 0
                      ? "Huy hiệu Bạn đọc gương mẫu UTH"
                      : "Cần chú ý hạn trả / phí phạt"}
                  </span>
                </span>
                <span
                  className={`text-[10px] font-mono font-extrabold px-2 py-0.5 rounded-full shrink-0 ${
                    overdueCount === 0 && unpaidFinesTotal === 0
                      ? "bg-white/15"
                      : "bg-white/25 text-white"
                  }`}
                >
                  {overdueCount === 0 && unpaidFinesTotal === 0
                    ? "Đúng hạn 100%"
                    : `${overdueCount} quá hạn`}
                </span>
              </div>
            </div>

            {/* Khung Thông tin cá nhân đầy đủ */}
            <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-sm space-y-2.5">
              <div className="flex items-center gap-1.5 pb-2 border-b border-slate-100">
                <UserRound className="w-4 h-4 text-[#00666b]" />
                <span className="text-xs font-bold text-slate-800">
                  Thông tin cá nhân
                </span>
              </div>
              <div className="space-y-2 text-xs">
                <div className="flex items-start justify-between gap-3">
                  <span className="text-slate-500 shrink-0">Họ và tên</span>
                  <span className="font-semibold text-slate-800 text-right">
                    {studentProfile.fullName || "—"}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <span className="text-slate-500 shrink-0">Mã số sinh viên</span>
                  <span className="font-mono font-semibold text-slate-800 text-right">
                    {studentQrData?.studentCode ||
                      studentProfile.studentId ||
                      studentProfile.username ||
                      "—"}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <span className="text-slate-500 shrink-0">Email</span>
                  <span className="font-medium text-slate-800 text-right break-all">
                    {studentQrData?.email || studentProfile.email || "—"}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <span className="text-slate-500 shrink-0">Chuyên ngành</span>
                  <span className="font-medium text-slate-800 text-right">
                    {studentQrData?.major ||
                      studentProfile.major ||
                      "Chưa cập nhật"}
                  </span>
                </div>
                <div className="flex items-start justify-between gap-3">
                  <span className="text-slate-500 shrink-0">Số điện thoại</span>
                  <span className="font-medium text-slate-800 text-right">
                    {studentProfile.phone || "Chưa cập nhật"}
                  </span>
                </div>
              </div>
            </div>

            {/* Sách quan tâm đã lưu (Bookmark từ BookDetailPage) */}
            <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-sm space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Bookmark className="w-3.5 h-3.5 text-[#00666b]" />
                  <span className="text-xs font-bold text-slate-800">
                    Sách quan tâm đã lưu ({savedBooks.length})
                  </span>
                </div>
                {savedBooks.length > 0 && (
                  <button
                    type="button"
                    onClick={handleShareSavedBooks}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-[#00666b] border border-teal-200 text-[10px] font-bold cursor-pointer"
                    aria-label="Chia sẻ danh sách sách quan tâm"
                  >
                    <Share2 className="w-3 h-3" />
                    <span>Chia sẻ</span>
                  </button>
                )}
              </div>
              {savedBooks.length === 0 ? (
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Chưa có sách nào được lưu. Bấm biểu tượng đánh dấu trong trang
                  chi tiết sách để lưu lại.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
                  {savedBooks.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 bg-slate-50 rounded-xl p-2 border border-slate-100"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setIsDrawerOpen(false);
                          handleOpenMobileDetail(item);
                        }}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <p className="text-xs font-bold text-slate-800 truncate hover:text-[#00666b]">
                          {item.title}
                        </p>
                        <p className="text-[10px] text-slate-500 truncate">
                          {item.author}
                        </p>
                      </button>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleAddToCart(item)}
                          className="w-7 h-7 rounded-lg bg-teal-50 text-[#00666b] hover:bg-[#00666b] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                          title="Thêm vào giỏ mượn"
                          aria-label={`Thêm ${item.title} vào giỏ mượn`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveBookmark(item.id)}
                          className="w-7 h-7 rounded-lg bg-slate-100 text-slate-400 hover:bg-rose-50 hover:text-rose-500 flex items-center justify-center transition-colors cursor-pointer"
                          title="Bỏ lưu"
                          aria-label={`Bỏ lưu ${item.title}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Tiện ích tài khoản & Quy định */}
            <div className="space-y-1 bg-white rounded-2xl p-2 border border-slate-200/80 shadow-sm">
              <button
                type="button"
                onClick={() => {
                  setIsDrawerOpen(false);
                  setIsRulesModalOpen(true);
                }}
                className="w-full flex items-center justify-between p-2.5 rounded-xl hover:bg-slate-50 active:bg-slate-100 transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-lg bg-orange-100 text-orange-600 flex items-center justify-center shrink-0">
                    <HelpCircle className="w-4 h-4" />
                  </span>
                  <div>
                    <div className="text-xs font-semibold text-slate-800">
                      Nội quy &amp; Hướng dẫn mượn trả
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Quy định hạn mức sách &amp; đối soát phạt
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              </button>

              <button
                type="button"
                role="switch"
                aria-checked={emailReminderEnabled}
                onClick={() => {
                  const next = !emailReminderEnabled;
                  setEmailReminderEnabled(next);
                  try {
                    localStorage.setItem(EMAIL_REMINDER_KEY, String(next));
                  } catch {
                    // Bỏ qua lỗi bộ nhớ trình duyệt
                  }
                  showMobileToast(
                    next
                      ? `Đã bật nhắc hạn trả sách qua email ${studentProfile.email} (trước 2 ngày).`
                      : "Đã tắt thông báo nhắc hạn qua email.",
                  );
                }}
                className="w-full flex items-center justify-between p-2.5 rounded-xl hover:bg-slate-50 active:bg-slate-100 transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
                    <Bell className="w-4 h-4" />
                  </span>
                  <div>
                    <div className="text-xs font-semibold text-slate-800">
                      Thông báo nhắc hạn qua Email
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {emailReminderEnabled
                        ? "Đang bật (Nhắc trước hạn 2 ngày)"
                        : "Đang tắt"}
                    </div>
                  </div>
                </div>
                <span
                  className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                    emailReminderEnabled
                      ? "bg-[#00666b] justify-end"
                      : "bg-slate-300 justify-start"
                  }`}
                >
                  <span className="w-4 h-4 rounded-full bg-white shadow-sm block" />
                </span>
              </button>
            </div>

            {/* Nút Đổi mật khẩu & Đăng xuất */}
            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                onClick={() =>
                  navigate("/profile?tab=password", {
                    state: {
                      fromAccountDrawer: true,
                      returnPath: location.pathname,
                    },
                  })
                }
                className="w-full py-3 px-3 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 text-[#00666b] text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-sm active:scale-95"
              >
                <KeyRound className="w-4 h-4 text-[#00666b] shrink-0" />
                <span>Đổi mật khẩu</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsDrawerOpen(false);
                  if (hasValidAuthToken()) {
                    clearAuthSession();
                    onLogout?.();
                  }
                  navigate("/login");
                }}
                className="w-full py-3 px-3 rounded-xl border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-rose-600 text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-sm active:scale-95"
              >
                <LogOut className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{hasValidAuthToken() ? "Đăng xuất" : "Đăng nhập"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Ngăn kéo Thông Báo Nhắc Hạn Trả Sách & Đơn Pick & Go */}
      {isNotifOpen && (
        <div
          onClick={() => setIsNotifOpen(false)}
          className="fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-sm"
          aria-hidden
        />
      )}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Thông báo thư viện"
        aria-hidden={!isNotifOpen}
        className={`fixed inset-x-0 bottom-0 z-50 max-w-lg mx-auto bg-white rounded-t-3xl shadow-2xl border-t border-slate-100 transform transition-transform duration-300 ease-out max-h-[80vh] flex flex-col ${
          isNotifOpen
            ? "translate-y-0 visible pointer-events-auto"
            : "translate-y-full invisible pointer-events-none"
        }`}
        style={{
          paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 1rem)",
        }}
      >
        <div
          className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto mt-3 mb-2 cursor-pointer"
          onClick={() => setIsNotifOpen(false)}
        />
        <div className="px-5 pb-3 flex items-center justify-between border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#00666b]" />
            <h2 className="text-sm font-bold text-slate-800">
              Thông báo thư viện
            </h2>
            <span className="px-1.5 py-0.5 text-[10px] font-bold bg-teal-50 text-[#00666b] rounded-full">
              {notificationsRead ? 0 : notifications.length} mới
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setNotificationsRead(true);
              setIsNotifOpen(false);
            }}
            className="text-xs font-semibold text-[#00666b] hover:underline cursor-pointer"
          >
            Đánh dấu đã đọc
          </button>
        </div>

        <div className="overflow-y-auto divide-y divide-slate-100 px-2 py-2">
          {notifications.length === 0 ? (
            <div className="py-8 px-4 text-center space-y-1.5">
              <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
              <p className="text-xs font-bold text-slate-800">
                Không có thông báo mới
              </p>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Hiện không có thông báo nhắc hạn hay khoản phạt nào. Các phiếu
                mượn của bạn đều đang đúng hạn!
              </p>
            </div>
          ) : (
            notifications.map((notif) => (
              <button
                key={notif.id}
                type="button"
                onClick={() => {
                  setNotificationsRead(true);
                  setIsNotifOpen(false);
                  setActiveTab(notif.tab || "loans");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                className="w-full p-3 rounded-xl hover:bg-slate-50 active:bg-slate-100 transition-colors flex items-start gap-3 text-left cursor-pointer"
              >
                <span
                  className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                    notif.type === "warning"
                      ? "bg-amber-100 text-amber-700"
                      : "bg-teal-50 text-[#00666b]"
                  }`}
                >
                  {notif.type === "warning" ? (
                    <AlertCircle className="w-4 h-4" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-slate-900 truncate">
                    {notif.title}
                  </p>
                  <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                    {notif.message}
                  </p>
                  <span className="text-[10px] text-slate-400 mt-1 inline-block">
                    {notif.time}
                  </span>
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Ngăn kéo Giỏ Mượn Sách 2 Bước & Đặt Lịch Hẹn Lấy Pick & Go trên Mobile */}
      <CartDrawerMobile
        isOpen={isCartOpen}
        onClose={() => setIsCartOpen(false)}
        cartItems={cartItems}
        activeBorrowCount={activeLoansCount}
        borrowedBookIds={borrowedBookIds}
        onRemoveItem={handleRemoveCartItem}
        onAddItem={handleAddToCart}
        onClearCart={handleClearCart}
        allBooks={books}
        onSelectBook={handleOpenMobileDetail}
        onBrowseCatalog={() => {
          setActiveTab("search");
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
        onCheckoutSuccess={handleMobileCheckoutSuccess}
        onShowToast={showMobileToast}
        onOpenSchedulePage={(items) => {
          setIsCartOpen(false);
          setScheduleData({ mode: "pickup", items });
        }}
      />

      {/* Modal Mã QR Đơn Mượn / Phiếu Hẹn Trả trên Mobile */}
      <ReturnQrModal
        isOpen={Boolean(mobileQrOrder)}
        onClose={() => setMobileQrOrder(null)}
        order={mobileQrOrder}
      />

      {/* Modal Nội quy & Hướng dẫn mượn trả UTH (BR01 - BR06) */}
      {isRulesModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="mobile-rules-title"
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm"
            onClick={() => setIsRulesModalOpen(false)}
          />
          <div className="relative z-10 w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
            <div className="bg-gradient-to-r from-[#00383b] to-[#00666b] text-white px-5 py-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <HelpCircle className="w-4 h-4 text-amber-300" />
                </span>
                <div className="min-w-0">
                  <h3
                    id="mobile-rules-title"
                    className="text-sm font-bold truncate"
                  >
                    Nội quy &amp; Quy trình Pick &amp; Go UTH
                  </h3>
                  <p className="text-[10px] text-teal-100/90">
                    Áp dụng trên cả 3 cơ sở Thư viện UTH
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsRulesModalOpen(false)}
                aria-label="Đóng nội quy"
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-2.5 text-xs text-slate-700">
              <div className="p-3 rounded-2xl bg-[#f4f8f7] border border-teal-100 space-y-1">
                <strong className="text-[#00666b] block">
                  Quy tắc nghiệp vụ UTH 
                </strong>
                <ul className="space-y-1 text-[11px] leading-relaxed">
                  <li>
                    • <strong>Hạn mức:</strong> Mượn tối đa{" "}
                    <strong>20 cuốn</strong> cùng lúc; tạm khóa nếu còn nợ phạt
                    chưa thanh toán.
                  </li>
                  <li>
                    • <strong>Thời hạn:</strong> <strong>45 ngày</strong>{" "}
                    kể từ ngày nhận sách tại quầy.
                  </li>
                  <li>
                    • <strong>Gia hạn:</strong> Tối đa{" "}
                    <strong>1 lần</strong> online (+45 ngày/lần) khi sách chưa
                    quá hạn.
                  </li>
                  <li>
                    • <strong>Phí trễ hạn:</strong>{" "}
                    <strong>5.000 VNĐ/ngày/cuốn</strong> quá hạn.
                  </li>
                  <li>
                    • <strong>Giữ đơn:</strong> Thủ thư giữ đơn tại quầy
                    trong <strong>48 giờ</strong>; quá 48h hệ thống tự hủy hoàn
                    kho.
                  </li>
                  <li>
                    • <strong>Hẹn trả:</strong> Ngày hẹn trả sách trong
                    hạn không vượt quá hạn trả hiện tại.
                  </li>
                </ul>
              </div>

              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                <strong className="text-slate-900 block">
                  3 bước nhận sách Pick &amp; Go (&lt; 30 giây)
                </strong>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  1. Thêm sách vào Giỏ mượn → 2. Chọn cơ sở, ngày &amp; ca nhận
                  → 3. Quét mã QR đơn tại quầy Thủ thư để đối soát và nhận ngay.
                </p>
              </div>
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-100 flex justify-end">
              <button
                type="button"
                onClick={() => setIsRulesModalOpen(false)}
                className="w-full py-2.5 rounded-xl bg-[#00666b] hover:bg-[#005458] text-white text-xs font-bold cursor-pointer"
              >
                Đã hiểu quy định
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Nút cuộn nhanh lên đầu trang (Back-to-Top) trên Mobile */}
      {showBackToTop &&
        !isDrawerOpen &&
        !isNotifOpen &&
        !isCartOpen &&
        !isCatalogFilterOpen &&
        !isSubModalOpen &&
        !isRulesModalOpen &&
        !isAiOpen && (
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            className="fixed bottom-24 right-4 z-30 w-10 h-10 rounded-full bg-[#00666b]/95 hover:bg-[#005155] text-white shadow-lg border border-white/30 flex items-center justify-center active:scale-95 transition-all cursor-pointer"
            aria-label="Lên đầu trang"
            title="Lên đầu trang"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
        )}

      {/* Giao diện Trợ lý ảo AI toàn màn hình (Portal) */}
      {aiOverlayNode}

      {/* Thanh điều hướng cố định đáy màn hình đồng bộ TV2 */}
      <BottomNavMobile
        activeTab={activeTab}
        onTabChange={(tab) => {
          setIsDrawerOpen(false);
          setIsNotifOpen(false);
          setActiveTab(tab);
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
        activeLoanCount={activeLoansCount}
        hasOverdueWarning={overdueCount > 0}
        isDrawerOpen={isDrawerOpen}
        onDrawerOpen={() => {
          setBookmarkedIds(loadBookmarkedIds());
          setIsDrawerOpen(true);
          setIsNotifOpen(false);
        }}
        onDrawerClose={() => setIsDrawerOpen(false)}
        onOpenRules={() => {
          setIsDrawerOpen(false);
          setIsRulesModalOpen(true);
        }}
        user={studentProfile}
        onLogout={() => {
          clearAuthSession();
          onLogout?.();
        }}
        useExternalAccountDrawer
        hideNav={
          isSubModalOpen ||
          isCatalogFilterOpen ||
          isCartOpen ||
          isAiOpen ||
          Boolean(mobileQrOrder)
        }
      />

      {/* Toast thông báo */}
      {toastNode}
    </div>
  );
}
