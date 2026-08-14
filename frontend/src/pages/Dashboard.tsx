import { Link } from "react-router-dom";
import {
  CarFront,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  MailQuestion,
  Route,
  Wrench,
} from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/feedback";
import { MaintenanceTypeBadge } from "@/components/StatusBadge";
import { useAuth } from "@/context/AuthContext";
import { useFetch } from "@/lib/useFetch";
import { formatCurrency, formatDate } from "@/lib/utils";
import type { DashboardStats } from "@/lib/types";

function StatCard({
  label,
  value,
  icon: Icon,
  to,
}: {
  label: string;
  value: number;
  icon: typeof CarFront;
  to: string;
}) {
  return (
    <Link
      to={to}
      className="rounded-lg outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
    >
      <Card className="h-full transition-colors hover:bg-accent/50">
        <CardContent className="flex items-center gap-4 p-5">
          <div className="rounded-lg bg-muted p-2.5">
            <Icon className="h-5 w-5 text-muted-foreground" />
          </div>
          <div>
            <p className="text-2xl font-semibold tabular-nums tracking-tight">{value}</p>
            <p className="text-sm text-muted-foreground">{label}</p>
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useFetch<DashboardStats>("/dashboard");

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return null;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome back, ${user?.name?.split(" ")[0] ?? ""}`.trim()}
        description="A snapshot of your fleet right now."
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total vehicles" value={data.total_vehicles} icon={CarFront} to="/vehicles" />
        <StatCard label="Available" value={data.available} icon={CheckCircle2} to="/vehicles" />
        <StatCard label="In use" value={data.in_use} icon={Route} to="/vehicles" />
        <StatCard label="In maintenance" value={data.in_maintenance} icon={Wrench} to="/vehicles" />
        <StatCard
          label="Active contracts"
          value={data.active_contracts}
          icon={FileText}
          to="/contracts"
        />
        <StatCard
          label="Awaiting a choice"
          value={data.awaiting_selection}
          icon={MailQuestion}
          to="/contracts"
        />
        <StatCard
          label="Awaiting approval"
          value={data.pending_approval}
          icon={ClipboardCheck}
          to="/contracts"
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent maintenance</CardTitle>
        </CardHeader>
        <CardContent className="px-0">
          {data.recent_maintenance.length === 0 ? (
            <EmptyState title="No maintenance recorded yet" />
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>Vehicle</TH>
                  <TH>Type</TH>
                  <TH>Date</TH>
                  <TH className="text-right">Cost</TH>
                </TR>
              </THead>
              <TBody>
                {data.recent_maintenance.map((record) => (
                  <TR key={record.id}>
                    <TD className="font-medium">
                      {record.vehicle
                        ? `${record.vehicle.brand} ${record.vehicle.model} · ${record.vehicle.plate}`
                        : "—"}
                    </TD>
                    <TD>
                      <MaintenanceTypeBadge type={record.maintenance_type} />
                    </TD>
                    <TD className="text-muted-foreground">{formatDate(record.date)}</TD>
                    <TD className="text-right tabular-nums">{formatCurrency(record.cost)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
