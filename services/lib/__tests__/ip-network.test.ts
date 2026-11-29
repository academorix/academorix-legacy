import { describe, expect, it } from "vitest";

import { WORKER_SUBREQUEST_IP, limitNetworkOf, normaliseIpv6 } from "../ip-network";

/*
 * The network a limit counts a caller by. Pure: runs without the Encore runtime (rate-limit.ts
 * re-exports it, and its Encore tests drive the limits on top).
 */

describe("normaliseIpv6", () => {
  it("writes one canonical form and refuses anything that is not an IPv6 address", () => {
    expect(normaliseIpv6("2001:DB8::0001")).toBe("2001:db8:0:0:0:0:0:1");
    expect(normaliseIpv6("::1")).toBe("0:0:0:0:0:0:0:1");
    for (const bad of ["203.0.113.9", "2001:db8::1::2", "2001:db8:zz::1", "1:2:3:4:5:6:7:8:9", ""])
      expect(normaliseIpv6(bad), bad).toBeNull();
  });
});

describe("limitNetworkOf", () => {
  it("counts every address of one IPv6 /64 as one network", () => {
    const net = limitNetworkOf("2001:db8:1:2:aaaa:bbbb:cccc:dddd");
    expect(net).toBe("2001:db8:1:2::/64");
    for (const same of ["2001:DB8:1:2::1", "2001:db8:1:2:ffff:ffff:ffff:ffff", " 2001:db8:1:2::9 "])
      expect(limitNetworkOf(same), same).toBe(net);
    expect(limitNetworkOf("2001:db8:1:3::1")).not.toBe(net);
  });

  it("counts an IPv4-mapped address as the IPv4 address it wraps", () => {
    expect(limitNetworkOf("203.0.113.9")).toBe("203.0.113.9");
    expect(limitNetworkOf("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(limitNetworkOf("::FFFF:cb00:7109")).toBe("203.0.113.9");
    expect(limitNetworkOf("0:0:0:0:0:ffff:cb00:7109")).toBe("203.0.113.9");
  });

  it("keeps the Workers' egress address whole, and anything else as given", () => {
    expect(limitNetworkOf(WORKER_SUBREQUEST_IP)).toBe(normaliseIpv6(WORKER_SUBREQUEST_IP));
    expect(limitNetworkOf("2a06:98c0:3600::104")).toBe("2a06:98c0:3600:0::/64");
    expect(limitNetworkOf("unknown")).toBe("unknown");
  });
});
