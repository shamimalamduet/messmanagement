import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import * as webpush from 'web-push';

function getArgValue(flag: string): string | undefined {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === flag && args[i + 1]) return args[i + 1];
    if (arg.startsWith(`${flag}=`)) return arg.slice(flag.length + 1);
  }
  return undefined;
}

const cliPort = Number(getArgValue('--port'));
const envPort = Number(process.env.PORT);
const PORT =
  Number.isFinite(cliPort) && cliPort > 0
    ? cliPort
    : Number.isFinite(envPort) && envPort > 0
    ? envPort
    : 3000;
const HOST = getArgValue('--host') || '0.0.0.0';
const MESS_ID = 'main-mess';
const IS_PROD = process.env.NODE_ENV === 'production';

interface FirebasePublicConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId: string;
}

interface StoredPushSub {
  subId: string;
  target: 'portal' | 'manager';
  endpoint: string;
  p256dh: string;
  auth: string;
  memberId?: string;
}

function loadFirebaseConfig(): FirebasePublicConfig | null {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(cfgPath)) return null;
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
    if (!raw?.projectId || !raw?.apiKey) return null;
    return {
      projectId: String(raw.projectId),
      apiKey: String(raw.apiKey),
      firestoreDatabaseId: String(raw.firestoreDatabaseId || '(default)'),
    };
  } catch {
    return null;
  }
}

const DEFAULT_VAPID_SUBJECT = 'mailto:admin@messkhata.local';

function normalizeVapidSubject(raw?: string): string {
  const candidates = [raw, process.env.APP_URL, DEFAULT_VAPID_SUBJECT];
  for (const item of candidates) {
    const candidate = (item || '').trim();
    if (!candidate) continue;
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === 'mailto:' && parsed.pathname.includes('@')) {
        return candidate;
      }
      if (parsed.protocol === 'https:' && parsed.hostname.includes('.')) {
        return candidate;
      }
    } catch {
      // Try next candidate
    }
  }
  return DEFAULT_VAPID_SUBJECT;
}

function isLikelyValidVapidKey(key: string): boolean {
  if (!key || key.length < 30 || /\s/.test(key)) return false;
  if (/^VAPID_|^MY_/i.test(key)) return false;
  return /^[A-Za-z0-9_-]+={0,2}$/.test(key);
}

function loadOrCreateVapidKeys(): { publicKey: string; privateKey: string; subject: string } {
  const envPublic = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPrivate = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = normalizeVapidSubject(process.env.VAPID_SUBJECT);

  if (isLikelyValidVapidKey(envPublic) && isLikelyValidVapidKey(envPrivate)) {
    return { publicKey: envPublic, privateKey: envPrivate, subject };
  }

  const cachePath = path.resolve(process.cwd(), '.vapid-keys.json');
  try {
    if (fs.existsSync(cachePath)) {
      const parsed = JSON.parse(fs.readFileSync(cachePath, 'utf-8'));
      const cachedPub = String(parsed?.publicKey || '').trim();
      const cachedPriv = String(parsed?.privateKey || '').trim();
      if (isLikelyValidVapidKey(cachedPub) && isLikelyValidVapidKey(cachedPriv)) {
        return {
          publicKey: cachedPub,
          privateKey: cachedPriv,
          subject,
        };
      }
    }
  } catch {
    // Regenerate if cache file is unreadable
  }

  const generated = webpush.generateVAPIDKeys();
  try {
    fs.writeFileSync(
      cachePath,
      JSON.stringify({ publicKey: generated.publicKey, privateKey: generated.privateKey }, null, 2),
      { mode: 0o600 }
    );
  } catch {
    // Continue even if disk write fails in read-only environment
  }
  return {
    publicKey: generated.publicKey,
    privateKey: generated.privateKey,
    subject,
  };
}

function configureWebPush(): { publicKey: string; privateKey: string; subject: string } {
  const candidate = loadOrCreateVapidKeys();
  try {
    webpush.setVapidDetails(candidate.subject, candidate.publicKey, candidate.privateKey);
    return candidate;
  } catch (err) {
    console.warn(
      'Configured VAPID details were invalid; falling back to auto-generated keys:',
      err instanceof Error ? err.message : String(err)
    );
    const generated = webpush.generateVAPIDKeys();
    webpush.setVapidDetails(DEFAULT_VAPID_SUBJECT, generated.publicKey, generated.privateKey);
    return {
      publicKey: generated.publicKey,
      privateKey: generated.privateKey,
      subject: DEFAULT_VAPID_SUBJECT,
    };
  }
}

function makeSubId(endpoint: string): string {
  return 'sub_' + crypto.createHash('sha256').update(endpoint).digest('hex').slice(0, 32);
}

const fbConfig = loadFirebaseConfig();
const vapid = configureWebPush();

const localSubscriptions = new Map<string, StoredPushSub>();
const firedScheduleKeys = new Set<string>();

async function fetchFirestoreSubscriptions(): Promise<StoredPushSub[]> {
  if (!fbConfig) return [];
  try {
    const dbId = encodeURIComponent(fbConfig.firestoreDatabaseId);
    const proj = encodeURIComponent(fbConfig.projectId);
    const key = encodeURIComponent(fbConfig.apiKey);
    const url = `https://firestore.googleapis.com/v1/projects/${proj}/databases/${dbId}/documents/messes/${MESS_ID}/pushSubscriptions?pageSize=300&key=${key}`;
    const resp = await fetch(url, { cache: 'no-store' });
    if (!resp.ok) return [];
    const json = (await resp.json()) as {
      documents?: Array<{
        name?: string;
        fields?: Record<string, { stringValue?: string }>;
      }>;
    };
    const docs = Array.isArray(json.documents) ? json.documents : [];
    const results: StoredPushSub[] = [];
    for (const d of docs) {
      const f = d.fields || {};
      const target = f.target?.stringValue === 'manager' ? 'manager' : f.target?.stringValue === 'portal' ? 'portal' : null;
      const endpoint = f.endpoint?.stringValue || '';
      const p256dh = f.p256dh?.stringValue || '';
      const auth = f.auth?.stringValue || '';
      if (!target || !endpoint.startsWith('https://') || !p256dh || !auth) continue;
      const nameParts = String(d.name || '').split('/');
      const subId = nameParts[nameParts.length - 1] || makeSubId(endpoint);
      const item: StoredPushSub = {
        subId,
        target,
        endpoint,
        p256dh,
        auth,
        memberId: f.memberId?.stringValue || undefined,
      };
      localSubscriptions.set(endpoint, item);
      results.push(item);
    }
    return results;
  } catch {
    return [];
  }
}

async function deleteFirestoreSubscription(subId: string): Promise<void> {
  if (!fbConfig || !subId) return;
  try {
    const dbId = encodeURIComponent(fbConfig.firestoreDatabaseId);
    const proj = encodeURIComponent(fbConfig.projectId);
    const key = encodeURIComponent(fbConfig.apiKey);
    const url = `https://firestore.googleapis.com/v1/projects/${proj}/databases/${dbId}/documents/messes/${MESS_ID}/pushSubscriptions/${encodeURIComponent(subId)}?key=${key}`;
    await fetch(url, { method: 'DELETE' });
  } catch {
    // Ignore stale cleanup failures
  }
}

async function dispatchWebPush(params: {
  target: 'portal' | 'manager' | 'all';
  title: string;
  message: string;
  silent?: boolean;
  tag?: string;
  url?: string;
}): Promise<{ sent: number; failed: number; totalTargets: number }> {
  await fetchFirestoreSubscriptions();

  const targets = Array.from(localSubscriptions.values()).filter((s) =>
    params.target === 'all' ? true : s.target === params.target
  );

  let sent = 0;
  let failed = 0;

  await Promise.all(
    targets.map(async (sub) => {
      const defaultUrl = sub.target === 'portal' ? '/border/' : '/';
      const payload = JSON.stringify({
        title: params.title,
        body: params.message,
        message: params.message,
        silent: Boolean(params.silent),
        tag: params.tag || `messkhata_${sub.target}_${Date.now()}`,
        url: params.url || defaultUrl,
      });

      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          payload,
          { TTL: 3600, urgency: 'high' }
        );
        sent += 1;
      } catch (err: unknown) {
        failed += 1;
        const statusCode =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as { statusCode?: number }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          localSubscriptions.delete(sub.endpoint);
          await deleteFirestoreSubscription(sub.subId);
        }
      }
    })
  );

  return { sent, failed, totalTargets: targets.length };
}

function getDhakaDateTimeParts(): { dateStr: string; hhmm: string; minutes: number } {
  try {
    const now = new Date();
    const dateParts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const timeParts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const pick = (parts: Intl.DateTimeFormatPart[], type: string) =>
      parts.find((p) => p.type === type)?.value || '';
    const dateStr = `${pick(dateParts, 'year')}-${pick(dateParts, 'month')}-${pick(dateParts, 'day')}`;
    const hRaw = pick(timeParts, 'hour');
    const hh = (hRaw === '24' ? '00' : hRaw).padStart(2, '0');
    const mm = pick(timeParts, 'minute').padStart(2, '0');
    return { dateStr, hhmm: `${hh}:${mm}`, minutes: Number(hh) * 60 + Number(mm) };
  } catch {
    const d = new Date(Date.now() + 6 * 3600 * 1000);
    const dateStr = d.toISOString().slice(0, 10);
    const hhmm = d.toISOString().slice(11, 16);
    const [hh, mm] = hhmm.split(':').map(Number);
    return { dateStr, hhmm, minutes: hh * 60 + mm };
  }
}

function parseMinutes(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm || '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (Number.isNaN(h) || Number.isNaN(min) || h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

function extractStringArray(field?: { arrayValue?: { values?: Array<{ stringValue?: string }> } }): string[] {
  const vals = field?.arrayValue?.values;
  if (!Array.isArray(vals)) return [];
  return vals.map((v) => v.stringValue || '').filter(Boolean);
}

async function runScheduledPushCheck(): Promise<void> {
  if (!fbConfig) return;
  try {
    const dbId = encodeURIComponent(fbConfig.firestoreDatabaseId);
    const proj = encodeURIComponent(fbConfig.projectId);
    const key = encodeURIComponent(fbConfig.apiKey);
    const url = `https://firestore.googleapis.com/v1/projects/${proj}/databases/${dbId}/documents/messes/${MESS_ID}?key=${key}`;
    const resp = await fetch(url, { cache: 'no-store' });
    if (!resp.ok) return;
    const docJson = (await resp.json()) as {
      fields?: Record<
        string,
        {
          stringValue?: string;
          booleanValue?: boolean;
          arrayValue?: { values?: Array<{ stringValue?: string }> };
        }
      >;
    };
    const f = docJson.fields;
    if (!f) return;

    const messName = f.messName?.stringValue || 'মেসখাতা';
    const { dateStr, minutes: nowMins } = getDhakaDateTimeParts();

    // 1. Border Portal scheduled notifications (e.g. 09:00 AM daily)
    const portalEnabled = f.portalReminderEnabled?.booleanValue !== false;
    const portalTimes = extractStringArray(f.portalReminderTimes);
    if (portalEnabled && portalTimes.length > 0) {
      const portalTitle = f.portalReminderTitle?.stringValue || '⏰ সকালের মিল এন্ট্রি রিমাইন্ডার';
      const portalMsg =
        f.portalReminderMessage?.stringValue || 'সকালের নির্ধারিত সময়ের মধ্যে আজকের মিল এন্ট্রি দিন।';
      const portalSilent = f.portalReminderSound?.booleanValue === false;

      for (const rTime of portalTimes) {
        const schedMins = parseMinutes(rTime);
        if (schedMins === null) continue;
        const diff = nowMins - schedMins;
        if (diff < 0 || diff > 2) continue;

        const keyId = `portal_${dateStr}_${rTime}`;
        if (firedScheduleKeys.has(keyId)) continue;
        firedScheduleKeys.add(keyId);

        await dispatchWebPush({
          target: 'portal',
          title: `${portalTitle} — ${messName}`,
          message: portalMsg,
          silent: portalSilent,
          tag: `messkhata_portal_sched_${dateStr}_${rTime}`,
          url: '/border/',
        });
      }
    }

    // 2. Main Manager App scheduled notifications
    const mgrEnabled = f.reminderEnabled?.booleanValue !== false;
    const mgrTimes = extractStringArray(f.reminderTimes);
    if (mgrEnabled && mgrTimes.length > 0) {
      const mgrTitle = f.reminderTitle?.stringValue || '⏰ মিল এন্ট্রি রিমাইন্ডার';
      const mgrMsg =
        f.reminderMessage?.stringValue ||
        'বর্ডারদের আজকের মিল এন্ট্রি যাচাই করুন এবং প্রয়োজনে রিমাইন্ডার পাঠান।';
      const mgrSilent = f.reminderSound?.booleanValue === false;

      for (const rTime of mgrTimes) {
        const schedMins = parseMinutes(rTime);
        if (schedMins === null) continue;
        const diff = nowMins - schedMins;
        if (diff < 0 || diff > 2) continue;

        const keyId = `manager_${dateStr}_${rTime}`;
        if (firedScheduleKeys.has(keyId)) continue;
        firedScheduleKeys.add(keyId);

        await dispatchWebPush({
          target: 'manager',
          title: `${mgrTitle} — ${messName}`,
          message: mgrMsg,
          silent: mgrSilent,
          tag: `messkhata_mgr_sched_${dateStr}_${rTime}`,
          url: '/',
        });
      }
    }

    if (firedScheduleKeys.size > 200) {
      const recent = Array.from(firedScheduleKeys).slice(-120);
      firedScheduleKeys.clear();
      recent.forEach((k) => firedScheduleKeys.add(k));
    }
  } catch {
    // Ignore transient network errors on background interval
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      vapidConfigured: Boolean(vapid.publicKey && vapid.privateKey),
      cachedSubscriptions: localSubscriptions.size,
    });
  });

  app.get('/api/push/vapid-public-key', (_req, res) => {
    res.json({ publicKey: vapid.publicKey });
  });

  app.post('/api/push/subscribe', (req, res) => {
    const body = req.body as {
      target?: unknown;
      memberId?: unknown;
      subscription?: {
        endpoint?: unknown;
        keys?: { p256dh?: unknown; auth?: unknown };
      };
    };

    const target = body?.target === 'manager' ? 'manager' : body?.target === 'portal' ? 'portal' : null;
    const endpoint = typeof body?.subscription?.endpoint === 'string' ? body.subscription.endpoint.trim() : '';
    const p256dh = typeof body?.subscription?.keys?.p256dh === 'string' ? body.subscription.keys.p256dh.trim() : '';
    const auth = typeof body?.subscription?.keys?.auth === 'string' ? body.subscription.keys.auth.trim() : '';
    const memberId = typeof body?.memberId === 'string' ? body.memberId.trim().slice(0, 128) : undefined;

    if (!target || !endpoint.startsWith('https://') || endpoint.length < 20 || endpoint.length > 1000 || !p256dh || !auth) {
      res.status(400).json({ ok: false, error: 'Invalid push subscription payload' });
      return;
    }

    const subId = makeSubId(endpoint);
    localSubscriptions.set(endpoint, { subId, target, endpoint, p256dh, auth, memberId });
    res.json({ ok: true, subId });
  });

  app.post('/api/push/unsubscribe', async (req, res) => {
    const body = req.body as { endpoint?: unknown };
    const endpoint = typeof body?.endpoint === 'string' ? body.endpoint.trim() : '';
    if (!endpoint.startsWith('https://')) {
      res.status(400).json({ ok: false, error: 'Invalid endpoint' });
      return;
    }
    const existing = localSubscriptions.get(endpoint);
    const subId = existing?.subId || makeSubId(endpoint);
    localSubscriptions.delete(endpoint);
    await deleteFirestoreSubscription(subId);
    res.json({ ok: true });
  });

  app.post('/api/push/send', async (req, res) => {
    const body = req.body as {
      target?: unknown;
      title?: unknown;
      message?: unknown;
      silent?: unknown;
      tag?: unknown;
      url?: unknown;
    };

    const target =
      body?.target === 'portal' || body?.target === 'manager' || body?.target === 'all'
        ? body.target
        : null;
    const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 120) : '';
    const message = typeof body?.message === 'string' ? body.message.trim().slice(0, 500) : '';
    const silent = Boolean(body?.silent);
    const tag = typeof body?.tag === 'string' ? body.tag.trim().slice(0, 100) : undefined;
    const url = typeof body?.url === 'string' && body.url.startsWith('/') ? body.url.trim().slice(0, 120) : undefined;

    if (!target || !title || !message) {
      res.status(400).json({ ok: false, error: 'Invalid push payload' });
      return;
    }

    const result = await dispatchWebPush({ target, title, message, silent, tag, url });
    res.json({ ok: true, ...result });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'mpa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use((req, res, next) => {
      if (req.method === 'GET' && req.path === '/border') {
        const q = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
        res.redirect(302, `/border/${q}`);
        return;
      }
      next();
    });
    app.use(express.static(distDir));
    app.get('/border/*', (_req, res) => {
      res.sendFile(path.join(distDir, 'border', 'index.html'));
    });
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`MessKhata server running on http://${HOST}:${PORT} (${IS_PROD ? 'production' : 'development'})`);
    void fetchFirestoreSubscriptions();
    setInterval(() => {
      void runScheduledPushCheck();
    }, 30_000);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MessKhata server:', err);
  process.exit(1);
});
