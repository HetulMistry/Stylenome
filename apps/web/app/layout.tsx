import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Providers } from "./providers";
import "@fontsource-variable/geist";
import "./globals.css";
import "./ui/themes/themes.css";
import { ContextMenu } from "./ui/context-menu";
import { themeScript } from "./ui/theme-script";

export const metadata: Metadata = {
  title: "Stylenome — Website design extraction",
  description:
    "Explore the colors and typography behind a website with Stylenome, an open-source, self-hosted design analysis tool.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <Providers>{children}</Providers>
        <ContextMenu />
        <a href="#" className="to-top" aria-label="Back to top">
          ↑
        </a>
      </body>
    </html>
  );
}
