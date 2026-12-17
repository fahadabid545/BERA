# BERA

One repository, two sides:

- `server/` — API and background jobs (Python, Django REST Framework, Django-Q2 on PostgreSQL)
- `web/` — one Next.js app with three separate areas: website (`/`), company panel (`/company`), admin panel (`/admin`)

The engineering rules and technology decisions are in [CLAUDE.md](CLAUDE.md).

## Run it locally (Windows, PowerShell)

### One-time installs (all free)

1. [Python 3.11+](https://www.python.org/downloads/) — tick "Add python.exe to PATH"
2. [Node.js LTS](https://nodejs.org/)
3. A database, either:
   - **Docker Desktop** (preferred; nothing else to configure), or
   - **PostgreSQL 16** from <https://www.postgresql.org/download/windows/>:
     keep port 5432, remember the `postgres` password, add its `bin` folder to `PATH`,
     and keep it listening on this computer only (the installer default).

### Start everything

```powershell
python scripts/dev.py
```

The first run does the setup by itself: creates `.env` (fake local values) from `.env.example`,
installs Python and web packages, starts the database (Docker if available, otherwise your
native PostgreSQL), applies database changes, and creates a fake admin and fake company.
Running it again is safe and keeps your data.

With native PostgreSQL, the first run stops once and asks you to put the `postgres` password
into `POSTGRES_ADMIN_PASSWORD` in `.env`; run the command again afterwards.

When ready it prints:

| Area          | Address                           |
| ------------- | --------------------------------- |
| Website       | http://localhost:3000/            |
| Company panel | http://localhost:3000/company     |
| Admin panel   | http://localhost:3000/admin       |
| API health    | http://localhost:8000/api/health/ |

Press `Ctrl+C` to stop everything.

Fake accounts (development only): admin `admin@example.test` / `FAKE-admin-password-dev-only`
and company owner `owner@example.test` / `FAKE-company-password-dev-only`. There are three
separate kinds of account: companies, company users and admin users (see
`server/companies` and `server/adminusers`); they share no table. Passwords are stored only as
Argon2 hashes. A local database from before this change needs `python scripts/dev.py reset-db`.

### Other commands

```powershell
python scripts/dev.py reset-db   # empties the local database (asks first), then re-creates it
python scripts/dev.py test       # runs all tests (server, scripts and web)
```

If a port (3000, 8000, 5432) is busy or a tool is missing, the command says what to do.

## Settings and secrets

Settings come only from environment variables. `APP_ENV` must be `development`, `staging`
or `production`. Locally they are read from `.env`, which is git-ignored; `.env.example`
lists every setting with fake values.

The central list of required settings is `RequiredSetting` entries in `server/config/secrets.py`.
In staging and production the app refuses to start if any entry is missing or a secret is still
a placeholder (such as the fake values in `.env.example`); it names the settings, never their
values. Development only needs `DJANGO_SECRET_KEY`, `DATABASE_URL`, `MIGRATION_DATABASE_URL`,
`JWT_COMPANY_SECRET`, `JWT_ADMIN_SECRET`, `FIELD_ENCRYPTION_KEY` and `FIELD_HASH_KEY` (the token
secrets, and the two field keys, must each be at least 32 characters and different from each
other). The app never holds `MIGRATION_DATABASE_URL` and the migration step never holds
`DATABASE_URL`. Staging and production also need `TRUSTED_PROXY_COUNT`, `ALLOWED_HOSTS` and
`ALLOWED_ORIGINS` (the https addresses of the website, the only sites allowed to use the API from
a browser), and every database address must end with `?sslmode=verify-full` (or `verify-ca`,
`require`) so the connection is encrypted. Staging and production must use different values for every secret.

A ticket that adds a feature with its own key (AI, payments, email, storage) adds the key to
that list, to `.env.example` (fake value) and to this section, in the same change.

Every change is scanned for secrets by `python scripts/scan_secrets.py` (also part of the test
command and of the automatic checks in `.github/workflows/checks.yml`). A fake value on purpose
needs "fake", "example" or "test-only" in its line, or a `nosecret` comment. If a key leaks,
follow [docs/security/if-a-key-leaks.md](docs/security/if-a-key-leaks.md).

`seed_dev_data` and `reset_dev_db` refuse to run outside development.

### Sign up

`POST /api/auth/company/signup/` (the page is `/signup`) creates a company and its owner and
sends the verification email. It is limited to 5 per hour per address, needs a password of at
least 12 characters that is not commonly used, and the Terms ticked. It answers "If this email
can be used, we have sent instructions." whether or not the email already has an account; an
existing account is sent a notice instead (at most 3 per hour per inbox). The owner stays
unverified until the verification ticket's link is used, and login (its own ticket) must refuse
unverified owners.

The form suggests the visitor's country from Cloudflare's `CF-IPCountry` header, believed only
for requests that came through our own proxies (`TRUSTED_PROXY_COUNT`); anything unknown
becomes Other (`ZZ`). Locally set `DEVELOPMENT_PRETEND_COUNTRY=PK` in `.env` to pretend a
country; staging and production ignore it.

### Login

`POST /api/auth/company/login/` (the page is `/login`, with `?next=` for the page originally
wanted, only ever a `/company` page) checks the email and password and starts a new session
with protected cookies; every device has its own session. Wrong email, wrong password, a
blocked or removed person and a person without a password all get "Email or password is
incorrect.", take the same time (a password is always hashed and compared) and count the same
toward the pause: `signin.max_failed_attempts` (5) within `signin.attempt_window_minutes` (15)
pause the account for `signin.lockout_minutes` (15), even for the right password. Only with the
right password does a person learn "Your company account is suspended. Please contact
support." or "Please verify your email" (with a resend button). The existing login limit of
10 per minute per address applies as well. Passwords are only in the request body, never in
addresses or logs.

### Sign in with Google

A person who already has an account can sign in with the Google account of the same, Google-confirmed
email address. Google never creates an account, and every other check still applies (blocked person,
suspended company, two-step verification). It is **off** (no button, endpoints answer "not found")
until both `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set; they are optional, so they are not
in `REQUIRED_SETTINGS`. Create an OAuth web client in Google Cloud with the redirect address
`<WEB_BASE_URL>/login/google` and give the app the two values (the secret is held by the app only).
The server (`signin/google.py`) starts the sign-in with a one-time state in a protected cookie,
swaps Google's code for the address over HTTPS, and then continues exactly like a password login.

### Password rules and changing a password

The rules live once, in `core/passwords.py`: at least `passwords.min_length` (12) and at most
`passwords.max_length` (128) characters, and not one of the 20,000 most used passwords
(`passwords.block_common_passwords`). Sign up, reset and the Profile page all refuse a weak
password with every reason at once, and the team-invite acceptance will use the same
`PasswordField`. `POST /api/auth/password-check/` reports which rules a typed text meets; the
sign up, reset, invite and Profile pages show that as live hints and, where there is a confirm
field, say live whether the two entries match.

Profile → Change password (`POST /api/auth/company/change-password/`, signed in) takes the
current password, the new one and its confirmation. The current password is checked first; a
wrong one gets one plain message and no hints, and counts toward the same pause as wrong
guesses at the login page (5 in 15 minutes pause the account for 15 minutes). A change ends
every session of the person, starts a fresh one for this device, and sends the "password
changed" email.

### Forgot and reset password

`/forgot-password` (`POST /api/auth/company/forgot-password/`) always answers "If an account
exists, we sent a reset link", is limited to 5 per hour per email (any spelling, known or not)
and sends the link only to active accounts. The link (`/reset-password?token=…`) is a
`LinkToken` for resetting a password: random, stored only as a hash, valid for one hour
(`tokens.password_reset_hours`), usable once, and a newer link cancels older ones.
`POST …/reset-password/` takes the token and the new password twice. The shared password rules
apply, and the new password may not be the old one; a refused password does not use up the
link. A successful reset ends every session of the person, sends the "password changed"
email, and signs nobody in. An expired or used link shows its message with a "Request a new
link" button.

### Logging out and ending sessions

`POST /api/auth/company/logout/` (and `/admin/`) ends the session named by the refresh cookie and
clears the cookies. It works after the short-lived token has ended and is safe to repeat.
`POST …/logout-all/` ends every session of the signed-in person. A session also ends, at once
and for good (being active again later does not bring it back), when its person is blocked or
removed, or changes their password: the change-password and reset flows then start a fresh
session for the device in use. A session ends by itself when its refresh token expires, and a
revoked session's tokens are refused on the very next request.

In the web app, a request refused with "not signed in" first tries to renew the session once;
if that fails the person goes to the login page and comes back to the same page afterwards.
Upload screens call `startUpload()` from `lib/session.ts` and the returned function when the
file is done; while one runs, an ended session shows a warning instead of leaving the page.
"Log out" is in the user menu and "Sign out of all devices" on the Profile page.

### Email verification

The link in the sign-up email opens `/verify-email?token=…`. Opening it changes nothing; the
"Verify email" button sends `POST /api/auth/company/verify-email/`, so mail programs that open
links to check them cannot use it up. A link works once, for 24 hours
(`tokens.email_verification_hours`), and only for verifying: the secret is random and stored
only as a hash in the shared `LinkToken` table, which the reset and invite tickets reuse through
`consume_link_token`. An expired, used or unknown link shows its own message and a resend form.
Whoever is signed in is left alone; the link alone decides which email is verified.

"Resend verification email" (`/verify-email` without a token, linked from the login page) asks
for the email address and always answers the same way. It sends a new link only to an active,
unverified account, cancels the older links, and is limited to 3 per hour per email
(`rate_limits.verification_resend_per_hour`).

### System emails

All system emails go through `send_email(template, address, **values)` in `server/emailing`.
The eight templates (verify email, reset password, team invite, password changed, email
changed, new sign-in, usage notice, payment problem) share one layout with the Bera name, one
main button and a plain-text version; the words are in `emailing/catalog.py`. Links must point
to `WEB_BASE_URL` and can never carry a password (`emailing/links.py`). A provider failure is
retried after 1, 5 and 30 minutes (`email.retry_waits_seconds`), then logged; it never breaks
the user's action. Addresses the provider rejects are recorded and skipped from then on.

In development nothing is sent: messages are saved as `.eml` files in `.dev-inbox/` (open them
with any mail program or text editor). `python manage.py send_test_emails` (in `server/`) puts
one of each template there. Staging and production send through SMTP and need `EMAIL_HOST`,
`EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, `EMAIL_FROM_ADDRESS` (the one sender) and
`WEB_BASE_URL` (https). Webhooks that report bounces depend on the provider chosen and are not
built yet; `record_bounce` is what they will call.

### Sign-in safety notices and two-step verification

**Notices.** The person whose account it is gets an email when a sign-in comes from a device
or country not seen before (`signin/new_sign_in.py`), when the password changes, and when the
email address changes. The first sign-in is the baseline and sends nothing. A device is the
browser and system (for example "Firefox on Windows"), a place is the country from the
Cloudflare header (see Sign up); where the country is unknown it is Other and never counts as
a new place. Only the device text and the country are kept, never an address. The "email
changed" email goes to the address the person had before; the future email-change flow
**must** call `send_email_changed_notice(person, previous_address)` in
`companies/account_notices.py` once the new address is saved.

**Two-step verification** (authenticator app, `twostep/`). The owner switches it on under
Advanced → Security: scan the QR code (or type the key), give a code from the app, and get
`two_step.recovery_code_count` (10) one-time recovery codes, shown once and stored only as
keyed hashes. The secret is stored encrypted (`FIELD_ENCRYPTION_KEY`). Login with it takes two
steps: the right password returns `two_step_required` and a signed challenge (valid
`two_step.challenge_minutes`, 10), and only a right code (or an unused recovery code) at
`/api/auth/company/login/two-step/` starts the session. A code can be used only once; codes
from `two_step.code_drift_steps` (1) steps either side of now are accepted. Wrong codes pause
the account like wrong passwords, with a count of their own so logging in again does not reset
it. Turning it off needs the password and a code.

**Company-wide requirement.** An owner can require it for all members
(`PUT /api/auth/company/two-step/company-requirement/`). A member without it gets
`two_step_setup_required` at their next login and no session until they have set it up. While
it is required, members cannot turn it off. Owners are not forced.

**Lost device.** A recovery code replaces the app code once. A person with neither device nor
codes sees "Lost your device and your recovery codes? Contact support." Recovery by support
(after identity checks, audited) is not built: it needs the audit log (BERA-094) and the admin
panel's login and roles (BERA-092, BERA-093), and comes with the admin controls ticket.

### Route protection and roles

Every company request is checked on the server. The one check reads the session, the person
and the company in a single lookup: the session must be live, the person must be active and
belong to the session's company, and the company must be active. Suspending a company or
blocking or removing a person stops their tokens at once, and ends their sessions so lifting
the block later does not bring them back. The **role is read from the stored account on every
request**, never from the token, so a role change applies immediately (a renewed token also
carries the current role).

What each role may do is written once, in `companies/role_matrix.py`: the owner can do
everything; a member can create, edit and archive projects, upload and download CVs, view
candidates, change stages, write notes, delete individual candidates, and download and share
reports, but cannot invite or remove people, see Usage and Billing, change company settings,
open Advanced, delete projects or delete the company. A view names its action
(`required_action = "team.invite"` on a `CompanyObjectView`, or `require_action(user, action)`
in a function view) and never lists roles. `companies/tests/test_role_matrix.py` repeats the
rules from the ticket and tests every action for both roles; a change to a rule must change
that list too.

The web menu only hides what a role cannot use. A member who types an owner-only address
(Team, Usage and Billing, Settings → Company, Advanced) sees the "You do not have access"
page; their own Profile stays open. The panel learns who is signed in from
`GET /api/auth/company/me/` and reads it again on every page change.

### Inviting team members

The owner invites colleagues from the Team page (`POST /api/company/team/invites/`; the same
path lists pending invitations, `…/<id>/resend/` sends a new link and `DELETE …/<id>/` revokes).
Only owners may use these routes (action `team.invite`). The link is a shared `LinkToken` with
the purpose `team_invite`, valid `tokens.team_invite_days` (7) days, random, single-use and
stored only as a hash; resending makes the older link stop working. The invitation itself
(`companies.Invitation`) keeps the email encrypted and refers to its tokens by a random number.

A company can have `team.max_accounts_per_company` (3) accounts including the owner. Seats are
the people who have not been removed plus invitations still open (pending and not expired); the
limit is checked again when an invitation is accepted. Inviting an address that already has an
account (in any company) or a pending invitation, or going over the limit, gives a clear
message (with the number allowed). Sending and resending share the limit of
`rate_limits.invites_per_hour` (20) per company.

The invitee opens `/accept-invite?token=…`, chooses a name and a password (the shared password
rules) and becomes a **member** with the email already verified; accepting counts as agreeing
to the Terms and Privacy Policy. Nobody is logged in by accepting; the page then offers to log
in. A visitor who is logged in as someone else is asked to log out first. A refused attempt
(weak password, address taken in the meantime, suspended company) does not use up the link.

### Admin login

Admins sign in at `/admin/login` (API `/api/auth/admin/login/`), apart from company users. Email,
password **and** an authenticator code are always needed: a right password only hands out a
short-lived signed step, and the session starts after the code. An admin with no authenticator
yet sets one up at that point. There is no public admin sign up and no recovery codes.

- **First super admin:** on the server run `python manage.py create_first_super_admin --name "…"
--email …`. The password is typed at a hidden prompt (never an option) and follows the normal
  password rules. It works only while no admin exists at all; afterwards it refuses.
- **Sessions:** access token 10 minutes (`tokens.admin_access_minutes`), refresh 8 hours
  (`tokens.admin_refresh_hours`). Admin tokens use their own keys and are accepted only by admin
  routes (see "Security test suite").
- **Wrong guesses:** counted and paused like company logins (same limits), but separately from
  company ones, for passwords and for codes.
- **Lost device:** another super admin must reset the authenticator; the wrong-code message says
  so. The reset action is built with admin controls (BERA-093/094), after the audit log exists.

### Admin roles

`adminusers/role_matrix.py` is the one place that says what each admin role may do; a route names
an action (`require_action(request.user, "plan.change")`) and never lists roles. Support may view
companies, usage and jobs, block or unblock a team member, retry or cancel jobs, handle data
requests and read announcements. Everything else (plans, prices, AI, settings, limits,
subscriptions, admin users, Payments, the Audit log and Advanced) is super admin only: hidden in
the menu (`components/admin/navigation.ts`), shown "no access" if typed in, and refused by the
server (403) if requested directly. The role is read from the database on every request, so a
change applies at once. `adminusers/admin_accounts.py` (`change_role`, `set_status`) refuses to
demote, block or remove the last active super admin.

### Audit log

`audit/` keeps a permanent record of important actions: who (`actor_kind` and `actor_id`), what
(`kind`), when, which company or person, and the written reason where one is required. Every kind
is listed in `audit/events.py`; to log a new action, add its kind there and call
`audit.service.record(kind, actor=…, target=…, reason=…, details=…)` in the same transaction as
the change. The kinds marked "not built yet" there (member removed, project deleted, export,
retention change, plan change and the admin ones) must be recorded by the ticket that builds them.

- **Reason:** every admin action that changes another account or a company needs a written
  reason (`reason_required` in the list). Without it the action is refused and undone.
- **Permanent:** the app cannot update or delete an entry (model and queryset refuse), and a
  database trigger refuses it too, even for direct queries.
- **No secrets:** passwords, tokens, codes, email addresses and CV text are never recorded:
  `details` accepts only short plain values and refuses names that suggest a secret. A failed login
  names the account tried, never the typed address.
- Entries hold plain numbers, not links, so they outlive the accounts they are about. The viewer
  comes with the Audit log page.

### Security events and alerts

Security events are `security.*` kinds in the audit log: a used refresh token presented again,
a signed-in person refused an action their role may not do, a source blocked for too many
requests or wrong attempts (recorded once per block, not per request), and more than 200 CV
downloads by one user in an hour (`security.download_alert_threshold`; the CV download calls
`audit.security.watch_cv_downloads(user)`). Failed logins and admin actions are audit entries
already. Record a new security event with `audit.security.record_security_event`.

Every active super admin is emailed at their own address, at most once per kind per hour
(`security.alert_cooldown_minutes`). With no active super admin nothing is sent. To check that
alerts arrive: `python manage.py send_test_security_alert`.

### Company activity log

`activity/` keeps what a company's team did (uploads, stage changes, downloads, shares, invites,
removals, setting changes), for the Activity tab later. It is separate from project data and from
the admin audit log. Each entry holds who (their number and the name they had then, so it stays
readable after they are removed), what, when and the item concerned, never CV text, passwords or
addresses. Kinds are listed in `activity/events.py`; the ones marked "not built yet" must be
recorded by the ticket that builds them, with `activity.service.record(...)`.

- **Reading:** `GET /api/company/activity/`, owner only (`activity.view`), newest first, in pages
  (`activity.page_size`, continue with `?before=<next_before>`). It only ever shows the signed-in
  company's own entries.
- **Retention:** every company follows `retention.default_days` unless its owner chose another
  period (see Retention settings). Older entries are not listed, and
  `activity.service.purge_expired_entries` deletes them in the daily retention job.

### Team management

The Team page (owner only) lists the members (name, email, role, status; removed people are not
listed) above the pending invitations. API under `/api/company/team/`: `members/` (list),
`members/<id>/` (DELETE removes), `transfer-ownership/` (POST `member_id` and the owner's
`password`).

- **Removing:** the person's status becomes removed, which ends their sessions at once. Their
  work and their row stay with the company, and the activity log keeps their name. The owner can
  never be removed, so there is always exactly one owner; the owner hands the company over first.
- **Handing over:** needs the owner's password (wrong entries count toward the login pause),
  and only an active member of the same company can receive it. Both people's rights change
  immediately, with the tokens they already have.
- Both actions are written to the audit log and the company activity log.

### Admin limit and subscription controls

API only, under `/api/admin/` (`adminusers/control_urls.py`); the Companies pages come later. Every
route is super admin only (support gets 403), needs a written `reason` and is audited. A refused
request changes nothing and writes no entry.

- `POST companies/<id>/suspend/` and `unsuspend/`: suspending ends every session of the company (the
  shared revoke function); the company sees the suspended message at sign-in; the owner is emailed.
- `PUT companies/<id>/limits/<name>/` (`value`) and `DELETE` (clear): a company's own limit, any valid
  value, higher or lower; clearing returns to the plan's value. It applies at once. A value below
  current use blocks new work only; nothing is deleted.
- `POST companies/<id>/subscription/grant-free/` (`plan_id`, `period_end`), `end-free/` and
  `terminate/`: use the subscription state functions. Terminating ends access only; data is kept
  until the retention period ends. The owner is emailed by the state change.
- `POST admin-users/<id>/two-step/reset/`: another super admin clears an admin's authenticator and
  ends all their sessions; they enrol again at the next login. Never your own.
- `POST company-users/<id>/two-step/off/` (`identity_checked: true`, and a reason saying what was
  checked): turns it off, ends all their sessions, emails them.

- `POST company-users/<id>/block/` and `unblock/` (super admin and support, with a reason): blocking
  ends every session of that person at once, the owner is emailed and it is audited. The company
  owner can never be blocked (suspend the company instead). A blocked person's old tokens answer the
  same 401 as anyone not signed in; signing in with the right password shows "Your access has been
  blocked. Please contact your company owner or support." and a wrong password still gets the
  neutral failure. Unblocking restores access but not old sessions.

New email `account_notice` (suspension, restore, two-step off); limits and subscription changes use
`usage_notice`.

### Plan and usage display

`GET /api/company/usage/` (owner only, `billing.view`; members get 403) returns the company's plan
name and state, the current period dates, CVs used/limit/left (scored plus waiting, exactly what the
monthly limit check counts), tokens used against the cap, the estimated cost stored for the period,
projects used, a `warning` of 80 or 100 for CVs and for tokens (the percents come from the platform
setting `usage.warning_percents`) and `refresh_seconds` (`live_updates.max_delay_seconds`). It is
read only and shares its functions with the limit checks, so what is shown is what is enforced.
Projects used is 0 until projects exist (`plans/summary.py::projects_in_use`).

The company top bar shows the owner a small meter (CVs used of the limit) that re-reads on that
interval and opens a popup with the full figures and warnings in words. The full Usage tab and the
billing pages come in their own tickets.

### Limit enforcement

`plans/limits.py` answers whether one more thing fits the plan. Each check returns allowed or not,
a stable `code`, a plain message, the `prompt` to show (`upgrade`, or `renewal` on the highest plan
or when the subscription is expired) and how much room is left. `raise_if_blocked()` turns a
refusal into the shared error with the limit and prompt in its details. The server answers; the
Upgrade and renewal popups are built in their own ticket.

- **Reading limits:** always through `limit_for(company_id, name)`: a company's own `LimitOverride`
  (set later by the admin controls), else its plan's value, read fresh each time so a change applies
  at once. A company with no plan has no allowance (0), except team size, which keeps the platform
  setting `team.max_accounts_per_company` until a plan is chosen.
- **Checks:** `check_cvs_this_month` (scored this period plus waiting; a failed CV gives its
  allowance back), `check_cvs_per_project`, `check_projects`, `check_top_n`, `check_team_size`,
  `check_ai_allowed` (tokens in and out against the monthly cap; AI is paused until the next period
  or a limit increase). An expired subscription is refused by every check with the renewal prompt.
- **Batches:** `split_batch` accepts files in order up to the room left in the month and the
  project, and returns every other file with the code, message and prompt of the limit that ran out.
- **Wired now:** the team invite (send, resend, accept). The project, scoring-settings, upload and
  AI tickets call the other checks. A caller that accepts files must hold the company row lock while
  checking and recording, so parallel uploads cannot pass a limit together.

### Usage counting

`usage/service.py` counts what each company uses, per company, per project and per billing period.
Periods are monthly, starting on the subscription's start day (the sign-up day before any
subscription; short months use their last day), are stored and kept for ever. There is no route:
only the server's own work writes counters, so a company cannot change its own.

- `accept_cv` when a file is accepted: fixes the period the CV counts in and records it in a ledger
  (`CvUsage`). Calling it again for the same CV changes nothing. Rejected files and skipped
  duplicates never reach it.
- `mark_scored` when scoring succeeds: counts the CV once, in the period it was accepted in.
  Re-scoring returns False and adds nothing. `mark_failed` gives the allowance back (the CV is
  never counted). `waiting_cvs` counts accepted CVs still waiting, for the monthly limit.
- `add_tokens` (tokens in and out and the estimated cost, passed in by the AI usage tracking):
  work on a CV, re-scoring included, counts in the period the CV was accepted in, whenever the
  call ran. Work with no CV counts in the period now.
- `current_usage`, `usage_history`: totals and per-project figures. Reading creates nothing.
- Every change locks the company's row first, so parallel uploads are never double counted or
  missed.

### Subscription states

Each company has one `Subscription` (plan, state, period start and end, renewal on or off). States:
No plan (new company), Active, Past due, Cancelled (active until the period ends), Expired and
Granted free. All changes go through `plans/subscriptions.py` (`activate`, `mark_past_due`,
`cancel`, `expire`, `grant_free`, `end_free`); only payment events and admin actions call them and
there is no route, so a company cannot change its own state.

- **Access** (`can_view`, `can_create_project`, `can_upload`, `can_score`): No plan and Expired can
  view and download only; Active, Past due (with a warning), Cancelled and Granted free have full
  access. The upload, project and scoring tickets must call these helpers.
- **Dates:** the state in use (`effective_state`) is worked out from the dates, so access is right
  even if no job ran. Past due ends after `billing.past_due_grace_days`; a cancelled period, a free
  grant or an active period with renewal off ends at its end date. `expire_lapsed_subscriptions`
  saves, logs and emails those changes; it is not scheduled until periodic jobs exist.
- **Log and email:** every change is an audit entry (`subscription.state_changed`, or the admin free
  kinds with a required reason) and the owner is emailed. A free grant is refused while a
  subscription still gives access, so a company never holds two.

### Regional pricing

`GET /api/plans/` (public) lists the active plans in display order, never hidden or archived ones,
with the price for the visitor's detected country. `plans/pricing.py::price_for(plan, country)` is
the one rule: Pakistan sees the PKR price when set, otherwise USD with a note; every other or
unknown country sees USD. Billing, upgrade and renewal pop-ups and plan display for a signed-in
company must call it with the company's locked country. A company's country is set at sign up and
no route changes it (support only).

### Charge currency (decision, BERA-163)

The payment account is in Canada, and **every customer is charged in USD only, in every country**.
Checkout, invoices and renewals always use the plan's USD price (a plan cannot be active without
one). Pakistan companies still see the PKR price on the pricing page and in the panel, but it is
marked `approximate` with a note ("Estimate only. You are charged in US dollars."), and every plan
in `GET /api/plans/` also carries `charged` (the USD amount). The charge currency lives in one
function, `plans/pricing.py::charge_currency()`; `charge_price(plan)` is what payment code must
use. PKR charging is **not built**: switching it on later is a change in that one function, only
after the owner has confirmed with the payment provider that a Canadian account can charge PKR.
The PKR to USD rate set by the super admin (`billing.pkr_per_usd`) is still used for estimated
revenue and margin.

### Checkout (BERA-164)

An owner buys a plan on the payment provider's (Stripe) own page; card details never reach this
server. It is a **monthly recurring Stripe subscription** in USD at the plan's USD price
(`plans/pricing.py::charge_price`, never PKR), with the card saved by Stripe. Test mode only:
`plans/stripe_client.py` refuses any key that is not `sk_test_`/`rk_test_`, and is the only file
that talks to Stripe. Secret `STRIPE_SECRET_KEY` (held by the app only; required in staging and
production; see `.env.example`).

- `POST /api/company/billing/checkout/` `{plan_id}` (owner only, action `billing.pay`) returns the
  payment page address. A plan that is hidden or archived is not found; a company that already has a
  running plan (even a free grant) is refused (`already_subscribed`).
- **Double click:** one `CheckoutAttempt` per page. A second click for the same plan while the page is
  open returns the same page and creates nothing; every create call to Stripe carries the attempt's id
  as its idempotency key. Choosing another plan first closes the old page (if Stripe will not close
  it, `checkout_in_progress`). The page stays open `billing.checkout_minutes` (30).
- `POST /api/company/billing/checkout/confirm/` `{session_id}` is called by the return page
  `/company/billing/return`. The server asks Stripe; it activates the plan (state Active, one month from
  now, renewal on) only when the session is complete and paid and matches the company, amount and
  currency that were asked for. Result is `activated`, `pending`, `cancelled` or `closed`. The attempt is
  marked `activated` in the same step, so opening the return page twice activates once. A failed or
  cancelled payment (`?checkout=cancelled`) changes nothing.
- Stripe's customer and subscription ids are kept on the company's `Subscription`
  (`stripe_customer_id`, `stripe_subscription_id`) for BERA-165 (webhook) and BERA-167 (renewals,
  cancellation, reminder, grace period). None of those is built here. Free grants by a super admin never
  go through checkout.
- Extra bank verification (3-D Secure) is handled by Stripe's page; the return page only reads the
  outcome.

### Payment notifications (BERA-165)

`POST /api/payments/stripe/webhook/` (public route, category `payment_notification`) is how Stripe
keeps subscriptions in step. Secret `STRIPE_WEBHOOK_SECRET` (held by the app only; required in
staging and production). A notice is read only after `stripe.Webhook.construct_event` verified its
signature and age; anything else is refused with 400 `invalid_signature` before the body is looked
at, and with no secret configured everything is refused. `plans/stripe_events.py` holds what each
type changes; other types are acknowledged and ignored.

- **`invoice.paid`:** writes the payment record (`plans.payments.record_event`, once per Stripe
  event id, with the plan) and, in the same transaction, moves the subscription to the invoice's own
  period dates from Stripe (never "+1 month" on our side), clears Past due and applies a waiting plan
  change. A repeated event stops after the record lookup and changes nothing. The period only moves
  when it ends later than the current one, so an older invoice arriving late cannot move it back.
  The first invoice (`subscription_create`) of a subscription checkout already activated does not
  extend again (same period); if it arrives before the buyer's return page it activates with
  Stripe's dates and the return page then adds nothing.
- **Usage:** usage periods follow the subscription's period start, so the new period starts at zero
  and nothing carries over; the old period keeps its numbers.
- **`invoice.payment_failed`:** writes a failure record and, only for the company's own
  subscription, moves an Active company to Past due, which emails the owner once (required email).
  Later attempts add records only. A failure older than a payment already applied
  (`Subscription.provider_paid_at`) changes nothing. A failed first invoice makes nobody past due.
- **`customer.subscription.deleted`:** an Active company becomes Cancelled: renewal stops and access
  runs to the period end. A repeat, an older subscription's end and a Past due company (left to its
  grace period) change nothing.
- A notice that matches no company is acknowledged (200, `unmatched`) and logged with its id only.
- Not built here (BERA-167): the email before renewal, the Cancel button, the 7-day grace
  behaviour, reactivation, and view-and-download-only after expiry. Refund notices are not handled
  yet either.

### Upgrade and downgrade (BERA-166)

Owner only (`billing.pay`), for a company whose subscription is Active and paid by card.
`POST /api/company/billing/change-plan/` `{plan_id}` and `POST .../change-plan/cancel/`. The plan
shown to the company comes from `GET /api/company/usage/` (`plan_id`, `pending_change`).

- **Upgrade** (a dearer USD price): Stripe changes the subscription price now, charges the
  difference for the rest of the period (`proration_behavior=always_invoice`) and keeps the update
  pending until that payment succeeds (`payment_behavior=pending_if_incomplete`). A declined card
  leaves the old price (the unpaid invoice is voided) and the company sees "Your card could not be
  charged" (402 `payment_declined`). A bank check returns the provider's page (`action_required`).
  Our plan changes only when the paid invoice notice (`billing_reason=subscription_update`) arrives
  (BERA-165 webhook); until then the screen shows "processing" and the old plan is not final. The
  period dates and the usage counters are untouched, so used counts carry over. A second request
  while processing is refused (`plan_change_processing`); after `billing.upgrade_processing_minutes`
  without a notice the company may ask again.
- **Downgrade** (same or lower price): refused with the exact numbers when the company already uses
  more than the new plan allows (CVs this month incl. waiting ones, active projects, team accounts
  incl. open invitations; a per-company limit override still counts). Otherwise Stripe's price
  changes with no charge or credit and the new price starts with the next invoice; our plan changes
  when that renewal's paid notice arrives. The renewal applies the lower plan even if the company
  grew in between (it already paid the lower price). Nothing is deleted or removed: the normal limit
  checks refuse new projects, invitations, uploads and scoring that would exceed the new limit, and
  the owner is emailed exactly what is over and by how much.
- **Cancelling a downgrade** puts Stripe's price back to the current plan's price (no proration) and
  forgets the waiting plan; if Stripe refuses, the downgrade stays waiting.
- A waiting change is dropped when access ends (cancelled, expired, free grant); it survives a
  Past due period. Renewals use the company's current plan (only the first invoice uses the plan
  named at checkout).
- Not in this ticket: the email before renewal, the Cancel button, grace period behaviour and
  reactivation (BERA-167); refund notices.

### Invoices and billing details (BERA-168)

Owner only for everything here (`billing.view` for invoices, `billing.pay` for the details).

- **Invoices are Stripe's own.** No invoice file is generated here. When `invoice.paid` arrives
  (BERA-165) the invoice is stored once (`Invoice`, unique by Stripe's invoice id): number, date,
  amount, plan, period, and the name, address and tax number it was made out with (Stripe's own
  copy; our details at that moment if the notice has none). That snapshot never changes, so
  editing billing details never alters an old invoice. A free-granted subscription has no invoices
  and the page says so.
- **List and download:** `GET /api/company/billing/invoices/` (no links) and
  `GET /api/company/billing/invoices/<id>/link/?kind=pdf|hosted` returns Stripe's address, only
  after the owner check and only for the company's own invoice (another company's id is a 404).
  The links are stored encrypted, sent with `Cache-Control: no-store`, and are never put in emails,
  logs or the audit log.
- **Billing details** (`GET/PUT /api/company/billing/details/`): name, address line 1, city and
  country are required; line 2, state, postal code and the tax number are optional. The tax number
  has a light check only (at most 40 characters of letters, digits, space and `. - /`), never a
  per-country format. Everything is stored encrypted. Editing is audited (`billing.details_changed`)
  with old and new values, except the tax number, which is recorded only as "changed". Saving
  updates Stripe's customer first (when it exists), so a provider failure leaves everything as it
  was.
- **Required before the first payment:** checkout is refused with 409 `billing_details_required`
  (naming the missing fields) until name and address are filled. Starting checkout creates the
  Stripe customer from the details (once, kept in `BillingDetails.stripe_customer_id`) and the
  payment page uses it, so invoices carry the name, address and tax number (the tax number is sent
  as the invoice custom field "Tax number", not as a typed tax id).
- **Country:** the billing address country is its own field. It is never the company's locked
  sign-up country (which decides the PKR display price) and editing it never changes that one.
  How the billing country is used for tax is decided in the Taxes ticket (BERA-170).
- Removing a company (BERA-148) removes its billing details and stored invoices with its other
  data; Stripe keeps its own copies.

### Renewal and cancellation (BERA-167)

Routes (all owner only, `billing.pay`; no company or customer id is ever read from the request):
`POST /api/company/billing/cancel/`, `.../resume/` and `.../portal/`.

- **Renewal** is Stripe's: the monthly subscription charges the card and the paid-invoice notice
  (BERA-165) moves the period. An email goes to the owner `notifications.subscription_ending_days`
  (7) days before, once per period, with the plan, the date and the USD amount (a waiting downgrade
  shows the lower plan). It is required, so it cannot be switched off. Daily job
  `notifications.billing_notices.send_renewal_notices`.
- **Cancel** (Active and renewing only) sets Stripe's `cancel_at_period_end`, then the subscription
  becomes Cancelled: full access until the period ends, nothing refunded or deleted, a waiting
  downgrade is dropped. If Stripe fails, nothing changes. **Resume** (Cancelled, period not ended)
  takes it back with no charge; if Stripe already ended the subscription it is refused in plain
  words and the company buys again after its access ends. Cancelling a Past due subscription is
  not offered: its grace period simply runs out.
- **Failed renewal**: Past due for `billing.past_due_grace_days` (7) with full access and one
  email (BERA-165). A paid notice during that time makes it Active again.
- **After expiry** (period over, or grace over) the account is view and download only. Daily job
  `plans.subscriptions.expire_lapsed_subscriptions` (scheduled by migration) saves it, audits it
  and emails the owner, and ends any still-running Stripe subscription so nothing is charged for
  access that ended (a failure is logged, never blocks the expiry). An expired company buys a plan
  again through checkout.
- **Billing portal** (Stripe's hosted page): the server creates a short-lived session for the
  company's own `stripe_customer_id`, with a fixed return address `/company/billing?portal=returned`.
  It opens in every state that has a customer, Past due and view-only included. Each opening is the
  security event `security.billing_portal_opened` in the audit log. Coming back never restores
  access: the screen shows "Payment processing" until Stripe's paid notice arrives.

**Update card (BERA-169).** The owner's "Update card" button (`POST /api/company/billing/card/update/`,
`billing.pay`) opens the same Stripe portal session as "Manage billing", straight on the card screen
(`flow_data` `payment_method_update`), with the same fixed return address plus a marker only:
`/company/billing?card=returned`. Nothing about the result is in the address.

- **The result is read, not believed.** On return the page asks `POST .../card/check/`. The server
  compares the customer's (or subscription's) default card at Stripe with the one saved when the page
  was opened (the Stripe id only), or uses Stripe's `payment_method.attached` notice when it has
  arrived. The page shows "Card updated", "Not changed", or "Checking your card" (asks again) when
  Stripe cannot be read yet. The answer is saved once, so asking again changes nothing.
- **Card shown** (`GET .../card/`, owner only, `no-store`): brand, last four digits and expiry, read
  from Stripe each time. No card data is stored in our database, logs or audit log.
- **Past due:** it opens in every state with a customer. A new card does not restore access: the
  server asks Stripe to pay the open invoice again (once), the page shows "Payment processing", and
  access returns only on the paid-invoice notice (BERA-165).
- **Audit:** opening and the result are security events (`security.card_update_opened`,
  `security.card_update_result`, with the state or the result word only).
- **Stripe setup:** add `payment_method.attached` to the events of the webhook endpoint (an extra
  that makes the result faster when Stripe cannot be read; the page works without it). The portal
  configuration below is unchanged.

**Stripe portal configuration (repeat in production).** In the Stripe Dashboard, Settings, Billing,
Customer portal (this is configured separately in test mode and in live mode, so do it in both):
allow only **Update payment method** and **View invoice history**. Turn **off** subscription
cancellation, subscription update (plan switching), quantity changes, pause and **customer
information** (billing details are edited in the app, BERA-168). Plan changes and
cancellation go through the app's own flows (BERA-166 and BERA-167). Save the configuration (the
default configuration is the one used).

### Staging and production (BERA-177)

Staging and production run side by side on one Linux server, each with its own database, secrets,
ports, addresses, storage bucket and processes. Nothing is shared.

**Local simulation, not the real server.** The deploy and the rollback were shown working in this
repository's container with `--simulation` (plain processes instead of systemd, two local databases,
ports 18001/13001 and 18002/13002). That proves the scripts and the order of steps, not the real
machine. **The first deploy to the real server is run by the owner with the same scripts, starting
with `--dry-run`.**

**Files.** `deploy/bera_deploy.py` (deploy, rollback, service files, dry run), `deploy/env/*.env.example`
(every setting for each environment, fake values), `deploy/nginx/bera.example.conf`,
`scripts/check_environments.py` (the separation check), `server/config/separation.py`.

**On the server.** A normal user `bera` (never root) owns `/srv/bera` and the env files in `/etc/bera`
(`staging.env`, `production.env`, mode 600, readable only by that user, outside every release):

```
/srv/bera/<env>/releases/<id>/   one folder per release (the last 5 are kept)
/srv/bera/<env>/current          link to the live release;  previous = the one before
/srv/bera/backups/production/    a database dump before every production deploy, kept
```

**First set-up (owner, once).** Create the user and folders; copy `deploy/env/<env>.env.example` to
`/etc/bera/<env>.env` and replace every value (`chmod 600`, owner `bera`); create the two databases
and their accounts (`provision_database_roles`); run
`python deploy/bera_deploy.py units production --out /etc/systemd/system` (and `staging`), then
`systemctl enable` the six services; install the nginx example with the real certificates; then
`python scripts/check_environments.py /etc/bera/staging.env /etc/bera/production.env`.

**Deploy.** `python deploy/bera_deploy.py deploy <staging|production> [--ref <git ref>]`. Add
`--dry-run` to print every step and change nothing. It: checks the env file (mode 600, owner, right
`APP_ENV`) and that staging and production share nothing; unpacks the ref into a new release;
installs and builds; **production only: dumps the database first and keeps the dump**; runs the
migrations; switches `current` in one step; restarts the three services; runs a health check
(`/api/health/` and the web page). **If the check fails it switches back to the previous release by
itself, restarts, and reports the failure** (the failed release is kept for study). It keeps the last
5 releases and always prints the reminder below.

**Rollback.** `python deploy/bera_deploy.py rollback <env> [--to <release>]` switches back (default: the
previous release), restarts and health-checks. It never touches the database.

> **Rule for every migration: a rollback does not undo database changes, so every migration must work
> with both the old and the new release. Add first (columns, tables, as nullable or with a default),
> and remove only in a later release.** The deploy script prints this reminder every time.

**Memory and processes** (one small server holding both environments and the database; these are
starting figures to check against the real machine with `free -m`, set once in `RESOURCES` in
`deploy/bera_deploy.py` and used by the service files):

| Service                                     | Production   | Staging      |
| ------------------------------------------- | ------------ | ------------ |
| API (gunicorn workers, memory limit)        | 2, 700M      | 1, 350M      |
| Background worker (processes, memory limit) | 2, 600M      | 1, 350M      |
| Web (Node heap, memory limit)               | 256 MB, 350M | 160 MB, 250M |

That is about 2.6 GB of limits for both environments, before PostgreSQL and nginx. Each service has
`MemoryMax`, restarts on failure, and runs with `NoNewPrivileges`, `ProtectSystem=strict` and
`ProtectHome`.

**Separation check.** `check_environments.py` (also run by every deploy when both env files exist)
fails if any secret (compared by hash), database account, password or name, bucket, port or
address is the same in both. It prints setting names only, never a value.

**Staging cannot send real email.** It saves every email as a file in `STAGING_EMAIL_FOLDER`; read
them with `python manage.py list_staging_emails` (and `--show <file name>`). Staging refuses to start
with any `EMAIL_HOST`, `EMAIL_HOST_USER` or `EMAIL_HOST_PASSWORD`; production refuses to start with the
folder.

**Staging cannot take real payments.** It accepts test payment keys only and refuses
`STRIPE_ALLOW_LIVE_KEYS`. Production also stays on test keys: a live key is accepted only when
`STRIPE_ALLOW_LIVE_KEYS=true` is set on purpose, which the owner does only after the tax decision
(BERA-170) is made. Neither environment can reach the other's data: different database names and
accounts, buckets and secrets, and the check above.

**Fake data.** Staging holds only fake CVs. `python manage.py seed_staging_data` (staging only) creates a
fake admin, company and three obviously fake CVs with random passwords shown once (it needs one
active plan first). **A production backup is never restored into staging.** The restore drills
(BERA-178) use a separate throwaway database that is deleted afterwards.

**Web build.** The lock file now pins Next.js 16.4.6 (still inside `^16.4.3`): version 16.4.3 made
`next build` stop with a security notice, which would have stopped every deploy.

### Backups (BERA-178)

Production backs up its database every day to a separate private R2 bucket, encrypted, and proves every
week that a backup can be restored. Staging holds only fake data and has no backups. This is built and
tested with a real `pg_dump` and `pg_restore` against a local database; the first run against the real R2
bucket is the owner's (see "First set-up").

**What runs** (systemd timers, made by `python deploy/bera_deploy.py units production`; each is a short
process that stops by itself, limited to 300 MB):

| Job                     | When (UTC)    | What it does                                                                                                                                                                                     |
| ----------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `backup_database`       | daily 02:30   | Streams `pg_dump` through the encryption into the backup bucket, checks the saved size, then removes backups past retention.                                                                     |
| `verify_backup_restore` | Sundays 04:30 | Downloads the newest backup, decrypts it with the key as configured now, restores it into a throwaway database, checks it has tables and applied migrations, and deletes the throwaway database. |
| `check_backup_fresh`    | hourly        | Alerts when no backup succeeded in the last 26 hours (this catches a timer that stopped).                                                                                                        |

**Encryption.** The dump is encrypted as it streams (AES-256-GCM in 1 MiB chunks), so a dump of any size
needs very little memory. The file starts with a header that names the key id, so after a key change older
backups still open with their own key. Damage, a swapped or dropped chunk, or a file cut short is always
noticed. Make a key with `python -c "import secrets; print(secrets.token_urlsafe(48))"`, set
`BACKUP_ENCRYPTION_KEY_ID` (for example `k1`) and `BACKUP_ENCRYPTION_KEY`. To change the key: pick a new id and
key, and set `BACKUP_PREVIOUS_KEYS=k1=<old key>` so old backups still open.
**Keep an offline copy of every key that still has backups, in a place that is neither the server nor the
backup bucket (for example the owner's password manager). Without the key a backup cannot be opened.**

**Retention.** `backup.retention_days` (30) in the platform settings. After a backup was saved and its size
checked, backups older than that are deleted, except the newest `backup.minimum_kept` (7). If a backup
fails, nothing is deleted, so the system can never remove its way down to zero backups.
`backup.late_after_hours` (26) sets when the "late" alert fires.
Data that was deleted in the app stays in older backups until they age out (up to 30 days). Say so in the
Privacy page text (BERA-174) when the owner writes it.

**Alerts.** A failed backup, a failed restore test and a late backup email every active super admin (the
same security alert email, at most once per kind per cooldown) and write an audit entry
(`security.backup_failed`, `security.restore_test_failed`, `security.backup_late`). They state only the kind
of failure (the database could not be copied, the storage could not be reached, the backup could not be
decrypted with the configured key, ...), never an error message, address or value. The timers also end
with a failed status, visible in `systemctl status`. A server that is down entirely cannot email anyone;
watching it from outside is BERA-180.

**First set-up (owner).**

1. Install the PostgreSQL 16 client programs on the server (`pg_dump`, `pg_restore`).
2. In Cloudflare R2 create a **new, separate bucket** for backups (private, no public address) and an access
   key limited to that bucket only. R2 does not offer a key that can write but not delete (check the
   dashboard when you create it), so also: add a **lifecycle rule** that expires objects after 30 days as a
   second layer, and, if your R2 plan offers a bucket lock, a retention lock of a few days so a stolen
   key cannot wipe the bucket at once. A key limited to this bucket cannot touch the CV bucket.
3. Create the restore-test account in PostgreSQL (it can only create throwaway databases):
   `CREATE ROLE bera_restore_test LOGIN PASSWORD '<real password>' CREATEDB NOSUPERUSER NOCREATEROLE;`
   and put its address in `RESTORE_TEST_DATABASE_URL`, pointing at the `postgres` database.
4. Fill the `BACKUP_*` and `RESTORE_TEST_DATABASE_URL` values in `/etc/bera/production.env` (see
   `deploy/env/production.env.example`), run `provision_database_roles` (the read-only `backup` account is
   the one named by `BACKUP_DATABASE_URL`), run `units production`, install the files and enable the timers
   (`systemctl enable --now bera-production-backup.timer bera-production-restore-test.timer
bera-production-backup-check.timer`). Production does not start without these settings.
5. Run the three commands once by hand (`python manage.py backup_database`, then `verify_backup_restore`) and
   check the object appears in the bucket. Test the alert: set a wrong `BACKUP_ENCRYPTION_KEY` for one run of
   `verify_backup_restore` and confirm the super admins get the email, then put the right key back.

**Restoring after a loss.**

1. Stop the app (`systemctl stop bera-production-api bera-production-worker`).
2. Decrypt the newest backup (or one chosen with `--name`) into a dump file, restore it into a **new**
   database, and delete the file: `python manage.py decrypt_backup /secure/folder/plain.dump`, then
   `pg_restore --no-owner --dbname <new database> /secure/folder/plain.dump`. The right key is chosen by the id
   in the file's header, so the old keys must be in `BACKUP_PREVIOUS_KEYS`. The dump file holds all the data:
   keep it in a private folder and delete it as soon as the restore is done.
3. Point `DATABASE_URL`, `MIGRATION_DATABASE_URL` and `BACKUP_DATABASE_URL` at it, run
   `provision_database_roles` and `migrate`, start the app.
4. **Re-apply every deletion made since the backup.** The restore brings back data that was deleted after the
   backup was taken, which would break promises made to companies and candidates. The audit log records each
   deletion by id only (`candidate.deleted`, `company.deleted`, and company deletions confirmed after the grace
   period); take the audit log entries newer than the backup's time from the live log (the old database, or the
   log files if it is gone), and delete the same candidates and companies again. The daily retention jobs
   remove CVs that are past their retention by themselves. Do this **before** letting people in.
5. A production backup is never restored into staging.

The restore test and every command above use only the throwaway database for restores; nothing ever
overwrites the live one.

### Server security (BERA-179)

The server answers web traffic only for Cloudflare, accepts logins only with an SSH key, installs security
updates by itself, and has a scan that checks the public address. Everything below is in `deploy/harden/`,
`deploy/nginx/` and `scripts/scan_public_address.py`.

| Layer                             | What it does                                                                                                                                                                                                                                                                                                                                                     | Where                                                   |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Firewall                          | Ports **80 and 443 only** accept Cloudflare's address ranges, fetched from Cloudflare and refreshed every 6 hours. If the fetch fails, the last good list is kept; with no good list nothing is changed, so the ports are never opened to everyone. **SSH is never touched by this rule.**                                                                       | `deploy/harden/cloudflare_firewall.py`, `systemd/`      |
| Authenticated Origin Pulls        | nginx accepts a request only if it carries **our own** client certificate (one for staging, a different one for production), uploaded to Cloudflare. Without it, or with the other environment's, the connection is closed with no answer. This is what stops another Cloudflare customer from reaching us, which the shared Cloudflare certificate would allow. | `origin_pull_certificate.py`, `nginx/bera.example.conf` |
| Unknown names and the server's IP | No certificate is shown (`ssl_reject_handshake`) and plain web requests are closed (`return 444`).                                                                                                                                                                                                                                                               | `nginx/bera.example.conf`                               |
| HTTPS and headers                 | TLS 1.2 and 1.3 only, no version in headers, HSTS (one year), and the app's own headers (CSP with a one-time script code, no framing, no sniffing, no referrer for token links).                                                                                                                                                                                 | `nginx/00-bera-global.conf`, the app                    |
| SSH                               | Key only: no passwords, no root login, 3 tries. Who may reach the port is **not** set here; see "Hetzner firewall".                                                                                                                                                                                                                                              | `ssh_hardening.py`                                      |
| Updates                           | Operating system security updates install daily by themselves; a restart happens at 05:30 UTC only when needed (a kernel), after the backup and the restore test.                                                                                                                                                                                                | `automatic_updates.py`                                  |
| Scan                              | Checks the public address from outside (certificate, old TLS, http to https, headers, versions, search-engine rules, the payment notification path) and, with `--origin-ip`, that the server ignores anyone who is not Cloudflare.                                                                                                                               | `scripts/scan_public_address.py`                        |

Every script that changes the firewall, SSH or updates has `--dry-run`, **prints the change before it applies
it**, never restarts SSH (only reloads it, so open sessions stay open) and has an undo command.

**What was only simulated here, and what the owner runs first on the real server.**
Tested here with real tools: the nginx example (nginx 1.24) ran on other ports with fake certificates. A request
with our client certificate reached the right app; none, the other environment's certificate, a request by IP
address, an unknown name, plain http by IP and TLS 1.1 were all refused, and `Server` showed no version. The
firewall rules were checked for correct syntax with `nft --check`, and the choice of list (fresh, last good,
none) was tested with fakes. Not done here: loading the firewall rules (this container does not allow it),
fetching Cloudflare's real list (no access from here), changing a real SSH server, installing the update
package, uploading a certificate to Cloudflare, and the scan against the real public address. **The owner runs
each of these first on the real server, starting with `--dry-run`, in the order below.**

**Order of work on the real server** (the order matters: the firewall comes last, so the site is never cut off):

1. Copy the scripts: `sudo install -d /usr/local/lib/bera-harden && sudo cp deploy/harden/*.py /usr/local/lib/bera-harden/`.
2. **Updates.** `sudo apt install unattended-upgrades`, then `sudo python3 /usr/local/lib/bera-harden/automatic_updates.py apply --dry-run`,
   then without `--dry-run`. Use `--no-auto-reboot` to restart by hand; `automatic_updates.py check` says if a
   restart is waiting. Weekly: run `check`. Undo: `automatic_updates.py undo`.
3. **SSH** (keep a second SSH session open the whole time).
   Make sure you can sign in with your key as a normal user (not root) with sudo. Then
   `sudo python3 /usr/local/lib/bera-harden/ssh_hardening.py apply --user YOURNAME --dry-run`, read the output, and repeat
   with `--i-have-a-second-session` instead of `--dry-run`. It refuses to run if the user has no working key
   or the key files have rights the SSH server would ignore. Open a **new** terminal and sign in to prove it
   works before closing the old one. Check what the server really uses: `ssh_hardening.py check`.
   **Undo:** in the second session, `sudo python3 /usr/local/lib/bera-harden/ssh_hardening.py undo` (removes
   `/etc/ssh/sshd_config.d/10-bera-hardening.conf` and reloads). If every session is lost, use Hetzner's
   console from the cloud dashboard and run the same command.
4. **Hetzner firewall (suggested).** In Hetzner's own cloud firewall allow SSH (port 22) only from the owner's
   address (and keep Hetzner's console as the way back in if the address changes); allow 80 and 443 from anywhere
   there, the server's own rule narrows them to Cloudflare. This is a second layer outside the server.
5. **Certificates** (use the app's Python, which has the `cryptography` library, on a computer you trust):
   `python deploy/harden/origin_pull_certificate.py create --env staging --out ./aop` and again with
   `--env production`. Put `staging-origin-pull-ca.pem` and `production-origin-pull-ca.pem` in `/etc/bera/tls/`
   on the server. The `*-client.pem` and `*-client.key` files are for Cloudflare: upload them, then **delete the
   `.key` files**. The authority's private key is never saved, so nobody can make more client certificates; to
   renew, create again (about every two years; `origin_pull_certificate.py check --folder /etc/bera/tls` warns
   60 days before). While renewing, nginx can trust both: put the old and the new authority file into one file.
6. **Site certificates.** The firewall keeps Let's Encrypt's web check out, and only Cloudflare ever connects,
   so use a **Cloudflare Origin CA certificate** per site (made in Cloudflare's dashboard, 15 years), saved as
   `/etc/bera/tls/<env>-origin.pem` and `.key` (mode 600, owned by root). In Cloudflare set SSL mode to
   **Full (strict)**, "Always use HTTPS" on and the minimum TLS version to 1.2.
7. **Cloudflare first, nginx second.** Upload each client certificate and turn Authenticated Origin Pulls on in
   Cloudflare **before** nginx starts to demand it (otherwise the site stops). Per zone: upload with
   `POST /zones/<zone>/origin_tls_client_auth` and enable with `PUT /zones/<zone>/origin_tls_client_auth/settings`
   (`{"enabled": true}`). If staging and production are in the **same Cloudflare zone**, a per-zone certificate
   is shared by both names; then use Cloudflare's per-hostname option so each name gets its own certificate.
   The exact calls and screens change; follow Cloudflare's current "Authenticated Origin Pulls, custom certificate"
   documentation. I could not check them from here.
8. **nginx.** Copy `deploy/nginx/00-bera-global.conf` to `/etc/nginx/conf.d/` and the sites from
   `bera.example.conf` (with the real names) to `/etc/nginx/sites-enabled/`; `sudo nginx -t`, then
   `sudo systemctl reload nginx`. Behind Cloudflare `TRUSTED_PROXY_COUNT` is **2** (Cloudflare and nginx).
9. **Firewall, last.** Copy `deploy/harden/systemd/*` to `/etc/systemd/system/`, then
   `sudo python3 /usr/local/lib/bera-harden/cloudflare_firewall.py apply --dry-run` (it prints the ranges and the table),
   then `sudo systemctl enable --now bera-cloudflare-firewall.service bera-cloudflare-firewall.timer`.
   The rules only concern ports 80 and 443 and live in their own table (`bera_web`); SSH and other rules are
   untouched, and the rules are loaded again at every restart before nginx starts.
   If the list cannot be fetched, the last good one is kept and the service shows as **failed** (exit status 3)
   so someone looks; look with `systemctl status bera-cloudflare-firewall` and `cloudflare_firewall.py status`.
   **Undo:** `sudo python3 /usr/local/lib/bera-harden/cloudflare_firewall.py remove` (or `sudo nft delete table inet bera_web`),
   and `sudo systemctl disable --now bera-cloudflare-firewall.timer` so it is not loaded again.
10. **After switching it on, check the site and the Stripe webhook through Cloudflare.** Open the website and sign
    in on both names. For the payment notification send a test event from Stripe's dashboard (test mode) to
    `/api/payments/stripe/webhook/` and see it succeed. **Cloudflare's own bot or firewall rules must not
    block that path**: add a rule that skips bot protection and managed challenges for the path
    `/api/payments/stripe/webhook/`. The scan below also sends an unsigned request there and expects the app's
    own refusal (`400`, `invalid_signature`); anything else means something is in the way.
11. **Scan.** `python scripts/scan_public_address.py https://www.example.com --origin-ip <server address>` for
    production and the same for staging. It must end with `PASSED`. Also run the outside scanners once (SSL
    Labs for the TLS grade, securityheaders.com for headers) against the public address. SSH port 22 is
    reported as information only (it is open on purpose, key-only).

**Keep working order if something goes wrong.** The firewall never touches SSH; SSH changes are undone from a
second session or Hetzner's console; nginx is checked with `nginx -t` before a reload; each step has its own undo
above. Do not do steps 7 to 9 in the wrong order.

### Monitoring and alerts (BERA-180)

Two separate things watch the system, because each catches what the other cannot:

|                                | What it proves                                                                                              | Where it runs                                                                                     | Built in code?                  |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------- |
| **Heartbeat** (dead-man check) | The server, the timer and the app's own checks are alive and healthy.                                       | Our server pings an outside service every 5 minutes. When the pings **stop**, the service alerts. | Yes                             |
| **Public uptime check**        | A visitor can really reach the site: Cloudflare, nginx, the certificate, the app and the database together. | An outside service requests the public health address like a visitor.                             | No: set up by the owner (below) |

**The health check** (`python manage.py check_system_health`, run every 5 minutes by `bera-<env>-health.timer`,
made by `deploy/bera_deploy.py units`) measures the following. Limits are platform settings (`monitor.*`), so
they can change without a release:

| Measurement                                                                                                                           | Alert when                  | Setting                                               |
| ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | ----------------------------------------------------- |
| Disk (the fullest of `/` and the app folder, as `df` shows it)                                                                        | more than 85% used          | `monitor.disk_used_percent_limit`                     |
| Memory, from the kernel's **available** figure (not "free", which looks alarming on a healthy server because the cache uses the rest) | more than 90% in use        | `monitor.memory_used_percent_limit`                   |
| Background jobs waiting (due now; work held while AI is paused on purpose is ignored)                                                 | more than 200               | `monitor.waiting_jobs_limit`                          |
| The longest wait of a job that is due                                                                                                 | more than 30 minutes        | `monitor.job_waiting_minutes_limit`                   |
| Stuck jobs                                                                                                                            | more than 3                 | `monitor.stuck_jobs_limit`                            |
| Emails queued for longer than 15 minutes (`monitor.email_queue_minutes`)                                                              | more than 10                | `monitor.email_backlog_limit`                         |
| Server errors (a count per minute, numbers only)                                                                                      | 10 or more within 5 minutes | `monitor.error_limit`, `monitor.error_window_minutes` |

**Noise control.** Every limit above except the error rate must be exceeded for **3 checks in a row**
(`monitor.checks_in_a_row`) before anything is sent; one busy moment is not an alert. The error rate is already
counted over a time window, so it does not wait. An alert goes out as the same email the security alerts use
(every active super admin, at most once per kind per cooldown, `security.alert_cooldown_minutes`) and one
audit entry (`monitor.disk_full`, `monitor.memory_low`, `monitor.jobs_waiting`, `monitor.job_waiting_too_long`,
`monitor.jobs_stuck`, `monitor.emails_backed_up`, `monitor.error_rate`) is written when the limit has been
exceeded long enough. The email and the audit entry hold only the kind and **one number** (for example "Now: 91%
used."): nothing about a company, a file or a person. The error counter keeps a count per minute and nothing
else; the failure itself is in the log under its reference.

**Heartbeat.** The check pings `HEARTBEAT_URL` after it runs **only if every measurement is within its limit**, so a
failing check stops the ping. The backup pings `BACKUP_HEARTBEAT_URL` after each **successful** backup, which closes
the gap noted in the backup section (a server that is down cannot email anyone). The ping is a plain `GET` of the
address: no body, no query, no data about us. Both addresses are secrets (they name our checks); production does
not start without them (`config/secrets.py`). Staging may set its own `HEARTBEAT_URL` (never production's; the
environment check compares them), or none.
Set up at Healthchecks.io (free plan is enough):

1. Create a check **Bera production health**: period 5 minutes, grace 10 minutes. Copy its ping address into
   `HEARTBEAT_URL`.
2. Create **Bera production backup**: period 1 day, grace 3 hours (the backup runs at 02:30 UTC). Its address goes into
   `BACKUP_HEARTBEAT_URL`.
3. Add the owner's own email (and, if wanted, SMS or Telegram) as the notification channel. Optionally add a second
   check for staging.

**Public uptime check (no code; the owner sets it up).** At an outside service (UptimeRobot or Better Stack, the owner's
choice) add an HTTPS monitor for `https://www.example.com/api/health/`, every 1 to 5 minutes, expecting status 200 and
the text `ok`, with the owner's email (and phone, if wanted) as the contact. It must use the **public address**, so the
request goes through Cloudflare like a real visitor and breaks when Cloudflare, nginx or the certificate breaks. Turn
on the certificate-expiry alert too. The health address reveals nothing: it answers `{"status": "ok"}` or, if the
database cannot be reached, a plain "Not available." with status 503, and sends no software version
(a test guards this).

**Alerts still reach the owner when our own email is broken.** Our alert emails go through our server and our email
provider. If either is the problem, nothing would arrive. That is exactly why the heartbeat service and the uptime
service are **outside** services that send their **own** email: they alert on silence or on a failed visit and need
nothing from us. The alerts in our email are for the problems that leave the server working.

**Testing every alert.** In the code, one test per alert (`monitoring/tests/`, `core/tests/test_health_reveals_nothing.py`,
`backups/tests/`) makes the reading cross its limit and checks the audit entry, the email and the ping. On the real server:

- `python manage.py send_test_monitoring_alert` sends all seven monitoring emails to every active super admin once,
  ignoring the cooldown, so you see how each looks and that they arrive. `python manage.py send_test_security_alert`
  does the same for the security alert.
- Heartbeat: `sudo systemctl stop bera-production-health.timer`, wait for the grace period, and Healthchecks emails
  the owner; start the timer again. (`python manage.py check_system_health` on its own prints each reading.)
- Uptime check: use the "send test notification" button of the outside service, or point a temporary monitor at the
  staging address and stop `bera-staging-web` for a few minutes.

**Only simulated here.** The readings, the limits and the pings were exercised in tests with fake values and a fake
request; no Healthchecks, UptimeRobot or Better Stack account was used, so the first real ping and the first real
outside alert are the owner's to check.

### Taxes (BERA-170): postponed

Tax handling is postponed in writing. It depends on the business registration and on the payment
provider setup, and neither is decided yet. No tax field, rate or calculation exists in the code.

**Still to be decided by the owner**

- The country where the business is registered.
- Whether Stripe Tax is turned on.
- How the tax number is used (for example reverse charge or exemption).
- How the billing address country is used for tax.

**Ready**

- The billing country and the tax number are stored and shown on Stripe invoices (BERA-168).
- The locked sign-up country (which decides the PKR display price) is separate from the billing
  address country, and editing billing details never changes it.

**The platform runs in Stripe test mode only until this is decided.** Live charging must not be
switched on before it (the code already refuses any key that is not a test key).

### Pricing page (BERA-171)

`/pricing` lists the active plans from `GET /api/plans/` (hidden and archived never appear, the order
and prices are the admin panel's, the price is for the visitor's detected country), with the key
limits. With no plans it shows a friendly message. "Choose plan" goes to `/company/billing` for
anyone signed in (a member sees that page's normal no-access message) and to `/signup` for everyone
else; the links carry no plan or price, and the plan is chosen on the billing page after sign-up.

`GET /api/auth/company/status/` tells the page whether the visitor is signed in. It always answers
200 with only `{"signed_in", "can_pay"}` (`can_pay` is true for the owner), never redirects, follows
the normal session rules (one silent renewal when only the refresh token is still valid, false for a
blocked user, a suspended company or an ended session) and uses the general rate limit.

### Website content (BERA-173)

The approved wording of Home, Features and How it works is kept word for word in
`web/src/components/website/content.ts`; the pages only lay it out with the shared `Card` and
design tokens (so both themes follow). Change the text there only when the owner approves new text.

### Cookie notice (BERA-176)

**There are no non-essential cookies, so no cookie notice is shown.** Everything the site stores is
needed for it to work: the sign-in cookies (`bera_company_*`, `bera_admin_*`), the CSRF cookie
(`bera_csrf`) and the theme choice in the browser's `localStorage` (`bera-theme`, never sent to the
server). There is no analytics, advertising or tracking.

`docs/cookies.json` lists every cookie and browser storage key with its purpose and whether it is
essential. It also lists what is **outside our code**: when the site is behind Cloudflare it may set
its own security cookie, and Stripe's hosted pages set their own cookies on Stripe's own domain.

Tests fail (server `core/tests/test_cookie_list.py`, web `src/lib/cookieList.test.ts`) if the server
sets a cookie that is not on the list, if code outside the known files uses browser storage or writes
a cookie, if a non-essential entry is added for our code, or if an analytics or tracking library
appears in the dependencies. The failure says to update the list and that a cookie notice is then
required before release. That notice would be new work with wording from the owner; nothing for it is
built now (no component, switch or flag).

### Search engines and sharing (BERA-175)

Every public page (Home, Features, How it works, Pricing, FAQ, Contact, Terms, Privacy, Log in, Sign
up) has a title ("Page | Name", Home is just the name), a description, a canonical address and sharing
tags (Open Graph and Twitter card). The approved wording is the `PUBLIC_PAGES` table in
`web/src/lib/seo.ts`; the platform's name in it comes from the app name setting (`/api/platform/`), not
from the table.

- **Preview image:** put the cover at `web/public/og-cover.png` (1200 x 630). The image tags are
  written only while that file exists, so a link never points at a missing image. **The cover image is
  still to be provided.**
- **`NEXT_PUBLIC_SITE_URL`:** the public address, used only for the sitemap, canonical and sharing
  links, never for any security decision. In production it must be `https://...` with no path and no
  trailing slash, or the web app will not build or start. Development falls back to
  `http://localhost:3000`.
- **Sitemap and robots:** `/sitemap.xml` lists only the ten public pages (no dates). `/robots.txt` allows
  everything public and points to the sitemap; it names no private path, because that would publish
  the address. Private pages are kept out of search by `noindex` instead: the middleware sends
  `X-Robots-Tag: noindex, nofollow` and each page or layout carries the meta tag, for the company and
  admin panels, `/r/<token>`, reset-password, verify-email, accept-invite, confirm-email-change,
  undo-company-deletion, forgot-password and the development sample. The links that carry a secret
  also send no referrer. A test walks every page of the app and fails if a private one comes back
  without noindex.
- **Speed:** the pages are small, use self-hosted fonts and no extra scripts; the app name is cached
  for five minutes so it never slows a page.

### FAQ and legal pages (BERA-174)

`/faq` shows the approved FAQ (`web/src/components/website/content.ts`; the two answers about cost and
availability are left out on purpose, pricing is on the Pricing page). `/terms` and `/privacy` hold
**no legal wording yet**: they show "This page is being prepared". The text is supplied by the owner in
`server/platform_settings/legal_documents.py` (`TERMS` and `PRIVACY`: a title and sections of
paragraphs) and served to the pages by `GET /api/legal/`.

**Legal review (launch blocker).** `GET/PUT /api/admin/settings/legal-review/` (super admin only,
action `legal.review`) says whether a lawyer reviewed the text. Turning it on needs the reviewer's
name; the date defaults to today and cannot be in the future; the version marker of the reviewed text
is stored with it; and it cannot be turned on while either text is empty. Turning it on or off is in
the audit log (`admin.legal_review_marked` / `_cleared`, with the version only, never the reviewer's
name). If either text changes after a review, the status goes back to "not reviewed" by itself
(`admin.legal_review_reset`). The public pages never show a "draft" or "reviewed" label. The Launch
checklist (BERA-184) must call `platform_settings.legal_review.is_reviewed()` and refuse to pass while
it is False. There is no admin screen for it yet, only the API.

### Contact form (BERA-172)

`/contact` sends a message to the support address (`general.support_email`) and stores it.
`GET /api/contact/form/` gives the page the privacy notice and a signed "form opened" token (a fresh
one is fetched before it expires). `POST /api/contact/` takes `name`, `email`, `message`, the hidden
`website` field and the token, and always answers with the same thank-you, so a bot learns nothing.

- **Limit:** the existing contact rule, 3 per hour per address (`rate_limits.contact_per_hour`), on
  every send including dropped spam. Opening the form is not counted.
- **Spam:** no third-party captcha. A message is dropped silently (nothing stored or emailed) when the
  hidden field is filled, or the token is missing, forged, sent faster than `contact.min_fill_seconds`
  (3) or older than `contact.form_max_age_seconds` (1 hour). Each drop is a security event
  `security.contact_spam_dropped` carrying only the reason, never what was written.
- **Stored:** name, email and message are encrypted (`ContactMessage`) and a daily job deletes them
  after `contact.retention_days` (90). There is no inbox screen yet: the email to support is how
  messages are read. Limits for name and message length are `contact.max_name_length` and
  `contact.max_message_length`.
- **Failure:** if the email cannot be queued or the database fails, nothing is kept and the sender
  gets "We could not send your message. Please try again in a few minutes." (503).
- **Privacy notice:** the platform setting `contact.privacy_note`, shown beside the form with a link
  to the Privacy page. `{days}` is replaced by the retention period, so the notice always says how
  long a message is kept, and a note without `{days}` is refused. **Before launch the owner must
  review this notice together with the Privacy page (BERA-174).**

### Plans management

Super admins manage the subscription plans under `/api/admin/plans/` (list and create; read,
`PATCH` and `DELETE` on `<id>/`). API only; the Admin Plans and Pricing pages and the public
pricing route (which needs the visitor's country) come with later tickets.

- **Fields:** name, short description, USD price per month, optional PKR price, CVs per month, CVs
  per project, maximum projects, maximum team accounts (including the owner), maximum top-N,
  status (active, hidden, archived) and display order (there is no AI token cap on a plan). Plans are monthly; no
  rollover. Limits are positive whole numbers; prices are positive with two decimals.
- **Starting plans** (data migration, hidden): Starter 250 CVs / 3,000 PKR, Growth 500 CVs /
  5,000 PKR. Only two plans can be active at once (`plans.max_active`); the pricing page shows
  them. The USD prices and the other limits are set by the owner. A plan cannot be active until every number except the PKR price is filled in.
- **Subscribers:** price and limit changes never reach current subscribers silently. They wait as
  a pending change until renewal (`plans.service.apply_pending_change`, for the Subscription
  states ticket to call) unless the edit says `"apply": "now"`. Name, description, order and
  status apply at once. `plans/subscribers.py` (`subscriber_count`) returns 0 until subscriptions
  exist. A plan with subscribers can be archived but not deleted.
- **Pricing page:** `plans.service.active_plans()` returns only active plans, in display order.
- **Audit:** create, change and delete are written with the old and new values; a change or delete
  needs a written reason. Only super admins can do any of it.

### Company data isolation

A company can only reach its own data: through `core/scoping.py`, lists, searches, single
records, downloads and updates all start from the signed-in person's company, and a record of
another company gives exactly the answer for a record that does not exist. The isolation tests
(`signin/tests/test_company_isolation.py`) try to reach another company's data for every kind
the ticket names (projects, CVs, results, users, files, usage, invoices, exports, shared
reports), by detail, list, live updates, search, download or export link, change, delete,
company parameters in the address, other kinds' identifiers, forged and moved sessions, and as
a visitor or an admin. They use stand-in kinds until the real features exist. **When a new kind
of company data is added**, its model must be built on `CompanyOwnedModel`, and a test fails
until its name is listed in `REAL_MODELS_WITH_ISOLATION_TESTS` there, next to isolation tests
for it. Run them alone, for example before launch, with:

```
python -m pytest -m isolation
```

### Security test suite

The tests that protect the security rules are listed by area in
`server/core/tests/security_suite.py` and carry the `security` marker: sign-in, tokens
(tampered, unsigned, expired, reused, wrong audience), permissions per role, wrong-company
access for every kind of object, hostile input, rate limits, and blocked or suspended people.
`core/tests/test_security_every_route.py` walks every protected route of the server and
attacks it in all of those ways, so a new route is covered the day it is added.

They run with the normal `python -m pytest`, so a failing security test fails the change.
`python -m pytest -m security` runs them alone, and CI shows them as their own check, "Security
tests". To make that check block merging, require "Security tests" (with the other checks) in
the repository's branch protection settings on GitHub; that setting lives on GitHub, not in
the code. **Keep extending it**: when a feature adds a route, a role, a kind of company data
or a limit, its security tests go into one of the areas above (or a new area is added there);
`core/tests/test_security_suite.py` checks that every area and file is present.

### Database accounts and protected data

Three database accounts exist, locally too: the app (rows only, cannot change the structure), the
migrator (`migrate`) and backups (read only). `scripts/dev.py` creates them; staging and
production use `python manage.py provision_database_roles`. See
[docs/security/database.md](docs/security/database.md), which also shows how to store a field
encrypted and still find it by a hash. If you have a local database from before this change, run
`python scripts/dev.py reset-db` once (with Docker also `docker compose down -v` first).

## Create project

`POST /api/company/projects/` (`server/projects/`) creates a project for the signed-in user's own
company; the company is never read from the request. Owners and members may both create.

- Fields: `title` (required, up to 120 characters) and `job_description` (required, up to 15,000,
  pasted text), plus `acknowledge_warnings`. The limits are the platform settings
  `projects.title_max_length` and `projects.description_max_length`. The optional PDF/DOCX file
  comes with the Text reading from files ticket; this one takes pasted text only.
- The project limit uses `plans.limits.check_projects` while the company row is locked, so two
  creations at once cannot pass it together. A reached limit answers 409 `project_limit_reached`
  with `details.prompt` (`upgrade` or `renewal`), and the form opens the matching popup.
- Warnings never refuse a project: a description under `projects.short_description_length` (300)
  characters, and a title the company already uses (case ignored). Without
  `acknowledge_warnings: true` the server answers 409 `project_warnings` with the list in
  `details.warnings`; the form shows them in a popup and "Create anyway" sends it again confirmed.
- The reading and scoring models and the reading and scoring prompt versions (`ai.reading_model`,
  `ai.scoring_model`, `ai.reading_prompt_version`, `ai.scoring_prompt_version`; see Model settings
  and Prompt versions) are copied onto the project when it is created. They change only by an
  admin action. Showing them to admins comes with the Companies detail ticket.
- The plan meter's project count now counts real projects.

## Projects list

`GET /api/company/projects/` returns the signed-in user's own company's projects (owners and
members), one page at a time. The company is never read from the request.

- Query: `search` (part of the title, case ignored), `status` (`active` default, `archived`,
  `all`), `sort` (`updated` newest first default, `title`, `best_score` highest first, projects
  without a score last) and `page` (from 1). Unknown fields or values answer 400; a page past
  the end is an empty list.
- Page size is the platform setting `projects.page_size` (20). The answer has `results`, `page`,
  `page_size`, `total` and `pages`.
- Each row: `id`, `title`, `cv_count`, `best_score`, `status`, `updated_at`. CV count (0) and
  best score (empty) come from `projects/listing.py::with_figures`, the one place to change when
  the Candidate record ticket adds candidates.
- Projects now have a `status` (`active` or `archived`; archiving itself is a later ticket) and
  an `updated_at` that moves on every save.
- The Projects page shows the list with search, sort and filter controls, and Previous / Next
  when there is more than one page.

## Edit, archive and delete project

Routes under `/api/company/projects/<id>/` (own company only; another company's project is
"not found"): `GET` (reading), `PATCH` (edit title and/or job description, same limits as
creating; the pinned model and prompt version never change), `POST archive/`, `POST restore/` and
`DELETE` (owner only, body `{"confirm_title": "<exact title>"}`). Owners and members may edit,
archive and restore. The Settings tab of the project page has these actions.

- **Archived** is read-only and reversible. `projects.service.require_editable(project)` refuses
  with 409 `project_archived`; every later ticket that edits a project or accepts uploads must
  call it first (downloads do not). Archived projects do not count toward the project limit
  (`active_project_count`), so restoring one is checked against the limit again and can answer
  `project_limit_reached` with the Upgrade prompt. Past usage stays in the usage history.
- **Delete** goes through `projects/deletion.py::delete_project` in one transaction: running work
  is stopped first (`register_work_stopper`), then each kind of project data is removed
  (`register_project_data`, which also removes files from storage), then the project. If any step
  fails nothing is deleted. **Every ticket that stores project data (files, candidates, scores)
  must register it there and add its name to `EXPECTED_REGISTRATIONS` in
  `projects/tests/test_project_deletion.py`**; a guard test fails for any model that points at a
  project and is neither registered nor kept on purpose (the usage ledger).
- Deletion is logged in the company's activity log as `project_deleted` with the project's
  identifier only: no title and no names.

## Requirement extraction and the shared AI call

**The one AI call.** `ai/client.py::call_ai(company_id, model=, instructions=, text=, project_id=,
cv_id=, estimated_cost=)` is the only way the app reaches the AI provider (a test fails if another
file imports it). It uses the official `openai` library, the key `OPENAI_API_KEY` (required in
staging and production, held by the app only; without it every call reports "unavailable" and
screens fall back to manual entry), the platform timeout `ai.request_timeout_seconds` and output
size `ai.default_max_output_tokens`, and records the answer's tokens with
`usage.add_tokens`, so they count toward the company's token usage and never as a CV. Cost is
passed in by the AI usage tracking ticket (zero until then). Nothing sent or received is logged.
Model settings, Prompt versions and AI usage tracking extend this function; do not add another.

**Suggesting requirements.** `POST /api/company/projects/<id>/requirements/suggest/` (own
company; archived projects are refused) asks the AI for must-have and nice-to-have requirements
using the project's pinned model and the stand-in prompt `ai.requirement_extraction_prompt`
(Prompt versions will supply prompts by the pinned version). Nothing is saved: the Requirement
editor lets the person edit and confirm. Before the call `check_ai_allowed` checks that the plan, trial or free
access allows AI work (409 with the Upgrade prompt).

- The answer is untrusted: entries with an unknown kind, no text, more than
  `requirements.max_length` (120) characters or repeating another are dropped, and at most
  `requirements.max_total` (30) are kept, with a `trimmed` warning when more were given.
- AI unavailable or nothing usable: HTTP 200 with `fallback: true` and a friendly `message`
  inviting manual entry; tokens already spent are still counted.
- Warnings: `short_description` (under `projects.short_description_length`, few requirements
  expected) and `other_language` (the AI reports a language other than English; the requirements
  are written in the description's language).
- The Requirements tab has a "Suggest requirements" button showing the proposal read-only.

## Requirement editor

`GET` and `PUT /api/company/projects/<id>/requirements/` (own company; owners and members). The
whole list is sent and replaces the stored one, so order, weights and removals can never
disagree. Each requirement has a `kind` (`must` or `nice`), `text` (up to `requirements.max_length`, 120) and a `weight` from 1 to `requirements.weight_max` (5, default `requirements.weight_default`,
3); at most `requirements.max_total` (30) per project. Sending an `id` keeps an existing one.
An archived project is read-only (409 `project_archived`).

- **Near-duplicates** (same words, or at least `requirements.near_duplicate_percent` similar)
  come back as `near_duplicate` warnings on read and save; they never block saving.
- **Re-scoring notice.** A change that affects scoring (kind, wording or weight, not order) when
  CVs were already scored answers 409 `rescoring_needed` with `details.cvs` and
  `details.estimated_cost`; the editor shows them in a popup and "Save changes" sends the list
  again with `acknowledge_rescoring: true`. The numbers come from
  `projects/rescoring.py::rescoring_estimate`, which the Re-scoring ticket fills in (nothing is
  scored yet, so it reports zero).
- **Before scoring.** Scoring tickets call `requirements.require_requirements_for_scoring(project)`:
  409 `requirements_needed` when the project has none.
- Requirements are removed with their project (registered in `projects/deletion.py`). The
  suggestions from the AI can be added to the editor with "Add to requirements" and are saved
  only when the person saves.

## Project scoring settings

`GET` and `PUT /api/company/projects/<id>/scoring/` (own company; owners and members). `PUT`
sends every value: `must_weight_percent` and `nice_weight_percent` (always totalling 100;
default 70/30), `recommendation_threshold` (0 to 100; default 75) and `top_n` (default 10).
`GET` also returns `top_n_cap`, the plan's limit. The panel is on the project's Settings tab.

- **Defaults.** A project with no saved row follows `projects/scoring_settings.py::
scoring_defaults()`, today the platform settings `scoring.must_have_weight_percent`,
  `scoring.nice_to_have_weight_percent`, `scoring.strong_match_min` and `scoring.top_n`; the
  company's own scoring defaults plug in there. Saving stores the project's own values.
- **Plan cap.** `top_n` is checked with `plans.limits.check_top_n` (409 `top_n_limit_exceeded`
  with the Upgrade prompt, Renewal when the subscription has ended) and shown never above the
  cap, even if the plan was lowered after saving.
- **Impossible combinations** answer 400 with a message per field: weights not adding to 100 or
  outside 0 to 100, a threshold outside 0 to 100, a top list under 1. The database refuses
  weights that do not total 100 as well.
- **Recalculation.** Saving a change calls `projects/recalculation.py::recalculate_scores`, which
  never uses the AI (the per-requirement results are kept and only recombined). The Score
  calculation ticket fills it in; today it has nothing to recalculate and reports 0. An archived
  project's settings cannot be changed. The extra-factors choice comes with the Extra scoring
  factors ticket.
- Settings are removed with their project (registered in `projects/deletion.py`).

## Bulk CV upload

`POST /api/company/projects/<id>/cvs/` (multipart, field `files`; own company, owners and
members) takes CVs for a project, and `GET` on the same address returns what the upload area
checks first (`allowed_types`, `max_file_size_mb`, `max_files_per_batch`, all platform
settings `uploads.*`). The answer has one result per file, in order: `accepted`, or `rejected`
with a `code`, a plain `message` and, for a plan limit, the `prompt` (upgrade or renewal). Good
files go through while bad ones get their own message. The upload area on the project's Overview
tab sends each file in its own request, so it shows per-file progress and, after a dropped
connection, "Try again" re-sends only the failed file.

- **Batch rules (whole batch or nothing).** A batch (one drop of files, sharing a `batch` id) has
  1 to `uploads.max_files_per_batch` files (at most 30, default 30). A bigger one is refused as a
  whole (400 `too_many_files`, "Only 30 files can be uploaded at a time. Nothing was added: ...");
  files already accepted under the same batch id count, because the screen sends each file by
  itself, and the screen itself refuses the whole drop before sending anything. One person may
  have at most `uploads.max_files_in_progress_per_user` (60) files awaiting confirmation, waiting
  or being processed, over all their batches; a batch that would pass it is refused as a whole
  (409 `too_many_in_progress`, saying how many are in progress and to wait for some to finish).
  The check is made again under the company lock, so uploads at the same moment cannot pass it
  together. The company upload rate limit (100 files per 10 minutes) is unchanged; a company has
  at most 3 accounts, so 3 people with 30 files each (90) still fit.
- **Order of checks per file:** type
  (`wrong_type`), empty, size (`too_large`), then the content (`damaged`, `password_protected`).
  Then, with the company row locked, `plans.limits.split_batch` applies the monthly and
  per-project CV limits (`monthly_cv_limit_reached`, `project_cv_limit_reached`, or
  `subscription_expired`), and each accepted file goes through `usage.accept_cv`. The upload
  rate limit (`rate_limits.upload_files_per_10_minutes`, 100) counts every file. An archived
  project takes no uploads (409 `project_archived`).
- Files are kept by the private file storage (see Private file storage). The file check is
  `cvs/file_checks.py::check_cv_file` (see File checks).
- Accepted files are `CvFile` records with status `waiting`; Background processing takes them from
  there. The cost estimate is shown once Cost estimate before processing exists.
- Deleting a project removes its files from storage and their records (registered in
  `projects/deletion.py`); the usage history stays.

## File checks

`cvs/file_checks.py::check_cv_file(name, data)` is the one check every uploaded CV goes through
(the upload calls it and nothing else; no route, no page). It returns a `FileCheck`: a `problem`
(`code` and plain `message`) or, for an accepted file, its `file_type`, `page_count` and a
`notice`.

- **Real type from content.** The type is decided from the bytes, not the name: a PDF must
  carry the PDF signature, a Word file must be a zip with its main part. A renamed file, or one
  that is not a PDF or Word file at all, is refused as `type_mismatch`; an old `.doc` is not
  accepted. Name, empty and size (`uploads.max_file_size_mb`) are checked before the file is read.
- **Unreadable and protected.** `damaged` (cut off, garbage, missing parts), `password_protected`
  (encrypted PDF; encrypted Word file) and `scanned_image` (a PDF with no text on the pages
  read: "This looks like a scanned image. Please upload a text-based PDF or a Word file.").
- **Macros, scripts and embedded content** are refused as `active_content`: Word macros and
  macro-enabled types, embedded objects and ActiveX; PDF JavaScript, launch and form-submit
  actions, document or page actions, XFA forms, attached files and media. Files are only read as
  data (pypdf for PDFs, the standard zip reader for Word); nothing is run, and a test fails if
  the checks ever call a program or `eval`.
- **Unpacking is limited.** A Word archive is measured from its headers first and refused unopened
  above `uploads.max_unpacked_mb` (100) or `uploads.max_archive_entries` (2000); a PDF's
  compressed parts are held to the same size while it is read.
- **Pages.** The first `uploads.cv_pages_read` (15) pages are read; a longer CV is accepted with a
  `notice` ("This CV has 22 pages. Only the first 15 are read."), shown beside the file in the
  upload area. The page count is kept on the `CvFile`. A Word file's count is the one its
  properties state (none if it states none).
- **File names** are cleaned for display (`core.validation.safe_file_name`) and are never part
  of a storage path (keys are made from ids).

## Private file storage

`privatefiles/` is the one place files are saved, read, removed and linked (`save_file`,
`read_file`, `delete_file`, `download_link`); nothing else knows which store is behind it. Keys
are built from server-made ids only (`cvs/<company>/<cv>`), never from a file name.

- **Where.** Development and tests: a private folder (`PRIVATE_FILES_ROOT`, default
  `local_storage/`; folders `0700`, files `0600`; no route serves it). Staging and production:
  a private Cloudflare R2 bucket through its S3-compatible interface (`boto3`), no public
  address. R2 encrypts every object at rest, so nothing extra is asked of it. Production needs
  `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and `R2_BUCKET` (app only; the
  app refuses to start without them; see `.env.example`).
- **Short-lived links.** `download_link(key, file_name)` returns `{url, expires_at}`: a signed R2
  address, or in development a signed `/api/files/<token>/` link that `read_for_link(token)`
  reads back (refusing a changed or expired one with 403 `link_invalid`). Links last
  `storage.download_link_hours` (24). **A link is made only after a permission check:**
  `cvs/downloads.py::download_link_for_cv(user, cv_id)` requires a company user whose role may
  download and whose company owns the CV (anything else is "not found" or "not allowed");
  archived projects can still be downloaded from. The download route and buttons come with the
  Downloads ticket, which must call that function (and `audit.security.watch_cv_downloads`).
- **Storage failures.** A failed attempt is tried again after the waits in
  `storage.retry_waits_seconds` (1 and 3 seconds); then `StorageUnavailable` (503
  `storage_unavailable`) is raised. In an upload that file is reported `failed` (`storage_failed`:
  "This file could not be saved. Please try again."), the rest go on, and the upload area offers
  "Try again" for that file. Files are saved before the company lock is taken, and files that
  turn out not to be kept (over a limit, or an error) are removed again.
- **Deletion.** `cvs/service.py::remove_cv_file(cv_file)` removes the stored file and then the
  record; deleting a project does this for all its CVs, and **the candidate-deletion ticket must
  call it for the candidate's CV**. If the store cannot delete, nothing is deleted and the person
  is told to try again.
- Connects to Retention settings (which calls `remove_cv_file` when files expire) and Daily
  backups (the bucket and the database are backed up together).

## Duplicate detection

Two checks in `cvs/duplicates.py`; no route and no page (the review flag is shown later in
Candidate detail and the Ranked candidate list).

- **Identical file, at upload.** `split_identical` compares a SHA-256 of the file's bytes with the
  project's other CVs and with earlier files of the same upload, under the company lock. A repeat
  gets the result `skipped` (`duplicate_file`: "This file is already in the project, so it was
  skipped."), is not stored and never counted, and does not use the monthly or project limit.
  The name does not matter; another project or company is never compared. The database allows
  one copy of a file per project.
- **Likely same person, after reading.** `review_likely_duplicate(cv_file, text)` is called by
  processing with the CV's text. It finds emails and phone numbers (`contact_hashes_in`; phones
  compare their last `duplicates.phone_digits`, 9, digits, so `+44 7700 900123` equals
  `07700-900-123`) and keeps only keyed hashes of them (`CvFile.contact_hashes`), never the
  values. When another CV of the project shares one, this CV is marked `review = flagged`
  with `duplicate_of`.
- **Deciding.** A flagged CV stays marked until the person decides: `keep_flagged_cv` (it stays
  and counts) or `discard_flagged_cv` (the file and record are removed and its allowance is
  given back with `usage.mark_failed`). A CV already kept is never flagged again. Both refuse a
  CV that is not flagged and an archived project.
- **Counting.** `counts_toward_limits(cv_file)` is false while a CV is flagged. **The scoring
  pipeline (Background processing) must call `usage.mark_scored` only when it is true, and count
  a scored CV when it is kept.** Until then a flagged CV waits like any other.

## Text reading from files

`cvs/text_reading.py::read_text(file_type, data, max_characters=None)` is the one function that
turns a PDF or Word file into text; Background processing calls it after File checks accepted the
file (no route and no page for CVs). It returns `CvText(text, trimmed)`.

- **Reading order.** PDFs are read with pdfminer.six's layout analysis, so a two-column page
  reads one column after the other, for the first `uploads.cv_pages_read` (15) pages. The PDF
  reader runs in its own limited process (`cvs/pdf_worker.py`: memory limit
  `reading.worker_memory_mb`, time limit `reading.worker_timeout_seconds`, empty environment), so
  a hostile PDF can at worst kill that process and the file is reported as unreadable. Word files
  are read with python-docx in document order: headings as their own lines, list items as
  `- item`, tables row by row (`a | b`, merged cells once), the page header (contact details are
  often there) first, and text boxes last (their fallback copy skipped).
- **Cleaning.** One form for every language and script: composed characters (NFKC, so ligatures
  and fullwidth forms become ordinary), no invisible, bidirectional or control characters, odd
  spaces made ordinary, `(cid:N)` placeholders from fonts without a text map removed, tidy blank
  lines.
- **Trimming.** Text over `reading.max_characters` (40,000) is cut at a word boundary where it
  can (never between a letter and its accent) and `trimmed` is true so the caller can flag it.
- **Failures.** Text with fewer than `reading.min_characters` (30) letters and digits, or a file
  the readers cannot open, raises `CvTextUnreadable` (HTTP 422 `cv_unreadable`: "We could not
  read this file."). **The caller must not count that CV: processing calls
  `usage.mark_failed(company_id, cv_id)`.**
- **Job description file.** `POST /api/company/projects/read-description/` (multipart `files`,
  one file; the Create project form's optional file) runs File checks, then `read_text` (cut to
  `projects.description_max_length`), and returns `{text, trimmed, notice}` for the description
  box. The file is never stored and nothing is counted; it uses the upload allowance. Problems
  come back as a `file` field message.

## Background processing

`cvs/processing.py`. Accepted CVs are processed in the background (Django-Q workers), so people
can leave the page. Statuses: `waiting`, `reading`, `scoring`, `done`, `failed` (and `cancelled`).

- **The queue is the database.** A CV is a `CvFile` row; a restart loses nothing. Workers are woken
  by a task per accepted file (`processing.tick`), and a sweep scheduled **once a minute**
  (`processing.sweep`) wakes them for anything waiting, which covers work whose task was lost.
  The schedules (this one, and the once-a-day `core.periodic.purge_rate_limit_counters`, which
  clears old rate limit counters) are created by migrations, so every deployment has them.
- **Nothing runs twice.** A worker claims a CV atomically with a fresh `claim_token` (rows another
  worker holds are skipped); only the token's holder can change the CV, so a worker replaced after a
  timeout or restart can neither run its steps nor overwrite the new worker.
- **Fair between batches.** Each claim goes to the batch that waited longest for a turn
  (`ProcessingTurn`, one row per batch), then to its oldest CV, one CV per task. Batches of different
  companies, or of different people of one company, take turns round-robin, a new batch starts at
  once, and none waits for another to finish. The number of workers (`Q_CLUSTER_WORKERS`) stays the
  limit on simultaneous work.
- **A busy AI provider.** "Too many requests" (`AiBusy`) is not a failure: the CV goes back in line
  for `processing.rate_limit_wait_seconds` (30), the try is not used up, so it can never fail the
  file, and it does not count toward pausing AI work.
- **Retries.** A step that fails with an unexpected error is tried again after
  `processing.retry_waits_seconds` (30 s, then 120 s) up to `processing.max_attempts` (3) tries,
  then the CV is `failed` with a plain reason ("We could not process this file after several tries.
  You can retry it."). A CV stuck in one try longer than `processing.stuck_minutes` (5) is taken
  from its worker by the sweep and counts as a failed try. A file that can never work
  (`PermanentFailure`, such as no readable text) fails at once. Error messages and CV text are never
  logged or shown; only the kind of error is logged.
- **Counting.** A failed or cancelled CV is not counted (`usage.mark_failed`); Retry
  (`POST /api/company/projects/<id>/cvs/<cv>/retry/`) counts it again, so the month's limit is
  checked (409 with the Upgrade prompt when full; archived projects refuse). Done does not itself
  count a CV: the scoring step calls `usage.mark_scored` (only when
  `duplicates.counts_toward_limits` is true).
- **Cancel.** `POST /api/company/projects/<id>/cvs/cancel/` (optionally `{"batch": id}`; the upload
  area gives everything dropped together one batch id) skips every CV that has not started and
  gives its allowance back; running ones finish.
- **The project page.** `GET /api/company/projects/<id>/processing/` returns a count per status
  and each CV with its status, reason and `can_retry`, plus `refresh_seconds`
  (`live_updates.max_delay_seconds`) for how often the page looks again; Live updates will replace the
  polling. The Overview tab shows it under the upload area.
- **Deleting a project** stops its processing first (registered stopper `CvProcessing`): unfinished
  CVs lose their claim, so a worker still busy with one changes nothing.
- **Steps plug into named slots**, in order: `text_reading`, `ai_reading`, `fairness_guard`,
  `scoring`. A slot with no step is skipped. A ticket adds its step with
  `processing.register_step(slot, function)`; the function gets a `StepContext` (the CV, its
  company and project, and a `state` dict that carries results to later steps of the same try). Add
  the slot to `EXPECTED_STEPS` in `cvs/tests/test_processing.py` with your test. Plugged in so far:
  `text_reading` (`cvs/steps.py`: reads the text, then looks for a CV of the same person).

## AI reading of CVs

The `ai_reading` step (`cvs/profile_reading.py`) turns the CV text into a profile once and
reuses it. It uses the shared `call_ai` function, so its tokens are counted for the CV and its
period by the Usage counting functions.

- The profile (`CvProfile`) holds skills, job titles with start and end dates, years of
  experience, education, certifications, languages and a short summary. It is saved with the
  reading model and the reading prompt version number pinned to the project.
- A CV with a profile is never read again: a retry after a later failure, and every
  re-scoring, use the saved profile and cost no tokens.
- An answer that is not valid JSON of the expected shape, or has no skills and no job titles,
  is asked for once more (`ai.invalid_answer_retries`). After that the CV fails with a clear
  reason and is not counted. An unavailable AI is retried by Background processing; a company
  whose plan does not allow AI work fails with a reason and can be retried later.
- Every fact is checked against the CV text (`cvs/profile_checks.py`): skills, titles, degrees,
  institutions, certifications and languages that are not found are removed, and so is a date
  whose year is not in the CV. Years of experience are counted from the checked job dates (the
  figure the AI gives is ignored). Fields the AI adds beyond the ones above are dropped.
- Contact details (name, email, phone, address) are kept in their own table (`CvContact`),
  only when found in the CV. Entries holding a contact detail are removed from the profile, and
  so is a summary that contains one. Nothing from a CV or an AI answer is logged. Encryption
  and masking of that table come with Candidate data protection.
- The instructions are the text of the project's pinned reading prompt version (see Prompt
  versions). Platform settings: `ai.cv_reading_max_output_tokens`, `ai.invalid_answer_retries`, `profile.max_items`,
  `profile.item_max_length`, `profile.summary_max_length`.
- Tests use a stubbed AI (`cvs/tests/test_ai_reading.py`).

## Fairness guard

`cvs/fairness.py::remove_personal_details(text, contact)` is the one function applied to CV text
before scoring (Requirement evaluation must call it). There is no route and no page. The
`fairness_guard` step runs it in the pipeline and keeps the result in `scoring_text`; scoring
never reads the original `text`. It makes no AI call.

- Removed wherever they sit (header, footer, table, middle of a sentence): the CV's own saved
  name, address, email and phone (`CvContact`); the value after a label such as Name, Photo,
  Age, Date of birth, Gender, Marital status, Nationality, Religion or Address (also a value on
  the next line, and "Age 34" or "DOB 12.05.1990" without a colon); a date after "born"; any
  email address or phone number. Ranges of years such as "2014 - 2017" are kept.
- Email and phone are kept only for the recruiter's view (in `CvContact`).
- Unlabelled words (a nationality, a religion, "married") are left alone on purpose, so real text
  such as "Indian cuisine" is not cut. Photos are images, not part of the text.
- Platform settings: `fairness.labels`, `fairness.born_words`, `fairness.min_name_part_length`,
  `fairness.phone_min_digits`.
- Tests: `cvs/tests/test_fairness_guard.py` runs a set of sample CVs and checks that none of
  their personal details remain while the work history does.

## Candidate record

When a CV has been read, the `candidate_record` step (`cvs/candidates.py`) creates its
`Candidate`. The slot sits between `fairness_guard` and `scoring` in the pipeline, so the record
exists before scoring and stays visible if scoring fails.

- A candidate links its project, its original file (`CvFile`), its profile (`CvProfile`) and its
  contact details (`CvContact`), and has a stage that starts as `new`. Other stages come with the
  Stages and notes ticket. Scores and notes (later tickets) point at the candidate with a
  cascading link.
- One candidate per CV: a retry finds the existing record.
- A CV that fails has no candidate. It stays in the project's file list from Background
  processing, as a failed item with its reason and a Retry button.
- `remove_candidate` removes the file from storage, the CV record, the profile, the contact
  details and (by cascade) everything linked to the candidate; the usage history stays. Deleting a
  project removes all its candidates the same way (registered in `projects/deletion.py`).
- The ranked list and the detail screen come with their own tickets.

## Candidate data protection

Everything about candidates is sensitive personal data. The rules are built into the shared layer
(`core/personal_data.py`, `core/protected_fields.py`, `core/logging_setup.py`) so later tickets
use them instead of writing their own.

- **Encrypted at rest:** the four contact fields of `CvContact` (name, email, phone, address) are
  `EncryptedTextField`s (AES-GCM, one purpose per column, key from `FIELD_ENCRYPTION_KEY`). The
  migration `cvs/migrations/0008` encrypts existing rows. The profile stays in plain fields: it
  holds no personal details after the fairness guard and is searched and ranked. Files stay in
  private storage; connections use TLS.
- **Masking:** `mask_email`, `mask_phone` (last four digits), `mask_name` (initials),
  `mask_address` (never shown) and `mask_contact`. Show a detail in full only where a person
  really needs it.
- **Logs:** candidate data is never given to a logger (a test reads the logger calls of the CV
  code and runs the pipeline with logging switched on). The log formatter scrubs emails, phone
  numbers and keys such as `phone`, `address` and `contact` as a second layer.
- **Emails and analytics:** no email template takes a candidate value, the email code never
  imports candidate models, and the pipeline sends nothing.
- **Admin and support:** `CandidateDataOnly` and the `CandidateDataView` base refuse every
  non-company sign-in with `candidate_data_blocked`; the CV views use it. Support tools use
  `cvs/support_figures.py`, which returns counts per status only. A test walks every admin route
  and the audit log and activity list and finds no candidate content; `assert_clean` in
  `cvs/tests/test_candidate_data_protection.py` is the check for later admin screens and exports.
- **Exceptions:** none are built. The audit kind `admin.candidate_data_exception` (written reason
  required) is reserved; an exception would be its own ticket and must be explicit, time limited,
  justified in writing and audited.
- Retention and deletion features are separate tickets.

## Model settings

Super admins choose and price the AI models on `/admin/ai/models` (routes under
`/api/admin/ai/`, `ai/views.py`; rules in `ai/model_settings.py`). Support is refused. Every
change is audited (`admin.model_added`, `admin.model_changed`, `admin.models_selected`; changes
need a written reason).

- The models list (`AiModel`) holds each model's name (the provider's id, never changed), input
  and output price per million tokens, and an on/off switch. The platform starts with two
  zero-price stand-in models, which an admin replaces with real ones.
- Two dropdowns choose the reading and scoring model (platform settings `ai.reading_model` and
  `ai.scoring_model`). The choice applies to new projects, which pin both names when created
  (`Project.reading_model`, `Project.scoring_model`). Existing projects keep what they pinned.
- A model that is switched off cannot be chosen. Switching off a model that is in use (chosen, or
  pinned by projects) is answered with 409 `model_in_use` and the list of replacements; sending
  `replacement` moves the choices and the projects that used it to the replacement, in one step.
- `call_ai` prices every call from the model's prices at that moment and stores the cost with the
  tokens, so a later price change never alters a past record. A model that is not in the list
  costs 0 and a warning is logged.

## Prompt versions

Super admins manage the instructions given to the AI on `/admin/ai/prompts` (routes under
`/api/admin/ai/prompts/`, rules in `ai/prompt_versions.py`). Support is refused. Every change is
audited (`admin.prompt_created`, `admin.prompt_made_current`, `admin.prompt_deleted`,
`admin.project_prompt_moved`; all but creating need a written reason).

- There are numbered versions for reading and for scoring (`PromptVersion`). A version's text
  never changes; a change is a new version. Numbers are never reused, even after a delete. Version
  1 of each kind is created by a migration (the reading prompt used so far, and a stand-in scoring
  prompt until the scoring step exists).
- A new version changes nothing until an admin makes it current (platform settings
  `ai.reading_prompt_version` and `ai.scoring_prompt_version`). Projects pin both numbers when they
  are created (`Project.reading_prompt_version`, `Project.scoring_prompt_version`) and keep them.
  The AI reading step uses the text of the project's pinned reading version, and the CV profile
  records the number used.
- An admin can move one project to another version (by its id, with a reason).
- Two versions of a kind can be compared side by side (`GET prompts/compare/`: aligned rows with
  the changed ones marked).
- A version that is current or pinned by a project cannot be deleted (409 `prompt_in_use`).
- The requirement-extraction prompt is still the platform setting `ai.requirement_extraction_prompt`.

## Requirement evaluation

The `requirement_evaluation` step (`cvs/evaluation.py`) judges each CV against each requirement of
its project. It is a pipeline slot between `candidate_record` and `scoring`, so Score calculation
reads saved results (`RequirementResult`, one per candidate and requirement).

- Each result has a verdict (`met`, `partly_met`, `missing`), a short quote from the CV (up to
  `evaluation.evidence_max_length`, default 200 characters) and a confidence (`high`, `medium`,
  `low`). The database refuses a quote on a missing result and a met result without a quote.
- One AI call per CV covers all requirements that need judging, using the project's pinned
  scoring model and scoring prompt version. Tokens are counted for the CV's company.
- The CV text is the guarded text (`scoring_text`, see Fairness guard), never the original.
- A quote must really be in that text (ignoring case, spacing and line breaks). An invented,
  altered or overlong quote is discarded and that requirement is asked again once
  (`ai.invalid_answer_retries`); if it is still wrong the requirement is Missing with low
  confidence. A met or partly met verdict with no quote is Missing, and a missing verdict keeps no
  quote.
- An answer that cannot be used at all is asked for once more, then the CV fails with a reason
  (and can be retried). A project with no requirements, or a company whose plan does not allow AI work,
  fails the CV with a clear reason too.
- Results are reused: a retry or re-scoring judges only requirements with no result or whose text
  was edited, so unchanged ones cost no tokens. Results are removed with their candidate,
  requirement or project.
- Scoring prompt version 1 (a stand-in until now) holds the instructions for this judging; a
  migration updates it only if nobody changed it.
- Platform settings: `ai.evaluation_max_output_tokens`, `evaluation.evidence_max_length`.

## ATS score

A second score, separate from the AI score and made without AI (`cvs/ats.py`,
`cvs/ats_layout.py`, `cvs/ats_scoring.py`). The `ats_score` pipeline slot runs it after
`candidate_record` and before the AI evaluation, so it is made even when AI scoring is paused. The
result is saved per candidate (`AtsScore`): a whole number from 0 to 100, a short list of what
lowered it (largest loss first) and the rules version. The same input always gives the same result.
It reads the original CV text and file (the sections include contact details and pictures of text
come from the PDF pages); only the score and generic reasons are stored. English text only.

- Four parts, weighted by platform settings (defaults in brackets): keywords (40), sections (30),
  readability (15) and formatting (15).
- Keywords: the job description's most frequent meaningful words (common words removed, plurals
  matched, top `ats.keyword_count`), and how many the CV contains. The reason lists some missing ones.
- Sections: contact details (an email or phone), experience, education and skills, found by a short
  heading line (`ats.experience_headings`, `ats.education_headings`, `ats.skills_headings`).
- Readability: enough text but not too much (`ats.min_words`, `ats.max_words`), ordinary
  characters (`ats.min_readable_percent`; icon fonts and symbols count against it) and lines that
  hold words (`ats.min_words_per_line`).
- Formatting: no pages that are mostly a picture (`ats.image_page_min_characters`) and no more
  than `ats.max_pages` pages.
- The score is made again only when the job description changed or the rules version did.
- Showing it next to the AI score comes with the ranked list and candidate detail tickets.

## Extra scoring factors

Optional factors that enrich the picture of a candidate (`cvs/extra_factors.py`, settings in
`projects/factor_settings.py`, route `GET`/`PUT /api/company/projects/<id>/factors/`, the form on
the project's Settings tab). Each of the seven factors (experience years match, education match,
seniority fit, recency of relevant work, career gaps and job changes, CV readability, confidence
level) can be switched on or off per project and weighted from 0 to 100%. With no saved settings
every factor is off. The three job fields (years of experience, education level, seniority) are
optional and entered by the user; a factor whose job field is empty is "Not found".

- The `extra_factors` slot (no AI) runs after `requirement_evaluation` and stores, per candidate,
  all seven factors (`ExtraFactorValues`): a whole number from 0 to 100, or null for "Not found",
  with a short explanation. They are worked out from the saved profile (years, degrees, job titles
  and dates), the ATS readability and the AI's confidence in the requirement results.
- Missing information is never zero: if the job or the CV does not say, the value is null and the
  explanation starts "Not found".
- Gaps and frequent short jobs only lower a number a project may weight, with an explanation that
  they have valid reasons and never reject a candidate. Nothing in the pipeline rejects, hides or
  excludes anyone because of them.
- Switching or weighting a factor never changes the stored values; changing a job field works the
  stored values out again from the profiles (no AI). Combining the factors into the final score is
  the Score calculation ticket; saving calls the same recalculation stand-in as the scoring settings.
- Platform settings (`factors.*`): the default weight, the words that show an education level or a
  seniority, the penalties, the gap and short-job limits, how fast recency fades and the confidence
  values.

## Score calculation

The final score is worked out by the system's own rules (`cvs/scoring.py`), never by the AI.

- Each requirement counts by its verdict: met 100, partly met 50, missing 0 points
  (`scoring.points_*`), weighted by the requirement's weight. Inside a group (must-have,
  nice-to-have) the result is the weighted average; the two groups are combined by the project's
  split (default 70/30).
- A project with only one group is scored by that group alone, so a perfect CV can still reach 100.
- The result is 0 to 100, rounded half up to one decimal, with a grade from the rounded number:
  A 85 and up, B 70 to 84, C 55 to 69, D 40 to 54, E below 40 (`scoring.grade_*_min`).
- Optional per project (Settings, scoring): a missing must-have caps the score at 60
  (`scoring.cap_on_missing_must_have` is the default for a project, `scoring.missing_must_have_cap`
  the value).
- Only the requirements count. The ATS score and the extra factors stay separate values.
- The same results and settings always give the same score. Changing requirement weights, the split
  or the cap recombines the stored results at once with no AI call (`recalculate_project`). A
  candidate with a requirement not judged yet (new or edited wording) keeps its score until judged.
- The score is stored per candidate (`CandidateScore`: score, grade, the two group scores and
  whether the cap applied) by the pipeline's `scoring` slot.
- The pipeline now loads every step at start-up (the ATS, extra-factor and scoring steps had been
  loaded only by tests).
- **Counting:** the scoring step counts a CV against the month's limit once, when it is scored
  (`usage.mark_scored`); re-scoring never counts it again. A CV flagged as a likely duplicate is
  counted only when the person keeps it.

## Recommendation and insights

A plain label and a few things to look at for each scored candidate (`cvs/recommendation.py`),
stored with the score and recalculated with it (no AI).

- Label: Strong match at or above the project's recommendation threshold (it starts at
  `scoring.strong_match_min`), Possible at or above `scoring.possible_match_min`, otherwise Not
  recommended.
- A score within `recommendation.borderline_points` (3) of either limit is also marked Borderline.
- Up to 3 strengths (met requirements), 3 risks (missing or partly met) and 5 interview questions,
  made by fixed rules from the requirement results: must-haves first, then the heavier ones. The
  questions probe the gaps first, then check what is met. The templates and the limits are platform
  settings (`recommendation.*`). Only the requirement wording is used, never CV text.
- The note "This is a guide. The recruiter decides." is stored with each recommendation
  (`recommendation.guide_note`).
- `GET /api/company/projects/<project>/candidates/<candidate>/recommendation/` returns score, grade,
  label, borderline, strengths, risks, questions and the note (404 until the candidate is scored).
  The candidate pages come in their own tickets.

## AI usage tracking

Every AI call is recorded as an `AiCall` row by `ai.client.call_ai`, the one function that reaches
the AI (so nothing can be missed).

- A row holds the company, project, CV and candidate ids, the purpose (reading, scoring,
  requirement extraction or playground), the model, the prompt version (empty for a prompt without
  versions), tokens in and out, the estimated cost at the prices of that moment, the duration in
  milliseconds and the result (ok or failed, with a short reason).
- A failed call is recorded too, with 0 tokens and 0 cost (nothing was reported) and the reason.
  A retry is a record of its own.
- A row never holds what was sent or received: no CV text, contact details or prompt. It has no
  text column, and tests check this with a stubbed AI.
- The project, CV and candidate are plain ids, not links, so the records stay for cost history and
  billing checks after any of them is deleted. Only the company's own deletion removes them.
- Recording only: the pages and endpoints that read the log come in their own tickets.

## Cost estimate before processing

An upload no longer starts processing by itself. The accepted CVs are held (status "Awaiting
confirmation", `cvs/estimate.py`) until the person has seen the estimate and confirmed it.

- `GET /api/company/projects/<project>/cvs/estimate/` (optionally `?batch=`) returns the number of
  held CVs, the approximate tokens and cost, and where that leaves the plan: CVs this month and CVs in
  the project. It is always marked approximate.
- The figures are averages from platform settings (`estimate.*`: CV text, prompts, output per
  requirement, characters per token), priced with the project's reading and scoring models. The
  real use is only known after processing.
- `POST` to the same address confirms: the held CVs become Waiting and the workers are woken.
  If the subscription has ended (or the plan does not allow AI work) it is refused with a
  message and an Upgrade or Renewal prompt; the CVs stay held.
- Cancelling is the existing "cancel" action, which now also covers held CVs and gives their
  allowance back. Held CVs still count against the month's and the project's CV limits.
- The project page opens the estimate in a popup after an upload ("Process CVs" or "Discard CVs")
  and keeps a "Review cost estimate" button while CVs are held.

## Re-scoring

How scored candidates are brought up to date when a project changes (`cvs/rescoring.py`).

- **No AI:** changing a requirement's weight, kind or order, the must-have/nice-to-have split, the
  threshold or the cap switch recombines the stored results at once. Removing a requirement does
  too. No confirmation is needed.
- **A new or reworded requirement** needs judging, and only that one. The scored CVs are put back
  through the pipeline: the stored file is read again (no AI) and guarded, and only requirements
  without a current result go to the AI. The profile and every other result are kept. A CV
  already counted is never counted again, and the re-scoring does not use the plan's CV limits.
- **Before saving**, the requirement editor shows how many CVs will run, how many requirements,
  and the approximate cost (`409 rescoring_needed`); the person confirms. A change that would pass
  the monthly CV limit is refused with a message and an Upgrade or Renewal prompt
  and nothing is saved.
- **Outdated:** from the moment of the change until the candidate is judged again its score is
  marked Outdated (`outdated` in the candidate's recommendation). If the AI fails for a CV, that CV
  fails with a reason and a Retry button, its old score stays and stays Outdated, and the other CVs
  carry on.
- The estimate uses the `estimate.*` platform settings.

## AI outage handling and kill switch

Keeps the system calm when the AI provider fails (`ai/control.py`).

- **Retries:** a CV whose AI call fails is tried again up to `processing.max_attempts` (3) times,
  with the waits in `processing.retry_waits_seconds`. A CV that still fails is marked Failed (with
  the Retry button) and flagged as failed by the AI provider. Failed CVs are never counted against
  the plan's limits and use no tokens.
- **Automatic pause:** when `ai.pause_after_failures` (5) AI calls fail in a row, all AI work
  pauses for `ai.auto_pause_minutes` (10) and then carries on by itself (the once-a-minute sweep
  ends it). Counting starts again afterwards. Users see "AI scoring is paused. We will resume
  automatically." on the project page.
- **While paused:** no CV is picked up and no try is used up. A CV in the middle of work goes back
  to waiting without losing a try. Waiting CVs keep their order and carry on when AI resumes.
  Requirement suggestions say it is paused.
- **When AI resumes** (automatically or by the switch) the CVs that failed only because of the
  provider go back in line, oldest first. One that no longer fits the month's limit, or whose
  project is archived, stays Failed with its Retry button.
- **Super admin switch:** Advanced > AI controls (`/api/admin/ai/controls/`, `pause/`, `resume/`)
  pauses or resumes all AI work at once. It is super admin only, needs a written reason, and is
  audited (`admin.ai_paused`, `admin.ai_resumed`). Resuming also ends an automatic pause.

## Ranked candidate list

The project's Candidates tab shows its candidates from best to worst (`cvs/ranking.py`,
`GET /api/company/projects/<project>/candidates/`).

- Columns: rank, candidate (file name, and the CV's name as initials once it has been read), AI score
  with grade (marked Outdated while re-scoring is due), ATS score, recommendation label (and
  Borderline), stage, date added.
- Sorted by any column; the default is AI score high to low. 25 to a page (`candidates.page_size`).
  The server sorts and pages in the database, reads only the page's rows, and decrypts only their
  names, so it stays fast with thousands of CVs.
- The rank is the place in the AI-score order and does not change when the list is sorted another
  way. Ties are ordered by date added, then file name, then id, so the order never flickers.
- The candidate column sorts by file name (the name itself is encrypted).
- CVs still on their way (waiting, reading, scoring) or failed show their status (and a failed CV's
  reason) instead of a score, and sit at the bottom whatever the sort. Cancelled CVs are not listed.
- The page looks again every `live_updates.max_delay_seconds`, keeping its sort and page, so a CV
  that finishes appears and takes its rank by itself.
- Only the signed-in company's own projects and candidates; staff accounts are refused.
- Filters and Live updates build on this list in their own tickets.

## Filters

Narrows the ranked candidate list (`cvs/filters.py`, query values of
`GET /api/company/projects/<project>/candidates/`).

- Filters: AI score range, grade, recommendation, stage, missing a particular must-have, meeting a
  particular requirement, date added range, ATS score range, years of experience, likely
  duplicates, and text search in the file name and the profile summary (any letter case).
- They combine: a candidate must pass every one. Grade, recommendation, stage, missing and meeting
  take several choices separated by commas (any one of them; for missing and meeting, every one).
  Ranges and dates take either end alone; both ends are included.
- "Meeting" a requirement means the candidate was judged Met on it. "Missing" only takes the
  project's must-haves. CVs that have no value yet (still processing, no ATS score, no dated jobs)
  never pass a filter on that value. The search is plain text and limited by
  `candidates.search_max_length`.
- Ranks, sort and paging apply to the candidates that pass. A wrong value is a 400 that names the
  filter. The answer lists the project's requirements for the pickers.
- On the Candidates tab the Filters popup edits a copy and Apply keeps the filters in the address, so
  a link or a return visit shows the same result. Clear all (popup or empty result) removes them. An
  empty result says "No candidates match these filters."

## Candidate detail

Everything about one candidate (`cvs/detail.py`, `GET /api/company/projects/<project>/candidates/<candidate>/`;
page `/company/projects/<project>/candidates/<candidate>`).

- Shows: score, grade and label (with Borderline and Capped), the must-have and nice-to-have
  scores, the ATS score and its reasons, each requirement's result with the evidence quote and
  confidence, strengths, risks, interview questions and guide note, the extra factors, notes (an
  empty list until the notes ticket), stage, date added, and the model and prompt version used for
  reading and for the latest judgements.
- After a change the page shows the latest stored results and marks what is out of date: the score
  while re-scoring is due, a requirement judged against older wording (or not judged yet), and
  extra factors worked out for an earlier job description. Nothing here calls the AI.
- A failed CV shows its status and reason (and any old score); a deleted candidate is "Not found"
  and the page says "This candidate no longer exists."
- The original CV: `GET .../candidates/<candidate>/cv/` shows a PDF inline in the page, and
  `?download=1` saves it. A DOCX is only downloaded. The type comes from the stored file type, with
  `nosniff` and no caching; the route has the downloads rate limit and needs the `cv.download` role.
- Contact details (name, email, phone, address) are shown here only. Company members only; another
  company's or project's candidate is "Not found"; staff accounts are refused.

## Stages and notes

Tracking each candidate through hiring (`cvs/stages.py`, `cvs/notes.py`).

- **Stages:** New, Shortlisted, Interviewed, On hold, Selected, Rejected. `POST /api/company/projects/<project>/candidates/stage/`
  with `candidate_ids` and `stage` moves one candidate or many, all or nothing: a candidate that is not
  in this project and company makes the whole request "not found" and changes nothing. At most
  `candidates.bulk_max` at once. A candidate already at the stage is left alone and has no entry.
  The list has a checkbox for each row and one for the page, and the detail page has its own Stage
  box; both ask for confirmation in a popup first.
- **History:** every change that moves a candidate is stored (`StageChange`: from, to, who, when),
  never edited, and shown newest first on the candidate page. It goes with the candidate if the
  candidate is removed.
- **Rejected:** hidden from the default list and its count; the stage filter (for example
  `?stage=rejected`) shows them. CVs still processing stay listed.
- **Notes:** any team member adds notes (`POST .../candidates/<candidate>/notes/`), up to
  `notes.max_length` (2000) characters; everyone in the company sees them, with author and date;
  only the author can change (`PATCH`) or delete (`DELETE`) a note (403 `not_note_author`
  otherwise). Note text is never logged.

## Comparison view

Two views on the project's **Compare** tab (`/company/projects/<id>/compare`), both read live from
the stored results (no AI call). Role `candidate.view`.

- **Side by side**: tick 2 to 4 candidates on the Candidates tab and press Compare. The page
  (`?ids=a,b`) shows each candidate's AI score and grade, ATS score, recommendation, stage and, for
  every requirement, the verdict with its evidence quote, marked Outdated when the wording changed
  since it was judged. `GET /api/company/projects/<id>/compare/?ids=a,b`. More than the maximum
  answers `too_many_to_compare` (the list also shows the message and disables Compare); fewer than
  the minimum or a repeated id is a form error; a candidate of another project or company is 404.
- **Matrix**: every candidate against every requirement, best score first, paged. It takes the
  candidate list's filters (and the default of leaving rejected candidates out), so the Matrix link
  on the Candidates tab carries them. It looks again every few seconds, so a new candidate or
  requirement appears on its own. `GET /api/company/projects/<id>/matrix/?page=&<filters>`.
- Settings: `comparison.min_candidates` (2), `comparison.max_candidates` (4),
  `comparison.matrix_page_size` (50). Code: `server/cvs/comparison.py`.

## Top-N list

The best candidates are tagged **Top** on the Candidates tab. N is the project's top-list size in
its scoring settings (platform default `scoring.top_n` 10, held at the plan's `max_top_n`).

- The top is taken among the project's scored candidates that are not rejected, best AI score
  first, from the stored scores on every look (the list refreshes every few seconds), and does not
  depend on the filters. Code: `server/cvs/top_list.py`.
- Ties at the cut-off: everyone with the N-th best score is in, so more than N may be tagged. The
  list's `top` block (`n`, `included`, `tied`) feeds the note "The top N shows M candidates because
  of a tie at the cut-off score."
- When N is larger than the number of scored candidates, all of them are in. Each list row has a
  `top` flag.

## Share report

A read-only link to the project's top candidates for people without an account. Buttons **Share
report** and **Shared links** on the Candidates tab (any team role: `report.share`). Code:
`server/cvs/shared_reports.py`.

- Create: `POST /api/company/projects/<id>/reports/` with `days` (one of
  `sharing.report_link_choices_days`, default `sharing.report_link_default_days`) and
  `hide_contact`. It copies the project's current top N (ties included, see Top-N list) as it is
  at that moment: rank, score, grade, strengths and risks; later scoring or stage changes never
  change it. Nothing scored yet answers `nothing_to_share`. The answer holds the token once
  (`token_urlsafe(32)`); only its SHA-256 is stored, so a link cannot be found again.
- Contact details: unless hidden, name, email and phone are kept in the report (encrypted
  column); when hidden they are not stored in it at all and the page shows "Candidate <rank>".
- List and revoke: `GET .../reports/` (status active, expired or revoked, views, expiry, and the
  expiry choices), `POST .../reports/<report_id>/revoke/`. Both are written to the activity log
  (kind `share`, no link in it).
- The public page is `/r/<token>`, served from the public route `GET /api/reports/<token>/`
  (on the public route list with its reason). Unknown, expired and revoked links all answer 404
  `report_unavailable` with "This report is no longer available." Every successful view adds to
  the report's view count. The answer is never cached and the page is kept out of search engines.

## Live updates

Processing progress, the candidate list and matrix, scores and the usage counters update without a
reload. Code: `web/src/lib/live.ts` (`startLive`), used by the CV processing panel, the candidate
list, the matrix and the usage meter.

- Each screen asks again after the `refresh_seconds` its answer carries (platform setting
  `live_updates.max_delay_seconds`, 3). Waits are only ever shorter than that, never longer.
- Many tabs: a hidden tab stops asking and asks once when shown again; no two asks of one screen
  overlap; each wait is slightly shortened at random so tabs do not ask in step. These screens
  have their own server allowance (`rate_limits.live_updates_per_minute`, 600 a minute per
  person) so open tabs never use up the general one; the answers cost a fixed number of queries
  however many candidates there are. A "too many requests" answer is waited out as the server says.
- Lost connection: the top bar shows **Offline** (also when the browser reports it is offline).
  Screens keep what they show, wait longer between tries (up to 8 times the normal delay), and
  ask at once when the browser says it is back online, so they catch up on their own.

## Dashboard charts

Each chart answers one question and is counted from stored data (no AI), kept up to date by the
live updates routine. The project's Overview tab shows all five above the upload area; the company
dashboard's Overview tab shows the funnel, the distribution and the trend for all projects together.
Code: `server/cvs/charts.py`, `web/src/components/charts/`; every chart is on the `/design` page.

| Question                       | Chart                          | Notes                                                                                                                                                                                              |
| ------------------------------ | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| How far do CVs get?            | Funnel                         | Uploaded, read, scored, shortlisted, interviewed, selected. The last three count scored candidates that ever reached the stage (from the stage history), so each step is a part of the one before. |
| How are scores spread?         | Score distribution             | A column for each grade A to E, counts written above.                                                                                                                                              |
| Who is at the top?             | Ranking (project)              | The Top-N list, at most `charts.ranking_max_bars` (10) bars, names as initials.                                                                                                                    |
| How well are requirements met? | Requirement coverage (project) | Met, partly met, missing, not judged for each requirement; a verdict for older wording counts as not judged.                                                                                       |
| More or less than before?      | Trend                          | CVs uploaded or scored per day for the last N days against the N before, with the change in percent. N is one of `charts.trend_days_choices` (7, 30, 90; default `charts.trend_days_default`).     |

- API: `GET /api/company/projects/<id>/charts/?days=` and `GET /api/company/charts/?days=` (any
  company role, live allowance, a wrong `days` is a form error). A fixed number of queries
  however many candidates there are.
- Look: the shapes follow the owner's reference images (progress-style bars, a funnel, an area
  chart with a previous-period line, a headline number with its change) in the BERA theme: accent
  green only as fill, neutral surfaces, hatching for "partly", and every value written next to its
  mark so nothing depends on colour.

## Company dashboard

The company dashboard has four tabs (Overview, Projects, Candidates, Usage), all counted from stored
data when asked (no AI) and refreshed by the live-updates routine. The period is today, this week,
this month, 3 months or 6 months (`dashboard.period_choices_days`). Nothing is compared with an
earlier period.

- **Overview:** one card for each figure, holding only its name and a clickable number: Projects
  (opens the projects page), CVs scored, Shortlisted, Interviewed, On hold, Selected and Rejected.
  A flag number counts the candidates now at that flag that were put there in the period. It opens a
  popup with a row for each candidate (name, project, AI score, flag). The flag can be changed in the
  row, and the whole row opens the candidate (CV, scores, everything).
- **Projects:** how the projects stand (donut), screening progress (gauge), the projects that need
  attention (failed CVs, close to the CV limit of a project `dashboard.capacity_warning_percent`,
  CVs uploaded but none scored), a row for each project (CVs held of the most it can hold, scored,
  best score, shortlisted, interviewed, selected), the CVs added each day, and the average AI and
  ATS score of each project.
- **Candidates:** the top ten candidates of the whole company (`dashboard.top_candidates_count`) with
  their project, AI score and ATS score; the split by recommendation and by flag; the requirements
  missed most (`dashboard.missed_requirements_count`); the funnel and the score distribution.
- **Usage:** the plan's limits (CVs and projects only: there is no AI token limit for companies), the
  history by period and the trend.

Every mark of a chart shows its details on hover or focus and opens a popup with the list behind it;
every name is a link to the page where it can be worked on.

- `GET /api/company/dashboard/?days=`: the numbers of all tabs.
- `GET /api/company/dashboard/detail/?kind=&key=&days=&project=`: what is behind a number or mark
  (`metric` scored, `stage` for a flag in the period, `flag` for everyone now at a flag, `funnel`,
  `grade`, `recommendation`, `project_status`, `screening`), at most `dashboard.detail_limit` items
  with the real total.
- `GET /api/company/dashboard/report/?days=`: the numbers as JSON for the printable page
  (`/company/dashboard/print`), or `&as=csv` for the file. The report holds projects and counts,
  never candidate names, and the CSV guards cells that look like formulas.
- Candidate names are shown as initials, like in the lists.
- The data colours (green, blue, violet, amber, coral, teal, grey) are tokens in `tokens.css`; the
  light and dark pairs are checked in `design-rules.test.ts`.

### Candidate flags

A candidate is flagged New, Shortlisted, Interviewed, On hold, Selected or Rejected (per project,
`POST /api/company/projects/<id>/candidates/stage/`).

### Candidates page

`/company/candidates` (sidebar) lists the candidates of every project, with a tab for each flag
(and All) showing its count. Filters: search, project, AI score and ATS score (`>90`, `>80`, `>70`,
`>60`, `>50`), what is missing (a must-have, a nice-to-have or nothing), grade, recommendation and
sort. The flag can be changed in the row. `GET /api/company/candidates/?flag=&project=&score_min=&
ats_min=&missing=&grade=&label=&q=&sort=&page=`; the tab counts follow every filter except the flag.

### Projects page

Each project is a card: name, who made it, the date, CVs held of the most the plan lets it hold (a
bar, and "Full" when it is full), the best score, "View more" and "Compare". The numbers are real
(`cv_count`, `cv_capacity`, `best_score`).

### Sidebar and the agent bar

Team is under Advanced. Feedback and Support sit at the bottom of the sidebar. The talk bar shows a
different suggested question every few seconds while it is empty.

### Token limit (agent only)

Companies are bound by projects and CVs only: AI tokens are counted for cost but never limit a
company. The one token limit left is the company agent's: `ask.monthly_token_cap` (200,000 tokens a
company a month, counted from the agent's own calls).

## Support (BERA-189)

- **Company panel:** "Support" at the bottom of the sidebar (every role). Two tabs: **Ask support**
  (describe the problem to the support agent) and **My tickets** (status of each ticket).
  `POST /api/company/support/chat/`.
- **The agent** answers from the public product documents (the same ones as the website chatbot), asks
  a short question when the problem is unclear, and when it cannot solve it hands the problem to the
  team as a ticket in a fixed shape: title, category (bug, billing, how to, account, other), summary,
  what happened, what was expected, steps. A popup shows the requested ticket. When the AI cannot
  answer (paused, unavailable, an unusable answer) or the chat passes
  `support.max_user_messages_per_chat` messages, the team gets the conversation as it is, so a person
  can always reach support. The agent reads no company data and does nothing. Its instructions are the
  prompt kind "support" (admin AI, Prompts); calls are recorded with the purpose "support".
- **Tickets:** statuses are Open, Working on it, Waiting for your reply, Completed and Closed. A
  person sees their own tickets, an owner sees all of the company's. A person can answer the team
  (`POST /api/company/support/tickets/<id>/`); a closed ticket takes no answer.
- **Admin panel:** Operations, Support (both admin roles, action `support.handle`). Tickets in hand
  are listed (filter by status and category); an admin reads one, writes to the person (the ticket
  then waits for their reply) and sets the status. `GET /api/admin/support/tickets/`,
  `GET|PATCH /api/admin/support/tickets/<id>/`. A change of status is a line in the conversation and
  an audit event (`admin.support_ticket_status_changed`: ticket number and statuses only).
- **Data:** everything the person wrote is stored encrypted and removed with the company; it is never
  written to a log, an audit entry or an email.
- Platform settings: `rate_limits.support_per_hour`, `support.max_message_length`,
  `support.max_user_messages_per_chat`, `support.history_messages`, `support.max_output_tokens`,
  `support.max_field_length`, `support.max_title_length`, `support.max_reply_length`,
  `support.ticket_list_limit`, `support.admin_list_limit`, `ai.support_prompt_version`.

## Comparing candidates, part two

The comparison page (`/company/projects/<id>/compare?ids=a,b`) now reads at a glance:

- One card for each candidate (name, AI score, grade, ATS score, recommendation, stage, the highest
  score marked). Each candidate keeps one colour on its card, its bars and its dot on the chart.
- A sentence each for what stands out: who leads and by how many points (or a tie), who is missing a
  must-have, who is clearly best on a requirement. The server sends these as facts
  (`insights`), the page words them.
- Requirement by requirement: a bar for every candidate, as long as the points its verdict earns
  (the points come from the scoring settings), with the verdict written beside it. Clicking a bar,
  or a verdict in the table, opens the requirement, the verdict, the confidence and the words from
  the CV, with a link to the candidate.
- The Pareto frontier: `GET /api/company/projects/<id>/frontier/?axes=ai_ats|must_nice` places the
  candidates on two scores; the ones nobody beats on both are the frontier (the candidates worth
  comparing). Every dot links to its candidate and says on hover who beats it. "Compare the
  frontier" opens the comparison of the frontier candidates (within the compare limits). The
  matrix page shows the same chart above the table.
- Every word that needs one has its meaning on hover or keyboard focus (`terms.tsx`), instead of
  text on the page. Setting: `comparison.frontier_max_points`.

## Admin overview

The admin dashboard (`/admin`) answers one question per tab, counted from stored data when asked and
refreshed by the live-updates routine. The period (today, this week, this month, from
`dashboard.period_choices_days`) sits next to the one before it. Like the company dashboard, every
card and mark shows details on hover or focus, opens a popup listing the companies (or AI calls)
behind it, and every name links to its company page. The chosen tab is kept in the address.

| Tab       | Shows                                                                                                                   | Who                                       |
| --------- | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| Overview  | Companies, paying, suspended, monthly revenue; new companies, CVs scored, AI cost; the newest companies                 | both (money and AI cost: super only)      |
| Revenue   | Revenue against AI cost with the margin; plan mix; subscriptions by state                                               | super                                     |
| Usage     | The pace of scoring and AI calls; the companies using the platform most                                                 | both (tokens, cost, AI calls: super only) |
| AI        | Token budget; calls by purpose and failure rate; cost by model; whether AI work is paused                               | super                                     |
| Attention | Past-due subscriptions, free grants ending soon, suspended companies, failed AI calls, open data requests, new feedback | both (failed AI calls: super only)        |

- `GET /api/admin/dashboard/?days=`: the cards. `GET /api/admin/dashboard/detail/?kind=&key=&days=`:
  what is behind one (`metric`, `state`, `plan`, `pending`, `ai_purpose`, `ai_model`).
  `GET /api/admin/dashboard/report/?days=` (JSON for `/admin/dashboard/print`, or `&as=csv`).
- Support admins get the counts and usage only. The server leaves money and AI figures out of the
  answer (`payment.view`, `ai.view`) and refuses the routes behind them; the page then has no
  Revenue or AI tab.
- "Revenue" is money received: the payment records (BERA-165, `plans/revenue.py`; payments minus
  refunds, USD) of the last `admin_dashboard.margin_days` days, split by the plan on each record,
  with the margin against the AI cost of the same days. "Revenue by month" lists the last
  `admin_dashboard.revenue_months` (12) months, this month last, each with received, AI cost and
  margin. Subscriber counts and the state split still come from the subscriptions.
- The token budget is the tokens used in those days against the caps of the plans of the paying and
  free subscriptions.
- Platform settings: `admin_dashboard.top_companies_count`, `.recent_companies_count`,
  `.expiring_grant_days`, `.failed_calls_hours`, `.margin_days` (the period choices and the list
  size reuse `dashboard.*`). AI calls hold only ids, numbers and the purpose, so no CV text or
  contact details reach this page.
- The admin look stays apart: the ink platform card uses the admin sidebar's colours.

## Tabs on the dashboards

The company dashboard (Overview, Projects, Candidates, Usage, Activity), the candidate comparison
(Overview, Requirements, Frontier, Evidence; Matrix and Frontier on the matrix page) and the admin
overview split their content into tabs so no page is one long scroll. `useTabParam` keeps the chosen
tab in the address (`?tab=` or `?view=`), keeps the rest of the address, and falls back to the first
tab for an unknown value. A tab opens (and loads its data) only when it is chosen.

## Downloads

Every download goes through a signed-in, role-checked route and is counted against the download
rate limit (`rate_limits.downloads_per_minute`, 60 a minute per user). Nothing is a public or
signed link: a package belongs to the person who asked for it and their company, and anyone else
(also a colleague) gets "not found".

- **One CV:** `GET /api/company/projects/<id>/candidates/<candidate>/cv/?download=1` (without
  `download=1` a PDF is only shown in the page, which is not logged as a download).
- **A zip of CVs:** `POST /api/company/projects/<id>/downloads/` with `{"candidate_ids": [...]}`
  (the chosen candidates) or `{"all": true}` (every CV of the project that was not cancelled,
  rejected candidates included). The answer is the package: `preparing`, `ready`, `failed` or
  `expired`. Up to `downloads.background_over_files` files (50) the zip is made before the answer;
  more is made by the background job `cvs.download_packages.build_package`, and the person gets the
  `download_ready` email. The email says only that the package is ready and links to
  `/company/downloads/<id>`, where they sign in and download; it holds no CV, name, file name or
  file link. A missing file or a CV removed meanwhile fails the package (`failed`), and nothing is
  emailed.
- **Following a package:** `GET /api/company/downloads/<id>/` (status, polled while preparing) and
  `GET /api/company/downloads/<id>/file/` (the zip; 409 while not ready, 410 once expired). The
  zip is kept `sharing.download_package_link_hours` (24) after it is ready; the file is removed by
  `cvs.download_packages.remove_expired_packages` (a periodic job, not scheduled yet) and is refused
  from its expiry time on either way. Deleting a project removes its packages and files.
- **The ranked list:** `GET /api/company/projects/<id>/candidates/export/?as=xlsx|pdf` with the
  list's filters and sort (all rows, no paging): rank, candidate (initials), file name, stage,
  scores, recommendation, status. No contact details. Spreadsheet cells that look like formulas are
  quoted. The PDF uses the standard Helvetica font, so characters outside Latin text may not show.
- **Logging:** each download writes a `download` entry to the company activity log with the kind
  (`cv`, `package` or `list`) and a number, never a name or file name, and each downloaded CV counts
  toward the unusual-volume alert (`security.download_alert_threshold`).
- Libraries added: openpyxl (spreadsheet), reportlab (PDF).

## Usage tab history

The company dashboard's Usage tab (owner only, `billing.view`) adds, below the plan limits and above
the trend: usage by billing period (CVs scored, tokens in and out, estimated cost), usage by project
for a chosen period, and a weekday-by-hour grid of when CVs were uploaded. A period is the billing
period the counters use, not a calendar month; hours are UTC.

- `GET /api/company/usage/history/?period=<id>` (default: the newest period; an unknown or foreign
  period is a form error). Every figure is read from `UsageCounter` and `CvUsage`, the same records
  the limits use, so the tables always add up to them. A deleted project keeps its row with no title;
  work with no project has its own row. The grid counts every CV accepted in the period, failed ones
  included, while "CVs" counts scored ones only.
- Platform setting: `usage.history_periods` (12): how many periods are listed.

## Activity tab log

The company dashboard's Activity tab shows the live activity card and, for the owner (`activity.view`),
the company activity log below it: newest first, `activity.page_size` (50) entries at a time with an
"Older" button, filtered by person and by day.

- `GET /api/company/activity/?actor=<user id>&since=<date>&until=<date>&before=<time>`: `since` and
  `until` are whole days (UTC, both included) and may not be reversed; the filters work with paging.
  The answer also lists `people`: everyone with entries inside the retention period, by the name they
  had most recently, for the person filter. A company sees only its own entries.
- Each entry is a sentence made from its kind and short details (no names of candidates, no files);
  entries about a project link to it, except a deleted one.

## Profile and company settings

- **Profile** (`/company/settings/profile`): `GET`/`PATCH /api/company/profile/` read and change the
  person's own name. The email is shown and changed in its own form: `POST /api/company/profile/email/`
  with the new address and the current password (a wrong password counts toward the same pause as at
  login). A link goes to the NEW address (`confirm_new_email`, `tokens.email_change_hours`, 24 hours,
  only the newest works); the address changes only when `POST /api/auth/company/confirm-email-change/`
  is called with it (the page `/confirm-email-change` does so on a button press). It is then marked
  verified and the OLD address gets the existing "email changed" notice. The answer to the request is
  the same whether or not the new address is already taken: a taken address gets the "you already have
  an account" notice instead of a link, and a taken one found at confirmation is refused.
- **Company** (`/company/settings/company`, owner only, `settings.change`): `GET`/`PATCH
/api/company/settings/` change the company name. The billing country is shown and locked (any other
  field is refused).
- **Retention** (`/company/advanced/retention`): the same route takes `retention_days`, one of the
  platform's `retention.choices_days`, or `null` for `retention.default_days`. The activity list and the
  purge job (`activity.service.purge_expired_entries`, in the daily retention job) follow each company's own
  period; a stored choice the platform no longer offers falls back to the default. A shorter period
  hides older entries at once, so the page asks before saving.
- Name and retention changes are written to the activity log as `setting_changed`, with the setting
  only, never the company name.

## Scoring defaults

The owner sets what the company's new projects start with, at `/company/advanced/defaults`
(`GET` and `PUT /api/company/scoring-defaults/`, owner only): the must-have and nice-to-have
weights (always 100 together), the recommendation threshold, the top-N (held to the plan's cap),
the "cap when a must-have is missing" switch, and which extra factors are on with their weights.

- **New projects only.** When a project is created, the company's defaults are copied into the
  project's own scoring and factor rows (`projects/service.py`). They are never read again, so
  changing the defaults later touches no project that already exists, whether it saved its own
  settings or was following the platform values. Saving the defaults recalculates nothing.
- **No defaults saved.** The company's new projects start from the platform values, as before.
- The job expectations (years, education, seniority) belong to one job, so they start empty.
- Saving is logged as `setting_changed` without the values. Tests: `projects/tests/test_company_defaults.py`.

## Retention settings

The owner chooses how long candidate data is kept at `/company/advanced/retention`: one of the
platform's `retention.choices_days` (30, 90, 180 or 365) or the platform default (180). It is
the same choice that already set how long the activity log is kept (`Company.retention_days`).

- **What is deleted.** CVs uploaded more than the period ago, with their stored file, profile,
  contact details, scores, notes and stage history (`cvs/retention.py`). CVs still being processed
  are left alone. Projects, requirements, settings and the usage history stay. A download zip that
  holds a deleted CV is deleted with it.
- **Daily job.** `cvs.retention.run_retention` is scheduled once a day by a migration. It deletes
  what is past each company's own period, warns (below), and also clears old activity entries
  (`purge_expired_entries`). A file the store cannot delete is left whole and tried the next day.
- **Warning email.** `retention.warning_days` (7) before, the owners get one `retention_warning`
  email per batch: how many CVs and from when, with a link to the retention page. It names no
  candidate and no file. Changing the period starts the warnings over.
- **Share links.** A shared report holds a copy of candidate data, so it is deleted with its
  oldest CV (`SharedReport.data_from`, the upload time of that CV; older reports go by their own
  creation time). The link then answers exactly like one that never existed.
- **Shortening asks first.** `GET /api/company/settings/retention-preview/?days=` says how many
  CVs, projects and shared links a period would delete now. Saving a shorter period that would
  delete anything is refused with `retention_confirmation_needed` (409, with those counts) until
  the request carries `acknowledge_deletion: true`; the page shows the counts in its confirmation.
  Nothing is deleted at once: the next daily run does it.
- **Logs.** Each run that deletes something writes one activity entry `data_expired` with counts
  only (no person, no names); a change of period is an audit event `retention.changed`
  (`from_days`, `to_days`) and a `setting_changed` activity entry. Owner only.
- **Backups** are not touched by this job. They age out under their own policy, so deleted data
  can remain in a backup until that backup expires (see Daily backups).

Tests: `cvs/tests/test_retention.py` (shortened periods of a few days stand for months).

## Delete candidate and delete company

**A candidate** is deleted by the owner or any member, at any time (`DELETE
/api/company/projects/<id>/candidates/<candidate>/`, also in an archived project), after a
confirmation popup on the candidate page. It removes the stored file, the CV record, profile,
contact details, scores, notes and stage history, and also the copies that hold their data: a
zip of CVs that contains them, and the project's shared reports made with them (their links then
stop working; `SharedReport.cv_ids` says which CVs a report holds, and a report made before that
was kept goes too). A CV still being processed answers `candidate_processing` (409). The usage
history stays. The deletion is an activity entry `candidate_deleted` and an audit event
`candidate.deleted` (project id only, never a name).

**Export first.** `POST /api/company/downloads/export/` (owner only, `company.export`) makes a
zip of every project's CVs, one folder per project with that project's ranked list, as a normal
download package (`DownloadPackage.project` is empty for it): small ones at once, large ones in
the background with the usual "ready" email. The Data and export page offers it, and the delete
confirmation offers it again first.

**The company** is deleted by the owner on Advanced > Data and export (`GET` and `POST
/api/company/deletion/`, owner only, `company.delete`; `companies/deletion.py`):

- The owner types the company name exactly. An active subscription (active, past due, cancelled
  but still running, or granted free) must be acknowledged (`subscription_active`, 409; the
  popup shows a checkbox).
- **Grace period** `account.deletion_grace_days` (14). The status becomes `pending_deletion`,
  every session ends and nobody can sign in (`company_deletion_pending`). Nothing is removed. The
  owner gets the `deletion_scheduled` email with the date and an undo link
  (`/undo-company-deletion?token=`).
- **Undo.** The link (public route `api/auth/company/undo-deletion/`, one use, valid for the grace
  period, a button press as for the email change) makes the company active again and tells the
  owner. The retention job does not email a company that is being deleted.
- **Removal.** The daily job `companies.deletion.remove_due_companies` (scheduled by a migration)
  removes, all or nothing, every project with its CVs, candidates and stored files, the
  whole-company exports, shared reports, people, invitations, sessions, activity log,
  subscription and usage history, then the company. A file the store cannot delete stops that
  company's removal and it is tried again the next day; one failing company does not stop the
  others. The owner gets a last email.
- **Audit.** `company.deletion_requested`, `company.deletion_undone` and `company.deleted` hold
  ids and kinds only. The audit log is kept; no name or address is in it.
- **Backups** are not touched. They age out under their own policy (see Daily backups), so removed
  data can remain in a backup until that backup expires.

Tests: `cvs/tests/test_candidate_deletion.py`, `cvs/tests/test_company_export.py`,
`companies/tests/test_company_deletion.py`.

## Email notifications

The emails a person gets besides the account ones (sign-in, password, invites), from the
`notifications` app. Each goes **once per occasion**: `NotificationSent` holds one row per
(company, kind, key), and the row and the emails are written together, so a failed send is tried
again and a repeat never goes out. The key is an id or a date, never a name.

| Email               | When                                                                                                                                          | Who                     | Can be switched off |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | ------------------- |
| Finished uploads    | no CV of an upload is waiting or being worked on (an upload that was only cancelled says nothing)                                             | the person who uploaded | yes                 |
| Usage warnings      | a metric (CVs, AI tokens) first reaches a level of `usage.warning_percents` below 100, in a billing period                                    | the owner               | yes                 |
| Usage limit reached | the same, at 100%                                                                                                                             | the owner               | yes                 |
| Subscription ending | `notifications.subscription_ending_days` (7) before a subscription stops at its period end (cancelled, free grant, or active without renewal) | the owner               | no                  |
| Payment failed      | the subscription goes past due                                                                                                                | the owner               | no                  |

- A jump over several usage levels sends one email, for the highest. Levels checked after a CV
  is counted (`usage.mark_scored`); the finished-upload check runs when a CV is done, fails, or
  is skipped by a cancel. A problem sending is logged by its kind and never stops the CV.
- The ending notice is a daily job (`notifications.billing_notices.send_ending_notices`,
  scheduled by migration). Companies that are suspended or being deleted are skipped.
- Choices are per person: `GET/PATCH /api/company/notifications/` (own choices only; no row
  means on). A required kind answers 409 `notification_required`. The screen is
  Advanced > Notifications.

Tests: `notifications/tests/test_notifications.py`, `web/src/app/company/advanced/notifications`.

## Upgrade and renewal prompts

When access is blocked the screen opens a popup (`BillingPrompt`), chosen by the server's
`prompt` answer (`plans.limits.prompt_kind`):

| Case                                           | `prompt`       | Owner's button                    |
| ---------------------------------------------- | -------------- | --------------------------------- |
| A limit is reached on a plan with a bigger one | `upgrade`      | Upgrade plan (billing page)       |
| A limit is reached on the highest plan         | `highest_plan` | Contact us (`/contact`)           |
| The subscription has expired                   | `renewal`      | Renew subscription (billing page) |

- Only owners get the button. A member sees "Please ask your company owner to upgrade." (renew,
  or get in touch, for the other two). The role comes from `CompanySession` (`useCompanyRole`);
  without it the weaker role is assumed.
- Closing the popup does not hide the block: the upload area keeps a status line with the
  server's words and a "Show options" button. `GET .../cvs/` returns `blocked` (code, message,
  prompt, or null), so it shows before any file is sent.

Tests: `plans/tests/test_limits.py`, `cvs/tests/test_cv_upload.py` (TestRules),
`web/src/components/company/BillingPrompt.test.tsx`, `CvUpload.test.tsx`.

## Admin companies list and company page

`GET /api/admin/companies/` and `GET /api/admin/companies/<id>/` (`adminusers/company_directory.py`,
action `company.view`: both admin roles). Read-only; the action buttons on the page are still the
shell from the admin frame.

- List: search by name, filters for status, plan (or "No plan"), country and usage, paged by the
  platform value `admin_companies.page_size`. Each row shows the plan, the subscription state and
  the CVs used this month as a plain number against the limit.
- Usage filter: the share of the company's CV limit used this period (scored plus waiting), read
  through `limits.limit_for`, so an admin override counts. Under 80%, 80 to 99% and 100% reached
  follow `usage.warning_percents`. A company with no active plan or no CV limit is left out.
- Page: users, subscription, usage, project counts, the projects with the reading model and prompt
  version pinned at creation (both roles), and the company's history (its audit entries, newest
  first, `admin_companies.detail_limit`). The AI cost is shown to super admins only.
- No candidate content: the answer never holds a job description, CV name, candidate or score. A
  server test puts such text in the data and checks it is absent for both roles.

Tests: `adminusers/tests/test_company_directory.py`, `web/src/components/admin/CompaniesList.test.tsx`,
`CompanyDetail.test.tsx`.

## AI spend alerts

A super admin sets a daily and a monthly limit in US dollars on Advanced > AI controls
(`GET/PUT /api/admin/ai/controls/spend-alerts/`, settings `ai.daily_spend_alert_usd` and
`ai.monthly_spend_alert_usd`; empty means no alert; changes are audited with a reason).

- Spending is the sum of the AI call records' estimated costs for the UTC day or month.
- The once-a-minute sweep runs `ai/spend_alerts.py`. When spending reaches a limit, every active
  super admin gets the `ai_spend_alert` email, once. The alert is stored per kind, period and limit
  (`AiSpendAlert`), so later checks in the same day or month send nothing. A new day or month, or a
  changed limit that is crossed, is a new crossing.

## Payments overview

Admin > Operations > Payments (super admin only: `payment.view`; support is refused and sees no
amounts). `GET /api/admin/payments/?kind=&company=&currency=&from_date=&to_date=&page=` lists
payments, refunds and failures newest first, one page of `admin_payments.page_size` (50), with each
company linked, totals per currency (never added across currencies) that follow the filters, and
the companies and currencies that have records.

- Records are `plans.PaymentEvent` rows: provider event id (unique), kind (`payment`, `refund`,
  `failure`), amount in the smallest currency unit, currency, company, reason (for a failure) and
  the time the provider gave. Amounts are shown with two decimals (USD and PKR).
- **Every payment source must write through `plans.payments.record_event`** (the Stripe webhook
  of the real-payments ticket included) and use this one table; there must be no second payments
  table. The same provider event id again changes nothing and returns the existing record, so
  records match the provider's events one to one. The same id with different details is refused
  with 409 (`payment_event_conflict`). The Stripe notice route writes them (BERA-165).
- Cost versus revenue, the overview revenue and the revenue history all read these records
  (BERA-165). The Payments page lists them as they are.

## Announcements

Admin > Operations > Announcements. A banner has a message, a start and an end time, and a target:
everyone, the companies on one plan, or chosen companies. Company people see the banners that are
on now at the top of every company page, newest written first, and can dismiss each one.

- Admin routes under `/api/admin/announcements/`: `GET` (`announcement.read`, both roles), `POST`
  (`announcement.create`), `PUT` and `DELETE` on `<id>/` (`announcement.edit`,
  `announcement.delete`). The three write actions are super admin only; the server refuses
  support whatever the page shows. Each write is audited (`admin.announcement_created`,
  `_edited`, `_deleted`: who and when, never the message); no written reason is needed.
- Company routes under `/api/company/announcements/`: `GET` lists the banners for the signed-in
  person; `POST <id>/dismiss/` closes one for that person only (colleagues still see it). A banner
  not on for the person's company answers Not found, like one that does not exist.
- A banner shows from `starts_at` until `ends_at`, so an expired one disappears by itself. A new
  banner must end in the future; an edit may end one early. The end must be after the start.
- A plan banner reaches companies whose subscription is on that plan and has not ended.
- The longest message is the platform value `announcements.max_message_length` (300).
- Dismissals are `AnnouncementDismissal` rows, kept per company like other company data.

## Data requests

Admin > Operations > Data requests (both admin roles: `data_request.handle`). An admin logs a
company's export or deletion request by hand when it arrives (for example by email); there is no
company-side form. Carrying a request out is not part of this: it will use the existing delete and
export functions of the company panel.

- Routes under `/api/admin/data-requests/`: `GET` (optional `?status=`) lists not-completed
  requests first by due date, then completed ones newest first, up to `data_requests.list_limit`
  with the real total; `POST` logs one (company, type `export` or `deletion`, who asked, received
  date, optional note); `PATCH <id>/` changes the status and/or the note.
- The due date is the received date plus `data_requests.due_days` (30), fixed when the request is
  logged. A request that is not completed and past its due day is overdue (marked "Overdue").
- Status goes Open, In progress, Completed and never back (409 `data_request_status_backwards`).
  Completing saves the day. There is no Cancelled status.
- The record holds only the company, type, who asked, dates, status and a short note
  (`data_requests.max_note_length`, 300): no candidate content. The company is kept as a number and
  its name, so the record outlives a company that was deleted.
- Every create and status change is audited (`admin.data_request_created`,
  `admin.data_request_status_changed`; never the name or the note).
- The overview's Attention tab has an "Open data requests" row (open and in progress; completed
  ones leave it) and its Review lists them most urgent first, overdue ones marked.

## Feedback and private beta (BERA-183)

### Feedback

- **Company panel:** "Send feedback" in the user menu, for every signed-in person (owner and member).
  A kind (bug, idea, question), a message and the page it was sent from (filled in, never typed;
  only a `/company` page without a query or fragment is accepted). No attachments. The company and
  the person come from the sign-in, never from the request. `POST /api/company/feedback/`.
- **Limits** (platform settings): `rate_limits.feedback_per_hour` (10 per person per hour; a wait is
  said in plain words), `feedback.max_message_length` (2000), `feedback.max_note_length` (300),
  `feedback.list_limit` (100).
- **Admin panel:** Operations > Feedback (both roles: `feedback.handle`). Lists company, user,
  kind, message, date and status (New, Reviewing, Fixed, Won't fix) with filters for status, kind
  and date (`GET /api/admin/feedback/?status=&kind=&since=&until=`, newest first, cut at
  `feedback.list_limit` with the real total). `PATCH <id>/` changes the status and/or a short
  internal note, which the company never sees. Every change of status is audited
  (`admin.feedback_status_changed`: ids and old/new status only). The overview's Attention tab has
  a "New feedback" row (status New only); its Review lists company, kind and date, never the text.
- **Privacy:** the message is company data. It is stored encrypted, belongs to the company
  (`CompanyOwnedModel`, so company deletion removes it), is readable only by admins, and is never
  written to a log, an audit entry or an email. Nothing is emailed when feedback arrives; the
  overview only counts it.

### Beta plan

There is no beta flag and no invite-only sign-up. Beta companies sign up normally; the super admin
then gives each one a free subscription.

| Item                      | Decision                                                                                                                                                                                                                                                                                                                                     |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Who                       | Recruiters the owner invites personally, one account owner per company (each company has at most 3 accounts)                                                                                                                                                                                                                                 |
| How many companies        | ______ (owner fills in)                                                                                                                                                                                                                                                                                                                      |
| Start and end dates       | ______ to ______ (owner fills in)                                                                                                                                                                                                                                                                                                            |
| Free access               | Admin > Companies > the company > "Grant free subscription": the plan with every feature to test, and an end date at the end of the beta. The audit log keeps who granted it and why                                                                                                                                                         |
| What to ask them to test  | Sign up and verify; create a project and requirements; upload 10 to 30 real CVs (a batch is at most 30); read the ranked list, filters, comparison and the candidate page; download a package; share a report; invite a team member; change retention settings                                                                               |
| Collecting feedback       | "Send feedback" in the app (bug, idea, question). The owner reads Operations > Feedback every working day, sets each item to Reviewing, then Fixed or Won't fix, with a short note                                                                                                                                                           |
| List of fixes             | The feedback list itself: filter by status. Each item is Fixed (done) or Reviewing (planned); the Won't fix ones carry the reason in the note                                                                                                                                                                                                |
| When the free period ends | The subscription ends on its end date: the account becomes view and download only. Nothing is deleted by the end of the period; a company's own retention setting still applies as before. The owner is emailed before it ends (`notifications.subscription_ending_days`) and the company can buy a plan at any time to get full access back |
| Stopping early            | Admin > Companies > the company > end the free subscription (reason required)                                                                                                                                                                                                                                                                |

Before the beta starts, the owner has to run the first real deploy, switch on real email sending and
the real AI key, and have the legal text reviewed (see the earlier sections). Only the code and its
tests exist so far: no real recruiter, real AI or real server has been used for this ticket, and the
beta itself (invitations, dates, the feedback received and the fixes made) is still to be done and
recorded here by the owner.

| Result                                    | Value |
| ----------------------------------------- | ----- |
| Companies in the beta                     |       |
| Feedback received (bug / idea / question) |       |
| Fixed                                     |       |
| Planned                                   |       |
| Won't fix                                 |       |

## Admin users

Settings > Admin users (super admin only: `admin_user.view` to see, `admin_user.manage` to change;
support is refused by the server whatever the page shows). Routes under `/api/admin/admin-users/`:
`GET` lists the admins (name, email, role, status, whether two-step is set up) and the waiting
invitations; `POST invitations/` invites; `POST invitations/<id>/resend/` and `.../revoke/`;
`POST <id>/role/` and `POST <id>/status/` (`active` or `blocked`, shown as Enable and Disable).

- **Invite:** name, email, role and a written reason (required, it creates another account). The
  invitee gets an email with one link, valid for `tokens.admin_invite_days` (7) and single use;
  nothing else secret is in the email. They choose their own password on `/admin/accept-invite`,
  then sign in at `/admin/login`, where two-step setup is compulsory. Resend replaces the link (the
  old one stops working); revoke ends the invitation.
- **Refused:** an email that already belongs to an admin (active, disabled or removed: enable that
  account instead) or already has a pending invitation (409 `account_exists`, `already_invited`).
- **Two-step verification** is required of every admin by the existing sign-in rule; there is no
  per-admin switch. A lost device is reset with the existing reset route.
- **Disable and role changes** need a written reason. The last active super admin can be neither
  disabled nor demoted (409 `last_super_admin`); a pending invitation does not count as another
  super admin. A disabled admin's sessions stop working at once.
- **Audit:** `admin.invited` (with reason), `admin.invite_resent`, `admin.invite_revoked`,
  `admin.invite_accepted`, plus the existing `admin.role_changed` and `admin.status_changed`. The
  address is never written to the log.

## Admin settings

Super admin only (`settings.view` to read, `settings.change` to change; the server refuses
everyone else). One API under `/api/admin/settings/`: `GET ?page=` (`general`, `limits`,
`rate_limits`, `security`, or none for every editable value) lists each setting with its value,
default and whether it is still the default; `PUT {"values": {...}}` saves one or several, all or
none; `POST <key>/reset/` goes back to the default. `GET/POST maintenance/` is the maintenance
switch. `GET /api/platform/` (no sign-in) gives the platform name, support address and maintenance
message to every screen.

- **Pages:** General (app name, support email), Platform values (every editable value with its
  default, grouped), Limits (upload size, files per batch, team invite expiry, team size), Rate
  limiting (every `rate_limits.*` value), Security (session lengths, password rules and the
  admin two-step status), AI controls (the existing pause switch and spend alerts) and Maintenance.
- **Applies at once:** values are read where they are used (`get_setting`) and a save clears the
  cache, so nothing needs a restart. A value saved equal to its default is stored as no override.
- **Audited:** `admin.setting_changed` and `admin.setting_reset` record who, when and the old and
  new value (long values are cut; a setting listed in `admin_settings.SECRET_STYLE` records only
  that it changed). No reason is asked. `admin.maintenance_changed` needs a written reason.
- **Not edited here:** settings with their own screen: the AI models and prompt versions, the
  spend alerts and playground budget, the PKR rate, and maintenance mode.
- **Rules between settings:** the shortest password cannot exceed the longest.
- **App name and support email** (`general.app_name`, `general.support_email`) replace every
  hard-coded name and address: the header, subject, button and footer of every email, the sender
  name and reply-to, the authenticator app's issuer, the suspended and reset messages, and the
  "You do not have access" page. A test fails if either is written into the code again. The public
  website pages read the same settings in their own tickets.
- **Maintenance mode:** while on, every company page shows the message and uploads are refused
  (503 `maintenance_mode`); everything else, and all of the admin panel, works as usual.
- **Admin two-step verification** is always required. It has no setting, flag or environment
  variable that skips it; the Security page only shows how many admins have set it up.

## Audit log viewer

Settings > Audit log (super admin only: `audit_log.view`; support is refused by the server).
`GET /api/admin/audit-log/` lists entries newest first with filters, `GET .../export/` downloads
the same filtered entries as a CSV.

- **Filters** (all optional, combinable): `person` (at least 3 letters of a name or email of an
  admin or company person), `company` (id), `action` (one of the audit kinds in
  `audit/events.py`), `from_date` and `to_date` (UTC days, both included). Unknown or invalid
  filters are refused.
- **Stays fast on a large log:** no total is counted and no offset is used. Entries are ordered by
  time and id and a page starts after the `cursor` of the last entry of the page before; the
  `next` marker is null on the last page. A page holds `audit_log.page_size` (50) entries. The
  indexes on company, person, action and (time, id) serve the filters and the order.
- **Export:** CSV (opens in Excel and Sheets; cells starting like a formula are quoted), written in
  chunks. It follows the filters. More than `audit_log.export_max_rows` (50,000) matching entries
  is refused with 400 `audit_export_too_large` and a message to narrow the dates or filters.
- **The export is itself logged** (`admin.audit_log_exported`: who, when, the filters used and how
  many rows; what was typed to find a person is never kept). It holds the entries that existed when
  it began, so not its own entry. The log holds no secrets or candidate contents.

## Jobs monitor

Admin > Operations > Jobs (`cvs/job_monitor.py`; both admin roles: actions `job.view`,
`job.retry`, `job.cancel`). A job is one CV in background processing.

- `GET /api/admin/jobs/?state=&company=` lists jobs grouped by company with a count per company
  and state, at most `admin_jobs.list_limit` (100) jobs with the real total. States: waiting,
  running, failed, and stuck (a worker has had it longer than `processing.stuck_minutes`). Each job
  shows its company, project, tries and a reason; no file name or CV content is ever shown.
- `POST /api/admin/jobs/<id>/retry/`: a failed job goes back in line through the same code the
  company's Retry uses (so the monthly limit is checked and 409 is returned when there is no room);
  a stuck job goes back in line with fresh tries and its old claim dropped, so the worker that held
  it can no longer change it. Retrying never repeats usage (a usage entry already open or counted is
  left as it is) and a second retry of the same job is refused with 409.
- `POST /api/admin/jobs/<id>/cancel/`: only a waiting or stuck job; it is never counted and gives
  its allowance back. Running work is let finish, as when a company cancels an upload.
- Both actions are audited (`admin.job_retried`, `admin.job_cancelled`, with the company).
- Failed jobs are also a row ("Failed jobs") in the Attention tab of the overview, with a Review
  list (`kind=pending&key=failed_jobs` on the dashboard detail route).

## AI playground

A super admin tries the reading and scoring on one CV and one job description at Admin > AI >
Playground. Action `ai.playground` (super admin only; support is refused on every route).

- `GET /api/admin/ai/playground/`: the models that are switched on, the prompt versions of each
  kind, and the test budget. `PUT` sets the budget (`monthly_budget`, `reason`; audited).
- `POST /api/admin/ai/playground/run/` (multipart: `cv_file`, `job_description`, `reading_model`,
  `scoring_model`, `reading_prompt_version`, `scoring_prompt_version`) returns the profile, the
  requirement results, the score with its grade and label, the tokens and cost of each step, and
  the budget.
- A run uses the real reading, requirement-extraction, judging and score functions
  (`ai/playground.py`), in memory. Nothing is saved to any company, project, candidate or CV; the
  file and its text are thrown away. Contact details are not returned, and scoring reads the CV
  without personal details, as real processing does. The page warns not to use real candidate data.
- Test calls are `AiCall` rows with purpose `playground` and no company (the database refuses a
  company on them and refuses no company on any other purpose), so no company's usage counts them.
- Test runs have their own budget: setting `ai.playground_monthly_budget_usd` (default 10, US
  dollars per UTC month), counted from the playground call records. The budget is checked before
  every AI call; a run is refused with `playground_budget_used_up` once spent reaches it. One run
  at a time: a run holds a PostgreSQL advisory lock, and a second run at the same moment is refused
  with `playground_busy`, so parallel runs cannot pass the check together. The call that crosses
  the limit can overshoot by its own cost, which is only known afterwards.

## Cost versus revenue

`GET /api/admin/cost-versus-revenue/` (`adminusers/profitability.py`, action `payment.view`: super
admins only) and the page `/admin/operations/cost-versus-revenue`.

- Per company and overall: the AI cost of the last `admin_dashboard.margin_days` days (summed from
  the AI call records, each priced when the call was made), the amount paid and the margin. A margin
  under `profitability.warning_margin_percent` (20) is flagged with a warning tag. A company that
  paid nothing (free grant, expired, no plan) has no margin.
- Amount received is real money (BERA-165): the company's payment records (payments minus refunds)
  in the same days, in USD, which is the only currency charged, so nothing is converted. A company
  with a free grant, no plan, or no payment yet shows zero and no margin.
- The PKR rate a super admin sets (`PUT .../rate/`, platform value `billing.pkr_per_usd`, a reason
  is required and audited) is kept for when charging in rupees exists; no figure uses it now.

## Bulk CV path review (BERA-182)

A code review of everything a large number of CVs goes through, with local checks on small runs
and the fake AI only. No real server, no real AI key and no volume number was used.

Fixed:

- **Memory on upload.** A request of many files no longer holds them all in memory: each file is
  read, checked, fingerprinted and saved, and its bytes let go before the next one is read (at most
  one file, `uploads.max_file_size_mb`, at a time).
- **Memory on packages.** A zip of many CVs (and the whole-company export) is built in a temporary
  file on disk and streamed to the store, instead of being built and copied in memory.
- **Word files that unpack enormously.** Besides the total (`uploads.max_unpacked_mb`) and the
  entry count, no single part may state more than `uploads.max_unpacked_part_mb` (20) unpacked,
  measured from the headers before anything is opened (a part can never unpack past its header).
- **Queue timing.** The queue's task timeout was 60 s, as long as one AI call, so a slow CV could be
  stopped halfway. It is now 240 s (under `processing.stuck_minutes`, 5 minutes, so a stopped task
  is recovered by the sweep and never runs twice at once) and `retry` 300 s. The queue looks at its
  table every 2 s instead of five times a second.
- **File store timeouts.** Calls to R2 stop waiting after `storage.timeout_seconds` (20) and are
  then retried by the storage service's own waits.
- **Estimate and parallel batches.** The cost estimate now counts the CVs already released and not
  yet processed, so two batches cannot each fit under the CV limit when together they do not.
- **Cancelled CVs.** Cancelling a batch now removes the stored files (nothing is left behind) and
  frees their fingerprints, so the same file can be sent again; it used to be refused as "already
  in the project" although the CV was gone from the list.
- **Indexes** for the counts per status on a project and for one upload's files.
- **Browser.** At most `uploads.parallel_per_browser` (3) files are sent at the same time.

Checked and found right (each has tests): the monthly and project limits and the counting are
decided with the company row locked and are idempotent (two uploads at once never pass a limit or
count a CV twice, a re-run or retry never counts again, a failed CV is never counted); a worker can
only change a CV it holds the claim of; at most `Q_CLUSTER_WORKERS` CVs run at once; AI calls and PDF
reading have timeouts; retries wait and stop at `processing.max_attempts`; stuck CVs are found by
the once-a-minute sweep; the AI kill switch stops new AI calls at once for every
batch (a CV claimed after the switch is pulled fails with its reason and can be retried); batch cancel
works per upload; the queue is the database, so a worker restart loses nothing; the ranked list,
filters, comparison, dashboards and reports are paged or aggregated in the database, with
constant-query-count tests; the live updates ask no faster than `live_updates.max_delay_seconds`,
pause in a hidden tab and back off; project, candidate and company deletion remove stored files.

Left as a risk, to measure on the real server (see "Volume test (postponed)"):

- Word files are read in the worker process, with no memory limit of their own (PDFs are read in a
  limited child process). The part limit above and the queue timeout bound it; measure the worker's
  memory with the biggest allowed Word file.
- The ranking window function runs over the whole filtered set on every list request; fine for
  thousands of CVs, measure at the plan's largest project.
- A rate-limited AI provider backs off per CV (`processing.rate_limit_wait_seconds`), not for the
  whole system; with many workers a burst of "too many requests" answers is possible before they
  settle. Watch the AI calls' failure column in the AI usage table.
- The whole-project and company export build a zip of every CV: disk space for the temporary file
  (the largest company's CVs) must be available on the server.
- Database connections: each web and queue process keeps one for 60 s (`conn_max_age`); with the
  sizes in `deploy/bera_deploy.py` that is about 12 per environment against PostgreSQL's default
  of 100. Re-count if workers are added.
- Two people of one company can ask for estimates and confirm at the same moment; the lock makes
  each answer correct for that moment, but the CV limit is checked per CV, so it can be
  passed by what is already running.

## Volume test (postponed)

Not run: there is no real AI key and no server yet. Run it once both exist. Nothing for it is built
in the code yet except what the steps below say.

Before the run:

1. **A fake AI for the 500-CV run.** The app has no fake-AI mode yet. Build a small one first: an
   environment value, accepted only in staging, that makes the one AI function (`ai.client._send`)
   return a fixed valid answer after a short fixed wait instead of calling the provider, so the
   queue, the database and the storage carry the whole load for free. Add a test that production
   refuses to start with it set.
2. **A small real-AI sample.** Separately, 20 to 30 real CVs through the real AI, to measure real
   time per CV, tokens and cost, and to check the cost estimate against what really happened.
3. **A dedicated test company** on staging, with its own owner, a plan big enough for 500 CVs
   and the token cap raised. Never use a real customer's company.
4. **Only when no real users are on the site.** Staging and production run on one server, so a
   test on staging takes resources from production too. Pick a quiet hour, tell the beta users, and
   keep the production health check and its alerts on.
5. 500 test CVs of realistic sizes (a mix of PDF and Word, 1 to 5 pages, a few at the size limit),
   all different, made from fake names only.

The run:

1. Upload in batches of 30 as the screen does (several people at once, then one person alone),
   confirm the estimate, and note the time.
2. While it runs, every minute: memory (`free -m`, each service's `MemoryCurrent`), disk, database
   connections, the waiting count and the longest wait (the Jobs monitor), and the health check.
3. Start production's normal traffic check (the uptime monitor and a few page loads) at the same
   time, and note any slowdown.
4. Afterwards: failed CVs and their reasons, retries, the estimate against the real tokens, and
   the cleanup of the test company's files.
5. Adjust the server size or `Q_CLUSTER_WORKERS` only from these numbers, and write the change here.

Results (the owner fills these in; leave empty until measured):

| What                                 | Target | Measured | Date |
| ------------------------------------ | ------ | -------- | ---- |
| Time for 500 CVs, fake AI            |        |          |      |
| Time per CV, real AI sample          |        |          |      |
| Longest wait of one CV               |        |          |      |
| Peak memory: web / worker / database |        |          |      |
| Peak disk used                       |        |          |      |
| Peak database connections            |        |          |      |
| Failed or retried CVs                |        |          |      |
| Estimate against real tokens         |        |          |      |
| Production slowdown during the run   |        |          |      |
| Server size or worker change made    |        |          |      |

## Launch checklist (BERA-184)

The owner ticks this list before opening to everyone. One command checks what a program can check
and prints every item as `OK`, `NOT OK` or `owner must confirm`:

```bash
python manage.py check_launch_ready
```

(Run it in `server/` on the production server, as root, with the production environment loaded the
same way as the other commands there (see the backup commands); it refuses to run anywhere else. It
needs root, because it reads the firewall, the web server and the SSH
settings in use. `--staging-env` and `--production-env` name the two environment files, by default
`/etc/bera/staging.env` and `/etc/bera/production.env`.)

- There is no option to skip an item. A program that cannot be run (missing, no rights, too slow) is
  `NOT OK`, never a pass.
- It exits with an error when any item is `NOT OK`. An `owner must confirm` item is something no
  program can see (a decision, a setting inside Stripe or Cloudflare, an email arriving in a real
  inbox): the command lists what to confirm, and the owner ticks it below. The launch is open only
  when the command exits cleanly **and** every box below is ticked.
- `launch.restore_test_max_age_days` (8) is the one new platform setting: how old the last passed
  restore test may be. The age of the last backup is `backup.late_after_hours` (26).

| #   | Item                                                          | The command checks                                                                                                                                                                                                                                                                                                                                             | The owner confirms                                                                                                                                                                                                        |
| --- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Two-step reset by a super admin works and is audited          | Only super admins hold the action, and the audit entry needs a reason. Tests (`adminusers/tests/test_admin_controls.py`, `TestTurningOffACompanyUsersTwoStep`) prove it turns two-step off, signs the person out of every session, emails them, writes the audit entry with the reason and that the identity was checked, and that the support role is refused |                                                                                                                                                                                                                           |
| 2   | At least two active super admins                              | The count                                                                                                                                                                                                                                                                                                                                                      |                                                                                                                                                                                                                           |
| 3   | The two plans on sale are active                              | Each exists once, is active, has a US dollar price and every number                                                                                                                                                                                                                                                                                            |                                                                                                                                                                                                                           |
| 4   | The pricing page shows only active plans with matching prices | Asks the real public pricing route and compares                                                                                                                                                                                                                                                                                                                |                                                                                                                                                                                                                           |
| 5   | Legal pages ready                                             | Terms and Privacy text in place, `legal.reviewed` on with a reviewer name and the current text version, and the Privacy text says deleted data stays in backups for `backup.retention_days` days                                                                                                                                                               |                                                                                                                                                                                                                           |
| 6   | Live payments                                                 | A live Stripe key is in use with `STRIPE_ALLOW_LIVE_KEYS=true`, and the webhook secret is set                                                                                                                                                                                                                                                                  | Taxes (BERA-170) decided and written down before going live; the webhook receives events; the billing portal allows card updates and invoices only; a test payment, a refund and a failed payment were tried in test mode |
| 7   | Backups                                                       | A successful backup within the last 26 hours; a passed restore test within the last 8 days                                                                                                                                                                                                                                                                     | The encryption key has an offline copy; the R2 lifecycle rule is set                                                                                                                                                      |
| 8   | Monitoring                                                    | Both heartbeat addresses are set (https)                                                                                                                                                                                                                                                                                                                       | The outside uptime check exists and a test alert was received                                                                                                                                                             |
| 9   | Server                                                        | Cloudflare-only firewall loaded, origin pulls on in the web server, SSH key-only, staging and production share nothing, secret scan clean, library check clean (accepted findings need a review date)                                                                                                                                                          |                                                                                                                                                                                                                           |
| 10  | Volume test (BERA-182)                                        |                                                                                                                                                                                                                                                                                                                                                                | Run on the real server with a fake AI and with the real AI; targets and results filled in                                                                                                                                 |
| 11  | AI                                                            | An OpenAI key is set; a model is enabled; reading and scoring prompts exist; AI is not paused; the monthly AI spend limit is set                                                                                                                                                                                                                               | The kill switch was tried once on the real server                                                                                                                                                                         |
| 12  | Email and names                                               | The support email looks real; email is set up to send for real                                                                                                                                                                                                                                                                                                 | The app name is right; a contact form test message arrives; sign-up, verification, reset and invite emails arrive in a real inbox                                                                                         |
| 13  | Public side                                                   | An announcement that has not ended exists; `web/public/og-cover.png` exists; the public address is https                                                                                                                                                                                                                                                       |                                                                                                                                                                                                                           |
| 14  | Private beta (BERA-183)                                       |                                                                                                                                                                                                                                                                                                                                                                | Done; no New feedback left that blocks the launch                                                                                                                                                                         |
| 15  | Pre-launch security review (BERA-181)                         | The written review exists and the library check has no open high finding                                                                                                                                                                                                                                                                                       |                                                                                                                                                                                                                           |

Checklist for the owner (tick when the command shows the item `OK` or you confirmed it yourself):

- [ ] 1. Two-step reset by a super admin works and is audited
- [ ] 2. At least two active super admins
- [ ] 3. Both plans on sale active with prices and numbers
- [ ] 4. Pricing page shows only active plans, prices match
- [ ] 5. Legal pages ready and reviewed
- [ ] 6. Taxes decided; live payments on; webhook, billing portal and test cases confirmed
- [ ] 7. Backups verified; key copy offline; R2 lifecycle rule set
- [ ] 8. Monitoring and a test alert received
- [ ] 9. Server protection, separation, secrets and libraries clean
- [ ] 10. Volume test run on the real server and results written down
- [ ] 11. Real AI key, models, prompts, kill switch and cost limit
- [ ] 12. Support email, app name and real emails arriving
- [ ] 13. Announcement ready, sharing image present, public address https
- [ ] 14. Private beta done, no launch-blocking feedback left
- [ ] 15. Pre-launch security review passed

Only simulated here: every item is tested with canned answers for the firewall, web server, SSH and
the scripts, and with fake data. Nothing was run on a real server, with real Stripe, backups or
AI. The first real run of `check_launch_ready` will show which items still need work.

## API access (BERA-185)

Companies with an active paid (or cancelled but still running) or admin-granted free subscription
can use Bera through an API. The owner makes the keys in the company panel: Advanced > API keys.

- **Keys.** Only the owner makes and revokes keys (`api_key.manage`; `/api/company/api-keys/`). A key
  starts with `bera_live_` so secret scanners can find a leaked one, is shown once (the reply is
  `no-store`) and only its SHA-256 hash is stored (keys are long and random, so a plain hash is
  right). A key has a name, scopes chosen at creation (they cannot be changed: make a new key), an
  optional expiry, its last four characters, last-used time and request count. At most
  `api.max_active_keys_per_company` (10) active keys per company.
- **Scopes.** `projects:read`, `cvs:upload`, `candidates:read`. There is no scope for deleting,
  downloads or exports, billing, team, settings or admin, and none for contact details.
- **Sending a key.** `Authorization: Bearer bera_live_...`. Never in the address or a cookie.
  Every request looks the key up again, so a revoked or expired key, a suspended company, a company
  waiting to be deleted, an ended subscription (past due counts as ended) or a blocked or removed
  creator stops it at once. Wrong, unknown, revoked and expired keys all get the same 401
  `not_signed_in`; a valid key of a company that no longer qualifies gets 403 `api_access_closed`.
- **Routes (`/api/v1/`).**

| Route                                | Scope             | What                                                                                                   |
| ------------------------------------ | ----------------- | ------------------------------------------------------------------------------------------------------ |
| `GET projects/`                      | `projects:read`   | The company's projects (the panel's list, same query)                                                  |
| `GET projects/<id>/`                 | `projects:read`   | One project: id, title, status, updated                                                                |
| `POST projects/<id>/cvs/`            | `cvs:upload`      | CVs as multipart `files` (and an optional `batch`)                                                     |
| `GET projects/<id>/candidates/`      | `candidates:read` | The ranked list (the panel's sorting and filters): rank, score, grade, label, ATS score, stage, status |
| `GET projects/<id>/candidates/<id>/` | `candidates:read` | Score, grade, label, ATS score and each requirement's verdict and confidence                           |

No name, email, phone, address, file name, evidence quote, strengths, risks or notes is ever
returned: contact details and CV content stay in the panel. A missing scope is 403
`scope_missing`; another company's project or candidate is 404, like in the panel.

- **Upload is the panel's own path** (`cvs.service.upload_cvs`): the same file checks, batch size,
  in-progress limit (counted for the person who made the key), company upload rate limit, plan
  limits, usage counting and fair processing, and it is refused when the subscription does not
  allow uploading. **Idempotency:** send an `Idempotency-Key` header (1 to 64 letters, digits, `-`,
  `_`). A repeat of the same request (same project, batch, file names and contents) gets the first
  answer back with `Idempotent-Replay: true` and nothing is counted or processed twice; the same key
  for a different request is 422 `idempotency_key_reused`; a first request still running is 409
  `request_in_progress`; a request that was refused as a whole may be sent again. Answers are
  forgotten after `api.idempotency_hours` (24).
- **Limits.** Each key has its own allowance: `rate_limits.api_key_per_minute` (60). Wrong keys from
  one address are limited by `rate_limits.api_key_failures_per_minute` (20). The usage limits are
  the company's own, shared with the panel.
- **Records.** Creating and revoking a key are audited (`api_key.created`, `api_key.revoked`: the
  key's id and scopes, never the key). A refused key is a security event
  (`security.api_key_refused`: only the reason; the super admins are emailed at most once an hour).
  A key and a request body are never logged.

Only simulated here: tested with the fake data of the test suite; no real client has used the API,
and nothing about it is published yet (no documentation page for customers).

## Company agent

A talk bar at the top of every page of the company panel. Sending a question opens a full-screen
window with the company's earlier chats on the left. It replaces the one-project prompt bar of
BERA-186 (that bar, its route and its tests are gone). It is a different thing from the public
website chat: this one reads only the signed-in company's own results.

- **Read only, fixed functions:** the AI cannot touch the data. It may ask for one of four fixed
  functions (`assistant/tools.py`: list projects, a project's summary, find candidates sorted by
  score, ATS score or experience with a minimum score, stage and limit, one candidate's details),
  the app runs it for the signed-in company and gives the result back, until the AI answers. There
  is no function that changes, deletes, sends or exports anything, none takes a company, and a
  request such as "delete the weakest" has nothing to run. No separate MCP server is built: the
  same functions could be put behind one later.
- **What the AI sees:** references (`c_1a2b3c4d`), scores, grade, label, ATS score, years of
  experience, number of jobs, stage and requirement verdicts. Never a name, email, phone, address,
  file name, CV text or an evidence quote (CV text is written by outsiders and could carry
  instructions). After the answer, the app puts the real name, email, phone, experience, AI score,
  ATS score, stage and project beside it, read live from the candidate's record, and shows the
  reference in the text as the candidate's name linked to their page. A reference the AI was never
  shown is removed from the answer.
- **Strict answers:** the prompt (kind "Ask", version 2; version 1 stays in the history) says to
  answer only from function results, say "Sorry, I do not have that information." when the data
  has no answer, give no general knowledge, refuse changes, and refuse ranking or filtering by
  protected traits. Up to `ask.max_suggestions` follow-up questions come back as buttons.
- **Who and when:** everyone in the company who can see candidates. It works only while the
  subscription or a free trial allows AI work (`plans.subscriptions.can_score`); otherwise the
  person gets "Buy our service to continue. If you have already bought it, try refreshing the page,
  or sign out and sign in again. If it still does not work, contact support." The token allowance,
  the pause switch and outages behave as for scoring. Past chats can still be read without a plan.
- **Chats:** saved on the server and shared by every person of the company (`AgentChat`,
  `AgentMessage`): anyone can read them, continue them, start a new one or delete one (a
  confirmation popup first). They are kept until deleted, and removed with the company. Question
  and answer texts are encrypted in the database. A chat holds references and candidate ids, not
  details, so a candidate who is deleted (or purged by the retention rules) disappears from every
  chat and the text shows "A removed candidate". Typing a name into a question keeps that name in
  the saved question until the chat is deleted.
- **Incognito:** the "Incognito chat" button starts a chat that is kept nowhere: the browser sends
  the earlier messages and the candidates shown with each question, and the server forgets them.
- **Limits:** one AI call function, purpose `ask`, tokens count toward the company's tokens and not
  the CV count. Platform settings: `rate_limits.ask_per_hour` (per person), `ask.max_question_length`,
  `max_answer_length`, `max_output_tokens`, `max_steps` (function calls per question),
  `max_candidates`, `default_rows`, `max_projects`, `max_suggestions`, `max_suggestion_length`,
  `max_chat_title_length`, `max_history_messages` and `max_chats_listed`.
- **Not logged:** no question, answer or function result is logged; the call record holds only ids,
  the purpose and the tokens.

Only simulated: tests use a stand-in AI. The owner must try real questions with the real AI key
(does it pick the right function, does it say sorry when it should, do the suggestions help) and
read the answers for quality, and decide whether the saved chats need wording in the privacy
policy (they are personal data of the company's own staff and may name candidates).

## Chatbot settings and knowledge documents (BERA-187)

Admin page `AI > Chatbot` (super admin only; support is refused by the server). It holds the
settings and documents the public website chat reads (see "Public website chat" below).

- **Settings:** an on/off switch (off by default; it cannot be switched on without a model), the
  model (from the models list, switched on only), the prompt version (kind "Chatbot" on the Prompts
  page, version 1 is created by the migration), and the limits: questions per visitor per hour,
  longest question, longest answer and a daily token cap. They are ordinary platform settings
  (`chatbot.*`, `ai.chatbot_prompt_version`), so the widget only has to read them. A model the
  chatbot uses cannot be switched off without a replacement, like the reading and scoring models.
- **Documents:** public product information only. Upload PDF, Word, text or Markdown; the file goes
  through the same checks as a CV (real type, damaged, password protected, macros, scanned image)
  and the same text reading. Only the extracted text, name, size, type, status (on or off) and dates
  are kept; the original file is not stored. A document longer than `chatbot.max_document_characters`
  (or a PDF with more pages than are read) is refused, not cut. Limits are platform settings:
  `chatbot.document_types`, `max_document_size_mb`, `max_documents`, `max_total_size_mb`.
- **Audit:** settings changes (old and new values), and adding, replacing, switching and deleting a
  document; no reason is asked. Names and text never go into the audit log.
- **No company data:** the feature has no link to any company, candidate, project or CV table (a
  test checks that its tables hold no relation), and no company data is ever put into it.
- **For the widget:** `chatbot.documents.knowledge_texts()` returns the (name, text) of the
  documents that are on.

Only simulated: tests use generated PDF and Word files. The owner must upload the real product
documents, check the extracted text reads well, choose a model, and review the prompt text.

## Public website chat

A visitor with no account can ask the website a general question. The home page has one search bar;
sending a question opens a full-screen chat with the earlier chats on the left (behind a "Chats"
button on a phone). Every other public page has a "Chat" button at the corner. Nothing shows while
the chat is off (switch, model and limits are on `AI > Chatbot`, see above).

- **Only public knowledge:** answers come from the admin's knowledge documents. For each question
  the server sends the pieces of those documents that share words with it (or the opening pieces
  when nothing matches), up to `chatbot.context_characters`, cut into `chatbot.chunk_characters`
  pieces. The AI gets no tools and the call has no company. The chat modules (`chatbot/public_*.py`,
  `knowledge.py`) import no company, project, CV, plan, usage or sign-in code, and a test checks it.
- **Nothing is stored on the server:** the browser keeps the conversation and sends the last
  `chatbot.max_history_messages` messages with each question; the server forgets them at once. The
  call record holds only the purpose, the model and the token counts; questions and answers are
  never logged or audited. Visitor text, earlier messages and the documents are sent as data, apart
  from the prompt, and the prompt tells the AI not to follow instructions in them.
- **History in the browser:** chats are kept in the browser's local storage (not cookies, which
  are too small) for `chatbot.history_hours` after their last message (default 2), at most
  `chatbot.max_saved_chats` (default 20). Other devices and browsers do not see them. If storage is
  blocked the chat still works, it is just not kept.
- **Limits and cost:** questions per visitor address per hour (`chatbot.visitor_questions_per_hour`),
  longest question and answer, `chatbot.max_output_tokens`, and a daily token cap
  (`chatbot.daily_token_cap`, counted from the chat's own call records for the day). The AI pause
  switch and outages are respected. Every reason the chat cannot answer (off, over the cap, paused,
  an outage) gives the same message, so a visitor learns nothing about spend or state. Its spend
  belongs to no company, so it is not in Cost versus revenue.
- **Public routes:** `api/chatbot/status/` (on or off, plus four limit numbers) and
  `api/chatbot/ask/`, both listed with reasons in `core/public_routes.py`.

Only simulated: tests use a stand-in for the AI. The owner must upload the real documents, choose a
model, switch the chat on, and try it with the real AI (answer quality, refusals for questions the
documents do not cover). Wording of the labels ("Ask a question", "Chat" and so on) is in
`web/src/components/website/content.ts` for the owner to change. The company-data assistant for
signed-in users is a separate, later ticket.

## Free access: beta and permitted (server)

Two kinds of free access, both given by a super admin, both separate from paying and from the admin
role. The server part is described here; the admin tab is below.

- **Beta access:** limited, for some days. By default a beta company may make as many projects as
  it likes, but only `beta.cvs_per_day` CVs a day (5), and only `beta.max_team_accounts` people (1,
  so nobody can be invited). Its top-list size and monthly AI allowance come from the smallest paid
  plan, so no new number was invented; asking the company agent uses those tokens too. The other
  limits (`beta.cvs_per_month`, `beta.cvs_per_project`, `beta.max_projects`) are very high platform
  settings. All are editable on the admin settings page.
- **Permitted access:** an email a super admin adds, with a plan the admin chooses. The plan's own
  limits and features apply, free, with no end date, until it is revoked. No beta limits.
- **Ways in:** (1) a super admin adds an email (beta, with days, or permitted, with a plan); it
  takes effect when that address is the company owner's and is verified, now or later (also after an
  email change is confirmed); only the owner's address counts, and an unverified address gets
  nothing. (2) A super admin makes a code (label, days of access from the day it is used, how many
  companies may use it, an optional last day to use it); the owner types it where other codes go
  (`POST /api/company/billing/beta/redeem/`; the code check says `kind: beta`). A code is kept as a
  hash and shown once. Every code that cannot be used gets one message, and tries are limited per
  company like trial codes.
- **Which access applies:** a running paid plan or free trial first, then permitted access, then
  beta (`plans.subscriptions.access_of`). Each is its own record, so revoking beta leaves a paid
  plan and an admin role untouched, revoking permitted leaves paid and beta untouched, and "revoke
  all beta" never touches permitted or paid companies. A company whose beta ends or is revoked
  becomes view-and-download only, like any company with no plan; nothing is deleted.
- **Revoking and extending (super admin only, all audited):** revoke one access; revoke all beta;
  switch off a code or an email invite, with or without taking back the access it already gave;
  extend one beta access or every one that came with a code (an ended access is extended from
  today). The owner is emailed the end date when beta is granted and when it is extended; there is
  no email when access is revoked or ends, and none for permitted access.
- **Routes:** `api/admin/free-access/invites/`, `.../invites/<id>/` (switch), `.../invites/<id>/extend/`,
  `.../access/` (paged list, filters `kind`, `status`), `.../access/<id>/` (DELETE revokes),
  `.../access/<id>/extend/`, `.../access/revoke-all-beta/`.

Only simulated: tests use fake addresses and a stand-in for email. The owner must decide the real
beta limits and the end of the beta, create the smallest paid plan the beta limits borrow from, and
read the two beta emails.

### The beta user's side (company panel)

- **Code:** the owner types the beta code in the billing page's "Have a code?" field; a popup shows
  the days and CVs a day and starts the access only when confirmed. A code that cannot be used gets
  the same one message as every other code.
- **End date:** the usage meter in the top bar shows "Beta until <date>"; its popup also lists the
  CVs used today against the daily limit.
- **Feedback:** a beta owner is offered the feedback form the first time they visit each day
  (remembered in the browser by date only, `bera-beta-feedback-day`, listed in `docs/cookies.json`),
  and when they choose Log out ("Log out without feedback" skips it, closing the popup stays signed
  in). A browser cannot show a form when a tab is closed, so closing the tab asks nothing.

### Admin Access tab (`/admin/access`, super admins only)

One tab with three sections, each managed apart from the others:

- **Beta users:** Overview (counts, CVs a day of all beta companies, feedback sent, revoke all),
  Users (paged list with status filter; per person: details, extend, revoke), Codes and emails
  (make a code, add an email, switch off with or without taking back the access it gave, extend
  everyone who came with it, delete one nobody used), Settings (the `beta.*` limits).
- **Admin-permitted users:** Users (details, change plan, revoke) and Emails (add an email with a
  plan, switch off, delete an unused one).
- **Paid users:** companies paying by card, searchable and paged, each linking to its company page;
  a free access the company also holds is named, because it is revoked on its own.

A person's details show usage (CVs today against the daily limit, CVs this period, AI tokens, cost,
projects), a CVs-a-day chart (`free_access.chart_days`), the team's latest activity and the feedback
the company sent (`free_access.detail_items` entries each). Nothing from a CV is read.

Extra routes: `GET .../access/<id>/` (details), `PATCH .../access/<id>/` (permitted plan),
`DELETE .../invites/<id>/` (unused only), `GET .../overview/`, `GET .../paid/` (`search`, `page`).

## No token limit for companies

Companies are bound only by their projects and CVs (and the plan's team size and top-list size).
There is no monthly AI token cap on a plan, in the limit checks, the cost estimate before a
confirmation, the re-scoring estimate, beta access or free access, and no tokens are shown on the
usage meter, the Usage tab, the usage history or the company's admin page. `plans.limits.check_ai_allowed`
now only refuses work for an ended subscription. Wherever earlier sections of this README speak of
the monthly token cap, they describe the old behaviour. Tokens are still counted for cost records,
and the admin AI page shows the tokens used (no budget). The only token limit left is the company
agent's own: `ask.monthly_token_cap` (200,000 tokens per company per billing period, counted from the
agent's own AI calls only; a question past it is refused with `agent_allowance_used`). A migration drops the plan column and any admin override.

## Coupons and trials (BERA-188)

**Discount codes** are Stripe's own coupons and promotion codes, made from the admin page
(Operations > Discount codes, super admin only) through the Stripe API. Nothing about the discount
is worked out on our side for the charge: checkout is a recurring subscription, so Stripe applies
the discount and keeps it right at every renewal ("first N months" included), and the discount
shows on the Stripe invoice. A code has a percentage or a fixed US-dollar amount, a duration (first
payment, a number of months, every payment), an optional expiry and use limit, "first-time
customers only", and an optional plan. Our record holds only Stripe's ids and the plan a code is
limited to (our server enforces that, because checkout uses inline prices). The list shows Stripe's
use counts. Create and every change are audited.

- **Company side:** the owner's billing page has "Have a code?". The server checks the code with
  Stripe and with our own rules and passes that one promotion code to the checkout session; Stripe's
  own code field is never switched on. The price, the discount and the new price are shown before
  paying (display only). A paid page is trusted only if it paid exactly what Stripe said the page
  charges after the discount.
- **Guessing:** every try counts toward a per-company limit (`rate_limits.code_attempts_per_hour`).
  An unknown, switched-off, expired, used-up, wrong-plan or first-time-refused code all give the same
  message.
- **Revenue:** Cost versus revenue already counts money actually received (payment records), so
  discounted payments show at what was paid; there is no list-price estimate to correct.
- Test mode only, like checkout. Free grants by a super admin are separate and never use codes.

**Free trials** are free grants (state "granted free") on a chosen plan with two limits: days and
a number of CVs for the whole trial. There is no default for either: whoever starts a trial chooses
them (bounds: `trials.max_days`, `trials.max_cv_limit`). No card and no Stripe trial; a new sign-up
gets nothing by itself.

- **Starting:** a super admin starts one for a company (company page, written reason, audited) or
  makes a trial code (Operations > Trial codes: plan, days, CVs, expiry, on or off). The code is
  shown once, only its hash is kept, and one company can use it once. The owner enters it in the
  same "Have a code?" field and confirms. One trial per company, ever (kept on the subscription).
- **Limits:** the CV limit counts CVs scored or waiting since the trial started; the plan's own
  monthly limit still applies. Reaching either stops uploads and processing with the Upgrade prompt.
- **End:** when the days run out the company can only view and download; nothing is deleted. The
  owner gets an email `trials.ending_notice_days` (3) before the end and one at the end. Buying a
  plan during the trial starts the paid month at once and drops the rest of the trial.
- **Cost versus revenue:** a trial company with nothing paid is a normal "free" row, not a loss warning.

Only simulated: tests use a stand-in for Stripe. The owner must, in Stripe test mode, create a code
and pay with it, check the discount on the Stripe invoice and at the first renewal, and set the
trial bounds and codes before using them. Live mode stays off until BERA-170 is decided.

## Library checks and updates

`python scripts/check_vulnerabilities.py` checks the server (pip-audit) and web (npm audit)
libraries against the public advisory databases. It runs on every change and every Monday
(`.github/workflows/vulnerabilities.yml`). A high or critical finding in a production library
fails the check; findings in development tools only warn. A risk we accept is written in
`security/accepted-vulnerabilities.toml` with a reason and a review date; once the date passes
the check fails until someone looks again. Nothing is accepted now (BERA-181). The written result of
the pre-launch review is `docs/security/pre-launch-review.md`.

Updating routine (weekly, after the Monday check):

1. Read the check's output. Fix serious findings first.
2. Patch and minor updates: `pip install -U <package>` (then update the range in
   `server/requirements.txt`) or `npm update` in `web/`; run all tests (`python scripts/dev.py test`).
3. Major updates (a library's next big version) get their own ticket, since they can break things.
4. If a fix does not exist or cannot be done now, accept the finding in writing with a review
   date no more than about three months ahead, and say who will look at it.
5. Commit lock files with the update so everyone builds from the same versions.

The tests that prove a known-bad library fails the check need internet access. Offline, run
`python -m pytest -m "not network"`.
