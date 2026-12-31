import React, { useEffect, useState } from "react";
import {
  UserRound,
  KeyRound,
  QrCode,
  ShieldCheck,
  Mail,
  Phone,
  GraduationCap,
  Download,
  RefreshCw,
  Save,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Copy,
  Check,
  ArrowLeft,
  Bookmark,
  Trash2,
  BookOpen,
  Plus,
} from "lucide-react";
import authApi from "../services/authApi";
import paymentApi from "../services/paymentApi";
import { bookApi, DEFAULT_UTH_CATEGORIES } from "../services/bookApi";
import {
  getStoredStudentProfile,
  hasValidAuthToken,
  loadBookmarkedIds,
  saveBookmarkedIds,
} from "../utils/studentSession";
import { APP_EVENTS } from '../utils/appEvents';

const PASSWORD_RULES = [
  { key: "length", label: "Ít nhất 8 ký tự", test: (pw) => pw.length >= 8 },
  { key: "upper", label: "Có chữ in hoa (A-Z)", test: (pw) => /[A-Z]/.test(pw) },
  { key: "lower", label: "Có chữ thường (a-z)", test: (pw) => /[a-z]/.test(pw) },
  { key: "digit", label: "Có chữ số (0-9)", test: (pw) => /\d/.test(pw) },
];

export default function UserProfilePage({
  onShowToast,
  onBack,
  initialTab = "card",
  passwordOnly = false,
  onAddToCart,
  onViewDetail,
  cartItems = [],
  borrowedBookIds = [],
}) {
  const allowedTabs = ["card", "bookmarks", "profile", "password"];
  const safeInitial = passwordOnly
    ? "password"
    : allowedTabs.includes(initialTab)
      ? initialTab
      : "card";
  const [activeTab, setActiveTab] = useState(safeInitial); // 'card' | 'bookmarks' | 'profile' | 'password'
  const effectiveTab = passwordOnly ? "password" : activeTab;
  useEffect(() => {
    if (!passwordOnly && allowedTabs.includes(initialTab)) {
      setActiveTab(initialTab);
    }
  }, [initialTab, passwordOnly]); // eslint-disable-line react-hooks/exhaustive-deps
  const [profile, setProfile] = useState(() => getStoredStudentProfile());
  const [loadingProfile, setLoadingProfile] = useState(false);

  // Sách quan tâm đã lưu
  const [savedIds, setSavedIds] = useState(() => loadBookmarkedIds());
  const [savedBooks, setSavedBooks] = useState([]);
  const [loadingSaved, setLoadingSaved] = useState(false);

  useEffect(() => {
    const syncSaved = () => setSavedIds(loadBookmarkedIds());
    window.addEventListener(APP_EVENTS.BOOKMARKS_CHANGED, syncSaved);
    window.addEventListener(APP_EVENTS.AUTH_CHANGED, syncSaved);
    return () => {
      window.removeEventListener(APP_EVENTS.BOOKMARKS_CHANGED, syncSaved);
      window.removeEventListener(APP_EVENTS.AUTH_CHANGED, syncSaved);
    };
  }, []);

  useEffect(() => {
    if (savedIds.length === 0) {
      setSavedBooks([]);
      return undefined;
    }
    let cancelled = false;
    setLoadingSaved(true);
    Promise.allSettled(savedIds.map((id) => bookApi.getBookById(id)))
      .then((results) => {
        if (cancelled) return;
        const resolved = results
          .filter((r) => r.status === "fulfilled" && r.value)
          .map((r) => r.value);
        setSavedBooks(resolved);
      })
      .finally(() => {
        if (!cancelled) setLoadingSaved(false);
      });
    return () => {
      cancelled = true;
    };
  }, [savedIds]);

  const handleRemoveBookmark = (bookId) => {
    const next = savedIds.filter((id) => String(id) !== String(bookId));
    saveBookmarkedIds(next);
    setSavedIds(next);
    notify("Đã bỏ lưu khỏi danh sách sách quan tâm.");
  };

  // Form sửa thông tin cá nhân
  const [fullName, setFullName] = useState(() => getStoredStudentProfile().fullName || "");
  const [phone, setPhone] = useState(() => getStoredStudentProfile().phone || "");
  const [major, setMajor] = useState(() => getStoredStudentProfile().major || "");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [profileSuccess, setProfileSuccess] = useState("");

  // Form đổi mật khẩu
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [savingPw, setSavingPw] = useState(false);
  const [pwError, setPwError] = useState("");
  const [pwSuccess, setPwSuccess] = useState("");

  // Thẻ bạn đọc & QR SV
  const [qrData, setQrData] = useState(null);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrError, setQrError] = useState("");
  const [copiedCode, setCopiedCode] = useState(false);

  const notify = (msg) => {
    if (onShowToast) onShowToast(msg);
  };

  // Nạp hồ sơ mới nhất từ CSDL qua /api/auth/me
  useEffect(() => {
    if (!hasValidAuthToken()) return undefined;
    let cancelled = false;
    setLoadingProfile(true);
    authApi
      .getMe()
      .then((user) => {
        if (cancelled || !user) return;
        const stored = getStoredStudentProfile();
        setProfile(stored);
        setFullName(user.fullName || stored.fullName || "");
        setPhone(user.phone || "");
        setMajor(user.major || "");
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingProfile(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Nạp mã QR thẻ bạn đọc
  const loadStudentQr = () => {
    if (!hasValidAuthToken()) {
      setQrData(null);
      setQrError("Vui lòng đăng nhập để tạo mã QR thẻ bạn đọc.");
      return;
    }
    setQrLoading(true);
    setQrError("");
    paymentApi
      .getMyStudentCardQr()
      .then((data) => {
        setQrData(data || null);
        if (!data?.dataUri) {
          setQrError("Chưa nhận được ảnh mã QR từ máy chủ.");
        }
      })
      .catch(() => {
        setQrData(null);
        setQrError("Không thể tải mã QR thẻ bạn đọc lúc này. Vui lòng thử lại.");
      })
      .finally(() => {
        setQrLoading(false);
      });
  };

  useEffect(() => {
    loadStudentQr();
  }, []);

  const handleCopyStudentId = () => {
    const code = qrData?.studentCode || profile.studentId || profile.username || "";
    if (!code) return;
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopiedCode(true);
    notify(`Đã sao chép MSSV: ${code}`);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setProfileError("");
    setProfileSuccess("");
    const cleanName = fullName.trim();
    if (!cleanName) {
      setProfileError("Họ và tên không được để trống.");
      return;
    }
    setSavingProfile(true);
    try {
      const updated = await authApi.updateProfile({
        fullName: cleanName,
        phone: phone.trim(),
        major: major || null,
      });
      const stored = getStoredStudentProfile();
      setProfile(stored);
      setFullName(updated?.fullName || cleanName);
      setPhone(updated?.phone || "");
      setMajor(updated?.major || "");
      setProfileSuccess("Đã cập nhật thông tin tài khoản thành công.");
      notify("Đã cập nhật thông tin tài khoản thành công!");
      // Làm mới QR card metadata (tên / ngành)
      loadStudentQr();
    } catch (err) {
      const msg = err?.message || "Không thể cập nhật thông tin. Vui lòng thử lại!";
      setProfileError(msg);
      notify(msg);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPwError("");
    setPwSuccess("");

    if (!currentPassword) {
      setPwError("Vui lòng nhập mật khẩu hiện tại.");
      return;
    }
    const allRulesOk = PASSWORD_RULES.every((r) => r.test(newPassword));
    if (!allRulesOk) {
      setPwError("Mật khẩu mới chưa đáp ứng đủ yêu cầu bảo mật.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError("Mật khẩu xác nhận không khớp với mật khẩu mới.");
      return;
    }
    if (newPassword === currentPassword) {
      setPwError("Mật khẩu mới không được trùng với mật khẩu hiện tại.");
      return;
    }

    setSavingPw(true);
    try {
      await authApi.changePassword({
        currentPassword,
        newPassword,
      });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPwSuccess("Đổi mật khẩu thành công!");
      notify("Đổi mật khẩu thành công!");
    } catch (err) {
      const msg = err?.message || "Không thể đổi mật khẩu. Vui lòng kiểm tra lại!";
      setPwError(msg);
      notify(msg);
    } finally {
      setSavingPw(false);
    }
  };

  const studentIdDisplay = qrData?.studentCode || profile.studentId || profile.username || "—";
  const isLocked = String(profile.status || "").toUpperCase() === "LOCKED";

  return (
    <div className="space-y-6 animate-in fade-in duration-150 max-w-5xl mx-auto">
      {/* Header Banner */}
      <div className={`relative rounded-3xl overflow-hidden shadow-xl border border-teal-800/40 bg-gradient-to-r from-[#00383b] via-[#004e53] to-[#00282b] text-white ${passwordOnly ? "p-4 sm:p-6" : "p-6 sm:p-8"}`}>
        <div className="absolute -top-20 -right-20 w-72 h-72 bg-teal-400/15 rounded-full blur-3xl pointer-events-none" />
        <div className={`relative z-1 flex items-center justify-between gap-4 ${passwordOnly ? "flex-row" : "flex-col sm:flex-row sm:items-center gap-5"}`}>
          <div className="flex items-center gap-3.5 min-w-0">
            <div className={`${passwordOnly ? "w-12 h-12 text-base" : "w-16 h-16 text-xl"} rounded-2xl bg-white text-[#00666B] flex items-center justify-center font-heading font-black shadow-lg shrink-0 ring-4 ring-white/15`}>
              {profile.initials}
            </div>
            {passwordOnly ? (
              <h1 className="text-lg sm:text-xl font-black tracking-tight text-white truncate">
                {profile.fullName || "Sinh viên UTH"}
              </h1>
            ) : (
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white truncate">
                    {profile.fullName || "Sinh viên UTH"}
                  </h1>
                  <span
                    className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                      isLocked
                        ? "bg-rose-500/20 text-rose-200 border-rose-300/40"
                        : "bg-emerald-500/20 text-emerald-200 border-emerald-300/40"
                    }`}
                  >
                    {isLocked ? "Tài khoản bị khóa" : "Thẻ bạn đọc hoạt động"}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-teal-100/90 font-mono">
                  MSSV: <strong className="text-white">{studentIdDisplay}</strong>
                  {profile.email && (
                    <>
                      <span className="mx-2 text-teal-400/60">·</span>
                      <span className="font-sans">{profile.email}</span>
                    </>
                  )}
                </p>
                {profile.major && (
                  <p className="text-xs text-teal-200/90 flex items-center gap-1.5">
                    <GraduationCap className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{profile.major}</span>
                  </p>
                )}
              </div>
            )}
          </div>

          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white text-xs font-bold cursor-pointer self-center shrink-0 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Quay lại</span>
            </button>
          )}
        </div>
      </div>

      {/* Tabs chuyển đổi */}
      <div className="bg-white rounded-3xl border border-slate-200/90 shadow-sm overflow-hidden">
        {!passwordOnly && (
          <div className="p-2 border-b border-slate-200 bg-slate-100/80 flex flex-wrap gap-1.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => setActiveTab("card")}
              className={`px-4 py-2.5 rounded-xl flex items-center gap-2 cursor-pointer transition-all ${
                effectiveTab === "card"
                  ? "bg-white text-[#00666B] shadow-2xs border border-slate-200/80"
                  : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
              }`}
            >
              <QrCode className="w-4 h-4" />
              <span>Thẻ bạn đọc (Mã QR)</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("bookmarks")}
              className={`px-4 py-2.5 rounded-xl flex items-center gap-2 cursor-pointer transition-all ${
                effectiveTab === "bookmarks"
                  ? "bg-white text-[#00666B] shadow-2xs border border-slate-200/80"
                  : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
              }`}
            >
              <Bookmark className="w-4 h-4" />
              <span>Sách quan tâm ({savedIds.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("profile")}
              className={`px-4 py-2.5 rounded-xl flex items-center gap-2 cursor-pointer transition-all ${
                effectiveTab === "profile"
                  ? "bg-white text-[#00666B] shadow-2xs border border-slate-200/80"
                  : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
              }`}
            >
              <UserRound className="w-4 h-4" />
              <span>Thông tin cá nhân</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("password")}
              className={`px-4 py-2.5 rounded-xl flex items-center gap-2 cursor-pointer transition-all ${
                effectiveTab === "password"
                  ? "bg-white text-[#00666B] shadow-2xs border border-slate-200/80"
                  : "text-slate-600 hover:text-slate-900 hover:bg-white/60"
              }`}
            >
              <KeyRound className="w-4 h-4" />
              <span>Đổi mật khẩu</span>
            </button>
          </div>
        )}

        <div className="p-6 sm:p-8">
          {/* TAB 1: THẺ BẠN ĐỌC & MÃ QR SINH VIÊN */}
          {effectiveTab === "card" && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
              <div className="md:col-span-7 space-y-4">
                <div className="rounded-3xl bg-gradient-to-br from-[#00383b] via-[#00666B] to-[#004246] text-white p-6 shadow-xl border border-teal-500/30 space-y-5 relative overflow-hidden">
                  <div className="absolute -bottom-16 -right-16 w-48 h-48 bg-emerald-400/15 rounded-full blur-2xl pointer-events-none" />
                  <div className="flex items-start justify-between gap-3 relative z-1">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-widest text-teal-200 block">
                        Thư viện Đại học Giao thông Vận tải TP.HCM
                      </span>
                      <h2 className="text-lg font-black tracking-tight mt-0.5">
                        THẺ BẠN ĐỌC ĐIỆN TỬ
                      </h2>
                    </div>
                    <ShieldCheck className="w-7 h-7 text-emerald-300 shrink-0" />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs relative z-1">
                    <div className="bg-white/10 rounded-xl p-3 border border-white/15">
                      <span className="text-[10px] text-teal-200 block">Họ và tên</span>
                      <strong className="text-sm font-bold text-white block mt-0.5 truncate">
                        {qrData?.fullName || profile.fullName}
                      </strong>
                    </div>
                    <div className="bg-white/10 rounded-xl p-3 border border-white/15">
                      <span className="text-[10px] text-teal-200 block">Mã số sinh viên</span>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <strong className="text-sm font-mono font-bold text-amber-300 truncate">
                          {studentIdDisplay}
                        </strong>
                        <button
                          type="button"
                          onClick={handleCopyStudentId}
                          className="p-1 rounded-md hover:bg-white/15 text-teal-100 cursor-pointer"
                          title="Sao chép MSSV"
                        >
                          {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                    <div className="bg-white/10 rounded-xl p-3 border border-white/15 sm:col-span-2">
                      <span className="text-[10px] text-teal-200 block">Chuyên ngành đào tạo</span>
                      <strong className="text-xs font-semibold text-white block mt-0.5">
                        {qrData?.major || profile.major || "Chưa cập nhật chuyên ngành"}
                      </strong>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-teal-200/90 pt-2 border-t border-white/15 relative z-1">
                    <span>Email: {qrData?.email || profile.email || "—"}</span>
                    <span className="font-bold text-emerald-300">
                      {isLocked ? "LOCKED" : "ACTIVE"}
                    </span>
                  </div>
                </div>

                <p className="text-xs text-slate-600 leading-relaxed">
                  Xuất trình mã QR bên cạnh tại quầy thủ thư để xác thực thẻ bạn đọc, gia hạn sách trực tiếp hoặc nhận hỗ trợ mượn trả tại 3 cơ sở UTH.
                </p>
              </div>

              <div className="md:col-span-5 flex flex-col items-center justify-center p-6 bg-slate-50 rounded-3xl border border-slate-200/90 space-y-4">
                <div className="w-52 h-52 bg-white rounded-2xl border-2 border-teal-200 shadow-sm flex items-center justify-center p-3">
                  {qrLoading ? (
                    <div className="flex flex-col items-center gap-2 text-[#00666B]">
                      <Loader2 className="w-8 h-8 animate-spin" />
                      <span className="text-xs font-medium">Đang tạo mã QR...</span>
                    </div>
                  ) : qrData?.dataUri ? (
                    <img
                      src={qrData.dataUri}
                      alt={`Mã QR thẻ bạn đọc ${studentIdDisplay}`}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="text-center space-y-2 text-slate-400 p-3">
                      <QrCode className="w-12 h-12 mx-auto" />
                      <p className="text-[11px] text-slate-500">
                        {qrError || "Chưa có mã QR"}
                      </p>
                    </div>
                  )}
                </div>

                <span className="text-xs font-mono font-bold text-slate-700 bg-white px-3 py-1 rounded-lg border border-slate-200">
                  {qrData?.qrContent || `STU|${studentIdDisplay}`}
                </span>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={loadStudentQr}
                    disabled={qrLoading}
                    className="px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${qrLoading ? "animate-spin" : ""}`} />
                    <span>Làm mới</span>
                  </button>
                  {qrData?.dataUri && (
                    <a
                      href={qrData.dataUri}
                      download={`the-ban-doc-${studentIdDisplay}.png`}
                      className="px-3.5 py-2 rounded-xl bg-[#00666B] hover:bg-[#005256] text-white text-xs font-bold flex items-center gap-1.5 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Tải ảnh QR</span>
                    </a>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: SÁCH QUAN TÂM ĐÃ LƯU */}
          {effectiveTab === "bookmarks" && (
            <div className="space-y-4">
              {loadingSaved ? (
                <div className="py-12 flex flex-col items-center gap-2 text-slate-500 text-xs">
                  <Loader2 className="w-6 h-6 animate-spin text-[#00666B]" />
                  <span>Đang tải danh sách sách quan tâm...</span>
                </div>
              ) : savedBooks.length === 0 ? (
                <div className="py-12 text-center space-y-2 bg-slate-50 rounded-2xl border border-dashed border-slate-300">
                  <Bookmark className="w-10 h-10 text-slate-300 mx-auto" />
                  <h3 className="text-sm font-bold text-slate-700">
                    Chưa có sách quan tâm nào
                  </h3>
                  <p className="text-xs text-slate-500">
                    Bấm nút "Quan tâm" trong trang chi tiết sách để lưu lại tại đây.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {savedBooks.map((item) => {
                    const isInCart = cartItems.some(
                      (c) => String(c.id ?? c.bookId) === String(item.id),
                    );
                    const isBorrowed = borrowedBookIds.some(
                      (id) => String(id) === String(item.id),
                    );
                    return (
                      <div
                        key={item.id}
                        className="p-4 rounded-2xl border border-slate-200 bg-white hover:border-[#00666B]/60 shadow-2xs flex items-start gap-4 transition-colors"
                      >
                        <div
                          onClick={() => onViewDetail && onViewDetail(item)}
                          style={{ backgroundColor: item.coverTheme?.bg || "#00666B" }}
                          className="w-14 h-20 rounded-r-md rounded-l-xs text-white p-1.5 flex flex-col justify-between shrink-0 cursor-pointer shadow-sm"
                        >
                          <span className="text-[7px] font-bold text-center opacity-85">UTH</span>
                          <span className="text-[7px] font-black uppercase text-center line-clamp-2 leading-tight">
                            {item.title}
                          </span>
                          <span className="text-[6px] font-mono text-center opacity-75">
                            {item.publishYear || ""}
                          </span>
                        </div>

                        <div className="flex-1 min-w-0 space-y-1">
                          <span className="text-[10px] font-bold uppercase text-[#00666B]">
                            {item.category}
                          </span>
                          <h4
                            onClick={() => onViewDetail && onViewDetail(item)}
                            className="text-sm font-bold text-slate-900 hover:text-[#00666B] line-clamp-1 cursor-pointer"
                          >
                            {item.title}
                          </h4>
                          <p className="text-xs text-slate-500 truncate">
                            {item.author}
                            {item.documentType ? ` · ${item.documentType}` : ""}
                          </p>
                          <div className="flex items-center flex-wrap gap-2 pt-2">
                            {onViewDetail && (
                              <button
                                type="button"
                                onClick={() => onViewDetail(item)}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-teal-50 hover:text-[#00666B] text-slate-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <BookOpen className="w-3.5 h-3.5" />
                                <span>Chi tiết</span>
                              </button>
                            )}
                            {onAddToCart && (
                              <button
                                type="button"
                                disabled={isInCart || isBorrowed}
                                onClick={() => onAddToCart(item)}
                                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 ${
                                  isBorrowed
                                    ? "bg-amber-50 text-amber-800 border border-amber-200 cursor-not-allowed"
                                    : isInCart
                                      ? "bg-emerald-50 text-emerald-800 border border-emerald-200 cursor-default"
                                      : "bg-[#00666B] hover:bg-[#005256] text-white cursor-pointer"
                                }`}
                              >
                                {isBorrowed ? (
                                  <span>Đang mượn</span>
                                ) : isInCart ? (
                                  <>
                                    <Check className="w-3 h-3" />
                                    <span>Đã trong giỏ</span>
                                  </>
                                ) : (
                                  <>
                                    <Plus className="w-3 h-3" />
                                    <span>Thêm giỏ</span>
                                  </>
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleRemoveBookmark(item.id)}
                              className="px-2.5 py-1.5 rounded-lg text-rose-600 hover:bg-rose-50 text-[11px] font-bold flex items-center gap-1 cursor-pointer ml-auto"
                              title="Bỏ lưu sách quan tâm"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Bỏ lưu</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: THAY ĐỔI THÔNG TIN CÁ NHÂN */}
          {effectiveTab === "profile" && (
            <form onSubmit={handleSaveProfile} className="max-w-2xl space-y-5">
              {loadingProfile && (
                <div className="text-xs text-slate-500 flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00666B]" />
                  <span>Đang đồng bộ thông tin từ máy chủ...</span>
                </div>
              )}

              {profileError && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{profileError}</span>
                </div>
              )}
              {profileSuccess && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                  <span>{profileSuccess}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 block">
                    Mã số sinh viên (không thể thay đổi)
                  </label>
                  <input
                    type="text"
                    value={profile.studentId || profile.username || ""}
                    readOnly
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-100 text-sm font-mono text-slate-600 cursor-not-allowed"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-slate-700 block flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-slate-400" />
                    <span>Email trường (không thể thay đổi)</span>
                  </label>
                  <input
                    type="email"
                    value={profile.email || ""}
                    readOnly
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-100 text-sm text-slate-600 cursor-not-allowed"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="profile-fullname" className="text-xs font-bold text-slate-700 block">
                    Họ và tên *
                  </label>
                  <input
                    id="profile-fullname"
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    required
                    maxLength={100}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:border-[#00666B] focus:ring-2 focus:ring-teal-500/20 text-sm text-slate-900 outline-none"
                    placeholder="Nhập họ và tên đầy đủ"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="profile-phone" className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-slate-400" />
                    <span>Số điện thoại liên hệ</span>
                  </label>
                  <input
                    id="profile-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    maxLength={20}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:border-[#00666B] focus:ring-2 focus:ring-teal-500/20 text-sm text-slate-900 outline-none"
                    placeholder="VD: 0901234567"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="profile-major" className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <GraduationCap className="w-3.5 h-3.5 text-slate-400" />
                  <span>Chuyên ngành đào tạo</span>
                </label>
                <select
                  id="profile-major"
                  value={major}
                  onChange={(e) => setMajor(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:border-[#00666B] focus:ring-2 focus:ring-teal-500/20 text-sm text-slate-900 bg-white outline-none"
                >
                  <option value="">-- Chọn chuyên ngành --</option>
                  {DEFAULT_UTH_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500">
                  Hệ thống dùng chuyên ngành để cá nhân hóa sách đề xuất ở trang chủ.
                </p>
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="px-5 py-2.5 rounded-xl bg-[#00666B] hover:bg-[#005256] text-white text-sm font-bold flex items-center gap-2 cursor-pointer disabled:opacity-60 shadow-sm transition-colors"
                >
                  {savingProfile ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  <span>{savingProfile ? "Đang lưu..." : "Lưu thay đổi"}</span>
                </button>
              </div>
            </form>
          )}

          {/* TAB 3: ĐỔI MẬT KHẨU */}
          {effectiveTab === "password" && (
            <form onSubmit={handleChangePassword} className="max-w-lg space-y-4">
              {pwError && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{pwError}</span>
                </div>
              )}
              {pwSuccess && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                  <span>{pwSuccess}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="pw-current" className="text-xs font-bold text-slate-700 block">
                  Mật khẩu hiện tại *
                </label>
                <div className="relative">
                  <input
                    id="pw-current"
                    type={showCurrentPw ? "text" : "password"}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    required
                    autoComplete="current-password"
                    className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-slate-300 focus:border-[#00666B] focus:ring-2 focus:ring-teal-500/20 text-sm outline-none"
                    placeholder="Nhập mật khẩu đang sử dụng"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPw((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    aria-label="Hiện/ẩn mật khẩu hiện tại"
                  >
                    {showCurrentPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="pw-new" className="text-xs font-bold text-slate-700 block">
                  Mật khẩu mới *
                </label>
                <div className="relative">
                  <input
                    id="pw-new"
                    type={showNewPw ? "text" : "password"}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                    autoComplete="new-password"
                    className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-slate-300 focus:border-[#00666B] focus:ring-2 focus:ring-teal-500/20 text-sm outline-none"
                    placeholder="Tối thiểu 8 ký tự (A-Z, a-z, 0-9)"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPw((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    aria-label="Hiện/ẩn mật khẩu mới"
                  >
                    {showNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5 pt-1 text-[11px]">
                  {PASSWORD_RULES.map((rule) => {
                    const ok = rule.test(newPassword);
                    return (
                      <span
                        key={rule.key}
                        className={`flex items-center gap-1.5 ${
                          ok ? "text-emerald-700 font-semibold" : "text-slate-400"
                        }`}
                      >
                        <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${ok ? "text-emerald-600" : "text-slate-300"}`} />
                        <span>{rule.label}</span>
                      </span>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="pw-confirm" className="text-xs font-bold text-slate-700 block">
                  Xác nhận mật khẩu mới *
                </label>
                <div className="relative">
                  <input
                    id="pw-confirm"
                    type={showConfirmPw ? "text" : "password"}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                    autoComplete="new-password"
                    className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-slate-300 focus:border-[#00666B] focus:ring-2 focus:ring-teal-500/20 text-sm outline-none"
                    placeholder="Nhập lại mật khẩu mới"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPw((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    aria-label="Hiện/ẩn xác nhận mật khẩu"
                  >
                    {showConfirmPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={savingPw}
                  className="px-5 py-2.5 rounded-xl bg-[#00666B] hover:bg-[#005256] text-white text-sm font-bold flex items-center gap-2 cursor-pointer disabled:opacity-60 shadow-sm transition-colors"
                >
                  {savingPw ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <KeyRound className="w-4 h-4" />
                  )}
                  <span>{savingPw ? "Đang cập nhật..." : "Cập nhật mật khẩu"}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
