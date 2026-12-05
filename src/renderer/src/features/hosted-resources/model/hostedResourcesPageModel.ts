import type { HostedResourceDiagnosticStatus, HostedResourceDto, HostedResourceRevisionDto } from "@shared/ipc";
import type { HostedResourceFormat } from "@shared/settings/hosted-resources";

interface FormatOption {
  value: HostedResourceFormat;
  label: string;
  description: string;
}

export const HOSTED_RESOURCE_FORMAT_OPTIONS: FormatOption[] = [
  {
    value: "text",
    label: "Plain text",
    description: "One value per line, e.g. administrator IDs.",
  },
  {
    value: "ini",
    label: "INI",
    description: "Flat Key=Value lines for ASA dynamic configuration.",
  },
  {
    value: "json",
    label: "JSON",
    description: "Structured JSON body.",
  },
];

export function formatLabel(format: HostedResourceFormat): string {
  return HOSTED_RESOURCE_FORMAT_OPTIONS.find((option) => option.value === format)?.label ?? format;
}

export function contentPlaceholder(format: HostedResourceFormat): string {
  if (format === "json") {
    return '{\n  "example": true\n}';
  }
  if (format === "ini") {
    return "TamingSpeedMultiplier=5.0\nHarvestAmountMultiplier=2.0";
  }
  return "EOSID0000000000000000000000000000\nEOSID1111111111111111111111111111";
}

export function shortSha(sha: string | null): string {
  return sha === null ? "—" : sha.slice(0, 12);
}

/** UTF-8 byte length of a draft body (matches the publish-time validation). */
export function contentByteLength(content: string): number {
  return new TextEncoder().encode(content).length;
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return kb < 100 ? `${kb.toFixed(1)} KB` : `${Math.round(kb)} KB`;
  }
  return `${(kb / 1024).toFixed(1)} MB`;
}

export interface HostedResourcesHeaderAlert {
  color: "red" | "attention";
  title: string;
  message: string;
}

/** First matching alert wins, hardest failure first; null shows the default next-step hint. */
export function resolveHeaderAlert(input: {
  stateError: string | null | undefined;
  disabledWithReferences: boolean;
  ownershipFailed: boolean;
  portChanged: boolean;
  diagnosticsWarning: boolean;
}): HostedResourcesHeaderAlert | null {
  if (input.stateError !== null && input.stateError !== undefined) {
    return { color: "red", title: "Port unavailable", message: input.stateError };
  }
  if (input.disabledWithReferences) {
    return {
      color: "red",
      title: "Hosted Resources is disabled",
      message:
        "One or more server settings still reference hosted URLs. Enable Hosted Resources or update those settings.",
    };
  }
  if (input.ownershipFailed) {
    return {
      color: "red",
      title: "Hosted Resources is unavailable",
      message: "Check that the configured port is free and that YARK is still running before using these URLs.",
    };
  }
  if (input.portChanged) {
    return {
      color: "attention",
      title: "Existing URLs will become stale",
      message:
        "Update the affected resource cards after changing the port. Diagnostics will identify server settings that still use the previous URL.",
    };
  }
  if (input.diagnosticsWarning) {
    return {
      color: "attention",
      title: "Hosted Resources need attention",
      message: "Review the highlighted resource cards below for the affected server settings and resource state.",
    };
  }
  return null;
}

/** Comma-separated tag draft → trimmed, non-empty tags; shared by both create paths. */
export function parseTagsText(tagsText: string): string[] {
  return tagsText
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
}

/** Parses a Mantine NumberInput draft, which can be a number, "" or "8,080" mid-edit. */
export function parsePortDraft(value: number | string): number {
  return typeof value === "number" ? value : Number.parseInt(value.replaceAll(",", ""), 10);
}

/** Reference counts are per server; wording avoids implying the game loaded it. */
export function summarizeReferences(references: { serverId: string }[]): number {
  return new Set(references.map((reference) => reference.serverId)).size;
}

/** Version detail for a published resource; null while nothing is published. */
export function resourceVersionLabel(resource: HostedResourceDto): string | null {
  if (resource.publishedRevisionId === null) {
    return null;
  }
  return `Version ${resource.publishedSequence ?? "?"} · ${shortSha(resource.publishedSha256)}`;
}

export function revisionLabel(revision: HostedResourceRevisionDto): string {
  const when = new Date(revision.publishedAt ?? revision.createdAt);
  const stamp = Number.isNaN(when.getTime()) ? revision.createdAt : when.toLocaleString("en-US");
  return `Version ${revision.sequence} · ${stamp}`;
}

/** The neutral and semantic badge colours this helper can hand out. */
export type ServedBadgeColor = "gray" | "ok" | "red" | "attention";

/** Listening badge for the status card: label and colour are picked once, so they cannot drift. */
export function listeningBadge(state: { enabled: boolean; listening: boolean }): {
  color: ServedBadgeColor;
  label: string;
} {
  if (!state.enabled) return { color: "gray", label: "Disabled" };
  if (state.listening) return { color: "ok", label: "Listening" };
  return { color: "red", label: "Not listening" };
}

/** State badge for a resource card. Diagnostics remain resource-specific and live on the card. */
export function resourceStateBadge(
  resource: HostedResourceDto,
  diagnosticStatus: HostedResourceDiagnosticStatus | null,
): { color: ServedBadgeColor; label: string } {
  if (!resource.enabled) return { color: "gray", label: "Disabled" };
  if (resource.publishedRevisionId === null) return { color: "gray", label: "Nothing published" };
  if (diagnosticStatus === null) return { color: "gray", label: "Published · not checked" };
  switch (diagnosticStatus) {
    case "verified":
      return { color: "ok", label: "Verified" };
    case "mismatch":
      return { color: "attention", label: "Content changed" };
    case "unreachable":
      return { color: "red", label: "Unreachable" };
    case "disabled":
      return { color: "gray", label: "Disabled" };
    case "unpublished":
      return { color: "gray", label: "Nothing published" };
  }
}
