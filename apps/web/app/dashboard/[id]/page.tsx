import { Providers } from "../../providers";
import { ThemeToggle } from "../../ui/theme-toggle";
import { Wordmark } from "../../wordmark";
import { AccountBar } from "../session";
import { DesignDetail } from "./detail";

export default function DesignPage({ id }: { id: string }) {
  return (
    <Providers>
      <header>
        <div className="wrap masthead">
          <Wordmark href="/app" />
          <ThemeToggle />
          <AccountBar />
        </div>
      </header>
      <main className="wrap scan">
        <DesignDetail id={id} />
      </main>
    </Providers>
  );
}
