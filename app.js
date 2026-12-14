/* RemindMe – weekly report reminder (PWA). All data is stored on this device. */
(function () {
  const S = window.Schedule;
  const $ = (id) => document.getElementById(id);
  const RING = 2 * Math.PI * 52;

  // ---------- storage ----------
  const load = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
  const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

  let settings = Object.assign({}, S.DEFAULTS, { waNumber: '', waApp: 'whatsapp', alarm: true }, load('settings', {}));
  let alarmState = load('alarmState', { key: null, snoozeUntil: 0 });
  let reports = load('reports', []);          // [{ key, submittedAt, done, next, blockers }]
  let notifications = load('notifications', false);
  let lastNotified = load('lastNotified', null);
  let added = load('added', {});               // { gcal: signature, ics: signature }
  if (!localStorage.getItem('firstUse')) save('firstUse', new Date().toISOString());
  const firstUse = new Date(load('firstUse'));

  const submittedKeys = () => reports.map((r) => r.key);
  const signature = () => `${settings.day}|${settings.time}|${settings.lead}`;

  // ---------- format helpers ----------
  const fmtDate = (d) => d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  const fmtShort = (d) => d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  const fmtTime = (d) => d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const dayName = () => S.DAY_NAMES[Number(settings.day)];
  const keyToDue = (key) => { const [h, m] = settings.time.split(':').map(Number); const d = new Date(key + 'T00:00'); d.setHours(h, m); return d; };
  const haptic = () => { if (navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate(8); };

  function toast(msg, warn, action) {
    const t = $('toast');
    const act = $('toastAct');
    act.hidden = !action;
    if (action) { act.textContent = action.label; act.onclick = () => { t.classList.remove('show'); action.run(); }; }
    $('toastText').textContent = msg;
    t.querySelector('use').setAttribute('href', warn ? '#i-alert' : '#i-check-circle');
    t.querySelector('.ico').style.color = warn ? 'var(--orange)' : '';
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('show'), action ? 6000 : 2600);
  }

  function left(ms) {
    const d = Math.floor(ms / S.DAY);
    const h = Math.floor((ms % S.DAY) / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    if (d > 0) return `${d}d ${h}h`;
    if (h > 0) return `${h}h ${m}m`;
    return `${Math.max(m, 1)}m`;
  }

  function greeting() {
    const h = new Date().getHours();
    const part = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
    return settings.name ? `${part}, ${settings.name}` : part;
  }

  // ---------- stats ----------
  function onTime(r) { return new Date(r.submittedAt) <= keyToDue(r.key); }

  function streak() {
    const keys = new Set(submittedKeys());
    let d = S.currentWeekDue(settings);
    if (!keys.has(S.dateKey(d))) d = S.addDays(d, -7);
    let n = 0;
    while (keys.has(S.dateKey(d))) { n++; d = S.addDays(d, -7); }
    return n;
  }

  // ---------- render: home ----------
  function renderHome() {
    const now = new Date();
    const s = S.status(settings, submittedKeys(), now);
    const card = $('statusCard');
    card.classList.toggle('done', s.state === 'done');
    card.classList.toggle('late', s.state === 'late');
    $('greeting').textContent = greeting();

    const pill = $('statusPill');
    const target = s.state === 'done' ? s.next : s.due;
    const frac = s.state === 'late' ? 1 : Math.min(1, Math.max(0, 1 - (target - now) / (7 * S.DAY)));
    $('ringFg').style.strokeDashoffset = String(RING * (1 - (s.state === 'done' ? 1 : frac)));

    if (s.state === 'done') {
      pill.className = 'pill green'; pill.textContent = 'Submitted';
      $('statusTitle').textContent = 'Report is in. Nice work!';
      $('dueText').textContent = `Next: ${fmtShort(s.next)}\n${fmtTime(s.next)}`;
      $('ringIco').querySelector('use').setAttribute('href', '#i-check');
      $('ringBig').textContent = 'Done';
      $('ringSmall').textContent = 'this week';
      $('writeBtnText').textContent = 'View this week\'s report';
    } else if (s.state === 'late') {
      pill.className = 'pill red'; pill.textContent = 'Late';
      $('statusTitle').textContent = 'Your report is late';
      $('dueText').textContent = `Was due ${fmtShort(s.due)}\n${fmtTime(s.due)}`;
      $('ringIco').querySelector('use').setAttribute('href', '#i-alert');
      $('ringBig').textContent = left(now - s.due);
      $('ringSmall').textContent = 'overdue';
      $('writeBtnText').textContent = 'Write it now';
    } else {
      const soon = s.due - now < S.DAY;
      pill.className = soon ? 'pill orange' : 'pill'; pill.textContent = soon ? 'Due today' : 'Upcoming';
      $('statusTitle').textContent = 'Weekly report';
      $('dueText').textContent = `Due ${fmtShort(s.due)}\n${fmtTime(s.due)}`;
      $('ringIco').querySelector('use').setAttribute('href', '#i-clock');
      $('ringBig').textContent = left(s.due - now);
      $('ringSmall').textContent = 'left';
      $('writeBtnText').textContent = 'Write this week\'s report';
    }

    renderWeekbar(s, now);
    $('statStreak').textContent = String(streak());
    $('statTotal').textContent = String(reports.length);
    $('statOnTime').textContent = reports.length ? `${Math.round(100 * reports.filter(onTime).length / reports.length)}%` : '–';

    const initial = (settings.name || '').trim().charAt(0).toUpperCase();
    $('avatarText').textContent = initial;
    $('avatarBtn').classList.toggle('has-initial', !!initial);

    $('reportDot').hidden = !(s.state === 'late' || (s.state === 'due' && now >= S.reminderTime(settings, s.due)));
    renderReminders();
  }

  function renderWeekbar(s, now) {
    const bar = $('weekbar');
    bar.innerHTML = '';
    const start = new Date(now); start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7)); // Monday
    const dueKey = S.dateKey(s.state === 'done' ? s.due : s.due);
    for (let i = 0; i < 7; i++) {
      const d = S.addDays(start, i);
      const k = S.dateKey(d);
      const el = document.createElement('div');
      el.className = 'wd';
      if (k === S.dateKey(now)) el.classList.add('today');
      else if (d < now) el.classList.add('past');
      if (d.getDay() === Number(settings.day)) {
        el.classList.add('due');
        if (k === dueKey && s.state === 'done') el.classList.add('sent');
        if (k === dueKey && s.state === 'late') el.classList.add('late');
        el.title = 'Report day';
      }
      el.innerHTML = `<span>${d.toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 3)}</span><b>${d.getDate()}</b>`;
      bar.append(el);
    }
  }

  function renderReminders() {
    $('gcalBtn').href = googleCalendarUrl();
    $('alarmSwitch').setAttribute('aria-checked', String(settings.alarm !== false));
    $('alarmState').textContent = settings.alarm !== false ? `Rings ${Number(settings.lead) ? 'at reminder time' : 'at report time'} while the app is open` : 'Off';
    const g = added.gcal === signature();
    $('gcalBadge').textContent = g ? 'Added' : 'Add';
    $('gcalBadge').classList.toggle('ok', g);
    const i = added.ics === signature();
    $('icsBadge').textContent = i ? 'Saved' : 'Get';
    $('icsBadge').classList.toggle('ok', i);

    const sw = $('notifySwitch');
    const state = $('notifyState');
    if (!('Notification' in window) || !('serviceWorker' in navigator)) {
      state.textContent = 'Not supported here — use a calendar';
      $('notifyBtn').disabled = true;
      return;
    }
    const on = notifications && Notification.permission === 'granted';
    sw.setAttribute('aria-checked', String(on));
    if (on) state.textContent = `On · ${dayName()}s, tap to test`;
    else if (Notification.permission === 'denied') state.textContent = 'Blocked — allow in browser settings';
    else state.textContent = 'Pop-up from this app on report day';
  }

  // ---------- render: report ----------
  function renderReport() {
    const due = S.currentWeekDue(settings);
    const key = S.dateKey(due);
    const existing = reports.find((r) => r.key === key);
    $('weekLabel').textContent = `Due ${fmtShort(due)} · ${fmtTime(due)}`;
    $('reportPill').className = existing ? 'pill green' : 'pill';
    $('reportPill').textContent = existing ? 'Submitted' : 'Draft';
    $('submitText').textContent = existing ? 'Update' : 'Submit';
    const d = existing || load('draft', null);
    if (d && d.key === key) { $('done').value = d.done; $('next').value = d.next; $('blockers').value = d.blockers; }
    else { $('done').value = ''; $('next').value = ''; $('blockers').value = ''; }
    autoGrow();
  }

  function autoGrow() {
    document.querySelectorAll('.field-card textarea').forEach((t) => { t.style.height = 'auto'; t.style.height = `${t.scrollHeight}px`; });
  }

  // ---------- render: history ----------
  function renderHistory() {
    const now = new Date();
    const keys = new Set(submittedKeys());
    const cur = S.currentWeekDue(settings, now);
    const weeks = $('weeks');
    weeks.innerHTML = '';
    for (let i = 7; i >= 0; i--) {
      const d = S.addDays(cur, -7 * i);
      const k = S.dateKey(d);
      const el = document.createElement('div');
      el.className = 'wk';
      let icon = '';
      if (keys.has(k)) { el.classList.add('ok'); icon = '<svg class="ico"><use href="#i-check"/></svg>'; }
      else if (d < now && d >= firstUse) el.classList.add('miss');
      if (i === 0) el.classList.add('now');
      el.innerHTML = `<i>${icon}</i><span>${d.getDate()}<br>${d.toLocaleDateString(undefined, { month: 'short' })}</span>`;
      el.title = keys.has(k) ? 'Submitted' : 'Not submitted';
      weeks.append(el);
    }

    $('historyKicker').textContent = reports.length ? `${reports.length} report${reports.length > 1 ? 's' : ''} · ${streak()} week streak` : 'Your reports';
    const list = $('history');
    list.innerHTML = '';
    if (!reports.length) {
      list.innerHTML = '<div class="empty"><svg class="ico"><use href="#i-inbox"/></svg><strong>No reports yet</strong>Your submitted reports will show up here.</div>';
      return;
    }
    [...reports].sort((a, b) => b.key.localeCompare(a.key)).forEach((r) => {
      const det = document.createElement('details');
      det.className = 'hist-item';
      const sent = new Date(r.submittedAt);
      det.innerHTML = `
        <summary>
          <span class="tile ${onTime(r) ? 't-green' : 't-orange'}"><svg class="ico"><use href="#i-${onTime(r) ? 'check' : 'clock'}"/></svg></span>
          <span class="row-main"><strong></strong><small></small></span>
          <svg class="ico chev"><use href="#i-chevron"/></svg>
        </summary>
        <div class="hist-body">
          <div><h4>Finished</h4><p data-f="done"></p></div>
          <div><h4>Next week</h4><p data-f="next"></p></div>
          <div><h4>Problems</h4><p data-f="blockers"></p></div>
          <div class="hist-actions">
            <button class="chip-btn" data-act="wa" type="button"><svg class="ico t-wa"><use href="#i-message"/></svg>WhatsApp</button>
            <button class="chip-btn" data-act="send" type="button"><svg class="ico"><use href="#i-share"/></svg>More</button>
          </div>
        </div>`;
      det.querySelector('strong').textContent = `Week of ${fmtShort(new Date(r.key + 'T12:00'))}`;
      det.querySelector('small').textContent = `Sent ${fmtShort(sent)}, ${fmtTime(sent)} · ${onTime(r) ? 'on time' : 'late'}`;
      det.querySelector('[data-f="done"]').textContent = r.done || '—';
      det.querySelector('[data-f="next"]').textContent = r.next || '—';
      det.querySelector('[data-f="blockers"]').textContent = r.blockers || 'None';
      det.querySelector('[data-act="wa"]').addEventListener('click', () => sendWhatsApp(r));
      det.querySelector('[data-act="send"]').addEventListener('click', () => openSend(r));
      list.append(det);
    });
  }

  // ---------- render: settings ----------
  const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
  function renderSettings() {
    $('name').value = settings.name;
    $('managerEmail').value = settings.managerEmail;
    $('time').value = settings.time;
    $('lead').value = String(settings.lead);
    $('waNumber').value = settings.waNumber || '';
    document.querySelectorAll('#waApp .day').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.app === (settings.waApp || 'whatsapp'))));
    const days = $('days');
    days.innerHTML = '';
    DAY_ORDER.forEach((d) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'day'; b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(Number(settings.day) === d));
      b.textContent = S.DAY_NAMES[d].slice(0, 3);
      b.addEventListener('click', () => { settings.day = d; haptic(); settingsChanged(); renderSettings(); });
      days.append(b);
    });
    $('installState').textContent = isStandalone() ? 'Installed ✓' : 'Add RemindMe to your home screen';
  }

  function settingsChanged() {
    save('settings', settings);
    const hadCal = added.gcal || added.ics;
    $('savedNote').textContent = hadCal && (added.gcal !== signature() || added.ics !== signature())
      ? 'Saved. Your schedule changed — add the calendar reminder again on Home.'
      : 'Saved ✓';
    const wn = (settings.waNumber || '').replace(/\s/g, '');
    if (wn && /^0[1-9]/.test(wn)) $('savedNote').textContent = 'Add the country code to the WhatsApp number, e.g. +250 788 123 456.';
    renderHome(); syncToWorker(); scheduleInPage();
  }

  // ---------- router ----------
  const SCREENS = ['home', 'report', 'history', 'settings'];
  function route() {
    let name = location.hash.replace('#', '') || 'home';
    if (!SCREENS.includes(name)) name = 'home';
    SCREENS.forEach((s) => { $(`screen-${s}`).hidden = s !== name; });
    $('tabInd').style.setProperty('--idx', String(SCREENS.indexOf(name)));
    enter($(`screen-${name}`));
    document.querySelectorAll('.tab').forEach((t) => {
      const on = t.dataset.tab === name;
      t.classList.toggle('active', on);
      if (on) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
    });
    if (name === 'home') { renderHome(); drawIn(); }
    if (name === 'report') renderReport();
    if (name === 'history') renderHistory();
    if (name === 'settings') renderSettings();
    window.scrollTo(0, 0);
    onScroll();
    if (name === 'home') renderInstallCard();
  }
  // Staggered spring entrance of each block on the screen.
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function enter(screen) {
    if (calm) return;
    let i = 0;
    screen.querySelectorAll(':scope > *, :scope .stack > *, :scope .stats > *').forEach((el) => el.style.setProperty('--i', String(i++)));
    screen.classList.remove('enter');
    void screen.offsetWidth; // restart the animation
    screen.classList.add('enter');
  }

  // Ring draws itself and the numbers count up.
  function drawIn() {
    if (calm) return;
    const fg = $('ringFg');
    const target = fg.style.strokeDashoffset;
    fg.style.transition = 'none';
    fg.style.strokeDashoffset = String(RING);
    void fg.getBoundingClientRect();
    fg.style.transition = '';
    requestAnimationFrame(() => { fg.style.strokeDashoffset = target; });
    ['statStreak', 'statTotal', 'statOnTime'].forEach((id) => {
      const el = $(id);
      const m = el.textContent.match(/^(\d+)(%?)$/);
      if (!m || m[1] === '0') return;
      const end = Number(m[1]);
      const t0 = performance.now();
      (function tick(t) {
        const k = Math.min(1, (t - t0) / 900);
        el.textContent = `${Math.round(end * (1 - Math.pow(1 - k, 3)))}${m[2]}`;
        if (k < 1) requestAnimationFrame(tick);
      })(t0);
    });
  }

  const go = (name) => { if (location.hash === `#${name}`) route(); else location.hash = name; };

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

  const icsEscape = (s) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');

  function buildIcs() {
    const start = S.upcomingDue(settings);
    const end = new Date(start.getTime() + 30 * 60000);
    const now = new Date();
    const stamp = `${now.getUTCFullYear()}${S.pad(now.getUTCMonth() + 1)}${S.pad(now.getUTCDate())}T${S.pad(now.getUTCHours())}${S.pad(now.getUTCMinutes())}00Z`;
    const code = S.DAY_CODES[Number(settings.day)];
    // Floating local times: same clock time every week, also across daylight saving.
    return [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//RemindMe//Weekly Report//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      `UID:remindme-weekly-report-${code}@remindme`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${compact(start)}`,
      `DTEND:${compact(end)}`,
      `RRULE:FREQ=WEEKLY;BYDAY=${code}`,
      `SUMMARY:${icsEscape(eventTitle())}`,
      `DESCRIPTION:${icsEscape(eventDetails())}`,
      `URL:${appUrl()}`,
      'BEGIN:VALARM', 'ACTION:AUDIO', `TRIGGER:-PT${Number(settings.lead)}M`, 'END:VALARM',
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Weekly report due', `TRIGGER:-PT${Number(settings.lead)}M`, 'END:VALARM',
      'BEGIN:VALARM', 'ACTION:AUDIO', 'TRIGGER:PT0M', 'END:VALARM',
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
    added.ics = signature(); save('added', added); renderReminders();
    toast('Calendar file saved — open it to add the reminder');
  }

  // ---------- notifications ----------
  let swReg = null;
  let timer = null;

  function syncToWorker() {
    const msg = { type: 'state', state: { settings, submitted: submittedKeys(), notifications, lastNotified } };
    if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.controller.postMessage(msg);
    else if (swReg && swReg.active) swReg.active.postMessage(msg);
  }

  function notifyNow(title, body) {
    const opts = { body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: 'weekly-report', renotify: true, requireInteraction: true, silent: false, vibrate: [400, 150, 400, 150, 800], data: { url: './#report' } };
    if (swReg) return swReg.showNotification(title, opts);
    try { new Notification(title, opts); } catch { /* mobile needs the service worker */ }
  }

  // While the app is open (or in the background), fire exactly at reminder time.
  function scheduleInPage() {
    clearTimeout(timer);
    const notifOn = notifications && 'Notification' in window && Notification.permission === 'granted';
    const alarmOn = settings.alarm !== false;
    if (!notifOn && !alarmOn) return;
    const now = Date.now();
    const s = S.status(settings, submittedKeys());
    const wakes = [];
    if (s.state !== 'done') {
      const at = S.reminderTime(settings, s.due).getTime();
      if (now >= at) {
        if (notifOn && lastNotified !== s.key) {
          lastNotified = s.key; save('lastNotified', lastNotified);
          notifyNow('Time for your weekly report 📝', s.state === 'late' && now - s.due > 15 * 60000 ? 'Your report is late. Send it now.' : `Due at ${fmtTime(s.due)}. It takes about two minutes.`);
          syncToWorker();
        }
        const snoozed = alarmState.key === s.key && alarmState.snoozeUntil > now;
        const handled = alarmState.key === s.key && !alarmState.snoozeUntil;
        if (alarmOn && !snoozed && !handled) ringAlarm(s);
        if (snoozed) wakes.push(alarmState.snoozeUntil);
      } else wakes.push(at);
    } else wakes.push(S.reminderTime(settings, s.next).getTime());
    const wait = Math.min(...wakes) - now;
    if (wait > 0 && wait < 2 ** 31 - 1) timer = setTimeout(scheduleInPage, wait + 500);
  }

  // ---------- alarm sound (made in the browser, no files) ----------
  const Sound = (() => {
    let ctx = null; let loop = null; let master = null; let stopAt = null;
    function unlock() {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!ctx) ctx = new AC();
      if (ctx.state === 'suspended') ctx.resume();
    }
    function tone(t, f, dur, vol) {
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      g.connect(master);
      [['sine', f, 1], ['triangle', f * 2, 0.18]].forEach(([type, freq, v]) => {
        const o = ctx.createOscillator(); const og = ctx.createGain();
        o.type = type; o.frequency.value = freq; og.gain.value = v;
        o.connect(og).connect(g); o.start(t); o.stop(t + dur + 0.05);
      });
    }
    function start(maxMs) {
      unlock();
      if (!ctx) return;
      stop();
      master = ctx.createGain(); master.gain.value = 0.25; master.connect(ctx.destination);
      let n = 0;
      const ring = () => {
        const t = ctx.currentTime + 0.05;
        [1046.5, 1318.5, 1568, 2093].forEach((f, k) => tone(t + k * 0.14, f, 0.55, 0.8));
        master.gain.setTargetAtTime(Math.min(1, 0.25 + n * 0.1), ctx.currentTime, 0.4); // gets louder
        if (navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate([400, 150, 400]);
        n++;
      };
      ring();
      loop = setInterval(ring, 1700);
      if (maxMs) stopAt = setTimeout(stop, maxMs);
    }
    function stop() {
      clearInterval(loop); loop = null; clearTimeout(stopAt);
      if (master) { const m = master; m.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.05); setTimeout(() => m.disconnect(), 300); master = null; }
      if (navigator.vibrate) navigator.vibrate(0);
    }
    return { unlock, start, stop };
  })();
  // Browsers only allow sound after the person has touched the page once.
  ['pointerdown', 'keydown'].forEach((t) => document.addEventListener(t, () => Sound.unlock(), { once: true, capture: true }));

  function ringAlarm(st, test) {
    const s = Object.assign({}, st, { state: st.state === 'late' && Date.now() - st.due < 15 * 60000 ? 'due' : st.state });
    $('alarmClock').textContent = fmtTime(s.due);
    $('alarmTitle').textContent = test ? 'This is how the alarm sounds' : s.state === 'late' ? 'Your report is late' : 'Time for your weekly report';
    $('alarmText').textContent = test ? 'Tap Stop alarm to turn it off.' : s.state === 'late' ? 'Send it now — it takes about two minutes.' : (s.due < Date.now() ? `Due now (${fmtTime(s.due)}). It takes about two minutes.` : `Due today at ${fmtTime(s.due)}. It takes about two minutes.`);
    $('alarm').dataset.key = test ? '' : s.key;
    $('alarm').hidden = false;
    $('alarm').classList.add('ringing');
    Sound.start(test ? 6000 : 60000);
    if (!test) { alarmState = { key: s.key, snoozeUntil: 0 }; save('alarmState', alarmState); }
  }
  function closeAlarm() { Sound.stop(); $('alarm').classList.remove('ringing'); $('alarm').hidden = true; }
  $('alarmStop').addEventListener('click', () => { closeAlarm(); });
  $('alarmWrite').addEventListener('click', () => { closeAlarm(); go('report'); });
  $('alarmSnooze').addEventListener('click', () => {
    const key = $('alarm').dataset.key;
    closeAlarm();
    if (!key) return;
    alarmState = { key, snoozeUntil: Date.now() + 10 * 60 * 1000 }; save('alarmState', alarmState);
    scheduleInPage();
    toast('Snoozed — the alarm rings again in 10 minutes');
  });
  $('alarmSwitch').addEventListener('click', (e) => {
    e.stopPropagation();
    settings.alarm = settings.alarm === false; save('settings', settings);
    renderReminders(); scheduleInPage();
    toast(settings.alarm ? 'Alarm sound on' : 'Alarm sound off');
  });
  $('alarmRow').addEventListener('click', () => $('alarmSwitch').click());
  $('alarmTest').addEventListener('click', (e) => {
    e.stopPropagation();
    ringAlarm(S.status(settings, submittedKeys()), true);
  });

  async function toggleNotifications() {
    haptic();
    if (notifications && Notification.permission === 'granted') {
      notifyNow('RemindMe test 🔔', `Notifications work. You'll be reminded on ${dayName()}s.`);
      toast('Test notification sent');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { renderReminders(); toast('Notifications were not allowed', true); return; }
    notifications = true; save('notifications', true);
    if (swReg && 'periodicSync' in swReg) {
      try { await swReg.periodicSync.register('report-check', { minInterval: 60 * 60 * 1000 }); } catch { /* needs installed app */ }
    }
    renderReminders(); syncToWorker(); scheduleInPage();
    toast('Notifications on');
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
    const clean = (v) => v.replace(/^(•\s*){2,}/gm, '• ').trim();
    return { key: S.dateKey(S.currentWeekDue(settings)), done: clean($('done').value), next: clean($('next').value), blockers: clean($('blockers').value) };
  }

  function submitReport(e) {
    e.preventDefault();
    const r = currentDraft();
    if (!r.done && !r.next) { toast('Write what you did this week first', true); $('done').focus(); return; }
    const prev = reports.find((x) => x.key === r.key);
    r.submittedAt = prev ? prev.submittedAt : new Date().toISOString();
    reports = reports.filter((x) => x.key !== r.key).concat(r);
    save('reports', reports);
    localStorage.removeItem('draft');
    haptic();
    $('reportNote').textContent = `Saved ✓ ${fmtTime(new Date())}`;
    renderReport(); syncToWorker(); scheduleInPage();
    toast(prev ? 'Report updated' : 'Report submitted');
    if (!prev) {
      confetti();
      afterSend = () => { go('home'); if (reports.length === 1) setTimeout(() => maybeAutoInstall(true), 1200); };
      setTimeout(() => openSend(r), 700);
    }
  }

  // ---------- send: WhatsApp, WhatsApp Business, email, copy ----------
  const isAndroid = /android/i.test(navigator.userAgent);
  let sendingReport = null;
  let afterSend = null;

  // WhatsApp shows *text* in bold.
  function waText(r) {
    return [
      `*Weekly report${settings.name ? ' – ' + settings.name : ''}*`,
      `_Week of ${fmtShort(new Date(r.key + 'T12:00'))}_`,
      '', '*✅ Done this week*', r.done || '-',
      '', '*🎯 Next week*', r.next || '-',
      '', '*🚧 Problems / help needed*', r.blockers || 'None',
    ].join('\n');
  }

  // Digits only, international format (wa.me needs no +, no leading zeros).
  function waNumber() {
    let n = (settings.waNumber || '').replace(/[^\d+]/g, '');
    if (n.startsWith('+')) n = n.slice(1);
    else if (n.startsWith('00')) n = n.slice(2);
    return n.replace(/\D/g, '');
  }

  function whatsappUrl(r, app) {
    const text = encodeURIComponent(waText(r));
    const num = waNumber();
    const web = `https://wa.me/${num}?text=${text}`;
    if (isAndroid) {
      // Android can open the exact app: normal WhatsApp or WhatsApp Business.
      const pkg = app === 'business' ? 'com.whatsapp.w4b' : 'com.whatsapp';
      return `intent://send?${num ? 'phone=' + num + '&' : ''}text=${text}#Intent;scheme=whatsapp;package=${pkg};S.browser_fallback_url=${encodeURIComponent(web)};end`;
    }
    return web; // iPhone and computers: opens whichever WhatsApp app is installed
  }

  function sendWhatsApp(r, app) {
    location.href = whatsappUrl(r, app || settings.waApp || 'whatsapp');
  }

  function openSend(r) {
    sendingReport = r;
    $('sendPreview').textContent = reportText(r);
    $('sendWaTo').textContent = waNumber() ? `To +${waNumber()}` : 'Choose a chat or group';
    $('sendMailTo').textContent = settings.managerEmail ? `To ${settings.managerEmail}` : 'Opens your email app';
    $('sendNote').textContent = isAndroid ? '' : 'On iPhone and computers, WhatsApp opens whichever WhatsApp app you have.';
    if (!$('sendDialog').open) $('sendDialog').showModal();
  }
  document.querySelectorAll('#sendDialog [data-send]').forEach((b) => b.addEventListener('click', () => {
    const r = sendingReport;
    const how = b.dataset.send;
    if (how === 'whatsapp' || how === 'business') sendWhatsApp(r, how);
    if (how === 'email') emailReport(r);
    if (how === 'copy') copyText(reportText(r));
  }));
  $('sendDialog').addEventListener('click', (e) => { if (e.target === $('sendDialog')) $('sendDialog').close(); });
  $('sendDialog').addEventListener('close', () => { if (afterSend) { const f = afterSend; afterSend = null; f(); } });

  function emailReport(r) {
    const subject = `Weekly report${settings.name ? ' – ' + settings.name : ''} – ${r.key}`;
    location.href = `mailto:${encodeURIComponent(settings.managerEmail || '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(reportText(r))}`;
  }

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); toast('Copied — paste it in WhatsApp, Slack or email'); }
    catch { toast('Could not copy on this device', true); }
  }

  // ---------- install ----------
  let deferredPrompt = null;
  const ua = navigator.userAgent;
  const isIOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isIOSSafari = isIOS && /safari/i.test(ua) && !/crios|fxios|edgios|opios|gsa\//i.test(ua);
  const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const SNOOZE = 3 * S.DAY;

  function renderInstallCard() {
    const hiddenUntil = load('installCardHiddenUntil', 0);
    $('installCard').hidden = isStandalone() || Date.now() < hiddenUntil;
  }

  function openInstall() {
    const sheet = $('installDialog');
    sheet.dataset.way = deferredPrompt ? 'prompt' : isIOS ? 'ios' : 'manual';
    $('iosNotSafari').hidden = !isIOS || isIOSSafari;
    if (!sheet.open) sheet.showModal();
  }

  // Show the install sheet by itself once in a while (never when installed or just dismissed).
  let autoShown = false;
  function maybeAutoInstall(force) {
    if (autoShown || isStandalone() || !$('onboard').hidden) return;
    if (!force && Date.now() - load('installDismissedAt', 0) < SNOOZE) return;
    if (!deferredPrompt && !isIOS && !force) return; // nothing one-tap to offer: keep it to the card
    autoShown = true;
    openInstall();
  }

  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    if ($('installDialog').open) $('installDialog').close();
    renderInstallCard(); renderSettings();
    toast('RemindMe installed — find it on your home screen');
  });
  $('installNow').addEventListener('click', async () => {
    if (!deferredPrompt) return openInstall();
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    deferredPrompt = null;
    $('installDialog').close(outcome === 'accepted' ? 'installed' : 'later');
  });
  $('installDialog').addEventListener('close', () => {
    if ($('installDialog').returnValue !== 'installed') save('installDismissedAt', Date.now());
  });
  $('installDialog').addEventListener('click', (e) => { if (e.target === $('installDialog')) $('installDialog').close('later'); });
  document.querySelectorAll('.installLink').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); haptic(); openInstall(); }));
  $('installRow').addEventListener('click', () => { if (isStandalone()) toast('RemindMe is already installed'); else openInstall(); });
  $('installCardClose').addEventListener('click', () => { save('installCardHiddenUntil', Date.now() + 7 * S.DAY); renderInstallCard(); });

  // ---------- welcome (first run) ----------
  let obStep = 0;
  function renderObDays() {
    const box = $('obDays');
    box.innerHTML = '';
    DAY_ORDER.forEach((d) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'day'; b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(Number(settings.day) === d));
      b.textContent = S.DAY_NAMES[d].slice(0, 3);
      b.addEventListener('click', () => { settings.day = d; haptic(); renderObDays(); });
      box.append(b);
    });
  }
  function showObStep(n) {
    obStep = n;
    document.querySelectorAll('.ob-step').forEach((el) => { el.hidden = Number(el.dataset.step) !== n; });
    document.querySelectorAll('.ob-dots i').forEach((el, i) => el.classList.toggle('on', i === n));
    $('obNextText').textContent = n === 0 ? 'Get started' : n === 1 ? 'Continue' : 'Finish';
    $('obSkip').textContent = n === 0 ? 'Skip for now' : 'Back';
    if (n === 1) setTimeout(() => $('obName').focus(), 300);
    if (n === 2) renderObDays();
  }
  function finishOnboarding() {
    save('onboarded', true);
    $('onboard').hidden = true;
    save('settings', settings);
    route(); syncToWorker(); scheduleInPage();
    setTimeout(() => maybeAutoInstall(true), 1800);
  }
  $('obNext').addEventListener('click', () => {
    haptic();
    if (obStep === 1) { settings.name = $('obName').value.trim(); settings.managerEmail = $('obEmail').value.trim(); settings.waNumber = $('obWa').value.trim(); }
    if (obStep === 2) { settings.time = $('obTime').value || '16:00'; return finishOnboarding(); }
    showObStep(obStep + 1);
  });
  $('obSkip').addEventListener('click', () => { if (obStep === 0) finishOnboarding(); else showObStep(obStep - 1); });
  ['obName', 'obEmail', 'obWa'].forEach((id) => $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') $('obNext').click(); }));
  if (!load('onboarded', false) && !reports.length) {
    $('obName').value = settings.name; $('obEmail').value = settings.managerEmail; $('obWa').value = settings.waNumber || ''; $('obTime').value = settings.time;
    $('onboard').hidden = false;
    showObStep(0);
  }

  // ---------- confetti ----------
  function confetti() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const c = $('confetti');
    const ctx = c.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    c.width = innerWidth * dpr; c.height = innerHeight * dpr;
    ctx.scale(dpr, dpr);
    const colors = ['#2f6fed', '#1e9e63', '#e08a00', '#d93f34', '#5b6676'];
    const parts = Array.from({ length: 140 }, () => ({
      x: innerWidth / 2 + (Math.random() - .5) * 80, y: innerHeight * .35,
      vx: (Math.random() - .5) * 14, vy: -Math.random() * 14 - 4,
      r: Math.random() * Math.PI, vr: (Math.random() - .5) * .3,
      w: 6 + Math.random() * 6, h: 4 + Math.random() * 4, c: colors[(Math.random() * colors.length) | 0],
    }));
    const t0 = performance.now();
    (function frame(t) {
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      parts.forEach((p) => {
        p.vy += .35; p.vx *= .99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
        ctx.globalAlpha = Math.max(0, 1 - (t - t0) / 2600);
        ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
      });
      if (t - t0 < 2600) requestAnimationFrame(frame); else ctx.clearRect(0, 0, innerWidth, innerHeight);
    })(t0);
  }

  // ---------- collapsing title bar ----------
  const TITLES = { home: 'This week', report: 'Report', history: 'History', settings: 'Settings' };
  function onScroll() {
    const name = (location.hash.replace('#', '') || 'home');
    $('navTitle').textContent = TITLES[name] || 'RemindMe';
    $('navbar').classList.toggle('show', window.scrollY > 56);
  }
  window.addEventListener('scroll', onScroll, { passive: true });

  // ---------- bullet points in report boxes ----------
  document.querySelectorAll('#done, #next').forEach((ta) => {
    ta.addEventListener('focus', () => { if (!ta.value) { ta.value = '• '; save('draft', currentDraft()); } });
    ta.addEventListener('blur', () => { if (ta.value.trim() === '•') ta.value = ''; });
    ta.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
      const pos = ta.selectionStart;
      const line = ta.value.slice(ta.value.lastIndexOf('\n', pos - 1) + 1, pos);
      if (!line.startsWith('• ')) return;
      e.preventDefault();
      if (line.trim() === '•') { // empty bullet: stop the list
        ta.setRangeText('', pos - line.length, pos, 'end');
        return;
      }
      ta.setRangeText('\n• ', pos, ta.selectionEnd, 'end');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });

  $('shareRow').addEventListener('click', async () => {
    const data = { title: 'RemindMe', text: 'Never forget the Friday report — get weekly reminders:', url: appUrl() };
    if (navigator.share) { try { await navigator.share(data); } catch { /* cancelled */ } }
    else copyText(appUrl());
  });

  $('resetRow').addEventListener('click', () => {
    if (!confirm('Delete all your settings and reports from this device? This cannot be undone.')) return;
    localStorage.clear();
    location.hash = 'home';
    location.reload();
  });

  // ---------- wire up ----------
  document.querySelectorAll('#waApp .day').forEach((b) => b.addEventListener('click', () => { settings.waApp = b.dataset.app; haptic(); settingsChanged(); renderSettings(); }));
  ['name', 'managerEmail', 'waNumber', 'time', 'lead'].forEach((id) => $(id).addEventListener('input', () => {
    settings.waNumber = $('waNumber').value.trim();
    settings.name = $('name').value.trim();
    settings.managerEmail = $('managerEmail').value.trim();
    settings.time = $('time').value || '16:00';
    settings.lead = Number($('lead').value);
    settingsChanged();
  }));
  $('gcalBtn').addEventListener('click', () => { added.gcal = signature(); save('added', added); setTimeout(renderReminders, 300); });
  $('icsBtn').addEventListener('click', downloadIcs);
  $('notifyBtn').addEventListener('click', toggleNotifications);
  $('writeBtn').addEventListener('click', () => { haptic(); go('report'); });
  $('avatarBtn').addEventListener('click', () => go('settings'));
  $('reportForm').addEventListener('submit', submitReport);
  $('reportForm').addEventListener('input', () => { save('draft', currentDraft()); autoGrow(); });
  $('waBtn').addEventListener('click', () => {
    const r = currentDraft();
    if (!r.done && !r.next) { toast('Write your report first', true); $('done').focus(); return; }
    sendWhatsApp(r);
  });
  $('sendBtn').addEventListener('click', () => {
    const r = currentDraft();
    if (!r.done && !r.next) { toast('Write your report first', true); $('done').focus(); return; }
    openSend(r);
  });
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', haptic));
  window.addEventListener('hashchange', route);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { if (location.hash === '' || location.hash === '#home') renderHome(); scheduleInPage(); } });
  setInterval(() => { if (!$('screen-home').hidden) renderHome(); }, 30000);

  // ---------- 3D tilt on the main cards ----------
  function addTilt(el, max) {
    el.classList.add('tilt');
    const set = (e) => {
      const r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      el.style.setProperty('--ry', `${(x - .5) * max}deg`);
      el.style.setProperty('--rx', `${(.5 - y) * max}deg`);
      el.style.setProperty('--mx', `${x * 100}%`);
      el.style.setProperty('--my', `${y * 100}%`);
      el.classList.add('tilting');
    };
    const reset = () => { el.classList.remove('tilting'); el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); };
    el.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') set(e); });
    el.addEventListener('pointerdown', set);       // touch: lean toward the finger
    ['pointerleave', 'pointerup', 'pointercancel'].forEach((t) => el.addEventListener(t, reset));
  }
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    addTilt($('statusCard'), 4);
  }

  document.querySelectorAll('.year').forEach((el) => { el.textContent = String(new Date().getFullYear()); });

  route();
  setTimeout(() => maybeAutoInstall(false), 6000);

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController) toast('A new version is ready', false, { label: 'Refresh', run: () => location.reload() });
    });
    navigator.serviceWorker.register('sw.js')
      .then(() => navigator.serviceWorker.ready)
      .then((reg) => { swReg = reg; syncToWorker(); scheduleInPage(); })
      .catch(() => scheduleInPage());
  } else {
    scheduleInPage();
  }
})();
