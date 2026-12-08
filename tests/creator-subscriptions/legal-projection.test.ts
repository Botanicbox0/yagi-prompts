import { describe, expect, it } from "vitest";
import { LEGAL_DOCS, legalDocument } from "@/lib/legal/documents";
import { SUBSCRIPTION_WITH_SINGLE_PURCHASE_NOTE, subscriptionLegalDocument } from "@/lib/creator-subscriptions/legal-projection";
import {
  SUBSCRIPTION_PREPARING_NOTICE,
  SUBSCRIPTION_TERMS_DRAFT,
  SUBSCRIPTION_TERMS_VERSION,
} from "@/lib/creator-subscriptions/legal";
import { subscriptionTermsDigest } from "@/lib/creator-subscriptions/evidence";

describe("approved monthly legal projection", () => {
  it("replaces only template article 4 and preserves the complete brand campaign article in both languages", () => {
    for (const locale of ["ko", "en"] as const) {
      const source = legalDocument("terms", locale).body;
      const heading =
        locale === "ko"
          ? "## 제4조의2 (브랜드 캠페인 서비스 대금)"
          : "## 4A. Brand campaign service payments";
      const start = source.indexOf(heading);
      const end = source.indexOf("\n## ", start + heading.length);
      expect(start).toBeGreaterThan(0);
      const brandArticle = source.slice(start, end).trim();
      for (const approved of [false, true]) {
        const projected = subscriptionLegalDocument(
          "terms",
          locale,
          approved,
        ).body;
        expect(projected).toContain(brandArticle);
        expect(projected.split(heading)).toHaveLength(2);
        expect(projected).toContain(
          locale === "ko"
            ? "월 구독은 가입 화면의 플랜 금액"
            : "A monthly subscription uses the plan price",
        );
        expect(projected).not.toContain(
          locale === "ko"
            ? "## 제4조 (템플릿 결과물 결제)"
            : "## 4. Payment for template results",
        );
      }
    }
  });
  it("preserves all section 8 brand campaign refund conditions when projecting monthly refund terms", () => {
    for (const locale of ["ko", "en"] as const) {
      const source = legalDocument("refund", locale).body;
      const campaign = source
        .slice(source.indexOf("## 8."))
        .trim();
      for (const approved of [false, true]) {
        const projected = subscriptionLegalDocument(
          "refund",
          locale,
          approved,
        ).body;
        expect(projected).toContain(campaign.replace(/^## /gm, "### "));
        expect(projected).not.toMatch(/not a subscription|정기결제가 아닌/);
      }
    }
  });
  it("publishes preparing monthly terms and refunds without treating publication as launch approval", () => {
    for (const locale of ["ko", "en"] as const) {
      const terms = subscriptionLegalDocument("terms", locale, false);
      const refund = subscriptionLegalDocument("refund", locale, false);
      expect(terms.body).toContain(
        locale === "ko"
          ? "월 구독은 현재 준비 중"
          : "Monthly subscriptions are being prepared",
      );
      expect(refund.body).toContain(
        locale === "ko"
          ? "월 구독의 해지와 환불"
          : "Monthly subscription cancellation and refunds",
      );
      expect(refund.summary).toContain(
        locale === "ko" ? "월 구독" : "monthly subscriptions",
      );
      expect(subscriptionLegalDocument("privacy", locale, false)).toBe(
        legalDocument("privacy", locale),
      );
    }
  });
  it("keeps preparing and approved policies identical apart from the notice and covers 4-tier unified credits", () => {
    for (const locale of ["ko", "en"] as const)
      for (const doc of ["terms", "refund"] as const) {
        const approved = subscriptionLegalDocument(doc, locale, true).body;
        const preparing = subscriptionLegalDocument(doc, locale, false).body;
        expect(preparing).toBe(
          `${SUBSCRIPTION_PREPARING_NOTICE[locale]}\n\n${approved}`,
        );
        expect(approved).not.toContain(SUBSCRIPTION_PREPARING_NOTICE[locale]);
        if (doc === "terms") {
          expect(approved).toContain(
            locale === "ko"
              ? "스타터는 월 4,900원(월 430 크레딧 · 이미지 전용)"
              : "Starter costs KRW 4,900/month (430 credits · images only)",
          );
          expect(approved).toContain(
            locale === "ko"
              ? "완성 알림이 이메일로 발송됩니다"
              : "an email tells you when a result is ready",
          );
        }
      }
  });
  it("removes conflicting single-purchase payment text while preserving own-face verification", () => {
    for (const locale of ["ko", "en"] as const) {
      const terms = subscriptionLegalDocument("terms", locale, true).body;
      expect(terms).toContain(
        SUBSCRIPTION_TERMS_DRAFT[locale].replace(/^## /gm, "### "),
      );
      expect(terms).not.toMatch(
        /정기결제가 아닙니다|This is not a subscription/,
      );
      expect(terms).toContain(
        locale === "ko"
          ? "계정마다 하나뿐인 인물 자산 그룹"
          : "the one likeness asset group",
      );
    }
  });
  it("separates monthly refund rights from brand campaign section 8 and explains OpenAI processing", () => {
    const refund = subscriptionLegalDocument("refund", "ko", true).body;
    expect(refund.indexOf("월 구독의 해지와 환불")).toBeLessThan(
      refund.indexOf("8. 브랜드 캠페인 서비스 대금"),
    );
    expect(refund).toContain("현재 결제 기간의 크레딧을 사용하지 않았고");
    expect(refund).toContain("관련 법령에 따른 권리");
    const privacy = subscriptionLegalDocument("privacy", "ko", true).body;
    expect(privacy).toContain("참고 이미지 최대 3장");
    expect(privacy).toContain(
      "원본 제작 프롬프트와 얼굴 기준 사진은 이 요청에 포함하지 않습니다",
    );
    expect(privacy).toContain("최대 30일");
    expect(privacy).not.toContain("즉시 삭제됩니다");
    expect(subscriptionTermsDigest()).toMatch(/^[a-f0-9]{64}$/);
  });
  it("while single purchase is still sold, keeps Article 4 and the single-purchase refund clauses and adds the monthly terms after them", () => {
    for (const locale of ["ko", "en"] as const) {
      const ko = locale === "ko";
      const singleArticle = ko ? "## 제4조 (템플릿 결과물 결제)" : "## 4. Payment for template results";
      const monthlyArticle = ko ? "## 제4조 (결제)" : "## 4. Payment\n";
      const retired = ko ? "단건 결제는 제공하지 않습니다" : "one-time template purchases are not offered";
      for (const approved of [false, true]) {
        const notice = approved ? "" : `${SUBSCRIPTION_PREPARING_NOTICE[locale]}\n\n`;
        // Terms: the original document, whole, then the monthly terms.
        const source = legalDocument("terms", locale).body;
        const terms = subscriptionLegalDocument("terms", locale, approved, { singlePurchase: true }).body;
        expect(source).toContain(singleArticle);
        expect(terms.startsWith(`${notice}${source}`)).toBe(true);
        expect(terms).toContain(singleArticle);
        expect(terms).not.toContain(monthlyArticle);
        expect(terms).not.toContain(retired);
        expect(terms).toContain(SUBSCRIPTION_WITH_SINGLE_PURCHASE_NOTE[locale]);
        expect(terms).toContain(SUBSCRIPTION_TERMS_DRAFT[locale].replace(/^## /gm, "### "));
        expect(terms.indexOf(singleArticle)).toBeLessThan(terms.indexOf(SUBSCRIPTION_WITH_SINGLE_PURCHASE_NOTE[locale]));
        expect(terms.split(ko ? "## 월 구독 약관" : "## Monthly subscription terms")).toHaveLength(2);
        expect(terms).not.toMatch(/^# /m);

        // Refund: the original document, whole (single-purchase clauses and section 8), then monthly cancellation and refunds.
        const refundSource = legalDocument("refund", locale).body;
        const refund = subscriptionLegalDocument("refund", locale, approved, { singlePurchase: true });
        expect(refund.body.startsWith(`${notice}${refundSource}`)).toBe(true);
        expect(refund.summary).toBe(legalDocument("refund", locale).summary);
        expect(refund.body).toContain(ko ? "## 월 구독의 해지와 환불" : "## Monthly subscription cancellation and refunds");
        expect(refund.body).toContain(ko ? "현재 결제 기간의 크레딧을 사용하지 않았고" : "none of its credits have been used");
        expect(refund.body.indexOf("## 8.")).toBeLessThan(refund.body.indexOf(SUBSCRIPTION_WITH_SINGLE_PURCHASE_NOTE[locale]));
      }
      // Single purchase retired (the default, and what the launch-evidence digest reads): the current projection, unchanged.
      for (const doc of ["terms", "refund"] as const) {
        const current = subscriptionLegalDocument(doc, locale, true);
        expect(subscriptionLegalDocument(doc, locale, true, { singlePurchase: false })).toEqual(current);
        expect(subscriptionLegalDocument(doc, locale, true, {})).toEqual(current);
        expect(current.body).not.toContain(SUBSCRIPTION_WITH_SINGLE_PURCHASE_NOTE[locale]);
      }
      const retiredTerms = subscriptionLegalDocument("terms", locale, true).body;
      expect(retiredTerms).toContain(retired);
      expect(retiredTerms).not.toContain(singleArticle);
      // Privacy has no payment article: the option changes nothing there.
      expect(subscriptionLegalDocument("privacy", locale, true, { singlePurchase: true })).toEqual(subscriptionLegalDocument("privacy", locale, true));
    }
  });
  it("keeps automated unused credit refunds distinct from used-period and statutory refund rights", () => {
    const ko = subscriptionLegalDocument("refund", "ko", false).body;
    const en = subscriptionLegalDocument("refund", "en", false).body;
    expect(ko).toContain("환불 처리 중에는 결과물 생성과 다음 자동결제가 중단");
    expect(ko).toContain("해당 작업에 사용된 크레딧");
    expect(ko).toContain("아직 제공받지 않은 부분");
    expect(ko).toContain("청약철회 의사를 전달한 날부터 3영업일");
    expect(en).toContain("none of its credits have been used");
    expect(en).toContain("credits reserved for that job");
    expect(en).toContain("unprovided parts");
    expect(en).toContain("within 3 business days of receiving your withdrawal");
    for (const locale of ["ko", "en"] as const)
      for (const approved of [false, true]) {
        const body = subscriptionLegalDocument("refund", locale, approved).body;
        expect(body).not.toMatch(/^# /m);
        expect(body).not.toMatch(
          /The only paid item|TWINGS의 유료 상품은|not a subscription|정기결제가 아닌/,
        );
      }
  });
  it("documents v4 Cycle Reset upgrades and next-billing-date scheduled downgrades in both languages", () => {
    expect(SUBSCRIPTION_TERMS_VERSION).toBe("creator-subscription-2026-12-08-v4");
    const ko = subscriptionLegalDocument("terms", "ko", true).body;
    const en = subscriptionLegalDocument("terms", "en", true).body;
    expect(ko).toContain("결제일 리셋");
    expect(ko).toContain("일(day) 단위로 뺀 금액");
    expect(ko).toContain("다운그레이드를 예약하면");
    expect(ko).toContain("스타터 플랜으로 변경을 예약할 때는 이미지 전용 조건");
    expect(en).toContain("Cycle Reset");
    expect(en).toContain("calculated by remaining days");
    expect(en).toContain("schedule a downgrade");
    expect(en).toContain("Starter is limited to image templates");
  });
});
