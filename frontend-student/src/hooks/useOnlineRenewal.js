import { useEffect, useMemo, useRef, useState } from 'react';
import paymentApi from '../services/paymentApi';
import { LIBRARY_POLICY, APP_EVENTS } from '../constants/libraryConfig';
import { emitAppEvent } from '../utils/appEvents';

/**
 * Hook quản lý toàn bộ nghiệp vụ gia hạn sách (Online VietQR SePay + Quầy trực tiếp).
 */
export function useOnlineRenewal({
  isOpen,
  renewableLoans = [],
  onRenewalSuccess,
  onShowToast,
}) {
  const [activeTab, setActiveTab] = useState('online'); // 'online' | 'desk'
  const [selectedIds, setSelectedIds] = useState([]);
  const [loadingQr, setLoadingQr] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [session, setSession] = useState(null);
  const [paidResult, setPaidResult] = useState(null);
  const [copiedField, setCopiedField] = useState('');
  const [studentQr, setStudentQr] = useState(null);
  const [loadingStudentQr, setLoadingStudentQr] = useState(false);
  const confirmedRef = useRef(false);
  const successCbRef = useRef(onRenewalSuccess);
  const showToastRef = useRef(onShowToast);
  const copyTimerRef = useRef(null);

  useEffect(() => {
    successCbRef.current = onRenewalSuccess;
    showToastRef.current = onShowToast;
  }, [onRenewalSuccess, onShowToast]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const eligibleLoans = useMemo(() => {
    return (Array.isArray(renewableLoans) ? renewableLoans : []).filter(
      (loan) => (loan.renewCount ?? loan.renewalCount ?? 0) < LIBRARY_POLICY.MAX_RENEWALS_ALLOWED
    );
  }, [renewableLoans]);

  useEffect(() => {
    if (!isOpen) {
      setActiveTab('online');
      setSelectedIds([]);
      setSession(null);
      setPaidResult(null);
      setStudentQr(null);
      setErrorMsg('');
      confirmedRef.current = false;
      return;
    }
    setSelectedIds([]);
    setSession(null);
    setPaidResult(null);
    setErrorMsg('');
    confirmedRef.current = false;
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || activeTab !== 'desk' || studentQr) return undefined;
    let cancelled = false;
    setLoadingStudentQr(true);
    paymentApi
      .getMyStudentCardQr()
      .then((data) => {
        if (!cancelled) setStudentQr(data);
      })
      .catch(() => {
        /* Giữ fallback hiển thị MSSV khi không tải được ảnh QR */
      })
      .finally(() => {
        if (!cancelled) setLoadingStudentQr(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeTab, studentQr]);

  useEffect(() => {
    if (!isOpen || !session?.sessionId || paidResult) return undefined;
    let cancelled = false;
    const timer = setInterval(async () => {
      if (cancelled || confirmedRef.current) return;
      try {
        const res = await paymentApi.getOnlineRenewalStatus(session.sessionId);
        if (!cancelled && res?.status === 'PAID' && !confirmedRef.current) {
          confirmedRef.current = true;
          setPaidResult(res);
          emitAppEvent(APP_EVENTS.ORDERS_CHANGED);
          showToastRef.current?.(
            'Thanh toán thành công! Đã gia hạn sách (+45 ngày cộng dồn từ hạn trả cũ).'
          );
          successCbRef.current?.(res);
        } else if (!cancelled && res?.status === 'EXPIRED') {
          setErrorMsg('Phiên mã QR đã hết hạn (30 phút). Vui lòng tạo lại mã QR.');
        }
      } catch {
        // Bỏ qua lỗi mạng tạm thời
      }
    }, 2500);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [isOpen, session?.sessionId, paidResult]);

  const toggleSelect = (detailId) => {
    setErrorMsg('');
    setSelectedIds((prev) =>
      prev.includes(detailId) ? prev.filter((id) => id !== detailId) : [...prev, detailId]
    );
  };

  const allEligibleSelected =
    eligibleLoans.length > 0 &&
    eligibleLoans.every((loan) => selectedIds.includes(loan.borrowDetailId ?? loan.id));

  const toggleSelectAll = () => {
    setErrorMsg('');
    if (allEligibleSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(eligibleLoans.map((loan) => loan.borrowDetailId ?? loan.id));
    }
  };

  const totalFee = selectedIds.length * LIBRARY_POLICY.ONLINE_RENEWAL_FEE_PER_BOOK;

  const handleCreateRenewalQr = async () => {
    if (selectedIds.length === 0) {
      setErrorMsg('Vui lòng tích chọn ít nhất 1 cuốn sách cần gia hạn online.');
      return;
    }
    setLoadingQr(true);
    setErrorMsg('');
    setPaidResult(null);
    confirmedRef.current = false;
    try {
      const data = await paymentApi.createOnlineRenewalQr(selectedIds);
      setSession(data);
    } catch (err) {
      setErrorMsg(err?.message || 'Không thể khởi tạo mã QR gia hạn online.');
    } finally {
      setLoadingQr(false);
    }
  };

  const handleManualConfirm = async () => {
    if (!session?.sessionId || confirming || paidResult) return;
    setConfirming(true);
    setErrorMsg('');
    try {
      const res = await paymentApi.confirmOnlineRenewal(session.sessionId);
      confirmedRef.current = true;
      setPaidResult(res);
      emitAppEvent(APP_EVENTS.ORDERS_CHANGED);
      showToastRef.current?.('Gia hạn sách online (+45 ngày) thành công!');
      successCbRef.current?.(res);
    } catch (err) {
      setErrorMsg(err?.message || 'Không thể xác nhận thanh toán gia hạn.');
    } finally {
      setConfirming(false);
    }
  };

  const handleCopy = (field, value) => {
    if (!navigator?.clipboard) return;
    navigator.clipboard.writeText(String(value || '')).catch(() => {});
    setCopiedField(field);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedField(''), 1800);
  };

  return {
    activeTab,
    setActiveTab,
    selectedIds,
    loadingQr,
    confirming,
    errorMsg,
    setErrorMsg,
    session,
    setSession,
    paidResult,
    setPaidResult,
    copiedField,
    studentQr,
    loadingStudentQr,
    eligibleLoans,
    allEligibleSelected,
    totalFee,
    toggleSelect,
    toggleSelectAll,
    handleCreateRenewalQr,
    handleManualConfirm,
    handleCopy,
  };
}

export default useOnlineRenewal;
