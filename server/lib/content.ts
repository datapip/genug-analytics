import type Database from "better-sqlite3";
import type { Period } from "./period.js";
import { bareHost, isSelfReferral, parseUrl, queryParam } from "./url.js";
import {
  rank,
  rankSessionsBy,
  mapRanked,
  roundTo,
  type Ranked,
} from "./aggregate.js";
import { NO_SEGMENT, type SegmentClause } from "./segment.js";
import { CHANNELS, classifyEntry, type Channel } from "./channels.js";
import { IN_SESSION_STARTED_IN_PERIOD } from "./sessionScope.js";

// Queries about pages and where visitors came from. They all count the
// page-view event, whose name is passed in rather than assumed. Used by
// mcp/content.ts.
//
// Every query takes an optional segment (lib/segment.ts): "where did
// buyers of X come from" is getTopReferrers limited to those sessions.

// A page is a path on a site. One installation may collect for several
// sites (siteHost in lib/url.ts), and "/" on two of them is two pages.
// Every row has its host, even with only one site, so rows always have
// the same fields.
interface PageKey {
  host: string;
  path: string;
}

// One string per page, used as a Map key. The host comes from siteHost
// (www removed) and never contains a newline, so splitting at the first
// newline gets host and path back, even when the path is an unparseable
// url that contains newlines.
function pageKey(url: string): string {
  const { host, path } = parseUrl(url);
  return `${bareHost(host)}\n${path}`;
}

function fromPageKey(key: string): PageKey {
  const split = key.indexOf("\n");
  return { host: key.slice(0, split), path: key.slice(split + 1) };
}

export interface TopPage extends PageKey {
  views: number;
}

// Grouped by host and path, not the full url: two URLs that differ only
// in query string or fragment (?utm_source=... or #section) are the same
// page. SQLite can't parse URLs, so SQL counts views per url and this
// code then adds them up per page. That is fast enough for the sites
// this project is for (see "Target user" in docs/decisions.md).
export function getTopPages(
  db: Database.Database,
  period: Period,
  limit: number,
  pageViewEvent: string,
  segment: SegmentClause = NO_SEGMENT,
): Ranked<TopPage> {
  const rows = db
    .prepare(
      `SELECT url, COUNT(*) AS views
       FROM events
       WHERE event = @pageViewEvent AND ts BETWEEN @from AND @to${segment.sql}
       GROUP BY url`,
    )
    .all({
      pageViewEvent,
      from: period.from,
      to: period.to,
      ...segment.params,
    }) as {
    url: string;
    views: number;
  }[];

  const viewsByPage = new Map<string, number>();
  for (const row of rows) {
    const key = pageKey(row.url);
    viewsByPage.set(key, (viewsByPage.get(key) ?? 0) + row.views);
  }

  return rank(
    [...viewsByPage.entries()].map(([key, views]) => ({
      ...fromPageKey(key),
      views,
    })),
    (row) => row.views,
    limit,
  );
}

export interface TimedPage extends PageKey {
  views: number;
  timedViews: number; // views followed by another page view in the session
  medianSeconds: number | null; // null when timedViews is 0
}

export interface TimeOnPage extends Ranked<TimedPage> {
  // The same three numbers over every page, not just the listed ones:
  // the median of all timed views, not a median of the pages' medians.
  allPages: Omit<TimedPage, keyof PageKey>;
}

// How long a page view lasted, measured as the gap to the next page view
// in the same session, as Matomo and the old Google Analytics did. The
// last page view of a session has no next one, so it is counted in
// `views` but has no time; that leaves out every one-page session. See
// "Time on page" in docs/decisions.md.
//
// Which views count is the same as getTopPages: page views with ts in
// the period, so `views` matches it for the same period and segment. The
// next page view may fall after `to` (a view at 23:59 whose successor
// came at 00:01 belongs to this period and is timed), so the window reads
// every later page view of the period's sessions, with no fixed
// lookahead: lib/session.ts ends a session after 30 minutes without any
// event, not without a page view, so a visit kept alive by clicks or
// custom events can have two page views more than 30 minutes apart.
//
// **`ts >= @from` is required.** The outer query only cuts at @to, so
// this is what keeps a view from before the period out of the result
// (a test fails without it). Since LEAD only looks forward, it costs no
// in-period view its successor, and it stops the window from reading
// each session's earlier history. The segment is about
// whole sessions (session_id IN ...), so applying it before the window
// can't take a page view out of the middle of a session.
//
// The unary + on `event` stops SQLite from reading every page view since
// @from through the (event, ts) index, which grows with all history
// after an old period. With it, SQLite uses the (session_id, ts) index
// instead: one short range per session, already in the window's order.
export function getTimeOnPage(
  db: Database.Database,
  period: Period,
  limit: number,
  pageViewEvent: string,
  segment: SegmentClause = NO_SEGMENT,
): TimeOnPage {
  const rows = db
    .prepare(
      `SELECT url, ts, next_ts
       FROM (
         SELECT url, ts,
                LEAD(ts) OVER (PARTITION BY session_id ORDER BY ts, id) AS next_ts
         FROM events
         WHERE +event = @pageViewEvent AND ts >= @from
           AND session_id IN (
             SELECT session_id FROM events
             WHERE event = @pageViewEvent AND ts BETWEEN @from AND @to
           )${segment.sql}
       )
       WHERE ts <= @to`,
    )
    .all({
      pageViewEvent,
      from: period.from,
      to: period.to,
      ...segment.params,
    }) as { url: string; ts: string; next_ts: string | null }[];

  // ts is an ISO string with milliseconds (db/events.ts), so the gap is
  // worked out here rather than with SQLite's date functions.
  const byPage = new Map<string, { views: number; gaps: number[] }>();
  const allGaps: number[] = [];
  for (const row of rows) {
    const key = pageKey(row.url);
    const page = byPage.get(key) ?? { views: 0, gaps: [] };
    page.views += 1;
    if (row.next_ts !== null) {
      const seconds = (Date.parse(row.next_ts) - Date.parse(row.ts)) / 1000;
      page.gaps.push(seconds);
      allGaps.push(seconds);
    }
    byPage.set(key, page);
  }

  const ranked = rank(
    [...byPage.entries()].map(([key, { views, gaps }]) => ({
      ...fromPageKey(key),
      views,
      timedViews: gaps.length,
      medianSeconds: median(gaps),
    })),
    (row) => row.views,
    limit,
  );
  return {
    ...ranked,
    allPages: {
      views: rows.length,
      timedViews: allGaps.length,
      medianSeconds: median(allGaps),
    },
  };
}

// The median, not the mean: one tab left open for 25 minutes would
// otherwise outweigh dozens of real reads. SQLite has no median.
function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const value =
    sorted.length % 2 === 1
      ? sorted[middle]!
      : (sorted[middle - 1]! + sorted[middle]!) / 2;
  return roundTo(value, 1);
}

interface EntryPageView {
  url: string;
  referrer: string | null;
}

// The first page view of each session that started in the period. When
// a query has MIN(ts), SQLite takes the other plain columns from the row
// with that minimum, so this returns each session's first page view and
// its referrer without a subquery. Used by the entry and referrer
// queries below.
function entryPageViews(
  db: Database.Database,
  period: Period,
  pageViewEvent: string,
  segment: SegmentClause,
): EntryPageView[] {
  return db
    .prepare(
      `SELECT url, referrer, MIN(ts) AS first_ts
       FROM events
       WHERE event = @pageViewEvent
         AND ${IN_SESSION_STARTED_IN_PERIOD}${segment.sql}
       GROUP BY session_id`,
    )
    .all({
      pageViewEvent,
      from: period.from,
      to: period.to,
      ...segment.params,
    }) as EntryPageView[];
}

export interface TopReferrer {
  host: string | null; // null = direct traffic (no referrer)
  sessions: number;
}

// Counts sessions by the referrer of their first page view, grouped by
// hostname rather than full URL; otherwise Google Search would be one row
// per search-results URL.
//
// **Counted per session, not per page view.** A visit arrives through
// one source, however many pages it then reads. Counting page views
// would make busy visits inflate their source. On a single-page app
// `document.referrer` doesn't change between routes (see "Client script
// embedding contract" in docs/decisions.md), so one visitor from Google
// who clicked through five routes would count as five.
//
// Referrals from the site itself are left out. Counting per session
// removes most of them, but not all: a session ends after 30 minutes
// without activity (lib/session.ts), so a visitor who pauses and goes on
// starts a new session whose first page view has the previous page as
// referrer. That is the same visit continuing, so it is dropped rather
// than counted as direct.
export function getTopReferrers(
  db: Database.Database,
  period: Period,
  limit: number,
  pageViewEvent: string,
  segment: SegmentClause = NO_SEGMENT,
): Ranked<TopReferrer> {
  const sessionsByHost = new Map<string | null, number>();
  for (const row of entryPageViews(db, period, pageViewEvent, segment)) {
    // The client sends "" as the referrer for direct traffic. A request
    // sent without the client script may have no referrer at all (NULL).
    // Both mean "direct" and are counted together.
    const host = row.referrer ? parseUrl(row.referrer).host || null : null;
    if (host !== null && isSelfReferral(host, parseUrl(row.url).host)) continue;
    sessionsByHost.set(host, (sessionsByHost.get(host) ?? 0) + 1);
  }

  return rank(
    [...sessionsByHost.entries()].map(([host, sessions]) => ({
      host,
      sessions,
    })),
    (row) => row.sessions,
    limit,
  );
}

export interface TrafficChannels {
  channels: { channel: Channel; sessions: number }[];
  totalSessions: number;
}

// Counts sessions by channel (lib/channels.ts), from the same first page
// views as getTopReferrers, so the two agree on which sessions there are
// and their totals match. Every channel is returned, zero-filled and in
// a fixed order: the set is small, so there is nothing to cut, and a
// missing row would leave the agent guessing whether it means zero.
export function getTrafficChannels(
  db: Database.Database,
  period: Period,
  pageViewEvent: string,
  segment: SegmentClause = NO_SEGMENT,
): TrafficChannels {
  const sessions = new Map<Channel, number>(CHANNELS.map((c) => [c, 0]));
  let totalSessions = 0;
  for (const row of entryPageViews(db, period, pageViewEvent, segment)) {
    const channel = classifyEntry(row);
    if (channel === null) continue; // a self-referral
    sessions.set(channel, sessions.get(channel)! + 1);
    totalSessions += 1;
  }
  return {
    channels: CHANNELS.map((channel) => ({
      channel,
      sessions: sessions.get(channel)!,
    })),
    totalSessions,
  };
}

export interface EntryParamValue {
  value: string;
  sessions: number;
}

// Ranks sessions by the value of one query parameter on their first page
// view, such as `utm_campaign`. Only the kept parameters are stored
// (lib/url.ts). There is no attribution model: the caller names one
// parameter. Sessions whose first page had no such parameter are left
// out, so `groups` and `total` only cover tagged sessions.
export function getTopEntryParams(
  db: Database.Database,
  param: string,
  period: Period,
  limit: number,
  pageViewEvent: string,
  segment: SegmentClause = NO_SEGMENT,
): Ranked<EntryParamValue> {
  const tagged = entryPageViews(db, period, pageViewEvent, segment)
    .map((row) => queryParam(row.url, param))
    .filter((value): value is string => value !== null);

  return mapRanked(
    rankSessionsBy(tagged, (value) => value, limit),
    ({ key, sessions }) => ({ value: key, sessions }),
  );
}

export interface EntryPage extends PageKey {
  sessions: number;
}

export function getEntryPages(
  db: Database.Database,
  period: Period,
  limit: number,
  pageViewEvent: string,
  segment: SegmentClause = NO_SEGMENT,
): Ranked<EntryPage> {
  return mapRanked(
    rankSessionsBy(
      entryPageViews(db, period, pageViewEvent, segment),
      (row) => pageKey(row.url),
      limit,
    ),
    ({ key, sessions }) => ({ ...fromPageKey(key), sessions }),
  );
}

export interface ExitPage extends PageKey {
  sessions: number;
}

// Same as getEntryPages, but for the last page view of each session.
export function getExitPages(
  db: Database.Database,
  period: Period,
  limit: number,
  pageViewEvent: string,
  segment: SegmentClause = NO_SEGMENT,
): Ranked<ExitPage> {
  const rows = db
    .prepare(
      `SELECT url, MAX(ts) AS last_ts
       FROM events
       WHERE event = @pageViewEvent
         AND ${IN_SESSION_STARTED_IN_PERIOD}${segment.sql}
       GROUP BY session_id`,
    )
    .all({
      pageViewEvent,
      from: period.from,
      to: period.to,
      ...segment.params,
    }) as {
    url: string;
  }[];

  return mapRanked(
    rankSessionsBy(rows, (row) => pageKey(row.url), limit),
    ({ key, sessions }) => ({ ...fromPageKey(key), sessions }),
  );
}

export interface BouncePage extends PageKey {
  sessions: number; // sessions that entered on this page
  bounced: number; // of those, how many viewed no other page
  bounceRate: number; // bounced / sessions, 0-1
}

// A session "bounced" when this was its only page view: the visitor left
// without viewing a second page. Grouped by each session's first page,
// like getEntryPages, with the number of page views each session had.
export function getBouncePages(
  db: Database.Database,
  period: Period,
  limit: number,
  pageViewEvent: string,
  segment: SegmentClause = NO_SEGMENT,
): Ranked<BouncePage> {
  const rows = db
    .prepare(
      `SELECT url, MIN(ts) AS first_ts, COUNT(*) AS viewEvents
       FROM events
       WHERE event = @pageViewEvent
         AND ${IN_SESSION_STARTED_IN_PERIOD}${segment.sql}
       GROUP BY session_id`,
    )
    .all({
      pageViewEvent,
      from: period.from,
      to: period.to,
      ...segment.params,
    }) as {
    url: string;
    viewEvents: number;
  }[];

  const byPage = new Map<string, { sessions: number; bounced: number }>();
  for (const row of rows) {
    const key = pageKey(row.url);
    const entry = byPage.get(key) ?? { sessions: 0, bounced: 0 };
    entry.sessions += 1;
    if (row.viewEvents === 1) entry.bounced += 1;
    byPage.set(key, entry);
  }

  // Ranked by the number of bounced sessions, not by rate: by rate, a
  // page with 1 session and 1 bounce would rank above one with 500
  // sessions and 400 bounces. The question is "which pages lose the most
  // visitors". The rate is still on each row, and it breaks ties: rank()
  // keeps the input order for equal counts, so of two pages losing the
  // same number, the one with the higher rate comes first.
  const pages = [...byPage.entries()]
    .map(([key, { sessions, bounced }]) => ({
      ...fromPageKey(key),
      sessions,
      bounced,
      bounceRate: roundTo(bounced / sessions, 4),
    }))
    .sort((a, b) => b.bounceRate - a.bounceRate);
  return rank(pages, (row) => row.bounced, limit);
}
