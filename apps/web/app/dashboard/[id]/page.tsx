import type { Metadata } from "next";
import { ThemeToggle } from "../../ui/theme-toggle";
import { Wordmark } from "../../wordmark";
import { AccountBar } from "../session";
import { DesignDetail } from "./detail";

export const metadata: Metadata = { title: "Design · Stylenome" };

export default async function DesignPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <>
      <header>
        <div className="wrap masthead">
          <Wordmark href="/" />
          <ThemeToggle />
          <AccountBar />
        </div>
      </header>
      <main className="wrap scan">
        <DesignDetail id={id} />
      </main>
    </>
  );
}
