import type { Metadata } from "next";
import { ThemeToggle } from "../ui/theme-toggle";
import { Wordmark } from "../wordmark";
import { AccountForm } from "../login/form";

export const metadata: Metadata = { title: "Sign up · Stylenome" };

export default function SignupPage() {
  return (
    <>
      <header>
        <div className="wrap masthead">
          <Wordmark href="/" />
          <ThemeToggle />
        </div>
      </header>
      <main className="wrap scan">
        <AccountForm mode="signup" />
      </main>
    </>
  );
}
