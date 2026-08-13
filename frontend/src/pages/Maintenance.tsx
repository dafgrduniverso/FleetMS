import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { MaintenanceTypeBadge } from "@/components/StatusBadge";
import { Button, buttonStyles } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/feedback";
import { useAuth } from "@/context/AuthContext";
import { api } from "@/lib/api";
import { useFetch } from "@/lib/useFetch";
import { formatCurrency, formatDate, formatKm, humanize } from "@/lib/utils";
import { MAINTENANCE_TYPES, type MaintenanceRecord } from "@/lib/types";

export default function Maintenance() {
  const { can } = useAuth();
  const { data, loading, error, reload } = useFetch<MaintenanceRecord[]>("/maintenance");
  const [type, setType] = useState("");
  const [target, setTarget] = useState<MaintenanceRecord | null>(null);

  const records = useMemo(
    () => (data ?? []).filter((record) => !type || record.maintenance_type === type),
    [data, type],
  );

  const total = useMemo(
    () => records.reduce((sum, record) => sum + (record.cost ?? 0), 0),
    [records],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Maintenance"
        description="Every service, repair and inspection logged against the fleet."
        actions={
          can("ADMIN", "FLEET_MANAGER") && (
            <Link to="/maintenance/new" className={buttonStyles()}>
              <Plus className="h-4 w-4" />
              Log maintenance
            </Link>
          )
        }
      />

      <Card>
        <CardContent className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Select
              value={type}
              onChange={(event) => setType(event.target.value)}
              className="w-48"
              aria-label="Filter by type"
            >
              <option value="">All types</option>
              {MAINTENANCE_TYPES.map((value) => (
                <option key={value} value={value}>
                  {humanize(value)}
                </option>
              ))}
            </Select>

            {records.length > 0 && (
              <p className="text-sm text-muted-foreground">
                {records.length} record{records.length === 1 ? "" : "s"} ·{" "}
                <span className="font-medium text-foreground tabular-nums">
                  {formatCurrency(total)}
                </span>{" "}
                total
              </p>
            )}
          </div>

          {loading ? (
            <LoadingState />
          ) : error ? (
            <ErrorState message={error} onRetry={reload} />
          ) : records.length === 0 ? (
            <EmptyState
              title={data?.length ? "No records match that type" : "No maintenance logged yet"}
            />
          ) : (
            <div className="-mx-5">
              <Table>
                <THead>
                  <TR>
                    <TH>Date</TH>
                    <TH>Vehicle</TH>
                    <TH>Type</TH>
                    <TH>Odometer</TH>
                    <TH>Next service</TH>
                    <TH className="text-right">Cost</TH>
                    {can("ADMIN", "FLEET_MANAGER") && <TH className="text-right">Actions</TH>}
                  </TR>
                </THead>
                <TBody>
                  {records.map((record) => (
                    <TR key={record.id}>
                      <TD className="whitespace-nowrap">{formatDate(record.date)}</TD>
                      <TD>
                        {record.vehicle ? (
                          <Link
                            to={`/vehicles/${record.vehicle.id}`}
                            className="font-medium underline-offset-4 hover:underline"
                          >
                            {record.vehicle.brand} {record.vehicle.model}
                          </Link>
                        ) : (
                          "—"
                        )}
                        {record.vehicle && (
                          <div className="text-xs text-muted-foreground">{record.vehicle.plate}</div>
                        )}
                      </TD>
                      <TD>
                        <MaintenanceTypeBadge type={record.maintenance_type} />
                      </TD>
                      <TD className="tabular-nums text-muted-foreground">
                        {formatKm(record.km_at_service)}
                      </TD>
                      <TD className="tabular-nums text-muted-foreground">
                        {formatKm(record.next_service_km)}
                      </TD>
                      <TD className="text-right tabular-nums">{formatCurrency(record.cost)}</TD>
                      {can("ADMIN", "FLEET_MANAGER") && (
                        <TD className="text-right">
                          <div className="flex justify-end gap-1">
                            <Link
                              to={`/maintenance/${record.id}/edit`}
                              className={buttonStyles({ variant: "ghost", size: "icon" })}
                              aria-label="Edit record"
                            >
                              <Pencil className="h-4 w-4" />
                            </Link>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => setTarget(record)}
                              aria-label="Delete record"
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </div>
                        </TD>
                      )}
                    </TR>
                  ))}
                </TBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={target !== null}
        title="Delete this maintenance record?"
        description="This cannot be undone."
        onConfirm={async () => {
          if (target) await api.delete(`/maintenance/${target.id}`);
          reload();
        }}
        onClose={() => setTarget(null)}
      />
    </div>
  );
}
