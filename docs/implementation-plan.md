# 実装計画

## フェーズ一覧

| フェーズ | 内容 | 成果物 | 状態 |
|---------|------|--------|------|
| 1 | 基盤構築 | manifest.json, アイコン | 完了 |
| 2 | UI作成 | popup.html, popup.css, popup.js | 完了 |
| 3 | エリア選択 | selector.js | 完了 |
| 4 | 画像収集（汎用） | collector.js | 完了 |
| 5 | ダウンロード処理 | service_worker.js | 完了 |
| 6 | 結合・動作確認 | 全体の通信接続と動作テスト | 完了 |
| 7 | 専用サイト対応 | pixiv_collector.js, fetch+Referer対応 | 完了 |
| 8 | UX改善 | プレビュー件数制限, DL完了待ち, フォルダ名改善 | 完了 |

---

## 実装済み機能の詳細

### フェーズ1: 基盤構築
- Manifest V3形式の `manifest.json`
- 権限: `downloads`, `activeTab`, `scripting`, `storage`, `declarativeNetRequest`
- `host_permissions`: `<all_urls>`（全サイト対応）
- アイコン: 16x16, 48x48, 128x128

### フェーズ2: UI作成
- ポップアップ幅360px
- エリアセレクタ入力欄 + 選択ボタン + 解除ボタン
- 収集開始ボタン、一括ダウンロードボタン
- プレビューエリア（グリッド表示）+ 表示件数切替（0/10/20/全件）
- プログレスバー + 進捗テキスト + ステータスメッセージ

### フェーズ3: エリア選択
- `selector.js`: マウスホバーハイライト + クリックでセレクタ生成
- ESCキーでキャンセル
- `chrome.storage.local` にホスト名ごとに保存（popupが閉じた後も保存可能）

### フェーズ4: 画像収集（汎用）
- `collector.js`: img src, srcset, 遅延読み込み属性, picture/source, a[href], background-image
- 小さい画像（50px未満）を除外、data:/blob: URLを除外
- DOM順に連番ファイル名: `001_元のファイル名.jpg`

### フェーズ5: ダウンロード処理
- `service_worker.js`: バッチ処理（5件ずつ）、500ms間隔
- `chrome.downloads.onChanged` でダウンロード完了を待機
- 進捗を `chrome.storage.local` に永続化（Service Worker再起動対応）
- フォルダ名: `dl-images/{サイト名}_{ページタイトル}/`（重複時は連番付き）

### フェーズ7: 専用サイト対応
- `pixiv_collector.js`: サイトAPIで原寸画像URLを取得
- 作品ページ: 単ページ・複数ページの両方に対応
- 一覧ページ: 作品リンクを収集し、各作品のAPIから原寸URLを取得
- ダウンロード: Service Workerでfetch → base64 data URL → chrome.downloads
- `declarativeNetRequest` で特定CDNにRefererヘッダーを自動付与

### フェーズ8: UX改善
- プレビュー表示件数制限（デフォルト10件、0/10/20/全件から選択）
- ダウンロード完了を待ってから次のファイルへ（`chrome.downloads.onChanged` 監視）
- フォルダ名をサイト名+ページタイトルに変更（重複時は連番）

---

## 解決済みの技術課題

| 課題 | 解決策 |
|------|--------|
| popupが閉じてselector結果を受信できない | storageに直接保存する方式に変更 |
| Service Worker内でURL.createObjectURLが使えない | base64 data URL方式に変更 |
| fetch APIでRefererヘッダーが設定できない | declarativeNetRequestで自動付与 |
| Content Scriptのfetchで特定CDNへのCORSエラー | Service Workerでfetch（host_permissionsでCORSバイパス） |
| chrome.alarmsのエラー | setTimeout + 再帰呼び出しに変更 |
| 大量画像のプレビューが重い | 表示件数を制限（デフォルト10件） |
| ダウンロードが完了前に次が開始される | onChangedリスナーで完了を待機 |
