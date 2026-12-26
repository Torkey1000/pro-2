#!/usr/bin/env node
/* تواريخ لاتينية/توقيت رياض/ترجمة حالات/انتهاءات 90-60-30 (إثبات حي 2026-12-27). */
import assert from "node:assert";
import {
  latinDigits, normalizeDateInput, maskDateTyping, isValidISODate,
  formatRiyadhDateTime, statusLabel, percentText, expiryBucket,
} from "../src/lib/display.ts";

const EASTERN = /[٠-٩۰-۹]/;
// تطبيع أرقام مشرقية وفارسية وصيغ بديلة
assert.equal(latinDigits("٢٧/١٢/٢٠٢٦"), "27/12/2026");
assert.equal(normalizeDateInput("٢٧/١٢/٢٠٢٦"), "2026-12-27");
assert.equal(normalizeDateInput("27.12.2026"), "2026-12-27");
assert.equal(normalizeDateInput("2026/12/27"), "2026-12-27");
assert.equal(normalizeDateInput("20261227"), "2026-12-27");
assert.equal(normalizeDateInput("2026-2-3"), "2026-02-03");
assert.equal(normalizeDateInput("2026-02-30"), "");
assert.equal(normalizeDateInput(""), "");
assert.equal(isValidISODate("2024-02-29"), true);
assert.equal(isValidISODate("2026-02-29"), false);
// قناع الكتابة
assert.equal(maskDateTyping("20261227"), "2026-12-27");
assert.equal(maskDateTyping("٢٠٢٦١٢٢٧"), "2026-12-27");
assert.equal(maskDateTyping("2026-12"), "2026-12");
assert.equal(maskDateTyping("27/12/2026"), "2026-12-27");
for (const v of [maskDateTyping("٢٠٢٦"), normalizeDateInput("٢٧/١٢/٢٠٢٦")])
  assert.ok(!EASTERN.test(v), `أرقام مشرقية تسربت: ${v}`);
// توقيت الرياض: UTC 01:48 = الرياض 04:48 (UTC+3 بلا توقيت صيفي)
assert.equal(formatRiyadhDateTime("2026-12-27T01:48:00Z"), "2026-12-27 04:48");
assert.equal(formatRiyadhDateTime("2026-12-26T22:30:00Z"), "2026-12-27 01:30");
assert.ok(!EASTERN.test(formatRiyadhDateTime(new Date())));
// ترجمة حالات خام
assert.equal(statusLabel("todo"), "لم تُبدأ بعد");
assert.equal(statusLabel("open"), "مفتوحة");
assert.equal(statusLabel("awaiting_channel"), "بانتظار القناة");
assert.equal(statusLabel("unknown_code"), "unknown_code");
// نسبة لا تنعكس
assert.equal(percentText(60), "60%");
assert.equal(percentText(33.333, 1), "33.3%");
// دلاء انتهاء 90/60/30
const today = "2026-12-27";
assert.equal(expiryBucket("2026-12-20", today).bucket, "expired");
assert.equal(expiryBucket("2027-01-15", today).bucket, "d30");
assert.equal(expiryBucket("2027-02-15", today).bucket, "d60");
assert.equal(expiryBucket("2027-03-15", today).bucket, "d90");
assert.equal(expiryBucket("2027-06-01", today).bucket, "ok");
assert.equal(expiryBucket(null, today).bucket, "none");
assert.equal(expiryBucket("2027-01-26", today).daysLeft, 30);

console.log("العرض سليم: تواريخ ISO لاتينية مطبّعة، وقت رياض UTC+3، حالات معربة، انتهاءات 90/60/30.");
