# Kagelin — Domain Glossary

The canonical vocabulary for Kagelin. This file is a glossary, not a spec — it
defines what terms _mean_, never how they're implemented. When a term here
conflicts with how something is being described in a plan or PR, the conflict
must be resolved before proceeding.

---

## Sync (disambiguated)

"Sync" is overloaded and must always be qualified with one of the following.
Three are distinct sync features with very different server-compute costs; the
fourth entry is here because it is routinely mistaken for one.

### On-demand calendar sync

A calendar or task-list pull/push initiated **on the user's own device** (opening
the calendar, "Sync now", a debounced post-edit push, window refocus).

- **Google and Microsoft** — available to **Registered** users on **Kagelin Cloud**.
  The browser talks **directly** to the provider using the user's own access token
  and API quota; Kagelin's only server cost is an occasional access-token refresh.
- **CalDAV** — available to **Registered** users on **Kagelin Cloud** and to
  **Self-Hosted** Owners. Supports both calendar events (`VEVENT`) and task lists
  (`VTODO`, bound one-to-one to **Projects**). Requests travel through Kagelin's
  authenticated backend proxy because browsers cannot reach most CalDAV hosts
  directly over CORS. **Web Guest** does not have CalDAV (deferred to future native
  shells where native HTTP bypasses CORS and OS keychains hold credentials locally).
  **CardDAV** (contacts) remains deferred at every tier.

_Not to be confused with_ realtime cross-device mirroring or background
auto-sync.

### Realtime cross-device mirroring

Live propagation of a user's **content** — tasks, habits, events — between
their devices over Supabase Realtime. Costs ongoing server compute that scales
with connected devices. A **paid / premium** capability, and not yet built.

The focus timer is **not** an instance of this, despite using the same
transport. See **Timer handoff**.

### Timer handoff

The running focus timer following the user between their devices, so pausing on
a laptop pauses on the phone. Available to **every registered user** on Kagelin
Cloud (free tier included) and on **Self-Hosted** instances, and deliberately
carved out of realtime cross-device mirroring rather than being a free-tier leak
of it.

The distinction is one of kind, not of generosity. Mirroring propagates content
the user authored, and it is a convenience — a task that shows up a minute later
on another device is merely slow. A timer is a **single piece of state that can
only be in one place**: one row per user, bounded, with no history. A timer that
stops here and keeps running there isn't unsynced, it is **wrong**, and a
Kagelin that reports two different remaining times is broken at any tier.

_Avoid_: "timer sync", which collapses it back into the thing it is not.

### Background / scheduled auto-sync

Server-side synchronisation that runs **even when the user is not in the app**
(e.g. a cron keeping calendars fresh). Costs ongoing server compute that scales
with users. A **paid / premium** capability, deferred.

### WebDAV backup (deliberately _not_ "WebDAV sync")

Manual **Back Up** / **Restore** of the user's whole dataset as a **Backup** on
a WebDAV server they own (Nextcloud, Synology, …). Available at **every tier**:
a Guest's Backup is built from their local data, a Registered user's from their
cloud tables, and the resulting file is the same artifact either way.

**Not** sync, and the UI must never call it sync. It has no conflict model at
all: the file lives at one fixed path, every Back Up overwrites it wholesale,
and nothing compares timestamps in either direction. Two devices backing up in
turn silently discard the earlier one. Calling it "sync" would promise a
convergence the mechanism cannot deliver — see
`docs/adr/0015-webdav-is-backup-not-sync.md`.

- **Back Up** — overwrite the file on the server with the user's current data.
  Reads only; never modifies the user's data.
- **Restore** — make the user's data match the file, **and nothing outside the
  file survives**. Destructive, so it is always confirmed, and the confirmation
  names the date the Backup was taken.

What it deliberately excludes: connected calendar accounts, focus-timer state,
pending remote-delete tombstones, and import provenance. Calendar connections in
particular carry OAuth and CalDAV credentials, which must never be written to a
third-party server; restoring a Backup also strips remote sync links so an old
Backup cannot overwrite a live provider.

_Not to be confused with_ realtime cross-device mirroring: nothing propagates
until a person presses a button.

### Record version

A monotonically increasing integer (`1, 2, 3, …`) attached to each user-editable
**Task**, **Habit**, **Project**, and **Calendar Event**. It lives in plaintext
metadata alongside the record so the server can detect concurrent writes without
reading encrypted content. Re-sealing a record's ciphertext during key rotation
does not advance its **Record version**.

### Optimistic concurrency guard

A precondition attached to a single-record edit stating the **Record version**
the editing device last observed. The server accepts the write — and advances
the **Record version** — only when the stored version still matches; otherwise
it rejects the write without overwriting the newer state.

### Version conflict

A rejected write caused by another device advancing a record's **Record
version** before the local edit reached the server. The losing write is not
retried; the device refreshes to show the latest server state and preserves the
losing edit locally as a **Conflict copy**.

_Not to be confused with_ a **Stale device**: a **Version conflict** affects a
single record whose content changed elsewhere while the device's **content key**
is still current; a **Stale device** holds a retired **content key** and is
**Locked** across the whole account.

### Conflict copy

A rejected local edit preserved on the losing device after a **Version
conflict** so user work is never silently dropped. It is local-only — never
auto-created as a duplicate server record — and holds the user's losing changes
for review against the current server state until the user applies them, copies
their text, or discards them. Because it contains decrypted user
content, it follows the same on-device privacy rules as cached content and is
cleared when the device is **Locked** or **Signed out**.

### Parked queue

Queued offline edits preserved across a passive session-expired reload so
unsynced work is not silently lost before the user can sign back in. It is
account-scoped, device-local, and automatically expires after 7 days. On
Kagelin Cloud, a **Parked queue** is sealed under the account's current
**content key** before the device purges cached reads and keys, leaving no
plaintext on disk while signed out; on **Self-Hosted** instances, it is tagged
to the account with an explicit discard option on the sign-in screen. Explicit
**Signed out** actions, **Locked** transitions, **Stale device** key
retirements, and signing in as a different **Account** always wipe it
immediately.

_Not to be confused with_ a **Conflict copy**: a **Parked queue** holds
unsent offline edits waiting for re-authentication before replay; a
**Conflict copy** holds a write the server already rejected with a **Version
conflict**.

---

## Accounts and sign-in

### Account

The person's single record in Kagelin. On **Kagelin Cloud**, that is one
`auth.users` row (`auth.uid()`), and Tiers attach to it. On **Self-Hosted**, it
is the single **Owner** account on that instance (Tiers do not apply). A
**Guest** has no Account at all, which is what "no server identity" means.

### Identity

One proven way into an Account. An Account has one or more, each recording the
**Provider** that vouched for it. Not a synonym for Account: "my GitHub
identity" is a way in, not a second person.

### Provider

The issuer standing behind an Identity — Google, GitHub, GitLab, or `email` for
anything Kagelin verifies itself.

### Sign-in method

What the login page actually offers. Deliberately **not** one-to-one with
Provider: password and magic link are two methods over the single `email`
Provider, while "Continue with GitHub" is one method over one Provider. Guest
is not a sign-in method — it creates no Account.

### Linking

Attaching an additional Identity to an Account that already exists, so a second
Provider signs into the same data. Two kinds, both supported:

- **Automatic** — the Provider vouches for an email Kagelin already holds as
  verified, and the Identity joins that Account with no one asking.
- **Manual** — the signed-in user attaches a Provider deliberately, from
  Settings. The only route when the emails differ.

Linking is not **merging**, and the distinction is the whole point: linking
only ever attaches an Identity that belongs to nobody yet.

### Merging

Consolidating two Accounts that both already exist, into one. Kagelin does not
do this — there is no self-serve path and no feature. A person who reaches two
Accounts has two sets of data, and recovering from that is an operator action.
See `docs/adr/0012-identity-linking.md`.

### Signed out

No session on this device. The Account still exists; this device is simply not
authenticated to it. Getting back in goes through a **Provider** — a password, a
magic link, an OAuth round-trip.

### Locked

The session is intact, but the device has discarded the means to read the
Account's **content**: the key and every decrypted copy of the data. Unlocking
asks for the passphrase only — no Provider, no email, no network.

**Locked and Signed out are not degrees of the same thing.** Locking is about
content; signing out is about identity. A Locked app is still signed in. A
Signed-out app is not "locked" — it has nothing to unlock, because signing out
discards the key too.

Locking is a **user choice**, not a protection Kagelin relies on: it addresses a
shared or stolen unlocked device, nothing else. It is always available as a
deliberate action, and may additionally be set to happen after a period of
inactivity — off by default, because while Locked, reminders can no longer say
_what_ is due, only that something is.

One exception is automatic: a **Stale device** is Locked when the server next
refuses its write. Its key has been replaced, so staying unlocked would only make
every save fail.

For an unsynced local **Vault** (on **Guest** or **Registered (free)** accounts,
whether in a user-owned disk folder or browser OPFS), Locking hides the Notes UI
without deleting the user's sole local copy on device; when **Cloud Vault Sync**
(**Premium**) is enabled, Locking purges the cached decrypted browser Vault
alongside other cloud-synced caches. See
`docs/adr/0035-local-first-markdown-vault-and-notes.md`.

_Avoid_: "log out to lock", which implies one is a way of doing the other.

### Content key

The key that seals an Account's **content**. An Account has exactly one
**current** content key; any earlier ones are **retired**, kept only so content
they sealed stays readable until it is re-sealed. The passphrase and the
recovery code do not encrypt content themselves — each only unlocks the content
key.

_Avoid_: "master key" in anything user-facing (it is an implementation name),
"encryption key", "password" for the key itself.

### Stale device

A device that holds only a **retired** content key, because a **Rotation**
happened on another device. It can still read what it has cached, but the
server refuses every write it seals. When that happens, the device is
**Locked**, and its unsynced changes are discarded. It is not signed out:
unlocking with the new passphrase is enough.

_Avoid_: "outdated key", "old device", "expired key".

### Rewrap

Changing what unlocks the **content key** without changing the key — a
passphrase change or a recovery-code reissue. Instant, and protects nothing
already exposed: whoever already holds the content key still does.

_Avoid_: calling a passphrase change "rotating".

### Rotation

Replacing the **content key** with a new one and **re-sealing** all content
under it, so that a leaked key stops opening anything. Always started
deliberately by the user, and always signs every other session out. A
passphrase change is a **Rewrap**, never a Rotation.

### Re-seal

Re-encrypting every piece of an Account's content in one resumable pass. The
same pass serves **Rotation** (new key) and a change of sealing scheme (same
key, stronger format).

### Unreadable value

One sealed value that cannot be opened even though the content key is present:
it was moved, tampered with or damaged. It is shown in place as "Can't be
read", never as content, and the user can delete it or type a new value. A
missing or locked key is not an unreadable value. See
`docs/adr/0023-unreadable-values-render-in-place.md`.

---

## Tiers

### Guest

An unregistered user. Data is local-only, with **Backup** export/import and
**WebDAV backup** for portability. Has no server identity (`auth.uid()`).

Guest is Kagelin's **local-only tier**, not a trial state to graduate out of. A
person who wants their data never to reach Kagelin's servers is already served:
stay a Guest, and back up to a server you own. For scheduled productivity data
(Tasks, Habits, Calendar Events, and Focus), there is deliberately no
"registered but local-only" mode — an account whose tasks stay on the device
would be a Guest that also cannot receive reminders, since reminders are
scheduled from the data server-side. **Notes** (the **Vault**) are the one
explicit carve-out: because notes have no server-side triggers or reminders, a
Registered (free) user's Vault stays local until they opt into **Cloud Vault
Sync** on **Premium** (see
`docs/adr/0035-local-first-markdown-vault-and-notes.md`).

**Encrypted content is not that mode**, and the two must not be collapsed. An
encrypted Registered account's rows _do_ reach Kagelin's servers; the server
simply cannot read what they say. Their schedule stays legible, so reminders are
scheduled exactly as before. The line is **where the data lives**, not whether
Kagelin can read it: a Guest's content never arrives, a Registered user's
arrives unreadable. See `docs/adr/0016-zero-knowledge-content-encryption.md`.

Cannot use Google/Outlook calendar, which structurally requires a
server-anchored identity, or **CalDAV** on the web — browsers cannot reach most
CalDAV hosts directly over CORS without a server proxy, and Web Guest has no
server-anchored credential store. Guest CalDAV is deferred to future native shells.

### Registered (free)

A user with a Kagelin account (`auth.uid()`). Data persists to the cloud. Gets
**on-demand calendar sync**, **WebDAV backup**, **timer handoff**, and **push
notifications**. Does **not** get realtime cross-device mirroring or background
auto-sync.

Content is **encrypted** on Kagelin Cloud: what the user wrote — task and habit
names, notes, event titles and locations — is unreadable to Kagelin. What the
user _scheduled_ is not: dates, priorities, durations and completion remain
legible, which is what lets reminders and analytics keep working. Identity is
never covered — Kagelin always knows an Account exists and what its email is.
External calendar and task sync is an explicit carve-out: synced items live in
plaintext at the external provider, and CalDAV-synced items also pass through
Kagelin's proxy in transit. Say this precisely; "your data is encrypted"
overclaims. See `docs/adr/0016-zero-knowledge-content-encryption.md` and
`docs/adr/0028-caldav-bff-proxy-and-vtodo-sync.md`. (On **Self-Hosted**,
content is plaintext by default, with optional setup-time encryption.)

### Premium (paid)

A registered user with the Premium entitlement. Adds realtime cross-device
mirroring, background auto-sync, and **Cloud Vault Sync** (for **Notes**) on top
of the registered-free capabilities. The line is **ongoing server cost per
user** — work Kagelin's servers do while the app is shut (mirroring, scheduled
sync) or unbounded per-user storage and egress (encrypted notes and attachments),
not reach: push delivery is registered-free because a queued notification costs
a row. Usually paid for, but a **founding grant** confers the same entitlement
without payment — the tier records the entitlement, never its source.

---

## Deployment modes

### Kagelin Cloud

The hosted, multi-tenant deployment of Kagelin. **Tiers** (Guest, Registered,
Premium), **Founding cohort**, **Telemetry**, and always-on zero-knowledge
content encryption for Registered accounts apply here.

### Self-Hosted

An instance of Kagelin run on the user's own server or NAS. **Not a Tier** —
there is no Free/Premium split, no telemetry or unsolicited outbound requests,
and no Google/Microsoft calendar connection. Supports **on-demand calendar sync**
(events and bound task lists) over **CalDAV**, proxied through the Owner's own
instance.

Content is stored in **plaintext by default**, with an optional setup-time
encryption choice. When encryption is off, push reminders and briefings can
include item titles; when encryption is on, they fall back to privacy-preserving
generic payloads from readable metadata.

_Avoid_: calling Self-Hosted a "tier" or "plan"; _avoid_: describing it as
"local-only" (data lives on the user's server, not solely in the browser like
**Guest**).

### Owner

The sole **Account** on a **Self-Hosted** instance, created during first-run
setup. Once created, registration closes permanently. Authenticated by password
with no email server required; password recovery is an operator action on the
host, not an email flow.

---

## Guest showcase content

### Demo data

The fabricated tasks, projects, habits, habit entries, focus logs and calendar
events a **Guest** is given on arrival, so the app is populated on first sight
rather than empty. It exists to showcase Kagelin — to someone evaluating it from
a résumé, and to a prospective user who has no wiki or docs to read instead.
Demo data is a **Guest**-only concept: it is never created for a Registered or
Premium user, and never reaches the cloud.
_Avoid_: "mock data" (the legacy spelling, surviving in the `src/lib/mock/` path
and the `mockStore` singleton); _avoid_: "sample data", "dummy data".

### Demo item

One record within Demo data. Demo-ness is a property of the **record**, tracked
per id, not of the account or the session — a Guest's own tasks sit alongside
Demo items in the same store. Internally the id list is spelled `seed_ids` and
the predicate `isSeedId`; **seed** is the code spelling of **demo** and carries
no separate meaning.

Demo-ness is **permanent and inherited**: editing a Demo item does not make it
the Guest's own, and completing a recurring Demo item makes the next occurrence
a Demo item too. See
`docs/adr/0014-demo-data-stripped-on-signup-migration.md`.

### Demo mode

The state of a Guest whose store still contains at least one Demo item. It is
what the demo bar reports, and it ends only when no Demo item remains.
Not a tier and not an entitlement — a Guest is in Demo mode by default and
leaves it by clearing, never by upgrading.

### Start fresh

The Guest-facing action that empties the store — **all** of it, Demo items and
the Guest's own records alike — leaving Demo mode behind. Deliberately not a
demo-only removal: a partial clear would leave surviving Demo items whose
demo-ness has to be re-adjudicated, and there is no defensible answer for a Demo
project that now holds the Guest's real work. Destructive, so it is always
confirmed.
_Avoid_: "reset", which in the UI means the opposite — **Reset Demo** restores
Demo data rather than removing it.

---

## Founding cohort

### Overview

The first N waitlist signups, N set by kagelin-web's `WAITLIST_FOUNDING_CAP`
env var (read once at module load, so changing it needs a redeploy — not
"without a deploy", an earlier wrong assumption). The cap closes silently:
once it is reached, later signups fall into the
**general** cohort and see the general-launch message instead. "Beta users" is
not a term here — membership in the founding cohort is the whole definition.

### Invited

A founding-cohort signup who has been emailed the offer. Records an action taken
by the operator; confers no entitlement and gates nothing. A signup can join the
app having never been invited, and being invited does not imply having joined —
the two facts are independent and neither orders the other.

### Founding grant

The Premium entitlement given for founding-cohort membership, in two phases:

1. **Free, for 1 year**, on a per-user clock starting at the grant date —
   not tied to when the beta period itself ends.
2. **Discounted, for life**, from then on. The discount itself never expires
   or gets re-evaluated — "permanent" means permanent, not "permanent until
   some future decision."

Earned by **joining the app while in the founding cohort** — not by being
invited. Distinguished from a paid Premium subscription by the grant date
recorded against the waitlist signup — that date is what phase 1's 1-year
clock runs from; a user with no such date holds Premium for some other
reason.

---

## Habits

### Habit

An intention the user tracks day-by-day. The umbrella term covering two kinds —
a Habit is always one or the other:

- **Boolean Habit** — done / not-done per day.
- **Measurable Habit** — each Entry carries a real quantity (pages read, km run)
  judged against a target.

A Habit also carries a **frequency** — how often it is meant to be done,
expressed as **N times in any D-day window** (daily = 1 in 1, three times a week
= 3 in 7, a haircut every 50 days = 1 in 50). "Week" and "month" are just named
windows of 7 and 30 days, not calendar periods.
_Avoid_: Goal, routine, task, interval (as a separate concept from frequency).

### Archived Habit

A Habit the user has stopped pursuing but not deleted. It is hidden from every
forward-looking surface — today's list, the Habits page, reminders, the
Frequency ring, streaks-at-risk — but keeps all its Entries, which still count
in historical Stats. It can be restored (unarchived) at any time with its
Entries and settings intact; the archived days are Unknown, so Streak and Score
reflect the gap. _Avoid_: deleted, paused, hidden.

### Entry

The record of a Habit on a specific date. What counts as **done** depends on the
Habit kind:

- **Boolean Habit**: done iff `value: 1`. `value: 0` is an explicit "not done";
  no Entry is "unknown." Both count as not done for Streak and Score.
- **Measurable Habit**: done iff the day **meets its target** — for an `at_least`
  target, the logged quantity ≥ target; for `at_most`, ≤ target. An absent day
  reads as quantity `0`.

### Entry state (done / not done / skipped / unknown)

The canonical vocabulary for a day's status, mirroring the source trackers we
import from:

- **Done** — the target was met (see Entry).
- **Not done** — explicitly missed.
- **Unknown** — never logged. Counts as "not done" for Streak and Score, but is
  shown differently.
- **Skipped** — deliberately not counted (a rest day): does not break a Streak
  and is excluded from Score.

How the store records each state:

| State    | Boolean Habit      | Measurable Habit             |
| -------- | ------------------ | ---------------------------- |
| Done     | Entry `value = 1`  | Entry quantity meets target  |
| Not done | Entry `value = 0`  | Entry quantity misses target |
| Skipped  | Entry `value = -2` | Entry `value = -2`           |
| Unknown  | no Entry           | no Entry                     |

For a Measurable Habit, `value = 0` is a logged quantity of zero, judged against
the target like any other quantity.
Un-marking a done day deletes its Entry (back to Unknown); only an import writes
an explicit Not done today. Loop Habit Tracker's `UNKNOWN` rows are dropped on
import, since "no Entry" already means Unknown.

### "Done"-counting vs strength metrics (Measurable Habits)

The "absent reads as `0`" rule above feeds **Score** only (a continuous strength
0..1). Day-counting metrics — Streak, Best Streak, total completions — count only
days with a logged Entry that meets target, and for now are shown for **Boolean
Habits only**. This prevents an `at_most` Measurable Habit (e.g. "≤ 1 coffee/day")
from reading as an unbroken streak across every unlogged day.

### Streak

The current unbroken run of done-days ending at the present. A **trailing gap up
to today is _pending_, not a break** — the streak counts through the last done-day
and only breaks once the schedule has actually lapsed. So a 30-day run still reads
"30" all morning before today is logged.

The **pending window** is the Habit's own period: one day for a daily Habit (only
today is pending, exactly as before), one week for a 3×/week Habit. A frequency
Habit's computed run legitimately ends before today while the current period is
still open, so zeroing the streak there would be wrong. Once a full period passes
with no credited day, the streak lapses to 0. Measurable Habits fill in nothing
(see below), so they keep the one-day window. See ADR 0004.

**Frequency-aware**: for a non-daily Habit (e.g. 3× / week), a streak is _not_ a
run of consecutive calendar days the Habit was logged. The schedule first
**fills in** the days between reps that satisfy the frequency, and the run is
counted over those filled-in (computed) days — so flawless 3×/week adherence is
one long streak, not a break every off-day. A daily Habit fills in nothing, so
its streak is unchanged. (Mirrors the source tracker's interval interpolation.)
_Avoid_: Chain, run length.

### Best Streak

The longest such run in the Habit's whole history (the top few are surfaced).
Same frequency-aware, computed-day basis as Streak.

### Score

A Habit's **strength**: how consistently it has been kept, as a percentage. Unlike
a Streak (a binary run that resets to zero on a single miss), Score **decays and
recovers gradually**, is weighted toward recent days, and is normalized by the
Habit's frequency (so a 3×/week habit isn't penalized for its four off-days). A
Habit can hold a high Score with a Streak of zero — strong for months, missed
yesterday. The exact computation is ported faithfully from the source tracker so
an imported Habit shows the number the user remembers.
_Displayed as_: "Strength" is the source tracker's UI label for the same number;
**Score** is the canonical term here. _Avoid_: Streak (a different metric).

### Frequency progress

A Habit's `Frequency` rendered as completion over its own sliding window —
"2 / 3 in the last 7 days," shown as a ring. It is **not a Goal**: a Habit has no Goal, only a Frequency, and
this is just that Frequency drawn against the current period. _Avoid_: Goal.

Every Habit is implicitly **daily** (`1 / day`) — there is no "unset" state. The
progress ring is shown only when the target is **non-trivial** (more than once a
day, or a week/month period); a plain daily habit's "1 / 1" ring is redundant
next to the done/not-done toggle and is suppressed. The Frequency ring is shown
for **Boolean Habits only** (a Measurable `at_most` habit would read misleadingly
against a raw count), matching the day-counting-metric gate.

A **1-in-D** Habit (once every D days, D > 1 — "haircut every 50 days") shows no
ring, since it would sit full for D − 1 days. It shows its **last done / next**
instead: "Done 12 days ago · next in 38 days". _Avoid_: "due" (a Habit is not
due; see Habit reminder).

Frequency is authored with four segments: **Daily**, **Weekly** (D = 7),
**Monthly** (D = 30), and **Custom** ("N times every D days"; N = 1 is "every D
days"). They are all spellings of N-in-D and cover the source tracker's five
options; a saved Frequency opens on Daily, Weekly or Monthly when D is 1, 7 or
30, otherwise on Custom. Frequency is **not
effective-dated**: it is a single current value, so editing it recomputes the
_entire_ Frequency grid and streak history against the new target — accepted as a
known tradeoff rather than snapshotting frequency per period.

### Habit Block

A virtual time slot projected onto the calendar from a **Habit** that has opted
into calendar visibility and has a `reminder_time` set, appearing on its
`reminder_days` weekdays for its configured duration. A Habit Block is derived
purely from the Habit's own settings and never creates a Calendar Event or a
Task. Its grid placement is read-only — selecting it opens the Habit for
inspection or check-in rather than dragging an individual day's occurrence.
_Avoid_: "habit event", "habit timeblock", "scheduled habit task".

### Focus-enabled Habit

A **Habit** (either a **Boolean Habit** or a **Measurable Habit**) that has opted
into being timed with the Focus timer, optionally carrying a preferred session
duration independent of any **Habit reminder** or **Habit Block**. Opting in is
orthogonal to how the Habit's **Entry** is scored: a Focus session credits Focus
time, while logging today's **Entry** remains explicit and respects the Habit's
own unit or boolean state.
_Avoid_: "timed habit" (as a third Habit kind alongside Boolean and Measurable),
"focus habit type", "duration habit".

---

## Goals

### Goal

A user-set target on a **global aggregate** — daily or weekly **focus-hours**, or
daily or weekly **tasks-completed**. Stored in preferences, set in Settings →
Goals, and shown as rings / bars on `/stats`. The word `Goal` names **only** these
global targets. There is **no per-item Goal**, no Goal attached to a Habit (a
Habit has a Frequency; see Frequency progress), and **no arbitrary-Goal entity** —
the four globals are the whole feature. _Avoid_: using "goal" for a Habit's
frequency or for any per-item target.

---

## Recurring tasks

### Recurrence

The rule on a task that makes it repeat ("every Monday"). A task either has a
Recurrence or it is one-off.

### Series

The durable identity tying together every dated instance of one recurring task
across time. The Series is what **survives a rename** — without it, occurrences
are related only incidentally (by matching content + project + date), so renaming
a task orphans its history. The Series is the fix for that.

### Occurrence

A single dated instance belonging to a Series. When a recurring task is completed,
the next Occurrence is spawned and carries the same Series identity.
_Avoid_: instance, spawn, **chain** (also banned for Streak).

---

## Tasks

### Step

A single named item in a task's **checklist**. Steps are the user-facing concept;
the underlying record is a `tasks` row with `parent_id` set to the containing
task's id.

A Step carries only a name and a completion state — it has no due date, start
date, priority, project, or notes of its own. The UI deliberately does not expose
the full task schema on a Step. The **code** calls these records "subtasks"
(`SubtaskList`, `useSubtasks`, `draftSubtasks`, `parent_id`); the **UI** calls
them "steps" ("Add a step…", "3 steps"). Neither spelling is wrong in its own
layer, but the two must not be mixed: a spec or PR that calls a step a "subtask"
in user-facing copy is using the wrong term.

Steps are **flat**: a Step cannot itself have Steps. The database supports
arbitrary nesting via `parent_id`, but the UI enforces a single level.

_Avoid_: "subtask" in UI copy or user-facing strings; _avoid_: "checklist item"
(inconsistent with the label already in the product).

### Step promotion _(deferred)_

The future action of converting a Step into a full top-level Task, so it gains
its own due date, priority, notes, and project. No schema change is required —
the record is already a `tasks` row; promotion removes the `parent_id` and
surfaces it as a peer task. Not yet built; noted here to prevent the concept from
being invented under a conflicting name.

### Dual-Sheet Inspector

The dynamic, docked side pane on desktop (`≥1280px`) used for viewing and editing
task details alongside the execution list, viewing and editing existing calendar
events or timeblocked tasks on `/calendar`, and inspecting or editing Habits
alongside the Compact ledger on `/habits` (opening on **Insights** by default
with an **Edit | Insights** header toggle). Unlike a permanent split view, the
dual-sheet inspector opens conditionally only when an item is selected —
swapping in-place with the Context Rail when chrome is visible, or sliding in on
demand in `quietChrome` mode and collapsing to restore full screen width when
closed. In Board view, it renders as an unblurred overlay drawer to preserve
horizontal column real estate.
_Avoid_: split pane, side panel, detail sidebar (implying permanent mounting).

### Task Sheet

The responsive modal dialog / bottom drawer used for task creation and editing
across mobile and tablet viewports (`<1280px`). Preserves synthetic back-anchor
navigation on mobile cold opens.
_Avoid_: task popup, edit modal.

### Defer

Postponing when to work on a Task by moving its operational `Do Date` or
**Day Part** to a later slot — specifically **Evening** (setting its **Day Part**
to Evening on Today, or Tomorrow if already past 6:00 PM local, without turning
it into a timed **Timeblock**) or **Tomorrow** (next day, preserving any
existing time) — without altering the Task's `Due Date` deadline. Deferring is
reversible via undo and never deletes or completes the Task.
_Avoid_: snooze (conflates with notification reminders), reschedule deadline.

### Day Part

An optional time-of-day rhythm label on a Task for Today — **Morning**,
**Afternoon**, or **Evening** — or unset. Tasks without a Day Part stay in the
main Today list, and empty Day Part sections are hidden so users who ignore Day
Parts see no extra structure. Distinct from a **Timeblock**: assigning a Day
Part organizes the Today list without occupying a specific hour on the calendar.

### Postponement

Moving an existing `Do Date` forward to a later calendar day — including rolling
an expired past `Do Date` forward to Today or Tomorrow, Deferring to Tomorrow,
or dragging to a later date bucket. Scheduling a Task for the first time, moving
it earlier, changing its time or **Day Part** on the same day, or reverting via
undo are **not** Postponements. Repeated Postponements (starting at 3, then
every 3rd thereafter) trigger a gentle, non-blocking reflection prompt to break
the Task into a concrete first **Step**, move it anyway, or set it aside.

### Today Limit

A soft, non-blocking daily capacity boundary on active (incomplete) top-level
Tasks in Today (excluding **Steps**, **Habits**, and completed Tasks or logged
wins). Exceeding the limit surfaces a calm visual cue rather than blocking task
creation. _Avoid_: "daily goal" — **Goal** names only the global `/stats`
aggregates.

### Log a Win

Capturing an unplanned accomplishment directly as a completed Task for today so
ad-hoc work is credited in Today's done count and `/stats` without cluttering
the active list.

### Today Bar

The compact, deterministic one-line summary strip at the top of Home showing
today's Tasks, pending **Habits**, next Calendar Event, **Meeting load** against
**Daily capacity**, and Focus status at a glance. _Avoid_: calling this strip a
**Briefing**, which names the server-sent push notification.

### Daily capacity

A user's local workday hour budget (default `0`, disabled until set, capped at
`24h`) used to measure how much open time remains today after timed calendar
commitments. Independent of **Today Limit** (default `0`, disabled until set,
which caps active Task count) and **Goal** (which tracks `/stats` focus targets).

### Meeting load

The total duration of non-archived, timed (`!all_day`) Calendar Events
overlapping the current local day, clipped to `00:00–24:00` and merged across
overlapping intervals so concurrent meetings are never double-counted. Excludes
all-day events, virtual habit blocks, and scheduled Task **Timeblocks**.

### Close the Day

The 3-step keyboard-first evening ritual for wrapping up Today cleanly:
(1) review completed work, check off remaining today **Habits**, and optionally
**Log a Win**; (2) triage lingering past items and Today's remaining incomplete
Tasks (`Today`, `Tomorrow`, `Someday`, `Drop`), where `Someday` clears only
`Do Date` and never silently erases a `Due Date` deadline; and (3) confirm or
pick tomorrow's top anchor Tasks. Completing Step 3 persists a client-local
settled state (`Day closed`) until local midnight, finishing on a full-canvas
resting screen and reopening (via the Today Bar or `Ctrl/Cmd+K`) to a compact
closing receipt with deliberate re-entry actions (`Triage N new` for unfinished
today or overdue tasks, `Edit tomorrow's anchors`, and `Re-run ritual`).
_Avoid_: "Day cut" in user-facing copy.

### Timeblock

Scheduling a Task onto a specific time slot on the calendar by assigning a timed
`Do Date`, rather than creating a separate Calendar Event. The Task remains the
single source of truth (leaving its `Due Date` deadline untouched) and appears on
the calendar grid for that time window.
_Avoid_: converting a task to an event, linked event.

### Grid / Bento view _(rejected)_

A previously evaluated and permanently rejected masonry layout for tasks. Tasks
are homogeneous text records lacking variable aspect-ratio media; masonry grids
destroy baseline scannability and provide no semantic drag targets. The only
supported task layouts are **List** (`Shift+1`) and **Board** (`Shift+2`).

---

## Tasks vs Habits (Orthogonality & Anti-Encroachment)

### Task vs Habit

Tasks and Habits are fundamentally orthogonal. Scheduling a task for a
specific day (assigning a `do_date`) is purely operational timeboxing and does
not encroach on Habits:

- **Lifecycle**: A Task terminates permanently upon completion (`pending` → `completed`).
  A Habit is an infinite routine of continuous daily practice that never "finishes".
- **Dates**: A Task has a `Do Date` (when to work on it), `Due Date` (deadline), or
  is unscheduled. A Habit has an `Entry` (daily log) evaluated against a `Frequency` (N in D days).
- **Evaluation**: A Task is binary state with no adherence history. A Habit tracks
  `Streak` and `Score` over time.
- **Lapsed state**: An uncompleted task rolls over as overdue debt or operational
  rescheduling; a missed habit day seals as `Unknown` / `Not done` and decays score without rollover.
- **Day UX**: Completed tasks diminish or clear to remove clutter; completed habits
  remain visible in place as satisfied rings / checkmarks.

**Anti-encroachment rules**:

1. A task tracking streaks, adherence rates, or cadence strength is masquerading as a Habit.
   Recurring tasks (`Series`) spawn discrete terminating occurrences upon completion; `Insights`
   on a task shows only completion logs and focus duration, never streaks or decay scores.
2. A habit treated as a disposable item that disappears upon completion is masquerading as a Task.
3. Day surfaces (Today view, Today Bar, Focus Picker) present Tasks and Habits in distinct
   modules, never as a merged homogeneous checklist.
4. Schema and types maintain zero bleed: no hybrid rows. Cross-domain conversion is _(deferred)_.

_Avoid_: habit task, daily routine task, task streak, due habit, habit deadline.

---

## Analytics

### Stats

The **app-wide** analytics surface at `/stats`: everything aggregated across all
habits, tasks, and focus — period selector, breakdowns, time-of-day heatmap,
per-habit Score comparison. Global scope only.

### Insights

The **single-item** analytics surface, reached via the **Edit / Insights** toggle
inside one Habit's or one recurring Task's edit sheet. Scoped to exactly one item.
A Task has Insights only when it belongs to a Series. "Habit stats" is a misnomer —
that surface is **Habit Insights**; `Stats` always means the global page.
_Avoid_: "stats" for a per-item view.

### Backup vs Stats export vs Third-party migration

Three distinct things that say "export" or "import":

- **Backup** — full portability for structured productivity data (Tasks,
  Projects, Habits, Entries, Focus logs, Calendar Events, Settings): the
  complete dataset as a ZIP (JSON + ICS), round-trips with Import across
  **Guest**, **Kagelin Cloud**, and **Self-Hosted**. **One artifact, however it
  travels.** The file a **WebDAV backup** leaves on the user's own server is the
  same ZIP the Export button produces — pull it off that server, hand it to
  Import, and it restores. A second, WebDAV-only format would make the escape
  hatch a dead end, since the file would only be readable by the button that
  wrote it. A user's **Vault** (Markdown notes and attachments) is exported and
  imported separately as its own Vault ZIP rather than embedded inside the
  structured Backup JSON.
- **Stats export** — a read-only analytics extract (CSV daily rollup / JSON stats
  payload), scoped to the current period or one item's Insights. Not a backup;
  does not round-trip.
- **Third-party migration** — domain-scoped data exchange with external apps
  (Loop Habit Tracker `.db`/CSV ZIP, Todoist backup ZIP/CSV, Calendar `.ics`).
  Unlike Backup, migrations conform to external foreign schemas and cover only
  one domain (tasks only, habits only, or calendar events only).
  _Avoid_: calling third-party app exports or imports "Backup" or "Restore".

### Telemetry (vs Stats / Insights)

Anonymous, opt-in product analytics sent to Kagelin Cloud (`/api/telemetry`)
to measure aggregate app health, adoption, and feature engagement (PWA install
ratio, timer completion, habit consistency, signups). Strictly zero PII (no
titles, notes, emails, or IP addresses stored), using an unlinked client-generated
device ID. Disabled completely on **Self-Hosted** instances.
_Avoid_: conflating "Telemetry" (operator-facing app health) with "Stats"
(user-facing personal productivity analytics).

---

## Notifications (disambiguated)

"Notification" is overloaded across three unrelated mechanisms and must always be
qualified. They differ in who renders them and whether they survive the app being
closed.

### Toast

An in-app message rendered by Kagelin itself, at the bottom of the viewport. Exists
only while the page is open and dies with it. Every Toast is **one line of text plus
at most one action** — a Toast never carries both a secondary description line and an
action button, and only one Toast is on screen at a time. Used for confirmations,
errors, and undo affordances.
_Avoid_: calling a Toast a "notification" — it never reaches the OS.

### Local notification

An OS-level notification raised by the running page for something that just happened
in this same process (e.g. a focus session completing while the tab is backgrounded).
Reaches the system tray, but requires the app to still be running.

### Push notification

A notification delivered from the instance's server — **Kagelin Cloud** or the
user's **Self-Hosted** server — while the app is closed. Delivered through the
browser's service worker (**Web Push**) on Cloud and Self-Hosted, and
optionally also through a configured **Push target** on Self-Hosted.
"Notification settings" in the UI means **Push notification settings**
specifically and governs neither Toasts nor Local notifications.

### Push target

An external delivery endpoint configured by a **Self-Hosted** user (`ntfy` or a
generic webhook) that receives the same server-scheduled **Push notifications**
(reminders, briefings, timer alerts) as Web Push. Fans out alongside any active
Web Push subscriptions and works even with zero Web Push subscriptions (such as
over plain HTTP on a local network or on iOS without an installed PWA).
Credentials belong to the instance and are excluded from portable **Backups**.

### Habit reminder

The **Push notification** a **Habit** sends at its own set time — a
`reminder_time` (`HH:mm`, in the Account's timezone) and a `reminder_days`
weekday mask, both round-tripped from uhabits. Distinct from the daily
**briefing**, which is one digest for the whole account, not one per Habit.

A Habit's reminder days are **not** its **Frequency**. `reminder_days` says which
weekdays the user is willing to be reminded; Frequency says how often the Habit
is meant to be done. A reminder fires only when **both** allow it: it is a
reminder day, **and** the Habit's current window is **not yet satisfied** — fewer
than N Done days in the last D days (Skipped and Unknown days count for nothing).
So a haircut done yesterday stays quiet for 50 days; a skipped or unlogged day
is reminded again on the next reminder day. _Avoid_: "habit notification";
_avoid_: calling the reminder days a schedule the Habit is "due" on — a Habit is
not due.

A reminder is suppressed when the Habit is archived or already has an **Entry**
for that day, in any **Entry state**. A **Locked** account still receives it,
saying only that a habit is scheduled, never which.

A reminder is always dismissible; a Habit has at most one reminder showing, and
a newer one replaces it. Where the platform supports it, a reminder offers
actions that record that day's Entry state without opening the app: **Done** and
**Skip** for a Boolean Habit, **Skip** only for a Measurable Habit (Done needs a
quantity), and none while **Locked** (the reminder cannot say which Habit it is).
Elsewhere (iOS), tapping it opens that Habit. There is no "Not done" action —
only an import writes an explicit Not done.

A reminder fires only if it can be delivered within 10 minutes of its `HH:mm`.
On the day a timezone springs forward an hour of local time never happens, so a
reminder set inside it is skipped rather than delivered late — see
[ADR 0018](docs/adr/0018-reminders-skip-nonexistent-local-times.md).

### Event reminder

The **Push notification** a calendar event sends a set time before it starts.
Only an event the user gave a reminder has one; a remote provider's own alarms
are not reminders. Distinct from **Habit reminder** (a time of day on a Habit)
and from the daily **briefing**. _Avoid_: "event notification".

### Snooze

An action on a task's due-date or do-date **Push notification**, or an
**Event reminder**, that re-sends that same reminder after a fixed interval. It
postpones the reminder only — the task's due and do dates and the event's start
are untouched, and it can be snoozed again. A timed event's re-sent reminder
states the time left at the moment it is sent. A snoozed reminder is dropped if
its task is done or deleted, or its event is deleted or has started (an all-day
event: when its day ends), or if the item's dates or name change. Snooze does
nothing if that kind of reminder is switched off in Push notification settings
when it is tapped. Like other actions, it is offered only where the platform supports it and
the account is not **Locked**. _Avoid_: "reschedule" — that changes the item's own
dates.

### Briefing

The one **Push notification** per Account that summarises a day, sent at a fixed
local hour: the **Morning Brief** at 08:00 and the **Evening Plan** at 18:00, in the
Account's timezone. Distinct from a **Habit reminder**, which is one per Habit.

The Morning Brief counts what today holds — Tasks with a do date today, overdue
Tasks, Tasks due today, today's Events, and Habits still pending under the same
"window not yet satisfied" rule as a Habit reminder — and names a single **next-up
item**: the next Event that has not started, else the highest-priority Task for
today. The Evening Plan looks back (what was finished today) and ahead (the first
Event, else the highest-priority Task, tomorrow). A Briefing is skipped only when
every count is zero, and is read-only: it carries no actions and opens Home.

A Task is **overdue** when it is not done and its do date — or its due date, if it
has no do date — is before the start of today, the same rule Home's Overdue group
uses. A Habit is **pending** when it is not archived, has no **Entry** today in any
**Entry state** (a Skipped Habit is a decision, not pending), and its window is not
yet satisfied; its `reminder_days` and `reminder_time` play no part, since the Brief
describes the day, not a reminder. Events recurring from a local rule are not
expanded into occurrences, here or in the calendar.

A **Locked** Account, or a device without the content key, still receives the
counts but not the next-up name — counts come from readable metadata, names do not.
_Avoid_: "digest" and "summary" for the Briefing.

### Backup reminder

The periodic nudge to a **Guest** to export a Backup, because Guest data exists only
on that device. It is a **Toast**, not a notification of any kind, and is unrelated
to the push permission flow. Its **cadence** is how often the user may be nudged —
not merely how stale a Backup must be before nudging becomes eligible. Registered
and Premium users have no Backup reminder; their data is cloud-persisted.
_Avoid_: "backup notification"; _avoid_: "biweekly", which ambiguously means both
twice a week and every two weeks.

---

## Installation

### Installed

Kagelin launched from the Home Screen or app launcher rather than a browser tab.
A property of **one device**, not of an Account — the same person is Installed on
their phone and not on their laptop, and the server never knows either way. It
confers no entitlement and belongs to no Tier: a Guest can be Installed and a
Premium user need not be.

Load-bearing asymmetry: on iOS, **push notifications require Installed** — the
capability is absent from a browser tab and appears only once the app is on the
Home Screen. On Android it is a convenience, not a prerequisite.
_Avoid_: "the PWA" as a noun for this state; _avoid_: "app mode".

### Standalone

The display mode a browser reports when the app is **Installed** — the signal by
which Kagelin recognises the state. Not a synonym for Installed: Standalone is
how we can tell, Installed is what is true.

### Add to Home Screen

The user-facing name for becoming **Installed** on iOS, matching Apple's own
share-sheet wording. Android's equivalent is **Install**. These are the only two
phrasings used in the UI — the platform's own word, never a third invented one.

---

## Calendar views

### Week

Sunday–Saturday, always 7 days. One concept at every viewport size — what
changes on narrow viewports is how much of it is on screen at once (see Day
window below), never the span itself.

### Day window

The contiguous run of days visible at once within a Week: all 7 on desktop,
3–6 on narrow viewports (derived from available width, clamped to that
range). Scrolling moves the window; it does not change the Week. Not to be
confused with the rolling view below, which isn't bounded by the Week at all.

### Rolling view (3-Day / 4-Day)

The `3day`/`4day` calendar views: a today-anchored span that starts at
`currentDate` and pages by its own day count, crossing Week boundaries
freely. Unlike the Day window, it has no notion of a Week to clamp against —
the two can show different dates for the same day count near a Week
boundary; that divergence is intentional, not a bug (see ADR 0009).

`3day` (mobile) derives its day count from available width using the same
geometry as the Day window, so the two agree at every width where both can
appear. `4day` (desktop) stays a fixed count of 4. The `3-Day` label and the
`3day` view id don't change when the derived count is more than three —
three is the floor it guarantees, not a promise of exactly three. See ADR
0010 for the one width where this disagrees with the desktop breakpoint.

### Window scroll vs. Week paging

Two distinct things a horizontal gesture can do, and only one at a time:

- **Window scroll** — moves the Day window within the current Week.
- **Week paging** — replaces the Week entirely (advances/retreats it).

Paging only fires when the Day window was already parked at a Week boundary
when the gesture began — never mid-week. Conflating the two (letting any
horizontal drag both scroll the window and page the week) is the bug that got
mobile Week view removed in `51df6af`; see that commit and issue #24 before
changing the traversal mechanic.

### Bridge

The mobile Week view's implementation detail for Week paging: a temporary
14-day strip (the outgoing Week plus the paged-to Week) rendered only while a
swipe-triggered page is smooth-scrolling across the boundary, so the scroller
has real content to glide over instead of a hard cut. Collapses back to a
normal 7-day Week once the scroll settles. Not a user-facing concept — see
`MobileWeekGrid.tsx`.

---

## Navigation

### Cold open

The app starting directly at a non-root route with no history behind it — a
notification click, a PWA shortcut, a shared URL. Distinct from in-app
navigation, where the previous route is already on the history stack.
_Avoid_: cold start, deep link.

### Back anchor

The synthetic `/` history entry placed beneath a cold-opened route, so that in-app
back navigation has an in-app destination instead of exiting the PWA. Exists only
on cold open, and only for routes that are in-app destinations — an auth boundary
like `/login` is not one, and is never anchored.
_Avoid_: back trap, deep-link trap.

### Settled (back anchor)

The point at which the anchor is no longer in flight — either it is in place, or
the bounce that would have created it was interrupted. Back navigation waits for
settled, never for success, so a lost anchor degrades back rather than disabling it.

### Bounce

The two-step navigation that installs a back anchor: `replace("/")`, then
`push(<target>)`. The `/` render is real, not a repaint artifact, so a bounce is
visible — a beat of the tasks page before the target appears. Routes that cannot
afford that flicker are unanchored instead.
_Avoid_: redirect, double navigation.

### Unanchored route

A route that skips the bounce entirely — for one of two unrelated reasons, which
is worth keeping straight. For auth boundaries (`/login`, `/signup`, …) and
OAuth-connect returns, an anchor is impossible or pointless: the route redirects
away, or history already has entries, so skipping costs nothing. For admin routes
an anchor is possible and wanted, and is given up anyway to avoid showing the
bounce's `/` render as a flash — so those, and only those, exit the app on back.
_Avoid_: standalone route, bare route (both name **shell rendering**, a separate
concern that happens to cover the same paths).

### Pending bounce marker

A `sessionStorage` record of a bounce that started but never landed. A target that
404s cannot soft-navigate, so the return `push()` reloads the document and remounts
the shell — resetting the in-memory guard and re-arming the bounce forever. The
marker outlives that reload, so a second attempt at the same target stands down.
Without it, any URL that 404s looped at roughly two full page loads per second
until the tab was closed.

## Calendar connection

### Connect Calendar (vs. login identity)

Connecting a calendar or CalDAV task list is **separate** from login/auth
identity. For Google and Microsoft, it is a distinct OAuth consent with calendar
scopes; for CalDAV, it uses the user's server URL and credentials (typically an
App-Specific Password) stored server-side.

### Primary calendar / write target

Of the calendars discovered on a connected account, exactly one is the **write
target** — the calendar Kagelin-authored events are pushed to. It defaults to the
account's primary calendar. All other discovered calendars are read-only (pull)
display.

### Bound Project

A Kagelin **Project** paired one-to-one with a remote CalDAV task list (`VTODO`
collection). Tasks inside a Bound Project sync two-way with that remote list.
**Steps** stay local to Kagelin rather than syncing to the remote list, and
remote recurring tasks are shown read-only rather than being converted into a
**Series**. Moving a task out of a Bound Project removes it from the remote list.
_Avoid_: "synced folder", "CalDAV project".

### Unlink (Bound Project)

Detaching a **Bound Project** from its remote CalDAV task list without deleting
either the local Kagelin tasks or the remote items. Distinct from deleting a
Bound Project, which explicitly asks whether to unlink first or also delete the
remote tasks.
_Avoid_: "disconnect" or "delete list" when only removing the sync pairing.

### Tombstone

A locally-deleted synced event, or a synced task that was deleted or moved out of
its **Bound Project**, whose removal has not yet been pushed to the remote
provider. Retained only until the remote deletion succeeds, then cleared.

### kansoId

Kagelin's own event `id` (UUID), stamped into the remote event at create time via
a provider-specific extended property (Google: `extendedProperties.private.kansoId`;
MS Graph: `singleValueExtendedProperties`). Returned on read so that a subsequent
pull can recognise a just-created event and adopt its `remote_id` / `etag` without
inserting a duplicate. Distinct from `remote_id` (the provider's own event
identifier) and from `id` (the local DB primary key, which happens to be the same
value).

---

## Notes

### Vault

The user's local-first collection of Markdown files and attached assets (`Daily
Notes`, `Periodic Notes`, standalone `Notes`, and `assets/`). On **Guest** and
**Registered (free)** accounts, the Vault lives strictly on the user's device
(user-owned folder on native shells and supported desktop browsers, or
browser-managed local file storage elsewhere) and never consumes Kagelin Cloud
storage. On **Self-Hosted**, the Vault lives directly on the owner's `/data`
volume. On **Premium**, the Vault can opt into **Cloud Vault Sync**.
_Avoid_: calling the Vault a "notebook" or "database"; _avoid_: implying strict
external Obsidian compatibility (the Vault is Obsidian-_style_ in layout and
feel, not an Obsidian plugin).

### Daily Note

A date-anchored Markdown page (`YYYY-MM-DD`) in the **Vault** representing one
calendar day's reflection and notes. Untouched days write no file. Every Daily
Note pairs with a read-only **Day Ledger** for that date and can be opened from
the Today Bar, **Close the Day**, `/calendar`, or `/notes`.
_Avoid_: "journal entry" as a separate entity disconnected from Notes.

### Periodic Note

A calendar-period Markdown rollup (`Weekly` or `Monthly`) in the **Vault**
paired with a deterministic, read-only **Day Ledger** aggregated over that
period.

### Note

A standalone, non-date-anchored Markdown page in the **Vault** (e.g. project
docs, meeting notes, evergreen ideas). Notes can link to other Notes and
reference Tasks, Habits, Projects, or Events to surface backlinks in their
inspectors.

### Day Ledger

The read-only, deterministic (zero-AI) summary of a day or period projected
client-side alongside a **Daily Note** or **Periodic Note** — showing completed
Tasks, **Log a Win** items, **Postponements**, Habit **Entries** (done, skipped,
and notes), Calendar Events / **Meeting load**, and Focus time. Like a **Habit
Block** (ADR 0032), a Day Ledger is derived purely from existing records and
never creates duplicate rows.
_Avoid_: "daily summary" or "AI recap".

### Cloud Vault Sync

End-to-end encrypted cross-device synchronization of a user's **Vault**
(Markdown files and `assets/`) on **Kagelin Cloud**. A **Premium** capability
(not yet built) because long-form notes and binary attachments carry ongoing
storage and egress cost. Uses optimistic concurrency with visible **Conflict
copies** rather than server-side merging or CRDTs.
_Avoid_: "note backup" (exporting a Vault ZIP is backup; Cloud Vault Sync is
cross-device convergence).
