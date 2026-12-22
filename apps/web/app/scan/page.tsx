import { Providers } from "../providers";
import { AccountButton } from "../account";
import { ThemeToggle } from "../ui/theme-toggle";
import { Wordmark } from "../wordmark";
import { ScanWorkspace } from "./workspace";

export default function ScanPage({
  savedId,
}: {
  savedId?: string | undefined;
}) {
  return (
    <Providers>
      <header>
        <div className="wrap masthead">
          <Wordmark href="/" />
          <ThemeToggle />
          <AccountButton />
        </div>
      </header>
      <main className="wrap scan scan-studio">
        <ScanWorkspace key={savedId} savedId={savedId} />
      </main>
    </Providers>
  );
}
