import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Providers } from "./providers";
import "@fontsource-variable/geist";
import "./globals.css";

export const metadata: Metadata = {
  title: "Stylenome — Website design extraction",
  description:
    "Explore the colors and typography behind a website with Stylenome, an open-source, self-hosted design analysis tool.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
