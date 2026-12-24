import React from 'react';

/**
 * BookCardSkeleton - Khung xương Shimmer cho thẻ sách trong lưới hoặc danh sách gọn (TV2 Mobile & TV3 Desktop)
 * Tương đương kích thước BookCard viewMode="grid" (mặc định) hoặc "compact".
 * Dùng animate-pulse của Tailwind, không cần CSS ngoài, không yêu cầu prop bắt buộc.
 */
export default function BookCardSkeleton({ variant = 'grid' } = {}) {
  if (variant === 'compact') {
    return (
      <div
        data-testid="book-card-skeleton"
        aria-hidden="true"
        className="bg-white rounded-2xl border border-slate-200/80 shadow-sm animate-pulse p-3.5 flex items-center justify-between gap-3"
      >
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <div className="w-14 h-20 rounded-lg bg-slate-200 shrink-0" />
          <div className="space-y-2 flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <div className="h-3.5 bg-slate-200 rounded-full w-20" />
              <div className="h-3 bg-slate-200 rounded w-14" />
            </div>
            <div className="h-4 bg-slate-200 rounded w-4/5" />
            <div className="h-3 bg-slate-200 rounded w-3/5" />
            <div className="h-4 bg-slate-200 rounded-md w-24" />
          </div>
        </div>
        <div className="w-20 h-9 bg-slate-200 rounded-xl shrink-0" />
      </div>
    );
  }

  return (
    <div
      data-testid="book-card-skeleton"
      aria-hidden="true"
      className="bg-white rounded-3xl border-2 border-slate-100 shadow-sm animate-pulse flex flex-col overflow-hidden"
    >
      {/* Vùng bìa sách */}
      <div className="bg-slate-200 h-48 sm:h-52 w-full flex items-center justify-center">
        <div className="w-28 h-[9.5rem] rounded-r-lg bg-slate-300" />
      </div>

      {/* Thông tin sách */}
      <div className="p-3.5 flex flex-col gap-2.5">
        <div className="flex justify-between">
          <div className="h-3.5 bg-slate-200 rounded w-16" />
          <div className="h-3.5 bg-slate-200 rounded w-12" />
        </div>
        <div className="space-y-1.5">
          <div className="h-4 bg-slate-200 rounded w-full" />
          <div className="h-4 bg-slate-200 rounded w-5/6" />
        </div>
        <div className="h-3 bg-slate-200 rounded w-3/4" />
        <div className="h-5 bg-slate-200 rounded-lg w-2/3" />
        <div className="pt-2 space-y-2 border-t border-slate-100">
          <div className="h-10 bg-slate-200 rounded-xl w-full" />
        </div>
      </div>
    </div>
  );
}
