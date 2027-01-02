import type {
  ActiveSession,
  AdminDesignAction,
  AdminState,
  ApiError,
  Ban,
  Bookmark,
  DesignComparison,
  DesignShare,
  LibraryItem,
  ScanSchedule,
  ScanSummary,
  SessionState,
  SiteSettings,
} from "@stylenome/contracts";
import type { DesignSystem } from "@stylenome/design-schema";

export {
  accentText,
  contrastWarnings,
  shiftedColor,
} from "@stylenome/design-schema";
export { maxSharedPages, maxSitePages } from "@stylenome/contracts/limits";
export type {
  AdminDesignAction,
  AdminEvent,
  AdminPanel,
  AdminScan,
  AdminUser,
  Ban,
  DesignComparison,
  DesignShare,
  DesignStats,
  DesignUsage,
  LibraryItem,
  ScanChanges,
  ScanSchedule,
  ScanStatus,
  ScanSummary,
  SessionState,
  SiteSettings,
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
  /** What was wrong on which page. Null for a scan made before audits. */
  audit?: {
    checkedPages: number;
    pagesWithProblems: number;
    pages: {
      path: string;
      contrast: {
        checked: number;
        unmeasured: number;
        failed: number;
        failures: {
          selector: string;
          text: string;
          background: string;
          ratio: number;
          required: number;
          count: number;
        }[];
      };
      focus: { stops: number; visible: number; missing: string[] } | null;
      images: number;
      imagesMissingAlt: number;
      unnamedButtons: number;
    }[];
  } | null;
  layout?: {
    width: number;
    pages: number;
    grids: {
      columns: number;
      gap: number;
      rowGap: number;
      even: boolean;
      width: number;
      count: number;
      pages: number;
    }[];
    pairs: {
      from: string;
      to: string;
      gap: number;
      count: number;
      share: number;
      pages: number;
    }[];
    proximity: { within: number; between: number } | null;
  } | null;
  /** Earlier results, newest first. Missing from an older API. */
  versions?: { id: string; capturedAt: string }[];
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
  /** Missing from an older API. */
  foundations?: {
    families: { role: string; name: string; stack: string }[];
    spacing: number[];
    radii: number[];
    shadows: string[];
    breakpoints: number[];
  } | null;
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
      scene?: {
        interactions?:
          | {
              input: "time" | "scroll" | "pointer" | "drag";
              status: "replays" | "differs" | "unsure" | "still";
            }[]
          | undefined;
      } | null;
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

/** A gateway answers for an API that is away, and not always in JSON. */
async function failure(response: Response) {
  const body = (await response.json().catch(() => null)) as ApiError | null;
  return new ApiRequestError(
    body?.message
      ? body
      : {
          code: "UNAVAILABLE",
          message: "Stylenome is not answering. Try again in a moment.",
          requestId: "",
        },
    response.status,
  );
}

export type DesignDownload =
  | "brand-kit.zip"
  | "figma-tokens.zip"
  | "penpot-tokens.json"
  | "storybook.zip"
  | "tokens.css"
  | "tokens.json";

/**
 * A browser sends the session cookie on its own. Elsewhere, pass `cookie` and
 * `origin` headers.
 */
export function createApiClient(
  origin: string,
  headers: Record<string, string> = {},
) {
  async function call<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await fetch(new URL(`/api/v1${path}`, origin), {
      ...init,
      headers: { ...headers, ...(init?.headers as Record<string, string>) },
      credentials: "include",
    });
    if (!response.ok) throw await failure(response);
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
    /** Without a password, the server emails a link that logs in. */
    register: (name: string, email: string, password?: string) =>
      post<{ emailed?: boolean }>("/auth/register", { name, email, password }),
    login: (email: string, password: string) =>
      post("/auth/login", { email, password }),
    loginByClerk: (token: string, signup: boolean) =>
      post("/auth/clerk", { token, signup }),
    /** Emails a one-time link and code to an address that has an account. */
    emailLogin: (email: string) => post("/auth/link", { email }),
    loginByEmail: (
      email: string,
      proof: { token: string } | { code: string },
    ) => post("/auth/login", { email, ...proof }),
    forgotPassword: (email: string) => post("/auth/forgot", { email }),
    setPassword: (email: string, token: string, password: string) =>
      post("/auth/password", { email, token, password }),
    logout: () => call("/auth/logout", { method: "POST" }),
    admin: () => call<AdminState>("/admin"),
    adminLogin: (proof: { token: string } | { link: string }) =>
      post("/admin/login", proof),
    adminLink: (email: string) => post("/admin/link", { email }),
    adminSessions: (id: string) =>
      call<ActiveSession[]>(`/admin/users/${encodeURIComponent(id)}/sessions`),
    adminRevokeSession: (id: string, session: string) =>
      call(
        `/admin/users/${encodeURIComponent(id)}/sessions/${encodeURIComponent(session)}/revoke`,
        { method: "POST" },
      ),
    adminAction: (id: string, action: "logout" | "unban") =>
      call(`/admin/users/${id}/${action}`, { method: "POST" }),
    adminBan: (id: string, ban: Ban) => post(`/admin/users/${id}/ban`, ban),
    adminWarn: (id: string, message: string) =>
      post(`/admin/users/${id}/warn`, { message }),
    adminWithdraw: (id: string, warning: string) =>
      call(`/admin/users/${id}/warnings/${warning}/withdraw`, {
        method: "POST",
      }),
    adminNote: (id: string, note: string) =>
      post(`/admin/users/${id}/note`, { note }),
    adminSite: (change: Partial<SiteSettings>) => post("/admin/site", change),
    adminDesign: (id: string, action: AdminDesignAction) =>
      call(`/admin/designs/${id}/${action}`, { method: "POST" }),
    confirmWarning: (id: string) =>
      call(`/auth/warnings/${id}/confirm`, { method: "POST" }),
    adminDelete: (id: string, email: string) =>
      post(`/admin/users/${id}/delete`, { email }),
    adminEndSession: (id: string) =>
      call(`/admin/sessions/${id}/revoke`, { method: "POST" }),
    adminEndOthers: () => call("/admin/sessions/logout", { method: "POST" }),
    adminLogout: () => call("/admin/logout", { method: "POST" }),
    sessions: () => call<ActiveSession[]>("/auth/sessions"),
    revokeSession: (id: string) =>
      call("/auth/sessions/" + encodeURIComponent(id) + "/revoke", {
        method: "POST",
      }),
    logoutAll: () => call("/auth/logout-all", { method: "POST" }),
    /** Outlives the page, because it is sent while leaving the introduction. */
    finishOnboarding: () =>
      call("/auth/onboarded", { method: "POST", keepalive: true }),
    deleteAccount: (proof: { password: string } | { code: string }) =>
      post("/auth/delete", proof),
    bookmarks: () => call<Bookmark[]>("/bookmarks"),
    bookmark: (url: string) => post<Bookmark>("/bookmarks", { url }),
    deleteBookmark: (id: string) =>
      call<{ deleted: boolean }>(`/bookmarks/${id}/delete`, { method: "POST" }),
    library: () => owned<LibraryItem[]>("/library"),
    designDownload: (id: string, file: DesignDownload) =>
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
    scheduleItem: (id: string, every: ScanSchedule["every"] | null) =>
      post<LibraryItem>(`/library/${id}/schedule`, { every }),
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
