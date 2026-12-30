"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { LibraryItem } from "@stylenome/api-client";
import {
  ArrowRight,
  BookmarkMinus,
  BookmarkPlus,
  Download,
  Ellipsis,
  ExternalLink,
  Globe,
  Link2,
  MessageSquareText,
  Pencil,
  Plug,
  RefreshCw,
  SquareArrowOutUpRight,
  Trash2,
} from "lucide-react";
import { useRef, useState, type MouseEvent, type Ref } from "react";
import { flushSync } from "react-dom";
import { api } from "../../lib/api";
import { explain } from "../account";
import { Button } from "../ui/button";
import { CopyItem, Menu, type MenuHandle } from "../ui/menu";
import { buildPrompt, pageLink, running, useDelete, useRescan } from "./shared";

export function useCardMenu() {
  const menu = useRef<MenuHandle>(null);
  const [target, setTarget] = useState<LibraryItem>();
  function openMenu(event: MouseEvent, item: LibraryItem) {
    // Shift with a right click always reaches the browser's menu.
    if (event.shiftKey && event.button === 2) return;
    event.preventDefault();
    flushSync(() => setTarget(item));
    if (event.type === "click") {
      const rect = event.currentTarget.getBoundingClientRect();
      menu.current?.open(rect.left, rect.bottom + 4);
    } else {
      menu.current?.open(event.clientX, event.clientY);
    }
  }
  const actionsFor = (item: LibraryItem) => (
    <Button
      variant="outline"
      size="sm"
      className="design-actions"
      aria-label={`More actions for ${item.name}`}
      aria-haspopup="menu"
      onClick={(event) => openMenu(event, item)}
    >
      <Ellipsis aria-hidden />
    </Button>
  );
  const cardMenu = (
    <CardMenu ref={menu} item={target} onClose={() => menu.current?.close()} />
  );
  return { openMenu, cardMenu, actionsFor };
}

function CardMenu({
  ref,
  item,
  onClose,
}: {
  ref: Ref<MenuHandle>;
  item: LibraryItem | undefined;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const update = useMutation({
    mutationFn: ({
      id,
      ...change
    }: {
      id: string;
      name?: string;
      saved?: boolean;
    }) => api.updateItem(id, change),
    onSettled: () => client.invalidateQueries({ queryKey: ["library"] }),
  });
  const remove = useDelete();
  const rescan = useRescan();
  const create = useMutation({
    mutationFn: (id: string) => api.shareItem(id),
    onSettled: () => client.invalidateQueries({ queryKey: ["library"] }),
  });
  const error = update.error ?? remove.error ?? rescan.error ?? create.error;

  return (
    <>
      {error && <p role="alert">{explain(error)}</p>}
      <Menu ref={ref} label={`Actions for ${item?.name ?? "design"}`}>
        {item && (
          <Items
            item={item}
            onClose={onClose}
            onRename={(name) => update.mutate({ id: item.id, name })}
            onRescan={() => rescan.mutate(item.id)}
            onSave={() => update.mutate({ id: item.id, saved: !item.saved })}
            onShare={async () =>
              pageLink((await create.mutateAsync(item.id)).link)
            }
            onDelete={() => remove.mutate(item.id)}
          />
        )}
      </Menu>
    </>
  );
}

function Items({
  item,
  onClose,
  onRename,
  onRescan,
  onSave,
  onShare,
  onDelete,
}: {
  item: LibraryItem;
  onClose: () => void;
  onRename: (name: string) => void;
  onRescan: () => void;
  onSave: () => void;
  onShare: () => Promise<string>;
  onDelete: () => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const { link, share, url } = item;
  const page = `/dashboard/${item.id}`;
  const then = (action: () => void) => () => {
    onClose();
    action();
  };

  if (renaming)
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const name = String(
            new FormData(event.currentTarget).get("name") ?? "",
          ).trim();
          onClose();
          if (name && name !== item.name) onRename(name);
        }}
      >
        <input
          name="name"
          aria-label="Design name"
          defaultValue={item.name}
          maxLength={100}
          autoFocus
          onFocus={(event) => event.target.select()}
        />
        <Button type="submit" size="sm">
          Rename
        </Button>
      </form>
    );

  return (
    <>
      <a href={page} role="menuitem" onClick={onClose}>
        <ArrowRight aria-hidden="true" /> Open
      </a>
      <a
        href={page}
        target="_blank"
        rel="noreferrer"
        role="menuitem"
        onClick={onClose}
      >
        <SquareArrowOutUpRight aria-hidden="true" /> Open in new tab
      </a>
      {url && (
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          role="menuitem"
          onClick={onClose}
        >
          <Globe aria-hidden="true" /> Visit website
          <ExternalLink aria-hidden="true" className="trailing" />
        </a>
      )}
      <hr />
      {link && (
        <>
          {!share && (
            <CopyItem label="Create share link" icon={Link2} text={onShare} />
          )}
          {share && (
            <>
              <CopyItem
                label="Copy design link"
                icon={Link2}
                text={() => pageLink(share.link)}
              />
              <CopyItem
                label="Copy build prompt"
                icon={MessageSquareText}
                text={() => buildPrompt(share.link)}
              />
              <CopyItem
                label="Copy MCP link"
                icon={Plug}
                text={() => share.mcp}
              />
            </>
          )}
          {item.kind === "scan" && (
            <a
              href={api.designDownload(item.id, "brand-kit.zip")}
              role="menuitem"
              onClick={onClose}
            >
              <Download aria-hidden /> Download brand kit
            </a>
          )}
          <a href={`${link}?download`} role="menuitem" onClick={onClose}>
            <Download aria-hidden="true" /> Download DESIGN.md
          </a>
          <hr />
        </>
      )}
      <button type="button" role="menuitem" onClick={() => setRenaming(true)}>
        <Pencil aria-hidden="true" /> Rename
      </button>
      {url && !running(item) && (
        <button type="button" role="menuitem" onClick={then(onRescan)}>
          <RefreshCw aria-hidden="true" /> Rescan website
        </button>
      )}
      <button type="button" role="menuitem" onClick={then(onSave)}>
        {item.saved ? (
          <>
            <BookmarkMinus aria-hidden="true" /> Remove from library
          </>
        ) : (
          <>
            <BookmarkPlus aria-hidden="true" /> Save to library
          </>
        )}
      </button>
      <button
        type="button"
        role="menuitem"
        className="danger"
        onClick={confirming ? then(onDelete) : () => setConfirming(true)}
      >
        <Trash2 aria-hidden="true" />
        <span aria-live="polite">
          {confirming ? "Confirm delete" : "Delete"}
        </span>
      </button>
    </>
  );
}
