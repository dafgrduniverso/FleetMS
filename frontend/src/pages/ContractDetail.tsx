import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Pencil, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ContractStatusBadge } from "@/components/StatusBadge";
import { Button, buttonStyles } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ErrorState, LoadingState } from "@/components/ui/feedback";
import { useAuth } from "@/context/AuthContext";
import { api } from "@/lib/api";
import { useFetch } from "@/lib/useFetch";
import { formatDate } from "@/lib/utils";
import type { Contract } from "@/lib/types";

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{value}</dd>
    </div>
  );
}

export default function ContractDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { can } = useAuth();
  const [confirming, setConfirming] = useState(false);

  const { data: contract, loading, error, reload } = useFetch<Contract>(`/contracts/${id}`);

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!contract) return null;

  return (
    <div className="space-y-6">
      <Link
        to="/contracts"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to contracts
      </Link>

      <PageHeader
        title={`Contract #${contract.id}`}
        description={
          contract.vehicle
            ? `${contract.vehicle.brand} ${contract.vehicle.model} · ${contract.vehicle.plate}`
            : undefined
        }
        actions={
          can("ADMIN", "FLEET_MANAGER") && (
            <>
              <Link
                to={`/contracts/${contract.id}/edit`}
                className={buttonStyles({ variant: "outline" })}
              >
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
        <CardContent className="grid gap-5 p-5 sm:grid-cols-3">
          <Detail label="Status" value={<ContractStatusBadge status={contract.status} />} />
          <Detail
            label="Vehicle"
            value={
              contract.vehicle ? (
                <Link
                  to={`/vehicles/${contract.vehicle.id}`}
                  className="underline-offset-4 hover:underline"
                >
                  {contract.vehicle.brand} {contract.vehicle.model}
                </Link>
              ) : (
                "—"
              )
            }
          />
          <Detail label="Driver" value={contract.driver?.name ?? "—"} />
          <Detail label="Start date" value={formatDate(contract.start_date)} />
          <Detail label="End date" value={formatDate(contract.end_date)} />
          <Detail label="Created by" value={contract.created_by?.name ?? "—"} />
          {contract.notes && (
            <div className="sm:col-span-3">
              <Detail label="Notes" value={<span className="font-normal">{contract.notes}</span>} />
            </div>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirming}
        title="Delete this contract?"
        description="The assigned vehicle will be marked available again. This cannot be undone."
        onConfirm={async () => {
          await api.delete(`/contracts/${contract.id}`);
          navigate("/contracts");
        }}
        onClose={() => setConfirming(false)}
      />
    </div>
  );
}
