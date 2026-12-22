package com.library.enums;

/**
 * Trạng thái lưu thông của từng bản sao vật lý (book_copies)
 * - AVAILABLE: Bản sách đang nằm trên kệ/quầy, sẵn sàng bàn giao (kể cả sách có hư hại nhẹ như rách bìa vẫn lưu thông)
 * - BORROWED: Bản sách đang được sinh viên mượn
 * - LOST: Bản sách đã báo mất (ngừng lưu thông)
 */
public enum BookCopyStatus {
    AVAILABLE,
    BORROWED,
    LOST
}
