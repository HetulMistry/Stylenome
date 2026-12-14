import {
  ArrowDown,
  ArrowUpRight,
  ChevronDown,
  SquareTerminal,
} from "lucide-react";
import { buttonVariants } from "./ui/button";
import { ProductDemo } from "./sample-report";
import { Navigation } from "./navigation";

const repo = "https://github.com/HetulMistry/Stylenome";

function Wordmark() {
  return (
    <a href="#top" className="wordmark">
      <svg
        viewBox="0 0 36 36"
        fill="currentColor"
        width="34"
        height="34"
        aria-hidden="true"
      >
        <path d="M1 15 14 2h20L21 15zm0 10 8-8h26l-8 8zm1 9 7-7h19l-7 7z" />
      </svg>
      Stylenome
    </a>
  );
}

const steps = [
  {
    name: "Render the page",
    description:
      "Stylenome opens the bundled sample in an isolated Chromium browser. The page renders locally with external requests blocked.",
    label: "Sample HTML",
    example: '<button type="button">Example action</button>',
  },
  {
    name: "Read the styles",
    description:
      "Stylenome records the colors and typography the browser used for each visible element. Select a value to see its CSS selector.",
    label: "Computed style",
    example: "button { background-color: #294dc4; }",
  },
  {
    name: "Use the results",
    description:
      "Export the sample palette as CSS variables. Run the scan locally to get a screenshot and a JSON file with every observation.",
    label: "Exported CSS",
    example: ":root {\n  --observed-color-294dc4: #294dc4;\n}",
  },
];

export default function Home() {
  return (
    <>
      <header id="top">
        <div className="wrap masthead">
          <Wordmark />
          <Navigation docs={repo + "#readme"} />
          <a
            className={buttonVariants({
              variant: "outline",
              size: "sm",
              className: "github",
            })}
            href={repo}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M12 .7A11.6 11.6 0 0 0 8.33 23.3c.58.1.8-.25.8-.56v-2.2c-3.25.7-3.94-1.38-3.94-1.38-.53-1.34-1.3-1.7-1.3-1.7-1.05-.72.09-.71.09-.71 1.17.08 1.79 1.2 1.79 1.2 1.04 1.8 2.73 1.28 3.4.98.1-.76.4-1.27.74-1.56-2.59-.3-5.31-1.3-5.31-5.76 0-1.28.46-2.32 1.2-3.14-.12-.3-.52-1.49.12-3.09 0 0 .98-.3 3.2 1.2a11.3 11.3 0 0 1 5.8 0c2.22-1.5 3.2-1.2 3.2-1.2.64 1.6.24 2.8.12 3.09.75.82 1.2 1.86 1.2 3.14 0 4.47-2.72 5.46-5.32 5.75.42.36.79 1.07.79 2.16v3.22c0 .31.2.67.8.56A11.6 11.6 0 0 0 12 .7Z" />
            </svg>
            GitHub
          </a>
        </div>
      </header>
      <main className="wrap">
        <ProductDemo>
          <div className="intro">
            <h1 id="headline">
              Extract a website’s
              <br />
              design DNA.
            </h1>
            <p>
              Turn a page’s colors and typography into reusable design tokens.
              Trace each value back to its CSS. Free, open source, and
              self-hosted.
            </p>
            <div className="actions">
              <a href="#sample" className={buttonVariants()}>
                View sample report <ArrowDown />
              </a>
              <a
                href="#self-host"
                className={buttonVariants({ variant: "outline" })}
              >
                <SquareTerminal /> Self-host
              </a>
            </div>
          </div>
        </ProductDemo>
        <section id="how-it-works" className="info">
          <div>
            <h2>How it works</h2>
            <p className="steps-intro">
              Follow a button’s color from the sample page to a CSS variable.
            </p>
          </div>
          <ol>
            {steps.map(({ name, description, label, example }, index) => (
              <li key={name}>
                <details open={index === 0}>
                  <summary>
                    <h3>
                      <span>0{index + 1}</span>
                      {name}
                      <ChevronDown />
                    </h3>
                  </summary>
                  <div>
                    <p>{description}</p>
                    <pre>
                      <span>{label}</span>
                      <code>{example}</code>
                    </pre>
                  </div>
                </details>
              </li>
            ))}
          </ol>
        </section>
        <section id="self-host" className="info">
          <h2>Run it locally</h2>
          <div>
            <p>
              Use Node.js 24 LTS and pnpm 12.29.0 in a local clone of Stylenome.
              The CLI runs the bundled sample offline and saves the results in{" "}
              <code>./data</code>. Scanning public URLs is still in development.
            </p>
            <pre>
              <code>{`pnpm install
pnpm exec playwright install chromium
pnpm build:cli
node apps/cli/dist/index.js scan --out ./data`}</code>
            </pre>
            <a className="text-link" href={repo + "#run-locally"}>
              Full setup guide <ArrowUpRight />
            </a>
          </div>
        </section>
      </main>
      <footer className="wrap">
        <Wordmark />
        <a href={repo + "/blob/main/LICENSE"}>Apache 2.0</a>
        <a href={repo + "/blob/main/ROADMAP.md"}>Roadmap</a>
        <a href={repo}>GitHub</a>
      </footer>
    </>
  );
}
