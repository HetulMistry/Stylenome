import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { LibraryDetail } from "@stylenome/api-client";
import { Check, Copy, Link2 } from "lucide-react";
import { useState } from "react";
import { api } from "../../../lib/api";
import { explain } from "../../account";
import { Button } from "../../ui/button";
import { buildPrompt, date, mcpCommand, pageLink } from "../shared";

function CopyButton({ label, text }: { label: string; text: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setState("copied");
        } catch {
          setState("failed");
        }
        setTimeout(() => setState("idle"), 2000);
      }}
    >
      {state === "copied" ? <Check /> : <Copy />}
      <span aria-live="polite">
        {state === "copied"
          ? "Copied"
          : state === "failed"
            ? "Copy failed"
            : label}
      </span>
    </Button>
  );
}

export function Sharing({ item }: { item: LibraryDetail }) {
  const client = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const onSettled = () => client.invalidateQueries({ queryKey: ["library"] });
  const create = useMutation({
    mutationFn: () => api.shareItem(item.id),
    onSettled,
  });
  const revoke = useMutation({
    mutationFn: () => api.revokeShare(item.id),
    onSettled,
  });
  const { share } = item;
  const error = create.error ?? revoke.error;
  const pending = create.isPending || revoke.isPending;

  if (!share)
    return (
      <>
        <p>
          Only you can open this design and its screenshots. A share link shows
          the design to anyone you send it to, and lets a coding tool read it
        </p>
        {error && <p role="alert">{explain(error)}</p>}
        <div className="row">
          <Button
            size="sm"
            aria-disabled={pending}
            onClick={() => {
              revoke.reset();
              if (!pending) create.mutate();
            }}
          >
            <Link2 aria-hidden /> Create share link
          </Button>
        </div>
      </>
    );

  const local = /^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(share.link);
  return (
    <>
      <div className="row">
        <input
          readOnly
          aria-label="Page link"
          value={pageLink(share.link)}
          onFocus={(event) => event.target.select()}
        />
        <CopyButton label="Copy page link" text={pageLink(share.link)} />
      </div>
      <p>The page link opens a sample page in this design, for people</p>
      <div className="row">
        <input
          readOnly
          aria-label="Design file link"
          value={share.link}
          onFocus={(event) => event.target.select()}
        />
        <CopyButton label="Copy file link" text={share.link} />
        <CopyButton label="Copy prompt" text={buildPrompt(share.link)} />
      </div>
      <div className="row">
        <input
          readOnly
          aria-label="MCP server link"
          value={share.mcp}
          onFocus={(event) => event.target.select()}
        />
        <CopyButton label="Copy MCP link" text={share.mcp} />
        <CopyButton
          label="Copy Claude Code command"
          text={mcpCommand(item.name, share.mcp)}
        />
      </div>
      <p>
        The MCP link lets a coding tool read the design brief, tokens,
        components and screenshots as it needs them, and check its CSS against
        the design
      </p>
      {local && (
        <p>
          These links work for tools running on this computer, such as Claude
          Code. For Claude on the web, download the file and attach it
        </p>
      )}
      <div className="row share-state">
        <p>
          Anyone with these links can read this design, including after a
          rescan. Shared {date.format(new Date(share.createdAt))}
        </p>
        <Button
          variant="outline"
          size="sm"
          className={confirming ? "danger" : undefined}
          aria-disabled={pending}
          onBlur={() => setConfirming(false)}
          onClick={() => {
            if (pending) return;
            if (!confirming) return setConfirming(true);
            setConfirming(false);
            create.reset();
            revoke.mutate();
          }}
        >
          {confirming ? "Confirm revoke" : "Revoke links"}
        </Button>
      </div>
      {error && <p role="alert">{explain(error)}</p>}
    </>
  );
}
