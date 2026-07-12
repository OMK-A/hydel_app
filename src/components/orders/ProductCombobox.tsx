// ProductCombobox — Sales-side autocomplete that searches Djawahir's
// StockSnapshot via /api/products/search. Used on the order-create
// form. Free-text fallback: if the user types a product not in
// StockSnapshot, "Use as new product" stores the string as both
// productCode and productName (the SupplierRankingService later
// matches by productName too — see its OR clause).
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
import { formatDZD } from "@/lib/format";
import { cn } from "@/lib/utils";

export type ProductComboboxValue = {
  productCode: string;
  productName: string;
};

type SearchResult = {
  productCode: string;
  productName: string;
  quantityInStock: number;
  unitPrice: number | null;
};

type Props = {
  value: ProductComboboxValue;
  onChange: (next: ProductComboboxValue) => void;
  autoFocus?: boolean;
};

const DEBOUNCE_MS = 250;

function triggerLabel(
  value: ProductComboboxValue,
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

export function ProductCombobox({ value, onChange, autoFocus }: Props) {
  const t = useTranslations("productCombobox");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);

  // Reset the query state every time the popover opens so the user
  // sees the full top-20 list (q=" " short-circuits to []) rather than
  // stale text from a previous open.
  useEffect(() => {
    if (open) {
      setQuery("");
      setResults([]);
    }
  }, [open]);

  // Debounced fetch on query changes. <2 chars hits the empty-array
  // short-circuit in the route handler, so we don't bother sending it.
  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const handle = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/products/search?q=${encodeURIComponent(trimmed)}`
        );
        if (res.ok) {
          const data = (await res.json()) as SearchResult[];
          setResults(data);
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

  function handlePick(r: SearchResult) {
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
  // Surface the free-text fallback whenever the user has typed something
  // and either no results came back, or none of the results exactly
  // matches their typed code (case-insensitive).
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
        className="w-[var(--anchor-width)] min-w-[20rem] p-0"
      >
        <Command shouldFilter={false}>
          <CommandInput
            placeholder={t("searchPlaceholder")}
            value={query}
            onValueChange={setQuery}
          />
          <CommandList>
            {!loading && results.length === 0 && trimmed.length < 2 && (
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
                className="flex items-center justify-between gap-3"
              >
                <span className="truncate">
                  <span className="font-mono text-xs text-muted-foreground">
                    {r.productCode}
                  </span>{" "}
                  — <span>{r.productName}</span>
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {t("qtyInline", { n: r.quantityInStock })}
                  {r.unitPrice !== null && (
                    <> · {formatDZD(r.unitPrice)}</>
                  )}
                </span>
              </CommandItem>
            ))}
            {showFreeTextFallback && (
              <CommandItem
                value={`__freetext__${trimmed}`}
                onSelect={handleFreeText}
                className="text-muted-foreground italic"
              >
                {t("useAsNewProduct", { trimmed })}
              </CommandItem>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
