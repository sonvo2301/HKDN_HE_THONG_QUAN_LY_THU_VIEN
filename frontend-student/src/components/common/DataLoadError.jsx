import React from 'react';
import { AlertCircle } from 'lucide-react';

export default function DataLoadError({ message = 'Không thể tải dữ liệu mới nhất.' }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900"
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <p>{message} Vui lòng thử lại sau.</p>
    </div>
  );
}
