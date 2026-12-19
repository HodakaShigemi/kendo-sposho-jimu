# Apps Script API の接続検証

初回の接続検証には開発者の個人 Google アカウントで新規作成した専用リソースとテストデータだけを使う。本番の許可対象は団専用アカウントに限る。検証環境に実名や実際の回答を持ち込まない。

事務局全員が同じ団アカウントで大会概要を読み書きする。アカウント単位で認証するため、更新した個人の特定や、個人別にコメントを見せ分ける機能には別の仕組みが必要。

## 検証環境

1. 開発者の個人アカウントで検証用スプレッドシートを新規作成し、共有を制限する。「接続確認」タブの A1 に文字列 `GAS-PROBE-V1`、B1 に数値 `0` を直接入力する。
2. 同じ個人アカウント所有の検証専用スタンドアロン Apps Script に [Code.gs](../apps-script/Code.gs) の `UserError_`、`respond_`、`requireTeamAccount_` と [Probe.gs](../apps-script/Probe.gs) の `checkConnection` だけを配置する。検証用の認証エラーは検証アカウントを案内する。スクリプトプロパティの `TEAM_EMAIL` に検証用の個人アカウント、`PROBE_SPREADSHEET_ID` に新規シートの ID を設定する。検証プロジェクトの `SPREADSHEET_ID` は空にして業務データへの接続を無効にする。既存試用版の .clasp.json はそのプロジェクトを指すため、検証用に上書きしない。
3. スクリプトのマニフェストは V8 とし、[既存設定](../apps-script/appsscript.json) の oauthScopes（userinfo.email、spreadsheets）を明示する。`executionApi.access` は `MYSELF` とする。検証ではウェブアプリ用のデプロイは不要。検証専用の標準 Google Cloud プロジェクトを作り、Apps Script API を有効化する。
4. 同じ Cloud プロジェクトで OAuth 同意画面を設定する。公開ステータスはテストのままとし、テストユーザーに検証用の個人アカウントだけを登録する。ウェブアプリ用 OAuth クライアントの承認済み JavaScript 生成元に `http://127.0.0.1:5174` を登録する。スプレッドシートの認可スコープはアカウントのシート全般に及ぶ。検証コードが参照するのは指定の検証シートだけ。
5. Apps Script のプロジェクト設定で、同意画面を設定した Cloud プロジェクトの番号を指定して関連付ける。「デプロイ」から API 実行可能形式で、実行できるユーザーを自分だけにしてデプロイする。API 実行用デプロイ ID を控える。既存ウェブアプリの URL やスクリプト ID とは用途が異なる。

## 接続前の確認

[ユーザーデータに関するポリシー](https://developers.google.com/terms/api-services-user-data-policy?hl=ja)への開発者の同意と、利用者によるアプリへのアクセス許可は別の手続き。本人確認にメールアドレスを使い、[openById](https://developers.google.com/apps-script/reference/spreadsheet/spreadsheet-app#openById(String)) には `spreadsheets` が必要。OAuth の許可は全スプレッドシートの閲覧・編集・作成・削除に及ぶ。検証コードは A1・B1 の読み取りと B1 の更新に限定する。接続前にクライアントとデプロイが検証用プロジェクトのものか確認する。

## 確認操作

`npm ci --ignore-scripts` 後、`npm run dev -- --port 5174 --strictPort` を実行する。[接続確認画面](http://127.0.0.1:5174/gas-check.html) にウェブ用クライアント ID と API 実行用デプロイ ID を入力し、Google で接続する。パスワード・クライアントシークレット・トークンの入力は不要。アクセストークンはページのメモリのみで扱う。「接続を終了」はローカルのトークンを破棄する。Google 側の同意解除はアカウント設定から行う。

- 検証用の個人アカウントで連番と応答時間が表示されることを確認。2タブで同じ連番を読み、片方で更新する。書き込み後の別リクエストで同じ新しい連番を取得したときだけ成功を表示する。
- もう片方から古い連番で更新すると競合が表示され、更新ボタンが無効になる。「読み込み」で連番が一度だけ増えたことと更新ボタンの復帰を確認する。応答が途切れた場合も再接続して結果を確認する。
- 別アカウントの取得・更新を拒否することを確認する。記録には連番、所要時間、成否だけを残す。
- ローカル検証後に専用 HTTPS 環境とスマートフォンで OAuth の往復を確認する。通常の AWS モック用ビルドは検証ページを含まない。

### 連番テストの中断と別アカウントの確認

- 「Google で接続」でアカウント選択をキャンセルする。読み込みと更新の両方が無効であることを確認する。再接続して検証用アカウントを選び、連番が表示されたら「接続を終了」を押し、表示が消えて両操作が無効に戻ることを確認する。この確認では連番を更新する必要はない。
- 許可外の確認には本人が使用できる別のテストアカウントを使う。テストユーザー追加・権限拡大は行わない。Google の認可画面での拒否、API 呼び出し時の拒否、スクリプト内のアカウント不一致を区別する。単に画面を閉じた場合や通信失敗は拒否の証拠にならない。
- 許可外のアカウントで連番が見えたら更新せず接続を終了する。記録にはアカウント名、認証情報、接続用 ID を含めない。

## HTTPS 検証用のビルドと実機確認

1. 通常のモックや本番から独立した、検証者だけが開ける HTTPS の配信先を用意する。検証用 OAuth クライアントの承認済み JavaScript 生成元にその生成元を登録する。テストユーザーと API 実行者の範囲は広げない。
2. 次の例のホストを置き換えて実行する。生成元にパスや末尾のスラッシュを含めない。

   ```sh
   PROBE_ORIGIN=https://probe.example.invalid npm run build:probe
   ```

3. `web/probe-dist/` の中身だけを専用サイトのルートに配置する。HTTPS と `Cache-Control: no-store` を使い、Service Worker の管理対象から外す。ビルドにはアカウント、クライアント ID、デプロイ ID を埋め込まない。生成元の照合は誤配信対策であり、閲覧者の認証は配信側で行う。
4. iPhone の Safari で `/gas-check.html` を開く。上の確認操作に加え、認証画面から戻れること、キャンセル後の再接続、接続終了後の操作禁止を確認する。検証後は検証専用の配信と不要な生成元登録を解除する。

### 自動検証の範囲

`npm run build` 後に `npm run test:browser` を実行する。追加の WebKit 確認は `npx playwright install webkit` の後に `npm run test:browser -- --browser=webkit gas-check.spec.cjs` で行う。HTTPS テストは一時証明書とループバック上の異なる2ポートを使う。証明書の検証を省略するのは模擬応答を使うテスト内だけ。実 OAuth、公開証明書の信頼性、実機の動作は別に確認する。

[Apps Script API の要件](https://developers.google.com/apps-script/api/how-tos/execute?hl=ja)・[scripts.run](https://developers.google.com/apps-script/api/reference/rest/v1/scripts/run)・[Google Identity Services](https://developers.google.com/identity/oauth2/web/guides/use-token-model)

## AWS 検証サイトの運用

既存モックと別の CloudFormation スタック `tournament-dashboard-probe` を portfolio の us-west-2 に作成する。料金は S3、CloudFront、CloudFront Functions の使用量に応じて発生し得る。スタックは非公開の S3、専用の CloudFront と OAC、閲覧要求を認証する関数を含む。配信の Basic 認証は Google の認可とは別に行う。

1. 既存モックと同じ AWS アカウントへの接続を確認する。SSO 期限切れの場合は `aws sso login --profile portfolio` を実行する。
2. README のテスト・型検査・通常ビルド・ブラウザ確認後、ルートで `node scripts/publish-aws-probe.mjs` を実行する。初回に利用者名 `probe` のランダムなパスワードをローカルの `~/.config/tournament-dashboard-probe/password` に生成する。パスワードをソースや共有文書に転載しない。ファイルを失うと次回配信時に新しいパスワードに切り替わる。
3. スクリプトは専用生成元で再ビルドし、HTML と JS だけを配置する。各 URL で未認証時の 401、認証後の 200、no-store、ファイル内容の一致を検査する。失敗時はスタック状態を確認し、配信反映後に再実行する。正常終了後、出力 URL の生成元を Google 側で登録し、上の実機確認を行う。
4. 同じスタックに[大会概要と参加確認](dashboard-api.md#aws-の接続版と実機確認)を配信している。両方の検証が終了したときに限り、検証用の OAuth 生成元を解除し、専用スタックの ProbeBucket を確認した上で空にして専用スタックを削除する。モック用スタックは対象外。
