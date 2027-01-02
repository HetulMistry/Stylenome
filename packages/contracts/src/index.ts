import { z } from "zod";
import { maxSitePages } from "./limits.js";

export * from "./limits.js";

/** The application version, as in the root package.json. */
export const version = "1.0.0-beta.2";
export const apiVersion = "v1";
export const fixtureUrl = "https://stylenome.test/";
export const viewport = { width: 1280, height: 800 } as const;
export const scanStatuses = [
  "queued",
  "rendering",
  "extracting",
  "analyzing",
  "completed",
  "failed",
] as const;
export type ScanStatus = (typeof scanStatuses)[number];

const transitions = {
  queued: ["rendering", "failed"],
  rendering: ["extracting", "failed"],
  extracting: ["analyzing", "failed"],
  analyzing: ["completed", "failed"],
  completed: [],
  failed: [],
} satisfies Record<ScanStatus, ScanStatus[]>;

export function canTransition(from: ScanStatus, to: ScanStatus): boolean {
  const allowed: readonly ScanStatus[] = transitions[from];
  return allowed.includes(to);
}

export const scanJob = z.object({ scanId: z.uuid() });
export const projectInput = z.strictObject({
  name: z.string().trim().min(1).max(100),
  url: z.string().max(2048),
});
export const scanInput = z.strictObject({
  mode: z.literal("single-page").default("single-page"),
});
export const pageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(10000).default(0),
});
export type PageQuery = z.infer<typeof pageQuery>;
export interface ApiError {
  code: string;
  message: string;
  requestId: string;
}

export interface ScanSummary {
  id: string;
  status: ScanStatus;
  failure: string | null;
}

export const accountInput = z.strictObject({
  email: z.email().max(254).toLowerCase(),
  password: z.string().min(8).max(200),
});
export const emailInput = accountInput.pick({ email: true });
const linkToken = z.string().regex(/^[\w-]{43}$/);
const loginCode = z.string().regex(/^\d{8}$/);
/** A password, or one of the two proofs in a login email: its link or its code. */
export const loginInput = z.union([
  accountInput,
  emailInput.extend({ token: linkToken }),
  emailInput.extend({ code: loginCode }),
]);
/** A session token from Clerk. Only the sign-up page may create an account. */
export const clerkInput = z.strictObject({
  token: z.string().min(1).max(4096),
  signup: z.boolean().default(false),
});
/** Opens the admin panel: a token from Clerk, or an emailed link. */
export const adminInput = z.union([
  clerkInput.pick({ token: true }),
  z.strictObject({ link: linkToken }),
]);
export const adminUserParams = z.object({ id: z.uuid() });
export const adminAction = adminUserParams.extend({
  action: z.enum(["logout", "unban"]),
});
export const banInput = z.strictObject({
  /** The user reads it when they try to log in. */
  reason: z.string().trim().max(500),
  /** Null until someone lifts it. */
  days: z.union([z.literal(1), z.literal(7), z.literal(30)]).nullable(),
});
export type Ban = z.infer<typeof banInput>;
export const warningInput = z.strictObject({
  message: z.string().trim().min(1).max(500),
});
export const warningSchema = z.object({
  id: z.uuid(),
  message: z.string(),
  at: z.string(),
  /** The user confirmed reading it. */
  seen: z.boolean(),
});
export const noteInput = z.strictObject({
  note: z.string().trim().max(1000),
});
export const adminWarningParams = adminUserParams.extend({
  warning: z.uuid(),
});
/** A host name, also from a pasted address. Its subdomains count too. */
const blockedSite = z
  .string()
  .trim()
  .max(2048)
  .transform((value, context) => {
    const url = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    const host = URL.canParse(url)
      ? new URL(url).hostname.replace(/^www\.|\.$/g, "")
      : "";
    if (host.includes(".")) return host;
    context.addIssue({ code: "custom", message: "Enter a website address." });
    return z.NEVER;
  });
/** What the owner sets for everyone. */
export const siteSettings = z.object({
  signUpsPaused: z.boolean().default(false),
  scansPaused: z.boolean().default(false),
  /** Shown to everyone who is logged in. */
  announcement: z.string().trim().max(300).default(""),
  blockedSites: z.array(blockedSite).max(1000).default([]),
});
export type SiteSettings = z.infer<typeof siteSettings>;
export const siteInput = z.strictObject({
  signUpsPaused: z.boolean().optional(),
  scansPaused: z.boolean().optional(),
  announcement: z.string().trim().max(300).optional(),
  blockedSites: z.array(blockedSite).max(1000).optional(),
});
export type Warning = z.infer<typeof warningSchema>;
export const adminDesignAction = adminUserParams.extend({
  action: z.enum(["stop", "unshare", "unrepeat", "remove"]),
});
export type AdminDesignAction = z.infer<typeof adminDesignAction>["action"];
/** What confirms a deletion: the password again, or a code emailed for it. */
export const deletionInput = z.union([
  accountInput.pick({ password: true }),
  z.strictObject({ code: loginCode }),
]);
/** Login keeps accepting the shorter passwords of earlier versions. */
const newPassword = z.string().min(12).max(200);
export const signupInput = accountInput.extend({
  name: z.string().trim().min(1).max(80),
  /** Left out when the server emails a link, which logs in without one. */
  password: newPassword.optional(),
});
export const passwordInput = accountInput.extend({
  password: newPassword,
  token: linkToken,
});
export const sessionParams = z.object({
  id: z.string().regex(/^[a-f0-9]{64}$/),
});
export const adminSessionParams = adminUserParams.extend({
  session: sessionParams.shape.id,
});
export interface ActiveSession {
  id: string;
  current: boolean;
  createdAt: string;
  expiresAt: string;
}
export interface AdminSession extends ActiveSession {
  email: string;
}
export interface AdminUser {
  id: string;
  email: string;
  name: string;
  /** Null for an older account that is kept in a file. */
  createdAt: string | null;
  /** Null until the first login since this is recorded. */
  lastLoginAt: string | null;
  sessions: number;
  designs: number;
  ban: { reason: string | null; until: string | null } | null;
  /** Newest first. */
  warnings: Warning[];
  /** Only admins see it. */
  note: string;
}
export const adminEventSchema = z.object({
  at: z.string(),
  action: z.enum([
    "login",
    "exit",
    "revoke",
    "delete",
    "ban",
    "warn",
    "withdraw",
    "note",
    "site",
    ...adminAction.shape.action.options,
    ...adminDesignAction.shape.action.options,
  ]),
  /** Null with "revoke" and "logout" means sessions of the panel itself. */
  userId: z.string().nullable(),
  /** The admin who did it. Absent from events of older versions. */
  by: z.string().optional(),
});
export type AdminEvent = z.infer<typeof adminEventSchema>;
export interface AdminScan {
  id: string;
  userId: string;
  /** The host name only. */
  site: string;
  status: "queued" | "scanning" | "completed" | "failed";
  failure: string | null;
  at: string;
  /** It had a share link that still works or that a tool used. */
  shared: boolean;
  /** The share link, while it works. */
  link: string | null;
  /** Calls by coding tools in the last 30 days it was used. */
  calls: number;
  repeats: ScanSchedule["every"] | null;
}
export interface AdminPanel {
  users: AdminUser[];
  /** Open logins to this panel, newest first. */
  sessions: AdminSession[];
  site: SiteSettings;
  /** Successful actions, newest first. */
  activity: AdminEvent[];
  /** Every design made by a scan, by its latest one, newest first. */
  scans: AdminScan[];
  /** Mashups have no website, and count in no chart of scans. */
  mashups: AdminScan[];
  /** Calls by coding tools on all designs, by UTC day and tool. */
  calls: DesignUsage["days"];
  totals: { designs: number; running: number; queued: number; failed: number };
  /** Null on a server without them. */
  limits: {
    accounts: number;
    designs: number;
    designsEach: number;
    scansInLine: number;
    minFreeBytes: number;
  } | null;
  server: {
    version: string;
    /** In seconds. */
    uptime: number;
    disk: { free: number; total: number };
    memory: { free: number; total: number };
  };
}
export interface AdminState {
  /** The public key for the login buttons. */
  clerk: string;
  /** The server can email a login link. */
  mail: boolean;
  /** Null until an admin logs in. */
  panel: AdminPanel | null;
}
export interface SessionState {
  fixtureOnly?: boolean;
  email: string | null;
  name: string | null;
  devLogin: { email: string; password: string } | null;
  /** The server emails links for login, sign-up and forgotten passwords. */
  mail?: boolean;
  /** Clerk's public key, when Google and GitHub logins are on. */
  clerk?: string;
  /** The server takes no more accounts. */
  full?: boolean;
  /** The most pages one scan may read. Set where several people share a server. */
  maxPages?: number;
  /** This new account has neither finished nor skipped the introduction. */
  onboarding?: boolean;
  /** From the owner of the site, until the user confirms reading them. */
  /** From the owner of the site, to everyone. */
  announcement?: string;
  warnings?: Pick<Warning, "id" | "message" | "at">[];
}

export const bookmarkInput = z.strictObject({
  url: z
    .string()
    .trim()
    .max(2048)
    .url()
    .refine((value) => {
      if (!URL.canParse(value)) return false;
      const url = new URL(value);
      return (
        /^https?:\/\//i.test(value) &&
        !url.username &&
        !url.password &&
        url.href.length <= 2048
      );
    }, "Use an HTTP or HTTPS address without credentials"),
});
export const bookmarkSchema = bookmarkInput.extend({
  id: z.uuid(),
  createdAt: z.iso.datetime(),
});
export type Bookmark = z.infer<typeof bookmarkSchema>;

export const siteScanInput = z.strictObject({
  url: z.string().trim().min(1).max(2048),
  maxPages: z.number().int().min(1).max(maxSitePages).default(maxSitePages),
  fullText: z.boolean().default(false),
  motion: z.boolean().default(false),
});
export const libraryUpdateInput = z.strictObject({
  name: z.string().trim().min(1).max(100).optional(),
  saved: z.boolean().optional(),
});
const source = z.uuid();
export const mashupInput = z.strictObject({
  name: z.string().trim().min(1).max(100),
  sources: z.strictObject({
    color: source,
    typography: source,
    spacing: source,
    shape: source,
    components: source,
    motion: source,
    responsive: source,
    voice: source,
  }),
  accent: z
    .string()
    .regex(/^#[\da-f]{6}$/)
    .optional(),
  radius: z.int().min(0).max(48).optional(),
  gap: z.int().min(0).max(64).optional(),
  duration: z.int().min(0).max(1200).optional(),
  hueShift: z.number().int().min(-180).max(180).default(0),
});

export const mashupSourcesInput = z.strictObject({
  ids: z.array(source).min(1).max(100),
});
export const mashupSuggestionInput = z.strictObject({
  draft: mashupInput,
  candidates: z.array(source).min(2).max(20),
  mode: z.enum(["initial", "suggest", "edit"]),
  prompt: z.string().trim().max(1000).default(""),
});
export type MashupRequest = z.input<typeof mashupInput>;
export type MashupSuggestionInput = z.input<typeof mashupSuggestionInput>;
export interface MashupDirection {
  draft: MashupRequest;
  reason: string;
  origin: "ai" | "preset";
}
export interface MashupSuggestion {
  /** Why the directions do not all come from the model. */
  notice?: string;
  directions?: MashupDirection[];
  draft: MashupRequest;
  reason: string;
}
export interface MashupPreview {
  version: 1;
  colors: Record<string, string>;
  dark: Record<string, string> | null;
  heading: string;
  body: string;
  size: number;
  mobileSize: number;
  weight: number;
  gap: number;
  radius: number;
  cardRadius: number;
  depth: string;
  duration: number;
  components: string[];
  breakpoints: number[];
  casing: string;
  person: string;
  warnings: string[];
}

export interface SiteProgress {
  step: string;
  scanned: number;
  total: number;
  discovered?: number;
  failed?: number;
  recent?: string[];
  phase?: "text" | "motion" | "analysis";
}

/** 32 random bytes. Knowing one is the permission to read its design. */
export const shareToken = z.string().regex(/^[\w-]{43}$/);
export interface DesignShare {
  createdAt: string;
  link: string;
  mcp: string;
}

const tokenEvidence = z.object({
  uses: z.number().nullable(),
  seen: z.array(z.string()),
});
const comparedScan = z.object({
  id: z.uuid(),
  name: z.string(),
  url: z.string(),
  capturedAt: z.string(),
  pages: z.number(),
  screenshots: z.array(
    z.object({ url: z.string(), path: z.string(), width: z.number() }),
  ),
});
export const comparisonSchema = z.object({
  version: z.literal(1),
  before: comparedScan,
  after: comparedScan,
  changes: z.array(
    z.object({
      group: z.string(),
      token: z.string(),
      kind: z.enum(["changed", "added", "removed"]),
      before: z.string().nullable(),
      after: z.string().nullable(),
      drift: z.boolean(),
      difference: z.string().nullable(),
      evidence: z.object({
        before: tokenEvidence.nullable(),
        after: tokenEvidence.nullable(),
      }),
    }),
  ),
  unchanged: z.number(),
  /** Screenshots of the same page in both scans. Missing from an older API. */
  visual: z
    .array(
      z.object({
        path: z.string(),
        width: z.number(),
        /** The share of the picture that looks different, from 0 to 1. */
        changed: z.number(),
        /** Shares of the width and height of the later picture. */
        regions: z.array(
          z.object({
            left: z.number(),
            top: z.number(),
            width: z.number(),
            height: z.number(),
          }),
        ),
      }),
    )
    .optional(),
  /** What makes these two scans less comparable. */
  notes: z.array(z.string()),
});
export type DesignComparison = z.infer<typeof comparisonSchema>;
/** An earlier result of the same scan: the latest one, or an older one by ID. */
export const versionId = z.union([z.literal("previous"), z.uuid()]);
/** What to compare with: an earlier version of this scan, or another scan. */
export const comparisonQuery = z.object({ with: versionId });

export const scheduleInput = z.strictObject({
  every: z.enum(["day", "week"]).nullable(),
});
export interface ScanSchedule {
  every: "day" | "week";
  nextAt: string;
}
/** What the latest rescan found different from the result before it. */
export interface ScanChanges {
  tokens: number;
  /** Screenshots that look different, of those that could be compared. */
  screenshots: number;
  compared: number;
}
/** Earlier results that are kept, not counting the current one. */
export const maxVersions = 9;

/** What a finished scan or mashup measured, as plain counts. */
export interface DesignStats {
  pages: number;
  screenshots: number;
  components: number;
  typeSteps: number;
  motions: number;
  contrastChecked: number;
  contrastFailures: number;
  brief: boolean;
}

/** Calls that coding tools made through the share link, by UTC day and tool. */
export interface DesignUsage {
  lastAt: string;
  days: Record<string, Record<string, number>>;
}

export interface LibraryItem {
  id: string;
  kind: "scan" | "mashup";
  name: string;
  url: string | null;
  status: "queued" | "scanning" | "completed" | "failed";
  progress: SiteProgress | null;
  /** While it waits, how many scans start before it. */
  ahead?: number;
  /** Why a scan failed, or why a finished design kept an earlier result. */
  failure: string | null;
  saved: boolean;
  createdAt: string;
  palette: string[];
  font: string | null;
  /** Path of the design file, for its owner only, once it exists. */
  link: string | null;
  /** The link that opens this design without a login, until it is revoked. */
  share: DesignShare | null;
  thumbnail: string | null;
  rescannedAt?: string | null;
  /** Null when the scan does not repeat. Missing from an older API. */
  schedule?: ScanSchedule | null;
  changes?: ScanChanges | null;
  /** Null until a scan finishes. Missing from an older API. */
  stats?: DesignStats | null;
  /** Null until a coding tool uses the design. */
  usage?: DesignUsage | null;
}
