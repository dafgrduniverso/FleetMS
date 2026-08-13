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
import { FUEL_TYPES, VEHICLE_STATUSES, type Vehicle } from "@/lib/types";

const BLANK = {
  plate: "",
  brand: "",
  model: "",
  year: new Date().getFullYear(),
  color: "",
  fuel_type: "DIESEL",
  status: "AVAILABLE",
  current_km: 0,
  notes: "",
};

export default function VehicleForm() {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();

  const { data: existing, loading, error: loadError } = useFetch<Vehicle>(
    isEdit ? `/vehicles/${id}` : null,
  );

  const [form, setForm] = useState(BLANK);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!existing) return;
    setForm({
      plate: existing.plate,
      brand: existing.brand,
      model: existing.model,
      year: existing.year,
      color: existing.color ?? "",
      fuel_type: existing.fuel_type,
      status: existing.status,
      current_km: existing.current_km,
      notes: existing.notes ?? "",
    });
  }, [existing]);

  const set = <K extends keyof typeof BLANK>(key: K, value: (typeof BLANK)[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);

    const payload = {
      plate: form.plate,
      brand: form.brand,
      model: form.model,
      year: Number(form.year),
      color: form.color || null,
      fuel_type: form.fuel_type,
      current_km: Number(form.current_km),
      notes: form.notes || null,
      ...(isEdit ? { status: form.status } : {}),
    };

    try {
      const saved = isEdit
        ? await api.put<Vehicle>(`/vehicles/${id}`, payload)
        : await api.post<Vehicle>("/vehicles", payload);
      navigate(`/vehicles/${saved.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the vehicle.");
    } finally {
      setBusy(false);
    }
  };

  if (isEdit && loading) return <LoadingState />;
  if (isEdit && loadError) return <ErrorState message={loadError} />;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link
        to={isEdit ? `/vehicles/${id}` : "/vehicles"}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Back
      </Link>

      <PageHeader title={isEdit ? "Edit vehicle" : "New vehicle"} />

      <Card>
        <CardContent className="pt-5">
          <form onSubmit={onSubmit} className="space-y-4">
            {error && <Alert>{error}</Alert>}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="plate">Plate</Label>
                <Input
                  id="plate"
                  required
                  value={form.plate}
                  onChange={(event) => set("plate", event.target.value)}
                  placeholder="AA-00-BB"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="year">Year</Label>
                <Input
                  id="year"
                  type="number"
                  required
                  min={1900}
                  max={2100}
                  value={form.year}
                  onChange={(event) => set("year", Number(event.target.value))}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="brand">Brand</Label>
                <Input
                  id="brand"
                  required
                  value={form.brand}
                  onChange={(event) => set("brand", event.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="model">Model</Label>
                <Input
                  id="model"
                  required
                  value={form.model}
                  onChange={(event) => set("model", event.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="color">Colour</Label>
                <Input
                  id="color"
                  value={form.color}
                  onChange={(event) => set("color", event.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="fuel_type">Fuel type</Label>
                <Select
                  id="fuel_type"
                  value={form.fuel_type}
                  onChange={(event) => set("fuel_type", event.target.value)}
                >
                  {FUEL_TYPES.map((value) => (
                    <option key={value} value={value}>
                      {humanize(value)}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="current_km">Odometer (km)</Label>
                <Input
                  id="current_km"
                  type="number"
                  min={0}
                  value={form.current_km}
                  onChange={(event) => set("current_km", Number(event.target.value))}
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
                    {VEHICLE_STATUSES.map((value) => (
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
                {isEdit ? "Save changes" : "Create vehicle"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
