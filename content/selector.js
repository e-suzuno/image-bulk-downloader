// selector.js - エリア選択モード（Content Script）

(() => {
  // 多重初期化防止
  if (window.__selectorInitialized) return;
  window.__selectorInitialized = true;

  let isSelecting = false;
  let currentHighlight = null;
  const HIGHLIGHT_STYLE = '2px solid #4A90D9';
  const HIGHLIGHT_BG = 'rgba(74, 144, 217, 0.1)';

  // メッセージリスナー
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'startSelector') {
      startSelectMode();
      sendResponse({ success: true });
    }
    if (message.action === 'cancelSelector') {
      cancelSelectMode();
      sendResponse({ success: true });
    }
  });

  function startSelectMode() {
    isSelecting = true;
    document.addEventListener('mouseover', onMouseOver, true);
    document.addEventListener('mouseout', onMouseOut, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKeyDown, true);
    document.body.style.cursor = 'crosshair';
  }

  function cancelSelectMode() {
    isSelecting = false;
    removeHighlight();
    document.removeEventListener('mouseover', onMouseOver, true);
    document.removeEventListener('mouseout', onMouseOut, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKeyDown, true);
    document.body.style.cursor = '';
  }

  function onMouseOver(e) {
    if (!isSelecting) return;
    e.stopPropagation();
    const el = e.target;
    if (el === document.body || el === document.documentElement) return;
    applyHighlight(el);
  }

  function onMouseOut(e) {
    if (!isSelecting) return;
    e.stopPropagation();
    removeHighlight();
  }

  function onClick(e) {
    if (!isSelecting) return;
    e.preventDefault();
    e.stopPropagation();

    const el = e.target;
    const selector = generateSelector(el);

    cancelSelectMode();

    // Service Worker経由でstorageに保存（popupは閉じているため直接送れない）
    const hostname = location.hostname;
    const key = `selector:${hostname}`;
    chrome.storage.local.set({ [key]: selector });
  }

  function onKeyDown(e) {
    if (!isSelecting) return;
    if (e.key === 'Escape') {
      cancelSelectMode();
    }
  }

  // ハイライト表示
  function applyHighlight(el) {
    removeHighlight();
    currentHighlight = el;
    el.dataset.__origOutline = el.style.outline;
    el.dataset.__origBg = el.style.backgroundColor;
    el.style.outline = HIGHLIGHT_STYLE;
    el.style.backgroundColor = HIGHLIGHT_BG;
  }

  function removeHighlight() {
    if (!currentHighlight) return;
    currentHighlight.style.outline = currentHighlight.dataset.__origOutline || '';
    currentHighlight.style.backgroundColor = currentHighlight.dataset.__origBg || '';
    delete currentHighlight.dataset.__origOutline;
    delete currentHighlight.dataset.__origBg;
    currentHighlight = null;
  }

  // CSSセレクタの自動生成
  function generateSelector(el) {
    // idがあればそれを使う
    if (el.id) {
      return `#${CSS.escape(el.id)}`;
    }

    // クラス名の組み合わせで一意なセレクタを構築
    const path = [];
    let current = el;

    while (current && current !== document.body && current !== document.documentElement) {
      let selector = current.tagName.toLowerCase();

      if (current.id) {
        selector = `#${CSS.escape(current.id)}`;
        path.unshift(selector);
        break;
      }

      if (current.className && typeof current.className === 'string') {
        const classes = current.className.trim().split(/\s+/)
          .filter(c => c && !c.startsWith('__'))
          .slice(0, 3);
        if (classes.length > 0) {
          selector += '.' + classes.map(c => CSS.escape(c)).join('.');
        }
      }

      // 同一セレクタの兄弟要素がある場合は :nth-child を付加
      const parent = current.parentElement;
      if (parent) {
        const siblings = [...parent.children].filter(
          s => s.tagName === current.tagName
        );
        if (siblings.length > 1) {
          const index = siblings.indexOf(current) + 1;
          selector += `:nth-child(${index})`;
        }
      }

      path.unshift(selector);
      current = current.parentElement;
    }

    const fullSelector = path.join(' > ');

    // 生成したセレクタが一意かチェック
    try {
      const matches = document.querySelectorAll(fullSelector);
      if (matches.length === 1) return fullSelector;
    } catch {
      // セレクタが無効な場合はフォールバック
    }

    return fullSelector;
  }
})();
