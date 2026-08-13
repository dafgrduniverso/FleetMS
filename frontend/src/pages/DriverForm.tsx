import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, ErrorState, LoadingState, Spinner } from "@/components/ui/feedback";
import { api } from "@/lib/api";
import { useFetch } from "@/lib/useFetch";
import type { Driver, User } from "@/lib/types";

export default function DriverForm() {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();

  // On edit we look the driver up in the list — there is no single-driver
  // endpoint, and the list is small enough that this stays cheap.
  const { data: drivers, loading, error: loadError } = useFetch<Driver[]>("/drivers");
  const { data: eligible } = useFetch<User[]>(isEdit ? null : "/drivers/eligible-users");

  const existing = isEdit ? drivers?.find((d) => String(d.id) === id) : undefined;

  const [form, setForm] = useState({
    user_id: "",
    license_number: "",
    license_expiry: "",
    notes: "",
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!existing) return;
    setForm({
      user_id: String(existing.user_id),
      license_number: existing.license_number,
      license_expiry: existing.license_expiry,
      notes: existing.notes ?? "",
    });
  }, [existing]);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);

    try {
      if (isEdit) {
        await api.put(`/drivers/${id}`, {
          license_number: form.license_number,
          license_expiry: form.license_expiry,
          notes: form.notes || null,
        });
      } else {
        await api.post("/drivers", {
          user_id: Number(form.user_id),
          license_number: form.license_number,
          license_expiry: form.license_expiry,
          notes: form.notes || null,
        });
      }
      navigate("/drivers");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the driver.");
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <LoadingState />;
  if (loadError) return <ErrorState message={loadError} />;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link
        to="/drivers"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to drivers
      </Link>

      <PageHeader title={isEdit ? "Edit driver" : "New driver"} />

      <Card>
        <CardContent className="pt-5">
          <form onSubmit={onSubmit} className="space-y-4">
            {error && <Alert>{error}</Alert>}

            <div className="space-y-1.5">
              <Label htmlFor="user_id">User</Label>
              {isEdit ? (
                <Input id="user_id" value={existing?.user.name ?? ""} disabled />
              ) : (
                <Select
                  id="user_id"
                  required
                  value={form.user_id}
                  onChange={(event) => setForm((f) => ({ ...f, user_id: event.target.value }))}
                >
                  <option value="">Select a user…</option>
                  {(eligible ?? []).map((user) => (
                    <option key={user.id} value={user.id}>
                      {user.name} · {user.email}
                    </option>
                  ))}
                </Select>
              )}
              {!isEdit && eligible?.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  Every active user already has a driver profile.
                </p>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="license_number">Licence number</Label>
                <Input
                  id="license_number"
                  required
                  value={form.license_number}
                  onChange={(event) =>
                    setForm((f) => ({ ...f, license_number: event.target.value }))
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="license_expiry">Licence expiry</Label>
                <Input
                  id="license_expiry"
                  type="date"
                  required
                  value={form.license_expiry}
                  onChange={(event) =>
                    setForm((f) => ({ ...f, license_expiry: event.target.value }))
                  }
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="notes">Notes</Label>
              <Textarea
                id="notes"
                value={form.notes}
                onChange={(event) => setForm((f) => ({ ...f, notes: event.target.value }))}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => navigate("/drivers")}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy && <Spinner />}
                {isEdit ? "Save changes" : "Create driver"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
