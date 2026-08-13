export type Role = "ADMIN" | "FLEET_MANAGER" | "EMPLOYEE" | "FINANCE";
export type VehicleStatus = "AVAILABLE" | "IN_USE" | "MAINTENANCE" | "DECOMMISSIONED";
export type FuelType = "PETROL" | "DIESEL" | "ELECTRIC" | "HYBRID";
export type MaintenanceType = "SCHEDULED" | "REPAIR" | "INSPECTION" | "TIRE" | "OTHER";
export type ContractStatus = "ACTIVE" | "EXPIRED" | "CANCELLED";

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
export const CONTRACT_STATUSES: ContractStatus[] = ["ACTIVE", "EXPIRED", "CANCELLED"];

export interface User {
  id: number;
  name: string;
  email: string;
  role: Role;
  is_active: boolean;
  created_at: string;
}

export interface Vehicle {
  id: number;
  plate: string;
  brand: string;
  model: string;
  year: number;
  color: string | null;
  fuel_type: FuelType;
  status: VehicleStatus;
  current_km: number;
  notes: string | null;
  created_at: string;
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

export interface Contract {
  id: number;
  vehicle_id: number;
  driver_id: number;
  start_date: string;
  end_date: string | null;
  status: ContractStatus;
  notes: string | null;
  created_at: string;
  vehicle: Vehicle | null;
  driver: User | null;
  created_by: User | null;
}

export interface DashboardStats {
  total_vehicles: number;
  available: number;
  in_use: number;
  in_maintenance: number;
  active_contracts: number;
  recent_maintenance: MaintenanceRecord[];
}
