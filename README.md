# Image Bulk Downloader

Webページ上の画像を一括ダウンロードするChrome拡張機能。

## 機能

- **画像の自動収集** — ページ内の `<img>`, `srcset`, 遅延読み込み属性, `background-image` など多様なソースから画像URLを抽出
- **エリア選択** — マウス操作で収集範囲を指定可能（ホスト名ごとに記憶）
- **プレビュー** — 収集した画像のサムネイル一覧を確認してからダウンロード
- **一括ダウンロード** — サーバー負荷に配慮した間隔制御付き

## インストール

### 開発者モード

1. このリポジトリをクローン
   ```bash
   git clone https://github.com/e-suzuno/image-bulk-downloader.git
   ```
2. Chromeで `chrome://extensions/` を開く
3. 「デベロッパーモード」をON
4. 「パッケージ化されていない拡張機能を読み込む」からリポジトリのフォルダを選択

### Releaseから導入

1. [Releases](../../releases) から `extension.zip` をダウンロード
2. 解凍して、上記と同様にフォルダを読み込む

## 使い方

1. ダウンロードしたいページを開く
2. ツールバーの拡張機能アイコンをクリック
3. 必要に応じて「選択」ボタンで収集エリアを指定
4. 「収集開始」をクリック → 画像のプレビューが表示される
5. 「一括ダウンロード」をクリック → `dl-images/{サイト名}_{ページタイトル}/` に保存

## ダウンロード先

```
Chromeのダウンロードフォルダ/
└── dl-images/
    └── {サイト名}_{ページタイトル}/
        ├── 001_image1.jpg
        ├── 002_image2.png
        └── ...
```

同名フォルダが既にある場合は `_1`, `_2`... と連番が付きます。

## 構成

```
├── manifest.json          # 拡張機能の設定（Manifest V3）
├── popup/                 # UI層
│   ├── popup.html
│   ├── popup.js
│   └── popup.css
├── content/               # 収集層（Content Scripts）
│   ├── collector.js       # 汎用の画像URL収集
│   ├── pixiv_collector.js # 専用サイト向け収集
│   └── selector.js        # エリア選択モード
├── background/            # 処理層
│   └── service_worker.js  # ダウンロード・進捗管理
└── icons/
```

## 必要な権限

| 権限 | 用途 |
|------|------|
| `downloads` | ファイルのダウンロード |
| `activeTab` | 現在のタブへのアクセス |
| `scripting` | Content Scriptの動的注入 |
| `storage` | セレクタ・状態の保存 |
| `declarativeNetRequest` | Refererヘッダーの自動付与 |

