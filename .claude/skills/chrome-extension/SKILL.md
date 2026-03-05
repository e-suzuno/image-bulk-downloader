---
name: chrome-extension
description: >
  Chrome拡張機能（Manifest V3）の開発ガイド。manifest.jsonの設定、Service Worker、Content Script、
  Popup UI、chrome.* APIの使い方、メッセージング設計、権限設計をカバーする。
  Chrome拡張のコードを書く・修正する時、manifest.jsonを編集する時、chrome.* APIを使う時、
  Content ScriptやService Workerを実装する時に必ずこのスキルを参照すること。
  「拡張機能」「manifest」「content script」「service worker」「popup」「chrome.downloads」
  「chrome.storage」「chrome.scripting」「chrome.runtime」などのキーワードが出たら積極的に使う。
user-invocable: false
---

# Chrome拡張機能開発ガイド（Manifest V3）

このスキルはChrome拡張機能をManifest V3で開発する際のリファレンスとして機能する。
Manifest V2は対象外。Firefox/Safariの拡張機能も対象外。

## Manifest V3 の基本構成

### manifest.json テンプレート

```json
{
  "manifest_version": 3,
  "name": "拡張機能名",
  "version": "1.0",
  "description": "説明",
  "permissions": [],
  "host_permissions": [],
  "action": {
    "default_popup": "popup/popup.html",
    "default_icon": "icons/icon.png"
  },
  "background": {
    "service_worker": "background/service_worker.js"
  },
  "content_scripts": [
    {
      "matches": ["https://example.com/*"],
      "js": ["content/script.js"]
    }
  ],
  "icons": {
    "16": "icons/icon16.png",
    "48": "icons/icon48.png",
    "128": "icons/icon128.png"
  }
}
```

### permissions（よく使うもの）

| パーミッション | 用途 | 備考 |
|--------------|------|------|
| `activeTab` | アクティブタブへのアクセス | ユーザー操作時のみ有効。最小権限で推奨 |
| `scripting` | Content Scriptの動的注入 | `chrome.scripting.executeScript()` に必要 |
| `storage` | データの永続化 | `chrome.storage.local` / `chrome.storage.sync` |
| `downloads` | ファイルのダウンロード | `chrome.downloads.download()` に必要 |
| `tabs` | タブ情報へのアクセス | URL取得等。`activeTab` で代替可能な場合はそちらを使う |
| `alarms` | 定期実行 | `setTimeout` の代替。Service Workerは長時間実行できないため |
| `notifications` | デスクトップ通知 | `chrome.notifications.create()` に必要 |
| `contextMenus` | 右クリックメニュー | `chrome.contextMenus.create()` に必要 |

### host_permissions

特定のサイトにアクセスする場合に必要。Content Scriptの `matches` とは別に、
Service Workerからfetchする場合などに指定する。

```json
"host_permissions": [
  "https://example.com/*",
  "https://*.example.com/*"
]
```

パターンの書き方：
- `*://example.com/*` — HTTP/HTTPS両方
- `https://*.example.com/*` — サブドメインを含む
- `<all_urls>` — 全URL（審査が厳しくなるので避ける）

## 3層アーキテクチャ

Manifest V3のChrome拡張は3つのレイヤーで構成される。

### 1. Popup（UI層）

ツールバーアイコンをクリックした時に表示されるUI。

```
popup/
├── popup.html   # UI構造
├── popup.js     # ロジック
└── popup.css    # スタイル
```

**重要な制約：**
- ポップアップを閉じるとJSの状態は消える → 永続化には `chrome.storage` を使う
- inline scriptは使えない（CSP制約）→ 外部JSファイルにする
- `popup.html` から `popup.js` を読み込む: `<script src="popup.js"></script>`

**popup.html の例：**
```html
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <link rel="stylesheet" href="popup.css">
</head>
<body>
  <div id="app">
    <button id="startBtn">開始</button>
    <div id="status"></div>
  </div>
  <script src="popup.js"></script>
</body>
</html>
```

### 2. Service Worker（Background / 処理層）

バックグラウンドで動作する処理エンジン。Manifest V3ではBackground Pageの代わりにService Workerを使う。

**重要な制約：**
- DOMにアクセスできない（`document`, `window` は使えない）
- アイドル状態が続くと停止される（30秒〜5分）→ 状態の永続化が必要
- 長時間実行するタスクは `chrome.alarms` で分割する
- `fetch` は使えるが、CORSの制約を受ける

**manifest.jsonでの登録：**
```json
"background": {
  "service_worker": "background/service_worker.js"
}
```

**Service Workerの基本パターン：**
```javascript
// メッセージリスナー
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'doSomething') {
    handleTask(message.data)
      .then(result => sendResponse({ success: true, data: result }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true; // 非同期レスポンスを返す場合は必ず true を返す
  }
});

// インストール時の初期化
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    // 初回インストール時の処理
  }
});
```

### 3. Content Script（ページ操作層）

対象ページのDOMにアクセスできるスクリプト。

**2つの注入方法：**

#### 静的注入（manifest.json で指定）
```json
"content_scripts": [
  {
    "matches": ["https://example.com/*"],
    "js": ["content/script.js"],
    "css": ["content/style.css"],
    "run_at": "document_idle"
  }
]
```

#### 動的注入（chrome.scripting API）
```javascript
// popup.js や service_worker.js から実行
const results = await chrome.scripting.executeScript({
  target: { tabId: tab.id },
  files: ['content/collector.js']
});
// results[0].result に返り値が入る
```

**重要な制約：**
- ページのJSとは隔離された環境で動作する（Isolated World）
- ページの変数・関数には直接アクセスできない
- DOMは共有される → DOM操作は可能
- `chrome.*` APIのうち使えるのは `chrome.runtime`（メッセージング用）のみ

**Content Scriptの基本パターン：**
```javascript
// DOMから情報を収集して返す
(() => {
  const images = document.querySelectorAll('img');
  const urls = [...images]
    .map(img => img.src)
    .filter(src => src && !src.startsWith('data:'));
  return urls;
})();
```

## メッセージング

拡張機能の各コンポーネント間はメッセージングで通信する。

### 基本パターン：sendMessage / onMessage

```javascript
// 送信側（popup → service_worker）
const response = await chrome.runtime.sendMessage({
  action: 'startDownload',
  data: { urls: imageUrls }
});

// 受信側（service_worker）
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'startDownload') {
    processDownload(message.data.urls);
    sendResponse({ status: 'started' });
  }
  return true; // 非同期の場合は true
});
```

### Content Script ↔ 他のコンポーネント

```javascript
// Content Script → Service Worker/Popup
chrome.runtime.sendMessage({ action: 'result', data: collectedData });

// Popup → Content Script（タブ指定が必要）
chrome.tabs.sendMessage(tabId, { action: 'collect' });
```

### 非同期レスポンスの注意点

`onMessage` リスナーで非同期処理を行う場合、`return true` を忘れるとレスポンスが届かない。
これはManifest V3で最もよくあるバグの一つ。

```javascript
// NG: return true がないので sendResponse が呼ばれる前にポートが閉じる
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  fetch(msg.url).then(r => r.json()).then(data => sendResponse(data));
});

// OK: return true で非同期を宣言
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  fetch(msg.url).then(r => r.json()).then(data => sendResponse(data));
  return true;
});
```

## chrome.storage API

データの永続化に使う。ポップアップを閉じても、Service Workerが停止しても、データが残る。

```javascript
// 保存
await chrome.storage.local.set({ key: 'value', settings: { theme: 'dark' } });

// 取得
const result = await chrome.storage.local.get(['key', 'settings']);
console.log(result.key); // 'value'

// 削除
await chrome.storage.local.remove('key');

// 変更監視
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && changes.settings) {
    console.log('設定が変更された:', changes.settings.newValue);
  }
});
```

`local` vs `sync`:
- `local` — ローカルのみ。容量制限 10MB
- `sync` — Googleアカウントで同期。容量制限 100KB

## chrome.downloads API

ファイルをダウンロードする。

```javascript
// 基本的なダウンロード
const downloadId = await chrome.downloads.download({
  url: 'https://example.com/image.jpg',
  filename: 'images/photo.jpg',  // Downloadsフォルダからの相対パス
  conflictAction: 'uniquify'     // 同名ファイルがあれば連番を付ける
});

// ダウンロード完了の監視
chrome.downloads.onChanged.addListener((delta) => {
  if (delta.state && delta.state.current === 'complete') {
    console.log(`ダウンロード完了: ${delta.id}`);
  }
});
```

### 連続ダウンロード時のレート制限

サーバー負荷を避けるため、ダウンロード間に適切な待機時間を設ける。

```javascript
async function downloadWithDelay(urls, delayMs = 500) {
  for (const url of urls) {
    await chrome.downloads.download({ url });
    await new Promise(resolve => setTimeout(resolve, delayMs));
  }
}
```

## chrome.scripting API

Content Scriptを動的に注入する。

```javascript
// JSファイルを注入
const results = await chrome.scripting.executeScript({
  target: { tabId: tab.id },
  files: ['content/collector.js']
});

// インラインの関数を注入
const results = await chrome.scripting.executeScript({
  target: { tabId: tab.id },
  func: (selector) => {
    return document.querySelectorAll(selector).length;
  },
  args: ['.article img']
});

// CSSを注入
await chrome.scripting.insertCSS({
  target: { tabId: tab.id },
  css: '.highlight { outline: 2px solid red; }'
});
```

## よくあるパターンと落とし穴

### 1. Service Workerの停止対策

Service Workerは非アクティブ状態が続くと停止する。長時間実行タスクは分割する。

```javascript
// NG: 100枚の画像を一気にダウンロード → 途中でService Workerが停止する可能性
async function downloadAll(urls) {
  for (const url of urls) {
    await download(url);
    await sleep(1000);
  }
}

// OK: chrome.alarms で分割実行するか、進捗を storage に保存してリカバリ可能にする
async function downloadBatch(urls, startIndex = 0) {
  const BATCH_SIZE = 10;
  const batch = urls.slice(startIndex, startIndex + BATCH_SIZE);
  for (const url of batch) {
    await download(url);
    await sleep(500);
  }
  // 進捗を保存
  await chrome.storage.local.set({ downloadProgress: startIndex + batch.length });
  if (startIndex + BATCH_SIZE < urls.length) {
    // 次のバッチをアラームで予約
    chrome.alarms.create('nextBatch', { delayInMinutes: 0.1 });
  }
}
```

### 2. CSP（Content Security Policy）

Manifest V3ではセキュリティポリシーが厳しい：
- インラインスクリプト禁止（`<script>alert(1)</script>` は動かない）
- `eval()` 禁止
- リモートスクリプトの読み込み禁止
- すべてのJSは拡張機能パッケージ内のファイルから読み込む

### 3. 動的注入時の戻り値

`chrome.scripting.executeScript` の戻り値は配列で、各要素に `result` プロパティがある。

```javascript
const results = await chrome.scripting.executeScript({
  target: { tabId },
  func: () => document.title
});
// results[0].result === "ページのタイトル"
```

Content Scriptファイルを `files` で注入する場合、ファイルの最後の式の値が `result` になる。
明示的に値を返したい場合は即時関数 (IIFE) で囲む。

### 4. ページ遷移後のContent Script

SPAサイトでは `chrome.tabs.onUpdated` を使ってページ遷移を検出する。

```javascript
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.url.includes('example.com')) {
    // ページ遷移完了後に処理を実行
  }
});
```

## デバッグ

### Service Worker
1. `chrome://extensions/` を開く
2. 拡張機能の「Service Worker」リンクをクリック → DevToolsが開く
3. Console, Network, Sources タブで確認

### Content Script
1. 対象ページでDevToolsを開く（F12）
2. Console パネルで、上部のドロップダウンから拡張機能のコンテキストを選択
3. Sources パネルの「Content scripts」セクションにもコードが表示される

### Popup
1. ツールバーの拡張アイコンを右クリック → 「ポップアップを検証」
2. DevToolsが開き、PopupのHTML/JS/CSSをデバッグできる

### よくあるエラーと対処

| エラー | 原因 | 対処 |
|--------|------|------|
| `Uncaught (in promise) Error: Could not establish connection` | 受信側のリスナーがない | `onMessage` リスナーが正しく登録されているか確認 |
| `The message port closed before a response was received` | `return true` の欠落 | 非同期処理では `return true` を追加 |
| `Cannot access contents of url` | 権限不足 | `host_permissions` にURLパターンを追加 |
| `service worker registration failed` | JSの構文エラー | Service Workerファイルの構文を確認 |

## ディレクトリ構成のベストプラクティス

```
extension/
├── manifest.json
├── popup/
│   ├── popup.html
│   ├── popup.js
│   └── popup.css
├── content/
│   └── *.js          # Content Script（機能ごとに分割可）
├── background/
│   └── service_worker.js
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
└── utils/             # 共通ユーティリティ（必要に応じて）
    └── *.js
```

Content Scriptは用途ごとにファイルを分割し、必要なものだけ注入するのが良い。
全てを1ファイルにまとめると、不要なコードまでページに注入されてしまう。
