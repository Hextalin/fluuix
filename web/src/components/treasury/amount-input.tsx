"use client";

import { useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import { caretAfterFormat, formatAmountDraft } from "@/lib/amount-format";
import { treasuryConfig } from "@/lib/config";
import { formatArgt } from "@/lib/treasury-rail";
import { Money } from "./money";

type AmountInputProps = Omit<ComponentProps<"input">, "value" | "defaultValue" | "onChange" | "type" | "max"> & {
  defaultValue?: string;
  /** Controlled value, already formatted. */
  value?: string;
  onValueChange?: (value: string) => void;
  /** Available balance in base units. Shows it below the input and enables "Máx". */
  available?: string;
  token?: string;
};

/**
 * Amount input that groups thousands while typing (1.250.000,50). It keeps the caret in place
 * and submits the formatted text, which `parseArgt` already accepts.
 */
export function AmountInput({ defaultValue = "", value, onValueChange, available, token = treasuryConfig.tokenSymbol, style, ...props }: AmountInputProps) {
  const [draft, setDraft] = useState(() => formatAmountDraft(defaultValue));
  const input = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);
  const current = value ?? draft;

  useLayoutEffect(() => {
    if (caret.current === null || input.current !== document.activeElement) return;
    input.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });

  function update(next: string) {
    if (value === undefined) setDraft(next);
    onValueChange?.(next);
  }

  return <>
    <span className="relative block">
      <input
        {...props}
        ref={input}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={current}
        onChange={event => {
          const raw = event.target.value;
          const formatted = formatAmountDraft(raw);
          caret.current = caretAfterFormat(raw, event.target.selectionStart ?? raw.length, formatted);
          update(formatted);
        }}
        style={{ ...style, ...(available !== undefined && { paddingRight: 64 }) }}
      />
      {available !== undefined && <button
        type="button"
        onClick={() => update(formatArgt(available, 18))}
        className="absolute top-1/2 right-2 mt-1 -translate-y-1/2 rounded px-2 py-1 text-[10px] font-medium text-moss hover:bg-tint"
        aria-label="Usar todo el saldo disponible"
      >Máx</button>}
    </span>
    {/* Legacy form CSS makes every <small> inside a label a block, so the token goes as plain text. */}
    {available !== undefined && <small>Disponible: <Money value={available} token={null}/> {token} · coma para decimales</small>}
  </>;
}
