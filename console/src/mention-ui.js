import {
  mentionQuery,
  mentionChoices,
} from "../../shared/discord-mentions.mjs";
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
function sourceCaret(input) {
  const box = input.getBoundingClientRect(),
    style = getComputedStyle(input),
    mirror = document.createElement("div");
  for (const key of [
    "fontFamily",
    "fontSize",
    "fontWeight",
    "letterSpacing",
    "lineHeight",
    "paddingTop",
    "paddingLeft",
    "paddingRight",
    "paddingBottom",
    "boxSizing",
    "wordSpacing",
    "tabSize",
  ])
    mirror.style[key] = style[key];
  Object.assign(mirror.style, {
    position: "fixed",
    visibility: "hidden",
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
    width: box.width + "px",
    top: box.top - input.scrollTop + "px",
    left: box.left - input.scrollLeft + "px",
  });
  mirror.textContent = input.value.slice(0, input.selectionStart);
  const caret = document.createElement("span");
  caret.textContent = "|";
  mirror.append(caret);
  document.body.append(mirror);
  const rect = caret.getBoundingClientRect();
  mirror.remove();
  return rect;
}
export function createMentionUI({ getContext, lookup, onChange, onCatalog }) {
  const popup = document.createElement("div");
  popup.className = "mention-popup";
  popup.id = "mention-popup";
  popup.hidden = true;
  document.body.append(popup);
  let active = null,
    items = [],
    selected = 0,
    sequence = 0,
    timer;
  function hide() {
    active = null;
    sequence++;
    clearTimeout(timer);
    popup.hidden = true;
  }
  function place() {
    if (!active) return;
    const ctx = getContext();
    let rect;
    try {
      rect = active.manual
        ? document.querySelector("#mention-picker").getBoundingClientRect()
        : active.source
          ? sourceCaret(ctx.input)
          : ctx.editor.view.coordsAtPos(active.to);
    } catch {
      return hide();
    }
    let top = 8,
      bottom = innerHeight - 8;
    if (window.parent !== window)
      try {
        const frame = window.frameElement.getBoundingClientRect();
        top = Math.max(8, 8 - frame.top);
        bottom = Math.min(bottom, window.parent.innerHeight - frame.top - 8);
      } catch {}
    popup.style.width = Math.min(420, innerWidth - 24) + "px";
    popup.style.maxHeight = Math.max(120, Math.min(380, bottom - top)) + "px";
    popup.style.left =
      Math.max(8, Math.min(rect.left, innerWidth - popup.offsetWidth - 8)) +
      "px";
    const after = (rect.bottom ?? rect.top + 20) + 6;
    popup.style.top =
      Math.max(
        top,
        after + popup.offsetHeight <= bottom
          ? after
          : rect.top - popup.offsetHeight - 6,
      ) + "px";
  }
  function draw() {
    if (!active) return;
    items = mentionChoices(getContext().catalog, active);
    selected = Math.min(selected, Math.max(0, items.length - 1));
    const list = popup.querySelector(".mention-results");
    list.innerHTML =
      items
        .map(
          (item, index) =>
            `<button type="button" class="mention-option" role="option" aria-selected="${index === selected}" data-mention-index="${index}"><span class="mention-symbol">${item.kind === "channel" ? "#" : "@"}</span><span><strong>${esc(item.label)}</strong><small>${esc(item.detail)}</small></span></button>`,
        )
        .join("") ||
      '<p class="mention-empty">ไม่พบชื่อ ลองพิมพ์ชื่ออื่นหรือวาง User ID</p>';
    list.querySelectorAll("[data-mention-index]").forEach((button) => {
      button.onmousedown = (event) => event.preventDefault();
      button.onclick = () => choose(Number(button.dataset.mentionIndex));
    });
    place();
  }
  function update() {
    if (!active) return;
    selected = 0;
    const request = ++sequence;
    clearTimeout(timer);
    draw();
    if (
      active.trigger === "#" ||
      !["all", "user"].includes(active.kind) ||
      !active.query.trim()
    )
      return;
    const query = active.query.trim(),
      key = active.key;
    timer = setTimeout(async () => {
      try {
        const result = await lookup(query);
        if (!active || request !== sequence || getContext().key !== key) return;
        const catalog = getContext().catalog;
        catalog.members = [
          ...new Map(
            [...(catalog.members || []), ...result.members].map((member) => [
              member.id,
              member,
            ]),
          ).values(),
        ];
        onCatalog();
        draw();
      } catch (error) {
        if (active && request === sequence) {
          popup.querySelector(".mention-status").textContent =
            "ค้นหาสมาชิกไม่สำเร็จ ลองใหม่หรือวาง User ID";
          place();
        }
      }
    }, 250);
  }
  function show(next) {
    active = next;
    popup.hidden = false;
    popup.innerHTML = `<div class="mention-heading">เลือกแท็ก <button type="button" aria-label="ปิดรายการแท็ก" class="mention-close">×</button></div>${next.manual ? '<input class="mention-search" placeholder="ค้นหายศ สมาชิก หรือห้อง" aria-label="ค้นหาแท็ก"><div class="mention-types"><button data-kind="all">ทั้งหมด</button><button data-kind="role">ยศ</button><button data-kind="user">สมาชิก</button><button data-kind="channel">ห้อง</button></div>' : ""}<div class="mention-results" role="listbox" aria-label="รายชื่อที่แท็กได้"></div><p class="mention-status">เลือกชื่อเพื่อสร้างแท็กจริง · ↑ ↓ เลือก · Enter ยืนยัน</p>`;
    popup.querySelector(".mention-close").onclick = hide;
    if (next.manual) {
      const input = popup.querySelector("input");
      input.oninput = () => {
        if (active) {
          active.query = input.value;
          update();
        }
      };
      input.onkeydown = (event) => {
        if (handleKey(event)) event.preventDefault();
      };
      popup.querySelectorAll("[data-kind]").forEach(
        (button) =>
          (button.onclick = () => {
            if (active) {
              active.kind = button.dataset.kind;
              popup
                .querySelectorAll("[data-kind]")
                .forEach((b) => b.classList.toggle("active", b === button));
              update();
            }
          }),
      );
      popup.querySelector('[data-kind="all"]').classList.add("active");
      input.focus();
    }
    update();
  }
  function capture(editor) {
    const ctx = getContext();
    if (ctx.busy) return null;
    if (ctx.source) {
      const from = ctx.input.selectionStart,
        to = ctx.input.selectionEnd;
      return {
        source: true,
        from,
        to,
        prefix: ctx.input.value.slice(0, from),
        key: ctx.key,
      };
    }
    editor = editor || ctx.editor;
    if (!editor || editor.isActive("code") || editor.isActive("codeBlock"))
      return null;
    const selection = editor.state.selection;
    return {
      source: false,
      from: selection.from,
      to: selection.to,
      prefix: selection.$from.parent.textBetween(
        0,
        selection.$from.parentOffset,
        undefined,
        () => "\uFFFC",
      ),
      key: ctx.key,
    };
  }
  function refresh(editor) {
    if (active?.manual) return;
    const range = capture(editor),
      query = range && range.from === range.to && mentionQuery(range.prefix);
    if (!query) return hide();
    const next = {
      ...range,
      ...query,
      from: range.from - query.length,
      kind: query.trigger === "#" ? "channel" : "all",
      manual: false,
    };
    if (
      active &&
      active.key === next.key &&
      active.from === next.from &&
      active.to === next.to &&
      active.query === next.query
    )
      return place();
    show(next);
  }
  function open() {
    const range = capture();
    if (!range) return;
    const query = range.from === range.to && mentionQuery(range.prefix);
    show({
      ...range,
      from: query ? range.from - query.length : range.from,
      trigger: "@",
      kind: "all",
      query: "",
      manual: true,
    });
  }
  function choose(index) {
    const target = active,
      item = items[index],
      ctx = getContext();
    if (!target || !item || ctx.key !== target.key || ctx.busy) return hide();
    hide();
    if (target.source) {
      ctx.input.setRangeText(item.token + " ", target.from, target.to, "end");
      ctx.input.focus();
      ctx.input.dispatchEvent(new Event("input", { bubbles: true }));
    } else
      ctx.editor
        .chain()
        .focus()
        .insertContentAt({ from: target.from, to: target.to }, [
          { type: "discordToken", attrs: { raw: item.token } },
          { type: "text", text: " " },
        ])
        .run();
    onChange();
  }
  function handleKey(event) {
    if (event.isComposing || event.keyCode === 229) return false;
    if (!active || popup.hidden) return false;
    if (event.key === "Escape") {
      hide();
      return true;
    }
    if (["ArrowDown", "ArrowUp"].includes(event.key)) {
      selected = items.length
        ? (selected + (event.key === "ArrowDown" ? 1 : items.length - 1)) %
          items.length
        : 0;
      draw();
      popup
        .querySelector('[aria-selected="true"]')
        ?.scrollIntoView({ block: "nearest" });
      return true;
    }
    if (["Enter", "Tab"].includes(event.key) && items.length) {
      choose(selected);
      return true;
    }
    return false;
  }
  document.addEventListener("pointerdown", (event) => {
    if (
      active &&
      !popup.contains(event.target) &&
      !event.target.closest("#mention-picker,.rich-editor,#source")
    )
      hide();
  });
  window.addEventListener("resize", place);
  window.parent.addEventListener("scroll", place, { passive: true });
  window.addEventListener("pagehide", (event) => {
    if (!event.persisted) {
      window.parent.removeEventListener("scroll", place);
      hide();
      popup.remove();
    }
  });
  return { open, refresh, hide, handleKey };
}
