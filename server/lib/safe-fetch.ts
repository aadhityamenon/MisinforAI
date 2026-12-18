/**
 * Fetch user-supplied URLs without letting them reach internal addresses (SSRF).
 *
 * The DNS lookup used for the connection itself is checked, so a hostname can't
 * pass a check and then re-resolve to an internal address (DNS rebinding).
 * Every redirect hop is checked the same way.
 */
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import zlib from "node:zlib";
import type { LookupFunction } from "node:net";

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 15_000;

export class UnsafeUrlError extends Error {}
export class FetchError extends Error {}

const blockedV4 = new net.BlockList();
for (const [addr, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blockedV4.addSubnet(addr, prefix, "ipv4");

// IPv6: only global unicast (2000::/3) is allowed, minus documentation,
// Teredo and 6to4 ranges (the last two can tunnel to private IPv4).
const globalV6 = new net.BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
const blockedV6 = new net.BlockList();
for (const [addr, prefix] of [["2001::", 32], ["2001:db8::", 32], ["2002::", 16]] as const)
  blockedV6.addSubnet(addr, prefix, "ipv6");

export function isPublicAddress(address: string): boolean {
  const ip = address.split("%")[0]; // drop IPv6 zone id
  const family = net.isIP(ip);
  if (family === 4) return !blockedV4.check(ip, "ipv4");
  if (family === 6) {
    // IPv4-mapped (::ffff:a.b.c.d): judge the embedded IPv4 address.
    const mapped = ip.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPublicAddress(mapped[1]);
    return globalV6.check(ip, "ipv6") && !blockedV6.check(ip, "ipv6");
  }
  return false;
}

const safeLookup: LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 0);
    const list = addresses as dns.LookupAddress[];
    // Refuse if *any* answer is internal, so mixed answers can't be abused.
    if (!list.length || !list.every((a) => isPublicAddress(a.address))) {
      return callback(new UnsafeUrlError("URL points to a private or reserved address"), "", 0);
    }
    if (options.all) return (callback as any)(null, list);
    callback(null, list[0].address, list[0].family);
  });
};

function checkUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeUrlError("Invalid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new UnsafeUrlError("Only http(s) URLs are allowed");
  if (url.username || url.password) throw new UnsafeUrlError("URLs with credentials are not allowed");
  // IP literals skip DNS lookup entirely, so check them here.
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) && !isPublicAddress(host))
    throw new UnsafeUrlError("URL points to a private or reserved address");
  return url;
}

function decoder(encoding: string | undefined): NodeJS.ReadWriteStream | null {
  switch ((encoding ?? "").trim().toLowerCase()) {
    case "gzip": case "x-gzip": return zlib.createGunzip();
    case "deflate": return zlib.createInflate();
    case "br": return zlib.createBrotliDecompress();
    default: return null;
  }
}

type Hop = { redirect: string } | { html: string };

function requestOnce(url: URL, signal: AbortSignal): Promise<Hop> {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === "https:" ? https : http;
    const req = lib.get(
      url,
      {
        lookup: safeLookup,
        signal,
        headers: {
          "user-agent": "Mozilla/5.0 (compatible; MisinforAI/1.0; +https://github.com/aadhityamenon/MisinforAI)",
          accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
          "accept-language": "en-US,en;q=0.9",
          "accept-encoding": "gzip, deflate, br",
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if ([301, 302, 303, 307, 308].includes(status)) {
          res.resume();
          const location = res.headers.location;
          return location
            ? resolve({ redirect: new URL(location, url).toString() })
            : reject(new FetchError("Redirect without a Location header"));
        }
        if (status !== 200) {
          res.resume();
          return reject(new FetchError(`Page returned HTTP ${status}`));
        }
        const ctype = (res.headers["content-type"] ?? "").toLowerCase();
        if (ctype && !ctype.includes("html")) {
          res.resume();
          return reject(new FetchError(`Not an HTML page (${ctype.split(";")[0]})`));
        }

        const dec = decoder(res.headers["content-encoding"]);
        const body = dec ? res.pipe(dec) : res;
        const chunks: Buffer[] = [];
        let size = 0; // counted after decompression, so compressed bombs are caught
        body.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_BYTES) {
            req.destroy();
            return reject(new FetchError("Page is too large"));
          }
          chunks.push(chunk);
        });
        body.on("error", (e) => reject(new FetchError(`Failed to read page: ${e.message}`)));
        body.on("end", () => {
          const charset = ctype.match(/charset=([^;]+)/)?.[1]?.trim() || "utf-8";
          let html: string;
          try {
            html = new TextDecoder(charset).decode(Buffer.concat(chunks));
          } catch {
            html = new TextDecoder("utf-8").decode(Buffer.concat(chunks));
          }
          resolve({ html });
        });
      },
    );
    req.on("error", (e) =>
      reject(e instanceof UnsafeUrlError || e instanceof FetchError ? e : new FetchError(`Request failed: ${e.message}`)),
    );
  });
}

/** Fetch an HTML page from a user-supplied URL. Returns the page and the final URL. */
export async function safeFetchHtml(rawUrl: string): Promise<{ html: string; finalUrl: string }> {
  const signal = AbortSignal.timeout(TIMEOUT_MS); // total budget across all redirects
  let current = rawUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const url = checkUrl(current);
    const result = await requestOnce(url, signal).catch((e) => {
      if (signal.aborted) throw new FetchError("Timed out fetching the page");
      throw e;
    });
    if ("html" in result) return { html: result.html, finalUrl: url.toString() };
    current = result.redirect;
  }
  throw new FetchError("Too many redirects");
}
