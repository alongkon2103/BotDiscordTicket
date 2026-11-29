const { fail } = require("./model");
const SNOWFLAKE = /^\d{17,20}$/;
function memberSummary(member) {
  return {
    id: member.id,
    name: member.displayName || member.user.globalName || member.user.username,
    username: member.user.username,
  };
}
function createMemberLookup(getGuild) {
  const cache = new Map();
  return async function lookup({ q = "", ids = "" } = {}) {
    if (typeof q !== "string" || q.length > 80 || typeof ids !== "string")
      fail("Invalid member search");
    q = q.trim();
    const requested = ids ? ids.split(",") : [];
    if (
      requested.length > 20 ||
      requested.some((value) => !SNOWFLAKE.test(value))
    )
      fail("Invalid member IDs (maximum twenty)");
    const key = q + "|" + ids,
      existing = cache.get(key);
    if (existing && existing.until > Date.now()) return existing.promise;
    const promise = (async () => {
      const guild = await getGuild();
      let members;
      if (requested.length || SNOWFLAKE.test(q)) {
        const results = await Promise.all(
          [...new Set(requested.length ? requested : [q])].map(async (user) => {
            try {
              return await guild.members.fetch({ user, force: true });
            } catch (error) {
              if ([10007, 10013].includes(error.code)) return null;
              throw error;
            }
          }),
        );
        members = results.filter(Boolean);
      } else if (q)
        members = [
          ...(await guild.members.search({ query: q, limit: 25 })).values(),
        ];
      else members = [...(guild.members.cache?.values() || [])].slice(0, 25);
      return { members: members.map(memberSummary) };
    })();
    if (cache.size >= 100) cache.delete(cache.keys().next().value);
    cache.set(key, { promise, until: Date.now() + 15_000 });
    try {
      return await promise;
    } catch (error) {
      cache.delete(key);
      throw error;
    }
  };
}
module.exports = { createMemberLookup, memberSummary };
