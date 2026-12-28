/* Dedicated Service Worker for Border Entry Portal (/border/) */
const PORTAL_SW_CACHE = 'messkhata-portal-sw-v1';
const CONFIG_KEY = '/__portal_sw_config__.json';
const FIRED_KEY = '/__portal_sw_fired__.json';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      await self.clients.claim();
      await checkPortalScheduledAndPushes();
    })()
  );
});

async function readJsonFromCache(key, fallback) {
  try {
    const cache = await caches.open(PORTAL_SW_CACHE);
    const res = await cache.match(key);
    if (!res) return fallback;
    return await res.json();
  } catch {
    return fallback;
  }
}

async function writeJsonToCache(key, value) {
  try {
    const cache = await caches.open(PORTAL_SW_CACHE);
    await cache.put(
      key,
      new Response(JSON.stringify(value), {
        headers: { 'Content-Type': 'application/json' },
      })
    );
  } catch {
    // Ignore storage errors
  }
}

function getDhakaNowParts() {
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
    const pick = (parts, type) => (parts.find((p) => p.type === type) || {}).value || '';
    const dateStr = `${pick(dateParts, 'year')}-${pick(dateParts, 'month')}-${pick(dateParts, 'day')}`;
    const hRaw = pick(timeParts, 'hour');
    const hh = hRaw === '24' ? '00' : hRaw.padStart(2, '0');
    const mm = pick(timeParts, 'minute').padStart(2, '0');
    return { dateStr, hhmm: `${hh}:${mm}` };
  } catch {
    const d = new Date(Date.now() + 6 * 3600 * 1000);
    return {
      dateStr: d.toISOString().slice(0, 10),
      hhmm: d.toISOString().slice(11, 16),
    };
  }
}

function parseMinutes(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm || '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (Number.isNaN(h) || Number.isNaN(min) || h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

async function displayPortalHeadUpNotification({ title, body, tag, silent, url }) {
  try {
    await self.registration.showNotification(title, {
      body,
      icon: '/portal-192x192.png',
      badge: '/portal-192x192.png',
      tag: tag || 'messkhata_portal_notif',
      renotify: true,
      requireInteraction: true,
      silent: Boolean(silent),
      vibrate: silent ? undefined : [260, 100, 260],
      data: { url: url || '/border/' },
    });
  } catch {
    // Ignore showNotification errors if permission not granted
  }
}

async function checkPortalScheduledAndPushes() {
  const config = await readJsonFromCache(CONFIG_KEY, null);
  if (!config) return;

  const fired = await readJsonFromCache(FIRED_KEY, { sched: [], pushes: [] });
  const schedSet = new Set(Array.isArray(fired.sched) ? fired.sched : []);
  const pushSet = new Set(Array.isArray(fired.pushes) ? fired.pushes : []);
  if (Array.isArray(config.seenPushIds)) {
    for (const id of config.seenPushIds) pushSet.add(String(id));
  }

  let dirty = false;
  const localSound = config.portalLocalSound !== false;

  // 1. Check daily scheduled portal reminders (e.g. 09:00 Asia/Dhaka)
  if (config.portalReminderEnabled !== false && Array.isArray(config.portalReminderTimes)) {
    const { dateStr, hhmm } = getDhakaNowParts();
    const nowMins = parseMinutes(hhmm);
    if (nowMins !== null) {
      for (const rTime of config.portalReminderTimes) {
        const schedMins = parseMinutes(rTime);
        if (schedMins === null) continue;
        const diff = nowMins - schedMins;
        if (diff < 0 || diff > 60) continue;

        const key = `${dateStr}_${rTime}`;
        if (schedSet.has(key)) continue;

        schedSet.add(key);
        dirty = true;

        const baseTitle = config.portalReminderTitle || '⏰ সকালের মিল এন্ট্রি রিমাইন্ডার';
        const body =
          config.portalReminderMessage || 'সকালের নির্ধারিত সময়ের মধ্যে আজকের মিল এন্ট্রি দিন।';
        const shouldPlay = config.portalReminderSound !== false && localSound;

        await displayPortalHeadUpNotification({
          title: `${baseTitle} — ${config.messName || 'মেসখাতা'}`,
          body,
          tag: `messkhata_portal_sched_${key}`,
          silent: !shouldPlay,
        });
      }
    }
  }

  // 2. Poll public Firestore portalPushes REST endpoint when SW wakes up in background
  if (config.projectId) {
    try {
      const dbId = encodeURIComponent(config.databaseId || '(default)');
      const proj = encodeURIComponent(config.projectId);
      const keyParam = config.apiKey ? `&key=${encodeURIComponent(config.apiKey)}` : '';
      const endpoint = `https://firestore.googleapis.com/v1/projects/${proj}/databases/${dbId}/documents/messes/main-mess/portalPushes?pageSize=10${keyParam}`;
      const resp = await fetch(endpoint, { cache: 'no-store' });
      if (resp.ok) {
        const json = await resp.json();
        const docs = Array.isArray(json.documents) ? json.documents : [];
        const nowMs = Date.now();
        for (const docItem of docs) {
          const nameParts = String(docItem.name || '').split('/');
          const pushId = nameParts[nameParts.length - 1] || '';
          if (!pushId || pushSet.has(pushId)) continue;

          const f = docItem.fields || {};
          const createdTs =
            (f.createdAt && (f.createdAt.timestampValue || f.createdAt.stringValue)) || '';
          const parsedMs = createdTs ? Date.parse(createdTs) : NaN;
          if (!Number.isNaN(parsedMs) && nowMs - parsedMs > 30 * 60 * 1000) {
            pushSet.add(pushId);
            dirty = true;
            continue;
          }

          const title = (f.title && f.title.stringValue) || '📢 ম্যানেজার নোটিফিকেশন';
          const message = (f.message && f.message.stringValue) || '';
          const playSound =
            f.playSound && typeof f.playSound.booleanValue === 'boolean'
              ? f.playSound.booleanValue
              : true;

          pushSet.add(pushId);
          dirty = true;

          if (message) {
            const shouldPlay = playSound && localSound;
            await displayPortalHeadUpNotification({
              title: `${title} — ${config.messName || 'মেসখাতা'}`,
              body: message,
              tag: `messkhata_portal_push_${pushId}`,
              silent: !shouldPlay,
            });
          }
        }
      }
    } catch {
      // Ignore network/offline errors in background wakeup
    }
  }

  if (dirty) {
    await writeJsonToCache(FIRED_KEY, {
      sched: Array.from(schedSet).slice(-60),
      pushes: Array.from(pushSet).slice(-80),
    });
  }
}

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'messkhata-portal-reminder') {
    event.waitUntil(checkPortalScheduledAndPushes());
  }
});

self.addEventListener('sync', (event) => {
  if (event.tag === 'messkhata-portal-reminder') {
    event.waitUntil(checkPortalScheduledAndPushes());
  }
});

self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let data = {};
      try {
        data = event.data ? event.data.json() : {};
      } catch {
        data = { body: event.data ? event.data.text() : '' };
      }
      const title = data.title || '🔔 মেসখাতা বর্ডার পোর্টাল';
      const body = data.body || data.message || 'নতুন নোটিফিকেশন এসেছে।';
      await displayPortalHeadUpNotification({
        title,
        body,
        tag: data.tag || 'messkhata_portal_webpush',
        silent: Boolean(data.silent),
        url: data.url || '/border/',
      });
    })()
  );
});

self.addEventListener('message', (event) => {
  const payload = event.data || {};
  if (payload.type === 'SYNC_PORTAL_CONFIG') {
    event.waitUntil(
      (async () => {
        await writeJsonToCache(CONFIG_KEY, payload.config || {});
        if (Array.isArray(payload.markSchedKeys) || Array.isArray(payload.markPushIds)) {
          const fired = await readJsonFromCache(FIRED_KEY, { sched: [], pushes: [] });
          const schedSet = new Set(fired.sched || []);
          const pushSet = new Set(fired.pushes || []);
          for (const k of payload.markSchedKeys || []) schedSet.add(String(k));
          for (const id of payload.markPushIds || []) pushSet.add(String(id));
          await writeJsonToCache(FIRED_KEY, {
            sched: Array.from(schedSet).slice(-60),
            pushes: Array.from(pushSet).slice(-80),
          });
        }
      })()
    );
  } else if (payload.type === 'MARK_PORTAL_FIRED') {
    event.waitUntil(
      (async () => {
        const fired = await readJsonFromCache(FIRED_KEY, { sched: [], pushes: [] });
        const schedSet = new Set(fired.sched || []);
        const pushSet = new Set(fired.pushes || []);
        if (payload.schedKey) schedSet.add(String(payload.schedKey));
        if (payload.pushId) pushSet.add(String(payload.pushId));
        await writeJsonToCache(FIRED_KEY, {
          sched: Array.from(schedSet).slice(-60),
          pushes: Array.from(pushSet).slice(-80),
        });
      })()
    );
  } else if (payload.type === 'CHECK_PORTAL_NOTIFICATIONS_NOW') {
    event.waitUntil(checkPortalScheduledAndPushes());
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    (event.notification.data && event.notification.data.url) || '/border/';
  event.waitUntil(
    (async () => {
      const clientsList = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of clientsList) {
        if (client.url && client.url.includes('/border') && 'focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })()
  );
});
