import { describe, expect, it } from "vitest";
import { UnsafeUrlError, isPublicAddress, safeFetchHtml } from "./safe-fetch.js";

describe("isPublicAddress", () => {
  it.each([
    "127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254",
    "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255",
    "::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "::ffff:127.0.0.1",
    "::ffff:7f00:1", "2001:db8::1", "2002:7f00:1::1", "not-an-ip",
  ])("blocks %s", (ip) => expect(isPublicAddress(ip)).toBe(false));

  it.each(["93.184.215.14", "8.8.8.8", "1.1.1.1", "2606:4700::1111", "::ffff:8.8.8.8"])(
    "allows %s",
    (ip) => expect(isPublicAddress(ip)).toBe(true),
  );
});

describe("safeFetchHtml", () => {
  it.each([
    "http://127.0.0.1:8080/",
    "http://169.254.169.254/latest/meta-data/",
    "http://[::1]/",
    "http://[::ffff:127.0.0.1]/",
    "http://0x7f000001/", // WHATWG URL parsing turns this into 127.0.0.1
    "http://2130706433/",
    "http://localhost/", // resolves to loopback, caught at DNS lookup
    "file:///etc/passwd",
    "http://user:pass@example.com/",
    "not a url",
  ])("rejects %s", async (url) => {
    await expect(safeFetchHtml(url)).rejects.toBeInstanceOf(UnsafeUrlError);
  });
});
