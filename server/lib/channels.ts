import { z } from "zod";
import {
  isKeptQueryParam,
  isSelfReferral,
  keptUrlParts,
  parseUrl,
  queryParam,
  type KeptUrlParts,
} from "./url.js";

// Sorts a session into one of a few fixed channels by where it came
// from, so "how much of my traffic comes from AI assistants" has an
// answer that covers every session, not only get_top_referrers' top N.
//
// The list lives here in code rather than in a seeded file, because a
// seeded copy would freeze on install day, and the AI-assistant hosts
// are the part that changes fastest. The channel is worked out when a
// query reads the data and is never stored, so an update to this list
// applies to past sessions too and nothing is left behind under an old
// classification. See "Traffic channels" in docs/decisions.md.

// The order is the order the tool reports them in.
export const CHANNELS = [
  "direct",
  "search",
  "social",
  "ai_assistant",
  "email",
  "other",
] as const;

export const channelSchema = z.enum(CHANNELS);
export type Channel = z.infer<typeof channelSchema>;

// Channels a host can be listed under. direct and other are what is
// left when no host matches.
type HostChannel = Exclude<Channel, "direct" | "other">;

// An entry matches that host and any subdomain of it. A name ending in
// ".*" is a brand on any country domain (google.de, google.co.uk); see
// BRAND_SUFFIX. A brand matches only itself and its www. host, because
// a search engine's other subdomains are other products: docs.google.com
// is not a search, and mail.yandex.ru is email. A brand starting "*."
// takes any subdomain, for a site whose subdomains are the same site in
// another language (de.pinterest.com). Only hosts we are sure about are
// listed: a host left out counts as `other`, which is honest, while a
// wrong entry puts a session in the wrong channel with nothing to show
// it happened.
const HOSTS: Record<HostChannel, readonly string[]> = {
  ai_assistant: [
    "chatgpt.com",
    "chat.openai.com",
    "perplexity.ai",
    "claude.ai",
    "gemini.google.com",
    "copilot.microsoft.com",
    "chat.deepseek.com",
    "chat.mistral.ai",
    "meta.ai",
    "grok.com",
    "poe.com",
    "you.com",
    "phind.com",
  ],
  search: [
    "google.*",
    "bing.com",
    "duckduckgo.com",
    "ecosia.org",
    "search.yahoo.com",
    "yandex.*",
    "baidu.com",
    "startpage.com",
    "qwant.com",
    "search.brave.com",
  ],
  social: [
    "facebook.com",
    "instagram.com",
    "t.co",
    "x.com",
    "twitter.com",
    "linkedin.com",
    "lnkd.in",
    "xing.com",
    "reddit.com",
    "youtube.com",
    "*.pinterest.*",
    "tiktok.com",
    "threads.net",
    "bsky.app",
    "news.ycombinator.com",
  ],
  email: [
    "mail.google.com",
    "outlook.live.com",
    "outlook.office.com",
    "mail.yahoo.com",
  ],
};

const exactHosts = new Map<string, HostChannel>();
const brands = new Map<
  string,
  { channel: HostChannel; anySubdomain: boolean }
>();
for (const [channel, hosts] of Object.entries(HOSTS) as [
  HostChannel,
  readonly string[],
][]) {
  for (const host of hosts) {
    if (!host.endsWith(".*")) {
      exactHosts.set(host, channel);
      continue;
    }
    const anySubdomain = host.startsWith("*.");
    brands.set(host.slice(anySubdomain ? 2 : 0, -2), {
      channel,
      anySubdomain,
    });
  }
}

// What may follow a brand: one top-level domain (google.de), or one
// behind co. or com. (google.co.uk, google.com.br). Anything longer is
// a different site that happens to contain the word, such as
// google.example.com. A full public suffix list would be exact, but it
// would be a dependency for a handful of search engines.
const BRAND_SUFFIX = /^(?:(?:co|com)\.)?[a-z]{2,}$/;

// The channel a host belongs to, or null when the list doesn't know it.
// Shorter and shorter tails of the host are tried, longest first, so the
// most specific entry wins: gemini.google.com is an AI assistant even
// though google.com is a search engine.
//
// The input is a referrer host or a utm_source, both the sender's to
// write and up to 2048 characters long. Trying every tail costs the
// square of the label count, so a long dotted string would hold up
// every query that classifies its session. No real host is longer than
// 253 characters, so a longer one is no host the list could know.
const MAX_HOST_LENGTH = 253;

export function channelForHost(rawHost: string): HostChannel | null {
  if (rawHost.length > MAX_HOST_LENGTH) return null;
  const labels = rawHost.toLowerCase().replace(/\.$/, "").split(".");
  for (let i = 0; i < labels.length; i++) {
    const exact = exactHosts.get(labels.slice(i).join("."));
    if (exact) return exact;
    const brand = brands.get(labels[i]);
    if (
      brand &&
      (brand.anySubdomain || i === 0 || (i === 1 && labels[0] === "www")) &&
      BRAND_SUFFIX.test(labels.slice(i + 1).join("."))
    ) {
      return brand.channel;
    }
  }
  return null;
}

const EMAIL_MEDIUMS = new Set(["email", "e-mail", "newsletter"]);

// The tags the rules below read. KEPT_QUERY_PARAMS replaces the default
// list rather than adding to it, so a deployment can stop storing these
// and the rules that need them never apply. The sessions they would
// have caught fall through to the referrer, with no error. The tool says
// so in its description instead.
const CHANNEL_TAGS = ["utm_medium", "utm_source"] as const;

export function droppedChannelTags(
  parts: KeptUrlParts = keptUrlParts,
): string[] {
  return CHANNEL_TAGS.filter((tag) => !isKeptQueryParam(tag, parts));
}

// The channel of a session, from its first page view: the page's url and
// the referrer it arrived with. Null means a self-referral, which is the
// same visit going on after a pause (see getTopReferrers in
// lib/content.ts) rather than a source, so it is left out, not counted
// as `other`. The checks run in this order, and the first that applies
// wins:
//
// 1. utm_medium email, e-mail or newsletter: email, whatever the
//    referrer. A webmail click often has a referrer from the mail
//    provider, or a search engine's redirect; the tag says more.
// 2. utm_source is a listed host (ChatGPT adds utm_source=chatgpt.com
//    to the links it shows): that host's channel.
// 3. The referrer's host is listed: that host's channel.
// 4. No referrer and no utm_source: direct.
// 5. Anything else: other.
//
// The segment's `channel` condition must use this same function, or a
// segment and get_traffic_channels would disagree about a session.
export function classifyEntry(entry: {
  url: string;
  referrer: string | null;
}): Channel | null {
  // The client sends "" for no referrer, a request sent without it may
  // have NULL, and an unparseable one has no host: all three are direct,
  // as in getTopReferrers.
  const referrerHost = entry.referrer
    ? parseUrl(entry.referrer).host || null
    : null;
  if (
    referrerHost !== null &&
    isSelfReferral(referrerHost, parseUrl(entry.url).host)
  ) {
    return null;
  }

  const medium = queryParam(entry.url, "utm_medium");
  if (medium !== null && EMAIL_MEDIUMS.has(medium.trim().toLowerCase())) {
    return "email";
  }

  const source = queryParam(entry.url, "utm_source")?.trim() || null;
  if (source !== null) {
    const fromSource = channelForHost(source);
    if (fromSource) return fromSource;
  }

  if (referrerHost !== null) {
    return channelForHost(referrerHost) ?? "other";
  }
  return source === null ? "direct" : "other";
}
