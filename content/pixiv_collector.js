// pixiv_collector.js - pixiv専用の画像URL収集（Content Script）

(() => {
  window.__pixivCollectorInitialized = true;

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'collectPixivImages') {
      collectPixivImages(message.selector)
        .then(images => sendResponse({ images }))
        .catch(error => sendResponse({ images: [], error: error.message }));
      return true;
    }
  });

  /**
   * pixivページから画像URLを収集
   * - 作品ページ (/artworks/{id}) → そのページの原寸画像を取得
   * - 一覧ページ → ページ内のartworksリンクを収集し、各作品のAPIを叩く
   */
  async function collectPixivImages(selector) {
    const url = location.href;
    const artworkMatch = url.match(/\/artworks\/(\d+)/);

    if (artworkMatch) {
      // 単一作品ページ
      return await collectSingleArtwork(artworkMatch[1]);
    }

    // 一覧ページ（ユーザーページ、検索結果、ブックマーク等）
    return await collectFromListing(selector);
  }

  /**
   * 単一作品ページから画像を取得
   */
  async function collectSingleArtwork(illustId) {
    const data = await fetchIllustData(illustId);
    if (!data) return [];

    const results = [];

    if (data.pageCount === 1) {
      // 単ページイラスト
      const url = data.urls?.original;
      if (url) {
        const filename = `001_${extractFilename(url)}`;
        results.push({ url, filename, needsReferer: true });
      }
    } else {
      // 複数ページ（漫画等）
      const pages = await fetchIllustPages(illustId);
      pages.forEach((page, i) => {
        const url = page.urls?.original;
        if (url) {
          const num = String(i + 1).padStart(3, '0');
          const filename = `${num}_${extractFilename(url)}`;
          results.push({ url, filename, needsReferer: true });
        }
      });
    }

    return results;
  }

  /**
   * 一覧ページからartworksリンクを収集し、各作品の原寸画像を取得
   */
  async function collectFromListing(selector) {
    const root = selector ? document.querySelector(selector) : document;
    if (!root) return [];

    // artworksリンクを収集（重複排除）
    const illustIds = new Set();
    root.querySelectorAll('a[href*="/artworks/"]').forEach(a => {
      const match = a.href.match(/\/artworks\/(\d+)/);
      if (match) illustIds.add(match[1]);
    });

    if (illustIds.size === 0) return [];

    const results = [];
    let globalIndex = 0;

    // 各作品のAPIを順番に叩く（サーバー負荷軽減）
    for (const illustId of illustIds) {
      try {
        const data = await fetchIllustData(illustId);
        if (!data) continue;

        if (data.pageCount === 1) {
          const url = data.urls?.original;
          if (url) {
            globalIndex++;
            const num = String(globalIndex).padStart(3, '0');
            const filename = `${num}_${extractFilename(url)}`;
            results.push({ url, filename, needsReferer: true });
          }
        } else {
          const pages = await fetchIllustPages(illustId);
          for (const page of pages) {
            const url = page.urls?.original;
            if (url) {
              globalIndex++;
              const num = String(globalIndex).padStart(3, '0');
              const filename = `${num}_${extractFilename(url)}`;
              results.push({ url, filename, needsReferer: true });
            }
          }
        }

        // API呼び出し間に少し待機
        await sleep(300);
      } catch (error) {
        console.warn(`pixiv作品 ${illustId} の取得に失敗:`, error);
      }
    }

    return results;
  }

  /**
   * pixiv Ajax APIからイラスト情報を取得
   */
  async function fetchIllustData(illustId) {
    try {
      const resp = await fetch(`https://www.pixiv.net/ajax/illust/${illustId}`, {
        credentials: 'include'
      });
      if (!resp.ok) return null;
      const json = await resp.json();
      return json.body || null;
    } catch {
      return null;
    }
  }

  /**
   * 複数ページ作品の全ページURL取得
   */
  async function fetchIllustPages(illustId) {
    try {
      const resp = await fetch(`https://www.pixiv.net/ajax/illust/${illustId}/pages`, {
        credentials: 'include'
      });
      if (!resp.ok) return [];
      const json = await resp.json();
      return json.body || [];
    } catch {
      return [];
    }
  }

  /**
   * URLからファイル名を抽出
   */
  function extractFilename(url) {
    try {
      const parsed = new URL(url);
      const segments = parsed.pathname.split('/');
      let name = decodeURIComponent(segments[segments.length - 1]);
      if (!name || !name.includes('.')) {
        name = `image_${Date.now()}.jpg`;
      }
      return name;
    } catch {
      return `image_${Date.now()}.jpg`;
    }
  }

  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
})();
