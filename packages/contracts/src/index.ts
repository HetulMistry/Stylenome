import { z } from "zod";

export const version = "0.1.0";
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

/** Scan fields the web client reads from the API. */
export interface ScanSummary {
  id: string;
  status: ScanStatus;
  failure: string | null;
}

export const accountInput = z.strictObject({
  email: z.email().max(254).toLowerCase(),
  password: z.string().min(8).max(200),
});
export interface SessionState {
  /** Whether this installation already has its account. */
  registered: boolean;
  email: string | null;
}
export interface RecentScan extends ScanSummary {
  url: string;
  createdAt: string;
}

export type ScanMode = "single-page" | "website" | "deep" | "incremental";
