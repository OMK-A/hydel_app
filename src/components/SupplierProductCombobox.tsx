"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronsUpDownIcon } from "lucide-react";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/**
 * SupplierProductCombobox — Catalog/Research picker that searches the
 * supplier catalog (SupplierProduct) rather than Djawahir's
 * StockSnapshot.
 *
 * Mirrors the Sales-side ProductCombobox in structure (debounced fetch,
 * cmdk popover, free-text fallback) but:
 *   - Hits /api/supplier-products/search (returns { items: [...] })
 *   - Distinct by productCode — picking a code surfaces every supplier
 *     offering it in the page below.
 *   - Wider popover so long supplier-product names don't clip.
 */
export type SupplierProductComboboxValue = {
  productCode: string;
  productName: string;
};

type SearchItem = {
  productCode: string;
  productName: string;
};

type SearchResponse = {
  items: SearchItem[];
};

type Props = {
  value: SupplierProductComboboxValue;
  onChange: (next: SupplierProductComboboxValue) => void;
  autoFocus?: boolean;
};

const DEBOUNCE_MS = 250;

function triggerLabel(
  value: SupplierProductComboboxValue,
  placeholderText: string
): {
  text: string;
  isPlaceholder: boolean;
} {
  const code = value.productCode.trim();
  const name = value.productName.trim();
  if (code && name) return { text: `${code} — ${name}`, isPlaceholder: false };
  if (name) return { text: name, isPlaceholder: false };
  if (code) return { text: code, isPlaceholder: false };
  return { text: placeholderText, isPlaceholder: true };
}

export function SupplierProductCombobox({ value, onChange, autoFocus }: Props) {
  const t = useTranslations("productCombobox");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchItem[]>([]);
  const [loading, setLoading] = useState(false);

  // Reset query state on each open. The empty-query case still hits the
  // server (see effect below) so the user sees a default top-50 list.
  useEffect(() => {
    if (open) {
      setQuery("");
      setResults([]);
    }
  }, [open]);

  // Debounced fetch on query changes. Empty / 1-char queries also fetch
  // — the endpoint returns the recent-50 default so the dropdown isn't
  // blank when the user opens it without typing.
  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();

    setLoading(true);
    const handle = setTimeout(async () => {
      try {
        const url =
          trimmed.length >= 2
            ? `/api/supplier-products/search?q=${encodeURIComponent(trimmed)}`
            : `/api/supplier-products/search`;
        const res = await fetch(url);
        if (res.ok) {
          const data = (await res.json()) as SearchResponse;
          setResults(Array.isArray(data.items) ? data.items : []);
        } else {
          setResults([]);
        }
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, DEBOUNCE_MS);

    return () => clearTimeout(handle);
  }, [query, open]);

  function handlePick(r: SearchItem) {
    onChange({ productCode: r.productCode, productName: r.productName });
    setOpen(false);
  }

  function handleFreeText() {
    const t = query.trim();
    if (!t) return;
    onChange({ productCode: t, productName: t });
    setOpen(false);
  }

  const label = triggerLabel(value, t("selectProduct"));
  const trimmed = query.trim();
  const hasExactCodeMatch = results.some(
    (r) => r.productCode.toLowerCase() === trimmed.toLowerCase()
  );
  const showFreeTextFallback =
    trimmed.length >= 2 && !loading && !hasExactCodeMatch;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        autoFocus={autoFocus}
        className={cn(
          "flex h-8 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-input bg-transparent px-2.5 py-1 text-sm outline-none transition-colors",
          "focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
          "disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50"
        )}
      >
        <span
          className={cn(
            "truncate text-left",
            label.isPlaceholder && "text-muted-foreground"
          )}
        >
          {label.text}
        </span>
        <ChevronsUpDownIcon className="size-4 shrink-0 opacity-50" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={4}
        className="w-[var(--anchor-width)] min-w-[500px] p-0"
      >
        <Command shouldFilter={false}>
          <CommandInput
            placeholder={t("searchSupplierCatalogPlaceholder")}
            value={query}
            onValueChange={setQuery}
          />
          <CommandList>
            {!loading && results.length === 0 && trimmed.length === 0 && (
              <CommandEmpty>{t("noSupplierProductsYet")}</CommandEmpty>
            )}
            {!loading &&
              results.length === 0 &&
              trimmed.length > 0 &&
              trimmed.length < 2 && (
                <CommandEmpty>{t("typeAtLeast2")}</CommandEmpty>
              )}
            {loading && results.length === 0 && (
              <div className="px-3 py-2 text-xs text-muted-foreground">
                {t("searching")}
              </div>
            )}
            {results.map((r) => (
              <CommandItem
                key={r.productCode}
                value={r.productCode}
                onSelect={() => handlePick(r)}
                className="flex items-start gap-3"
              >
                <span className="font-mono text-xs text-muted-foreground whitespace-nowrap">
                  {r.productCode}
                </span>
                <span className="flex-1 break-words">{r.productName}</span>
              </CommandItem>
            ))}
            {showFreeTextFallback && (
              <CommandItem
                value={`__freetext__${trimmed}`}
                onSelect={handleFreeText}
                className="text-muted-foreground italic"
              >
                {t("useAsCode", { trimmed })}
              </CommandItem>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
