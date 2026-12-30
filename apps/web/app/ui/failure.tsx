import type { ReactNode } from "react";

/** Takes the place of a screen that cannot be shown, with a way to go on. */
export function Failure({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children: ReactNode;
}) {
  return (
    <section className="empty" role="alert">
      <h1 className="text-[28px]! tracking-tight text-foreground">{title}</h1>
      <p>{text}</p>
      <div className="row">{children}</div>
    </section>
  );
}
