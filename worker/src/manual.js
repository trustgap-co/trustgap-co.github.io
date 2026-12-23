// The TrustGap team manual. Served only to the admin and signed-in team members (GET /api/manual),
// never published on the website. Edit the wording here and redeploy the Worker. Bump `updated`.
// Each section is plain HTML: headings, paragraphs, lists and tables only.

export const MANUAL = {
  updated: '2026-12-13',  // dispatch photos, decision log, buyer requests, profiles, receipts, security alerts
  sections: [
    {
      id: 'start',
      title: 'Start here',
      html: `
<p>This manual explains how TrustGap works from end to end, so you can answer buyers and sellers, follow an order and know when to pass something to the admin. Read it once fully, then keep it open while you work.</p>
<h3>TrustGap in one paragraph</h3>
<p>Buyers on WhatsApp and Instagram are afraid to pay first; sellers are afraid to ship first. TrustGap sits in the middle. The seller sends a TrustGap payment link. The buyer reviews the deal and pays TrustGap. The money is held while the item is delivered and checked. The seller is paid only after delivery and the inspection window. If something goes wrong, TrustGap reviews the evidence and decides who gets what, using rules both sides agreed to before paying.</p>
<h3>Your role</h3>
<ul>
<li>You talk to buyers and sellers, find out what happened, collect evidence and keep them informed.</li>
<li>You work through the tasks the admin assigns you on the team portal.</li>
<li><strong>You decide a dispute only when the admin gives you a “Decide a dispute” task for that order.</strong> Then you can decide that one dispute, with the same rules and checks as the admin, until the task is done. Every decision is recorded under your name. Otherwise you never decide or move money: you tell people what the rules say and what happens next, not what the decision will be.</li>
</ul>
<h3>Words we use, and words we never use</h3>
<ul>
<li>Say: “payment secured”, “held by TrustGap”, “released to the seller”, “refunded to your account”.</li>
<li>Never say “escrow”, “guaranteed” or “insured”. TrustGap is not a bank and does not vouch for items or sellers. It runs a defined process.</li>
<li>A badge (“Verified seller”, “Trusted seller”, “Top seller”) means the seller’s identity was checked and shows their record on TrustGap. It is not a promise about the seller or the item.</li>
<li>Never promise an outcome (“you will definitely get your money back”). Say what the rules are and that TrustGap reviews the evidence.</li>
</ul>`,
    },
    {
      id: 'people',
      title: 'Who is involved',
      html: `
<table>
<tr><th>Who</th><th>What they do</th></tr>
<tr><td>Seller</td><td>Signs up, verifies their identity (NIN) and payout bank account, creates payment links, packs and hands the item to the courier.</td></tr>
<tr><td>Buyer</td><td>Gets a link from the seller, or starts the deal themselves with a buyer request. No account. Verifies their identity once, reviews the deal, pays, gives the rider a PIN after checking the item, reports problems.</td></tr>
<tr><td>Rider / courier</td><td>Fez Delivery (or our own rider during the pilot). Collects from the seller, delivers, takes the buyer’s PIN, brings returns back.</td></tr>
<tr><td>Admin</td><td>Runs TrustGap: decides disputes, moves money, manages sellers, assigns your tasks.</td></tr>
<tr><td>You (team)</td><td>Customer relations: contact, follow-up, evidence, explaining the process.</td></tr>
</table>
<h3>Partners behind the scenes</h3>
<ul>
<li><strong>EscrowPay</strong>: the buyer’s money is held at its partner bank, not in TrustGap’s account, until TrustGap releases it to the seller or refunds the buyer. Bank transfer only, no card. Every buyer verifies once with their NIN or BVN and date of birth at checkout; every seller verifies with their NIN, or a registered business with its CAC number. Sellers verified before the switch verify once more.</li>
<li><strong>Flutterwave</strong> (the earlier option, only if EscrowPay isn’t in use): takes the buyer’s payment and sends payouts and refunds. Its checkout page shows our registered business name, <em>Tubalcain Ads Enterprise</em>, not “TrustGap”. That is normal; reassure buyers it is us.</li>
<li><strong>Monnify</strong> (the earlier option, only if EscrowPay isn’t in use): checks a seller’s NIN matches their name.</li>
<li><strong>Fez Delivery</strong>: the courier. Each delivery and each return is a Fez order.</li>
<li><strong>KudiSMS</strong> sends our SMS and <strong>Resend</strong> our emails (Make.com is the backup).</li>
<li><strong>Cloudflare</strong> runs the website and the system. Its “Verify you are human” check sometimes appears when someone asks for a login code, starts a buyer request, pays or uses the chat. Most people never see it; if they do, they tap it once.</li>
<li><strong>Google Sheets</strong>: a read-only copy of the data for reports. Changing the sheet changes nothing in the system.</li>
</ul>`,
    },
    {
      id: 'deal',
      title: 'A deal from start to finish',
      html: `
<ol>
<li><strong>Seller signs up.</strong> Name, business name, phone and email; ticks the Terms of Service and Seller Terms (required). Logs in with a code by SMS, no password. Adds a payout account in their own name and verifies their NIN (or, for a registered business, its CAC number). Business names that could pass for TrustGap or its staff are refused.</li>
<li><strong>Seller creates a link.</strong> Item, condition, price, 1 to 4 photos, the buyer’s delivery address, parcel weight, who pays delivery and fees, how many days to hand it to the courier (1 to 7), the inspection window (12 hours, 24 hours, 2 days or 3 days) and when the link expires (1, 6, 24 or 72 hours). They confirm in a pop-up that the item is in the condition described, and that if it isn’t they pay both delivery trips. Deals go up to ₦1,000,000; above that the seller contacts support (see Deal limit in the Glossary).</li>
<li><strong>Buyer, step 1: review.</strong> The buyer sees the item, photos, seller, address, every fee and the rules. They must tick “I agree to the Terms of Service…” and accept a pop-up: changing their mind or refusing a correct item costs twice the delivery fee (the naira amount is shown). Both are saved with the order.</li>
<li><strong>Buyer, step 2: pay.</strong> Name, phone, email and a refund account in their own name (we check the name matches). The first time, they verify their identity with their NIN or BVN and date of birth. They pay by bank transfer to an account number for that order only.</li>
<li><strong>Payment secured.</strong> Both get an SMS. The buyer gets a 4-digit delivery PIN (SMS and tracking page). The seller must book pickup before the ship-by time.</li>
<li><strong>Seller books pickup.</strong> First they take 2 or 3 photos of the item and its packaging with the TrustGap camera (the <strong>dispatch photos</strong>), then write a packing note (serial number, colour, size, what is in the box). The photos and the note are evidence later.</li>
<li><strong>Delivery.</strong> The buyer checks the item at the door, then gives the rider the PIN. That marks it delivered.</li>
<li><strong>Inspection window</strong> (the one the seller chose; 24 hours unless they changed it) starts at delivery. Order pages show the expected release time. The buyer can confirm everything is fine, or report a problem.</li>
<li><strong>Seller paid.</strong> When the buyer confirms or the window ends with no report, the payout is sent to the seller’s account straight away. It usually arrives within minutes.</li>
</ol>
<p>If anyone asks “where is my money?”, find the order and tell them which of these steps it is at.</p>
<h3>Buyer requests (when switched on)</h3>
<p>A buyer can also start the deal. On the request page they enter the item, the price they agreed, the delivery address, their refund account and their ID. They get two links by SMS: one to send to the seller and a private one to follow the request. The seller opens it, logs in (or signs up) and fills in the item; the address can’t be changed. The buyer then gets the pay link by SMS. Only that buyer can pay it. A request stays open for 72 hours, and a buyer can have up to 5 open at once. A buyer can also start a request from a seller’s trust profile (“Buy from …”); the seller is then told by SMS.</p>
<h3>Trust profiles and receipts (when switched on)</h3>
<ul>
<li><strong>Trust profile</strong>: a verified seller’s public page at trustgap.co/s/&lt;name&gt;, with their approved photo, verified name, badge, record and last 6 receipts. No phone number or bank details. It always says “Only pay me through a trustgap.co link.”</li>
<li><strong>Receipts</strong>: after a completed order with no dispute, the seller (once paid) and the buyer can share a receipt picture on their Status, with a code like TG-ABCDE-FGHJK. Anyone can check a code on the <em>Check a link</em> page or at trustgap.co/receipt.html. If the order was later refunded, the check says so.</li>
<li><strong>Badges</strong>: “Verified seller” once verified; “Trusted seller” after 5 and “Top seller” after 25 completed orders of at least ₦2,000 from different buyers, with few disputes decided against them.</li>
</ul>`,
    },
    {
      id: 'statuses',
      title: 'Order statuses',
      html: `
<table>
<tr><th>Status</th><th>Means</th><th>What to tell people</th></tr>
<tr><td>Awaiting payment</td><td>The buyer started paying but it hasn’t been confirmed.</td><td>If they paid, it usually confirms within minutes. Checkouts not paid within about 2 hours are cancelled; the buyer can try again from the link if it hasn’t expired.</td></tr>
<tr><td>Paid</td><td>Money held. Waiting for the seller to book pickup.</td><td>Seller: book pickup before the ship-by time. Buyer: the seller has until that time.</td></tr>
<tr><td>Shipping</td><td>With the courier.</td><td>Check the item before giving the PIN.</td></tr>
<tr><td>Delivered</td><td>PIN given; inspection window running (12 hours to 3 days, as the seller chose).</td><td>Report any problem before the window ends, with photos.</td></tr>
<tr><td>Disputed</td><td>A problem was reported, or the seller missed the ship-by time, or the parcel was refused or returned, or delivery wasn’t confirmed within 7 days of dispatch. Money held.</td><td>TrustGap is reviewing. Collect their evidence for the admin.</td></tr>
<tr><td>Completed</td><td>The seller has been paid (or paid part, after a decision).</td><td>Payout timing as above.</td></tr>
<tr><td>Refunded</td><td>The buyer has been refunded (in full or in part).</td><td>Refunds go to the account they gave in step 2. Allow up to a working day after settlement.</td></tr>
<tr><td>Cancelled</td><td>Checkout never paid.</td><td>Nothing was taken.</td></tr>
<tr><td>Duplicate refunded</td><td>The deal was paid twice; the second payment was refunded in full.</td><td>The refund is automatic.</td></tr>
</table>
<h3>Announcements (Customer Relations Admin and admin)</h3>
<p><strong>Admin → More → Announce</strong> sends one message to sellers, buyers and/or the team: a banner on their page, an SMS and/or an email.</p>
<ul><li><strong>Service notice</strong> for things everyone must know (terms, fees, downtime, a scam warning). Never put an offer in a service notice.</li>
<li><strong>News and offers</strong> only reach people who agreed to them, and each message has a stop link. Respect a “stop” straight away, including one sent to you on WhatsApp: switch it off on their account.</li>
<li>Make it personal: <code>{first_name}</code> and <code>{business_name}</code> are filled in for each person. Sellers also keep every message under the <strong>bell</strong> at the top of their pages.</li>
<li>Always tap <strong>Check who gets it</strong>, read the SMS preview and the cost, and <strong>send yourself a test</strong> before sending. A text can’t be taken back; <strong>Stop</strong> only cancels what hasn’t gone out yet.</li></ul>
<h3>Bank transfer payments and “Payment to check”</h3>
<p>Buyers can pay by bank transfer: their tracking page shows an account number for that order only, for the exact amount, valid for 30 minutes. The order moves to Paid only when our payment partner confirms the money, never because a buyer sends a screenshot or an alert. If a buyer says they paid, ask them to tap “I’ve sent the money” on their tracking page.</p>
<p>If a buyer sends the wrong amount, or pays an order that was already paid, the order shows <strong>Payment to check</strong> (Admin → Orders → payments to check), and the buyer is told not to send more. The Customer Relations Admin and the admin get an SMS. On the order:</p>
<ul><li><strong>Too much:</strong> Accept. The order is paid and the extra goes back to the buyer.</li>
<li><strong>Too little:</strong> Refund it (minus the ₦40/₦70 transfer fee). The buyer can then pay the right amount to a new account number. (A short payment can’t be accepted.)</li>
<li><strong>Paid twice:</strong> Refund the extra payment.</li></ul>
<p>Refunds are sent straight away: back to the account the buyer paid from, or to their refund account.</p>`,
    },
    {
      id: 'fees',
      title: 'Fees and the early-access code',
      html: `
<ul>
<li><strong>TrustGap fee:</strong> 4% of the item price, at least ₦1,000, at most ₦30,000. That is the only fee; nothing else is added on top. If anyone asks what it covers, just state the fee: we don’t break it down.</li>
<li>EscrowPay’s charges are paid by TrustGap out of that fee. The Ledger records them under <em>Costs</em> (payment processing).</li>
<li><strong>Refunds:</strong> every refund, whoever is at fault, is sent minus the bank transfer fee: ₦40, or ₦70 when the refund is above ₦50,000. The buyer is told the amount they will receive. The Ledger shows it as “Refund transfer fee”.</li>
<li><strong>Delivery:</strong> the courier’s price for the route and weight plus TrustGap’s handling margin (15%, at least ₦500, at most ₦2,000), shown before the link is sent.</li>
<li><strong>Minimum price:</strong> the item price must be at least twice the delivery fee for that route, so if a buyer refuses a correct item, what they paid covers both delivery trips. Sellers see the minimum on the create-link screen.</li>
<li>For each of delivery and fees, the seller chooses who pays: the buyer, the seller, or half each. The buyer sees it all before paying.</li>
</ul>
<h3>Early-access code EARLYGAP</h3>
<ul>
<li>Takes 50% off the TrustGap fee (never the delivery) on one deal.</li>
<li>A seller can use it on one link; a buyer on one order (it halves the buyer’s share of the fee only).</li>
<li>It doesn’t work if the seller pays the fee, or the link already has a reduced TrustGap fee. It ends on 28 February 2027 or after 1,000 uses.</li>
</ul>`,
    },
    {
      id: 'problems',
      title: 'Problems and disputes',
      html: `
<h3>How a problem is reported</h3>
<ul>
<li>The buyer uses <strong>Report a problem</strong> on their tracking page: before delivery, or within the inspection window after it.</li>
<li>For wrong, damaged, fake or not-as-described items, at least one photo is required (up to 2).</li>
<li>Disputes also open automatically when the seller misses the ship-by time, when the buyer refuses the parcel at the door, when the courier returns it, or when delivery isn’t confirmed within 7 days of dispatch (“not received”: check with the rider or courier and the buyer). A payout or refund that fails 3 times texts the admin, who retries it from the Ledger once the bank details are fixed.</li>
</ul>
<h3>One case, every side’s account</h3>
<p>There is only ever one case per problem. Whoever reports first opens it; the buyer, the seller and the rider (or Fez) then <strong>add their side</strong> to it from their own page, with photos. Nobody is told “a problem can’t be reported”. On the order page, <strong>Accounts</strong> lists every account in order, with photos and their checks, and says who hasn’t been heard from yet. If the accounts disagree about where the parcel is (e.g. the rider says they have it, the buyer says it was left with them), a warning shows: check with both and use <em>Book a return from the buyer</em> if needed.</p>
<h3>What you do</h3>
<ol>
<li>Contact anyone not heard from yet (the order page lists them) and ask them to add their side on their page. Be neutral; don’t take sides.</li>
<li>Ask for evidence: live photos taken with the <strong>TrustGap camera</strong> (on the buyer’s tracking page, and on the seller’s order page for a return) and the chat where the item was described. The seller’s <strong>dispatch photos</strong> are already on the order page, under the packing note; older orders may have none, so ask the seller for their own packing photos or video.</li>
<li>Write what you found in the task notes, with dates and who said what.</li>
<li>Mark the task done and tell the admin it is ready to decide.</li>
</ol>
<h3>How disputes are decided (by the admin, or by you with a “Decide a dispute” task)</h3>
<table>
<tr><th>Finding</th><th>Usual outcome</th></tr>
<tr><td>Seller at fault (wrong, fake, damaged, not as described, didn’t ship)</td><td>Full refund to the buyer (minus the ₦40/₦70 transfer fee). The seller is charged both delivery trips, added to what they owe.</td></tr>
<tr><td>Buyer refused a correct item, or changed their mind</td><td>Refund minus twice the delivery fee (the buyer accepted this in step 1).</td></tr>
<tr><td>Claim not supported</td><td>The seller is paid as normal.</td></tr>
</table>
<p>A seller who owes a charge sees <strong>Pay now</strong> on their dashboard; otherwise it comes out of their next payout. They can’t create new links while they owe money.</p>`,
    },
    {
      id: 'returns',
      title: 'Returns',
      html: `
<p><strong>Every item goes back to the seller before any refund is paid, whatever it costs.</strong> No refund while the buyer still has the item. Nobody sends anything back on their own: TrustGap books every return.</p>
<h3>The return PIN</h3>
<p>It works like delivery in reverse. The seller gets a 4-digit return PIN by SMS and on their order page. When the item arrives, they check it, then give the rider the PIN. That is the record that they have it back, and it releases any refund that was waiting.</p>
<h3>Refused at the door</h3>
<ol>
<li>The buyer checks the item, keeps their delivery PIN and refuses: the rider records it, or the buyer reports it on their tracking page and says where the parcel is.</li>
<li>If the rider has it, the same rider takes it straight back. If it was left with the buyer, a collection is booked automatically. The seller gives the return PIN on arrival.</li>
<li>If a refused parcel is with the buyer and no return shows on the order (e.g. a courier error), the admin uses <strong>Book a return from the buyer</strong> on the order page.</li>
<li>The admin reviews and decides who pays what. Money moves once the seller has it back and the decision is made.</li>
</ol>
<h3>Problem found during the inspection window</h3>
<ol>
<li>The buyer reports it with photos. The admin reviews and decides.</li>
<li>If the buyer is to be refunded, TrustGap books a courier to collect the item from the buyer. The buyer has <strong>3 days</strong> to hand it over, packed with everything that came with it.</li>
<li>The seller checks it and gives the rider the return PIN. The refund is then sent automatically.</li>
</ol>
<h3>When a return gets stuck</h3>
<ul>
<li><strong>Buyer not handing it over:</strong> remind them the refund waits for the item. After 3 days the admin page shows it as overdue; tell the admin.</li>
<li><strong>Seller not confirming:</strong> the seller can also tap “I already have it back”. If they say they have it but won’t confirm, tell the admin, who can mark it received.</li>
<li><strong>Item that came back isn’t right</strong> (swapped, damaged, parts missing): the seller <em>accepts</em> the parcel, but before giving the PIN taps “It came back, but it isn’t right” on their order page, describes the problem and takes photos with the TrustGap camera. The return is recorded as received (the item stays with the seller), the earlier decision is set aside, and a new dispute “Returned item isn’t what was delivered” opens. The refund stays on hold. The seller then gives the rider the PIN so the courier can close the job. If the seller already gave the PIN, it’s too late: the refund has gone, so they must check first.</li>
</ul>`,
    },
    {
      id: 'deciding',
      title: 'Deciding a dispute',
      html: `
<p>Only when the admin has assigned you a <strong>Decide a dispute</strong> task for that order. The task’s button opens the order with the evidence and the decision form. Your decision moves real money, so take your time.</p>
<h3>Before you decide</h3>
<ol>
<li><strong>Read the report</strong>: the category, the buyer’s description and their photos (tap to open full size).</li>
<li><strong>Read the deal</strong>: the item description, condition and listing photos, the seller’s <strong>dispatch photos</strong> and packing note, and the seller’s condition pledge. Compare the dispatch photos with the listing and with the buyer’s photos: same item, same colour, same parts, no damage before it left?</li>
<li><strong>Check delivery</strong>: when it was delivered, the courier’s status, the rider’s note if it was refused.</li>
<li><strong>Hear the seller</strong>: ask for the chat where they described the item, and any extra packing photos or video. Give them a fair chance to answer (a few hours, or a day if not urgent).</li>
<li><strong>Write down what you found</strong> in the task notes before deciding.</li>
</ol>
<h3>Reading the photo checks</h3>
<p>Under each evidence photo the order page says how it was taken:</p>
<ul>
<li><strong>✓ Taken with the TrustGap camera</strong>, with a stamp code and time: taken live, for this order, at that moment. The same code is printed on the photo itself; check they match.</li>
<li><strong>⚠ Chosen from the phone</strong>: the person didn’t use the camera (it may not work on their phone). Give it less weight, and ask for a live photo if it matters.</li>
<li><strong>⚠ No camera details</strong> or <strong>taken days earlier</strong>: possibly a screenshot, a forwarded picture or an old photo.</li>
<li><strong>⚠ Looks like the seller’s listing photo</strong> or <strong>a photo already sent</strong>: someone may be reusing a picture instead of showing the real item. Treat as a red flag.</li>
</ul>
<p>Dispatch photos get the same checks. A dispatch photo flagged as the seller’s listing photo means they didn’t photograph the real parcel: give it no weight.</p>
<p>A warning isn’t proof of lying, and a clean photo isn’t proof of the truth. Weigh the photos with the packing note, the courier’s records and what both sides say.</p>
<h3>Choosing the outcome</h3>
<table>
<tr><th>What the evidence shows</th><th>Preset to use</th></tr>
<tr><td>Wrong item, fake, damaged, not as described, missing parts, or the seller didn’t ship</td><td><em>Seller at fault</em>: full refund, seller charged both delivery trips.</td></tr>
<tr><td>The item matches the description and the buyer refused it or changed their mind</td><td><em>Buyer refused a correct item</em>: refund minus both delivery trips (the buyer accepted this before paying).</td></tr>
<tr><td>No real problem shown (e.g. normal wear, a size the buyer chose, no evidence)</td><td><em>Claim not supported</em>: the seller is paid as normal.</td></tr>
</table>
<p><strong>Returned item isn’t what was delivered</strong> (opened by the seller): compare the seller’s photos of what came back with the buyer’s photos and the listing. If the buyer swapped or damaged it, refuse or reduce the refund; the seller may be paid even though they have the item, because it isn’t the item they sent. If the seller’s claim doesn’t hold up, refund the buyer as originally decided.</p>
<p>The presets only fill in the amounts; you can adjust the deductions or the seller charge. The system refuses amounts that add up to more than the buyer paid. <strong>When the item goes back to the seller</strong> (refused at the door, or any refund after delivery), the seller can’t also be paid: they get the item back instead. So on a door refusal there is no “pay the seller” option: if the item was correct, use <em>Buyer refused a correct item</em>.</p>
<h3>Who is at fault, and the dispute fee</h3>
<p>Every decision says who is at fault. Each deal shows its dispute fee (4% of the item price, at least ₦1,000 and at most ₦15,000; older deals have none). The presets choose a fault for you; check it.</p>
<ul>
<li><strong>The buyer</strong>: the fee comes out of their refund. If they get nothing back, it isn’t charged.</li>
<li><strong>The seller</strong>: the fee comes out of their payout, or is added to what they owe (they can’t create links until it’s paid).</li>
<li><strong>The courier</strong> (lost or damaged it in transit) or <strong>no one / both</strong>: no fee. Use “no one” too when the buyer and seller agreed a solution between themselves.</li>
</ul>
<p>Enter the refund, payout and charge <em>before</em> the fee; the system applies it. The decision SMS tells both sides who was at fault and the fee.</p>
<h3>The decision log: what the evidence showed</h3>
<p>Every decision also asks two questions. They aren’t sent to the buyer or seller; they build a record so TrustGap can see which kinds of case are always decided the same way.</p>
<ul>
<li><strong>What did the evidence show?</strong> Pick the closest from the list: what arrived matches the listing and dispatch photos; it differs from the listing; intact in the dispatch photos but damaged on arrival; damage already visible in the seller’s own photos; fake or doesn’t work; the courier record shows it wasn’t delivered, or shows it was; not enough evidence from the person reporting; the evidence looks unreliable; the buyer changed their mind; the seller didn’t ship in time; the buyer and seller agreed. The presets pick one for you; check it. Use “Something else” only when nothing fits, and explain in the note.</li>
<li><strong>Could a fixed rule have made this decision?</strong> Yes if the facts were clear and anyone following the rules would have decided the same (e.g. the seller never shipped). No if you had to weigh conflicting accounts or doubtful photos.</li>
</ul>
<p>Answer honestly: nothing is decided automatically from these answers.</p>
<h3>The decision note</h3>
<p>Both sides get it by SMS, so write it plainly: what the evidence showed and why these amounts. Example: “The buyer’s photos show a torn sole on the left shoe, and the seller’s packing note doesn’t mention damage. Full refund; the seller pays both delivery trips.” Never write anything rude, personal or a guess.</p>
<h3>After you decide</h3>
<ul>
<li>If the buyer is refunded and had the item, a courier is booked to collect it, and the refund is sent once the seller has it back (see Returns).</li>
<li>Your task is marked done automatically, with the decision in its notes. The decision shows your name on the order.</li>
<li>A decision can’t be undone. If you’re unsure, add a note to the task and ask the admin instead of deciding.</li>
</ul>`,
    },
    {
      id: 'cr-admin',
      title: 'Customer Relations Admin',
      html: `
<p>The Customer Relations Admin (one person at a time) runs customer relations day to day. They log in at the team portal with their email, password <strong>and a code texted to their phone</strong>, and work on the admin pages.</p>
<ul>
<li><strong>Can:</strong> see every order, dispute, case account, evidence photo, return, seller and message; decide any dispute, whatever the amount; book, close or cancel returns; check a parcel with Fez; see Fez delivery codes (to help someone who lost the SMS); suspend a seller in an emergency (with a reason); add, reset and turn off customer relations members; create and assign tasks.</li>
<li><strong>Can’t:</strong> unsuspend sellers, clear debts, raise deal limits, retry payouts or refunds, open the Ledger or settings, or change the Customer Relations Admin account. Bank account numbers show only the last 4 digits.</li>
<li><strong>Alerts:</strong> every new dispute (from a buyer, seller, rider or courier) is texted to the Customer Relations Admin and the admin, with the case reference and a link. The admin also gets a text for every decision made by anyone else.</li>
<li><strong>WhatsApp:</strong> each open dispute has <em>WhatsApp buyer</em> and <em>WhatsApp seller</em> buttons that open a chat with the first message typed in. Use the TrustGap WhatsApp Business number, not a personal one.</li>
<li><strong>Profile photos</strong>: Admin → Sellers → <em>Profile photos to check</em>. Approve a seller’s photo or logo, or decline it with a reason: another business’s logo or someone else’s photo; too blurry, dark or small; shows a phone number, account number or social handle; or not suitable for a public profile. The seller is told either way.</li>
<li><strong>Dispute decision log</strong>: Admin → Orders shows how decisions group by report reason and finding, and offers a CSV download. A group marked as a possible rule is only a suggestion for the admin.</li>
<li><strong>Customer relations members</strong> decide a dispute only with a “Decide a dispute” task, and only on orders up to ₦200,000. Bigger ones go to the Customer Relations Admin or the admin.</li>
</ul>`,
    },
    {
      id: 'standard',
      title: 'Our support standard',
      html: `
<p>TrustGap’s promise: <strong>no surprises, no silence, no confusion about what happens next.</strong> Every customer should always know what is happening, what happens next, and who will help them.</p>
<ul>
<li><strong>Acknowledge every message within 15 minutes</strong> during working hours, even if the answer takes longer: “Thanks, I’m looking into this now.”</li>
<li><strong>Give a reference every time.</strong> For a problem report it is the case reference on the order page (for example TG-7K2P9Q-C12); otherwise the order reference. Ask them to quote it.</li>
<li><strong>Give a realistic time</strong> for the next update, and keep it. Case messages promise an update within 24 hours of a report.</li>
<li><strong>Never leave anyone guessing.</strong> If there is no news by the time you promised, still write: “We are still working on this. Your case has not been forgotten. Our next update will be by [time].”</li>
<li><strong>Never promise an outcome</strong> (“you’ll get a refund”). Promise clarity and the process: what happens next and when.</li>
<li><strong>Escalate to the admin straight away</strong>: payments and payouts, delivery problems you can’t resolve with the courier, suspected fraud, threats, and anything legal.</li>
</ul>
<h3>Small touches that matter</h3>
<ul>
<li>A short welcome to each new seller: offer to help with their first link.</li>
<li>For a first-time buyer on a big order, a message when it ships: “Your item is on its way; we’re watching it for you.”</li>
<li>After a completed order, a thank-you and a quick “How did it go?”.</li>
</ul>`,
    },
    {
      id: 'scripts',
      title: 'Common questions and how to answer',
      html: `
<dl>
<dt>“The payment page or bank app says Tubalcain Ads Enterprise. Is this a scam?”</dt>
<dd>No. TrustGap is a trading name of Tubalcain Ads Enterprise, the registered business that runs it, and some payment screens show the registered name. Only pay through a trustgap.co link, to the account number shown on the TrustGap page for that order.</dd>
<dt>“Is this link real?” / “Is this receipt real?”</dt>
<dd>Send them to <strong>Check a link</strong> on trustgap.co (link-check.html). It reads the link without opening it, warns about lookalike addresses, and for a real pay or request link confirms with TrustGap that the deal exists. For a receipt, they paste the code or scan the QR code. Real links always start with https://trustgap.co. Never confirm a link just by looking at it in a chat.</dd>
<dt>“Why can’t I book the pickup?” (seller)</dt>
<dd>They need 2 photos of the item and its packaging first, taken with the TrustGap camera on the order page (the browser asks for camera permission once). If the camera won’t open, they can choose photos from the phone, but those are marked as not taken live. The photos protect them if a buyer later says the item was wrong or damaged.</dd>
<dt>“I got a message that my payout account was changed” or “…a new device logged in” (seller)</dt>
<dd>If it was them, nothing to do. If not, treat it as urgent: tell them not to share any login code, and pass it to the admin straight away so the account can be suspended while it’s checked. Never change bank details for them.</dd>
<dt>“It says Verify you are human” / “The security check couldn’t load.”</dt>
<dd>Tap the box once. If it won’t load, try another browser, turn off a VPN or ad blocker, or switch between Wi-Fi and mobile data.</dd>
<dt>“My profile photo was declined.” (seller)</dt>
<dd>The reason is in their notification. They can upload a new one in Settings (up to 5 times a day). Until one is approved, buyers see their initial.</dd>
<dt>“The Ask TrustGap chat told me …”</dt>
<dd>The chat bubble on the website is an automatic assistant. It can be wrong and it can’t see orders. If what it said doesn’t match the rules or the order page, go by the order page and this manual, and tell the admin so the assistant can be corrected.</dd>
<dt>“I’ve paid. Where is my item?”</dt>
<dd>Check the order. If Paid: the seller has until the ship-by time to hand it to the courier, or the case comes to TrustGap. If Shipping: give the courier status.</dd>
<dt>“How do invites and half-fee deals work?”</dt>
<dd>Each seller has an invite link in Settings (it also pops up on their dashboard after they log in). A seller who joins with it gets 50% off the TrustGap fee on their first 2 deals (“half-fee deals”). The inviter gets a half-fee deal when that seller completes their first protected deal (item ₦10,000 or more, no dispute). Half-fee deals are used on the next link automatically (they can untick it), take 50% off the TrustGap fee (never the delivery), can’t be combined with the early-access code, and expire after 90 days. Rewards are blocked for the same person (same bank account, identity or phone). After 5 successful invites a seller becomes a TrustGap Ambassador, and buyers see the badge. There is no monthly limit on rewards.</dd>
<dt>“I’m a buyer. How do I earn rewards for inviting people?”</dt>
<dd>From the day after the EARLYGAP offer ends (28 February 2027). After a completed order, the buyer’s tracking page shows their own code (TGB-XXXXXX) with “Invite a buyer” and “Invite a seller” buttons. A friend who types the code in “Have a code?” on their first TrustGap order gets 50% off their share of the TrustGap fee. A seller who signs up with the buyer’s link gets 50% off their first 2 deals. When that friend’s first deal completes (item ₦10,000 or more, no dispute), the buyer earns 50% off their own share of the TrustGap fee on a later order: they type their own code when they pay. Each reward lasts 90 days; one code per order; no limit on how many they earn. No reward if the inviter was the buyer or seller on that deal. Admin → Sellers → “Top buyer inviters”.</dd>
<dt>“How do early-access invites work?”</dt>
<dd>Everyone who joins the early-access list (or says yes at the end of the survey) gets an invite link. Friends who join with it are counted straight away. Rewards come after launch, for each friend who then uses TrustGap with a verified phone (a seller account or a paid order): a half-fee deal for sellers (up to 5), or one more use of EARLYGAP for buyers (up to 3). Seller rewards are added when the member signs up with the same phone number. Admin → Sellers shows the top early-access inviters.</dd>
<dt>“Can I use TrustGap before launch?”</dt>
<dd>Before launch, seller sign-up is by invitation (when SOFT_LAUNCH is on). The admin lets early-access members in one at a time from CRM → the member’s page → “Let in before launch”; they get an SMS (and email) with the sign-up link and must sign up with the same phone number. Anyone else trying to sign up is pointed to the early-access list. Buyers never need an account: they can pay any seller’s link.</dd>
<dt>“Stop sending me the early-access emails.”</dt>
<dd>Every early-access email has a “Stop these emails” link at the bottom. If they ask you instead, open their CRM contact page and tap “Stop sequence for this person”. The emails also stop by themselves once they sign up as a seller or pay for an order.</dd>
<dt>“I got an SMS from TrustGap about early access. How do I stop them?”</dt>
<dd>Every early-access text has a “Stop” link at the end: opening it and confirming stops all TrustGap news to that number and email. If they can’t, open their CRM contact page and stop it for them, and tell the admin.</dd>
<dt>Two CRM contacts for one early-access person</dt>
<dd>Someone who gave a WhatsApp number once and only an email the next time can show up twice. CRM → Overview lists them under “Possible duplicates”. Check it’s the same person (same name, close sign-up times), then tap Merge. Both invite codes keep working.</dd>
<dt>“When will my item arrive?”</dt>
<dd>The estimated delivery date is on their tracking page (and in their SMS). It comes from Fez’s timelines: within the same state 1–2 days after pickup (up to 3 for remote areas), to another state 3–7 working days. It’s an estimate, not a promise; during the festive season deliveries can take a little longer. If it’s past the latest date, check the order with Fez and tell the admin.</dd>
<dt>“I didn’t get / lost the Fez delivery code.”</dt>
<dd>With Fez, the code is texted by Fez Delivery when the rider is dispatched (not before), and it also shows on the buyer’s tracking page. If it isn’t there yet, the item hasn’t been dispatched. If it should be, tell the admin, who can see it on the order page or in the Fez business portal. Never read the code to anyone but the buyer, on their own number.</dd>
<dt>“I lost my delivery PIN.”</dt>
<dd>It is in their SMS and on their tracking page (the link in their SMS). <strong>Never ask for the PIN and never read it out</strong>; only the buyer gives it to the rider.</dd>
<dt>“The rider wants the PIN before I see the item.”</dt>
<dd>Don’t give it. Check the item first. If the rider won’t wait, refuse the delivery and contact us.</dd>
<dt>“The seller asked me to pay them directly to make it faster.”</dt>
<dd>Don’t. Outside the TrustGap link we can’t help. Note the seller in your task so the admin can review them.</dd>
<dt>“When will I get my refund?”</dt>
<dd>After the decision and, if the item is coming back, once the seller has it. Then it is sent straight away; it usually arrives the same day (banks can take up to 1–3 working days), back to the account they paid from or to the refund account they gave in step 2.</dd>
<dt>“When will I get paid?” (seller)</dt>
<dd>When the buyer confirms, or automatically when the inspection window ends with no problem reported. Then it is sent straight away and usually arrives within minutes (a bank can occasionally take up to a working day).</dd>
<dt>“The seller didn’t fill in my request.” (buyer request)</dt>
<dd>The request stays open for 72 hours. The buyer can send the seller the link again. Nothing has been paid yet, so nothing needs refunding.</dd>
<dt>“Can I cancel?” (buyer, before dispatch)</dt>
<dd>Take the details and pass to the admin. Once dispatched, they follow the refusal or return process instead.</dd>
</dl>`,
    },
    {
      id: 'rules',
      title: 'Rules for the team',
      html: `
<ul>
<li><strong>Never ask for</strong> a card PIN, OTP, password, delivery PIN, return PIN or login code. Nobody at TrustGap ever needs them.</li>
<li><strong>Privacy:</strong> never give a buyer’s address, phone or refund account to the seller, or the seller’s details to the buyer, beyond what the order already shows them. Don’t copy customer data into personal chats or notes.</li>
<li>Use the official TrustGap phone or WhatsApp and email, not your personal accounts.</li>
<li>Write everything important in the task notes: who you spoke to, when, what they said, what evidence you got. The notes are the record if a case is challenged.</li>
<li>Be polite and neutral. Don’t argue, don’t blame, don’t promise outcomes.</li>
<li>Decide a dispute only with a “Decide a dispute” task for that order, and never one involving a friend, relative or a business you have a link to. If that happens, tell the admin and don’t decide it.</li>
<li>If a seller tells you their account is suspended: they can’t create links, their open links don’t take payments and their payouts are held until the admin lifts it. They should still send items buyers have already paid for. Only the admin suspends or unsuspends; pass questions to them.</li>
<li><strong>Pass to the admin straight away</strong> if: someone threatens legal action or the police; you suspect fraud or a fake identity; someone asks to change bank details; a payment looks missing or doubled; anyone is in danger; a journalist or regulator contacts you.</li>
<li>Never say a seller is safe because they have a badge, a trust profile or receipts. Say what TrustGap checked (identity) and that paying through the link is what protects the buyer.</li>
<li>Marketing messages go only to people who ticked “Send me TrustGap news and offers” (the Marketing contacts tab). Never add anyone else.</li>
</ul>`,
    },
    {
      id: 'portal',
      title: 'Using the team portal',
      html: `
<ol>
<li>Log in at <strong>/team/</strong> with your email and password. The first time, and after a reset, you must choose a new password (at least 10 characters).</li>
<li><strong>My tasks</strong> shows what the admin assigned you: high priority and soonest due first. Overdue tasks are marked.</li>
<li>Move a task to <em>In progress</em> when you start and <em>Done</em> when finished. Add notes as you go.</li>
<li>A <strong>Decide a dispute</strong> task has a button <em>Review evidence and decide</em>. See the section “Deciding a dispute”.</li>
<li>If a task is about an order, <strong>Open order</strong> shows its status, item, both sides’ contact details, delivery, any dispute and return, and the timeline. It is read only, and you can only open orders your tasks are about.</li>
<li>Pages update themselves every 30 seconds while open (“Live · updated …” at the top). If you’re typing when something changes, a bar offers the update instead, so you never lose what you wrote.</li>
<li>Log out when you finish, especially on a shared device. Sessions end after 12 hours.</li>
</ol>
<p>Forgot your password? Ask the admin to reset it.</p>`,
    },
    {
      id: 'glossary',
      title: 'Glossary',
      html: `
<dl>
<dt>Deal link</dt><dd>The payment link a seller creates for one item and one buyer.</dd>
<dt>Delivery PIN / delivery code</dt><dd>The code the buyer gives the rider after checking the item; it marks the order delivered. With Fez, Fez makes it and texts it to the buyer at dispatch (also on their tracking page). With our own riders, it’s TrustGap’s 4-digit PIN, sent when they pay.</dd>
<dt>Return PIN / return code</dt><dd>The seller’s code given to the rider when a returned item reaches them, after checking it. With Fez it’s Fez’s code for the return, texted to the seller and shown on their order page.</dd>
<dt>Inspection window</dt><dd>Time after delivery to report a hidden problem: 12 hours, 24 hours (the usual), 2 days or 3 days, chosen by the seller and shown before the buyer pays.</dd>
<dt>Ship-by time</dt><dd>The deadline for the seller to hand the item to the courier.</dd>
<dt>Packing note</dt><dd>The seller’s description of what they packed, written when booking pickup.</dd>
<dt>Dispatch photos</dt><dd>The 2 or 3 photos of the item and its packaging the seller takes with the TrustGap camera before booking pickup.</dd>
<dt>Finding</dt><dd>What the evidence showed in a dispute, chosen from a fixed list when deciding. Kept in the decision log.</dd>
<dt>Buyer request</dt><dd>A deal started by the buyer: they enter the item and price, the seller fills it in, then the buyer pays.</dd>
<dt>Trust profile</dt><dd>A verified seller’s public page at trustgap.co/s/&lt;name&gt;.</dd>
<dt>Receipt code</dt><dd>The code on a shared receipt (TG-ABCDE-FGHJK) that anyone can check on trustgap.co.</dd>
<dt>Payout</dt><dd>The seller’s money sent from our payment partner to their verified bank account, straight after release.</dd>
<dt>Seller charge / debt</dt><dd>An amount a seller owes after losing a dispute. Paid on the dashboard or taken from the next payout.</dd>
<dt>Dispute fee</dt><dd>Paid only by whoever is at fault when TrustGap decides a dispute: 4% of the item price, at least ₦1,000 and at most ₦15,000. Shown on the deal before anyone pays.</dd>
<dt>Deal limit</dt><dd>Sellers can create links up to ₦1,000,000. For more, they contact support; the admin checks the deal and raises that seller’s limit.</dd>
<dt>Delivery fee</dt><dd>TrustGap’s price for booking, tracking and handling the delivery. If asked, it covers TrustGap arranging and following the delivery for them, so they don’t deal with the courier.</dd>
<dt>Test mode</dt><dd>A demonstration setup where no real money moves. A yellow bar shows at the bottom of every page.</dd>
</dl>`,
    },
  ],
};
