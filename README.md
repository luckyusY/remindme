# RemindMe – Friday Report reminder

A small installable web app (PWA) that reminds people to send their weekly report every Friday.

## How people get reminded

| Way | Works when the app is closed? | How |
| --- | --- | --- |
| **Google Calendar** | ✅ Yes | One tap adds a weekly repeating event. Google sends the reminder to the phone and by email. |
| **Apple / Outlook / phone calendar** | ✅ Yes | Downloads a `.ics` file with a built-in alarm (15 min – 1 day before). |
| **App notifications** | ⚠ Partly | Pop-up from the app. Reliable while the app is open or in the background; installed Chrome/Android apps also check about once an hour. |

The calendar options are the most reliable, so the app shows them first.

## Features

- Pick report day (default **Friday**), time (default 16:00) and how early to be reminded
- Countdown to the next report; turns orange when late, green when done
- Write the report (done / next week / problems), then send it on **WhatsApp**, **WhatsApp Business**, **email**, or copy it
- History of past reports and a weekly streak
- Works offline, installs to the home screen / desktop
- No account, no server: everything is saved on the device

## Install the app (download)

Open the site, then:

- **Android (Chrome):** menu ⋮ → *Install app*
- **iPhone (Safari):** Share → *Add to Home Screen*
- **Windows / Mac (Chrome or Edge):** install icon in the address bar

## Run it locally

It is plain HTML/CSS/JS — no build step.

```bash
python -m http.server 8080
# open http://localhost:8080
```

## Publish it

Any static host works. For GitHub Pages: repo **Settings → Pages → Deploy from a branch → `main` / root**.
The app will then be at `https://<user>.github.io/remindme/`.

## Files

- `index.html`, `style.css` – the page
- `app.js` – settings, calendar links, notifications, reports
- `schedule.js` – due-date logic shared by the page and the service worker
- `sw.js` – offline cache and background notifications
- `manifest.webmanifest`, `icons/` – what makes it installable

## Copyright

© 2026 Ruzima and Rugira. All rights reserved.
