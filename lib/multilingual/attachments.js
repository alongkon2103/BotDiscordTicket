const path = require("node:path");
const { ID, fail } = require("./model");
function filesFor(variant, state, mediaDir) {
  return variant.files.map((key) => {
    const media = state.media[key];
    if (!media || !ID.test(key)) fail("Published file is unavailable");
    const name = /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(media.name)
      ? media.name
      : `file-${key.slice(0, 8)}${path.extname(media.name)}`;
    return {
      attachment: path.join(mediaDir, key),
      name,
      description: media.name,
    };
  });
}
module.exports = { filesFor };
