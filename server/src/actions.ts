// Babalawo actions: the whole server side of the app, ported to Supabase.
//
// This module is the Next.js port of the verified space build's action
// layer. The surface is identical: the UI calls these actions by name
// through POST /api/actions, and every rule from the original holds here:
//
//   - One temple workspace per Babalawo; every client, session, payment,
//     charge, invoice and workspace item belongs to exactly one priest.
//   - A client's balance is always charges minus payments, never typed.
//   - Invoice paid / part-paid is worked out from its payments, never typed.
//   - The client tracking view (trackByPasscode) receives only what the
//     Babalawo shares: shared sessions' guidance, payments and invoices
//     (when the temple shows money), and the next step. Private notes,
//     voice notes, gallery items and workspace pages never leave the
//     temple: their storage keys are stripped before anything is returned.
//   - Media bytes live in the private Supabase Storage bucket
//     "babalawo-media"; only signed URLs reach the Babalawo's screens.
//
// Data access uses the service role client (server only). Row Level
// Security is enabled on all tables with no public policies, so nothing
// outside this layer can touch the data. See supabase/migrations.

import {
  storageDelete,
  storagePut,
  storageSignedUrl,
  supabaseAdmin,
} from "./supabase";

/* ---------------- row shapes (Supabase, snake_case) ---------------- */

interface PriestRow {
  id: number;
  name: string;
  temple_name: string;
  title: string;
  location: string;
  whatsapp: string;
  status: string;
  pin_hash: string;
  default_charges: unknown;
  track_show_money: boolean;
  intake_enabled: boolean;
  failed_pin_attempts: number;
  pin_locked_until: string | null;
  created_at: string;
}

interface ClientRow {
  id: number;
  priest_id: number;
  full_name: string;
  mother_name: string;
  dob: string;
  occupation: string;
  location: string;
  whatsapp: string;
  label: string;
  odu_name: string;
  passcode: string;
  status: string;
  next_step: string;
  next_step_date: string;
  total_fee: number;
  notes: string;
  intake_filled_at: string | null;
  created_at: string;
  updated_at: string;
}

interface SessionRow {
  id: number;
  client_id: number;
  priest_id: number;
  date: string;
  odu_name: string;
  kind: string;
  notes: string;
  guidance: string;
  next_step: string;
  follow_up_date: string;
  share_with_client: boolean;
  audio_blob_key: string | null;
  audio_mime: string;
  audio_duration_sec: number;
  created_at: string;
}

interface SessionMediaRow {
  id: number;
  session_id: number;
  priest_id: number;
  blob_key: string;
  kind: string;
  mime_type: string;
  duration_sec: number;
  created_at: string;
}

interface ChargeRow {
  id: number;
  client_id: number;
  priest_id: number;
  title: string;
  amount: number;
  date: string;
  invoice_id: number | null;
  created_at: string;
}

interface PaymentRow {
  id: number;
  client_id: number;
  priest_id: number;
  amount: number;
  date: string;
  method: string;
  purpose: string;
  invoice_id: number | null;
  created_at: string;
}

interface InvoiceRow {
  id: number;
  priest_id: number;
  client_id: number;
  number: string;
  issue_date: string;
  due_date: string;
  status: string;
  notes: string;
  created_at: string;
}

interface WorkspaceRow {
  id: number;
  priest_id: number;
  blob_key: string;
  mime_type: string;
  title: string;
  category: string;
  work_type: string;
  tags: string;
  date: string;
  client_id: number | null;
  session_id: number | null;
  ocr_text: string;
  unsure_lines: unknown;
  ocr_status: string;
  created_at: string;
  updated_at: string;
}

/* ---------------- DTO shapes (what the UI receives) ---------------- */

export interface DefaultCharge {
  title: string;
  amount: number;
}

export interface PriestOut {
  id: number;
  name: string;
  templeName: string;
  title: string;
  location: string;
  whatsapp: string;
  status: string;
  hasPin: boolean;
  defaultCharges: DefaultCharge[];
  trackShowMoney: boolean;
  intakeEnabled: boolean;
  createdAt: string;
}

export interface ClientOut {
  id: number;
  priestId: number;
  fullName: string;
  motherName: string;
  dob: string;
  occupation: string;
  location: string;
  whatsapp: string;
  label: string;
  oduName: string;
  passcode: string;
  status: string;
  nextStep: string;
  nextStepDate: string;
  totalFee: number;
  totalCharged: number;
  totalPaid: number;
  sessionCount: number;
  intakeFilledAt: string;
    notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface SessionOut {
  id: number;
  clientId: number;
  clientName: string;
  date: string;
  oduName: string;
  kind: string;
  notes: string;
  guidance: string;
  nextStep: string;
  followUpDate: string;
  shareWithClient: boolean;
  hasVoiceNote: boolean;
  voiceDurationSec: number;
  createdAt: string;
}

export interface PaymentOut {
  id: number;
  clientId: number;
  clientName: string;
  amount: number;
  date: string;
  method: string;
  purpose: string;
  invoiceId: number | null;
  invoiceNumber: string;
  createdAt: string;
}

export interface ChargeOut {
  id: number;
  clientId: number;
  clientName: string;
  title: string;
  amount: number;
  date: string;
  invoiceId: number | null;
  invoiceNumber: string;
  createdAt: string;
}

export interface InvoiceOut {
  id: number;
  priestId: number;
  clientId: number;
  clientName: string;
  number: string;
  issueDate: string;
  dueDate: string;
  status: string;
  notes: string;
  total: number;
  paid: number;
  balance: number;
  createdAt: string;
}

export interface WorkspaceItemOut {
  id: number;
  priestId: number;
  title: string;
  category: string;
  workType: string;
  tags: string;
  date: string;
  clientId: number | null;
  clientName: string;
  sessionId: number | null;
  ocrText: string;
  unsureLines: string[];
  ocrStatus: string;
  url: string;
  mimeType: string;
  createdAt: string;
}

export interface MediaItemOut {
  id: number;
  kind: string;
  url: string;
  mimeType: string;
  durationSec: number;
}

type Ok = { ok: true };

/* ---------------- DTO mappers ---------------- */

function parseDefaultCharges(raw: unknown): DefaultCharge[] {
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? (() => {
          try {
            const p: unknown = JSON.parse(raw);
            return Array.isArray(p) ? p : [];
          } catch {
            return [];
          }
        })()
      : [];
  return arr
    .filter(
      (x): x is DefaultCharge =>
        typeof x === "object" &&
        x !== null &&
        typeof (x as { title?: unknown }).title === "string" &&
        typeof (x as { amount?: unknown }).amount === "number",
    )
    .slice(0, 30);
}

function priestDto(r: PriestRow): PriestOut {
  return {
    id: r.id,
    name: r.name,
    templeName: r.temple_name,
    title: r.title,
    location: r.location,
    whatsapp: r.whatsapp,
    status: r.status,
    hasPin: r.pin_hash !== "",
    defaultCharges: parseDefaultCharges(r.default_charges),
    trackShowMoney: r.track_show_money === true,
    intakeEnabled: r.intake_enabled !== false,
    createdAt: r.created_at,
  };
}

function clientDto(
  r: ClientRow,
  totalCharged: number,
  totalPaid: number,
  sessionCount: number,
): ClientOut {
  return {
    id: r.id,
    priestId: r.priest_id,
    fullName: r.full_name,
    motherName: r.mother_name,
    dob: r.dob,
    occupation: r.occupation,
    location: r.location,
    whatsapp: r.whatsapp,
    label: r.label,
    oduName: r.odu_name,
    passcode: r.passcode,
    status: r.status,
    nextStep: r.next_step,
    nextStepDate: r.next_step_date,
    totalFee: r.total_fee,
    totalCharged,
    totalPaid,
    sessionCount,
    notes: r.notes,
    intakeFilledAt: r.intake_filled_at ?? "",
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function sessionDto(r: SessionRow, clientName: string): SessionOut {
  return {
    id: r.id,
    clientId: r.client_id,
    clientName,
    date: r.date,
    oduName: r.odu_name,
    kind: r.kind,
    notes: r.notes,
    guidance: r.guidance,
    nextStep: r.next_step,
    followUpDate: r.follow_up_date,
    shareWithClient: r.share_with_client === true,
    hasVoiceNote: r.audio_blob_key != null && r.audio_blob_key !== "",
    voiceDurationSec: r.audio_duration_sec,
    createdAt: r.created_at,
  };
}

function paymentDto(r: PaymentRow, clientName: string, invoiceNumber: string): PaymentOut {
  return {
    id: r.id,
    clientId: r.client_id,
    clientName,
    amount: r.amount,
    date: r.date,
    method: r.method,
    purpose: r.purpose,
    invoiceId: r.invoice_id ?? null,
    invoiceNumber,
    createdAt: r.created_at,
  };
}

function chargeDto(r: ChargeRow, clientName: string, invoiceNumber: string): ChargeOut {
  return {
    id: r.id,
    clientId: r.client_id,
    clientName,
    title: r.title,
    amount: r.amount,
    date: r.date,
    invoiceId: r.invoice_id ?? null,
    invoiceNumber,
    createdAt: r.created_at,
  };
}

function invoiceStatus(r: InvoiceRow, total: number, paid: number): string {
  if (total > 0 && paid >= total) return "paid";
  if (paid > 0) return "part_paid";
  return r.status;
}

function invoiceDto(r: InvoiceRow, clientName: string, total: number, paid: number): InvoiceOut {
  return {
    id: r.id,
    priestId: r.priest_id,
    clientId: r.client_id,
    clientName,
    number: r.number,
    issueDate: r.issue_date,
    dueDate: r.due_date,
    status: invoiceStatus(r, total, paid),
    notes: r.notes,
    total,
    paid,
    balance: Math.max(0, total - paid),
    createdAt: r.created_at,
  };
}

function parseUnsureLines(raw: unknown): string[] {
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? (() => {
          try {
            const p: unknown = JSON.parse(raw);
            return Array.isArray(p) ? p : [];
          } catch {
            return [];
          }
        })()
      : [];
  return arr.filter((x): x is string => typeof x === "string").slice(0, 100);
}

async function workspaceItemDto(
  r: WorkspaceRow,
  nameById?: Map<number, string>,
): Promise<WorkspaceItemOut> {
  let clientName = "";
  if (r.client_id != null) {
    if (nameById) {
      clientName = nameById.get(r.client_id) ?? "";
    } else {
      const { data } = await supabaseAdmin()
        .from("clients")
        .select("full_name")
        .eq("id", r.client_id)
        .maybeSingle();
      clientName = (data as { full_name?: string } | null)?.full_name ?? "";
    }
  }
  return {
    id: r.id,
    priestId: r.priest_id,
    title: r.title,
    category: r.category,
    workType: r.work_type,
    tags: r.tags,
    date: r.date,
    clientId: r.client_id ?? null,
    clientName,
    sessionId: r.session_id ?? null,
    ocrText: r.ocr_text,
    unsureLines: parseUnsureLines(r.unsure_lines),
    ocrStatus: r.ocr_status,
    url: await storageSignedUrl(r.blob_key),
    mimeType: r.mime_type,
    createdAt: r.created_at,
  };
}

/* ---------------- helpers ---------------- */

const PASSCODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function makePasscode(): string {
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += PASSCODE_CHARS[Math.floor(Math.random() * PASSCODE_CHARS.length)];
  }
  return code;
}

async function hashPin(pin: string): Promise<string> {
  const data = new TextEncoder().encode(`ogbesa:${pin}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function makeToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function weekStartStr(): string {
  const d = new Date();
  const day = d.getUTCDay();
  const diff = day === 0 ? 6 : day - 1; // Monday start
  d.setUTCDate(d.getUTCDate() - diff);
  return d.toISOString().slice(0, 10);
}

function checkPin(pin: string): string {
  const p = String(pin ?? "").trim();
  if (!/^\d{4,8}$/.test(p)) throw new Error("PIN must be 4 to 8 digits");
  return p;
}

function posInt(n: unknown, label: string): number {
  const v = typeof n === "number" ? n : Number(n);
  if (!Number.isInteger(v) || v <= 0) throw new Error(`${label} is not valid.`);
  return v;
}

function str(v: unknown, max: number, fallback = ""): string {
  if (typeof v !== "string") return fallback;
  return v.trim().slice(0, max);
}

function reqStr(v: unknown, max: number, label: string): string {
  const s = str(v, max);
  if (!s) throw new Error(`${label} is required.`);
  return s;
}

function decodeBase64(dataBase64: string): Uint8Array {
  const binary = atob(dataBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function requireOwner(token: string): Promise<void> {
  const { data } = await supabaseAdmin()
    .from("auth_tokens")
    .select("*")
    .eq("token", token)
    .maybeSingle();
  const row = data as { role?: string } | null;
  if (!row || row.role !== "owner") {
    throw new Error("Owner sign-in has expired. Sign in again.");
  }
}

async function priestFromToken(token: string): Promise<PriestRow> {
  const { data } = await supabaseAdmin()
    .from("auth_tokens")
    .select("*")
    .eq("token", str(token, 100))
    .maybeSingle();
  const row = data as { role?: string; priest_id?: number | null } | null;
  if (!row || row.role !== "priest" || row.priest_id == null) {
    throw new Error("Sign in again to use this.");
  }
  const priest = await getPriest(row.priest_id);
  if (!priest) throw new Error("Temple not found.");
  return priest;
}


function tokenOf(args: unknown): string {
  return str((args as { token?: unknown } | null)?.token, 100);
}

async function requirePriest(args: unknown): Promise<PriestRow> {
  return priestFromToken(tokenOf(args));
}

async function requireOwnPriestId(args: unknown, priestId: number): Promise<void> {
  const priest = await requirePriest(args);
  if (priest.id !== priestId) throw new Error("That temple is not yours to open.");
}

async function requireOwnClient(args: unknown, clientId: number): Promise<void> {
  const priest = await requirePriest(args);
  const client = await getClientRow(clientId);
  if (!client || client.priest_id !== priest.id) {
    throw new Error("That client file is not in your temple.");
  }
}

async function requireOwnRow(args: unknown, table: string, id: number): Promise<void> {
  const priest = await requirePriest(args);
  const { data } = await supabaseAdmin().from(table).select("priest_id").eq("id", id).maybeSingle();
  const row = data as { priest_id?: number } | null;
  if (!row || row.priest_id !== priest.id) {
    throw new Error("That record is not in your temple.");
  }
}

async function requireOwnMedia(args: unknown, mediaId: number): Promise<void> {
  const priest = await requirePriest(args);
  const { data } = await supabaseAdmin()
    .from("session_media")
    .select("session_id")
    .eq("id", mediaId)
    .maybeSingle();
  const media = data as { session_id?: number } | null;
  if (!media?.session_id) throw new Error("That item is not in your temple.");
  const { data: s } = await supabaseAdmin()
    .from("sessions")
    .select("priest_id")
    .eq("id", media.session_id)
    .maybeSingle();
  if ((s as { priest_id?: number } | null)?.priest_id !== priest.id) {
    throw new Error("That item is not in your temple.");
  }
}


function normalizePhone(value: unknown): string {
  const digits = str(value, 40).replace(/[^0-9]/g, "");
  if (digits.startsWith("0")) return `234${digits.slice(1)}`;
  return digits;
}

// One PIN door for every sign-in road: lockout after five wrong PINs,
// counter reset on success, token issued server side.
async function verifyPinAndIssueToken(priest: PriestRow, pin: string, wrongPinMessage: string) {
  if (priest.pin_locked_until && new Date(priest.pin_locked_until).getTime() > Date.now()) {
    throw new Error("Too many wrong PINs. Wait 15 minutes, then try again.");
  }
  if (priest.pin_hash === "" || priest.pin_hash !== (await hashPin(checkPin(pin)))) {
    const attempts = (priest.failed_pin_attempts ?? 0) + 1;
    await supabaseAdmin()
      .from("priests")
      .update({
        failed_pin_attempts: attempts,
        pin_locked_until:
          attempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : priest.pin_locked_until,
      })
      .eq("id", priest.id);
    throw new Error(wrongPinMessage);
  }
  if (priest.status === "suspended") {
    throw new Error("This temple is suspended at the moment.");
  }
  await supabaseAdmin()
    .from("priests")
    .update({ failed_pin_attempts: 0, pin_locked_until: null })
    .eq("id", priest.id);
  const token = makeToken();
  const { error } = await supabaseAdmin()
    .from("auth_tokens")
    .insert({ token, role: "priest", priest_id: priest.id });
  if (error) throw new Error(error.message);
  return { token, priest: priestDto(priest) };
}

interface VapidKeys {
  publicKey: string;
  privateKey: string;
  subject: string;
}

async function getVapidKeys(): Promise<VapidKeys | null> {
  const { data } = await supabaseAdmin()
    .from("app_secrets")
    .select("key, value")
    .in("key", ["vapid_public", "vapid_private", "vapid_subject"]);
  const map = new Map<string, string>(
    ((data ?? []) as { key: string; value: string }[]).map((r) => [r.key, r.value]),
  );
  const publicKey = map.get("vapid_public") ?? "";
  const privateKey = map.get("vapid_private") ?? "";
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject: map.get("vapid_subject") || "https://babalawo.netlify.app" };
}

async function sendPushToPriest(
  priestId: number,
  payload: { title: string; body: string; url: string },
): Promise<{ sent: number; failed: number }> {
  const keys = await getVapidKeys();
  if (!keys) return { sent: 0, failed: 0 };
  const db = supabaseAdmin();
  const { data } = await db.from("push_subscriptions").select("*").eq("priest_id", priestId);
  const subs = (data ?? []) as { id: number; endpoint: string; p256dh: string; auth: string }[];
  if (subs.length === 0) return { sent: 0, failed: 0 };
  const webpush = (await import("web-push")).default;
  webpush.setVapidDetails(keys.subject, keys.publicKey, keys.privateKey);
  let sent = 0;
  let failed = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(payload),
      );
      sent++;
    } catch (e) {
      failed++;
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) {
        await db.from("push_subscriptions").delete().eq("id", s.id);
      }
    }
  }
  return { sent, failed };
}

async function getPriest(priestId: number): Promise<PriestRow | null> {
  const { data } = await supabaseAdmin()
    .from("priests")
    .select("*")
    .eq("id", priestId)
    .maybeSingle();
  return (data as PriestRow | null) ?? null;
}

async function getClientRow(clientId: number): Promise<ClientRow | null> {
  const { data } = await supabaseAdmin()
    .from("clients")
    .select("*")
    .eq("id", clientId)
    .maybeSingle();
  return (data as ClientRow | null) ?? null;
}

async function clientMoney(clientId: number) {
  const db = supabaseAdmin();
  const [{ data: chargeData }, { data: paymentData }] = await Promise.all([
    db.from("charges").select("*").eq("client_id", clientId),
    db.from("payments").select("*").eq("client_id", clientId),
  ]);
  const chargeRows = (chargeData ?? []) as ChargeRow[];
  const paymentRows = (paymentData ?? []) as PaymentRow[];
  return {
    chargeRows,
    paymentRows,
    totalCharged: chargeRows.reduce((s, c) => s + c.amount, 0),
    totalPaid: paymentRows.reduce((s, p) => s + p.amount, 0),
  };
}

async function invoiceMaps(priestId: number) {
  const { data } = await supabaseAdmin()
    .from("invoices")
    .select("*")
    .eq("priest_id", priestId);
  const invoiceRows = (data ?? []) as InvoiceRow[];
  const numberById = new Map(invoiceRows.map((i) => [i.id, i.number]));
  return { invoiceRows, numberById };
}

async function invoiceTotals(invoiceId: number) {
  const db = supabaseAdmin();
  const [{ data: itemData }, { data: payData }] = await Promise.all([
    db.from("charges").select("*").eq("invoice_id", invoiceId),
    db.from("payments").select("*").eq("invoice_id", invoiceId),
  ]);
  const items = (itemData ?? []) as ChargeRow[];
  const pays = (payData ?? []) as PaymentRow[];
  return {
    items,
    pays,
    total: items.reduce((s, c) => s + c.amount, 0),
    paid: pays.reduce((s, p) => s + p.amount, 0),
  };
}

async function uniquePasscode(): Promise<string> {
  let passcode = makePasscode();
  for (let attempt = 0; attempt < 8; attempt++) {
    const { data } = await supabaseAdmin()
      .from("clients")
      .select("id")
      .eq("passcode", passcode);
    if (!data || data.length === 0) break;
    passcode = makePasscode();
  }
  return passcode;
}
/* ---------------- the action surface ---------------- */

export interface Actions {
  createPriest: (args: {
    name: string;
    templeName: string;
    title?: string;
    location?: string;
    whatsapp?: string;
    pin: string;
  }) => Promise<{ priest: PriestOut }>;
  updatePriest: (args: {
    priestId: number;
    name: string;
    templeName: string;
    title: string;
    location: string;
    whatsapp: string;
  }) => Promise<{ priest: PriestOut }>;
  saveSettings: (args: {
    priestId: number;
    defaultCharges: DefaultCharge[];
    trackShowMoney: boolean;
    intakeEnabled: boolean;
  }) => Promise<{ priest: PriestOut }>;
  changePriestPin: (args: {
    priestId: number;
    currentPin: string;
    newPin: string;
  }) => Promise<Ok>;
  priestSignIn: (args: {
    priestId: number;
    pin: string;
  }) => Promise<{ token: string; priest: PriestOut }>;
  signInByPhone: (args: {
    phone: string;
    pin: string;
  }) => Promise<{ token: string; priest: PriestOut }>;
  validatePriestSession: (args: {
    token: string;
  }) => Promise<{ priest: PriestOut | null }>;
  signOut: (args: { token: string }) => Promise<Ok>;
  ownerStatus: (args: Record<string, never>) => Promise<{ pinSet: boolean }>;
  setupOwnerPin: (args: { pin: string }) => Promise<{ token: string }>;
  ownerSignIn: (args: { pin: string }) => Promise<{ token: string }>;
  validateOwner: (args: { token: string }) => Promise<{ ok: boolean }>;
  ownerListTemples: (args: { token: string }) => Promise<{
    temples: {
      priest: PriestOut;
      clientCount: number;
      sessionCount: number;
      totalReceived: number;
    }[];
  }>;
  ownerSetPriestStatus: (args: {
    token: string;
    priestId: number;
    status: "active" | "suspended";
  }) => Promise<Ok>;
  getDashboard: (args: { priestId: number }) => Promise<{
    clientCount: number;
    activeCount: number;
    sessionCount: number;
    sessionsThisWeek: number;
    totalReceived: number;
    totalOutstanding: number;
    dueToday: ClientOut[];
    dueSteps: ClientOut[];
    recentSessions: SessionOut[];
    recentPayments: PaymentOut[];
  }>;
  listClients: (args: {
    priestId: number;
    search?: string;
  }) => Promise<{ clients: ClientOut[] }>;
  createClient: (args: {
    priestId: number;
    fullName: string;
    motherName?: string;
    dob?: string;
    occupation?: string;
    location?: string;
    whatsapp?: string;
    label?: "client" | "omo_awo";
    oduName?: string;
    nextStep?: string;
    nextStepDate?: string;
    notes?: string;
  }) => Promise<{ client: ClientOut }>;
  getClient: (args: { clientId: number }) => Promise<{
    client: ClientOut;
    sessions: SessionOut[];
    payments: PaymentOut[];
    charges: ChargeOut[];
    invoices: InvoiceOut[];
  }>;
  updateClient: (args: {
    clientId: number;
    fullName: string;
    motherName: string;
    dob: string;
    occupation: string;
    location: string;
    whatsapp: string;
    label: "client" | "omo_awo";
    oduName: string;
    status: "active" | "completed" | "archived";
    nextStep: string;
    nextStepDate: string;
    notes: string;
  }) => Promise<{ client: ClientOut }>;
  markFollowUpDone: (args: { clientId: number }) => Promise<Ok>;
  deleteClient: (args: { clientId: number }) => Promise<Ok>;
  regeneratePasscode: (args: { clientId: number }) => Promise<{ passcode: string }>;
  listSessions: (args: { priestId: number }) => Promise<{ sessions: SessionOut[] }>;
  addSession: (args: {
    clientId: number;
    date: string;
    oduName?: string;
    kind: string;
    notes?: string;
    guidance?: string;
    nextStep?: string;
    followUpDate?: string;
    shareWithClient?: boolean;
  }) => Promise<{ session: SessionOut }>;
  updateSession: (args: {
    sessionId: number;
    date: string;
    oduName: string;
    kind: string;
    notes: string;
    guidance: string;
    nextStep: string;
    followUpDate: string;
    shareWithClient: boolean;
  }) => Promise<Ok>;
  deleteSession: (args: { sessionId: number }) => Promise<Ok>;
  saveSessionVoiceNote: (args: {
    sessionId: number;
    dataBase64: string;
    mimeType: string;
    durationSec: number;
  }) => Promise<Ok>;
  getSessionVoiceNote: (args: { sessionId: number }) => Promise<{
    url: string;
    mimeType: string;
    durationSec: number;
  }>;
  addSessionMedia: (args: {
    sessionId: number;
    kind: "photo" | "video";
    dataBase64: string;
    mimeType: string;
    durationSec?: number;
  }) => Promise<{ item: MediaItemOut }>;
  listSessionMedia: (args: {
    sessionId: number;
  }) => Promise<{ items: MediaItemOut[] }>;
  deleteSessionMedia: (args: { mediaId: number }) => Promise<Ok>;
  deleteSessionVoiceNote: (args: { sessionId: number }) => Promise<Ok>;
  addCharge: (args: {
    clientId: number;
    title: string;
    amount: number;
    date: string;
  }) => Promise<{ charge: ChargeOut }>;
  deleteCharge: (args: { chargeId: number }) => Promise<Ok>;
  listPayments: (args: { priestId: number }) => Promise<{
    payments: PaymentOut[];
    totalReceived: number;
  }>;
  addPayment: (args: {
    clientId: number;
    amount: number;
    date: string;
    method: string;
    purpose?: string;
    invoiceId?: number | null;
  }) => Promise<{ payment: PaymentOut }>;
  deletePayment: (args: { paymentId: number }) => Promise<Ok>;
  createInvoice: (args: {
    clientId: number;
    dueDate?: string;
    notes?: string;
  }) => Promise<{ invoice: InvoiceOut }>;
  getInvoice: (args: { invoiceId: number }) => Promise<{
    invoice: InvoiceOut;
    items: ChargeOut[];
    payments: PaymentOut[];
    clientWhatsapp: string;
    templeName: string;
    priestName: string;
    priestTitle: string;
    priestWhatsapp: string;
  }>;
  listInvoices: (args: {
    priestId: number;
  }) => Promise<{ invoices: InvoiceOut[] }>;
  setInvoiceStatus: (args: {
    invoiceId: number;
    status: "draft" | "sent";
  }) => Promise<Ok>;
  readPhotoText: (args: {
    dataBase64: string;
    mimeType: string;
  }) => Promise<{ text: string; unsureLines: string[] }>;
  createWorkspaceItem: (args: {
    priestId: number;
    dataBase64: string;
    mimeType: string;
    title?: string;
    category?: string;
    workType?: "ose" | "etu";
    tags?: string;
    date?: string;
    clientId?: number | null;
    sessionId?: number | null;
    ocrText?: string;
    unsureLines?: string[];
    wasRead?: boolean;
  }) => Promise<{ item: WorkspaceItemOut }>;
  listWorkspaceItems: (args: {
    priestId: number;
    search?: string;
    clientId?: number;
  }) => Promise<{ items: WorkspaceItemOut[] }>;
  getWorkspaceItem: (args: { itemId: number }) => Promise<{
    item: WorkspaceItemOut;
    sessionLabel: string;
  }>;
  updateWorkspaceItem: (args: {
    itemId: number;
    title: string;
    category: string;
    workType: "ose" | "etu";
    tags: string;
    date: string;
    clientId: number | null;
    sessionId: number | null;
    ocrText: string;
    unsureLines: string[];
    wasRead: boolean;
  }) => Promise<{ item: WorkspaceItemOut }>;
  deleteWorkspaceItem: (args: { itemId: number }) => Promise<Ok>;
  trackByPasscode: (args: { passcode: string }) => Promise<{
    found: boolean;
    templeName: string;
    priestName: string;
    priestTitle: string;
    priestWhatsapp: string;
    fullName: string;
    label: string;
    oduName: string;
    status: string;
    nextStep: string;
    nextStepDate: string;
    showMoney: boolean;
    totalCharged: number;
    totalPaid: number;
    sessions: SessionOut[];
    payments: PaymentOut[];
    invoices: InvoiceOut[];
    intakeEnabled: boolean;
    intakeFilled: boolean;
    motherName: string;
    dob: string;
    occupation: string;
    location: string;
    whatsapp: string;
  }>;
  submitIntake: (args: {
    passcode: string;
    fullName: string;
    motherName: string;
    dob: string;
    occupation: string;
    location: string;
    whatsapp: string;
  }) => Promise<{ ok: boolean; message: string }>;
  getPushPublicKey: (args: Record<string, never>) => Promise<{ publicKey: string }>;
  savePushSubscription: (args: {
    token: string;
    endpoint: string;
    p256dh: string;
    auth: string;
  }) => Promise<Ok>;
  removePushSubscription: (args: { token: string; endpoint: string }) => Promise<Ok>;
  sendTestPush: (args: { token: string }) => Promise<{ sent: number; failed: number }>;
}

export const actionsImpl: Actions = {
  /* ---------------- temples and auth ---------------- */


  async createPriest(args) {
    const pin = checkPin(args.pin);
    const { data, error } = await supabaseAdmin()
      .from("priests")
      .insert({
        name: reqStr(args.name, 80, "Your name"),
        temple_name: reqStr(args.templeName, 80, "Temple name"),
        title: str(args.title, 40) || "Babalawo",
        location: str(args.location, 120),
        whatsapp: str(args.whatsapp, 200),
        pin_hash: await hashPin(pin),
      })
      .select("*")
      .single();
    if (error || !data) throw new Error("Could not create the temple. Try again.");
    return { priest: priestDto(data as PriestRow) };
  },

  async updatePriest(args) {
    await requireOwnPriestId(args, posInt(args.priestId, "Temple"));
    const priestId = posInt(args.priestId, "Temple");
    const { data, error } = await supabaseAdmin()
      .from("priests")
      .update({
        name: reqStr(args.name, 80, "Your name"),
        temple_name: reqStr(args.templeName, 80, "Temple name"),
        title: str(args.title, 40),
        location: str(args.location, 120),
        whatsapp: str(args.whatsapp, 200),
      })
      .eq("id", priestId)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw new Error("Temple not found.");
    return { priest: priestDto(data as PriestRow) };
  },

  async saveSettings(args) {
    await requireOwnPriestId(args, posInt(args.priestId, "Temple"));
    const priestId = posInt(args.priestId, "Temple");
    const charges = (Array.isArray(args.defaultCharges) ? args.defaultCharges : [])
      .filter(
        (c) =>
          c &&
          typeof c.title === "string" &&
          c.title.trim() !== "" &&
          typeof c.amount === "number" &&
          Number.isInteger(c.amount) &&
          c.amount >= 0 &&
          c.amount <= 1000000000,
      )
      .slice(0, 30)
      .map((c) => ({ title: c.title.trim().slice(0, 80), amount: c.amount }));
    const { data, error } = await supabaseAdmin()
      .from("priests")
      .update({ default_charges: charges, track_show_money: !!args.trackShowMoney, intake_enabled: !!args.intakeEnabled })
      .eq("id", priestId)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw new Error("Temple not found.");
    return { priest: priestDto(data as PriestRow) };
  },

  async changePriestPin(args) {
    await requireOwnPriestId(args, posInt(args.priestId, "Temple"));
    const priestId = posInt(args.priestId, "Temple");
    const priest = await getPriest(priestId);
    if (!priest) throw new Error("Temple not found.");
    if (priest.pin_hash !== (await hashPin(checkPin(args.currentPin)))) {
      throw new Error("The current PIN is not correct.");
    }
    const { error } = await supabaseAdmin()
      .from("priests")
      .update({ pin_hash: await hashPin(checkPin(args.newPin)) })
      .eq("id", priestId);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  },

  async priestSignIn(args) {
    const priestId = posInt(args.priestId, "Temple");
    const priest = await getPriest(priestId);
    if (!priest) throw new Error("Temple not found.");
    return verifyPinAndIssueToken(priest, args.pin, "That PIN is not correct. Check it and try again.");
  },

  async signInByPhone(args) {
    // The private door: a Babalawo signs in with his own WhatsApp number
    // and PIN. No temple is ever listed or offered to anyone.
    const phone = normalizePhone(args.phone);
    const generic = "That number and PIN do not match a temple. Check both and try again.";
    if (phone.length < 10) throw new Error(generic);
    const { data, error } = await supabaseAdmin().from("priests").select("*");
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as PriestRow[];
    const exact = rows.filter((r) => normalizePhone(r.whatsapp) === phone);
    const tail = rows.filter((r) => {
      const n = normalizePhone(r.whatsapp);
      return n.length >= 10 && n.slice(-10) === phone.slice(-10);
    });
    const candidates = exact.length > 0 ? exact : tail;
    if (candidates.length !== 1) throw new Error(generic);
    return verifyPinAndIssueToken(candidates[0] as PriestRow, args.pin, generic);
  },

  async validatePriestSession(args) {
    const { data } = await supabaseAdmin()
      .from("auth_tokens")
      .select("*")
      .eq("token", str(args.token, 100))
      .maybeSingle();
    const row = data as { role?: string; priest_id?: number | null } | null;
    if (!row || row.role !== "priest" || row.priest_id == null) return { priest: null };
    const priest = await getPriest(row.priest_id);
    if (!priest || priest.status === "suspended") return { priest: null };
    return { priest: priestDto(priest) };
  },

  async signOut(args) {
    await supabaseAdmin().from("auth_tokens").delete().eq("token", str(args.token, 100));
    return { ok: true as const };
  },

  /* ---------------- platform owner (server-held, not linked in the UI) ---------------- */

  async ownerStatus() {
    const { data } = await supabaseAdmin()
      .from("platform_settings")
      .select("*")
      .limit(1);
    const row = (data ?? [])[0] as { owner_pin_hash?: string } | undefined;
    return { pinSet: !!row && row.owner_pin_hash !== "" };
  },

  async setupOwnerPin(args) {
    const db = supabaseAdmin();
    const { data } = await db.from("platform_settings").select("*").limit(1);
    const row = (data ?? [])[0] as { id: number; owner_pin_hash: string } | undefined;
    if (row && row.owner_pin_hash !== "") {
      throw new Error("The owner PIN is already set. Sign in with it.");
    }
    const pinHash = await hashPin(checkPin(args.pin));
    if (row) {
      await db.from("platform_settings").update({ owner_pin_hash: pinHash }).eq("id", row.id);
    } else {
      await db.from("platform_settings").insert({ id: 1, owner_pin_hash: pinHash });
    }
    const token = makeToken();
    await db.from("auth_tokens").insert({ token, role: "owner", priest_id: null });
    return { token };
  },

  async ownerSignIn(args) {
    const db = supabaseAdmin();
    const { data } = await db.from("platform_settings").select("*").limit(1);
    const row = (data ?? [])[0] as { owner_pin_hash?: string } | undefined;
    if (!row || !row.owner_pin_hash) {
      throw new Error("No owner PIN has been set yet. Set it up first.");
    }
    if (row.owner_pin_hash !== (await hashPin(checkPin(args.pin)))) {
      throw new Error("That PIN is not correct. Check it and try again.");
    }
    const token = makeToken();
    await db.from("auth_tokens").insert({ token, role: "owner", priest_id: null });
    return { token };
  },

  async validateOwner(args) {
    const { data } = await supabaseAdmin()
      .from("auth_tokens")
      .select("*")
      .eq("token", str(args.token, 100))
      .maybeSingle();
    const row = data as { role?: string } | null;
    return { ok: !!row && row.role === "owner" };
  },

  async ownerListTemples(args) {
    await requireOwner(str(args.token, 100));
    const db = supabaseAdmin();
    const { data } = await db.from("priests").select("*").order("id", { ascending: false });
    const temples = [];
    for (const p of (data ?? []) as PriestRow[]) {
      const [{ data: clientRows }, { data: sessionRows }, { data: paymentRows }] =
        await Promise.all([
          db.from("clients").select("id").eq("priest_id", p.id),
          db.from("sessions").select("id").eq("priest_id", p.id),
          db.from("payments").select("amount").eq("priest_id", p.id),
        ]);
      temples.push({
        priest: priestDto(p),
        clientCount: (clientRows ?? []).length,
        sessionCount: (sessionRows ?? []).length,
        totalReceived: ((paymentRows ?? []) as { amount: number }[]).reduce(
          (s, x) => s + x.amount,
          0,
        ),
      });
    }
    return { temples };
  },

  async ownerSetPriestStatus(args) {
    await requireOwner(str(args.token, 100));
    const priestId = posInt(args.priestId, "Temple");
    if (args.status !== "active" && args.status !== "suspended") {
      throw new Error("Status is not valid.");
    }
    const db = supabaseAdmin();
    await db.from("priests").update({ status: args.status }).eq("id", priestId);
    if (args.status === "suspended") {
      await db.from("auth_tokens").delete().eq("priest_id", priestId);
    }
    return { ok: true as const };
  },

  /* ---------------- dashboard and clients ---------------- */

  async getDashboard(args) {
    await requireOwnPriestId(args, posInt(args.priestId, "Temple"));
    const priestId = posInt(args.priestId, "Temple");
    const db = supabaseAdmin();
    const [{ data: clientData }, { data: sessionData }, { data: paymentData }, { data: chargeData }] =
      await Promise.all([
        db.from("clients").select("*").eq("priest_id", priestId),
        db.from("sessions").select("*").eq("priest_id", priestId).order("id", { ascending: false }),
        db.from("payments").select("*").eq("priest_id", priestId).order("id", { ascending: false }),
        db.from("charges").select("*").eq("priest_id", priestId),
      ]);
    const clientRows = (clientData ?? []) as ClientRow[];
    const sessionRows = (sessionData ?? []) as SessionRow[];
    const paymentRows = (paymentData ?? []) as PaymentRow[];
    const chargeRows = (chargeData ?? []) as ChargeRow[];
    const { numberById } = await invoiceMaps(priestId);

    const nameById = new Map(clientRows.map((c) => [c.id, c.full_name]));
    const paidByClient = new Map<number, number>();
    for (const p of paymentRows) paidByClient.set(p.client_id, (paidByClient.get(p.client_id) ?? 0) + p.amount);
    const chargedByClient = new Map<number, number>();
    for (const c of chargeRows) chargedByClient.set(c.client_id, (chargedByClient.get(c.client_id) ?? 0) + c.amount);
    const sessionsByClient = new Map<number, number>();
    for (const s of sessionRows) sessionsByClient.set(s.client_id, (sessionsByClient.get(s.client_id) ?? 0) + 1);
    const dto = (c: ClientRow) =>
      clientDto(c, chargedByClient.get(c.id) ?? 0, paidByClient.get(c.id) ?? 0, sessionsByClient.get(c.id) ?? 0);

    const today = todayStr();
    const weekStart = weekStartStr();
    const withSteps = clientRows
      .filter((c) => c.status === "active" && c.next_step.trim() !== "")
      .sort((a, b) => (a.next_step_date || "9999-12-31").localeCompare(b.next_step_date || "9999-12-31"));

    return {
      clientCount: clientRows.length,
      activeCount: clientRows.filter((c) => c.status === "active").length,
      sessionCount: sessionRows.length,
      sessionsThisWeek: sessionRows.filter((s) => s.date >= weekStart && s.date <= today).length,
      totalReceived: paymentRows.reduce((sum, p) => sum + p.amount, 0),
      totalOutstanding: clientRows.reduce(
        (sum, c) => sum + Math.max(0, (chargedByClient.get(c.id) ?? 0) - (paidByClient.get(c.id) ?? 0)),
        0,
      ),
      dueToday: withSteps.filter((c) => c.next_step_date !== "" && c.next_step_date <= today).map(dto),
      dueSteps: withSteps.slice(0, 8).map(dto),
      recentSessions: sessionRows.slice(0, 5).map((s) => sessionDto(s, nameById.get(s.client_id) ?? "")),
      recentPayments: paymentRows
        .slice(0, 5)
        .map((p) => paymentDto(p, nameById.get(p.client_id) ?? "", numberById.get(p.invoice_id ?? -1) ?? "")),
    };
  },

  async listClients(args) {
    await requireOwnPriestId(args, posInt(args.priestId, "Temple"));
    const priestId = posInt(args.priestId, "Temple");
    const db = supabaseAdmin();
    const [{ data: rowData }, { data: paymentData }, { data: chargeData }, { data: sessionData }] =
      await Promise.all([
        db.from("clients").select("*").eq("priest_id", priestId).order("updated_at", { ascending: false }),
        db.from("payments").select("*").eq("priest_id", priestId),
        db.from("charges").select("*").eq("priest_id", priestId),
        db.from("sessions").select("*").eq("priest_id", priestId),
      ]);
    const rows = (rowData ?? []) as ClientRow[];
    const paidByClient = new Map<number, number>();
    for (const p of (paymentData ?? []) as PaymentRow[]) paidByClient.set(p.client_id, (paidByClient.get(p.client_id) ?? 0) + p.amount);
    const chargedByClient = new Map<number, number>();
    for (const c of (chargeData ?? []) as ChargeRow[]) chargedByClient.set(c.client_id, (chargedByClient.get(c.client_id) ?? 0) + c.amount);
    const sessionsByClient = new Map<number, number>();
    for (const s of (sessionData ?? []) as SessionRow[]) sessionsByClient.set(s.client_id, (sessionsByClient.get(s.client_id) ?? 0) + 1);
    const q = str(args.search, 80).toLowerCase();
    const filtered = q
      ? rows.filter(
          (c) =>
            c.full_name.toLowerCase().includes(q) ||
            c.mother_name.toLowerCase().includes(q) ||
            c.location.toLowerCase().includes(q) ||
            c.odu_name.toLowerCase().includes(q) ||
            c.passcode.toLowerCase().includes(q),
        )
      : rows;
    return {
      clients: filtered.map((c) =>
        clientDto(c, chargedByClient.get(c.id) ?? 0, paidByClient.get(c.id) ?? 0, sessionsByClient.get(c.id) ?? 0),
      ),
    };
  },

  async createClient(args) {
    await requireOwnPriestId(args, posInt(args.priestId, "Temple"));
    const priestId = posInt(args.priestId, "Temple");
    const label = args.label === "omo_awo" ? "omo_awo" : "client";
    const passcode = await uniquePasscode();
    const { data, error } = await supabaseAdmin()
      .from("clients")
      .insert({
        priest_id: priestId,
        full_name: reqStr(args.fullName, 100, "Full name"),
        mother_name: str(args.motherName, 100),
        dob: str(args.dob, 10),
        occupation: str(args.occupation, 80),
        location: str(args.location, 120),
        whatsapp: str(args.whatsapp, 200),
        label,
        odu_name: label === "omo_awo" ? str(args.oduName, 80) : "",
        passcode,
        next_step: str(args.nextStep, 300),
        next_step_date: str(args.nextStepDate, 10),
        notes: str(args.notes, 2000),
      })
      .select("*")
      .single();
    if (error || !data) throw new Error("Could not open the client file. Try again.");
    return { client: clientDto(data as ClientRow, 0, 0, 0) };
  },

  async getClient(args) {
    await requireOwnClient(args, posInt(args.clientId, "Client"));
    const clientId = posInt(args.clientId, "Client");
    const client = await getClientRow(clientId);
    if (!client) throw new Error("Client file not found.");
    const db = supabaseAdmin();
    const { numberById } = await invoiceMaps(client.priest_id);
    const { data: sessionData } = await db
      .from("sessions")
      .select("*")
      .eq("client_id", clientId)
      .order("id", { ascending: false });
    const sessionRows = (sessionData ?? []) as SessionRow[];
    const { chargeRows, paymentRows, totalCharged, totalPaid } = await clientMoney(clientId);
    const { data: invoiceData } = await db
      .from("invoices")
      .select("*")
      .eq("client_id", clientId)
      .order("id", { ascending: false });
    const invoices: InvoiceOut[] = [];
    for (const inv of (invoiceData ?? []) as InvoiceRow[]) {
      const t = await invoiceTotals(inv.id);
      invoices.push(invoiceDto(inv, client.full_name, t.total, t.paid));
    }
    return {
      client: clientDto(client, totalCharged, totalPaid, sessionRows.length),
      sessions: sessionRows.map((s) => sessionDto(s, client.full_name)),
      payments: [...paymentRows]
        .sort((a, b) => b.id - a.id)
        .map((p) => paymentDto(p, client.full_name, numberById.get(p.invoice_id ?? -1) ?? "")),
      charges: [...chargeRows]
        .sort((a, b) => b.id - a.id)
        .map((c) => chargeDto(c, client.full_name, numberById.get(c.invoice_id ?? -1) ?? "")),
      invoices,
    };
  },

  async updateClient(args) {
    await requireOwnClient(args, posInt(args.clientId, "Client"));
    const clientId = posInt(args.clientId, "Client");
    const label = args.label === "omo_awo" ? "omo_awo" : "client";
    if (!["active", "completed", "archived"].includes(args.status)) {
      throw new Error("Status is not valid.");
    }
    const { data, error } = await supabaseAdmin()
      .from("clients")
      .update({
        full_name: reqStr(args.fullName, 100, "Full name"),
        mother_name: str(args.motherName, 100),
        dob: str(args.dob, 10),
        occupation: str(args.occupation, 80),
        location: str(args.location, 120),
        whatsapp: str(args.whatsapp, 200),
        label,
        odu_name: label === "omo_awo" ? str(args.oduName, 80) : "",
        status: args.status,
        next_step: str(args.nextStep, 300),
        next_step_date: str(args.nextStepDate, 10),
        notes: str(args.notes, 2000),
        updated_at: new Date().toISOString(),
      })
      .eq("id", clientId)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw new Error("Client file not found.");
    const row = data as ClientRow;
    const { totalCharged, totalPaid } = await clientMoney(clientId);
    const { data: sessionData } = await supabaseAdmin()
      .from("sessions")
      .select("id")
      .eq("client_id", clientId);
    return { client: clientDto(row, totalCharged, totalPaid, (sessionData ?? []).length) };
  },

  async markFollowUpDone(args) {
    await requireOwnClient(args, posInt(args.clientId, "Client"));
    const clientId = posInt(args.clientId, "Client");
    await supabaseAdmin()
      .from("clients")
      .update({ next_step: "", next_step_date: "", updated_at: new Date().toISOString() })
      .eq("id", clientId);
    return { ok: true as const };
  },

  async deleteClient(args) {
    await requireOwnClient(args, posInt(args.clientId, "Client"));
    const clientId = posInt(args.clientId, "Client");
    const db = supabaseAdmin();
    const { data: invoiceData } = await db.from("invoices").select("*").eq("client_id", clientId);
    for (const inv of (invoiceData ?? []) as InvoiceRow[]) {
      await db.from("charges").update({ invoice_id: null }).eq("invoice_id", inv.id);
      await db.from("payments").update({ invoice_id: null }).eq("invoice_id", inv.id);
    }
    await db.from("invoices").delete().eq("client_id", clientId);
    const { data: sessionData } = await db.from("sessions").select("*").eq("client_id", clientId);
    for (const s of (sessionData ?? []) as SessionRow[]) {
      if (s.audio_blob_key) await storageDelete(s.audio_blob_key);
      const { data: mediaData } = await db.from("session_media").select("*").eq("session_id", s.id);
      for (const m of (mediaData ?? []) as SessionMediaRow[]) await storageDelete(m.blob_key);
      await db.from("session_media").delete().eq("session_id", s.id);
    }
    await db.from("sessions").delete().eq("client_id", clientId);
    await db.from("charges").delete().eq("client_id", clientId);
    await db.from("payments").delete().eq("client_id", clientId);
    await db.from("clients").delete().eq("id", clientId);
    return { ok: true as const };
  },

  async regeneratePasscode(args) {
    await requireOwnClient(args, posInt(args.clientId, "Client"));
    const clientId = posInt(args.clientId, "Client");
    const passcode = await uniquePasscode();
    await supabaseAdmin()
      .from("clients")
      .update({ passcode, updated_at: new Date().toISOString() })
      .eq("id", clientId);
    return { passcode };
  },

  /* ---------------- sessions ---------------- */

  async listSessions(args) {
    await requireOwnPriestId(args, posInt(args.priestId, "Temple"));
    const priestId = posInt(args.priestId, "Temple");
    const db = supabaseAdmin();
    const [{ data: rowData }, { data: clientData }] = await Promise.all([
      db.from("sessions").select("*").eq("priest_id", priestId).order("id", { ascending: false }),
      db.from("clients").select("id, full_name").eq("priest_id", priestId),
    ]);
    const nameById = new Map(
      ((clientData ?? []) as { id: number; full_name: string }[]).map((c) => [c.id, c.full_name]),
    );
    return {
      sessions: ((rowData ?? []) as SessionRow[]).map((s) =>
        sessionDto(s, nameById.get(s.client_id) ?? ""),
      ),
    };
  },

  async addSession(args) {
    await requireOwnClient(args, posInt(args.clientId, "Client"));
    const clientId = posInt(args.clientId, "Client");
    const client = await getClientRow(clientId);
    if (!client) throw new Error("Client file not found.");
    const { data, error } = await supabaseAdmin()
      .from("sessions")
      .insert({
        client_id: clientId,
        priest_id: client.priest_id,
        date: reqStr(args.date, 10, "Date"),
        odu_name: str(args.oduName, 80),
        kind: reqStr(args.kind, 40, "Kind"),
        notes: str(args.notes, 4000),
        guidance: str(args.guidance, 2000),
        next_step: str(args.nextStep, 300),
        follow_up_date: str(args.followUpDate, 10),
        share_with_client: !!args.shareWithClient,
      })
      .select("*")
      .single();
    if (error || !data) throw new Error("Could not save the session. Try again.");
    const row = data as SessionRow;
    const nextStep = str(args.nextStep, 300);
    await supabaseAdmin()
      .from("clients")
      .update({
        updated_at: new Date().toISOString(),
        ...(nextStep !== ""
          ? { next_step: nextStep, next_step_date: str(args.followUpDate, 10) }
          : {}),
      })
      .eq("id", clientId);
    return { session: sessionDto(row, client.full_name) };
  },

  async updateSession(args) {
    await requireOwnRow(args, "sessions", posInt(args.sessionId, "Session"));
    const sessionId = posInt(args.sessionId, "Session");
    await supabaseAdmin()
      .from("sessions")
      .update({
        date: reqStr(args.date, 10, "Date"),
        odu_name: str(args.oduName, 80),
        kind: reqStr(args.kind, 40, "Kind"),
        notes: str(args.notes, 4000),
        guidance: str(args.guidance, 2000),
        next_step: str(args.nextStep, 300),
        follow_up_date: str(args.followUpDate, 10),
        share_with_client: !!args.shareWithClient,
      })
      .eq("id", sessionId);
    return { ok: true as const };
  },

  async deleteSession(args) {
    await requireOwnRow(args, "sessions", posInt(args.sessionId, "Session"));
    const sessionId = posInt(args.sessionId, "Session");
    const db = supabaseAdmin();
    const { data } = await db.from("sessions").select("*").eq("id", sessionId).maybeSingle();
    const row = data as SessionRow | null;
    if (row?.audio_blob_key) await storageDelete(row.audio_blob_key);
    const { data: mediaData } = await db.from("session_media").select("*").eq("session_id", sessionId);
    for (const m of (mediaData ?? []) as SessionMediaRow[]) await storageDelete(m.blob_key);
    await db.from("session_media").delete().eq("session_id", sessionId);
    await db.from("sessions").delete().eq("id", sessionId);
    return { ok: true as const };
  },

  async saveSessionVoiceNote(args) {
    await requireOwnRow(args, "sessions", posInt(args.sessionId, "Session"));
    const sessionId = posInt(args.sessionId, "Session");
    const mimeType = str(args.mimeType, 80);
    if (!mimeType.startsWith("audio/")) throw new Error("That file is not a voice recording.");
    if (typeof args.dataBase64 !== "string" || args.dataBase64.length > 9000000) {
      throw new Error("That recording is too long to save. Record a shorter voice note.");
    }
    const durationSec = Math.max(0, Math.min(3600, Math.trunc(Number(args.durationSec) || 0)));
    const db = supabaseAdmin();
    const { data } = await db.from("sessions").select("*").eq("id", sessionId).maybeSingle();
    const session = data as SessionRow | null;
    if (!session) throw new Error("Session not found.");
    const bytes = decodeBase64(args.dataBase64);
    if (bytes.length > 6500000) {
      throw new Error("That recording is too long to save. Record a shorter voice note.");
    }
    const key = `session-voice/${sessionId}-${Date.now()}`;
    await storagePut(key, bytes, mimeType);
    if (session.audio_blob_key && session.audio_blob_key !== key) {
      await storageDelete(session.audio_blob_key);
    }
    await db
      .from("sessions")
      .update({ audio_blob_key: key, audio_mime: mimeType, audio_duration_sec: durationSec })
      .eq("id", sessionId);
    return { ok: true as const };
  },

  async getSessionVoiceNote(args) {
    await requireOwnRow(args, "sessions", posInt(args.sessionId, "Session"));
    const sessionId = posInt(args.sessionId, "Session");
    const { data } = await supabaseAdmin()
      .from("sessions")
      .select("*")
      .eq("id", sessionId)
      .maybeSingle();
    const session = data as SessionRow | null;
    if (!session || !session.audio_blob_key) {
      return { url: "", mimeType: "", durationSec: 0 };
    }
    const url = await storageSignedUrl(session.audio_blob_key);
    return { url, mimeType: session.audio_mime, durationSec: session.audio_duration_sec };
  },

  async addSessionMedia(args) {
    await requireOwnRow(args, "sessions", posInt(args.sessionId, "Session"));
    const sessionId = posInt(args.sessionId, "Session");
    const kind = args.kind === "video" ? "video" : "photo";
    const mimeType = str(args.mimeType, 80);
    const prefix = kind === "photo" ? "image/" : "video/";
    if (!mimeType.startsWith(prefix)) {
      throw new Error("That file does not match the kind of item being added.");
    }
    const db = supabaseAdmin();
    const { data } = await db.from("sessions").select("*").eq("id", sessionId).maybeSingle();
    const session = data as SessionRow | null;
    if (!session) throw new Error("Session not found.");
    const { data: existing } = await db.from("session_media").select("id").eq("session_id", sessionId);
    if ((existing ?? []).length >= 8) {
      throw new Error("A session can hold 8 gallery items at most. Remove one first.");
    }
    if (typeof args.dataBase64 !== "string" || args.dataBase64.length > 17000000) {
      throw new Error("That file is too big to save. The session itself is safe.");
    }
    const bytes = decodeBase64(args.dataBase64);
    const limit = kind === "photo" ? 6500000 : 12500000;
    if (bytes.length > limit) {
      throw new Error(
        kind === "photo"
          ? "That photo is too big to save. The session itself is safe."
          : "That video is too big to save. Videos can be up to 12 MB. The session itself is safe.",
      );
    }
    const durationSec = Math.max(0, Math.min(3600, Math.trunc(Number(args.durationSec) || 0)));
    const key = `session-media/${sessionId}-${Date.now()}-${Math.floor(Math.random() * 1000000)}`;
    await storagePut(key, bytes, mimeType);
    const { data: rowData, error } = await db
      .from("session_media")
      .insert({
        session_id: sessionId,
        priest_id: session.priest_id,
        blob_key: key,
        kind,
        mime_type: mimeType,
        duration_sec: durationSec,
      })
      .select("*")
      .single();
    if (error || !rowData) throw new Error("Could not save that item. Try again.");
    const row = rowData as SessionMediaRow;
    const url = await storageSignedUrl(key);
    return {
      item: { id: row.id, kind: row.kind, url, mimeType: row.mime_type, durationSec: row.duration_sec },
    };
  },

  async listSessionMedia(args) {
    await requireOwnRow(args, "sessions", posInt(args.sessionId, "Session"));
    const sessionId = posInt(args.sessionId, "Session");
    const { data } = await supabaseAdmin()
      .from("session_media")
      .select("*")
      .eq("session_id", sessionId)
      .order("id", { ascending: true });
    const items: MediaItemOut[] = [];
    for (const r of (data ?? []) as SessionMediaRow[]) {
      items.push({
        id: r.id,
        kind: r.kind,
        url: await storageSignedUrl(r.blob_key),
        mimeType: r.mime_type,
        durationSec: r.duration_sec,
      });
    }
    return { items };
  },

  async deleteSessionMedia(args) {
    await requireOwnMedia(args, posInt(args.mediaId, "Item"));
    const mediaId = posInt(args.mediaId, "Media");
    const db = supabaseAdmin();
    const { data } = await db.from("session_media").select("*").eq("id", mediaId).maybeSingle();
    const row = data as SessionMediaRow | null;
    if (row) {
      await storageDelete(row.blob_key);
      await db.from("session_media").delete().eq("id", mediaId);
    }
    return { ok: true as const };
  },

  async deleteSessionVoiceNote(args) {
    await requireOwnRow(args, "sessions", posInt(args.sessionId, "Session"));
    const sessionId = posInt(args.sessionId, "Session");
    const db = supabaseAdmin();
    const { data } = await db.from("sessions").select("*").eq("id", sessionId).maybeSingle();
    const session = data as SessionRow | null;
    if (session?.audio_blob_key) await storageDelete(session.audio_blob_key);
    await db
      .from("sessions")
      .update({ audio_blob_key: null, audio_mime: "", audio_duration_sec: 0 })
      .eq("id", sessionId);
    return { ok: true as const };
  },

  /* ---------------- charges, payments, invoices ---------------- */

  async addCharge(args) {
    await requireOwnClient(args, posInt(args.clientId, "Client"));
    const clientId = posInt(args.clientId, "Client");
    const amount = Math.trunc(Number(args.amount) || 0);
    if (amount <= 0 || amount > 1000000000) throw new Error("Amount is not valid.");
    const client = await getClientRow(clientId);
    if (!client) throw new Error("Client file not found.");
    const { data, error } = await supabaseAdmin()
      .from("charges")
      .insert({
        client_id: clientId,
        priest_id: client.priest_id,
        title: reqStr(args.title, 120, "Charge title"),
        amount,
        date: reqStr(args.date, 10, "Date"),
      })
      .select("*")
      .single();
    if (error || !data) throw new Error("Could not save the charge. Try again.");
    await supabaseAdmin()
      .from("clients")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", clientId);
    return { charge: chargeDto(data as ChargeRow, client.full_name, "") };
  },

  async deleteCharge(args) {
    await requireOwnRow(args, "charges", posInt(args.chargeId, "Charge"));
    const chargeId = posInt(args.chargeId, "Charge");
    const { data } = await supabaseAdmin()
      .from("charges")
      .select("*")
      .eq("id", chargeId)
      .maybeSingle();
    const row = data as ChargeRow | null;
    if (!row) throw new Error("Charge not found.");
    if (row.invoice_id != null) {
      throw new Error("This charge is on an invoice and cannot be deleted.");
    }
    await supabaseAdmin().from("charges").delete().eq("id", chargeId);
    return { ok: true as const };
  },

  async listPayments(args) {
    await requireOwnPriestId(args, posInt(args.priestId, "Temple"));
    const priestId = posInt(args.priestId, "Temple");
    const db = supabaseAdmin();
    const [{ data: rowData }, { data: clientData }] = await Promise.all([
      db.from("payments").select("*").eq("priest_id", priestId).order("id", { ascending: false }),
      db.from("clients").select("id, full_name").eq("priest_id", priestId),
    ]);
    const rows = (rowData ?? []) as PaymentRow[];
    const nameById = new Map(
      ((clientData ?? []) as { id: number; full_name: string }[]).map((c) => [c.id, c.full_name]),
    );
    const { numberById } = await invoiceMaps(priestId);
    return {
      payments: rows.map((p) =>
        paymentDto(p, nameById.get(p.client_id) ?? "", numberById.get(p.invoice_id ?? -1) ?? ""),
      ),
      totalReceived: rows.reduce((sum, p) => sum + p.amount, 0),
    };
  },

  async addPayment(args) {
    await requireOwnClient(args, posInt(args.clientId, "Client"));
    const clientId = posInt(args.clientId, "Client");
    const amount = Math.trunc(Number(args.amount) || 0);
    if (amount <= 0 || amount > 1000000000) throw new Error("Amount is not valid.");
    const invoiceId = args.invoiceId != null ? posInt(args.invoiceId, "Invoice") : null;
    const client = await getClientRow(clientId);
    if (!client) throw new Error("Client file not found.");
    let invoiceNumber = "";
    if (invoiceId != null) {
      const { data } = await supabaseAdmin()
        .from("invoices")
        .select("*")
        .eq("id", invoiceId)
        .maybeSingle();
      const inv = data as InvoiceRow | null;
      if (!inv || inv.client_id !== clientId) {
        throw new Error("That invoice does not belong to this client.");
      }
      invoiceNumber = inv.number;
    }
    const { data, error } = await supabaseAdmin()
      .from("payments")
      .insert({
        client_id: clientId,
        priest_id: client.priest_id,
        amount,
        date: reqStr(args.date, 10, "Date"),
        method: reqStr(args.method, 40, "Method"),
        purpose: str(args.purpose, 200),
        invoice_id: invoiceId,
      })
      .select("*")
      .single();
    if (error || !data) throw new Error("Could not save the payment. Try again.");
    await supabaseAdmin()
      .from("clients")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", clientId);
    return { payment: paymentDto(data as PaymentRow, client.full_name, invoiceNumber) };
  },

  async deletePayment(args) {
    await requireOwnRow(args, "payments", posInt(args.paymentId, "Payment"));
    const paymentId = posInt(args.paymentId, "Payment");
    await supabaseAdmin().from("payments").delete().eq("id", paymentId);
    return { ok: true as const };
  },

  async createInvoice(args) {
    await requireOwnClient(args, posInt(args.clientId, "Client"));
    const clientId = posInt(args.clientId, "Client");
    const client = await getClientRow(clientId);
    if (!client) throw new Error("Client file not found.");
    const db = supabaseAdmin();
    const { data: openData } = await db
      .from("charges")
      .select("*")
      .eq("client_id", clientId)
      .is("invoice_id", null);
    const open = (openData ?? []) as ChargeRow[];
    if (open.length === 0) {
      throw new Error("This client has no charges waiting for an invoice. Add a charge first.");
    }
    const { data: existingData } = await db
      .from("invoices")
      .select("id")
      .eq("priest_id", client.priest_id);
    const number = `INV-${String((existingData ?? []).length + 1).padStart(4, "0")}`;
    const { data, error } = await db
      .from("invoices")
      .insert({
        priest_id: client.priest_id,
        client_id: clientId,
        number,
        issue_date: todayStr(),
        due_date: str(args.dueDate, 10),
        notes: str(args.notes, 500),
      })
      .select("*")
      .single();
    if (error || !data) throw new Error("Could not create the invoice. Try again.");
    const inv = data as InvoiceRow;
    for (const c of open) {
      await db.from("charges").update({ invoice_id: inv.id }).eq("id", c.id);
    }
    const t = await invoiceTotals(inv.id);
    return { invoice: invoiceDto(inv, client.full_name, t.total, t.paid) };
  },

  async getInvoice(args) {
    await requireOwnRow(args, "invoices", posInt(args.invoiceId, "Invoice"));
    const invoiceId = posInt(args.invoiceId, "Invoice");
    const db = supabaseAdmin();
    const { data } = await db.from("invoices").select("*").eq("id", invoiceId).maybeSingle();
    const inv = data as InvoiceRow | null;
    if (!inv) throw new Error("Invoice not found.");
    const client = await getClientRow(inv.client_id);
    const priest = await getPriest(inv.priest_id);
    const t = await invoiceTotals(inv.id);
    return {
      invoice: invoiceDto(inv, client?.full_name ?? "", t.total, t.paid),
      items: t.items.map((c) => chargeDto(c, client?.full_name ?? "", inv.number)),
      payments: t.pays.map((p) => paymentDto(p, client?.full_name ?? "", inv.number)),
      clientWhatsapp: client?.whatsapp ?? "",
      templeName: priest?.temple_name ?? "",
      priestName: priest?.name ?? "",
      priestTitle: priest?.title ?? "",
      priestWhatsapp: priest?.whatsapp ?? "",
    };
  },

  async listInvoices(args) {
    await requireOwnPriestId(args, posInt(args.priestId, "Temple"));
    const priestId = posInt(args.priestId, "Temple");
    const db = supabaseAdmin();
    const [{ data: rowData }, { data: clientData }] = await Promise.all([
      db.from("invoices").select("*").eq("priest_id", priestId).order("id", { ascending: false }),
      db.from("clients").select("id, full_name").eq("priest_id", priestId),
    ]);
    const nameById = new Map(
      ((clientData ?? []) as { id: number; full_name: string }[]).map((c) => [c.id, c.full_name]),
    );
    const out: InvoiceOut[] = [];
    for (const inv of (rowData ?? []) as InvoiceRow[]) {
      const t = await invoiceTotals(inv.id);
      out.push(invoiceDto(inv, nameById.get(inv.client_id) ?? "", t.total, t.paid));
    }
    return { invoices: out };
  },

  async setInvoiceStatus(args) {
    await requireOwnRow(args, "invoices", posInt(args.invoiceId, "Invoice"));
    const invoiceId = posInt(args.invoiceId, "Invoice");
    if (args.status !== "draft" && args.status !== "sent") {
      throw new Error("Status is not valid.");
    }
    await supabaseAdmin().from("invoices").update({ status: args.status }).eq("id", invoiceId);
    return { ok: true as const };
  },

  /* ---------------- workspace and photo reading (OCR) ---------------- */

  async readPhotoText(args) {
    await requirePriest(args);
    const mimeType = str(args.mimeType, 80);
    const kind = mimeType.startsWith("image/png")
      ? "image/png"
      : mimeType.startsWith("image/jpeg")
        ? "image/jpeg"
        : null;
    if (!kind) {
      throw new Error("That photo could not be read. Use a JPEG or PNG photo.");
    }
    if (typeof args.dataBase64 !== "string" || args.dataBase64.length > 9000000) {
      throw new Error("That photo is too big to read.");
    }
    // The Ile Ose OCR road: a vision model reads the page with the same
    // instructions the original build used. Configure any
    // OpenAI-compatible vision endpoint through the server environment:
    //   OCR_API_KEY   (required for reading; without it this action says so
    //                  plainly and the photo can still be filed and typed)
    //   OCR_API_URL   default https://api.openai.com/v1/chat/completions
    //   OCR_MODEL     default gpt-4o-mini
    const apiKey = process.env.OCR_API_KEY;
    if (!apiKey) {
      throw new Error(
        "The photo reader is not switched on for this server yet. You can still file the photo and type the words yourself.",
      );
    }
    const apiUrl = process.env.OCR_API_URL || "https://api.openai.com/v1/chat/completions";
    const model = process.env.OCR_MODEL || "gpt-4o-mini";
    const prompt =
      "Transcribe all of the text visible in this photo of a handwritten or printed page, exactly as written, line by line, keeping the line breaks. The writing is Yoruba and English: preserve every tone mark and the subdot letters (ẹ, ọ, ṣ and their capitals) exactly as they appear. Where a word or line is genuinely hard to make out, give your best reading of it anyway, and include that whole line, word for word as you read it, in the unsure lines list so the reader can check it against the photo. Never invent words that are not there. If the photo holds no readable text at all, return empty text and an empty list. Reply with JSON only, in this shape: {\"text\": string, \"unsureLines\": string[]}";
    const res = await fetch(apiUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              {
                type: "image_url",
                image_url: { url: `data:${kind};base64,${args.dataBase64}` },
              },
            ],
          },
        ],
      }),
    });
    if (!res.ok) {
      throw new Error("The photo reader could not read that photo. Try again, or type the words yourself.");
    }
    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = json.choices?.[0]?.message?.content ?? "";
    let parsed: { text?: unknown; unsureLines?: unknown } = {};
    try {
      parsed = JSON.parse(content) as { text?: unknown; unsureLines?: unknown };
    } catch {
      parsed = { text: content, unsureLines: [] };
    }
    const text = typeof parsed.text === "string" ? parsed.text.slice(0, 20000) : "";
    const unsureLines = Array.isArray(parsed.unsureLines)
      ? parsed.unsureLines.filter((x): x is string => typeof x === "string").slice(0, 100)
      : [];
    return { text, unsureLines };
  },

  async createWorkspaceItem(args) {
    await requireOwnPriestId(args, posInt(args.priestId, "Temple"));
    const priestId = posInt(args.priestId, "Temple");
    const mimeType = str(args.mimeType, 80);
    if (!mimeType.startsWith("image/")) {
      throw new Error("Workspace items are photos. Choose a photo.");
    }
    if (typeof args.dataBase64 !== "string" || args.dataBase64.length > 9000000) {
      throw new Error("That photo is too big to file. The workspace holds photos up to about 6 MB.");
    }
    const bytes = decodeBase64(args.dataBase64);
    if (bytes.length > 6500000) {
      throw new Error("That photo is too big to file. The workspace holds photos up to about 6 MB.");
    }
    const key = `workspace/${priestId}-${Date.now()}-${Math.floor(Math.random() * 1000000)}`;
    await storagePut(key, bytes, mimeType);
    const unsure = Array.isArray(args.unsureLines)
      ? args.unsureLines.filter((x): x is string => typeof x === "string").slice(0, 100)
      : [];
    const wasRead = !!args.wasRead;
    const { data, error } = await supabaseAdmin()
      .from("workspace_items")
      .insert({
        priest_id: priestId,
        blob_key: key,
        mime_type: mimeType,
        title: str(args.title, 120),
        category: str(args.category, 40) || "ebe_agba",
        work_type: args.workType === "etu" ? "etu" : "ose",
        tags: str(args.tags, 200),
        date: str(args.date, 10),
        client_id: args.clientId != null ? posInt(args.clientId, "Client") : null,
        session_id: args.sessionId != null ? posInt(args.sessionId, "Session") : null,
        ocr_text: typeof args.ocrText === "string" ? args.ocrText.slice(0, 20000) : "",
        unsure_lines: unsure,
        ocr_status: !wasRead ? "pending" : unsure.length > 0 ? "needs_review" : "done",
      })
      .select("*")
      .single();
    if (error || !data) throw new Error("Could not file that photo. Try again.");
    return { item: await workspaceItemDto(data as WorkspaceRow) };
  },

  async listWorkspaceItems(args) {
    await requireOwnPriestId(args, posInt(args.priestId, "Temple"));
    const priestId = posInt(args.priestId, "Temple");
    const db = supabaseAdmin();
    const { data } = await db
      .from("workspace_items")
      .select("*")
      .eq("priest_id", priestId)
      .order("id", { ascending: false });
    let rows = (data ?? []) as WorkspaceRow[];
    if (args.clientId != null) {
      const cid = posInt(args.clientId, "Client");
      rows = rows.filter((r) => r.client_id === cid);
    }
    const { data: clientData } = await db
      .from("clients")
      .select("id, full_name")
      .eq("priest_id", priestId);
    const nameById = new Map(
      ((clientData ?? []) as { id: number; full_name: string }[]).map((c) => [c.id, c.full_name]),
    );
    const q = str(args.search, 120).toLowerCase();
    const filtered = q
      ? rows.filter(
          (r) =>
            r.ocr_text.toLowerCase().includes(q) ||
            r.title.toLowerCase().includes(q) ||
            r.tags.toLowerCase().includes(q) ||
            (r.client_id != null && (nameById.get(r.client_id) ?? "").toLowerCase().includes(q)),
        )
      : rows;
    const items: WorkspaceItemOut[] = [];
    for (const r of filtered) items.push(await workspaceItemDto(r, nameById));
    return { items };
  },

  async getWorkspaceItem(args) {
    await requireOwnRow(args, "workspace_items", posInt(args.itemId, "Item"));
    const itemId = posInt(args.itemId, "Workspace item");
    const db = supabaseAdmin();
    const { data } = await db.from("workspace_items").select("*").eq("id", itemId).maybeSingle();
    const row = data as WorkspaceRow | null;
    if (!row) throw new Error("Workspace item not found.");
    let sessionLabel = "";
    if (row.session_id != null) {
      const { data: sData } = await db.from("sessions").select("*").eq("id", row.session_id).maybeSingle();
      const s = sData as SessionRow | null;
      if (s) sessionLabel = `${s.kind}${s.odu_name ? ` · ${s.odu_name}` : ""} · ${s.date}`;
    }
    return { item: await workspaceItemDto(row), sessionLabel };
  },

  async updateWorkspaceItem(args) {
    await requireOwnRow(args, "workspace_items", posInt(args.itemId, "Item"));
    const itemId = posInt(args.itemId, "Workspace item");
    const unsure = Array.isArray(args.unsureLines)
      ? args.unsureLines.filter((x): x is string => typeof x === "string").slice(0, 100)
      : [];
    const wasRead = !!args.wasRead;
    const { data, error } = await supabaseAdmin()
      .from("workspace_items")
      .update({
        title: str(args.title, 120),
        category: reqStr(args.category, 40, "Category"),
        work_type: args.workType === "etu" ? "etu" : "ose",
        tags: str(args.tags, 200),
        date: str(args.date, 10),
        client_id: args.clientId != null ? posInt(args.clientId, "Client") : null,
        session_id: args.sessionId != null ? posInt(args.sessionId, "Session") : null,
        ocr_text: typeof args.ocrText === "string" ? args.ocrText.slice(0, 20000) : "",
        unsure_lines: unsure,
        ocr_status: !wasRead ? "pending" : unsure.length > 0 ? "needs_review" : "done",
        updated_at: new Date().toISOString(),
      })
      .eq("id", itemId)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw new Error("Workspace item not found.");
    return { item: await workspaceItemDto(data as WorkspaceRow) };
  },

  async deleteWorkspaceItem(args) {
    await requireOwnRow(args, "workspace_items", posInt(args.itemId, "Item"));
    const itemId = posInt(args.itemId, "Workspace item");
    const db = supabaseAdmin();
    const { data } = await db.from("workspace_items").select("*").eq("id", itemId).maybeSingle();
    const row = data as WorkspaceRow | null;
    if (row) {
      await storageDelete(row.blob_key);
      await db.from("workspace_items").delete().eq("id", itemId);
    }
    return { ok: true as const };
  },

  /* ---------------- client tracking ---------------- */

  async trackByPasscode(args) {
    const empty = {
      found: false,
      templeName: "",
      priestName: "",
      priestTitle: "",
      priestWhatsapp: "",
      fullName: "",
      label: "client",
      oduName: "",
      status: "",
      nextStep: "",
      nextStepDate: "",
      showMoney: false,
      totalCharged: 0,
      totalPaid: 0,
      sessions: [] as SessionOut[],
      payments: [] as PaymentOut[],
      invoices: [] as InvoiceOut[],
      intakeEnabled: false,
      intakeFilled: false,
      motherName: "",
      dob: "",
      occupation: "",
      location: "",
      whatsapp: "",
    };
    const passcode = str(args.passcode, 12).toUpperCase();
    if (!passcode) return empty;
    const db = supabaseAdmin();
    const { data } = await db
      .from("clients")
      .select("*")
      .eq("passcode", passcode)
      .maybeSingle();
    const client = data as ClientRow | null;
    if (!client) return empty;
    const priest = await getPriest(client.priest_id);
    const showMoney = priest?.track_show_money ?? true;
    const { data: sessionData } = await db
      .from("sessions")
      .select("*")
      .eq("client_id", client.id)
      .eq("share_with_client", true)
      .order("id", { ascending: false });
    // Private notes are the Babalawo's alone: the tracking view carries
    // the sitting and its guidance, never the private note text. The
    // voice note is private in the same way: its key is stripped here,
    // so the tracking view never learns a recording exists.
    const sharedSessions = ((sessionData ?? []) as SessionRow[]).map((s) =>
      sessionDto(
        { ...s, notes: "", audio_blob_key: null, audio_duration_sec: 0 },
        client.full_name,
      ),
    );
    const { numberById } = await invoiceMaps(client.priest_id);
    const { paymentRows, totalCharged, totalPaid } = await clientMoney(client.id);
    const { data: invoiceData } = await db
      .from("invoices")
      .select("*")
      .eq("client_id", client.id)
      .order("id", { ascending: false });
    const invoices: InvoiceOut[] = [];
    if (showMoney) {
      for (const inv of (invoiceData ?? []) as InvoiceRow[]) {
        const t = await invoiceTotals(inv.id);
        invoices.push(invoiceDto(inv, client.full_name, t.total, t.paid));
      }
    }
    return {
      found: true,
      templeName: priest?.temple_name ?? "",
      priestName: priest?.name ?? "",
      priestTitle: priest?.title ?? "",
      priestWhatsapp: priest?.whatsapp ?? "",
      fullName: client.full_name,
      label: client.label,
      oduName: client.label === "omo_awo" ? client.odu_name : "",
      status: client.status,
      nextStep: client.next_step,
      nextStepDate: client.next_step_date,
      showMoney,
      totalCharged: showMoney ? totalCharged : 0,
      totalPaid: showMoney ? totalPaid : 0,
      sessions: sharedSessions,
      payments: showMoney
        ? [...paymentRows]
            .sort((a, b) => b.id - a.id)
            .map((p) =>
              paymentDto(p, client.full_name, numberById.get(p.invoice_id ?? -1) ?? ""),
            )
        : [],
      invoices,
      intakeEnabled: priest?.intake_enabled !== false,
      intakeFilled: !!client.intake_filled_at,
      motherName: client.mother_name,
      dob: client.dob,
      occupation: client.occupation,
      location: client.location,
      whatsapp: client.whatsapp,
    };
  },

  async submitIntake(args) {
    const passcode = str(args.passcode, 12).toUpperCase();
    if (!passcode) return { ok: false, message: "This link is not complete. Ask your Babalawo for the full link." };
    const db = supabaseAdmin();
    const { data } = await db.from("clients").select("*").eq("passcode", passcode).maybeSingle();
    const client = data as ClientRow | null;
    if (!client) return { ok: false, message: "We could not find your file. Check the link and passcode with your Babalawo." };
    const priest = await getPriest(client.priest_id);
    if (!priest || priest.intake_enabled === false) {
      return { ok: false, message: "This form is not open. Message your Babalawo directly." };
    }
    const fullName = reqStr(args.fullName, 120, "Your full name");
    const { error } = await db
      .from("clients")
      .update({
        full_name: fullName,
        mother_name: str(args.motherName, 120),
        dob: str(args.dob, 40),
        occupation: str(args.occupation, 120),
        location: str(args.location, 160),
        whatsapp: str(args.whatsapp, 200),
        intake_filled_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", client.id);
    if (error) throw new Error(error.message);
    void sendPushToPriest(client.priest_id, {
      title: "New client form",
      body: `${fullName} just filled their form. Their file is ready in your temple.`,
      url: "/",
    }).catch(() => undefined);
    return { ok: true, message: "Thank you. Your Babalawo now has your file." };
  },

  async getPushPublicKey() {
    const keys = await getVapidKeys();
    return { publicKey: keys?.publicKey ?? "" };
  },

  async savePushSubscription(args) {
    const priest = await priestFromToken(args.token);
    const endpoint = str(args.endpoint, 1000);
    const p256dh = str(args.p256dh, 300);
    const auth = str(args.auth, 300);
    if (!endpoint || !p256dh || !auth) throw new Error("This phone could not be set for notifications.");
    const { error } = await supabaseAdmin()
      .from("push_subscriptions")
      .upsert(
        { priest_id: priest.id, endpoint, p256dh, auth },
        { onConflict: "endpoint" },
      );
    if (error) throw new Error(error.message);
    return { ok: true as const };
  },

  async removePushSubscription(args) {
    const priest = await priestFromToken(args.token);
    await supabaseAdmin()
      .from("push_subscriptions")
      .delete()
      .eq("priest_id", priest.id)
      .eq("endpoint", str(args.endpoint, 1000));
    return { ok: true as const };
  },

  async sendTestPush(args) {
    const priest = await priestFromToken(args.token);
    return sendPushToPriest(priest.id, {
      title: "Babalawo",
      body: "Notifications are working on this phone.",
      url: "/",
    });
  },
};
