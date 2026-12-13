"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { UIProviderProps } from "@stylenome/ui";
import { useState } from "react";
import type { ReactNode } from "react";

export function Providers({ children }: UIProviderProps<ReactNode>) {
  const [client] = useState(() => new QueryClient());
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
