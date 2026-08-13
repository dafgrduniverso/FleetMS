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
import { MAINTENANCE_TYPES, type MaintenanceRecord, type Vehicle } from "@/lib/types";

export default function MaintenanceForm() {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();

  const { data: vehicles, loading: loadingVehicles } = useFetch<Vehicle[]>("/vehicles");
  const { data: records, loading: loadingRecords, error: loadError } =
    useFetch<MaintenanceRecord[]>("/maintenance");

  const existing = isEdit ? records?.find((r) => String(r.id) === id) : undefined;

  const [form, setForm] = useState({
    vehicle_id: "",
    maintenance_type: "SCHEDULED",
    date: new Date().toISOString().slice(0, 10),
    cost: "",
    km_at_service: "",
    next_service_km: "",
    description: "",
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!existing) return;
    setForm({
      vehicle_id: String(existing.vehicle_id),
      maintenance_type: existing.maintenance_type,
      date: existing.date,
      cost: existing.cost?.toString() ?? "",
      km_at_service: existing.km_at_service?.toString() ?? "",
      next_service_km: existing.next_service_km?.toString() ?? "",
      description: existing.description ?? "",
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
      maintenance_type: form.maintenance_type,
      date: form.date,
      cost: form.cost === "" ? null : Number(form.cost),
      km_at_service: form.km_at_service === "" ? null : Number(form.km_at_service),
      next_service_km: form.next_service_km === "" ? null : Number(form.next_service_km),
      description: form.description || null,
    };

    try {
      if (isEdit) {
        await api.put(`/maintenance/${id}`, payload);
      } else {
        await api.post("/maintenance", payload);
      }
      navigate("/maintenance");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the record.");
    } finally {
      setBusy(false);
    }
  };

  if (loadingVehicles || (isEdit && loadingRecords)) return <LoadingState />;
  if (isEdit && loadError) return <ErrorState message={loadError} />;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link
        to="/maintenance"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to maintenance
      </Link>

      <PageHeader title={isEdit ? "Edit maintenance record" : "Log maintenance"} />

      <Card>
        <CardContent className="pt-5">
          <form onSubmit={onSubmit} className="space-y-4">
            {error && <Alert>{error}</Alert>}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="vehicle_id">Vehicle</Label>
                <Select
                  id="vehicle_id"
                  required
                  value={form.vehicle_id}
                  onChange={(event) => set("vehicle_id", event.target.value)}
                >
                  <option value="">Select a vehicle…</option>
                  {(vehicles ?? []).map((vehicle) => (
                    <option key={vehicle.id} value={vehicle.id}>
                      {vehicle.brand} {vehicle.model} · {vehicle.plate}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="maintenance_type">Type</Label>
                <Select
                  id="maintenance_type"
                  value={form.maintenance_type}
                  onChange={(event) => set("maintenance_type", event.target.value)}
                >
                  {MAINTENANCE_TYPES.map((value) => (
                    <option key={value} value={value}>
                      {humanize(value)}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="date">Date</Label>
                <Input
                  id="date"
                  type="date"
                  required
                  value={form.date}
                  onChange={(event) => set("date", event.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cost">Cost</Label>
                <Input
                  id="cost"
                  type="number"
                  step="0.01"
                  min={0}
                  value={form.cost}
                  onChange={(event) => set("cost", event.target.value)}
                  placeholder="Optional"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="km_at_service">Odometer at service</Label>
                <Input
                  id="km_at_service"
                  type="number"
                  min={0}
                  value={form.km_at_service}
                  onChange={(event) => set("km_at_service", event.target.value)}
                  placeholder="Optional"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="next_service_km">Next service at (km)</Label>
                <Input
                  id="next_service_km"
                  type="number"
                  min={0}
                  value={form.next_service_km}
                  onChange={(event) => set("next_service_km", event.target.value)}
                  placeholder="Optional"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                value={form.description}
                onChange={(event) => set("description", event.target.value)}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => navigate("/maintenance")}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy && <Spinner />}
                {isEdit ? "Save changes" : "Log maintenance"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
