import assert from "node:assert";
import { activeMemberships, pickCurrentTenant, canSeeSalon, tenantTypeOf } from "../src/lib/tenant.ts";
const ain = { companyId: "ain", role: "owner", status: "active", company: { id: "ain", name: "عين", tenant_type: "company" } };
const salon = { companyId: "salon", role: "owner", status: "active", company: { id: "salon", name: "دايموند ليفل", tenant_type: "salon" } };
// مالك الصالون وحده: لا يلتقط عين ولو كان الاختيار المحفوظ عين
assert.equal(pickCurrentTenant([salon], "ain").companyId, "salon");
// مالك عين وحده: لا صالون ولو full_access (entitlement=true)
assert.equal(canSeeSalon(ain.company, true), false);
assert.equal(canSeeSalon(salon.company, true), true);
assert.equal(canSeeSalon(salon.company, false), false);
assert.equal(canSeeSalon(salon.company, null), true);
// عضويتان صريحتان: التبديل بالاختيار المحفوظ
assert.equal(pickCurrentTenant([ain, salon], "salon").companyId, "salon");
assert.equal(pickCurrentTenant([ain, salon], "ain").companyId, "ain");
// عضوية معلقة/مكررة لا تمنح وصولاً
assert.equal(activeMemberships([{ ...salon, status: "suspended" }, ain, ain]).length, 1);
assert.equal(pickCurrentTenant([], "ain"), null);
assert.equal(tenantTypeOf({}), "company"); // قبل الهجرة: شركة، لا صالون
console.log("tenant-separation: 9/9 ok");
