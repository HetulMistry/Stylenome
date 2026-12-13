export type DesignEntityKind =
  | "page"
  | "component"
  | "component-variant"
  | "component-state"
  | "token"
  | "asset"
  | "guideline"
  | "theme"
  | "version";

export interface DesignEntityReference {
  kind: DesignEntityKind;
  id: string;
}

export interface EvidenceReference {
  snapshotId: string;
  observationId: string;
}

export interface DesignRelationship {
  kind: "contains" | "uses" | "observed-on" | "supports" | "overrides";
  source: DesignEntityReference;
  target: DesignEntityReference;
  evidence: readonly EvidenceReference[];
}
