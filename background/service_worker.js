// service_worker.js - ダウンロード処理（バッチ + 進捗永続化）

const BATCH_SIZE = 5;
const DELAY_MS = 500;

// pixiv CDN用のRefererルールを設定（Service Worker起動時）
setupPixivRefererRule();

// メッセージリスナー
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'startDownload') {
    startDownload(message.images, message.hostname, message.pageTitle)
      .then(() => sendResponse({ success: true }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true; // 非同期レスポンス
  }
});

/**
 * ダウンロード開始 — 状態を保存してバッチ実行
 */
async function startDownload(images, hostname, pageTitle) {
  const folder = await generateFolderName(hostname, pageTitle);

  await chrome.storage.local.set({
    dlState: {
      queue: images,
      folder: folder,
      index: 0,
      success: 0,
      failed: 0
    }
  });

  await processNextBatch();
}

/**
 * 次のバッチを処理
 */
async function processNextBatch() {
  const data = await chrome.storage.local.get('dlState');
  const state = data.dlState;
  if (!state) return;

  const { queue, folder, index: startIndex } = state;
  let { success, failed } = state;

  if (startIndex >= queue.length) {
    notifyComplete(success, failed);
    await chrome.storage.local.remove('dlState');
    return;
  }

  const batch = queue.slice(startIndex, startIndex + BATCH_SIZE);

  for (let i = 0; i < batch.length; i++) {
    const image = batch[i];
    try {
      if (image.needsReferer) {
        // pixiv: Service Workerでfetch → data URL → ダウンロード
        // host_permissionsによりCORSバイパス、declarativeNetRequestでReferer付与
        await fetchAndDownload(image.url, `${folder}/${image.filename}`);
      } else {
        await downloadFile(image.url, `${folder}/${image.filename}`);
      }
      success++;
    } catch (error) {
      console.error(`ダウンロード失敗: ${image.url}`, error);
      failed++;
    }

    // 進捗通知
    notifyProgress(startIndex + i + 1, queue.length);

    // サーバー負荷軽減のため待機（最後の1件は待たない）
    if (i < batch.length - 1) {
      await sleep(DELAY_MS);
    }
  }

  const newIndex = startIndex + batch.length;

  // 進捗を保存
  await chrome.storage.local.set({
    dlState: { ...state, index: newIndex, success, failed }
  });

  if (newIndex < queue.length) {
    // 少し待ってから次のバッチを実行
    await sleep(DELAY_MS);
    await processNextBatch();
  } else {
    notifyComplete(success, failed);
    await chrome.storage.local.remove('dlState');
  }
}

/**
 * ファイルをダウンロードし、完了まで待つ
 */
function downloadFile(url, filename) {
  return new Promise((resolve, reject) => {
    chrome.downloads.download(
      { url, filename, conflictAction: 'uniquify' },
      (downloadId) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }

        // ダウンロード完了を待つ
        function onChanged(delta) {
          if (delta.id !== downloadId || !delta.state) return;

          if (delta.state.current === 'complete') {
            chrome.downloads.onChanged.removeListener(onChanged);
            resolve(downloadId);
          } else if (delta.state.current === 'interrupted') {
            chrome.downloads.onChanged.removeListener(onChanged);
            reject(new Error(`ダウンロード中断: ${delta.error?.current || 'unknown'}`));
          }
        }

        chrome.downloads.onChanged.addListener(onChanged);
      }
    );
  });
}

/**
 * Service Workerでfetchし、data URLに変換してダウンロード
 * host_permissionsによりCORSバイパス、declarativeNetRequestでReferer付与
 */
async function fetchAndDownload(url, filename) {
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`fetch失敗: ${resp.status} ${resp.statusText}`);
  }

  const contentType = resp.headers.get('content-type') || 'application/octet-stream';
  const buffer = await resp.arrayBuffer();
  const base64 = arrayBufferToBase64(buffer);
  const dataUrl = `data:${contentType};base64,${base64}`;

  await downloadFile(dataUrl, filename);
}

/**
 * ArrayBufferをBase64文字列に変換
 */
function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * pixiv CDN (i.pximg.net) へのリクエストにRefererヘッダーを付与するルールを設定
 */
async function setupPixivRefererRule() {
  const RULE_ID = 1;
  try {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: [RULE_ID],
      addRules: [{
        id: RULE_ID,
        priority: 1,
        action: {
          type: 'modifyHeaders',
          requestHeaders: [{
            header: 'Referer',
            operation: 'set',
            value: 'https://www.pixiv.net/'
          }]
        },
        condition: {
          urlFilter: '||i.pximg.net',
          resourceTypes: ['xmlhttprequest', 'other']
        }
      }]
    });
  } catch (error) {
    console.warn('Refererルール設定失敗:', error);
  }
}

/**
 * サブフォルダ名を生成（サイト名_ページタイトル、重複時は連番付き）
 */
async function generateFolderName(hostname, pageTitle) {
  const siteName = hostname.replace(/^www\./, '').replace(/\./g, '_');
  const safeTitle = sanitizeForFilename(pageTitle || 'untitled');
  const baseName = `dl-images/${siteName}_${safeTitle}`;

  // 過去のダウンロード履歴から同名フォルダの使用回数を確認
  const existingCount = await countExistingFolders(baseName);
  if (existingCount === 0) {
    return baseName;
  }
  return `${baseName}_${existingCount}`;
}

/**
 * 文字列をフォルダ名に使える形にサニタイズ
 */
function sanitizeForFilename(str) {
  return str
    .replace(/[\\/:*?"<>|]/g, '_')  // ファイルシステムで使えない文字
    .replace(/\s+/g, '_')           // 空白をアンダースコアに
    .replace(/_+/g, '_')            // 連続アンダースコアを1つに
    .replace(/^_|_$/g, '')          // 先頭・末尾のアンダースコア除去
    .slice(0, 100);                 // 長すぎるタイトルを制限
}

/**
 * 過去のダウンロード履歴から同じフォルダプレフィックスの数を数える
 */
async function countExistingFolders(baseName) {
  const results = await chrome.downloads.search({ filenameRegex: `.*`, limit: 0 });
  const folders = new Set();
  const prefix = baseName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  for (const item of results) {
    if (!item.filename) continue;
    // パス区切りを正規化
    const normalized = item.filename.replace(/\\/g, '/');
    // baseName そのもの、または baseName_数字 にマッチ
    const match = normalized.match(new RegExp(`(${prefix}(?:_\\d+)?)\/`));
    if (match) {
      folders.add(match[1]);
    }
  }
  return folders.size;
}

/**
 * 進捗通知
 */
function notifyProgress(current, total) {
  chrome.runtime.sendMessage({
    action: 'downloadProgress',
    current,
    total
  }).catch(() => {}); // popupが閉じている場合のエラーを無視
}

/**
 * 完了通知
 */
function notifyComplete(success, failed) {
  chrome.runtime.sendMessage({
    action: 'downloadComplete',
    success,
    failed
  }).catch(() => {});
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}
