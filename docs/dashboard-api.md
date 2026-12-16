# 大会概要の Google 接続版（TASK-004）

既存の Apps Script ウェブアプリ、[連番の接続検証](gas-probe.md)、AWS のモックとは別のローカル検証用ビルド。実データを使わない。通常の `npm run build` は引き続きモックを出力する。接続版はモックに切り替わらず、Service Worker を登録しない。

## 検証環境の作成

1. ルートで `npm ci --ignore-scripts`、`npm run build:gas` を実行する。
2. 検証用の開発者個人アカウントで非共有のスプレッドシートを新規作成する。タブ名を `大会概要_v1` にして `build/dashboard-sample.tsv` のテキストを A1 から貼り付ける。A1 は `DASHBOARD-V1`、A2 以降は架空の大会ごとに JSON 文字列が1セルずつ入る。空行・数式は入れない。更新時は1大会49,000文字以内とする。
3. 同じアカウントでスタンドアロンの Apps Script を新規作成し、`build/gas-api/` の Dashboard.gs と appsscript.json だけを配置する。既存の .clasp.json や連番検証のプロジェクトは変更しない。スクリプトプロパティに `TEAM_EMAIL`（検証アカウント）と `DASHBOARD_SPREADSHEET_ID`（新規シートの ID）を設定する。
4. [連番検証の手順](gas-probe.md)に沿ってウェブ用 OAuth クライアントと同じ検証用の標準 Cloud プロジェクトに関連付ける。テストユーザーを検証アカウントに絞り、生成元に `http://127.0.0.1:5174` を登録する。実行者を自分だけにして API 実行可能形式でデプロイする。
5. シェルで下の仮値を置き換えて実行する。新しい API 実行用デプロイ ID を使う。両 ID は配信ファイルに含まれるため、秘密鍵・クライアントシークレット・トークンを設定しない。ID の実値もコミットしない。

```sh
VITE_GOOGLE_CLIENT_ID=sample.apps.googleusercontent.com VITE_GAS_DEPLOYMENT_ID=sample npm run build:connected
npm run preview:connected
```

[接続版を開く](http://127.0.0.1:5174/connected.html)。トークンはページのメモリだけに保持し、「接続を終了」で破棄する。Google 側の同意は残る。認可は本人確認用のメールと全スプレッドシートへの読み書きを含む。設定したシートだけを操作する。

## 確認項目と制約

- Google 接続後、2タブで同一業務を開く。片方で概要を変更し、再接続後にも反映されること、他方で異なる変更を保存すると競合し、最新情報と入力を比較できることを確認する。通信断や認証切れで成功表示を出さない。許可外のアカウントでも読み書きが拒否されることを確認する。
- `dashboardRead()` は一覧を一括取得する。`dashboardPatch(reference, request)` は [共通形式](../contracts/README.md) の差分を受け、実行者と有効ユーザーを照合し、スクリプトロック内で版を検査する。保存後は対象セルを再読込する。同じ変更の再送は更新しない。
- ブラウザの fetch と共通応答で no-store を指定する。共通応答の headers は scripts.run の結果内の値で、Google が返す HTTP ヘッダーは実通信で確認が必要。
- シート所有者は直接編集でき、スクリプトロックも直接編集には効かない。団アカウントだけを許可する本番に移る前に、直接編集を防ぐ構成を決める。候補は保存先と実行主体を事務局から分離し、認証済みのサーバーだけに書き込みを許可する方法。現構成のまま本番利用しない。
