import { Link } from "react-router-dom";
import { Pencil, Plus } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { RoleBadge } from "@/components/StatusBadge";
import { buttonStyles } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/feedback";
import { useFetch } from "@/lib/useFetch";
import { formatDate } from "@/lib/utils";
import type { User } from "@/lib/types";

export default function Users() {
  const { data, loading, error, reload } = useFetch<User[]>("/users");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Users"
        description="Accounts and the access each one has."
        actions={
          <Link to="/users/new" className={buttonStyles()}>
            <Plus className="h-4 w-4" />
            New user
          </Link>
        }
      />

      <Card>
        <CardContent className="p-5">
          {loading ? (
            <LoadingState />
          ) : error ? (
            <ErrorState message={error} onRetry={reload} />
          ) : !data || data.length === 0 ? (
            <EmptyState title="No users yet" />
          ) : (
            <div className="-mx-5">
              <Table>
                <THead>
                  <TR>
                    <TH>Name</TH>
                    <TH>Role</TH>
                    <TH>Status</TH>
                    <TH>Joined</TH>
                    <TH className="text-right">Actions</TH>
                  </TR>
                </THead>
                <TBody>
                  {data.map((user) => (
                    <TR key={user.id}>
                      <TD>
                        <div className="font-medium">{user.name}</div>
                        <div className="text-xs text-muted-foreground">{user.email}</div>
                      </TD>
                      <TD>
                        <RoleBadge role={user.role} />
                      </TD>
                      <TD>
                        {user.is_active ? (
                          <Badge tone="success">Active</Badge>
                        ) : (
                          <Badge tone="neutral">Inactive</Badge>
                        )}
                      </TD>
                      <TD className="text-muted-foreground">{formatDate(user.created_at)}</TD>
                      <TD className="text-right">
                        <Link
                          to={`/users/${user.id}/edit`}
                          className={buttonStyles({ variant: "ghost", size: "icon" })}
                          aria-label={`Edit ${user.name}`}
                        >
                          <Pencil className="h-4 w-4" />
                        </Link>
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
