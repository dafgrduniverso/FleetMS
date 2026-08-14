import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, FileSearch, Upload } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, ErrorState, LoadingState, Spinner } from "@/components/ui/feedback";
import { api } from "@/lib/api";
import { useFetch } from "@/lib/useFetch";
import { cn, humanize } from "@/lib/utils";
import {
  FUEL_TYPES,
  type ContractDetail,
  type DocumentScan,
  type User,
  type Vehicle,
} from "@/lib/types";

/** How the contract's car is decided. */
type VehicleMode = "named" | "driver_choice";

const BLANK_VEHICLE = {
  plate: "",
  brand: "",
  model: "",
  vin: "",
  year: "",
  color: "",
  fuel_type: "",
};

export default function ContractForm() {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);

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
  });
  const [mode, setMode] = useState<VehicleMode>("named");
  const [car, setCar] = useState(BLANK_VEHICLE);
  const [offered, setOffered] = useState<number[]>([]);

  // The PDF that was read, kept so it can be filed against the contract.
  const [scanFile, setScanFile] = useState<File | null>(null);
  const [scan, setScan] = useState<DocumentScan | null>(null);
  const [scanning, setScanning] = useState(false);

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
    });
    setOffered(existing.offered_vehicles.map((vehicle) => vehicle.id));

    if (existing.vehicle) {
      setMode("named");
      setCar({
        plate: existing.vehicle.plate,
        brand: existing.vehicle.brand,
        model: existing.vehicle.model,
        vin: existing.vehicle.vin ?? "",
        year: existing.vehicle.year ? String(existing.vehicle.year) : "",
        color: existing.vehicle.color ?? "",
        fuel_type: existing.vehicle.fuel_type ?? "",
      });
    } else {
      setMode("driver_choice");
    }
  }, [existing]);

  const set = (key: keyof typeof form, value: string) =>
    setForm((current) => ({ ...current, [key]: value }));

  const setCarField = (key: keyof typeof BLANK_VEHICLE, value: string) =>
    setCar((current) => ({ ...current, [key]: value }));

  const toggleOffered = (vehicleId: number) =>
    setOffered((current) =>
      current.includes(vehicleId)
        ? current.filter((value) => value !== vehicleId)
        : [...current, vehicleId],
    );

  // --- reading the contract PDF ---------------------------------------------
  const readPdf = async (file: File) => {
    setScanning(true);
    setError(null);
    setScan(null);

    const body = new FormData();
    body.append("file", file);

    try {
      const result = await api.upload<DocumentScan>("/documents/contract-scan", body);
      setScan(result);
      setScanFile(file);

      if (result.found.length > 0) {
        setMode("named");
        setCar((current) => ({
          plate: result.plate ?? current.plate,
          brand: result.brand ?? current.brand,
          model: result.model ?? current.model,
          vin: result.vin ?? current.vin,
          year: result.year ? String(result.year) : current.year,
          color: current.color,
          fuel_type: result.fuel_type ?? current.fuel_type,
        }));
        setForm((current) => ({
          ...current,
          start_date: result.start_date ?? current.start_date,
          end_date: result.end_date ?? current.end_date,
        }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read that PDF.");
    } finally {
      setScanning(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);

    const named = mode === "named";
    const payload = {
      title: form.title.trim() || null,
      driver_id: Number(form.driver_id),
      start_date: form.start_date,
      end_date: form.end_date || null,
      selection_deadline: form.selection_deadline || null,
      notes: form.notes || null,
      vehicle_id: null,
      vehicle: named
        ? {
            plate: car.plate.trim(),
            brand: car.brand.trim(),
            model: car.model.trim(),
            vin: car.vin.trim() || null,
            year: car.year ? Number(car.year) : null,
            color: car.color.trim() || null,
            fuel_type: car.fuel_type || null,
          }
        : null,
      offered_vehicle_ids: named ? [] : offered,
    };

    try {
      const saved = isEdit
        ? await api.put<ContractDetail>(`/contracts/${id}`, payload)
        : await api.post<ContractDetail>("/contracts", payload);

      // File the PDF we read against the contract it describes.
      if (scanFile) {
        const body = new FormData();
        body.append("file", scanFile);
        body.append("description", "Contract document");
        try {
          await api.upload(`/contracts/${saved.id}/attachments`, body);
        } catch {
          // The contract saved; a failed upload should not lose that.
        }
      }

      navigate(`/contracts/${saved.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the contract.");
    } finally {
      setBusy(false);
    }
  };

  if (loadingVehicles || loadingPeople || (isEdit && loadingContract)) return <LoadingState />;
  if (isEdit && loadError) return <ErrorState message={loadError} />;

  const knownPlate = (vehicles ?? []).find(
    (vehicle) => vehicle.plate.toUpperCase() === car.plate.trim().toUpperCase(),
  );

  // A car already in use can't be offered, but the one this contract holds
  // must stay visible while editing.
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
          isEdit ? undefined : "Draft it here, then send the invitation from the contract page."
        }
      />

      {/* Reading the PDF first fills in most of what follows */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileSearch className="h-4 w-4" />
            Start from the contract PDF
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Upload the signed contract and the vehicle details are read out of it. Check
            them before saving — the file is attached to the contract too.
          </p>
          <input
            ref={fileRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) readPdf(file);
            }}
          />
          <Button
            type="button"
            variant="outline"
            disabled={scanning}
            onClick={() => fileRef.current?.click()}
          >
            {scanning ? <Spinner /> : <Upload className="h-4 w-4" />}
            {scanFile ? "Read a different PDF" : "Choose a PDF"}
          </Button>

          {scan && (
            <Alert tone={scan.found.length > 0 ? "success" : "error"}>{scan.message}</Alert>
          )}
          {scanFile && (
            <p className="text-xs text-muted-foreground">
              {scanFile.name} will be attached to this contract when you save.
            </p>
          )}
        </CardContent>
      </Card>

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
                The invitation to confirm the contract goes to this person's email.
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

            {/* --- the car ------------------------------------------------- */}
            <div className="space-y-3 rounded-lg border p-4">
              <Label>The car</Label>
              <div className="flex flex-wrap gap-2">
                <ModeButton
                  active={mode === "named"}
                  onClick={() => setMode("named")}
                  title="Named on the contract"
                  description="The car is written into the contract"
                />
                <ModeButton
                  active={mode === "driver_choice"}
                  onClick={() => setMode("driver_choice")}
                  title="The driver chooses"
                  description="Offer them cars already on the fleet"
                />
              </div>

              {mode === "named" ? (
                <div className="grid gap-4 pt-1 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="plate">Plate</Label>
                    <Input
                      id="plate"
                      required
                      placeholder="AA-00-BB"
                      value={car.plate}
                      onChange={(event) => setCarField("plate", event.target.value)}
                    />
                    <p className="text-xs text-muted-foreground">
                      {knownPlate
                        ? `Matches the existing profile for ${knownPlate.brand} ${knownPlate.model}.`
                        : "A profile is created for this car when you save."}
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="vin">Chassis (VIN)</Label>
                    <Input
                      id="vin"
                      maxLength={32}
                      value={car.vin}
                      onChange={(event) => setCarField("vin", event.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="brand">Brand</Label>
                    <Input
                      id="brand"
                      required
                      value={car.brand}
                      onChange={(event) => setCarField("brand", event.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="model">Model</Label>
                    <Input
                      id="model"
                      required
                      value={car.model}
                      onChange={(event) => setCarField("model", event.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="year">Year</Label>
                    <Input
                      id="year"
                      type="number"
                      min={1900}
                      max={2100}
                      placeholder="Unknown"
                      value={car.year}
                      onChange={(event) => setCarField("year", event.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="fuel_type">Fuel</Label>
                    <Select
                      id="fuel_type"
                      value={car.fuel_type}
                      onChange={(event) => setCarField("fuel_type", event.target.value)}
                    >
                      <option value="">Unknown</option>
                      {FUEL_TYPES.map((value) => (
                        <option key={value} value={value}>
                          {humanize(value)}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="color">Colour</Label>
                    <Input
                      id="color"
                      value={car.color}
                      onChange={(event) => setCarField("color", event.target.value)}
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-2 pt-1">
                  <p className="text-xs text-muted-foreground">
                    Tick the cars this person may choose from. Leave everything unticked to
                    offer whatever is available at the time.
                  </p>
                  {selectable.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No profiles exist yet — they appear once a contract names a car.
                    </p>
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
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="notes">Notes</Label>
              <Textarea
                id="notes"
                value={form.notes}
                onChange={(event) => set("notes", event.target.value)}
              />
              <p className="text-xs text-muted-foreground">Included in the invitation email.</p>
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

function ModeButton({
  active,
  onClick,
  title,
  description,
}: {
  active: boolean;
  onClick: () => void;
  title: string;
  description: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "flex-1 rounded-md border px-3 py-2 text-left transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active ? "border-foreground bg-accent" : "hover:bg-accent/50",
      )}
    >
      <span className="block text-sm font-medium">{title}</span>
      <span className="block text-xs text-muted-foreground">{description}</span>
    </button>
  );
}
