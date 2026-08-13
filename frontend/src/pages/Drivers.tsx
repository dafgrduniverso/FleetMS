import { useState } from "react";
import { Link } from "react-router-dom";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { RoleBadge } from "@/components/StatusBadge";
import { Button, buttonStyles } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/feedback";
import { useAuth } from "@/context/AuthContext";
import { api } from "@/lib/api";
import { useFetch } from "@/lib/useFetch";
import { formatDate, isPast, isSoon } from "@/lib/utils";
import type { Driver } from "@/lib/types";

function LicenceExpiry({ date }: { date: string }) {
  if (isPast(date)) {
    return (
      <span className="flex items-center gap-2">
        {formatDate(date)}
        <Badge tone="danger">Expired</Badge>
      </span>
    );
  }
  if (isSoon(date)) {
    return (
      <span className="flex items-center gap-2">
        {formatDate(date)}
        <Badge tone="warning">Expiring soon</Badge>
      </span>
    );
  }
  return <span className="text-muted-foreground">{formatDate(date)}</span>;
}

export default function Drivers() {
  const { can } = useAuth();
  const { data, loading, error, reload } = useFetch<Driver[]>("/drivers");
  const [target, setTarget] = useState<Driver | null>(null);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Drivers"
        description="Licence details for everyone cleared to drive company vehicles."
        actions={
          can("ADMIN", "FLEET_MANAGER") && (
            <Link to="/drivers/new" className={buttonStyles()}>
              <Plus className="h-4 w-4" />
              New driver
            </Link>
          )
        }
      />

      <Card>
        <CardContent className="p-5">
          {loading ? (
            <LoadingState />
          ) : error ? (
            <ErrorState message={error} onRetry={reload} />
          ) : !data || data.length === 0 ? (
            <EmptyState
              title="No drivers yet"
              description="Give a user a driver profile so they can be assigned a vehicle."
            />
          ) : (
            <div className="-mx-5">
              <Table>
                <THead>
                  <TR>
                    <TH>Name</TH>
                    <TH>Role</TH>
                    <TH>Licence</TH>
                    <TH>Expires</TH>
                    {can("ADMIN", "FLEET_MANAGER") && <TH className="text-right">Actions</TH>}
                  </TR>
                </THead>
                <TBody>
                  {data.map((driver) => (
                    <TR key={driver.id}>
                      <TD>
                        <div className="font-medium">{driver.user.name}</div>
                        <div className="text-xs text-muted-foreground">{driver.user.email}</div>
                      </TD>
                      <TD>
                        <RoleBadge role={driver.user.role} />
                      </TD>
                      <TD className="tabular-nums">{driver.license_number}</TD>
                      <TD>
                        <LicenceExpiry date={driver.license_expiry} />
                      </TD>
                      {can("ADMIN", "FLEET_MANAGER") && (
                        <TD className="text-right">
                          <div className="flex justify-end gap-1">
                            <Link
                              to={`/drivers/${driver.id}/edit`}
                              className={buttonStyles({ variant: "ghost", size: "icon" })}
                              aria-label={`Edit ${driver.user.name}`}
                            >
                              <Pencil className="h-4 w-4" />
                            </Link>
                            {can("ADMIN") && (
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => setTarget(driver)}
                                aria-label={`Delete ${driver.user.name}`}
                              >
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            )}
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
        title="Delete this driver profile?"
        description={
          target
            ? `${target.user.name}'s driver profile will be removed. Their user account stays intact.`
            : undefined
        }
        onConfirm={async () => {
          if (target) await api.delete(`/drivers/${target.id}`);
          reload();
        }}
        onClose={() => setTarget(null)}
      />
    </div>
  );
}
