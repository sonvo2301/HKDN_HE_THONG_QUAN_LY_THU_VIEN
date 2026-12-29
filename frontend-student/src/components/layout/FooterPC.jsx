import React, { useState } from "react";
import {
  BookOpen,
  MapPin,
  Phone,
  Mail,
  Clock,
  ExternalLink,
  ShieldCheck,
  CheckCircle2,
  Compass,
  BookMarked,
  ShoppingBag,
  ArrowRight,
  History,
  X,
} from "lucide-react";

const FOOTER_GUIDES = {
  duration: {
    title: "Thời hạn & Hạn mức mượn",
    items: [
      "Mỗi sinh viên được mượn đồng thời tối đa 20 cuốn giáo trình và sách tham khảo.",
      "Thời hạn mượn tiêu chuẩn là 45 ngày kể từ ngày thủ thư xác nhận bàn giao tại quầy.",
      "Đơn đặt mượn trực tuyến (Pick & Go) được giữ chỗ trong vòng 48 giờ.",
    ],
  },
  renewal: {
    title: "Chính sách gia hạn trực tuyến",
    items: [
      "Mỗi cuốn sách được gia hạn tối đa 1 lần, mỗi lần cộng thêm 45 ngày kể từ hạn trả cũ.",
      "Không thể gia hạn nếu sinh viên còn sách quá hạn chưa thanh toán phí phạt hoặc sách đang nằm trong phiếu hẹn trả.",
      "Bạn có thể gia hạn online qua mã VietQR hoặc đưa mã QR thẻ bạn đọc để thủ thư gia hạn trực tiếp tại quầy.",
    ],
  },
  preservation: {
    title: "Quy định bảo quản giáo trình & bồi hoàn",
    items: [
      "Sinh viên có trách nhiệm giữ gìn sách nguyên vẹn, không viết vẽ, xé trang hoặc làm rách bìa.",
      "Phí phạt trả trễ hạn là 5.000đ/cuốn/ngày quá hạn.",
      "Trường hợp làm mất hoặc hư hỏng nặng, sinh viên liên hệ quầy thủ thư để được hướng dẫn bồi hoàn đúng quy chế.",
    ],
  },
  rules: {
    title: "Nội quy phòng đọc & khu tự học thông minh",
    items: [
      "Giữ trật tự chung, để điện thoại ở chế độ rung khi học tập trong phòng đọc.",
      "Không mang đồ ăn hoặc thức uống có mùi vào khu vực kệ sách và máy tính tra cứu.",
      "Xuất trình thẻ sinh viên hoặc mã QR thẻ bạn đọc trên Cổng Thư viện khi thủ thư yêu cầu.",
    ],
  },
  faq: {
    title: "Câu hỏi thường gặp dành cho sinh viên (FAQ)",
    items: [
      "Làm sao để nhận sách đã đặt online? Vào mục Sách đang mượn, mở mã QR đơn mượn và quét tại quầy Pick & Go cơ sở đã hẹn.",
      "Có thể mượn sách khác cơ sở không? Hiện sách được giữ tại đúng cơ sở có tồn kho mà bạn chọn khi tạo đơn mượn.",
      "Quên mật khẩu hoặc cần đổi thông tin cá nhân? Vào trang Tài khoản & Thẻ bạn đọc để cập nhật họ tên, số điện thoại, chuyên ngành và đổi mật khẩu.",
    ],
  },
  policy: {
    title: "Quy chế Thư viện UTH",
    items: [
      "Hệ thống phục vụ toàn thể sinh viên, học viên và giảng viên Trường Đại học Giao thông Vận tải TP.HCM.",
      "Mọi giao dịch mượn, trả, gia hạn và phí phạt đều được ghi nhận điện tử và đối soát minh bạch.",
      "Thư viện có quyền tạm khóa quyền mượn mới khi tài khoản có khoản phạt chưa thanh toán hoặc sách quá hạn.",
    ],
  },
  privacy: {
    title: "Chính sách bảo mật thông tin",
    items: [
      "Thông tin cá nhân (MSSV, họ tên, email @ut.edu.vn, số điện thoại) chỉ dùng cho mục đích quản lý mượn trả và gửi nhắc hạn.",
      "Mật khẩu tài khoản được mã hóa một chiều bằng BCrypt trên máy chủ, không lưu dạng văn bản thuần.",
      "Phiên đăng nhập sử dụng JWT Bearer Token; vui lòng đăng xuất khi sử dụng máy tính công cộng.",
    ],
  },
  service: {
    title: "Tiêu chuẩn phục vụ Pick & Go",
    items: [
      "Đơn đặt mượn trực tuyến được thủ thư tiếp nhận và soạn sẵn lên khay giữ chỗ theo đúng ca hẹn.",
      "Hỗ trợ kiểm tra tồn kho theo thời gian thực tại 3 cơ sở Bình Thạnh, Thủ Đức và Quận 12.",
      "Nhắc hạn trả tự động trước hạn qua thông báo trên cổng sinh viên và email.",
    ],
  },
};

export default function FooterPC({ setActiveTab, onOpenCart, totalTitles, onFilterCatalog }) {
  const [activeGuideKey, setActiveGuideKey] = useState(null);
  const activeGuide = activeGuideKey ? FOOTER_GUIDES[activeGuideKey] : null;

  const handleNav = (tab) => {
    if (setActiveTab) {
      setActiveTab(tab);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleCatalogFilter = (filters) => {
    if (onFilterCatalog) {
      onFilterCatalog(filters);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    handleNav("catalog");
  };

  return (
    <footer
      className="bg-[#00282b] text-slate-200 border-t border-[#00383d] mt-16 select-none"
      aria-label="Chân trang Thư viện UTH"
    >
      {/* 1. Dải cam kết & Giá trị nổi bật */}
      <div className="border-b border-teal-900/60 bg-[#001f22]">
        <div className="max-w-[1560px] mx-auto px-4 sm:px-6 lg:px-10 py-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-teal-800/60 border border-teal-600/40 text-teal-300 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <div>
                <strong className="block text-white font-semibold">
                  Quy trình Pick & Go
                </strong>
                <span className="text-teal-200/80 text-[11px]">
                  Nhận sách nhanh tại quầy
                </span>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-teal-800/60 border border-teal-600/40 text-teal-300 flex items-center justify-center shrink-0">
                <BookOpen className="w-4 h-4" />
              </div>
              <div>
                <strong className="block text-white font-semibold">
                  {Number(totalTitles) > 0
                    ? `${Number(totalTitles).toLocaleString("vi-VN")} Đầu sách`
                    : "Kho giáo trình số"}
                </strong>
                <span className="text-teal-200/80 text-[11px]">
                  Giáo trình chính quy & tham khảo
                </span>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-teal-800/60 border border-teal-600/40 text-teal-300 flex items-center justify-center shrink-0">
                <Clock className="w-4 h-4" />
              </div>
              <div>
                <strong className="block text-white font-semibold">
                  Gia hạn trực tuyến
                </strong>
                <span className="text-teal-200/80 text-[11px]">
                  Thao tác 1 chạm mọi lúc 24/7
                </span>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-teal-800/60 border border-teal-600/40 text-teal-300 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div>
                <strong className="block text-white font-semibold">
                  Minh bạch 100%
                </strong>
                <span className="text-teal-200/80 text-[11px]">
                  Thông báo hạn trả tự động
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Lưới nội dung chân trang 4 cột */}
      <div className="max-w-[1560px] mx-auto px-4 sm:px-6 lg:px-10 py-12 lg:py-14">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8 lg:gap-10">
          {/* CỘT 1: THƯ VIỆN UTH */}
          <div className="space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-white flex items-center justify-center text-[#00666B] shadow-sm shrink-0">
                <BookOpen className="w-5 h-5 text-[#00666B]" />
              </div>
              <div>
                <h3 className="text-base font-black text-white font-heading tracking-tight leading-none">
                  Thư viện <span className="text-teal-300">UTH</span>
                </h3>
                <p className="text-[10px] text-teal-200/80 mt-1">
                  Đại học Giao thông Vận tải TP.HCM
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Cổng thư viện số thông minh phục vụ học tập, nghiên cứu và sáng
              tạo cho toàn thể giảng viên, học viên và sinh viên trường Đại học
              Giao thông Vận tải TP.HCM.
            </p>

            <div className="pt-2 border-t border-teal-900/60 space-y-1.5 text-xs text-teal-100/90">
              <div className="flex items-start gap-2">
                <Clock className="w-3.5 h-3.5 text-teal-300 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-white">
                    Thứ 2 – Thứ 7:
                  </span>{" "}
                  07:30 – 20:30
                </div>
              </div>
              <div className="flex items-start gap-2">
                <Clock className="w-3.5 h-3.5 text-teal-300 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-white">Chủ nhật:</span>{" "}
                  08:00 – 17:00
                </div>
              </div>
            </div>
          </div>

          {/* CỘT 2: TRA CỨU & DỊCH VỤ TRỰC TUYẾN */}
          <div className="space-y-3.5">
            <h4 className="text-sm font-bold text-white uppercase tracking-wider font-heading">
              Tra Cứu & Dịch Vụ
            </h4>
            <ul className="space-y-2.5 text-xs text-slate-300">
              <li>
                <button
                  type="button"
                  onClick={() => handleNav("home")}
                  className="hover:text-teal-300 transition-colors flex items-center gap-1.5 cursor-pointer text-left"
                >
                  <ArrowRight className="w-3 h-3 text-teal-400 shrink-0" />
                  <span>Trang chủ sinh viên</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleNav("catalog")}
                  className="hover:text-teal-300 transition-colors flex items-center gap-1.5 cursor-pointer text-left"
                >
                  <Compass className="w-3 h-3 text-teal-400 shrink-0" />
                  <span>Kho Sách & Giáo Trình Chính Quy</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleNav("loans")}
                  className="hover:text-teal-300 transition-colors flex items-center gap-1.5 cursor-pointer text-left"
                >
                  <BookMarked className="w-3 h-3 text-teal-400 shrink-0" />
                  <span>Hồ sơ mượn & Gia hạn trực tuyến</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleNav("history")}
                  className="hover:text-teal-300 transition-colors flex items-center gap-1.5 cursor-pointer text-left"
                >
                  <History className="w-3 h-3 text-teal-400 shrink-0" />
                  <span>Lịch sử mượn trả & Đối soát phạt</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onOpenCart && onOpenCart()}
                  className="hover:text-teal-300 transition-colors flex items-center gap-1.5 cursor-pointer text-left"
                >
                  <ShoppingBag className="w-3 h-3 text-teal-400 shrink-0" />
                  <span>Giỏ mượn sách hẹn trước (Pick & Go)</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleCatalogFilter({ type: "Sách chuyên ngành" })}
                  className="hover:text-teal-300 transition-colors flex items-center gap-1.5 cursor-pointer text-left"
                >
                  <ExternalLink className="w-3 h-3 text-teal-400 shrink-0" />
                  <span>Sách chuyên ngành & tài liệu nghiên cứu</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => handleCatalogFilter({ type: "Sách tham khảo" })}
                  className="hover:text-teal-300 transition-colors flex items-center gap-1.5 cursor-pointer text-left"
                >
                  <ExternalLink className="w-3 h-3 text-teal-400 shrink-0" />
                  <span>Sách tham khảo & tài liệu học tập</span>
                </button>
              </li>
            </ul>
          </div>

          {/* CỘT 3: HƯỚNG DẪN & QUY ĐỊNH */}
          <div className="space-y-3.5">
            <h4 className="text-sm font-bold text-white uppercase tracking-wider font-heading">
              Hướng Dẫn & Quy Định
            </h4>
            <ul className="space-y-2.5 text-xs text-slate-300">
              <li>
                <button
                  type="button"
                  onClick={() => handleNav("loans")}
                  className="hover:text-teal-300 transition-colors flex items-center gap-1.5 cursor-pointer text-left"
                >
                  <ArrowRight className="w-3 h-3 text-teal-400 shrink-0" />
                  <span>Quy trình quét mã QR nhận tài liệu</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => setActiveGuideKey("duration")}
                  className="hover:text-teal-300 transition-colors flex items-center gap-1.5 cursor-pointer text-left"
                >
                  <ArrowRight className="w-3 h-3 text-teal-400 shrink-0" />
                  <span>Thời hạn mượn: Tối đa 20 cuốn / 45 ngày</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => setActiveGuideKey("renewal")}
                  className="hover:text-teal-300 transition-colors flex items-center gap-1.5 cursor-pointer text-left"
                >
                  <ArrowRight className="w-3 h-3 text-teal-400 shrink-0" />
                  <span>Chính sách gia hạn trực tuyến thêm 45 ngày</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => setActiveGuideKey("preservation")}
                  className="hover:text-teal-300 transition-colors flex items-center gap-1.5 cursor-pointer text-left"
                >
                  <ArrowRight className="w-3 h-3 text-teal-400 shrink-0" />
                  <span>Quy định bảo quản giáo trình & bồi hoàn</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => setActiveGuideKey("rules")}
                  className="hover:text-teal-300 transition-colors flex items-center gap-1.5 cursor-pointer text-left"
                >
                  <ArrowRight className="w-3 h-3 text-teal-400 shrink-0" />
                  <span>Nội quy phòng đọc & khu tự học thông minh</span>
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => setActiveGuideKey("faq")}
                  className="hover:text-teal-300 transition-colors flex items-center gap-1.5 cursor-pointer text-left"
                >
                  <ArrowRight className="w-3 h-3 text-teal-400 shrink-0" />
                  <span>Câu hỏi thường gặp dành cho tân sinh viên (FAQ)</span>
                </button>
              </li>
            </ul>
          </div>

          {/* CỘT 4: CƠ SỞ & THÔNG TIN LIÊN HỆ */}
          <div className="space-y-3.5">
            <h4 className="text-sm font-bold text-white uppercase tracking-wider font-heading">
              Hệ Thống Cơ Sở & Liên Hệ
            </h4>
            <div className="space-y-3 text-xs text-slate-300 leading-relaxed">
              <div className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-teal-300 shrink-0 mt-0.5" />
                <div>
                  <strong className="block text-white font-medium">
                    Cơ sở 1:
                  </strong>
                  <span>Số 2, Đường Võ Oanh, P.25, Q. Bình Thạnh, TP.HCM</span>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-teal-300 shrink-0 mt-0.5" />
                <div>
                  <strong className="block text-white font-medium">
                    Cơ sở 2:
                  </strong>
                  <span>
                    Số 10, Đường số 12, P. An Khánh, TP. Thủ Đức, TP.HCM
                  </span>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-teal-300 shrink-0 mt-0.5" />
                <div>
                  <strong className="block text-white font-medium">
                    Cơ sở 3:
                  </strong>
                  <span>
                    Số 70, Đường Tô Ký, P. Trung Mỹ Tây, Quận 12, TP.HCM
                  </span>
                </div>
              </div>

              <div className="flex items-start gap-2.5 pt-1">
                <Phone className="w-4 h-4 text-teal-300 shrink-0 mt-0.5" />
                <div>
                  <span className="text-slate-400 block text-[11px]">
                    Tổng đài hỗ trợ mượn trả:
                  </span>
                  <a
                    href="tel:02838992862"
                    className="text-white hover:text-teal-300 font-bold transition-colors"
                  >
                    (028) 3899 2862 - Nhánh 104
                  </a>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <Mail className="w-4 h-4 text-teal-300 shrink-0 mt-0.5" />
                <div>
                  <span className="text-slate-400 block text-[11px]">
                    Hộp thư giải đáp trực tuyến:
                  </span>
                  <a
                    href="mailto:thuvienuth@gmail.com"
                    className="text-white hover:text-teal-300 font-medium transition-colors"
                  >
                    thuvienuth@gmail.com
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Dải bản quyền & Tiêu chuẩn hệ thống dưới cùng */}
      <div className="border-t border-teal-900/60 bg-[#001c1e] text-[11px] text-slate-400">
        <div className="max-w-[1560px] mx-auto px-4 sm:px-6 lg:px-10 py-5 flex flex-col md:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-center md:text-left flex-wrap">
            <span className="font-bold text-slate-200">
              &copy; 2026 Thư viện Trường Đại học Giao thông Vận tải TP.HCM
              (UTH).
            </span>
            <span className="hidden sm:inline text-slate-600">|</span>
            <span>Bảo lưu mọi quyền.</span>
          </div>

          <div className="flex items-center gap-4 text-slate-400 text-center flex-wrap">
            <button
              type="button"
              onClick={() => setActiveGuideKey("policy")}
              className="hover:text-slate-200 cursor-pointer transition-colors"
            >
              Quy chế Thư viện
            </button>
            <span>·</span>
            <button
              type="button"
              onClick={() => setActiveGuideKey("privacy")}
              className="hover:text-slate-200 cursor-pointer transition-colors"
            >
              Chính sách bảo mật
            </button>
            <span>·</span>
            <button
              type="button"
              onClick={() => setActiveGuideKey("service")}
              className="hover:text-slate-200 cursor-pointer transition-colors"
            >
              Tiêu chuẩn phục vụ nhanh
            </button>
          </div>
        </div>
      </div>

      {/* Modal hiển thị quy định, hướng dẫn & FAQ */}
      {activeGuide && (
        <div
          className="fixed inset-0 z-[10060] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="footer-guide-title"
        >
          <div
            className="fixed inset-0 bg-slate-950/65 backdrop-blur-xs"
            onClick={() => setActiveGuideKey(null)}
          />
          <div className="relative z-10 w-full max-w-lg bg-white text-slate-800 rounded-3xl shadow-2xl border border-slate-200 overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="bg-[#00666B] px-6 py-4 text-white flex items-center justify-between gap-3">
              <h3 id="footer-guide-title" className="text-base font-bold leading-snug">
                {activeGuide.title}
              </h3>
              <button
                type="button"
                onClick={() => setActiveGuideKey(null)}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                aria-label="Đóng hướng dẫn"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-3 text-sm text-slate-700 leading-relaxed">
              <ul className="space-y-2.5">
                {activeGuide.items.map((line, idx) => (
                  <li key={idx} className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#00666B] shrink-0 mt-0.5" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setActiveGuideKey(null)}
                className="px-4 py-2 rounded-xl bg-[#00666B] hover:bg-[#005256] text-white text-xs font-bold cursor-pointer transition-colors"
              >
                Đã hiểu
              </button>
            </div>
          </div>
        </div>
      )}
    </footer>
  );
}
