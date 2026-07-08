const assert = require("node:assert/strict");
const { describe, it } = require("node:test");

const {
  rewriteBody,
  rewriteRequestHeaders,
  rewriteResponseHeaders,
  shouldApplyJsonOverrides,
  shouldRewriteBody,
} = require("../src/server/rewrite");

const apiOrigin = new URL("https://api.invalid");
const publicOrigin = new URL("http://localhost:4300");
const clientOrigin = new URL("http://localhost:8080");

describe("rewriteRequestHeaders", () => {
  it("rewrites upstream headers and injects API cookie", () => {
    const headers = rewriteRequestHeaders(
      {
        headers: {
          host: "localhost:4300",
          origin: "http://localhost:4300",
          referer: "http://localhost:4300/dashboard",
          "accept-encoding": "gzip",
          connection: "keep-alive",
        },
      },
      apiOrigin,
      publicOrigin,
      { apiCookie: "sessionId=abc" },
    );

    assert.equal(headers.host, "api.invalid");
    assert.equal(headers.origin, "https://api.invalid");
    assert.equal(headers.referer, "https://api.invalid/dashboard");
    assert.equal(headers.cookie, "sessionId=abc");
    assert.equal(headers["x-forwarded-host"], "localhost:4300");
    assert.equal(headers["x-forwarded-proto"], "http");
    assert.equal(headers["x-forwarded-port"], "4300");
    assert.equal(headers["accept-encoding"], undefined);
    assert.equal(headers.connection, undefined);
  });

  it("can send a separate API request origin", () => {
    const apiRequestOrigin = new URL("https://app.invalid");
    const headers = rewriteRequestHeaders(
      {
        headers: {
          host: "localhost:4300",
          origin: "http://localhost:4300",
          referer: "http://localhost:4300/dashboard",
        },
      },
      apiOrigin,
      publicOrigin,
      { requestOrigin: apiRequestOrigin },
    );

    assert.equal(headers.host, "api.invalid");
    assert.equal(headers.origin, "https://app.invalid");
    assert.equal(headers.referer, "https://app.invalid/dashboard");
    assert.equal(headers["x-forwarded-host"], "localhost:4300");
  });
});

describe("rewriteResponseHeaders", () => {
  it("rewrites cookies for localhost over http", () => {
    const headers = rewriteResponseHeaders(
      {
        "set-cookie":
          "sessionId=abc; Domain=api.invalid; Path=/; Secure; SameSite=None",
      },
      apiOrigin,
      publicOrigin,
    );

    assert.equal(headers["set-cookie"], "sessionId=abc; Path=/; SameSite=Lax");
  });

  it("rewrites same-origin location headers by default", () => {
    const headers = rewriteResponseHeaders(
      {
        location: "https://api.invalid/dashboard",
        "content-location": "https://api.invalid/content",
        refresh: "0;url=https://api.invalid/refresh",
      },
      apiOrigin,
      publicOrigin,
    );

    assert.equal(headers.location, "http://localhost:4300/dashboard");
    assert.equal(
      headers["content-location"],
      "http://localhost:4300/content",
    );
    assert.equal(headers.refresh, "0;url=http://localhost:4300/refresh");
  });

  it("preserves external location headers and can override selected query params", () => {
    const headers = rewriteResponseHeaders(
      {
        location:
          "https://login.invalid/start?redirect_uri=https%3A%2F%2Fapi.invalid%2Fcallback&state=abc",
      },
      apiOrigin,
      publicOrigin,
      {
        preserveLocationHeader: true,
        clientOrigin,
        requestPathname: "/auth/login",
        locationHeaderQueryOverrideRules: [
          {
            pathMatcher: /^\/auth(?:\/|$)/,
            locationMatcher: /^https:\/\/login\.invalid\//,
            queryParams: {
              redirect_uri: "{publicOrigin}/auth/callback",
              client_origin: "{clientOrigin}",
            },
          },
        ],
      },
    );

    const location = new URL(headers.location);
    assert.equal(location.origin, "https://login.invalid");
    assert.equal(
      location.searchParams.get("redirect_uri"),
      "http://localhost:4300/auth/callback",
    );
    assert.equal(
      location.searchParams.get("client_origin"),
      "http://localhost:8080",
    );
    assert.equal(location.searchParams.get("state"), "abc");
  });
});

describe("body rewrite helpers", () => {
  it("rewrites text response bodies and detects JSON-like content types", () => {
    const body = rewriteBody(
      Buffer.from('{"url":"https://api.invalid/users"}', "utf8"),
      apiOrigin,
      publicOrigin,
    );

    assert.equal(body.toString("utf8"), '{"url":"http://localhost:4300/users"}');
    assert.equal(shouldRewriteBody({ "content-type": "application/json" }), true);
    assert.equal(
      shouldApplyJsonOverrides({
        "content-type": "application/vnd.example+json",
      }),
      true,
    );
    assert.equal(shouldRewriteBody({ "content-type": "image/png" }), false);
  });
});
