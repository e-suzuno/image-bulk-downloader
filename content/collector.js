// collector.js - ページ上の画像URL収集（Content Script）

(() => {
  // 多重初期化防止 — フラグをリセットして再注入時も動作するようにする
  window.__collectorInitialized = true;

  // 小さい画像を除外する閾値（ピクセル）
  const MIN_SIZE = 50;

  // 遅延読み込み系の属性名リスト
  const LAZY_ATTRS = ['data-src', 'data-original', 'data-lazy-src', 'data-lazy', 'data-url'];

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'collectImages') {
      try {
        const images = collectImageUrls(message.selector);
        sendResponse({ images });
      } catch (error) {
        sendResponse({ images: [], error: error.message });
      }
    }
    return true;
  });

  /**
   * 指定エリア（またはページ全体）から画像URLを収集
   */
  function collectImageUrls(selector) {
    const root = selector ? document.querySelector(selector) : document;
    if (!root) return [];

    const seen = new Set();
    const results = [];

    // 1. <img> タグ — src, srcset, 遅延読み込み属性
    root.querySelectorAll('img').forEach(img => {
      // 小さい画像（アイコン等）を除外
      if (img.complete && img.naturalWidth > 0 && img.naturalWidth < MIN_SIZE && img.naturalHeight < MIN_SIZE) {
        return;
      }

      // src
      if (img.src) {
        addImage(img.src, seen, results);
      }

      // srcset（最も大きい画像を取得）
      if (img.srcset) {
        const bestUrl = parseSrcsetBest(img.srcset);
        if (bestUrl) addImage(bestUrl, seen, results);
      }

      // 遅延読み込み属性
      for (const attr of LAZY_ATTRS) {
        const val = img.getAttribute(attr);
        if (val) addImage(val, seen, results);
      }
    });

    // 2. <picture> / <source> タグ
    root.querySelectorAll('source[srcset]').forEach(source => {
      const bestUrl = parseSrcsetBest(source.srcset);
      if (bestUrl) addImage(bestUrl, seen, results);
    });

    // 3. <a> タグの href で画像ファイルへのリンク
    root.querySelectorAll('a[href]').forEach(a => {
      if (isImageUrl(a.href)) {
        addImage(a.href, seen, results);
      }
    });

    // 4. CSS の background-image
    root.querySelectorAll('*').forEach(el => {
      const bgImage = getComputedStyle(el).backgroundImage;
      if (bgImage && bgImage !== 'none') {
        const matches = bgImage.matchAll(/url\(["']?(.*?)["']?\)/g);
        for (const match of matches) {
          if (match[1]) addImage(match[1], seen, results);
        }
      }
    });

    // 5. 遅延読み込み属性を持つ任意の要素（img以外のdiv等）
    for (const attr of LAZY_ATTRS) {
      root.querySelectorAll(`[${attr}]`).forEach(el => {
        if (el.tagName === 'IMG') return; // imgは上で処理済み
        const val = el.getAttribute(attr);
        if (val && isImageUrl(val)) {
          addImage(val, seen, results);
        }
      });
    }

    return results;
  }

  /**
   * srcset属性から最も大きい画像のURLを取得
   */
  function parseSrcsetBest(srcset) {
    if (!srcset) return null;
    const candidates = srcset.split(',').map(s => {
      const parts = s.trim().split(/\s+/);
      const url = parts[0];
      const descriptor = parts[1] || '1x';
      // サイズ記述子（例: 800w, 2x）から数値を抽出
      const size = parseFloat(descriptor) || 1;
      return { url, size };
    });
    // 最も大きいものを返す
    candidates.sort((a, b) => b.size - a.size);
    return candidates[0]?.url || null;
  }

  /**
   * URLが画像っぽいかを判定（拡張子ベース）
   */
  function isImageUrl(url) {
    if (!url) return false;
    return /\.(jpe?g|png|gif|webp|bmp|svg|avif)([?#].*)?$/i.test(url);
  }

  /**
   * URLを正規化して重複チェックし、結果に追加
   */
  function addImage(rawUrl, seen, results) {
    if (!rawUrl || rawUrl.startsWith('data:') || rawUrl.startsWith('blob:')) return;

    let url;
    try {
      url = new URL(rawUrl, document.location.href).href;
    } catch {
      return;
    }

    if (seen.has(url)) return;
    seen.add(url);

    // DOM順の連番を付与（001_元のファイル名.jpg）
    const num = String(results.length + 1).padStart(3, '0');
    const origName = extractFilename(url);
    const filename = `${num}_${origName}`;
    results.push({ url, filename });
  }

  /**
   * URLからファイル名を抽出
   */
  function extractFilename(url) {
    try {
      const parsed = new URL(url);
      const segments = parsed.pathname.split('/');
      let name = decodeURIComponent(segments[segments.length - 1]);
      // ファイル名が空や拡張子がない場合はデフォルト
      if (!name || !name.includes('.')) {
        name = `image_${Date.now()}.jpg`;
      }
      return name;
    } catch {
      return `image_${Date.now()}.jpg`;
    }
  }
})();
