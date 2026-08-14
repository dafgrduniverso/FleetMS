export type Role = "ADMIN" | "FLEET_MANAGER" | "EMPLOYEE" | "FINANCE";
export type VehicleStatus = "AVAILABLE" | "IN_USE" | "MAINTENANCE" | "DECOMMISSIONED";
export type FuelType = "PETROL" | "DIESEL" | "ELECTRIC" | "HYBRID";
export type MaintenanceType = "SCHEDULED" | "REPAIR" | "INSPECTION" | "TIRE" | "OTHER";
export type ContractStatus =
  | "DRAFT"
  | "AWAITING_SELECTION"
  | "PENDING_APPROVAL"
  | "ACTIVE"
  | "EXPIRED"
  | "DECLINED"
  | "CANCELLED";

export type ContractEventType =
  | "CREATED"
  | "UPDATED"
  | "INVITATION_SENT"
  | "INVITATION_FAILED"
  | "OFFER_VIEWED"
  | "VEHICLE_SELECTED"
  | "APPROVED"
  | "REJECTED"
  | "DECLINED"
  | "CANCELLED"
  | "COMPLETED"
  | "ATTACHMENT_ADDED"
  | "ATTACHMENT_REMOVED"
  | "NOTE";

export const ROLES: Role[] = ["ADMIN", "FLEET_MANAGER", "EMPLOYEE", "FINANCE"];
export const VEHICLE_STATUSES: VehicleStatus[] = [
  "AVAILABLE",
  "IN_USE",
  "MAINTENANCE",
  "DECOMMISSIONED",
];
export const FUEL_TYPES: FuelType[] = ["PETROL", "DIESEL", "ELECTRIC", "HYBRID"];
export const MAINTENANCE_TYPES: MaintenanceType[] = [
  "SCHEDULED",
  "REPAIR",
  "INSPECTION",
  "TIRE",
  "OTHER",
];
export const CONTRACT_STATUSES: ContractStatus[] = [
  "DRAFT",
  "AWAITING_SELECTION",
  "PENDING_APPROVAL",
  "ACTIVE",
  "EXPIRED",
  "DECLINED",
  "CANCELLED",
];

/** Stages where the contract is finished and holds no vehicle. */
export const CLOSED_CONTRACT_STATUSES: ContractStatus[] = ["EXPIRED", "DECLINED", "CANCELLED"];

export interface User {
  id: number;
  name: string;
  email: string;
  role: Role;
  is_active: boolean;
  created_at: string;
}

/** Where a vehicle profile came from. */
export type VehicleSource = "CONTRACT" | "DOCUMENT" | "MANUAL";

export interface Vehicle {
  id: number;
  plate: string;
  brand: string;
  model: string;
  vin: string | null;
  /** Null when no contract has stated it. */
  year: number | null;
  color: string | null;
  fuel_type: FuelType | null;
  status: VehicleStatus;
  current_km: number;
  notes: string | null;
  source: VehicleSource;
  created_at: string;
}

/** The car named on a contract — matched to a profile by plate. */
export interface ContractVehicleInput {
  plate: string;
  brand: string;
  model: string;
  vin: string | null;
  year: number | null;
  color: string | null;
  fuel_type: FuelType | null;
}

/** What reading a contract PDF turned up. Every field needs confirming. */
export interface DocumentScan {
  text_found: boolean;
  pages: number;
  plate: string | null;
  vin: string | null;
  brand: string | null;
  model: string | null;
  year: number | null;
  fuel_type: FuelType | null;
  start_date: string | null;
  end_date: string | null;
  found: string[];
  message: string;
}

export interface Driver {
  id: number;
  user_id: number;
  license_number: string;
  license_expiry: string;
  notes: string | null;
  user: User;
}

export interface MaintenanceRecord {
  id: number;
  vehicle_id: number;
  maintenance_type: MaintenanceType;
  date: string;
  cost: number | null;
  km_at_service: number | null;
  next_service_km: number | null;
  description: string | null;
  created_at: string;
  vehicle: Vehicle | null;
}

export interface ContractAttachment {
  id: number;
  filename: string;
  content_type: string;
  size_bytes: number;
  description: string | null;
  uploaded_at: string;
  uploaded_by: User | null;
}

export interface ContractEvent {
  id: number;
  event_type: ContractEventType;
  message: string | null;
  actor_label: string | null;
  created_at: string;
  actor: User | null;
}

export interface Contract {
  id: number;
  title: string | null;
  /** Null until the driver has chosen a car. */
  vehicle_id: number | null;
  driver_id: number;
  start_date: string;
  end_date: string | null;
  status: ContractStatus;
  notes: string | null;
  selection_deadline: string | null;
  invitation_sent_at: string | null;
  invitation_email: string | null;
  selected_at: string | null;
  decided_at: string | null;
  decision_comment: string | null;
  closed_at: string | null;
  created_at: string;
  vehicle: Vehicle | null;
  driver: User | null;
  created_by: User | null;
  decided_by: User | null;
}

/** What `GET /contracts/:id` returns — the whole paper trail. */
export interface ContractDetail extends Contract {
  offered_vehicles: Vehicle[];
  attachments: ContractAttachment[];
  events: ContractEvent[];
}

/** A vehicle as shown to whoever is choosing one. */
export interface OfferVehicle {
  id: number;
  plate: string;
  brand: string;
  model: string;
  year: number | null;
  color: string | null;
  fuel_type: FuelType | null;
  current_km: number;
}

/** The offer behind an emailed selection link. */
export interface ContractOffer {
  contract_id: number;
  title: string | null;
  status: ContractStatus;
  driver_name: string;
  requested_by: string | null;
  start_date: string;
  end_date: string | null;
  selection_deadline: string | null;
  notes: string | null;
  vehicles: OfferVehicle[];
  selected_vehicle_id: number | null;
}

export interface InvitationResult {
  contract: ContractDetail;
  email_delivered: boolean;
  email_detail: string;
  selection_link: string;
}

export interface DashboardStats {
  total_vehicles: number;
  available: number;
  in_use: number;
  in_maintenance: number;
  active_contracts: number;
  awaiting_selection: number;
  pending_approval: number;
  recent_maintenance: MaintenanceRecord[];
}
