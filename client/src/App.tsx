import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fileToBase64 } from "./shims";
import { Ic } from "./icons";
import { actionFields } from "./shims";
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";
const heroArt = "/assets/hero.webp";
const adireArt = "/assets/adire.webp";
const tealArt = "/assets/teal.webp";

const FIELDS = actionFields<Actions>();

type Priest = ApiResponse<typeof api, "listPriests">["priests"][number];
type Client = ApiResponse<typeof api, "listClients">["clients"][number];
type Session = ApiResponse<typeof api, "listSessions">["sessions"][number];
type Payment = ApiResponse<typeof api, "listPayments">["payments"][number];
type Invoice = ApiResponse<typeof api, "listInvoices">["invoices"][number];
type TrackResult = ApiResponse<typeof api, "trackByPasscode">;

type Tab = "home" | "clients" | "sessions" | "payments" | "more";
type View =
  | { name: "main" }
  | { name: "client"; id: number }
  | { name: "invoice"; id: number }
  | { name: "workspace" }
  | { name: "workspaceItem"; id: number }
  | { name: "track" };

type Sheet =
  | { kind: "addClient" }
  | { kind: "editClient"; client: Client }
  | { kind: "nextStep"; client: Client }
  | { kind: "addSession"; clientId?: number }
  | { kind: "editSession"; session: Session }
  | { kind: "addPayment"; clientId?: number; invoiceId?: number }
  | { kind: "addCharge"; clientId?: number }
  | { kind: "createInvoice"; client: Client }
  | { kind: "settings" }
  | { kind: "addPriest" }
  | { kind: "editPriest"; priest: Priest }
  | { kind: "deleteClient"; client: Client }
  | { kind: "pin"; priest: Priest }
  | null;

const MEJI = [
  "Èjì Ogbè",
  "Òyèkú Méjì",
  "Ìwòrì Méjì",
  "Òdí Méjì",
  "Ìrosùn Méjì",
  "Òwónrín Méjì",
  "Òbàrà Méjì",
  "Òkànràn Méjì",
  "Ògúndá Méjì",
  "Òsá Méjì",
  "Ìká Méjì",
  "Òtúrúpòn Méjì",
  "Òtúrá Méjì",
  "Ìretè Méjì",
  "Òsé Méjì",
  "Òfún Méjì",
];

const SESSION_KINDS = ["Idafa", "Ebó", "Follow-up", "Work (Iṣẹ́)", "Consultation", "Other"];
const PAYMENT_METHODS = ["Transfer", "Cash", "Card", "POS", "Other"];

function todayStr(): string {
  const d = new Date();
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function fmtDate(value: string): string {
  if (!value) return "";
  const d = new Date(`${value}T00:00:00`);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function fmtMoney(n: number): string {
  return `₦${n.toLocaleString()}`;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("");
}

function whatsappHref(raw: string): string {
  const v = raw.trim();
  if (!v) return "";
  if (v.startsWith("http")) return v;
  const digits = v.replace(/[^\d]/g, "");
  return digits ? `https://wa.me/${digits}` : v;
}

function dueLabel(dateStr: string): { text: string; overdue: boolean } {
  if (!dateStr) return { text: "No date set", overdue: false };
  const today = todayStr();
  if (dateStr < today) return { text: `Overdue · ${fmtDate(dateStr)}`, overdue: true };
  if (dateStr === today) return { text: "Due today", overdue: false };
  return { text: fmtDate(dateStr), overdue: false };
}

function useCountUp(target: number, duration = 900): number {
  const [value, setValue] = useState(0);
  const prev = useRef(0);
  useEffect(() => {
    const from = prev.current;
    prev.current = target;
    if (from === target) {
      setValue(target);
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setValue(target);
      return;
    }
    let raf = 0;
    let startTs: number | null = null;
    const tick = (now: number) => {
      if (startTs === null) startTs = now;
      const t = Math.min(1, Math.max(0, (now - startTs) / duration));
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(Math.round(from + (target - from) * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return value;
}

/* ---------------- small pieces ---------------- */

function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden="true" />;
}

function ListSkeleton() {
  return (
    <div className="space-y-3 px-4 pt-4" aria-label="Loading">
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-16 w-full" />
    </div>
  );
}

function Avatar({ name, size = "md" }: { name: string; size?: "md" | "lg" }) {
  const cls =
    size === "lg"
      ? "h-16 w-16 text-xl rounded-3xl"
      : "h-11 w-11 text-sm rounded-2xl";
  return (
    <div
      className={`flex shrink-0 items-center justify-center bg-[var(--accent)] font-display text-[var(--gold-soft)] ${cls}`}
      aria-hidden="true"
    >
      {initials(name) || "?"}
    </div>
  );
}

function Chip({ children, tone = "gold" }: { children: ReactNode; tone?: "gold" | "green" | "dim" }) {
  const tones: Record<string, string> = {
    gold: "bg-[var(--gold-soft)] text-[var(--terra)]",
    green: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
    dim: "bg-[var(--surface-2)] text-[var(--dim)]",
  };
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${tones[tone]}`}>
      {children}
    </span>
  );
}

/* The Ọmọ Awo mark: indigo adire with dawn gold letters, set in the Yoruba
   serif so the tone marks sit exactly as the Babalawo wrote them. A plain
   client carries no badge at all. */
function OmoAwoBadge() {
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent)] px-2.5 py-1 shadow-sm"
      style={{ color: "var(--gold-soft)" }}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-[var(--gold)]" aria-hidden="true" />
      <span className="font-yoruba text-[13px] font-semibold leading-none">Ọmọ Awo</span>
    </span>
  );
}

function statusChip(status: string) {
  if (status === "active") return <Chip tone="green">Active</Chip>;
  if (status === "completed") return <Chip tone="gold">Completed</Chip>;
  return <Chip tone="dim">Archived</Chip>;
}

function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2.5 mt-6 flex items-center justify-between px-4">
      <h2 className="font-display text-[17px] text-[var(--text)]">{children}</h2>
      {action}
    </div>
  );
}

function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: ReactNode;
  title: string;
  body: string;
  action?: ReactNode;
}) {
  return (
    <div className="fade-in mx-4 mt-6 flex flex-col items-center rounded-3xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-10 text-center">
      <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--gold-soft)] text-[var(--terra)]">
        {icon}
      </div>
      <p className="font-display text-base text-[var(--text)]">{title}</p>
      <p className="mt-1 max-w-[260px] text-sm leading-relaxed text-[var(--dim)]">{body}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

function PrimaryButton({
  children,
  onClick,
  disabled,
  ariaLabel,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onClick}
      className="flex min-h-11 items-center justify-center gap-2 rounded-full bg-[var(--brand)] px-5 py-2.5 font-display text-[15px] shadow-sm transition active:scale-[0.98] disabled:opacity-50"
      style={{ color: "#faf5ea" }}
    >
      {children}
    </button>
  );
}

function GoldButton({
  children,
  onClick,
  disabled,
  type = "button",
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  type?: "button" | "submit";
}) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[var(--gold)] px-5 font-display text-base text-[#241d12] shadow-sm transition active:scale-[0.99] disabled:opacity-50"
    >
      {children}
    </button>
  );
}

/* ---------------- bottom sheet ---------------- */

function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div className="absolute inset-0 z-40" role="dialog" aria-modal="true" aria-label={title}>
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="fade-in absolute inset-0 h-full w-full bg-black/50"
      />
      <div className="sheet-up absolute inset-x-0 bottom-0 max-h-[92%] overflow-y-auto rounded-t-[28px] bg-[var(--surface)] pb-safe shadow-2xl">
        <div className="sticky top-0 z-10 bg-[var(--surface)] px-5 pb-2 pt-3">
          <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[var(--border)]" aria-hidden="true" />
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg text-[var(--text)]">{title}</h2>
            <button
              type="button"
              aria-label="Close sheet"
              onClick={onClose}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--surface-2)] text-[var(--text)]"
            >
              <Ic name="close" size={20} />
            </button>
          </div>
        </div>
        <div className="px-5 pb-6">{children}</div>
      </div>
    </div>
  );
}

function FieldError({ message }: { message: string }) {
  if (!message) return null;
  return (
    <p className="mb-3 flex items-start gap-2 rounded-2xl bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-800 dark:bg-red-950 dark:text-red-200" role="alert">
      <Ic name="alert" size={17} className="mt-0.5 shrink-0" />
      {message}
    </p>
  );
}

function TextField({
  label,
  ...props
}: { label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = `f-${label.replace(/\s+/g, "-").toLowerCase()}`;
  return (
    <div className="mb-3.5">
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-[var(--dim)]">
        {label}
      </label>
      <input
        id={id}
        {...props}
        className="min-h-12 w-full rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 text-[var(--text)] outline-none placeholder:text-[var(--dim)] focus:border-[var(--gold)]"
      />
    </div>
  );
}

function AreaField({
  label,
  ...props
}: { label: string } & React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = `f-${label.replace(/\s+/g, "-").toLowerCase()}`;
  return (
    <div className="mb-3.5">
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-[var(--dim)]">
        {label}
      </label>
      <textarea
        id={id}
        {...props}
        className="w-full rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 text-[var(--text)] outline-none placeholder:text-[var(--dim)] focus:border-[var(--gold)]"
      />
    </div>
  );
}

function SelectField({
  label,
  children,
  ...props
}: { label: string } & React.SelectHTMLAttributes<HTMLSelectElement>) {
  const id = `f-${label.replace(/\s+/g, "-").toLowerCase()}`;
  return (
    <div className="mb-3.5">
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-[var(--dim)]">
        {label}
      </label>
      <select
        id={id}
        {...props}
        className="min-h-12 w-full appearance-none rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 text-[var(--text)] outline-none focus:border-[var(--gold)]"
      >
        {children}
      </select>
    </div>
  );
}

/* ---------------- rows ---------------- */

function ClientRow({ client, onOpen }: { client: Client; onOpen: () => void }) {
  const balance = Math.max(0, client.totalCharged - client.totalPaid);
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Open file for ${client.fullName}`}
      className="flex w-full items-center gap-3 rounded-3xl bg-[var(--surface)] p-3.5 text-left shadow-sm transition active:scale-[0.99]"
    >
      <Avatar name={client.fullName} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate font-display text-[15px] text-[var(--text)]">{client.fullName}</span>
          {client.label === "omo_awo" ? <OmoAwoBadge /> : null}
        </span>
        <span className="block truncate text-sm text-[var(--dim)]">
          {client.sessionCount} session{client.sessionCount === 1 ? "" : "s"}
          {client.location ? ` · ${client.location}` : ""}
          {balance > 0 ? ` · ${fmtMoney(balance)} balance` : ""}
        </span>
        {client.nextStep ? (
          <span className="mt-0.5 block truncate text-sm font-medium text-[var(--terra)]">
            Next: {client.nextStep}
          </span>
        ) : null}
      </span>
      {statusChip(client.status)}
    </button>
  );
}

function SessionRow({ session, onOpen }: { session: Session; onOpen?: () => void }) {
  const inner = (
    <>
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--gold-soft)] text-[var(--terra)]">
        <Ic name="sessions" size={20} />
      </div>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-display text-[15px] text-[var(--text)]">
          {session.clientName}
        </span>
        <span className="block truncate text-sm text-[var(--dim)]">
          {session.kind}
          {session.oduName ? (
            <>
              {" · "}
              <span className="font-yoruba">{session.oduName}</span>
            </>
          ) : null}
          {" · "}
          {fmtDate(session.date)}
          {session.hasVoiceNote ? (
            <>
              {" · "}
              <Ic name="microphone" size={13} /> {fmtDuration(session.voiceDurationSec)}
            </>
          ) : null}
        </span>
      </span>
      {session.shareWithClient ? (
        <span className="flex items-center gap-1 text-xs font-semibold text-[var(--green)]">
          <Ic name="eye" size={14} /> Shared
        </span>
      ) : (
        <span className="flex items-center gap-1 text-xs font-semibold text-[var(--dim)]">
          <Ic name="eyeOff" size={14} /> Private
        </span>
      )}
    </>
  );
  if (!onOpen) {
    return <div className="flex w-full items-center gap-3 rounded-3xl bg-[var(--surface)] p-3.5 shadow-sm">{inner}</div>;
  }
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Open ${session.clientName}'s file`}
      className="flex w-full items-center gap-3 rounded-3xl bg-[var(--surface)] p-3.5 text-left shadow-sm transition active:scale-[0.99]"
    >
      {inner}
    </button>
  );
}

function PaymentRow({ payment, onOpen }: { payment: Payment; onOpen?: () => void }) {
  const inner = (
    <>
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
        <Ic name="banknote" size={20} />
      </div>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-display text-[15px] text-[var(--text)]">
          {payment.clientName}
        </span>
        <span className="block truncate text-sm text-[var(--dim)]">
          {payment.purpose || payment.method} · {fmtDate(payment.date)}
        </span>
      </span>
      <span className="font-display text-[15px] text-[var(--green)]">{fmtMoney(payment.amount)}</span>
    </>
  );
  if (!onOpen) {
    return <div className="flex w-full items-center gap-3 rounded-3xl bg-[var(--surface)] p-3.5 shadow-sm">{inner}</div>;
  }
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Open ${payment.clientName}'s file`}
      className="flex w-full items-center gap-3 rounded-3xl bg-[var(--surface)] p-3.5 text-left shadow-sm transition active:scale-[0.99]"
    >
      {inner}
    </button>
  );
}

/* ---------------- voice notes and the session gallery ----------------
   One media family in the Dawn Compound Ledger language: ivory and palm
   nut surfaces, indigo adire for the temple side, dawn gold rationed to
   the record action and to progress. No native player chrome anywhere:
   the recorder, the voice player, the photo viewer and the video player
   below are all the app's own controls, drawn with the same radius,
   spacing, shadow and spring motion as the sheets and cards around them. */

type MediaItem = ApiResponse<typeof api, "listSessionMedia">["items"][number];

type VoiceState =
  | { kind: "keep" }
  | { kind: "new"; blob: Blob; url: string; durationSec: number; peaks: number[] }
  | { kind: "removed" };

type PendingMedia = {
  tempId: number;
  kind: "photo" | "video";
  blob: Blob;
  url: string;
  durationSec: number;
  status: "ready" | "saving" | "failed";
};

const MAX_MEDIA_PER_SESSION = 8;
const MAX_VIDEO_BYTES = 12500000;
const MAX_PHOTO_BYTES = 6500000;

function fmtDuration(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const FLAT_PEAKS: number[] = Array.from({ length: 48 }, (_, i) => 0.3 + 0.13 * Math.abs(Math.sin(i * 1.7)));

async function computePeaks(source: Blob, count = 48): Promise<number[]> {
  try {
    const AC = window.AudioContext;
    if (!AC) return FLAT_PEAKS;
    const ctx = new AC();
    const buf = await source.arrayBuffer();
    const audio = await ctx.decodeAudioData(buf.slice(0));
    const data = audio.getChannelData(0);
    const block = Math.max(1, Math.floor(data.length / count));
    const peaks: number[] = [];
    for (let i = 0; i < count; i++) {
      let max = 0;
      const start = i * block;
      const step = Math.max(1, Math.floor(block / 40));
      for (let j = start; j < Math.min(data.length, start + block); j += step) {
        const v = Math.abs(data[j] ?? 0);
        if (v > max) max = v;
      }
      peaks.push(Math.min(1, Math.max(0.1, max)));
    }
    void ctx.close().catch(() => undefined);
    // Normalise, the way WhatsApp and Voice Memos draw: the loudest moment
    // in the note fills the track, so even a quiet voice reads clearly.
    const loudest = Math.max(...peaks, 0.0001);
    return peaks.map((p) => Math.min(1, Math.max(0.1, p / loudest)));

  } catch {
    return FLAT_PEAKS;
  }
}

function Waveform({
  peaks,
  progress,
  onSeek,
  ariaLabel,
}: {
  peaks: number[];
  progress: number;
  onSeek?: (fraction: number) => void;
  ariaLabel: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const fractionFromX = (clientX: number): number => {
    const el = ref.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0) return 0;
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  };
  const interactive = !!onSeek;
  return (
    <div
      ref={ref}
      role={interactive ? "slider" : undefined}
      aria-label={ariaLabel}
      aria-valuemin={interactive ? 0 : undefined}
      aria-valuemax={interactive ? 100 : undefined}
      aria-valuenow={interactive ? Math.round(progress * 100) : undefined}
      tabIndex={interactive ? 0 : undefined}
      onKeyDown={
        interactive
          ? (e) => {
              if (e.key === "ArrowRight") {
                e.preventDefault();
                onSeek?.(Math.min(1, progress + 0.05));
              }
              if (e.key === "ArrowLeft") {
                e.preventDefault();
                onSeek?.(Math.max(0, progress - 0.05));
              }
            }
          : undefined
      }
      onPointerDown={
        interactive
          ? (e) => {
              dragging.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
              onSeek?.(fractionFromX(e.clientX));
            }
          : undefined
      }
      onPointerMove={
        interactive
          ? (e) => {
              if (dragging.current) onSeek?.(fractionFromX(e.clientX));
            }
          : undefined
      }
      onPointerUp={interactive ? () => (dragging.current = false) : undefined}
      onPointerCancel={interactive ? () => (dragging.current = false) : undefined}
      className={`flex h-11 min-w-0 flex-1 items-center gap-[2px] ${interactive ? "cursor-pointer touch-none" : ""}`}
    >
      {peaks.map((p, i) => {
        const filled = (i + 0.5) / peaks.length <= progress;
        return (
          <span
            key={i}
            aria-hidden="true"
            className={`min-w-[2px] flex-1 rounded-full transition-colors duration-150 ${filled ? "bg-[var(--gold)]" : ""}`}
            style={{
              height: `${Math.max(16, Math.round(p * 100))}%`,
              backgroundColor: filled ? undefined : "color-mix(in srgb, var(--dim) 32%, transparent)",
            }}
          />
        );
      })}
    </div>
  );
}

function PlayPauseButton({
  playing,
  onToggle,
  label,
  size = 48,
}: {
  playing: boolean;
  onToggle: () => void;
  label: string;
  size?: number;
}) {
  const iconSize = Math.round(size * 0.46);
  const morph =
    "absolute inset-0 flex items-center justify-center transition-all duration-300 ease-[cubic-bezier(0.22,1.3,0.36,1)]";
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={label}
      className="relative shrink-0 rounded-full bg-[var(--accent)] shadow-md transition active:scale-95"
      style={{ width: size, height: size, color: "var(--gold-soft)" }}
    >
      <span
        aria-hidden="true"
        className={morph}
        style={{
          opacity: playing ? 0 : 1,
          transform: playing ? "scale(0.4) rotate(-40deg)" : "scale(1) rotate(0deg)",
        }}
      >
        <Ic name="play" size={iconSize} />
      </span>
      <span
        aria-hidden="true"
        className={morph}
        style={{
          opacity: playing ? 1 : 0,
          transform: playing ? "scale(1) rotate(0deg)" : "scale(0.4) rotate(40deg)",
        }}
      >
        <Ic name="pause" size={iconSize} />
      </span>
    </button>
  );
}

function VoicePlayer({
  src,
  durationSec = 0,
  peaks: givenPeaks,
  peaksBlob,
  compact = false,
}: {
  src: string;
  durationSec?: number;
  peaks?: number[];
  peaksBlob?: Blob;
  compact?: boolean;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(durationSec);
  const [peaks, setPeaks] = useState<number[]>(givenPeaks ?? FLAT_PEAKS);

  useEffect(() => {
    setDuration(durationSec);
  }, [durationSec]);

  useEffect(() => {
    if (givenPeaks) {
      setPeaks(givenPeaks);
      return;
    }
    let alive = true;
    const load = async () => {
      try {
        const blob = peaksBlob ?? (await (await fetch(src)).blob());
        const p = await computePeaks(blob);
        if (alive) setPeaks(p);
      } catch {
        /* the calm flat shape stays */
      }
    };
    void load();
    return () => {
      alive = false;
    };
  }, [src, peaksBlob, givenPeaks]);

  const progress = duration > 0 ? Math.min(1, current / duration) : 0;
  const seek = (fraction: number) => {
    const a = audioRef.current;
    if (!a) return;
    const d = Number.isFinite(a.duration) && a.duration > 0 ? a.duration : duration;
    if (d > 0) {
      a.currentTime = fraction * d;
      setCurrent(fraction * d);
    }
  };
  const toggle = () => {
    const a = audioRef.current;
    if (!a) return;
    if (playing) {
      a.pause();
    } else {
      void a.play().catch(() => setPlaying(false));
    }
  };

  return (
    <div className="flex items-center gap-3">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrent(0);
        }}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          if (Number.isFinite(e.currentTarget.duration)) setDuration(e.currentTarget.duration);
        }}
        className="hidden"
      />
      <PlayPauseButton
        playing={playing}
        onToggle={toggle}
        label={playing ? "Pause voice note" : "Play voice note"}
        size={compact ? 44 : 48}
      />
      <Waveform
        peaks={peaks}
        progress={progress}
        onSeek={seek}
        ariaLabel="Voice note progress. Drag, or use the arrow keys, to move through it."
      />
      <span className="shrink-0 font-display text-sm tabular-nums text-[var(--dim)]">
        {fmtDuration(current)} <span className="opacity-60">/ {fmtDuration(duration)}</span>
      </span>
    </div>
  );
}

function MediaCardHeader({
  icon,
  title,
}: {
  icon: "microphone" | "gallery";
  title: string;
}) {
  return (
    <div className="mb-3 flex items-center gap-2.5">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent)]" style={{ color: "var(--gold-soft)" }}>
        <Ic name={icon} size={17} />
      </span>
      <span className="font-display text-[15px] text-[var(--text)]">{title}</span>
      <span className="ml-auto flex shrink-0 items-center gap-1 text-xs font-semibold text-[var(--dim)]">
        <Ic name="eyeOff" size={13} /> Private, only you
      </span>
    </div>
  );
}

function MiniAction({
  children,
  onClick,
  danger = false,
  ariaLabel,
}: {
  children: ReactNode;
  onClick: () => void;
  danger?: boolean;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      className={`flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--surface)] px-3.5 text-sm font-semibold shadow-sm transition active:scale-[0.98] ${
        danger ? "text-red-700 dark:text-red-300" : "text-[var(--terra)]"
      }`}
    >
      {children}
    </button>
  );
}

function VoiceNoteEditor({
  sessionId,
  hasExisting,
  existingDurationSec,
  value,
  onChange,
  onRecordingChange,
}: {
  sessionId?: number;
  hasExisting: boolean;
  existingDurationSec: number;
  value: VoiceState;
  onChange: (v: VoiceState) => void;
  onRecordingChange: (recording: boolean) => void;
}) {
  const existingQuery = useQuery({
    queryKey: ["sessionVoice", sessionId],
    queryFn: () => api.getSessionVoiceNote({ sessionId: sessionId ?? 0 }),
    enabled: !!sessionId && hasExisting,
  });
  const [phase, setPhase] = useState<"idle" | "recording">("idle");
  const [elapsed, setElapsed] = useState(0);
  const [samples, setSamples] = useState<number[]>([]);
  const [recError, setRecError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const timerRef = useRef<number | null>(null);
  const startRef = useRef(0);
  const discardRef = useRef(false);
  const valueRef = useRef(value);
  valueRef.current = value;

  const stopTracks = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (timerRef.current != null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
  };

  useEffect(
    () => () => {
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        discardRef.current = true;
        try {
          recorderRef.current.stop();
        } catch {
          /* already stopped */
        }
      }
      stopTracks();
    },
    [],
  );

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
  };

  const startRecording = async () => {
    setRecError("");
    setConfirmDelete(false);
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setRecError(
        "This phone cannot record voice notes in the browser. You can still save the session with written notes.",
      );
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setRecError(
        "The microphone could not be reached. It may be switched off for this app in your phone settings. You can still save the session without a voice note.",
      );
      return;
    }
    streamRef.current = stream;
    const mime =
      ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus", "audio/ogg"].find(
        (m) => MediaRecorder.isTypeSupported(m),
      ) ?? "";
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(
        stream,
        mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : { audioBitsPerSecond: 32000 },
      );
    } catch {
      stopTracks();
      setRecError("Recording could not start on this phone. You can still save the session without a voice note.");
      return;
    }
    chunksRef.current = [];
    discardRef.current = false;
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mime || "audio/webm" });
      const secs = Math.max(1, Math.round((Date.now() - startRef.current) / 1000));
      const discarded = discardRef.current;
      stopTracks();
      setPhase("idle");
      onRecordingChange(false);
      if (discarded) return;
      if (blob.size === 0) {
        setRecError("That recording came out empty. Try recording again.");
        return;
      }
      const url = URL.createObjectURL(blob);
      void computePeaks(blob).then((peaks) => {
        if (valueRef.current.kind === "new") URL.revokeObjectURL(valueRef.current.url);
        onChange({ kind: "new", blob, url, durationSec: secs, peaks });
      });
    };
    recorderRef.current = recorder;
    try {
      const AC = window.AudioContext;
      if (AC) {
        const ctx = new AC();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);
        analyserRef.current = analyser;
      }
    } catch {
      /* the waveform stays calm without an analyser */
    }
    startRef.current = Date.now();
    setElapsed(0);
    setSamples([]);
    recorder.start(250);
    setPhase("recording");
    onRecordingChange(true);
    timerRef.current = window.setInterval(() => {
      const secs = (Date.now() - startRef.current) / 1000;
      setElapsed(secs);
      const analyser = analyserRef.current;
      if (analyser) {
        const data = new Uint8Array(analyser.fftSize);
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        let n = 0;
        for (let i = 0; i < data.length; i += 8) {
          const v = ((data[i] ?? 128) - 128) / 128;
          sum += v * v;
          n++;
        }
        const rms = Math.min(1, Math.sqrt(sum / Math.max(1, n)) * 3.2);
        setSamples((prev) => [...prev.slice(-47), Math.max(0.08, rms)]);
      }
      if (secs >= 600) stopRecording();
    }, 120);
  };

  const existingUrl = existingQuery.data?.url ?? "";
  const paddedSamples = [...Array.from({ length: Math.max(0, 48 - samples.length) }, () => 0.05), ...samples];

  return (
    <div className="mb-5 rounded-3xl border border-[var(--border)] bg-[var(--surface-2)] p-4">
      <MediaCardHeader icon="microphone" title="Voice note" />

      {phase === "recording" ? (
        <div className="fade-in">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={stopRecording}
              aria-label="Stop recording"
              className="rec-pulse flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[var(--gold)] shadow-md transition active:scale-95"
            >
              <span className="block h-5 w-5 rounded-[6px] bg-[#241d12]" aria-hidden="true" />
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex h-9 items-center gap-[2px]" aria-hidden="true">
                {paddedSamples.map((v, i) => (
                  <span
                    key={i}
                    className="min-w-[2px] flex-1 rounded-full bg-[var(--gold)] transition-all duration-100"
                    style={{ height: `${Math.max(12, Math.round(v * 100))}%`, opacity: samples.length ? 1 : 0.35 }}
                  />
                ))}
              </div>
              <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-sm font-medium text-[var(--text)]">
                <span className="rec-dot block h-2.5 w-2.5 rounded-full bg-red-600" aria-hidden="true" />
                Recording
                <span className="font-display tabular-nums">{fmtDuration(elapsed)}</span>
                <span className="text-[var(--dim)]">of 10:00 at most</span>
              </p>
            </div>
          </div>
          <div className="mt-2.5 flex items-center gap-2">
            <p className="flex-1 text-sm text-[var(--dim)]">Tap the gold button to stop. The note saves with the session.</p>
            <MiniAction
              danger
              onClick={() => {
                discardRef.current = true;
                stopRecording();
              }}
            >
              <Ic name="trash" size={15} /> Discard
            </MiniAction>
          </div>
        </div>
      ) : value.kind === "new" ? (
        <div className="fade-in">
          <VoicePlayer src={value.url} durationSec={value.durationSec} peaks={value.peaks} peaksBlob={value.blob} />
          <p className="mt-2.5 flex items-center gap-1.5 text-sm font-medium text-[var(--green)]">
            <Ic name="check" size={15} /> Ready. It will save with this session.
          </p>
          <div className="mt-2 flex gap-2">
            <MiniAction onClick={() => void startRecording()}>
              <Ic name="refresh" size={15} /> Record again
            </MiniAction>
            <MiniAction
              danger
              onClick={() => {
                URL.revokeObjectURL(value.url);
                onChange({ kind: "keep" });
              }}
            >
              <Ic name="trash" size={15} /> Remove
            </MiniAction>
          </div>
        </div>
      ) : value.kind === "removed" ? (
        <div className="fade-in flex flex-wrap items-center gap-2">
          <p className="flex-1 text-sm leading-relaxed text-[var(--text)]">
            The voice note on this session will be deleted when you save.
          </p>
          <MiniAction onClick={() => onChange({ kind: "keep" })}>Undo</MiniAction>
        </div>
      ) : hasExisting ? (
        <div className="fade-in">
          {existingQuery.isPending ? (
            <Skeleton className="h-12 w-full" />
          ) : existingUrl ? (
            <VoicePlayer src={existingUrl} durationSec={existingDurationSec} />
          ) : (
            <p className="text-sm text-[var(--dim)]">The voice note could not be loaded just now.</p>
          )}
          {confirmDelete ? (
            <div className="fade-in mt-3 rounded-2xl bg-[var(--surface)] p-3 shadow-sm">
              <p className="text-sm font-medium text-[var(--text)]">Delete this voice note for good?</p>
              <div className="mt-2 flex gap-2">
                <MiniAction
                  danger
                  onClick={() => {
                    setConfirmDelete(false);
                    onChange({ kind: "removed" });
                  }}
                >
                  <Ic name="trash" size={15} /> Yes, delete it
                </MiniAction>
                <MiniAction onClick={() => setConfirmDelete(false)}>Keep it</MiniAction>
              </div>
            </div>
          ) : (
            <div className="mt-2 flex gap-2">
              <MiniAction onClick={() => void startRecording()}>
                <Ic name="refresh" size={15} /> Record again
              </MiniAction>
              <MiniAction danger onClick={() => setConfirmDelete(true)}>
                <Ic name="trash" size={15} /> Delete
              </MiniAction>
            </div>
          )}
        </div>
      ) : (
        <div className="fade-in flex items-center gap-3">
          <button
            type="button"
            onClick={() => void startRecording()}
            aria-label="Record a voice note"
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[var(--gold)] text-[#241d12] shadow-md transition active:scale-95"
          >
            <Ic name="microphone" size={24} />
          </button>
          <div className="min-w-0">
            <p className="font-display text-[15px] text-[var(--text)]">Record a voice note</p>
            <p className="text-sm leading-relaxed text-[var(--dim)]">
              Speak the sitting while it is fresh. Up to 10 minutes, kept small for phone data.
            </p>
          </div>
        </div>
      )}

      {recError ? (
        <p
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-2xl bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-800 dark:bg-red-950 dark:text-red-200"
        >
          <Ic name="alert" size={17} className="mt-0.5 shrink-0" />
          {recError}
        </p>
      ) : null}
    </div>
  );
}

async function compressPhoto(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size <= 1500000) {
      bitmap.close();
      return file;
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) {
      bitmap.close();
      return file;
    }
    ctx2d.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
    return blob ?? file;
  } catch {
    return file;
  }
}

function mediaDuration(url: string): Promise<number> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    const timer = window.setTimeout(() => resolve(0), 2500);
    v.preload = "metadata";
    v.onloadedmetadata = () => {
      window.clearTimeout(timer);
      resolve(Number.isFinite(v.duration) ? Math.round(v.duration) : 0);
    };
    v.onerror = () => {
      window.clearTimeout(timer);
      resolve(0);
    };
    v.src = url;
  });
}

function MediaThumb({
  kind,
  url,
  durationSec,
  status,
  onOpen,
  onRemove,
  onSendToWorkspace,
  sentToWorkspace = false,
  openLabel,
}: {
  kind: "photo" | "video";
  url: string;
  durationSec: number;
  status?: "saving" | "failed";
  onOpen: () => void;
  onRemove?: () => void;
  onSendToWorkspace?: () => void;
  sentToWorkspace?: boolean;
  openLabel: string;
}) {
  return (
    <div className="relative aspect-square overflow-hidden rounded-2xl bg-[var(--surface)] shadow-sm">
      <button type="button" onClick={onOpen} aria-label={openLabel} className="block h-full w-full">
        {kind === "photo" ? (
          <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <>
            <video src={url} preload="metadata" muted playsInline aria-hidden="true" className="h-full w-full object-cover" />
            <span className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/55 to-transparent" aria-hidden="true" />
            <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-xs font-semibold text-white">
              <Ic name="play" size={11} /> {fmtDuration(durationSec)}
            </span>
          </>
        )}
      </button>
      {status === "saving" ? (
        <span className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 bg-black/55 px-2 py-1.5 text-xs font-semibold text-white">
          <span className="skeleton h-1.5 min-w-6 flex-1" aria-hidden="true" /> Saving
        </span>
      ) : null}
      {status === "failed" ? (
        <span className="absolute inset-x-0 bottom-0 bg-red-900/85 px-2 py-1.5 text-xs font-semibold text-white">
          Not saved yet
        </span>
      ) : null}
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          aria-label="Remove this item"
          className="absolute right-0 top-0 flex h-11 w-11 items-start justify-end p-1.5"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white">
            <Ic name="close" size={14} />
          </span>
        </button>
      ) : null}
      {onSendToWorkspace ? (
        <button
          type="button"
          onClick={onSendToWorkspace}
          aria-label={sentToWorkspace ? "Sent to the Workspace" : "Send this photo to the Workspace to be read"}
          className="absolute bottom-0 right-0 flex h-11 w-11 items-end justify-end p-1.5"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--accent)] shadow" style={{ color: "var(--gold-soft)" }}>
            {sentToWorkspace ? <Ic name="check" size={15} /> : <Ic name="send" size={15} />}
          </span>
        </button>
      ) : null}
    </div>
  );
}

function ViewerShell({
  icon,
  title,
  onClose,
  closeLabel,
  children,
}: {
  icon: "gallery" | "video";
  title: string;
  onClose: () => void;
  closeLabel: string;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div className="fade-in fixed inset-0 z-[90] flex flex-col bg-[#0d1120]" role="dialog" aria-modal="true" aria-label={title}>
      <div
        className="flex items-center justify-between px-4 pb-2"
        style={{ paddingTop: "max(1rem, env(safe-area-inset-top))" }}
      >
        <span className="flex items-center gap-2 font-display text-[15px]" style={{ color: "var(--gold-soft)" }}>
          <Ic name={icon} size={18} /> {title}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label={closeLabel}
          className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 transition active:scale-95"
          style={{ color: "var(--surface)" }}
        >
          <Ic name="close" size={20} />
        </button>
      </div>
      {children}
      <p
        className="px-4 text-center text-sm"
        style={{ color: "var(--gold-soft)", paddingBottom: "max(1.25rem, env(safe-area-inset-bottom))" }}
      >
        Private to this temple. Never shared with the client.
      </p>
    </div>,
    document.body,
  );
}

function PhotoViewer({ url, onClose, title = "Session photo" }: { url: string; onClose: () => void; title?: string }) {
  return (
    <ViewerShell icon="gallery" title={title} onClose={onClose} closeLabel="Close photo">
      <button
        type="button"
        onClick={onClose}
        aria-label="Close photo"
        className="flex min-h-0 flex-1 items-center justify-center p-4"
      >
        <img src={url} alt="Session photo shown full screen" className="max-h-full max-w-full rounded-2xl object-contain shadow-2xl" />
      </button>
    </ViewerShell>
  );
}

function VideoPlayerOverlay({ url, onClose }: { url: string; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    const v = videoRef.current;
    if (v) {
      void v.play().catch(() => setPlaying(false));
    }
  }, []);

  const progress = duration > 0 ? Math.min(1, current / duration) : 0;
  const seekTo = (clientX: number) => {
    const el = barRef.current;
    const v = videoRef.current;
    if (!el || !v || duration <= 0) return;
    const rect = el.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    v.currentTime = frac * duration;
    setCurrent(frac * duration);
  };
  const toggle = () => {
    const v = videoRef.current;
    if (!v) return;
    if (playing) {
      v.pause();
    } else {
      void v.play().catch(() => setPlaying(false));
    }
  };

  return (
    <ViewerShell icon="video" title="Session video" onClose={onClose} closeLabel="Close video">
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-4">
        <video
          ref={videoRef}
          src={url}
          playsInline
          preload="metadata"
          onClick={toggle}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
          className="max-h-full max-w-full rounded-2xl shadow-2xl"
        />
        {!playing ? (
          <button
            type="button"
            onClick={toggle}
            aria-label="Play video"
            className="absolute flex h-[72px] w-[72px] items-center justify-center rounded-full bg-[var(--accent)] shadow-xl transition active:scale-95"
            style={{ color: "var(--gold-soft)" }}
          >
            <Ic name="play" size={30} />
          </button>
        ) : null}
      </div>
      <div className="flex items-center gap-3 px-5 pb-3 pt-3">
        <PlayPauseButton playing={playing} onToggle={toggle} label={playing ? "Pause video" : "Play video"} size={44} />
        <div
          ref={barRef}
          role="slider"
          aria-label="Video progress. Drag, or use the arrow keys, to move through the video."
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          tabIndex={0}
          onKeyDown={(e) => {
            const v = videoRef.current;
            if (!v || duration <= 0) return;
            if (e.key === "ArrowRight") {
              e.preventDefault();
              v.currentTime = Math.min(duration, v.currentTime + duration * 0.05);
            }
            if (e.key === "ArrowLeft") {
              e.preventDefault();
              v.currentTime = Math.max(0, v.currentTime - duration * 0.05);
            }
          }}
          onPointerDown={(e) => {
            dragging.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            seekTo(e.clientX);
          }}
          onPointerMove={(e) => {
            if (dragging.current) seekTo(e.clientX);
          }}
          onPointerUp={() => (dragging.current = false)}
          onPointerCancel={() => (dragging.current = false)}
          className="relative flex h-11 min-w-0 flex-1 cursor-pointer touch-none items-center"
        >
          <span className="block h-1.5 w-full overflow-hidden rounded-full bg-white/20">
            <span className="block h-full rounded-full bg-[var(--gold)] transition-[width] duration-100" style={{ width: `${progress * 100}%` }} />
          </span>
          <span
            aria-hidden="true"
            className="absolute h-4 w-4 rounded-full bg-[var(--gold)] shadow"
            style={{ left: `calc(${progress * 100}% - 8px)` }}
          />
        </div>
        <span className="shrink-0 font-display text-sm tabular-nums" style={{ color: "var(--gold-soft)" }}>
          {fmtDuration(current)} <span className="opacity-60">/ {fmtDuration(duration)}</span>
        </span>
      </div>
    </ViewerShell>
  );
}

function MediaGalleryEditor({
  sessionId,
  pending,
  onPendingChange,
  removedIds,
  onRemovedIdsChange,
}: {
  sessionId?: number;
  pending: PendingMedia[];
  onPendingChange: (items: PendingMedia[]) => void;
  removedIds: number[];
  onRemovedIdsChange: (ids: number[]) => void;
}) {
  const existingQuery = useQuery({
    queryKey: ["sessionMedia", sessionId],
    queryFn: () => api.listSessionMedia({ sessionId: sessionId ?? 0 }),
    enabled: !!sessionId,
  });
  const fileRef = useRef<HTMLInputElement>(null);
  const tempIdRef = useRef(1);
  const [notice, setNotice] = useState("");
  const [viewer, setViewer] = useState<{ kind: "photo" | "video"; url: string } | null>(null);
  const existing = (existingQuery.data?.items ?? []).filter((i) => !removedIds.includes(i.id));
  const totalCount = existing.length + pending.length;

  const addFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setNotice("");
    const room = MAX_MEDIA_PER_SESSION - totalCount;
    if (room <= 0) {
      setNotice(`A session holds ${MAX_MEDIA_PER_SESSION} items at most. Remove one before adding more.`);
      return;
    }
    const next: PendingMedia[] = [];
    const notes: string[] = [];
    for (const file of Array.from(fileList)) {
      if (next.length >= room) {
        notes.push("Some items were left out: a session holds 8 items at most.");
        break;
      }
      if (file.type.startsWith("image/")) {
        const blob = await compressPhoto(file);
        if (blob.size > MAX_PHOTO_BYTES) {
          notes.push("One photo was too big to save, so it was left out. The session still saves without it.");
          continue;
        }
        next.push({
          tempId: tempIdRef.current++,
          kind: "photo",
          blob,
          url: URL.createObjectURL(blob),
          durationSec: 0,
          status: "ready",
        });
      } else if (file.type.startsWith("video/")) {
        if (file.size > MAX_VIDEO_BYTES) {
          notes.push("One video was over 12 MB, so it was left out. The session still saves without it.");
          continue;
        }
        const url = URL.createObjectURL(file);
        const dur = await mediaDuration(url);
        next.push({ tempId: tempIdRef.current++, kind: "video", blob: file, url, durationSec: dur, status: "ready" });
      } else {
        notes.push("One file was not a photo or a video, so it was left out.");
      }
    }
    if (next.length > 0) onPendingChange([...pending, ...next]);
    if (notes.length > 0) setNotice(notes[0] ?? "");
  };

  return (
    <div className="mb-5 rounded-3xl border border-[var(--border)] bg-[var(--surface-2)] p-4">
      <MediaCardHeader icon="gallery" title="Session gallery" />
      <input
        ref={fileRef}
        type="file"
        accept="image/*,video/*"
        multiple
        className="hidden"
        aria-label="Choose photos or videos from this phone"
        onChange={(e) => {
          void addFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <div className="grid grid-cols-3 gap-2">
        {existing.map((item) => (
          <MediaThumb
            key={`m-${item.id}`}
            kind={item.kind === "video" ? "video" : "photo"}
            url={item.url}
            durationSec={item.durationSec}
            onOpen={() => setViewer({ kind: item.kind === "video" ? "video" : "photo", url: item.url })}
            onRemove={() => onRemovedIdsChange([...removedIds, item.id])}
            openLabel={item.kind === "video" ? "Play this session video" : "View this session photo full screen"}
          />
        ))}
        {pending.map((item) => (
          <MediaThumb
            key={`p-${item.tempId}`}
            kind={item.kind}
            url={item.url}
            durationSec={item.durationSec}
            status={item.status === "ready" ? undefined : item.status}
            onOpen={() => setViewer({ kind: item.kind, url: item.url })}
            onRemove={() => {
              URL.revokeObjectURL(item.url);
              onPendingChange(pending.filter((p) => p.tempId !== item.tempId));
            }}
            openLabel={item.kind === "video" ? "Play this video" : "View this photo full screen"}
          />
        ))}
        {totalCount < MAX_MEDIA_PER_SESSION ? (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            aria-label="Add photos or videos from this phone"
            className="flex aspect-square flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] text-[var(--terra)] transition active:scale-[0.98]"
          >
            <Ic name="gallery" size={22} />
            <span className="text-xs font-semibold">Add</span>
          </button>
        ) : null}
      </div>
      {existingQuery.isPending && sessionId ? <Skeleton className="mt-2 h-16 w-full" /> : null}
      {notice ? (
        <p
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-2xl bg-amber-50 px-3.5 py-2.5 text-sm font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200"
        >
          <Ic name="alert" size={17} className="mt-0.5 shrink-0" />
          {notice}
        </p>
      ) : null}
      <p className="mt-2.5 text-sm leading-relaxed text-[var(--dim)]">
        Photos and videos of the work, from this phone. Up to {MAX_MEDIA_PER_SESSION} items per session. Photos are
        shrunk to save data; videos can be up to 12 MB.
      </p>
      {viewer?.kind === "photo" ? <PhotoViewer url={viewer.url} onClose={() => setViewer(null)} /> : null}
      {viewer?.kind === "video" ? <VideoPlayerOverlay url={viewer.url} onClose={() => setViewer(null)} /> : null}
    </div>
  );
}

function SessionVoiceNote({ session }: { session: Session }) {
  const queryClient = useQueryClient();
  const voiceQuery = useQuery({
    queryKey: ["sessionVoice", session.id],
    queryFn: () => api.getSessionVoiceNote({ sessionId: session.id }),
  });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");
  const del = useMutation({
    mutationFn: async () => api.deleteSessionVoiceNote({ sessionId: session.id }),
    onSuccess: () => {
      setConfirmDelete(false);
      void queryClient.invalidateQueries();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not delete the voice note."),
  });
  const url = voiceQuery.data?.url ?? "";
  return (
    <div className="mt-3 rounded-2xl bg-[var(--surface-2)] p-3">
      <div className="mb-2 flex items-center gap-2">
        <Ic name="microphone" size={15} className="text-[var(--terra)]" />
        <span className="font-display text-sm text-[var(--text)]">Voice note</span>
        <span className="ml-auto flex items-center gap-1 text-xs font-semibold text-[var(--dim)]">
          <Ic name="eyeOff" size={13} /> Private
        </span>
      </div>
      {voiceQuery.isPending ? (
        <Skeleton className="h-11 w-full" />
      ) : url ? (
        <VoicePlayer src={url} durationSec={session.voiceDurationSec} compact />
      ) : (
        <p className="text-sm text-[var(--dim)]">The voice note could not be loaded just now.</p>
      )}
      {error ? (
        <p role="alert" className="mt-2 text-sm font-medium text-red-700 dark:text-red-300">
          {error}
        </p>
      ) : null}
      {confirmDelete ? (
        <div className="fade-in mt-2.5 rounded-2xl bg-[var(--surface)] p-3 shadow-sm">
          <p className="text-sm font-medium text-[var(--text)]">Delete this voice note for good?</p>
          <div className="mt-2 flex gap-2">
            <MiniAction danger onClick={() => del.mutate()} ariaLabel="Confirm delete voice note">
              <Ic name="trash" size={15} /> {del.isPending ? "Deleting…" : "Yes, delete it"}
            </MiniAction>
            <MiniAction onClick={() => setConfirmDelete(false)}>Keep it</MiniAction>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setConfirmDelete(true)}
          aria-label="Delete this voice note"
          className="mt-1 flex min-h-11 items-center gap-1.5 rounded-full px-2 text-sm font-semibold text-red-700 dark:text-red-300"
        >
          <Ic name="trash" size={15} /> Delete voice note
        </button>
      )}
    </div>
  );
}

function SessionGallery({
  sessionId,
  priestId,
  clientId,
}: {
  sessionId: number;
  priestId?: number;
  clientId?: number;
}) {
  const queryClient = useQueryClient();
  const mediaQuery = useQuery({
    queryKey: ["sessionMedia", sessionId],
    queryFn: () => api.listSessionMedia({ sessionId }),
  });
  const [viewer, setViewer] = useState<{ kind: "photo" | "video"; url: string } | null>(null);
  const [sendingId, setSendingId] = useState<number | null>(null);
  const [sentIds, setSentIds] = useState<number[]>([]);
  const items = mediaQuery.data?.items ?? [];
  if (mediaQuery.isPending) {
    return <Skeleton className="mt-3 h-20 w-full" />;
  }
  if (items.length === 0) return null;

  // One tap sends a session photo into the Workspace: it is filed there,
  // linked back to this client and session, and its words are read at once.
  const sendToWorkspace = async (item: MediaItem) => {
    if (!priestId || sendingId != null || sentIds.includes(item.id)) return;
    setSendingId(item.id);
    try {
      const blob = await (await fetch(item.url)).blob();
      const { dataBase64, mimeType } = await fileToBase64(blob);
      let read: { text: string; unsureLines: string[] } | null = null;
      try {
        read = await api.readPhotoText({ dataBase64, mimeType });
      } catch {
        read = null;
      }
      await api.createWorkspaceItem({
        priestId,
        dataBase64,
        mimeType: mimeType || blob.type,
        title: "",
        category: "ebe_agba",
        workType: "ose",
        tags: "",
        date: todayStr(),
        clientId: clientId ?? null,
        sessionId,
        ocrText: read?.text ?? "",
        unsureLines: read?.unsureLines ?? [],
        wasRead: read != null,
      });
      setSentIds((prev) => [...prev, item.id]);
      void queryClient.invalidateQueries({ queryKey: ["workspace"] });
    } catch {
      // The photo stays in the session; the button can be tapped again.
    }
    setSendingId(null);
  };
  return (
    <div className="mt-3">
      <div className="mb-2 flex items-center gap-2">
        <Ic name="gallery" size={15} className="text-[var(--terra)]" />
        <span className="font-display text-sm text-[var(--text)]">Gallery</span>
        <span className="ml-auto flex items-center gap-1 text-xs font-semibold text-[var(--dim)]">
          <Ic name="eyeOff" size={13} /> Private
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {items.map((item) => (
          <MediaThumb
            key={item.id}
            kind={item.kind === "video" ? "video" : "photo"}
            url={item.url}
            durationSec={item.durationSec}
            onOpen={() => setViewer({ kind: item.kind === "video" ? "video" : "photo", url: item.url })}
            onSendToWorkspace={
              item.kind !== "video" && priestId
                ? () => void sendToWorkspace(item)
                : undefined
            }
            sentToWorkspace={sentIds.includes(item.id)}
            openLabel={item.kind === "video" ? "Play this session video" : "View this session photo full screen"}
          />
        ))}
      </div>
      {sendingId != null ? (
        <p className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold text-[var(--dim)]">
          <Ic name="refresh" size={13} className="animate-spin" /> Sending to the Workspace and reading its words…
        </p>
      ) : null}
      {viewer?.kind === "photo" ? <PhotoViewer url={viewer.url} onClose={() => setViewer(null)} /> : null}
      {viewer?.kind === "video" ? <VideoPlayerOverlay url={viewer.url} onClose={() => setViewer(null)} /> : null}
    </div>
  );
}

/* ---------------- workspace ---------------- */

type WorkspaceItem = ApiResponse<typeof api, "listWorkspaceItems">["items"][number];

// The category tree the owner set: one top category today, Ẹ̀bẹ̀ Àgbà, with
// two work types inside it. More top categories can join this list later
// without touching the stored rows, which keep the category key only.
const WORKSPACE_CATEGORIES = [
  {
    id: "ebe_agba",
    label: "Ẹ̀bẹ̀ Àgbà",
    types: [
      { id: "ose", label: "Òṣé" },
      { id: "etu", label: "Ẹ̀tù" },
    ],
  },
] as const;

function workspaceCategoryLabel(id: string): string {
  return WORKSPACE_CATEGORIES.find((c) => c.id === id)?.label ?? id;
}

function workspaceTypeLabel(id: string): string {
  for (const c of WORKSPACE_CATEGORIES) {
    const found = c.types.find((t) => t.id === id);
    if (found) return found.label;
  }
  return id;
}

// The matched word with a little of the words around it, Apple Photos style:
// searching finds the photos whose read-out text holds the word.
function ocrSnippet(
  text: string,
  query: string,
): { before: string; match: string; after: string } | null {
  const q = query.trim().toLowerCase();
  if (!q || !text) return null;
  const idx = text.toLowerCase().indexOf(q);
  if (idx < 0) return null;
  const start = Math.max(0, idx - 30);
  const end = Math.min(text.length, idx + q.length + 30);
  const flat = (s: string) => s.replace(/\s+/g, " ");
  return {
    before: `${start > 0 ? "… " : ""}${flat(text.slice(start, idx))}`,
    match: flat(text.slice(idx, idx + q.length)),
    after: `${flat(text.slice(idx + q.length, end))}${end < text.length ? " …" : ""}`,
  };
}

function WorkspaceCell({
  item,
  query,
  onOpen,
}: {
  item: WorkspaceItem;
  query: string;
  onOpen: () => void;
}) {
  const snippet = ocrSnippet(item.ocrText, query);
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Open workspace page ${item.title || "Untitled page"}`}
      className="text-left transition active:scale-[0.98]"
    >
      <span className="relative block aspect-square overflow-hidden rounded-2xl bg-[var(--surface-2)] shadow-sm">
        <img src={item.url} alt="" className="h-full w-full object-cover" loading="lazy" />
        <span className="font-yoruba absolute bottom-1.5 left-1.5 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-semibold text-white">
          {workspaceTypeLabel(item.workType)}
        </span>
        {item.ocrStatus === "needs_review" ? (
          <span
            className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-[var(--gold)] text-[#241d12]"
            aria-hidden="true"
          >
            <Ic name="alert" size={13} />
          </span>
        ) : null}
        {item.ocrStatus === "pending" ? (
          <span
            className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white"
            aria-hidden="true"
          >
            <Ic name="refresh" size={12} />
          </span>
        ) : null}
      </span>
      <span className="mt-1.5 block truncate text-sm font-semibold text-[var(--text)]">
        {item.title || "Untitled page"}
      </span>
      <span className="block truncate text-xs text-[var(--dim)]">
        {item.date ? fmtDate(item.date) : ""}
        {item.clientName ? ` · ${item.clientName}` : ""}
      </span>
      {snippet ? (
        <span className="mt-0.5 block text-xs leading-snug text-[var(--dim)]">
          {snippet.before}
          <span className="font-bold text-[var(--terra)]">{snippet.match}</span>
          {snippet.after}
        </span>
      ) : null}
    </button>
  );
}

function WorkspaceItemForm({
  priestId,
  existing,
  photo,
  onDone,
}: {
  priestId: number;
  existing?: WorkspaceItem;
  photo?: { blob: Blob; url: string };
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const clientsQuery = useQuery({
    queryKey: ["clients", priestId, ""],
    queryFn: () => api.listClients({ priestId, search: "" }),
  });
  const sessionsQuery = useQuery({
    queryKey: ["sessions", priestId],
    queryFn: () => api.listSessions({ priestId }),
  });
  const [error, setError] = useState("");
  const [title, setTitle] = useState(existing?.title ?? "");
  const [category, setCategory] = useState(existing?.category ?? "ebe_agba");
  const [workType, setWorkType] = useState(existing?.workType ?? "ose");
  const [tags, setTags] = useState(existing?.tags ?? "");
  const [date, setDate] = useState(existing?.date || todayStr());
  const [clientId, setClientId] = useState(existing?.clientId ?? 0);
  const [sessionId, setSessionId] = useState(existing?.sessionId ?? 0);
  const [text, setText] = useState(existing?.ocrText ?? "");
  const [unsureLines, setUnsureLines] = useState<string[]>(existing?.unsureLines ?? []);
  const [wasRead, setWasRead] = useState(existing ? existing.ocrStatus !== "pending" : false);
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState("");
  const readStarted = useRef(false);

  const clients = clientsQuery.data?.clients ?? [];
  const clientSessions = (sessionsQuery.data?.sessions ?? []).filter(
    (s) => clientId === 0 || s.clientId === clientId,
  );
  const activeCategory =
    WORKSPACE_CATEGORIES.find((c) => c.id === category) ?? WORKSPACE_CATEGORIES[0]!;

  const runRead = async (blob: Blob): Promise<boolean> => {
    setReading(true);
    setReadError("");
    try {
      const { dataBase64, mimeType } = await fileToBase64(blob);
      const res = await api.readPhotoText({ dataBase64, mimeType: mimeType || blob.type });
      setText(res.text);
      setUnsureLines(res.unsureLines);
      setWasRead(true);
      return true;
    } catch {
      setReadError(
        "The words could not be read this time. Check your connection, or type the words in yourself below.",
      );
      return false;
    } finally {
      setReading(false);
    }
  };

  // Quick capture reads the photo the moment the sheet opens.
  useEffect(() => {
    if (photo && !readStarted.current) {
      readStarted.current = true;
      void runRead(photo.blob);
    }
    // One-shot read on open; runRead is intentionally not a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo]);

  const blobForRead = async (): Promise<Blob | null> => {
    if (photo) return photo.blob;
    if (existing) {
      try {
        return await (await fetch(existing.url)).blob();
      } catch {
        return null;
      }
    }
    return null;
  };

  const save = useMutation({
    mutationFn: async () => {
      let finalText = text;
      let finalUnsure = unsureLines;
      let finalWasRead = wasRead;
      // If the reading is still empty, the reading runs once more on save.
      if (!finalText.trim()) {
        const blob = await blobForRead();
        if (blob) {
          try {
            const { dataBase64, mimeType } = await fileToBase64(blob);
            const res = await api.readPhotoText({
              dataBase64,
              mimeType: mimeType || blob.type,
            });
            finalText = res.text;
            finalUnsure = res.unsureLines;
            finalWasRead = true;
          } catch {
            // Save anyway; the page can be read again from its own screen.
          }
        }
      }
      const fields = {
        title,
        category,
        workType: (workType === "etu" ? "etu" : "ose") as "ose" | "etu",
        tags,
        date,
        clientId: clientId || null,
        sessionId: sessionId || null,
        ocrText: finalText,
        unsureLines: finalUnsure,
        wasRead: finalWasRead,
      };
      if (existing) {
        return api.updateWorkspaceItem({ itemId: existing.id, ...fields });
      }
      if (!photo) throw new Error("Choose a photo first.");
      const { dataBase64, mimeType } = await fileToBase64(photo.blob);
      return api.createWorkspaceItem({
        priestId,
        dataBase64,
        mimeType: mimeType || photo.blob.type,
        ...fields,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries();
      onDone();
    },
    onError: (e) =>
      setError(e instanceof Error ? e.message : "Could not save this page. Try again."),
  });

  const labelCls = "mb-1.5 block text-sm font-semibold text-[var(--dim)]";
  const radioCard = (on: boolean) =>
    `flex min-h-12 items-center justify-between gap-2 rounded-2xl border px-3.5 text-left transition active:scale-[0.99] ${
      on
        ? "border-[var(--accent)] bg-[var(--accent)]"
        : "border-[var(--border)] bg-[var(--surface-2)]"
    }`;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setError("");
        save.mutate();
      }}
    >
      {photo ? (
        <img
          src={photo.url}
          alt="The page being filed"
          className="mb-4 h-44 w-full rounded-2xl object-cover shadow-sm"
        />
      ) : existing ? (
        <img
          src={existing.url}
          alt="The filed page"
          className="mb-4 h-36 w-full rounded-2xl object-cover shadow-sm"
        />
      ) : null}

      {reading ? (
        <div className="mb-4 rounded-2xl bg-[var(--surface-2)] p-3.5" aria-live="polite">
          <div className="skeleton h-3 w-2/3" />
          <div className="skeleton mt-2 h-3 w-1/2" />
          <p className="mt-2.5 flex items-center gap-1.5 text-sm font-semibold text-[var(--dim)]">
            <Ic name="refresh" size={14} className="animate-spin" /> Reading the words in this
            photo…
          </p>
        </div>
      ) : readError ? (
        <div
          role="alert"
          className="mb-4 rounded-2xl bg-red-50 p-3.5 text-sm leading-relaxed text-red-800 dark:bg-red-950 dark:text-red-200"
        >
          {readError}
          <button
            type="button"
            onClick={() => void blobForRead().then((b) => (b ? runRead(b) : undefined))}
            className="mt-2 flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--surface)] px-3.5 font-display text-sm text-[var(--text)] shadow-sm"
          >
            <Ic name="refresh" size={15} /> Read again
          </button>
        </div>
      ) : unsureLines.length > 0 ? (
        <div className="mb-4 rounded-2xl bg-amber-50 p-3.5 text-sm leading-relaxed text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          The reader is unsure of {unsureLines.length}{" "}
          {unsureLines.length === 1 ? "line" : "lines"}. They are listed under the words below.
          Check them against the photo, correct the words, then mark them checked.
        </div>
      ) : null}

      <TextField
        label="Title"
        {...FIELDS.createWorkspaceItem.title}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="e.g. River work for the Ogun festival"
      />

      <div className="mb-4">
        <span className={labelCls}>Step 1 · Category</span>
        <div className="mt-1.5 grid grid-cols-1 gap-2">
          {WORKSPACE_CATEGORIES.map((c) => {
            const on = category === c.id;
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={on}
                onClick={() => setCategory(c.id)}
                className={radioCard(on)}
              >
                <span
                  className="font-yoruba text-base font-semibold"
                  style={{ color: on ? "var(--surface)" : "var(--text)" }}
                >
                  {c.label}
                </span>
                {on ? (
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--gold)] text-[#241d12]">
                    <Ic name="check" size={14} />
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mb-4">
        <span className={labelCls}>Step 2 · Type of work</span>
        <div className="mt-1.5 grid grid-cols-2 gap-2">
          {activeCategory.types.map((t) => {
            const on = workType === t.id;
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={on}
                onClick={() => setWorkType(t.id)}
                className={radioCard(on)}
              >
                <span
                  className="font-yoruba text-base font-semibold"
                  style={{ color: on ? "var(--surface)" : "var(--text)" }}
                >
                  {t.label}
                </span>
                {on ? (
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--gold)] text-[#241d12]">
                    <Ic name="check" size={14} />
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <div className="font-yoruba">
          <AreaField
            label="Words in this photo"
            {...FIELDS.createWorkspaceItem.ocrText}
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={8}
            placeholder="The words read out of the photo appear here. You can correct them."
          />
        </div>
        {unsureLines.length > 0 ? (
          <div className="mt-1 space-y-1.5">
            <p className="text-xs font-semibold text-[var(--dim)]">Lines to check</p>
            {unsureLines.map((line, i) => (
              <p
                key={`${i}-${line.slice(0, 12)}`}
                className="font-yoruba rounded-lg bg-amber-50 px-2.5 py-1.5 text-sm leading-relaxed text-amber-900 dark:bg-amber-950 dark:text-amber-100"
              >
                {line}
              </p>
            ))}
            <button
              type="button"
              onClick={() => setUnsureLines([])}
              className="flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--surface-2)] px-3.5 text-sm font-semibold text-[var(--text)]"
            >
              <Ic name="check" size={15} className="text-[var(--green)]" /> I have checked these
              lines
            </button>
          </div>
        ) : null}
        {!reading && (photo || existing) ? (
          <button
            type="button"
            onClick={() => void blobForRead().then((b) => (b ? runRead(b) : undefined))}
            className="mt-1 flex min-h-11 items-center gap-1.5 rounded-full px-2 text-sm font-semibold text-[var(--terra)]"
          >
            <Ic name="refresh" size={15} /> Read the words again
          </button>
        ) : null}
      </div>

      <TextField
        label="Tags (optional)"
        {...FIELDS.createWorkspaceItem.tags}
        value={tags}
        onChange={(e) => setTags(e.target.value)}
        placeholder="e.g. Osogbo, river, annual work"
      />
      <TextField
        label="Date"
        type="date"
        {...FIELDS.createWorkspaceItem.date}
        value={date}
        onChange={(e) => setDate(e.target.value)}
      />
      <SelectField
        label="Link to a client (optional)"
        value={clientId}
        onChange={(e) => {
          setClientId(Number(e.target.value));
          setSessionId(0);
        }}
      >
        <option value={0}>No client link</option>
        {clients.map((c) => (
          <option key={c.id} value={c.id}>
            {c.fullName}
          </option>
        ))}
      </SelectField>
      <SelectField
        label="Link to a session (optional)"
        value={sessionId}
        onChange={(e) => setSessionId(Number(e.target.value))}
      >
        <option value={0}>No session link</option>
        {clientSessions.map((s) => (
          <option key={s.id} value={s.id}>
            {s.clientName} · {s.kind} · {fmtDate(s.date)}
            {s.oduName ? ` · ${s.oduName}` : ""}
          </option>
        ))}
      </SelectField>

      {error ? <FieldError message={error} /> : null}
      <GoldButton type="submit" disabled={save.isPending || reading}>
        {save.isPending ? "Filing…" : existing ? "Save changes" : "File this page"}
      </GoldButton>
    </form>
  );
}

type WorkspaceFilter = "all" | "ebe_agba" | "ose" | "etu" | "review";

function WorkspaceScreen({
  priest,
  openItem,
}: {
  priest: Priest;
  openItem: (id: number) => void;
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<WorkspaceFilter>("all");
  const itemsQuery = useQuery({
    queryKey: ["workspace", priest.id, search],
    queryFn: () => api.listWorkspaceItems({ priestId: priest.id, search }),
  });
  const allQuery = useQuery({
    queryKey: ["workspace", priest.id, ""],
    queryFn: () => api.listWorkspaceItems({ priestId: priest.id, search: "" }),
  });
  const items = itemsQuery.data?.items ?? [];
  const reviewCount = (allQuery.data?.items ?? []).filter(
    (i) => i.ocrStatus === "needs_review",
  ).length;
  const shown = items.filter((i) =>
    filter === "all"
      ? true
      : filter === "review"
        ? i.ocrStatus === "needs_review"
        : filter === "ebe_agba"
          ? i.category === "ebe_agba"
          : i.workType === filter,
  );
  const [capture, setCapture] = useState<{ blob: Blob; url: string } | null>(null);
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const libraryRef = useRef<HTMLInputElement | null>(null);

  const onPick = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file || !file.type.startsWith("image/")) return;
    const blob = await compressPhoto(file);
    setCapture({ blob, url: URL.createObjectURL(blob) });
  };

  const FILTERS: { id: WorkspaceFilter; label: string; yoruba?: boolean }[] = [
    { id: "all", label: "All" },
    { id: "ebe_agba", label: "Ẹ̀bẹ̀ Àgbà", yoruba: true },
    { id: "ose", label: "Òṣé", yoruba: true },
    { id: "etu", label: "Ẹ̀tù", yoruba: true },
    { id: "review", label: "Needs review" },
  ];

  return (
    <div className="screen-in pt-4">
      <p className="px-4 text-sm leading-relaxed text-[var(--dim)]">
        Your working pages, kept as photos with their words read out of them. Search finds words
        inside the photos too, the way Apple Photos does.
      </p>

      <div className="px-4 pt-3">
        <label className="flex min-h-12 items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3.5">
          <Ic name="search" size={19} className="shrink-0 text-[var(--dim)]" />
          <span className="sr-only">Search the workspace</span>
          <input
            {...FIELDS.listWorkspaceItems.search}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search words inside your photos…"
            className="min-w-0 flex-1 bg-transparent text-base text-[var(--text)] outline-none placeholder:text-[var(--dim)]"
          />
          {search ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setSearch("")}
              className="flex h-11 w-11 shrink-0 items-center justify-center text-[var(--dim)]"
            >
              <Ic name="close" size={17} />
            </button>
          ) : null}
        </label>
      </div>

      <div className="flex flex-wrap gap-2 px-4 pt-3" role="group" aria-label="Filter workspace">
        {FILTERS.map((f) => {
          const on = filter === f.id;
          return (
            <button
              key={f.id}
              type="button"
              aria-pressed={on}
              onClick={() => setFilter(f.id)}
              className={`flex min-h-11 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition active:scale-[0.98] ${
                on
                  ? "bg-[var(--accent)] text-white"
                  : "bg-[var(--surface)] text-[var(--text)] shadow-sm"
              }`}
              style={on ? { color: "var(--surface)" } : undefined}
            >
              <span className={f.yoruba ? "font-yoruba" : undefined}>{f.label}</span>
              {f.id === "review" && reviewCount > 0 ? (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--gold)] px-1 text-[11px] font-bold text-[#241d12]">
                  {reviewCount}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {filter === "all" && !search && reviewCount > 0 ? (
        <div className="px-4 pt-4">
          <button
            type="button"
            onClick={() => setFilter("review")}
            className="flex w-full items-center gap-3 rounded-3xl bg-amber-50 p-4 text-left shadow-sm transition active:scale-[0.99] dark:bg-amber-950"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--gold)] text-[#241d12]">
              <Ic name="alert" size={20} />
            </span>
            <span className="flex-1">
              <span className="block font-display text-[15px] text-amber-900 dark:text-amber-100">
                {reviewCount} {reviewCount === 1 ? "page is" : "pages are"} waiting for a text
                check
              </span>
              <span className="block text-sm text-amber-800 dark:text-amber-200">
                The reader flagged lines it was unsure of. Open one to check them.
              </span>
            </span>
            <Ic name="chevron" size={18} className="text-amber-800 dark:text-amber-200" />
          </button>
        </div>
      ) : null}

      {itemsQuery.isPending ? (
        <div className="px-4">
          <ListSkeleton />
        </div>
      ) : shown.length === 0 ? (
        <div className="px-4 pt-10 text-center">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[var(--surface-2)] text-[var(--terra)]">
            <Ic name="gallery" size={26} />
          </span>
          <p className="mt-3 font-display text-base text-[var(--text)]">
            {search
              ? "No page holds that word."
              : filter === "review"
                ? "Nothing is waiting for a check."
                : "No pages filed here yet."}
          </p>
          <p className="mx-auto mt-1 max-w-[280px] text-sm leading-relaxed text-[var(--dim)]">
            {search
              ? "Try another word, a title, a tag or a client name."
              : "Capture a page below and its words are read as it is filed."}
          </p>
        </div>
      ) : (
        <>
          <SectionTitle>
            {filter === "all" && !search
              ? "Recent pages"
              : `${shown.length} ${shown.length === 1 ? "page" : "pages"}`}
          </SectionTitle>
          <div className="grid grid-cols-3 gap-2.5 px-4 stagger">
            {shown.map((item) => (
              <WorkspaceCell
                key={item.id}
                item={item}
                query={search}
                onOpen={() => openItem(item.id)}
              />
            ))}
          </div>
        </>
      )}

      <div className="sticky bottom-0 z-10 mt-6 bg-[var(--bg)]/95 px-4 pb-2 pt-3 backdrop-blur-sm">
        <div className="flex gap-2">
          <div className="flex-[1.3]">
            <GoldButton onClick={() => cameraRef.current?.click()}>
              <span className="flex items-center justify-center gap-2">
                <Ic name="camera" size={18} /> Capture a page
              </span>
            </GoldButton>
          </div>
          <button
            type="button"
            onClick={() => libraryRef.current?.click()}
            className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-[var(--surface)] px-3 font-display text-sm text-[var(--text)] shadow-sm transition active:scale-[0.98]"
          >
            <Ic name="gallery" size={18} /> Library
          </button>
        </div>
        <p className="mt-2 text-center text-xs text-[var(--dim)]">
          Photos only. Each photo is filed under Ẹ̀bẹ̀ Àgbà as Òṣé or Ẹ̀tù, and its words are read
          as it lands.
        </p>
      </div>

      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          void onPick(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={libraryRef}
        type="file"
        accept="image/*"
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          void onPick(e.target.files);
          e.target.value = "";
        }}
      />

      {capture ? (
        <Sheet title="File a page" onClose={() => setCapture(null)}>
          <WorkspaceItemForm
            priestId={priest.id}
            photo={capture}
            onDone={() => setCapture(null)}
          />
        </Sheet>
      ) : null}
    </div>
  );
}

function WorkspaceItemScreen({
  itemId,
  priest,
  openClient,
  goBack,
}: {
  itemId: number;
  priest: Priest;
  openClient: (id: number) => void;
  goBack: () => void;
}) {
  const queryClient = useQueryClient();
  const detail = useQuery({
    queryKey: ["workspaceItem", itemId],
    queryFn: () => api.getWorkspaceItem({ itemId }),
  });
  const [viewerOpen, setViewerOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [reading, setReading] = useState(false);
  const del = useMutation({
    mutationFn: async () => api.deleteWorkspaceItem({ itemId }),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      goBack();
    },
  });

  if (detail.isPending) return <ListSkeleton />;
  if (detail.isError || !detail.data) {
    return (
      <div className="px-4 pt-10 text-center">
        <p className="font-display text-base text-[var(--text)]">This page could not be opened.</p>
        <p className="mx-auto mt-1 max-w-[280px] text-sm leading-relaxed text-[var(--dim)]">
          Check your connection and try again.
        </p>
        <div className="mt-4 flex justify-center">
          <PrimaryButton onClick={() => void detail.refetch()}>Try again</PrimaryButton>
        </div>
      </div>
    );
  }

  const item = detail.data.item;
  const sessionLabel = detail.data.sessionLabel;
  const unsureSet = new Set(item.unsureLines.map((l) => l.trim()));
  const lines = item.ocrText.split("\n");

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(item.ocrText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // The clipboard is not available here; the words stay on screen to read.
    }
  };

  const readNow = async () => {
    setReading(true);
    try {
      const blob = await (await fetch(item.url)).blob();
      const { dataBase64, mimeType } = await fileToBase64(blob);
      const res = await api.readPhotoText({ dataBase64, mimeType });
      await api.updateWorkspaceItem({
        itemId: item.id,
        title: item.title,
        category: item.category,
        workType: item.workType === "etu" ? "etu" : "ose",
        tags: item.tags,
        date: item.date,
        clientId: item.clientId,
        sessionId: item.sessionId,
        ocrText: res.text,
        unsureLines: res.unsureLines,
        wasRead: true,
      });
      void queryClient.invalidateQueries();
    } catch {
      // The page stays unread; the button can be tapped again.
    }
    setReading(false);
  };

  return (
    <div className="screen-in">
      <button
        type="button"
        onClick={() => setViewerOpen(true)}
        aria-label="View this page full screen"
        className="relative block w-full"
      >
        <img src={item.url} alt="The filed page" className="h-72 w-full object-cover" />
        <span className="absolute bottom-3 right-3 rounded-full bg-black/55 px-3 py-1.5 text-xs font-semibold text-white">
          Tap to view full screen
        </span>
      </button>

      <div className="px-4 pt-4">
        <h1 className="font-display text-xl leading-tight text-[var(--text)]">
          {item.title || "Untitled page"}
        </h1>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span
            className="font-yoruba inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-2.5 py-1 text-xs font-semibold"
            style={{ color: "var(--gold-soft)" }}
          >
            {workspaceCategoryLabel(item.category)}
          </span>
          <span className="font-yoruba inline-flex items-center rounded-full bg-[var(--gold-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--terra)]">
            {workspaceTypeLabel(item.workType)}
          </span>
          {item.ocrStatus === "needs_review" ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-100">
              <Ic name="alert" size={12} /> Needs a text check
            </span>
          ) : item.ocrStatus === "pending" ? (
            <span className="inline-flex items-center rounded-full bg-[var(--surface-2)] px-2.5 py-1 text-xs font-semibold text-[var(--dim)]">
              Not read yet
            </span>
          ) : null}
          {item.date ? (
            <span className="inline-flex items-center rounded-full bg-[var(--surface-2)] px-2.5 py-1 text-xs font-semibold text-[var(--dim)]">
              {fmtDate(item.date)}
            </span>
          ) : null}
        </div>
        {item.tags ? (
          <p className="mt-2 text-sm text-[var(--dim)]">{item.tags}</p>
        ) : null}

        {item.clientId ? (
          <button
            type="button"
            onClick={() => openClient(item.clientId!)}
            className="mt-4 flex w-full items-center gap-3 rounded-3xl bg-[var(--surface)] p-3.5 text-left shadow-sm transition active:scale-[0.99]"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--gold-soft)] font-display text-sm text-[var(--terra)]">
              {initials(item.clientName || "Client")}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-display text-[15px] text-[var(--text)]">
                {item.clientName || "Linked client"}
              </span>
              <span className="block text-sm text-[var(--dim)]">Open the client file</span>
            </span>
            <Ic name="chevron" size={18} className="text-[var(--dim)]" />
          </button>
        ) : null}
        {sessionLabel ? (
          <p className="mt-2.5 flex items-center gap-2 rounded-2xl bg-[var(--surface-2)] px-3.5 py-2.5 text-sm font-semibold text-[var(--text)]">
            <Ic name="sessions" size={16} className="text-[var(--terra)]" />
            <span className="font-yoruba">{sessionLabel}</span>
          </p>
        ) : null}
      </div>

      <SectionTitle
        action={
          item.ocrText ? (
            <button
              type="button"
              onClick={() => void copyText()}
              className="flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--surface)] px-3.5 text-sm font-semibold text-[var(--text)] shadow-sm"
            >
              {copied ? (
                <>
                  <Ic name="check" size={15} className="text-[var(--green)]" /> Copied
                </>
              ) : (
                <>
                  <Ic name="copy" size={15} /> Copy text
                </>
              )}
            </button>
          ) : undefined
        }
      >
        Words in this photo
      </SectionTitle>
      <div className="px-4">
        <div className="rounded-3xl bg-[var(--surface)] p-4 shadow-sm">
          {item.ocrText ? (
            <>
              <div className="font-yoruba text-[15px] leading-relaxed text-[var(--text)]">
                {lines.map((line, i) =>
                  line.trim() === "" ? (
                    <div key={i} className="h-3" />
                  ) : (
                    <p
                      key={i}
                      className={
                        unsureSet.has(line.trim())
                          ? "-mx-1.5 rounded-md bg-amber-100/80 px-1.5 py-0.5 dark:bg-amber-950"
                          : undefined
                      }
                    >
                      {line}
                    </p>
                  ),
                )}
              </div>
              {item.unsureLines.length > 0 ? (
                <p className="mt-3 border-t border-[var(--border)] pt-3 text-sm leading-relaxed text-[var(--dim)]">
                  Lines shaded in gold were hard to read. Open the editor, check them against the
                  photo, and correct the words.
                </p>
              ) : null}
            </>
          ) : (
            <div className="text-center">
              <p className="text-sm leading-relaxed text-[var(--dim)]">
                No words have been read in this photo yet.
              </p>
              <div className="mt-3 flex justify-center">
                <PrimaryButton onClick={() => void readNow()} disabled={reading}>
                  {reading ? "Reading…" : "Read the words now"}
                </PrimaryButton>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="px-4 pt-5">
        <PrimaryButton onClick={() => setEditing(true)}>
          <span className="flex items-center gap-2">
            <Ic name="edit" size={17} /> Edit this page
          </span>
        </PrimaryButton>
        {confirmDelete ? (
          <div className="fade-in mt-3 rounded-2xl bg-red-50 p-3.5 dark:bg-red-950" role="alert">
            <p className="text-sm font-semibold text-red-800 dark:text-red-200">
              Delete this page for good? The photo and its words go with it.
            </p>
            <div className="mt-2.5 flex gap-2">
              <button
                type="button"
                onClick={() => del.mutate()}
                disabled={del.isPending}
                className="flex min-h-11 flex-1 items-center justify-center rounded-full bg-red-700 font-display text-sm text-white disabled:opacity-60"
              >
                {del.isPending ? "Deleting…" : "Delete"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="flex min-h-11 flex-1 items-center justify-center rounded-full bg-[var(--surface)] font-display text-sm text-[var(--text)]"
              >
                Keep it
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="mt-2 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full text-sm font-semibold text-red-700 dark:text-red-300"
          >
            <Ic name="trash" size={15} /> Delete this page
          </button>
        )}
      </div>

      {viewerOpen ? (
        <PhotoViewer url={item.url} title="Workspace page" onClose={() => setViewerOpen(false)} />
      ) : null}
      {editing ? (
        <Sheet title="Edit workspace page" onClose={() => setEditing(false)}>
          <WorkspaceItemForm
            priestId={priest.id}
            existing={item}
            onDone={() => setEditing(false)}
          />
        </Sheet>
      ) : null}
    </div>
  );
}

function ClientWorkspaceDocs({
  priestId,
  clientId,
  openItem,
}: {
  priestId: number;
  clientId: number;
  openItem: (id: number) => void;
}) {
  const q = useQuery({
    queryKey: ["workspace", priestId, "client", clientId],
    queryFn: () => api.listWorkspaceItems({ priestId, clientId }),
  });
  const items = q.data?.items ?? [];
  if (items.length === 0) return null;
  return (
    <>
      <SectionTitle>Workspace documents</SectionTitle>
      <div className="grid grid-cols-3 gap-2.5 px-4 stagger">
        {items.map((item) => (
          <WorkspaceCell key={item.id} item={item} query="" onOpen={() => openItem(item.id)} />
        ))}
      </div>
    </>
  );
}

/* ---------------- sheet forms ---------------- */

function ClientForm({
  priestId,
  existing,
  onDone,
}: {
  priestId: number;
  existing?: Client;
  onDone: (client: Client) => void;
}) {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const [fullName, setFullName] = useState(existing?.fullName ?? "");
  const [motherName, setMotherName] = useState(existing?.motherName ?? "");
  const [dob, setDob] = useState(existing?.dob ?? "");
  const [occupation, setOccupation] = useState(existing?.occupation ?? "");
  const [location, setLocation] = useState(existing?.location ?? "");
  const [whatsapp, setWhatsapp] = useState(existing?.whatsapp ?? "");
  const [label, setLabel] = useState(existing?.label ?? "client");
  const [oduName, setOduName] = useState(existing?.oduName ?? "");
  const [nextStep, setNextStep] = useState(existing?.nextStep ?? "");
  const [nextStepDate, setNextStepDate] = useState(existing?.nextStepDate ?? "");
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [status, setStatus] = useState(existing?.status ?? "active");

  const save = useMutation({
    mutationFn: async () => {
      if (existing) {
        const res = await api.updateClient({
          clientId: existing.id,
          fullName,
          motherName,
          dob,
          occupation,
          location,
          whatsapp,
          label: label as "client" | "omo_awo",
          oduName,
          status: status as "active" | "completed" | "archived",
          nextStep,
          nextStepDate,
          notes,
        });
        return res.client;
      }
      const res = await api.createClient({
        priestId,
        fullName,
        motherName,
        dob,
        occupation,
        location,
        whatsapp,
        label: label as "client" | "omo_awo",
        oduName,
        nextStep,
        nextStepDate,
        notes,
      });
      return res.client;
    },
    onSuccess: (client) => {
      void queryClient.invalidateQueries();
      onDone(client);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not save. Try again."),
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!fullName.trim()) {
          setError("Please enter the client's full name.");
          return;
        }
        save.mutate();
      }}
    >
      <FieldError message={error} />
      <TextField label="Full name" {...FIELDS.createClient.fullName} value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="e.g. Adewale Johnson" autoFocus={!existing} />
      <TextField label="Mother's name" {...FIELDS.createClient.motherName} value={motherName} onChange={(e) => setMotherName(e.target.value)} placeholder="e.g. Folashade Johnson" />
      <TextField label="Date of birth" type="date" {...FIELDS.createClient.dob} value={dob} onChange={(e) => setDob(e.target.value)} />
      <TextField label="Occupation" {...FIELDS.createClient.occupation} value={occupation} onChange={(e) => setOccupation(e.target.value)} placeholder="e.g. Trader" />
      <TextField label="Location" {...FIELDS.createClient.location} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Town / area" />
      <TextField label="WhatsApp link or number" {...FIELDS.createClient.whatsapp} value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="e.g. 0803 000 0000 or wa.me link" inputMode="tel" />
      <div className="mb-3.5">
        <span id="client-label-label" className="mb-1.5 block text-sm font-semibold text-[var(--dim)]">
          Label
        </span>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-labelledby="client-label-label">
          <button
            type="button"
            role="radio"
            aria-checked={label === "client"}
            onClick={() => setLabel("client")}
            className={`min-h-12 rounded-2xl border px-3.5 py-2.5 text-left transition active:scale-[0.99] ${
              label === "client"
                ? "border-[var(--gold)] bg-[var(--gold-soft)]"
                : "border-[var(--border)] bg-[var(--surface-2)]"
            }`}
          >
            <span className="block font-display text-[15px] text-[var(--text)]">Client</span>
            <span className="block text-xs leading-snug text-[var(--dim)]">A plain client of the house</span>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={label === "omo_awo"}
            onClick={() => setLabel("omo_awo")}
            className={`min-h-12 rounded-2xl border px-3.5 py-2.5 text-left transition active:scale-[0.99] ${
              label === "omo_awo"
                ? "border-[var(--accent)] bg-[var(--accent)]"
                : "border-[var(--border)] bg-[var(--surface-2)]"
            }`}
          >
            <span
              className="block font-yoruba text-[16px] font-semibold"
              style={label === "omo_awo" ? { color: "var(--gold-soft)" } : { color: "var(--accent)" }}
            >
              Ọmọ Awo
            </span>
            <span
              className="block text-xs leading-snug"
              style={label === "omo_awo" ? { color: "var(--gold-soft)" } : { color: "var(--dim)" }}
            >
              An initiate of the house
            </span>
          </button>
        </div>
      </div>
      {label === "omo_awo" ? (
        <div className="fade-in mb-3.5">
          <label htmlFor="f-odu-of-initiation" className="mb-1.5 block text-sm font-semibold text-[var(--dim)]">
            Odu of initiation
          </label>
          <input
            id="f-odu-of-initiation"
            {...FIELDS.createClient.oduName}
            value={oduName}
            onChange={(e) => setOduName(e.target.value)}
            placeholder="e.g. Ògúndá Méjì"
            className="font-yoruba min-h-12 w-full rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-3 text-[17px] text-[var(--text)] outline-none placeholder:text-[var(--dim)] focus:border-[var(--gold)]"
          />
          <p className="mt-1.5 text-sm leading-relaxed text-[var(--dim)]">
            The Odu of their initiation, kept exactly as you write it, tone marks and all.
          </p>
        </div>
      ) : null}
      <TextField label="What is next (optional)" {...FIELDS.createClient.nextStep} value={nextStep} onChange={(e) => setNextStep(e.target.value)} placeholder="e.g. Ebó on Saturday" />
      <TextField label="Next step date (optional)" type="date" value={nextStepDate} onChange={(e) => setNextStepDate(e.target.value)} />
      <AreaField label="General notes (optional)" {...FIELDS.createClient.notes} value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder="Anything to keep on this file…" />
      {existing ? (
        <SelectField label="File status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="active">Active</option>
          <option value="completed">Completed</option>
          <option value="archived">Archived</option>
        </SelectField>
      ) : null}
      <GoldButton type="submit" disabled={save.isPending}>
        {save.isPending ? "Saving…" : existing ? "Save changes" : "Open client file"}
      </GoldButton>
    </form>
  );
}

function NextStepForm({ client, onDone }: { client: Client; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const [nextStep, setNextStep] = useState(client.nextStep);
  const [nextStepDate, setNextStepDate] = useState(client.nextStepDate);

  const save = useMutation({
    mutationFn: async () =>
      api.updateClient({
        clientId: client.id,
        fullName: client.fullName,
        motherName: client.motherName,
        dob: client.dob,
        occupation: client.occupation,
        location: client.location,
        whatsapp: client.whatsapp,
        label: client.label as "client" | "omo_awo",
        oduName: client.oduName,
        status: client.status as "active" | "completed" | "archived",
        nextStep,
        nextStepDate,
        notes: client.notes,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not save. Try again."),
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <FieldError message={error} />
      <TextField label="What is next for this client" value={nextStep} onChange={(e) => setNextStep(e.target.value)} placeholder="e.g. Come for follow-up idafa" autoFocus />
      <TextField label="Date" type="date" value={nextStepDate} onChange={(e) => setNextStepDate(e.target.value)} />
      <GoldButton type="submit" disabled={save.isPending}>
        {save.isPending ? "Saving…" : "Save next step"}
      </GoldButton>
    </form>
  );
}

function SessionForm({
  priestId,
  fixedClient,
  existing,
  onDone,
}: {
  priestId: number;
  fixedClient?: Client;
  existing?: Session;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const clientsQuery = useQuery({
    queryKey: ["clients", priestId, ""],
    queryFn: () => api.listClients({ priestId, search: "" }),
    enabled: !fixedClient && !existing,
  });
  const [error, setError] = useState("");
  const [clientId, setClientId] = useState<number>(fixedClient?.id ?? existing?.clientId ?? 0);
  const [date, setDate] = useState(existing?.date ?? todayStr());
  const [kind, setKind] = useState(existing?.kind ?? "Idafa");
  const [oduName, setOduName] = useState(existing?.oduName ?? "");
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [guidance, setGuidance] = useState(existing?.guidance ?? "");
  const [sessionNextStep, setSessionNextStep] = useState(existing?.nextStep ?? "");
  const [followUpDate, setFollowUpDate] = useState(existing?.followUpDate ?? "");
  const [share, setShare] = useState(existing?.shareWithClient ?? false);
  const [voice, setVoice] = useState<VoiceState>({ kind: "keep" });
  const [recording, setRecording] = useState(false);
  const [pendingMedia, setPendingMedia] = useState<PendingMedia[]>([]);
  const [removedMediaIds, setRemovedMediaIds] = useState<number[]>([]);
  const createdIdRef = useRef(0);

  const clients = clientsQuery.data?.clients ?? [];
  const effectiveClientId = clientId || clients[0]?.id || 0;

  const save = useMutation({
    mutationFn: async () => {
      let sessionId = existing?.id ?? createdIdRef.current;
      if (sessionId) {
        await api.updateSession({
          sessionId,
          date,
          oduName,
          kind,
          notes,
          guidance,
          nextStep: sessionNextStep,
          followUpDate,
          shareWithClient: share,
        });
      } else {
        const res = await api.addSession({
          clientId: effectiveClientId,
          date,
          oduName,
          kind,
          notes,
          guidance,
          nextStep: sessionNextStep,
          followUpDate,
          shareWithClient: share,
        });
        sessionId = res.session.id;
        createdIdRef.current = sessionId;
      }
      // The voice note rides with the session: a fresh recording replaces
      // the old one, and a marked removal deletes it.
      if (voice.kind === "new") {
        const { dataBase64, mimeType } = await fileToBase64(voice.blob);
        await api.saveSessionVoiceNote({
          sessionId,
          dataBase64,
          mimeType: mimeType || voice.blob.type,
          durationSec: voice.durationSec,
        });
        setVoice({ kind: "keep" });
      } else if (voice.kind === "removed" && existing?.hasVoiceNote) {
        await api.deleteSessionVoiceNote({ sessionId });
        setVoice({ kind: "keep" });
      }
      for (const mediaId of removedMediaIds) {
        await api.deleteSessionMedia({ mediaId });
      }
      if (removedMediaIds.length > 0) setRemovedMediaIds([]);
      // Gallery items save one by one so each thumbnail shows its own
      // progress. One that fails stays in the sheet, marked, ready to retry.
      let failedCount = 0;
      for (const item of pendingMedia) {
        setPendingMedia((prev) =>
          prev.map((p) => (p.tempId === item.tempId ? { ...p, status: "saving" as const } : p)),
        );
        try {
          const { dataBase64, mimeType } = await fileToBase64(item.blob);
          await api.addSessionMedia({
            sessionId,
            kind: item.kind,
            dataBase64,
            mimeType: mimeType || item.blob.type,
            durationSec: item.durationSec,
          });
          setPendingMedia((prev) => prev.filter((p) => p.tempId !== item.tempId));
        } catch {
          failedCount++;
          setPendingMedia((prev) =>
            prev.map((p) => (p.tempId === item.tempId ? { ...p, status: "failed" as const } : p)),
          );
        }
      }
      if (failedCount > 0) {
        throw new Error(
          "The session saved, but a gallery item could not be saved. Check your connection and tap save again to retry it.",
        );
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries();
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not save. Try again."),
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (recording) {
          setError("Stop the voice note first, then save the session.");
          return;
        }
        if (!existing && !createdIdRef.current && !effectiveClientId) {
          setError("Add a client first, then record the session on their file.");
          return;
        }
        save.mutate();
      }}
    >
      <FieldError message={error} />
      {!fixedClient && !existing ? (
        <SelectField
          label="Client"
          value={String(effectiveClientId)}
          onChange={(e) => setClientId(Number(e.target.value))}
        >
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.fullName}
            </option>
          ))}
        </SelectField>
      ) : null}
      <TextField label="Date" type="date" {...FIELDS.addSession.date} value={date} onChange={(e) => setDate(e.target.value)} />
      <SelectField label="Session type" value={kind} onChange={(e) => setKind(e.target.value)}>
        {SESSION_KINDS.map((k) => (
          <option key={k} value={k}>
            {k}
          </option>
        ))}
      </SelectField>
      <TextField
        label="Odù that came out (optional)"
        {...FIELDS.addSession.oduName}
        value={oduName}
        onChange={(e) => setOduName(e.target.value)}
        placeholder="e.g. Ògúndá Méjì"
        list="odu-list"
      />
      <datalist id="odu-list">
        {MEJI.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>
      <AreaField label="Session notes" {...FIELDS.addSession.notes} value={notes} onChange={(e) => setNotes(e.target.value)} rows={4} placeholder="What was discussed, what you observed…" />
      <AreaField label="Guidance / what was prescribed" {...FIELDS.addSession.guidance} value={guidance} onChange={(e) => setGuidance(e.target.value)} rows={3} placeholder="Ebó, work, or counsel given…" />
      <TextField label="Work prescribed / next step (optional)" value={sessionNextStep} onChange={(e) => setSessionNextStep(e.target.value)} placeholder="e.g. Ebó on Saturday, then rest" />
      <TextField label="Follow-up date (optional)" type="date" value={followUpDate} onChange={(e) => setFollowUpDate(e.target.value)} />
      <p className="mb-3.5 -mt-1.5 text-sm leading-relaxed text-[var(--dim)]">
        A next step saved here becomes the client's follow-up. It shows on Home and on the client file until you mark it done.
      </p>
      <VoiceNoteEditor
        sessionId={existing?.id}
        hasExisting={existing?.hasVoiceNote ?? false}
        existingDurationSec={existing?.voiceDurationSec ?? 0}
        value={voice}
        onChange={setVoice}
        onRecordingChange={setRecording}
      />
      <MediaGalleryEditor
        sessionId={existing?.id}
        pending={pendingMedia}
        onPendingChange={setPendingMedia}
        removedIds={removedMediaIds}
        onRemovedIdsChange={setRemovedMediaIds}
      />
      <label className="mb-5 flex min-h-11 cursor-pointer items-center gap-3 rounded-2xl bg-[var(--surface-2)] px-4 py-3">
        <input
          type="checkbox"
          checked={share}
          onChange={(e) => setShare(e.target.checked)}
          className="h-5 w-5 accent-[#c9962e]"
          aria-label="Share this session with the client"
        />
        <span className="text-sm font-medium text-[var(--text)]">
          Share with client. They will see this session in their tracking view
        </span>
      </label>
      <GoldButton type="submit" disabled={save.isPending || recording}>
        {save.isPending
          ? pendingMedia.some((p) => p.status === "saving")
            ? "Saving gallery…"
            : "Saving…"
          : recording
            ? "Recording… stop the voice note to save"
            : existing
              ? "Save session"
              : "Record session"}
      </GoldButton>
    </form>
  );
}

function PaymentForm({
  priestId,
  fixedClient,
  fixedInvoice,
  onDone,
}: {
  priestId: number;
  fixedClient?: Client;
  fixedInvoice?: Invoice;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const clientsQuery = useQuery({
    queryKey: ["clients", priestId, ""],
    queryFn: () => api.listClients({ priestId, search: "" }),
    enabled: !fixedClient,
  });
  const [error, setError] = useState("");
  const [clientId, setClientId] = useState<number>(fixedClient?.id ?? 0);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayStr());
  const [method, setMethod] = useState("Transfer");
  const [purpose, setPurpose] = useState("");
  const [invoiceChoice, setInvoiceChoice] = useState<string>(
    fixedInvoice ? String(fixedInvoice.id) : "",
  );

  const clients = clientsQuery.data?.clients ?? [];
  const effectiveClientId = fixedClient?.id || clientId || clients[0]?.id || 0;

  const detailQuery = useQuery({
    queryKey: ["client", effectiveClientId],
    queryFn: () => api.getClient({ clientId: effectiveClientId }),
    enabled: effectiveClientId > 0 && !fixedInvoice,
  });
  const openInvoices = (detailQuery.data?.invoices ?? []).filter((i) => i.balance > 0);
  const chosenInvoiceId = fixedInvoice
    ? fixedInvoice.id
    : invoiceChoice === ""
      ? (openInvoices[0]?.id ?? null)
      : invoiceChoice === "none"
        ? null
        : Number(invoiceChoice);

  const save = useMutation({
    mutationFn: async () =>
      api.addPayment({
        clientId: effectiveClientId,
        amount: Number.parseInt(amount, 10) || 0,
        date,
        method,
        purpose,
        invoiceId: chosenInvoiceId,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not save. Try again."),
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!effectiveClientId) {
          setError("Add a client first, then record their payment.");
          return;
        }
        if (!amount || Number.parseInt(amount, 10) <= 0) {
          setError("Enter the amount the client paid.");
          return;
        }
        save.mutate();
      }}
    >
      <FieldError message={error} />
      {!fixedClient ? (
        <SelectField
          label="Client"
          value={String(effectiveClientId)}
          onChange={(e) => setClientId(Number(e.target.value))}
        >
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.fullName}
            </option>
          ))}
        </SelectField>
      ) : null}
      <TextField label="Amount paid (₦)" type="number" inputMode="numeric" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 50000" autoFocus />
      <TextField label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      <SelectField label="How they paid" value={method} onChange={(e) => setMethod(e.target.value)}>
        {PAYMENT_METHODS.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </SelectField>
      {fixedInvoice ? (
        <p className="mb-3.5 rounded-2xl bg-[var(--gold-soft)] px-4 py-3 text-sm leading-relaxed text-[var(--text)]">
          This payment goes on invoice <span className="font-display">{fixedInvoice.number}</span>. Balance on
          it now: <span className="font-display">{fmtMoney(fixedInvoice.balance)}</span>. Part payment is fine;
          the invoice updates itself.
        </p>
      ) : openInvoices.length > 0 ? (
        <SelectField
          label="Put this payment on"
          value={invoiceChoice === "" ? String(openInvoices[0]?.id ?? "none") : invoiceChoice}
          onChange={(e) => setInvoiceChoice(e.target.value)}
        >
          {openInvoices.map((i) => (
            <option key={i.id} value={i.id}>
              {i.number} · balance {fmtMoney(i.balance)}
            </option>
          ))}
          <option value="none">No invoice, general payment</option>
        </SelectField>
      ) : null}
      <TextField label="For what (optional)" {...FIELDS.addPayment.purpose} value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="e.g. Idafa sitting, ebó materials" />
      <GoldButton type="submit" disabled={save.isPending}>
        {save.isPending ? "Saving…" : "Record payment"}
      </GoldButton>
    </form>
  );
}

function PriestForm({
  existing,
  onDone,
}: {
  existing?: Priest;
  onDone: (priest: Priest) => void;
}) {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const [name, setName] = useState(existing?.name ?? "");
  const [templeName, setTempleName] = useState(existing?.templeName ?? "");
  const [title, setTitle] = useState(existing?.title ?? "Babalawo");
  const [location, setLocation] = useState(existing?.location ?? "");
  const [whatsapp, setWhatsapp] = useState(existing?.whatsapp ?? "");
  const [pin, setPin] = useState("");

  const save = useMutation({
    mutationFn: async () => {
      if (existing) {
        const res = await api.updatePriest({
          priestId: existing.id,
          name,
          templeName,
          title,
          location,
          whatsapp,
        });
        return res.priest;
      }
      const res = await api.createPriest({ name, templeName, title, location, whatsapp, pin });
      return res.priest;
    },
    onSuccess: (priest) => {
      void queryClient.invalidateQueries();
      onDone(priest);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not save. Try again."),
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) {
          setError("Please enter the Babalawo's name.");
          return;
        }
        if (!templeName.trim()) {
          setError("Please enter the temple name.");
          return;
        }
        if (!existing && !/^\d{4,8}$/.test(pin)) {
          setError("Set a sign-in PIN of 4 to 8 digits. You will use it every time you open your temple.");
          return;
        }
        save.mutate();
      }}
    >
      <FieldError message={error} />
      <TextField label="Your name" {...FIELDS.createPriest.name} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Ifayemi Adebayo" autoFocus />
      <TextField label="Temple name" {...FIELDS.createPriest.templeName} value={templeName} onChange={(e) => setTempleName(e.target.value)} placeholder="Your temple's name" />
      <SelectField label="Title" value={title} onChange={(e) => setTitle(e.target.value)}>
        <option value="Babalawo">Babalawo</option>
        <option value="Iyanifa">Iyanifa</option>
        <option value="Awo">Awo</option>
        <option value="Olorisa">Olorisa</option>
      </SelectField>
      <TextField label="Location" {...FIELDS.createPriest.location} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Town / city" />
      <TextField label="WhatsApp link or number" {...FIELDS.createPriest.whatsapp} value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="Clients can reach you here" inputMode="tel" />
      {!existing ? (
        <>
          <TextField label="Sign-in PIN (4 to 8 digits)" {...FIELDS.createPriest.pin} value={pin} onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, ""))} placeholder="e.g. 2580" inputMode="numeric" type="password" />
          <p className="mb-3.5 -mt-1.5 text-sm leading-relaxed text-[var(--dim)]">
            This PIN is yours alone. It keeps your temple's files apart from every other Babalawo on this app.
          </p>
        </>
      ) : null}
      <GoldButton type="submit" disabled={save.isPending}>
        {save.isPending ? "Saving…" : existing ? "Save temple" : "Create my temple"}
      </GoldButton>
    </form>
  );
}

/* ---------------- screens ---------------- */

function HomeScreen({
  priest,
  openClient,
  setSheet,
  goTab,
  openWorkspace,
}: {
  priest: Priest;
  openClient: (id: number) => void;
  setSheet: (s: Sheet) => void;
  goTab: (t: Tab) => void;
  openWorkspace: () => void;
}) {
  const queryClient = useQueryClient();
  const dash = useQuery({
    queryKey: ["dashboard", priest.id],
    queryFn: () => api.getDashboard({ priestId: priest.id }),
  });
  const d = dash.data;
  const receivedAnim = useCountUp(d?.totalReceived ?? 0);
  const owedAnim = useCountUp(d?.totalOutstanding ?? 0);
  const markDone = useMutation({
    mutationFn: async (clientId: number) => api.markFollowUpDone({ clientId }),
    onSuccess: () => void queryClient.invalidateQueries(),
  });

  return (
    <div className="screen-in">
      <div className="relative overflow-hidden">
        <img src={heroArt} alt="Carved opon Ifá tray with palm nuts and cowries on adire cloth" className="h-44 w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#141b31]/85 via-[#141b31]/25 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-4 pb-3">
          <p className="font-yoruba text-sm italic text-[var(--gold-soft)]">Káàbọ̀, welcome back</p>
          <h1 className="font-display text-[22px] leading-tight text-white">{priest.templeName}</h1>
          <p className="text-sm text-white/80">
            {priest.title} {priest.name}
            {priest.location ? ` · ${priest.location}` : ""}
          </p>
        </div>
      </div>

      {dash.isPending ? (
        <ListSkeleton />
      ) : dash.isError ? (
        <div className="px-4 pt-6">
          <FieldError message="Could not load your temple book. Pull to try again, or reopen the app." />
          <PrimaryButton onClick={() => void dash.refetch()}>Try again</PrimaryButton>
        </div>
      ) : d ? (
        <>
          <div className="grid grid-cols-4 gap-2 px-4 pt-4">
            {[
              { label: "Clients", value: String(d.clientCount), icon: <Ic name="clients" size={17} /> },
              { label: "Sessions this week", value: String(d.sessionsThisWeek), icon: <Ic name="sessions" size={17} /> },
              { label: "Received", value: fmtMoney(receivedAnim), icon: <Ic name="wallet" size={17} /> },
              { label: "Still owed", value: fmtMoney(owedAnim), icon: <Ic name="banknote" size={17} /> },
            ].map((s) => (
              <div key={s.label} className="rounded-3xl bg-[var(--surface)] px-2 py-3 text-center shadow-sm">
                <div className="mx-auto mb-1 flex h-7 w-7 items-center justify-center rounded-full bg-[var(--gold-soft)] text-[var(--terra)]">
                  {s.icon}
                </div>
                <p className="truncate font-display text-sm text-[var(--text)]">{s.value}</p>
                <p className="text-[11px] font-medium text-[var(--dim)]">{s.label}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2.5 px-4 pt-4">
            <button
              type="button"
              onClick={() => setSheet({ kind: "addClient" })}
              className="flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-[var(--accent)] px-3 font-display text-sm text-white transition active:scale-[0.98]"
              style={{ color: "var(--surface)" }}
            >
              <Ic name="plus" size={18} /> New client
            </button>
            <button
              type="button"
              onClick={() => setSheet({ kind: "addSession" })}
              className="flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-[var(--gold)] px-3 font-display text-sm text-[#241d12] transition active:scale-[0.98]"
            >
              <Ic name="edit" size={18} /> Record idafa
            </button>
            <button
              type="button"
              onClick={() => setSheet({ kind: "addCharge" })}
              className="flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-[var(--surface)] px-3 font-display text-sm text-[var(--text)] shadow-sm transition active:scale-[0.98]"
            >
              <Ic name="receipt" size={18} /> Add a charge
            </button>
            <button
              type="button"
              onClick={() => setSheet({ kind: "addPayment" })}
              className="flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-[var(--surface)] px-3 font-display text-sm text-[var(--text)] shadow-sm transition active:scale-[0.98]"
            >
              <Ic name="banknote" size={18} /> Record payment
            </button>
          </div>

          <div className="px-4 pt-2.5">
            <button
              type="button"
              onClick={openWorkspace}
              className="flex w-full items-center gap-3 rounded-3xl bg-[var(--surface)] p-3.5 text-left shadow-sm transition active:scale-[0.99]"
            >
              <span
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent)]"
                style={{ color: "var(--gold-soft)" }}
              >
                <Ic name="gallery" size={20} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-display text-[15px] text-[var(--text)]">Workspace</span>
                <span className="block truncate text-sm text-[var(--dim)]">
                  Your pages as photos, with their words read out of them
                </span>
              </span>
              <Ic name="chevron" size={18} className="text-[var(--dim)]" />
            </button>
          </div>

          {d.dueToday.length > 0 ? (
            <>
              <SectionTitle>Follow-ups due today</SectionTitle>
              <div className="space-y-2.5 px-4">
                {d.dueToday.map((c) => (
                  <div
                    key={c.id}
                    className="flex w-full items-center gap-3 rounded-3xl bg-[var(--surface)] p-3.5 shadow-sm"
                  >
                    <button
                      type="button"
                      onClick={() => openClient(c.id)}
                      aria-label={`Open ${c.fullName}'s file`}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200">
                        <Ic name="calendarTick" size={20} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-display text-[15px] text-[var(--text)]">{c.nextStep}</span>
                        <span className="block truncate text-sm text-[var(--dim)]">
                          {c.fullName} · {dueLabel(c.nextStepDate).text}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => markDone.mutate(c.id)}
                      disabled={markDone.isPending}
                      aria-label={`Mark follow-up done for ${c.fullName}`}
                      className="flex min-h-11 shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-3.5 text-sm font-display text-emerald-900 disabled:opacity-50 dark:bg-emerald-950 dark:text-emerald-200"
                    >
                      <Ic name="check" size={16} /> Done
                    </button>
                  </div>
                ))}
              </div>
            </>
          ) : null}

          <SectionTitle>Next steps due</SectionTitle>
          {d.dueSteps.length === 0 ? (
            <p className="px-4 text-sm text-[var(--dim)]">
              Nothing is due. When you set a next step on a client file, it will wait for you here.
            </p>
          ) : (
            <div className="space-y-2.5 px-4">
              {d.dueSteps.map((c) => {
                const due = dueLabel(c.nextStepDate);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => openClient(c.id)}
                    aria-label={`Open ${c.fullName}'s file`}
                    className="flex w-full items-center gap-3 rounded-3xl bg-[var(--surface)] p-3.5 text-left shadow-sm transition active:scale-[0.99]"
                  >
                    <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${due.overdue ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200" : "bg-[var(--gold-soft)] text-[var(--terra)]"}`}>
                      <Ic name="calendarTick" size={20} />
                    </div>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-display text-[15px] text-[var(--text)]">{c.nextStep}</span>
                      <span className="block truncate text-sm text-[var(--dim)]">
                        {c.fullName} · <span className={due.overdue ? "font-semibold text-red-700 dark:text-red-300" : ""}>{due.text}</span>
                      </span>
                    </span>
                    <Ic name="chevron" size={18} className="text-[var(--dim)]" />
                  </button>
                );
              })}
            </div>
          )}

          <SectionTitle
            action={
              <button type="button" onClick={() => goTab("sessions")} className="min-h-11 px-2 text-sm font-semibold text-[var(--terra)]" aria-label="See all sessions">
                See all
              </button>
            }
          >
            Recent sessions
          </SectionTitle>
          {d.recentSessions.length === 0 ? (
            <p className="px-4 text-sm text-[var(--dim)]">No sessions recorded yet.</p>
          ) : (
            <div className="space-y-2.5 px-4">
              {d.recentSessions.map((s) => (
                <SessionRow key={s.id} session={s} onOpen={() => openClient(s.clientId)} />
              ))}
            </div>
          )}

          <SectionTitle
            action={
              <button type="button" onClick={() => goTab("payments")} className="min-h-11 px-2 text-sm font-semibold text-[var(--terra)]" aria-label="See all payments">
                See all
              </button>
            }
          >
            Recent payments
          </SectionTitle>
          {d.recentPayments.length === 0 ? (
            <p className="px-4 pb-2 text-sm text-[var(--dim)]">No payments recorded yet.</p>
          ) : (
            <div className="space-y-2.5 px-4 pb-2">
              {d.recentPayments.map((p) => (
                <PaymentRow key={p.id} payment={p} onOpen={() => openClient(p.clientId)} />
              ))}
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}

function ClientsScreen({
  priest,
  openClient,
  setSheet,
}: {
  priest: Priest;
  openClient: (id: number) => void;
  setSheet: (s: Sheet) => void;
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "omo" | "plain" | "owing" | "due" | "recent">("all");
  const clientsQuery = useQuery({
    queryKey: ["clients", priest.id, search],
    queryFn: () => api.listClients({ priestId: priest.id, search }),
  });
  const today = todayStr();
  const monthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const clients = (clientsQuery.data?.clients ?? []).filter((c) => {
    if (filter === "omo") return c.label === "omo_awo";
    if (filter === "plain") return c.label !== "omo_awo";
    if (filter === "owing") return c.totalCharged - c.totalPaid > 0;
    if (filter === "due")
      return c.status === "active" && c.nextStep.trim() !== "" && c.nextStepDate !== "" && c.nextStepDate <= today;
    if (filter === "recent") return c.createdAt.slice(0, 10) >= monthAgo;
    return true;
  });

  return (
    <div className="screen-in px-4 pt-4">
      <div className="flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 shadow-sm">
        <Ic name="search" size={19} className="shrink-0 text-[var(--dim)]" />
        <input
          aria-label="Search clients"
          {...FIELDS.listClients.search}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, mother, place, Odu, passcode…"
          className="min-h-12 w-full bg-transparent text-[var(--text)] outline-none placeholder:text-[var(--dim)]"
        />
        {search ? (
          <button type="button" aria-label="Clear search" onClick={() => setSearch("")} className="flex h-11 w-11 items-center justify-center text-[var(--dim)]">
            <Ic name="close" size={18} />
          </button>
        ) : null}
      </div>

      <div className="mt-3 flex flex-wrap gap-2" role="tablist" aria-label="Filter client files">
        {(
          [
            { id: "all", label: "All" },
            { id: "omo", label: "Ọmọ Awo", yoruba: true },
            { id: "plain", label: "Clients" },
            { id: "owing", label: "Owing" },
            { id: "due", label: "Due for follow-up" },
            { id: "recent", label: "Recent" },
          ] as const
        ).map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={`min-h-11 rounded-full px-4 text-sm font-semibold transition ${
              filter === f.id
                ? "bg-[var(--accent)] text-white"
                : "bg-[var(--surface)] text-[var(--dim)] shadow-sm"
            } ${"yoruba" in f && f.yoruba ? "font-yoruba text-[15px]" : ""}`}
            style={filter === f.id ? { color: "var(--surface)" } : undefined}
          >
            {f.label}
          </button>
        ))}
      </div>

      {clientsQuery.isPending ? (
        <div className="mx-[-1rem]">
          <ListSkeleton />
        </div>
      ) : clients.length === 0 ? (
        <div className="mx-[-1rem]">
          <EmptyState
            icon={<Ic name="clients" size={26} />}
            title={search ? "No file matches" : "No client files yet"}
            body={
              search
                ? "Try another name, or check the passcode spelling."
                : "Open your first client file: name, mother's name, and the rest of the record, kept like a hospital file."
            }
            action={
              !search ? (
                <PrimaryButton onClick={() => setSheet({ kind: "addClient" })}>
                  <Ic name="plus" size={18} /> Open a client file
                </PrimaryButton>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="stagger space-y-2.5 pt-4">
          {clients.map((c) => (
            <ClientRow key={c.id} client={c} onOpen={() => openClient(c.id)} />
          ))}
        </div>
      )}
    </div>
  );
}

function SessionsScreen({
  priest,
  openClient,
  setSheet,
}: {
  priest: Priest;
  openClient: (id: number) => void;
  setSheet: (s: Sheet) => void;
}) {
  const sessionsQuery = useQuery({
    queryKey: ["sessions", priest.id],
    queryFn: () => api.listSessions({ priestId: priest.id }),
  });
  const sessions = sessionsQuery.data?.sessions ?? [];
  return (
    <div className="screen-in px-4 pt-4">
      {sessionsQuery.isPending ? (
        <div className="mx-[-1rem]">
          <ListSkeleton />
        </div>
      ) : sessions.length === 0 ? (
        <div className="mx-[-1rem]">
          <EmptyState
            icon={<Ic name="sessions" size={26} />}
            title="No sessions recorded"
            body="After each sitting, record the idafa here: the odù, your notes, and what was prescribed, all on the client's file."
            action={
              <PrimaryButton onClick={() => setSheet({ kind: "addSession" })}>
                <Ic name="plus" size={18} /> Record a session
              </PrimaryButton>
            }
          />
        </div>
      ) : (
        <div className="stagger space-y-2.5">
          {sessions.map((s) => (
            <SessionRow key={s.id} session={s} onOpen={() => openClient(s.clientId)} />
          ))}
        </div>
      )}
    </div>
  );
}

function PaymentsScreen({
  priest,
  openClient,
  openInvoice,
  setSheet,
}: {
  priest: Priest;
  openClient: (id: number) => void;
  openInvoice: (id: number) => void;
  setSheet: (s: Sheet) => void;
}) {
  const paymentsQuery = useQuery({
    queryKey: ["payments", priest.id],
    queryFn: () => api.listPayments({ priestId: priest.id }),
  });
  const invoicesQuery = useQuery({
    queryKey: ["invoices", priest.id],
    queryFn: () => api.listInvoices({ priestId: priest.id }),
  });
  const payments = paymentsQuery.data?.payments ?? [];
  const invoices = invoicesQuery.data?.invoices ?? [];
  return (
    <div className="screen-in">
      <div className="mx-4 mt-4 overflow-hidden rounded-3xl bg-[var(--accent)] p-5 shadow-sm">
        <p className="text-sm font-semibold uppercase tracking-wide text-white/60" style={{ color: "var(--gold-soft)" }}>
          Total received
        </p>
        <p className="font-display text-[30px] leading-tight text-white" style={{ color: "var(--surface)" }}>
          {paymentsQuery.isPending ? "…" : fmtMoney(paymentsQuery.data?.totalReceived ?? 0)}
        </p>
        <p className="text-sm text-white/70" style={{ color: "var(--gold-soft)" }}>
          Every payment your clients have made, kept on their files.
        </p>
      </div>
      {invoices.length > 0 ? (
        <div className="px-4">
          <SectionTitle>Invoices</SectionTitle>
          <div className="stagger space-y-2.5">
            {invoices.map((i) => (
              <InvoiceRow key={i.id} invoice={i} onOpen={() => openInvoice(i.id)} />
            ))}
          </div>
        </div>
      ) : null}
      <div className="px-4 pt-4">
        {paymentsQuery.isPending ? (
          <div className="mx-[-1rem]">
            <ListSkeleton />
          </div>
        ) : payments.length === 0 ? (
          <div className="mx-[-1rem]">
            <EmptyState
              icon={<Ic name="wallet" size={26} />}
              title="No payments yet"
              body="When a client pays, record it here: amount, date, and what it was for, so the balance on their file is always true."
              action={
                <PrimaryButton onClick={() => setSheet({ kind: "addPayment" })}>
                  <Ic name="plus" size={18} /> Record a payment
                </PrimaryButton>
              }
            />
          </div>
        ) : (
          <div className="stagger space-y-2.5">
            {payments.map((p) => (
              <PaymentRow key={p.id} payment={p} onOpen={() => openClient(p.clientId)} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function MoreScreen({
  priest,
  priests,
  switchPriest,
  setSheet,
  onSignOut,
  openWorkspace,
}: {
  priest: Priest;
  priests: Priest[];
  switchPriest: (id: number) => void;
  setSheet: (s: Sheet) => void;
  onSignOut: () => void;
  openWorkspace: () => void;
}) {
  return (
    <div className="screen-in px-4 pt-4">
      <div className="overflow-hidden rounded-3xl bg-[var(--surface)] shadow-sm">
        <img src={adireArt} alt="" className="h-16 w-full object-cover" />
        <div className="p-4">
          <p className="font-display text-lg text-[var(--text)]">{priest.templeName}</p>
          <p className="text-sm text-[var(--dim)]">
            {priest.title} {priest.name}
            {priest.location ? ` · ${priest.location}` : ""}
          </p>
          <button
            type="button"
            onClick={() => setSheet({ kind: "editPriest", priest })}
            className="mt-3 flex min-h-11 items-center gap-2 rounded-full bg-[var(--surface-2)] px-4 text-sm font-semibold text-[var(--text)]"
          >
            <Ic name="edit" size={16} /> Edit temple profile
          </button>
        </div>
      </div>

      <SectionTitle>Doors</SectionTitle>
      <div className="space-y-2.5">
        <button
          type="button"
          onClick={openWorkspace}
          className="flex w-full items-center gap-3 rounded-3xl bg-[var(--surface)] p-4 text-left shadow-sm transition active:scale-[0.99]"
        >
          <span
            className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--accent)]"
            style={{ color: "var(--gold-soft)" }}
          >
            <Ic name="gallery" size={20} />
          </span>
          <span className="flex-1">
            <span className="block font-display text-[15px] text-[var(--text)]">Workspace</span>
            <span className="block text-sm text-[var(--dim)]">
              <span className="font-yoruba">Ẹ̀bẹ̀ Àgbà</span> pages, photos with their words read out
            </span>
          </span>
          <Ic name="chevron" size={18} className="text-[var(--dim)]" />
        </button>
        <button
          type="button"
          onClick={() => setSheet({ kind: "settings" })}
          className="flex w-full items-center gap-3 rounded-3xl bg-[var(--surface)] p-4 text-left shadow-sm transition active:scale-[0.99]"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--gold-soft)] text-[var(--terra)]">
            <Ic name="settings" size={20} />
          </span>
          <span className="flex-1">
            <span className="block font-display text-[15px] text-[var(--text)]">Temple settings</span>
            <span className="block text-sm text-[var(--dim)]">Default charges, tracking view, your PIN</span>
          </span>
          <Ic name="chevron" size={18} className="text-[var(--dim)]" />
        </button>
      </div>

      <SectionTitle>Temples on this app</SectionTitle>
      <div className="space-y-2.5">
        {priests.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => switchPriest(p.id)}
            aria-label={`Switch to ${p.templeName}`}
            className="flex w-full items-center gap-3 rounded-3xl bg-[var(--surface)] p-4 text-left shadow-sm transition active:scale-[0.99]"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--accent)] text-[var(--gold-soft)]">
              <Ic name="landmark" size={20} />
            </span>
            <span className="flex-1">
              <span className="block font-display text-[15px] text-[var(--text)]">{p.templeName}</span>
              <span className="block text-sm text-[var(--dim)]">
                {p.title} {p.name}
              </span>
            </span>
            {p.id === priest.id ? (
              <span className="flex items-center gap-1 text-sm font-semibold text-[var(--green)]">
                <Ic name="check" size={17} /> Inside
              </span>
            ) : (
              <Ic name="chevron" size={18} className="text-[var(--dim)]" />
            )}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setSheet({ kind: "addPriest" })}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-3xl border border-dashed border-[var(--border)] bg-transparent px-4 font-display text-sm text-[var(--terra)]"
        >
          <Ic name="plus" size={18} /> Add another Babalawo's temple
        </button>
      </div>

      <button
        type="button"
        onClick={onSignOut}
        className="mt-6 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[var(--surface)] font-display text-[15px] text-[var(--text)] shadow-sm"
      >
        <Ic name="logout" size={18} /> Sign out of {priest.templeName}
      </button>

      <div className="mb-2 mt-4 rounded-3xl bg-[var(--surface-2)] p-4">
        <p className="flex items-center gap-2 font-display text-sm text-[var(--text)]">
          <Ic name="sparkles" size={16} className="text-[var(--gold)]" /> How this book works
        </p>
        <p className="mt-1.5 text-sm leading-relaxed text-[var(--dim)]">
          Every record here is written by the Babalawo himself. The app keeps the book, it does not cast or
          interpret. Each client file carries a passcode; the client sees only their own progress, the sessions
          you chose to share, their payments, and what is next.
        </p>
      </div>
    </div>
  );
}

/* ---------------- client file ---------------- */

function InfoRow({ label, value }: { label: string; value: string }) {
  if (!value) return null;
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <span className="text-sm font-medium text-[var(--dim)]">{label}</span>
      <span className="text-right font-display text-sm text-[var(--text)]">{value}</span>
    </div>
  );
}

function ClientDetailScreen({
  clientId,
  templeName,
  setSheet,
  goBack,
  openInvoice,
  openWorkspaceItem,
}: {
  clientId: number;
  templeName: string;
  setSheet: (s: Sheet) => void;
  goBack: () => void;
  openInvoice: (id: number) => void;
  openWorkspaceItem: (id: number) => void;
}) {
  const queryClient = useQueryClient();
  const detail = useQuery({
    queryKey: ["client", clientId],
    queryFn: () => api.getClient({ clientId }),
  });
  const [copied, setCopied] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [actionError, setActionError] = useState("");

  const regen = useMutation({
    mutationFn: async () => api.regeneratePasscode({ clientId }),
    onSuccess: () => {
      void queryClient.invalidateQueries();
    },
    onError: (e) => setActionError(e instanceof Error ? e.message : "Could not issue a new passcode."),
  });
  const deleteSession = useMutation({
    mutationFn: async (sessionId: number) => api.deleteSession({ sessionId }),
    onSuccess: () => void queryClient.invalidateQueries(),
    onError: (e) => setActionError(e instanceof Error ? e.message : "Could not delete the session."),
  });
  const deletePayment = useMutation({
    mutationFn: async (paymentId: number) => api.deletePayment({ paymentId }),
    onSuccess: () => void queryClient.invalidateQueries(),
    onError: (e) => setActionError(e instanceof Error ? e.message : "Could not delete the payment."),
  });
  const deleteCharge = useMutation({
    mutationFn: async (chargeId: number) => api.deleteCharge({ chargeId }),
    onSuccess: () => void queryClient.invalidateQueries(),
    onError: (e) => setActionError(e instanceof Error ? e.message : "Could not delete the charge."),
  });
  const markDone = useMutation({
    mutationFn: async () => api.markFollowUpDone({ clientId }),
    onSuccess: () => void queryClient.invalidateQueries(),
    onError: (e) => setActionError(e instanceof Error ? e.message : "Could not mark it done."),
  });

  if (detail.isPending) {
    return (
      <div className="screen-in">
        <ListSkeleton />
      </div>
    );
  }
  if (detail.isError || !detail.data) {
    return (
      <div className="screen-in px-4 pt-8 text-center">
        <p className="font-display text-base text-[var(--text)]">This file could not be opened.</p>
        <p className="mt-1 text-sm text-[var(--dim)]">It may have been deleted.</p>
        <div className="mt-4 flex justify-center">
          <PrimaryButton onClick={goBack}>Back to the book</PrimaryButton>
        </div>
      </div>
    );
  }

  const { client, sessions, payments, charges, invoices } = detail.data;
  const balance = Math.max(0, client.totalCharged - client.totalPaid);
  const progress =
    client.totalCharged > 0
      ? Math.min(100, Math.round((client.totalPaid / client.totalCharged) * 100))
      : 0;
  const openCharges = charges.filter((c) => c.invoiceId == null);
  const timeline = [
    ...sessions.map((s) => ({
      key: `s-${s.id}`,
      date: s.date,
      sort: s.date,
      icon: "sessions" as const,
      title: `${s.kind}${s.oduName ? ` · ${s.oduName}` : ""}`,
      body: s.guidance || s.nextStep || "",
    })),
    ...charges.map((c) => ({
      key: `c-${c.id}`,
      date: c.date,
      sort: c.date,
      icon: "receipt" as const,
      title: `Charge: ${c.title}`,
      body: fmtMoney(c.amount),
    })),
    ...payments.map((p) => ({
      key: `p-${p.id}`,
      date: p.date,
      sort: p.date,
      icon: "banknote" as const,
      title: `Payment received`,
      body: `${fmtMoney(p.amount)} · ${p.method}${p.invoiceNumber ? ` · ${p.invoiceNumber}` : ""}`,
    })),
    ...invoices.map((i) => ({
      key: `i-${i.id}`,
      date: i.issueDate,
      sort: i.issueDate,
      icon: "receipt" as const,
      title: `Invoice ${i.number} raised`,
      body: `${fmtMoney(i.total)} · ${i.status.replace("_", " ")}`,
    })),
  ].sort((a, b) => (b.sort === a.sort ? b.key.localeCompare(a.key) : b.sort.localeCompare(a.sort)));
  const wa = whatsappHref(client.whatsapp);
  const due = dueLabel(client.nextStepDate);
  // The client's door: this app's own address with their passcode in the
  // hash, so one tap on the link opens their record with the code filled in.
  const trackUrl = `${window.location.origin}${window.location.pathname}#track=${client.passcode}`;

  return (
    <div className="screen-in">
      <div className="px-4 pt-4">
        <div className="flex items-start gap-3">
          <Avatar name={client.fullName} size="lg" />
          <div className="min-w-0 flex-1 pt-1">
            <h1 className="font-display text-[21px] leading-tight text-[var(--text)]">{client.fullName}</h1>
            <p className="text-sm text-[var(--dim)]">
              {client.occupation || "Client"}
              {client.location ? ` · ${client.location}` : ""}
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              {statusChip(client.status)}
              {client.label === "omo_awo" ? <OmoAwoBadge /> : null}
              {client.label === "omo_awo" && client.oduName ? (
                <span className="font-yoruba text-[15px] font-semibold text-[var(--accent)]">{client.oduName}</span>
              ) : null}
            </div>
          </div>
        </div>

        {wa ? (
          <a
            href={wa}
            target="_blank"
            rel="noreferrer"
            aria-label={`Chat with ${client.fullName} on WhatsApp`}
            className="mt-4 flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-[#25d366] font-display text-[15px] text-[#0b3d20] transition active:scale-[0.99]"
          >
            <Ic name="whatsapp" size={20} /> Chat on WhatsApp
          </a>
        ) : null}

        <div className="ceremony mt-4 rounded-3xl bg-[var(--accent)] p-4 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--gold-soft)" }}>
                Client tracking passcode
              </p>
              <p className="mt-0.5 font-display text-[26px] tracking-[0.18em] text-white" style={{ color: "var(--surface)" }}>
                {client.passcode}
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                aria-label="Copy passcode"
                onClick={() => {
                  void navigator.clipboard?.writeText(client.passcode).catch(() => undefined);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1600);
                }}
                className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white"
                style={{ color: "var(--surface)" }}
              >
                {copied ? <Ic name="check" size={19} /> : <Ic name="copy" size={19} />}
              </button>
              <button
                type="button"
                aria-label="Issue a new passcode"
                onClick={() => regen.mutate()}
                disabled={regen.isPending}
                className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white disabled:opacity-50"
                style={{ color: "var(--surface)" }}
              >
                <Ic name="refresh" size={19} />
              </button>
            </div>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-white/75" style={{ color: "var(--gold-soft)" }}>
            Send your client the link below, together with this code. One tap on the link opens their
            tracking page with the code already filled in; they see only their own progress, payments and
            next step. A new code stops the old one at once.
          </p>
          <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl bg-white/10 px-3.5 py-2.5">
            <span className="min-w-0">
              <span className="block text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--gold-soft)" }}>
                Your client's tracking link
              </span>
              <span className="block truncate font-display text-[15px] tracking-wide text-white" style={{ color: "var(--surface)" }}>
                {trackUrl}
              </span>
            </span>
            <button
              type="button"
              aria-label="Copy tracking link"
              onClick={() => {
                void navigator.clipboard?.writeText(trackUrl).catch(() => undefined);
                setCopiedLink(true);
                window.setTimeout(() => setCopiedLink(false), 1600);
              }}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/15 text-white"
              style={{ color: "var(--surface)" }}
            >
              {copiedLink ? <Ic name="check" size={19} /> : <Ic name="copy" size={19} />}
            </button>
          </div>
          {wa ? (
            <a
              href={`${wa}${wa.includes("?") ? "&" : "?"}text=${encodeURIComponent(`Ẹ n lẹ́, ${client.fullName}. This is ${templeName}. Your tracking code is ${client.passcode}. Tap this link to open your record: ${trackUrl} — it opens with your code already filled in: your progress, your payments and what is next.`)}`}
              target="_blank"
              rel="noreferrer"
              aria-label={`Send ${client.fullName} their tracking link and code on WhatsApp`}
              className="mt-3 flex min-h-11 items-center justify-center gap-2 rounded-full bg-[#25d366] px-4 font-display text-sm text-[#0b3d20]"
            >
              <Ic name="whatsapp" size={18} /> Send link and code on WhatsApp
            </a>
          ) : null}
        </div>

        <FieldError message={actionError} />

        <div className="mt-4 divide-y divide-[var(--border)] rounded-3xl bg-[var(--surface)] px-4 py-1.5 shadow-sm">
          <InfoRow label="Mother's name" value={client.motherName} />
          <InfoRow label="Date of birth" value={client.dob ? fmtDate(client.dob) : ""} />
          <InfoRow label="Occupation" value={client.occupation} />
          <InfoRow label="Location" value={client.location} />
          <InfoRow label="WhatsApp" value={client.whatsapp} />
          <InfoRow label="File opened" value={fmtDate(client.createdAt.slice(0, 10))} />
        </div>
        {client.intakeFilledAt ? (
          <p className="mt-2.5 px-1 text-[13px] font-medium leading-relaxed text-[var(--dim)]">
            This client filled their own form on {fmtDate(client.intakeFilledAt.slice(0, 10))}.
          </p>
        ) : null}

        <button
          type="button"
          onClick={() => setSheet({ kind: "nextStep", client })}
          aria-label="Edit next step"
          className="mt-4 block w-full rounded-3xl bg-[var(--surface)] p-4 text-left shadow-sm transition active:scale-[0.99]"
        >
          <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
            <Ic name="calendar" size={15} /> What is next
          </span>
          {client.nextStep ? (
            <>
              <span className="mt-1 block font-display text-[16px] text-[var(--text)]">{client.nextStep}</span>
              <span className={`text-sm font-medium ${due.overdue ? "text-red-700 dark:text-red-300" : "text-[var(--terra)]"}`}>
                {due.text}
              </span>
            </>
          ) : (
            <span className="mt-1 block text-sm font-medium text-[var(--terra)]">Tap to set the next step</span>
          )}
        </button>

        {client.nextStep ? (
          <button
            type="button"
            onClick={() => markDone.mutate()}
            disabled={markDone.isPending}
            className="mt-2.5 flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-100 font-display text-sm text-emerald-900 disabled:opacity-50 dark:bg-emerald-950 dark:text-emerald-200"
          >
            <Ic name="check" size={17} /> Mark this follow-up done
          </button>
        ) : null}

        <div className="mt-4 rounded-3xl bg-[var(--surface)] p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
              <Ic name="wallet" size={15} /> Money on this file
            </span>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setSheet({ kind: "addCharge", clientId: client.id })}
                className="flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--surface-2)] px-3.5 text-sm font-display text-[var(--text)]"
              >
                <Ic name="plus" size={16} /> Charge
              </button>
              <button
                type="button"
                onClick={() => setSheet({ kind: "addPayment", clientId: client.id })}
                className="flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--gold-soft)] px-3.5 text-sm font-display text-[var(--terra)]"
              >
                <Ic name="plus" size={16} /> Payment
              </button>
            </div>
          </div>
          {client.totalCharged > 0 ? (
            <>
              <div className="mt-2 flex items-end justify-between">
                <p className="font-display text-[22px] text-[var(--text)]">{fmtMoney(client.totalPaid)} <span className="text-sm font-medium text-[var(--dim)]">paid</span></p>
                <p className="text-sm font-medium text-[var(--dim)]">of {fmtMoney(client.totalCharged)} charged</p>
              </div>
              <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-[var(--surface-2)]" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Payment progress">
                <div className="h-full rounded-full bg-[var(--gold)] transition-all" style={{ width: `${progress}%` }} />
              </div>
              <p className="mt-2 text-sm font-medium text-[var(--text)]">
                {balance > 0 ? `Balance to pay: ${fmtMoney(balance)}` : "Paid in full. Ẹ ṣé."}
              </p>
            </>
          ) : (
            <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
              No charges on this file yet. Add a charge for the work, then record payments against it as they
              come. The balance works itself out.
            </p>
          )}
          {charges.length > 0 ? (
            <div className="mt-3 space-y-2 border-t border-dashed border-[var(--border)] pt-3">
              {charges.map((c) => (
                <div key={c.id} className="flex items-center gap-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium text-[var(--text)]">{c.title}</span>
                    <span className="block text-xs text-[var(--dim)]">
                      {fmtDate(c.date)}
                      {c.invoiceNumber ? ` · on ${c.invoiceNumber}` : " · not invoiced yet"}
                    </span>
                  </span>
                  <span className="font-display text-[15px] text-[var(--text)]">{fmtMoney(c.amount)}</span>
                  {c.invoiceId == null ? (
                    <button
                      type="button"
                      onClick={() => deleteCharge.mutate(c.id)}
                      disabled={deleteCharge.isPending}
                      aria-label={`Delete charge ${c.title}`}
                      className="flex h-11 w-9 items-center justify-center rounded-full text-red-700 disabled:opacity-50 dark:text-red-300"
                    >
                      <Ic name="trash" size={16} />
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
          {openCharges.length > 0 ? (
            <button
              type="button"
              onClick={() => setSheet({ kind: "createInvoice", client })}
              className="mt-3.5 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[var(--accent)] font-display text-sm text-white"
              style={{ color: "var(--surface)" }}
            >
              <Ic name="receipt" size={18} /> Generate invoice from {openCharges.length} charge{openCharges.length === 1 ? "" : "s"}
            </button>
          ) : null}
        </div>

        {invoices.length > 0 ? (
          <div className="mt-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">Invoices on this file</p>
            <div className="space-y-2.5">
              {invoices.map((i) => (
                <InvoiceRow key={i.id} invoice={i} onOpen={() => openInvoice(i.id)} />
              ))}
            </div>
          </div>
        ) : null}

        {client.notes ? (
          <div className="mt-4 rounded-3xl bg-[var(--surface-2)] p-4">
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
              <Ic name="note" size={15} /> General notes
            </p>
            <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-[var(--text)]">{client.notes}</p>
          </div>
        ) : null}
      </div>

      <SectionTitle>Timeline of this file</SectionTitle>
      {timeline.length === 0 ? (
        <p className="px-4 text-sm text-[var(--dim)]">
          Nothing yet. Sessions, charges, payments and invoices will line up here in date order as the work goes.
        </p>
      ) : (
        <div className="space-y-2.5 px-4">
          {timeline.slice(0, 12).map((e) => (
            <div key={e.key} className="flex items-start gap-3 rounded-3xl bg-[var(--surface)] p-3.5 shadow-sm">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--surface-2)] text-[var(--terra)]">
                <Ic name={e.icon} size={18} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-display text-sm text-[var(--text)]">{e.title}</span>
                {e.body ? <span className="block truncate text-sm text-[var(--dim)]">{e.body}</span> : null}
              </span>
              <span className="shrink-0 text-xs font-medium text-[var(--dim)]">{fmtDate(e.date)}</span>
            </div>
          ))}
        </div>
      )}

      <SectionTitle
        action={
          <button
            type="button"
            onClick={() => setSheet({ kind: "addSession", clientId: client.id })}
            className="flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--gold-soft)] px-3.5 text-sm font-display text-[var(--terra)]"
          >
            <Ic name="plus" size={16} /> Add session
          </button>
        }
      >
        Sessions · <span className="font-yoruba font-semibold">Ìdáfá</span> records
      </SectionTitle>
      {sessions.length === 0 ? (
        <p className="px-4 text-sm text-[var(--dim)]">No sessions on this file yet.</p>
      ) : (
        <div className="space-y-2.5 px-4">
          {sessions.map((s) => (
            <div key={s.id} className="rounded-3xl bg-[var(--surface)] p-4 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-display text-[15px] text-[var(--text)]">
                    {s.kind}
                    {s.oduName ? (
                      <>
                        {" · "}
                        <span className="font-yoruba">{s.oduName}</span>
                      </>
                    ) : null}
                  </p>
                  <p className="text-sm text-[var(--dim)]">{fmtDate(s.date)}</p>
                </div>
                {s.shareWithClient ? (
                  <span className="flex items-center gap-1 text-xs font-semibold text-[var(--green)]">
                    <Ic name="eye" size={14} /> Shared
                  </span>
                ) : (
                  <span className="flex items-center gap-1 text-xs font-semibold text-[var(--dim)]">
                    <Ic name="eyeOff" size={14} /> Private
                  </span>
                )}
              </div>
              {s.notes ? <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-[var(--text)]">{s.notes}</p> : null}
              {s.guidance ? (
                <p className="mt-2 rounded-2xl bg-[var(--surface-2)] px-3 py-2 text-sm leading-relaxed text-[var(--text)]">
                  <span className="font-display">Guidance: </span>
                  {s.guidance}
                </p>
              ) : null}
              {s.nextStep ? (
                <p className="mt-2 text-sm leading-relaxed text-[var(--text)]">
                  <span className="font-display">Next step: </span>
                  {s.nextStep}
                  {s.followUpDate ? <span className="text-[var(--dim)]"> · follow up {fmtDate(s.followUpDate)}</span> : null}
                </p>
              ) : null}
              {s.hasVoiceNote ? <SessionVoiceNote session={s} /> : null}
              <SessionGallery sessionId={s.id} priestId={client.priestId} clientId={client.id} />
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => setSheet({ kind: "editSession", session: s })}
                  aria-label="Edit session"
                  className="flex min-h-11 items-center rounded-full px-3 text-sm font-semibold text-[var(--terra)]"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => deleteSession.mutate(s.id)}
                  disabled={deleteSession.isPending}
                  aria-label="Delete session"
                  className="flex min-h-11 items-center gap-1 rounded-full px-3 text-sm font-semibold text-red-700 disabled:opacity-50 dark:text-red-300"
                >
                  <Ic name="trash" size={15} /> Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <ClientWorkspaceDocs
        priestId={client.priestId}
        clientId={client.id}
        openItem={openWorkspaceItem}
      />

      <SectionTitle>Payments on this file</SectionTitle>
      {payments.length === 0 ? (
        <p className="px-4 text-sm text-[var(--dim)]">No payments recorded yet.</p>
      ) : (
        <div className="space-y-2.5 px-4">
          {payments.map((p) => (
            <div key={p.id} className="flex items-center gap-3 rounded-3xl bg-[var(--surface)] p-3.5 shadow-sm">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
                <Ic name="banknote" size={20} />
              </div>
              <span className="min-w-0 flex-1">
                <span className="block font-display text-[15px] text-[var(--text)]">{fmtMoney(p.amount)}</span>
                <span className="block truncate text-sm text-[var(--dim)]">
                  {p.purpose || p.method} · {p.method} · {fmtDate(p.date)}
                </span>
              </span>
              <button
                type="button"
                onClick={() => deletePayment.mutate(p.id)}
                disabled={deletePayment.isPending}
                aria-label={`Delete payment of ${fmtMoney(p.amount)}`}
                className="flex h-11 w-11 items-center justify-center rounded-full text-red-700 disabled:opacity-50 dark:text-red-300"
              >
                <Ic name="trash" size={18} />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex gap-2.5 px-4 pb-2 pt-6">
        <button
          type="button"
          onClick={() => setSheet({ kind: "editClient", client })}
          className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-[var(--surface)] font-display text-sm text-[var(--text)] shadow-sm"
        >
          <Ic name="note" size={17} /> Edit file
        </button>
        <button
          type="button"
          onClick={() => setSheet({ kind: "deleteClient", client })}
          className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-red-50 font-display text-sm text-red-800 dark:bg-red-950 dark:text-red-200"
        >
          <Ic name="trash" size={17} /> Delete file
        </button>
      </div>
    </div>
  );
}

/* ---------------- client tracking ---------------- */

function IntakeForm({
  passcode,
  result,
  onDone,
  onBack,
}: {
  passcode: string;
  result: TrackResult;
  onDone: () => void;
  onBack: () => void;
}) {
  const [fullName, setFullName] = useState(result.fullName);
  const [motherName, setMotherName] = useState(result.motherName);
  const [dob, setDob] = useState(result.dob);
  const [occupation, setOccupation] = useState(result.occupation);
  const [location, setLocation] = useState(result.location);
  const [whatsapp, setWhatsapp] = useState(result.whatsapp);
  const [error, setError] = useState("");

  const submit = useMutation({
    mutationFn: async () =>
      api.submitIntake({ passcode, fullName, motherName, dob, occupation, location, whatsapp }),
    onSuccess: (r) => {
      if (!r.ok) {
        setError(r.message);
        return;
      }
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not send the form. Try again."),
  });

  return (
    <div className="screen-in px-4 pb-8 pt-5">
      <button
        type="button"
        onClick={onBack}
        className="mb-3 flex min-h-11 items-center gap-1 text-sm font-semibold text-[var(--terra)]"
      >
        <Ic name="back" size={18} /> Back to my record
      </button>
      <h1 className="font-display text-[22px] text-[var(--text)]">Fill your file</h1>
      <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
        {result.priestTitle} {result.priestName} of {result.templeName} keeps a file for you, like a hospital
        file. Fill what you can; it goes only to your Babalawo.
      </p>
      <form
        className="mt-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (fullName.trim() === "") {
            setError("Write your full name.");
            return;
          }
          setError("");
          submit.mutate();
        }}
      >
        <FieldError message={error} />
        <TextField label="Full name" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Your full name" autoFocus />
        <TextField label="Mother's name" value={motherName} onChange={(e) => setMotherName(e.target.value)} placeholder="Your mother's name" />
        <TextField label="Date of birth" value={dob} onChange={(e) => setDob(e.target.value)} type="date" />
        <TextField label="Occupation" value={occupation} onChange={(e) => setOccupation(e.target.value)} placeholder="What work do you do?" />
        <TextField label="Location" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Where do you live?" />
        <TextField label="WhatsApp number" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="Your WhatsApp number" inputMode="tel" />
        <div className="mt-4">
          <GoldButton type="submit" disabled={submit.isPending}>
            {submit.isPending ? "Sending…" : "Send to my Babalawo"}
          </GoldButton>
        </div>
      </form>
    </div>
  );
}

function TrackScreen({ initialCode = "" }: { initialCode?: string }) {
  const [code, setCode] = useState(initialCode);
  const [error, setError] = useState("");
  const [result, setResult] = useState<TrackResult | null>(null);
  const [showIntake, setShowIntake] = useState(false);
  const [intakeThanks, setIntakeThanks] = useState(false);

  const lookup = useMutation({
    mutationFn: async (passcode: string) => api.trackByPasscode({ passcode }),
    onSuccess: (res) => {
      if (!res.found) {
        setError("That passcode did not match any client file. Check the code and try again.");
        setResult(null);
        return;
      }
      setError("");
      setResult(res);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not check the passcode. Try again."),
  });
  const lookupMutate = lookup.mutate;
  const autoTried = useRef(false);
  useEffect(() => {
    // A link that carries the code opens the record straight away.
    if (initialCode && !autoTried.current) {
      autoTried.current = true;
      lookupMutate(initialCode);
    }
  }, [initialCode, lookupMutate]);

  if (result && showIntake) {
    return (
      <IntakeForm
        passcode={code || initialCode}
        result={result}
        onBack={() => setShowIntake(false)}
        onDone={() => {
          setShowIntake(false);
          setIntakeThanks(true);
          lookupMutate(code || initialCode);
        }}
      />
    );
  }

  if (result) {
    const balance = Math.max(0, result.totalCharged - result.totalPaid);
    const wa = whatsappHref(result.priestWhatsapp);
    return (
      <div className="screen-in">
        <div className="relative overflow-hidden">
          <img src={tealArt} alt="" className="h-20 w-full object-cover" />
          <div className="absolute inset-0 bg-[#141b31]/35" />
          <div className="absolute inset-x-0 bottom-0 p-4">
            <p className="font-display text-lg text-white" style={{ color: "var(--surface)" }}>{result.templeName}</p>
            <p className="text-sm text-white/85" style={{ color: "var(--gold-soft)" }}>
              {result.priestTitle} {result.priestName}
            </p>
          </div>
        </div>
        <div className="px-4 pt-4">
          <p className="text-sm text-[var(--dim)]">Ẹ kú ìfẹ́, welcome</p>
          <h1 className="font-display text-[22px] text-[var(--text)]">{result.fullName}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {statusChip(result.status)}
            {result.label === "omo_awo" ? <OmoAwoBadge /> : null}
            {result.label === "omo_awo" && result.oduName ? (
              <span className="font-yoruba text-[15px] font-semibold text-[var(--accent)]">{result.oduName}</span>
            ) : null}
          </div>

          {intakeThanks ? (
            <p className="mt-4 rounded-3xl bg-[var(--surface)] px-4 py-3.5 text-sm font-medium leading-relaxed text-[var(--text)] shadow-sm" role="status">
              Thank you. Your Babalawo now has your file.
            </p>
          ) : null}

          {result.intakeEnabled && !result.intakeFilled ? (
            <div className="mt-4 rounded-3xl bg-[var(--surface)] p-4 shadow-sm">
              <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
                <Ic name="edit" size={15} /> Your file
              </p>
              <p className="mt-1 font-display text-[16px] leading-snug text-[var(--text)]">
                Your Babalawo needs your details
              </p>
              <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
                Fill this short form once, so your file is complete. It goes only to {result.templeName}.
              </p>
              <button
                type="button"
                onClick={() => setShowIntake(true)}
                className="mt-3 flex min-h-12 w-full items-center justify-center rounded-2xl bg-[var(--gold)] font-display text-[15px] text-[#241a05] transition active:scale-[0.99]"
              >
                Fill my form
              </button>
            </div>
          ) : null}

          <div className="mt-4 rounded-3xl p-4 shadow-sm" style={{ background: "var(--teal)" }}>
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide" style={{ color: "#bfe3da" }}>
              <Ic name="calendar" size={15} /> Your next step
            </p>
            {result.nextStep ? (
              <>
                <p className="mt-1 font-display text-[17px] leading-snug text-white" style={{ color: "var(--surface)" }}>
                  {result.nextStep}
                </p>
                {result.nextStepDate ? (
                  <p className="mt-0.5 text-sm" style={{ color: "var(--gold-soft)" }}>{fmtDate(result.nextStepDate)}</p>
                ) : null}
              </>
            ) : (
              <p className="mt-1 text-sm leading-relaxed text-white/85" style={{ color: "var(--surface)" }}>
                No next step has been set yet. Your Babalawo will add it after your next sitting.
              </p>
            )}
          </div>

          {result.showMoney ? (
          <div className="mt-4 rounded-3xl bg-[var(--surface)] p-4 shadow-sm">
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">
              <Ic name="wallet" size={15} /> Your payments
            </p>
            {result.totalCharged > 0 ? (
              <p className="mt-1.5 text-sm leading-relaxed text-[var(--text)]">
                You have paid <span className="font-display">{fmtMoney(result.totalPaid)}</span> of{" "}
                {fmtMoney(result.totalCharged)} charged.
                {balance > 0 ? (
                  <> Balance remaining: <span className="font-display">{fmtMoney(balance)}</span>.</>
                ) : (
                  <> Your payment is complete.</>
                )}
              </p>
            ) : (
              <p className="mt-1.5 text-sm text-[var(--text)]">
                Total paid so far: <span className="font-display">{fmtMoney(result.totalPaid)}</span>
              </p>
            )}
            {result.payments.length > 0 ? (
              <div className="mt-3 space-y-2">
                {result.payments.map((p) => (
                  <div key={p.id} className="flex items-center justify-between rounded-2xl bg-[var(--surface-2)] px-3.5 py-2.5">
                    <span className="text-sm text-[var(--text)]">
                      {p.purpose || p.method}
                      {p.invoiceNumber ? <span className="block text-xs text-[var(--dim)]">On invoice {p.invoiceNumber}</span> : null}
                      <span className="block text-xs text-[var(--dim)]">{fmtDate(p.date)}</span>
                    </span>
                    <span className="font-display text-sm text-[var(--green)]">{fmtMoney(p.amount)}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
          ) : null}

          {result.showMoney && result.invoices.length > 0 ? (
            <>
              <h2 className="mb-2.5 mt-6 font-display text-[17px] text-[var(--text)]">Your invoices</h2>
              <div className="space-y-2.5">
                {result.invoices.map((i) => (
                  <div key={i.id} className="rounded-3xl bg-[var(--surface)] p-4 shadow-sm">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-display text-[15px] text-[var(--text)]">{i.number}</p>
                      {invoiceChip(i.status)}
                    </div>
                    <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
                      Total {fmtMoney(i.total)} · Paid {fmtMoney(i.paid)}
                      {i.balance > 0 ? ` · Balance ${fmtMoney(i.balance)}` : " · Settled"}
                      {i.dueDate ? ` · Due ${fmtDate(i.dueDate)}` : ""}
                    </p>
                  </div>
                ))}
              </div>
            </>
          ) : null}

          <h2 className="mb-2.5 mt-6 font-display text-[17px] text-[var(--text)]">Your sessions</h2>
          {result.sessions.length === 0 ? (
            <p className="text-sm leading-relaxed text-[var(--dim)]">
              No shared sessions yet. When your Babalawo shares a sitting with you, it will appear here with its
              guidance.
            </p>
          ) : (
            <div className="space-y-2.5">
              {result.sessions.map((s) => (
                <div key={s.id} className="rounded-3xl bg-[var(--surface)] p-4 shadow-sm">
                  <p className="font-display text-[15px] text-[var(--text)]">
                    {s.kind}
                    {s.oduName ? (
                      <>
                        {" · "}
                        <span className="font-yoruba">{s.oduName}</span>
                      </>
                    ) : null}
                  </p>
                  <p className="text-sm text-[var(--dim)]">{fmtDate(s.date)}</p>
                  {s.guidance ? (
                    <p className="mt-2 text-sm leading-relaxed text-[var(--text)]">{s.guidance}</p>
                  ) : null}
                  {s.notes ? (
                    <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-[var(--dim)]">{s.notes}</p>
                  ) : null}
                </div>
              ))}
            </div>
          )}

          {wa ? (
            <a
              href={wa}
              target="_blank"
              rel="noreferrer"
              aria-label="Message your Babalawo on WhatsApp"
              className="mt-6 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#25d366] font-display text-[15px] text-[#0b3d20] transition active:scale-[0.99]"
            >
              <Ic name="whatsapp" size={20} /> Message your Babalawo
            </a>
          ) : null}

          <button
            type="button"
            onClick={() => {
              setResult(null);
              setCode("");
            }}
            className="mx-auto mt-3 flex min-h-11 items-center px-4 text-sm font-semibold text-[var(--terra)]"
          >
            Use a different passcode
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="screen-in px-4 pt-5">
      <div className="overflow-hidden rounded-[28px] shadow-sm">
        <img src={heroArt} alt="Carved opon Ifá tray with palm nuts and cowries on adire cloth" className="h-40 w-full object-cover" />
      </div>
      <img src={tealArt} alt="" className="mt-3 h-9 w-full rounded-full object-cover" />
      <h1 className="mt-5 font-display text-[22px] leading-tight text-[var(--text)]">Track your progress</h1>
      <p className="mt-1.5 text-sm leading-relaxed text-[var(--dim)]">
        Enter the passcode your Babalawo sent you with this link. You will see your own next step, the sessions
        shared with you, and every payment on your file. Nothing else is shown to anyone.
      </p>
      <form
        className="mt-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!code.trim()) {
            setError("Enter your passcode first.");
            return;
          }
          lookup.mutate(code.trim());
        }}
      >
        <FieldError message={error} />
        <label htmlFor="passcode-input" className="mb-1.5 block text-sm font-semibold text-[var(--dim)]">
          Your passcode
        </label>
        <input
          id="passcode-input"
          {...FIELDS.trackByPasscode.passcode}
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="e.g. K7QX2P"
          autoCapitalize="characters"
          autoComplete="off"
          className="min-h-14 w-full rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 text-center font-display text-[22px] uppercase tracking-[0.25em] text-[var(--text)] shadow-sm outline-none placeholder:text-base placeholder:tracking-normal placeholder:text-[var(--dim)] focus:border-[var(--gold)]"
        />
        <div className="mt-4">
          <GoldButton type="submit" disabled={lookup.isPending}>
            {lookup.isPending ? "Checking…" : "Open my record"}
          </GoldButton>
        </div>
      </form>
    </div>
  );
}

/* ---------------- charges, invoices, settings, auth ---------------- */

function invoiceChip(status: string) {
  switch (status) {
    case "paid":
      return <Chip tone="green">Paid</Chip>;
    case "part_paid":
      return <Chip tone="gold">Part paid</Chip>;
    case "sent":
      return <Chip tone="gold">Sent</Chip>;
    default:
      return <Chip tone="dim">Draft</Chip>;
  }
}

function InvoiceRow({ invoice, onOpen }: { invoice: Invoice; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Open invoice ${invoice.number} for ${invoice.clientName}`}
      className="flex w-full items-center gap-3 rounded-3xl bg-[var(--surface)] p-3.5 text-left shadow-sm transition active:scale-[0.99]"
    >
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--gold-soft)] text-[var(--terra)]">
        <Ic name="receipt" size={20} />
      </div>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-display text-[15px] text-[var(--text)]">
          {invoice.number} · {invoice.clientName}
        </span>
        <span className="block truncate text-sm text-[var(--dim)]">
          Total {fmtMoney(invoice.total)}
          {invoice.balance > 0 ? ` · balance ${fmtMoney(invoice.balance)}` : " · settled"}
          {" · "}
          {fmtDate(invoice.issueDate)}
        </span>
      </span>
      {invoiceChip(invoice.status)}
    </button>
  );
}

function ChargeForm({
  priest,
  fixedClient,
  onDone,
}: {
  priest: Priest;
  fixedClient?: Client;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const clientsQuery = useQuery({
    queryKey: ["clients", priest.id, ""],
    queryFn: () => api.listClients({ priestId: priest.id, search: "" }),
    enabled: !fixedClient,
  });
  const [error, setError] = useState("");
  const [clientId, setClientId] = useState<number>(fixedClient?.id ?? 0);
  const [title, setTitle] = useState(priest.defaultCharges[0]?.title ?? "");
  const [amount, setAmount] = useState(
    priest.defaultCharges[0] ? String(priest.defaultCharges[0].amount) : "",
  );
  const [date, setDate] = useState(todayStr());

  const clients = clientsQuery.data?.clients ?? [];
  const effectiveClientId = fixedClient?.id || clientId || clients[0]?.id || 0;

  const save = useMutation({
    mutationFn: async () =>
      api.addCharge({
        clientId: effectiveClientId,
        title,
        amount: Number.parseInt(amount, 10) || 0,
        date,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not save. Try again."),
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!effectiveClientId) {
          setError("Add a client first, then add the charge to their file.");
          return;
        }
        if (!title.trim()) {
          setError("Name the work this charge is for.");
          return;
        }
        if (!amount || Number.parseInt(amount, 10) <= 0) {
          setError("Enter the charge amount.");
          return;
        }
        save.mutate();
      }}
    >
      <FieldError message={error} />
      {!fixedClient ? (
        <SelectField
          label="Client"
          value={String(effectiveClientId)}
          onChange={(e) => setClientId(Number(e.target.value))}
        >
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.fullName}
            </option>
          ))}
        </SelectField>
      ) : null}
      {priest.defaultCharges.length > 0 ? (
        <div className="mb-3.5 flex flex-wrap gap-2">
          {priest.defaultCharges.map((d) => (
            <button
              key={d.title}
              type="button"
              onClick={() => {
                setTitle(d.title);
                setAmount(String(d.amount));
              }}
              className={`min-h-11 rounded-full px-3.5 text-sm font-semibold ${
                title === d.title
                  ? "bg-[var(--accent)] text-white"
                  : "bg-[var(--surface-2)] text-[var(--text)]"
              }`}
              style={title === d.title ? { color: "var(--surface)" } : undefined}
            >
              {d.title} · {fmtMoney(d.amount)}
            </button>
          ))}
        </div>
      ) : null}
      <TextField label="Charge for" {...FIELDS.addCharge.title} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Idafa sitting, ebó materials" />
      <TextField label="Amount (₦)" type="number" inputMode="numeric" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 50000" />
      <TextField label="Date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      <p className="mb-4 text-sm leading-relaxed text-[var(--dim)]">
        The charge lands on the client's file at once, and their balance updates everywhere. When you are ready,
        gather charges into an invoice from the client file.
      </p>
      <GoldButton type="submit" disabled={save.isPending}>
        {save.isPending ? "Saving…" : "Add charge"}
      </GoldButton>
    </form>
  );
}

function InvoiceForm({ client, onDone }: { client: Client; onDone: (invoice: Invoice) => void }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");

  const save = useMutation({
    mutationFn: async () => api.createInvoice({ clientId: client.id, dueDate, notes }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries();
      onDone(res.invoice);
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not create the invoice."),
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <FieldError message={error} />
      <p className="mb-4 text-[15px] leading-relaxed text-[var(--text)]">
        This gathers every charge on <span className="font-display">{client.fullName}</span>'s file that is not
        on an invoice yet into one invoice, with the next number in your temple's sequence.
      </p>
      <TextField label="Due date (optional)" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
      <AreaField label="Note on the invoice (optional)" {...FIELDS.createInvoice.notes} value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} placeholder="e.g. Ẹ ṣé for your trust" />
      <GoldButton type="submit" disabled={save.isPending}>
        {save.isPending ? "Creating…" : "Generate invoice"}
      </GoldButton>
    </form>
  );
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as { standalone?: boolean }).standalone === true
  );
}

function isIos(): boolean {
  if (typeof window === "undefined") return false;
  return (
    /iphone|ipad|ipod/i.test(window.navigator.userAgent) ||
    (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1)
  );
}

const INSTALL_DISMISS_KEY = "babalawo-install-dismissed-at";
const INSTALL_OPEN_EVENT = "babalawo:open-install";

function InstallPrompt({ signedIn }: { signedIn: boolean }) {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [open, setOpen] = useState(false);
  const [standalone, setStandalone] = useState(true);
  const [ios, setIos] = useState(false);
  const [android, setAndroid] = useState(false);
  const autoShown = useRef(false);

  useEffect(() => {
    setStandalone(isStandalone());
    setIos(isIos());
    setAndroid(/android/i.test(window.navigator.userAgent));
    const onBip = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setDeferred(null);
      setOpen(false);
      setStandalone(true);
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("beforeinstallprompt", onBip);
    window.addEventListener("appinstalled", onInstalled);
    window.addEventListener(INSTALL_OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBip);
      window.removeEventListener("appinstalled", onInstalled);
      window.removeEventListener(INSTALL_OPEN_EVENT, onOpen);
    };
  }, []);

  useEffect(() => {
    if (!signedIn || standalone || autoShown.current) return;
    if (!deferred && !ios && !android) return;
    const dismissedAt = Number(window.localStorage.getItem(INSTALL_DISMISS_KEY) ?? 0);
    if (Date.now() - dismissedAt < 30 * 24 * 60 * 60 * 1000) return;
    autoShown.current = true;
    const t = window.setTimeout(() => setOpen(true), 1400);
    return () => window.clearTimeout(t);
  }, [signedIn, standalone, deferred, ios, android]);

  if (standalone || !open) return null;

  const dismiss = () => {
    window.localStorage.setItem(INSTALL_DISMISS_KEY, String(Date.now()));
    setOpen(false);
  };

  const installAndroid = async () => {
    if (!deferred) return;
    await deferred.prompt();
    const choice = await deferred.userChoice;
    if (choice.outcome === "accepted") {
      setDeferred(null);
      setOpen(false);
    } else {
      dismiss();
    }
  };

  return (
    <div className="absolute inset-0 z-[80] flex items-end bg-[#141b31]/55" role="dialog" aria-label="Add Babalawo to your home screen">
      <div className="sheet-up w-full rounded-t-[28px] bg-[var(--bg)] px-5 pb-8 pt-5 shadow-2xl">
        <div className="flex items-center gap-3.5">
          <img src="/assets/icon.webp" alt="" className="h-14 w-14 rounded-2xl shadow-sm" />
          <div className="min-w-0">
            <p className="font-display text-[18px] leading-snug text-[var(--text)]">Babalawo on your home screen</p>
            <p className="mt-0.5 text-sm leading-relaxed text-[var(--dim)]">
              One tap to open your temple, and notifications can reach this phone.
            </p>
          </div>
        </div>
        {ios || !deferred ? (
          <div className="mt-5 space-y-3">
            {(ios
              ? [
                  "Tap the Share button in Safari's bar, the square with an arrow rising out of it.",
                  "Scroll down and tap \u201CAdd to Home Screen\u201D.",
                  "Tap \u201CAdd\u201D, then open Babalawo from its new icon.",
                ]
              : [
                  "Tap the menu button in your browser's top corner.",
                  "Tap \u201CInstall app\u201D or \u201CAdd to Home screen\u201D.",
                  "Tap \u201CInstall\u201D, then open Babalawo from its new icon.",
                ]
            ).map((step, i) => (
              <p key={i} className="flex gap-3 text-[15px] leading-relaxed text-[var(--text)]">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] font-display text-[13px]" style={{ color: "var(--gold-soft)" }}>
                  {i + 1}
                </span>
                {step}
              </p>
            ))}
            <div className="pt-2">
              <GoldButton onClick={dismiss}>Done</GoldButton>
            </div>
          </div>
        ) : (
          <div className="mt-5">
            <GoldButton onClick={() => void installAndroid()}>
              <Ic name="plus" size={19} /> Add to home screen
            </GoldButton>
            <button
              type="button"
              onClick={dismiss}
              className="mt-2 flex min-h-11 w-full items-center justify-center text-sm font-semibold text-[var(--dim)]"
            >
              Not now
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function PushSettings() {
  const [state, setState] = useState<"unknown" | "off" | "on" | "denied" | "unsupported" | "needsInstall">("unknown");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const refresh = async () => {
    if (isIos() && !isStandalone()) {
      setState("needsInstall");
      return;
    }
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      setState("unsupported");
      return;
    }
    if (Notification.permission === "denied") {
      setState("denied");
      return;
    }
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    setState(sub ? "on" : "off");
  };

  useEffect(() => {
    void refresh();
  }, []);

  const token = () => window.localStorage.getItem("ogbesa-priest-token") ?? "";

  const turnOn = async () => {
    setBusy(true);
    setMsg("");
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setState("denied");
        return;
      }
      const { publicKey } = await api.getPushPublicKey({});
      if (!publicKey) throw new Error("Notifications are not ready yet. Try again later.");
      const reg = await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
        }));
      const json = sub.toJSON();
      await api.savePushSubscription({
        token: token(),
        endpoint: sub.endpoint,
        p256dh: json.keys?.p256dh ?? "",
        auth: json.keys?.auth ?? "",
      });
      setState("on");
      setMsg("This phone will now receive your temple's notifications.");
    } catch {
      setMsg("This phone could not be set for notifications. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const turnOff = async () => {
    setBusy(true);
    setMsg("");
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await api.removePushSubscription({ token: token(), endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      setState("off");
      setMsg("Notifications are off on this phone.");
    } catch {
      setMsg("Could not turn notifications off. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    setMsg("");
    try {
      const r = await api.sendTestPush({ token: token() });
      setMsg(
        r.sent > 0
          ? "A test notification was sent to this phone. Look for it in your notifications."
          : "The test could not be delivered. Check this phone's notification settings.",
      );
    } catch {
      setMsg("The test could not be sent. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-7 border-t border-[var(--border)] pt-5">
      <p className="font-display text-[15px] text-[var(--text)]">Notifications on this phone</p>
      <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
        Get a quiet word on this phone when a client fills their form. Nothing about a client is ever in the
        notification itself.
      </p>
      {msg ? (
        <p className="mt-2 rounded-2xl bg-[var(--surface-2)] px-3.5 py-2.5 text-sm font-medium text-[var(--text)]" role="status">
          {msg}
        </p>
      ) : null}
      <div className="mt-3">
        {state === "needsInstall" ? (
          <div>
            <p className="text-sm leading-relaxed text-[var(--dim)]">
              On iPhone, notifications live in the installed app. First add Babalawo to your home screen,
              then open it from its icon and turn this on.
            </p>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event(INSTALL_OPEN_EVENT))}
              className="mt-3 flex min-h-12 w-full items-center justify-center rounded-2xl bg-[var(--surface-2)] font-display text-[15px] text-[var(--text)]"
            >
              Show me how to add it
            </button>
          </div>
        ) : state === "unsupported" ? (
          <p className="text-sm leading-relaxed text-[var(--dim)]">
            This browser cannot take notifications. On a phone, open Babalawo from the installed app.
          </p>
        ) : state === "denied" ? (
          <p className="text-sm leading-relaxed text-[var(--dim)]">
            Notifications are blocked for Babalawo in this browser's settings. Allow them there, then come back.
          </p>
        ) : state === "on" ? (
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void test()}
              className="flex min-h-12 flex-1 items-center justify-center rounded-2xl bg-[var(--surface-2)] font-display text-[15px] text-[var(--text)] disabled:opacity-50"
            >
              Send a test
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void turnOff()}
              className="flex min-h-12 flex-1 items-center justify-center rounded-2xl bg-[var(--surface-2)] font-display text-[15px] text-[var(--text)] disabled:opacity-50"
            >
              Turn off
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={busy || state === "unknown"}
            onClick={() => void turnOn()}
            className="flex min-h-12 w-full items-center justify-center rounded-2xl bg-[var(--surface-2)] font-display text-[15px] text-[var(--text)] disabled:opacity-50"
          >
            {busy ? "Setting up…" : "Turn on notifications on this phone"}
          </button>
        )}
      </div>
    </div>
  );
}

function InstallSettingsRow() {
  const [standalone, setStandalone] = useState(true);
  useEffect(() => {
    setStandalone(isStandalone());
  }, []);
  if (standalone) return null;
  return (
    <div className="mt-7 border-t border-[var(--border)] pt-5">
      <p className="font-display text-[15px] text-[var(--text)]">Babalawo on your home screen</p>
      <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">
        Keep your temple one tap away, like a native app.
      </p>
      <button
        type="button"
        onClick={() => window.dispatchEvent(new Event(INSTALL_OPEN_EVENT))}
        className="mt-3 flex min-h-12 w-full items-center justify-center rounded-2xl bg-[var(--surface-2)] font-display text-[15px] text-[var(--text)]"
      >
        Add to home screen
      </button>
    </div>
  );
}

function SettingsForm({ priest, onDone }: { priest: Priest; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const [rows, setRows] = useState<{ title: string; amount: string }[]>(
    priest.defaultCharges.map((d) => ({ title: d.title, amount: String(d.amount) })),
  );
  const [trackShowMoney, setTrackShowMoney] = useState(priest.trackShowMoney);
  const [intakeEnabled, setIntakeEnabled] = useState(priest.intakeEnabled);
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [pinMsg, setPinMsg] = useState("");

  const save = useMutation({
    mutationFn: async () =>
      api.saveSettings({
        priestId: priest.id,
        defaultCharges: rows
          .filter((r) => r.title.trim() !== "")
          .map((r) => ({ title: r.title.trim(), amount: Number.parseInt(r.amount, 10) || 0 })),
        trackShowMoney,
        intakeEnabled,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not save settings."),
  });

  const changePin = useMutation({
    mutationFn: async () => api.changePriestPin({ priestId: priest.id, currentPin, newPin }),
    onSuccess: () => {
      setCurrentPin("");
      setNewPin("");
      setPinMsg("Your PIN has changed. Use the new one next time you sign in.");
    },
    onError: (e) => setPinMsg(e instanceof Error ? e.message : "Could not change the PIN."),
  });

  return (
    <div>
      <FieldError message={error} />
      <p className="mb-1.5 text-[13px] font-semibold text-[var(--dim)]">Default charges</p>
      <p className="mb-3 text-sm leading-relaxed text-[var(--dim)]">
        Your usual charges, saved once. When you add a charge to a client, tap one and the name and price fill
        themselves.
      </p>
      {rows.map((r, i) => (
        <div key={i} className="mb-2.5 flex gap-2">
          <input
            aria-label={`Default charge ${i + 1} name`}
            value={r.title}
            onChange={(e) =>
              setRows(rows.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))
            }
            placeholder="e.g. Idafa sitting"
            className="min-h-12 w-full min-w-0 flex-[2] rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] px-3.5 text-[var(--text)] outline-none placeholder:text-[var(--dim)] focus:border-[var(--gold)]"
          />
          <input
            aria-label={`Default charge ${i + 1} amount in naira`}
            value={r.amount}
            onChange={(e) =>
              setRows(rows.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))
            }
            placeholder="₦"
            type="number"
            inputMode="numeric"
            min={0}
            className="min-h-12 w-full min-w-0 flex-1 rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] px-3.5 text-[var(--text)] outline-none placeholder:text-[var(--dim)] focus:border-[var(--gold)]"
          />
          <button
            type="button"
            aria-label={`Remove default charge ${i + 1}`}
            onClick={() => setRows(rows.filter((_, j) => j !== i))}
            className="flex h-12 w-11 shrink-0 items-center justify-center rounded-2xl bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-200"
          >
            <Ic name="trash" size={18} />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => setRows([...rows, { title: "", amount: "" }])}
        className="mb-5 flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--surface-2)] px-4 text-sm font-semibold text-[var(--text)]"
      >
        <Ic name="plus" size={16} /> Add a default charge
      </button>

      <label className="mb-5 flex min-h-11 cursor-pointer items-center gap-3 rounded-2xl bg-[var(--surface-2)] px-4 py-3">
        <input
          type="checkbox"
          checked={trackShowMoney}
          onChange={(e) => setTrackShowMoney(e.target.checked)}
          className="h-5 w-5 accent-[#c9962e]"
          aria-label="Show money in the client tracking view"
        />
        <span className="text-sm font-medium text-[var(--text)]">
          Show payments, invoices and balance in the client tracking view
        </span>
      </label>

      <label className="mb-5 flex min-h-11 cursor-pointer items-center gap-3 rounded-2xl bg-[var(--surface-2)] px-4 py-3">
        <input
          type="checkbox"
          checked={intakeEnabled}
          onChange={(e) => setIntakeEnabled(e.target.checked)}
          className="h-5 w-5 accent-[#c9962e]"
          aria-label="Let a new client fill their own form"
        />
        <span className="text-sm font-medium text-[var(--text)]">
          Let a new client fill their own form from their tracking link
        </span>
      </label>

      <GoldButton onClick={() => save.mutate()} disabled={save.isPending}>
        {save.isPending ? "Saving…" : "Save settings"}
      </GoldButton>

      <InstallSettingsRow />

      <PushSettings />

      <div className="mt-7 border-t border-[var(--border)] pt-5">
        <p className="font-display text-[15px] text-[var(--text)]">Change your sign-in PIN</p>
        {pinMsg ? (
          <p className="mt-2 rounded-2xl bg-[var(--surface-2)] px-3.5 py-2.5 text-sm font-medium text-[var(--text)]" role="status">
            {pinMsg}
          </p>
        ) : null}
        <div className="mt-3">
          <TextField label="Current PIN" value={currentPin} onChange={(e) => setCurrentPin(e.target.value.replace(/[^0-9]/g, ""))} type="password" inputMode="numeric" placeholder="Current PIN" />
          <TextField label="New PIN (4 to 8 digits)" value={newPin} onChange={(e) => setNewPin(e.target.value.replace(/[^0-9]/g, ""))} type="password" inputMode="numeric" placeholder="New PIN" />
          <button
            type="button"
            disabled={changePin.isPending || currentPin.length < 4 || newPin.length < 4}
            onClick={() => changePin.mutate()}
            className="flex min-h-12 w-full items-center justify-center rounded-2xl bg-[var(--surface-2)] font-display text-[15px] text-[var(--text)] disabled:opacity-50"
          >
            {changePin.isPending ? "Changing…" : "Change PIN"}
          </button>
        </div>
      </div>
    </div>
  );
}

function PinPad({
  title,
  subtitle,
  submitLabel,
  onSubmit,
  pending,
  error,
}: {
  title: string;
  subtitle: string;
  submitLabel: string;
  onSubmit: (pin: string) => void;
  pending: boolean;
  error: string;
}) {
  const [pin, setPin] = useState("");
  const [localError, setLocalError] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!/^\d{4,8}$/.test(pin)) {
          setLocalError("Enter a PIN of 4 to 8 digits.");
          return;
        }
        setLocalError("");
        onSubmit(pin);
      }}
    >
      <p className="font-display text-lg text-[var(--text)]">{title}</p>
      <p className="mt-1 text-sm leading-relaxed text-[var(--dim)]">{subtitle}</p>
      <div className="mt-4">
        <FieldError message={error || localError} />
        <label htmlFor="pin-input" className="mb-1.5 block text-[13px] font-semibold text-[var(--dim)]">
          PIN
        </label>
        <input
          id="pin-input"
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, ""))}
          type="password"
          inputMode="numeric"
          autoComplete="off"
          placeholder="Enter PIN"
          className="min-h-14 w-full rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] px-4 text-center font-display text-[24px] tracking-[0.4em] text-[var(--text)] outline-none placeholder:text-[var(--dim)] focus:border-[var(--gold)]"
        />
      </div>
      <div className="mt-4">
        <GoldButton type="submit" disabled={pending}>
          {pending ? "Checking…" : submitLabel}
        </GoldButton>
      </div>
    </form>
  );
}

/* ---------------- auth + invoice screens ---------------- */

function AuthScreen({
  priests,
  loading,
  onSignIn,
  onSetup,
}: {
  priests: Priest[];
  loading: boolean;
  onSignIn: (priest: Priest, pin: string) => Promise<string>;
  onSetup: () => void;
}) {
  const [selected, setSelected] = useState<Priest | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const [flash, setFlash] = useState(false);

  const goToSignIn = () => {
    if (priests.length === 1) {
      const only = priests[0];
      if (only) {
        setSelected(only);
        return;
      }
    }
    listRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    setFlash(true);
    window.setTimeout(() => setFlash(false), 1600);
  };

  return (
    <div className="screen-in relative -mb-5 flex min-h-full flex-col overflow-hidden bg-[#141b31]">
      <img
        src={heroArt}
        alt="Carved opon Ifá tray with palm nuts and cowries on adire cloth"
        className="absolute inset-0 h-full w-full object-cover"
      />
      <div className="absolute inset-0 bg-gradient-to-b from-[#141b31]/25 via-[#141b31]/35 to-[#141b31]" />
      <div className="relative flex flex-1 flex-col px-5 pb-7 pt-5">
        {selected ? (
          <div className="mt-auto rounded-[28px] bg-[var(--bg)] p-5 shadow-xl">
            <PinPad
              title={`${selected.templeName}`}
              subtitle={`Sign in as ${selected.title} ${selected.name}. Enter the PIN for this temple.`}
              submitLabel="Enter my temple"
              pending={pending}
              error={error}
              onSubmit={(pin) => {
                setPending(true);
                setError("");
                void onSignIn(selected, pin)
                  .then((msg) => {
                    if (msg) setError(msg);
                  })
                  .finally(() => setPending(false));
              }}
            />
            <button
              type="button"
              onClick={() => {
                setSelected(null);
                setError("");
              }}
              className="mx-auto mt-2 flex min-h-11 items-center px-4 text-sm font-semibold text-[var(--terra)]"
            >
              Choose a different temple
            </button>
          </div>
        ) : (
          <>
            <div className="mt-auto">
              <p className="font-yoruba text-[15px] italic" style={{ color: "var(--gold-soft)" }}>
                Ilé ìwé iṣẹ́ àwọn awo
              </p>
              <h1 className="mt-1.5 font-display text-[36px] leading-[1.05]" style={{ color: "var(--surface)" }}>
                Babalawo
              </h1>
              <p className="mt-2 text-[15px] leading-relaxed text-white/85">
                The record book for your temple.
              </p>
            </div>
            {loading ? (
              <div className="mt-7 space-y-3" aria-label="Loading temples">
                <Skeleton className="h-16 w-full rounded-3xl" />
                <Skeleton className="h-14 w-full rounded-2xl" />
              </div>
            ) : priests.length === 0 ? (
              <div className="mt-7">
                <GoldButton onClick={onSetup}>
                  <Ic name="plus" size={19} /> Set up my temple
                </GoldButton>
              </div>
            ) : (
              <>
                <div
                  ref={listRef}
                  className={`mt-7 rounded-3xl transition-all ${flash ? "bg-white/10 ring-2 ring-[var(--gold)]" : ""}`}
                >
                  <p className="text-[11px] font-bold uppercase tracking-[0.18em]" style={{ color: "var(--gold-soft)" }}>
                    Sign in
                  </p>
                  <div className="mt-2.5 space-y-2.5">
                    {priests.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        disabled={p.status === "suspended"}
                        onClick={() => setSelected(p)}
                        aria-label={`Sign in to ${p.templeName}`}
                        className="flex w-full items-center gap-3 rounded-3xl bg-[var(--surface)] p-4 text-left shadow-sm transition active:scale-[0.99] disabled:opacity-55"
                      >
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent)] text-[var(--gold-soft)]">
                          <Ic name="landmark" size={21} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-display text-[15px] text-[var(--text)]">{p.templeName}</span>
                          <span className="block truncate text-sm text-[var(--dim)]">
                            {p.title} {p.name}
                            {p.location ? ` · ${p.location}` : ""}
                          </span>
                        </span>
                        {p.status === "suspended" ? (
                          <Chip tone="dim">Suspended</Chip>
                        ) : (
                          <Ic name="chevron" size={18} className="text-[var(--dim)]" />
                        )}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="mt-5">
                  <GoldButton onClick={goToSignIn}>
                    <Ic name="key" size={19} /> Sign in to my temple
                  </GoldButton>
                  <button
                    type="button"
                    onClick={onSetup}
                    className="mt-2.5 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-white/10 font-display text-[15px] text-white ring-1 ring-white/25 backdrop-blur-sm transition active:scale-[0.99]"
                  >
                    <Ic name="plus" size={18} /> Set up my temple
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function InvoiceScreen({
  invoiceId,
  setSheet,
  goBack,
}: {
  invoiceId: number;
  setSheet: (s: Sheet) => void;
  goBack: () => void;
}) {
  const queryClient = useQueryClient();
  const detail = useQuery({
    queryKey: ["invoice", invoiceId],
    queryFn: () => api.getInvoice({ invoiceId }),
  });
  const [error, setError] = useState("");
  const markSent = useMutation({
    mutationFn: async () => api.setInvoiceStatus({ invoiceId, status: "sent" }),
    onSuccess: () => void queryClient.invalidateQueries(),
    onError: (e) => setError(e instanceof Error ? e.message : "Could not update the invoice."),
  });

  if (detail.isPending) return <ListSkeleton />;
  if (detail.isError || !detail.data) {
    return (
      <div className="screen-in px-4 pt-8 text-center">
        <p className="font-display text-base text-[var(--text)]">This invoice could not be opened.</p>
        <div className="mt-4 flex justify-center">
          <PrimaryButton onClick={goBack}>Back</PrimaryButton>
        </div>
      </div>
    );
  }
  const d = detail.data;
  const inv = d.invoice;
  const shareText =
    `Invoice ${inv.number} from ${d.templeName} (${d.priestTitle} ${d.priestName})\n` +
    `For: ${inv.clientName}\n` +
    d.items.map((i) => `• ${i.title}: ${fmtMoney(i.amount)}`).join("\n") +
    `\nTotal: ${fmtMoney(inv.total)}\nPaid: ${fmtMoney(inv.paid)}\nBalance: ${fmtMoney(inv.balance)}` +
    (inv.dueDate ? `\nDue: ${fmtDate(inv.dueDate)}` : "") +
    `\nStatus: ${inv.status.replace("_", " ")}`;
  const waClient = whatsappHref(d.clientWhatsapp);
  const shareHref = waClient
    ? `${waClient}${waClient.includes("?") ? "&" : "?"}text=${encodeURIComponent(shareText)}`
    : "";

  return (
    <div className="screen-in px-4 pt-4">
      <div className="rounded-[28px] bg-[var(--surface)] p-5 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-display text-[22px] leading-tight text-[var(--text)]">{inv.number}</p>
            <p className="text-sm text-[var(--dim)]">
              {d.templeName} · {d.priestTitle} {d.priestName}
            </p>
          </div>
          {invoiceChip(inv.status)}
        </div>
        <div className="mt-4 space-y-1 border-t border-dashed border-[var(--border)] pt-3 text-sm">
          <p className="flex justify-between">
            <span className="text-[var(--dim)]">Billed to</span>
            <span className="font-display text-[var(--text)]">{inv.clientName}</span>
          </p>
          <p className="flex justify-between">
            <span className="text-[var(--dim)]">Issued</span>
            <span className="font-display text-[var(--text)]">{fmtDate(inv.issueDate)}</span>
          </p>
          {inv.dueDate ? (
            <p className="flex justify-between">
              <span className="text-[var(--dim)]">Due</span>
              <span className="font-display text-[var(--text)]">{fmtDate(inv.dueDate)}</span>
            </p>
          ) : null}
        </div>
        <div className="mt-4 border-t border-dashed border-[var(--border)] pt-3">
          {d.items.map((i) => (
            <p key={i.id} className="flex items-baseline justify-between gap-3 py-1.5 text-[15px]">
              <span className="min-w-0 text-[var(--text)]">
                {i.title}
                <span className="block text-xs text-[var(--dim)]">{fmtDate(i.date)}</span>
              </span>
              <span className="font-display text-[var(--text)]">{fmtMoney(i.amount)}</span>
            </p>
          ))}
        </div>
        <div className="mt-3 space-y-1 border-t border-[var(--border)] pt-3 text-[15px]">
          <p className="flex justify-between">
            <span className="text-[var(--dim)]">Total</span>
            <span className="font-display text-[var(--text)]">{fmtMoney(inv.total)}</span>
          </p>
          <p className="flex justify-between">
            <span className="text-[var(--dim)]">Paid</span>
            <span className="font-display text-[var(--green)]">{fmtMoney(inv.paid)}</span>
          </p>
          <p className="flex justify-between text-[17px]">
            <span className="font-display text-[var(--text)]">Balance</span>
            <span className="font-display text-[var(--terra)]">{fmtMoney(inv.balance)}</span>
          </p>
        </div>
        {inv.notes ? (
          <p className="mt-3 rounded-2xl bg-[var(--surface-2)] px-3.5 py-2.5 text-sm leading-relaxed text-[var(--text)]">
            {inv.notes}
          </p>
        ) : null}
        {d.payments.length > 0 ? (
          <div className="mt-4 border-t border-dashed border-[var(--border)] pt-3">
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--dim)]">Payments on this invoice</p>
            {d.payments.map((p) => (
              <p key={p.id} className="flex justify-between py-1 text-sm">
                <span className="text-[var(--text)]">
                  {p.method} · {fmtDate(p.date)}
                </span>
                <span className="font-display text-[var(--green)]">{fmtMoney(p.amount)}</span>
              </p>
            ))}
          </div>
        ) : null}
      </div>

      {inv.status === "paid" ? (
        <div className="paid-in mt-4 flex items-center gap-3 rounded-3xl bg-[var(--gold)] p-4 shadow-sm">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#241d12] text-[var(--gold)]">
            <Ic name="check" size={21} />
          </span>
          <span>
            <span className="block font-display text-[16px] text-[#241d12]">Paid in full</span>
            <span className="block text-sm text-[#4a3a14]">
              Every naira on this invoice has landed. Ẹ ṣé.
            </span>
          </span>
        </div>
      ) : null}

      <FieldError message={error} />
      <div className="mt-4 space-y-2.5 pb-2">
        {inv.balance > 0 ? (
          <GoldButton onClick={() => setSheet({ kind: "addPayment", clientId: inv.clientId, invoiceId: inv.id })}>
            <Ic name="banknote" size={19} /> Record a payment on this invoice
          </GoldButton>
        ) : null}
        {shareHref ? (
          <a
            href={shareHref}
            target="_blank"
            rel="noreferrer"
            aria-label={`Send invoice ${inv.number} to ${inv.clientName} on WhatsApp`}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#25d366] font-display text-base text-[#0b3d20] transition active:scale-[0.99]"
          >
            <Ic name="send" size={19} /> Send invoice on WhatsApp
          </a>
        ) : (
          <p className="rounded-2xl bg-[var(--surface-2)] px-4 py-3 text-sm leading-relaxed text-[var(--dim)]">
            Add the client's WhatsApp link on their file and you can send this invoice straight to them from here.
          </p>
        )}
        {inv.status === "draft" ? (
          <button
            type="button"
            disabled={markSent.isPending}
            onClick={() => markSent.mutate()}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[var(--surface)] font-display text-[15px] text-[var(--text)] shadow-sm disabled:opacity-50"
          >
            <Ic name="check" size={18} /> Mark as sent
          </button>
        ) : null}
      </div>
    </div>
  );
}



function PinSheet({
  priest,
  onSignIn,
  onDone,
}: {
  priest: Priest;
  onSignIn: (p: Priest, pin: string) => Promise<string>;
  onDone: () => void;
}) {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  return (
    <PinPad
      title={priest.templeName}
      subtitle={`Enter the PIN for ${priest.title} ${priest.name}'s temple.`}
      submitLabel="Enter my temple"
      pending={pending}
      error={error}
      onSubmit={(pin) => {
        setPending(true);
        setError("");
        void onSignIn(priest, pin)
          .then((msg) => {
            if (msg) {
              setError(msg);
            } else {
              onDone();
            }
          })
          .finally(() => setPending(false));
      }}
    />
  );
}

/* ---------------- app shell ---------------- */

const TABS: { id: Tab; label: string; icon: "home" | "clients" | "sessions" | "payments" | "more" }[] = [
  { id: "home", label: "Home", icon: "home" },
  { id: "clients", label: "Clients", icon: "clients" },
  { id: "sessions", label: "Idafa", icon: "sessions" },
  { id: "payments", label: "Payments", icon: "payments" },
  { id: "more", label: "More", icon: "more" },
];

const TAB_TITLES: Record<Tab, string> = {
  home: "Home",
  clients: "Client files",
  sessions: "Sessions · Ìdáfá",
  payments: "Payments",
  more: "More",
};

function DeleteClientSheet({ client, onClose }: { client: Client; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const del = useMutation({
    mutationFn: async () => api.deleteClient({ clientId: client.id }),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      onClose();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not delete the file."),
  });
  return (
    <div>
      <FieldError message={error} />
      <p className="text-[15px] leading-relaxed text-[var(--text)]">
        Delete the file for <span className="font-display">{client.fullName}</span>? Every session and payment on
        it goes too, and the client's passcode stops working. This cannot be undone.
      </p>
      <div className="mt-5 space-y-2.5">
        <button
          type="button"
          onClick={() => del.mutate()}
          disabled={del.isPending}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-red-700 font-display text-base text-white transition active:scale-[0.99] disabled:opacity-50"
        >
          <Ic name="trash" size={19} /> {del.isPending ? "Deleting…" : "Yes, delete this file"}
        </button>
        <button
          type="button"
          onClick={onClose}
          className="flex min-h-12 w-full items-center justify-center rounded-2xl bg-[var(--surface-2)] font-display text-base text-[var(--text)]"
        >
          Keep the file
        </button>
      </div>
    </div>
  );
}

// A client reaches the tracking page only through the link their Babalawo
// shares with them: the app address ending in #track, or #track=CODE with
// their passcode already filled in. There is no client door on the landing.
function trackCodeFromHash(): { isTrack: boolean; code: string } {
  const h = window.location.hash;
  if (h === "#track") return { isTrack: true, code: "" };
  if (h.startsWith("#track=")) {
    return { isTrack: true, code: decodeURIComponent(h.slice("#track=".length)).toUpperCase() };
  }
  return { isTrack: false, code: "" };
}

export function App() {
  const queryClient = useQueryClient();
  const [splashOut, setSplashOut] = useState(false);
  const [splashGone, setSplashGone] = useState(false);
  const [tab, setTab] = useState<Tab>("home");
  const [view, setView] = useState<View>(() =>
    trackCodeFromHash().isTrack ? { name: "track" } : { name: "main" },
  );
  const [trackCode, setTrackCode] = useState<string>(() => trackCodeFromHash().code);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [priestToken, setPriestToken] = useState<string | null>(() =>
    window.localStorage.getItem("ogbesa-priest-token"),
  );
  const [pullPx, setPullPx] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const mainRef = useRef<HTMLElement | null>(null);
  const pullStart = useRef<number | null>(null);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    const t1 = window.setTimeout(() => setSplashOut(true), 1750);
    const t2 = window.setTimeout(() => setSplashGone(true), 2180);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, []);

  const priestsQuery = useQuery({
    queryKey: ["priests"],
    queryFn: () => api.listPriests({}),
  });
  const priests = useMemo(() => priestsQuery.data?.priests ?? [], [priestsQuery.data]);

  const sessionQuery = useQuery({
    queryKey: ["priestSession", priestToken],
    queryFn: () => api.validatePriestSession({ token: priestToken ?? "" }),
    enabled: !!priestToken,
  });
  const priest = sessionQuery.data?.priest ?? null;

  // Follow tracking links opened while the app is already on screen.
  useEffect(() => {
    const onHash = () => {
      const t = trackCodeFromHash();
      if (t.isTrack) {
        setTrackCode(t.code);
        setView({ name: "track" });
      }
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const leaveTrack = () => {
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    setTrackCode("");
    setView({ name: "main" });
  };

  const openClient = (id: number) => setView({ name: "client", id });
  const openInvoice = (id: number) => setView({ name: "invoice", id });
  const openWorkspace = () => setView({ name: "workspace" });
  const openWorkspaceItem = (id: number) => setView({ name: "workspaceItem", id });
  const goTab = (t: Tab) => {
    setView({ name: "main" });
    setTab(t);
  };
  const closeSheet = () => setSheet(null);

  const signOutPriest = () => {
    if (priestToken) void api.signOut({ token: priestToken }).catch(() => undefined);
    window.localStorage.removeItem("ogbesa-priest-token");
    setPriestToken(null);
    setView({ name: "main" });
    setTab("home");
  };
  const handleSignIn = async (p: Priest, pin: string): Promise<string> => {
    try {
      const res = await api.priestSignIn({ priestId: p.id, pin });
      window.localStorage.setItem("ogbesa-priest-token", res.token);
      setPriestToken(res.token);
      setView({ name: "main" });
      setTab("home");
      return "";
    } catch (e) {
      return e instanceof Error ? e.message : "Could not sign in. Try again.";
    }
  };

  const sheetTitle = (() => {
    switch (sheet?.kind) {
      case "addClient": return "New client file";
      case "editClient": return "Edit client file";
      case "nextStep": return "What is next";
      case "addSession": return "Record a session";
      case "editSession": return "Edit session";
      case "addPayment": return "Record a payment";
      case "addCharge": return "Add a charge";
      case "createInvoice": return "Generate invoice";
      case "settings": return "Temple settings";
      case "addPriest": return "New temple";
      case "editPriest": return "Temple profile";
      case "deleteClient": return "Delete client file";
      case "pin": return "Sign in";
      default: return "";
    }
  })();

  let sheetClientId: number | undefined;
  if (
    sheet &&
    (sheet.kind === "addSession" || sheet.kind === "addPayment" || sheet.kind === "addCharge")
  ) {
    sheetClientId = sheet.clientId;
  }
  let sheetInvoiceId: number | undefined;
  if (sheet && sheet.kind === "addPayment") {
    sheetInvoiceId = sheet.invoiceId;
  }
  const [sheetClient, setSheetClient] = useState<Client | undefined>(undefined);
  const [sheetInvoice, setSheetInvoice] = useState<Invoice | undefined>(undefined);
  useEffect(() => {
    if (sheetClientId) {
      let alive = true;
      void api
        .getClient({ clientId: sheetClientId })
        .then((res) => {
          if (alive) setSheetClient(res.client);
        })
        .catch(() => undefined);
      return () => {
        alive = false;
      };
    }
    setSheetClient(undefined);
    return undefined;
  }, [sheetClientId]);
  useEffect(() => {
    if (sheetInvoiceId) {
      let alive = true;
      void api
        .getInvoice({ invoiceId: sheetInvoiceId })
        .then((res) => {
          if (alive) setSheetInvoice(res.invoice);
        })
        .catch(() => undefined);
      return () => {
        alive = false;
      };
    }
    setSheetInvoice(undefined);
    return undefined;
  }, [sheetInvoiceId]);
  const needsClientLookup = sheetClientId != null;

  const inApp = !!priest;
  const showHeader = inApp || view.name === "track";
  const showTabs = inApp && view.name !== "track";

  return (
    <div
      className="flex min-h-dvh items-center justify-center bg-[#141b31] sm:py-6"
      style={{ backgroundImage: `url(${adireArt})`, backgroundSize: "cover", backgroundPosition: "center" }}
    >
      <div className="relative flex h-dvh w-full max-w-[430px] flex-col overflow-hidden bg-[var(--bg)] shadow-2xl sm:h-[min(932px,calc(100dvh-3rem))] sm:rounded-[36px] sm:border sm:border-black/40">
        <InstallPrompt signedIn={!!priest} />

        {!splashGone ? (
          <div
            className={`absolute inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-[#141b31] transition-all duration-[430ms] ease-out ${splashOut ? "pointer-events-none scale-[1.03] opacity-0" : "opacity-100"}`}
            aria-hidden="true"
          >
            <div className="relative flex flex-col items-center px-8 text-center">
              <div className="splash-mark relative mb-6 flex h-[92px] w-[92px] items-center justify-center">
                <span className="splash-glow absolute inset-2 rounded-full" />
                <svg className="absolute inset-0 h-full w-full -rotate-90" viewBox="0 0 84 84" fill="none">
                  <circle cx="42" cy="42" r="40" stroke="rgba(201,150,46,0.25)" strokeWidth="2" />
                  <circle cx="42" cy="42" r="40" stroke="var(--gold)" strokeWidth="2" strokeLinecap="round" className="splash-ring" />
                </svg>
                <img src={adireArt} alt="" className="h-16 w-16 rounded-full object-cover" />
              </div>
              <p className="splash-word font-display text-[32px] leading-tight" style={{ color: "var(--surface)", animationDelay: "0.45s" }}>
                Babalawo
              </p>
              <p className="splash-word font-yoruba mt-1.5 text-sm italic" style={{ color: "var(--gold-soft)", animationDelay: "0.68s" }}>
                Ilé ìwé iṣẹ́ àwọn awo
              </p>
            </div>
          </div>
        ) : null}

        {showHeader ? (
          <header className="z-20 shrink-0 border-b border-[var(--border)] bg-[var(--surface)] pt-safe">
            <div className="flex min-h-14 items-center gap-1 px-2">
              {view.name !== "main" ? (
                <button
                  type="button"
                  aria-label="Go back"
                  onClick={() =>
                    view.name === "track"
                      ? leaveTrack()
                      : view.name === "workspaceItem"
                        ? setView({ name: "workspace" })
                        : setView({ name: "main" })
                  }
                  className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--text)] transition active:scale-95"
                >
                  <Ic name="back" size={23} />
                </button>
              ) : (
                <span className="flex h-11 w-11 items-center justify-center" aria-hidden="true">
                  <img src={adireArt} alt="" className="h-8 w-8 rounded-full object-cover" />
                </span>
              )}
              <div className="min-w-0 flex-1 px-1">
                <p className="truncate font-display text-[17px] leading-tight text-[var(--text)]">
                  {view.name === "client"
                    ? "Client file"
                    : view.name === "invoice"
                      ? "Invoice"
                      : view.name === "workspace"
                        ? "Workspace"
                        : view.name === "workspaceItem"
                          ? "Workspace page"
                          : view.name === "track"
                            ? "Client tracking"
                            : (TAB_TITLES[tab] ?? "Babalawo")}
                </p>
                {view.name === "main" && priest ? (
                  <p className="truncate text-xs text-[var(--dim)]">{priest.templeName}</p>
                ) : null}
              </div>
              {view.name === "main" && tab === "clients" ? (
                <button
                  type="button"
                  aria-label="Add a client"
                  onClick={() => setSheet({ kind: "addClient" })}
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--gold)] text-[#241d12]"
                >
                  <Ic name="plus" size={22} />
                </button>
              ) : null}
              {view.name === "main" && tab === "sessions" ? (
                <button
                  type="button"
                  aria-label="Record a session"
                  onClick={() => setSheet({ kind: "addSession" })}
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--gold)] text-[#241d12]"
                >
                  <Ic name="plus" size={22} />
                </button>
              ) : null}
              {view.name === "main" && tab === "payments" ? (
                <button
                  type="button"
                  aria-label="Record a payment"
                  onClick={() => setSheet({ kind: "addPayment" })}
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--gold)] text-[#241d12]"
                >
                  <Ic name="plus" size={22} />
                </button>
              ) : null}
            </div>
          </header>
        ) : null}

        <main
          ref={mainRef}
          className="min-h-0 flex-1 overflow-y-auto pb-5"
          onTouchStart={(e) => {
            const el = mainRef.current;
            if (el && el.scrollTop <= 0) {
              pullStart.current = e.touches[0]?.clientY ?? null;
            } else {
              pullStart.current = null;
            }
          }}
          onTouchMove={(e) => {
            if (pullStart.current == null) return;
            const y = e.touches[0]?.clientY ?? pullStart.current;
            const dy = y - pullStart.current;
            setPullPx(dy > 0 ? Math.min(dy, 90) : 0);
          }}
          onTouchEnd={() => {
            if (pullPx > 64) {
              setRefreshing(true);
              void queryClient.invalidateQueries().finally(() => {
                window.setTimeout(() => setRefreshing(false), 450);
              });
            }
            setPullPx(0);
            pullStart.current = null;
          }}
        >
          {pullPx > 8 || refreshing ? (
            <div
              className="flex items-center justify-center gap-2 overflow-hidden text-xs font-semibold text-[var(--dim)] transition-all"
              style={{ height: refreshing ? 34 : pullPx }}
              aria-hidden="true"
            >
              <Ic name="refresh" size={15} className={refreshing ? "animate-spin" : ""} />
              {refreshing ? "Refreshing the book…" : "Pull to refresh"}
            </div>
          ) : null}

          {view.name === "track" ? (
            <TrackScreen key="track" initialCode={trackCode} />
          ) : priestsQuery.isPending || (!!priestToken && sessionQuery.isPending) ? (
            <ListSkeleton />
          ) : priestsQuery.isError ? (
            <div className="px-4 pt-10 text-center">
              <p className="font-display text-base text-[var(--text)]">The temple book did not open.</p>
              <p className="mx-auto mt-1 max-w-[280px] text-sm leading-relaxed text-[var(--dim)]">
                Check your connection and try again.
              </p>
              <div className="mt-4 flex justify-center">
                <PrimaryButton onClick={() => void priestsQuery.refetch()}>Try again</PrimaryButton>
              </div>
            </div>
          ) : !priest ? (
            <AuthScreen
              priests={priests}
              loading={false}
              onSignIn={handleSignIn}
              onSetup={() => setSheet({ kind: "addPriest" })}
            />
          ) : view.name === "client" ? (
            <ClientDetailScreen
              key={view.id}
              clientId={view.id}
              templeName={priest.templeName}
              setSheet={setSheet}
              goBack={() => setView({ name: "main" })}
              openInvoice={openInvoice}
              openWorkspaceItem={openWorkspaceItem}
            />
          ) : view.name === "workspace" ? (
            <WorkspaceScreen key="workspace" priest={priest} openItem={openWorkspaceItem} />
          ) : view.name === "workspaceItem" ? (
            <WorkspaceItemScreen
              key={view.id}
              itemId={view.id}
              priest={priest}
              openClient={openClient}
              goBack={() => setView({ name: "workspace" })}
            />
          ) : view.name === "invoice" ? (
            <InvoiceScreen
              key={view.id}
              invoiceId={view.id}
              setSheet={setSheet}
              goBack={() => setView({ name: "main" })}
            />
          ) : tab === "home" ? (
            <HomeScreen
              priest={priest}
              openClient={openClient}
              setSheet={setSheet}
              goTab={goTab}
              openWorkspace={openWorkspace}
            />
          ) : tab === "clients" ? (
            <ClientsScreen priest={priest} openClient={openClient} setSheet={setSheet} />
          ) : tab === "sessions" ? (
            <SessionsScreen priest={priest} openClient={openClient} setSheet={setSheet} />
          ) : tab === "payments" ? (
            <PaymentsScreen
              priest={priest}
              openClient={openClient}
              openInvoice={openInvoice}
              setSheet={setSheet}
            />
          ) : (
            <MoreScreen
              priest={priest}
              priests={priests}
              switchPriest={(id) => {
                const target = priests.find((p) => p.id === id);
                if (target && target.id !== priest.id) {
                  signOutPriest();
                  setSheet({ kind: "pin", priest: target });
                }
              }}
              setSheet={setSheet}
              onSignOut={signOutPriest}
              openWorkspace={openWorkspace}
            />
          )}
        </main>

        {showTabs ? (
          <nav aria-label="Main" className="z-20 shrink-0 border-t border-[var(--border)] bg-[var(--surface)] pb-safe">
            <div className="grid grid-cols-5">
              {TABS.map((t) => {
                const active = view.name === "main" && tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-label={t.label}
                    aria-current={active ? "page" : undefined}
                    onClick={() => goTab(t.id)}
                    className={`flex min-h-[58px] flex-col items-center justify-center gap-0.5 pt-1.5 text-[11px] font-semibold transition ${
                      active ? "text-[var(--brand)]" : "text-[var(--dim)]"
                    }`}
                  >
                    <Ic name={t.icon} size={24} className={active ? "" : "opacity-70"} />
                    {t.label}
                  </button>
                );
              })}
            </div>
          </nav>
        ) : null}

        {sheet ? (
          <Sheet title={sheetTitle} onClose={closeSheet}>
            {sheet.kind === "pin" ? (
              <PinSheet priest={sheet.priest} onSignIn={handleSignIn} onDone={closeSheet} />
            ) : null}
            {sheet.kind === "addPriest" ? (
              <PriestForm
                onDone={(p) => {
                  closeSheet();
                  setSheet({ kind: "pin", priest: p });
                }}
              />
            ) : null}
            {priest && sheet.kind === "addClient" ? (
              <ClientForm
                priestId={priest.id}
                onDone={(client) => {
                  closeSheet();
                  openClient(client.id);
                }}
              />
            ) : null}
            {priest && sheet.kind === "editClient" ? (
              <ClientForm
                priestId={priest.id}
                existing={sheet.client}
                onDone={() => {
                  void queryClient.invalidateQueries();
                  closeSheet();
                }}
              />
            ) : null}
            {sheet.kind === "nextStep" ? (
              <NextStepForm client={sheet.client} onDone={closeSheet} />
            ) : null}
            {priest && sheet.kind === "addSession" ? (
              needsClientLookup && !sheetClient ? (
                <div className="space-y-3 py-2" aria-label="Loading client">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-24 w-full" />
                </div>
              ) : (
                <SessionForm priestId={priest.id} fixedClient={sheetClient} onDone={closeSheet} />
              )
            ) : null}
            {priest && sheet.kind === "editSession" ? (
              <SessionForm priestId={priest.id} existing={sheet.session} onDone={closeSheet} />
            ) : null}
            {priest && sheet.kind === "addCharge" ? (
              needsClientLookup && !sheetClient ? (
                <div className="space-y-3 py-2" aria-label="Loading client">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : (
                <ChargeForm priest={priest} fixedClient={sheetClient} onDone={closeSheet} />
              )
            ) : null}
            {priest && sheet.kind === "addPayment" ? (
              needsClientLookup && !sheetClient ? (
                <div className="space-y-3 py-2" aria-label="Loading client">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : (
                <PaymentForm
                  priestId={priest.id}
                  fixedClient={sheetClient}
                  fixedInvoice={sheetInvoice}
                  onDone={closeSheet}
                />
              )
            ) : null}
            {sheet.kind === "createInvoice" ? (
              <InvoiceForm
                client={sheet.client}
                onDone={(invoice) => {
                  closeSheet();
                  openInvoice(invoice.id);
                }}
              />
            ) : null}
            {priest && sheet.kind === "settings" ? (
              <SettingsForm priest={priest} onDone={closeSheet} />
            ) : null}
            {priest && sheet.kind === "editPriest" ? (
              <PriestForm existing={sheet.priest} onDone={closeSheet} />
            ) : null}
            {sheet.kind === "deleteClient" ? (
              <DeleteClientSheet
                client={sheet.client}
                onClose={() => {
                  closeSheet();
                  setView({ name: "main" });
                  setTab("clients");
                }}
              />
            ) : null}
          </Sheet>
        ) : null}
      </div>
    </div>
  );
}
