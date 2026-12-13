import {
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { scanStatuses } from "@stylenome/contracts";
import type { Observation, Snapshot } from "@stylenome/design-schema";

export const scanStatus = pgEnum("scan_status", scanStatuses);
const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).defaultNow().notNull();

export const projects = pgTable("projects", {
  id: uuid().defaultRandom().primaryKey(),
  name: text().notNull(),
  url: text().notNull(),
  createdAt: createdAt(),
});
export const scans = pgTable(
  "scans",
  {
    id: uuid().defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id),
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
      .references(() => scans.id),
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
    .references(() => scans.id),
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
      .references(() => pages.id),
    evidence: jsonb().$type<Observation>().notNull(),
  },
  (table) => [index("observations_page_idx").on(table.pageId)],
);
export const artifacts = pgTable(
  "artifacts",
  {
    id: uuid().defaultRandom().primaryKey(),
    scanId: uuid("scan_id")
      .notNull()
      .references(() => scans.id),
    key: text().notNull().unique(),
    contentType: text("content_type").notNull(),
    bytes: integer().notNull(),
    sha256: text().notNull(),
  },
  (table) => [index("artifacts_scan_idx").on(table.scanId)],
);
