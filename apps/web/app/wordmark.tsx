export function BrandMark() {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="currentColor"
      width="34"
      height="34"
      aria-hidden="true"
    >
      <path d="M1 15 14 2h20L21 15z" />
      <path d="m1 25 8-8h26l-8 8z" />
      <path d="m2 34 7-7h19l-7 7z" />
    </svg>
  );
}

export function Wordmark({ href = "#top" }: { href?: string }) {
  return (
    <a href={href} className="wordmark">
      <BrandMark />
      Stylenome
    </a>
  );
}
