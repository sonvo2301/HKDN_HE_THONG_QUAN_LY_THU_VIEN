import React from 'react';
import { Compass, GraduationCap } from 'lucide-react';

/**
 * Thanh điều khiển cho mục "Đề Xuất Cho Bạn":
 * - Đã đăng nhập & có chuyên ngành: chỉ hiện tab chuyên ngành của sinh viên + mục chọn chủ đề khác
 * - Chưa đăng nhập: hiện 4 tab đề xuất
 * - Đã đăng nhập nhưng chưa lưu chuyên ngành: hiện 4 tab + ô chọn chuyên ngành cá nhân
 */
export default function RecommendationControls({
  isAuthenticated,
  userMajor,
  allMajors = [],
  otherMajors = [],
  guestTabs = [],
  guestCategory,
  onSelectGuestCategory,
  selectedTopic,
  onSelectTopic,
  savingMajor = false,
  onSaveMajor,
  compact = false,
}) {
  if (isAuthenticated && userMajor) {
    return (
      <div
        className={
          compact
            ? 'grid grid-cols-2 gap-1.5 w-full py-0.5'
            : 'flex items-center flex-wrap gap-2 py-0.5'
        }
      >
        {/* Tab duy nhất cho chuyên ngành hiện tại của sinh viên */}
        <button
          type="button"
          onClick={() => onSelectTopic('')}
          className={`inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
            compact ? 'min-w-0 w-full justify-center px-2.5 py-1.5' : 'px-3.5 py-1.5'
          } ${
            !selectedTopic
              ? 'bg-[#00666B] text-white shadow-xs'
              : 'bg-white text-slate-700 hover:text-slate-900 border border-slate-200 hover:bg-slate-50'
          }`}
          title={`Ngành của bạn: ${userMajor}`}
        >
          <GraduationCap className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Ngành của bạn: {userMajor}</span>
        </button>

        {/* Nút chọn chủ đề khác để khám phá thêm */}
        <div
          className={
            compact
              ? 'relative flex items-center min-w-0 w-full'
              : 'relative inline-flex items-center'
          }
        >
          <Compass
            className={`w-3.5 h-3.5 absolute ${compact ? 'left-2.5' : 'left-3'} pointer-events-none ${
              selectedTopic ? 'text-[#00666B]' : 'text-slate-500'
            }`}
          />
          <select
            aria-label="Chọn chủ đề khác"
            value={selectedTopic}
            onChange={(e) => onSelectTopic(e.target.value)}
            className={`${
              compact ? 'w-full min-w-0 truncate pl-7 pr-6 py-1.5' : 'pl-8 pr-7 py-1.5'
            } rounded-lg text-xs font-semibold transition-all cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#00666B]/25 ${
              selectedTopic
                ? 'bg-[#e6f4f4] text-[#005559] border border-[#00666B]/40'
                : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            <option value="">Chọn chủ đề khác...</option>
            {otherMajors.map((major) => (
              <option key={major} value={major}>
                {major}
              </option>
            ))}
          </select>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center flex-wrap gap-1.5 py-0.5">
      {guestTabs.map((tab) => (
        <button
          key={tab.key}
          type="button"
          onClick={() => onSelectGuestCategory(tab.key)}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
            guestCategory === tab.key
              ? 'bg-[#00666B] text-white shadow-xs'
              : 'bg-white text-slate-600 hover:text-slate-900 border border-slate-200 hover:bg-slate-50'
          }`}
        >
          {tab.label}
        </button>
      ))}

      {/* Khi đã đăng nhập nhưng tài khoản chưa có chuyên ngành -> cho phép chọn nhanh */}
      {isAuthenticated && !userMajor && typeof onSaveMajor === 'function' && (
        <div className="relative inline-flex items-center ml-0.5">
          <GraduationCap className="w-3.5 h-3.5 text-[#00666B] absolute left-3 pointer-events-none" />
          <select
            aria-label="Chọn chuyên ngành của bạn"
            value=""
            disabled={savingMajor}
            onChange={(e) => {
              if (e.target.value) onSaveMajor(e.target.value);
            }}
            className="pl-8 pr-6 py-1.5 rounded-lg text-xs font-semibold bg-[#e6f4f4] text-[#005559] border border-[#00666B]/30 hover:border-[#00666B] transition-colors cursor-pointer focus:outline-none disabled:opacity-60"
          >
            <option value="">
              {savingMajor ? 'Đang lưu ngành...' : '+ Chọn ngành của bạn'}
            </option>
            {allMajors.map((major) => (
              <option key={major} value={major}>
                {major}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
