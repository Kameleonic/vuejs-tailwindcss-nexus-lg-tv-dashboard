#!/usr/bin/env node
// Writes a grabber channel list (iptv-org/epg *.channels.xml) for playlist channels that the
// current guide does not cover exactly. Offline: it reads files only and never fetches anything.
//
// Inputs:
//   --ids        <providerId>.ids.json written by the gateway on refresh (tvg-ids and match methods)
//   --guides     iptv-org api guides.json (channel, feed, site, site_id, site_name, lang)
//   --sites      operator site allowlist: JSON array of site domains, most preferred first
//   --blocklist  optional iptv-org api blocklist.json (channel, feed)
//   --out        output path for the channel list XML
//
// Only methods none, feed and name are kept. exact and caseless already have listings.
// Run it with the operator's own allowlist. An empty allowlist writes an empty list.

import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

const KEEP_METHODS = new Set(['none', 'feed', 'name']);

export function splitTvgId(tvgId) {
  const at = tvgId.indexOf('@');
  return at === -1 ? { channel: tvgId, feed: null } : { channel: tvgId.slice(0, at), feed: tvgId.slice(at + 1) };
}

export function parseIds(text) {
  const data = JSON.parse(text);
  if (!data || data.version !== 1 || !Array.isArray(data.channels)) throw new Error('ids file is not version 1');
  return data.channels.filter((item) => item && typeof item.tvgId === 'string' && KEEP_METHODS.has(item.method));
}

function isBlocked(tvgId, blocklist) {
  const { channel, feed } = splitTvgId(tvgId);
  return blocklist.some((entry) => entry.channel === channel && (entry.feed == null || entry.feed === feed));
}

// guides.json uses two-letter codes (en); three-letter eng is accepted too.
function isEnglish(lang) {
  return lang === 'en' || lang === 'eng';
}

// Picks one listings site for a channel from the allowlist. English first, then allowlist order.
export function chooseSite(tvgId, guides, allowedSites) {
  const { channel, feed } = splitTvgId(tvgId);
  const rank = new Map(allowedSites.map((site, index) => [site, index]));
  const candidates = guides
    .filter((guide) => guide.channel === channel && (feed ? guide.feed === feed : !guide.feed))
    .filter((guide) => rank.has(guide.site) && guide.site_id != null && String(guide.site_id) !== '');
  candidates.sort((a, b) => (isEnglish(a.lang) ? 0 : 1) - (isEnglish(b.lang) ? 0 : 1) || rank.get(a.site) - rank.get(b.site));
  return candidates[0] ?? null;
}

// XML 1.0 forbids most control characters, so they are dropped before escaping.
function xmlAttribute(value) {
  return String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
}

export function buildChannelsXml(rows) {
  const lines = rows.map((row) => (
    `  <channel site="${xmlAttribute(row.site)}" lang="${xmlAttribute(row.lang)}" `
    + `xmltv_id="${xmlAttribute(row.xmltvId)}" site_id="${xmlAttribute(row.siteId)}">${xmlAttribute(row.name)}</channel>`
  ));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<channels>\n${lines.join('\n')}${lines.length ? '\n' : ''}</channels>\n`;
}

// Returns { xml, rows, summary } with counts only, so no addresses reach the output.
export function buildEpgChannels({ ids, guides, allowedSites, blocklist = [] }) {
  const summary = { playlistIds: ids.length, covered: 0, kept: 0, blocked: 0, noSite: 0 };
  const seen = new Set();
  const rows = [];
  for (const item of ids) {
    if (seen.has(item.tvgId)) continue;
    seen.add(item.tvgId);
    if (!KEEP_METHODS.has(item.method)) { summary.covered++; continue; }
    if (isBlocked(item.tvgId, blocklist)) { summary.blocked++; continue; }
    const guide = chooseSite(item.tvgId, guides, allowedSites);
    if (!guide) { summary.noSite++; continue; }
    rows.push({
      site: guide.site,
      lang: guide.lang || 'en',
      xmltvId: item.tvgId,
      siteId: String(guide.site_id),
      name: guide.site_name || splitTvgId(item.tvgId).channel,
    });
    summary.kept++;
  }
  return { xml: buildChannelsXml(rows), rows, summary };
}

async function main(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      ids: { type: 'string' },
      guides: { type: 'string' },
      sites: { type: 'string' },
      blocklist: { type: 'string' },
      out: { type: 'string' },
    },
    strict: true,
  });
  if (!values.ids || !values.guides || !values.sites || !values.out) {
    throw new Error('usage: --ids <file> --guides <file> --sites <file> --out <file> [--blocklist <file>]');
  }
  const ids = parseIds(await readFile(values.ids, 'utf8'));
  const guides = JSON.parse(await readFile(values.guides, 'utf8'));
  const allowedSites = JSON.parse(await readFile(values.sites, 'utf8'));
  const blocklist = values.blocklist ? JSON.parse(await readFile(values.blocklist, 'utf8')) : [];
  if (!Array.isArray(guides) || !Array.isArray(allowedSites) || !Array.isArray(blocklist)) {
    throw new Error('guides, sites and blocklist must be JSON arrays');
  }
  const { xml, summary } = buildEpgChannels({ ids, guides, allowedSites, blocklist });
  await writeFile(values.out, xml, 'utf8');
  console.log(`playlist ids ${summary.playlistIds}, already covered ${summary.covered}, kept ${summary.kept}, blocked ${summary.blocked}, no allowed site ${summary.noSite}`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

