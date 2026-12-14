"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { LibraryItem } from "@stylenome/api-client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { api } from "../../lib/api";
import { explain } from "../account";
import { Button } from "../ui/button";
import { Select } from "../ui/select";
import { Palette } from "./shared";

const aspects = [
  ["color", "Color"],
  ["typography", "Typography"],
  ["spacing", "Spacing and layout"],
  ["shape", "Corners and depth"],
  ["components", "Components"],
  ["motion", "Motion"],
  ["responsive", "Responsive behavior"],
  ["voice", "Content voice"],
] as const;

export function Mashup({ items }: { items: LibraryItem[] }) {
  const router = useRouter();
  const client = useQueryClient();
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [useAccent, setUseAccent] = useState(false);
  const [accent, setAccent] = useState("#2f5bd0");
  const [hueShift, setHueShift] = useState(0);

  // Start with a different source for each part so the result is a mix.
  const sourceOf = (aspect: string, index: number) =>
    items.find((item) => item.id === picked[aspect]) ??
    items[index % items.length]!;

  const create = useMutation({
    mutationFn: () =>
      api.createMashup({
        name: name.trim() || "New mashup",
        sources: Object.fromEntries(
          aspects.map(([key], index) => [key, sourceOf(key, index).id]),
        ),
        ...(useAccent ? { accent } : {}),
        hueShift,
      }),
    onSuccess: async (item) => {
      await client.invalidateQueries({ queryKey: ["library"] });
      router.push(`/dashboard/${item.id}`);
    },
  });

  if (items.length < 2)
    return (
      <p className="empty">
        A mashup combines finished designs. Scan at least two websites first
      </p>
    );

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!create.isPending) create.mutate();
  }

  return (
    <form onSubmit={submit} className="mashup">
      <label htmlFor="mashup-name">Name</label>
      <input
        id="mashup-name"
        value={name}
        maxLength={100}
        placeholder="New mashup"
        onChange={(event) => setName(event.target.value)}
      />
      <fieldset>
        <legend>Where each part comes from</legend>
        {aspects.map(([key, label], index) => {
          const source = sourceOf(key, index);
          return (
            <div key={key}>
              <label htmlFor={`source-${key}`}>{label}</label>
              <Select
                id={`source-${key}`}
                value={source.id}
                onChange={(value) => setPicked({ ...picked, [key]: value })}
                options={items.map((item) => ({
                  value: item.id,
                  label: item.name,
                }))}
              />
              <Palette colors={source.palette} />
            </div>
          );
        })}
      </fieldset>
      <fieldset>
        <legend>Make it your own</legend>
        <div>
          <label htmlFor="own-accent">
            <input
              id="own-accent"
              type="checkbox"
              checked={useAccent}
              onChange={(event) => setUseAccent(event.target.checked)}
            />
            Use my accent color
          </label>
          <input
            type="color"
            aria-label="Accent color"
            value={accent}
            disabled={!useAccent}
            onChange={(event) => setAccent(event.target.value)}
          />
        </div>
        <div>
          <label htmlFor="hue">Shift the hues</label>
          <input
            id="hue"
            type="range"
            min={-180}
            max={180}
            step={15}
            value={hueShift}
            onChange={(event) => setHueShift(Number(event.target.value))}
          />
          <output htmlFor="hue">{hueShift}°</output>
        </div>
      </fieldset>
      <Button type="submit" aria-disabled={create.isPending}>
        Create mashup
      </Button>
      {create.error && <p role="alert">{explain(create.error)}</p>}
    </form>
  );
}
