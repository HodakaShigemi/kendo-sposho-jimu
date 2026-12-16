# 大会準備ダッシュボード

上戸田剣道スポーツ少年団の事務局向け大会準備ダッシュボードです。**今後は Android・iOS の両方で利用する PWA として開発します。** 採用済みのコンパクトなカード形式を引き継ぎ、ホーム画面から起動して、大会ごとの並行業務の状況と次の行動を確認できるようにします。

実装方針と工程は [企画メモ](企画メモ.md) を参照してください。

## 現在できていること

| 対象 | 現状 | 参照先 |
| --- | --- | --- |
| Apps Script 版 | 大会一覧・詳細、概要更新、利用者の権限判定、更新競合の検出を実装 | `apps-script/` と本書の初期設定手順 |
| PWA 向けの共通部分 | JSON Schema、業務判定、入力・整合性の検証、メモリ上のモックを実装 | [接続手順](contracts/README.md) |
| 自動検証 | 49件の Node テスト、16件のブラウザテスト、型検査・ビルド、GitHub CI と main の必須チェック | [自動検証の運用](docs/automated-checks.md) |
| PWA の骨組み | `web/` にモックで操作できる一覧・詳細・概要更新、Manifest・アイコン・静的ファイル用 Service Worker を実装 | [TASK-003](tasks/TASK-003-pwa-shell.md) |
| PWA の実 API | [Google 接続版](docs/dashboard-api.md)で開発者アカウントの専用シートへの保存を確認。[案 A の運用手順](docs/sheet-operations.md)を採用。本番未配信 | [TASK-004](tasks/TASK-004-authenticated-api.md) |
| 参加確認機能 | 新春剣道大会の「参加確認」を展開し「出欠・CSV 取り込み」で名簿照合・確認・確定・再取得が可能。[仮名で試す](docs/dashboard-api.md#参加確認を試す) | [参加確認の接続タスク](tasks/TASK-005-participation-integration.md) |

Apps Script 版は既存の保存・通信処理を使い、`shared/` のモジュールにはまだ切り替えていません。PWA と Vite + TypeScript は採用済みです。開発者の個人アカウントの専用環境で、ローカルの Chrome から Apps Script API の認証・読み書き・競合拒否を確認しました。許可アカウント不一致時の実 API の拒否も確認済みです。専用 HTTPS ビルドを用意し、ローカル HTTPS では Google の応答を模擬して検証しました。AWS の認証付き検証サイトへ配信し、Google 側に生成元を登録済みです。AWS 検証サイトで PC と iPhone の Safari から Google 接続と連番更新を確認済みです。Android の Chrome は未確認です。本番は団専用アカウントに限定します。[検証手順](docs/gas-probe.md)を参照してください。アプリの権限と、公開コードリポジトリの閲覧権限は別に扱います。

## スマートフォンで接続版を試す

認証付き AWS 検証サイトの `/connected.html` に大会準備画面を配信しました。[実機確認と再配信の手順](docs/dashboard-api.md#aws-の接続版と実機確認)を参照してください。連番テストと同じ閲覧認証を使います。仮名データ専用です。iPhone では利用者がGoogle ログイン、大会一覧の表示、業務概要の変更・保存、ホーム画面への追加・起動を確認済みです。CSV 取り込みと Android での動作は確認待ちです。

## 開発の進め方

- エージェント共通の開発指示は [AGENTS.md](AGENTS.md)、団の業務資料は [AGENT.md](AGENT.md) に分けています。
- 開発作業は [タスク一覧と運用方法](tasks/README.md) に従い、[タスクのひな型](tasks/TEMPLATE.md) に目的・範囲・完了条件・確認結果を記録します。
- 構成の比較・推奨案・共通 API の形式は [PWA 設計案](docs/pwa-architecture.md) にまとめています。推奨案の提出と、サービスの採用・課金・移行の実施は区別します。
- [TASK-002：共通データ・API のスキーマとモック](tasks/TASK-002-shared-contracts.md) は実装済みです。画面や個別業務から使う方法は [共通部分の接続手順](contracts/README.md) を参照してください。Google 接続版は専用環境で検証済みです。
- CI の設定は [TASK-006](tasks/TASK-006-automated-checks.md) で用意し、GitHub 上で3環境すべてのテスト合格を確認しました。main への統合はPR経由とし、管理者も3つの必須チェックに従います。[自動検証の運用](docs/automated-checks.md) を参照してください。Worktree による並行開発と、自動での次タスク起動は未導入です。

## PWA の開発方針

- 初版は、ホーム画面からの起動、オンラインでの大会・業務の閲覧と更新、参加確認機能との接続を対象にします。参加確認は、既存の「調整さん」から必要なときに CSV を取り込む方式です。
- 事務局全員が団専用 Google アカウントで大会概要を読み書きします。権限は画面表示だけでなく、データを返す処理・保存する処理でも確認します。
- 画面を PWA 用の HTTPS 配信先に置き、Web App Manifest・アイコン・Service Worker を管理する構成を基本案とします。画面の Vite + TypeScript は採用済みで、AWS の HTTPS 配信と Apps Script API の組み合わせを先に検証します。
- 現在の HTML/CSS と業務処理を活用し、画面と通信処理を分けます。Apps Script 専用の `google.script.run` と現在のログイン判定は、独立した PWA で使う通信・認証方式への対応が必要です。
- 団専用アカウントが所有する Apps Script API とスプレッドシートを使います。事務局はアプリから更新し、シートを直接編集しません。既存データの移行範囲は未決定です。
- API は、大会・業務の読み込み、更新版を付けた概要の差分更新、成功・失敗・競合の応答を共通化します。参加確認が生成する概要と手入力の項目を分けます。共通スキーマ・業務判定・メモリ上のモックは実装済みで、実 API とも検証環境で接続しました。
- オフラインでの業務データ閲覧・更新、プッシュ通知、ストア配信は追加段階で検討します。初版では、通信不可や保存失敗を明示し、保存できていない変更を保存済みとして扱いません。

## 現在の実装

現在の画面実装は `apps-script/` の Google Apps Script ウェブアプリです。大会一覧と大会詳細をスマートフォンで確認でき、事務局メンバーが業務の概要を保存できます。状態が変わったときは、保存を確認してから画面にお礼を表示します。効果音はページを開いた時点でオフです。

PWA のモック画面は別の `web/` にあります。本番の配信・通信・認証は未接続です。後半の Google 初期設定は Apps Script 版に対するものです。

## PWA モック版を動かす

Node.js 22.12 以上で、リポジトリのルートから実行します。

```sh
npm ci --ignore-scripts
npm run dev
```

表示されたローカル URL をブラウザで開きます。大会カードから全業務を確認し、業務行を開くと担当・更新情報・概要編集を操作できます。上部の「モック版」を開くと、保存失敗・競合・応答消失・読み込み失敗を試せます。変更はタブ内のメモリだけにあり、再読み込みでサンプルへ戻ります。実データを入力しないでください。

型検査と本番用のビルドは別に実行します。

```sh
npm run typecheck
npm run build
npm run preview
```

`web/dist/` が配信物です。`dev` では Service Worker を登録せず、`preview` の localhost または HTTPS で確認します。この構成はオリジンのルート `/` への配信を前提とし、サブディレクトリ配信は未対応です。外出先向けの匿名化したモックは AWS に配信済みです。URL の取得と再配信は [AWS プレビューの手順](docs/aws-mock-preview.md) を参照してください。

ブラウザテストは、ビルド後に実行します（ブラウザの準備は初回のみ。Linux では `--with-deps` を追加）。

```sh
npx playwright install chromium
npm run test:browser
```

ブラウザテストでは一時的なローカル HTTPS 証明書の生成に `openssl` コマンドを使います。検証専用の `npm run build:probe` と WebKit での追加確認は [接続検証の手順](docs/gas-probe.md) を参照してください。

Chromium の320px幅の一覧、一覧と詳細、事務局の編集操作、Google 接続確認ページと大会概要の模擬応答・再認証、保存失敗・競合・応答消失・通信断での入力保持、静的キャッシュ、編集中の新版待機を確認します。画面画像・失敗時の trace は `test-results/` に生成します。Android / iPhone の実機・ホーム画面追加・実ログイン・音や振動は TASK-007 で確認します。

Service Worker はビルドで列挙した画面・JS・CSS・アイコン・Manifest だけを保存し、API・ログイン・クエリー付き・Authorization 付きの要求を扱いません。サンプルの固定データはモックの JS に含みますが、入力や取得した業務データをストレージへ書き込みません。通信断で起動できるのは画面の枠だけで、取得・保存はエラーになります。

新版は全タブとホーム画面のアプリを閉じるまで待機します。表示された案内に従い、保存を確認してからすべて閉じて開き直します。強制リロードはしません。モックの変更は再起動でリセットされます。将来の配信時は `sw.js`・`index.html` に再検証用の Cache-Control を設定し、API の認証・`no-store`・ルーティングを TASK-004 / 007 で確認します。

共通スキーマの検証関数はビルド前に生成し、ブラウザでの実行時コンパイルを避けています。CSP に `unsafe-eval` は使っていません。本番ビルドのスクリプト・スタイルは同一オリジンに限定し、開発サーバーでのみ Vite のスタイル注入・WebSocket を許可します。通信接続を差し替える窓口は `web/src/api.ts` です。モック用の役割切り替え・失敗操作は本番 API に公開しません。

## クラウドに依存しない共通部分

`contracts/` に JSON Schema と仮名の要求・応答例、`shared/` に検証・並行業務の判定・参加確認集計の判定・読み込みと差分更新のモックがあります。Apps Script 版は従来の実装のままです。

Node.js 22.12 以上で、リポジトリのルートから実行します。

```sh
npm ci --ignore-scripts
npm test
```

共通部分だけを確認する場合は `npm run test:shared`。`npm test` は既存と共通部分の全件を `node --test tests/*.test.cjs` で実行します。スキーマ、前提の欠落・循環、再送、競合、権限、保存前後の失敗を検証します。使用例と各メソッドの戻り値は [接続手順](contracts/README.md) を参照してください。

ローカルと GitHub CI では、共通部分と既存の Apps Script 版の代替サービスによるテストを確認しています。TASK-003 では PWA の型検査・ビルドと Chromium の画面テストを確認済みです。大会概要の Google 接続版は代替サービスで検証済みです。ローカルの Chrome から専用シートの大会概要更新と出欠詳細の取得を確認しました。AWS 接続版は iPhone のホーム画面から起動できることを確認済みです。

## 自動検証

[GitHub Actions](.github/workflows/checks.yml) は、PR と全ブランチへの push、手動実行を対象に、Node.js 22.12.0・24系・26系で以下を実行する設定です。

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run typecheck
npm run build
# Node.js 22.12.0 のジョブで追加
npx playwright install --with-deps chromium
npm run test:browser
```

TASK-003 で型検査・ビルド・ブラウザテストを追加しました。[TASK-003 の PR チェック](https://github.com/HodakaShigemi/kendo-sposho-jimu/actions/runs/49455839739) で3ジョブの合格を確認済み。

`origin` は公開の [HodakaShigemi/kendo-sposho-jimu](https://github.com/HodakaShigemi/kendo-sposho-jimu) です。初回 push の [Checks #1](https://github.com/HodakaShigemi/kendo-sposho-jimu/actions/runs/48059602862) で、3環境とも30件すべて合格しました。

`main` はPR経由の更新、3ジョブの合格、最新の main への追随が必須です。管理者の迂回・force push・削除は許可していません。1人で開発できるよう、別の人のレビュー承認は必須にしていません。作業ブランチからPRを作る手順は [自動検証の運用](docs/automated-checks.md) を参照してください。

2026年12月9日の [検証用PR #1](https://github.com/HodakaShigemi/kendo-sposho-jimu/pull/1) で、意図的なCI失敗がマージをブロックすることも確認しました。検証PRはマージせずに閉じています。

## 現在の Apps Script 版：Google 側の初期設定

1. 団専用 Google アカウントで、このアプリ専用のスプレッドシートとスタンドアロンの Apps Script プロジェクトを作成します。シートの一般アクセスは「制限付き」にし、団専用アカウントが編集できる状態にします。既存の直接共有は別途確認してください。シートを直接開いても共有可能な進捗概要を入れてください。
2. Apps Script のエディタに `apps-script/` のファイルを反映します。`appsscript.json` は「プロジェクトの設定」で表示できます。標準 Google Cloud プロジェクトを紐づける場合は、そのプロジェクトで Google Sheets API も有効にします。
3. Apps Script の「プロジェクトの設定」→「スクリプト プロパティ」に以下を設定します。アカウントの実値はリポジトリに含めず、Apps Script プロジェクトの編集権限は管理者に絞ります。

| プロパティ | 値 |
| --- | --- |
| `SPREADSHEET_ID` | シートの URL の `/d/` と `/edit` の間にある ID |
| `TEAM_EMAIL` | 団専用の Google アカウントのメールアドレス。新しい版への切り替え前に必ず設定します。旧 EDITOR_EMAIL・VIEWER_EMAILS は参照しません |

4. エディタから `initializeDashboard_` を実行して見出しを作ります。試用専用の空のシートでサンプルも入れる場合は `initializeDemoDashboard_` を実行します。サンプルで確認後、実運用用には別のシートを指定して初期化します。
5. 「デプロイ」→「新しいデプロイ」→「ウェブアプリ」で、実行ユーザーを「ウェブアプリにアクセスしているユーザー」、アクセスできるユーザーを「Google アカウントを持つ全員」に設定します。ログイン後、アプリの団アカウント照合とシートの共有権限の両方が適用されます。事務局と試す際はバージョン付きデプロイの `/exec` URL を使います。初回は Google の OAuth 同意画面が出ます。

専用の Apps Script プロジェクトに clasp で反映する場合は、リポジトリのルートにある `.clasp.json` に `scriptId` と `"rootDir": "apps-script"` を設定し、`clasp push` します。

## 現在の Apps Script 版：大会・業務の登録

現在の Apps Script 版ではシートに行を追加して大会と業務を登録し、登録済みの業務の状態や概要をウェブアプリで更新します。

- 「大会」の `id` は大会ごとに一意にします。「業務」の `tournamentId` に同じ値を入れ、`id` は大会内で一意にします。
- `date` と `due` は `YYYY-MM-DD`、`dependsOn` は同じ大会内の前提業務の ID を半角カンマで区切ります。前提が不要な場合は空欄にします。
- `state` は「未着手」「対応中」「返答待ち」「完了」「対象外」のいずれかです。`updated` はウェブアプリでの保存時に自動更新します。
- データを準備するときは、見出しと各行の ID を維持してください。保存中の行並べ替えや行追加は避けてください。

## 現在の Apps Script 版：確認方法

ローカルでは上記の `npm ci --ignore-scripts` 後に `npm test`（または `node --test tests/*.test.cjs`）を実行します。実際の Google アカウントによる権限と端末の効果音・振動は、デプロイした環境で確認します。

1. 更新者がスマートフォンで業務を完了にし、保存後にお礼が表示されることを確認します。再読み込みしても更新が残ること、効果音はオンにした場合だけ再生されることを確認します。
2. 別端末でも団アカウントで更新でき、同じ業務の古い版が競合になることを確認します。
3. 別の Google アカウントでは、以前の閲覧者も含め取得・保存が拒否されることを確認します。
