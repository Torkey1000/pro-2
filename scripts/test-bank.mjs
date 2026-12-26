// اختبار منطق الحساب البنكي: حمولة البنية القائمة، التكييف مع أخطاء القاعدة، القراءة.
import assert from "node:assert";
import {
  adaptInsertBody, bankInsertPayload, bankLabel, bankLedgerAccountId, txnDate,
} from "../src/components/finance/bank.ts";

const payload = bankInsertPayload({ companyId: "co-1", label: "الراجحي", glAccountId: "acc-1120" });
// NOT NULL في البنية القائمة يُرسلان فعلاً، وحساب الدفاتر باسمه القائم gl_account_id
assert.equal(payload.company_id, "co-1");
assert.equal(payload.bank_name, "الراجحي");
assert.equal(payload.account_name, "الراجحي");
assert.equal(payload.gl_account_id, "acc-1120");
assert.equal(payload.currency, "SAR");
assert.equal(payload.current_balance, 0);
// account_number NOT NULL قائماً: بلا إدخال قيمة مؤقتة لا null، وIBAN السعودي يملأ iban
assert.ok(payload.account_number && payload.account_number.startsWith("PENDING-"));
const ibanPayload = bankInsertPayload({ companyId: "co-1", label: "الراجحي", glAccountId: "a", accountNumber: "SA44 8000 0000 6080 1016 7519" });
assert.equal(ibanPayload.account_number, "SA4480000000608010167519");
assert.equal(ibanPayload.iban, "SA4480000000608010167519");
const filledNum = adaptInsertBody({ ...payload, account_number: null },
  'null value in column "account_number" of relation "bank_accounts" violates not-null constraint');
assert.ok(filledNum.account_number);
assert.equal(payload.opening_balance, 0);

// محاكاة قاعدة بلا name/account_id: يُحذفان تباعاً ويبقى الإلزامي
let body = payload;
body = adaptInsertBody(body, "Could not find the 'name' column of 'bank_accounts' in the schema cache");
assert.ok(body && !("name" in body) && body.company_id === "co-1" && body.bank_name === "الراجحي");
body = adaptInsertBody(body, "Could not find the 'account_id' column of 'bank_accounts' in the schema cache");
assert.ok(body && !("account_id" in body) && body.gl_account_id === "acc-1120");

// عمود NOT NULL بلا افتراضي يُملأ، وcompany_id لا يُحذف أبداً بل يُعرض خطؤه
const filled = adaptInsertBody({ ...payload, currency: null },
  'null value in column "currency" of relation "bank_accounts" violates not-null constraint');
assert.equal(filled.currency, "SAR");
assert.equal(adaptInsertBody(payload, "Could not find the 'company_id' column of 'bank_accounts' in the schema cache"), null);
assert.equal(adaptInsertBody(payload, 'null value in column "company_id" violates not-null constraint'), null);
assert.equal(adaptInsertBody(payload, "permission denied for table bank_accounts"), null);

// قيد فحص account_type يجرّب القيمة التالية ثم يتوقف
const t1 = adaptInsertBody(payload, 'new row violates check constraint "bank_accounts_account_type_check"');
assert.equal(t1.account_type, "checking");

// القراءة من البنية القائمة والمهاجرة معاً
assert.equal(bankLabel({ bank_name: "الأهلي", account_name: "تشغيل" }), "تشغيل");
assert.equal(bankLabel({ name: "قديم" }), "قديم");
assert.equal(bankLedgerAccountId({ gl_account_id: "g1", account_id: "a1" }), "g1");
assert.equal(bankLedgerAccountId({ account_id: "a1" }), "a1");
assert.equal(bankLedgerAccountId(undefined), "");
assert.equal(txnDate({ transaction_date: "2026-12-26" }), "2026-12-26");

console.log("test-bank: كل الاختبارات ناجحة");
