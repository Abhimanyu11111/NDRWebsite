# NDR VDR Portal — QA Test Report

Test date: 17 Dec 2026 · Environment: local (backend :5001, frontend :5173, MySQL test data from `npm run seed`)

**Result: 201 test cases run, 193 pass, 8 fail.** All 8 failures need a decision from the team; they are listed in section 3. In the first run, 14 more bugs were found and fixed (section 2).

## How it was tested

- **API tests (136 cases):** auth, registration, password reset, booking rules, pricing, payment, admin, security. They call the real backend the way the frontend does: the password is RSA-encrypted and the captcha token is signed with the server secret.
- **Email:** every email went to a local SMTP sink, not to AWS SES. Each email was read and checked: the OTP, the reset link, and the booking/payment/cancel emails.
- **Payment:** the CCAvenue callback was simulated with the real working-key encryption. Cases covered: success, failure, user abort, wrong amount, duplicate callback, 3 failures, and paying after the slot has been taken.
- **Browser tests (65 cases):** headless Chrome.
  - Every public page loads with no console errors and no horizontal scroll.
  - Mobile at 390 px.
  - Pages that need login send you to the login page.
  - User journey: login → Book VDR → Account → payment result pages → logout → the Back button.
  - Admin journey: login → all 8 admin pages → sign-out.

## Features covered

| Area | What it does |
|---|---|
| Registration | Official email only (Gmail etc. blocked) → 6-digit OTP email (30 min, 5 attempts, 60 s resend) → form with ID-proof upload (JPG/PNG/PDF, 5 MB, file content checked) → account is PENDING until an admin approves |
| Login | Captcha (case-sensitive, one use) + password encrypted with RSA and a one-time nonce → HttpOnly cookie (30 min) → one session per user. Limits: 5 tries per IP+email and 30 per IP, per 15 min |
| Password | Forgot password (generic reply, 30-min single-use link by email), reset, change password (signs you out everywhere) |
| Booking | 24 h / multi-day (1–4 days) or 8 hours; at least 3 and at most 90 days ahead; no start on a gazetted holiday; weekend needs a notice; ₹50 per working day after 3; unpaid hold expires after 15 min (cron) |
| Payment | CCAvenue (AES). The amount always comes from the server. Callback is idempotent, checks the amount, allows 3 retries (an abort is not counted) and flags a refund if the slot was lost. Success → booking CONFIRMED, datasets locked, invoice PDF, email to user, notification to admin |
| Admin | Dashboard, bookings (filters/export), booking details, users, rooms, payments (retry), dataset locks (release), notifications, registration approve/reject (with emails) |
| Cron (every minute) | Expires unpaid holds, completes finished bookings, enforces the 96-hour access window, releases expired locks |


## 1. Must do before deploy (not code: repo and server)

| # | Issue | Why it matters | What to do |
|---|---|---|---|
| S1 | `backend/.env` is committed to git. It holds the AWS SES SMTP password, the CCAvenue working key and the JWT secret | Anyone with repo access can send mail as the portal, forge login tokens and decrypt payment data | Rotate the SES credentials, the CCAvenue working key and `JWT_SECRET` (it is only 17 characters; use 64+ random characters). Then `git rm --cached backend/.env` and add it to `.gitignore` |
| S2 | 5 identity documents (ID proofs) are committed under `backend/uploads/identity_certificates/` | Personal ID documents in source control is a privacy (DPDP) problem | Remove them from git (and from git history) and add `backend/uploads/` to `.gitignore` |
| S3 | Server `.env` URLs: locally `CCA_REDIRECT_URL` points to port 5000 and `CCA_CANCEL_URL` to `localhost:3000/payment-failed`. That route does not exist; the app uses `/payment-failure` | If the user cancels on CCAvenue, they land on a 404 | On the deploy server set `CCA_REDIRECT_URL=https://<domain>/api/payment/callback` and `CCA_CANCEL_URL=https://<domain>/payment-failure` |

## 2. Bugs found and fixed in this pass (verified by re-running the tests)

| # | Severity | Bug | Fix |
|---|---|---|---|
| F1 | Critical | **No new user could register.** Every registration gave a 500 error because the `notifications.type` column had no `REGISTRATION` value, so MySQL rejected the insert | Added the value to the model. A startup step (`src/config/notificationTypeSchema.js`) adds it to existing databases (no manual SQL needed) |
| F2 | Critical | **Payments could not start.** The code read `CCAVENUE_*` env variables but `.env` and `.env.example` use `CCA_*`, so every "Pay" click gave a 500 | The code now reads both names. If the settings are missing, it gives a clear 503 and logs which settings |
| F3 | High | Anyone could download invoice PDFs (name, email, amount) from `/invoices/invoice_<booking-id>.pdf` without logging in | Removed the public static route. No page used it |
| F4 | High | A deactivated user stayed logged in and could keep booking until their token expired | Deactivation now ends the session at once |
| F5 | High | An inactive (closed) room could still be booked through the API | Booking and preview now reject inactive rooms |
| F6 | High | When an admin cancelled a booking, its dataset locks stayed ACTIVE | Locks are released on cancel or complete, and the user gets a cancellation email |
| F7 | Medium | "Slot available" emails went to every subscriber of the room, even for different dates, and their subscription was then closed | Only subscribers whose dates overlap the freed slot are emailed. The person who cancelled is not emailed |
| F8 | Medium | Cancelling a booking sent no email (the template existed but was never used) | The user now gets the "Booking Cancelled" email |
| F9 | Medium | Login told an attacker that an account was pending, rejected or deactivated, and admin-login told them it was a user account, even with a **wrong** password | The password is checked first. Account status is only shown after a correct password |
| F10 | Medium | No per-IP limit: one IP could try one password against unlimited accounts (password spraying) | 30 login attempts per IP per 15 min, in addition to the 5 per IP+email |
| F11 | Low | Admin user-status API: any typo deactivated the user, a wrong id reported success, and an admin could deactivate themselves | Only "Active"/"Inactive" are accepted, an unknown user gives 404, and an admin cannot deactivate their own account |
| F12 | Low | A room could be created with a ₹0 day rate | The day rate must be greater than 0 |
| F13 | Low | A refused CORS origin returned a 500 error. A logged-in user who opened an admin URL saw an empty admin panel | 403 "Origin not allowed". The user is now sent to the admin login |
| F14 | Low | Site favicon was hot-linked from `www.ndrdgh.gov.in`, whose SSL certificate has expired, so browsers showed no tab icon | The same NDR icon is now served locally from `public/favicon.ico` |

Also fixed: the seed data gave pending and rejected users `is_active = 1`, so they never appeared in "Registration requests".

## 3. Open items: team decision needed (these are the 8 failing tests)

| # | Test | Issue | Suggestion |
|---|---|---|---|
| D1 | RM-04, BR-04 | **The holiday list ends on 25 Dec 2026.** Bookings open 90 days ahead, so **26 Jan 2027 (Republic Day) can be booked today** | Add the official DGH 2027 gazetted holiday list to `GOVT_HOLIDAYS` in `backend/utils/bookingRules.js` (or move it to a DB table). It has to be the official list, so I did not fill it in |
| D2 | BK-04 | A 4-day booking (Mon 09:00 → Fri 09:00, 96 h) counts 5 working days because the end day is counted, so ₹50 extra is charged | Decide: count booked days by 24-hour blocks, not by calendar dates touched |
| D3 | AM-05 | An admin can set an unpaid booking to CONFIRMED (the payment stays PENDING and datasets are not locked) | If offline or manual payment is allowed, add a "mark as paid" step. Otherwise block CONFIRMED unless the payment is SUCCESS |
| D4 | AN-02 | The admin notification feed also shows messages meant for users ("Your booking … has been confirmed"). Users have no screen to read these | Either build a user notifications screen, or stop writing user messages into the admin feed |
| D5 | AR-01 | The admin room list hides inactive rooms, so a closed room cannot be seen or re-opened from the panel | Show inactive rooms with a "Re-open" action |
| D6 | AR-03 | A room with future paid bookings can be deactivated without a warning | Warn, or block until those bookings are moved |
| D7 | PY-02 | Same as S3: the callback/cancel URLs in `.env` | Set them on the server |

Gaps that the tests did not cover:

- The Contact page form does not work (no backend route). Out of scope for this release, as decided by the team.
- **The admin has no button to activate or deactivate a user.** The API exists, but the Users page has no button for it.
- The seed password `Test@1234` is shorter than the app's own 12-character rule. This only matters for local test data.

## 4. Test cases and results

### AUTH – Login / Logout / Session

| ID | Test case | Result |
|---|---|---|
| AU-01 | Captcha endpoint returns PNG image + signed token | ✅ Pass |
| AU-02 | Wrong captcha answer is rejected | ✅ Pass |
| AU-03 | A captcha token cannot be used twice | ✅ Pass |
| AU-04 | Valid user login sets an HttpOnly session cookie | ✅ Pass |
| AU-05 | Login response does not expose password hash or token in body | ✅ Pass |
| AU-06 | Wrong password → generic error | ✅ Pass |
| AU-07 | Unknown email → same generic error (no account enumeration) | ✅ Pass |
| AU-08 | Pending user cannot log in | ✅ Pass |
| AU-09 | Pending/rejected status is NOT revealed when the password is wrong (enumeration) | ✅ Pass |
| AU-10 | Rejected user cannot log in | ✅ Pass |
| AU-11 | Deactivated user cannot log in | ✅ Pass |
| AU-12 | Plain-text (unencrypted) password is refused | ✅ Pass |
| AU-13 | Replayed encrypted password (same nonce) is refused | ✅ Pass |
| AU-14 | Profile works with session cookie; no password hash in profile | ✅ Pass |
| AU-15 | Logging in again elsewhere ends the first session (single session) | ✅ Pass |
| AU-16 | Logout invalidates the session cookie on the server | ✅ Pass |
| AU-17 | Tampered / forged JWT is rejected | ✅ Pass |
| AU-18 | No cookie → user and admin APIs return 401 | ✅ Pass |

### AUTH – Admin login

| ID | Test case | Result |
|---|---|---|
| AD-01 | Admin login works | ✅ Pass |
| AD-02 | Normal user cannot log in on admin login | ✅ Pass |
| AD-03 | Admin login with a user email + wrong password does not reveal it is a user account | ✅ Pass |
| AD-04 | User session cannot call admin APIs | ✅ Pass |
| AD-05 | Admin and user sessions are independent | ✅ Pass |

### AUTH – Rate limiting

| ID | Test case | Result |
|---|---|---|
| RL-01 | 6th login attempt in 15 min (same IP+email) is blocked with 429 | ✅ Pass |
| RL-02 | Same IP can still log in with a different email (limit is per IP+email) | ✅ Pass |
| RL-03 | Password-spray: one IP trying 35 different emails gets blocked | ✅ Pass |

### AUTH – Forgot / Reset / Change password

| ID | Test case | Result |
|---|---|---|
| PW-01 | Forgot password for unknown email gives generic message and sends no mail | ✅ Pass |
| PW-02 | Forgot password for a real user sends a reset email with a link | ✅ Pass |
| PW-03 | Reset link validates | ✅ Pass |
| PW-04 | Weak new password is refused | ✅ Pass |
| PW-05 | Reset with a strong password works; old password stops working; new one works | ✅ Pass |
| PW-06 | Reset link cannot be used a second time | ✅ Pass |
| PW-07 | Change password: wrong current password refused | ✅ Pass |
| PW-08 | Change password works and logs the session out; then restore seed password | ✅ Pass |

### REGISTRATION – OTP + form + approval

| ID | Test case | Result |
|---|---|---|
| RG-01 | OTP refused for free email domains (gmail etc.) | ✅ Pass |
| RG-02 | OTP refused for an already-approved account | ✅ Pass |
| RG-03 | OTP email is sent to an official email | ✅ Pass |
| RG-04 | Resend within 60 s is blocked | ✅ Pass |
| RG-05 | Wrong OTP shows remaining attempts | ✅ Pass |
| RG-06 | Correct OTP returns a verification token | ✅ Pass |
| RG-07 | Registration without verified email is refused | ✅ Pass |
| RG-08 | Weak password refused at registration | ✅ Pass |
| RG-09 | Fake PDF (text file named .pdf) refused | ✅ Pass |
| RG-10 | Double extension file (id.php.pdf) refused | ✅ Pass |
| RG-11 | HTML/script characters in name refused | ✅ Pass |
| RG-12 | Invalid Indian phone refused | ✅ Pass |
| RG-13 | Valid registration with PDF certificate succeeds (201) | ✅ Pass |
| RG-14 | Newly registered user is blocked from login until approved | ✅ Pass |
| RG-15 | Admin sees the application in pending registrations | ✅ Pass |
| RG-16 | Admin can open the uploaded certificate | ✅ Pass |
| RG-17 | Admin sees a registration notification | ✅ Pass |
| RG-18 | Approve sends approval email and user can log in | ✅ Pass |
| RG-19 | Reject pending applicant sends rejection email with reason | ✅ Pass |
| RG-20 | Approve an already active user is refused | ✅ Pass |

### SECURITY – headers, input, errors

| ID | Test case | Result |
|---|---|---|
| SE-01 | Security headers present (CSP, X-Frame-Options, nosniff, no X-Powered-By) | ✅ Pass |
| SE-02 | CORS: unknown origin is refused | ✅ Pass |
| SE-03 | CORS: refused origin gets a clean 403, not a 500 | ✅ Pass |
| SE-04 | TRACE method blocked | ✅ Pass |
| SE-05 | SQL injection in block search is harmless | ✅ Pass |
| SE-06 | Payload with template/HTML characters rejected | ✅ Pass |
| SE-07 | Request body over 1 MB refused | ✅ Pass |
| SE-08 | Unknown API route → generic 404 JSON | ✅ Pass |
| SE-09 | Internal error details are not returned to the client (user profile error path) | ✅ Pass |

### ROOMS & CALENDAR (public / user)

| ID | Test case | Result |
|---|---|---|
| RM-01 | Public room list shows only active rooms | ✅ Pass |
| RM-02 | Inactive room not available by id | ✅ Pass |
| RM-03 | Holidays endpoint needs login | ✅ Pass |
| RM-04 | Holiday list covers the whole 90-day booking window (today 17 Dec 2026 → 17 Mar 2027) | ❌ Fail |
| RM-05 | Calendar returns slots without any user details | ✅ Pass |

### BOOKING – pricing preview

| ID | Test case | Result |
|---|---|---|
| BK-01 | Preview 1 day Room C = ₹4,000 | ✅ Pass |
| BK-02 | Preview 8 hours Room A = 800 × 8 = ₹6,400 | ✅ Pass |
| BK-03 | Preview 8 hours Room D (no hourly rate) = 4500 / 3 = ₹1,500 | ✅ Pass |
| BK-04 | Preview 4 full days (96 h, Mon–Fri 09:00) counts 4 working days, not 5 | ❌ Fail |

### BOOKING – rules

| ID | Test case | Result |
|---|---|---|
| BR-01 | Less than 3 days in advance refused | ✅ Pass |
| BR-02 | More than 90 days ahead refused | ✅ Pass |
| BR-03 | Gazetted holiday (25 Dec 2026) refused | ✅ Pass |
| BR-04 | Republic Day 26 Jan 2027 refused | ❌ Fail |
| BR-05 | Weekend without notice refused | ✅ Pass |
| BR-06 | Longer than 4 days refused | ✅ Pass |
| BR-07 | 8-hour booking that is not exactly 8 h refused | ✅ Pass |
| BR-08 | Less than 24 h multi-day refused | ✅ Pass |
| BR-09 | End before start refused | ✅ Pass |
| BR-10 | Unknown booking type refused | ✅ Pass |
| BR-11 | Invalid room id refused | ✅ Pass |
| BR-12 | Inactive room (Room E) cannot be booked | ✅ Pass |
| BR-13 | Invalid dataCatalogue refused | ✅ Pass |

### BOOKING – create, conflict, cancel

| ID | Test case | Result |
|---|---|---|
| BC-01 | Create valid booking → 201 PENDING with server price | ✅ Pass |
| BC-02 | Another user cannot book an overlapping slot (409) | ✅ Pass |
| BC-03 | Back-to-back booking (starts when previous ends) allowed | ✅ Pass |
| BC-04 | Same user re-booking same slot replaces own unpaid hold | ✅ Pass |
| BC-05 | Calendar shows the new hold | ✅ Pass |
| BC-06 | My bookings shows only my own bookings | ✅ Pass |
| BC-07 | User cannot cancel someone else's booking | ✅ Pass |
| BC-08 | User cannot pay for someone else's booking | ✅ Pass |
| BC-09 | Owner can cancel; cancelling twice gives 409 | ✅ Pass |
| BC-10 | Cancel sends the user a cancellation email | ✅ Pass |
| BC-11 | Weekend booking with notice is accepted | ✅ Pass |
| BC-12 | Payment initiate on own pending booking (CCAvenue config) | ✅ Pass |
| BC-13 | Admin can view booking details; user cannot | ✅ Pass |
| BC-14 | Invoice files are not downloadable without login | ✅ Pass |

### PAYMENT – CCAvenue initiate + callback (simulated gateway)

| ID | Test case | Result |
|---|---|---|
| PY-01 | Initiate returns encrypted request with server amount and correct callback URL | ✅ Pass |
| PY-02 | Redirect/cancel URLs point at the running backend/frontend | ❌ Fail |
| PY-03 | Callback with tampered amount is refused | ✅ Pass |
| PY-04 | Callback with garbage encResp does not crash (redirects to failure) | ✅ Pass |
| PY-05 | Successful payment confirms booking, locks datasets, emails user, notifies admin | ✅ Pass |
| PY-06 | Duplicate callback is idempotent (no double processing) | ✅ Pass |
| PY-07 | Paid booking cannot be paid again | ✅ Pass |
| PY-08 | Invoice PDF generated after payment | ✅ Pass |
| PY-09 | User sees payment in their payment history | ✅ Pass |
| PY-10 | User abort is not counted as a failure; booking stays payable | ✅ Pass |
| PY-11 | 3 real failures cancel the booking and block further payment | ✅ Pass |
| PY-12 | Admin payment stats reflect the new success and failures | ✅ Pass |
| PY-13 | Admin 'Allow retry' reopens a failed payment and user can pay again | ✅ Pass |
| PY-14 | Payment success after the hold expired and slot was taken → refund flagged, user told | ✅ Pass |

### ADMIN – dashboard & bookings

| ID | Test case | Result |
|---|---|---|
| AM-01 | Dashboard counts match the database | ✅ Pass |
| AM-02 | Bookings list filters by status; invalid status → 400 | ✅ Pass |
| AM-03 | Bookings pagination: limit is honoured and capped | ✅ Pass |
| AM-04 | Booking details for unknown id → 404 | ✅ Pass |
| AM-05 | Admin cannot mark an UNPAID booking as CONFIRMED | ❌ Fail |
| AM-06 | Admin cancelling a booking releases its dataset locks | ✅ Pass |
| AM-07 | Invalid booking status value refused | ✅ Pass |

### ADMIN – users

| ID | Test case | Result |
|---|---|---|
| AU-01 | User list has no password hashes | ✅ Pass |
| AU-02 | Deactivating a user ends their current session immediately | ✅ Pass |
| AU-03 | Reactivated user can log in again | ✅ Pass |
| AU-04 | Admin cannot deactivate their own account | ✅ Pass |
| AU-05 | Status update for a non-existent user → 404 | ✅ Pass |
| AU-06 | Unknown status value refused (not silently treated as Inactive) | ✅ Pass |

### ADMIN – payments, locks, notifications, rooms

| ID | Test case | Result |
|---|---|---|
| AP-01 | Payments list + date filter | ✅ Pass |
| AP-02 | Payment stats endpoint | ✅ Pass |
| AP-03 | Retry only allowed for FAILED payments | ✅ Pass |
| AL-01 | Dataset locks list + release | ✅ Pass |
| AN-01 | Notifications: read / unread / delete / read-all | ✅ Pass |
| AN-02 | Admin notification feed contains only admin-facing items | ❌ Fail |
| AR-01 | Rooms admin list includes inactive rooms | ❌ Fail |
| AR-02 | Create room with missing/negative price refused | ✅ Pass |
| AR-03 | Delete room with future confirmed bookings is refused | ❌ Fail |
| AR-04 | User cannot call room admin APIs | ✅ Pass |

### UI – every public page renders without errors

| ID | Test case | Result |
|---|---|---|
| UP/login | Page /login loads | ✅ Pass |
| UP/Register | Page /Register loads | ✅ Pass |
| UP/forgot-password | Page /forgot-password loads | ✅ Pass |
| UP/reset-password?token=abc | Page /reset-password?token=abc loads | ✅ Pass |
| UP/about | Page /about loads | ✅ Pass |
| UP/objective | Page /objective loads | ✅ Pass |
| UP/contact | Page /contact loads | ✅ Pass |
| UP/operationalModel | Page /operationalModel loads | ✅ Pass |
| UP/salientFeatures | Page /salientFeatures loads | ✅ Pass |
| UP/policies | Page /policies loads | ✅ Pass |
| UP/sedimentaryBasins | Page /sedimentaryBasins loads | ✅ Pass |
| UP/help | Page /help loads | ✅ Pass |
| UP/researchInvest | Page /researchInvest loads | ✅ Pass |
| UP/technologybehindNDR | Page /technologybehindNDR loads | ✅ Pass |
| UP/DownloadDataPriceListPolicies | Page /DownloadDataPriceListPolicies loads | ✅ Pass |
| UP/copyrightPolicy | Page /copyrightPolicy loads | ✅ Pass |
| UP/disclaimer | Page /disclaimer loads | ✅ Pass |
| UP/comapPolicy | Page /comapPolicy loads | ✅ Pass |
| UP/contentReviewPolicy | Page /contentReviewPolicy loads | ✅ Pass |
| UP/contentArchivalPolicy | Page /contentArchivalPolicy loads | ✅ Pass |
| UP/contingencyManagementPlan | Page /contingencyManagementPlan loads | ✅ Pass |
| UP/websiteMonitoringPolicy | Page /websiteMonitoringPolicy loads | ✅ Pass |
| UP/securityPolicy | Page /securityPolicy loads | ✅ Pass |
| UP/hyperlinkingPolicy | Page /hyperlinkingPolicy loads | ✅ Pass |
| UP/privacyPolicy | Page /privacyPolicy loads | ✅ Pass |
| UP/termsConditions | Page /termsConditions loads | ✅ Pass |
| UP/websitePolicies | Page /websitePolicies loads | ✅ Pass |
| UP/archives | Page /archives loads | ✅ Pass |
| UP/newSeismicData | Page /newSeismicData loads | ✅ Pass |
| UP/revisedDataSubmission | Page /revisedDataSubmission loads | ✅ Pass |
| UP/new2DSeismicData | Page /new2DSeismicData loads | ✅ Pass |
| UP/SeismicAndWellData | Page /SeismicAndWellData loads | ✅ Pass |
| UP/admin/login | Page /admin/login loads | ✅ Pass |
| UP/no-such-page | Page /no-such-page loads | ✅ Pass |

### UI – mobile (390px) key pages have no horizontal scroll

| ID | Test case | Result |
|---|---|---|
| UM/login | Mobile /login | ✅ Pass |
| UM/Register | Mobile /Register | ✅ Pass |
| UM/forgot-password | Mobile /forgot-password | ✅ Pass |
| UM/contact | Mobile /contact | ✅ Pass |
| UM/about | Mobile /about | ✅ Pass |
| UM/help | Mobile /help | ✅ Pass |
| UM/admin/login | Mobile /admin/login | ✅ Pass |

### UI – guards (not logged in)

| ID | Test case | Result |
|---|---|---|
| UG/book-vdr | /book-vdr without login goes to /login and shows no private data | ✅ Pass |
| UG/account | /account without login goes to /login and shows no private data | ✅ Pass |
| UG/admin/dashboard | /admin/dashboard without login goes to /admin/login and shows no private data | ✅ Pass |
| UG/admin/manageusers | /admin/manageusers without login goes to /admin/login and shows no private data | ✅ Pass |
| UG/admin/payments | /admin/payments without login goes to /admin/login and shows no private data | ✅ Pass |

### UI – user journey

| ID | Test case | Result |
|---|---|---|
| UJ-01 | User logs in through the form and lands on Book VDR | ✅ Pass |
| UJ-02 | Book VDR shows rooms, prices and the calendar | ✅ Pass |
| UJ-03 | Account page shows profile and booking history | ✅ Pass |
| UJ-04 | User session cannot open admin pages | ✅ Pass |
| UJ-05 | Payment success page shows booking reference | ✅ Pass |
| UJ-06 | Payment failure page shows reason and retry option | ✅ Pass |
| UJ-07 | Payment failure page does not render injected HTML from the URL | ✅ Pass |
| UJ-08 | Logout from Account ends the session; Back button does not show private data | ✅ Pass |

### UI – admin journey

| ID | Test case | Result |
|---|---|---|
| UA-01 | Admin logs in through the form | ✅ Pass |
| UA/admin/dashboard | Admin page /admin/dashboard loads with data and no errors | ✅ Pass |
| UA/admin/managebookings | Admin page /admin/managebookings loads with data and no errors | ✅ Pass |
| UA/admin/bookingdetails/VDR-SEED-0001 | Admin page /admin/bookingdetails/VDR-SEED-0001 loads with data and no errors | ✅ Pass |
| UA/admin/managedata | Admin page /admin/managedata loads with data and no errors | ✅ Pass |
| UA/admin/manageusers | Admin page /admin/manageusers loads with data and no errors | ✅ Pass |
| UA/admin/payments | Admin page /admin/payments loads with data and no errors | ✅ Pass |
| UA/admin/notifications | Admin page /admin/notifications loads with data and no errors | ✅ Pass |
| UA/admin/datasets | Admin page /admin/datasets loads with data and no errors | ✅ Pass |
| UA-10 | Admin can open registrations from the dashboard | ✅ Pass |
| UA-11 | Admin sign-out returns to admin login and the session is dead | ✅ Pass |
