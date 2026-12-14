import type { Metadata } from "next";
import { Wordmark } from "../wordmark";
import { LogoutButton, ScanList } from "./scans";

export const metadata: Metadata = { title: "Dashboard · Stylenome" };

export default function DashboardPage() {
  return (
    <>
      <header>
        <div className="wrap masthead">
          <Wordmark href="/" />
          <LogoutButton />
        </div>
      </header>
      <main className="wrap scan">
        <ScanList />
      </main>
    </>
  );
}
