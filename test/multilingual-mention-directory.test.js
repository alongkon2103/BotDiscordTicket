const test = require("node:test"),
  assert = require("node:assert/strict");
let directory;
try {
  directory = require("../lib/multilingual/mentions");
} catch (error) {
  if (error.code !== "MODULE_NOT_FOUND") throw error;
  directory = {};
}
test("member lookup searches Discord with a bounded result count and resolves explicit IDs", async () => {
  assert.equal(typeof directory.createMemberLookup, "function");
  const calls = [],
    member = {
      id: "223456789012345678",
      displayName: "Alex",
      user: { username: "alex" },
    };
  const lookup = directory.createMemberLookup(async () => ({
    members: {
      cache: new Map(),
      search: async (options) => {
        calls.push(options);
        return new Map([[member.id, member]]);
      },
      fetch: async (options) => {
        assert.equal(options.user, member.id);
        return member;
      },
    },
  }));
  assert.deepEqual((await lookup({ q: "Al" })).members, [
    { id: member.id, name: "Alex", username: "alex" },
  ]);
  assert.deepEqual(calls, [{ query: "Al", limit: 25 }]);
  assert.equal((await lookup({ ids: member.id })).members[0].name, "Alex");
  await lookup({ q: "Al" });
  assert.equal(calls.length, 1);
});
test("directory rejects malformed or unbounded lookups before calling Discord", async () => {
  assert.equal(typeof directory.createMemberLookup, "function");
  let calls = 0;
  const lookup = directory.createMemberLookup(async () => {
    calls++;
    throw new Error("must not call Discord");
  });
  for (const value of [
    { q: ["Alex"] },
    { q: "x".repeat(81) },
    { ids: "not-an-id" },
    {
      ids: Array.from({ length: 21 }, (_, i) =>
        String(123456789012345678n + BigInt(i)),
      ).join(","),
    },
  ])
    await assert.rejects(lookup(value), /Invalid|maximum/i);
  assert.equal(calls, 0);
});
