import { Badge } from "@/components/ui/badge";
import { humanize } from "@/lib/utils";
import type { ContractStatus, MaintenanceType, Role, VehicleStatus } from "@/lib/types";

const VEHICLE_TONES = {
  AVAILABLE: "success",
  IN_USE: "info",
  MAINTENANCE: "warning",
  DECOMMISSIONED: "neutral",
} as const;

const CONTRACT_TONES = {
  DRAFT: "neutral",
  AWAITING_SELECTION: "warning",
  PENDING_APPROVAL: "info",
  ACTIVE: "success",
  EXPIRED: "neutral",
  DECLINED: "danger",
  CANCELLED: "danger",
} as const;

const MAINTENANCE_TONES = {
  SCHEDULED: "info",
  REPAIR: "danger",
  INSPECTION: "warning",
  TIRE: "neutral",
  OTHER: "neutral",
} as const;

export function VehicleStatusBadge({ status }: { status: VehicleStatus }) {
  return <Badge tone={VEHICLE_TONES[status]}>{humanize(status)}</Badge>;
}

export function ContractStatusBadge({ status }: { status: ContractStatus }) {
  return <Badge tone={CONTRACT_TONES[status]}>{humanize(status)}</Badge>;
}

export function MaintenanceTypeBadge({ type }: { type: MaintenanceType }) {
  return <Badge tone={MAINTENANCE_TONES[type]}>{humanize(type)}</Badge>;
}

export function RoleBadge({ role }: { role: Role }) {
  return <Badge tone={role === "ADMIN" ? "info" : "neutral"}>{humanize(role)}</Badge>;
}
