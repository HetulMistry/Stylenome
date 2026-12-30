"use client";

import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { ApiRequestError } from "@stylenome/api-client";
import type { UIProviderProps } from "@stylenome/ui";
import { Component, useState } from "react";
import type { ReactNode } from "react";
import { Button, buttonVariants } from "./ui/button";
import { Failure } from "./ui/failure";

/** A session can end while its page is open, for example from another device. */
function onError(error: Error) {
  if (
    error instanceof ApiRequestError &&
    error.response.code === "LOGIN_REQUIRED"
  )
    window.location.replace("/login");
}

/** The API gives the same answer again, unless it failed or was not reached. */
const retry = (count: number, error: Error) =>
  count < 3 && !(error instanceof ApiRequestError && error.status < 500);

/** React removes a page that breaks. This takes its place. */
class Boundary extends Component<{ children: ReactNode }> {
  override state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  override render() {
    if (!this.state.broken) return this.props.children;
    return (
      <main className="wrap scan">
        <Failure
          title="This page stopped working"
          text="Reload it to go on. Everything you saved is still there."
        >
          <Button onClick={() => location.reload()}>Reload the page</Button>
          <a href="/" className={buttonVariants({ variant: "outline" })}>
            Go to the home page
          </a>
        </Failure>
      </main>
    );
  }
}

export function Providers({ children }: UIProviderProps<ReactNode>) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry } },
        queryCache: new QueryCache({ onError }),
        mutationCache: new MutationCache({ onError }),
      }),
  );
  return (
    <QueryClientProvider client={client}>
      <Boundary>{children}</Boundary>
    </QueryClientProvider>
  );
}
