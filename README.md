BalanceTheGym — Client & Session Manager (iOS PWA)

An offline-first Progressive Web App (PWA) designed specifically for iPhone (iOS) to help personal trainers manage client training hour packs, schedules, automatic hour deductions, and multilingual SMS reminders — built with zero build tools (pure HTML5, CSS3, and Vanilla JavaScript) and local IndexedDB storage.

The entire user interface is localized in Brazilian Portuguese (pt-BR) and styled with a high-contrast Modern Athletic Utility design system.

Key Features
Client & Hour Pack Management (CRUD):
Add, edit, search, and delete clients with full name, international phone number (+41, +34, +55, etc.), available hour balance (integer or decimal), and preferred SMS language (German, English, Spanish, or Portuguese).
Quick pack top-ups (+10h, +20h) and manual balance adjustments directly from each client card, with visual low/zero-balance alerts.
Shared Hour Packs:
Link two clients to share the same hour pack (e.g., a 20-hour shared balance).
Sessions completed by either person, top-ups, manual adjustments, and refunds stay automatically synchronized across both profiles without double-counting total studio hours.
Visual Calendar & Recurring Bookings:
Interactive monthly calendar with session indicators and chronological daily agenda.
Book individual sessions or schedule recurring weekly slots (full pack, 10 weeks, 20 weeks, custom count, or 1 full year / 52 weeks at the same weekday and time).
Cancel single sessions or an entire future series from any date.
Automatic Due-Time Hour Deduction:
Hours are not deducted upfront when scheduling. Instead, 1 h is automatically deducted when each appointment's scheduled date and time arrives (idempotent IndexedDB reconciliation runs automatically in the foreground and on every app launch/resume).
Cancelling a future appointment removes it without altering the balance; cancelling an already-deducted session prompts to refund 1 h.
Multilingual Native iOS SMS Reminders:
After saving a single appointment, prompts the trainer to open Apple Messages (sms:[phone]&body=[message]) pre-filled with a reminder automatically translated into the client's preferred language (DE, EN, ES, or PT).
Recurring batch bookings skip SMS prompts automatically.
100% Offline & Local Data Backup:
Service Worker caching (offline-first fallback) and Apple PWA meta tags (standalone, viewport-fit=cover, safe-area insets for Notch / Dynamic Island).
Export the entire IndexedDB database (clients, shared packs, and appointments) to a downloadable .json file and restore it anytime on another iPhone.

Project Structure
text
BalanceGym/
├── index.html             # Single-page app shell, iOS PWA meta tags, views & modals
├── manifest.json          # Web App Manifest (standalone, theme colors & icons)
├── service-worker.js      # Offline caching & runtime font cache
├── css/
│   └── styles.css         # Pure CSS3 design system & iOS safe-area layout
├── js/
│   ├── db.js              # IndexedDB persistence, shared packs, auto-deduction & JSON backup
│   ├── sms.js             # Multilingual SMS templates (DE/EN/ES/PT) & iOS sms: URL builder
│   ├── ui.js              # Views, monthly calendar, client cards & form state rendering
│   └── app.js             # Main controller, event handling & Service Worker registration
└── icons/
    ├── icon.svg
    ├── icon-180.png       # iOS apple-touch-icon
    ├── icon-192.png
    └── icon-512.png
    
Tech Stack
Frontend: Vanilla HTML5, CSS3 (custom properties, mobile-first), Vanilla JavaScript (no frameworks or bundlers)
Storage: IndexedDB (BalanceTheGymDB)
Offline Support: Web App Manifest + Service Worker
Hosting: Deployed via GitHub + Vercel
Installing on iPhone (iOS)
Open the deployed HTTPS URL in Safari on your iPhone.
Tap the Share button (↑) and select Add to Home Screen.
Launch the app once with an internet connection so the Service Worker caches all assets for full airplane-mode usage.
