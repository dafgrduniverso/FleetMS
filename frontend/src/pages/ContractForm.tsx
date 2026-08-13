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
import { humanize } from "@/lib/utils";
import { CONTRACT_STATUSES, type Contract, type Driver, type Vehicle } from "@/lib/types";

export default function ContractForm() {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();

  const { data: vehicles, loading: loadingVehicles } = useFetch<Vehicle[]>("/vehicles");
  const { data: drivers, loading: loadingDrivers } = useFetch<Driver[]>("/drivers");
  const { data: existing, loading: loadingContract, error: loadError } = useFetch<Contract>(
    isEdit ? `/contracts/${id}` : null,
  );

  const [form, setForm] = useState({
    vehicle_id: "",
    driver_id: "",
    start_date: new Date().toISOString().slice(0, 10),
    end_date: "",
    status: "ACTIVE",
    notes: "",
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!existing) return;
    setForm({
      vehicle_id: String(existing.vehicle_id),
      driver_id: String(existing.driver_id),
      start_date: existing.start_date,
      end_date: existing.end_date ?? "",
      status: existing.status,
      notes: existing.notes ?? "",
    });
  }, [existing]);

  const set = (key: keyof typeof form, value: string) =>
    setForm((current) => ({ ...current, [key]: value }));

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);

    const payload = {
      vehicle_id: Number(form.vehicle_id),
      driver_id: Number(form.driver_id),
      start_date: form.start_date,
      end_date: form.end_date || null,
      notes: form.notes || null,
      ...(isEdit ? { status: form.status } : {}),
    };

    try {
      const saved = isEdit
        ? await api.put<Contract>(`/contracts/${id}`, payload)
        : await api.post<Contract>("/contracts", payload);
      navigate(`/contracts/${saved.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the contract.");
    } finally {
      setBusy(false);
    }
  };

  if (loadingVehicles || loadingDrivers || (isEdit && loadingContract)) return <LoadingState />;
  if (isEdit && loadError) return <ErrorState message={loadError} />;

  // A vehicle already in use can't take a new contract, but the one this
  // contract already holds must stay selectable while editing.
  const selectableVehicles = (vehicles ?? []).filter(
    (vehicle) =>
      vehicle.status === "AVAILABLE" || String(vehicle.id) === form.vehicle_id,
  );

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link
        to={isEdit ? `/contracts/${id}` : "/contracts"}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Back
      </Link>

      <PageHeader title={isEdit ? "Edit contract" : "New contract"} />

      <Card>
        <CardContent className="pt-5">
          <form onSubmit={onSubmit} className="space-y-4">
            {error && <Alert>{error}</Alert>}

            <div className="space-y-1.5">
              <Label htmlFor="vehicle_id">Vehicle</Label>
              <Select
                id="vehicle_id"
                required
                value={form.vehicle_id}
                onChange={(event) => set("vehicle_id", event.target.value)}
              >
                <option value="">Select a vehicle…</option>
                {selectableVehicles.map((vehicle) => (
                  <option key={vehicle.id} value={vehicle.id}>
                    {vehicle.brand} {vehicle.model} · {vehicle.plate}
                  </option>
                ))}
              </Select>
              {selectableVehicles.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  No vehicles are currently available.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="driver_id">Driver</Label>
              <Select
                id="driver_id"
                required
                value={form.driver_id}
                onChange={(event) => set("driver_id", event.target.value)}
              >
                <option value="">Select a driver…</option>
                {(drivers ?? []).map((driver) => (
                  <option key={driver.id} value={driver.user_id}>
                    {driver.user.name} · {driver.license_number}
                  </option>
                ))}
              </Select>
              {drivers?.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  No driver profiles exist yet — create one first.
                </p>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="start_date">Start date</Label>
                <Input
                  id="start_date"
                  type="date"
                  required
                  value={form.start_date}
                  onChange={(event) => set("start_date", event.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="end_date">End date</Label>
                <Input
                  id="end_date"
                  type="date"
                  value={form.end_date}
                  onChange={(event) => set("end_date", event.target.value)}
                />
              </div>

              {isEdit && (
                <div className="space-y-1.5">
                  <Label htmlFor="status">Status</Label>
                  <Select
                    id="status"
                    value={form.status}
                    onChange={(event) => set("status", event.target.value)}
                  >
                    {CONTRACT_STATUSES.map((value) => (
                      <option key={value} value={value}>
                        {humanize(value)}
                      </option>
                    ))}
                  </Select>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="notes">Notes</Label>
              <Textarea
                id="notes"
                value={form.notes}
                onChange={(event) => set("notes", event.target.value)}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => navigate(-1)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy && <Spinner />}
                {isEdit ? "Save changes" : "Create contract"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
