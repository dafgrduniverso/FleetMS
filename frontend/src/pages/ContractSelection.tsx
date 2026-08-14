/**
 * The page behind the link in the invitation email.
 *
 * It is deliberately outside the signed-in layout: the driver may not have
 * used Fleet MS before, and the token in the URL is what authorises them
 * to answer this one contract.
 */

import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { CarFront, CheckCircle2, Fuel, Gauge } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, ErrorState, LoadingState, Spinner } from "@/components/ui/feedback";
import { api } from "@/lib/api";
import { cn, formatDate, formatKm, humanize } from "@/lib/utils";
import type { ContractOffer, OfferVehicle } from "@/lib/types";

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium">{value}</span>
    </div>
  );
}

function VehicleCard({
  vehicle,
  selected,
  onSelect,
}: {
  vehicle: OfferVehicle;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "flex w-full items-start gap-3 rounded-lg border p-4 text-left transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        selected ? "border-foreground bg-accent" : "hover:bg-accent/50",
      )}
    >
      <div className="rounded-md bg-muted p-2">
        <CarFront className="h-5 w-5 text-muted-foreground" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-medium">
          {vehicle.brand} {vehicle.model}
        </p>
        <p className="text-sm text-muted-foreground">
          {[vehicle.plate, vehicle.year, vehicle.color].filter(Boolean).join(" · ")}
        </p>
        <p className="mt-1 flex items-center gap-3 text-xs text-muted-foreground">
          {vehicle.fuel_type && (
            <span className="inline-flex items-center gap-1">
              <Fuel className="h-3 w-3" />
              {humanize(vehicle.fuel_type)}
            </span>
          )}
          <span className="inline-flex items-center gap-1">
            <Gauge className="h-3 w-3" />
            {formatKm(vehicle.current_km)}
          </span>
        </p>
      </div>
      {selected && <CheckCircle2 className="h-5 w-5 shrink-0" />}
    </button>
  );
}

export default function ContractSelection() {
  const { token } = useParams<{ token: string }>();

  const [offer, setOffer] = useState<ContractOffer | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [choice, setChoice] = useState<number | null>(null);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<"chosen" | "declined" | null>(null);
  const [declining, setDeclining] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get<ContractOffer>(`/contracts/selection/${token}`)
      .then((result) => {
        if (cancelled) return;
        setOffer(result);
        setChoice(result.selected_vehicle_id);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : "This link is not valid.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const confirm = async () => {
    if (!choice) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await api.post<ContractOffer>(`/contracts/selection/${token}`, {
        vehicle_id: choice,
        comment: comment.trim() || null,
      });
      setOffer(updated);
      setDone("chosen");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save your choice.");
    } finally {
      setBusy(false);
    }
  };

  const decline = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post<ContractOffer>(`/contracts/selection/${token}/decline`, {
        reason: comment.trim() || null,
      });
      setDone("declined");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send your reply.");
    } finally {
      setBusy(false);
    }
  };

  const shell = (children: React.ReactNode) => (
    <div className="flex min-h-full items-center justify-center p-4 py-10">
      <div className="w-full max-w-2xl space-y-6">
        <div className="flex items-center gap-2 font-semibold tracking-tight">
          <CarFront className="h-5 w-5" />
          Fleet MS
        </div>
        {children}
      </div>
    </div>
  );

  if (loading) return shell(<LoadingState label="Loading your contract…" />);

  if (loadError || !offer) {
    return shell(
      <Card>
        <CardContent className="p-6">
          <ErrorState message={loadError ?? "This link is not valid."} />
          <p className="text-center text-sm text-muted-foreground">
            Links expire once the contract has been answered. Ask the fleet team for a new one.
          </p>
        </CardContent>
      </Card>,
    );
  }

  if (done) {
    return shell(
      <Card>
        <CardContent className="flex flex-col items-center gap-3 p-10 text-center">
          <CheckCircle2 className="h-10 w-10 text-emerald-600 dark:text-emerald-400" />
          <p className="text-lg font-semibold">
            {done === "chosen" ? "Thank you — your choice is in" : "Your reply has been sent"}
          </p>
          <p className="max-w-sm text-sm text-muted-foreground">
            {done === "chosen"
              ? "The fleet team will confirm your vehicle shortly. You'll get an email as soon as it's approved."
              : "The fleet team has been told you declined this contract."}
          </p>
        </CardContent>
      </Card>,
    );
  }

  return shell(
    <>
      <Card>
        <CardHeader>
          <CardTitle>{offer.title || `Contract #${offer.contract_id}`}</CardTitle>
          <p className="text-sm text-muted-foreground">
            Hello {offer.driver_name}, please choose the vehicle for this contract.
          </p>
        </CardHeader>
        <CardContent className="divide-y">
          <Row label="Reference" value={`#${offer.contract_id}`} />
          <Row label="Starts" value={formatDate(offer.start_date)} />
          <Row label="Ends" value={offer.end_date ? formatDate(offer.end_date) : "Open-ended"} />
          {offer.selection_deadline && (
            <Row label="Reply by" value={formatDate(offer.selection_deadline)} />
          )}
          {offer.requested_by && <Row label="Requested by" value={offer.requested_by} />}
          {offer.notes && (
            <div className="py-2">
              <p className="text-sm text-muted-foreground">Notes</p>
              <p className="mt-1 whitespace-pre-line text-sm">{offer.notes}</p>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Choose your vehicle</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && <Alert>{error}</Alert>}

          {offer.vehicles.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No vehicles are free at the moment. The fleet team will be in touch.
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {offer.vehicles.map((vehicle) => (
                <VehicleCard
                  key={vehicle.id}
                  vehicle={vehicle}
                  selected={choice === vehicle.id}
                  onSelect={() => setChoice(vehicle.id)}
                />
              ))}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="comment">{declining ? "Reason" : "Anything to add?"}</Label>
            <Textarea
              id="comment"
              placeholder={
                declining ? "Why are you declining?" : "Optional — questions or preferences."
              }
              value={comment}
              onChange={(event) => setComment(event.target.value)}
            />
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            {declining ? (
              <>
                <Button variant="outline" onClick={() => setDeclining(false)} disabled={busy}>
                  Back
                </Button>
                <Button variant="destructive" onClick={decline} disabled={busy}>
                  {busy && <Spinner />}
                  Confirm decline
                </Button>
              </>
            ) : (
              <>
                <Button variant="ghost" onClick={() => setDeclining(true)} disabled={busy}>
                  I don't need a vehicle
                </Button>
                <Button onClick={confirm} disabled={busy || !choice}>
                  {busy && <Spinner />}
                  Confirm my choice
                </Button>
              </>
            )}
          </div>
        </CardContent>
      </Card>
    </>,
  );
}
