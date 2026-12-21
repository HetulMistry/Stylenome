"use client";

import { Suspense } from "react";
import type { GroupBase, Props } from "react-select";
import { lazyPart } from "./lazy";

export interface Option<T extends string | number> {
  value: T;
  label: string;
}

const ReactSelect = lazyPart<
  Props<Option<string | number>, false, GroupBase<Option<string | number>>>
>(async () => (await import("react-select")).default);

/** The dropdown used across the app. Its look lives in globals.css. */
export function Select<T extends string | number>({
  id,
  label,
  value,
  options,
  onChange,
  idle = false,
}: {
  /** Also the input's id, so that a label element can point at it. */
  id: string;
  /** Names the control when no visible label does. */
  label?: string;
  value: T;
  options: Option<T>[];
  onChange: (value: T) => void;
  /** Shows the value without loading the dropdown, while it is out of sight. */
  idle?: boolean;
}) {
  const selected = options.find((option) => option.value === value);
  // Same box and text as the closed dropdown, so nothing moves when it arrives.
  const placeholder = (
    <div className="select" aria-busy="true">
      <div className="select__control">
        <div className="select__value-container">
          <div className="select__single-value">{selected?.label}</div>
        </div>
      </div>
    </div>
  );
  if (idle) return placeholder;
  return (
    <Suspense fallback={placeholder}>
      <ReactSelect
        className="select"
        classNamePrefix="select"
        unstyled
        inputId={id}
        // A fixed id keeps server and browser markup the same.
        instanceId={id}
        {...(label ? { "aria-label": label } : {})}
        value={selected ?? null}
        options={options}
        isSearchable={options.length > 8}
        onChange={(option) => option && onChange(option.value as T)}
      />
    </Suspense>
  );
}
