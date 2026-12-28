"use client";

import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { ApiRequestError } from "@stylenome/api-client";
import type { UIProviderProps } from "@stylenome/ui";
import { useState } from "react";
import type { ReactNode } from "react";

/** A session can end while its page is open, for example from another device. */
function onError(error: Error) {
  if (
    error instanceof ApiRequestError &&
    error.response.code === "LOGIN_REQUIRED"
  )
    window.location.replace("/login");
}

export function Providers({ children }: UIProviderProps<ReactNode>) {
  const [client] = useState(
    () =>
      new QueryClient({
        queryCache: new QueryCache({ onError }),
        mutationCache: new MutationCache({ onError }),
      }),
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
