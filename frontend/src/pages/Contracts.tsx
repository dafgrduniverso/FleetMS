import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Plus } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { ContractStatusBadge } from "@/components/StatusBadge";
import { buttonStyles } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select } from "@/components/ui/input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/feedback";
import { useAuth } from "@/context/AuthContext";
import { useFetch } from "@/lib/useFetch";
import { formatDate, humanize } from "@/lib/utils";
import { CONTRACT_STATUSES, type Contract } from "@/lib/types";

export default function Contracts() {
  const { can } = useAuth();
  const { data, loading, error, reload } = useFetch<Contract[]>("/contracts");
  const [status, setStatus] = useState("");

  const contracts = useMemo(
    () => (data ?? []).filter((contract) => !status || contract.status === status),
    [data, status],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Contracts"
        description="Vehicle assignments, past and present."
        actions={
          can("ADMIN", "FLEET_MANAGER") && (
            <Link to="/contracts/new" className={buttonStyles()}>
              <Plus className="h-4 w-4" />
              New contract
            </Link>
          )
        }
      />

      <Card>
        <CardContent className="space-y-4 p-5">
          <Select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="w-48"
            aria-label="Filter by status"
          >
            <option value="">All statuses</option>
            {CONTRACT_STATUSES.map((value) => (
              <option key={value} value={value}>
                {humanize(value)}
              </option>
            ))}
          </Select>

          {loading ? (
            <LoadingState />
          ) : error ? (
            <ErrorState message={error} onRetry={reload} />
          ) : contracts.length === 0 ? (
            <EmptyState
              title={data?.length ? "No contracts match that status" : "No contracts yet"}
              description={
                data?.length
                  ? undefined
                  : "Create one to invite someone to choose their vehicle."
              }
            />
          ) : (
            <div className="-mx-5">
              <Table>
                <THead>
                  <TR>
                    <TH>Contract</TH>
                    <TH>Vehicle</TH>
                    <TH>Driver</TH>
                    <TH>Start</TH>
                    <TH>End</TH>
                    <TH>Status</TH>
                  </TR>
                </THead>
                <TBody>
                  {contracts.map((contract) => (
                    <TR key={contract.id}>
                      <TD>
                        <Link
                          to={`/contracts/${contract.id}`}
                          className="font-medium underline-offset-4 hover:underline"
                        >
                          {contract.title || `Contract #${contract.id}`}
                        </Link>
                      </TD>
                      <TD>
                        {contract.vehicle ? (
                          <>
                            {contract.vehicle.brand} {contract.vehicle.model}
                            <div className="text-xs text-muted-foreground">
                              {contract.vehicle.plate}
                            </div>
                          </>
                        ) : (
                          <span className="text-muted-foreground">Not chosen yet</span>
                        )}
                      </TD>
                      <TD>{contract.driver?.name ?? "—"}</TD>
                      <TD className="text-muted-foreground">{formatDate(contract.start_date)}</TD>
                      <TD className="text-muted-foreground">{formatDate(contract.end_date)}</TD>
                      <TD>
                        <ContractStatusBadge status={contract.status} />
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
