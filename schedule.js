// Shared schedule logic, used by the page (app.js) and the service worker (sw.js).
// A "report week" is identified by the date of its due day (YYYY-MM-DD).
(function (root) {
  const DAY = 24 * 60 * 60 * 1000;
  const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  const DEFAULTS = { name: '', managerEmail: '', day: 5, time: '16:00', lead: 60 };

  function pad(n) { return String(n).padStart(2, '0'); }
  function dateKey(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }

  // Next due date/time at or after `now`.
  function upcomingDue(settings, now = new Date()) {
    const [h, m] = settings.time.split(':').map(Number);
    const d = new Date(now);
    d.setHours(h, m, 0, 0);
    const diff = (Number(settings.day) - d.getDay() + 7) % 7;
    d.setDate(d.getDate() + diff);
    if (d < now) d.setDate(d.getDate() + 7);
    return d;
  }

  function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }

  // After the due time passes, the report counts as "late" for this many ms,
  // then the app moves on to the next week's report.
  const GRACE = 2 * DAY;

  // The due date a report written now belongs to.
  function currentWeekDue(settings, now = new Date()) {
    const up = upcomingDue(settings, now);
    const prev = addDays(up, -7);
    return (now - prev) < GRACE ? prev : up;
  }

  // Status for the hero card and for notifications.
  function status(settings, submittedKeys, now = new Date()) {
    const due = currentWeekDue(settings, now);
    const key = dateKey(due);
    if (submittedKeys.includes(key)) {
      return { state: 'done', key, due, next: addDays(due, 7) };
    }
    if (now > due) return { state: 'late', key, due, next: due };
    return { state: 'due', key, due, next: due };
  }

  // Time the reminder should pop up for a given due date.
  function reminderTime(settings, due) {
    return new Date(due.getTime() - Number(settings.lead) * 60 * 1000);
  }

  // Should a notification be shown right now? (reminder time passed, report not in)
  function shouldNotify(settings, submittedKeys, lastNotifiedKey, now = new Date()) {
    const s = status(settings, submittedKeys, now);
    if (s.state === 'done' || lastNotifiedKey === s.key) return null;
    if (now >= reminderTime(settings, s.due)) return s;
    return null;
  }

  root.Schedule = {
    DAY, DAY_CODES, DAY_NAMES, DEFAULTS,
    pad, dateKey, addDays, upcomingDue, currentWeekDue, status, reminderTime, shouldNotify,
  };
})(typeof self !== 'undefined' ? self : this);
