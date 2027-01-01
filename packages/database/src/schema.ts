import {
  bigint,
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { scanStatuses } from "@stylenome/contracts";
import type { Warning } from "@stylenome/contracts";
import type { Observation, Snapshot } from "@stylenome/design-schema";

export const scanStatus = pgEnum("scan_status", scanStatuses);
const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).defaultNow().notNull();

export const projects = pgTable(
  "projects",
  {
    id: uuid().defaultRandom().primaryKey(),
    name: text().notNull(),
    url: text().notNull(),
    userId: uuid("user_id").references((): AnyPgColumn => accounts.id, {
      onDelete: "cascade",
    }),
    createdAt: createdAt(),
  },
  (table) => [index("projects_user_idx").on(table.userId)],
);
export const scans = pgTable(
  "scans",
  {
    id: uuid().defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    status: scanStatus().notNull(),
    failure: text(),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("scans_project_created_idx").on(table.projectId, table.createdAt),
  ],
);
export const scanEvents = pgTable(
  "scan_events",
  {
    id: uuid().defaultRandom().primaryKey(),
    scanId: uuid("scan_id")
      .notNull()
      .references(() => scans.id, { onDelete: "cascade" }),
    status: scanStatus().notNull(),
    createdAt: createdAt(),
  },
  (table) => [index("scan_events_scan_idx").on(table.scanId)],
);
export const pages = pgTable("pages", {
  id: uuid().primaryKey(),
  scanId: uuid("scan_id")
    .notNull()
    .unique()
    .references(() => scans.id, { onDelete: "cascade" }),
  url: text().notNull(),
  metadata: jsonb().$type<Snapshot["metadata"]>().notNull(),
  capturedAt: timestamp("captured_at", { withTimezone: true }).notNull(),
});
export const observations = pgTable(
  "observations",
  {
    id: uuid().defaultRandom().primaryKey(),
    pageId: uuid("page_id")
      .notNull()
      .references(() => pages.id, { onDelete: "cascade" }),
    evidence: jsonb().$type<Observation>().notNull(),
  },
  (table) => [index("observations_page_idx").on(table.pageId)],
);
export const artifacts = pgTable(
  "artifacts",
  {
    id: uuid().defaultRandom().primaryKey(),
    /** Null once its account is deleted, until the worker erases the file. */
    scanId: uuid("scan_id").references(() => scans.id, {
      onDelete: "set null",
    }),
    key: text().notNull().unique(),
    contentType: text("content_type").notNull(),
    bytes: integer().notNull(),
    sha256: text().notNull(),
  },
  (table) => [index("artifacts_scan_idx").on(table.scanId)],
);
export const installations = pgTable("installations", {
  name: text().primaryKey(),
  sessionKey: text("session_key").notNull(),
  site: jsonb(),
  createdAt: createdAt(),
});
export const accounts = pgTable(
  "accounts",
  {
    id: uuid().primaryKey(),
    installation: text()
      .notNull()
      .references(() => installations.name),
    email: text().notNull(),
    name: text().notNull(),
    salt: text().notNull(),
    hash: text().notNull(),
    onboarding: boolean().notNull().default(false),
    blocked: boolean().notNull().default(false),
    banReason: text("ban_reason"),
    bannedUntil: timestamp("banned_until", { withTimezone: true }),
    warnings: jsonb().$type<Warning[]>().notNull().default([]),
    note: text(),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [unique().on(table.installation, table.email)],
);
const userId = () =>
  uuid("user_id")
    .notNull()
    .references(() => accounts.id, { onDelete: "cascade" });
export const sessions = pgTable(
  "sessions",
  {
    position: bigserial({ mode: "number" }).primaryKey(),
    hash: text().notNull().unique(),
    userId: userId(),
    expires: bigint({ mode: "number" }).notNull(),
  },
  (table) => [index("sessions_user_idx").on(table.userId)],
);
export const bookmarks = pgTable(
  "bookmarks",
  {
    id: uuid().primaryKey(),
    userId: userId(),
    url: text().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("bookmarks_user_idx").on(table.userId, table.createdAt)],
);
export const designs = pgTable(
  "designs",
  {
    id: uuid().primaryKey(),
    userId: userId(),
    item: jsonb().notNull(),
  },
  (table) => [index("designs_user_idx").on(table.userId)],
);
