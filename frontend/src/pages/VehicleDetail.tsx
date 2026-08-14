import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Pencil, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ContractStatusBadge, MaintenanceTypeBadge, VehicleStatusBadge } from "@/components/StatusBadge";
import { Button, buttonStyles } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/feedback";
import { useAuth } from "@/context/AuthContext";
import { api } from "@/lib/api";
import { useFetch } from "@/lib/useFetch";
import { formatCurrency, formatDate, formatKm, humanize } from "@/lib/utils";
import type { Contract, MaintenanceRecord, Vehicle } from "@/lib/types";

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{value}</dd>
    </div>
  );
}

export default function VehicleDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { can } = useAuth();
  const [confirming, setConfirming] = useState(false);

  const { data: vehicle, loading, error, reload } = useFetch<Vehicle>(`/vehicles/${id}`);
  const { data: maintenance } = useFetch<MaintenanceRecord[]>(
    can("ADMIN", "FLEET_MANAGER", "FINANCE") ? "/maintenance" : null,
  );
  const { data: contracts } = useFetch<Contract[]>("/contracts");

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!vehicle) return null;

  const vehicleMaintenance = (maintenance ?? []).filter((r) => r.vehicle_id === vehicle.id);
  const vehicleContracts = (contracts ?? []).filter((c) => c.vehicle_id === vehicle.id);

  return (
    <div className="space-y-6">
      <Link
        to="/vehicles"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to vehicles
      </Link>

      <PageHeader
        title={`${vehicle.brand} ${vehicle.model}`}
        description={vehicle.plate}
        actions={
          can("ADMIN", "FLEET_MANAGER") && (
            <>
              <Link to={`/vehicles/${vehicle.id}/edit`} className={buttonStyles({ variant: "outline" })}>
                <Pencil className="h-4 w-4" />
                Edit
              </Link>
              {can("ADMIN") && (
                <Button variant="destructive" onClick={() => setConfirming(true)}>
                  <Trash2 className="h-4 w-4" />
                  Delete
                </Button>
              )}
            </>
          )
        }
      />

      <Card>
        <CardContent className="grid gap-5 p-5 sm:grid-cols-3 lg:grid-cols-4">
          <Detail label="Status" value={<VehicleStatusBadge status={vehicle.status} />} />
          <Detail label="Year" value={vehicle.year ?? "—"} />
          <Detail label="Fuel" value={humanize(vehicle.fuel_type)} />
          <Detail label="Odometer" value={formatKm(vehicle.current_km)} />
          <Detail label="Colour" value={vehicle.color || "—"} />
          <Detail label="Chassis (VIN)" value={vehicle.vin || "—"} />
          <Detail
            label="Profile from"
            value={vehicle.source === "DOCUMENT" ? "Contract PDF" : humanize(vehicle.source)}
          />
          <Detail label="Added" value={formatDate(vehicle.created_at)} />
          {vehicle.notes && (
            <div className="sm:col-span-3 lg:col-span-4">
              <Detail label="Notes" value={<span className="font-normal">{vehicle.notes}</span>} />
            </div>
          )}
        </CardContent>
      </Card>

      {can("ADMIN", "FLEET_MANAGER", "FINANCE") && (
        <Card>
          <CardHeader>
            <CardTitle>Maintenance history</CardTitle>
          </CardHeader>
          <CardContent className="px-0">
            {vehicleMaintenance.length === 0 ? (
              <EmptyState title="No maintenance recorded for this vehicle" />
            ) : (
              <Table>
                <THead>
                  <TR>
                    <TH>Date</TH>
                    <TH>Type</TH>
                    <TH>Odometer</TH>
                    <TH className="text-right">Cost</TH>
                  </TR>
                </THead>
                <TBody>
                  {vehicleMaintenance.map((record) => (
                    <TR key={record.id}>
                      <TD>{formatDate(record.date)}</TD>
                      <TD>
                        <MaintenanceTypeBadge type={record.maintenance_type} />
                      </TD>
                      <TD className="tabular-nums text-muted-foreground">
                        {formatKm(record.km_at_service)}
                      </TD>
                      <TD className="text-right tabular-nums">{formatCurrency(record.cost)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Contracts</CardTitle>
        </CardHeader>
        <CardContent className="px-0">
          {vehicleContracts.length === 0 ? (
            <EmptyState title="No contracts for this vehicle" />
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>Driver</TH>
                  <TH>Start</TH>
                  <TH>End</TH>
                  <TH>Status</TH>
                </TR>
              </THead>
              <TBody>
                {vehicleContracts.map((contract) => (
                  <TR key={contract.id}>
                    <TD>
                      <Link
                        to={`/contracts/${contract.id}`}
                        className="font-medium underline-offset-4 hover:underline"
                      >
                        {contract.driver?.name ?? "—"}
                      </Link>
                    </TD>
                    <TD className="text-muted-foreground">{formatDate(contract.start_date)}</TD>
                    <TD className="text-muted-foreground">{formatDate(contract.end_date)}</TD>
                    <TD>
                      <ContractStatusBadge status={contract.status} />
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirming}
        title="Delete this vehicle?"
        description={`${vehicle.brand} ${vehicle.model} (${vehicle.plate}) will be permanently removed. This cannot be undone.`}
        onConfirm={async () => {
          await api.delete(`/vehicles/${vehicle.id}`);
          navigate("/vehicles");
        }}
        onClose={() => setConfirming(false)}
      />
    </div>
  );
}
