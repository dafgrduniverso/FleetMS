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
import { cn } from "@/lib/utils";
import type { ContractDetail, User, Vehicle } from "@/lib/types";

export default function ContractForm() {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();

  const { data: vehicles, loading: loadingVehicles } = useFetch<Vehicle[]>("/vehicles");
  const { data: people, loading: loadingPeople } = useFetch<User[]>("/users/assignable");
  const { data: existing, loading: loadingContract, error: loadError } = useFetch<ContractDetail>(
    isEdit ? `/contracts/${id}` : null,
  );

  const [form, setForm] = useState({
    title: "",
    driver_id: "",
    start_date: new Date().toISOString().slice(0, 10),
    end_date: "",
    selection_deadline: "",
    notes: "",
    vehicle_id: "",
  });
  const [offered, setOffered] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!existing) return;
    setForm({
      title: existing.title ?? "",
      driver_id: String(existing.driver_id),
      start_date: existing.start_date,
      end_date: existing.end_date ?? "",
      selection_deadline: existing.selection_deadline ?? "",
      notes: existing.notes ?? "",
      vehicle_id: existing.vehicle_id ? String(existing.vehicle_id) : "",
    });
    setOffered(existing.offered_vehicles.map((vehicle) => vehicle.id));
  }, [existing]);

  const set = (key: keyof typeof form, value: string) =>
    setForm((current) => ({ ...current, [key]: value }));

  const toggleOffered = (vehicleId: number) =>
    setOffered((current) =>
      current.includes(vehicleId)
        ? current.filter((value) => value !== vehicleId)
        : [...current, vehicleId],
    );

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);

    const payload = {
      title: form.title.trim() || null,
      driver_id: Number(form.driver_id),
      start_date: form.start_date,
      end_date: form.end_date || null,
      selection_deadline: form.selection_deadline || null,
      notes: form.notes || null,
      vehicle_id: form.vehicle_id ? Number(form.vehicle_id) : null,
      offered_vehicle_ids: offered,
    };

    try {
      const saved = isEdit
        ? await api.put<ContractDetail>(`/contracts/${id}`, payload)
        : await api.post<ContractDetail>("/contracts", payload);
      navigate(`/contracts/${saved.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the contract.");
    } finally {
      setBusy(false);
    }
  };

  if (loadingVehicles || loadingPeople || (isEdit && loadingContract)) return <LoadingState />;
  if (isEdit && loadError) return <ErrorState message={loadError} />;

  // A car already in use can't be shortlisted, but the one this contract
  // already holds must stay visible while editing.
  const selectable = (vehicles ?? []).filter(
    (vehicle) =>
      vehicle.status === "AVAILABLE" ||
      vehicle.id === existing?.vehicle_id ||
      offered.includes(vehicle.id),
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

      <PageHeader
        title={isEdit ? "Edit contract" : "New contract"}
        description={
          isEdit
            ? undefined
            : "Draft it here, then send the invitation from the contract page."
        }
      />

      <Card>
        <CardContent className="pt-5">
          <form onSubmit={onSubmit} className="space-y-4">
            {error && <Alert>{error}</Alert>}

            <div className="space-y-1.5">
              <Label htmlFor="title">Title</Label>
              <Input
                id="title"
                maxLength={120}
                placeholder="Sales team car — Lisbon"
                value={form.title}
                onChange={(event) => set("title", event.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Shown in the invitation email. Optional.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="driver_id">Assign to</Label>
              <Select
                id="driver_id"
                required
                value={form.driver_id}
                onChange={(event) => set("driver_id", event.target.value)}
              >
                <option value="">Select a user…</option>
                {(people ?? []).map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name} · {person.email}
                  </option>
                ))}
              </Select>
              <p className="text-xs text-muted-foreground">
                The invitation to choose a vehicle goes to this person's email.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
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

              <div className="space-y-1.5">
                <Label htmlFor="selection_deadline">Reply by</Label>
                <Input
                  id="selection_deadline"
                  type="date"
                  value={form.selection_deadline}
                  onChange={(event) => set("selection_deadline", event.target.value)}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label>Vehicles on offer</Label>
              <p className="text-xs text-muted-foreground">
                Tick the cars this person may choose from. Leave everything unticked
                to offer whatever is available at the time.
              </p>
              {selectable.length === 0 ? (
                <p className="text-sm text-muted-foreground">No vehicles are available.</p>
              ) : (
                <div className="max-h-64 space-y-1 overflow-y-auto rounded-md border p-2">
                  {selectable.map((vehicle) => (
                    <label
                      key={vehicle.id}
                      className={cn(
                        "flex cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 text-sm",
                        "hover:bg-accent hover:text-accent-foreground",
                      )}
                    >
                      <input
                        type="checkbox"
                        className="h-4 w-4 rounded border-input"
                        checked={offered.includes(vehicle.id)}
                        onChange={() => toggleOffered(vehicle.id)}
                      />
                      <span className="font-medium">
                        {vehicle.brand} {vehicle.model}
                      </span>
                      <span className="text-muted-foreground">{vehicle.plate}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="vehicle_id">Assign a vehicle directly</Label>
              <Select
                id="vehicle_id"
                value={form.vehicle_id}
                onChange={(event) => set("vehicle_id", event.target.value)}
              >
                <option value="">Let the driver choose</option>
                {selectable.map((vehicle) => (
                  <option key={vehicle.id} value={vehicle.id}>
                    {vehicle.brand} {vehicle.model} · {vehicle.plate}
                  </option>
                ))}
              </Select>
              <p className="text-xs text-muted-foreground">
                Only for contracts that skip the email — you can approve one of these
                straight away.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="notes">Notes</Label>
              <Textarea
                id="notes"
                value={form.notes}
                onChange={(event) => set("notes", event.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Included in the invitation email.
              </p>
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
