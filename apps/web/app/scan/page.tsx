import type { Metadata } from "next";
import { AccountButton } from "../account";
import { ThemeToggle } from "../ui/theme-toggle";
import { Wordmark } from "../wordmark";
import { ScanWorkspace } from "./workspace";

export const metadata: Metadata = {
  title: "Scan a website · Stylenome",
  description: "Read the colors and typography a public web page uses.",
};

export default async function ScanPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string | string[] }>;
}) {
  const { id } = await searchParams;
  const savedId = typeof id === "string" ? id : undefined;
  return (
    <>
      <header>
        <div className="wrap masthead">
          <Wordmark href="/" />
          <ThemeToggle />
          <AccountButton />
        </div>
      </header>
      <main className="wrap scan">
        <ScanWorkspace key={savedId} savedId={savedId} />
      </main>
    </>
  );
}
