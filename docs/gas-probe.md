# 団専用アカウントの接続検証

事務局全員が同じ団アカウントで大会概要を読み書きする。アカウント単位で認証するため、更新した個人の特定や、個人別にコメントを見せ分ける機能には別の仕組みが必要。

## 検証環境

1. 団アカウントで検証用スプレッドシートを新規作成し、共有を制限する。「接続確認」タブの A1 に文字列 `GAS-PROBE-V1`、B1 に数値 `0` を直接入力する。
2. 団アカウント所有の検証専用スタンドアロン Apps Script に `apps-script/Code.gs` と `Probe.gs` を配置する。スクリプトプロパティに `TEAM_EMAIL` と `PROBE_SPREADSHEET_ID` を設定する。検証プロジェクトの `SPREADSHEET_ID` は空にして業務データへの接続を無効にする。既存試用版の .clasp.json はそのプロジェクトを指すため、検証用に上書きしない。
3. スクリプトのマニフェストは V8 とし、[既存設定](../apps-script/appsscript.json) の oauthScopes（userinfo.email、spreadsheets）を明示する。検証ではウェブアプリ用のデプロイは不要。標準 Google Cloud プロジェクトを関連付け、Google Apps Script API を有効化する。
4. 同じ Cloud プロジェクトで OAuth 同意画面を設定し、テストユーザーに団アカウントを登録する。ウェブアプリ用 OAuth クライアントの承認済み JavaScript 生成元に `http://127.0.0.1:5174` を登録する。スプレッドシートの認可スコープはアカウントのシート全般に及ぶ。検証コードが参照するのは指定の検証シートだけ。
5. Apps Script の「デプロイ」から API 実行可能形式で、実行できるユーザーを自分だけにしてデプロイする。API 実行用デプロイ ID を控える。既存ウェブアプリの URL やスクリプト ID とは用途が異なる。

## 確認操作

`npm ci --ignore-scripts` 後、`npm run dev -- --port 5174 --strictPort` を実行する。[接続確認画面](http://127.0.0.1:5174/gas-check.html) にウェブ用クライアント ID と API 実行用デプロイ ID を入力し、Google で接続する。パスワード・クライアントシークレット・トークンの入力は不要。アクセストークンはページのメモリのみで扱う。「接続を終了」はローカルのトークンを破棄する。Google 側の同意解除はアカウント設定から行う。

- 団アカウントで連番と応答時間が表示されることを確認。2タブで同じ連番を読み、片方で更新する。書き込み後の別リクエストで同じ新しい連番を取得したときだけ成功を表示する。
- もう片方から古い連番で更新すると失敗し、再接続後の連番は一度だけ増える。応答が途切れた場合も再接続して結果を確認する。
- 別アカウントの取得・更新を拒否することを確認する。記録には連番、所要時間、成否だけを残す。
- ローカル検証後に専用 HTTPS 環境とスマートフォンで OAuth の往復を確認する。通常の AWS モック用ビルドは検証ページを含まない。

[Apps Script API の要件](https://developers.google.com/apps-script/api/how-tos/execute?hl=ja)・[scripts.run](https://developers.google.com/apps-script/api/reference/rest/v1/scripts/run)・[Google Identity Services](https://developers.google.com/identity/oauth2/web/guides/use-token-model)
