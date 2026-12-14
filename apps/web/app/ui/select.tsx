"use client";

import ReactSelect from "react-select";

export interface Option<T extends string | number> {
  value: T;
  label: string;
}

/** The dropdown used across the app. Its look lives in globals.css. */
export function Select<T extends string | number>({
  id,
  label,
  value,
  options,
  onChange,
}: {
  /** Also the input's id, so that a label element can point at it. */
  id: string;
  /** Names the control when no visible label does. */
  label?: string;
  value: T;
  options: Option<T>[];
  onChange: (value: T) => void;
}) {
  return (
    <ReactSelect<Option<T>>
      className="select"
      classNamePrefix="select"
      unstyled
      inputId={id}
      // A fixed id keeps server and browser markup the same.
      instanceId={id}
      {...(label ? { "aria-label": label } : {})}
      value={options.find((option) => option.value === value) ?? null}
      options={options}
      isSearchable={options.length > 8}
      onChange={(option) => option && onChange(option.value)}
    />
  );
}
