// popup.js - ポップアップのメインロジック

document.addEventListener('DOMContentLoaded', async () => {
  // UI要素
  const selectorInput = document.getElementById('selectorInput');
  const selectAreaBtn = document.getElementById('selectAreaBtn');
  const clearAreaBtn = document.getElementById('clearAreaBtn');
  const collectBtn = document.getElementById('collectBtn');
  const downloadBtn = document.getElementById('downloadBtn');
  const previewArea = document.getElementById('previewArea');
  const countDisplay = document.getElementById('countDisplay');
  const progressSection = document.getElementById('progressSection');
  const progressBar = document.getElementById('progressBar');
  const progressText = document.getElementById('progressText');
  const statusText = document.getElementById('statusText');
  const previewLimit = document.getElementById('previewLimit');
  const previewMore = document.getElementById('previewMore');

  let collectedImages = [];

  // 保存済みセレクタの復元（エリア選択後のポップアップ再開時にも反映される）
  await restoreSelector();
  if (selectorInput.value) {
    setStatus(`エリア設定済み: ${selectorInput.value}`, 'success');
  }

  // --- エリア選択 ---

  selectAreaBtn.addEventListener('click', async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

      // selector.jsを注入
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['content/selector.js']
      });

      // 選択モード開始を指示
      await chrome.tabs.sendMessage(tab.id, { action: 'startSelector' });

      // ポップアップは閉じる前提 — ユーザーがページをクリックすると
      // selector.jsがstorageに保存し、次回ポップアップ起動時に復元される
    } catch (error) {
      setStatus(`エラー: ${error.message}`, 'error');
    }
  });

  clearAreaBtn.addEventListener('click', async () => {
    selectorInput.value = '';
    await saveSelector('');
    setStatus('エリア選択を解除しました');
  });

  // セレクタ入力欄の手動編集時に保存
  selectorInput.addEventListener('change', async () => {
    await saveSelector(selectorInput.value.trim());
  });

  // プレビュー表示件数の切り替え
  previewLimit.addEventListener('change', () => {
    displayPreview(collectedImages);
  });

  // --- 画像収集 ---

  collectBtn.addEventListener('click', async () => {
    try {
      setButtonState(collectBtn, '収集中...', true);
      disableAll(true);
      collectedImages = [];
      previewArea.innerHTML = '';
      countDisplay.textContent = '収集件数: 0 件';
      setStatus('画像を収集中...');

      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const hostname = new URL(tab.url).hostname;
      const isPixiv = hostname.includes('pixiv.net');

      // pixivの場合は専用コレクターを使用
      const scriptFile = isPixiv ? 'content/pixiv_collector.js' : 'content/collector.js';
      const actionName = isPixiv ? 'collectPixivImages' : 'collectImages';

      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: [scriptFile]
      });

      const selector = selectorInput.value.trim() || null;
      const response = await chrome.tabs.sendMessage(tab.id, {
        action: actionName,
        selector: selector
      });

      if (response && response.images) {
        collectedImages = response.images;
        displayPreview(collectedImages);
        countDisplay.textContent = `収集件数: ${collectedImages.length} 件`;
        downloadBtn.disabled = collectedImages.length === 0;

        if (collectedImages.length > 0) {
          setStatus(`${collectedImages.length} 件の画像を見つけました`, 'success');
        } else {
          setStatus('画像が見つかりませんでした', 'error');
        }
      } else {
        setStatus('収集結果を取得できませんでした', 'error');
      }
    } catch (error) {
      setStatus(`収集エラー: ${error.message}`, 'error');
    } finally {
      setButtonState(collectBtn, '収集開始', false);
      disableAll(false);
    }
  });

  // --- ダウンロード ---

  downloadBtn.addEventListener('click', async () => {
    if (collectedImages.length === 0) return;

    try {
      setButtonState(downloadBtn, 'ダウンロード中...', true);
      disableAll(true);
      progressSection.style.display = 'block';
      progressBar.style.width = '0%';
      progressText.textContent = `0 / ${collectedImages.length} 件完了`;
      setStatus('ダウンロード中...');

      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const hostname = new URL(tab.url).hostname;

      // Service Workerにダウンロード指示を送信
      const response = await chrome.runtime.sendMessage({
        action: 'startDownload',
        images: collectedImages,
        hostname: hostname,
        pageTitle: tab.title || ''
      });

      if (!response || !response.success) {
        throw new Error(response?.error || 'ダウンロード開始に失敗しました');
      }
    } catch (error) {
      setStatus(`エラー: ${error.message}`, 'error');
      setButtonState(downloadBtn, '一括ダウンロード', false);
      disableAll(false);
    }
  });

  // --- Service Worker / Content Scriptからのメッセージ受信 ---

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'downloadProgress') {
      const { current, total } = message;
      const percent = Math.round((current / total) * 100);
      progressBar.style.width = `${percent}%`;
      progressText.textContent = `${current} / ${total} 件完了`;
      setStatus(`ダウンロード中... ${percent}%`);
    }

    if (message.action === 'downloadComplete') {
      const { success, failed } = message;
      progressBar.style.width = '100%';
      if (failed > 0) {
        setStatus(`完了: 成功 ${success} 件, 失敗 ${failed} 件`, 'error');
      } else {
        setStatus(`${success} 件のダウンロードが完了しました`, 'success');
      }
      setButtonState(downloadBtn, '一括ダウンロード', false);
      disableAll(false);
    }

    // selectorResult / selectorCancelled は不要
    // （ページクリック時にpopupは閉じているため、storageに直接保存する方式に変更済み）
  });

  // --- ヘルパー関数 ---

  function displayPreview(images) {
    previewArea.innerHTML = '';
    previewMore.style.display = 'none';

    const limit = parseInt(previewLimit.value, 10);
    // 0 = 非表示、-1 = すべて、正数 = その件数まで
    if (limit === 0 || images.length === 0) return;

    const showCount = limit === -1 ? images.length : Math.min(limit, images.length);
    const toShow = images.slice(0, showCount);

    toShow.forEach(({ url }) => {
      const img = document.createElement('img');
      img.src = url;
      img.loading = 'lazy';
      img.title = url;
      img.addEventListener('error', () => { img.style.display = 'none'; });
      previewArea.appendChild(img);
    });

    const remaining = images.length - showCount;
    if (remaining > 0) {
      previewMore.textContent = `他 ${remaining} 件`;
      previewMore.style.display = 'block';
    }
  }

  async function saveSelector(selector) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const hostname = new URL(tab.url).hostname;
    const key = `selector:${hostname}`;
    if (selector) {
      await chrome.storage.local.set({ [key]: selector });
    } else {
      await chrome.storage.local.remove(key);
    }
  }

  async function restoreSelector() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const hostname = new URL(tab.url).hostname;
      const key = `selector:${hostname}`;
      const result = await chrome.storage.local.get(key);
      if (result[key]) {
        selectorInput.value = result[key];
      }
    } catch {
      // タブ情報が取れない場合は無視
    }
  }

  function setStatus(text, type = '') {
    statusText.textContent = text;
    statusText.className = 'status';
    if (type) statusText.classList.add(type);
  }

  function setButtonState(btn, text, disabled) {
    btn.textContent = text;
    btn.disabled = disabled;
  }

  function disableAll(disabled) {
    selectAreaBtn.disabled = disabled;
    collectBtn.disabled = disabled;
    if (!disabled && collectedImages.length > 0) {
      downloadBtn.disabled = false;
    } else if (disabled) {
      downloadBtn.disabled = true;
    }
  }
});
