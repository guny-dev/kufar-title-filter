(() => {
  "use strict";

  const HIDDEN_ATTR = "data-kufar-title-filter-hidden";
  const STYLE_ID = "kufar-title-filter-style";
  const STATUS_ID = "kufar-title-filter-status";

  let enabled = true;
  let observer;
  let scheduled = false;
  let lastQuery = "";
  let showingAll = false;
  let statusNode = null;

  function normalize(s) {
    return (s || "")
      .toLocaleLowerCase("ru")
      .replace(/ё/g, "е")
      .replace(/[^\\p{L}\\p{N}]+/gu, " ")
      .trim();
  }

  // Все слова запроса участвуют в фильтрации. Сравнение — только точное.
  function tokens(s) {
    const normalized = normalize(s);
    return normalized ? normalized.split(/\\s+/u) : [];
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
      const m = u.pathname.match(/\\/item\\/(\\d+)/i);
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
    const titleWords = new Set(tokens(title));
    if (!queryWords.length || !titleWords.size) return false;
    return queryWords.every(word => titleWords.has(word));
  }

  function restoreAll() {
    document.querySelectorAll(`[${HIDDEN_ATTR}]`).forEach(el => {
      el.style.removeProperty("display");
      el.removeAttribute(HIDDEN_ATTR);
    });
    document.documentElement.classList.remove("kufar-filter-active");
  }

  function ensureStatus() {
    if (!statusNode) {
      statusNode = document.createElement("button");
      statusNode.id = STATUS_ID;
      statusNode.type = "button";
      statusNode.setAttribute("aria-live", "polite");
      statusNode.setAttribute("aria-pressed", "false");
      statusNode.addEventListener("click", () => {
        if (statusNode.disabled) return;
        showingAll = !showingAll;
        apply();
      });
      document.documentElement.appendChild(statusNode);
    }
    return statusNode;
  }

  function apply() {
    scheduled = false;
    if (!enabled) {
      restoreAll();
      updateStatus(0, 0, false);
      return;
    }

    const query = getQuery();
    if (query !== lastQuery) showingAll = false;
    lastQuery = query;

    const queryWords = tokens(query);
    if (!queryWords.length) {
      restoreAll();
      updateStatus(0, 0, false);
      return;
    }

    // Снимаем старые скрытия перед повторной проверкой (например, после AJAX).
    restoreAll();

    const links = [...document.querySelectorAll('a[href*="/item/"]')];
    const seen = new Set();
    let hiddenCount = 0;
    let cardCount = 0;

    for (const link of links) {
      const id = itemId(link.href);
      if (!id || seen.has(id)) continue;
      seen.add(id);

      const card = findCard(link, id);
      if (card === link) continue; // Не прячем отдельную ссылку, если карточку определить не удалось.

      const title = getTitle(card, id);
      if (!title) continue;
      cardCount++;

      if (!matchesAll(queryWords, title)) {
        hiddenCount++;
        if (!showingAll) {
          card.setAttribute(HIDDEN_ATTR, "1");
          card.style.setProperty("display", "none", "important");
        }
      }
    }

    document.documentElement.classList.toggle("kufar-filter-active", true);
    document.documentElement.dataset.kufarFilterQuery = lastQuery;
    document.documentElement.dataset.kufarFilterHidden = String(hiddenCount);
    updateStatus(hiddenCount, cardCount, true);
  }

  function updateStatus(hiddenCount, cardCount, hasQuery) {
    const status = ensureStatus();
    if (!enabled) {
      status.textContent = "Фильтр Kufar выключен";
    } else if (!hasQuery) {
      status.textContent = "Фильтр Kufar: поисковый запрос не найден";
    } else if (showingAll) {
      status.textContent = `Фильтр Kufar: показаны все объявления (${hiddenCount} отфильтровано) · нажмите, чтобы скрыть`;
    } else {
      status.textContent = `Фильтр Kufar: скрыто ${hiddenCount} из ${cardCount} · нажмите, чтобы показать`;
    }

    status.disabled = !enabled || !hasQuery || hiddenCount === 0;
    status.setAttribute("aria-pressed", String(showingAll));
    status.title = status.disabled
      ? "Фильтр объявлений Kufar"
      : showingAll
        ? "Нажмите, чтобы снова скрыть неподходящие объявления"
        : "Нажмите, чтобы временно показать все объявления";
    status.style.display = cardCount || !hasQuery || !enabled ? "block" : "none";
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
      style.textContent = `
        [${HIDDEN_ATTR}] { display: none !important; }
        #${STATUS_ID} {
          position: fixed;
          z-index: 2147483647;
          left: 50%;
          bottom: 16px;
          transform: translateX(-50%);
          max-width: calc(100vw - 32px);
          padding: 10px 16px;
          border: 1px solid rgba(255,255,255,.22);
          border-radius: 8px;
          background: #222;
          color: #fff;
          box-shadow: 0 2px 12px rgba(0,0,0,.28);
          font: 13px/1.4 Arial, sans-serif;
          cursor: pointer;
          white-space: normal;
        }
        #${STATUS_ID}:disabled { cursor: default; opacity: .82; }
      `;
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

    observer = new MutationObserver(records => {
      const relevant = records.some(record =>
        !statusNode || !(record.target === statusNode || statusNode.contains(record.target))
      );
      if (relevant) schedule();
    });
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
