import { isIP } from "node:net";
import type { IpClassification, IpFamily } from "./types.js";
import { METADATA_IPV4 } from "./constants.js";

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let n = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const v = Number(part);
    if (!Number.isInteger(v) || v < 0 || v > 255) return null;
    n = (n << 8) + v;
  }
  return n >>> 0;
}

function inCidrV4(ip: string, base: string, prefix: number): boolean {
  const ipN = ipv4ToInt(ip);
  const baseN = ipv4ToInt(base);
  if (ipN === null || baseN === null) return false;
  if (prefix === 0) return true;
  const mask = prefix === 32 ? 0xffffffff : (~0 << (32 - prefix)) >>> 0;
  return (ipN & mask) === (baseN & mask);
}

/**
 * Expand compressed IPv6 to 8 hextets (lowercase). Returns null if invalid.
 */
export function expandIpv6(ip: string): string[] | null {
  let s = ip.toLowerCase().trim();
  if (s.startsWith("[") && s.endsWith("]")) {
    s = s.slice(1, -1);
  }
  // Strip zone id
  const zone = s.indexOf("%");
  if (zone !== -1) s = s.slice(0, zone);

  // IPv4-mapped tail
  let v4Tail: number[] | null = null;
  const lastColon = s.lastIndexOf(":");
  if (s.includes(".")) {
    const v4 = s.slice(lastColon + 1);
    const v4n = ipv4ToInt(v4);
    if (v4n === null) return null;
    v4Tail = [(v4n >>> 16) & 0xffff, v4n & 0xffff];
    s = s.slice(0, lastColon + 1) + "x:x";
  }

  if (s.includes("::")) {
    const [left, right] = s.split("::");
    const leftParts = left ? left.split(":") : [];
    const rightParts = right ? right.split(":") : [];
    const missing = 8 - (leftParts.length + rightParts.length);
    if (missing < 0) return null;
    const mid = Array.from({ length: missing }, () => "0");
    const parts = [...leftParts, ...mid, ...rightParts];
    if (parts.length !== 8) return null;
    const hextets = parts.map((p) => {
      if (p === "x") return -1;
      if (!/^[0-9a-f]{1,4}$/.test(p)) return NaN;
      return parseInt(p, 16);
    });
    if (hextets.some((h) => Number.isNaN(h))) return null;
    if (v4Tail) {
      let xi = 0;
      for (let i = 0; i < 8; i++) {
        if (hextets[i] === -1) {
          hextets[i] = v4Tail[xi++] ?? 0;
        }
      }
    }
    return hextets.map((h) => h.toString(16).padStart(4, "0"));
  }

  const parts = s.split(":");
  if (parts.length !== 8) return null;
  const hextets = parts.map((p) => {
    if (!/^[0-9a-f]{1,4}$/.test(p)) return NaN;
    return parseInt(p, 16);
  });
  if (hextets.some((h) => Number.isNaN(h))) return null;
  return hextets.map((h) => h.toString(16).padStart(4, "0"));
}

function isIpv4Mapped(hextets: string[]): string | null {
  // ::ffff:a.b.c.d => 0000:0000:0000:0000:0000:ffff:XXXX:YYYY
  const zeros = hextets.slice(0, 5).every((h) => h === "0000");
  if (!zeros || hextets[5] !== "ffff") return null;
  const hi = parseInt(hextets[6]!, 16);
  const lo = parseInt(hextets[7]!, 16);
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

function classifyIpv4(ip: string): IpClassification {
  if (METADATA_IPV4.includes(ip as (typeof METADATA_IPV4)[number])) {
    return "metadata";
  }
  if (inCidrV4(ip, "0.0.0.0", 8)) return "unspecified";
  if (inCidrV4(ip, "10.0.0.0", 8)) return "private";
  if (inCidrV4(ip, "100.64.0.0", 10)) return "shared_cgnat";
  if (inCidrV4(ip, "127.0.0.0", 8)) return "loopback";
  if (inCidrV4(ip, "169.254.0.0", 16)) return "link_local";
  if (inCidrV4(ip, "172.16.0.0", 12)) return "private";
  if (inCidrV4(ip, "192.0.0.0", 24)) return "reserved";
  if (inCidrV4(ip, "192.0.2.0", 24)) return "documentation";
  if (inCidrV4(ip, "192.168.0.0", 16)) return "private";
  if (inCidrV4(ip, "198.18.0.0", 15)) return "reserved";
  if (inCidrV4(ip, "198.51.100.0", 24)) return "documentation";
  if (inCidrV4(ip, "203.0.113.0", 24)) return "documentation";
  if (inCidrV4(ip, "224.0.0.0", 4)) return "multicast";
  if (inCidrV4(ip, "240.0.0.0", 4)) return "reserved";
  if (ip === "255.255.255.255") return "broadcast";
  return "public";
}

function classifyIpv6(ip: string): IpClassification {
  const hextets = expandIpv6(ip);
  if (!hextets) return "invalid";

  const mapped = isIpv4Mapped(hextets);
  if (mapped) {
    return classifyIpv4(mapped);
  }

  // Unspecified ::
  if (hextets.every((h) => h === "0000")) return "unspecified";
  // Loopback ::1
  if (hextets.slice(0, 7).every((h) => h === "0000") && hextets[7] === "0001") {
    return "loopback";
  }

  const first = parseInt(hextets[0]!, 16);
  // Unique local fc00::/7
  if ((first & 0xfe00) === 0xfc00) return "unique_local";
  // Link-local fe80::/10
  if ((first & 0xffc0) === 0xfe80) return "link_local";
  // Multicast ff00::/8
  if ((first & 0xff00) === 0xff00) return "multicast";
  // Documentation 2001:db8::/32
  if (first === 0x2001 && hextets[1] === "0db8") return "documentation";
  // Teredo 2001:0000::/32 — treat as reserved transition
  if (first === 0x2001 && hextets[1] === "0000") return "reserved";
  // 6to4 2002::/16 — reserved transition surface
  if (first === 0x2002) return "reserved";
  // Discard-only 100::/64
  if (first === 0x0100 && hextets[1] === "0000" && hextets[2] === "0000" && hextets[3] === "0000") {
    return "reserved";
  }

  return "public";
}

export function classifyIp(address: string): {
  family: IpFamily | null;
  classification: IpClassification;
} {
  const kind = isIP(address);
  if (kind === 4) {
    return { family: 4, classification: classifyIpv4(address) };
  }
  if (kind === 6) {
    return { family: 6, classification: classifyIpv6(address) };
  }
  return { family: null, classification: "invalid" };
}

export function isPublicIpClassification(c: IpClassification): boolean {
  return c === "public";
}

/**
 * Attempt to interpret host forms that may confuse parsers into loopback/private.
 * Returns a normalized IP string if host is an IP-like form Node accepts, else null.
 */
export function tryCoerceHostToIp(hostname: string): string | null {
  const host = hostname.replace(/\.$/, "").toLowerCase();
  if (isIP(host)) return host;

  // Decimal IPv4 integer (e.g. 2130706433 → 127.0.0.1)
  if (/^\d+$/.test(host)) {
    try {
      const n = BigInt(host);
      if (n < 0n || n > 0xffffffffn) return null;
      const v = Number(n);
      return `${(v >>> 24) & 255}.${(v >>> 16) & 255}.${(v >>> 8) & 255}.${v & 255}`;
    } catch {
      return null;
    }
  }

  // Hex IPv4 0x7f000001
  if (/^0x[0-9a-f]+$/i.test(host)) {
    const v = Number.parseInt(host, 16);
    if (!Number.isFinite(v) || v < 0 || v > 0xffffffff) return null;
    return `${(v >>> 24) & 255}.${(v >>> 16) & 255}.${(v >>> 8) & 255}.${v & 255}`;
  }

  // Partial IPv4 like 127.1 → Node URL may accept as hostname string; we reject if parseable
  if (/^\d+\.\d+$/.test(host) || /^\d+\.\d+\.\d+$/.test(host)) {
    // Expand short forms conservatively as potential IPs — treat as suspicious invalid for public use
    const parts = host.split(".").map((p) => Number(p));
    if (parts.every((p) => Number.isInteger(p) && p >= 0 && p <= 255)) {
      if (parts.length === 2) {
        return `${parts[0]}.0.0.${parts[1]}`;
      }
      if (parts.length === 3) {
        return `${parts[0]}.${parts[1]}.0.${parts[2]}`;
      }
    }
  }

  // Octal-like 0177.0.0.1 — reject by classifying if node/net doesn't, via manual parse
  if (/^0[0-7]+(\.0[0-7]+)+$/.test(host) || /^0[0-7]+\.\d+/.test(host)) {
    const parts = host.split(".");
    if (parts.length === 4) {
      const nums = parts.map((p) =>
        p.startsWith("0") && p.length > 1 ? Number.parseInt(p, 8) : Number(p),
      );
      if (nums.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
        return nums.join(".");
      }
    }
  }

  return null;
}
