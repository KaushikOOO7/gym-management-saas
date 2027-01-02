const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const workflow = require("./gymflow-sheets.json");
const [webhook, selector, writer] = workflow.nodes;

function select(body, key = body.notificationId) {
    const json = { body, headers: { "idempotency-key": key } };
    const input = { first: () => ({ json }) };
    const variables = { GYMFLOW_SHEETS_MAP: JSON.stringify({ east: "sheet_one", west: "sheet_two" }) };
    const [selected] = vm.runInNewContext("(() => {" + selector.parameters.jsCode + "})()",
        { $input: input, $vars: variables }, { timeout: 1000 });
    return selected.json;
}

test("webhook selects a configured destination and allows only registration fields", () => {
    assert.equal(webhook.parameters.authentication, "headerAuth");
    const event = { gymId: "east", notificationId: "one", event: "GOOGLE_SHEETS_MEMBER",
        payload: { memberId: "member", name: "=text", spreadsheet: "sheet_two", internal: true } };
    const first = select(event);
    assert.equal(first.spreadsheet, "sheet_one");
    assert.equal(first.tab, "Members");
    assert.equal(first.row.name, "'=text");
    assert.ok(!("internal" in first.row));
    assert.throws(() => select({ ...event, gymId: "unknown" }), /No spreadsheet/);
    assert.throws(() => select(event, "wrong"), /envelope/);
});

test("payment updates use the event ID for retries and preserve distinct status transitions", () => {
    const event = { gymId: "west", notificationId: "two", event: "PAYMENT_STATUS_UPDATE",
        payload: { memberId: "member", paymentId: "payment", status: "PENDING" } };
    const first = select(event);
    assert.equal(first.spreadsheet, "sheet_two");
    assert.equal(first.tab, "PaymentEvents");
    assert.equal(writer.parameters.operation, "appendOrUpdate");
    assert.deepEqual(writer.parameters.columns.matchingColumns, ["notificationId"]);
    assert.equal(first.row.notificationId, select(event).row.notificationId);
    const second = select({ ...event, notificationId: "three", payload: { ...event.payload, status: "PAID" } });
    assert.equal(second.row.paymentId, first.row.paymentId);
    assert.notEqual(second.row.notificationId, first.row.notificationId);
});
