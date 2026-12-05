import { describe, expect, it } from 'vitest';
import { findInstantAnswer } from '../data/chatbotKnowledge';

describe('chatbotKnowledge instant FAQ matching', () => {
  it('nhận diện câu hỏi quy định khi nhập không dấu', () => {
    expect(findInstantAnswer('mot lan duoc muon bao nhieu cuon')).toContain('20 cuốn');
  });

  it('nhận diện câu hỏi gia hạn', () => {
    expect(findInstantAnswer('lam sao de gia han sach')).toContain('tối đa');
    expect(findInstantAnswer('lam sao de gia han sach')).toContain('2 lần');
  });

  it('nhận diện phạt trễ hạn', () => {
    expect(findInstantAnswer('tre 4 ngay thi phat bao nhieu')).toContain('5.000');
  });

  it('trả về null khi câu hỏi không thuộc FAQ', () => {
    expect(findInstantAnswer('thoi tiet hom nay the nao')).toBeNull();
  });
});
