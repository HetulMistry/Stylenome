"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import type { ScanStatus } from "@stylenome/api-client";
import { useState, type FormEvent } from "react";
import { api, siteAddress } from "../../lib/api";
import { explain, useRequiredSession } from "../account";
import { Button } from "../ui/button";
import { Failure } from "../ui/failure";
import { ScanReport } from "./report";

const progress: Record<Exclude<ScanStatus, "failed">, string> = {
  queued: "Waiting to start",
  rendering: "Opening the page in Chromium",
  extracting: "Reading the styles of each visible element",
  analyzing: "Counting colors and type",
  completed: "Loading the report",
};

export function ScanWorkspace({ savedId }: { savedId?: string | undefined }) {
  const session = useRequiredSession();
  const fixture = session.data?.fixtureOnly;
  const [url, setUrl] = useState("");
  const start = useMutation({
    mutationFn: async (input: string) => api.startScan(siteAddress(input)),
  });
  // A saved scan stays open until a new one is submitted.
  const id = start.isIdle ? savedId : start.data?.id;
  const scan = useQuery({
    queryKey: ["scan", id],
    queryFn: () => api.scan(id!),
    enabled: id !== undefined,
    refetchInterval: ({ state }) =>
      state.error ||
      state.data?.status === "completed" ||
      state.data?.status === "failed"
        ? false
        : 1000,
  });
  const status = scan.data?.status ?? (id ? "queued" : undefined);
  const system = useQuery({
    queryKey: ["design-system", id],
    queryFn: () => api.designSystem(id!),
    enabled: status === "completed",
    staleTime: Infinity,
  });

  const error = start.error ?? scan.error ?? system.error;
  const failure = error ? explain(error) : scan.data?.failure;
  const busy =
    start.isPending || (id !== undefined && !failure && !system.data);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!busy) start.mutate(fixture ? "https://stylenome.test/" : url);
  }

  if (!session.data?.email)
    return session.error ? (
      <Failure title="This page did not load" text={explain(session.error)}>
        <Button onClick={() => void session.refetch()}>Try again</Button>
      </Failure>
    ) : (
      <p role="status">Checking your session</p>
    );
  return (
    <>
      <h1>{fixture ? "Scan the bundled fixture" : "Scan a website"}</h1>
      {fixture && (
        <p>
          Run the sample scan, then select a color in the report to explore the
          design.
        </p>
      )}
      <form onSubmit={submit} className="scan-form" noValidate>
        <label htmlFor="url">Page address</label>
        <div>
          <input
            id="url"
            type="url"
            inputMode="url"
            autoComplete="url"
            placeholder="example.com"
            readOnly={fixture}
            value={fixture ? "https://stylenome.test/" : url}
            onChange={(event) => setUrl(event.target.value)}
            aria-describedby="scan-status"
            aria-invalid={Boolean(failure)}
          />
          <Button type="submit" aria-disabled={busy} aria-busy={busy}>
            Scan page
          </Button>
        </div>
        <p id="scan-status" role="status" data-failed={Boolean(failure)}>
          {failure ??
            (busy
              ? progress[status && status !== "failed" ? status : "queued"]
              : fixture
                ? "This server only scans the offline sample."
                : "Reads one public page, scrolling through it so animated content appears.")}
        </p>
      </form>
      {id && system.data && !failure && (
        <ScanReport key={id} id={id} system={system.data} />
      )}
    </>
  );
}
