import { z } from "zod";
import { pageViewEventType } from "@genug/schema-registry";
import {
  getTopPages,
  getTimeOnPage,
  getTopReferrers,
  getTrafficChannels,
  getTopEntryParams,
  getEntryPages,
  getExitPages,
  getBouncePages,
} from "../lib/content.js";
import { isKeptQueryParam, describeKeptQueryParams } from "../lib/url.js";
import { droppedChannelTags } from "../lib/channels.js";
import {
  periodInput,
  segmentInput,
  withSegment,
  limitInput,
  jsonContent,
  toolError,
  rankedShape,
  SEGMENT_HINT,
  type ToolRegistrar,
  VISITOR_TEXT_CAVEAT,
} from "./shared.js";

// Tools about pages: which were viewed, and where visits started and
// ended. They all count the page-view event, which always exists (the
// registry falls back to the built-in one).

// The page tools group by site and path (lib/content.ts), so "/" on two
// sites is two rows.
const PAGE_ROW =
  'Each row is one page on one site: "host" is the site (www folded into the apex) and "path" the page on it, so the same path on two sites is two rows. Narrow to one site with the host segment.';

export const registerContentTools: ToolRegistrar = (
  server,
  db,
  { timezone },
) => {
  const period = periodInput(timezone);
  server.registerTool(
    "get_top_pages",
    {
      description: `Get the most-visited pages for a given time period, ranked by views (page-view events) descending. Query string and fragment are dropped. ${PAGE_ROW} ${rankedShape("views")} ${SEGMENT_HINT} ${VISITOR_TEXT_CAVEAT}`,
      inputSchema: {
        ...period,
        ...segmentInput,
        limit: limitInput("Max number of pages to return"),
      },
    },
    async ({ from, to, segment, limit }) => {
      return withSegment(db, segment, { from, to }, (clause) =>
        jsonContent(
          getTopPages(db, { from, to }, limit, pageViewEventType, clause),
        ),
      );
    },
  );

  server.registerTool(
    "get_time_on_page",
    {
      description: `Get how long visitors stayed on each page, as the median number of seconds from a page view to the NEXT PAGE VIEW IN THE SAME VISIT — the method Matomo and the old Google Analytics used. The last page of every visit has no next page view, so it has no time and is left out of the median (it is still counted in views). That means ONE-PAGE VISITS (BOUNCES) ARE NOT IN THE MEDIAN AT ALL, and on a site where most visits read one article the median describes a minority of views: compare timedViews with views before quoting it, and say how many views it covers. A tab left open in the background counts as time on the page, up to the 30-minute session timeout; so does time spent on another site before coming back, and a visit kept alive by other events (clicks, custom events) can show a gap longer than 30 minutes. This is NOT engaged time, active time or reading time, and must not be reported as any of those — nothing measures whether the visitor was looking. Each row carries views (page views in the period, the same count get_top_pages gives), timedViews (those followed by another page view in the visit) and medianSeconds (null when timedViews is 0). A view near the period's end is timed by its next page view even when that came after the end. Ranked by views, not by time, so a page with one long view does not top the list. Query string and fragment are dropped. ${PAGE_ROW} ${rankedShape("views")} allPages carries views, timedViews and medianSeconds over every page, not just the listed ones — use it for the site-wide figure rather than combining the rows' medians. ${SEGMENT_HINT} ${VISITOR_TEXT_CAVEAT}`,
      inputSchema: {
        ...period,
        ...segmentInput,
        limit: limitInput("Max number of pages to return"),
      },
    },
    async ({ from, to, segment, limit }) => {
      return withSegment(db, segment, { from, to }, (clause) =>
        jsonContent(
          getTimeOnPage(db, { from, to }, limit, pageViewEventType, clause),
        ),
      );
    },
  );

  server.registerTool(
    "get_top_entry_pages",
    {
      description: `Get the pages visitors most often land on first, ranked by number of sessions that started there, descending. Counts sessions that STARTED in the period, by their first page view — a session already under way when the period began belongs to the earlier period and is not counted here, so these totals can be lower than get_traffic_summary's session count for the same period, which counts every session active in it. Different from get_top_pages, which counts every view regardless of position in the session. ${PAGE_ROW} ${rankedShape("sessions")} ${SEGMENT_HINT} ${VISITOR_TEXT_CAVEAT}`,
      inputSchema: {
        ...period,
        ...segmentInput,
        limit: limitInput("Max number of pages to return"),
      },
    },
    async ({ from, to, segment, limit }) => {
      return withSegment(db, segment, { from, to }, (clause) =>
        jsonContent(
          getEntryPages(db, { from, to }, limit, pageViewEventType, clause),
        ),
      );
    },
  );

  server.registerTool(
    "get_top_exit_pages",
    {
      description: `Get the pages visitors most often leave the site from, ranked by number of sessions that ended there, descending. Counts sessions that STARTED in the period and reports each one's genuine last page view, even where it fell after the period's end — so a session that began late in the period is attributed to its real exit page, not to whatever it happened to be viewing at the cutoff. A high count here isn't necessarily bad — it can mean a natural end point (e.g. a checkout confirmation page) or a place people give up. ${PAGE_ROW} ${rankedShape("sessions")} ${SEGMENT_HINT} ${VISITOR_TEXT_CAVEAT}`,
      inputSchema: {
        ...period,
        ...segmentInput,
        limit: limitInput("Max number of pages to return"),
      },
    },
    async ({ from, to, segment, limit }) => {
      return withSegment(db, segment, { from, to }, (clause) =>
        jsonContent(
          getExitPages(db, { from, to }, limit, pageViewEventType, clause),
        ),
      );
    },
  );

  server.registerTool(
    "get_top_bounce_pages",
    {
      description: `Get the entry pages that lose the most visitors: of the sessions that entered on each page, how many viewed no other page ("bounced"), ranked by that bounced count descending — not by rate, which would put a page with one session and one bounce above one with 500 sessions and 400 bounces. Each row also carries the entry sessions and the bounce rate (0-1) for reading. Only sessions that STARTED in the period count, and each is judged on its full length, so a session that read three pages before the period began is never mistaken for a bounce. A bounce is one page view, whatever else happened: a one-view session that downloaded a file still bounced. For the site-wide bounce rate use get_session_summary. ${PAGE_ROW} ${rankedShape("bounced sessions")} ${SEGMENT_HINT} ${VISITOR_TEXT_CAVEAT}`,
      inputSchema: {
        ...period,
        ...segmentInput,
        limit: limitInput("Max number of pages to return"),
      },
    },
    async ({ from, to, segment, limit }) => {
      return withSegment(db, segment, { from, to }, (clause) =>
        jsonContent(
          getBouncePages(db, { from, to }, limit, pageViewEventType, clause),
        ),
      );
    },
  );

  server.registerTool(
    "get_top_referrers",
    {
      description: `Get the top traffic sources for a given time period, ranked descending, grouped by the referring domain (e.g. "www.google.com", "x.com"). Counted in SESSIONS, not page views: each visit is attributed once, to the referrer of the page view that started it, however many pages it went on to read. Do not compare these numbers against page-view counts from get_top_pages or get_traffic_summary — they are different units and will not add up. A host of null means direct traffic: the visitor arrived with no referrer at all (typed the URL, used a bookmark, or came from a source that strips referrer information). Self-referrals are excluded, so the deployment's own domain never appears and the totals can be lower than the period's session count. Only sessions that STARTED in the period are attributed; a session already under way when it began belongs to the earlier period and is left out, so on a short period the total here is below get_traffic_summary's session count and that gap is worth mentioning rather than reporting the split as complete. For campaign-tagged links (utm_source and friends) use get_top_entry_params. ${rankedShape("sessions")} ${SEGMENT_HINT} ${VISITOR_TEXT_CAVEAT}`,
      inputSchema: {
        ...period,
        ...segmentInput,
        limit: limitInput("Max number of referrer hosts to return"),
      },
    },
    async ({ from, to, segment, limit }) => {
      return withSegment(db, segment, { from, to }, (clause) =>
        jsonContent(
          getTopReferrers(db, { from, to }, limit, pageViewEventType, clause),
        ),
      );
    },
  );

  // Empty on a deployment that keeps both tags, which is the default.
  const dropped = droppedChannelTags();
  const droppedTagsNote = dropped.length
    ? ` THIS DEPLOYMENT DOES NOT STORE ${dropped.join(" OR ")} (its KEPT_QUERY_PARAMS leaves ${dropped.length === 1 ? "it" : "them"} out), so the rules that read ${dropped.length === 1 ? "it" : "them"} never apply: every session is classified by its referrer alone, so a tagged newsletter link with no referrer counts as direct, and so does a tagged ChatGPT link with none. Say this when reporting email or ai_assistant numbers.`
    : "";
  server.registerTool(
    "get_traffic_channels",
    {
      description: `Get how many sessions came from each kind of source — direct, search, social, ai_assistant, email, other — for a given time period. Always all six, zero-filled, in that order, with totalSessions; use this rather than adding up get_top_referrers, which returns only the top hosts and drops the long tail from any share computed from it. Counted in SESSIONS: each visit is attributed once, to the source of the page view that started it. Only sessions that STARTED in the period count, so on a short period totalSessions is below get_traffic_summary's session count (the same gap get_top_referrers has, whose total this matches). Self-referrals are left out, as there. The channel is decided by the first of these rules that applies: (1) utm_medium is email, e-mail or newsletter → email, even with no referrer or a search referrer; (2) utm_source is a known host (ChatGPT tags its links utm_source=chatgpt.com) → that host's channel; (3) the referrer's host is known → its channel; (4) no referrer and no utm_source → direct; (5) anything else → other. search = search engines (e.g. Google on any country domain, Bing, DuckDuckGo, Ecosia); social = social networks (e.g. Facebook, X and t.co, LinkedIn, Reddit, YouTube, Hacker News); ai_assistant = AI chat assistants (e.g. ChatGPT, Perplexity, Claude, Gemini, Copilot); email = webmail (e.g. Gmail, Outlook) or a link tagged as above. ai_assistant is a LOWER BOUND, not the whole of it: assistant apps and some assistants send no referrer and no tag, so part of that traffic is counted as direct, and there is no way to tell it apart there — say so whenever you quote the AI share. direct also holds bookmarks, typed URLs and any source that strips the referrer. other holds referrers the built-in list does not know (and utm_source values it does not know); get_top_referrers for the same period shows which hosts those are. The list is built in and updated with Genug releases, and every update applies to past data too, since the channel is worked out when read, never stored.${droppedTagsNote} ${SEGMENT_HINT}`,
      inputSchema: { ...period, ...segmentInput },
    },
    async ({ from, to, segment }) => {
      return withSegment(db, segment, { from, to }, (clause) =>
        jsonContent(
          getTrafficChannels(db, { from, to }, pageViewEventType, clause),
        ),
      );
    },
  );

  server.registerTool(
    "get_top_entry_params",
    {
      description: `Get sessions ranked by the value of one query parameter on the page they entered on — the read side of campaign-tagged links: utm_campaign, utm_source, utm_medium and the like, or an ad click id. Counted in SESSIONS that STARTED in the period, each attributed once to its entry page's value. Only the parameters kept when a URL is stored can be asked for (${describeKeptQueryParams()}); anything else is stripped at ingestion for privacy and the tool says so. The deployment chooses that list, so a parameter it started keeping recently has no values on sessions stored before the change — a short history there is not low traffic. Sessions whose entry page carried no such parameter are not a row, so groups and total describe tagged sessions only — compare total against get_traffic_summary's sessions to see how much traffic is tagged at all. No attribution model is applied: this reads one parameter as stored, and combining several (source + medium) is two calls. ${rankedShape("sessions")} ${SEGMENT_HINT} ${VISITOR_TEXT_CAVEAT}`,
      inputSchema: {
        param: z
          .string()
          .describe(
            `The query parameter to rank by, e.g. "utm_campaign". One of: ${describeKeptQueryParams()}.`,
          ),
        ...period,
        ...segmentInput,
        limit: limitInput("Max number of distinct values to return"),
      },
    },
    async ({ param, from, to, segment, limit }) => {
      if (!isKeptQueryParam(param)) {
        return toolError(
          `Query parameter "${param}" is not kept when a URL is stored, so nothing can match it. Parameters that are kept: ${describeKeptQueryParams()}.`,
        );
      }
      return withSegment(db, segment, { from, to }, (clause) =>
        jsonContent(
          getTopEntryParams(
            db,
            param,
            { from, to },
            limit,
            pageViewEventType,
            clause,
          ),
        ),
      );
    },
  );
};
