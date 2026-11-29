import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CHANNELS,
  channelForHost,
  classifyEntry,
  droppedChannelTags,
} from "./channels.js";

const PAGE = "https://example.com/";

function classify(url: string, referrer: string | null) {
  return classifyEntry({ url, referrer });
}

test("CHANNELS is the fixed vocabulary, in report order", () => {
  assert.deepEqual(
    [...CHANNELS],
    ["direct", "search", "social", "ai_assistant", "email", "other"],
  );
});

test("a listed host matches itself and any subdomain", () => {
  assert.equal(channelForHost("chatgpt.com"), "ai_assistant");
  assert.equal(channelForHost("www.chatgpt.com"), "ai_assistant");
  assert.equal(channelForHost("l.facebook.com"), "social");
  assert.equal(channelForHost("m.facebook.com"), "social");
  assert.equal(channelForHost("WWW.Bing.COM"), "search");
  // A host that merely ends in the same letters is a different site.
  assert.equal(channelForHost("notchatgpt.com"), null);
  assert.equal(channelForHost("ycombinator.com"), null);
});

test("the most specific entry wins", () => {
  assert.equal(channelForHost("gemini.google.com"), "ai_assistant");
  assert.equal(channelForHost("mail.google.com"), "email");
  assert.equal(channelForHost("www.google.com"), "search");
  assert.equal(channelForHost("search.yahoo.com"), "search");
  assert.equal(channelForHost("mail.yahoo.com"), "email");
  // yahoo.com itself isn't listed: neither entry covers it.
  assert.equal(channelForHost("yahoo.com"), null);
});

test("a brand entry matches the brand on any country domain, and nothing longer", () => {
  assert.equal(channelForHost("www.google.de"), "search");
  assert.equal(channelForHost("google.co.uk"), "search");
  assert.equal(channelForHost("www.google.com.br"), "search");
  assert.equal(channelForHost("yandex.ru"), "search");
  assert.equal(channelForHost("de.pinterest.com"), "social");
  // The word inside someone else's domain is not the brand.
  assert.equal(channelForHost("google.example.com"), null);
  assert.equal(channelForHost("mygoogle.de"), null);
  // The Gmail app's android-app:// referrer parses to this host. It is
  // not search, and not listed, so it is left to `other`.
  assert.equal(channelForHost("com.google.android.gm"), null);
});

test("a search brand covers only itself and www., not its other products", () => {
  assert.equal(channelForHost("google.com"), "search");
  assert.equal(channelForHost("www.google.co.uk"), "search");
  for (const host of [
    "docs.google.com",
    "play.google.com",
    "accounts.google.com",
    "notebooklm.google.com",
    "mail.yandex.ru",
    "www.docs.google.com",
  ]) {
    assert.equal(channelForHost(host), null, host);
  }
  // The entries listed for those products still win.
  assert.equal(channelForHost("gemini.google.com"), "ai_assistant");
  assert.equal(channelForHost("mail.google.com"), "email");
  // A brand marked for any subdomain keeps them.
  assert.equal(channelForHost("pinterest.com"), "social");
  assert.equal(channelForHost("www.pinterest.de"), "social");
});

test("a string longer than any host is no host, even ending in one", () => {
  // Without the cap this would be search, after a slow walk over a
  // thousand labels.
  assert.equal(channelForHost("a.".repeat(1000) + "bing.com"), null);
  // The longest a real host can be still matches.
  const longest =
    ["a", "b", "c"].map((c) => c.repeat(63)).join(".") +
    "." +
    "d".repeat(52) +
    ".bing.com";
  assert.equal(longest.length, 253);
  assert.equal(channelForHost(longest), "search");
});

test("rule 1: an email-tagged link is email, whatever the referrer", () => {
  assert.equal(
    classify(`${PAGE}?utm_medium=email`, "https://www.google.com/"),
    "email",
  );
  assert.equal(classify(`${PAGE}?UTM_Medium=Newsletter`, ""), "email");
  assert.equal(classify(`${PAGE}?utm_medium=e-mail`, null), "email");
  // Rule 1 comes before rule 2: a known source doesn't outrank the
  // email medium.
  assert.equal(
    classify(`${PAGE}?utm_source=facebook.com&utm_medium=newsletter`, ""),
    "email",
  );
  // Another medium is not email.
  assert.equal(
    classify(`${PAGE}?utm_medium=cpc`, "https://www.google.com/"),
    "search",
  );
});

test("rule 2: a known utm_source decides before the referrer", () => {
  // ChatGPT tags its links and often sends no referrer.
  assert.equal(classify(`${PAGE}?utm_source=chatgpt.com`, ""), "ai_assistant");
  assert.equal(
    classify(`${PAGE}?utm_source=chatgpt.com`, "https://www.bing.com/"),
    "ai_assistant",
  );
  // An unknown source falls through to the referrer.
  assert.equal(
    classify(`${PAGE}?utm_source=spring-flyer`, "https://www.bing.com/"),
    "search",
  );
});

test("rule 3: a known referrer host gives its channel", () => {
  assert.equal(classify(PAGE, "https://www.google.de/"), "search");
  assert.equal(classify(PAGE, "https://gemini.google.com/app"), "ai_assistant");
  assert.equal(classify(PAGE, "https://t.co/abc"), "social");
});

test("rule 4: no referrer and no utm_source is direct", () => {
  assert.equal(classify(PAGE, ""), "direct");
  assert.equal(classify(PAGE, null), "direct");
  // An unparseable referrer counts as none, as in getTopReferrers.
  assert.equal(classify(PAGE, "not a url"), "direct");
  // Other tags without a source don't make it a source.
  assert.equal(classify(`${PAGE}?utm_campaign=spring`, ""), "direct");
  // An empty source is no source.
  assert.equal(classify(`${PAGE}?utm_source=`, ""), "direct");
  assert.equal(classify(`${PAGE}?utm_source=%20`, ""), "direct");
});

test("rule 5: anything unrecognised is other", () => {
  assert.equal(classify(PAGE, "https://some-blog.example.org/post"), "other");
  assert.equal(classify(`${PAGE}?utm_source=spring-flyer`, ""), "other");
});

test("a self-referral is no channel at all", () => {
  assert.equal(classify(PAGE, "https://www.example.com/blog"), null);
  // Even with tags: the session is the same visit going on.
  assert.equal(
    classify(`${PAGE}?utm_medium=email`, "https://example.com/"),
    null,
  );
});

test("droppedChannelTags names the tags a deployment's list leaves out", () => {
  const hashes: readonly string[] = [];
  assert.deepEqual(
    droppedChannelTags({
      params: ["utm_source", "utm_medium", "utm_campaign"],
      hashes,
    }),
    [],
  );
  assert.deepEqual(droppedChannelTags({ params: "*", hashes }), []);
  // KEPT_QUERY_PARAMS replaces the default, so a deployment that adds
  // one click id this way drops both tags.
  assert.deepEqual(droppedChannelTags({ params: ["gclid"], hashes }), [
    "utm_medium",
    "utm_source",
  ]);
  assert.deepEqual(droppedChannelTags({ params: ["utm_medium"], hashes }), [
    "utm_source",
  ]);
});
