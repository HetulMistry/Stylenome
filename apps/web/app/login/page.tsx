import type { Metadata } from "next";
import { Wordmark } from "../wordmark";
import { LoginForm } from "./form";

export const metadata: Metadata = { title: "Log in · Stylenome" };

export default function LoginPage() {
  return (
    <>
      <header>
        <div className="wrap masthead">
          <Wordmark href="/" />
        </div>
      </header>
      <main className="wrap scan">
        <LoginForm />
      </main>
    </>
  );
}
