
(() => {
  "use strict";

  const HIDDEN_ATTR = "data-kufar-title-filter-hidden";
  const STYLE_ID = "kufar-title-filter-style";
  const STOP_WORDS = new Set([
    "и", "в", "во", "на", "с", "со", "для", "по", "из", "от", "до",
    "под", "над", "при", "без", "или", "а", "но", "не", "это", "как",
    "купить", "продам", "продажа", "цена", "недорого", "бу", "б/у"
  ]);

  let enabled = true;
  let observer;
  let scheduled = false;
  let lastQuery = "";

  function normalize(s) {
    return (s || "")
      .toLocaleLowerCase("ru")
      .replace(/ё/g, "е")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  }

  function tokens(s) {
    return normalize(s).split(/\s+/u)
      .filter(w => w.length >= 2 && !STOP_WORDS.has(w));
  }

  // Словоформы: "телефон" совпадёт с "телефоны", "стол" — со "столы".
  // Сравниваем основы только для достаточно длинных слов, чтобы не ловить
  // много случайных совпадений.
  function wordMatches(queryWord, titleWord) {
    if (queryWord === titleWord) return true;
    if (queryWord.length >= 4 && titleWord.length >= 4) {
      const n = Math.min(queryWord.length, titleWord.length);
      return queryWord.slice(0, n - 1) === titleWord.slice(0, n - 1);
    }
    return false;
  }

  function getQuery() {
    const url = new URL(location.href);
    const keys = ["query", "q", "search", "text", "words"];
    for (const key of keys) {
      const value = url.searchParams.get(key);
      if (value && tokens(value).length) return value;
    }

    const fields = [...document.querySelectorAll(
      'input[type="search"], input[placeholder], input[aria-label]'
    )];
    for (const field of fields) {
      const hint = normalize((field.getAttribute("placeholder") || "") + " " +
                             (field.getAttribute("aria-label") || ""));
      if (/поиск|найти|искать|search/.test(hint) && field.value?.trim()) {
        return field.value;
      }
    }
    return "";
  }

  function itemId(href) {
    try {
      const u = new URL(href, location.href);
      const m = u.pathname.match(/\/item\/(\d+)/i);
      return m ? m[1] : null;
    } catch (_) { return null; }
  }

  function findCard(link, id) {
    let node = link;
    let best = null;
    for (let depth = 0; node && depth < 9; depth++, node = node.parentElement) {
      if (!node || node === document.body || node === document.documentElement) break;
      const ids = new Set(
        [...node.querySelectorAll('a[href*="/item/"]')]
          .map(a => itemId(a.href)).filter(Boolean)
      );
      if (ids.size > 1) break;
      if (ids.size === 1 && ids.has(id)) {
        const text = (node.innerText || "").trim();
        if (text.length >= 8 && text.length <= 5000) best = node;
      }
    }
    return best || link;
  }

  function getTitle(card, id) {
    const candidates = [...card.querySelectorAll("h1,h2,h3,h4,[class*='title'],[data-testid*='title'],a[href*='/item/']")];
    let best = "";
    for (const el of candidates) {
      if (el.closest("button")) continue;
      const elId = el.matches("a[href]") ? itemId(el.href) : id;
      if (elId && elId !== id) continue;
      const value = (el.innerText || el.getAttribute("aria-label") || "").trim();
      if (value.length > best.length && value.length < 300) best = value;
    }
    return best;
  }

  function matchesAll(queryWords, title) {
    const titleWords = tokens(title);
    if (!queryWords.length || !titleWords.length) return false;
    return queryWords.every(q => titleWords.some(t => wordMatches(q, t)));
  }

  function restoreAll() {
    document.querySelectorAll(`[${HIDDEN_ATTR}]`).forEach(el => {
      el.style.removeProperty("display");
      el.removeAttribute(HIDDEN_ATTR);
    });
    document.documentElement.classList.remove("kufar-filter-active");
  }

  function apply() {
    scheduled = false;
    if (!enabled) { restoreAll(); return; }

    const query = getQuery();
    const queryWords = tokens(query);
    if (!queryWords.length) { restoreAll(); return; }
    lastQuery = query;

    // Снимаем старые скрытия перед повторной проверкой (например, после AJAX).
    restoreAll();

    const links = [...document.querySelectorAll('a[href*="/item/"]')];
    const seen = new Set();
    let hidden = 0;

    for (const link of links) {
      const id = itemId(link.href);
      if (!id || seen.has(id)) continue;
      seen.add(id);

      const card = findCard(link, id);
      if (card === link) continue; // Не прячем отдельную ссылку, если карточку определить не удалось.

      const title = getTitle(card, id);
      if (!title) continue;

      if (!matchesAll(queryWords, title)) {
        card.setAttribute(HIDDEN_ATTR, "1");
        card.style.setProperty("display", "none", "important");
        hidden++;
      }
    }

    document.documentElement.classList.toggle("kufar-filter-active", true);
    document.documentElement.dataset.kufarFilterQuery = lastQuery;
    document.documentElement.dataset.kufarFilterHidden = String(hidden);
  }

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(apply, 180);
  }

  function init() {
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = `[${HIDDEN_ATTR}]{display:none!important}`;
      document.head.appendChild(style);
    }

    chrome.storage.sync.get({ kufarFilterEnabled: true }, data => {
      enabled = data.kufarFilterEnabled !== false;
      schedule();
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "sync" && changes.kufarFilterEnabled) {
        enabled = changes.kufarFilterEnabled.newValue !== false;
        schedule();
      }
    });

    observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("input", event => {
      if (event.target instanceof HTMLInputElement) schedule();
    }, true);
    window.addEventListener("popstate", schedule);
    window.addEventListener("pageshow", schedule);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
