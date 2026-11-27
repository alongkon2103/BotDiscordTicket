// Explicit live check: publishes only to the server-enforced private test room.
const fs = require("node:fs/promises"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto");
async function main() {
  const url = "http://127.0.0.1:3710",
    password = (
      await fs.readFile(
        path.join(__dirname, "../data-local/console-password.txt"),
        "utf8",
      )
    ).trim();
  let response = await fetch(url + "/api/session"),
    session = await response.json(),
    cookie = response.headers.get("set-cookie").split(";")[0],
    csrf = session.csrf;
  async function api(route, body, method = "POST") {
    const res = await fetch(url + "/api" + route, {
      method,
      headers: {
        cookie,
        "x-csrf-token": csrf,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json();
    if (!res.ok) throw new Error(`${res.status} ${json.error}`);
    return json;
  }
  response = await fetch(url + "/api/login", {
    method: "POST",
    headers: {
      cookie,
      "x-csrf-token": csrf,
      "content-type": "application/json",
    },
    body: JSON.stringify({ password }),
  });
  assert.equal(response.status, 200);
  session = await response.json();
  csrf = session.csrf;
  cookie = response.headers.get("set-cookie").split(";")[0];
  const meta = await api("/bootstrap", null, "GET");
  assert.equal(meta.settings.production, false);
  const variants = {
    th: {
      content:
        "# ทดสอบระบบข้อความหลายภาษา\n\nข้อความนี้สำหรับ **Dev Team / Admin** เท่านั้น\nเลือกภาษาจาก dropdown ด้านล่าง คำแปลจะเห็นเฉพาะคุณ\n\n__ข้อความขีดเส้นใต้__ · ||ข้อความที่ซ่อน||\n\n- แปลโดยทีมงาน ไม่มีระบบแปลอัตโนมัติ\n- รองรับ emoji ของเซิร์ฟเวอร์และไฟล์แนบ",
    },
    en: {
      content:
        "# Multilingual message test\n\nFor **Dev Team / Admin** only.\nChoose your language below. The translation is visible only to you.\n\n- Written by our team, without automatic translation\n- Server emojis and attachments are supported",
    },
    ja: {
      content:
        "# 多言語メッセージのテスト\n\n**Dev Team / Admin** 専用です。\n下のメニューから言語を選択してください。翻訳は選択した本人にのみ表示されます。\n\n自動翻訳は使用していません。",
    },
    zh: {
      content:
        "# 多语言消息测试\n\n仅供 **Dev Team / Admin** 测试。\n请从下方菜单选择语言，译文仅对您可见。\n\n所有内容由团队编写，不使用自动翻译。",
    },
    ko: {
      content:
        "# 다국어 메시지 테스트\n\n**Dev Team / Admin** 전용 테스트입니다.\n아래 메뉴에서 언어를 선택하세요. 번역은 선택한 사람에게만 표시됩니다.\n\n자동 번역을 사용하지 않습니다.",
    },
    vi: {
      content:
        "# Kiểm tra tin nhắn đa ngôn ngữ\n\nChỉ dành cho **Dev Team / Admin**.\nChọn ngôn ngữ trong menu bên dưới. Bản dịch chỉ hiển thị cho bạn.\n\nNội dung do nhóm biên soạn, không dùng dịch tự động.",
    },
  };
  const emoji =
    meta.emojis.find((e) => /aclass|logo|check/i.test(e.name)) ||
    meta.emojis[0];
  if (emoji) {
    variants.th.emoji = emoji.text;
    variants.th.content += "\n\n" + emoji.text + " Server emoji test";
  }
  const imageIds = {};
  for (const language of Object.keys(variants)) {
    const form = new FormData(),
      name =
        language === "th"
          ? "ประกาศภาษาไทย.png"
          : `announcement-${language}.png`;
    form.append(
      "file",
      new Blob(
        [
          await fs.readFile(
            path.join(__dirname, `../data-local/samples/${language}.png`),
          ),
        ],
        { type: "image/png" },
      ),
      name,
    );
    response = await fetch(url + "/api/media", {
      method: "POST",
      headers: { cookie, "x-csrf-token": csrf },
      body: form,
    });
    assert.equal(response.status, 200);
    const media = await response.json();
    assert.equal(media.name, name);
    variants[language].files = [media.id];
    imageIds[language] = media.id;
  }
  const state = await api("/state", null, "GET"),
    title = "ตัวอย่างทดสอบ 6 ภาษา · Dev Team/Admin",
    old = Object.values(state.documents).find((d) => d.title === title);
  const doc = await api(
    "/documents" + (old ? "/" + old.id : ""),
    {
      title,
      defaultLanguage: "th",
      languageOrder: ["th", "en", "ja", "zh", "ko", "vi"],
      variants,
      revision: old?.revision,
    },
    old ? "PUT" : "POST",
  );
  const previous = Object.values(state.publications).find(
    (p) => p.documentId === doc.id,
  );
  const requestId = crypto.randomBytes(12).toString("hex");
  const publication = await api("/publish", {
    documentId: doc.id,
    channelId: meta.settings.testChannelId,
    publicationId: previous?.id,
    expectedRevision: doc.revision,
    requestId,
  });
  const duplicate = await api("/publish", {
    documentId: doc.id,
    channelId: meta.settings.testChannelId,
    publicationId: previous?.id,
    expectedRevision: doc.revision,
    requestId,
  });
  assert.equal(duplicate.id, publication.id);
  const result = {
    documentId: doc.id,
    publicationId: publication.id,
    channelId: publication.channelId,
    messageIds: publication.messageIds,
    serverEmojiUsed: !!emoji,
    languageImages: imageIds,
    link: `https://discord.com/channels/${meta.guild.id}/${publication.channelId}/${publication.messageIds[0]}`,
  };
  await fs.writeFile(
    path.join(__dirname, "../data-local/live-test.json"),
    JSON.stringify(result, null, 2),
  );
  console.log(
    JSON.stringify({
      livePublish: "passed",
      languages: 6,
      noDuplicateOnRetry: true,
      ...result,
    }),
  );
}
main().catch((e) => {
  console.error(e.stack);
  process.exitCode = 1;
});
