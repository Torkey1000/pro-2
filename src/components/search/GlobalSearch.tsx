import { t as tr } from "../../i18n";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search, RefreshCw, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { fetchCurrentCompany } from "@/lib/currentCompany";
import { isMissingTable, str, type Row } from "@/lib/ops";
import { Bi } from "@/i18n";
import {
  groupHits, hitRoute, moveSelection, normalizeSearchText, searchAll,
  SEARCH_LIMIT_PER_SOURCE, SEARCH_MIN_CHARS, SEARCH_SOURCES,
  type SearchHit, type SearchKind,
} from "./calc";

type LooseQuery = {
  from: (t: string) => {
    select: (c: string) => {
      order: (c: string, o: { ascending: boolean }) => {
        limit: (n: number) => Promise<{ data: Row[] | null; error: { message: string } | null }>;
      };
    };
  };
};
const loose = supabase as unknown as LooseQuery;

/**
 * بحث شامل (مرحلة 8): Ctrl+K أو Cmd+K من أي صفحة، عبر العملاء والمشاريع
 * والشركاء والموظفين والفواتير والمنتجات والموردين والأصول والفرص
 * والمستندات. تُجلب أحدث السجلات مرة عند الفتح بأعمدة بيضاء محدودة،
 * والمطابقة محلياً — لا يُبنى استعلام من نص المستخدم.
 */
export default function GlobalSearch() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [data, setData] = useState<Partial<Record<SearchKind, Row[]>>>({});
  const [unavailable, setUnavailable] = useState<string[]>([]);
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [selected, setSelected] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [company, ...results] = await Promise.all([
      fetchCurrentCompany(),
      ...SEARCH_SOURCES.map((s) =>
        loose.from(s.table).select(s.columns)
          .order("created_at", { ascending: false })
          .limit(SEARCH_LIMIT_PER_SOURCE)),
    ]);
    setCompanyId(company ? str(company.id) || null : null);
    const next: Partial<Record<SearchKind, Row[]>> = {};
    const missing: string[] = [];
    results.forEach((res, i) => {
      const source = SEARCH_SOURCES[i];
      if (res.error) {
        // جدول لم تُطبق هجرته بعد أو عمود ناقص: يُعلن ولا يُسقط البحث كله.
        missing.push(source.labelKey);
        if (!isMissingTable(res.error)) console.warn(source.table, res.error.message);
        next[source.kind] = [];
      } else {
        next[source.kind] = res.data ?? [];
      }
    });
    setData(next);
    setUnavailable(missing);
    setLoaded(true);
    setLoading(false);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) {
      if (!loaded && !loading) void load();
      requestAnimationFrame(() => inputRef.current?.focus());
    } else {
      setQuery("");
      setSelected(-1);
    }
  }, [open, loaded, loading, load]);

  const hits = useMemo(
    () => searchAll(query, data, companyId), [query, data, companyId]);
  const groups = useMemo(() => groupHits(hits), [hits]);
  const flat = useMemo(() => groups.flatMap((g) => g.hits), [groups]);
  const tooShort = normalizeSearchText(query).length < SEARCH_MIN_CHARS;

  useEffect(() => { setSelected(flat.length ? 0 : -1); }, [query, flat.length]);

  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-hit-index="${selected}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const go = (hit: SearchHit) => {
    setOpen(false);
    navigate(hitRoute(hit));
  };

  const onInputKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setSelected((cur) => moveSelection(cur, e.key === "ArrowDown" ? 1 : -1, flat.length));
    } else if (e.key === "Enter" && selected >= 0 && flat[selected]) {
      e.preventDefault();
      go(flat[selected]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  let flatIndex = -1;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent"
        aria-label={tr("بحث شامل")} title={tr("بحث شامل")}>
        <Search className="h-4 w-4" />
        <span className="hidden sm:inline"><Bi ar="بحث شامل" /></span>
        <kbd dir="ltr" className="hidden rounded border bg-muted px-1 text-[10px] md:inline">Ctrl+K</kbd>
      </button>
      {open && (
        <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/40 p-4 pt-[10vh]"
          onClick={() => setOpen(false)} role="presentation">
          <div className="w-full max-w-2xl overflow-hidden rounded-xl border bg-card shadow-2xl"
            onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true"
            aria-label={tr("بحث شامل")}>
            <div className="flex items-center gap-2 border-b px-4">
              <Search className="h-5 w-5 shrink-0 text-muted-foreground" />
              <input ref={inputRef} value={query} onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onInputKey}
                placeholder={tr("ابحث في العملاء والمشاريع والشركاء والموظفين والفواتير والمنتجات والموردين والأصول والفرص والمستندات…")}
                className="h-14 w-full bg-transparent text-base outline-none"
                role="combobox" aria-expanded={flat.length > 0} aria-controls="global-search-results" />
              <button type="button" onClick={() => void load()} disabled={loading}
                className="shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-accent disabled:opacity-50"
                aria-label={tr("تحديث بيانات البحث")} title={tr("تحديث بيانات البحث")}>
                <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              </button>
              <button type="button" onClick={() => setOpen(false)}
                className="shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-accent"
                aria-label={tr("إغلاق")}>
                <X className="h-4 w-4" />
              </button>
            </div>
            <div ref={listRef} id="global-search-results" role="listbox"
              className="max-h-[55vh] overflow-y-auto p-2">
              {loading && !loaded ? (
                <p className="px-3 py-8 text-center text-sm text-muted-foreground">
                  {tr("جارٍ جلب سجلات البحث…")}
                </p>
              ) : tooShort ? (
                <p className="px-3 py-8 text-center text-sm text-muted-foreground">
                  {tr("اكتب حرفين على الأقل للبحث في كل سجلات النظام.")}
                </p>
              ) : !flat.length ? (
                <p className="px-3 py-8 text-center text-sm text-muted-foreground">
                  {tr("لا نتائج مطابقة لـ «{0}» في السجلات المحملة.", query)}
                </p>
              ) : groups.map((group) => (
                <div key={group.kind} className="mb-2">
                  <p className="px-3 pb-1 pt-2 text-xs font-semibold text-muted-foreground">
                    <Bi ar={group.labelKey} /> ({group.hits.length})
                  </p>
                  {group.hits.map((hit) => {
                    flatIndex += 1;
                    const index = flatIndex;
                    return (
                      <button key={`${hit.kind}-${hit.id}-${index}`} type="button"
                        data-hit-index={index} role="option" aria-selected={index === selected}
                        onMouseEnter={() => setSelected(index)} onClick={() => go(hit)}
                        className={`flex w-full items-baseline gap-2 rounded-lg px-3 py-2 text-start ${
                          index === selected ? "bg-primary text-primary-foreground" : "hover:bg-accent"}`}>
                        <span className="font-medium">{hit.title}</span>
                        {hit.subtitle && (
                          <span className={`truncate text-xs ${
                            index === selected ? "text-primary-foreground/80" : "text-muted-foreground"}`}>
                            {hit.subtitle}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
            <div className="space-y-1 border-t px-4 py-2 text-[11px] text-muted-foreground">
              <p>{tr("الأسهم للتنقل بين النتائج، وEnter لفتح القسم المختص، وEsc للإغلاق.")}</p>
              <p>{tr("يُبحث في أحدث {0} سجل لكل نوع، وتُستبعد سجلات شركة أخرى حيث يوجد معرّف شركة.", SEARCH_LIMIT_PER_SOURCE)}</p>
              {unavailable.length > 0 && (
                <p>{tr("مصادر غير متاحة حالياً (هجرة غير مطبقة أو خطأ): {0}",
                  unavailable.map((k) => tr(k)).join("، "))}</p>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
