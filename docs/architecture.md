# アーキテクチャ設計

## 全体構成

Chrome拡張機能 Manifest V3 の3層アーキテクチャ。

```
+------------------+     chrome.scripting      +-------------------------+
|   popup/         |  ---------------------->  |  content/               |
|   (UI層)         |                           |  collector.js（汎用）    |
|   - popup.html   |                           |  pixiv_collector.js     |  ※ファイル名は歴史的経緯
|   - popup.js     |  <----------------------  |  selector.js            |
|   - popup.css    |     収集結果を返却         |  (収集層)               |
+------------------+                           +-------------------------+
        |
        | chrome.runtime.sendMessage
        v
+---------------------------+
|  background/              |
|  service_worker.js        |
|  (処理層)                 |
|  - ダウンロード            |
|  - 進捗管理               |
|  - fetch + base64変換     |
|  - declarativeNetRequest  |
+---------------------------+
```

## Content Script の構成

| ファイル | 役割 | 注入方式 |
|---------|------|---------|
| `content/collector.js` | 汎用の画像URL収集（DOM解析） | `chrome.scripting.executeScript` で動的注入 |
| `content/pixiv_collector.js` | 専用サイト向けの画像URL収集（サイトAPI使用） | 同上（特定ドメイン検出時） |
| `content/selector.js` | エリア選択モード（ホバーハイライト + クリックでセレクタ生成） | 同上 |

## サイト判定ロジック

popup.js でドメインを判定し、使用するコレクターを切り替え:

```
特定ドメイン検出 → pixiv_collector.js + 'collectPixivImages'
それ以外         → collector.js + 'collectImages'
```

## 通信フロー

### 0. エリア選択フロー
```
[ユーザー] 「選択」ボタンクリック
    |
[popup.js] chrome.scripting.executeScript() で selector.js を注入
    |
[selector.js] マウスホバーで要素をハイライト表示
    |
[ユーザー] 記事エリアをクリック（この時点でpopupは閉じる）
    |
[selector.js] CSSセレクタを生成 → chrome.storage.local に直接保存
    |
[次回popup起動時] storage からセレクタを復元して入力欄に表示
```

### 1. 画像収集フロー（汎用）
```
[ユーザー] 「収集開始」クリック
    |
[popup.js] collector.js を注入 → collectImages メッセージ送信
    |
[collector.js] DOM解析で画像URLを収集（img, srcset, lazy-load, bg-image等）
    |
[collector.js] sendResponse() で結果を返却
    |
[popup.js] プレビュー表示・件数更新
```

### 1-P. 画像収集フロー（専用サイト）
```
[ユーザー] 「収集開始」クリック
    |
[popup.js] pixiv_collector.js を注入 → collectPixivImages メッセージ送信
    |
[pixiv_collector.js] 作品ページ: サイトAPIで原寸URL取得
                     一覧ページ: 作品リンクを収集 → 各作品のAPIを叩く
    |
[pixiv_collector.js] sendResponse() で結果を返却（needsReferer: true 付き）
    |
[popup.js] プレビュー表示・件数更新
```

### 2. ダウンロードフロー
```
[ユーザー] 「一括ダウンロード」クリック
    |
[popup.js] startDownload メッセージ送信（images, hostname, pageTitle）
    |
[service_worker.js] フォルダ名生成（重複チェック付き）
    |  ダウンロード状態を chrome.storage.local に保存
    |  バッチ処理開始（5件ずつ）
    |
    |--- needsReferer: true の場合 ---
    |  fetch(url) → arrayBuffer → base64 → data URL → chrome.downloads
    |  (declarativeNetRequest で Referer ヘッダー自動付与)
    |
    |--- 通常の場合 ---
    |  chrome.downloads.download(url) で直接ダウンロード
    |
    |  各ファイルの完了を chrome.downloads.onChanged で待機
    |  500ms間隔で次のファイルへ
    |
[popup.js] downloadProgress / downloadComplete メッセージで進捗表示更新
```

## メッセージング設計

### メッセージ型

| action | 送信元 | 送信先 | データ |
|--------|--------|--------|--------|
| `startSelector` | popup | selector.js | なし |
| `collectImages` | popup | collector.js | `{ selector? }` |
| `collectPixivImages` | popup | pixiv_collector.js | `{ selector? }` |
| `startDownload` | popup | service_worker | `{ images, hostname, pageTitle }` |
| `downloadProgress` | service_worker | popup | `{ current, total }` |
| `downloadComplete` | service_worker | popup | `{ success, failed }` |

注: selector.jsの結果は `chrome.storage.local` に直接保存（popupが閉じているため）

## 権限設計（manifest.json）

```json
{
  "permissions": [
    "downloads",              // ファイルダウンロード
    "activeTab",              // アクティブタブへのアクセス
    "scripting",              // Content Scriptの動的注入
    "storage",                // 設定・状態の保存
    "declarativeNetRequest"   // 特定CDN用Refererヘッダー付与
  ],
  "host_permissions": [
    "<all_urls>"              // 全サイト対応
  ]
}
```

## 状態管理

- **popup.js**: 収集した画像リスト、UI状態をローカル変数で管理
- **service_worker.js**: ダウンロード状態を `chrome.storage.local` の `dlState` キーで永続化
  - `queue`: ダウンロード待ちの画像リスト
  - `folder`: 保存先フォルダ名
  - `index`: 現在の処理位置
  - `success` / `failed`: 成功・失敗カウント
- **chrome.storage.local**: ユーザー設定の永続化
  - エリアセレクタ: `selector:{hostname}` キーでホスト名ごとに保存
  - declarativeNetRequest: 特定CDN用のRefererルール（動的ルール ID: 1）
