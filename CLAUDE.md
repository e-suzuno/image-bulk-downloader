# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 前提条件
- 回答は必ず日本語でしてください
- 変更量が200行を超える可能性がある場合は、事前に確認をとってください
- 大きな変更を加える場合、まず計画を立てて提案してください

## プロジェクト概要

Webサイト上の画像を手動で1枚ずつ保存する手間を省き、自動で一括ダウンロードするChrome拡張機能。
自分専用・手動操作前提のツール。

## 技術スタック

- **言語**: JavaScript (Manifest V3)
- **主要API**:
  - `chrome.downloads` - ファイルのダウンロード
  - `chrome.scripting` - Content Scriptの動的実行
  - `chrome.storage` - 設定・ダウンロード状態の保存
  - `chrome.declarativeNetRequest` - 特定CDN用Refererヘッダー付与

## アーキテクチャ

3層構成: **popup（UI層）** → **content script（収集層）** → **service worker（処理層）**

### 通信フロー
1. popup.js が `chrome.scripting.executeScript` でContent Scriptを動的注入
2. Content Scriptがページ上の画像URLを収集し `sendResponse` で返却
3. popup.js が `chrome.runtime.sendMessage` でService Workerにダウンロード指示
4. Service Workerが `chrome.downloads` でバッチダウンロード、進捗をpopupに通知

### サイト別コレクター切り替え
- popup.jsでドメイン判定し、専用サイトなら `pixiv_collector.js`、それ以外は `collector.js` を注入
- 専用サイト: サイトAPIで原寸URL取得、`needsReferer: true` フラグ付与
- Referer必須の画像DL: Service Workerでfetch → base64 data URL変換 → chrome.downloads（declarativeNetRequestでReferer付与）

### エリア選択の注意点
- ページクリック時にpopupは閉じるため、selector.jsはstorage経由で結果を保存（メッセージ送信不可）

## ディレクトリ構成

```
/
├── manifest.json            # 拡張機能の設定（Manifest V3）
├── popup/
│   ├── popup.html           # UIポップアップ
│   ├── popup.js             # ポップアップのメインロジック
│   └── popup.css            # スタイル
├── content/
│   ├── collector.js         # 汎用の画像URL収集（DOM解析）
│   ├── pixiv_collector.js   # 専用サイト向けの画像URL収集（サイトAPI使用）
│   └── selector.js          # エリア選択モード（ホバーハイライト）
├── background/
│   └── service_worker.js    # ダウンロード処理・進捗管理
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
└── docs/
    ├── specifications.md    # 機能仕様書
    ├── architecture.md      # アーキテクチャ設計
    └── implementation-plan.md # 実装計画
```

## コーディング規約

- Manifest V3 に準拠する
- `async/await` を使った非同期処理
- エラーハンドリングを必ず実装する
- コメントは日本語でOK

## 注意事項

- サイトの利用規約を遵守すること
- サーバーへの過度なリクエストを避けること（DL間隔500ms、API呼び出し間隔300ms）
- ダウンロードしたコンテンツは私的利用の範囲内で使用すること
- Service Worker内では `URL.createObjectURL` が使えない（DOM APIのため）
- fetch APIでは `Referer` ヘッダーを直接設定できない（禁止ヘッダー）→ `declarativeNetRequest` を使用
- Content Script (MV3) の `fetch` はページのオリジンを使うためCORS制約あり → Service Workerで `host_permissions` によりバイパス

## ワークフロー

1. **デフォルトでの計画モード**
   - 自明でないタスク（3ステップ以上、またはアーキテクチャ上の決定が必要）は必ず計画モードに入る
   - 問題が起きたら即座に停止して再計画。無理に進めない
   - 曖昧さを減らすため、事前に詳細な仕様を書く

2. **サブエージェント戦略**
   - メインのコンテキストウィンドウをきれいに保つため、サブエージェントを惜しみなく使用
   - 調査、探索、並行分析をサブエージェントにオフロード
   - 1つのサブエージェントにつき1つのタスクを割り当てる

3. **自己改善ループ**
   - ユーザーからの修正があった場合は必ず tasks/lessons.md に更新
   - 同じ過ちを防ぐためのルールを書き、反復改善する

4. **完了前の検証**
   - 動作することを証明せずにタスクを完了としない
   - テストを実行し、ログを確認し、正当性を実証する
   - 「スタッフエンジニアならこれを承認するか？」と自問する

5. **エレガンスの追求（バランス重視）**
   - 自明でない変更は「もっとエレガントな方法はないか？」と問う
   - シンプルで明白な修正ではオーバーエンジニアリングしない

6. **自律的なバグ修正**
   - バグ報告を受けたらただ修正する。手取り足取りの指示を求めない
   - ユーザーにコンテキストスイッチを一切要求しない

## タスク管理
- 計画を tasks/todo.md に書き、確認を得てから実装開始
- 進捗を追跡し、完了時に結果を文書化
- 修正を受けた後は tasks/lessons.md を更新

## 核となる原則
- **シンプルさ第一**: 変更を最小限にし、コードへの影響を抑える
- **手抜きなし**: 根本原因を見つける。一時しのぎの修正はしない
- **影響の最小化**: 必要な部分のみに触れ、バグの混入を避ける
