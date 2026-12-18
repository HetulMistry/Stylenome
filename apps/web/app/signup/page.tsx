import { Providers } from "../providers";
import { ThemeToggle } from "../ui/theme-toggle";
import { Wordmark } from "../wordmark";
import { AccountForm } from "../login/form";

export default function SignupPage() {
  return (
    <Providers>
      <header>
        <div className="wrap masthead">
          <Wordmark href="/" />
          <ThemeToggle />
        </div>
      </header>
      <main className="wrap scan">
        <AccountForm mode="signup" />
      </main>
    </Providers>
  );
}
