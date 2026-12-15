import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Calendar, Lock, MapPin, QrCode, X } from 'lucide-react';
import { computeConsolidatedReturnFinePreview, computeLoanOverdueForDate } from '../../services/returnApi';
import {
  UTH_CAMPUSES,
  normalizeCampusCode,
  getCampusInfo,
  getLocalIsoDate,
  getTimeSlotStatus,
  getFirstAvailableSlot,
} from '../../utils/campusStock';

const RETURN_TIME_SLOTS = [
  { value: '08:00 - 10:30', label: 'Buổi sáng: 08:00 - 10:30' },
  { value: '10:30 - 12:00', label: 'Trưa: 10:30 - 12:00' },
  { value: '14:00 - 16:30', label: 'Buổi chiều: 14:00 - 16:30' },
  { value: '17:00 - 19:30', label: 'Buổi tối: 17:00 - 19:30 (Chỉ CS1)', cs1Only: true },
];

/**
 * ReturnScheduleModal - Modal đặt lịch hẹn trả sách (BR06)
 * Ràng buộc:
 * - Ngày hẹn trả <= hạn trả lớn nhất của các tài liệu được chọn.
 * - Sách mượn ở cơ sở nào bắt buộc phải trả về đúng cơ sở đó (không cho phép gộp nhiều cơ sở vào 1 phiếu).
 * Sử dụng React Portal để overlay phủ kín 100% viewport, không bị che bởi navbar.
 */
export default function ReturnScheduleModal({
  isOpen,
  onClose,
  selectedLoans,
  returnableLoans = [],
  unpaidFines = [],
  allActiveLoans = [],
  selectedIds = [],
  onToggleSelect,
  onToggleSelectAll,
  onSwitchCampusGroup,
  enforcedReturnCampusCode = null,
  appointmentCampus,
  setAppointmentCampus,
  appointmentDate,
  setAppointmentDate,
  maxAllowedDueDate,
  appointmentTimeSlot,
  setAppointmentTimeSlot,
  appointmentNote,
  setAppointmentNote,
  onConfirm,
}) {
  const [todayIso] = useState(() => getLocalIsoDate(0));
  const [activeCampusFilter, setActiveCampusFilter] = useState('ALL');

  const availableLoans = useMemo(
    () =>
      Array.isArray(returnableLoans) && returnableLoans.length > 0
        ? returnableLoans
        : selectedLoans || [],
    [returnableLoans, selectedLoans]
  );

  const campusCounts = useMemo(() => {
    const map = { CS1: 0, CS2: 0, CS3: 0 };
    availableLoans.forEach((item) => {
      const code = normalizeCampusCode(item?.campusCode || item?.pickupCampus || item?.campus) || 'CS1';
      map[code] = (map[code] || 0) + 1;
    });
    return map;
  }, [availableLoans]);

  const activeCampuses = useMemo(
    () => UTH_CAMPUSES.filter((c) => (campusCounts[c.code] || 0) > 0),
    [campusCounts]
  );

  const hookSelectedIds = Array.isArray(selectedIds)
    ? selectedIds
    : (selectedLoans || []).map((item) => item.id);
  const hookSelectedIdSet = new Set(hookSelectedIds);
  const hookSelectedLoans = availableLoans.filter((item) => hookSelectedIdSet.has(item.id));
  const hookLockedCampus =
    enforcedReturnCampusCode ||
    (hookSelectedLoans.length > 0
      ? normalizeCampusCode(
          hookSelectedLoans[0]?.campusCode ||
            hookSelectedLoans[0]?.pickupCampus ||
            hookSelectedLoans[0]?.campus
        ) || 'CS1'
      : 'CS1');

  useEffect(() => {
    if (!isOpen || !setAppointmentTimeSlot) return;
    const currentSlotObj =
      RETURN_TIME_SLOTS.find((s) => s.value === appointmentTimeSlot) || {
        value: appointmentTimeSlot,
      };
    const status = getTimeSlotStatus(currentSlotObj, appointmentDate, hookLockedCampus);
    if (status.disabled) {
      const nextSlot = getFirstAvailableSlot(
        RETURN_TIME_SLOTS,
        appointmentDate,
        hookLockedCampus
      );
      if (nextSlot && nextSlot.value !== appointmentTimeSlot) {
        setAppointmentTimeSlot(nextSlot.value);
      }
    }
  }, [isOpen, appointmentDate, appointmentTimeSlot, hookLockedCampus, setAppointmentTimeSlot]);

  if (!isOpen || typeof document === 'undefined') return null;

  const effectiveSelectedIds = Array.isArray(selectedIds)
    ? selectedIds
    : (selectedLoans || []).map((item) => item.id);
  const selectedIdSet = new Set(effectiveSelectedIds);
  const selectedLoanObjects = availableLoans.filter((item) => selectedIdSet.has(item.id));
  const lockedCampusCode =
    enforcedReturnCampusCode ||
    (selectedLoanObjects.length > 0
      ? normalizeCampusCode(
          selectedLoanObjects[0]?.campusCode ||
            selectedLoanObjects[0]?.pickupCampus ||
            selectedLoanObjects[0]?.campus
        ) || 'CS1'
      : null);
  const lockedCampusInfo = lockedCampusCode ? getCampusInfo(lockedCampusCode) : null;

  const displayedLoans =
    activeCampusFilter === 'ALL'
      ? availableLoans
      : availableLoans.filter(
          (item) =>
            (normalizeCampusCode(item?.campusCode || item?.pickupCampus || item?.campus) || 'CS1') ===
            activeCampusFilter
        );

  const selectedCount = selectedLoanObjects.length;
  const selectAllTargetCampus =
    lockedCampusCode ||
    (activeCampusFilter !== 'ALL' ? activeCampusFilter : activeCampuses[0]?.code || 'CS1');
  const eligibleForSelectAll = availableLoans.filter(
    (item) =>
      (normalizeCampusCode(item?.campusCode || item?.pickupCampus || item?.campus) || 'CS1') ===
      selectAllTargetCampus
  );
  const allEligibleSelected =
    eligibleForSelectAll.length > 0 &&
    eligibleForSelectAll.every((item) => selectedIdSet.has(item.id));

  const activeLoansPool =
    Array.isArray(allActiveLoans) && allActiveLoans.length > 0 ? allActiveLoans : availableLoans;
  const finePreview = computeConsolidatedReturnFinePreview({
    selectedLoans: selectedLoanObjects,
    allActiveLoans: activeLoansPool,
    unpaidFines,
    scheduledReturnDate: appointmentDate,
  });
  const maxAllowedDateIso =
    maxAllowedDueDate instanceof Date
      ? getLocalIsoDate(0, maxAllowedDueDate)
      : maxAllowedDueDate
      ? String(maxAllowedDueDate).slice(0, 10)
      : undefined;
  const appointmentDateDisplay = /^\d{4}-\d{2}-\d{2}/.test(String(appointmentDate || ''))
    ? String(appointmentDate).slice(0, 10).split('-').reverse().join('/')
    : appointmentDate;

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm transition-opacity"
        onClick={onClose}
      />

      <div className="relative w-full max-w-lg bg-white rounded-3xl shadow-2xl overflow-hidden z-10 border border-slate-100 animate-in zoom-in-95 duration-150 flex flex-col max-h-[92vh]">
        {/* Header modal */}
        <div className="bg-[#00666B] p-5 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-white/10 flex items-center justify-center">
              <Calendar className="w-4 h-4 text-teal-200" />
            </div>
            <div>
              <h3 className="text-sm font-bold">Đặt Lịch Hẹn Trả Sách Trực Tuyến</h3>
              <p className="text-[11px] text-teal-100/80">Quầy trả sách nhanh Thư viện UTH</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Nội dung form hẹn lịch */}
        <form onSubmit={onConfirm} className="p-6 space-y-4 overflow-y-auto">
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-semibold text-slate-700">
                Chọn sách đang mượn cần trả (đã chọn {selectedCount}/{availableLoans.length} cuốn):
              </span>
              {typeof onToggleSelectAll === 'function' && eligibleForSelectAll.length > 0 && (
                <button
                  type="button"
                  onClick={() => onToggleSelectAll(!allEligibleSelected, selectAllTargetCampus)}
                  className="text-[11px] font-bold text-[#00666B] hover:underline cursor-pointer shrink-0"
                >
                  {allEligibleSelected
                    ? 'Bỏ chọn tất cả'
                    : `Chọn tất cả (${selectAllTargetCampus})`}
                </button>
              )}
            </div>

            {activeCampuses.length > 1 && (
              <div className="flex items-center gap-1.5 flex-wrap mb-2">
                <button
                  type="button"
                  onClick={() => setActiveCampusFilter('ALL')}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border cursor-pointer transition-colors ${
                    activeCampusFilter === 'ALL'
                      ? 'bg-[#00666B] text-white border-[#00666B]'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Tất cả ({availableLoans.length})
                </button>
                {activeCampuses.map((c) => (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => {
                      setActiveCampusFilter(c.code);
                      if (onSwitchCampusGroup && lockedCampusCode && lockedCampusCode !== c.code) {
                        onSwitchCampusGroup(c.code);
                      }
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border cursor-pointer transition-colors ${
                      activeCampusFilter === c.code
                        ? 'bg-[#00666B] text-white border-[#00666B]'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {c.code} ({campusCounts[c.code]})
                  </button>
                ))}
              </div>
            )}

            {availableLoans.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-500 bg-slate-50 rounded-xl border border-slate-200">
                Hiện chưa có cuốn sách nào ở trạng thái đang mượn để trả.
              </div>
            ) : (
              <div className="max-h-48 overflow-y-auto space-y-1.5 p-2 bg-slate-50 rounded-xl border border-slate-200">
                {displayedLoans.map((item) => {
                  const isChecked = selectedIdSet.has(item.id);
                  const itemCampusCode =
                    normalizeCampusCode(item?.campusCode || item?.pickupCampus || item?.campus) || 'CS1';
                  const isDifferentCampus = Boolean(
                    lockedCampusCode && itemCampusCode !== lockedCampusCode
                  );
                  const projected = computeLoanOverdueForDate(item, appointmentDate);
                  return (
                    <label
                      key={item.id}
                      className={`flex items-center justify-between gap-2.5 text-xs p-2 rounded-lg border transition-colors ${
                        isDifferentCampus
                          ? 'bg-slate-100 border-slate-200 opacity-60 cursor-not-allowed'
                          : isChecked
                          ? 'bg-teal-50/70 border-[#00666B]/40 cursor-pointer'
                          : 'bg-white border-slate-100 hover:border-slate-300 cursor-pointer'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={isDifferentCampus}
                          onChange={() => onToggleSelect && onToggleSelect(item.id)}
                          className="rounded text-[#00666B] focus:ring-[#00666B] cursor-pointer disabled:cursor-not-allowed shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-slate-800 block truncate max-w-[200px]">
                              {item.title}
                            </span>
                            <span
                              className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded border shrink-0 ${
                                isDifferentCampus
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-teal-50 text-[#00666B] border-teal-200'
                              }`}
                            >
                              Mượn tại {itemCampusCode}
                            </span>
                          </div>
                          <span className="text-[10px] font-mono text-slate-500 block">
                            Đơn {item.orderCode} · Hạn: {item.dueDate}
                            {isDifferentCampus ? ' · Khác cơ sở (tạo phiếu riêng)' : ''}
                          </span>
                        </div>
                      </div>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap shrink-0 ${
                          projected.overdueDays > 0 || item.status === 'OVERDUE'
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : item.status === 'WARNING'
                            ? 'bg-amber-50 text-amber-800 border border-amber-200'
                            : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        }`}
                      >
                        {projected.overdueDays > 0
                          ? `Quá hạn ${projected.overdueDays}d${projected.extraDays > 0 ? ` (+${projected.extraDays}d)` : ''}`
                          : item.status === 'OVERDUE'
                          ? `Quá hạn ${Math.abs(item.daysLeft)}d`
                          : item.status === 'WARNING'
                          ? `Còn ${item.daysLeft}d`
                          : `Còn ${item.daysLeft}d`}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
            {availableLoans.length > 0 && selectedCount === 0 && (
              <span className="text-[11px] text-amber-700 font-medium block mt-1.5">
                Vui lòng tick chọn ít nhất 1 cuốn sách cần trả ở danh sách trên.
              </span>
            )}
          </div>

          {/* Địa điểm trả sách bắt buộc theo cơ sở đã mượn */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold text-slate-700">
                Địa điểm trả sách bắt buộc:
              </label>
              <span className="text-[10px] font-bold text-[#00666B] inline-flex items-center gap-1">
                <Lock className="w-3 h-3" />
                Mượn đâu trả đó
              </span>
            </div>
            {lockedCampusInfo ? (
              <div className="w-full p-3 bg-teal-50/70 border border-[#00666B]/40 rounded-xl flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#00666B] text-white font-black text-[11px] font-mono flex items-center justify-center shrink-0">
                  {lockedCampusInfo.code}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <strong className="text-xs text-slate-900">{lockedCampusInfo.fullName}</strong>
                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200">
                      Bắt buộc trả đúng cơ sở
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5 flex items-center gap-1">
                    <MapPin className="w-3 h-3 text-[#00666B] shrink-0" />
                    <span>{lockedCampusInfo.counter} · {lockedCampusInfo.scheduleHours}</span>
                  </p>
                </div>
              </div>
            ) : (
              <div className="w-full p-3 bg-slate-50 border border-dashed border-slate-300 rounded-xl text-[11px] text-slate-500">
                Vui lòng tích chọn sách ở danh sách trên — hệ thống sẽ tự động khóa đúng cơ sở bạn đã mượn.
              </div>
            )}
          </div>

          {/* Chọn ngày hẹn và khung giờ */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                Ngày hẹn trả:
              </label>
              <input
                type="date"
                value={appointmentDate}
                min={todayIso}
                max={maxAllowedDateIso}
                onChange={(e) => setAppointmentDate(e.target.value)}
                className="w-full text-xs p-2.5 bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#00666B]/30 focus:border-[#00666B] outline-none"
                required
              />
              {maxAllowedDueDate && (
                <span className="text-[10px] text-amber-700 block mt-1 font-medium">
                  • BR06: Tối đa đến {maxAllowedDueDate.toLocaleDateString('vi-VN')}
                </span>
              )}
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700 block mb-1">
                Khung giờ tiếp nhận:
              </label>
              <select
                value={appointmentTimeSlot}
                onChange={(e) => setAppointmentTimeSlot(e.target.value)}
                className="w-full text-xs p-2.5 bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#00666B]/30 focus:border-[#00666B] outline-none"
              >
                {RETURN_TIME_SLOTS.map((slot) => {
                  const slotStatus = getTimeSlotStatus(
                    slot,
                    appointmentDate,
                    lockedCampusCode || 'CS1'
                  );
                  return (
                    <option
                      key={slot.value}
                      value={slot.value}
                      disabled={slotStatus.disabled}
                    >
                      {slot.label}
                      {slotStatus.reason === 'PASSED' ? ' (Đã qua ca)' : ''}
                    </option>
                  );
                })}
              </select>
              {!getFirstAvailableSlot(
                RETURN_TIME_SLOTS,
                appointmentDate,
                lockedCampusCode || 'CS1'
              ) && (
                <p className="mt-1 text-[10px] font-medium text-amber-700">
                  Hôm nay đã hết ca tiếp nhận.{' '}
                  <button
                    type="button"
                    onClick={() => setAppointmentDate(getLocalIsoDate(1))}
                    className="underline font-bold hover:text-amber-900 cursor-pointer"
                  >
                    Đổi sang ngày mai
                  </button>
                </p>
              )}
            </div>
          </div>

          {/* Lưu ý hiệu lực trong ngày hẹn */}
          <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 leading-snug">
            <strong>Lưu ý hiệu lực phiếu trả:</strong> Phiếu chỉ có hiệu lực đến hết ngày{' '}
            <strong>{appointmentDateDisplay}</strong>. Nếu hết ngày hẹn vẫn chưa hoàn tất trả sách tại quầy, hệ thống sẽ <strong>tự động hủy phiếu</strong> và tiếp tục cộng dồn ngày quá hạn.
          </div>

          {/* Phí phạt dự kiến khi tạo phiếu trả (tự tách trường hợp phiếu không quá hạn vs có sách quá hạn) */}
          {finePreview.totalPayableAmount > 0 && (
            <div className="p-3 rounded-xl bg-rose-50/90 border border-rose-200 text-xs space-y-2">
              <div className="flex items-center gap-1.5 font-bold text-rose-900">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  {finePreview.ticketLateFee === 0 && finePreview.accountFineAmount > 0
                    ? 'Tài khoản hiện còn sách quá hạn / nợ phạt khác'
                    : 'Phí phạt phiếu trả & nợ tài khoản (có thể thu gộp tại quầy)'}
                </span>
              </div>
              {finePreview.extraDaysFromToday > 0 && (
                <div className="px-2.5 py-1.5 rounded-lg bg-amber-100/80 border border-amber-300 text-[11px] text-amber-950 font-medium">
                  Do bạn hẹn trả vào ngày <strong>{appointmentDateDisplay}</strong> (trễ thêm{' '}
                  <strong>+{finePreview.extraDaysFromToday} ngày</strong> so với hôm nay), tiền phạt được cộng thêm{' '}
                  <strong>{(finePreview.extraDaysFromToday * 5000).toLocaleString('vi-VN')} đ</strong>/cuốn quá hạn.
                </div>
              )}
              {finePreview.ticketLateFee === 0 && finePreview.accountFineAmount > 0 && (
                <p className="text-[11px] text-amber-900 leading-snug">
                  Các sách trong phiếu trả đều đúng hạn. Tài khoản hiện còn sách quá hạn khác (thủ thư có thể tích chọn đóng gộp tại quầy):
                </p>
              )}
              <div className="space-y-1 text-[11px]">
                <div className="flex items-center justify-between text-slate-700">
                  <span>Phí trễ hạn sách trong phiếu:</span>
                  <strong className="text-slate-900">
                    {finePreview.ticketLateFee.toLocaleString('vi-VN')} đ
                  </strong>
                </div>
                {finePreview.selectedFineItems?.length > 0 && (
                  <ul className="pl-3 pt-1 space-y-0.5 text-[10.5px] text-rose-800 border-t border-rose-200/70">
                    {finePreview.selectedFineItems.map((si, idx) => (
                      <li key={idx} className="flex items-center justify-between gap-2">
                        <span className="truncate">
                          • Quá hạn {si.overdueDays} ngày
                          {si.extraDays > 0 ? ` (+${si.extraDays}d hẹn sau)` : ''} - {si.title}
                        </span>
                        <span className="font-semibold shrink-0">
                          {Number(si.amount || 0).toLocaleString('vi-VN')} đ
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {finePreview.accountFineAmount > 0 && (
                  <div className="flex items-center justify-between text-amber-800 pt-1">
                    <span>Sách quá hạn còn lại trên tài khoản (tích chọn tại quầy):</span>
                    <strong>{finePreview.accountFineAmount.toLocaleString('vi-VN')} đ</strong>
                  </div>
                )}
                {finePreview.accountFineItems.length > 0 && (
                  <ul className="pl-3 pt-1 space-y-0.5 text-[10.5px] text-amber-900 border-t border-rose-200/70">
                    {finePreview.accountFineItems.map((fi, idx) => (
                      <li key={idx} className="flex items-center justify-between gap-2">
                        <span className="truncate">
                          • {fi.label}
                          {fi.extraDays > 0 ? ` (+${fi.extraDays}d)` : ''}
                        </span>
                        <span className="font-semibold shrink-0">
                          {Number(fi.amount || 0).toLocaleString('vi-VN')} đ
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex items-center justify-between pt-1.5 border-t border-rose-200 font-bold text-rose-800">
                  <span>
                    {finePreview.ticketLateFee === 0 && finePreview.accountFineAmount > 0
                      ? 'Tổng nợ quá hạn còn lại trên tài khoản:'
                      : 'Tổng dự kiến (nếu đóng gộp toàn bộ):'}
                  </span>
                  <span className="text-sm text-rose-700">
                    {finePreview.totalPayableAmount.toLocaleString('vi-VN')} đ
                  </span>
                </div>
              </div>
              <p className="text-[10px] text-slate-600">
                Phí hư hại (nếu có) sẽ được thủ thư đối soát trực tiếp tại quầy.
              </p>
            </div>
          )}

          {/* Ghi chú */}
          <div>
            <label className="text-xs font-semibold text-slate-700 block mb-1">
              Ghi chú cho thủ thư (nếu có tình trạng rách/hỏng):
            </label>
            <input
              type="text"
              value={appointmentNote}
              onChange={(e) => setAppointmentNote(e.target.value)}
              placeholder="Ví dụ: Bìa sách hơi sờn, sách còn nguyên trang..."
              className="w-full text-xs p-2 bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#00666B]/30 focus:border-[#00666B] outline-none"
            />
          </div>

          {/* Buttons */}
          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-bold rounded-xl transition-colors cursor-pointer"
            >
              Hủy bỏ
            </button>
            <button
              type="submit"
              disabled={
                selectedCount === 0 ||
                !getFirstAvailableSlot(
                  RETURN_TIME_SLOTS,
                  appointmentDate,
                  lockedCampusCode || 'CS1'
                )
              }
              className="px-4 py-2 bg-[#00666B] hover:bg-[#005458] disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-bold rounded-xl transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>
                {selectedCount > 0 ? `Xác nhận & Nhận mã QR (${selectedCount} cuốn)` : 'Xác nhận & Nhận mã QR'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
