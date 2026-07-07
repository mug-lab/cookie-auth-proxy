const assert = require("node:assert/strict");
const { describe, it } = require("node:test");

const {
  maskSensitiveCookieHeader,
  maskSensitiveHeaders,
  omitSensitiveHeaders,
} = require("../src/sensitive");

describe("sensitive value helpers", () => {
  const config = {
    sensitiveHeaderNames: ["authorization", "set-cookie", "x-api-key"],
    sensitiveCookieNames: ["sessionId"],
  };

  it("masks sensitive headers for admin display", () => {
    assert.deepEqual(
      maskSensitiveHeaders(
        {
          authorization: "Bearer secret",
          "content-type": "application/json",
          "set-cookie": ["sessionId=secret"],
        },
        config,
      ),
      {
        authorization: "***",
        "content-type": "application/json",
        "set-cookie": ["***"],
      },
    );
  });

  it("omits sensitive headers for generated stubs", () => {
    assert.deepEqual(
      omitSensitiveHeaders(
        {
          "content-type": "application/json",
          "x-api-key": "secret",
        },
        config,
      ),
      {
        "content-type": "application/json",
      },
    );
  });

  it("masks configured cookie names inside a cookie header", () => {
    assert.equal(
      maskSensitiveCookieHeader("sessionId=secret; theme=dark", config),
      "sessionId=***; theme=dark",
    );
  });

  it("can mask only configured cookie names when the header itself is not sensitive", () => {
    assert.deepEqual(
      maskSensitiveHeaders(
        {
          "set-cookie": ["sessionId=secret; Path=/", "theme=dark; Path=/"],
        },
        {
          sensitiveHeaderNames: [],
          sensitiveCookieNames: ["sessionId"],
        },
      ),
      {
        "set-cookie": ["sessionId=***; Path=/", "theme=dark; Path=/"],
      },
    );
  });
});
