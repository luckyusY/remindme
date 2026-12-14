/* RemindMe – weekly report reminder (PWA). All data is stored on this device. */
(function () {
  const S = window.Schedule;
  const $ = (id) => document.getElementById(id);

  // ---------- storage ----------
  const load = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
  const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

  let settings = Object.assign({}, S.DEFAULTS, load('settings', {}));
  let reports = load('reports', []);          // [{ key, submittedAt, done, next, blockers }]
  let notifications = load('notifications', false);
  let lastNotified = load('lastNotified', null);

  const submittedKeys = () => reports.map((r) => r.key);

  // ---------- helpers ----------
  const fmtDate = (d) => d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  const fmtTime = (d) => d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const dayName = () => S.DAY_NAMES[Number(settings.day)];

  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('show'), 2600);
  }

  function countdown(to) {
    const ms = to - Date.now();
    if (ms <= 0) return '';
    const d = Math.floor(ms / S.DAY);
    const h = Math.floor((ms % S.DAY) / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    if (d > 0) return `in ${d} day${d > 1 ? 's' : ''}, ${h} h`;
    if (h > 0) return `in ${h} h ${m} min`;
    return `in ${m} min`;
  }

  // ---------- render ----------
  function renderStatus() {
    const s = S.status(settings, submittedKeys());
    const card = $('statusCard');
    card.classList.toggle('done', s.state === 'done');
    card.classList.toggle('late', s.state === 'late');
    $('greeting').textContent = settings.name ? `Hello ${settings.name} 👋` : 'Hello 👋';

    if (s.state === 'done') {
      $('statusTitle').textContent = '✅ This week\'s report is in. Nice work!';
      $('dueText').textContent = `Next one: ${fmtDate(s.next)} at ${fmtTime(s.next)}`;
      $('countdown').textContent = countdown(s.next);
    } else if (s.state === 'late') {
      $('statusTitle').textContent = '⚠ Your report is late';
      $('dueText').textContent = `It was due ${fmtDate(s.due)} at ${fmtTime(s.due)}`;
      $('countdown').textContent = 'Send it now — it only takes 5 minutes.';
    } else {
      $('statusTitle').textContent = 'Your next report is due';
      $('dueText').textContent = `${fmtDate(s.due)} at ${fmtTime(s.due)}`;
      $('countdown').textContent = countdown(s.due);
    }
    $('weekLabel').textContent = `Report for the week of ${fmtDate(s.due)}`;
    $('streak').textContent = streakText();
  }

  function streakText() {
    if (!reports.length) return '';
    const keys = new Set(submittedKeys());
    let d = S.currentWeekDue(settings);
    if (!keys.has(S.dateKey(d))) d = S.addDays(d, -7);
    let n = 0;
    while (keys.has(S.dateKey(d))) { n++; d = S.addDays(d, -7); }
    return n > 1 ? `🔥 ${n} weeks in a row` : `📈 ${reports.length} report${reports.length > 1 ? 's' : ''} sent so far`;
  }

  function renderHistory() {
    const ul = $('history');
    ul.innerHTML = '';
    if (!reports.length) { ul.innerHTML = '<li class="muted">No reports yet.</li>'; return; }
    [...reports].sort((a, b) => b.key.localeCompare(a.key)).forEach((r) => {
      const li = document.createElement('li');
      const det = document.createElement('details');
      const sum = document.createElement('summary');
      sum.textContent = `Week of ${fmtDate(new Date(r.key + 'T12:00'))}`;
      const pre = document.createElement('pre');
      pre.textContent = reportText(r);
      det.append(sum, pre);
      li.append(det);
      ul.append(li);
    });
  }

  function renderSettings() {
    $('name').value = settings.name;
    $('managerEmail').value = settings.managerEmail;
    $('day').value = String(settings.day);
    $('time').value = settings.time;
    $('lead').value = String(settings.lead);
    $('gcalBtn').href = googleCalendarUrl();
    renderNotifyState();
  }

  function renderNotifyState() {
    const btn = $('notifyBtn');
    const state = $('notifyState');
    if (!('Notification' in window) || !('serviceWorker' in navigator)) {
      state.textContent = 'This browser does not support app notifications — use a calendar option above.';
      btn.disabled = true;
      return;
    }
    const on = notifications && Notification.permission === 'granted';
    btn.classList.toggle('on', on);
    if (on) state.textContent = `On ✓ — you'll get a pop-up on ${dayName()}s. Tap again to send a test.`;
    else if (Notification.permission === 'denied') state.textContent = 'Blocked in your browser settings. Allow notifications for this site, then tap again.';
    else state.textContent = 'Get a pop-up from this app on report day. Works best when installed.';
  }

  function renderAll() { renderStatus(); renderHistory(); renderSettings(); loadDraft(); }

  // ---------- calendar ----------
  const compact = (d) => `${d.getFullYear()}${S.pad(d.getMonth() + 1)}${S.pad(d.getDate())}T${S.pad(d.getHours())}${S.pad(d.getMinutes())}00`;
  const appUrl = () => location.href.split('#')[0];
  const eventTitle = () => `📝 Send weekly report${settings.managerEmail ? ' to ' + settings.managerEmail : ''}`;
  const eventDetails = () => `Time to write and send your weekly report.\n\nOpen RemindMe to write it: ${appUrl()}#report`;

  function googleCalendarUrl() {
    const start = S.upcomingDue(settings);
    const end = new Date(start.getTime() + 30 * 60000);
    const p = new URLSearchParams({
      action: 'TEMPLATE',
      text: eventTitle(),
      dates: `${compact(start)}/${compact(end)}`,
      ctz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      recur: `RRULE:FREQ=WEEKLY;BYDAY=${S.DAY_CODES[Number(settings.day)]}`,
      details: eventDetails(),
    });
    return `https://calendar.google.com/calendar/render?${p.toString()}`;
  }

  function icsEscape(s) { return s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1'); }

  function buildIcs() {
    const start = S.upcomingDue(settings);
    const end = new Date(start.getTime() + 30 * 60000);
    const now = new Date();
    const stamp = `${now.getUTCFullYear()}${S.pad(now.getUTCMonth() + 1)}${S.pad(now.getUTCDate())}T${S.pad(now.getUTCHours())}${S.pad(now.getUTCMinutes())}00Z`;
    const lead = Number(settings.lead);
    // Floating local times: the event stays at the same clock time every week, also across daylight saving.
    return [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//RemindMe//Weekly Report//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      `UID:remindme-weekly-report-${S.DAY_CODES[Number(settings.day)]}@remindme`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${compact(start)}`,
      `DTEND:${compact(end)}`,
      `RRULE:FREQ=WEEKLY;BYDAY=${S.DAY_CODES[Number(settings.day)]}`,
      `SUMMARY:${icsEscape(eventTitle())}`,
      `DESCRIPTION:${icsEscape(eventDetails())}`,
      `URL:${appUrl()}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape('Weekly report due')}`, `TRIGGER:-PT${lead}M`, 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR', '',
    ].join('\r\n');
  }

  function downloadIcs() {
    const blob = new Blob([buildIcs()], { type: 'text/calendar;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'weekly-report-reminder.ics';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('Calendar file downloaded — open it to add the reminder');
  }

  // ---------- notifications ----------
  let swReg = null;
  let timer = null;

  function syncToWorker() {
    const msg = { type: 'state', state: { settings, submitted: submittedKeys(), notifications, lastNotified } };
    if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.controller.postMessage(msg);
    else if (swReg && swReg.active) swReg.active.postMessage(msg);
  }

  async function notifyNow(title, body) {
    if (swReg) return swReg.showNotification(title, { body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: 'weekly-report', data: { url: './#report' } });
    new Notification(title, { body, icon: 'icons/icon-192.png' });
  }

  // While the app is open (or kept in the background), fire exactly at reminder time.
  function scheduleInPage() {
    clearTimeout(timer);
    if (!notifications || Notification.permission !== 'granted') return;
    const hit = S.shouldNotify(settings, submittedKeys(), lastNotified);
    if (hit) {
      lastNotified = hit.key; save('lastNotified', lastNotified);
      notifyNow('Time for your weekly report 📝', hit.state === 'late' ? 'Your report is late. Send it now.' : `Due today at ${settings.time}.`);
      syncToWorker();
      return;
    }
    const s = S.status(settings, submittedKeys());
    const at = S.reminderTime(settings, s.state === 'done' ? s.next : s.due);
    const wait = at - Date.now();
    if (wait > 0 && wait < 2 ** 31 - 1) timer = setTimeout(scheduleInPage, wait + 1000);
  }

  async function enableNotifications() {
    if (notifications && Notification.permission === 'granted') {
      notifyNow('RemindMe test 🔔', `Notifications work. You'll be reminded on ${dayName()}s.`);
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { renderNotifyState(); toast('Notifications were not allowed'); return; }
    notifications = true; save('notifications', true);
    if (swReg && 'periodicSync' in swReg) {
      try { await swReg.periodicSync.register('report-check', { minInterval: 60 * 60 * 1000 }); } catch { /* needs installed app */ }
    }
    renderNotifyState();
    syncToWorker();
    scheduleInPage();
    toast('Notifications on ✓');
  }

  // ---------- report ----------
  function reportText(r) {
    return [
      `Weekly report${settings.name ? ' – ' + settings.name : ''} (week of ${r.key})`,
      '', '✅ Done this week:', r.done || '-',
      '', '🎯 Next week:', r.next || '-',
      '', '🚧 Problems / help needed:', r.blockers || 'None',
    ].join('\n');
  }

  function currentDraft() {
    return { key: S.status(settings, submittedKeys()).key, done: $('done').value.trim(), next: $('next').value.trim(), blockers: $('blockers').value.trim() };
  }

  function saveDraft() { save('draft', currentDraft()); }
  function loadDraft() {
    const key = S.currentWeekDue(settings) && S.dateKey(S.currentWeekDue(settings));
    const existing = reports.find((r) => r.key === key);
    const d = existing || load('draft', null);
    if (d && d.key === key) { $('done').value = d.done; $('next').value = d.next; $('blockers').value = d.blockers; }
  }

  function submitReport(e) {
    e.preventDefault();
    const r = currentDraft();
    if (!r.done && !r.next) { toast('Write at least what you did this week'); $('done').focus(); return; }
    r.key = S.dateKey(S.currentWeekDue(settings));
    r.submittedAt = new Date().toISOString();
    reports = reports.filter((x) => x.key !== r.key).concat(r);
    save('reports', reports);
    localStorage.removeItem('draft');
    $('reportNote').textContent = `Saved ✓ ${new Date().toLocaleTimeString()}`;
    renderStatus(); renderHistory(); syncToWorker(); scheduleInPage();
    toast('Report marked as submitted 🎉');
  }

  function emailReport() {
    const r = currentDraft();
    const subject = `Weekly report${settings.name ? ' – ' + settings.name : ''} – ${r.key}`;
    location.href = `mailto:${encodeURIComponent(settings.managerEmail || '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(reportText(r))}`;
  }

  async function copyReport() {
    try { await navigator.clipboard.writeText(reportText(currentDraft())); toast('Report copied — paste it in WhatsApp, Slack or email'); }
    catch { toast('Could not copy — select the text and copy it manually'); }
  }

  // ---------- install ----------
  let deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; $('installBtn').hidden = false; });
  window.addEventListener('appinstalled', () => { $('installBtn').hidden = true; toast('RemindMe installed ✓'); });
  $('installBtn').addEventListener('click', async () => {
    if (!deferredPrompt) return $('installDialog').showModal();
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    $('installBtn').hidden = true;
  });
  $('installHelp').addEventListener('click', (e) => { e.preventDefault(); $('installDialog').showModal(); });
  // iPhone has no install prompt: show the button that opens the instructions.
  const isStandalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (!isStandalone && /iphone|ipad|ipod/i.test(navigator.userAgent)) $('installBtn').hidden = false;

  // ---------- wire up ----------
  $('settingsForm').addEventListener('input', () => {
    settings = {
      name: $('name').value.trim(),
      managerEmail: $('managerEmail').value.trim(),
      day: Number($('day').value),
      time: $('time').value || '16:00',
      lead: Number($('lead').value),
    };
    save('settings', settings);
    $('gcalBtn').href = googleCalendarUrl();
    renderStatus(); renderNotifyState(); syncToWorker(); scheduleInPage();
    $('savedNote').textContent = 'Saved ✓ If you already added a calendar reminder, add it again with the new time.';
  });
  $('icsBtn').addEventListener('click', downloadIcs);
  $('notifyBtn').addEventListener('click', enableNotifications);
  $('reportForm').addEventListener('submit', submitReport);
  $('reportForm').addEventListener('input', saveDraft);
  $('emailBtn').addEventListener('click', emailReport);
  $('copyBtn').addEventListener('click', copyReport);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { renderStatus(); scheduleInPage(); } });
  setInterval(renderStatus, 30000);

  renderAll();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').then((reg) => {
      swReg = reg;
      return navigator.serviceWorker.ready;
    }).then((reg) => { swReg = reg; syncToWorker(); scheduleInPage(); }).catch(() => scheduleInPage());
  } else {
    scheduleInPage();
  }
})();
