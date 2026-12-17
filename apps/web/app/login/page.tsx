import { Providers } from "../providers";
import { ThemeToggle } from "../ui/theme-toggle";
import { Wordmark } from "../wordmark";
import { AccountForm } from "./form";

export default function LoginPage() {
  return (
    <Providers>
      <header>
        <div className="wrap masthead">
          <Wordmark href="/" />
          <ThemeToggle />
        </div>
      </header>
      <main className="wrap scan">
        <AccountForm mode="login" />
      </main>
    </Providers>
  );
}
