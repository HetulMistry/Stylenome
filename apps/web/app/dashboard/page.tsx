import type { Metadata } from "next";
import { ThemeToggle } from "../ui/theme-toggle";
import { Wordmark } from "../wordmark";
import { Dashboard } from "./dashboard";
import { AccountBar } from "./session";

export const metadata: Metadata = { title: "Dashboard · Stylenome" };

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const { tab } = await searchParams;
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
        <Dashboard
          tab={tab === "library" || tab === "mashup" ? tab : "history"}
        />
      </main>
    </>
  );
}
