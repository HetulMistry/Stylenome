import { Monitor, Moon, Smartphone, Sun } from "lucide-react";
import { useState } from "react";
import { Button } from "../ui/button";

/**
 * A working sample page in a design. It runs in a frame with an origin of its
 * own, because its styles were measured on another website.
 */
export function PagePreview({
  page,
  dark,
  theme,
  setTheme,
}: {
  page: { src: string } | { srcDoc: string };
  dark: boolean;
  theme: "light" | "dark";
  setTheme: (theme: "light" | "dark") => void;
}) {
  const [phone, setPhone] = useState(false);
  return (
    <div className="page-preview">
      <div className="row preview-controls">
        <Button
          variant="outline"
          size="sm"
          aria-label="Full page width"
          title="Full page width"
          aria-pressed={!phone}
          onClick={() => setPhone(false)}
        >
          <Monitor aria-hidden />
        </Button>
        <Button
          variant="outline"
          size="sm"
          aria-label="Phone page width"
          title="Phone page width"
          aria-pressed={phone}
          onClick={() => setPhone(true)}
        >
          <Smartphone aria-hidden />
        </Button>
        {dark && (
          <Button
            variant="outline"
            size="sm"
            aria-label="Dark page"
            title={theme === "dark" ? "Light page" : "Dark page"}
            aria-pressed={theme === "dark"}
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          >
            {theme === "dark" ? <Sun aria-hidden /> : <Moon aria-hidden />}
          </Button>
        )}
      </div>
      <div className="page-frame" data-phone={phone}>
        <iframe
          title="Sample page in this design"
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          {...page}
        />
      </div>
    </div>
  );
}
