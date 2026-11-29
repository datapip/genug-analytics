# Changelog

What changed for someone running Genug, newest first. Not a commit log
— `git log` is that, and it is better at it.

While the version starts with `0.`, breaking changes are expected and
are marked **Breaking**. See [docs/releasing.md](docs/releasing.md) for
how a version is cut.

## 0.14.0 — 2026-11-29

**Breaking**

- **Requests from HTTP libraries and command-line tools are now dropped
  as bots.** A request whose User-Agent names `curl`, `wget`, `python-`,
  `Go-http-client`, `okhttp`, `axios`, `node-fetch` or `Java/` is
  counted in `get_bot_activity` and not stored, with the same `204` a
  stored event gets, so nothing tells the sender. If a native app or a
  server of yours posts to `/events` itself, give it its own
  User-Agent before you upgrade, or every event it sends is lost
  without an error.

**Changed**

- **More bots are kept out of your traffic.** Events from a browser a
  program drives (Puppeteer, Playwright, Selenium) are counted as bots,
  even when the program fakes a normal User-Agent: the client script
  now sends a mark when `navigator.webdriver` is set. Page-speed
  testers (Lighthouse and so PageSpeed Insights, GTmetrix, WebPageTest)
  and any headless browser are caught by their User-Agent. Each of
  these used to count as a visit. Your traffic numbers may drop a
  little after the upgrade, and `get_bot_activity` rise.
- **A page Chrome prerenders in the background sends nothing until the
  visitor opens it**, and nothing at all if they never do. Before, a
  guess from the address bar or the site's speculation rules counted as
  a page view, and `track()` calls on that page as events.
- **The script reads two more browser flags**, `navigator.webdriver`
  and `document.prerendering`, and stores neither. `docs/privacy.md`
  says so now. If your privacy notice lists what the script reads,
  add them.
- **With `READ_ONLY=true` the cockpit lists recent events again**, with
  each event's name and its time to the minute. The URL and props are
  still not sent to the browser; the table says they are hidden. If your
  privacy notice says a published cockpit shows only totals or
  aggregated statistics, or no single events, update it before you
  deploy this. On a quiet site those five rows can be most of the day's
  events, each with its minute (see `READ_ONLY` under Configuration in
  `docs/deploying.md`).
- **The cockpit's top pages and top referrers cards are titled "Top 5
  pages" and "Top 5 referrers"**, so the titles say the lists are cut
  off.
- **The cockpit's Devices card is a ring chart**, second after Top 5
  pages: each device type's share of sessions, the total in the
  middle, and a legend with each type's share and count.

**Fixed**

- **Dependencies updated** to clear the published advisories, among
  them `body-parser`, which reads every request to `/events`, `zod`,
  the MCP SDK and `proxy-addr` (rated critical, but only for a trusted
  address range; `TRUST_PROXY` is a hop count, so Genug was not
  exposed). Nothing to change on your side; pull the new image.

**Added**

- **New MCP tool `get_traffic_channels`**: sessions by kind of source
  (direct, search, social, AI assistant, email, other), always all six,
  with a total. The agent can now answer "how much of my traffic comes
  from AI assistants or search" without adding up the top referrers and
  missing the long tail. The host list is built in and updated with
  releases. Each update also applies to past data, because the channel
  is worked out when read and never stored. Traffic from AI assistants
  is a lower bound: apps that send no referrer show up as direct.
- **Segments take a `channel` condition** with the same six channels,
  so any tool can be narrowed to, say, visitors from AI assistants:
  "how far do they get in the checkout funnel" is one call to
  `get_steps_funnel`. A session is in the same channel here as in
  `get_traffic_channels`, and a mistyped channel name is refused with
  the valid ones listed.
- **New MCP tool `get_time_on_page`**: the median time per page,
  measured as the gap to the visitor's next page view in the same
  visit. The client and the stored data don't change, so it works on
  your existing data. The last page of every visit has no next page
  view, so it has no time: one-page visits are not in the median at
  all, and each row says how many of its views were timed. A tab left
  open in the background counts as time on the page. The agent is told
  not to report it as reading or engaged time.
- **The cockpit shows a Top 5 countries card** when `COUNTRY_LOOKUP=true`:
  the top five countries by sessions, the same numbers
  `get_top_countries` returns. Sessions stored before the lookup was
  turned on are counted on a separate line, not as a country. With the
  lookup off the card isn't shown, and the page looks as before.

## 0.13.0 — 2026-10-18

**Breaking**

- **The `genug_vid` cookie now lasts 13 months from the last time
  consent was confirmed, not from the last visit.** Only an event sent
  with `consent: true`, or `setConsent(true)`, sets it again. Before,
  every visit extended it, including visits where the page said nothing
  about consent. Two things to do when you upgrade:
  - **If your consent banner only reports the click**, pass the stored
    choice as `consent: true` on every page load
    (`docs/client.md`). Otherwise a returning visitor who
    consented once gets a new id 13 months after that click, and counts
    as new from then on.
  - **Update your privacy notice** if it says the cookie lasts 13 months
    from the last visit. The template in
    `docs/privacy.md` now says "13 months after your
    consent was last confirmed".

  Cookies set before the upgrade keep the expiry they already have.

**Changed**

- **The visitor hash now includes the site**, so one person on two
  sites of one installation is two visitors, never linked across them
  without consent. Give each site its own collector hostname so the
  consent cookie isn't shared either. If two subdomain sites share one
  collector hostname today, split it.
  Every consentless visitor id changes once on upgrade: a visitor seen
  both before and after it that day counts twice. A visitor moving to
  another site also starts a new session. If your privacy notice
  follows the template, add "the address of this website" to how
  visits are told apart and to the consent paragraph (`docs/privacy.md`).
- **`/events` refuses an event whose page is not on a site
  `ALLOWED_ORIGIN` lists**, counted as rejected (`invalid_envelope`).
  Browsers could already only send from those origins, so this only
  stops hand-made requests planting other sites. If your pages are on
  the collector's own origin, add it to `ALLOWED_ORIGIN` before
  upgrading. An `ALLOWED_ORIGIN` entry that is not an origin, such as
  `example.com` without `https://`, now stops the server at startup.
- **The database gains a `country` column on first start**, empty
  unless the lookup is on. An older image then refuses to start on that
  database; to go back to 0.12, restore a backup taken before the
  upgrade.
- **Every cockpit browser has to sign in again once.** The key that
  signs the cockpit's session cookie used the same salt on every
  install. It now uses a random one per install, kept as
  `cockpit-session-salt` beside the database, so sign-ins survive
  restarts as before. Losing the file only means signing in again.
- **The server now sends HSTS**, telling browsers to use only HTTPS for
  its hostname for a year. It covers that hostname on every port, so
  anything else you open on it over plain http, such as a dashboard on
  `:8000`, stops loading in a browser that has visited the cockpit.
  Your site's other hostnames are not affected.
- **With less than 512 MB free on the data volume, `/events` answers
  `503` and stores nothing**, and the daily backup is skipped. Both are
  logged, and collection resumes by itself once there is room.
  `docs/operations.md` shows how to put a rate limit in
  front on Cloudflare.
- **The cockpit allows 120 requests a minute per address**, about 20
  page loads. Signed in or not.
- **`READ_ONLY=true` also hides the cockpit's list of recent events**,
  for the same reason it hides `get_recent_events`: those are raw rows,
  not totals. The read-only cockpit's data is cached for 30 seconds.
- **MCP clients are now told which tools change data.**
  `delete_visitor_data` is marked as destructive and `add_history_note`
  as writing, so a client can ask you before calling them. Every other
  tool is marked read-only.
- **If you added your own MCP tool**, a mistake in it now stops the
  server at startup, with the same message as before. Before, it
  surfaced on the first `/mcp` request or cockpit load. Settings are
  now read in one place, `server/lib/config.ts`, and the server is
  assembled in `server/app.ts`.
- **The cockpit shows when the last event arrived**, beside the time
  it was updated, and says what the chosen period counts ("7 full days
  before today: …") instead of only in a tooltip. It remembers the
  period you picked last, per browser. The traffic chart is one tab
  stop, moved through with the arrow keys, and the danger zone's
  password fields are no longer filled in by the browser.

**Fixed**

- **Erasure now overwrites the deleted rows.** Before, rows removed by
  `delete_visitor_data` could stay readable in the database file's free
  space and in its write-ahead log. Now they are overwritten in the file,
  and the log is emptied once the delete finishes. Rows deleted before
  the upgrade can still sit in free space. To clear them once, run
  (with your `DB_PATH`, and free space the size of the database):

  ```sh
  docker exec genug node -e "require('better-sqlite3')('/data/genug.db').exec('VACUUM')"
  ```

- **Event files, ground rules, business context and history are
  written whole or not at all.** A crash or a full disk mid-write could
  leave an empty file, and an empty event file stops that event being
  collected.
- **A `user:password@` part is removed from stored URLs and
  referrers.**
- **The tracking script no longer leaves its helper functions on your
  page's globals.** Only `window.genugAnalytics` remains. Before, a
  site with a function or variable of the same name could break the
  script, or be broken by it.
- **Empty cockpit panels say which period they cover.**
- **The Caddyfile in `docs/getting-started.md` now
  compresses responses**, which makes the tracking script about a third
  of its size. Add the `encode` block to your own Caddyfile if you
  installed by hand.

**Added**

- **An optional country lookup.** With `COUNTRY_LOOKUP=true`, each
  event stores the visitor's country as a two-letter code, looked up on
  your server from the shortened address in a table the image ships.
  No address is stored and no outside service is asked. It adds
  `get_top_countries` and a `country` segment. Off by default: add
  the bracketed country sentences from the template in
  `docs/privacy.md` to your privacy notice before turning it on. Rows
  stored before then have no country.
- **Several sites of one controller in one installation.** List their origins
  in `ALLOWED_ORIGIN` and ask about all of them, or about one with the
  new `host` segment on every period tool. Rows from the four page tools
  carry a `host` field, so `/` on two sites is two rows, and the MCP
  server's name and instructions say which sites the installation
  collects for. `docs/deploying.md` has the setup: a collector hostname
  per site, and an installation per controller.
- **Each release now has a GitHub Release** with its changelog section,
  so watching the repository for releases tells you about new versions.
- **`SECURITY.md`** says how to report a vulnerability
  privately, and **`CONTRIBUTING.md`** how to help.

## 0.12.0 — 2026-10-09

**Added**

- **`get_collection_health` tells the agent whether events are still
  arriving.** It compares the quiet time since the last event with the
  longest quiet stretch in the 14 days before it, for all events and for page
  views separately. A long silence is a reason to look, not proof that
  tracking broke.
- **`get_traffic_change` tells the agent whether a rise or drop is real.**
  It compares sessions and page views, and optionally one event, with
  the same span one to four weeks earlier, and answers within, above or
  below the usual range. Small counts and short history get their own
  answers instead of a percentage. Periods are limited to 31 days.
- **A weekly digest recipe** in `docs/digest.md`, and **claude.ai
  setup** in `docs/mcp.md`.

**Changed**

- `/mcp` now counts calls with the right key and without it apart: 60
  a minute per address with the key, 10 without. claude.ai and other
  hosted agents call from addresses shared with strangers, who could
  lock your connector out before. The wrong-key lockout on `/mcp` is
  gone; the keyless limit does that job.
- **A warning at startup if `MCP_API_KEY` is shorter than 32
  characters**, since the key's length now carries the protection the
  lockout gave. A key from the install script or `openssl rand -hex 32`
  is 64. If yours is shorter, replace it when you upgrade.

**Fixed**

- A restart or redeploy no longer loses up to an hour of bot counts.
- **The privacy template in `docs/privacy.md` promised too much.** If
  you copied it, check four sentences: withdrawing consent deletes the
  `genug_vid` cookie with the next page view, not at once; backups keep
  rows up to 7 days past retention; your host's server snapshots can
  copy the daily salt; and "we cannot find your data" holds only
  without consent and only for past days.
- Too many wrong danger-zone passwords now log an IPv6 address as its
  `/48`, like every other address Genug logs.

## 0.11.0 — 2026-09-30

**Breaking**

- **Set `TIMEZONE` before you upgrade, or the server will not start.**
  It takes an IANA name such as `Europe/Berlin`, `America/New_York` or
  `UTC`; `docs/deploying.md` links the full list. It is required and has no default. A fixed offset like
  `+01:00` is refused. It is not the container's `TZ`.

**Fixed**

- **Days and hours are now your own, not UTC's.** Timestamps are still
  stored in UTC. What changed is where a day or an hour begins. Before,
  a visit at 00:30 in Berlin counted on the previous day, at hour 22,
  and the cockpit's Today started at 02:00 local time. Now `TIMEZONE`
  decides this everywhere: the cockpit's charts and its Today, 7d and
  30d, the by-day, by-weekday and by-hour tools, and what a bare date
  like `2026-09-30` means when the agent asks about it. Clock changes
  are handled. A day when clocks change lasts 23 or 25 hours and shows
  as a small dip or bump. The cockpit and the tool descriptions name
  the zone.
- **The daily salt for consentless visitor ids now changes at your
  midnight.** Before, it changed at midnight UTC. A visitor active
  across that moment counted as two visitors in one of your days. The
  salt is still random, kept for one day only, and never stored after.
  The first start after the upgrade replaces the stored salt, so
  visitors active across that moment count twice once. If your own
  privacy notice or records say "midnight UTC", change them to
  midnight in your time zone.
- **Visitor counts for days before the upgrade read slightly high.**
  Those rows were stored with ids that changed at midnight UTC, and
  their days are now cut at your midnight. So a consentless visitor
  active across midnight UTC on such a day counts as two visitors in
  it. Totals, page views and events are not affected, and days after
  the upgrade are exact.
- **Automatic history notes are dated in your time zone.**
- **The traffic chart is no longer blank on Today.** Today is one day,
  and a line needs two points, so the default view drew nothing under
  cards showing traffic. Today now opens in the Hour view, and leaving
  it brings back the view you had before. A line chart also marks each
  day with a dot, so a single day still shows.

## 0.10.2 — 2026-09-29

**Changed**

- **The cockpit opens on Today, not 7d.** The period you pick is not
  remembered between visits.

## 0.10.1 — 2026-09-28

**Fixed**

- **The cockpit no longer breaks for a few hours after an upgrade
  behind a CDN.** Cloudflare, by default, lets browsers keep scripts
  for four hours but not the page, so a returning browser ran the new
  page with the old script. After 0.10.0 that showed as "HTTP 400" and
  period buttons that did nothing. Script, stylesheet and icon
  addresses now carry a version, so a new release always loads new
  files. If you are on 0.10.0 behind Cloudflare, a hard reload fixes
  it until you upgrade.
- **Cockpit responses are marked `private`**, so a CDN no longer keeps
  copies of files that need a sign-in. The data the page loads is also
  `no-store`, so it isn't left in a shared computer's browser cache.
- **The last two labels on the traffic chart no longer overlap.** In
  30d and in the Hour view, the final date or hour was printed on top
  of the one before it.

## 0.10.0 — 2026-09-28

**Breaking**

- **`/cockpit/data` takes `range`, not `days`.** Use
  `?range=today|24h|7d|30d`. A script still sending `days`, or an
  unknown `range`, now gets a 400 naming the valid values. Before, any
  unknown value quietly returned the 7-day answer. Leaving the
  parameter out still means `7d`. Only matters if you call the route
  from a script (`docs/deploying.md`); the cockpit page is updated.

**Added**

- **A Today button in the cockpit**, from midnight UTC until now. On a
  phone it reads "T" so the controls stay on one line down to 320px.

**Changed**

- **The cockpit's 7d and 30d are now complete UTC days, not rolling
  windows.** They cover the 7 or 30 days before today and leave today
  out, so the number no longer changes between two reloads on the same
  day. It can also be compared with an MCP query for the same dates.
  Expect lower numbers than before, since today's partial day is no
  longer included. Use Today or 24h for what is happening now. Hover a
  button to see which kind it is.
- **The cockpit's date line is shown in UTC and says so**, matching the
  charts under it. It used the browser's time zone.

**Fixed**

- **The cockpit no longer scrolls sideways on a 320px phone.** The
  trend chart's hidden data table for screen readers was a few pixels
  wider than the screen.
- **No stray "·" at the start of a line** when the cockpit's date line
  wraps on a phone.

## 0.9.0 — 2026-09-27

**Breaking**

- **Only the six `utm_*` query parameters are kept by default.**
  `gclid`, `fbclid`, `msclkid`, `ttclid`, `ref` and `source` are now
  stripped unless you list them. To keep the old behaviour, set
  `KEPT_QUERY_PARAMS=utm_source,utm_medium,utm_campaign,utm_term,utm_content,utm_id,gclid,fbclid,msclkid,ttclid,ref,source`.
  If you do, check that your privacy notice says so, and redo the
  balancing test in `docs/privacy.md`: a click id is a per-click
  identifier the ad platform can link to a person.

  If you let the new default apply, **don't narrow your privacy notice
  yet.** Only URLs stored from now on are filtered. Rows from before the
  upgrade keep those parameters until retention removes them (396 days
  by default), so a notice that drops them straight away says less than
  you hold. Narrow it once those rows have aged out. An Art. 30 record
  usually lists kinds of data rather than parameter names, and may need
  no change at all.

- **The built-in `outbound_link_click` and `file_download` descriptions
  are corrected** for the new default. Your events directory is never
  re-seeded, so an existing deployment keeps the old wording (which
  names `gclid` as kept) until you edit those two files or use Reset
  events.

**Added**

- **`KEPT_QUERY_PARAMS` and `KEPT_HASH_VALUES`** choose which query
  parameters and `#fragments` survive on stored URLs — comma-separated
  exact values, or `*` for all of them. The server writes the lists into
  `client.js`, so the browser and the server filter with the same ones.
  See `docs/deploying.md`.
- **The MCP server now sends `instructions` at initialize**, pointing
  the agent at the deployment-context resource (or the
  `get_deployment_context` tool, for clients that don't surface
  resources) before it answers anything. Previously that context was
  only ever read if the agent chose to look; this is the one channel
  the protocol delivers before any tool call, for clients that honor it.

**Changed**

- **`get_recent_events` answers are capped at 64,000 characters.** At
  `limit: 100`, rows near the 16KB request-body limit could add up to
  ~1.6MB, more than any model's context holds. Past the cap, the newest
  rows that fit come back, and a second text block tells the agent how
  many were dropped. 100 ordinary rows still fit.

**Fixed**

- **The cockpit's dates are pinned to `en-GB`**, regardless of the
  browser's own locale. Before, date formatting followed whichever
  language the browser was set to, which could mix formats with the
  cockpit's own English text. This includes the history notes in
  the Deployment context card, which had been left rendering raw `YYYY-MM-DD` strings. The
  two native `<input type="date">` pickers still follow the OS locale —
  browsers give no way to override that.
- **A stored `url` or `referrer` can no longer exceed the 2,048-character
  cap.** The cap was checked before query parameters were stripped, and
  stripping re-encodes the URL, so a crafted request to `/events` could
  get about three times that much text stored and read back to the
  agent. Such a request is now rejected as `invalid_envelope` and shows
  up with the other rejected events. Real browser URLs aren't affected.
- **`KEPT_HASH_VALUES` entries with non-ASCII characters now match.**
  `über` never matched `#über`, because the browser percent-encodes the
  fragment. An entry can be written plain or already encoded.

**Docs**

- `docs/mcp.md` has a VS Code config snippet.
- `docs/operations.md` explains exporting your data out of the SQLite
  file directly — there was never an export API, but nothing said so.

## 0.8.0 — 2026-09-24

**Breaking**

- **`RETENTION_DAYS` now defaults to 396 days (13 months), not 425.**
  425 days is about 14 months, while the docs said 13. If you never set
  `RETENTION_DAYS`, the next start deletes events between 396 and 425
  days old. Set `RETENTION_DAYS=425` first to keep them.

**Changed**

- **The daily salt is random and kept only for its day.** It used to be
  derived from `SALT_SECRET`, so whoever held that secret could rebuild
  any past day's visitor IDs from a known address and User-Agent. Now
  the salt is replaced at midnight UTC and the old one is gone. It sits
  in `daily-salt.json` beside the database, so a restart keeps it; the
  backup never copies it. `SALT_SECRET` is no longer read; remove it
  and destroy it, since it still rebuilds IDs made before the upgrade.
  Upgrading starts a new salt, so visitors seen earlier that day get a
  new ID, as if the day had turned.

**Fixed**

- **Anyone could sign the owner out of the cockpit.** The logout route
  needs no session, and any request to it signed out every browser. A
  loop of requests locked the owner out. Now only a signed-in cockpit
  can sign everyone out; any other request just clears its own cookie.
- **Clicked links and downloads kept their full query string.**
  `target_url` and `file_url` are now filtered like the page URL: only
  campaign parameters survive and the `#fragment` is dropped. A token
  or `?email=` in a link no longer reaches the database. Rows stored
  before this update are unchanged. The built-in event descriptions say
  so; a deployment keeps its own copies in `EVENTS_PATH`, so update
  them there if you want the agent to read the new wording.
- **`get_consent_breakdown` and `get_new_vs_returning_visitors` ignored
  a segment.** They now accept one, like every other period tool.
  Before, a segmented question got whole-site numbers. The server now
  refuses to start if a period tool lacks a segment.
- `get_new_vs_returning_visitors` no longer reads every stored visitor
  on each call, so it stays fast as history grows.
- A segment on an event (`"sessions that ordered"`) no longer reads
  every stored row of that event. It now starts from the period's
  sessions, so it stays fast as history grows.
- **The danger-zone password boxes had no attempt limit.** Someone with
  a stolen session cookie could guess the cockpit password there as
  fast as they liked. Wrong guesses now count toward the sign-in
  lockout, and five in a row sign every session out.
- **An event file named `__proto__`, `constructor` or `prototype`**
  was accepted but never worked. `__proto__.json` replaced the
  registry's prototype, so the event silently did not exist. The
  loader and the cockpit forms now refuse these names.
- **The Docker build context could carry local data into the image.**
  `.dockerignore` now leaves out `backups`, `.claude`,
  `CLAUDE.local.md` and `.playwright-mcp`. The deploy guide now says to
  `chmod 700` a bind-mounted data directory.
- **`referrer` accepted any text.** It must now be empty or an `http`,
  `https` or `android-app` URL. Anything else is rejected with a `400`
  and shows up in the rejected events, like a bad `url`.

## 0.7.0 — 2026-09-22

**Added**

- A new `get_deployment_context` MCP tool returns the same ground
  rules, business context and history as the existing
  `genug://deployment-context` resource. Some MCP clients (reported:
  Claude.ai's connector UI) only ever call tools, never
  `resources/read`, so an agent on one of those clients previously had
  no way to see this text at all. The resource is unchanged and still
  registered.
- The server checks once at startup and once a day whether a newer
  version has been tagged (one unauthenticated GET to GitHub's tags API, no
  data about your deployment sent) and the cockpit shows a "new
  version available" pill next to the version number when one has.
  Fails silently with no outbound network access. Set
  `UPDATE_CHECK=false` to opt out — see the `UPDATE_CHECK` row in
  [docs/deploying.md](docs/deploying.md).

**Fixed**

- Two cockpit spacing bugs: the "Ground rules" / "About this site" /
  "History" headings in the Deployment context card, and the read-only
  note in the MCP tools card, sat flush against whatever preceded them
  with no gap.

## 0.6.0 — 2026-09-20

**Added**

- The cockpit can now edit ground rules and add business context
  ("About this site") for the AI agent, and add dated history notes —
  completing the deployment-context feature. Both prose fields are
  capped at 32KB and show a live byte counter; history notes stay
  append-only from the cockpit (editing or removing one is still a
  file edit on the volume). All three writes are disabled under
  `READ_ONLY`, but ground rules and business context stay readable
  even then.

**Changed**

- On a deployment that isn't `READ_ONLY`, holding just
  `COCKPIT_PASSWORD` is now enough to read ground rules and the full
  history log through the cockpit — previously that needed
  `MCP_API_KEY` or shell access to the volume. If you've handed the
  cockpit password to someone without the MCP key, they can now read
  (and, unless `READ_ONLY`, write) what your AI agent is told. See the
  `COCKPIT_PASSWORD` row in [docs/deploying.md](docs/deploying.md).
- `READ_ONLY=true` now also unregisters `get_recent_events`, the one
  MCP tool that returns raw event rows (URLs, props, referrer) instead
  of an aggregate. It writes nothing, so this wasn't covered by the
  existing "closes every write" behaviour — but a deployment whose key
  is meant to be public, which is what `READ_ONLY` is for, shouldn't
  hand out raw visitor rows through it either. If you rely on this
  tool from a `READ_ONLY` deployment, it's gone; every other
  diagnostic tool (`get_schema_errors`, `get_bot_activity`, etc.) is
  unaffected.

**Fixed**

- Saving ground rules or business context text right at the 32KB cap
  could push the request body past the router's old 64KB limit once
  JSON-escaping was counted, surfacing a raw parser error instead of
  the friendly one. Both routes now get 128KB of body headroom.

## 0.5.0 — 2026-09-19

**Breaking**

- **`RETENTION_DAYS` now defaults to 425 days (~13 months) instead of
  forever.** If you're running a deployment where `RETENTION_DAYS` has
  never been set, upgrading to this version starts pruning events older
  than 425 days on the very next startup — with no undo. **Before you
  upgrade**, decide: if you want to keep everything, set
  `RETENTION_DAYS=-1` first — that is now the explicit way to say
  "forever," since omitting the setting no longer means that. If 425
  days (or some other period) is fine, no action needed; the server
  logs which case applied at every startup where the value is unset, so
  `docker logs` after upgrading tells you what happened either way.
  Why: an unset retention period is a standing GDPR compliance gap for
  every deployment that never configures it, which is most of them —
  see [docs/decisions.md](docs/decisions.md) under "Data lifecycle" for
  the full reasoning, including why this reverses an earlier decision
  on record.

**Added**

- A tab icon for the cockpit and its sign-in page.

**Changed**

- Four small cleanups from a code-review pass, no behavior change:
  the cockpit's CSRF-header check was duplicated across three routes,
  now one shared check; two validation-message strings and the
  New-event/Add-prop schemas were each duplicated, now defined once;
  and the cockpit's four write handlers (save, add a prop, delete,
  create) shared a hand-copied ~20-line submit sequence, now a single
  helper each calls with a few lines of its own.
- The cockpit's light theme is dimmed a step — page and card
  backgrounds were close enough to pure white (`#fcfcfd`/`#ffffff`)
  that cards read as blending into the page rather than sitting on it.
  Text contrast is unaffected; dark mode is untouched.

**Fixed**

- A failed save, add-prop, delete or create in the cockpit is now
  announced to a screen reader and moves focus to the error message.
  Disabling the button (to stop a double-submit) drops focus to
  nothing, so previously an error was silent unless you were already
  looking at the right paragraph — the same failure class as a past
  fix to the delete-confirmation's focus order. Found during this
  release's review, not by lint or the test suite; confirmed live.

## 0.4.0 — 2026-09-19

**Breaking**

- The two HTML tagging attributes were renamed to say when they fire:
  `data-genug-event` → `data-genug-on-click`, and `data-genug-load` →
  `data-genug-on-load`. Nothing else changed about how either works.
  Update the attributes on your site before taking this version, or the
  tagged elements stop sending. `data-genug-props` is unchanged.
- **The cockpit signs in on a page instead of using HTTP Basic Auth.**
  Same `COCKPIT_PASSWORD`, nothing to reconfigure — but `curl -u` no
  longer reaches `/cockpit`, and any script or uptime check using it
  needs the two-step form in
  [deploying.md](docs/deploying.md#signing-in-to-the-cockpit). Your
  browser will ask for the password once more; its saved Basic Auth
  entry for this site is now unused. The session cookie is `Secure`, so
  a cockpit served over plain http on a LAN address (not `localhost`)
  will not stay signed in — the sign-in page says so when it happens.

**Added**

- **A history log.** `history.json`, beside the ground rules, holding
  dated notes about what happened to the site or its tracking — an
  outage, a campaign launch, a redesign. The agent reads them as part of
  the same document, so it can explain a change in the numbers instead
  of guessing at a cause. An entry that doesn't fit is skipped and named
  rather than dropping the file, and an empty log is reported as "nothing
  written down", never as "nothing happened". The daily backup now
  copies this folder too. You can also just tell the agent: the new
  `add_history_note` tool writes the entry for you, and says back what
  it wrote. It only adds — changing or removing an entry is still an
  edit to the file — and a `READ_ONLY` deployment doesn't register it.
- **Ground rules for the agent.** A markdown file at `ground-rules.md`
  in the new `CONTEXT_PATH` (default `/data/context`) holding
  instructions the agent reads before answering — ask instead of
  guessing, name the unit, be careful with small samples. Seeded with a
  sensible default on first start, then yours to edit or empty; edits
  apply on the next question with no restart. Served as one
  `genug://deployment-context` resource. On a `READ_ONLY` deployment
  the MCP key is public, so this text is too.
- **The cockpit writes its own history entries.** Renaming an event,
  deleting one and Reset events each add a dated line to the history
  log, marked "Recorded automatically". Those three are the only
  cockpit actions that can move your numbers — they leave already
  collected rows under a name nothing asks about any more — so when you
  ask why a chart dropped, the agent finds that cause in the same place
  it reads your own notes. Creating an event or fixing its wording
  writes nothing. Both forms ask why, optionally — what you type is
  added to the same line as "Reason given: …".
- **A Log out button in the cockpit**, which Basic Auth never had —
  and sessions that expire after 12 hours instead of lasting until the
  browser is closed. Logging out signs out every browser: there is one
  password, so there is one session, and the reason to press it is that
  a copy is somewhere it shouldn't be. Changing `COCKPIT_PASSWORD` does
  the same thing.
- An event can be flagged `"_conversion": true` to mark it as a
  business goal (a signup, a purchase, a newsletter subscribe). Any
  number of events may carry it. Reported by `list_event_types`, the
  schema-registry resource, and a cockpit badge; no query branches on
  it yet.

**Changed**

- The cockpit's new-event form now says that an event's name and
  description are what the AI agent reads to understand it, and shows a
  concrete good/bad pair.
- The README says alpha, and what that means: running in production on
  the maintainer's own site, not yet used elsewhere.
- **The cockpit is about twice as fast on a large database.** The
  queries behind it looked at every page view ever recorded to work out
  which visits belong to the week on screen; now they skip anything
  older than the period. Same numbers — at five million events the page
  went from 2.4 s to 1.2 s, and asking the agent where buyers came from
  from 3.0 s to 1.1 s. Nothing changes below a million or so events,
  where none of this was noticeable.
- **[docs/operations.md](docs/operations.md) now states measured
  capacity** instead of saying nothing: about 2,900 events a second
  collected, about 0.4 KB stored per event, and what the cockpit page
  costs as the database grows (21 ms at 100,000 events, 1.2 s at five
  million). It also answers what to rent: 2 vCPUs and 4 GB are
  comfortable with the whole stack included — measured in Docker behind
  a reverse proxy sharing those two cores, at 2,276 events a second and
  about 430 MB of RAM — and 1 GB still works, the container surviving a
  128 MB limit. Measured with `scripts/load-events.mjs`, which ships so
  you can re-run it on your own hardware.
- The recipe for adding an event covers modelling a cart: line items as
  one event each rather than a nested list, including the idempotency
  key collision that silently drops rows if you key them all on the
  order id.
- `docs/client.md` notes that a tagged non-interactive element (a
  `<div>` rather than a `<button>` or `<a>`) never fires for a
  keyboard-only visitor.
- [docs/mcp.md](docs/mcp.md) names the schema registry and
  deployment-context resources (ground rules and history) as also
  reaching the model vendor, alongside tool results, and restates the
  "don't put anything private in it" caution for history notes
  specifically — they're free text about your own business, more likely
  to carry a name than a ground rule is.

**Fixed**

- Opening the delete-event confirmation moves focus straight to the
  optional reason field, so a screen reader announced that field and
  its hint but skipped the warning paragraph above it — the one part of
  the confirmation explaining what the delete actually does. Now
  announced too.

## 0.3.0 — 2026-09-15

**Added**

- **Segments.** Every tool that takes a time period now also takes a
  `segment`, so "where did the buyers of product X come from" is one
  call rather than a tool of its own.
- **`READ_ONLY` mode**, which leaves every writing tool unregistered —
  for a deployment whose API key is public.
- A request limit on `/mcp` (60 calls a minute per address), on top of
  the existing failed-attempt lockout.
- The cockpit can add an optional prop to a live event, and delete an
  event — including a role-tagged one.
- A **Reset events** button in the cockpit's danger zone, which clears
  the events directory and re-seeds the built-ins.
- A getting-started page, and the README split into topic guides.

**Changed**

- **Ranked results are now `{ items, groups, total }`**, and every
  count is named for its unit (`sessions`, `visitors`, `views`,
  `events`) rather than a bare `count`.
- **Referrers, devices and languages count sessions or visitors, not
  events.** Counted per event, one desktop visitor reading twenty pages
  outweighed ten phone visitors reading two — the number measured
  engagement while reading as reach.
- Session-shaped queries are scoped to sessions that _started_ in the
  period.
- The stored envelope keeps the device type and browser the User-Agent
  classified to, never the header itself.
- Self-referrals are excluded from top referrers.
- `PRAGMA synchronous = NORMAL`.
- The cockpit was reorganised into labelled sections with jump links and
  accordions, made readable on a phone, and shows the running version,
  the consent share, and what was rejected rather than only how many.

**Fixed**

- **Every abuse counter keys on a block, not a full address.** Keying on
  the whole address bounded nothing on IPv6, where one line is delegated
  a whole block — including the cockpit and `/mcp` lockouts.
- Two ways the limiter key misread an address (a `host:port` value from
  a proxy, and an IPv6 address written with an embedded dotted quad).

## 0.2.0 — 2026-09-13

**Added**

- **Events are JSON files on the volume** (`EVENTS_PATH`), one per
  event, seeded from the image the first time the directory is empty.
  Adding an event needs no rebuild and no database change.
- **Schema changes apply without a restart** — drop a file in and press
  Reload in the cockpit.
- The cockpit can create an event, edit an event's words, and rename
  one, offering to carry the stored rows across.
- **List props** (`string.list`, `number.list`), up to 50 values.
- **A real opt-out**, and orphaned-event reporting: rows whose event
  type is no longer registered still count toward totals but match no
  registry-driven query, so they are surfaced rather than left to make
  the numbers quietly wrong.
- The image is built and published to `ghcr.io/datapip/genug-analytics`
  on every `v*` tag, and a cockpit danger zone that resets the database.

**Changed**

- **The consentless visitor hash is built from a truncated address**
  (IPv4 /24, IPv6 /48), not the whole one.
- The client script sends a _role_ (`pageView`, `outboundClick`,
  `fileDownload`) for the three events it fires itself, never a literal
  name — so renaming one costs no rejected events.
- Event and prop names must be lowercase; the client folds the casing it
  sends to match.
- Comments are stripped from the shipped `client.js`.

## 0.1.0 — 2026-09-11

First tagged release: the `POST /events` collector, the MCP endpoint and
its tools, the cockpit, one SQLite file, and a `Dockerfile` to run it
all as one process. No image was published under this tag — that
arrived in 0.2.0.
