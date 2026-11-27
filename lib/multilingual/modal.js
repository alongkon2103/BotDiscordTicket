const { LANGUAGES, splitContent, fail } = require("./model");

// Leave space for the page indicator and the text-only trial notice.
const PAGE_LIMIT = 3800;
function readerPages(snapshot, language) {
  const variant = snapshot.document.variants[language];
  if (!variant) fail("This language is unavailable");
  return splitContent(
    variant.content ||
      "ภาษานี้มีเฉพาะไฟล์แนบ / This version contains only attachments.",
    PAGE_LIMIT,
  );
}
function buildReaderModal(snapshot, language, owner, page = 0) {
  const pages = readerPages(snapshot, language),
    variant = snapshot.document.variants[language],
    label = LANGUAGES.find((l) => l.id === language);
  if (!Number.isSafeInteger(page) || page < 0 || page >= pages.length)
    fail("This page is unavailable");
  // The document title is an internal staff label, never reader-facing.
  const heading = `${label.name} · ${label.code}${pages.length > 1 ? ` · ${page + 1}/${pages.length}` : ""}`;
  const characters = [...heading];
  while (characters.join("").length > 45) characters.pop();
  let content = pages[page];
  if (pages.length > 1)
    content += `\n\n-# ${label.name} · ${page + 1} / ${pages.length}`;
  if (variant.files.length)
    content += "\n\n-# รุ่นทดลองแสดงเฉพาะข้อความ ยังไม่แสดงไฟล์แนบใน Modal";
  return {
    custom_id: `ml:m:${snapshot.id}:${language}:${page}:${owner}`,
    title: characters.join(""),
    components: [{ type: 10, content }],
  };
}
function pagePicker(snapshot, language, owner) {
  const pages = readerPages(snapshot, language),
    label = LANGUAGES.find((l) => l.id === language);
  const components = [];
  for (let start = 0; start < pages.length; start += 25) {
    components.push({
      type: 1,
      components: [
        {
          type: 3,
          custom_id: `ml:r:${snapshot.id}:${language}:0:${owner}:${start}`,
          placeholder: `เลือกหน้า / Choose a page (${start + 1}–${Math.min(start + 25, pages.length)})`,
          min_values: 1,
          max_values: 1,
          options: pages.slice(start, start + 25).map((_page, index) => ({
            label: `${label.code} · ${start + index + 1} / ${pages.length}`,
            value: String(start + index),
          })),
        },
      ],
    });
  }
  return {
    content: `${label.name} · ${pages.length} หน้า / pages — เลือกหน้าเพื่อเปิดอ่านใน Modal`,
    flags: 64,
    allowedMentions: { parse: [] },
    components,
  };
}
module.exports = { readerPages, buildReaderModal, pagePicker };
