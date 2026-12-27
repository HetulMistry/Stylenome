import { Providers } from "../providers";
import { ThemeToggle } from "../ui/theme-toggle";
import { Wordmark } from "../wordmark";
import { AccountForm, type AccountMode } from "./form";

export default function AccountPage({ mode }: { mode: AccountMode }) {
  return (
    <Providers>
      <header>
        <div className="wrap masthead">
          <Wordmark href="/" />
          <ThemeToggle />
        </div>
      </header>
      <main className="wrap scan">
        <AccountForm mode={mode} />
      </main>
    </Providers>
  );
}
