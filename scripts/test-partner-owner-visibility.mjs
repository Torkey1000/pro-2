// اختبار ظهور مساهمي المالك ذي الدورين مع بقاء المستثمر المنفرد محصوراً.
import assert from "node:assert";
import fs from "node:fs";
import {
  canReadPartner,
  isInvestorOnlyAccount,
} from "../src/components/tenant/calc.ts";

const memberships = [
  { userId: "owner-a", companyId: "co-a", role: "owner", status: "active", createdAt: "2026-01-01" },
  { userId: "owner-b", companyId: "co-b", role: "owner", status: "active", createdAt: "2026-01-02" },
];
const ownerLinks = [{ userId: "owner-a", status: "active" }];
const owner = {
  userId: "owner-a",
  isInvestor: isInvestorOnlyAccount(ownerLinks, memberships, "owner-a"),
  investorPartnerIds: ["partner-a1"],
};

// الربط كمستثمر لا يحجب مالكاً ذا عضوية نشطة، لكن صلاحية الموظف تبقى للشركة نفسها.
assert.equal(owner.isInvestor, false);
assert.equal(canReadPartner(owner, memberships, "co-a", "partner-a2"), true);
assert.equal(canReadPartner(owner, memberships, "co-b", "partner-b1"), false);

// حساب المستثمر بلا عضوية يرى شريكه المرتبط فقط، ولا يرى بقية شركاء الشركة.
const investorLinks = [{ userId: "investor", status: "active" }];
const investor = {
  userId: "investor",
  isInvestor: isInvestorOnlyAccount(investorLinks, memberships, "investor"),
  investorPartnerIds: ["partner-a1"],
};
assert.equal(investor.isInvestor, true);
assert.equal(canReadPartner(investor, memberships, "co-a", "partner-a1"), true);
assert.equal(canReadPartner(investor, memberships, "co-a", "partner-a2"), false);
assert.equal(canReadPartner(investor, memberships, "co-b", "partner-b1"), false);

// رابط سابق، حتى إن كان ملغى، يبقي حساباً بلا عضوية في المسار المحصور كما كان.
assert.equal(isInvestorOnlyAccount(
  [{ userId: "former-investor", status: "revoked" }], [], "former-investor"), true);
assert.equal(isInvestorOnlyAccount(
  [{ userId: "owner-a", status: "revoked" }], memberships, "owner-a"), false);

const migration = fs.readFileSync(
  "supabase/migrations/20261229125000_partner_owner_investor_visibility.sql", "utf8");
assert.match(migration, /create or replace function public\.is_investor_user\(\)/i);
assert.match(migration, /from public\.investor_links[\s\S]*where user_id = auth\.uid\(\)/i);
assert.match(migration, /from public\.users_companies[\s\S]*where user_id = auth\.uid\(\)[\s\S]*and status = 'active'/i);
assert.match(migration, /revoke all on function public\.is_investor_user\(\) from public, anon/i);
assert.match(migration, /grant execute on function public\.is_investor_user\(\) to authenticated/i);

const appLayout = fs.readFileSync("src/components/AppLayout.tsx", "utf8");
assert.match(appLayout, /rpc\("is_investor_user"\)/);
assert.doesNotMatch(appLayout, /setInvestorOnly\(!error && !!data\?\.length\)/);

console.log("test:partner-owner-visibility: كل الاختبارات ناجحة");
