import { describe, expect, it } from "vitest";
import { GET } from "./route";

describe("web health route", () => {
  it("returns ok payload without secrets", async () => {
    const response = GET();
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body).toEqual({
      status: "ok",
      service: "agentlint-web",
    });
    expect(JSON.stringify(body)).not.toMatch(/DATABASE_URL|API_KEY|SECRET/i);
  });
});
