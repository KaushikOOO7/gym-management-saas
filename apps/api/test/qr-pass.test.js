import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { signQrPayload, verifyQrToken } from "../src/controllers/attendance.controller.js";

describe("QR Pass Token Security", () => {
    it("signs and verifies a valid short-lived QR token", () => {
        const token = signQrPayload({
            gymId: "gym-1",
            memberId: "member-1",
            exp: Date.now() + 60_000,
            nonce: "abc123"
        });
        const result = verifyQrToken(token);
        assert.equal(result.valid, true);
        assert.equal(result.payload.gymId, "gym-1");
        assert.equal(result.payload.memberId, "member-1");
    });

    it("rejects tampered QR tokens", () => {
        const token = signQrPayload({
            gymId: "gym-1",
            memberId: "member-1",
            exp: Date.now() + 60_000
        });
        const tampered = `${token.slice(0, -2)}xx`;
        const result = verifyQrToken(tampered);
        assert.equal(result.valid, false);
        assert.equal(result.reason, "INVALID_SIGNATURE");
    });

    it("rejects expired QR tokens", () => {
        const token = signQrPayload({
            gymId: "gym-1",
            memberId: "member-1",
            exp: Date.now() - 1000
        });
        const result = verifyQrToken(token);
        assert.equal(result.valid, false);
        assert.equal(result.reason, "TOKEN_EXPIRED");
    });
});
