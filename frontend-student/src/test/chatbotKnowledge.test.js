import { describe, expect, it } from "vitest";
import { findInstantAnswer } from "../data/chatbotKnowledge";

describe("chatbotKnowledge instant FAQ matching", () => {
  it("nhận diện câu hỏi quy định khi nhập không dấu", () => {
    const answer = findInstantAnswer("mot lan duoc muon bao nhieu cuon");
    expect(answer).toContain("20 cuốn");
    expect(answer).toContain("45 ngày");
  });

  it("nhận diện câu hỏi gia hạn với tên mục chuẩn Sách đang mượn", () => {
    const answer = findInstantAnswer("lam sao de gia han sach");
    expect(answer).toContain("tối đa");
    expect(answer).toContain("1 lần");
    expect(answer).toContain("Sách đang mượn");
  });

  it("nhận diện phạt trễ hạn BR04", () => {
    expect(findInstantAnswer("tre 4 ngay thi phat bao nhieu")).toContain(
      "5.000",
    );
  });

  it("nhận diện quy trình Pick & Go và thời hạn giữ 48 giờ (BR05)", () => {
    const answer = findInstantAnswer("huong dan lay sach pick & go");
    expect(answer).toContain("48 giờ");
    expect(answer).toContain("/checkout");
  });

  it("nhận diện quy trình tạo phiếu hẹn trả QR (BR06)", () => {
    const answer = findInstantAnswer("tao phieu hen tra sach");
    expect(answer).toContain("RT-");
    expect(answer).toContain("tối đa 3 ngày");
  });

  it("nhận diện sơ đồ 12 chuyên ngành và vị trí kệ A1-D3", () => {
    const answer = findInstantAnswer("vi tri ke sach 12 nganh o dau");
    expect(answer).toContain("A1");
    expect(answer).toContain("D3");
  });

  it("trả về null khi câu hỏi không thuộc FAQ", () => {
    expect(findInstantAnswer("thoi tiet hom nay the nao")).toBeNull();
  });
});
