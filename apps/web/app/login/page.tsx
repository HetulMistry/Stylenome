import type { Metadata } from "next";
import { ThemeToggle } from "../ui/theme-toggle";
import { Wordmark } from "../wordmark";
import { AccountForm } from "./form";

export const metadata: Metadata = { title: "Log in · Stylenome" };

export default function LoginPage() {
  return (
    <>
      <header>
        <div className="wrap masthead">
          <Wordmark href="/" />
          <ThemeToggle />
        </div>
      </header>
      <main className="wrap scan">
        <AccountForm mode="login" />
      </main>
    </>
  );
}
