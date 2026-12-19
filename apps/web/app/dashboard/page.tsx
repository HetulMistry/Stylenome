import { Providers } from "../providers";
import { ThemeToggle } from "../ui/theme-toggle";
import { Wordmark } from "../wordmark";
import { Dashboard } from "./dashboard";
import { AccountBar } from "./session";

export default function DashboardPage({ tab }: { tab: string | undefined }) {
  return (
    <Providers>
      <header>
        <div className="wrap masthead">
          <Wordmark href="/" />
          <ThemeToggle />
          <AccountBar />
        </div>
      </header>
      <main className="wrap scan">
        <Dashboard
          tab={
            tab === "bookmarks" || tab === "library" || tab === "mashup"
              ? tab
              : "history"
          }
        />
      </main>
    </Providers>
  );
}
