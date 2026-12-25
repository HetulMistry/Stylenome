import { readablePairs } from "./insights";

export function Pairs({ palette }: { palette: string[] }) {
  const pairs = readablePairs(palette);
  if (!pairs.length) return null;
  return (
    <>
      <p>Pairs that pass AA for text</p>
      <ul className="pairs">
        {pairs.map(({ back, text, ratio }) => (
          <li
            key={back + text}
            title={`${text} on ${back}`}
            style={{ background: back, color: text }}
          >
            <b aria-hidden>Aa</b>
            <span className="sr-only">
              {text} on {back}
            </span>
            {ratio.toFixed(1)}
          </li>
        ))}
      </ul>
    </>
  );
}
