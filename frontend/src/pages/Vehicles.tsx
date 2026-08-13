import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Search } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { VehicleStatusBadge } from "@/components/StatusBadge";
import { buttonStyles } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/feedback";
import { useAuth } from "@/context/AuthContext";
import { useFetch } from "@/lib/useFetch";
import { formatKm, humanize } from "@/lib/utils";
import { VEHICLE_STATUSES, type Vehicle } from "@/lib/types";

export default function Vehicles() {
  const { can } = useAuth();
  const { data, loading, error, reload } = useFetch<Vehicle[]>("/vehicles");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");

  const vehicles = useMemo(() => {
    if (!data) return [];
    const needle = query.trim().toLowerCase();
    return data.filter((vehicle) => {
      const matchesQuery =
        !needle ||
        `${vehicle.plate} ${vehicle.brand} ${vehicle.model}`.toLowerCase().includes(needle);
      const matchesStatus = !status || vehicle.status === status;
      return matchesQuery && matchesStatus;
    });
  }, [data, query, status]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Vehicles"
        description="Every vehicle in the fleet and its current state."
        actions={
          can("ADMIN", "FLEET_MANAGER") && (
            <Link to="/vehicles/new" className={buttonStyles()}>
              <Plus className="h-4 w-4" />
              New vehicle
            </Link>
          )
        }
      />

      <Card>
        <CardContent className="space-y-4 p-5">
          <div className="flex flex-wrap gap-3">
            <div className="relative min-w-[16rem] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search plate, brand or model…"
                className="pl-9"
                aria-label="Search vehicles"
              />
            </div>
            <Select
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              className="w-48"
              aria-label="Filter by status"
            >
              <option value="">All statuses</option>
              {VEHICLE_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {humanize(value)}
                </option>
              ))}
            </Select>
          </div>

          {loading ? (
            <LoadingState />
          ) : error ? (
            <ErrorState message={error} onRetry={reload} />
          ) : vehicles.length === 0 ? (
            <EmptyState
              title={data?.length ? "No vehicles match your filters" : "No vehicles yet"}
              description={
                data?.length
                  ? "Try a different search term or status."
                  : "Add your first vehicle to get started."
              }
            />
          ) : (
            <div className="-mx-5">
              <Table>
                <THead>
                  <TR>
                    <TH>Plate</TH>
                    <TH>Vehicle</TH>
                    <TH>Year</TH>
                    <TH>Fuel</TH>
                    <TH>Odometer</TH>
                    <TH>Status</TH>
                  </TR>
                </THead>
                <TBody>
                  {vehicles.map((vehicle) => (
                    <TR key={vehicle.id}>
                      <TD>
                        <Link
                          to={`/vehicles/${vehicle.id}`}
                          className="font-medium underline-offset-4 hover:underline"
                        >
                          {vehicle.plate}
                        </Link>
                      </TD>
                      <TD>
                        {vehicle.brand} {vehicle.model}
                        {vehicle.color && (
                          <span className="text-muted-foreground"> · {vehicle.color}</span>
                        )}
                      </TD>
                      <TD className="tabular-nums text-muted-foreground">{vehicle.year}</TD>
                      <TD className="text-muted-foreground">{humanize(vehicle.fuel_type)}</TD>
                      <TD className="tabular-nums text-muted-foreground">
                        {formatKm(vehicle.current_km)}
                      </TD>
                      <TD>
                        <VehicleStatusBadge status={vehicle.status} />
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
