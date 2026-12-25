# TrustGap

Payment protection for Nigerian social-commerce deals (WhatsApp, Instagram, X).
**Agree. Secure. Deliver. Inspect. Release.** The seller sends one link; the buyer reviews the deal
and pays; the payment is secured under the deal rules; the courier delivers and the buyer's PIN
confirms it; the seller is paid after a short inspection window.

Live site: https://trustgap.co/

> **Status: pilot build, test mode.** Payments, identity checks and delivery are simulated until
> each partner is connected. Payments are built for **EscrowPay** (tested end to end on its sandbox on
> 28 November 2026); Flutterwave remains as an alternative. The policy pages are final, as approved by
> TrustGap's fintech lawyer. See [SETUP.md](SETUP.md) for setup and [TRACKING.md](TRACKING.md) for analytics.

## Stack

| Part | Tool |
|---|---|
| Website | Static HTML/JS in `docs/`, hosted on **GitHub Pages** (no build step) |
| Analytics | **Google Analytics 4** + **Meta Pixel**, behind a cookie-consent banner |
| Server, timers | **Cloudflare Worker** in `worker/` (cron every 5 minutes) |
| Database | **Cloudflare D1** (source of truth), copied read-only to **Google Sheets** every 15 minutes |
| Payments | **EscrowPay**: one EscrowPay transaction per order; the buyer pays by bank transfer into an account for that deal at its partner bank (Rubies Microfinance Bank); TrustGap instructs the release to the seller or the refund. Bank transfer only. (**Flutterwave** Collect-and-Transfer still available: `PAYMENT_PROVIDER = flutterwave`) |
| Identity | **EscrowPay** verifies every buyer once (NIN or BVN + date of birth, at checkout) and every seller (NIN, or CAC for a registered business). With Flutterwave: **Monnify** NIN checks for sellers |
| Email | **Resend**: every email as HTML in TrustGap's colours, with a text version (Make.com as an alternative) |
| SMS | **KudiSMS** direct (Make.com as an alternative) |
| CRM | Built in: **Admin → CRM** (contacts, seller pipeline, notes, tags, follow-ups, one-to-one and group emails) |
| Delivery | **Fez** API: delivery priced per buyer state, pickups booked with the buyer's PIN, status by webhook (manual rider links as an alternative) |

## How a deal flows

1. **Seller signs up with an SMS code** (no passwords) as an **individual** (verified with their NIN,
   paid to an account in their own name) or a **registered business** (verified with its CAC number,
   paid to an account in the business's name).
2. **Seller creates a link**: item, 1 to 4 photos of the actual item, condition, price, private pickup address and state, the
   buyer's delivery address and state (from the chat), parcel weight, fragile or not, ship-within
   days, the buyer's inspection time (12 hours, 24 hours, 2 days or 3 days), who pays delivery and who
   pays the fees (buyer, seller or 50/50), and expiry time. It can start from a saved **template** or
   a **copy** of an earlier link. A live
   preview shows the courier's delivery fee, both fees, what the buyer pays and what the seller
   receives before the link is created. Links can't be edited; a change makes a new link.
3. **Buyer, step 1: review**: the item and its photos, the delivery address (read-only), the exact price
   breakdown and the protection rules. Confirming saves a hashed copy of exactly what they agreed to.
   A wrong detail means asking the seller for a corrected link.
4. **Buyer, step 2: details & pay**: name, phone, email, and a refund account in the buyer's own
   name (encrypted, never shown to the seller). With EscrowPay, a first-time buyer also verifies their
   identity once (NIN or BVN with date of birth; never stored). Then payment of exactly the total
   from step 1, by bank transfer to the account number shown for that order.
5. **Money held**: the buyer gets a 4-digit delivery PIN by SMS and on their tracking page.
6. **Seller books pickup** with a packing note (evidence). TrustGap creates the Fez order with the
   buyer's PIN as Fez's confirmation token; Fez status updates (webhook + a 5-minute check) move the
   order to delivered. With manual riders, the rider can only mark it delivered with the buyer's PIN.
7. **Inspection window** (the time the seller chose, 12 hours to 3 days): buyer confirms or reports a
   problem. Both order pages show the **expected release** time (Lagos time) with a countdown; a report
   or return shows **held for review** instead, and nothing is released meanwhile.
**Confirmations, in the person's face.** When the seller taps *Create link*, a pop-up asks "Is the
item in good condition, exactly as agreed with the buyer?" and shows the cost of a false description
(twice the delivery fee, in naira). When the buyer taps *Confirm & proceed to payment*, a pop-up shows
the cost of changing their mind after paying. Both are required, recorded word for word with the time,
shown to admin on the order page and copied to Google Sheets.

8. **Disputes**: the buyer reports the problem with up to 2 photos (required when the item is wrong,
   damaged, fake or not as described). Admin sees the photos on the order page straight away, with
   everything else, and decides the refund, payout and any charge to the seller. A seller who owes a
   charge sees **Pay ₦X now** on their dashboard (the payment page), or it's taken from their next payout.

9. **Returns**: a refund for an item that has to go back is only sent once the **seller has it back**.
   The seller gets a 4-digit **return PIN** (SMS and their order page) and gives it to the rider after
   checking the item, like the buyer's delivery PIN in reverse.
   - **Refused at the door**: the same rider takes it straight back and enters the seller's PIN.
   - **Problem found after delivery**: any refund admin decides books a new courier order from the
     buyer to the seller (with Fez, a new Fez order carrying the seller's PIN). Every item goes back,
     however cheap; there is no "refund and keep it". The decision is saved and the money waits.
   - **Refused at the door**: admin reviews it like any dispute and decides the split; the money
     moves once the seller has the item back and the decision is made.
   - Fallbacks: the seller can tap **I already have it back**; admin can **mark it received** or
     **cancel the return and decide again** (buyer never handed it over).
   - **Returned item isn't right**: the seller accepts the parcel but, before giving the PIN, reports
     it with stamped camera photos. The return is recorded as received, the earlier decision is set
     aside, a new dispute opens and the refund stays on hold.
   - **Photo evidence**: buyers' problem photos and sellers' returned-item photos are taken with the
     in-page **TrustGap camera**, stamped with the order number, time and a signed code. Uploads from
     the phone are still possible but flagged; the Worker also flags old or detail-less pictures and
     copies of the listing photos (picture fingerprints). Listing photos open the phone camera directly.

10. **Team portal and manual** (`/team/`): the admin adds team members on **Admin → Team** (name,
   email, phone, temporary password) and assigns them tasks, optionally about an order. Members log
   in with their own email and password (stored hashed; must change the temporary one first), see
   only their tasks, add notes, mark them done, and open the orders their tasks are about read only
   (no bank details or PINs). A **Decide a dispute** task lets the member decide that order's open
   dispute while the task is open (same rules, checks and return rule as the admin; recorded as
   `team:<name>` on the dispute and in the timeline; the task closes itself). The **team manual** (how TrustGap works end to end,
   statuses, fees, disputes, returns, answers to common questions, team rules) is served by the
   Worker only to the admin and signed-in members; it isn't a public page. Edit it in
   `worker/src/manual.js`.

11. **One case, every side's account; live pages**: the first report opens the case; the buyer, seller
   and rider (or Fez) add their side to it with photos instead of getting an error. Staff see all
   accounts side by side, who hasn't been heard from, and any disagreement about where the parcel is.
   Buyer, seller, rider, admin and team pages check for changes every 30 seconds while open, without
   redrawing over anything being typed.

12. **Security**: payment and NIN simulators refuse to work outside test mode; rate limits per
   connection and a daily SMS budget; the same login reply for every number; survey answers go through
   the Worker (the Make address is a secret); a Content Security Policy, referrer rule and frame guard in
   every page (`tools/security.py`); health details and risky-settings warnings only for the admin;
   `security.txt`.

13. **Suspending a seller** (Admin → Sellers, with a reason sent to them by SMS): no new links, their
   open links stop taking payments ("paused"), payouts are held and released on unsuspend, and buyers
   who already paid still get their items. Reason, date and history show on the Sellers page and Sheet.
14. **Records by date**: Orders, Disputes, Sellers, Messages and Ledger are grouped by day, with
   From/To filters, one-tap ranges (Today, Yesterday, Last 7 days, This month) and newest/oldest order;
   the ledger shows money in and out per day and totals for the chosen dates.
15. **No surprises, no silence**: the deal page shows the seller's record (since when, links created,
   completed orders, disputes decided against them) and "exactly what you are agreeing to"; buyer and
   seller order pages show the journey (Agreed → Payment secured → Preparing → Picked up → On the way →
   Delivered → Inspection → Released) with what happens next; every SMS ends with the next step; the
   PIN box has a doorstep checklist; a problem report gets a case reference (e.g. TG-7K2P9Q-C12) and an
   update promised within 24 hours. The team manual has the support standard.
16. **Price calculator for sellers** (`seller/price.html`): the exact price of a deal from both addresses
   and who pays what, using the same quote as link creation, a ready message to send the buyer, and
   "Create a payment link with these details", which opens the new-link form already filled in.
17. **Survey ad mode**: visitors from paid ads (utm_medium=paid… or an ad click ID) give their first name and
   WhatsApp number first (saved to the early-access list at once), then answer the survey or skip to
   their code; organic visitors keep optional contact, now with "Yes, send me my code" pre-selected.
   Every survey and early-access row records the mode, campaign, ad and click source (SETUP.md §10).
18. **Fez delivery codes**: on Fez orders Fez makes the delivery code and texts it at dispatch; TrustGap
   reads it (`delivery_OTP`) and shows it on the buyer's tracking page (or the seller's page for a
   return) instead of its own PIN. Your own riders keep TrustGap's PIN.
19. **Customer Relations Admin** (one at a time, added on Admin → Team): logs in at the team portal with
   password + texted code and works on the admin pages: decides any dispute, handles returns, can
   suspend (not unsuspend) sellers, manages customer relations members and tasks; no Ledger, payouts,
   debts, deal limits or settings; bank numbers masked. Every new dispute is texted to them and to
   `ADMIN_ALERT_PHONE`; decisions by anyone else are texted to the admin. Customer relations members
   decide only with a task and only up to `TEAM_DISPUTE_CAP_NAIRA` (200,000). Disputes have WhatsApp
   buyer/seller buttons.
20. **Guided tours** (`tour.js`, words in `tours.js`), never on the public pages. Sellers: dashboard,
   settings, new payment link, price calculator, order page. Buyers: deal link step 1 and step 2
   (step 2 follows straight on if they took the step 1 tour) and the tracking page. Always offered,
   never forced: an invitation, and a "Show me around" (?) button to replay. Back / Next / Skip; once finished or skipped, not offered again on
   that device. GA4 events: tour_offered, tour_started, tour_step, tour_completed, tour_skipped, tour_declined.
21. **Estimated delivery** (`lib/eta.js`): from Fez's timelines (same state 24-48 hours after pickup, up
   to 72 for remote areas; another state 3-7 working days). Shown on the seller's price box and
   calculator, the deal link, the tracking and order pages and the admin order page, and in the payment
   and picked-up SMS. It narrows as the order moves (quote, paid, booked, picked up) and notes the busy
   season until `ETA_BUSY_UNTIL`.
22. **Referrals** (`core/referrals.js`): every seller has an invite code and link (dashboard card with
   copy and WhatsApp share). New sellers who join with it get 2 free deals (no TrustGap fee); the
   inviter gets 1 free deal when the new seller's first order (item ₦10,000+) completes with no
   dispute; blocked for the same bank account, identity or phone, and capped at 10 a month. Free deals
   apply to the next link automatically (can be unticked) and expire after 90 days. 5 successful
   invites earn a TrustGap Ambassador badge shown to buyers. Buyers get a share card after a completed
   order (WhatsApp message and a status picture), with a link to join with the seller's invite.
   Admin → Sellers shows top referrers and each seller's referrals. Waived fees are recorded in the
   ledger (`fee_waived`, status `info`).
23. **Ledger segments** (Admin → Ledger): Money in, Paid out, TrustGap revenue, Costs, Giveaways,
   Other and Needs attention, each with its total for the chosen dates; tap one to list only its entries.
24. **App layout** for the seller, admin and team accounts and the buyer's deal pages: a slim top bar
   with the page name, a bottom tab bar on phones (seller: Home, New link, Prices, Settings; admin:
   Orders, Disputes, Sellers, Team and More), a side menu on computers, soft cards and finger-sized
   buttons. Sellers can add their account to the phone's home screen (`docs/manifest.webmanifest`;
   no offline caching, so updates show straight away). The seller's invite card lives in Settings and
   pops up on the dashboard once after each login.
25. **Deal safety check** (`docs/check.html`, in the site menu as "Is it safe?"): a free, no-login page
   in Pidgin (default) or English. Buyers or sellers answer quick yes/no questions, or paste the
   message they got, and see the red flags in the deal (never a verdict on a person), with suspicious
   words highlighted. Each result ends with a WhatsApp message asking the other side to use TrustGap
   and a picture to share on status. Nothing typed is saved or sent; analytics record only the result
   level (`safety_check_done`).
   Each result has its own voice: the level always follows the answers, but the headline, note,
   red-flag explanations, WhatsApp message and share line are picked fresh each time from
   `docs/assets/js/check-voices.js` (Pidgin and English), using every version before repeating one.
   The fun layer (`docs/assets/js/check-fun.js`): a character named after the main trick ("Aunty
   Today-Only", "Mr Screenshot Alert"), a Wahala Meter out of 10, the money kept when an amount is
   entered, notes on scam words in the pasted message, Red Flag Bingo, dare-a-friend share text and
   seasonal editions (ember months, Detty December, New Year). Jokes are about the trick, never the
   person; low-risk results get none; the share picture never shows what was typed or a name.
   Round three: a drawn cartoon face for every character (`check-art.js`, SVG on the page and canvas
   on share pictures), a buzz on red results (Android), confetti when someone asks for a TrustGap
   link, challenge links (`check.html?c=8.pressure.b` carries only the meter, the character and the
   side) and a weekly "most-met" line from the Worker (`check_stats`: a count per character per week,
   nothing else; `POST /api/check/met`, `GET /api/check/top`, shown once a character passes 10).
26. **Spot the Scam** (`docs/quiz.html`): a game of 10 made-up chats (from 16), Scam or Legit, the
   character behind each trick, a score picture and a dare link (`quiz.html?s=9`) that shows the
   friend's score. Pidgin first, English option.
   The chats live in `docs/assets/js/quiz-bank.js` (64: 50 scams, 14 legit). Each game takes 7 scams and
   3 legit, puts the legit ones apart (never first, never back to back), never shows the same character
   twice in a row and serves unseen chats first. Every answer says how to avoid the trick and which
   protection stops it (payment protection, tracked delivery, check before the code, verified sellers,
   bank app, refunds). The check and the quiz use the app layout (area "tool": Check / Spot the Scam /
   TrustGap tabs, slim collapsible footer).
27. **SMS straight to KudiSMS** (`worker/src/providers/notify/kudisms.js`): with the secret
   `KUDISMS_API_KEY`, every SMS goes to KudiSMS's corporate route (or bulk, gateway 2) from the Worker,
   and Make.com only gets emails, so texts cost no Make credits. Each channel is marked when sent, so a
   retry never texts twice; permanent errors aren't retried. Admin → Messages shows the KudiSMS credit.
28. **Database indexes** (migration 0024) for the timers, code checks and per-order lookups.
29. **Pay by bank transfer** (`worker/src/core/transfers.js`, migration 0026): a temporary account number
   for each payment attempt (Flutterwave dynamic virtual accounts), shown on the buyer's tracking page
   and sent by SMS, valid 60 minutes. Only Flutterwave's confirmation moves an order. A wrong amount or a
   second payment never moves the deal: it goes to **Payment to check** for staff to accept or refund.
   Switched on with `PAY_BY_TRANSFER = true` (always on with the simulator). See SETUP.md, section 6.
30. **Announcements** (`worker/src/core/announcements.js`, Admin → Announce, migration 0027): one message to
   sellers, buyers and/or team members as a banner (seller dashboard, tracking page, team portal), SMS
   and/or email. Service notices go to everyone; news and offers only to the opted-in, with a stop link and
   KudiSMS's promotional route. Preview with count and cost, a test send, gradual sending on the timer, Stop.
   Open to the admin and the Customer Relations Admin. See SETUP.md, section 3c. `{first_name}` and
   `{business_name}` are filled in for each person.
31. **The seller's bell** (`worker/src/core/inbox.js`, `docs/assets/js/inbox.js`, migration 0028): every
   seller page has a bell with the unread count and a list of all notifications: announcements and
   personal messages (a personal welcome on sign-up). The newest unread one shows as a banner, checked
   every minute; read state is on the account.
32. **Founder emails** (`worker/src/emails/founder.js`): an HTML welcome from Tubalcain M. (story, vision,
   how TrustGap protects both sides and handles delivery) to every new seller, and a tailored one to every
   newsletter subscriber (buyer / seller / both, with a stop link). Make sends them using `email_html`.
33. **Newsletter** (`docs/assets/js/newsletter.js`, migration 0029): a pop-up on the safety check and Spot
   the Scam (after a result or a game), name / phone / email / buyer-seller-both with consent; subscribers
   are an Announce audience.
34. **Admin login code**: password, then an SMS code to `ADMIN_ALERT_PHONE`; `ADMIN_RECOVERY_CODE` as a
   fallback (texts a warning when used). Team members and the Customer Relations Admin already log in with
   a texted code.
35. **Spot the Scam: play till you fail**: chats keep coming, one wrong answer ends it; a 10-second clock per
   chat after 10 correct (8 after 30); best score on the phone; share picture and `?e=` challenge links. The
   10-chat round stays as "Quick round".
36. **Get the TrustGap app** (footer on every page, `docs/assets/js/install.js`): Android, iPhone, Windows and
   Mac buttons. One-tap install where the browser allows it (Chrome/Edge), step-by-step instructions
   elsewhere (Safari). The app opens `app.html`: a logged-in seller goes to the dashboard, everyone else to
   the home page. No service worker, so the app is always the live site.
37. **Contact page** (`docs/contact.html`): name, phone, email, topic and message, sent straight to your email
   through Web3Forms (never through the Worker). Paste your Web3Forms access key into `web3formsKey` in
   `docs/assets/js/site-info.js`. Spam protection: hidden robot field, minimum time on the page, 3 messages
   an hour per browser, and checks before sending.

**Fees**, shown as separate lines on every link: **TrustGap fee** 1.5% of the item price up to
₦200,000 and 1% above (minimum ₦100, maximum ₦15,000; the item price must be at least twice the
delivery fee), **Payment processing**, Flutterwave's charges passed on at cost (2%, capped at ₦2,000,
plus the ₦57.79 payout fee), and **Delivery**, TrustGap's own service: the courier's price plus a 15%
handling margin (at most ₦2,000; not added to your own riders' prices). The ledger keeps the courier's
cost (`delivery_cost`) and the margin (`delivery_margin`) apart. A **dispute fee** (4% of the item
price, ₦1,000 to ₦15,000, shown on the deal) is paid by whoever staff find at fault: from the buyer's
refund, or the seller's payout or debt; none when the courier or no one is at fault. A buyer pays
at most ₦3,000,000 for one deal (EscrowPay Tier 1; `TRANSACTION_LIMIT_NAIRA` once raised). Each deal
keeps the fee it was priced with, so the ₦50,000 cap applies to links made after the change.
The seller and buyer agree who pays the fees and delivery (buyer, seller or 50/50). Seller payouts go out the next working
day after the buyer paid, once Flutterwave has settled the money.

Timers also expire links, cancel abandoned checkouts, refund buyers when sellers miss the ship-by
date, and retry failed SMS. Every money step is atomic, so a webhook, a redirect and a timer
acting at the same moment can't pay twice.

## Added in November 2026

- **EscrowPay** payments, refunds and releases (`worker/src/providers/payments/escrowpay.js`), signed
  webhooks at `/webhooks/escrowpay` (`core/escrowpay.js`), buyer verification at checkout
  (`core/buyers.js`) and individual or business sellers. Checked on EscrowPay's sandbox: verification,
  the account number, payment, delivery and the release with TrustGap's commission.
- **Seller-chosen inspection window**, **expected release** countdown and **held for review**.
- **Templates and duplicates** (`core/templates.js`, `seller/templates.html`): save an item once, send
  it to many buyers; each use is a new link; editing a template changes only later links.
- **Emails through Resend** (`providers/notify/resend.js`, `emails/branded.js`).
- **Admin CRM** (`core/crm.js`, `admin/crm*.html`).
- **Legal pages** in their final wording, naming EscrowPay and Rubies Microfinance Bank.

## The website

| Page | What it is |
|---|---|
| `index.html` | Home: animated hero (Agree → Secure → Deliver → Inspect → Release), why TrustGap, how it works, buyers, sellers, example deal, delivery, fees, FAQ |
| `how.html` | The full process: what “payment secured” means, every order status, the inspection window, what happens when things go wrong, returns, payouts |
| `buyers.html`, `sellers.html` | One page for each side; sellers get a payout calculator |
| `fees.html` | Fees, calculator (same maths as the Worker), who pays and what is refundable |
| `faq.html` | Questions, including safety and privacy |
| `about.html` | The company and the team (photos in `docs/assets/images/team/`) |
| `survey.html`, `early-access.html` | Pre-launch campaign: buyer/seller survey and early-access sign-up, sent to Google Sheets through Make |
| `legal/` | 10 policy pages and an index, in their final wording |
| `pay.html`, `track.html` | The buyer's deal link and private tracking page |
| `seller/`, `admin/`, `rider.html` | Seller app (including `templates.html`), staff admin (including the CRM: `crm.html`, `crm-contacts.html`, `crm-contact.html`, `crm-pipeline.html`), courier-rider page |

**Search engines and AI assistants:** titles, link previews, structured data, `robots.txt`,
`sitemap.xml` and `llms.txt` are set up. After editing a page, run `python3 tools/seo.py` (SETUP.md §11).

**Launch switch:** `launched: false` in `docs/assets/js/site-info.js` makes the site promote early
access and the survey; set it to `true` on launch day and the deal buttons come back (SETUP.md §10).

**Early-access code** `EARLYGAP`: no TrustGap fee on one deal per seller and one order per buyer phone.

Things you edit by hand:
- **`docs/assets/js/site-info.js`**: company name, RC number, addresses, emails, phone, dates and
  response times (shown on every page and in the policies; anything still in `[brackets]` is
  highlighted in yellow), the GA4 and Meta Pixel IDs, `policiesApproved` (removes the draft notices
  once your lawyer approves) and `partnerNamesApproved` (shows the EscrowPay/Fez line on the home
  page once both approve).
- **`docs/assets/images/`**: photos. The file names and sizes are listed in that folder's README;
  until a photo is added, the page shows a labelled placeholder.
- **`docs/assets/js/config.js`**: the Worker's address.

Copy guardrails (from the trust report): don't say “escrow”, “guaranteed”, “verified seller”,
“100% fraud-proof” or “TrustGap holds your money” (“EscrowPay” only as the company's name). Say “payment secured under the deal rules”.

## Code map

| Path | What it does |
|---|---|
| `worker/src/core/` | Business rules: sellers & login codes, deals, orders & money, timers |
| `worker/src/routes/` | API endpoints for the website, riders, admin and webhooks |
| `worker/src/providers/` | EscrowPay, Flutterwave, Monnify, Fez, KudiSMS, Resend, Make.com and Google Sheets connections (+ simulated versions) |
| `worker/src/lib/` | Money maths, Nigerian states, buyer rules, encryption, signed links, automatic database setup |
| `worker/migrations/` | Database tables (item photos are stored in D1 too, in `deal_photos`) |
| `worker/test/` | 222 tests: full journeys, race conditions, pricing, payouts, EscrowPay (against a fake EscrowPay with the real sandbox's answers), Resend, the CRM, templates, Fez, Make.com and Sheets |
| `worker/dashboard/worker.js` | The whole Worker in one file, to paste into Cloudflare's **Edit code** |
| `docs/assets/js/core.js` | Shared website code: API calls, safe HTML, header/footer, image slots, private-link handling |
| `docs/assets/js/analytics.js` | GA4 + Meta Pixel, cookie banner, automatic and funnel events, speed measurements |
| `docs/assets/js/pages/` | One script per page |
| `docs/assets/styles.css` | All styles (brand: navy `#0B1B3D`, white `#F4F7FC`, Roboto) |

## Run it locally

```bash
cd worker && npm install && cp .dev.vars.example .dev.vars
npm run db:migrate:local && npm run dev          # API → http://localhost:8787
cd ../docs && python3 -m http.server 8080        # site → http://localhost:8080
```

Add `?debug_tracking=1` to any page address to see every analytics event in the browser console.
Test mode shows login codes on screen. Test data: NIN `11111111111` (born 1990-01-15) for
"Adebayo Oluwaseun John"; bank accounts `0000000001`–`0000000005` (see the hint on each form).
Buyer checks with the simulator (`BUYER_VERIFICATION = true`): NIN `22222222222` or BVN `22222222220`,
born 1994-06-02, for "Chioma Ngozi Okafor". Businesses: RC `1234567` or BN `7654321`.
EscrowPay sandbox: see SETUP.md §6.
