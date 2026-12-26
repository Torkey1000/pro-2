/* منطق الحساب البنكي النقي: بناء حمولة الإدراج لبنيتين (القائمة في القاعدة الحية
   والمهاجرة)، وتكييفها مع أخطاء القاعدة الصريحة، وقراءة الاسم وحساب الدفاتر.
   البنية القائمة: company_id/bank_name NOT NULL، وaccount_name/iban/currency/
   account_type/gl_account_id/opening_balance/current_balance/is_active،
   بلا name/account_id (أضافتهما هجرة المالية فقط إن أُنشئ الجدول منها). */

export type BankRow = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** اسم العرض أياً كانت التسمية في البنية القائمة. */
export const bankLabel = (b: BankRow) =>
  str(b.account_name) || str(b.bank_name) || str(b.name) || "—";

/** حساب الدفاتر المرتبط: gl_account_id في البنية القائمة، account_id في المهاجرة. */
export const bankLedgerAccountId = (b: BankRow | undefined) =>
  str(b?.gl_account_id) || str(b?.account_id);

export const txnDate = (t: BankRow) =>
  str(t.txn_date) || str(t.transaction_date) || str(t.date) || str(t.created_at).slice(0, 10);

export interface BankInsertInput {
  companyId: string;
  label: string;
  glAccountId: string;
  accountNumber?: string;
}

/** حمولة كاملة للبنيتين معاً؛ ما لا تعرفه القاعدة يحذفه التكييف أدناه لا التخمين. */
export function bankInsertPayload({ companyId, label, glAccountId, accountNumber }: BankInsertInput): BankRow {
  const entered = (accountNumber ?? "").trim().replace(/\s+/g, "");
  // account_number NOT NULL في البنية القائمة: الحقل اختياري ظاهرياً،
  // وعند تركه فارغاً تُرسل قيمة مؤقتة مميزة بدل null حتى لا يفشل الحفظ.
  const number = entered || `PENDING-${Date.now().toString(36).toUpperCase()}`;
  return {
    account_number: number,
    iban: /^SA\d{22}$/i.test(entered) ? entered.toUpperCase() : null,
    company_id: companyId,
    bank_name: label,
    account_name: label,
    name: label,
    gl_account_id: glAccountId || null,
    account_id: glAccountId || null,
    currency: "SAR",
    account_type: "current",
    opening_balance: 0,
    current_balance: 0,
    is_active: true,
  };
}

/* قيم افتراضية آمنة لأعمدة قد تكون NOT NULL بلا افتراضي في البنية القائمة.
   company_id وbank_name لا افتراضي لهما: غيابهما خطأ يُعرض لا يُبتلع. */
const NOT_NULL_DEFAULTS: BankRow = {
  currency: "SAR",
  account_type: "current",
  opening_balance: 0,
  current_balance: 0,
  is_active: true,
  account_name: "",
  account_number: "PENDING",
  iban: "",
};

/* قيم account_type المحتملة عند قيد فحص صريح يسمي العمود. */
const ACCOUNT_TYPES = ["current", "checking", "bank", "جاري"];

/**
 * خطوة تكييف واحدة من رسالة خطأ القاعدة: عمود غير معروف يُحذف،
 * وعمود NOT NULL يُملأ بافتراضي آمن، وقيد account_type يجرّب القيمة التالية.
 * يعيد null عندما لا تكييف ممكناً فيُعرض الخطأ كما هو.
 */
export function adaptInsertBody(body: BankRow, errorMessage: string): BankRow | null {
  const m = errorMessage || "";
  // NOT NULL أولاً: رسالته تذكر column "..." of relation فلا تُقرأ عموداً مجهولاً يُحذف.
  const notNull = m.match(/null value in column "([a-zA-Z_][a-zA-Z0-9_]*)"/)?.[1];
  if (notNull) {
    if (notNull in NOT_NULL_DEFAULTS && body[notNull] == null) {
      return { ...body, [notNull]: notNull === "account_name" ? (str(body.bank_name) || "—") : NOT_NULL_DEFAULTS[notNull] };
    }
    return null;
  }
  const unknown = m.match(/'([a-zA-Z_][a-zA-Z0-9_]*)' column/)?.[1]
    || m.match(/column "?([a-zA-Z_][a-zA-Z0-9_]*)"? does not exist/)?.[1];
  if (unknown && unknown in body) {
    if (unknown === "company_id" || unknown === "bank_name") return null;
    const next = { ...body };
    delete next[unknown];
    return next;
  }
  if (/account_type/.test(m) && /check|constraint/i.test(m)) {
    const i = ACCOUNT_TYPES.indexOf(str(body.account_type));
    if (i >= 0 && i < ACCOUNT_TYPES.length - 1) return { ...body, account_type: ACCOUNT_TYPES[i + 1] };
  }
  return null;
}
