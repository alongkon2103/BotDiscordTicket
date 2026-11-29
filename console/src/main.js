import "./style.css";
import { makeEditor } from "./editor";
import { marked } from "marked";
import DOMPurify from "dompurify";
import { mountAdminTheme } from "./admin-theme";
import { createMentionUI } from "./mention-ui";
import {
  mentionLabel,
  mentionStart,
  hasNotifyingMentions,
  hydrateMentionMembers,
} from "../../shared/discord-mentions.mjs";
const IN_ADMIN = location.pathname.startsWith("/api/admin/discord-studio/ui/");
const API_BASE = IN_ADMIN ? "/api/admin/discord-studio/api" : "/api";
if (IN_ADMIN) {
  document.body.classList.add("embedded");
  mountAdminTheme();
}

const $ = (s) => document.querySelector(s),
  app = $("#app");
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
let csrf = "",
  meta,
  state,
  doc,
  lang = "th",
  editor,
  source = false,
  dirty = false,
  previewTimer,
  previewSeq = 0,
  search = "",
  previewChunks = {},
  busy = false,
  reauthDraft = null,
  loginPending = null,
  editVersion = 0,
  documentGeneration = 0,
  mentionHydration = 0;
function refreshMentionLabels() {
  editor?.view.dom
    .querySelectorAll("[data-discord-token]")
    .forEach((element) => {
      const label = mentionLabel(element.dataset.discordToken, meta);
      if (label) element.textContent = label;
    });
  schedulePreview();
}
const mentionUI = createMentionUI({
  getContext: () => ({
    source,
    editor,
    input: $("#source"),
    catalog: meta || {},
    key: documentGeneration + ":" + lang,
    busy,
  }),
  lookup: (q) => api("/mentions?q=" + encodeURIComponent(q)),
  onChange: () => {
    setDirty();
    schedulePreview();
  },
  onCatalog: refreshMentionLabels,
});
marked.use({
  extensions: [
    {
      name: "discordMention",
      level: "inline",
      start: mentionStart,
      tokenizer(src, tokens) {
        const match =
          /^(?:<@!?\d{17,20}>|<@&\d{17,20}>|<#\d{17,20}>|@(?:everyone|here)\b)/.exec(
            src,
          );
        if (
          match?.[0].startsWith("@") &&
          tokens.length &&
          !/[\s(]$/.test(tokens.at(-1).raw)
        )
          return;
        if (match) return { type: "discordMention", raw: match[0] };
      },
      renderer(token) {
        return `<span class="discord-mention">${esc(mentionLabel(token.raw, meta) || token.raw)}</span>`;
      },
    },
    {
      name: "discordUnderline",
      level: "inline",
      start: (s) => s.indexOf("__"),
      tokenizer(s) {
        const m = /^__([^\n]+?)__/.exec(s);
        if (m)
          return {
            type: "discordUnderline",
            raw: m[0],
            tokens: this.lexer.inlineTokens(m[1]),
          };
      },
      renderer(t) {
        return "<u>" + this.parser.parseInline(t.tokens) + "</u>";
      },
    },
    {
      name: "discordSpoiler",
      level: "inline",
      start: (s) => s.indexOf("||"),
      tokenizer(s) {
        const m = /^\|\|([^\n]+?)\|\|/.exec(s);
        if (m)
          return {
            type: "discordSpoiler",
            raw: m[0],
            tokens: this.lexer.inlineTokens(m[1]),
          };
      },
      renderer(t) {
        return (
          '<span class=\"spoiler-preview\">' +
          this.parser.parseInline(t.tokens) +
          "</span>"
        );
      },
    },
  ],
});
const labels = {
  th: "ไทย",
  en: "English",
  ja: "日本語",
  zh: "中文",
  ko: "한국어",
  vi: "Tiếng Việt",
};
function toast(text, error = false) {
  const el = $("#toast");
  el.textContent = text;
  el.className = error ? "show error" : "show";
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (el.className = ""), 6000);
}
async function api(url, { method = "GET", body, form } = {}) {
  const res = await fetch(API_BASE + url, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(method !== "GET" ? { "X-CSRF-Token": csrf } : {}),
    },
    body: form || (body ? JSON.stringify(body) : undefined),
  });
  const data = await res.json();
  if (!res.ok) {
    if (res.status === 401 && url !== "/login") await loginScreen();
    const error = new Error(data.error || "Request failed");
    error.publicationId = data.publicationId;
    throw error;
  }
  return data;
}
window.addEventListener("beforeunload", (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = "";
  }
});
function setDirty(value = true) {
  if (value) editVersion++;
  dirty = value;
  if ($("#save-status"))
    $("#save-status").textContent = value ? "ยังไม่ได้บันทึก" : "บันทึกแล้ว";
  if ($("#save")) $("#save").disabled = !dirty || busy;
}
function change(fn) {
  if (busy) return;
  if (!dirty || confirm("มีข้อความที่ยังไม่ได้บันทึก ต้องการเปลี่ยนหน้าโดยไม่บันทึกหรือไม่?"))
    fn();
}
async function restoreAfterLogin() {
  const resume = reauthDraft;
  await load();
  if (resume) {
    openDoc(resume.doc);
    lang = resume.lang;
    activateLanguage();
    renderLanguageControls();
    setDirty();
  }
  if (reauthDraft === resume) reauthDraft = null;
  clearTimeout(toast.timer);
  $("#toast").className = "";
}
async function loginScreen() {
  mentionUI.hide();
  if (loginPending) return loginPending;
  loginPending = (async () => {
    if (doc && dirty && !reauthDraft)
      reauthDraft = { doc: structuredClone(doc), lang };
    if (IN_ADMIN) {
      editor?.destroy();
      editor = null;
      app.innerHTML =
        '<main class="login-layout"><h1>เข้าสู่ระบบอีกครั้ง</h1><p>ร่างของคุณยังเก็บอยู่ในหน้านี้ เปิดล็อกอินในแท็บใหม่ แล้วกลับมากดเชื่อมต่ออีกครั้ง</p><a href="/api/auth/signin?callbackUrl=%2Fth%2Fadmin%2Fdiscord-studio" target="_blank" rel="noopener noreferrer">เข้าสู่ระบบเว็บไซต์ในแท็บใหม่ ↗</a><button id="retry-admin-session" class="primary">เชื่อมต่ออีกครั้ง</button></main>';
      const reconnect = $("#retry-admin-session");
      let reconnecting = false;
      reconnect.onclick = () =>
        guard(async () => {
          if (reconnecting) return;
          reconnecting = true;
          reconnect.disabled = true;
          try {
            const fresh = await api("/session");
            if (!fresh.authenticated) throw new Error("ยังไม่ได้เข้าสู่ระบบ admin");
            csrf = fresh.csrf;
            await restoreAfterLogin();
          } finally {
            reconnecting = false;
            reconnect.disabled = false;
          }
        });
      return;
    }
    const fresh = await (await fetch(API_BASE + "/session")).json();
    csrf = fresh.csrf;
    editor?.destroy();
    editor = null;
    app.innerHTML = `<main class="login-layout"><div class="login-brand">AClass<span>Message Studio</span></div><form id="login-form"><p class="eyebrow">สำหรับทีมงาน</p><h1>ข้อความเดียว<br>อ่านได้ทุกภาษา</h1><p class="muted">จัดการข้อความและคำแปลของเซิร์ฟเวอร์<br>ผ่านการเชื่อมต่อ SSH ส่วนตัว</p><label for="password">รหัสผ่าน console</label><input type="password" id="password" autocomplete="current-password" required autofocus><button class="primary" id="login-button">เข้าสู่ระบบ <span>→</span></button><p id="login-error" class="error-text" role="alert"></p><small>TH · EN · JP · CN · KR · VN</small></form><div class="login-foot">เขียนเองทุกภาษา · แสดงผลเป็นข้อความ Discord ปกติ</div></main>`;
    $("#login-form").onsubmit = async (e) => {
      e.preventDefault();
      $("#login-button").disabled = true;
      try {
        const r = await api("/login", {
          method: "POST",
          body: { password: $("#password").value },
        });
        csrf = r.csrf;
        await restoreAfterLogin();
      } catch (error) {
        $("#login-error").textContent = error.message;
        $("#login-button").disabled = false;
      }
    };
  })();
  try {
    await loginPending;
  } finally {
    loginPending = null;
  }
}
async function load() {
  [meta, state] = await Promise.all([api("/bootstrap"), api("/state")]);
  renderShell();
  const first = Object.values(state.documents).sort(
    (a, b) => b.updatedAt - a.updatedAt,
  )[0];
  if (first) openDoc(first);
  else newDoc();
}
function renderShell() {
  app.innerHTML = `<div class="workspace"><aside class="sidebar"><div class="wordmark">AClass<span>Message Studio</span></div><button id="new-document" class="primary full">＋ สร้างข้อความ</button><label class="search"><span>ค้นหา</span><input id="search" placeholder="ชื่อข้อความ…" type="search"></label><div id="document-list" class="document-list"></div><div class="sidebar-bottom"><div class="connection"><i></i> ${esc(meta.guild.name)}</div><button id="settings" class="text-button">ตั้งค่าภาษาและการเผยแพร่</button><button id="logout" class="text-button muted">ออกจากระบบ</button></div></aside><main class="main"><header class="topbar"><div class="breadcrumb">ข้อความ <span>/</span> <strong id="breadcrumb-title">ร่างใหม่</strong></div><div class="top-actions"><span id="mode-badge" class="mode-badge">${state.settings.production ? "เปิดใช้งานจริง" : "พื้นที่ทดสอบส่วนตัว"}</span><span id="save-status"></span><button id="save" class="secondary">บันทึกร่าง</button><button id="publish" class="primary">ส่งข้อความ →</button></div></header><section id="document"></section></main></div><dialog id="modal"><div id="modal-content"></div></dialog>`;
  if (IN_ADMIN) {
    $(".sidebar").innerHTML =
      `<label class="search"><span>ค้นหาข้อความ</span><input id="search" placeholder="ค้นหาจากชื่อ" type="search"></label><label class="document-picker"><span>ข้อความที่บันทึกไว้</span><select id="document-select" aria-label="เลือกข้อความ"></select></label><div class="library-actions"><button id="new-document" class="secondary">＋ สร้างข้อความ</button><button id="settings" class="secondary">ตั้งค่า</button></div><div id="document-list" hidden></div><button id="logout" hidden></button>`;
  }
  $("#new-document").onclick = () => change(newDoc);
  $("#search").oninput = (e) => {
    search = e.target.value;
    renderList();
  };
  $("#save").onclick = () => guard(save);
  $("#publish").onclick = () => guard(publishDialog);
  $("#settings").onclick = () => guard(settingsDialog);
  $("#logout").onclick = () =>
    change(async () => {
      await api("/logout", { method: "POST" });
      dirty = false;
      doc = null;
      reauthDraft = null;
      await loginScreen();
    });
  renderList();
}
function renderList() {
  const docs = Object.values(state.documents)
    .filter((d) => d.title.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => b.updatedAt - a.updatedAt);
  if (IN_ADMIN) {
    const select = $("#document-select");
    const found = docs.some((d) => d.id === doc?.id);
    select.innerHTML =
      (!found
        ? `<option value="">${doc?.id ? "เลือกข้อความจากผลค้นหา" : "ร่างใหม่"}</option>`
        : "") +
      docs
        .map(
          (d) =>
            `<option value="${esc(d.id)}" ${doc?.id === d.id ? "selected" : ""}>${esc(d.title)}</option>`,
        )
        .join("");
    if (!docs.length && doc?.id)
      select.innerHTML = '<option value="">ไม่พบข้อความ</option>';
    select.onchange = () => {
      const next = state.documents[select.value];
      if (next) change(() => openDoc(next));
      select.value = doc?.id || "";
    };
  }
  $("#document-list").innerHTML = docs.length
    ? docs
        .map(
          (d) =>
            `<button class="document-item ${doc?.id === d.id ? "selected" : ""}" data-doc="${esc(d.id)}"><strong>${esc(d.title)}</strong><span>${Object.values(state.publications).some((p) => p.documentId === d.id) ? "เผยแพร่แล้ว" : "ฉบับร่าง"} · ${d.languageOrder.filter((l) => d.variants[l].content.trim() || d.variants[l].files.length).length} ภาษา</span></button>`,
        )
        .join("")
    : '<p class="empty-list">ยังไม่มีข้อความ<br>สร้างข้อความแรกของทีมได้เลย</p>';
  document
    .querySelectorAll("[data-doc]")
    .forEach(
      (el) =>
        (el.onclick = () =>
          change(() => openDoc(state.documents[el.dataset.doc]))),
    );
}
function newDoc() {
  const s = state.settings;
  openDoc({
    title: "ข้อความใหม่",
    defaultLanguage: s.defaultLanguage,
    languageOrder: [...s.languageOrder],
    variants: Object.fromEntries(
      meta.languages.map((l) => [
        l.id,
        { content: "", emoji: l.emoji, files: [] },
      ]),
    ),
  });
  setDirty(true);
}
function openDoc(value) {
  documentGeneration++;
  previewSeq++;
  doc = structuredClone(value);
  lang = doc.defaultLanguage;
  source = false;
  setDirty(false);
  renderDocument();
  renderList();
}
function renderDocument() {
  mentionUI.hide();
  editor?.destroy();
  editor = null;
  $("#breadcrumb-title").textContent = doc.title;
  $("#document").innerHTML =
    `<div class="document-heading"><div><p class="eyebrow">จัดการข้อความหลายภาษา</p><input id="title" class="title-input" aria-label="ชื่อข้อความ" maxlength="120" value="${esc(doc.title)}"><p class="muted subtitle">เขียนคำแปลของคุณเอง แล้วให้สมาชิกเลือกอ่านภาษาที่ต้องการ</p></div><div class="document-menu"><button id="duplicate" class="secondary small">ทำสำเนา</button><button id="delete" class="text-button small">ลบร่าง</button></div></div><div class="language-tabs" id="language-tabs"></div><div class="editing-grid"><div class="compose-panel"><div class="panel-heading"><h2 id="language-title"></h2><div class="segmented"><button id="rich-mode" class="active">ตัวแก้ไข</button><button id="source-mode">Markdown</button></div></div><div class="toolbar" id="toolbar"><select id="heading" aria-label="รูปแบบย่อหน้า"><option value="0">ข้อความปกติ</option><option value="1">หัวข้อใหญ่</option><option value="2">หัวข้อกลาง</option><option value="3">หัวข้อย่อย</option></select><span class="toolbar-divider"></span><button data-command="bold" title="ตัวหนา (Ctrl+B)"><b>B</b></button><button data-command="italic" title="ตัวเอียง (Ctrl+I)"><i>I</i></button><button data-command="underline" title="ขีดเส้นใต้"><u>U</u></button><button data-command="strike" title="ขีดทับ"><s>S</s></button><button data-command="spoiler" title="ซ่อนข้อความ Spoiler">▨</button><span class="toolbar-divider"></span><button data-command="bulletList" title="รายการหัวข้อ">• ≡</button><button data-command="orderedList" title="รายการลำดับ">1.</button><button data-command="blockquote" title="อ้างอิง">❞</button><button data-command="code" title="โค้ดในบรรทัด">&lt;/&gt;</button><button data-command="codeBlock" title="บล็อกโค้ด">{ }</button><button id="link" title="เพิ่มลิงก์">↗</button><button id="emoji-picker" title="Emoji ของเซิร์ฟเวอร์">☺</button></div><div id="rich-editor" class="rich-editor"></div><textarea id="source" class="source-editor" spellcheck="false" aria-label="Discord Markdown"></textarea><div class="editor-foot"><span id="char-count"></span><span>รูปแบบข้อความตามที่ Discord รองรับ</span></div><div class="attachments"><div class="attachment-heading"><span>ไฟล์แนบของภาษานี้</span><label class="text-button">＋ เพิ่มไฟล์<input id="upload" type="file" hidden multiple accept=".png,.jpg,.jpeg,.gif,.webp,.mp4,.mov,.webm,.pdf,.zip,.txt,.csv,.json,.md"></label></div><div id="files"></div><small>รูปภาพ · วิดีโอ MP4/MOV/WebM · ไฟล์เอกสาร<br>สูงสุด 8 MiB ต่อไฟล์ · ไม่เกิน 10 ไฟล์ต่อภาษา</small></div></div><aside class="preview-panel"><div class="panel-heading"><h2>ตัวอย่างใน Discord</h2><span class="preview-label">ไม่มี Embed</span></div><p class="preview-note">${esc(labels[lang])} · แสดงเฉพาะคนที่เลือกภาษา</p><div class="discord-preview"><div class="bot-avatar">A</div><div class="discord-message"><div class="discord-author">AClass <span>APP</span><small>วันนี้</small></div><div id="preview-text" class="preview-text"></div><div id="preview-files"></div><div class="dropdown-preview" id="dropdown-preview"></div></div></div><p class="preview-note" id="page-note"></p><div class="language-settings"><h3>การแสดงผลข้อความนี้</h3><label>ภาษาที่แสดงก่อน<select id="default-language"></select></label><p class="muted">สมาชิกเลือกภาษาอื่นได้โดยไม่เปลี่ยนข้อความของคนอื่น</p><div id="language-order"></div></div></aside></div><section class="publication-section"><h2>ข้อความที่เผยแพร่</h2><div id="publications"></div></section>`;
  if (IN_ADMIN)
    $(".document-heading .eyebrow").textContent = "ชื่อข้อความ (ใช้ภายในทีม)";
  const tools = document.createElement("div");
  tools.className = "compose-tools";
  const segmented = $(".compose-panel .segmented");
  segmented.replaceWith(tools);
  const mentionButton = document.createElement("button");
  mentionButton.id = "mention-picker";
  mentionButton.type = "button";
  mentionButton.className = "secondary small";
  mentionButton.textContent = "@ แท็ก";
  mentionButton.title = "เลือกสมาชิก ยศ ห้อง @everyone หรือ @here";
  mentionButton.onmousedown = (event) => event.preventDefault();
  mentionButton.onclick = mentionUI.open;
  tools.append(mentionButton, segmented);
  $("#title").oninput = (e) => {
    doc.title = e.target.value;
    $("#breadcrumb-title").textContent = doc.title;
    setDirty();
  };
  $("#rich-mode").onclick = () => switchMode(false);
  $("#source-mode").onclick = () => switchMode(true);
  $("#source").oninput = (e) => {
    doc.variants[lang].content = e.target.value;
    setDirty();
    schedulePreview();
    mentionUI.refresh();
  };
  $("#source").onkeydown = (event) => {
    if (mentionUI.handleKey(event)) event.preventDefault();
  };
  $("#source").onclick = () => mentionUI.refresh();
  $("#source").onkeyup = (event) => {
    if (!["ArrowUp", "ArrowDown", "Enter", "Tab", "Escape"].includes(event.key))
      mentionUI.refresh();
  };
  $("#heading").onchange = (e) => {
    const n = Number(e.target.value);
    n
      ? editor.chain().focus().toggleHeading({ level: n }).run()
      : editor.chain().focus().setParagraph().run();
  };
  document.querySelectorAll("[data-command]").forEach(
    (el) =>
      (el.onclick = () => {
        const n = el.dataset.command;
        if (n === "underline" || n === "spoiler")
          editor.chain().focus().toggleMark(n).run();
        else
          editor
            .chain()
            .focus()
            [`toggle${n[0].toUpperCase() + n.slice(1)}`]()
            .run();
      }),
  );
  $("#link").onclick = () => {
    const href = prompt("URL ของลิงก์ (https://…)");
    if (href) {
      if (!/^https?:\/\//i.test(href))
        return toast("ใช้ลิงก์ http หรือ https เท่านั้น", true);
      editor.chain().focus().setLink({ href }).run();
    }
  };
  $("#emoji-picker").onclick = () => emojiDialog(false);
  $("#upload").onchange = (e) => guard(() => uploadFiles(e.target.files));
  $("#duplicate").onclick = () =>
    change(() => {
      const copy = structuredClone(doc);
      delete copy.id;
      delete copy.revision;
      copy.title += " (สำเนา)";
      openDoc(copy);
      setDirty();
    });
  $("#delete").onclick = () =>
    guard(async () => {
      if (!doc.id) return newDoc();
      if (!confirm("ลบฉบับร่างนี้?")) return;
      await api("/documents/" + doc.id, { method: "DELETE" });
      delete state.documents[doc.id];
      dirty = false;
      renderList();
      newDoc();
    });
  renderLanguageControls();
  activateLanguage();
  renderPublications();
  setDirty(dirty);
}
function renderLanguageControls() {
  const ids = meta.languages.map((l) => l.id);
  $("#language-tabs").innerHTML = meta.languages
    .map(
      (l) =>
        `<button data-lang="${l.id}" class="${lang === l.id ? "active" : ""}">${esc(l.code)} <span>${esc(l.name)}</span><i class="${doc.variants[l.id].content.trim() || doc.variants[l.id].files.length ? "complete" : ""}"></i></button>`,
    )
    .join("");
  document.querySelectorAll("[data-lang]").forEach(
    (el) =>
      (el.onclick = () => {
        lang = el.dataset.lang;
        activateLanguage();
        renderLanguageControls();
      }),
  );
  $("#default-language").innerHTML = doc.languageOrder
    .map(
      (id) =>
        `<option value="${id}" ${doc.defaultLanguage === id ? "selected" : ""}>${esc(labels[id])}</option>`,
    )
    .join("");
  $("#default-language").onchange = (e) => {
    doc.defaultLanguage = e.target.value;
    setDirty();
    renderLanguageControls();
    schedulePreview();
  };
  const ordered = [
    ...doc.languageOrder,
    ...ids.filter((id) => !doc.languageOrder.includes(id)),
  ];
  $("#language-order").innerHTML = ordered
    .map(
      (id) =>
        `<div class="order-row"><label><input type="checkbox" data-enabled="${id}" ${doc.languageOrder.includes(id) ? "checked" : ""} ${doc.defaultLanguage === id ? "disabled" : ""}>${esc(labels[id])}</label><button data-emoji="${id}" class="emoji-choice" title="Emoji ใน dropdown">${id === "th" && doc.variants[id].emoji === "🇹🇭" ? "TH" : emojiHtml(doc.variants[id].emoji) || "—"}</button><button data-up="${id}" class="text-button" title="เลื่อนภาษาขึ้น">↑</button></div>`,
    )
    .join("");
  document.querySelectorAll("[data-enabled]").forEach(
    (el) =>
      (el.onchange = () => {
        const id = el.dataset.enabled;
        doc.languageOrder = el.checked
          ? [...doc.languageOrder, id]
          : doc.languageOrder.filter((x) => x !== id);
        setDirty();
        renderLanguageControls();
        schedulePreview();
      }),
  );
  document.querySelectorAll("[data-up]").forEach(
    (el) =>
      (el.onclick = () => {
        const i = doc.languageOrder.indexOf(el.dataset.up);
        if (i > 0) {
          [doc.languageOrder[i - 1], doc.languageOrder[i]] = [
            doc.languageOrder[i],
            doc.languageOrder[i - 1],
          ];
          setDirty();
          renderLanguageControls();
          schedulePreview();
        }
      }),
  );
  document
    .querySelectorAll("[data-emoji]")
    .forEach((el) => (el.onclick = () => emojiDialog(true, el.dataset.emoji)));
}
function activateLanguage() {
  mentionUI.hide();
  previewSeq++;
  $("#preview-text").innerHTML = '<p class="preview-empty">กำลังแสดงตัวอย่าง…</p>';
  editor?.destroy();
  editor = makeEditor(
    $("#rich-editor"),
    doc.variants[lang].content,
    (value) => {
      doc.variants[lang].content = value;
      setDirty();
      schedulePreview();
    },
    {
      catalog: () => meta,
      onCursor: (value) => mentionUI.refresh(value),
      onKeyDown: mentionUI.handleKey,
    },
  );
  $("#source").value = doc.variants[lang].content;
  $("#language-title").textContent = labels[lang];
  $(".preview-panel > .preview-note").textContent =
    `${labels[lang]} · แสดงเฉพาะคนที่เลือกภาษา`;
  switchMode(source);
  renderFiles();
  schedulePreview();
  const request = ++mentionHydration,
    key = documentGeneration + ":" + lang,
    catalog = meta;
  hydrateMentionMembers(doc.variants[lang].content, {
    catalog,
    lookup: (ids) => api("/mentions?ids=" + ids.join(",")),
    isCurrent: () =>
      request === mentionHydration &&
      catalog === meta &&
      key === documentGeneration + ":" + lang,
    onUpdate: refreshMentionLabels,
  }).catch(() => {});
}
function switchMode(next) {
  source = next;
  $("#source").hidden = !source;
  $("#rich-editor").hidden = source;
  $("#toolbar").hidden = source;
  $("#rich-mode").classList.toggle("active", !source);
  $("#source-mode").classList.toggle("active", source);
  if (source) $("#source").value = doc.variants[lang].content;
  else
    editor.commands.setContent(doc.variants[lang].content, {
      contentType: "markdown",
      emitUpdate: false,
    });
}
function emojiHtml(text) {
  const m = /^<(a?):(\w+):(\d+)>$/.exec(text || "");
  return m
    ? `<img class="inline-emoji" src="https://cdn.discordapp.com/emojis/${m[3]}.${m[1] ? "gif" : "png"}?size=32" alt=":${esc(m[2])}:">`
    : esc(text);
}
function markdownHtml(text) {
  const safe = text
    .replace(/<(?=\/?[a-zA-Z][^:>]*>)/g, "&lt;")
    .replace(
      /<(a?):(\w+):(\d{17,20})>/g,
      (_a, a, n, id) =>
        `![emoji:${n}](https://cdn.discordapp.com/emojis/${id}.${a ? "gif" : "png"}?size=32)`,
    );
  return DOMPurify.sanitize(marked.parse(safe, { breaks: true }), {
    FORBID_TAGS: ["style", "iframe", "form", "input", "button"],
    FORBID_ATTR: ["style"],
    ADD_ATTR: ["target"],
  }).replace(/<img /g, '<img class="inline-emoji" ');
}
function schedulePreview() {
  previewSeq++;
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => guard(updatePreview), 250);
  $("#char-count").textContent =
    `${doc.variants[lang].content.length.toLocaleString()} / 50,000 ตัวอักษร`;
}
async function updatePreview() {
  const seq = ++previewSeq;
  const result = await api("/preview", {
    method: "POST",
    body: { ...doc, title: doc.title || "Untitled" },
  });
  if (seq !== previewSeq) return;
  previewChunks = result.chunks;
  $("#preview-text").innerHTML = doc.variants[lang].content
    ? previewChunks[lang]
        .map(
          (chunk, i) =>
            `<div class="message-chunk">${i ? `<small class="chunk-label">ข้อความ ${i + 1}</small>` : ""}${markdownHtml(chunk)}</div>`,
        )
        .join("")
    : '<p class="preview-empty">ข้อความภาษานี้จะแสดงที่นี่</p>';
  const available = doc.languageOrder.filter(
    (id) => doc.variants[id].content.trim() || doc.variants[id].files.length,
  );
  $("#dropdown-preview").innerHTML =
    `<span>${available.map((id) => `${emojiHtml(doc.variants[id].emoji)} ${esc(meta.languages.find((l) => l.id === id).code)}`).join("　") || "เลือกภาษา / Choose language"}</span><b>⌄</b>`;
  $("#page-note").textContent =
    previewChunks[lang].length > 1
      ? `คำแปล ${previewChunks[lang].length} หน้า · สลับหน้าในข้อความส่วนตัวก้อนเดิม ไฟล์แนบแสดงในหน้าแรก`
      : "เลือกภาษาจาก dropdown เพื่ออ่านข้อความและไฟล์แนบส่วนตัว · สลับภาษาในก้อนเดิมได้";
  renderPreviewFiles();
}
function renderFiles() {
  const files = doc.variants[lang].files;
  $("#files").innerHTML = files
    .map(
      (id) =>
        `<div class="file-row"><span>${esc(state.media[id]?.name || id)}</span><button data-remove-file="${id}" aria-label="ลบไฟล์แนบ">×</button></div>`,
    )
    .join("");
  document.querySelectorAll("[data-remove-file]").forEach(
    (el) =>
      (el.onclick = () => {
        doc.variants[lang].files = files.filter(
          (x) => x !== el.dataset.removeFile,
        );
        setDirty();
        renderFiles();
        schedulePreview();
      }),
  );
  renderPreviewFiles();
}
function renderPreviewFiles() {
  const container = $("#preview-files"),
    key = JSON.stringify([
      lang,
      doc.variants[lang].files.map((id) => [
        id,
        state.media[id]?.name,
        state.media[id]?.type,
      ]),
    ]);
  if (container.dataset.mediaKey === key) return;
  container.dataset.mediaKey = key;
  container.innerHTML = doc.variants[lang].files
    .map((id) => {
      const f = state.media[id];
      return f?.type.startsWith("image/")
        ? `<img class="attachment-preview" src="${API_BASE}/media/${id}" alt="${esc(f.name)}">`
        : f?.type.startsWith("video/")
          ? `<div class="video-attachment"><video class="attachment-preview" controls playsinline preload="metadata" src="${API_BASE}/media/${id}" aria-label="${esc(f.name)}"></video><a class="preview-file" href="${API_BASE}/media/${id}" download="${esc(f.name)}">ดาวน์โหลด ${esc(f.name)}</a></div>`
          : `<div class="preview-file">↳ ${esc(f?.name || id)}</div>`;
    })
    .join("");
}
function lockEditing(value) {
  if (value) mentionUI.hide();
  busy = value;
  const area = $("#document"),
    sidebar = $(".sidebar");
  if (area) area.inert = value;
  if (sidebar) sidebar.inert = value;
  if ($("#save")) $("#save").disabled = value || !dirty;
  if ($("#publish")) $("#publish").disabled = value;
}
async function uploadFiles(files) {
  if (busy) return;
  const targetDoc = doc,
    targetLang = lang;
  lockEditing(true);
  try {
    for (const file of files) {
      if (targetDoc.variants[targetLang].files.length >= 10)
        throw new Error("ไม่เกิน 10 ไฟล์ต่อภาษา");
      const form = new FormData();
      form.append("file", file);
      const media = await api("/media", { method: "POST", form });
      state.media[media.id] = media;
      targetDoc.variants[targetLang].files.push(media.id);
      if (doc === targetDoc) setDirty();
    }
    if (doc === targetDoc) {
      renderFiles();
      schedulePreview();
    }
    toast("เพิ่มไฟล์แล้ว — บันทึกร่างเพื่อเก็บการเปลี่ยนแปลง");
  } finally {
    lockEditing(false);
  }
}
async function save() {
  if (busy) return;
  const generation = documentGeneration,
    version = editVersion,
    payload = structuredClone(doc);
  lockEditing(true);
  try {
    const saved = await api(
      "/documents" + (payload.id ? "/" + payload.id : ""),
      { method: payload.id ? "PUT" : "POST", body: payload },
    );
    state.documents[saved.id] = structuredClone(saved);
    if (generation === documentGeneration) {
      if (version === editVersion) {
        doc = saved;
        setDirty(false);
      } else {
        doc.id = saved.id;
        doc.revision = saved.revision;
        setDirty(true);
      }
    }
    renderList();
    toast("บันทึกร่างแล้ว");
  } finally {
    lockEditing(false);
  }
}
function modal(html) {
  $("#modal-content").innerHTML = html;
  $("#modal").showModal();
  document
    .querySelectorAll("[data-close]")
    .forEach((el) => (el.onclick = () => $("#modal").close()));
}
function emojiDialog(dropdown, language = lang) {
  modal(
    `<div class="modal-head"><h2>${dropdown ? "Emoji ใน dropdown" : "Emoji ของเซิร์ฟเวอร์"}</h2><button data-close>×</button></div><input id="emoji-search" type="search" placeholder="ค้นหา emoji…"><div id="emoji-grid" class="emoji-grid"></div>${dropdown ? '<label>Unicode emoji<input id="unicode-emoji" placeholder="เช่น 🇹🇭 หรือเว้นว่าง"></label><button id="use-unicode" class="secondary">ใช้ emoji นี้</button>' : ""}`,
  );
  function pick(value) {
    if (dropdown) {
      doc.variants[language].emoji = value;
      renderLanguageControls();
    } else if (source) {
      const input = $("#source"),
        start = input.selectionStart;
      doc.variants[lang].content =
        input.value.slice(0, start) +
        value +
        input.value.slice(input.selectionEnd);
      input.value = doc.variants[lang].content;
    } else
      editor
        .chain()
        .focus()
        .insertContent({ type: "discordToken", attrs: { raw: value } })
        .run();
    setDirty();
    schedulePreview();
    $("#modal").close();
  }
  function draw(q = "") {
    $("#emoji-grid").innerHTML =
      meta.emojis
        .filter((e) => e.name.toLowerCase().includes(q.toLowerCase()))
        .map(
          (e) =>
            `<button title="${esc(e.name)}" data-pick-emoji="${e.id}"><img src="${esc(e.url)}" alt="${esc(e.name)}"><small>${esc(e.name)}</small></button>`,
        )
        .join("") || '<p class="muted">ไม่พบ emoji</p>';
    document
      .querySelectorAll("[data-pick-emoji]")
      .forEach(
        (el) =>
          (el.onclick = () =>
            pick(meta.emojis.find((e) => e.id === el.dataset.pickEmoji).text)),
      );
  }
  $("#emoji-search").oninput = (e) => draw(e.target.value);
  if (dropdown) {
    $("#unicode-emoji").value = /^</.test(doc.variants[language].emoji)
      ? ""
      : doc.variants[language].emoji;
    $("#use-unicode").onclick = () => pick($("#unicode-emoji").value);
  }
  draw();
}
function renderPublications() {
  const pubs = Object.values(state.publications)
    .filter((p) => p.documentId === doc.id)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  $("#publications").innerHTML = pubs.length
    ? pubs
        .map(
          (p) =>
            `<div class="publication-row"><div><strong>#${esc(meta.channels.find((c) => c.id === p.channelId)?.name || p.channelId)}</strong><span>${p.status === "published" ? "เผยแพร่แล้ว" : "ต้องซ่อมหรือทำต่อ"} · ${new Date(p.updatedAt).toLocaleString("th-TH")}</span>${p.error ? `<p class="error-text">${esc(p.error)}</p>` : ""}</div><div>${p.messageIds.length ? `<a class="text-button" href="https://discord.com/channels/${meta.guild.id}/${p.channelId}/${p.messageIds[0]}" target="_blank" rel="noreferrer">ดูใน Discord ↗</a>` : ""}${p.operation?.pending ? `<button class="text-button small" data-reconcile="${p.id}">ตรวจข้อความที่ส่งค้าง</button>` : ""}<button class="secondary small" data-update="${p.id}">${p.operation ? "ทำงานต่อ / Retry" : "อัปเดตโพสต์นี้"}</button></div></div>`,
        )
        .join("")
    : '<p class="muted">ยังไม่ได้เผยแพร่ — การบันทึกร่างจะไม่ส่งข้อความไป Discord</p>';
  document
    .querySelectorAll("[data-reconcile]")
    .forEach(
      (el) =>
        (el.onclick = () =>
          reconcileDialog(state.publications[el.dataset.reconcile])),
    );
  document
    .querySelectorAll("[data-update]")
    .forEach(
      (el) =>
        (el.onclick = () =>
          guard(() => publishDialog(state.publications[el.dataset.update]))),
    );
}
async function publishDialog(publication) {
  if (busy) return;
  const requestId = Array.from(
    crypto.getRandomValues(new Uint8Array(12)),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
  if (dirty) {
    if (!confirm("ต้องบันทึกร่างก่อนส่ง ต้องการบันทึกตอนนี้หรือไม่?")) return;
    await save();
  }
  if (!doc.id) throw new Error("บันทึกข้อความก่อนส่ง");
  const capturedDoc = structuredClone(doc),
    generation = documentGeneration,
    version = editVersion;
  const preview = await api("/preview", { method: "POST", body: capturedDoc });
  if (generation !== documentGeneration || version !== editVersion)
    return toast("ร่างเปลี่ยนระหว่างโหลด preview กรุณาตรวจใหม่", true);
  const allowed = [
    state.settings.testChannelId,
    ...(state.settings.production ? state.settings.productionChannelIds : []),
  ];
  const channels = meta.channels.filter((c) => allowed.includes(c.id));
  const languages = preview.languages.map((id) => labels[id]).join(" · ");
  modal(
    `<div class="modal-head"><h2>${publication ? "อัปเดตข้อความที่เผยแพร่" : "ส่งข้อความไป Discord"}</h2><button data-close>×</button></div><p class="muted">${esc(capturedDoc.title)} · ${esc(languages)}</p><label>ห้องปลายทาง<select id="publish-channel" ${publication ? "disabled" : ""}>${channels.map((c) => `<option value="${c.id}" ${publication?.channelId === c.id ? "selected" : ""}>#${esc(c.name)}</option>`).join("")}</select></label><div class="publish-summary"><strong>${preview.chunks[capturedDoc.defaultLanguage].length} ข้อความ · ภาษาหลัก ${esc(labels[capturedDoc.defaultLanguage])}</strong><p>คำแปลแสดงเฉพาะคนที่เลือกและไม่ส่งแจ้งเตือนซ้ำ</p>${publication ? "<p>การแก้ไขโพสต์เดิมใช้แท็กได้ แต่ Discord อาจไม่ส่งแจ้งเตือนใหม่ หากต้องการแจ้งเตือนให้ส่งเป็นประกาศใหม่</p>" : "<p>เลือกชื่อจากรายการ @ เพื่อสร้างแท็กจริง การแจ้งเตือนขึ้นกับสิทธิ์บอทและการตั้งค่าของสมาชิกใน Discord</p>"}</div><label class="check-label"><input type="checkbox" id="ping" ${!publication && hasNotifyingMentions(capturedDoc.variants[capturedDoc.defaultLanguage].content) ? "checked" : ""}>แจ้งเตือนสมาชิกที่แท็กในข้อความภาษาหลัก</label><p class="muted">${state.settings.production ? "ส่งได้เฉพาะห้องในรายการที่เปิดไว้" : "โหมดทดสอบ: ส่งได้เฉพาะห้อง Dev Team/Admin"}</p><div class="modal-actions"><button data-close class="secondary">ยกเลิก</button><button id="confirm-publish" class="primary">${publication?.operation ? "ทำงานต่อ" : "ยืนยัน" + (publication ? "อัปเดต" : "ส่งข้อความ")}</button></div>`,
  );
  $("#confirm-publish").onclick = () =>
    guard(async () => {
      const button = $("#confirm-publish");
      button.disabled = true;
      button.textContent = "กำลังดำเนินการ…";
      try {
        const p = publication?.operation
          ? await api(`/publications/${publication.id}/retry`, {
              method: "POST",
              body: {},
            })
          : await api("/publish", {
              method: "POST",
              body: {
                documentId: capturedDoc.id,
                channelId: $("#publish-channel").value,
                publicationId: publication?.id,
                ping: $("#ping").checked,
                expectedRevision: capturedDoc.revision,
                requestId,
              },
            });
        state.publications[p.id] = p;
        $("#modal").close();
        renderPublications();
        renderList();
        toast("ส่งข้อความเรียบร้อยแล้ว");
      } catch (error) {
        state = await api("/state");
        if (error.publicationId)
          publication = state.publications[error.publicationId];
        renderPublications();
        throw error;
      } finally {
        button.disabled = false;
        button.textContent = "ลองอีกครั้ง";
      }
    });
}
function reconcileDialog(publication) {
  modal(
    `<div class="modal-head"><h2>ตรวจสอบข้อความที่ส่งค้าง</h2><button data-close>×</button></div><p class="muted">Discord อาจรับข้อความแล้ว แต่การเชื่อมต่อขาดก่อนบันทึกผล ตรวจห้องปลายทางก่อนเลือกการแก้ไข เพื่อป้องกันข้อความซ้ำ</p><label>หากพบข้อความที่ส่งแล้ว ให้ใส่ Message ID<input id="reconcile-id" placeholder="Discord Message ID"></label><button id="adopt-message" class="secondary">ใช้ข้อความที่ตรวจพบ</button><hr><label>หากตรวจแล้วว่าไม่มีข้อความ ให้พิมพ์ CONFIRMED ABSENT<input id="confirm-absent" autocomplete="off"></label><button id="resend-message" class="primary">ยืนยันส่งส่วนที่ขาดใหม่</button>`,
  );
  async function submit(body) {
    const p = await api("/publications/" + publication.id + "/reconcile", {
      method: "POST",
      body: {
        ...body,
        operationId: publication.operation.id,
        index: publication.operation.index,
        nonce: publication.operation.pending.nonce,
      },
    });
    state.publications[p.id] = p;
    $("#modal").close();
    renderPublications();
    toast("ซ่อมข้อความเรียบร้อยแล้ว");
  }
  $("#adopt-message").onclick = () =>
    guard(() =>
      submit({ action: "adopt", messageId: $("#reconcile-id").value.trim() }),
    );
  $("#resend-message").onclick = () =>
    guard(() =>
      submit({ action: "resend", confirmation: $("#confirm-absent").value }),
    );
}
function settingsDialog() {
  modal(
    `<div class="modal-head"><h2>ตั้งค่า console</h2><button data-close>×</button></div><label>ภาษาหลักเริ่มต้นของข้อความใหม่<select id="global-language">${meta.languages.map((l) => `<option value="${l.id}" ${state.settings.defaultLanguage === l.id ? "selected" : ""}>${esc(l.name)}</option>`).join("")}</select></label><p class="muted">ปรับภาษาหลักและลำดับเพิ่มเติมได้ในแต่ละข้อความ</p><hr><label class="check-label"><input id="production" type="checkbox" ${state.settings.production ? "checked" : ""}>เปิดการเผยแพร่ในห้องใช้งานจริง</label><label>ห้องที่อนุญาตให้เผยแพร่<select id="production-channels" multiple size="6">${meta.channels
      .filter((c) => c.id !== state.settings.testChannelId)
      .map(
        (c) =>
          `<option value="${c.id}" ${state.settings.productionChannelIds.includes(c.id) ? "selected" : ""}>#${esc(c.name)}</option>`,
      )
      .join(
        "",
      )}</select></label><small>เลือกได้หลายห้องด้วย Ctrl / Cmd · ห้องทดสอบยังใช้ได้เสมอ</small><label>หากเปิดใช้งานจริง ให้พิมพ์ ENABLE PRODUCTION<input id="production-confirm" autocomplete="off"></label><div class="modal-actions"><button data-close class="secondary">ปิด</button><button id="save-settings" class="primary">บันทึกการตั้งค่า</button></div>`,
  );
  $("#save-settings").onclick = () =>
    guard(async () => {
      state.settings = await api("/settings", {
        method: "PUT",
        body: {
          ...state.settings,
          defaultLanguage: $("#global-language").value,
          production: $("#production").checked,
          productionChannelIds: [
            ...$("#production-channels").selectedOptions,
          ].map((o) => o.value),
          confirmation: $("#production-confirm").value,
        },
      });
      $("#mode-badge").textContent = state.settings.production
        ? "เปิดใช้งานจริง"
        : "พื้นที่ทดสอบส่วนตัว";
      $("#modal").close();
      toast("บันทึกการตั้งค่าแล้ว");
    });
}
async function guard(fn) {
  try {
    await fn();
  } catch (error) {
    toast(error.message, true);
  }
}
await guard(async () => {
  const session = await api("/session");
  csrf = session.csrf;
  if (session.authenticated) await load();
  else loginScreen();
});
