import React from 'react';
import { Users, Laptop, ShoppingBag, Headphones } from 'lucide-react';

/**
 * AcademicServicesSection - Khối hệ sinh thái dịch vụ học thuật UTH (chỉ hiển thị thông tin)
 */
export default function AcademicServicesSection() {
  return (
    <section className="space-y-4" aria-labelledby="heading-services">
      <div className="pb-1">
        <h2 id="heading-services" className="text-lg sm:text-2xl font-black text-slate-900 font-heading tracking-tight">
          Hệ sinh thái dịch vụ học thuật UTH
        </h2>
        <p className="text-xs sm:text-sm text-slate-600 font-medium mt-0.5">
          Các tiện ích số hóa hỗ trợ sinh viên xuyên suốt quá trình học tập và nghiên cứu.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5 lg:gap-6">
        <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-5 shadow-sm flex flex-col justify-start">
          <div className="flex items-center gap-3 mb-2.5">
            <div className="w-11 h-11 rounded-xl bg-teal-50 text-[#00666B] border border-teal-100 flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-slate-900 text-sm leading-snug">
              Phòng Tự Học & Thảo Luận
            </h3>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Trang bị máy lạnh, màn hình tương tác, wifi tốc độ cao và nguồn sạc tại từng bàn học.
          </p>
        </div>

        <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-5 shadow-sm flex flex-col justify-start">
          <div className="flex items-center gap-3 mb-2.5">
            <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-700 border border-blue-100 flex items-center justify-center shrink-0">
              <Laptop className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-slate-900 text-sm leading-snug">
              Giáo Trình Số & E-Book
            </h3>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Truy cập hàng ngàn đầu tài liệu điện tử, luận văn và bài báo khoa học chất lượng cao.
          </p>
        </div>

        <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-5 shadow-sm flex flex-col justify-start">
          <div className="flex items-center gap-3 mb-2.5">
            <div className="w-11 h-11 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 flex items-center justify-center shrink-0">
              <ShoppingBag className="w-5 h-5 text-amber-700" />
            </div>
            <h3 className="font-bold text-slate-900 text-sm leading-snug">
              Nhận Nhanh Pick & Go
            </h3>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Đặt mượn trực tuyến trước, thủ thư chuẩn bị sẵn ra khay riêng, nhận sách dưới 30 giây.
          </p>
        </div>

        <div className="bg-white/95 border border-slate-200/90 rounded-2xl p-5 shadow-sm flex flex-col justify-start">
          <div className="flex items-center gap-3 mb-2.5">
            <div className="w-11 h-11 rounded-xl bg-purple-50 text-purple-700 border border-purple-100 flex items-center justify-center shrink-0">
              <Headphones className="w-5 h-5" />
            </div>
            <h3 className="font-bold text-slate-900 text-sm leading-snug">
              Hỗ Trợ Học Thuật AI
            </h3>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Trợ lý ảo AI túc trực 24/7 giải đáp thắc mắc tài liệu, nội quy thư viện và hướng dẫn nghiên cứu.
          </p>
        </div>
      </div>
    </section>
  );
}
