import type {
  ActiveSession,
  ApiError,
  Bookmark,
  DesignComparison,
  DesignShare,
  LibraryItem,
  ScanSummary,
  SessionState,
} from "@stylenome/contracts";
import type { DesignSystem } from "@stylenome/design-schema";

export {
  accentText,
  contrastWarnings,
  shiftedColor,
} from "@stylenome/design-schema";
export { maxSitePages } from "@stylenome/contracts/limits";
export type {
  DesignComparison,
  DesignShare,
  LibraryItem,
  ScanStatus,
  ScanSummary,
  SessionState,
} from "@stylenome/contracts";
export type { DesignSystem, Observation } from "@stylenome/design-schema";

interface ComponentGroup {
  kind: string;
  count: number;
  variants: {
    count: number;
    style: Record<string, string>;
    states?: { selector: string; state: string; declarations: string }[];
  }[];
}
export interface LibraryDetail extends LibraryItem {
  brand?: {
    assets: {
      kind: string;
      url: string | null;
      page: string;
      alt: string;
      file: string | null;
    }[];
  };
  desktopWidth?: number;
  components?: {
    components: ComponentGroup[];
    breakpoints?: { width: number; components: ComponentGroup[] }[];
  };
  previousAt: string | null;
  markdown: string | null;
  themes?: {
    version: 1;
    pages: {
      path: string;
      notes: string[];
      variants: {
        name: string;
        trigger: string;
        colors: { hex: string; role: string; uses: number }[];
        styles: Record<string, string>;
        motion: Record<string, string>;
        reduced: Record<string, string>;
        transitions: Record<string, string>;
        truncated: boolean;
      }[];
    }[];
  };
  /** A sample page in this design. */
  preview: string | null;
  content: string | null;
  principles: {
    summary: string;
    design: { name: string; rule: string; evidence: string }[];
    ux: { name: string; rule: string; evidence: string }[];
  } | null;
  colors: { hex: string; role: string }[];
  type: { role: string; size: number; weight: number }[];
  pages: { path: string; sections: string[] }[];
  screenshots: { url: string; path: string; width: number }[];
  motion: {
    summary: {
      counts: Record<string, number>;
      libraries: string[];
      notes: string[];
      scene?: { summary: string; replay: boolean } | undefined;
    } | null;
    /** How the site behaves, in words. Null for older scans. */
    experience: {
      character: string;
      moments: { when: string; what: string; ref: string }[];
      counts: Record<string, number>;
    } | null;
    files: { name: string; url: string }[];
  } | null;
  coverage: { discovered: number; scanned: number; notes: string[] } | null;
  provenance: Record<string, string> | null;
  /** The AI's in-depth reading of the design. Null for a mashup. */
  brief: {
    available: boolean;
    status: "none" | "writing" | "ready" | "failed";
    step: string | null;
    failure: string | null;
    model: string | null;
    writtenAt: string | null;
    skipped: string[];
    sections: { id: string; title: string; body: string }[];
  } | null;
}
import type {
  MashupRequest,
  MashupPreview,
  MashupSuggestion,
  MashupSuggestionInput,
} from "@stylenome/contracts";
export type {
  MashupRequest,
  MashupPreview,
  MashupSuggestion,
  MashupDirection,
} from "@stylenome/contracts";

export class ApiRequestError extends Error {
  constructor(
    public readonly response: ApiError,
    public readonly status: number,
  ) {
    super(response.message);
  }
}

export function createApiClient(origin: string) {
  async function call<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await fetch(new URL(`/api/v1${path}`, origin), {
      ...init,
      credentials: "include",
    });
    if (!response.ok)
      throw new ApiRequestError(await response.json(), response.status);
    return response.json();
  }
  /** Owner files come as API paths, so point them at this API. */
  async function owned<T>(path: string, init?: RequestInit): Promise<T> {
    return JSON.parse(
      JSON.stringify(await call<T>(path, init)),
      (_key, value: unknown) =>
        typeof value === "string" && value.startsWith("/api/v1/dna/")
          ? new URL(value, origin).href
          : value,
    ) as T;
  }
  const post = <T>(path: string, body: unknown) =>
    call<T>(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const artifactUrl = (scanId: string, format: "json" | "css" | "png") =>
    new URL(`/api/v1/scans/${scanId}/artifacts/${format}`, origin).href;

  return {
    version: (signal?: AbortSignal) =>
      call<{ version: string; apiVersion: string }>(
        "/version",
        signal ? { signal } : {},
      ),
    async startScan(url: string): Promise<ScanSummary> {
      const project = await post<{ id: string }>("/projects", {
        name: new URL(url).hostname.slice(0, 100) || "Website",
        url,
      });
      return post(`/projects/${project.id}/scans`, { mode: "single-page" });
    },
    scan: (id: string) => call<ScanSummary>(`/scans/${id}`),
    designSystem: (id: string) =>
      call<DesignSystem>(`/scans/${id}/artifacts/json`),
    artifactUrl,
    session: () => call<SessionState>("/auth/session"),
    register: (name: string, email: string, password: string) =>
      post("/auth/register", { name, email, password }),
    login: (email: string, password: string) =>
      post("/auth/login", { email, password }),
    logout: () => call("/auth/logout", { method: "POST" }),
    sessions: () => call<ActiveSession[]>("/auth/sessions"),
    revokeSession: (id: string) =>
      call("/auth/sessions/" + encodeURIComponent(id) + "/revoke", {
        method: "POST",
      }),
    logoutAll: () => call("/auth/logout-all", { method: "POST" }),
    bookmarks: () => call<Bookmark[]>("/bookmarks"),
    bookmark: (url: string) => post<Bookmark>("/bookmarks", { url }),
    deleteBookmark: (id: string) =>
      call<{ deleted: boolean }>(`/bookmarks/${id}/delete`, { method: "POST" }),
    library: () => owned<LibraryItem[]>("/library"),
    designDownload: (
      id: string,
      file: "brand-kit.zip" | "tokens.css" | "tokens.json",
    ) =>
      new URL("/api/v1/library/" + encodeURIComponent(id) + "/" + file, origin)
        .href,
    libraryItem: (id: string) => owned<LibraryDetail>(`/library/${id}`),
    scanSite: (
      url: string,
      maxPages: number,
      fullText = false,
      motion = false,
    ) =>
      post<LibraryItem>("/library/scans", { url, maxPages, fullText, motion }),
    rescanItem: (id: string) =>
      call<LibraryItem>(`/library/${id}/rescan`, { method: "POST" }),
    shareItem: (id: string) =>
      call<DesignShare>(`/library/${id}/share`, { method: "POST" }),
    revokeShare: (id: string) =>
      call(`/library/${id}/share/revoke`, { method: "POST" }),
    compareScans: (id: string, earlier: string) =>
      owned<DesignComparison>(
        `/library/${id}/compare?with=${encodeURIComponent(earlier)}`,
      ),
    writeBrief: (id: string) =>
      call<unknown>(`/library/${id}/brief`, { method: "POST" }),
    updateItem: (id: string, change: { name?: string; saved?: boolean }) =>
      post<LibraryItem>(`/library/${id}`, change),
    deleteItem: (id: string) =>
      call(`/library/${id}/delete`, { method: "POST" }),
    mashupSources: (ids: string[]) =>
      post<Record<string, MashupPreview>>("/library/mashups/sources", { ids }),
    previewMashup: (request: MashupRequest) =>
      post<MashupPreview>("/library/mashups/preview", request),
    mashupPage: (request: MashupRequest, theme?: "light" | "dark") =>
      post<{ html: string }>(
        `/library/mashups/page${theme ? `?theme=${theme}` : ""}`,
        request,
      ),
    suggestMashup: (request: MashupSuggestionInput) =>
      post<MashupSuggestion>("/library/mashups/suggest", request),
    createMashup: (request: MashupRequest) =>
      post<LibraryItem>("/library/mashups", request),
  };
}
