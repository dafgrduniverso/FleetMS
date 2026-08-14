import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Eye,
  FileText,
  Flag,
  Mail,
  MailX,
  Paperclip,
  Pencil,
  Send,
  Trash2,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ContractStatusBadge } from "@/components/StatusBadge";
import { Button, buttonStyles } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, ErrorState, LoadingState, Spinner } from "@/components/ui/feedback";
import { useAuth } from "@/context/AuthContext";
import { api, fileUrl } from "@/lib/api";
import { useFetch } from "@/lib/useFetch";
import { formatBytes, formatDate, formatDateTime } from "@/lib/utils";
import {
  CLOSED_CONTRACT_STATUSES,
  type ContractDetail as Contract,
  type ContractEvent,
  type InvitationResult,
  type OfferVehicle,
} from "@/lib/types";

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{value}</dd>
    </div>
  );
}

function vehicleLabel(vehicle: OfferVehicle) {
  return `${vehicle.brand} ${vehicle.model} · ${vehicle.plate}`;
}

// ---------------------------------------------------------------------------
// What happens next, in one sentence
// ---------------------------------------------------------------------------

const NEXT_STEP: Record<Contract["status"], string> = {
  DRAFT: "Send the invitation to start the process.",
  AWAITING_SELECTION: "Waiting for the driver to choose a vehicle.",
  PENDING_APPROVAL: "A vehicle has been chosen and needs approval.",
  ACTIVE: "The contract is running and the vehicle is assigned.",
  EXPIRED: "The contract has ended and the vehicle was handed back.",
  DECLINED: "The driver declined this contract.",
  CANCELLED: "This contract was cancelled.",
};

// ---------------------------------------------------------------------------
// Timeline
// ---------------------------------------------------------------------------

const EVENT_ICONS: Record<ContractEvent["event_type"], typeof Mail> = {
  CREATED: FileText,
  UPDATED: Pencil,
  INVITATION_SENT: Mail,
  INVITATION_FAILED: MailX,
  OFFER_VIEWED: Eye,
  VEHICLE_SELECTED: Check,
  APPROVED: CheckCircle2,
  REJECTED: Undo2,
  DECLINED: X,
  CANCELLED: Ban,
  COMPLETED: Flag,
  ATTACHMENT_ADDED: Paperclip,
  ATTACHMENT_REMOVED: Trash2,
  NOTE: FileText,
};

function Timeline({ events }: { events: ContractEvent[] }) {
  if (events.length === 0) {
    return <p className="px-5 pb-5 text-sm text-muted-foreground">Nothing has happened yet.</p>;
  }

  return (
    <ol className="space-y-0 px-5 pb-5">
      {[...events].reverse().map((event, index, all) => {
        const Icon = EVENT_ICONS[event.event_type] ?? FileText;
        const isLast = index === all.length - 1;
        return (
          <li key={event.id} className="relative flex gap-3 pb-5 last:pb-0">
            {!isLast && (
              <span className="absolute left-[15px] top-8 h-full w-px bg-border" aria-hidden="true" />
            )}
            <span className="relative z-10 mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border bg-card">
              <Icon className="h-4 w-4 text-muted-foreground" />
            </span>
            <div className="min-w-0 flex-1 pt-1">
              <p className="text-sm">{event.message}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {formatDateTime(event.created_at)}
                {event.actor_label ? ` · ${event.actor_label}` : ""}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

// ---------------------------------------------------------------------------
// Attachments
// ---------------------------------------------------------------------------

function Attachments({
  contract,
  canEdit,
  onChange,
}: {
  contract: Contract;
  canEdit: boolean;
  onChange: () => void;
}) {
  const { user } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const upload = async (file: File) => {
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.append("file", file);
    if (description.trim()) form.append("description", description.trim());

    try {
      await api.upload(`/contracts/${contract.id}/attachments`, form);
      setDescription("");
      if (inputRef.current) inputRef.current.value = "";
      onChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (attachmentId: number) => {
    setError(null);
    try {
      await api.delete(`/contracts/${contract.id}/attachments/${attachmentId}`);
      onChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove the file.");
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Paperclip className="h-4 w-4" />
          Documents
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <Alert>{error}</Alert>}

        {contract.attachments.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No documents yet — the signed contract, insurance and handover notes belong here.
          </p>
        ) : (
          <ul className="divide-y rounded-md border">
            {contract.attachments.map((attachment) => {
              const mayRemove =
                user?.role === "ADMIN" ||
                user?.role === "FLEET_MANAGER" ||
                attachment.uploaded_by?.id === user?.id;
              return (
                <li key={attachment.id} className="flex items-center gap-3 p-3">
                  <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{attachment.filename}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {formatBytes(attachment.size_bytes)} · {formatDateTime(attachment.uploaded_at)}
                      {attachment.uploaded_by ? ` · ${attachment.uploaded_by.name}` : ""}
                      {attachment.description ? ` · ${attachment.description}` : ""}
                    </p>
                  </div>
                  <a
                    className={buttonStyles({ variant: "ghost", size: "icon" })}
                    href={fileUrl(`/contracts/${contract.id}/attachments/${attachment.id}`)}
                    aria-label={`Download ${attachment.filename}`}
                  >
                    <Download className="h-4 w-4" />
                  </a>
                  {mayRemove && (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove ${attachment.filename}`}
                      onClick={() => remove(attachment.id)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {canEdit && (
          <div className="space-y-2 border-t pt-4">
            <Label htmlFor="attachment-note">Add a document</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                id="attachment-note"
                className="w-56"
                placeholder="Description (optional)"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
              />
              <input
                ref={inputRef}
                type="file"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) upload(file);
                }}
              />
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => inputRef.current?.click()}
              >
                {busy ? <Spinner /> : <Upload className="h-4 w-4" />}
                Choose file
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              PDF, images, Office documents and archives, up to 10 MB each.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Send the invitation
// ---------------------------------------------------------------------------

function InvitationDialog({
  contract,
  open,
  onClose,
  onSent,
}: {
  contract: Contract;
  open: boolean;
  onClose: () => void;
  onSent: () => void;
}) {
  const [message, setMessage] = useState("");
  const [deadline, setDeadline] = useState(contract.selection_deadline ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<InvitationResult | null>(null);
  const [copied, setCopied] = useState(false);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const sent = await api.post<InvitationResult>(`/contracts/${contract.id}/invitation`, {
        message: message.trim() || null,
        selection_deadline: deadline || null,
        expires_in_days: 14,
      });
      setResult(sent);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the invitation.");
    } finally {
      setBusy(false);
    }
  };

  // The page refreshes only once this closes: reloading it earlier would
  // tear the dialog down and take the link shown below with it.
  const close = () => {
    const sent = Boolean(result);
    setResult(null);
    setError(null);
    setCopied(false);
    onClose();
    if (sent) onSent();
  };

  if (result) {
    return (
      <Dialog
        open={open}
        onClose={close}
        title={result.email_delivered ? "Invitation sent" : "Invitation prepared"}
        description={
          result.email_delivered
            ? `${contract.driver?.email} has been asked to choose a vehicle.`
            : "Email is not configured on this server, so nothing was delivered. Send this link to the driver yourself."
        }
        footer={<Button onClick={close}>Done</Button>}
      >
        <div className="space-y-2">
          <Label htmlFor="selection-link">Selection link</Label>
          <div className="flex gap-2">
            <Input id="selection-link" readOnly value={result.selection_link} />
            <Button
              variant="outline"
              size="icon"
              aria-label="Copy link"
              onClick={() => {
                navigator.clipboard?.writeText(result.selection_link);
                setCopied(true);
              }}
            >
              <Copy className="h-4 w-4" />
            </Button>
          </div>
          {copied && <p className="text-xs text-muted-foreground">Copied.</p>}
          {!result.email_delivered && (
            <p className="text-xs text-muted-foreground">{result.email_detail}</p>
          )}
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Send the invitation"
      description={`${contract.driver?.name} (${contract.driver?.email}) will be emailed the contract details and a personal link to choose a vehicle.`}
      footer={
        <>
          <Button variant="outline" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={send} disabled={busy}>
            {busy && <Spinner />}
            Send
          </Button>
        </>
      }
    >
      <form onSubmit={send} className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <div className="space-y-1.5">
          <Label htmlFor="invitation-deadline">Reply by</Label>
          <Input
            id="invitation-deadline"
            type="date"
            value={deadline}
            onChange={(event) => setDeadline(event.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="invitation-message">Message</Label>
          <Textarea
            id="invitation-message"
            placeholder="Anything the driver should know before choosing."
            value={message}
            onChange={(event) => setMessage(event.target.value)}
          />
        </div>
        {contract.invitation_sent_at && (
          <p className="text-xs text-muted-foreground">
            Last sent {formatDateTime(contract.invitation_sent_at)}. Sending again replaces the
            previous link.
          </p>
        )}
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Approve or reject the driver's choice
// ---------------------------------------------------------------------------

function DecisionDialog({
  contract,
  approve,
  open,
  onClose,
  onDone,
}: {
  contract: Contract;
  approve: boolean;
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/contracts/${contract.id}/decision`, {
        approve,
        comment: comment.trim() || null,
      });
      setComment("");
      onDone();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the decision.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={busy ? () => {} : onClose}
      title={approve ? "Approve this contract?" : "Reject this choice?"}
      description={
        approve
          ? `${contract.vehicle ? `${contract.vehicle.brand} ${contract.vehicle.model} (${contract.vehicle.plate})` : "The vehicle"} will be marked in use and the contract becomes active.`
          : "The driver will be asked to choose again using the same link."
      }
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant={approve ? "default" : "destructive"} onClick={submit} disabled={busy}>
            {busy && <Spinner />}
            {approve ? "Approve" : "Reject"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {error && <Alert>{error}</Alert>}
        <div className="space-y-1.5">
          <Label htmlFor="decision-comment">Comment</Label>
          <Textarea
            id="decision-comment"
            placeholder={approve ? "Optional" : "Why is this being rejected?"}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
          />
          <p className="text-xs text-muted-foreground">Included in the email to the driver.</p>
        </div>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Choose a vehicle while signed in
// ---------------------------------------------------------------------------

function ChooseVehicleDialog({
  contract,
  open,
  onClose,
  onDone,
}: {
  contract: Contract;
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const { data: options, loading } = useFetch<OfferVehicle[]>(
    open ? `/contracts/${contract.id}/options` : null,
  );
  const [vehicleId, setVehicleId] = useState("");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/contracts/${contract.id}/selection`, {
        vehicle_id: Number(vehicleId),
        comment: comment.trim() || null,
      });
      onDone();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the choice.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Choose a vehicle"
      description="Your choice goes to the fleet team for approval."
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy || !vehicleId}>
            {busy && <Spinner />}
            Confirm choice
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {error && <Alert>{error}</Alert>}
        {loading ? (
          <LoadingState />
        ) : (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="choice">Vehicle</Label>
              <Select
                id="choice"
                value={vehicleId}
                onChange={(event) => setVehicleId(event.target.value)}
              >
                <option value="">Select a vehicle…</option>
                {(options ?? []).map((vehicle) => (
                  <option key={vehicle.id} value={vehicle.id}>
                    {vehicleLabel(vehicle)}
                  </option>
                ))}
              </Select>
              {options?.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  Nothing is available right now — please contact the fleet team.
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="choice-comment">Comment</Label>
              <Textarea
                id="choice-comment"
                value={comment}
                onChange={(event) => setComment(event.target.value)}
              />
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

type DialogName = "invitation" | "approve" | "reject" | "choose" | "cancel" | "close" | "delete";

export default function ContractDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, can } = useAuth();
  const [dialog, setDialog] = useState<DialogName | null>(null);

  const { data: contract, loading, error, reload } = useFetch<Contract>(`/contracts/${id}`);

  // A contract the driver has to answer opens straight onto the choice.
  const isDriver = contract?.driver_id === user?.id;
  const isManager = can("ADMIN", "FLEET_MANAGER");
  const isClosed = contract ? CLOSED_CONTRACT_STATUSES.includes(contract.status) : false;

  useEffect(() => {
    if (contract && isDriver && !isManager && contract.status === "AWAITING_SELECTION") {
      setDialog((current) => current ?? "choose");
    }
  }, [contract, isDriver, isManager]);

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!contract) return null;

  const close = () => setDialog(null);

  return (
    <div className="space-y-6">
      <Link
        to="/contracts"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to contracts
      </Link>

      <PageHeader
        title={contract.title || `Contract #${contract.id}`}
        description={
          contract.vehicle
            ? `${contract.vehicle.brand} ${contract.vehicle.model} · ${contract.vehicle.plate}`
            : "No vehicle chosen yet"
        }
        actions={
          isManager && (
            <>
              {!isClosed && (
                <Link
                  to={`/contracts/${contract.id}/edit`}
                  className={buttonStyles({ variant: "outline" })}
                >
                  <Pencil className="h-4 w-4" />
                  Edit
                </Link>
              )}
              {can("ADMIN") && (
                <Button variant="destructive" onClick={() => setDialog("delete")}>
                  <Trash2 className="h-4 w-4" />
                  Delete
                </Button>
              )}
            </>
          )
        }
      />

      {/* Where the contract stands, and the one thing to do about it */}
      <Card>
        <CardContent className="flex flex-wrap items-center gap-x-4 gap-y-3 p-5">
          <ContractStatusBadge status={contract.status} />
          <p className="text-sm text-muted-foreground">{NEXT_STEP[contract.status]}</p>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            {isManager && contract.status === "DRAFT" && (
              <Button onClick={() => setDialog("invitation")}>
                <Send className="h-4 w-4" />
                Send invitation
              </Button>
            )}
            {isManager && contract.status === "AWAITING_SELECTION" && (
              <Button variant="outline" onClick={() => setDialog("invitation")}>
                <Mail className="h-4 w-4" />
                Resend invitation
              </Button>
            )}
            {isDriver && contract.status === "AWAITING_SELECTION" && (
              <Button onClick={() => setDialog("choose")}>
                <Check className="h-4 w-4" />
                Choose a vehicle
              </Button>
            )}
            {isManager && contract.status === "PENDING_APPROVAL" && (
              <>
                <Button variant="outline" onClick={() => setDialog("reject")}>
                  <Undo2 className="h-4 w-4" />
                  Reject
                </Button>
                <Button onClick={() => setDialog("approve")}>
                  <CheckCircle2 className="h-4 w-4" />
                  Approve
                </Button>
              </>
            )}
            {isManager && contract.status === "DRAFT" && contract.vehicle_id && (
              <Button variant="outline" onClick={() => setDialog("approve")}>
                <CheckCircle2 className="h-4 w-4" />
                Activate directly
              </Button>
            )}
            {isManager && contract.status === "ACTIVE" && (
              <Button variant="outline" onClick={() => setDialog("close")}>
                <Flag className="h-4 w-4" />
                Close contract
              </Button>
            )}
            {isManager && !isClosed && (
              <Button variant="ghost" onClick={() => setDialog("cancel")}>
                <Ban className="h-4 w-4" />
                Cancel
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="grid gap-5 p-5 sm:grid-cols-3">
          <Detail
            label="Vehicle"
            value={
              contract.vehicle ? (
                <Link
                  to={`/vehicles/${contract.vehicle.id}`}
                  className="underline-offset-4 hover:underline"
                >
                  {contract.vehicle.brand} {contract.vehicle.model}
                </Link>
              ) : (
                "Not chosen yet"
              )
            }
          />
          <Detail
            label="Driver"
            value={
              contract.driver ? `${contract.driver.name} · ${contract.driver.email}` : "—"
            }
          />
          <Detail label="Created by" value={contract.created_by?.name ?? "—"} />
          <Detail label="Start date" value={formatDate(contract.start_date)} />
          <Detail label="End date" value={formatDate(contract.end_date)} />
          <Detail label="Reply by" value={formatDate(contract.selection_deadline)} />
          <Detail label="Invitation sent" value={formatDateTime(contract.invitation_sent_at)} />
          <Detail label="Vehicle chosen" value={formatDateTime(contract.selected_at)} />
          <Detail
            label="Decision"
            value={
              contract.decided_at
                ? `${formatDateTime(contract.decided_at)}${contract.decided_by ? ` · ${contract.decided_by.name}` : ""}`
                : "—"
            }
          />
          {contract.offered_vehicles.length > 0 && (
            <div className="sm:col-span-3">
              <Detail
                label="Vehicles on offer"
                value={
                  <span className="font-normal">
                    {contract.offered_vehicles.map((vehicle) => vehicleLabel(vehicle)).join(" · ")}
                  </span>
                }
              />
            </div>
          )}
          {contract.decision_comment && (
            <div className="sm:col-span-3">
              <Detail
                label="Decision comment"
                value={<span className="font-normal">{contract.decision_comment}</span>}
              />
            </div>
          )}
          {contract.notes && (
            <div className="sm:col-span-3">
              <Detail label="Notes" value={<span className="font-normal">{contract.notes}</span>} />
            </div>
          )}
        </CardContent>
      </Card>

      <Attachments
        contract={contract}
        canEdit={isManager || isDriver}
        onChange={reload}
      />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Clock className="h-4 w-4" />
            History
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Timeline events={contract.events} />
        </CardContent>
      </Card>

      <InvitationDialog
        contract={contract}
        open={dialog === "invitation"}
        onClose={close}
        onSent={reload}
      />
      <DecisionDialog
        contract={contract}
        approve={dialog === "approve"}
        open={dialog === "approve" || dialog === "reject"}
        onClose={close}
        onDone={reload}
      />
      <ChooseVehicleDialog
        contract={contract}
        open={dialog === "choose"}
        onClose={close}
        onDone={reload}
      />

      <ConfirmDialog
        open={dialog === "cancel"}
        title="Cancel this contract?"
        description="Any assigned vehicle is handed back and the selection link stops working."
        confirmLabel="Cancel contract"
        onConfirm={async () => {
          await api.post(`/contracts/${contract.id}/cancel`, { reason: null });
          reload();
        }}
        onClose={close}
      />
      <ConfirmDialog
        open={dialog === "close"}
        title="Close this contract?"
        description="It will be marked expired and the vehicle becomes available again."
        confirmLabel="Close contract"
        onConfirm={async () => {
          await api.post(`/contracts/${contract.id}/close`, { reason: null });
          reload();
        }}
        onClose={close}
      />
      <ConfirmDialog
        open={dialog === "delete"}
        title="Delete this contract?"
        description="Its history and documents go with it, and any assigned vehicle is marked available. This cannot be undone."
        onConfirm={async () => {
          await api.delete(`/contracts/${contract.id}`);
          navigate("/contracts");
        }}
        onClose={close}
      />
    </div>
  );
}
