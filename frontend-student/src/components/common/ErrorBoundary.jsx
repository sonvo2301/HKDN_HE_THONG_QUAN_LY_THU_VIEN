import React from 'react';
import { RefreshCw, AlertTriangle } from 'lucide-react';
import { logError } from '../../utils/logger';

/**
 * ErrorBoundary - Bắt lỗi render/lazy-chunk đột xuất để tránh trắng màn hình toàn app.
 */
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, errorInfo) {
    logError('[ErrorBoundary] Lỗi giao diện chưa được xử lý:', error, errorInfo);
  }

  handleReload = () => {
    this.setState({ hasError: false });
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="min-h-screen flex flex-col items-center justify-center p-6 bg-slate-50 text-slate-800 text-center select-none"
        >
          <div className="w-14 h-14 rounded-2xl bg-amber-100 border border-amber-200 text-amber-700 flex items-center justify-center mb-4">
            <AlertTriangle className="w-7 h-7" />
          </div>
          <h1 className="text-lg font-bold text-slate-900">
            Đã xảy ra sự cố tạm thời
          </h1>
          <p className="text-sm text-slate-500 mt-1.5 max-w-md">
            Trang web gặp lỗi ngoài ý muốn trong quá trình hiển thị. Vui lòng tải lại trang để tiếp tục sử dụng Thư viện UTH.
          </p>
          <button
            type="button"
            onClick={this.handleReload}
            className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#00666B] hover:bg-[#005458] text-white text-sm font-bold transition-colors cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Tải lại trang</span>
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
