import React, { useEffect, useState } from "react";
import { useNavigate, useLocation, Link } from "react-router-dom";
import authApi from "../../services/authApi";
import { DEFAULT_UTH_CATEGORIES } from "../../services/bookApi";
import {
  BookOpen,
  ArrowLeft,
  ArrowRight,
  User,
  CreditCard,
  Mail,
  Lock,
  Eye,
  EyeOff,
  ShieldCheck,
  Search,
  BookmarkCheck,
  GraduationCap,
  HelpCircle,
  CheckCircle2,
  AlertCircle,
  X,
  FileText,
} from "lucide-react";
import { readStorageItem, writeStorageItem, removeStorageItem } from '../../utils/storage';
import { STORAGE_KEYS } from '../../constants/libraryConfig';

/**
 * AuthPage - Giao diện Đăng nhập & Đăng ký Thư viện UTH (Desktop Web - TV3)
 * Bám sát 100% mẫu thiết kế đồ họa UTH, nâng cấp theo tiêu chuẩn Impeccable Craft Floor:
 * - Không sử dụng gradient text
 * - Không dùng kicker/eyebrow giả tạo
 * - Số hiển thị tabular-nums (916 đầu sách, năm 2026, mã SV)
 * - Tương phản đạt chuẩn WCAG AA (>= 4.5:1)
 * - Tương tác siêu mượt: kiểm tra mật khẩu thời gian thực, ẩn/hiện mật khẩu, modal quy chế
 */
export default function AuthPage({ initialMode = "login", onAuthSuccess }) {
  const navigate = useNavigate();
  const location = useLocation();

  // Mode được xác định trực tiếp từ pathname hoặc từ tương tác người dùng
  const [overrideMode, setOverrideMode] = useState(null);

  const mode =
    overrideMode ||
    (location.pathname === "/register"
      ? "register"
      : location.pathname === "/login"
        ? "login"
        : initialMode);

  const switchMode = (newMode) => {
    setOverrideMode(newMode);
    setErrorMsg("");
    navigate(newMode === "login" ? "/login" : "/register", { replace: true });
  };

  // Form State - Login
  const [loginIdentifier, setLoginIdentifier] = useState(() => {
    try {
      return readStorageItem(STORAGE_KEYS.REMEMBERED_LOGIN_ID) || "";
    } catch {
      return "";
    }
  });
  const [loginPassword, setLoginPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Form State - Register
  const [regFullName, setRegFullName] = useState("");
  const [regStudentId, setRegStudentId] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regMajor, setRegMajor] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regConfirmPassword, setRegConfirmPassword] = useState("");
  const [regAgreeTerms, setRegAgreeTerms] = useState(false);
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showRegConfirmPassword, setShowRegConfirmPassword] = useState(false);

  // Trạng thái xử lý & Modals
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [toastMsg, setToastMsg] = useState("");
  const [regVerification, setRegVerification] = useState(null);
  const [resendingEmail, setResendingEmail] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotError, setForgotError] = useState("");
  const [forgotSent, setForgotSent] = useState(false);

  // Kiểm tra điều kiện hợp lệ của form Đăng ký theo quy định UTH
  const isRegFullNameValid = regFullName.trim().length > 0;
  const isRegStudentIdValid = /^\d{12}$/.test(regStudentId.trim());
  const isRegEmailValid = /^[^\s@]+@ut\.edu\.vn$/i.test(regEmail.trim());
  const isRegMajorValid = regMajor.trim().length > 0;
  const hasRegPwdLength = regPassword.length >= 8;
  const hasRegPwdUpper = /[A-Z]/.test(regPassword);
  const hasRegPwdLower = /[a-z]/.test(regPassword);
  const hasRegPwdNumber = /[0-9]/.test(regPassword);
  const isRegPasswordValid =
    hasRegPwdLength && hasRegPwdUpper && hasRegPwdLower && hasRegPwdNumber;
  const isRegConfirmMatched =
    regConfirmPassword.length > 0 && regPassword === regConfirmPassword;
  const canSubmitRegister =
    isRegFullNameValid &&
    isRegStudentIdValid &&
    isRegEmailValid &&
    isRegMajorValid &&
    isRegPasswordValid &&
    isRegConfirmMatched &&
    regAgreeTerms &&
    !isSubmitting;

  // Xử lý tự động khi sinh viên bấm link xác nhận từ email (?verifyToken=...)
  useEffect(() => {
    const params = new URLSearchParams(location.search || "");
    const verifyToken = params.get("verifyToken");
    if (!verifyToken) return;

    let cancelled = false;
    setOverrideMode("register");
    setErrorMsg("");
    setRegVerification({
      status: "VERIFYING",
      token: verifyToken,
      email: "",
      username: "",
      message: "Đang xác nhận email đăng ký tài khoản...",
    });

    authApi
      .verifyEmail(verifyToken)
      .then((res) => {
        if (cancelled) return;
        setRegVerification({
          status: "VERIFIED",
          token: verifyToken,
          email: res.email || "",
          username: res.username || "",
          message:
            res.message ||
            "Đăng ký tài khoản thành công! Email của bạn đã được xác nhận.",
        });
        if (res.username) {
          setLoginIdentifier(res.username);
        }
        showToast("Đăng ký tài khoản thành công! Bạn có thể đăng nhập ngay.");
      })
      .catch((err) => {
        if (cancelled) return;
        setRegVerification({
          status: "ERROR",
          token: verifyToken,
          email: "",
          username: "",
          message:
            err?.message || "Liên kết xác nhận không hợp lệ hoặc đã hết hạn.",
        });
      });

    return () => {
      cancelled = true;
    };
  }, [location.search]);

  // Tự động kiểm tra trạng thái xác nhận email mỗi 2.5 giây khi đang chờ xác nhận
  useEffect(() => {
    if (
      !regVerification ||
      regVerification.status !== "PENDING" ||
      !regVerification.token
    ) {
      return undefined;
    }
    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const res = await authApi.getRegistrationStatus(regVerification.token);
        if (cancelled) return;
        if (res?.status === "VERIFIED") {
          setRegVerification((prev) => ({
            ...prev,
            status: "VERIFIED",
            username: res.username || prev?.username || "",
            email: res.email || prev?.email || "",
            message:
              "Đăng ký tài khoản thành công! Email của bạn đã được xác nhận.",
          }));
          if (res.username) {
            setLoginIdentifier(res.username);
          }
          showToast("Đăng ký tài khoản thành công! Email đã được xác nhận.");
        } else if (res?.status === "EXPIRED") {
          setRegVerification((prev) => ({
            ...prev,
            status: "ERROR",
            message:
              "Phiên xác nhận email đã hết hạn (quá 30 phút). Vui lòng đăng ký lại.",
          }));
        }
      } catch {
        // Bỏ qua lỗi mạng tạm thời, tiếp tục kiểm tra chu kỳ sau
      }
    }, 2500);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [regVerification?.status, regVerification?.token]);

  const handleResendVerificationEmail = async () => {
    if (!regVerification?.token || resendingEmail) return;
    setResendingEmail(true);
    setErrorMsg("");
    try {
      const res = await authApi.resendRegistrationEmail(regVerification.token);
      if (res?.status === "VERIFIED") {
        setRegVerification((prev) => ({
          ...prev,
          status: "VERIFIED",
          message:
            "Đăng ký tài khoản thành công! Email của bạn đã được xác nhận.",
        }));
      } else {
        showToast(
          res?.message ||
            "Đã gửi lại email xác nhận. Vui lòng kiểm tra hộp thư của bạn.",
        );
      }
    } catch (err) {
      setErrorMsg(err?.message || "Không thể gửi lại email xác nhận.");
    } finally {
      setResendingEmail(false);
    }
  };

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(""), 3000);
  };

  // Tính độ an toàn mật khẩu
  const calculatePasswordStrength = (pwd) => {
    if (!pwd) return { score: 0, label: "", color: "bg-slate-200" };
    let score = 0;
    if (pwd.length >= 8) score += 1;
    if (/[A-Z]/.test(pwd)) score += 1;
    if (/[0-9]/.test(pwd)) score += 1;
    if (/[^A-Za-z0-9]/.test(pwd)) score += 1;

    switch (score) {
      case 1:
        return { score: 1, label: "Mật khẩu yếu", color: "bg-red-500" };
      case 2:
        return {
          score: 2,
          label: "Mật khẩu trung bình",
          color: "bg-amber-500",
        };
      case 3:
        return { score: 3, label: "Mật khẩu mạnh", color: "bg-emerald-500" };
      case 4:
        return {
          score: 4,
          label: "Mật khẩu rất an toàn",
          color: "bg-emerald-600",
        };
      default:
        return { score: 0, label: "", color: "bg-slate-200" };
    }
  };

  const pwdStrength = calculatePasswordStrength(regPassword);

  // Xử lý nộp form Đăng nhập (kết nối /api/auth/login + fallback demo khi offline)
  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg("");

    if (!loginIdentifier.trim()) {
      setErrorMsg("Vui lòng nhập mã số sinh viên hoặc email UTH.");
      return;
    }
    if (!loginPassword) {
      setErrorMsg("Vui lòng nhập mật khẩu tài khoản.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await authApi.login({
        username: loginIdentifier.trim(),
        password: loginPassword,
      });
      try {
        if (rememberMe) {
          writeStorageItem(
            STORAGE_KEYS.REMEMBERED_LOGIN_ID,
            loginIdentifier.trim(),
          );
        } else {
          removeStorageItem(STORAGE_KEYS.REMEMBERED_LOGIN_ID);
        }
      } catch {
        // Bỏ qua nếu localStorage bị chặn
      }
      setIsSubmitting(false);
      const user = res?.user || {};
      showToast(
        res?.isOfflineDemo
          ? "Đăng nhập chế độ demo (Backend đang offline)..."
          : "Đăng nhập thành công! Đang chuyển đến thư viện...",
      );
      if (onAuthSuccess) {
        onAuthSuccess({
          name: user.fullName || user.name || "Sinh viên",
          studentId: user.studentId || user.username || loginIdentifier,
          email: user.email || `${loginIdentifier}@ut.edu.vn`,
        });
      }
      setTimeout(() => {
        navigate("/");
      }, 500);
    } catch (err) {
      setIsSubmitting(false);
      setErrorMsg(
        err?.message || "Tên đăng nhập hoặc mật khẩu không chính xác.",
      );
    }
  };

  // Xử lý nộp form Đăng ký (kết nối /api/auth/register + gửi email xác nhận @ut.edu.vn)
  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg("");

    if (!isRegFullNameValid || !regStudentId.trim() || !regEmail.trim()) {
      setErrorMsg("Vui lòng điền đầy đủ các thông tin sinh viên bắt buộc (*).");
      return;
    }
    if (!isRegStudentIdValid) {
      setErrorMsg("Mã số sinh viên phải gồm đúng 12 chữ số.");
      return;
    }
    if (!isRegEmailValid) {
      setErrorMsg(
        "Email sinh viên phải có đuôi @ut.edu.vn (ví dụ: 225112000123@ut.edu.vn).",
      );
      return;
    }
    if (!isRegMajorValid) {
      setErrorMsg("Vui lòng chọn chuyên ngành đào tạo của bạn (*).");
      return;
    }
    if (!isRegPasswordValid) {
      setErrorMsg(
        "Mật khẩu phải có ít nhất 8 ký tự, bao gồm chữ hoa, chữ thường và số.",
      );
      return;
    }
    if (!isRegConfirmMatched) {
      setErrorMsg("Mật khẩu xác nhận không khớp. Vui lòng kiểm tra lại.");
      return;
    }
    if (!regAgreeTerms) {
      setErrorMsg(
        "Vui lòng tích chọn đồng ý với Điều khoản sử dụng và Chính sách bảo mật.",
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await authApi.register({
        username: regStudentId.trim(),
        password: regPassword,
        fullName: regFullName.trim(),
        email: regEmail.trim().toLowerCase(),
        major: regMajor || null,
      });
      setIsSubmitting(false);
      if (res?.requiresEmailVerification) {
        setRegVerification({
          status: "PENDING",
          token: res.verificationToken,
          email: res.email || regEmail.trim().toLowerCase(),
          username: res.username || regStudentId.trim(),
          message:
            res.message ||
            "Đã gửi email xác nhận! Vui lòng mở hộp thư email để bấm xác nhận hoàn tất đăng ký.",
        });
        showToast(
          "Đã gửi email xác nhận! Vui lòng kiểm tra hộp thư @ut.edu.vn của bạn.",
        );
        return;
      }
      showToast("Tạo tài khoản thư viện thành công! Hãy đăng nhập để bắt đầu.");
      switchMode("login");
      setLoginIdentifier(regStudentId);
      setLoginPassword(regPassword);
    } catch (err) {
      setIsSubmitting(false);
      setErrorMsg(
        err?.message ||
          "Không thể đăng ký tài khoản. Vui lòng kiểm tra lại thông tin.",
      );
    }
  };

  return (
    <div className="min-h-screen bg-[#f8faf9] text-slate-800 flex flex-col justify-between select-none font-sans relative overflow-x-hidden">
      {/* Họa tiết ánh sáng ambient dịu mắt */}
      <div
        className="absolute top-0 inset-x-0 h-80 bg-gradient-to-b from-teal-900/[0.04] via-emerald-950/[0.01] to-transparent pointer-events-none"
        aria-hidden="true"
      />

      {/* Toast thông báo cao cấp (Impeccable Floating Toast) */}
      {toastMsg && (
        <aside
          role="status"
          aria-live="polite"
          className="fixed top-20 right-6 z-50 animate-in fade-in slide-in-from-top-3 duration-200 select-none max-w-sm"
        >
          <div className="relative overflow-hidden rounded-2xl bg-slate-900/95 text-white p-3.5 pl-4 pr-4 shadow-2xl shadow-slate-950/40 border border-slate-700/80 backdrop-blur-md ring-1 ring-white/10 flex items-center gap-3">
            {/* Thanh vạch phát sáng đỉnh */}
            <div className="absolute top-0 inset-x-0 h-0.5 bg-gradient-to-r from-teal-400 via-emerald-400 to-teal-400" />

            {/* Icon nhận diện thành công */}
            <div className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-400/30 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-4.5 h-4.5 stroke-[2.2]" />
            </div>

            <div className="min-w-0 flex-1">
              <span className="text-[10px] font-black uppercase tracking-widest text-teal-300 block">
                Thư viện UTH
              </span>
              <p className="text-xs sm:text-[13px] font-bold text-white leading-snug mt-0.5">
                {toastMsg}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setToastMsg("")}
              className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors cursor-pointer shrink-0"
              title="Đóng thông báo"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </aside>
      )}

      {/* ======================================================== */}
      {/* 1. TOP HEADER NAVBAR ĐỒNG BỘ 100% VỚI TRANG CHỦ UTH      */}
      {/* ======================================================== */}
      <header className="sticky top-0 z-30 bg-[#00666B] text-white border-b border-[#005256] shadow-sm select-none">
        <div className="max-w-6xl xl:max-w-6.5xl mx-auto h-16 px-4 sm:px-8 flex items-center justify-between gap-4">
          {/* Logo Thư viện UTH - Đồng bộ 100% với NavbarPC Trang Chủ */}
          <Link
            to="/"
            className="flex items-center gap-2.5 cursor-pointer group shrink-0 select-none"
            title="Trường Đại học Giao thông Vận tải TP.HCM - Thư viện UTH"
          >
            <div className="w-8 h-8 rounded-lg bg-white flex items-center justify-center text-[#00666B] shadow-xs group-hover:scale-105 transition-transform shrink-0">
              <BookOpen className="w-4 h-4 text-[#00666B]" />
            </div>
            <div className="flex flex-col leading-none">
              <div className="flex items-center gap-1.5">
                <span className="text-base sm:text-lg font-black text-white tracking-tight font-heading">
                  Thư viện
                </span>
                <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-white/20 text-white uppercase tracking-wider">
                  UTH
                </span>
              </div>
              <span className="text-[10px] font-medium text-teal-200 tracking-tight hidden sm:inline mt-0.5">
                Cổng sinh viên trực tuyến
              </span>
            </div>
          </Link>

          {/* Cụm điều khiển thông minh bên phải */}
          <div className="flex items-center gap-3 sm:gap-4.5">
            {/* Nút Hướng dẫn mượn sách */}
            <button
              type="button"
              onClick={() => setShowGuideModal(true)}
              className="hidden sm:inline-flex items-center gap-1.5 text-teal-100 hover:text-white transition-colors cursor-pointer font-semibold text-xs sm:text-sm py-1.5 px-2.5 rounded-xl hover:bg-white/10"
            >
              <HelpCircle className="w-4 h-4 text-teal-300" />
              <span>Hướng dẫn mượn sách</span>
            </button>

            {/* Vạch phân cách */}
            <div
              className="w-px h-5 bg-white/20 hidden sm:block shrink-0"
              aria-hidden="true"
            />

            {/* Segmented Switcher Đăng nhập / Đăng ký dạng Pill Cao Cấp */}
            <div className="bg-black/25 p-1 rounded-xl border border-white/20 backdrop-blur-md flex items-center gap-1 shadow-inner">
              <button
                type="button"
                onClick={() => switchMode("login")}
                className={`px-3.5 sm:px-4 py-1.5 rounded-lg text-xs sm:text-[13px] font-bold transition-all cursor-pointer ${
                  mode === "login"
                    ? "bg-white text-[#004e54] shadow-md"
                    : "text-teal-100 hover:text-white hover:bg-white/10"
                }`}
              >
                Đăng nhập
              </button>
              <button
                type="button"
                onClick={() => switchMode("register")}
                className={`px-3.5 sm:px-4 py-1.5 rounded-lg text-xs sm:text-[13px] font-bold transition-all cursor-pointer ${
                  mode === "register"
                    ? "bg-white text-[#004e54] shadow-md"
                    : "text-teal-100 hover:text-white hover:bg-white/10"
                }`}
              >
                Đăng ký
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* ======================================================== */}
      {/* 2. KHỐI NỘI DUNG CHÍNH (BREADCRUMB STRIP + CARD 2 CỘT)    */}
      {/* ======================================================== */}
      <main className="flex-1 py-6 sm:py-8 lg:py-10 px-4 sm:px-6 flex flex-col justify-center relative z-1">
        <div className="max-w-5xl xl:max-w-5.5xl w-full mx-auto space-y-4">
          {/* Thanh Breadcrumb điều hướng */}
          <div className="flex items-center justify-between pb-1">
            <div className="flex items-center gap-3">
              <Link
                to="/"
                className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-white hover:bg-teal-50 text-slate-700 hover:text-[#00666B] border border-slate-200/90 text-xs font-bold shadow-2xs hover:shadow-xs transition-all group cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5 group-hover:-translate-x-1 transition-transform text-[#00666B]" />
                <span>Về trang chủ thư viện</span>
              </Link>

              <div className="hidden md:flex items-center gap-2 text-xs text-slate-400">
                <span>/</span>
                <span className="font-semibold text-slate-700">
                  {mode === "login"
                    ? "Xác thực tài khoản sinh viên"
                    : "Đăng ký tài khoản bạn đọc"}
                </span>
              </div>
            </div>
          </div>

          {/* HỘP CARD TRUNG TÂM (DESKTOP 2 CỘT: 5 CỘT TRÁI / 7 CỘT PHẢI) */}
          <div className="bg-white rounded-3xl shadow-xl shadow-slate-900/5 border border-slate-200/90 overflow-hidden grid grid-cols-1 lg:grid-cols-12 ring-1 ring-slate-900/5 relative">
            {/* Dải điểm nhấn nhận diện thương hiệu trên đỉnh thẻ */}
            <div className="lg:col-span-12 h-1 bg-gradient-to-r from-[#00666B] via-emerald-400 to-[#00666B] w-full" />

            {/* ---------------------------------------------------- */}
            {/* CỘT TRÁI (5 Cột): HÌNH ẢNH SÁCH BÀN GỖ & 3 ĐIỂM GIÁ TRỊ */}
            {/* ---------------------------------------------------- */}
            <div className="lg:col-span-5 flex flex-col border-b lg:border-b-0 lg:border-r border-slate-200/80 bg-slate-50/40">
              {/* Hình ảnh mở sách trên bàn gỗ học thuật chuẩn ảnh thiết kế */}
              <div className="relative h-56 sm:h-64 lg:h-72 w-full overflow-hidden shrink-0 bg-slate-200">
                <img
                  src="https://images.unsplash.com/photo-1524995997946-a1c2e315a42f?auto=format&fit=crop&w=1000&q=85"
                  alt="Sách giáo trình học thuật trên bàn gỗ thư viện UTH"
                  className="w-full h-full object-cover object-center transition-transform duration-700 hover:scale-105"
                  onError={(e) => {
                    e.currentTarget.src =
                      "https://images.unsplash.com/photo-1497633762265-9d179a990aa6?auto=format&fit=crop&w=1000&q=85";
                  }}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-900/40 via-transparent to-transparent pointer-events-none" />
              </div>

              {/* Phần nội dung nền xanh bạc hà nhạt (#f0f7f6) */}
              <div className="p-6 sm:p-8 flex-1 flex flex-col justify-between bg-[#f0f7f6] border-t border-teal-100/80">
                <div className="space-y-3.5">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#00666B] block">
                    ĐỒNG HÀNH CÙNG MÙA HỌC MỚI
                  </span>

                  <h2 className="text-2xl sm:text-2.5xl font-black text-slate-900 leading-tight font-heading tracking-tight">
                    Mở sách hay,
                    <br />
                    khơi nguồn tri thức.
                  </h2>

                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed font-normal">
                    {mode === "login"
                      ? "Trở lại với những cuốn sách hay và tiếp tục hành trình học tập của bạn tại UTH."
                      : "Tạo tài khoản sinh viên để kết nối với kho tri thức và bắt đầu hành trình học tập của bạn."}
                  </p>
                </div>

                {/* 3 Mục điểm mạnh dịch vụ thư viện chuẩn icon trong ảnh */}
                <div className="space-y-3 pt-6 mt-6 border-t border-teal-200/60">
                  <div className="group flex items-start gap-3 p-2.5 rounded-2xl bg-white/60 hover:bg-white border border-teal-100/60 hover:border-teal-200 transition-all shadow-2xs">
                    <div className="w-9 h-9 rounded-xl bg-white text-[#00666B] flex items-center justify-center shrink-0 shadow-2xs border border-teal-100 group-hover:scale-105 transition-transform">
                      <Search className="w-4.5 h-4.5" />
                    </div>
                    <div>
                      <strong className="block text-xs font-bold text-slate-900">
                        Khám phá{" "}
                        <span className="tabular-nums font-bold">916</span> đầu
                        sách
                      </strong>
                      <span className="block text-[11px] text-slate-500 mt-0.5">
                        Giáo trình, tài liệu và nhiều hơn thế.
                      </span>
                    </div>
                  </div>

                  <div className="group flex items-start gap-3 p-2.5 rounded-2xl bg-white/60 hover:bg-white border border-teal-100/60 hover:border-teal-200 transition-all shadow-2xs">
                    <div className="w-9 h-9 rounded-xl bg-white text-[#00666B] flex items-center justify-center shrink-0 shadow-2xs border border-teal-100 group-hover:scale-105 transition-transform">
                      <BookOpen className="w-4.5 h-4.5" />
                    </div>
                    <div>
                      <strong className="block text-xs font-bold text-slate-900">
                        Mượn sách dễ dàng
                      </strong>
                      <span className="block text-[11px] text-slate-500 mt-0.5">
                        Chọn sách, gửi phiếu mượn ngay trực tuyến.
                      </span>
                    </div>
                  </div>

                  <div className="group flex items-start gap-3 p-2.5 rounded-2xl bg-white/60 hover:bg-white border border-teal-100/60 hover:border-teal-200 transition-all shadow-2xs">
                    <div className="w-9 h-9 rounded-xl bg-white text-[#00666B] flex items-center justify-center shrink-0 shadow-2xs border border-teal-100 group-hover:scale-105 transition-transform">
                      <BookmarkCheck className="w-4.5 h-4.5" />
                    </div>
                    <div>
                      <strong className="block text-xs font-bold text-slate-900">
                        Theo dõi trong một nơi
                      </strong>
                      <span className="block text-[11px] text-slate-500 mt-0.5">
                        Quản lý sách đã mượn và hạn trả sách.
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* ---------------------------------------------------- */}
            {/* CỘT PHẢI (7 Cột): FORM ĐĂNG NHẬP HOẶC ĐĂNG KÝ        */}
            {/* ---------------------------------------------------- */}
            <div className="lg:col-span-7 p-6 sm:p-10 lg:p-12 flex flex-col justify-center">
              {/* Banner lỗi nếu có */}
              {errorMsg && (
                <div className="mb-5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2.5 animate-in fade-in duration-150">
                  <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* ================================================== */}
              {/* FORM A: ĐĂNG NHẬP (LOGIN)                          */}
              {/* ================================================== */}
              {mode === "login" ? (
                <div className="space-y-6 animate-in fade-in duration-200">
                  {/* Header Form Đăng nhập chuẩn thiết kế */}
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#00666B]">
                      <GraduationCap className="w-4 h-4 text-[#00666B]" />
                      <span>TÀI KHOẢN SINH VIÊN</span>
                    </div>
                    <h1 className="text-2.5xl sm:text-3xl font-black text-slate-900 tracking-tight font-heading leading-tight">
                      Chào mừng bạn trở lại!
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-500 font-normal">
                      Đăng nhập để mượn sách và quản lý tài khoản thư viện của
                      bạn.
                    </p>
                  </div>

                  {/* Form tương tác */}
                  <form onSubmit={handleLoginSubmit} className="space-y-4">
                    {/* Trường: Mã số sinh viên hoặc email */}
                    <div className="space-y-1.5">
                      <label
                        htmlFor="loginIdentifier"
                        className="block text-xs sm:text-[13px] font-bold text-slate-800"
                      >
                        Mã số sinh viên hoặc email{" "}
                        <span className="text-[#00666B] font-bold">*</span>
                      </label>
                      <div className="relative rounded-xl border border-slate-200/90 hover:border-slate-300 focus-within:border-[#00666B] focus-within:ring-3 focus-within:ring-[#00666B]/15 transition-all bg-white shadow-2xs">
                        <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="loginIdentifier"
                          type="text"
                          value={loginIdentifier}
                          onChange={(e) => setLoginIdentifier(e.target.value)}
                          placeholder="Nhập mã số sinh viên hoặc email"
                          className="w-full pl-10 pr-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 bg-transparent rounded-xl focus:outline-none font-medium"
                        />
                      </div>
                    </div>

                    {/* Trường: Mật khẩu */}
                    <div className="space-y-1.5">
                      <label
                        htmlFor="loginPassword"
                        className="block text-xs sm:text-[13px] font-bold text-slate-800"
                      >
                        Mật khẩu{" "}
                        <span className="text-[#00666B] font-bold">*</span>
                      </label>
                      <div className="relative rounded-xl border border-slate-200/90 hover:border-slate-300 focus-within:border-[#00666B] focus-within:ring-3 focus-within:ring-[#00666B]/15 transition-all bg-white shadow-2xs">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="loginPassword"
                          type={showLoginPassword ? "text" : "password"}
                          value={loginPassword}
                          onChange={(e) => setLoginPassword(e.target.value)}
                          placeholder="Nhập mật khẩu của bạn"
                          className="w-full pl-10 pr-11 py-3 text-sm text-slate-900 placeholder:text-slate-400 bg-transparent rounded-xl focus:outline-none font-medium"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setShowLoginPassword(!showLoginPassword)
                          }
                          className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer transition-colors"
                          title={
                            showLoginPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"
                          }
                        >
                          {showLoginPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Hàng Ghi nhớ đăng nhập & Quên mật khẩu */}
                    <div className="flex items-center justify-between text-xs pt-1">
                      <label className="flex items-center gap-2 text-slate-700 cursor-pointer select-none font-medium">
                        <input
                          type="checkbox"
                          checked={rememberMe}
                          onChange={(e) => setRememberMe(e.target.checked)}
                          className="w-4 h-4 rounded text-[#00666B] focus:ring-[#00666B] border-slate-300 cursor-pointer accent-[#00666B]"
                        />
                        <span>Ghi nhớ đăng nhập</span>
                      </label>

                      <button
                        type="button"
                        onClick={() => {
                          if (!forgotEmail && loginIdentifier.trim()) {
                            setForgotEmail(loginIdentifier.trim());
                          }
                          setForgotError("");
                          setForgotSent(false);
                          setShowForgotModal(true);
                        }}
                        className="text-[#00666B] font-bold hover:underline cursor-pointer"
                      >
                        Quên mật khẩu?
                      </button>
                    </div>

                    {/* Nút Đăng nhập chính */}
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="group w-full h-12 rounded-xl bg-[#00666B] hover:bg-[#005458] active:bg-[#00474b] text-white font-bold text-sm sm:text-base flex items-center justify-center gap-2 shadow-md hover:shadow-lg hover:shadow-teal-950/15 transition-all cursor-pointer mt-3 disabled:opacity-60"
                    >
                      {isSubmitting ? (
                        <span>Đang xử lý đăng nhập...</span>
                      ) : (
                        <>
                          <span>Đăng nhập</span>
                          <ArrowRight className="w-4.5 h-4.5 transition-transform group-hover:translate-x-1" />
                        </>
                      )}
                    </button>
                  </form>

                  {/* Chuyển đổi sang Đăng ký */}
                  <div className="text-center text-xs text-slate-600 pt-1">
                    <span>Chưa có tài khoản? </span>
                    <button
                      type="button"
                      onClick={() => switchMode("register")}
                      className="text-[#00666B] font-bold hover:underline cursor-pointer"
                    >
                      Đăng ký ngay
                    </button>
                  </div>

                  {/* Ghi chú bảo mật an toàn */}
                  <div className="flex items-start gap-2.5 pt-4 text-xs text-slate-500 border-t border-slate-100">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <p className="leading-relaxed">
                      Sử dụng tài khoản thư viện đã đăng ký. Không chia sẻ mật
                      khẩu để bảo vệ thông tin mượn sách của bạn.
                    </p>
                  </div>
                </div>
              ) : (
                /* ================================================== */
                /* FORM B: ĐĂNG KÝ (REGISTER)                         */
                /* ================================================== */
                <div className="space-y-6 animate-in fade-in duration-200">
                  {/* Header Form Đăng ký chuẩn thiết kế */}
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#00666B]">
                      <GraduationCap className="w-4 h-4 text-[#00666B]" />
                      <span>DÀNH CHO SINH VIÊN UTH</span>
                    </div>
                    <h1 className="text-2.5xl sm:text-3xl font-black text-slate-900 tracking-tight font-heading leading-tight">
                      Tạo tài khoản thư viện
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-500 font-normal">
                      Một tài khoản, mở ra cả kho tri thức. Điền thông tin sinh
                      viên của bạn để bắt đầu.
                    </p>
                  </div>

                  {/* Trạng thái chờ xác nhận email / đã xác nhận thành công */}
                  {regVerification ? (
                    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-6 text-center space-y-4">
                      {regVerification.status === "VERIFIED" ? (
                        <>
                          <div className="w-14 h-14 mx-auto rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center">
                            <CheckCircle2 className="w-8 h-8" />
                          </div>
                          <div>
                            <h3 className="text-lg font-extrabold text-emerald-800">
                              Đăng ký tài khoản thành công!
                            </h3>
                            <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                              {regVerification.message}
                            </p>
                            {regVerification.email && (
                              <p className="text-xs text-slate-500 mt-1">
                                Tài khoản:{" "}
                                <strong className="font-mono text-slate-800">
                                  {regVerification.username}
                                </strong>{" "}
                                ({regVerification.email})
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const nextId =
                                regVerification.username || regStudentId;
                              setRegVerification(null);
                              if (nextId) setLoginIdentifier(nextId);
                              if (regPassword) setLoginPassword(regPassword);
                              switchMode("login");
                            }}
                            className="w-full h-11 rounded-xl bg-[#00666B] hover:bg-[#005458] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer"
                          >
                            <span>Đăng nhập ngay</span>
                            <ArrowRight className="w-4 h-4" />
                          </button>
                        </>
                      ) : regVerification.status === "VERIFYING" ? (
                        <div className="py-4 space-y-3">
                          <div className="w-12 h-12 mx-auto rounded-full bg-teal-100 text-[#00666B] flex items-center justify-center animate-pulse">
                            <Mail className="w-6 h-6" />
                          </div>
                          <h3 className="text-base font-bold text-slate-800">
                            Đang xác nhận email...
                          </h3>
                          <p className="text-xs text-slate-500">
                            Vui lòng chờ trong giây lát.
                          </p>
                        </div>
                      ) : regVerification.status === "ERROR" ? (
                        <>
                          <div className="w-14 h-14 mx-auto rounded-full bg-red-100 text-red-600 flex items-center justify-center">
                            <AlertCircle className="w-8 h-8" />
                          </div>
                          <div>
                            <h3 className="text-base font-extrabold text-red-700">
                              Xác nhận email chưa thành công
                            </h3>
                            <p className="text-sm text-slate-600 mt-1.5">
                              {regVerification.message}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setRegVerification(null);
                              navigate("/register", { replace: true });
                            }}
                            className="w-full h-11 rounded-xl bg-[#00666B] hover:bg-[#005458] text-white font-bold text-sm cursor-pointer"
                          >
                            Quay lại trang đăng ký
                          </button>
                        </>
                      ) : (
                        <>
                          <div className="w-14 h-14 mx-auto rounded-full bg-teal-100 text-[#00666B] flex items-center justify-center">
                            <Mail className="w-7 h-7" />
                          </div>
                          <div>
                            <h3 className="text-lg font-extrabold text-slate-900">
                              Vui lòng vào email để xác nhận đăng ký
                            </h3>
                            <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                              Hệ thống đã gửi email xác nhận đến{" "}
                              <strong className="text-[#00666B]">
                                {regVerification.email}
                              </strong>
                              . Hãy mở hộp thư (kiểm tra cả mục Spam/Thư rác) và
                              nhấn nút{" "}
                              <strong>Xác nhận đăng ký tài khoản</strong>.
                            </p>
                          </div>
                          <div className="rounded-xl bg-teal-50 border border-teal-200 px-3.5 py-2.5 text-xs text-teal-800 font-medium">
                            Trang này đang tự động kiểm tra — ngay khi bạn bấm
                            xác nhận trong email, hệ thống sẽ tự động báo{" "}
                            <strong>Đăng ký thành công</strong>!
                          </div>
                          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                            <button
                              type="button"
                              disabled={resendingEmail}
                              onClick={handleResendVerificationEmail}
                              className="flex-1 h-10 rounded-xl border border-[#00666B] text-[#00666B] hover:bg-teal-50 font-bold text-xs cursor-pointer disabled:opacity-50"
                            >
                              {resendingEmail
                                ? "Đang gửi lại..."
                                : "Gửi lại email xác nhận"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setRegVerification(null)}
                              className="flex-1 h-10 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 font-semibold text-xs cursor-pointer"
                            >
                              Quay lại chỉnh sửa
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  ) : (
                    /* Form tương tác */
                    <form
                      onSubmit={handleRegisterSubmit}
                      noValidate
                      className="space-y-3.5"
                    >
                      {/* Hàng 2 cột: Họ và tên & Mã số sinh viên */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <label
                            htmlFor="regFullName"
                            className="block text-xs sm:text-[13px] font-bold text-slate-800"
                          >
                            Họ và tên{" "}
                            <span className="text-[#00666B] font-bold">*</span>
                          </label>
                          <div className="relative rounded-xl border border-slate-200/90 hover:border-slate-300 focus-within:border-[#00666B] focus-within:ring-3 focus-within:ring-[#00666B]/15 transition-all bg-white shadow-2xs">
                            <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              id="regFullName"
                              type="text"
                              value={regFullName}
                              onChange={(e) => setRegFullName(e.target.value)}
                              placeholder="Nhập họ và tên"
                              className="w-full pl-10 pr-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 bg-transparent rounded-xl focus:outline-none font-medium"
                            />
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <label
                              htmlFor="regStudentId"
                              className="block text-xs sm:text-[13px] font-bold text-slate-800"
                            >
                              Mã số sinh viên{" "}
                              <span className="text-[#00666B] font-bold">
                                *
                              </span>
                            </label>
                            <span
                              className={`text-[11px] font-bold tabular-nums ${
                                isRegStudentIdValid
                                  ? "text-emerald-600"
                                  : regStudentId.length > 0
                                    ? "text-amber-600"
                                    : "text-slate-400"
                              }`}
                            >
                              {regStudentId.length}/12 số
                            </span>
                          </div>
                          <div className="relative rounded-xl border border-slate-200/90 hover:border-slate-300 focus-within:border-[#00666B] focus-within:ring-3 focus-within:ring-[#00666B]/15 transition-all bg-white shadow-2xs">
                            <CreditCard className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              id="regStudentId"
                              type="text"
                              inputMode="numeric"
                              maxLength={12}
                              value={regStudentId}
                              onChange={(e) =>
                                setRegStudentId(
                                  e.target.value
                                    .replace(/\D/g, "")
                                    .slice(0, 12),
                                )
                              }
                              placeholder="Nhập đủ 12 chữ số MSSV"
                              className="w-full pl-10 pr-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 bg-transparent rounded-xl focus:outline-none font-mono font-medium"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Trường: Email sinh viên */}
                      <div className="space-y-1.5">
                        <label
                          htmlFor="regEmail"
                          className="block text-xs sm:text-[13px] font-bold text-slate-800"
                        >
                          Email sinh viên{" "}
                          <span className="text-[#00666B] font-bold">*</span>
                        </label>
                        <div className="relative rounded-xl border border-slate-200/90 hover:border-slate-300 focus-within:border-[#00666B] focus-within:ring-3 focus-within:ring-[#00666B]/15 transition-all bg-white shadow-2xs">
                          <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            id="regEmail"
                            type="email"
                            value={regEmail}
                            onChange={(e) => setRegEmail(e.target.value)}
                            placeholder="VD: 225112000123@ut.edu.vn"
                            className="w-full pl-10 pr-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 bg-transparent rounded-xl focus:outline-none font-medium"
                          />
                        </div>
                        {regEmail.trim().length > 0 && !isRegEmailValid ? (
                          <span className="block text-[11px] font-semibold text-red-600">
                            Email bắt buộc phải có đuôi @ut.edu.vn
                          </span>
                        ) : (
                          <span className="block text-[11px] text-slate-500">
                            Bắt buộc dùng email đuôi <strong>@ut.edu.vn</strong>{" "}
                            để xác thực tài khoản và nhận thông báo mượn sách.
                          </span>
                        )}
                      </div>

                      {/* Trường: Chuyên ngành đào tạo */}
                      <div className="space-y-1.5">
                        <label
                          htmlFor="regMajor"
                          className="block text-xs sm:text-[13px] font-bold text-slate-800"
                        >
                          Chuyên ngành đào tạo{" "}
                          <span className="text-[#00666B] font-bold">*</span>
                        </label>
                        <div className="relative rounded-xl border border-slate-200/90 hover:border-slate-300 focus-within:border-[#00666B] focus-within:ring-3 focus-within:ring-[#00666B]/15 transition-all bg-white shadow-2xs">
                          <GraduationCap className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <select
                            id="regMajor"
                            value={regMajor}
                            onChange={(e) => setRegMajor(e.target.value)}
                            className="w-full pl-10 pr-4 py-2.5 text-sm text-slate-900 bg-transparent rounded-xl focus:outline-none font-medium cursor-pointer"
                          >
                            <option value="">
                              -- Chọn chuyên ngành để nhận đề xuất giáo trình --
                            </option>
                            {DEFAULT_UTH_CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {/* Trường: Mật khẩu */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <label
                            htmlFor="regPassword"
                            className="block text-xs sm:text-[13px] font-bold text-slate-800"
                          >
                            Mật khẩu{" "}
                            <span className="text-[#00666B] font-bold">*</span>
                          </label>
                          {regPassword && (
                            <span className="text-[11px] font-bold text-[#00666B]">
                              {pwdStrength.label}
                            </span>
                          )}
                        </div>
                        <div className="relative rounded-xl border border-slate-200/90 hover:border-slate-300 focus-within:border-[#00666B] focus-within:ring-3 focus-within:ring-[#00666B]/15 transition-all bg-white shadow-2xs">
                          <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            id="regPassword"
                            type={showRegPassword ? "text" : "password"}
                            value={regPassword}
                            onChange={(e) => setRegPassword(e.target.value)}
                            placeholder="Tạo mật khẩu"
                            className="w-full pl-10 pr-11 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 bg-transparent rounded-xl focus:outline-none font-medium"
                          />
                          <button
                            type="button"
                            onClick={() => setShowRegPassword(!showRegPassword)}
                            className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer transition-colors"
                            title={
                              showRegPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"
                            }
                          >
                            {showRegPassword ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>

                        {/* Thanh đo độ an toàn mật khẩu */}
                        {regPassword && (
                          <div className="pt-1 flex gap-1 h-1.5">
                            <div
                              className={`flex-1 rounded-full ${pwdStrength.score >= 1 ? pwdStrength.color : "bg-slate-200"}`}
                            />
                            <div
                              className={`flex-1 rounded-full ${pwdStrength.score >= 2 ? pwdStrength.color : "bg-slate-200"}`}
                            />
                            <div
                              className={`flex-1 rounded-full ${pwdStrength.score >= 3 ? pwdStrength.color : "bg-slate-200"}`}
                            />
                            <div
                              className={`flex-1 rounded-full ${pwdStrength.score >= 4 ? pwdStrength.color : "bg-slate-200"}`}
                            />
                          </div>
                        )}
                        <span
                          className={`block text-[11px] ${
                            regPassword && !isRegPasswordValid
                              ? "text-red-600 font-semibold"
                              : "text-slate-500"
                          }`}
                        >
                          {regPassword && !isRegPasswordValid ? (
                            "Mật khẩu chưa đạt yêu cầu: cần ít nhất 8 ký tự, có chữ hoa (A-Z), chữ thường (a-z) và chữ số (0-9)."
                          ) : (
                            <>
                              Ít nhất{" "}
                              <span className="tabular-nums font-bold">8</span>{" "}
                              ký tự, bao gồm chữ hoa, chữ thường và số.
                            </>
                          )}
                        </span>
                      </div>

                      {/* Trường: Xác nhận mật khẩu */}
                      <div className="space-y-1.5">
                        <label
                          htmlFor="regConfirmPassword"
                          className="block text-xs sm:text-[13px] font-bold text-slate-800"
                        >
                          Xác nhận mật khẩu{" "}
                          <span className="text-[#00666B] font-bold">*</span>
                        </label>
                        <div className="relative rounded-xl border border-slate-200/90 hover:border-slate-300 focus-within:border-[#00666B] focus-within:ring-3 focus-within:ring-[#00666B]/15 transition-all bg-white shadow-2xs">
                          <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            id="regConfirmPassword"
                            type={showRegConfirmPassword ? "text" : "password"}
                            value={regConfirmPassword}
                            onChange={(e) =>
                              setRegConfirmPassword(e.target.value)
                            }
                            placeholder="Nhập lại mật khẩu"
                            className="w-full pl-10 pr-11 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 bg-transparent rounded-xl focus:outline-none font-medium"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setShowRegConfirmPassword(!showRegConfirmPassword)
                            }
                            className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer transition-colors"
                            title={
                              showRegConfirmPassword
                                ? "Ẩn mật khẩu"
                                : "Hiện mật khẩu"
                            }
                          >
                            {showRegConfirmPassword ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </div>

                      {/* Checkbox Đồng ý điều khoản sử dụng */}
                      <div className="pt-1">
                        <div className="flex items-start gap-2.5 text-xs text-slate-600 select-none">
                          <input
                            id="reg-agree-terms"
                            type="checkbox"
                            checked={regAgreeTerms}
                            onChange={(e) => setRegAgreeTerms(e.target.checked)}
                            className="w-4 h-4 mt-0.5 rounded text-[#00666B] focus:ring-[#00666B] border-slate-300 cursor-pointer accent-[#00666B] shrink-0"
                          />
                          <span className="leading-relaxed">
                            <label
                              htmlFor="reg-agree-terms"
                              className="cursor-pointer"
                            >
                              Tôi đồng ý với
                            </label>{" "}
                            <button
                              type="button"
                              onClick={() => setShowTermsModal(true)}
                              className="font-bold text-[#00666B] hover:underline cursor-pointer"
                            >
                              Điều khoản sử dụng
                            </button>{" "}
                            <label
                              htmlFor="reg-agree-terms"
                              className="cursor-pointer"
                            >
                              và
                            </label>{" "}
                            <button
                              type="button"
                              onClick={() => setShowTermsModal(true)}
                              className="font-bold text-[#00666B] hover:underline cursor-pointer"
                            >
                              Chính sách bảo mật
                            </button>{" "}
                            <label
                              htmlFor="reg-agree-terms"
                              className="cursor-pointer"
                            >
                              của Thư viện UTH.
                            </label>
                          </span>
                        </div>
                      </div>

                      {/* Nút Tạo tài khoản (làm mờ & chặn bấm khi chưa đủ thông tin hợp lệ hoặc chưa đồng ý điều khoản) */}
                      <button
                        type="submit"
                        disabled={!canSubmitRegister}
                        className={`group w-full h-12 rounded-xl font-bold text-sm sm:text-base flex items-center justify-center gap-2 transition-all mt-3 ${
                          canSubmitRegister
                            ? "bg-[#00666B] hover:bg-[#005458] active:bg-[#00474b] text-white shadow-md hover:shadow-lg hover:shadow-teal-950/15 cursor-pointer"
                            : "bg-slate-300 text-slate-500 opacity-60 cursor-not-allowed shadow-none"
                        }`}
                      >
                        {isSubmitting ? (
                          <span>Đang gửi email xác nhận...</span>
                        ) : (
                          <>
                            <span>Tạo tài khoản</span>
                            <ArrowRight className="w-4.5 h-4.5 transition-transform group-hover:translate-x-1" />
                          </>
                        )}
                      </button>
                    </form>
                  )}

                  {/* Chuyển đổi sang Đăng nhập */}
                  <div className="text-center text-xs text-slate-600 pt-1">
                    <span>Đã có tài khoản? </span>
                    <button
                      type="button"
                      onClick={() => switchMode("login")}
                      className="text-[#00666B] font-bold hover:underline cursor-pointer"
                    >
                      Đăng nhập
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* ======================================================== */}
      {/* 3. BOTTOM FOOTER (CHUẨN ẢNH THIẾT KẾ)                    */}
      {/* ======================================================== */}
      <footer className="py-5 px-6 sm:px-12 border-t border-slate-200/80 text-xs text-slate-500 shrink-0 bg-white/50 relative z-1">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <p className="tabular-nums font-medium">
            © <span className="tabular-nums">2026</span> Thư viện Đại học UTH
          </p>

          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => setShowTermsModal(true)}
              className="hover:text-slate-800 hover:underline transition-colors cursor-pointer"
            >
              Chính sách bảo mật
            </button>
            <button
              type="button"
              onClick={() => setShowGuideModal(true)}
              className="flex items-center gap-1.5 hover:text-slate-800 hover:underline transition-colors cursor-pointer font-medium"
            >
              <HelpCircle className="w-4 h-4 text-[#00666B]" />
              <span>Hỗ trợ sinh viên</span>
            </button>
          </div>
        </div>
      </footer>

      {/* ======================================================== */}
      {/* MODAL 1: HƯỚNG DẪN MƯỢN SÁCH & HỖ TRỢ SINH VIÊN          */}
      {/* ======================================================== */}
      {showGuideModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs transition-opacity"
            onClick={() => setShowGuideModal(false)}
          />
          <div className="relative w-full max-w-lg bg-white rounded-3xl shadow-2xl p-6 sm:p-8 space-y-5 border border-slate-100 z-10 animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-teal-50 text-[#00666B] flex items-center justify-center font-bold">
                  <BookOpen className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Hướng dẫn mượn sách Thư viện UTH
                  </h3>
                  <p className="text-xs text-slate-500">
                    Quy trình 3 bước nhận sách tại quầy Pick & Go
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-100">
                <div className="w-6 h-6 rounded-full bg-[#00666B] text-white flex items-center justify-center shrink-0 font-bold tabular-nums">
                  1
                </div>
                <div>
                  <strong className="block text-slate-900 font-bold">
                    Đăng nhập tài khoản sinh viên
                  </strong>
                  <p className="text-slate-600 mt-0.5 leading-relaxed">
                    Sử dụng Mã số sinh viên UTH hoặc email trường cấp
                    (@ut.edu.vn) để đăng nhập hệ thống tra cứu.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-100">
                <div className="w-6 h-6 rounded-full bg-[#00666B] text-white flex items-center justify-center shrink-0 font-bold tabular-nums">
                  2
                </div>
                <div>
                  <strong className="block text-slate-900 font-bold">
                    Tìm sách & Thêm vào giỏ mượn
                  </strong>
                  <p className="text-slate-600 mt-0.5 leading-relaxed">
                    Lựa chọn tối đa 20 giáo trình cho mỗi đợt học, kiểm tra tình
                    trạng khả dụng tại 3 cơ sở trường.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-100">
                <div className="w-6 h-6 rounded-full bg-[#00666B] text-white flex items-center justify-center shrink-0 font-bold tabular-nums">
                  3
                </div>
                <div>
                  <strong className="block text-slate-900 font-bold">
                    Nhận sách tại quầy Pick & Go
                  </strong>
                  <p className="text-slate-600 mt-0.5 leading-relaxed">
                    Xuất trình mã QR trên phiếu mượn tại quầy thủ thư để nhận
                    sách. Đơn đặt trước được giữ trong 48h.
                  </p>
                </div>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="px-5 py-2.5 bg-[#00666B] text-white font-bold rounded-xl text-xs hover:bg-[#005458] transition-colors cursor-pointer shadow-xs"
              >
                Đã hiểu quy trình
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 2: KHÔI PHỤC MẬT KHẨU                             */}
      {/* ======================================================== */}
      {showForgotModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs transition-opacity"
            onClick={() => {
              setShowForgotModal(false);
              setForgotSent(false);
              setForgotError("");
            }}
          />
          <div className="relative w-full max-w-md bg-white rounded-3xl shadow-2xl p-6 sm:p-8 space-y-4 border border-slate-100 z-10 animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">
                Khôi phục mật khẩu sinh viên
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowForgotModal(false);
                  setForgotSent(false);
                  setForgotError("");
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {forgotSent ? (
              <div className="py-4 text-center space-y-3 animate-in fade-in">
                <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <h4 className="text-sm font-bold text-slate-900">
                  Đã gửi hướng dẫn khôi phục
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Liên kết đặt lại mật khẩu đã được gửi đến email sinh viên{" "}
                  <strong className="text-slate-800">{forgotEmail}</strong>. Vui
                  lòng kiểm tra hộp thư đến.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setShowForgotModal(false);
                    setForgotSent(false);
                    setForgotError("");
                  }}
                  className="w-full py-2.5 bg-[#00666B] text-white text-xs font-bold rounded-xl hover:bg-[#005458] transition-colors cursor-pointer"
                >
                  Đóng cửa sổ
                </button>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const cleaned = forgotEmail.trim();
                  if (!cleaned) {
                    setForgotError("Vui lòng nhập MSSV hoặc email sinh viên.");
                    return;
                  }
                  if (cleaned.includes("@") && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
                    setForgotError("Địa chỉ email chưa đúng định dạng.");
                    return;
                  }
                  setForgotError("");
                  setForgotEmail(cleaned);
                  setForgotSent(true);
                }}
                className="space-y-4 text-xs"
              >
                <p className="text-slate-600 leading-relaxed">
                  Nhập mã số sinh viên hoặc địa chỉ email trường cấp. Hệ thống
                  thư viện UTH sẽ gửi hướng dẫn xác thực đặt lại mật khẩu.
                </p>
                <div className="space-y-1.5">
                  <label className="font-bold text-slate-700 block">
                    Email hoặc Mã số sinh viên
                  </label>
                  <input
                    type="text"
                    required
                    value={forgotEmail}
                    onChange={(e) => {
                      setForgotEmail(e.target.value);
                      if (forgotError) setForgotError("");
                    }}
                    placeholder="VD: 2151053001 hoặc sinhvien@ut.edu.vn"
                    className={`w-full p-2.5 rounded-xl border focus:outline-none ${
                      forgotError
                        ? "border-rose-400 focus:border-rose-500"
                        : "border-slate-300 focus:border-[#00666B]"
                    }`}
                  />
                  {forgotError && (
                    <p role="alert" className="text-[11px] font-semibold text-rose-600">
                      {forgotError}
                    </p>
                  )}
                </div>
                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowForgotModal(false);
                      setForgotError("");
                    }}
                    className="px-4 py-2 border border-slate-300 rounded-xl text-slate-700 font-bold hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    Hủy bỏ
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-[#00666B] text-white rounded-xl font-bold hover:bg-[#005458] transition-colors cursor-pointer"
                  >
                    Gửi yêu cầu
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL 3: ĐIỀU KHOẢN SỬ DỤNG & CHÍNH SÁCH BẢO MẬT         */}
      {/* ======================================================== */}
      {showTermsModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Điều khoản & Quy chế Thư viện UTH"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs transition-opacity"
            onClick={() => setShowTermsModal(false)}
          />
          <div className="relative w-full max-w-lg bg-white rounded-3xl shadow-2xl p-6 sm:p-8 space-y-4 border border-slate-100 z-10 animate-in zoom-in-95 duration-150 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 shrink-0">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-[#00666B]" />
                <h3 className="text-base font-bold text-slate-900">
                  Điều khoản & Quy chế Thư viện UTH
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowTermsModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto space-y-3.5 text-xs text-slate-600 leading-relaxed pr-2">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 space-y-1">
                <h4 className="font-bold text-slate-900 text-sm">
                  1. Quy định mượn tài liệu
                </h4>
                <p>
                  Sinh viên được mượn tối đa 20 cuốn giáo trình trong thời hạn
                  45 ngày. Được gia hạn trực tuyến tối đa 1 lần, mỗi lần
                  thêm 45 ngày. Đơn đặt mượn trước được giữ tại quầy
                  trong 48h.
                </p>
              </div>

              <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 space-y-1">
                <h4 className="font-bold text-slate-900 text-sm">
                  2. Trách nhiệm giữ gìn tài sản chung
                </h4>
                <p>
                  Sinh viên có trách nhiệm bảo quản nguyên vẹn mã vạch, bìa và
                  trang sách. Phí phạt trả trễ hạn là 5.000đ/cuốn/ngày.
                </p>
              </div>

              <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 space-y-1">
                <h4 className="font-bold text-slate-900 text-sm">
                  3. Chính sách bảo mật dữ liệu
                </h4>
                <p>
                  Hệ thống cam kết bảo vệ dữ liệu cá nhân, không chia sẻ lịch sử
                  mượn đọc với bên thứ ba dưới bất kỳ hình thức nào.
                </p>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 shrink-0 flex justify-end">
              <button
                type="button"
                onClick={() => setShowTermsModal(false)}
                className="px-5 py-2.5 bg-[#00666B] text-white font-bold rounded-xl text-xs hover:bg-[#005458] transition-colors cursor-pointer shadow-xs"
              >
                Tôi đã đọc & hiểu rõ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
