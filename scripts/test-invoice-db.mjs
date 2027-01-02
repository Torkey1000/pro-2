import assert from "node:assert/strict";
import fs from "node:fs";
import { PGlite } from "@electric-sql/pglite";

/**
 * اختبار قاعدة بيانات فعلي (PostgreSQL عبر PGlite) لا فحص نصوص:
 * يشغّل هجرات حماية الفاتورة الثلاث بالترتيب فوق مخطط مصغّر مطابق
 * لأعمدة baseline، مع تعريف قديم لcreate_invoice_atomic كما وُجد على
 * staging (توقيع يبدأ p_company_id/p_customer_id ويعيد uuid)، ثم يختبر
 * RPC والحراس: مراجع داخل الشركة تنجح، وكل مرجع عابر يُرفض، والفارغة
 * والصفرية والمسودة القديمة تُرفض بلا بيانات جزئية، والمصدرة لا تُعدّل.
 */
const db = new PGlite();
const mig = (name) =>
  fs.readFileSync(`supabase/migrations/${name}`, "utf8");

const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";
const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

async function expectFail(label, sql, params, needle) {
  try {
    await db.query(sql, params);
  } catch (e) {
    assert.ok(
      String(e.message).includes(needle),
      `${label}: expected "${needle}", got "${e.message}"`,
    );
    return;
  }
  assert.fail(`${label}: expected failure containing "${needle}"`);
}
const one = async (sql, params) => (await db.query(sql, params)).rows[0];

try {
  await db.exec(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    CREATE FUNCTION public.assert_company_writer(p_company_id uuid, p_roles text[])
    RETURNS void LANGUAGE plpgsql AS $$
    BEGIN
      IF p_company_id IS NULL THEN RAISE EXCEPTION 'شركة غير محددة'; END IF;
    END $$;

    CREATE TABLE public.companies (id uuid PRIMARY KEY, name text, vat_registered boolean DEFAULT false);
    CREATE TABLE public.clients (id uuid PRIMARY KEY, company_id uuid, name text);
    CREATE TABLE public.projects (id uuid PRIMARY KEY, company_id uuid, title text);
    CREATE TABLE public.suppliers (id uuid PRIMARY KEY, company_id uuid, name text);
    CREATE TABLE public.chart_of_accounts (id uuid PRIMARY KEY, company_id uuid, account_name text);
    CREATE TABLE public.warehouses (id uuid PRIMARY KEY, company_id uuid, name text);
    CREATE TABLE public.products (id uuid PRIMARY KEY, company_id uuid, name text, name_ar text, is_stock_tracked boolean DEFAULT true, is_active boolean DEFAULT true);
    CREATE TABLE public.purchase_orders (id uuid PRIMARY KEY, company_id uuid, supplier_id uuid, number text);
    CREATE TABLE public.purchase_order_lines (id uuid PRIMARY KEY, company_id uuid, purchase_order_id uuid, product_id uuid, description text, quantity numeric, unit_price numeric);
    CREATE TABLE public.journal_entries_v2 (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid, description text,
      entry_date date DEFAULT current_date, status text DEFAULT 'draft', document_ref text,
      reversal_of uuid, reversed_by uuid, posted_at timestamptz, posted_by uuid,
      created_by uuid, idempotency_key text);
    CREATE TABLE public.journal_lines (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      entry_id uuid, account_id uuid, debit numeric DEFAULT 0, credit numeric DEFAULT 0,
      cost_center text, project_id uuid, line_description text, company_id uuid);
    CREATE TABLE public.invoices (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid, kind text,
      number text, document_type text DEFAULT 'simplified', client_id uuid,
      partner_name text, partner_vat_number text, project_id uuid,
      issue_date date, due_date date, status text DEFAULT 'draft',
      subtotal numeric DEFAULT 0, discount numeric DEFAULT 0, taxable numeric DEFAULT 0,
      vat numeric DEFAULT 0, total numeric DEFAULT 0,
      receivable_payable_account_id uuid, revenue_expense_account_id uuid,
      vat_account_id uuid, journal_entry_id uuid, stock_journal_entry_id uuid,
      zatca_qr text, supplier_id uuid, purchase_order_id uuid,
      match_status text, matched_at timestamptz, original_invoice_id uuid,
      original_number text, note_reason text, notes text, created_by uuid,
      issue_time time, idempotency_key text, created_at timestamptz DEFAULT now(),
      updated_at timestamptz DEFAULT now());
    CREATE TABLE public.invoice_lines (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid,
      invoice_id uuid, description text, quantity numeric, unit_price numeric,
      discount_percent numeric DEFAULT 0, vat_rate numeric DEFAULT 15,
      product_id uuid, warehouse_id uuid, purchase_order_line_id uuid,
      created_at timestamptz DEFAULT now());
    CREATE TABLE public.audit_log (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid,
      actor_id uuid, module text, entity text, action text, reason text,
      source text, created_at timestamptz DEFAULT now());

    -- عقد الإصدار القائم من هجرات المحاسبة الذرية (11 وسيطاً).
    CREATE FUNCTION public.issue_invoice_atomic(
      p_invoice_id uuid, p_idempotency_key text, p_journal_description text,
      p_journal_date date, p_journal_lines jsonb,
      p_stock_movements jsonb DEFAULT '[]'::jsonb,
      p_stock_journal_description text DEFAULT NULL,
      p_stock_journal_lines jsonb DEFAULT '[]'::jsonb,
      p_zatca_qr text DEFAULT NULL, p_issue_time text DEFAULT NULL,
      p_match_status text DEFAULT NULL)
    RETURNS jsonb LANGUAGE plpgsql AS $$
    BEGIN
      PERFORM public.assert_invoice_valid_lines(p_invoice_id);
      UPDATE public.invoices SET status = 'issued' WHERE id = p_invoice_id;
      RETURN jsonb_build_object('invoice_id', p_invoice_id, 'already', false);
    END $$;

    -- التعريف القديم كما وُجد على staging: 10 وسائط ويعيد uuid،
    -- فلا يوجد التوقيع الذي تستدعيه الواجهة (سبب PGRST202).
    CREATE FUNCTION public.create_invoice_atomic(
      p_company_id uuid, p_customer_id uuid, p_number text, p_issue_date date,
      p_subtotal numeric, p_vat numeric, p_total numeric, p_status text,
      p_notes text, p_created_by uuid)
    RETURNS uuid LANGUAGE plpgsql AS $$ BEGIN RETURN gen_random_uuid(); END $$;
  `);

  // قبل الهجرات: التوقيع المطلوب غير موجود فعلاً (42883 ~ PGRST202).
  await expectFail("legacy signature only",
    "select public.create_invoice_atomic($1::jsonb, $2::jsonb)",
    [JSON.stringify({ company_id: A }), "[]"], "does not exist");

  // بذور شركتين ومراجع لكل منهما.
  const seed = async (co, base) => {
    await db.query("insert into public.companies(id,name) values($1,$2)", [co, co === A ? "A" : "B"]);
    const rows = [
      ["clients", "name"], ["projects", "title"], ["suppliers", "name"],
      ["warehouses", "name"], ["products", "name"], ["journal_entries_v2", "description"],
    ];
    let n = base;
    const refs = {};
    for (const [t, col] of rows) {
      refs[t] = id(n++);
      await db.query(`insert into public.${t}(id,company_id,${col}) values($1,$2,'x')`, [refs[t], co]);
    }
    refs.accounts = [id(n++), id(n++), id(n++)];
    for (const acc of refs.accounts)
      await db.query("insert into public.chart_of_accounts(id,company_id,account_name) values($1,$2,'x')", [acc, co]);
    refs.po = id(n++);
    await db.query("insert into public.purchase_orders(id,company_id,supplier_id,number) values($1,$2,$3,'PO')",
      [refs.po, co, refs.suppliers]);
    refs.po2 = id(n++);
    await db.query("insert into public.purchase_orders(id,company_id,supplier_id,number) values($1,$2,$3,'PO2')",
      [refs.po2, co, refs.suppliers]);
    refs.poLine = id(n++);
    await db.query(
      "insert into public.purchase_order_lines(id,company_id,purchase_order_id,product_id,description,quantity,unit_price) values($1,$2,$3,$4,'x',1,100)",
      [refs.poLine, co, refs.po, refs.products]);
    refs.poLine2 = id(n++);
    await db.query(
      "insert into public.purchase_order_lines(id,company_id,purchase_order_id,product_id,description,quantity,unit_price) values($1,$2,$3,$4,'x',1,100)",
      [refs.poLine2, co, refs.po2, refs.products]);
    refs.invoice = id(n++);
    await db.query(
      "insert into public.invoices(id,company_id,kind,number,status,subtotal,taxable,vat,total) values($1,$2,'sales','ORIG','draft',100,100,15,115)",
      [refs.invoice, co]);
    return refs;
  };
  const ra = await seed(A, 100);
  const rb = await seed(B, 200);
  const globalAcc = id(300);
  await db.query("insert into public.chart_of_accounts(id,company_id,account_name) values($1,null,'global')", [globalAcc]);

  // تشغيل الهجرات الثلاث بالترتيب كما على staging.
  await db.exec(mig("20270101010000_invoice_nonempty_guard.sql"));
  await db.exec(mig("20270102010000_invoice_rpc_signature_refs_guard.sql"));
  await db.exec(mig("20270102020000_pr10_review_fixes.sql"));
  await db.exec(mig("20270102030000_pr11_review_fixes.sql"));
  // إعادة تشغيل الأخيرة آمنة (حالة سجل هجرات فارغ/تطبيق يدوي غير مؤكد).
  await db.exec(mig("20270102030000_pr11_review_fixes.sql"));
  // محاكاة عيوب نسخة staging المكتشفة: guard_status يبحث توقيعاً خاطئاً
  // issue_invoice_atomic(uuid,uuid)، وcancel يستدعي دالة غائبة وassert
  // بوسيط واحد. يجب أن يفشل الإلغاء فعلاً قبل هجرة الإصلاح.
  await db.exec(`
    CREATE OR REPLACE FUNCTION public.invoice_guard_status()
    RETURNS jsonb LANGUAGE sql STABLE AS $$
      SELECT jsonb_build_object('migration','broken-staging',
        'issue_present',
        to_regprocedure('public.issue_invoice_atomic(uuid,uuid)') IS NOT NULL) $$;
    CREATE OR REPLACE FUNCTION public.cancel_invoice_atomic(
      p_invoice_id uuid, p_idempotency_key text DEFAULT NULL)
    RETURNS jsonb LANGUAGE plpgsql AS $$
    DECLARE v_company uuid;
    BEGIN
      SELECT company_id INTO v_company FROM public.invoices WHERE id = p_invoice_id;
      PERFORM public.assert_company_writer(v_company);
      PERFORM public.reverse_journal_entry_v2(p_invoice_id);
      RETURN '{}'::jsonb;
    END $$;`);
  const brokenStatus = (await one("select public.invoice_guard_status() s")).s;
  assert.equal(brokenStatus.issue_present, false);
  await expectFail("broken staging cancel",
    "select public.cancel_invoice_atomic($1,'x')", [ra.invoice], "does not exist");
  // هجرة الإصلاح المكدسة، وإعادة تشغيلها آمنة.
  await db.exec(mig("20270102040000_pr11_staging_signature_fixes.sql"));
  await db.exec(mig("20270102040000_pr11_staging_signature_fixes.sql"));
  const guardStatus = (await one("select public.invoice_guard_status() s")).s;
  assert.equal(guardStatus.migration, "20270102040000_pr11_staging_signature_fixes");
  assert.deepEqual(guardStatus.rpc_present, {
    create_invoice_atomic: true, issue_invoice_atomic: true,
    cancel_invoice_atomic: true, assert_company_writer: true,
  });
  assert.equal(guardStatus.rpc_signatures.create_invoice_atomic,
    "create_invoice_atomic(p_invoice jsonb, p_lines jsonb)");
  assert.ok(guardStatus.rpc_signatures.issue_invoice_atomic
    .endsWith("p_match_status text)"), guardStatus.rpc_signatures.issue_invoice_atomic);
  assert.equal(guardStatus.rpc_signatures.assert_company_writer,
    "assert_company_writer(p_company_id uuid, p_roles text[])");
  assert.ok(guardStatus.triggers.includes("invoice_lines_issued_immutable_guard"));
  // جسم cancel المصحح لا يعتمد على الدالة الغائبة ويمرر الوسيطين.
  const cancelSrc = (await one(
    "select prosrc from pg_proc where oid = to_regprocedure('public.cancel_invoice_atomic(uuid,text)')")).prosrc;
  assert.ok(!cancelSrc.includes("reverse_journal_entry_v2"));
  assert.ok(cancelSrc.includes("assert_company_writer(v_inv.company_id,"));
  assert.ok(cancelSrc.includes("array['owner','admin','accountant']"));

  // بقاء overload الإلغاء القديم المعيب (uuid,uuid) بجانب الصحيح كما
  // على staging: هجرة التنظيف ترفض الحذف مع اعتماد قائم، ثم تحذف
  // القديم فقط وتثبت توقيعاً واحداً (uuid,text)، وإعادتها آمنة.
  await db.exec(`
    CREATE FUNCTION public.cancel_invoice_atomic(p_invoice_id uuid, p_company_id uuid)
    RETURNS jsonb LANGUAGE plpgsql AS $$ BEGIN RETURN '{}'::jsonb; END $$;
    CREATE VIEW public.legacy_cancel_dep AS
      SELECT public.cancel_invoice_atomic(
        '00000000-0000-0000-0000-000000000001'::uuid,
        '00000000-0000-0000-0000-000000000002'::uuid) AS r;`);
  await assert.rejects(
    db.exec(mig("20270102050000_pr11_cancel_overload_cleanup.sql")),
    /اعتماديات على cancel_invoice_atomic\(uuid,uuid\)/);
  await db.exec("DROP VIEW public.legacy_cancel_dep");
  await db.exec(mig("20270102050000_pr11_cancel_overload_cleanup.sql"));
  await db.exec(mig("20270102050000_pr11_cancel_overload_cleanup.sql"));
  const cancelSigs = (await db.query(`
    select pg_get_function_identity_arguments(p.oid) args,
           pg_get_function_result(p.oid) result
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname='public' and p.proname='cancel_invoice_atomic'`)).rows;
  assert.equal(cancelSigs.length, 1, JSON.stringify(cancelSigs));
  assert.equal(cancelSigs[0].args, "p_invoice_id uuid, p_idempotency_key text");
  assert.equal(cancelSigs[0].result, "jsonb");
  await expectFail("legacy cancel overload gone",
    "select public.cancel_invoice_atomic($1::uuid,$2::uuid)",
    [ra.invoice, A], "does not exist");
  const guardStatus2 = (await one("select public.invoice_guard_status() s")).s;
  assert.equal(guardStatus2.migration, "20270102050000_pr11_cancel_overload_cleanup");
  assert.equal(guardStatus2.cancel_signature_count, 1);

  // توقيع واحد لكل دالة في pg_proc.
  const sigs = (await db.query(`
    select p.proname, pg_get_function_identity_arguments(p.oid) args,
           pg_get_function_result(p.oid) result
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname='public' and p.proname in ('create_invoice_atomic','issue_invoice_atomic')
    order by 1`)).rows;
  assert.equal(sigs.length, 2, JSON.stringify(sigs));
  assert.equal(sigs[0].args, "p_invoice jsonb, p_lines jsonb");
  assert.equal(sigs[0].result, "jsonb");
  assert.ok(sigs[1].args.endsWith("p_match_status text"), sigs[1].args);

  const invCount = async () => Number((await one("select count(*)::int c from public.invoices")).c);
  const lineCount = async () => Number((await one("select count(*)::int c from public.invoice_lines")).c);
  const payload = (over = {}) => JSON.stringify({
    company_id: A, kind: "sales", number: "INV-T", client_id: ra.clients,
    project_id: ra.projects, partner_name: "عميل",
    subtotal: 100, discount: 0, taxable: 100, vat: 15, total: 115,
    receivable_payable_account_id: ra.accounts[0],
    revenue_expense_account_id: ra.accounts[1],
    vat_account_id: ra.accounts[2], ...over,
  });
  const lines = (over = {}) => JSON.stringify([{
    description: "خدمة", quantity: 1, unit_price: 100, discount_percent: 0,
    vat_rate: 15, product_id: ra.products, warehouse_id: ra.warehouses, ...over,
  }]);
  const create = (p, l) => db.query("select public.create_invoice_atomic($1::jsonb,$2::jsonb) r", [p, l]);

  // مراجع صحيحة داخل الشركة تنجح (انحدار FOUND: كانت تُرفض خطأً).
  const before = await invCount();
  const ok = await create(payload(), lines());
  const okId = ok.rows[0].r.invoice_id;
  assert.ok(okId);
  assert.equal(await invCount(), before + 1);

  // حساب عام بلا شركة مسموح كما في الترحيل.
  await create(payload({ number: "INV-G", vat_account_id: globalAcc }), lines());

  // فارغة وصفرية وبند غير صالح: رفض بلا بيانات جزئية.
  for (const [label, p, l, needle] of [
    ["empty lines", payload(), "[]", "بلا بند صالح"],
    ["zero price", payload({ subtotal: 0, taxable: 0, vat: 0, total: 0 }),
      lines({ unit_price: 0 }), "بلا بند صالح"],
    ["blank description", payload(), lines({ description: "  " }), "بلا بند صالح"],
    ["totals mismatch", payload({ total: 999 }), lines(), "لا تطابق إجمالياتها"],
  ]) {
    const c0 = await invCount(); const l0 = await lineCount();
    await expectFail(label, "select public.create_invoice_atomic($1::jsonb,$2::jsonb)", [p, l], needle);
    assert.equal(await invCount(), c0, `${label}: partial invoice left`);
    assert.equal(await lineCount(), l0, `${label}: partial lines left`);
  }

  // كل مرجع رأس عابر لشركة أخرى يُرفض ولو بقية المراجع صحيحة.
  for (const [label, over] of [
    ["client", { client_id: rb.clients }],
    ["project", { project_id: rb.projects }],
    ["supplier", { supplier_id: rb.suppliers }],
    ["purchase order", { purchase_order_id: rb.po, supplier_id: ra.suppliers }],
    ["original invoice", { original_invoice_id: rb.invoice }],
    ["receivable account", { receivable_payable_account_id: rb.accounts[0] }],
    ["revenue account", { revenue_expense_account_id: rb.accounts[1] }],
    ["vat account", { vat_account_id: rb.accounts[2] }],
  ]) {
    const c0 = await invCount();
    await expectFail(`cross-company ${label}`,
      "select public.create_invoice_atomic($1::jsonb,$2::jsonb)",
      [payload(over), lines()], "من شركة أخرى");
    assert.equal(await invCount(), c0, `${label}: partial invoice left`);
  }
  // مرجع غير موجود رسالته مختلفة عن العابر.
  await expectFail("missing client",
    "select public.create_invoice_atomic($1::jsonb,$2::jsonb)",
    [payload({ client_id: id(999) }), lines()], "غير موجود");

  // مراجع بنود عابرة، وبند PO بلا رأس، وبند PO لا يتبع رأس الفاتورة.
  for (const [label, p, l, needle] of [
    ["cross product", payload(), lines({ product_id: rb.products }), "من شركة أخرى"],
    ["cross warehouse", payload(), lines({ warehouse_id: rb.warehouses }), "من شركة أخرى"],
    ["cross po line", payload({ purchase_order_id: ra.po, supplier_id: ra.suppliers }),
      lines({ purchase_order_line_id: rb.poLine }), "من شركة أخرى"],
    ["po line without header po", payload(),
      lines({ purchase_order_line_id: ra.poLine }), "بلا أمر شراء مطابق"],
    ["po line of other po", payload({ purchase_order_id: ra.po, supplier_id: ra.suppliers }),
      lines({ purchase_order_line_id: ra.poLine2 }), "لا يتبع أمر شراء الفاتورة"],
    ["supplier mismatch po", payload({ purchase_order_id: ra.po, supplier_id: id(401) }),
      lines(), "غير موجود"],
    ["po without supplier", payload({ purchase_order_id: ra.po }),
      lines(), "المورد إلزامي"],
  ]) {
    const c0 = await invCount(); const l0 = await lineCount();
    await expectFail(label, "select public.create_invoice_atomic($1::jsonb,$2::jsonb)", [p, l], needle);
    assert.equal(await invCount(), c0, `${label}: partial invoice left`);
    assert.equal(await lineCount(), l0, `${label}: partial lines left`);
  }
  // مورد آخر من الشركة نفسها لا يطابق مورد أمر الشراء.
  const otherSupplier = id(402);
  await db.query("insert into public.suppliers(id,company_id,name) values($1,$2,'y')", [otherSupplier, A]);
  await expectFail("supplier not po supplier",
    "select public.create_invoice_atomic($1::jsonb,$2::jsonb)",
    [payload({ purchase_order_id: ra.po, supplier_id: otherSupplier }), lines()],
    "لا يطابق مورد أمر الشراء");
  // مسار شراء متسق كامل ينجح.
  await create(payload({ number: "INV-PO", kind: "purchase", purchase_order_id: ra.po, supplier_id: ra.suppliers }),
    lines({ purchase_order_line_id: ra.poLine }));

  // إدراج مباشر عابر يُرفض أيضاً (لا RPC فقط).
  await expectFail("direct insert cross client",
    "insert into public.invoices(company_id,kind,number,status,subtotal,taxable,vat,total,client_id) values($1,'sales','X','draft',100,100,15,115,$2)",
    [A, rb.clients], "من شركة أخرى");
  await expectFail("direct zero invoice",
    "insert into public.invoices(company_id,kind,number,status,total) values($1,'sales','X','draft',0)",
    [A], "إجمالي صفري");

  // مسودة قديمة بلا بنود: الإصدار يُرفض ولا تتغير حالتها.
  const oldDraft = id(500);
  await db.query(
    "insert into public.invoices(id,company_id,kind,number,status,subtotal,taxable,vat,total) values($1,$2,'sales','OLD','draft',100,100,15,115)",
    [oldDraft, A]);
  await expectFail("issue empty old draft",
    "select public.issue_invoice_atomic($1,'k','j',current_date,'[]'::jsonb)",
    [oldDraft], "بلا بند صالح");
  assert.equal((await one("select status from public.invoices where id=$1", [oldDraft])).status, "draft");

  // إصدار صحيح ثم حماية ما بعد الإصدار.
  await db.query("select public.issue_invoice_atomic($1,'k2','j',current_date,'[]'::jsonb)", [okId]);
  assert.equal((await one("select status from public.invoices where id=$1", [okId])).status, "issued");
  await expectFail("issued header total edit",
    "update public.invoices set total=999 where id=$1", [okId], "غير قابلة للتعديل");
  await expectFail("issued header client edit",
    "update public.invoices set client_id=$2 where id=$1", [okId, rb.clients], "غير قابلة للتعديل");
  // بنود مصدرة مقفلة ولو بقي الإجمالي صحيحاً: وصف/منتج/كمية/سعر/حذف/إضافة.
  for (const [label, sql, params] of [
    ["issued line description edit", "update public.invoice_lines set description='أخرى' where invoice_id=$1", [okId]],
    ["issued line product edit", "update public.invoice_lines set product_id=$2 where invoice_id=$1", [okId, rb.products]],
    ["issued line qty edit", "update public.invoice_lines set quantity=2 where invoice_id=$1", [okId]],
    ["issued line price edit", "update public.invoice_lines set unit_price=50 where invoice_id=$1", [okId]],
    ["issued line delete", "delete from public.invoice_lines where invoice_id=$1", [okId]],
    ["issued extra line", "insert into public.invoice_lines(company_id,invoice_id,description,quantity,unit_price,vat_rate) values($1,$2,'زائد',1,50,15)", [A, okId]],
  ]) await expectFail(label, sql, params, "بنود الفاتورة المصدرة غير قابلة");
  // مسار الصالون: رأس مصدر وبنده في المعاملة نفسها ينجح.
  const salonId = id(501);
  await db.exec(`begin;
    insert into public.invoices(id,company_id,kind,number,status,subtotal,taxable,vat,total)
      values('${salonId}','${A}','sales','SALON','issued',100,100,15,115);
    insert into public.invoice_lines(company_id,invoice_id,description,quantity,unit_price,vat_rate)
      values('${A}','${salonId}','قص',1,100,15);
    commit;`);
  await expectFail("salon line edit later txn",
    "update public.invoice_lines set description='x' where invoice_id=$1", [salonId],
    "بنود الفاتورة المصدرة غير قابلة");
  // انتقالات مشروعة بعد الإصدار تبقى ممكنة.
  await db.query("update public.invoices set zatca_qr='QR', status='paid' where id=$1", [okId]);
  assert.equal((await one("select status from public.invoices where id=$1", [okId])).status, "paid");
  await expectFail("paid cancel direct",
    "update public.invoices set status='cancelled' where id=$1", [okId], "رد الدفع");
  await expectFail("paid cancel atomic",
    "select public.cancel_invoice_atomic($1,'paid-k')", [okId], "رد الدفع");

  // إلغاء مرحلة: بلا عكس مرفوض، وبعكس شركة أخرى مرفوض، والذري ينجح.
  const mkPosted = async (num, journalId, company = A, refs = ra) => {
    const invId = id(num);
    await db.query("insert into public.journal_entries_v2(id,company_id,description,status,posted_at) values($1,$2,'قيد فاتورة','posted',now())",
      [journalId, company]);
    await db.query("insert into public.journal_lines(entry_id,account_id,debit,credit,company_id) values($1,$2,115,0,$3),($1,$4,0,115,$3)",
      [journalId, refs.accounts[0], company, refs.accounts[1]]);
    await db.exec(`begin;
      insert into public.invoices(id,company_id,kind,number,status,subtotal,taxable,vat,total,journal_entry_id)
        values('${invId}','${company}','sales','C-${num}','issued',100,100,15,115,'${journalId}');
      insert into public.invoice_lines(company_id,invoice_id,description,quantity,unit_price,vat_rate)
        values('${company}','${invId}','خدمة',1,100,15);
      commit;`);
    return invId;
  };
  const cancelInv = await mkPosted(510, id(511));
  await expectFail("posted cancel without reversal",
    "update public.invoices set status='cancelled' where id=$1", [cancelInv],
    "بلا قيد عكسي مرحل مرتبط");
  const foreignReversal = id(512);
  await db.query("insert into public.journal_entries_v2(id,company_id,description,status,reversal_of,posted_at) values($1,$2,'عكس أجنبي','posted',$3,now())",
    [foreignReversal, B, id(511)]);
  await expectFail("posted cancel foreign reversal",
    "update public.invoices set status='cancelled' where id=$1", [cancelInv],
    "بلا قيد عكسي مرحل مرتبط");
  const cancelled = await db.query("select public.cancel_invoice_atomic($1,'cancel-k') r", [cancelInv]);
  assert.equal(cancelled.rows[0].r.status, "cancelled");
  assert.equal(cancelled.rows[0].r.reversal_journal_ids.length, 1);
  const reversalId = cancelled.rows[0].r.reversal_journal_ids[0];
  const rev = await one("select status, company_id, reversal_of from public.journal_entries_v2 where id=$1", [reversalId]);
  assert.deepEqual([rev.status, rev.company_id, rev.reversal_of], ["posted", A, id(511)]);
  const revLines = (await db.query("select debit, credit from public.journal_lines where entry_id=$1 order by debit desc", [reversalId])).rows;
  assert.deepEqual(revLines.map((r) => [Number(r.debit), Number(r.credit)]), [[115, 0], [0, 115]]);
  assert.equal((await one("select status from public.journal_entries_v2 where id=$1", [id(511)])).status, "reversed");
  const again = await db.query("select public.cancel_invoice_atomic($1,'cancel-k') r", [cancelInv]);
  assert.equal(again.rows[0].r.already, true);
  // ذرية الإلغاء: قيد غير متوازن يوقف كل شيء بلا عكس جزئي ولا إلغاء.
  const badInv = await mkPosted(520, id(521));
  await db.query("update public.journal_lines set credit=100 where entry_id=$1 and credit=115", [id(521)]);
  const journalsBefore = Number((await one("select count(*)::int c from public.journal_entries_v2")).c);
  await expectFail("cancel unbalanced journal",
    "select public.cancel_invoice_atomic($1,'bad-k')", [badInv], "غير متوازن");
  assert.equal((await one("select status from public.invoices where id=$1", [badInv])).status, "issued");
  assert.equal(Number((await one("select count(*)::int c from public.journal_entries_v2")).c), journalsBefore);
  // إلغاء مسودة بلا قيد ينجح ذرياً.
  const draftCancel = await db.query("select public.cancel_invoice_atomic($1,'draft-k') r", [oldDraft]);
  assert.equal(draftCancel.rows[0].r.status, "cancelled");

  console.log("invoice db: legacy PGRST202 healed, single RPC signatures, FOUND fix, " +
    "all header/line refs isolated, PO supplier required+matched, empty/zero/old-draft " +
    "rejected atomically, issued lines immutable, posted cancel only with same-company " +
    "reversal via atomic RPC, guard status verifiable, audit rows OK");
} finally {
  await db.close();
}
