// SupplierNameCombobox — autocomplete for supplier names against the
// Purchasing supplier directory. Searches via /api/suppliers/search
// (unaccent ILIKE). No free-text fallback — suppliers must exist in DB.
// Pattern mirrors ProductCombobox: 200ms debounce, cmdk Popover.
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

type SearchResult = {
  id: string;
  name: string;
};

type Props = {
  value: string | null;          // supplierId — null means nothing selected
  displayName?: string | null;   // name to show in trigger when value is set
  onSelect: (supplierId: string | null, name: string | null) => void;
};

const DEBOUNCE_MS = 200;

export function SupplierNameCombobox({ value, displayName, onSelect }: Props) {
  const t = useTranslations("supplierCombobox");
  const tProduct = useTranslations("productCombobox");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);

  // Reset query every time popover opens.
  useEffect(() => {
    if (open) {
      setQuery("");
      setResults([]);
    }
  }, [open]);

  // Debounced fetch — skip if query is too short.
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
          `/api/suppliers/search?q=${encodeURIComponent(trimmed)}`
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
    onSelect(r.id, r.name);
    setOpen(false);
  }

  function handleClear() {
    onSelect(null, null);
    setOpen(false);
  }

  const isSelected = value !== null;
  const triggerText = isSelected
    ? (displayName || t("supplierSelected"))
    : t("searchSuppliers");
  const trimmed = query.trim();

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className={cn(
          "flex h-8 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-input bg-transparent px-2.5 py-1 text-sm outline-none transition-colors",
          "focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
          "disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50"
        )}
      >
        <span
          className={cn(
            "truncate text-left",
            !isSelected && "text-muted-foreground"
          )}
        >
          {triggerText}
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
            placeholder={t("searchByNamePlaceholder")}
            value={query}
            onValueChange={setQuery}
          />
          <CommandList>
            {isSelected && (
              <CommandItem
                value="__clear__"
                onSelect={handleClear}
                className="text-muted-foreground"
              >
                {t("clearSelection")}
              </CommandItem>
            )}
            {!loading && results.length === 0 && trimmed.length < 2 && (
              <CommandEmpty>{tProduct("typeAtLeast2")}</CommandEmpty>
            )}
            {loading && (
              <div className="px-3 py-2 text-xs text-muted-foreground">
                {tProduct("searching")}
              </div>
            )}
            {results.map((r) => (
              <CommandItem
                key={r.id}
                value={r.id}
                onSelect={() => handlePick(r)}
              >
                {r.name}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
