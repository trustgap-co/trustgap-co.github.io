# Setting up TrustGap

Everything here works on free plans. Do the steps in order. You need Node.js 22+ on your computer.

```
GitHub Pages (docs/)  ──calls──▶  Cloudflare Worker (worker/)  ──▶  D1 database (the real records)
   the website                     the server + timers               └─▶ Google Sheets (read-only copy, every 15 min)
     │                                   │
     └─▶ GA4 + Meta Pixel                ├─▶ EscrowPay (payments held at Rubies MFB; buyer and seller verification)
         (after cookie consent)          ├─▶ KudiSMS (SMS)   ├─▶ Resend (email, HTML)
                                         └─▶ Fez Delivery (or manual rider links until Fez is switched on)
   (Alternatives still supported: Flutterwave for payments, Monnify for seller NIN checks, Make.com for SMS/email.)
```

Steps 1–7 set up the server and partners; steps 8–9 the website's content and analytics.

**Every Worker setting** (variables, secrets and bindings, with defaults) is listed in one table at the
end: see "Every Worker setting (complete reference)".

## 1. Cloudflare Worker and D1 database (from the Cloudflare dashboard)

The same way as CEA: create the Worker, paste the code, set the keys. The code is ready-made in
`worker/dashboard/worker.js`: the whole Worker in **one file**. You don't need the D1 console:
the Worker creates its database tables by itself the first time it runs.

**a. Create the database**
Cloudflare dashboard → **Storage & Databases → D1 SQL Database → Create**. Name it `trustgap`.
Leave it empty.

**b. Create the Worker**
1. **Workers & Pages → Create → Create Worker**. Name it `trustgap-api` → **Deploy** (the
   "Hello World" code is fine for now).
2. **Edit code** → select everything in the editor, delete it, paste **all** of
   `worker/dashboard/worker.js` → **Deploy**.

**c. Connect the database to the Worker**
**trustgap-api → Settings → Bindings → Add → D1 database**: Variable name `DB` (exactly, in
capitals), database `trustgap` → **Deploy/Save**.

**d. Add the settings:** **Settings → Variables and Secrets → Add**:

| Name | Type | Value |
|---|---|---|
| `APP_SECRET` | **Secret** | a long random string (50+ characters). **Save a copy in a password manager** |
| `ADMIN_PASSWORD` | **Secret** | a long password only you know (for `/admin/`) |
| `TEST_MODE` | Text | `true` (until you go live) |
| `SITE_URL` | Text | `https://trustgap.co` |
| `ALLOWED_ORIGINS` | Text | `https://trustgap.co` |
| `API_URL` | Text | `https://api.trustgap.co` (the Worker's custom domain; before you add one, its `https://trustgap-api.<you>.workers.dev` address) |
| `PAYMENT_PROVIDER` | Text | `mock` (→ `escrowpay` later, step 6) |
| `IDENTITY_PROVIDER` | Text | `mock` (ignored with `escrowpay`, which verifies people itself; `monnify` only with Flutterwave, step 5) |
| `LOGISTICS_PROVIDER` | Text | `manual` (→ `fez` later, step 7) |

Everything else (fee 1.5% capped at ₦3,000, processing 2% capped at ₦2,000, inspection 24h, …) has sensible defaults; add a variable
only if you want to change one (the names are listed in `worker/wrangler.toml`). Later keys
(Flutterwave, Monnify, Make.com, Google) are added the same way, always as **Secret**.

To make a random `APP_SECRET` without a terminal: a password manager's generator (50+ characters,
letters and numbers) is fine. `APP_SECRET` encrypts buyers' refund account numbers and delivery
PINs and signs rider links: **never change it after launch**, or those become unreadable.

**e. Turn on the timers:** **Settings → Triggers → Cron Triggers → Add**: `*/5 * * * *`
(every 5 minutes). This expires links, releases payments after inspection, sends payouts and
retries SMS. Google Sheets is copied on every third run.

**f. Check it works:** open `https://api.trustgap.co/api/health` (or the workers.dev address) in your browser.
You should see `{"ok":true,"database":"connected","settings":"ok"}`. If `settings` says something
else (a missing key, a mistyped provider name, a locked live key), it tells you exactly what to fix.
With `TEST_MODE = "false"` the public check only says `ok` or not; the details (and a list of risky
settings) show to you on **Admin → Orders → Settings check**, or on `/api/health` while logged in. The first visit also creates the tables
(D1 → trustgap → Tables then lists 12). If it says something else, the message tells you what to fix.

**g. Tell the website where the Worker is:** `docs/assets/js/config.js` points to the custom domain
`https://api.trustgap.co` (`API_URL`), and to `https://trustgap-api.trustgap-co.workers.dev`
(`API_FALLBACK`), which the website tries only when the custom domain can't be reached at all. Keep
the workers.dev address switched on (Worker → **Settings → Domains & Routes**): it is the fallback, and
partners' webhooks may still use it. If an address changes, change it in `config.js` **and** in the
`preconnect` line near the top of each page (search `docs/` for the old address), then run
`python3 tools/security.py` so the pages' security policy allows it. Commit.

**Updating the Worker later:** when the code changes, a new `worker/dashboard/worker.js` is
generated (`npm run dashboard-files` in `worker/`). Paste it into **Edit code** again and Deploy.
Your settings, secrets, database and cron trigger stay as they are. Database changes that come with
new code (files in `worker/migrations/`) are applied by the Worker automatically on its next request.

### Alternative: the terminal (wrangler)

If you prefer commands, `worker/wrangler.toml` holds the same settings: put your D1 `database_id`
in it, then from `worker/`: `npm install`, `npx wrangler login`, `npm run db:migrate`,
`npx wrangler secret put APP_SECRET`, `npx wrangler secret put ADMIN_PASSWORD`, `npm run deploy`.
Pick one way and stick to it: a terminal deploy replaces the text variables you set in the
dashboard with the ones in `wrangler.toml` (secrets are kept).

> **Dashboard users, for the steps below:** wherever a step says `npx wrangler secret put NAME`,
> add `NAME` under **Settings → Variables and Secrets** with type **Secret**. Wherever it says to set
> something in `wrangler.toml` and deploy, add or change that **Text** variable there instead.

## 2a. Website on Cloudflare Pages (recommended)

1. Build the upload: `python3 tools/cloudflare_pages.py https://trustgap.pages.dev` (or your domain,
   e.g. `https://www.your-domain.ng`). It copies `docs/` to `dist/cloudflare-pages/` with every
   `trustgap.co` address changed to the new one, and adds security headers (`_headers`).
2. Cloudflare dashboard → **Workers & Pages → Create → Pages → Upload assets**. Project name `trustgap`
   (the address becomes `https://trustgap.pages.dev`; if Cloudflare gives a different one, build again
   with that address). Upload the **contents** of `dist/cloudflare-pages/` (or the zip) → **Deploy**.
3. In the Worker's settings: `SITE_URL` = the new address; `ALLOWED_ORIGINS` = the new address (add
   `,https://trustgap.co` too while the old site is still up). Without this, the website
   can't talk to the Worker.
4. Your domain: Pages project → **Custom domains → Set up a domain**. Then build again with the domain,
   upload, and update `SITE_URL` / `ALLOWED_ORIGINS`.
5. Old links: `dist/github-redirects/` forwards every old `trustgap.co` page (with its
   `?source=` tracking) to the same page on the new address. Upload it to the GitHub repository in
   place of `docs/` once the account is available.

## 2. Website on GitHub Pages

In the GitHub repo: **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `/docs`**.
The site appears at `https://trustgap.co/`.

`worker/wrangler.toml` already has `SITE_URL = https://trustgap.co` and
`ALLOWED_ORIGINS = https://trustgap.co`. If you later buy a domain, change both (and
`API_URL`) and redeploy.

## 3. SMS straight to KudiSMS (recommended)

The Worker can send every SMS itself, straight to KudiSMS, so texts use no Make.com credits (Make's
free plan is only 1,000 credits a month, about 40 deals). Emails still go through Make (section below).

1. In KudiSMS, get your API key (Developers → API Key) and an **approved sender ID**. For login codes
   and deal alerts use a **corporate** sender ID (KudiSMS → Corporate Sender ID): the corporate route
   reaches numbers on DND. Until it is approved you can use a promotional sender ID with
   `KUDISMS_ROUTE = bulk` (gateway 2: DND numbers are refunded but don't receive the text).
2. In Cloudflare → Workers & Pages → trustgap-api → Settings → Variables and secrets:
   - **Secret** `KUDISMS_API_KEY` = your KudiSMS API key (never put it in GitHub or a chat).
   - **Text** `KUDISMS_SENDER_ID` = your approved sender ID (up to 11 characters, e.g. `TrustGap`).
   - **Text** `KUDISMS_ROUTE` = `corporate` (default) or `bulk`.
   - Optional: `SMS_PROVIDER = make` switches back to sending SMS through Make.
3. Deploy. Admin → Messages now shows your **KudiSMS credit**, the sender ID and route, and warns
   when credit is under ₦2,000. Each message shows its cost and any KudiSMS error.
4. **In your Make scenario, stop the SMS**: Make now only receives emails (`channel: "email"`, no
   phone number). Delete the KudiSMS module, or add a filter on it: `to_phone` exists.

Texts that fail are retried by the 5-minute timer (up to 5 times), except errors that can't fix
themselves (invalid number, blocked word, unapproved or blocked sender ID, bad API key), which are
shown in Admin → Messages. Running out of credit (code 109) is retried, so texts resume after a top-up.

## 3a. Emails through Resend (recommended)

Every email TrustGap sends (welcome emails, order updates, PINs, receipts, alerts, announcements and
CRM emails) goes as **HTML in TrustGap's colours** with a plain-text version. Emails that don't have
their own design get one made from their text: navy header, gold stripe, links you can tap, and the
main link as a button (e.g. "Open your order").

1. Create an account at resend.com. **Domains → Add domain**: your domain, then add the DNS records
   Resend shows at your domain registrar and wait for "Verified".
2. **API Keys → Create** (sending access). In Cloudflare, add it as the **Secret** `RESEND_API_KEY`.
3. Add the Text variables `EMAIL_FROM` (e.g. `TrustGap <hello@your-domain>`, an address on the verified
   domain) and, optionally, `EMAIL_REPLY_TO` (e.g. `support@your-domain`).

Until the domain is verified, Resend only sends from `onboarding@resend.dev` and only to your own Resend
sign-in email; **Admin → Orders → Settings check** warns you. With Resend set, Make.com is no longer used
for email. Each email carries an idempotency key, so a retry never sends it twice; an email Resend
refuses (bad address, unverified domain) is not retried for ever. Admin → Messages shows every email.

## 3b. Make.com → email (and SMS, if KudiSMS direct isn't set up)

The Worker sends every message to one Make webhook as JSON:

```json
{
  "id": 12,
  "event": "login_code",
  "to_phone": "+2348031234567",
  "to_phone_intl": "2348031234567",
  "to_email": "bayo@example.com",
  "sms": "Your TrustGap code is 482913. It expires in 10 minutes. Never share it with anyone.",
  "email_subject": "Your TrustGap login code",
  "email_body": "…same text…",
  "order_ref": "TG-TV5W8X",
  "sent_at": "2026-10-22T09:15:00.000Z"
}
```

Build the scenario:
1. **Webhooks → Custom webhook**. Copy its URL.
2. **KudiSMS** (or an **HTTP → Make a request** module calling KudiSMS's send-SMS API) with recipient
   `to_phone_intl`, message `sms`, and your approved sender ID.
   Use KudiSMS's **corporate/transactional route** for codes and PINs. Normal routes don't reach
   numbers on the DND list.
3. Optional: a **Router** with an email module (Gmail, MailerLite, …) when `to_email` is not empty.
4. Turn the scenario **on** (scheduling: immediately).

Then tell the Worker:

```bash
npx wrangler secret put MAKE_WEBHOOK_URL      # the webhook URL from step 1
npx wrangler secret put MAKE_WEBHOOK_SECRET   # any random string (optional but recommended)
```

With a secret set, each request carries `X-TrustGap-Signature` = base64url(HMAC-SHA256(secret, raw body)).
You can check it in Make before sending, so nobody else can use your webhook to send SMS.
If Make is down, messages are retried every 5 minutes (up to 5 times). See **Admin → Messages**.

Without `MAKE_WEBHOOK_URL`, messages are only saved (status "logged"), and in test mode login codes
appear on screen.

## 3b-2. The founder's emails (HTML) and the newsletter

**Welcome emails from Tubalcain M.** Every new seller gets one when their phone is verified, and every
newsletter subscriber gets one tailored to buyer, seller or both (with a stop link). Both are built in the
Worker (`worker/src/emails/founder.js`) with the photo at `docs/assets/images/founder.png`, and sent through
Make like every other email. **One change in Make:** in your scenario's email module (Gmail / Email),
set the content type to **HTML** and map the body to **`email_html`**, falling back to **`email_body`** when
`email_html` is empty (a Make `ifempty(email_html; email_body)`). Until then they arrive as plain text.

**The newsletter pop-up** shows on the Is it safe? pages (after a safety check result and after a game of
Spot the Scam), once per phone; if closed, again after 14 days. It collects name, phone, email and buyer /
seller / both, with consent. Subscribers are saved in the `newsletter_subscribers` table and can be chosen
as an audience in **Admin → Announce** (every message to them has a stop link).

**Admin login code.** The admin login now asks for the password, then a 6-digit code texted to
`ADMIN_ALERT_PHONE` (like sellers and team members). Add a secret **`ADMIN_RECOVERY_CODE`** (at least 12
characters; write it down somewhere safe offline): on the code screen, "Not getting the SMS?" lets you log
in with it instead, and you get an SMS whenever it is used. Without `ADMIN_ALERT_PHONE` the login is the
password alone, and Admin → Orders warns you.

## 3c. Announcements to sellers, buyers and team members

**Admin → Announce** (open to you and the Customer Relations Admin) sends one message as a **banner** on
people's pages (seller dashboard, buyer tracking page, team portal: free), an **SMS** and/or an **email**.
1. Choose the kind:
   - **Service notice**: terms or fee changes, downtime, security warnings. Goes to everyone with an
     account or a paid order. No offers here.
   - **News and offers**: only sellers and buyers who ticked "Send me TrustGap news" (never the team).
     Every SMS and email has a stop link; tapping it shows a page with a button to stop (sellers can also
     switch it off in Settings).
2. Choose who and how, write it, then **Check who gets it**: the page shows the number of people, SMS
   pages and the rough KudiSMS cost (`SMS_PRICE_NAIRA`, default ₦5 a page), and warns if your credit is
   too low. **Send test** sends it to you (your team profile phone, or `ADMIN_ALERT_PHONE`, or a number
   you type).
3. **Send**. Banners show at once. Texts and emails go out 20 at a time on the 5-minute timer
   (`ANNOUNCE_PER_RUN`), so Cloudflare's free plan limits are never hit: about 240 an hour. **Stop**
   removes the banner and cancels whatever hasn't gone yet.

**Make it personal:** write `{first_name}` or `{business_name}` in the title, message or SMS and each
person gets their own (buyers and team members have no business name: they get their first name). The
preview shows the SMS as a real person will get it.

**The seller's bell.** Every seller page has a bell in the top bar with the number of new notifications.
It keeps everything sent to sellers (announcements, by banner, SMS or email) and personal messages such as
the **welcome** every new seller gets on sign-up. The newest new one also shows as a banner: within a
minute if the seller is on the app when it's sent, or as soon as they next log in. Closing the banner or
opening the bell marks them read on their account (so on every phone).

**Offers by SMS use KudiSMS's promotional route** (`/api/sms`, gateway 2), not the corporate route your
login codes use, so the corporate sender ID stays safe. Numbers on Do-Not-Disturb don't receive them.
If KudiSMS gives you a separate promotional sender ID, add it as `KUDISMS_PROMO_SENDER_ID`.
Emails go through Make.com (one Make credit each): for large email sends, a dedicated email service is
cheaper (ask and it can be connected).

## 4. Google Sheets copy

1. Create a Google Sheet. Copy its ID from the URL (`/spreadsheets/d/<THIS PART>/edit`).
2. In Google Cloud Console: create a project → enable **Google Sheets API** → create a
   **service account** → **Keys → Add key → JSON**.
3. Share the Sheet with the service account's email (Editor).
4. Set the secrets (values from the JSON file):

```bash
npx wrangler secret put GOOGLE_SHEET_ID
npx wrangler secret put GOOGLE_SERVICE_ACCOUNT_EMAIL   # "client_email"
npx wrangler secret put GOOGLE_PRIVATE_KEY             # "private_key", including the BEGIN/END lines
```

Every 15 minutes the Worker rewrites tabs **Summary, Orders, Sellers, Marketing contacts, Returns, Debt payments,
Disputes, Ledger** (it only touches those tabs, so the survey tabs from §10 can live in the same sheet).
- **Orders** includes when the seller confirmed the item's condition and when the buyer accepted the
  change-of-mind notice (the exact wording is kept in the database: admin order page), and when the
  buyer ticked "I agree to the TrustGap Terms of Service" in step 1.
- **Sellers** includes when each seller accepted the Terms of Service and Seller Terms at sign-up, and
  which version. Both checkboxes are required (nobody can sign up or pay without ticking), start
  unticked, and are checked again by the Worker. **When you change the legal pages**, change
  `TOS_VERSION` in `worker/src/lib/terms.js` and redeploy, so new acceptances record the new version.
- **Marketing contacts** lists sellers and buyers who ticked "Send me TrustGap news and offers" (seller
  sign-up, buyer step 2, or the seller's Settings): name, phone, email, when they opted in. Use only
  this tab for newsletters and promotions; people who didn't tick the box must not get marketing. If
  someone replies STOP, untick it for them (sellers can do it themselves in Settings).
- **Debt payments** lists sellers paying a dispute charge from their dashboard.
It is read-only: edits in the sheet are overwritten. Bank account numbers, PINs, full addresses and
ID numbers are never copied. **Admin → Orders → Copy to Google Sheets now** forces a sync.

## 5. Monnify (seller NIN checks)

**Not needed with EscrowPay** (step 6), which verifies buyers and sellers itself. Use Monnify only if you
take payments through Flutterwave.

Sellers verify with their **NIN only**. Until you add keys, `IDENTITY_PROVIDER = "mock"` accepts
test NIN `11111111111` (date of birth 1990-01-15).

1. In the Monnify dashboard, copy your **API key** and **secret key** (live, not sandbox: Monnify's
   NIN check only works on the live environment).
2. Top up your Monnify wallet. Each successful NIN check costs **₦60** and checks fail if the
   balance is too low.
3. Set the secrets and switch the provider:

```bash
npx wrangler secret put MONNIFY_API_KEY
npx wrangler secret put MONNIFY_SECRET_KEY
```

   then set `IDENTITY_PROVIDER = "monnify"` in `worker/wrangler.toml` and run `npm run deploy`.

How it works: the Worker logs in to Monnify (`POST /api/v1/auth/login`), sends the NIN to
`POST /api/v1/vas/nin-verification`, and compares the returned name with the seller's account name
and the returned date of birth with what they typed. Only the last 4 digits of the NIN are stored.
Each seller gets **3 attempts** (so a typo costs ₦60, not unlimited money); Monnify outages don't
count. A seller who runs out can be verified by hand: **Admin → Sellers → Mark ID verified**.

## 6. EscrowPay (payments, buyer and seller verification)

How it works: each order is one EscrowPay transaction (the buyer pays, the seller receives). The buyer
pays by **bank transfer** into an account created for that deal at EscrowPay's partner bank, **Rubies
Microfinance Bank** (each account number lasts 30 minutes); the money stays there until TrustGap
instructs a **release** (when the buyer accepts, or the inspection window ends) or a **refund**. There is
no card payment.

**What the signed agreement requires (built in)**
- **Option 2, "Secured by EscrowPay" (clause 5.1).** The payment step and the account-number box show
  EscrowPay's mark (from its brand pack, saved in `docs/assets/images/escrowpay/`, never recoloured or
  below 40px tall), with EscrowPay's funds wording word for word directly beneath it. Both only show
  when `PAYMENT_PROVIDER = escrowpay`. If EscrowPay updates its brand pack, replace the six PNG files.
- **₦3,000,000 per deal (Tier 1, Schedule 1).** That is what the buyer pays, fees and delivery
  included. A seller whose deal would go over is told how much to lower it. When EscrowPay moves
  TrustGap to Tier 2, set `TRANSACTION_LIMIT_NAIRA = 20000000`.
- **90-day holding limit (clauses 3.8 and 3.9).** Money must be released or refunded within 90 days
  of payment, disputes or not. The timers text `ADMIN_ALERT_PHONE` (and the Customer Relations
  Admin) at day 60, 80, 87 and 90 for each order still held, and Admin → Orders lists every order held
  45 days or more, with days left. Change the days with `HOLD_ALERT_DAYS` (e.g. `50,70,85,90`).
- **TrustGap fee cap ₦50,000.** At most ₦50,000 (4%, at least ₦1,000), so no deal up to ₦3,000,000
  costs TrustGap more than it earns. Each deal keeps the fee it was priced with, so links made before
  the change keep the ₦30,000 cap.

- **Paying the seller is two steps.** A release only moves the money into **TrustGap's EscrowPay wallet**
  (TrustGap's share stays there as commission). TrustGap then makes a **payout** from the wallet to the
  seller's verified bank account, for exactly the seller's amount (less anything they owe, which stays in
  the wallet). The ledger shows the seller as paid only when EscrowPay confirms the payout completed; a
  failed payout is tried again without releasing twice. EscrowPay never pays anyone by itself
  (transactions are created with "retain in wallet"), so nobody is paid twice.
- **Refunds** go back from the held money to the buyer's original transfer. Each costs EscrowPay's payout
  fee (₦40, or ₦70 above ₦50,000) **from the wallet**, so keep a small float there (a few thousand naira)
  or refunds fail until it's topped up. While EscrowPay can't yet refund live transfers ("provider
  unavailable"), TrustGap releases the amount and pays it from the wallet to the buyer's refund account.
- **Sellers who owe** (from a dispute) can pay from their dashboard: TrustGap gives them an account number
  for that payment only (a transaction of their own, whose whole amount goes to TrustGap's wallet). They
  pay what they owe plus EscrowPay's fee on money in, so TrustGap receives exactly the debt. Otherwise
  it's kept from their next payout.
- **Unpaid orders**: 3 hours after an order times out (late transfers are still matched until then), its
  EscrowPay transaction is cancelled. If the buyer comes back, a new one is made.
- **Limits**: EscrowPay holds up to ₦10,000,000 per transaction, so items are priced at most ₦9,000,000
  with EscrowPay, whatever `MAX_DEAL_NAIRA` says.
- **Identity checks** cost ₦80 each (NIN or BVN) from the wallet with a live key (free in the sandbox).
  Each one is a cost in the ledger (`ID_CHECK_FEE_NAIRA` if EscrowPay's price changes).

- **Buyers** verify once, at checkout step 2: NIN or BVN with date of birth and a consent tick. It's
  remembered by phone number, so returning buyers leave it empty. 3 tries a day per phone. The NIN/BVN
  is never stored: only EscrowPay's party id and the name on the record.
- **Sellers** verify as an individual (NIN) or a registered business (CAC number and type; the account
  email must be the one on the CAC record). Payouts go only to an account in their own or the business's
  name. Sellers verified earlier with Monnify verify once more.
- **The same person twice** (a buyer who later sells, a new phone): EscrowPay verifies each identity
  once, so TrustGap labels each party with a keyed fingerprint of the number (never the number) and
  finds it again, checking the date of birth itself.
- **TrustGap's share** is EscrowPay's marketplace commission, set when the transaction is created as
  TrustGap's share of the money held (EscrowPay takes its own fee when the money arrives). EscrowPay takes
  the commission out of each release, so a payout releases enough for the seller to receive their full
  amount (on a normal completion, everything held). Checked on the sandbox: ₦48,970.97 held, released in
  full, seller ₦45,004.33 (agreed ₦45,000), TrustGap ₦3,966.64.
- **No double payouts or refunds**: every release and refund carries an Idempotency-Key (the
  `TGT-<ledger id>-<attempt>` reference).
- **Webhooks** (`/webhooks/escrowpay`) are signature-checked, recorded once by event id, and only a hint:
  payments, releases and refunds are always re-read from EscrowPay. The 5-minute timers also check.

**Set up**
1. In the EscrowPay dashboard: **Fees → fee payer = business** (so the buyer pays exactly TrustGap's
   total; TrustGap's processing line already covers EscrowPay's fee). TrustGap refuses to show an account
   number if EscrowPay would add its fee on top. Automatic payouts don't need to be on: TrustGap pays
   sellers from the wallet itself. Keep a small float in the wallet for refund fees.
2. In Cloudflare: Secret `ESCROWPAY_API_KEY` (`sk_test_…` for the sandbox, `sk_live_…` for live; the **secret** key, not the publishable `pk_…` one) and
   Secret `ESCROWPAY_WEBHOOK_SECRET` (EscrowPay → Webhooks). Text `PAYMENT_PROVIDER = escrowpay`.
3. **Delete** `PROCESSING_PERCENT`, `PROCESSING_CAP_NAIRA`, `PAYOUT_FEE_NAIRA` and `SETTLEMENT_HOURS` if you
   set them for Flutterwave: the EscrowPay defaults are 1.5%, no cap, ₦220 per order and no settlement wait.
   The Settings check warns while they're there.
4. In EscrowPay, set the webhook URL to `https://<your worker>/webhooks/escrowpay`.
5. Live: a live key does nothing until `ALLOW_LIVE_PAYMENTS = true`.

Optional: `ESCROWPAY_COMMISSION = off` (no commission set on transactions; everything still reaches the
wallet on release and the seller is paid their amount), `ESCROWPAY_BANK_NAME` (the bank name shown with
the account number; default "Rubies MFB"), `ID_CHECK_FEE_NAIRA` (default 80).

**Going live (EscrowPay's business verification):** business details and description, incorporation
documents, a CAC status report, MEMART (optional), proof of address, the representative's details and at
least one director. EscrowPay reviews it by hand.

**Sandbox test data** (EscrowPay → sandbox identity fixtures): NIN `12345678902`, `…04`, `…06`, `…08` or
BVN `22222222222`, `…24`, `…26`, all born **1990-01-15**; a seller's payout account must end in the same
4 digits as their NIN (e.g. `0000008904`). Sandbox names are "SIMULATED …", and TrustGap's own name
checks let those through with a test key only. In the sandbox the buyer's payment is made on EscrowPay's
hosted checkout page (test mode); buyers never see that page in real use.

**When a partner refuses because of TrustGap's account** (EscrowPay wallet too low for ID checks, a key
refused, a setting missing): buyers and sellers see only "a problem on our side, not anything you did",
no attempt is used up, and `ADMIN_ALERT_PHONE` (and the Customer Relations Admin) get one SMS an hour
saying what to fix, e.g. "EscrowPay wallet is too low … Top it up now". Partners' raw replies are never
shown on customer pages; the full text is in Cloudflare → the Worker → Logs. **Identity tries (EscrowPay's advice):** an individual seller chooses NIN or BVN and gets 2 tries with
each (`ID_ATTEMPTS`, default 2); a business gets 2 CAC tries. NIMC's record and the bank's record can
differ, so one may match when the other doesn't. When every try is used, the Customer Relations Admin
gets a high-priority task (or `ADMIN_ALERT_PHONE` an SMS if there's no team yet) to call the seller.
Each failed try's exact reason is on Admin → Sellers → History; "Reset ID attempts" gives new tries.
Every live check that reaches the registry costs ₦80, pass or fail, and isn't refunded.

**Keep the EscrowPay
wallet topped up**: each live NIN or BVN check costs ₦80 and a CAC check ₦100.

## 6a. Switching payment company safely

Every order records the payment company that took its money (`payment_provider` on the order, and on
seller debt payments). Checks, releases, payouts and refunds for that order always go back to that same
company, even after you change `PAYMENT_PROVIDER`. Orders made before this was added are stamped with
the company in use by the next timer run.

To switch:

1. Add the new company's keys and set `PAYMENT_PROVIDER` to it. New orders use it straight away.
2. **Keep the old company's keys** (for example `ESCROWPAY_API_KEY` and `ESCROWPAY_WEBHOOK_SECRET`, or
   `FLW_SECRET_KEY`) and its webhook address until all its orders are completed or refunded. Its
   notifications keep being handled while the keys are there.
3. If the old keys are removed too early, that company's payouts and refunds don't go anywhere else:
   they fail with a clear reason, and after 3 tries the admin gets the usual “needs attention” SMS. Put
   the keys back and retry from Admin → Ledger.
4. Going back is the same: change `PAYMENT_PROVIDER` back. Orders already taken by the other company stay
   with it.

What each company can do (cards or transfer only, settlement wait, account-number lifetime, item limit,
its own identity checks, charges for the ledger) is described in one place,
`worker/src/providers/payments/profiles.js`. Adding a company means a new entry there, an adapter file
in the same folder and its webhook handler; the rest of the Worker asks the profile, not the name.

## 6b. Flutterwave (Collect-and-Transfer), the earlier option

Flutterwave confirmed this model: TrustGap is the **primary merchant** (not an escrow provider).
Buyer payments settle into TrustGap's Flutterwave wallet the next working day (T+1), and TrustGap
pays sellers with the **Transfers API** once delivery is confirmed. The app already works this way:

- **Pricing** covers Flutterwave's costs: "TrustGap fee" (1.5% up to ₦200,000, then 1%, maximum ₦15,000:
  `FEE_PERCENT`, `FEE_TIER_NAIRA`, `FEE_PERCENT_ABOVE`, `FEE_CAP_NAIRA`) plus "Payment processing"
  (Flutterwave's 2% on collections, which Flutterwave caps at ₦2,000 per payment, and the ₦53.75 + VAT
  payout fee, passed on at cost). **Delete any old `FEE_CAP_NAIRA` or `MAX_DEAL_NAIRA` you typed
  into Cloudflare**: typed values win over the defaults (now ₦50,000 and ₦3,000,000), and Admin → Orders
  warns you while they're there. Other revenue settings, all optional:
  `DELIVERY_MARGIN_PERCENT` (15), `DELIVERY_MARGIN_MIN_NAIRA` (500) and `DELIVERY_MARGIN_CAP_NAIRA` (2000) for TrustGap's delivery price on
  Fez; `DISPUTE_FEE_NAIRA` (15000, `0` = off), `DISPUTE_FEE_PERCENT` (4) and `DISPUTE_FEE_MIN_NAIRA`
  (1000); `MAX_DEAL_NAIRA` (3000000). Each payment company's charges are built into the code
  (worker/src/providers/payments/profiles.js), so there are no processing variables to set.
  `MIN_PRICE_DELIVERY_MULTIPLE` (default 2): the item price must be at least that many times the delivery
  fee, so a refused correct item's two delivery trips are always covered by what the buyer paid (`0` = off).
  **Check the ₦2,000 cap against your own Flutterwave pricing** (Dashboard, Settings, Fees): if your account
  differs, change Flutterwave's charges in worker/src/providers/payments/profiles.js.
- **Payouts wait for settlement**: a payout is scheduled for the next working day after the buyer
  paid (`SETTLEMENT_HOURS`), so it never fails for lack of wallet balance.
- **No double payouts**: every transfer uses a fixed reference (`TGT-<ledger id>-<attempt>`) as
  Flutterwave's idempotency key. A transfer whose outcome is unknown is retried with the same
  reference; only a confirmed failure gets a new one (3 attempts, then **Admin → Ledger** shows it as
  "needs_attention").
- **Results** come from Flutterwave's `transfer.completed` webhook, always re-checked with
  `GET /transfers/:id`, and a timer re-checks any transfer still unconfirmed after 30 minutes.

Steps:
1. Test keys first: `npx wrangler secret put FLW_SECRET_KEY` (a `FLWSECK_TEST-…` key) and
   `npx wrangler secret put FLW_WEBHOOK_HASH` (any random string; enter the same one in the
   Flutterwave dashboard as the webhook secret hash).
2. In the Flutterwave dashboard set the webhook URL to `https://<your-worker>/webhooks/flutterwave`
   and enable payment **and** transfer events.
3. Set `PAYMENT_PROVIDER = "flutterwave"` and deploy. Run test orders through to payout and refund.
   **Checkout branding:** the Flutterwave account is in Tubalcain Ads Enterprise's name, but the
   payment page shows **TrustGap**, the item name with "Payment secured under TrustGap deal rules", and
   TrustGap's logo (sent as `customizations` with every payment). The logo is the website's icon
   (`docs/assets/favicon.png`); to use a different image, add a Text variable `CHECKOUT_LOGO_URL` with the
   full https address of a square PNG or JPG. Flutterwave may still show your registered business name in
   small print on some screens.
   **Test accounts:** with a test key (`FLWSECK_TEST-…`), Flutterwave only recognises its own test
   bank accounts, not real ones, and not the `0000000001`–`0000000005` numbers (those belong to TrustGap's
   built-in simulator, `PAYMENT_PROVIDER = "mock"`). Use **Access Bank, 0690000032** (or 0690000031 to
   0690000040) for the buyer's refund account and the seller's payout account. The name typed must match
   the name Flutterwave has for that test account; if it doesn't, the error message shows that name.
   The forms show this tip automatically in Flutterwave test mode.
4. A live key (`FLWSECK-…`) is **locked** unless you also set `ALLOW_LIVE_PAYMENTS = "true"`: the site
   keeps working, but paying, account checks and payouts stop with a message saying live payments are
   locked, and `/api/health` shows it. Before unlocking, also set `TEST_MODE = "false"` (live money with
   the test banner showing would confuse people). Flutterwave was clear
   that **TrustGap, not Flutterwave, is the custodian of the money in the wallet**, so do this only
   after a Nigerian fintech lawyer has advised on safeguarding and segregation of those funds.

**Pay by bank transfer (an account number for each order).** Step 2 of the buyer's payment offers
**Pay by bank transfer** first and **Pay with card** second. Bank transfer asks Flutterwave for a
temporary account number (a *dynamic virtual account*, `POST /v3/virtual-account-numbers`) for that order's
exact amount. The buyer's tracking page shows the bank, the account number, the amount (with copy
buttons) and a countdown, and they also get it by SMS. When the money lands, Flutterwave's webhook tells
the Worker, the Worker confirms it with Flutterwave (the same check as every payment), and the order is
paid. The page checks every 10 seconds, and "I've sent the money" asks Flutterwave straight away.
- **Switch it on** with the Text variable `PAY_BY_TRANSFER = true`, once Flutterwave has confirmed dynamic
  virtual accounts are enabled on your account (ask: "Can I create dynamic virtual accounts through the
  API, and what is the fee?"). With the simulator (`PAYMENT_PROVIDER = mock`) it's on already, and the
  tracking page has an **Open the test bank** button that sends the right amount, too little or too much.
- **Test it** with your Flutterwave test key first: create one order, pay by transfer, and look at the
  name your bank app shows for the account number. `TRANSFER_ACCOUNT_NAME` (default `TrustGap`) is sent as
  the account's name ("narration"); Flutterwave may add its own text to it.
- `DELIVERY_OVERDUE_DAYS` (default 7): days after dispatch before a delivery nobody confirmed goes to the
  team as a "not received" dispute (the money stays held).
- `EMAIL_REPLY_TO`: set it to `support@trustgap.co` so replies to TrustGap emails reach support.
- `TRANSFER_ACCOUNT_MINUTES` (default 60, between 15 and 1440; with EscrowPay 30 at most, its own limit): how long each number is valid. After that
  the page offers a new number. Every number keeps its own reference, so money sent to an older number
  (a little late) still pays the order; the timers keep checking expired numbers for 3 more hours.
- **Wrong amount, or paid twice:** a transfer must be the exact amount. Anything else never moves the
  deal on. The buyer is told not to send more, the admin (`ADMIN_ALERT_PHONE`) and the Customer Relations
  Admin get an SMS, and the order shows **💰 Payment to check** (Admin → Orders → "payments to check").
  There you **Accept** a payment that covers the deal (the order is paid and the extra refunded) or
  **Refund** it in full to the buyer's refund account (an unpaid order can then be paid correctly). Money
  that arrives for an order that's already paid is put up for a refund the same way.
- The webhook needs nothing new: bank transfers arrive as payment (`charge.completed`) events.
- **"Pay with card" is card only** while bank transfer is on: Flutterwave's own checkout has a Bank
  Transfer tab that shows your registered business name (Tubalcain Ads Enterprise), so it's hidden and
  buyers who want to transfer get TrustGap's account instead (their bank shows **TrustGap**). To change
  what the checkout offers, set `CHECKOUT_PAYMENT_OPTIONS` (e.g. `card, ussd`), or `all` for everything.
  Sellers paying a debt still see every option.

**Sellers paying what they owe.** When admin charges a seller in a dispute (e.g. twice the delivery
fee), the seller's dashboard shows **Pay ₦X now**. It opens the same Flutterwave payment page buyers
use (reference `TGD-…`), and the balance clears as soon as Flutterwave confirms the payment (through the
same redirect and webhook, nothing extra to set up). Otherwise the amount is still taken from their next
payout, and they can't create new links until it's cleared. Flutterwave's 2% on that payment is
TrustGap's cost.

Still to ask Flutterwave (their integrations team offered a walkthrough):
- Is the 2% on local NGN collections capped?
- NGN transfer limits per transfer and per day.
- The reserve / chargeback terms in your merchant agreement (chargebacks are TrustGap's liability).
- Can a transfer that **failed** be retried with the same reference, or must it be new? (The app
  assumes new.)

## 6b. Payluk (built, switched off)

Payluk is ready in the Worker but **off**: nothing changes until you set `PAYMENT_PROVIDER = payluk`.
It has only been tested against a fake Payluk so far, so do the staging run below first.

**How the money moves (fee design B, "additional fee")**
- Each order gets one Payluk escrow, made for the seller. It holds the seller's amount plus a small
  allowance for Payluk's payout fee (`PAYLUK_PAYOUT_FEE_NAIRA`, ₦100).
- Payluk's own fee (2%, capped at ₦10,000) is set to "buyer pays".
- TrustGap's share (the TrustGap fee and delivery, **less** Payluk's fee) goes on as the escrow's
  "additional fee", which Payluk takes no cut of. The buyer pays exactly TrustGap's total, and the
  seller gets exactly their amount. Payluk's fee comes out of TrustGap's share.
- If Payluk would ask the buyer for any other amount, no account number is shown. The order's
  timeline says why (usually a commission left on in Payluk's dashboard).
- When the deal ends, TrustGap tells Payluk the outcome once:
  - the buyer accepted or the inspection time ended: "confirm" for the buyer;
  - a full refund: "refunded";
  - a split after a dispute: "split".
- Payluk credits the seller's and/or buyer's Payluk wallet. The Worker then pays each of them out to
  their bank account, using the reference for that attempt (`TGT-…`).
- Payluk's fee is never refunded, and the additional fee goes back in full or not at all. When a
  refund needs more than Payluk returns, the payout stops as **needs attention**, and you get an SMS
  and a note on the order. The same happens when money is left in a wallet. Nothing is guessed.

**In Payluk's dashboard**
1. Set TrustGap's **commission to 0%**. TrustGap's share is the additional fee.
2. Point the webhook URL to `https://<your API>/webhooks/payluk`.

**Cloudflare → Worker → Settings → Variables**

| Name | Type | Value |
| --- | --- | --- |
| `PAYMENT_PROVIDER` | text | `payluk` (only when you're ready to switch) |
| `PAYLUK_SECRET_KEY` | **secret** | `sk_test_…` from the Payluk dashboard (staging) |
| `PAYLUK_WEBHOOK_SECRET` | **secret** | only if Payluk gives you a separate one; otherwise the secret key is used |
| `PAYLUK_HOUSE_EMAIL` | text | TrustGap's accounts email (Payluk checks bank accounts for a customer; this makes TrustGap's own) |
| `PAYLUK_HOUSE_PHONE` | text | TrustGap's accounts phone |
| `IDENTITY_PROVIDER` | text | `monnify` (Payluk doesn't verify sellers) |
| `PAYLUK_ACCOUNT_PATH` | text | **only if needed**: the path of Payluk's "account number for an escrow" call, with `{token}` for the payment token. The default is `/escrow/payment-account/{token}`. **Confirm the real one with Payluk.** |
| `PAYLUK_PAYOUT_FEE_NAIRA` | text | optional, default `100` |
| `PAYLUK_FEE_PERCENT`, `PAYLUK_FEE_CAP_NAIRA` | text | optional, defaults `2` and `10000` (only a check; the fee Payluk returns is the one used) |
| `PAYLUK_API_BASE` | text | optional; test keys use `https://staging.api.payluk.ng/v1`, live keys use `https://api.payluk.ng/v1` |

A live key (`sk_live_…`) stays locked until `ALLOW_LIVE_PAYMENTS = true`. Admin → Settings check
warns about anything missing.

**Staging run (step 3)**
1. Set the variables above with the **test** key, and `PAYMENT_PROVIDER = payluk`, on a test copy
   (or out of hours), with `TEST_MODE = true`.
2. As a seller: sign up, add a payout account (this checks the account through Payluk), and create a link.
3. As a buyer: pay. Check that the account number shows on TrustGap's page and that the amount matches
   the total. Pay it with Payluk's Test Bank (the link shows on the page in test mode).
4. Check that the order turns **paid** within a minute (webhook) or 5 minutes (timer).
5. Book delivery, deliver, and accept. Check that the seller's payout shows **paid**. In Payluk's
   dashboard, the seller's wallet should be about ₦50 and TrustGap's wallet should hold its share.
6. Do a second order and refund it from admin. Check that the SMS about Payluk's fee arrives.
7. Send me anything that differs (field names in Payluk's answers especially), and I'll adjust the
   adapter.

**Still to confirm with Payluk (in writing)**
- The exact call that returns the account number for an escrow, and how long live account numbers last.
- Can TrustGap top up a full refund (Payluk's fee is kept) from its merchant wallet into a buyer's wallet?
- Can part of the additional fee be refunded, or can money move from a customer's wallet to TrustGap's?
  This is needed for change-of-mind charges and for recovering what sellers owe.
- Can a payment Payluk sends back (wrong amount) be paid out from the buyer's wallet to their bank by TrustGap?
- With 0% commission, is the ₦10,000 cap all Payluk's own?
- Q1, Q2, Q6 and Q8 from the call: TrustGap can release after the inspection time; buyers need no account
  or ID; payouts arrive in a few hours with no OTP; Safe Haven MFB holds the funds.

Card payments and paying a seller's debt by transfer aren't available with Payluk. What a seller owes
comes off their next payout.

The legal pages still name EscrowPay. Update them to Payluk / Safe Haven MFB **before** switching, with
your lawyer's approval.

## 7. Fez Delivery

Until Fez is switched on, `LOGISTICS_PROVIDER = "manual"`: your riders' cost comes from a simple table
(₦3,000 within the same state, ₦6,000 to another state, + 7.5% VAT; change with
`DELIVERY_SAME_STATE_NAIRA` / `DELIVERY_OTHER_STATE_NAIRA`), plus TrustGap's handling margin (15%, at
least ₦500, at most ₦2,000), shown to buyers as one delivery fee, and when a seller books pickup the admin
order page shows a **rider link** (signed, 14 days) for your own rider, who enters the buyer's PIN.

With Fez (`worker/src/providers/logistics/fez.js`, built from Fez's API docs):

| When | Fez endpoint | What happens |
|---|---|---|
| Seller fills in the link (live preview) and creates it | `POST /order/cost` | Delivery price for pickup state → buyer's state, by weight; TrustGap uses `totalCost` (cost + VAT) and fixes it on the link |
| Seller marks the item packed | `POST /order` | Creates the Fez order: buyer's address/state/name/phone, `uniqueID` = TrustGap order ref, weight, fragile, pickup address/state, the seller as sender (`thirdparty`). No `CustToken`: **Fez makes its own delivery code** |
| Fez status changes | your webhook → `GET /orders/{orderNo}` | The webhook is only a hint; the status is re-read from Fez. Picked-Up / Dispatched update tracking, **Delivered** starts the buyer's inspection window, **Returned** opens a dispute. The same reply carries Fez's code (`delivery_OTP`), which TrustGap stores encrypted |
| Every 5 minutes | `GET /orders/{orderNo}` | Catches up any missed webhook |

**Speed.** Three things help sellers get paid faster and buyers pay faster:
- *Confirm reminders.* While the buyer is checking the item, TrustGap texts them "happy with order
  TG-...? Confirm and the seller gets paid now" 2 hours after delivery, and again when 4 hours are
  left (only when the window is long enough for both). About ₦5 each. `CONFIRM_REMINDERS` = `off`
  stops them.
- *Returning buyers.* On the pay page a buyer can tick "Remember my details on this phone". Next
  time they see "Welcome back" and just confirm and pay. Only the name, phone, email, refund bank
  and the account's last 4 digits are kept, on their own phone; TrustGap reuses the refund account
  (already checked) from their earlier order.
- *Admin → Speed.* How many buyers confirm early, the typical time from delivery to payout, how fast
  disputes are decided (and how many are open over 24 hours), and how many buyers who reach the
  payment step actually pay. All time, or choose dates.

**Referrals.** On by default. Optional Text variables: `REFERRALS` (`off` to switch it off),
`REFERRAL_WELCOME_DEALS` (2), `REFERRAL_REWARD_DEALS` (1), `REFERRAL_MIN_ORDER_NAIRA` (10000, item
price), `REFERRAL_CREDIT_DAYS` (90), `REFERRAL_AMBASSADOR_AT` (5). There is no monthly limit on
rewards (`REFERRAL_MONTHLY_CAP` is no longer used; you can delete it).

**Buyer referrals.** Start automatically the day after the EARLYGAP offer ends (`PROMO_ENDS`, 28 Feb
2027). After a completed order, the buyer's tracking page shows their code (TGB-XXXXXX) with "Invite a
buyer" and "Invite a seller" buttons. A friend who types the code on their first order gets 50% off
their share of the TrustGap fee; a seller who signs up with it gets the usual welcome half-fee deals.
When that friend's first deal completes (no dispute, item at least `REFERRAL_MIN_ORDER_NAIRA`), the
buyer earns 50% off their own share of the fee on a later order, used by typing their own code. Rewards
last `REFERRAL_CREDIT_DAYS`. No limit. Optional Text variables: `BUYER_REFERRALS` (`off` to switch it
off), `BUYER_REFERRALS_START` (`YYYY-MM-DD` to start on another day), `BUYER_REFERRAL_REWARDS` (1).
Admin → Sellers → "Top buyer inviters" shows who brought people in.

**Delivery estimates.** TrustGap shows buyers and sellers an estimated delivery date from Fez's
published timelines. Change them if Fez does (Text variables): `ETA_SAME_STATE_HOURS` (default
`24-48`), `ETA_SAME_STATE_REMOTE_HOURS` (`72`), `ETA_OTHER_STATE_WORKING_DAYS` (`3-7`), and
`ETA_BUSY_UNTIL` (`2027-01-31`, the end of Fez's Ember season; shows "busy festive season, allow a
little longer" until then; empty turns the note off).

**Delivery codes with Fez.** Fez generates the delivery code and texts it to the recipient at
dispatch, with its own tracking link; the rider can't complete a delivery without it. So on Fez
orders TrustGap shows no PIN of its own: the payment SMS says "Fez Delivery will text you a delivery
code", and once Fez reports the order Dispatched, TrustGap reads the code (`delivery_OTP`) and shows it
on the buyer's private tracking page (until delivery), with the inspect-first rules. Returns work the
same way: Fez texts the **seller** a code for the return order, shown on their order page. Staff see
the code on the admin order page if someone loses the SMS. Your own riders (`manual`) keep using
TrustGap's PIN and rider link.

Steps:
1. After onboarding and KYC, Fez gives you admin credentials (a user ID like `G-1234-5678` and a
   password). Fez recommends changing the generated password first (in their portal, or their
   `/user/changePassword` endpoint). Then add as **Secret**: `FEZ_USER_ID` and `FEZ_PASSWORD`.
   The Worker logs in at `POST /user/authenticate`, uses the returned token and your organisation's
   `secret-key` from the same reply, and logs in again before the token expires (or straight away
   if Fez ever refuses it). `FEZ_SECRET_KEY` is only needed if you want to override that key.
2. Add **Text** `FEZ_API_BASE`: `https://apisandbox.fezdelivery.co/v1` for testing; ask Fez for the
   live address when you go live.
3. Set `LOGISTICS_PROVIDER` to `fez` and deploy.
4. **Admin → Orders → Register Fez webhook** (tells Fez to send updates to
   `https://<your-worker>/webhooks/fez`).
5. **Fund your Fez business wallet.** Fez charges each order to it; orders show "Pending Payment"
   at Fez until it's funded (you'll see that in the order's timeline).

Ask Fez to confirm: (a) their riders ask the recipient for the `CustToken` before handing over
the parcel, (b) that `expireToken` is Lagos time, (c) the exact webhook signature
(TrustGap checks HMAC-SHA256 of orderNo + status + timestamp with your secret key, but re-reads the
status from Fez either way), (d) charges for returns and failed deliveries, (e) for **returns**: TrustGap
books a new Fez order collected from the buyer and delivered to the seller, with the seller's return PIN
as `CustToken`; confirm their riders collect from a customer's home address and ask the seller for that
PIN. A parcel refused at the door goes back on the original Fez order, so there Fez's "Returned"
status counts as the seller having it back (Fez can't ask for the seller's PIN on that order).
Buyers have `RETURN_PICKUP_DAYS` (default 3) to hand a return over; after that the admin order page
shows it as overdue.

## 8. Website content: company details, photos and policies

**Uploading the website.** Everything for GitHub Pages is in `docs/`. If you update by hand
(GitHub → **Add file → Upload files**), upload the whole `docs/` folder so the new files go in too
(`analytics.js`, the `legal/` pages, the new marketing pages). Pages refresh within a minute or two.

**Company details: `docs/assets/js/site-info.js`.** Fill these in once and every page, the footer
and the policies update: legal name, RC number, registered and operating address, support /
privacy / complaints / compliance emails, support phone and hours, data protection officer,
effective and last-updated dates, minimum age, dispute and refund timeframes, delivery coverage and
governing law. Anything still in `[brackets]` shows on the site as a yellow highlight, so you can
see at a glance what's missing.

Two switches in the same file:
- `policiesApproved: true` removes the “Draft: under legal review” notice from the policy pages.
  Set it **only after your lawyer approves** the policies (`docs/legal/`). Lines written for the
  lawyer (e.g. “[LAWYER TO DRAFT THE SPECIFIC LIMITATION…]”) must be replaced before then.
- `partnerNamesApproved: true` shows “Payment powered by Flutterwave. Delivery coordinated with Fez
  Delivery.” on the home page. Set it only after **both** partners approve that wording in writing.

**Policy pages: `docs/legal/`.** The 10 pages from the Legal Content Pack (terms, privacy, data
protection, delivery, returns/refunds/disputes, fees and payments, acceptable use, cookies, seller
terms, partners) plus an index. The wording is exactly the pack's. Your lawyer's edits can be made
directly in those HTML files. `legal/cookies.html` also has a cookie register listing exactly what
the site stores. Keep it up to date if you add tools.

**Photos: `docs/assets/images/`.** Add the files listed in that folder's `README.md`, using exactly
those names. All images are PNG: landscape 1200×900, shrunk at tinypng.com to under ~400 KB each, plus
`og-image.png` (1200×630) for link previews on WhatsApp/X. The browser-tab icon is
`docs/assets/favicon.png` (192×192). Until a photo is there, its spot shows a
labelled placeholder. Photos load only when they scroll into view, so they don't slow the first screen.

**Item photos (uploaded by sellers).** Sellers add 1 to 4 photos to every link; the buyer sees them
on step 1 before paying, and they stay with the order as evidence. Nothing to set up: the photos are
stored in your D1 database (the Worker creates the `deal_photos` table itself on its next request).
- The seller's phone shrinks each photo to a JPEG of at most 1280px (about 150–400 KB) before
  uploading, and the Worker removes hidden camera details such as GPS location. (Seller photos are
  JPEG, not PNG: a PNG photo is several MB and too large to store this way.)
- Photos of links that were never paid are deleted after 30 days. Paid deals keep theirs.
- **Buyers' problem photos** (up to 2 per report, required for a wrong, damaged, fake or
  not-as-described item) are stored the same way, in `dispute_photos`. They're private evidence:
  only admin (on the order page) and the buyer (on their tracking page) can open them, through
  signed links that stop working after 2 hours (reloading the page gives fresh ones). The seller
  doesn't see them.
- Storage: the D1 free plan allows a 500 MB database, roughly 1,000–2,000 paid deals with photos.
  When you get close (Cloudflare → D1 → trustgap shows the size), move to the
  Workers Paid plan ($5/month, 10 GB per database), or ask for the photos to be moved to Cloudflare R2.

## 9. Analytics: Google Analytics 4 and Meta Pixel

Full list of events and reports: **[TRACKING.md](TRACKING.md)**.

1. **GA4:** analytics.google.com → **Admin → Create → Property** → add a **Web** data stream for
   `https://trustgap.co`. Copy the **Measurement ID** (`G-…`).
2. **Meta Pixel:** business.facebook.com → **Events Manager → Connect data → Web → Meta Pixel**. Copy
   the **Pixel ID** (a long number). In the pixel's settings, turn off **Automatic advanced matching**.
3. Put both in `docs/assets/js/site-info.js`:

   ```js
   tracking: {
     ga4Id: 'G-AB12CD34EF',
     metaPixelId: '123456789012345',
     requireConsent: false,
   },
   ```

   Upload the file. While the placeholders (`G-XXXXXXXXXX`, `000000000000000`) are there, nothing
   loads.
4. **Check it:** open `https://trustgap.co/?debug_tracking=1` and click around. Events appear in the browser console and in **GA4 → Admin → DebugView** within seconds;
   use Meta's **Test events** tab or the Meta Pixel Helper extension for the pixel.
   `?debug_tracking=0` turns debugging off again.
5. **In GA4, once:** mark `early_access_signup`, `survey_complete`, `sign_up`, `deal_link_created`,
   `begin_checkout` and `purchase` as **key events**, and register the custom dimensions listed in TRACKING.md.
6. **In Meta:** before launch, use `Lead` (early-access sign-ups) as the ad optimisation event; after
   launch, `CompleteRegistration` (seller sign-ups) or `Purchase` (buyer payments).

How it behaves:
- **On by default:** with `requireConsent: false` (the current setting) GA4 and the Meta Pixel load
  on every visit, with no banner. Anyone can switch them off with **Cookie settings** in the footer
  (that choice is remembered on their phone). The cookie register in `legal/cookies.html` says this.
  **Ask your lawyer** whether Nigerian law (the NDPA and the NDPC's guidance) requires consent first
  for analytics and advertising cookies; if it does, set `requireConsent: true` and a banner will ask
  before anything loads.
- **Never tracked:** admin pages and the rider page.
- **Private links stay private:** the buyer's deal and tracking links contain a secret code (and
  the tracking page shows the delivery PIN). Before Google or Meta load, the code is swapped in the
  address bar for a short key that only works on that phone. Reload and bookmarks still work there;
  the SMS link works on any device.
- **No personal data is sent:** no names, phone numbers, emails, addresses, bank details, NINs or
  PINs. As a final check, quoted text, emails and long numbers are blanked out of every event.
- **Speed:** the trackers load last, after the page has finished and the phone is idle.

**Google Tag Manager** (`gtmId: 'GTM-55MJWTZK'` in `site-info.js`). **GA4 runs inside Tag Manager**, so
`ga4Id` in `site-info.js` is left as the placeholder `G-XXXXXXXXXX` (setting both counts every visit twice).
- It loads only after a visitor accepts cookies, never on admin or rider pages. The site runs Google's
  container snippet from `analytics.js` (the security policy blocks inline scripts), so you don't
  paste the snippet into any page.
- **Set up GA4 in Tag Manager (once, and again when events change):** import
  `gtm/trustgap-gtm-container.json` (made by `python3 tools/gtm_container.py`):
  1. tagmanager.google.com → container GTM-55MJWTZK → **Admin → Import container**.
  2. Choose the file. Workspace: **Existing → Default Workspace**. Option: **Merge → Overwrite conflicting
     tags, triggers and variables** (updates the TrustGap items, leaves your other tags alone). **Confirm**.
  3. Click **Preview**, open trustgap.co, tap **Accept** on the cookie banner (in preview it always
     asks until you accept, even if this browser said "No thanks" before), and check that
     "GA4 - Google tag" fires on the page and "GA4 - website events" fires on events such as
     `section_view`. GA4 → Admin → **DebugView** shows them too. If Tag Assistant says "tag not found",
     check the live site has the latest upload (open trustgap.co with `?gtm_debug=x` added: the
     banner must show), and turn off ad blockers for trustgap.co in that browser.
  4. **Submit → Publish.**
  **Publish the container before uploading the website that has `ga4Id` cleared**, or GA4 gets no data
  in between.
- What's in the container: a **Google tag** for `G-XPCY6S38PQ` on all pages (sends page views); a **GA4
  event** tag that sends every website event under its own name with its parameters (each one a data
  layer variable `tg.<name>`), plus `visitor_type` and `connection` as user properties; and one trigger
  that matches every named event except GTM's own (`gtm.js`, `gtm.dom`, `gtm.load`...), so those never
  reach GA4.
- Keep only **one** Google tag for `G-XPCY6S38PQ` in the container. Two (for example one on
  "Initialization" and one on "All Pages") can count page views twice.
- If the import ever fails, the same setup by hand: a Google tag with ID `G-XPCY6S38PQ` on All Pages; a
  Custom Event trigger, event name `.*` with "Use regex matching", firing on "Some custom events"
  where `Event` **does not match RegEx** `^gtm\.` (a condition's value is plain text, so `{{Event}}`
  can't go there); a GA4 Event tag with event name `{{Event}}` on that trigger,
  with one event parameter per Data Layer Variable `tg.<parameter>` you want in reports (start with
  the ones listed in TRACKING.md §3).
- Google's own tag templates work (GA4, Google Ads conversions, Conversion Linker). **Custom HTML** tags
  and other companies' tags are blocked by the site's security policy until their addresses are added
  in `tools/security.py` (then run `python3 tools/security.py`). Preview mode (Tag Assistant) is allowed.
- **TikTok pixel** (`DCDDCLRC77U5D4B154JG`) is loaded by the website itself, after Accept, from
  `tiktokPixelId` in `docs/assets/js/site-info.js`, and sends sign-ups, checkouts, payments and the other
  conversion events under TikTok's standard names. **Don't add it in GTM as well** (pause or delete any
  TikTok tag there), or every event counts twice. The Meta Pixel works the same way (`metaPixelId`).
- If you add tags that set new cookies (for example Google Ads), ask your lawyer to add them to the
  cookie register in `legal/cookies.html`.
- **Purchases** are counted when the buyer lands on their tracking page after paying: once per
  order per device, with the order reference as the ID, so Meta can de-duplicate if you add
  server-side events later.

## 10. Pre-launch campaign: survey, early access, launch switch and early-access code

### a. Survey and early-access answers → Google Sheets (through Make)

The survey (`survey.html`), the early-access form (`early-access.html`) and the ad landing pages
(`buy.html`, `sell.html`) send each response to the Worker (`/api/leads`), which checks it, keeps the
early-access list, and forwards it to **one Make.com webhook**.

1. **Google Sheet:** create a sheet called e.g. `TrustGap leads` with two tabs, **Survey** and
   **Early access**. Put these headings in row 1 (any order; Make maps them by name):
   - **Survey:** `submitted_at_lagos, mode, source, medium, campaign, ad, term, click_from, landing_page, referrer, role, b_frequency, b_channels,
     b_channels_other, b_scammed, b_what_happened, b_what_happened_other, b_hesitation, b_payment,
     b_payment_other, b_protection, b_likely, b_trust, b_trust_other, s_category, s_category_other,
     s_channels, s_channels_other, s_orders, s_payment, s_payment_other, s_problem, s_problem_other,
     s_lost_money, s_would_use, s_would_use_other, s_stop, s_stop_other, s_fee, state, age_range,
     under_18, safer_change, early_access, name, business_name, phone, email, channel, seller_pilot,
     research_contact, lead_id, promo_code, seconds_taken, device, survey_version, submission_id, invite_code, invited_by, repeat`
   - **Early access:** `submitted_at_lagos, joined_via, mode, source, medium, campaign, ad, term, click_from, landing_page, referrer, role, name, business_name,
     category, phone, email, channel, state, age_range, consent, promo_code, device, submission_id, invite_code, invited_by, repeat`
2. **Make:** create a new scenario. Add **Webhooks → Custom webhook**, create a webhook (e.g.
   "TrustGap leads") and copy its URL (it starts with `https://hook.` and ends in `.make.com/…`).
3. In Cloudflare → your Worker → Settings → Variables and Secrets, add a **Secret** named
   `LEADS_WEBHOOK_URL` with that URL. The website sends answers to the Worker (`/api/leads`), which
   checks them (size, bots, duplicates, one early-access row per person) and forwards them to Make.
   The Make address is never in the website. (Until the secret is set, visitors are told their
   answers couldn't be saved.) **If you ever had the old URL in `site-info.js`, it was public: in Make,
   create a new webhook, use that for the secret, and delete the old one.**
4. In Make, click **Redetermine data structure**, then fill in the survey once on the live site
   (use "Yes, contact me"), and the early-access form once. Make now knows every field.
5. After the webhook, add a **Router** with two routes:
   - Route 1, filter **form = survey** → **Google Sheets → Add a row** to the **Survey** tab, mapping
     each column to the field of the same name.
   - Route 2, filter **form = early_access** → **Add a row** to the **Early access** tab.
   - Optional: on route 2 (and on route 1 when `early_access = yes`), send a WhatsApp/SMS through your
     KudiSMS module: "Welcome to TrustGap early access! Your code {{promo_code}} removes the TrustGap
     fee from your first deal after launch." **Add the filter `repeat = no`** to that module, so
     someone who joins twice (e.g. the survey, then the early-access form) gets it once.

**One person, one row.** The Worker keeps each early-access member once (by phone number, or email):
- The **Early access** tab gets one row per person. The early-access form sent again by someone who
  already has a row there isn't forwarded, unless it brings a phone or email they hadn't given before
  (then it comes with `repeat = yes`).
- The **Survey** tab still gets every completed survey (they're research answers). A survey from someone
  already on the list has `repeat = yes`.
- `invite_code` is the same on every row from the same person, on both tabs: sort or filter by it to see
  one person's rows together. Phone numbers always arrive as `+234…`.
- If someone gives a WhatsApp number in one form and only an email in another **on the same phone**, the
  website remembers the first and they stay one member (and one CRM contact). On a different phone,
  there's nothing to link them, so they can still appear twice: they show under **Admin → CRM →
  Possible duplicates** (same name, one with a phone and one with an email), where **Merge** makes them
  one contact (see 12b).
- Rows that went to the sheet before this change aren't touched; delete any old duplicates by hand.
6. Turn the scenario **on** (immediately).

What's sent, and what isn't:
- Every completed survey is sent, including anonymous ones ("No, submit anonymously") and those from
  under-18s. Under-18s are never asked for contact details (`under_18 = yes`); change
  `allowUnder18Contact` in site-info.js only if your lawyer approves (children's data needs a
  parent's consent under the NDPA).
- No NIN, bank details, card PIN, OTP or passwords are ever asked for.
- `source` comes from the link people arrived on: add `?source=instagram`, `?source=whatsapp`,
  `?source=tiktok` etc. to every link you post (or utm_source / utm_medium / utm_campaign). It's
  remembered from the first page they land on.
- **Ad mode and organic mode.** The survey switches by itself from the link people arrive on:
  - **Ad mode** (any link with `utm_medium=paid`, `paid_social`, `cpc`, `ppc`, `ads` or `display`, a Meta/Google/
    TikTok click ID, or `?mode=ad`): the first screen is "Get no TrustGap fee on your first deal" with
    first name, WhatsApp number and an 18+/contact tick box. That row goes straight to the **Early access**
    tab (`joined_via = survey (ad)`), so you have the lead even if they stop. They then answer the survey
    (no contact questions at the end; the Survey row has their name, number and `lead_id`, the matching
    Early access row's `submission_id`) or tap "Skip the survey, just give me my code".
  - **Organic mode** (everything else, or `?mode=organic`): as before, contact is optional at the end,
    with "Yes, send me my code" chosen by default and "No, submit anonymously" one tap away.
  - **Build every ad link like this** (one `utm_content` per ad, so you can compare ads):
    `https://trustgap.co/survey.html?utm_source=facebook&utm_medium=paid_social&utm_campaign=launch_nov&utm_content=video_scam_story`
    Use `utm_source=instagram` / `tiktok` / `google` as needed. In Meta Ads Manager you can put the part
    after `?` in **URL parameters** instead.
  - Every row records `mode` (ad or organic), `source`, `medium`, `campaign`, `ad` (utm_content), `term`,
    `click_from` (meta, google, tiktok… when the ad network added its click ID), `landing_page` and
    `referrer`. In the sheet, filter by `campaign` and `ad` and divide your ad spend by the number of
    rows to get the cost per lead for each ad.
  - GA4/Meta: `early_access_signup` (Meta **Lead**) fires as soon as an ad visitor signs up;
    `survey_ad_view`, `survey_ad_continue` and `survey_ad_skip` show where people drop off.
- `submission_id` is unique per response: if a slow connection ever sends one twice, delete the
  duplicate row.
- If the phone is offline, the response waits on the phone and is sent when it's back online.
- The webhook address is visible in the website's code, so someone could post junk to it. The forms
  have a hidden spam trap, and you can delete junk rows; if it becomes a problem, add a Make filter
  or move the forms behind the Worker.
- Survey answers are personal data: Make and Google act for TrustGap here. Keep the sheet private,
  share it only with the people who need it, and delete responses when the research is done.

### b. The launch switch

In `docs/assets/js/site-info.js`:

```js
launched: false,
launchDate: 'Monday, 23 November 2026',
```

- **`launched: false` (now):** the home page shows **Get early access** and **Take the 2-minute
  survey**, a "Launching Monday, 23 November 2026" badge, and a "Have you ever been scammed while
  shopping online?" section with buyer and seller survey links. The header button is **Get early
  access** and the menu shows **Take the survey**. Every "Start a protected deal" / seller sign-up
  button on the site is replaced by **Get early access**. The seller pages, deal links and admin
  still work (for your testing) if you go to them directly.
- **`launched: true` (launch day):** change that one word, upload site-info.js, and the deal buttons,
  "Seller login" and "Sell with payment secured" come back everywhere; the campaign section and
  early-access buttons disappear. The survey and early-access pages stay online at their addresses.

On the page, anything marked `class="when-live"` shows only after launch, and `class="when-prelaunch"`
only before. Use those classes if you add more buttons.

### c. The early-access code (EARLYGAP)

**What it gives:** 50% off the TrustGap fee on one deal. TrustGap only ever gives away its own fee:
payment processing and the courier are still paid in full, so a deal with the code never earns
TrustGap less than ₦0.

- **Sellers** enter it in **Early-access code** when creating a link. The live preview shows the
  reduced fee. The link's TrustGap fee is halved, whoever pays it (buyer, seller or both).
  Once per seller account. If that link expires or is cancelled unpaid, they can use it again.
- **Buyers** tap **Have an early-access code?** on step 1 of a link. Their share of the TrustGap fee is
  halved. The seller's payout
  doesn't change. Once per buyer phone number. If the seller pays the whole fee, or the link already
  has no fee, there's nothing for a buyer's code to remove, and they're told to keep it.
- The discount is part of the terms the buyer accepts, and shows on their tracking page.

**Settings** (Worker → Settings → Variables, all optional; defaults shown):

| Name | Default | Meaning |
|---|---|---|
| `PROMO_CODE` | `EARLYGAP` | The code (not case-sensitive). Set it to empty to switch the offer off. |
| `PROMO_ENDS` | `2027-02-28` | Last day it works (Lagos time). |
| `PROMO_MAX_USES` | `1000` | Total links + orders it can be used on, to cap what it can cost. |

If you change the code or the end date, change `earlyAccessCode` / `earlyAccessCodeEnds` in
site-info.js too (that's what the thank-you screens show).

It's one shared code, so it can be passed around. That's limited by once-per-seller and
once-per-phone, the end date and the cap, and the most it can cost is your fee on those deals.

### d. Launch-day steps

1. `launched: true` in site-info.js; upload.
2. Worker: `TEST_MODE = "false"` and the live provider settings (see the checklist below).
3. Check the home page, a real test deal (with and without the code), and the survey still saving.

## 11. Search engines and AI assistants (SEO and AEO)

Already built in:
- Every public page has a clear title and description, a canonical address, link-preview tags
  (WhatsApp, X, LinkedIn, with `docs/assets/images/og-image.png`) and structured data that tells
  Google, Bing and AI assistants what TrustGap is: the organisation, the service and fees, the FAQ
  answers, the how-it-works steps and the team (About page).
- `docs/robots.txt` welcomes search engines and AI crawlers (ChatGPT, Claude, Perplexity, Google)
  and keeps them out of the app pages; `docs/sitemap.xml` lists the public pages.
- `docs/llms.txt` is a plain-text briefing for AI assistants: what TrustGap is, fees, how disputes
  work, key pages. Update it when facts change (e.g. on launch day).
- App pages (pay, track, seller, admin, rider) are marked "don't index". They still carry
  link-preview tags, so a deal link shared on WhatsApp shows the TrustGap image with "Your TrustGap
  payment link". WhatsApp keeps a preview for each address it has already seen, so only links shared
  after this change show it.

**After editing a page's title, description, FAQ or team, run** `python3 tools/seo.py` from the repo
root. It refreshes the tags, structured data and sitemap (safe to run any number of times).

Do once, after the site is live on GitHub:
1. **Google Search Console** (search.google.com/search-console): add a *URL prefix* property for
   `https://trustgap.co/`, verify it (download the HTML verification file into `docs/` and
   upload it), then **Sitemaps → add `sitemap.xml`**.
2. **Bing Webmaster Tools** (bing.com/webmasters): sign in and **import from Google Search Console**.
   This matters for AI: ChatGPT's web search relies largely on Bing's index.
3. Test a page in Google's **Rich Results Test** (search.google.com/test/rich-results) to see the
   FAQ and organisation data recognised.
4. When TrustGap has Instagram, X, TikTok or LinkedIn pages, tell me (or add them to `ORG['sameAs']` in
   `tools/seo.py`) so search engines connect them to the site.

What makes AI assistants actually recommend TrustGap over time is other websites mentioning it:
press articles, business directories, blog posts, Nairaland threads, partner pages and reviews.
The site now makes it easy for them to understand TrustGap; mentions elsewhere make them trust it.

## 12. Team members, tasks and the manual

**Customer Relations Admin.** On Admin → Team, add the person with the role **Customer Relations
Admin** and their phone number (required: login codes and dispute alerts go to it). Only one can be
active. Already a team member? Use **Make Customer Relations Admin** on their row instead (same
account and history). **Delete** appears only for accounts that have never had a task; otherwise use **Turn off**. They log in at `team/index.html` with email + password, then a code texted to their phone,
and land on the admin pages with near-admin access (see the manual's "Customer Relations Admin"
section). Add a **Text** variable `ADMIN_ALERT_PHONE` with your own number so you get an SMS for
every new dispute and for every decision made by someone else. Optional: `TEAM_DISPUTE_CAP_NAIRA`
(default 200000), the largest order a customer relations member may decide.

- **Add a team member:** Admin → **Team** → *Add a team member*: name, email (their login), phone (for
  task SMS) and a temporary password of at least 10 characters. Tell them the password by phone or in
  person. They log in at `https://<your-site>/team/` and must choose their own password first.
- **Assign work:** *Assign a task* with a title, details, an optional order reference (lets them open
  that order, read only), a due date and priority. They get an SMS and email through Make (the
  event is `task_assigned`; add it to your Make scenario's SMS route if you filter by event).
- **Forgotten password / someone leaves:** *Reset password* (signs them out; they set a new one) or
  *Turn off* (signs them out and blocks login). Accounts are never deleted, so task history stays.
- **Deciding disputes while you're away:** assign a task with **Type: Decide a dispute** and the order
  reference (the order must have an open dispute). Until that task is done, the member can see the
  evidence and decide that one dispute with the same presets, checks and return rule as you. The
  decision moves money exactly like yours, shows "Decision by <name> (team)" on the order, and closes
  the task with the amounts in its notes.
- **What members can't do:** decide any other dispute, change orders, see bank or refund accounts,
  PINs, or orders their tasks aren't about. Admin pages refuse their login.
- **The manual** is at `/team/manual.html` (Admin → Manual). The page itself is public, but its text
  comes from the Worker only after login, so nobody else can read it. To change it, edit
  `worker/src/manual.js`, change `updated`, and redeploy the Worker.

### Photo evidence

- Buyers' problem photos and sellers' "returned item isn't right" photos use the **TrustGap camera**: the page
  opens the phone camera (the browser asks for camera permission once) and stamps each photo with the
  order number, time and a code signed by the Worker (valid 30 minutes). If the camera can't open,
  people can still choose a photo, but it's marked as not taken with the camera.
- On the order page, each evidence photo shows ✓ (stamped, checks out) or ⚠ warnings: chosen from the
  phone, no camera details, taken long before the report, a copy of a listing photo, or a photo already
  sent. Warnings help whoever decides; they don't block anything.
- Camera access only works on `https://` (GitHub Pages is) or `localhost`.

### Dispatch photos (seller, before the courier is booked)

- Before booking the pickup, the seller takes 2 photos (up to 3) of the item and its packaging with the
  TrustGap camera. They get the same ✓ / ⚠ checks as other evidence (a copy of a listing photo is flagged).
- Admin and team order pages show them under the packing note, so a "different item" or "damaged" report
  can be compared with what left the seller.
- Change the number with the Worker variable **`DISPATCH_PHOTOS`** (Cloudflare → Worker → Settings →
  Variables): `2` (default), `3`, or `0` to switch the requirement off. Not a secret.

### Dispute decision log

- Every dispute decision now records **what the evidence showed** (a fixed list, e.g. "Item matches the
  listing", "Item differs from the listing", "No usable evidence") and **whether a fixed rule could have made
  this decision** (yes / no). The free-text note stays as before. Decisions made before this change show
  "(not recorded)".
- **Admin → Orders → Dispute decision log**: a table grouped by report reason and finding, showing the usual
  outcome and how consistent it was. A group is marked as a possible rule once it has at least 20 decisions
  with the same outcome 95% of the time. This is a suggestion only: nothing is decided automatically, and
  turning a pattern into a rule changes the published dispute rules, so the lawyer checks it first.
- **Download CSV** there (admin and Customer Relations Admin) for a spreadsheet of every decision: reason,
  evidence counts, finding, fault, outcome, amounts, hours to decide and who decided.
- Database change: migration `0046` (added automatically when the Worker starts).

## 12b. Admin CRM

**Admin → CRM** (the admin and the Customer Relations Admin):
- **Overview**: contacts, new this week, people who agreed to news and offers, sales in the last 30 days,
  follow-ups due, sellers by stage, recent activity.
- **Contacts**: one entry per person across sellers, buyers and newsletter subscribers (matched by phone,
  or email). Search and filter by type, stage, tag, consent and open follow-ups.
- **A contact**: their details, tags and a timeline of links, sales, purchases, disputes, every SMS and
  email sent, notes and follow-ups. Add a note, a follow-up (for you, or a team member, who gets the
  usual task SMS), or send an email.
- **Seller pipeline**: Signed up → Verified → First link → First sale → Active → Dormant (sold before, no
  paid order in 30 days), worked out from what each seller has done.
- **Group email** (admin only, from Contacts): to the people matching the filters who agreed to news and
  offers, each with their own opt-out link, sent in batches. Opting out stops offers for that person
  in every role (seller, buyer, subscriber).
- **Possible duplicates** (Overview, and on the contact's page): two early-access entries with the same
  name where one gave a phone and the other only an email. **Merge** keeps the older entry and adds the
  other's phone or email, role, invites and opt-out to it; notes, tags and follow-ups move across. The
  newer entry's invite code keeps working and counts for the kept one. Entries with two different phone
  numbers (or two different emails) are never merged. The Google Sheet isn't changed: delete the extra
  row there by hand if you want.
- **Import from the Google Sheet** (admin, CRM overview): download the **Survey** or **Early access**
  tab as CSV (File → Download → Comma-separated values) and choose it. **Check the file** shows what
  would happen; **Import** adds them. Only rows where the person asked to be contacted are added
  (`early_access = yes` on the Survey tab, `consent = yes` on the Early access tab) with a phone or
  email. People already on the list are skipped (a missing phone or email is filled in), so importing
  the same tab again is safe. Nobody is messaged by the import, and the `invite_code` from the sheet is
  kept so codes already sent out keep working. People imported with an email join the email sequence.
- **SMS or email to the early-access list** (Admin → Announcements): choose **Early-access list:
  sellers (and “both”)** or **Early-access list: buyers (and everyone else)**. Each person is in one group
  only, so send each group its own message and put the right link in the SMS text (e.g.
  `trustgap.co/sell.html` for sellers, `trustgap.co/buy.html` for buyers). People who opted out, or who
  already sell on TrustGap or have paid for an order, are left out. Every text and email to the list
  has a stop link, and texts go on KudiSMS's promotional route (numbers on Do-Not-Disturb don't get
  them). The preview shows the count and the KudiSMS cost; send yourself a test first.
  Texts go out 20 at a time: the first batch at once, then the next one every 5 minutes (400 people
  take about 1 hour 40 minutes). This needs the 5-minute cron trigger (section 1e). If the "waiting"
  number under **Sent** doesn't go down, check Cloudflare → Worker → Settings → Trigger events, and use
  **Send waiting texts now** meanwhile (20 per tap). Raise `ANNOUNCE_PER_RUN` (e.g. 40) on a paid plan. Keep the content
  to early access and the launch: that's what they agreed to.
- **Email sequence** (CRM → Email sequence): up to 12 emails that go by themselves to the early-access
  list, one after another. For each email: subject, message, days to wait (email 1: after they join;
  later ones: after the previous email), who gets it (everyone, sellers, or buyers; "both" gets either)
  and an on/off switch. Fill-ins: `{first_name}`, `{invite_link}`, `{early_access_code}`. **Send me a
  test** sends it to you with a sample name. Only the admin edits; the CR Admin can view.
  - It stops for a person when they sign up as a seller or pay for an order (matched by phone or
    email), opt out (link in every email), or the team taps **Stop sequence** on their contact page.
  - It only reaches people with an email: WhatsApp-only members get nothing from it.
  - Sends between 8am and 8pm Lagos time, at most **80 a day** (Resend's free plan is 100 a day, shared
    with every other email). Change it with the `EA_SEQUENCE_DAILY_LIMIT` variable (Cloudflare →
    Worker → Settings → Variables). Anyone left over gets theirs the next day.
  - People agreed to hear about early access and the launch only: keep the emails to that.
  - Needs migration `0048_early_access_merge_and_sequence.sql` (the Worker applies it by itself).

## 12c. Templates, duplicates and the inspection window (sellers)

- **Templates** (`seller/templates.html`, and "Save as template" on any link): the item, photos, price,
  pickup, who pays what and the timings, never the buyer's details. **Use** opens the new-link form filled
  in; each use is a new link with its own reference; editing a template changes only later links.
- **Duplicate for another buyer** on any link's page: a copy with the photos, buyer address empty; the
  original isn't changed.
- **Inspection window**: the seller chooses 12 hours, 24 hours (default, `INSPECTION_HOURS`), 2 days or
  3 days. Order pages show the expected release in Lagos time; a report shows "held for review".


## 12d. The “Ask TrustGap” assistant (AI chat bubble)

A chat bubble on the public pages, payment links, order pages and seller pages (never admin, team or
rider pages). It answers questions about TrustGap, checks pasted chats and deals for scam signs (with a
🔴 / 🟠 / 🟢 verdict, like the safety check), and can give buyers a ready message asking the seller for a
TrustGap link. It runs on **Claude Haiku 5.5** (Anthropic), about ₦1 an answer.

**How it is kept safe:** it has no access to the database, orders, payments, logins or settings, and no
tools: it only sees public TrustGap information (`worker/src/assistant/knowledge.js`), the conversation
and, on a payment link, that deal's numbers (never text the seller wrote). Phone and account numbers,
emails and links are masked on the person's phone before anything is sent, and again on the server.
Its answers are plain text; the only links it can show are a fixed set of buttons.

**Switch it on**
1. Create an account at console.anthropic.com, add a payment card and some credit, and **set a monthly
   spend limit** (Settings → Limits), e.g. $20 to start.
2. Create an API key there, and in Cloudflare add it as the **Secret** `ANTHROPIC_API_KEY`. Deploy.
   The bubble appears on the site once the Worker has the key.

Optional: `ASSISTANT_DAILY_LIMIT` (default 1500 messages a day for the whole site; each connection is
also limited to 20 an hour), `ASSISTANT_MODEL` (default `claude-haiku-5-5`), `ASSISTANT = off` to hide it.
To change what it knows (fees, dates, rules), edit `worker/src/assistant/knowledge.js`.

Admin → CRM shows what people ask (masked), kept 90 days. **Privacy policy:** add a line that chat
messages are processed by TrustGap's AI provider (Anthropic) to answer them; ask your lawyer to approve it.

## 13. Security protections (built in)

- **Where the test bar shows:** only on the deal pages (payment, tracking, rider, seller, admin, team). The
  public site (home, survey, early access, policies) never shows it, so you can keep `TEST_MODE = "true"`
  and test deals while promoting the survey.
- **Test simulators only in test mode:** with `TEST_MODE = "false"`, the payment simulator
  (`PAYMENT_PROVIDER = mock`) and the NIN simulator (`IDENTITY_PROVIDER = mock`) refuse every action and
  the test checkout pages return "not found", so a pretend payment can never look real. To test end to
  end: `TEST_MODE = "true"` with `mock` (simulated), or with `flutterwave` and your **test** key
  (Flutterwave's sandbox). Real money: `TEST_MODE = "false"`, `flutterwave`, live key, `ALLOW_LIVE_PAYMENTS = "true"`.
- **Rate limits** per connection (codes, logins, payments, reports, survey) and a daily cap on login-code
  SMS across everyone: `OTP_DAILY_LIMIT` (default 300). Login and sign-up give the same reply whether
  or not a number has an account. The flood guard (below) sits in front of these.
- **Why the per-connection limits are high:** MTN, Airtel, Glo and 9mobile put thousands of phones
  behind the same internet address, so a low limit per address would block real people on launch day.
  The address limits only stop floods (for example 120 login codes an hour, 200 checkouts in 10
  minutes from one address). The real protection is per person: a few codes per phone number, a few
  tries per code, 3 ID checks per phone a day, and the daily SMS cap. On IPv6, one phone gets a whole
  block of addresses, so the limit counts the block, not the single address.
- **Browser protections** in every page (GitHub Pages can't send headers): a Content Security Policy
  (scripts only from the site, Google Analytics and the Meta Pixel), no referrer from private pages, and
  a frame guard. **Run `python3 tools/security.py` after adding a page or changing `API_URL`.** The
  Worker's own responses send `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` and a strict
  policy. For full HTTP headers on the website, serve it through Cloudflare (Pages or a proxy).
- **Names that look like TrustGap:** a business name containing “TrustGap” (in any spelling, e.g.
  “Trust-Gap”, “TRU5TGAP”) or staff words such as “support”, “customer care”, “help desk”, “admin” or
  “refund desk” is refused at sign-up. Accounts made before this aren't changed: search Admin →
  Sellers for such names once.
- **Badge:** Trusted seller and Top seller count completed orders of ₦2,000 or more from different
  buyers (by verified identity, else phone number), never the seller's own. The record shown to
  buyers still counts every completed order.
- **Security alerts to sellers:** a text or email and a note under the bell when their payout account is
  changed, or when their account is logged in on a phone or browser it hasn't seen before (the
  website keeps a random ID for each device, stored hashed). Their first login after this update only
  records the device.
- **“Verify you are human” (Cloudflare Turnstile)** before a login code is texted, a buyer request is
  created, a payment starts and the assistant's first message, once `TURNSTILE_SECRET_KEY` is set
  (see “Turnstile and the flood guard” below).
- **Flood guard:** Cloudflare's rate limiting bindings turn a flood from one connection away before the
  database is touched (see below). Webhooks are never limited.
- **`security.txt`** at `/.well-known/security.txt` tells researchers how to report a problem privately.

## 14. Going live checklist

- [ ] EscrowPay live account approved (KYB, signed API Services Agreement); fee payer set to **business**;
      **automatic payouts switched on**; written permission to name EscrowPay and Rubies MFB on the site
- [ ] `PAYMENT_PROVIDER = escrowpay`, live key, `ESCROWPAY_WEBHOOK_SECRET`, webhook URL set; `ALLOW_LIVE_PAYMENTS = true`
- [ ] Resend domain verified; `RESEND_API_KEY` and `EMAIL_FROM` set; a test email received
- [x] Lawyer approved the policy pages in `docs/legal/` (`policiesApproved: true`)
- [ ] Company details filled in `site-info.js` (no yellow `[placeholders]` left anywhere on the site)
- [ ] EscrowPay and Fez approve how they're named before setting `partnerNamesApproved: true`
- [ ] Photos added to `docs/assets/images/`
- [ ] GA4 and Meta Pixel IDs set; events checked with `?debug_tracking=1`; lawyer confirms
      whether analytics may be on by default (`requireConsent`)
- [ ] `LEADS_WEBHOOK_URL` secret set (a new Make webhook; the old public one deleted); a test survey and early-access row arrive in the sheet
- [ ] Admin → Orders → **Settings check** shows no ⚠ warnings (payments not on `mock`, identity checks live (EscrowPay does them once `PAYMENT_PROVIDER = escrowpay`), long `APP_SECRET` and `ADMIN_PASSWORD`, https addresses)
- [ ] `docs/.well-known/security.txt` and `docs/security.txt`: `[SECURITY EMAIL]` replaced with a mailbox you check
- [ ] `launched: true` in site-info.js on launch day
- [ ] Merchant agreement checked: reserves, chargebacks, prohibited items, whether the 2% is capped
- [ ] (Flutterwave only) Monnify wallet funded for NIN checks (₦60 each)
- [ ] `TEST_MODE = "false"` (stops showing login codes on screen and the test banner)
- [ ] Real `APP_SECRET` and `ADMIN_PASSWORD` set as secrets, with a backup copy of `APP_SECRET`
- [ ] KudiSMS sender ID approved, transactional route working, a real code received on a DND number
- [ ] Fez live keys set, webhook registered, Fez wallet funded, and a test parcel delivered end to end
- [ ] Turn on D1 Time Travel / regular exports for backups
- [ ] Consider Workers Paid ($5/month) once volume grows. The free plan allows 10ms CPU per request

## Local development

```bash
cd worker
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run dev                                   # API on http://localhost:8787
# in another terminal:
cd docs && python3 -m http.server 8080        # site on http://localhost:8080
npm test                                      # (in worker/) 79 tests, no Cloudflare account needed
```

Admin locally: http://localhost:8080/admin/ with the password from `.dev.vars`.
Analytics locally: add `?debug_tracking=1` to see every event in the browser console (no IDs needed).

## Google reviews

**"Leave a review" links work straight away.** They appear:
- on the home page;
- on the buyer's and seller's order pages once a deal is complete;
- in the "order complete" and "payment released" SMS and email.

The link is set in two places, which must match:
- the Worker's `GOOGLE_REVIEW_URL` (default `https://g.page/r/CdA_kBeEHhQSECE/review`);
- `googleReviewUrl` in `docs/assets/js/site-info.js`.

**To show your rating and recent reviews on the home page:**

1. In Google Cloud Console, create a project and turn on billing. Check the current Places API
   pricing first: the reviews field is billed at a higher tier. Set a budget alert.
2. Enable **Places API (New)** for the project.
3. Create an API key. Restrict it to **Places API (New)** only. Don't add a website restriction:
   the Worker calls Google from the server, not from a browser.
4. Find your Place ID with Google's Place ID Finder: search for your business name exactly as it
   appears on your Business Profile.
5. In Cloudflare → Worker → Settings → Variables:
   - add the **Secret** `GOOGLE_PLACES_API_KEY`;
   - add the variable `GOOGLE_PLACE_ID`.
   Deploy.

**Optional:** `GOOGLE_REVIEWS_CACHE_MINUTES` (default 60) sets how long Cloudflare keeps Google's
answer, so each home-page visit doesn't cost an API call. `0` asks Google every time.

**How the reviews are handled:**
- Reviews are never saved in the database.
- They are shown as Google returns them (up to 5), with the reviewer's name and link and
  "Reviews from Google".
- If Google is unreachable or the key is wrong, the home page shows just the "Leave a review" button.

## Early-access invites

Everyone who joins early access gets an invite link (`early-access.html?ref=CODE`). This needs no
setup. For each friend who joins with the link and then verifies their phone on TrustGap after
launch (a seller account or a paid order), the inviter earns:
- as a seller: one half-fee deal, up to `EA_INVITE_SELLER_CAP` (default 5);
- as a buyer: one more use of the early-access code, up to `EA_INVITE_BUYER_CAP` (default 3).

The Google Sheet gets two new columns: `invite_code` and `invited_by`. Add them in the Make
scenario if it maps columns one by one.

## Invite-only soft launch

Before the public launch, set the Worker variable `SOFT_LAUNCH` to `on`. Then:
- **Seller sign-up is closed** except for early-access members you let in.
- **Existing sellers** can still log in.
- **Buyers** can pay any seller's link.

To let someone in, open CRM → Contacts → type *Early access* → the person → **Let in before
launch**. They get an SMS (and an email) with the sign-up link. They must sign up with the same
phone number they joined the list with.

At the public launch, delete `SOFT_LAUNCH` (or set it to `off`) and set `launched: true` in
`docs/assets/js/site-info.js`.

**Early-access emails:**
- Everyone who joins the list with an email gets the founder's welcome email automatically.
- To follow up, use CRM → Contacts → type *Early access*. Email one person, or use "Email this
  group" to email everyone on the list who hasn't opted out.

## Buyer requests (buyer starts the deal)

Off until you set the Worker variable `BUYER_REQUESTS` to `on`. Then:
- The buyer opens `request.html` (also linked from the buyers page), enters the item, the price they
  agreed, the delivery address, their refund account and their ID. **EscrowPay checks their
  identity at this point**, before any link is made (with `BUYER_VERIFICATION = true`).
- They get two links by SMS: one to send to the seller, and a private one to follow the request.
- The seller opens the link, logs in (or signs up, even during the soft launch) and fills in the
  item. The buyer's address is already on it and can't be changed.
- The buyer gets an SMS with the pay link. Only the buyer who started the request can pay it,
  and they aren't asked for their ID again.
- A request stays open for 72 hours. A buyer can have up to 5 open requests.

Before switching it on, ask the lawyer to add a clause about buyer-started deals to the Terms and
the Buyer Terms.

## Partners (NaWho and others)

Marketplaces and communities that send TrustGap sellers and buyers. Phase 1 is links only: the partner
never holds money, checks identities or sees anyone's details, and never names EscrowPay (EscrowPay
agreement, clause 11.4). On the partner's site the wording is "Protected by TrustGap".

**Admin → Partners** lists each partner with its sellers, paid orders, money handled, disputes and the
commission earned. NaWho is already set up (10% of the TrustGap fee, 12 months, new sellers start at
₦200,000). Open a partner to copy its links and change its settings.

The links to give the partner:

1. **Seller sign-up:** `https://trustgap.co/seller/signup.html?partner=nawho`. The account is tagged
   with the partner and starts on its lower deal limit. Sellers verify on TrustGap as usual.
2. **"Buy safely with TrustGap" on a listing:**
   `https://trustgap.co/request.html?to=SELLER-HANDLE&item=ITEM&price=PRICE&source=nawho`. The partner
   fills in the seller's TrustGap handle, the item and the price (URL-encoded); the buyer can change
   them. It needs Buyer requests on (`BUYER_REQUESTS = on`).
3. **"Protected by TrustGap" on a seller:** a link to their trust profile, `https://trustgap.co/s/SELLER-HANDLE`.

**Sign-ups open:** while TrustGap is invite-only (`SOFT_LAUNCH = on`), the partner's sign-up link lets
sellers in only after you tick "Sign-ups open" on its page. Leave it off until the agreement is signed.

**Commission:** the partner's percentage of the fee TrustGap actually received (after any discount), on
its sellers' completed deals with no dispute, for the set months after each seller joined. The page
shows it by month; pay it from there. **Deal limits:** raise a partner seller's limit on Admin → Sellers
after a few clean deals ("Change deal limit"). "Set partner" tags a seller who joined some other way.

## Seller photos, trust profiles and receipts

Both are off until launch. The database tables come with the Worker update (migrations 0039 and
0040, and 0041 and 0042 for profiles and buyer receipts, run by themselves), so nothing changes for anyone until you switch them on.

**Seller profile photo or logo** (Worker variable `SELLER_PHOTOS` = `on`):
- Sellers add a photo or logo in Settings. The website crops it square and shrinks it; the Worker
  takes JPEG only and removes the hidden details (camera, GPS location) before saving it.
- Every new photo waits for the team. Admin → Sellers → **Profile photos to check**: Approve, or
  pick a reason to decline. The seller gets a notification either way. Admin and CR Admin can
  review. A seller can change their photo up to 5 times a day.
- Buyers see the photo on the payment link, always next to the seller's verified name and badge.
  Until it's approved they see the seller's initial.

**Status receipts** (Worker variable `STATUS_RECEIPTS` = `on`):
- On a completed order, once the seller's payout has been sent, the seller's order page offers
  **Share a receipt on your Status**. They word the item (no phone numbers, handles or links) and
  choose whether to show the price. Orders that had a dispute never get a receipt.
- The picture (1080 × 1920) is drawn by the website from TrustGap's records: seller name, badge,
  photo, "Paid through TrustGap", the item, state, date, a code like TG-ABCDE-FGHJK and a QR code.
  No buyer details.
- Anyone can check a code at `trustgap.co/receipt.html`. The link checker also recognises receipt
  links. If the order is later refunded, the check page says so.

**Trust profiles** (Worker variable `TRUST_PROFILES` = `on`):
- In Settings, a verified seller picks a name and gets a public page at `trustgap.co/s/<name>`:
  approved photo, verified name (for a business, its CAC name), badge, record and their last 6
  receipts. No phone number or bank details. It always says "Only pay me through a trustgap.co
  link."
- Names are 3 to 30 letters or numbers. Names that could pass for TrustGap ("trustgap", "official",
  "support", "verify"…) and phone numbers are refused. A seller can change it 3 times a day; a
  suspended seller's page says it's paused.
- Payment links show "See <seller>'s trust profile", and the link checker recognises profile links.
- The `/s/<name>` address works through Cloudflare Pages' `_redirects` file, which
  `tools/cloudflare_pages.py` now writes into the Pages folder. `profile.html?u=<name>` also works.

**Buyer receipts** (Worker variable `BUYER_RECEIPTS` = `on`):
- On a completed order with no dispute, the buyer's tracking page offers "Share your receipt on your
  Status": "I bought this safely with TrustGap", the item, the seller's name and badge, the month,
  a code and a QR code.
- Price and delivery state are off unless the buyer turns them on. Only the month is shown.
- The item photo is the seller's listing photo, or the buyer's own photo (it never leaves their
  phone), or none. Sellers can stop buyers using their listing photo in Settings → Buyer receipts.
- No buyer receipt when the buyer's name or phone number matches the seller's.
- The check page shows "Bought by a verified buyer" and nothing else about the buyer.

**“Buy from …” on trust profiles** (needs `TRUST_PROFILES` and `BUYER_REQUESTS` both `on`):
- The main button on a seller's profile opens a buyer request addressed to that seller
  (`request.html?to=<name>`). The buyer enters the item, the agreed price and their details, and
  verifies once. TrustGap texts the seller the link and puts it under their bell. Only that seller can
  fill it in; the buyer can also send the link themselves.
- With buyer requests off, the profile tells buyers to ask the seller for a payment link instead.

**Checking a receipt code:** the Check a link page has a “Link / Receipt code” switch
(`link-check.html#receipt`), and a code typed or pasted without a link is checked as a receipt.
The switch shows while `STATUS_RECEIPTS` or `BUYER_RECEIPTS` is on. QR codes still open `receipt.html`.

**Logo in emails and link previews:** emails show the shield from
`docs/assets/images/brand/email-shield.png` (so the website must be live for it to load). The link
preview picture is `docs/assets/images/og-image.png`; after changing it, raise the `?v=` number in
`tools/seo.py` and run it, because WhatsApp keeps old previews by address.

Before switching any of these on, ask the lawyer to add seller profile photos, trust profiles and
public receipts (seller and buyer) to the Privacy Policy, the Seller Terms and the Buyer Terms.

## Photos in Cloudflare R2 (optional, recommended before launch)

Item photos, dispute evidence, template photos and seller photos are kept in the D1 database by
default. D1's free plan holds 5 GB, and photos fill it fastest. Cloudflare R2 holds 10 GB free and
doesn't count against the database, so the database stays small and fast.

1. In the Cloudflare dashboard, open **R2 Object Storage**. If asked, add a payment card (the free
   tier is 10 GB storage and millions of reads a month; you're only charged above it).
2. **Create bucket**, name it `trustgap-photos`, location Automatic. Leave public access **off**:
   photos are served only through the Worker, which checks who may see them.
3. Open the Worker (`trustgap-api`) → **Settings → Bindings → Add → R2 bucket**. Variable name
   `PHOTOS`, bucket `trustgap-photos`. Save and deploy.
   (If you deploy with Wrangler, remove the `#` from the `[[r2_buckets]]` lines in `worker/wrangler.toml` instead.)
4. That's all. Every 5 minutes the Worker moves up to 10 photos of each kind from the database into
   the bucket, so older photos move over by themselves. New photos are saved in the database first and
   moved at the next run. Pages show them the same either way.
5. A photo is removed from the bucket only when nothing uses it any more (for example after a template
   is deleted, or when the retention clean-up removes old photos).

Without the `PHOTOS` binding nothing changes: photos stay in the database. Don't delete the bucket or
remove the binding once photos have moved, or those photos will stop showing.

## Turnstile and the flood guard (bot protection)

**Cloudflare Turnstile** is the “Verify you are human” check. Most people never see it; Cloudflare
asks for a tap only when it isn't sure. It guards the actions bots abuse: texting a login or sign-up
code, creating a buyer request, starting a payment (with the buyer's ID check) and the assistant's
first message (the rest of that chat gets a 30-minute pass).

1. Cloudflare dashboard → **Turnstile** → your widget. Under **Hostnames**, list `trustgap.co`,
   `www.trustgap.co`, `trustgap.pages.dev` and `trustgap-co.github.io` (and `localhost` to test).
   Widget mode **Managed**.
2. The **site key** is public and is already in `worker/wrangler.toml` as `TURNSTILE_SITE_KEY`
   (`0x4AAAAAAGrN6twgja8scFgY`). Dashboard deploys: add it under **Settings → Variables and Secrets**
   as **Text** `TURNSTILE_SITE_KEY`.
3. Copy the widget's **secret key** and add it in the Worker under **Settings → Variables and
   Secrets** as type **Secret**, named `TURNSTILE_SECRET_KEY`. Never put it in GitHub or a chat.
4. That's it: once both are set, `/api/config` publishes the site key and the website shows the
   check. To switch it off, delete `TURNSTILE_SECRET_KEY`.

If Cloudflare's checker can't be reached, the Worker lets people through (and logs it) rather than
lock everyone out; the rate limits still apply. A visitor whose browser blocks
`challenges.cloudflare.com` sees “The security check couldn't load”.

**The flood guard** uses the Workers rate limiting binding (`[[ratelimits]]` in `wrangler.toml`):
per connection, at most 60 POSTs every 10 seconds and 600 requests a minute, counted in memory at
each Cloudflare location, so a flood is refused before D1 is read or written and can't use up the
free plan's daily database writes. It replaces the WAF rate-limiting rule: that rule only covers
traffic through a zone, and it isn't needed now. The limits are high on purpose (many phones share one
mobile-network address). The D1 limits per action stay behind it.

The dashboard can't add a rate limiting binding, so it only comes with a terminal deploy: from
`worker/`, `npm install`, `npx wrangler login`, then `npx wrangler deploy`. `wrangler.toml` has
`keep_vars = true`, so the variables you set in the dashboard stay as they are (secrets too). Later
updates can go back to pasting `worker.js` in the dashboard; check under **Settings → Bindings**
that nothing was removed. Without the binding the Worker simply skips the flood guard.

## Ad landing pages (buy.html and sell.html)

Two pages for cold traffic from ads, each with one goal: joining the early-access list.

The form on these two pages is the short version: role, first name, one box for a WhatsApp
number or an email, an "I am 18 or older" box and the contact permission. In the Google Sheet
these rows have an empty State column, and Age range reads `18+ (confirmed)`. The full form on
`early-access.html` is unchanged. Match the ad headline to the page's hero, for example
"Paid and received nothing?" for buyers or "Stop chasing payment" for sellers.
`buy.html` is for buyers ("paid and received nothing", "item not as described", "seller
disappeared", "safe WhatsApp shopping"); `sell.html` is for sellers ("secure payment before
dispatch", "stop chasing payment", "pay-on-delivery refusal"). They are not in the menu. The only
links to them are "See the real problem" on `buyers.html` and `sellers.html`.

- **Launch switch:** with `launched: true` in `docs/assets/js/site-info.js`, the pages switch by
  themselves like the rest of the site: on `sell.html` every button becomes "Create a free seller
  account" (seller sign-up); on `buy.html` it becomes "Start a protected deal" (a buyer request, when
  `BUYER_REQUESTS` is on) or "Check a link before you pay". The early-access form and the launch-date
  offer are replaced by a sign-up section (`#start`). Nothing to edit in the pages.
- Every "Get early access" button scrolls to the form on the same page (`#join`), with Buy or Sell
  already chosen. On phones a bar keeps the button on screen until the form is in view. No chat
  bubble and no test bar, so nothing competes with the form.
- Sign-ups go to the same early-access list as `early-access.html`, marked `joined_via` = "buy
  landing page" or "sell landing page", with the ad's UTM tags (`landing_page` = buy.html / sell.html).
- Tag every ad link so buyer and seller campaigns can be compared, for example
  `https://trustgap.co/buy.html?utm_source=facebook&utm_medium=paid_social&utm_campaign=buyers_dec&utm_content=paid_nothing`
  and `https://trustgap.co/sell.html?utm_source=instagram&utm_medium=paid_social&utm_campaign=sellers_dec&utm_content=chasing_payment`.
  Meta adds `fbclid` by itself.
- Events: `lp_view`, `lp_cta_click` (with the button's position), `lp_how_click`, then
  `early_access_signup` (Meta Pixel **Lead**) with `via` = `lp_buy` or `lp_sell`.
- Change the copy in the two HTML files, then run `python3 tools/seo.py` and
  `python3 tools/security.py`. Keep the survey numbers and sources in step with the survey report.

## Every Worker setting (complete reference)

Every setting the Worker reads, checked against the code on 25 Dec 2026. Set them in Cloudflare →
Workers & Pages → **trustgap-api** → Settings → **Variables and Secrets**.

- **Text**: a plain variable. Safe to see.
- **Secret**: choose the type **Secret**. Never put these in GitHub, in `wrangler.toml` or in a chat.
- **Binding**: not a variable. Added under Settings → **Bindings** (or in `wrangler.toml`).

Leave a setting out to use its default. A value you type always wins over the default, so delete a
variable rather than leaving an old number in it. The box at the top of **Admin → Orders** warns about most mistakes.
"TrustGap now" is the value for the live set-up (EscrowPay, your own riders, KudiSMS, Resend).

### Bindings

| Name | Type | What it is |
|---|---|---|
| `DB` | Binding (D1) | The database `trustgap`. Required. |
| `FLOOD_POST`, `FLOOD_ANY` | Binding (rate limit) | The flood guard: 60 form sends per 10 seconds and 600 requests a minute per visitor. In `wrangler.toml`; see "Turnstile and the flood guard". |
| `PHOTOS` | Binding (R2) | Optional. Stores photos in R2 instead of the database. See "Photos in Cloudflare R2". |
| Cron trigger `*/5 * * * *` | Trigger | Runs the timers every 5 minutes (payouts, reminders, expiries). Required. |

### Core (required)

| Name | Type | Default | TrustGap now | What it does |
|---|---|---|---|---|
| `TEST_MODE` | Text | `true` | `false` | `true` shows the test banner and lets simulators run. `false` is live. |
| `APP_SECRET` | Secret | none (required when live) | set | Signs logins, links and fingerprints. A long random string. Never change it once live: every link and login stops working. |
| `ADMIN_PASSWORD` | Secret | `admin` in test mode only | set | The admin login password. |
| `ADMIN_RECOVERY_CODE` | Secret | none | set | At least 12 characters, kept offline. Lets you into admin if the SMS code can't reach you. |
| `ADMIN_ALERT_PHONE` | Text | none | your phone | Gets the admin login code and staff alerts: disputes, wrong transfer amounts, rider links, partner problems, ID help. |
| `SITE_URL` | Text | `http://localhost:8080` | `https://trustgap.co` | The website's address, used in every link sent. |
| `API_URL` | Text | `http://localhost:8787` | `https://api.trustgap.co` | The Worker's address, used for webhooks and return links. |
| `ALLOWED_ORIGINS` | Text | none | `https://trustgap.co,https://www.trustgap.co,https://trustgap.pages.dev,https://trustgap-co.github.io` | Websites allowed to call the Worker, separated by commas. |

### Partners: which company does what

| Name | Type | Default | TrustGap now | What it does |
|---|---|---|---|---|
| `PAYMENT_PROVIDER` | Text | `mock` | `escrowpay` | `escrowpay`, `flutterwave`, `payluk` or `mock` (the simulator). |
| `LOGISTICS_PROVIDER` | Text | `manual` | `manual` | `manual` (your own riders, with rider links) or `fez`. |
| `IDENTITY_PROVIDER` | Text | `mock` | (ignored) | `monnify` or `mock`. Ignored with EscrowPay, which checks IDs itself. |
| `SMS_PROVIDER` | Text | KudiSMS when its key is set | unset | `make` sends SMS through Make.com even when `KUDISMS_API_KEY` is set. |
| `ALLOW_LIVE_PAYMENTS` | Text | unset | unset | Flutterwave and Payluk only: must be `true` before a live key can take real money. EscrowPay doesn't use it. |

### EscrowPay (payments and ID checks), section 6

| Name | Type | Default | What it does |
|---|---|---|---|
| `ESCROWPAY_API_KEY` | Secret | none | `sk_live_…` (live) or `sk_test_…` (sandbox). Never the `pk_…` key. |
| `ESCROWPAY_WEBHOOK_SECRET` | Secret | none | The signing secret for `https://api.trustgap.co/webhooks/escrowpay`. |
| `ESCROWPAY_WEBHOOK_SECRET_PREVIOUS` | Secret | none | The old secret while you rotate it, so no webhook is lost. Delete it afterwards. |
| `ESCROWPAY_COMMISSION` | Text | on | `off` stops TrustGap's share being taken as marketplace commission at each release (it then stays held). Leave it unset. |
| `ESCROWPAY_BANK_NAME` | Text | `Rubies MFB` | The bank name shown with pay-in account numbers if EscrowPay doesn't send one. |
| `ESCROWPAY_API_BASE` | Text | EscrowPay's API | Only to point at a different EscrowPay address. Leave unset. |
| `ID_ATTEMPTS` | Text | `2` | Tries per ID type for sellers (NIN, BVN, CAC), as EscrowPay advises. Then the team gets a task. |
| `ID_CHECK_FEE_NAIRA` | Text | `80` | What one NIN/BVN check costs, for the ledger. |
| `BUYER_VERIFICATION` | Text | on with EscrowPay | `true` tries buyer ID checks with the simulator in test mode. EscrowPay always requires them. |
| `REQUIRE_SELLER_ID` | Text | `true` | Sellers must verify their ID before making links. Always on with EscrowPay. |

### Fees, limits and money rules

| Name | Type | Default | What it does |
|---|---|---|---|
| `FEE_PERCENT` | Text | `4` | The TrustGap fee, as a percentage of the item price. |
| `FEE_MIN_NAIRA` | Text | `1000` | The smallest fee. |
| `FEE_CAP_NAIRA` | Text | `50000` | The largest fee (`0` = no cap). |
| `FEE_TIER_NAIRA`, `FEE_PERCENT_ABOVE` | Text | unset | A lower rate above a price, e.g. `200000` and `2`. Unset: one rate for all. |
| `MAX_DEAL_NAIRA` | Text | `3000000` | The largest item price a seller can set themselves. The admin can raise it per seller. |
| `TRANSACTION_LIMIT_NAIRA` | Text | EscrowPay's: ₦3,000,000 | The most a buyer can pay in one order. Set it when EscrowPay raises your tier (`0` = none). |
| `MIN_PRICE_DELIVERY_MULTIPLE` | Text | `2` | The item price must be at least this many times the delivery fee (`0` = off). |
| `DISPUTE_FEE_NAIRA` | Text | `15000` | The largest dispute fee, paid by whoever is at fault (`0` = off). |
| `DISPUTE_FEE_PERCENT` | Text | `4` | Dispute fee as a percentage of the item price. |
| `DISPUTE_FEE_MIN_NAIRA` | Text | `1000` | The smallest dispute fee. |
| `REFUND_FEE_NAIRA` | Text | `40` | Taken off a refund up to ₦50,000 (the payout charge). |
| `REFUND_FEE_LARGE_NAIRA` | Text | `70` | Taken off a refund above ₦50,000. |
| `SETTLEMENT_HOURS` | Text | `0` with EscrowPay | Hours a payout waits after payment. Leave unset. |
| `TEAM_DISPUTE_CAP_NAIRA` | Text | `200000` | Customer relations members decide disputes only up to this order size. |

### Delivery

| Name | Type | Default | What it does |
|---|---|---|---|
| `DELIVERY_SAME_STATE_NAIRA` | Text | `3000` | Your own riders: what a delivery in the same state costs you. |
| `DELIVERY_OTHER_STATE_NAIRA` | Text | `6000` | Your own riders: what a delivery to another state costs you. |
| `DELIVERY_VAT_PERCENT` | Text | `7.5` | VAT added to your riders' price. |
| `DELIVERY_MARGIN_PERCENT` | Text | `15` | TrustGap's margin on top of the courier's cost. |
| `DELIVERY_MARGIN_MIN_NAIRA` | Text | `500` | The smallest margin. |
| `DELIVERY_MARGIN_CAP_NAIRA` | Text | `2000` | The largest margin. |
| `DISPATCH_PHOTOS` | Text | `2` | Photos the seller must take before booking pickup (`0` to `3`). |
| `DELIVERY_OVERDUE_DAYS` | Text | `7` | Days after dispatch before an unconfirmed delivery goes to the team. |
| `RETURN_PICKUP_DAYS` | Text | `3` | Days the buyer has to hand a return to the rider. |
| `ETA_SAME_STATE_HOURS` | Text | `24-48` | Estimated delivery inside a state. |
| `ETA_SAME_STATE_REMOTE_HOURS` | Text | `72` | The same, for remote areas. |
| `ETA_OTHER_STATE_WORKING_DAYS` | Text | `3-7` | Estimated delivery between states. |
| `ETA_BUSY_UNTIL` | Text | `2027-01-31` | Shows "busy season, allow a little longer" until this date (`""` = off). |
| `FEZ_USER_ID`, `FEZ_PASSWORD`, `FEZ_SECRET_KEY` | Secret | none | Fez Delivery, section 7. |
| `FEZ_API_BASE` | Text | Fez sandbox | Fez's live address (ask Fez) when you go live. |

### Orders and timing

| Name | Type | Default | What it does |
|---|---|---|---|
| `INSPECTION_HOURS` | Text | `24` | The default inspection window on a new link: `12`, `24`, `48` or `72`. |
| `PAYMENT_TIMEOUT_MINUTES` | Text | `60` | How long an unpaid checkout stays open. |
| `TRANSFER_ACCOUNT_MINUTES` | Text | `30` | How long a pay-in account number lasts (EscrowPay allows at most 30). |
| `TRANSFER_ACCOUNT_NAME` | Text | `TrustGap` | Flutterwave only: the name on the pay-in account. |
| `PAY_BY_TRANSFER` | Text | always on with EscrowPay | Flutterwave only: `true` once virtual accounts are switched on. |
| `CONFIRM_REMINDERS` | Text | `on` | "Happy with it? Confirm now" texts during inspection (`off` stops them). |
| `HOLD_ALERT_DAYS` | Text | `60,80,87,90` | Days an order has been held before you get a reminder. |

### Messages (SMS and email), sections 3, 3a, 3b

| Name | Type | Default | What it does |
|---|---|---|---|
| `KUDISMS_API_KEY` | Secret | none | KudiSMS. Turns direct SMS on. |
| `KUDISMS_SENDER_ID` | Text | `TrustGap` | Your approved sender ID. |
| `KUDISMS_ROUTE` | Text | `corporate` | `corporate` (reaches DND numbers) or `bulk`. |
| `KUDISMS_PROMO_SENDER_ID` | Text | the sender ID | Sender ID for promotional (bulk) messages. |
| `OTP_DAILY_LIMIT` | Text | `300` | Most login codes sent in a day across everyone: a cap on SMS spend if abused. |
| `SMS_PRICE_NAIRA` | Text | `5` | Price of one SMS page, for the announcement cost estimate. |
| `RESEND_API_KEY` | Secret | none | Resend. Turns direct email on. |
| `EMAIL_FROM` | Text | Resend's test sender | e.g. `TrustGap <hello@trustgap.co>`, on your verified domain. |
| `EMAIL_REPLY_TO` | Text | none | Where replies go, e.g. `support@trustgap.co`. |
| `RESEND_API_BASE` | Text | Resend's API | Leave unset. |
| `MAKE_WEBHOOK_URL` | Secret | none | Make.com scenario for SMS/email when KudiSMS or Resend isn't set. |
| `MAKE_WEBHOOK_SECRET` | Secret | none | Signs what TrustGap sends to Make. |
| `ANNOUNCE_PER_RUN` | Text | `20` | Announcement messages sent per timer run (1 to 200). |
| `EA_SEQUENCE_DAILY_LIMIT` | Text | `80` | Early-access emails sent per day. |

### Features you switch on or off

| Name | Type | Default | What it does |
|---|---|---|---|
| `SOFT_LAUNCH` | Text | off | `on`: only early-access members you let in can open a seller account. |
| `BUYER_REQUESTS` | Text | off | `on`: buyers can start a deal and send the seller a request. |
| `SELLER_PHOTOS` | Text | off | `on`: sellers can add a photo or logo (checked by the team first). |
| `TRUST_PROFILES` | Text | off | `on`: public seller trust profiles at trustgap.co/s/name. |
| `STATUS_RECEIPTS` | Text | off | `on`: receipts for completed orders and their check page. |
| `BUYER_RECEIPTS` | Text | off | `on`: receipts for buyers. |
| `REFERRALS` | Text | on | `off` switches seller referrals off. |
| `REFERRAL_WELCOME_DEALS` | Text | `2` | Half-fee deals for a seller who joins with a link. |
| `REFERRAL_REWARD_DEALS` | Text | `1` | Half-fee deals for the inviter per active seller. |
| `REFERRAL_MIN_ORDER_NAIRA` | Text | `10000` | The first order that counts must be at least this. |
| `REFERRAL_CREDIT_DAYS` | Text | `90` | Days before half-fee deals expire. |
| `REFERRAL_AMBASSADOR_AT` | Text | `5` | Active invites to become an Ambassador. |
| `BUYER_REFERRALS` | Text | on | `off` switches buyer referrals off. |
| `BUYER_REFERRALS_START` | Text | the day after `PROMO_ENDS` | When buyer referrals start (YYYY-MM-DD). |
| `BUYER_REFERRAL_REWARDS` | Text | `1` | Half-fee orders per buyer reward. |
| `PROMO_CODE` | Text | `EARLYGAP` | The early-access code: 50% off the fee once (`""` = off). |
| `PROMO_ENDS` | Text | `2027-02-28` | Last day the code works (Lagos time). |
| `PROMO_MAX_USES` | Text | `1000` | Total uses of the code. |
| `EA_INVITE_SELLER_CAP`, `EA_INVITE_BUYER_CAP` | Text | `5`, `3` | Early-access invite rewards per member. |

### Website helpers and integrations

| Name | Type | Default | What it does |
|---|---|---|---|
| `TURNSTILE_SITE_KEY` | Text | none | Cloudflare Turnstile's public site key. |
| `TURNSTILE_SECRET_KEY` | Secret | none | Turns the "are you a person?" check on. |
| `ANTHROPIC_API_KEY` | Secret | none | Turns the "Ask TrustGap" chat assistant on. |
| `ASSISTANT` | Text | on | `off` hides the assistant even with a key. |
| `ASSISTANT_MODEL` | Text | `claude-haiku-5-5` | The model the assistant uses. |
| `ASSISTANT_DAILY_LIMIT` | Text | `1500` | Most assistant answers per day. |
| `GOOGLE_REVIEW_URL` | Text | your review link | The "Leave a review" link. |
| `GOOGLE_PLACE_ID` | Text | none | Your Google business, to show reviews on the home page. |
| `GOOGLE_PLACES_API_KEY` | Secret | none | Google Places key for the reviews. |
| `GOOGLE_REVIEWS_CACHE_MINUTES` | Text | `60` | How long reviews are kept before fetching again. |
| `GOOGLE_SHEET_ID` | Text | none | The Google Sheet for the read-only copy, section 4. |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | Text | none | The service account that writes to the Sheet. |
| `GOOGLE_PRIVATE_KEY` | Secret | none | That service account's private key. |
| `LEADS_WEBHOOK_URL` | Secret | none | Make.com address that receives survey and early-access answers. |
| `CHECKOUT_LOGO_URL` | Text | the site icon | Flutterwave only: logo on its checkout page. |
| `CHECKOUT_PAYMENT_OPTIONS` | Text | `card` | Flutterwave only: what its checkout offers (`all` = everything). |

### Older or switched-off partners

Only needed if you switch to them. See sections 5, 6b and "Payluk".

| Name | Type | What it does |
|---|---|---|
| `MONNIFY_API_KEY`, `MONNIFY_SECRET_KEY` | Secret | Monnify NIN checks (not used with EscrowPay). |
| `MONNIFY_BASE_URL` | Text | Default `https://api.monnify.com`. |
| `FLW_SECRET_KEY`, `FLW_WEBHOOK_HASH` | Secret | Flutterwave payments. |
| `FLW_API_BASE` | Text | Default Flutterwave's v3 API. |
| `PAYLUK_SECRET_KEY`, `PAYLUK_WEBHOOK_SECRET` | Secret | Payluk payments. |
| `PAYLUK_HOUSE_EMAIL`, `PAYLUK_HOUSE_PHONE` | Text | TrustGap's own Payluk account details (both required with Payluk). |
| `PAYLUK_FEE_PERCENT`, `PAYLUK_FEE_CAP_NAIRA` | Text | Defaults `2` and `10000` (a check only). |
| `PAYLUK_PAYOUT_FEE_NAIRA` | Text | Default `100`, kept back for Payluk's payout charge. |
| `PAYLUK_MAX_DELIVERY_DAYS` | Text | Default `30`. |
| `PAYLUK_API_BASE`, `PAYLUK_ACCOUNT_PATH`, `PAYLUK_TEST_BANK_URL` | Text | Leave unset. |
