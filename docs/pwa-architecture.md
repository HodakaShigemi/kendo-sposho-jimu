# PWA の構成・共通 API の設計案

## この文書の位置づけ

TASK-001 の成果物に、その後の共通実装と CI の進捗を反映している。PWA 採用と画面構成は合意済み。Vite + TypeScript は2026年12月10日に採用済み。保存先は案 A を採用した。以下の当初案は比較記録であり、クラウドの採用・課金・データ移行・PWA の公開を決定したものではない。

現行の Apps Script 版は維持する。TASK-001 では設計のみを行い、TASK-002 で共通スキーマ・業務判定・モックを実装、TASK-006 で CI と main の保護を整えた。コードリポジトリは公開。PWA 用に独立した検証環境を用意し、既存アプリのデータ・利用権限は維持している。

## 現在の検証方針

2026年12月18日、利用者決定。本人限定の検証環境を維持する。開発時は団用アカウントでの正常操作、別アカウントでの画面非表示、OAuth の本人限定設定、配備版と同じコードによる権限拒否の自動テストを確認する。別アカウントでの実 API 拒否試験は本番切り替え前の必須事項とする。[切り替え判定](sheet-operations.md#本番切り替え前の権限確認)を参照。

2026年12月18日決定。Google への直接接続を維持する。アプリは端末に業務データをキャッシュ・永続保存せず、接続終了後は再接続するまで履歴から戻っても再表示しない。Google 管理の HTTP 応答ヘッダーは制御対象外とし、タスク完了・リリースの条件に含めない。[確認手順](dashboard-api.md#端末への保存禁止)を参照。

事務局が団専用 Google アカウントを共用するため、案 A を採用した。[運用手順](sheet-operations.md)に従い、通常の更新はアプリ経由に限定する。初回の接続検証には開発者の個人 Google アカウントで新規作成した専用リソースとテストデータだけを使う。本番の許可対象は団専用アカウントに限る。AWS 上の PWA と Apps Script API の接続は [TASK-011 の手順](gas-probe.md) で検証する。TASK-012 で取得・保存とも同じアカウント照合に変更した。以降の Firebase、個人ごとの editor / viewer、移行手順は当初の比較案として参照する。

## 当初の推奨案（TASK-001）

画面は **Vite + TypeScript（既存 HTML/CSS を活かす構成）を採用済み**。配信・認証・保存は **Firebase Hosting + Firebase Authentication の Google ログイン + HTTPS API（Cloud Functions 第2世代）+ Cloud Firestore** を推奨する。

小規模な団内アプリとして、既存画面の移植量、サーバーの運用負担、権限と更新競合の扱い、ローカルでの検証のしやすさを重視した判断である。React などの UI フレームワークの導入は初版の前提にしない。

### 比較した構成

| 案 | 活かせるもの | 主な追加作業・運用上の特徴 | 判断 |
| --- | --- | --- | --- |
| A：独立した PWA + Apps Script API + スプレッドシート | 現在の保存処理・シート運用を多く残せる | OAuth のスコープ、標準 Cloud プロジェクト、API 実行用デプロイ、実行時の利用者の扱いを確認する必要がある。Apps Script API はサービスアカウントで実行できない | 採用。日常の直接編集は禁止 |
| B：PWA + Firebase の認証・HTTPS API + Firestore | 画面・業務判定・共通項目・入力検証の考え方 | 保存処理を書き換え、既存データを移す。トランザクションで更新版と複数情報の反映をまとめて扱える。Firebase の設定・課金管理が加わる | 当初の推奨案。個別機能を同じ API と認証へ接続しやすい |
| C：PWA + 認証付きの新しい API + スプレッドシート | シートを保存先として維持できる | API 用の実行権限、Google Sheets API 接続、更新窓口の一元化と競合防止を設計する。シートの直接編集との競合も考慮する | シート継続を優先する場合の候補。B より運用・排他制御の検討が増える |

Apps Script API の制約は [公式の実行要件](https://developers.google.com/apps-script/api/how-tos/execute) に基づく。B の評価は、[Hosting と HTTPS Functions の連携](https://firebase.google.com/docs/hosting/functions)、[Firestore のトランザクション](https://firebase.google.com/docs/firestore/manage-data/transactions)、[Local Emulator Suite](https://firebase.google.com/docs/emulator-suite) を今回の要件に照らした設計判断である。

### 当初の検討事項（案 B は不採用）

1. **B を採用し、スプレッドシートの直接編集をアプリ内の操作へ順次移してよいか。** シート編集を維持したい場合は A または C を具体化する。
2. **Firebase の従量課金プランを利用できるか。** Cloud Functions のデプロイには Blaze プランが必要。利用者数・使用量をもとに費用条件を決め、無料運用を前提にしない。現時点ではプロジェクト作成や課金設定を行わない。[Functions の要件](https://firebase.google.com/docs/functions/get-started)、[料金表](https://firebase.google.com/pricing)
3. **画面の Vite + TypeScript は採用済み（2026年12月10日）。** TASK-003 で HTML/CSS と表示処理を `web/` へ分割し、モックに接続した。[Vite の公式テンプレート](https://vite.dev/guide/) に `vanilla-ts` がある。

データの配置地域、実際の利用者、Google ログイン用のドメイン設定は、採用後の設定タスクで確認する。この文書にはアカウントの実値を記載しない。

## 役割とつながり（案 B）

```mermaid
flowchart TD
    P[スマートフォンの PWA] --> H[Hosting：画面・アイコン・Manifest・Service Worker]
    P --> A[Firebase Authentication：Google ログイン]
    P -->|ID トークンを付けた /api/v1 の要求| F[HTTPS API：本人・団内権限・入力・更新版を確認]
    F --> D[Firestore：大会・業務・参加確認・許可利用者]
    P --> C[参加確認：CSV の選択・解析・取り込み前の確認]
    C -->|確定する内容を送信| F
```

- Hosting で PWA と `/api/**` を同じオリジンの URL として提供し、API パスを HTTPS Function へ振り分ける。API パスとログイン補助パスを、画面の HTML を返す処理より優先する。
- Authentication は本人の識別を担う。Google でログインできたことと、団のデータへアクセスできることを分ける。
- API が許可利用者を確認し、読み込み・更新・参加確認の反映を扱う。ブラウザから業務データベースへ直接読み書きしない。
- ローカル用には同じ受け渡し形式のモックを使い、実際の Firebase プロジェクトなしでも画面と業務判定を開発できるようにする。
- 選択する実行環境に依存する処理は、通信、認証、保存の接続部分へ集める。CSV 解析や業務の状態判定に Firebase SDK を直接持ち込まない。

### 配置の案

```text
apps-script/   現行版。移行確認が済むまで維持
contracts/     API のスキーマと仮名の受け渡し例
shared/        保存先から独立した業務判定・検証・モック
web/           採用画面を移す PWA
functions/     構成 B を選んだ場合の HTTPS API
tests/         現行版と共通部分の確認
docs/          構成・接続・運用手順
tasks/         開発タスクと確認結果
```

`contracts/` と `shared/` は TASK-002 で実装した。利用方法は [共通部分の接続手順](../contracts/README.md) を参照する。TASK-003 で `web/` のモック画面・ビルド・静的ファイル用 Service Worker を実装した。TASK-004 の [Google 接続版](dashboard-api.md) は Apps Script API と Sheets を使い、ローカルと認証付き AWS 検証サイトで利用できる。端末への非保存を自動検証し、団用アカウントでの読み書きと出欠詳細の閲覧を利用者が確認済み。クラウド構成に依存せず、Node.js と Chromium で共通形式と画面を検証できる。

B の保存データは、大会とその業務、参加確認の詳細、許可利用者、編集者の設定に分ける。大会・業務の順序は明示的な表示順として保持し、ID 順や期限順へ勝手に変えない。参加確認の詳細の分割方法とサイズ上限は TASK-005 で決める。

Vite は TypeScript の変換とビルドを行うが、型検査は別に必要。[公式の説明](https://vite.dev/guide/features) に従い、TASK-003 で `npm run typecheck` と `npm run build` を分けた。

## 現行実装から活かす部分・変更する部分

| 現行の箇所 | 引き継ぐもの | PWA での変更 |
| --- | --- | --- |
| `apps-script/Index.html` の CSS・描画・展開操作 | コンパクトな大会カード、一覧と詳細、期限、待ち、次の行動 | HTML/CSS と TypeScript のモジュールへ分割する。`<base target="_top">` は Apps Script 用として除く |
| `phase`・`blockers`・件数集計 | 状態と前提業務から表示を決める考え方 | `shared/domain.mjs` の共通判定は実装済み。画面からの接続も TASK-003 で実装済み |
| `request` と `google.script.run` | 読み込み・保存の完了を待つ画面の動作 | 下記の共通 API を呼ぶ接続部分へ置き換える |
| `authorize_` と Apps Script の実行設定 | 更新者1人・閲覧者の許可制 | ID トークンの検証と団内の許可利用者判定へ置き換える |
| `validateUpdate_` | 状態、文字数、必須項目、日付の検証 | API 側へ移し、受け渡し形式の検証を追加する |
| `taskVersion_`・ロック・保存判定 | 古い更新を上書きしないこと、同じ保存で二重更新しないこと | 更新版を比較するトランザクションへ置き換える。ハッシュ値の生成方式は API の外へ隠す |
| `initializeDashboard_`・サンプル登録 | 大会・業務の初期データの考え方 | 管理用の初期登録・移行手順を別タスクで用意する。利用者向け API を無認証の管理窓口にしない |
| お礼表示・効果音 | 保存成功後に表示、効果音は初期オフ | API が成功した後だけ実行する。振動・音の対応有無は実機で確認する |
| 既存のテスト | 権限、競合、再保存、保存失敗などの確認観点 | Apps Script 版のテストを残し、新しい共通部分と API に同じ観点を追加する |

## 認証・権限の方針（B の場合）

1. クライアントは Firebase Authentication の Google ログインを利用する。独自に Google のパスワードを扱わない。
2. API 要求に `Authorization: Bearer <Firebase ID token>` を付ける。Google の OAuth アクセストークンと Firebase ID トークンを混同しない。
3. API は Admin SDK で ID トークンを検証し、UID を取得する。失効・無効化の確認も実装対象にする。検証を省いたトークンの内容やクライアントの `role` を信頼しない。[ID トークンの検証](https://firebase.google.com/docs/auth/admin/verify-id-tokens)、[セッションの失効確認](https://firebase.google.com/docs/auth/admin/manage-sessions)
4. 許可利用者の `members/{uid}.active` と、編集者を1人に定める `config/access.editorUid` を確認する。有効な会員で UID が編集者と一致する場合だけ更新者、それ以外の有効会員は閲覧者とする。設定の欠落は許可しない。
5. 各要求で会員の有効性を確認する。書き込み時は会員・編集者設定と対象データをトランザクション内で読み、途中の権限変更にも対応する。
6. Firestore のクライアント向け Security Rules は業務・会員データへの直接アクセスを拒否する。Admin SDK からのアクセスは Rules を迂回するため、API の権限検査と実行環境の IAM を別に設定する。[Security Rules の役割](https://firebase.google.com/docs/firestore/security/get-started)

最初の編集者と閲覧者は、設定担当者が管理用の手順で登録する。初版で会員管理画面は作らない。未登録の Google アカウントがログインできても、業務データは返さない。

ログインの復帰先と `authDomain` を配信先に合わせて設定する。iPhone のホーム画面起動・ブラウザ起動の両方で認証の往復を確認する。[Google ログイン](https://firebase.google.com/docs/auth/web/google-signin)、[リダイレクトの設定](https://firebase.google.com/docs/auth/web/redirect-best-practices)

ログアウト時は表示中の業務データを消す。権限エラーでは編集操作を無効にし、入力が残っている場合は勝手に消さない。トークンを URL、ログ、サンプルへ書かない。

## 共通データの形式案

構成 A・B・C のどれを選んでも、画面に返す形式を保存先から切り離す。TASK-002 で実装した [スキーマ](../contracts/v1/dashboard.schema.json) と `shared/validation.mjs` の整合性検証を共通形式の基準とする。以下の例は設計の説明用で、実行可能な固定例とモックは `contracts/`・`shared/` にある。

### 大会・業務

- `tournament.id` と大会内の `task.id` の組み合わせを業務の識別に使う。ID は移行時にも維持し、表示名から自動生成し直さない。
- `date`・`due` は実在する `YYYY-MM-DD` または未設定の空文字。年のない CSV の日付から、年を勝手に補完しない。
- `updated` はサーバーが付ける UTC の ISO 8601。画面は日本時間で表示する。未更新の旧データは空文字を許容する。
- `version` は空でない不透明な文字列。クライアントは解釈せず、受け取った値を次の更新に送る。新しい更新版の払い出しはサーバーが行う。
- 基本状態 `state` は `未着手`、`対応中`、`返答待ち`、`完了`、`対象外`。`着手可` と `前提待ち` は表示上の判定であり、基本状態を上書きしない。
- `dependsOn` は同じ大会の業務 ID の配列。前提がない場合は空配列。欠けた参照や循環はデータ不整合として検出し、勝手に「着手可」としない。
- `source` は概要の作成元。初期値は `manual`。参加確認と接続した業務は `participation` とし、返せる編集項目を `editableFields` で示す。

```json
{
  "id": "attendance",
  "tournamentId": "winter",
  "name": "参加確認",
  "state": "返答待ち",
  "summary": "参加可否の回答があと3名",
  "next": "未回答の家庭へ確認する",
  "owner": "事務局",
  "waiting": "対象の保護者",
  "due": "2027-11-23",
  "dependsOn": [],
  "updated": "2027-11-20T00:00:00.000Z",
  "version": "sample-r1",
  "source": "manual",
  "editableFields": ["state", "summary", "next", "owner", "waiting", "due", "priority"]
}
```

表示判定は、完了・対象外を先に扱い、残る業務では未完了の前提があれば前提待ち、次に返答待ち、それ以外は対応中または着手可とする。返答相手と前提が両方ある場合も、データは両方を保持する。並び順は業務の実行順を意味しない。

`editableFields` は画面の補助情報であり、API は会員権限と `source` に応じて編集項目を独立して検証する。参加確認の自動生成する `state`・`summary`・`next`・`waiting` は、その機能の確定処理で更新する。汎用の概要更新は、接続後の当該業務では `owner`・`due`・`priority` のみを対象とする。

## API の形式案

初版で必要な読み込み・概要更新を定義する。大会・業務の追加、並べ替え、会員管理は管理用の初期設定・移行手順へ分ける。

| 要求 | 用途 | 許可 |
| --- | --- | --- |
| `GET /api/v1/dashboard` | 本人の表示用情報と大会・業務の一覧を取得 | 更新者・閲覧者 |
| `PATCH /api/v1/tournaments/{tournamentId}/tasks/{taskId}` | 変更した概要項目を保存 | 更新者のみ |

すべての業務 API に認証を適用する。業務 API の fetch は `cache: "no-store"` を指定し、Service Worker でも業務データを保存しない。Google が管理する HTTP 応答ヘッダーの有無は診断情報として扱う。

### 読み込みの成功例

HTTP 200。`tasks` は当該大会の業務をすべて含む。以下は形式を示す仮の1件である。

```json
{
  "ok": true,
  "data": {
    "user": {"uid": "sample-editor", "displayName": "事務局", "role": "editor"},
    "tournaments": [
      {
        "id": "winter",
        "name": "冬季交流大会（サンプル）",
        "date": "2027-12-05",
        "place": "市民体育館（仮）",
        "tasks": [
          {
            "id": "equipment", "tournamentId": "winter", "name": "持ち物の準備",
            "state": "対応中", "summary": "共用備品を確認中", "next": "不足品を確認する",
            "owner": "備品担当", "waiting": "", "due": "2027-12-02", "dependsOn": [],
            "updated": "2027-11-20T00:00:00.000Z", "version": "sample-r1", "source": "manual",
            "editableFields": ["state", "summary", "next", "owner", "waiting", "due", "priority"]
          }
        ]
      }
    ]
  }
}
```

閲覧者には `role: viewer` と各業務の `editableFields: []` を返す。会員一覧や CSV の個人別回答・コメントは、この一覧応答へ含めない。新しい応答の `data.user.role`・`data.tournaments` を、現在の画面の閲覧判定と大会一覧へ対応づける。

### 更新の要求例

PATCH は差分項目の更新。省略した項目は保持し、空文字はその項目を空にする意図として検証する。

```json
{
  "version": "sample-r1",
  "changes": {
    "state": "完了",
    "summary": "必要な共用備品を確認済み",
    "next": ""
  }
}
```

`changes` は1項目以上とする。ID・名前・前提業務・更新日時・更新版・作成元は、この API で変更しない。未知の項目や編集不可の項目は拒否する。状態を検証し、`summary` と `next` は500文字以内、`owner` と `waiting` は100文字以内とする。既存実装に合わせて UTF-16 の長さで数え、要求の段階でも上限を検証する。文字列の前後空白を除いた更新後の `summary`・`owner` は必須とする。日付は形式だけでなく実在する日付かを確認する。日時の共通形式はミリ秒を含む `YYYY-MM-DDTHH:mm:ss.sssZ` とする。

### 更新の成功例

HTTP 200。更新後の業務を返す。応答を受けるまでは、一覧の状態や件数を保存済みとして変更しない。

```json
{
  "ok": true,
  "data": {
    "task": {
      "id": "equipment", "tournamentId": "winter", "name": "持ち物の準備",
      "state": "完了", "summary": "必要な共用備品を確認済み", "next": "",
      "owner": "備品担当", "waiting": "", "due": "2027-12-02", "dependsOn": [],
      "updated": "2027-11-20T01:00:00.000Z", "version": "sample-r2", "source": "manual",
      "editableFields": ["state", "summary", "next", "owner", "waiting", "due", "priority"]
    },
    "changed": true,
    "stateChanged": true
  }
}
```

保存処理は、許可利用者・対象データの読み込みから更新までをトランザクションで行う。検証後に差分がなければ、古い `version` を含む再要求でも現在の業務を `changed: false`、`stateChanged: false` で返し、更新版と更新日時を変えない。差分があり、版が古い場合は409とし、上書きしない。この順序で、現在の再保存時の挙動を引き継ぐ。

版の一致後に実際の変更を保存し、新しい版・日時を付ける。トランザクションの再試行の中で、お礼、通知、外部送信を実行しない。クライアントは `changed && stateChanged` の成功時だけお礼を表示する。

### 失敗の形式

```json
{
  "ok": false,
  "error": {
    "code": "VERSION_CONFLICT",
    "message": "別の画面で更新されています。入力を残したまま最新情報を確認してください。"
  }
}
```

| HTTP | code | 画面側の対応 |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | 入力を保持し、該当する項目を修正する |
| 401 | `UNAUTHENTICATED` | 保存済みにはせず、認証の更新または再ログインを案内する |
| 403 | `FORBIDDEN` | 編集を無効にし、権限を案内する。業務データを返さない |
| 404 | `NOT_FOUND` | 対象が削除・変更された可能性を案内する。許可利用者の確認後に返す |
| 409 | `VERSION_CONFLICT` | 入力を保持して再取得・差分確認する。自動的に最新の版へ差し替えて上書きしない |
| 503 | `TEMPORARILY_UNAVAILABLE` | 入力を保持し、再操作できるようにする |
| 500 | `INTERNAL_ERROR` | 失敗を案内する。内部例外、トークン、個人別データを応答へ出さない |

通信が途切れて JSON 応答を得られなかった場合も、保存成功とは判定しない。要求が届いていた可能性があるため、再取得してから同じ変更を再操作できるようにする。

## 参加確認との接続

2026年12月18日から、画面は調整さんの作成画面・参加者用 URL の登録と閲覧に限定する。以下の取り込み機能は画面から外し、既存データと共通処理を保持する。

個別機能の内側では、ファイル選択、CSV 解析、対象日程の選択、対象者名簿、名前の対応づけ、兄弟のまとめ回答、コメント、取り込み前の確認を扱う。CSV の原文や個人別回答を、共通の大会一覧データへ埋め込まない。

保存先に依存しない接続部分を `ParticipationService` として分離し、取り込み前の確認、確定、結果取得を担当させる。モックと実 API のどちらでも同じ業務処理から呼べるようにする。TASK-005 の検証版は [dashboardParticipation](dashboard-api.md#参加確認を試す) 経由で保存し、個別回答を詳細取得に限定する。

概要の形式案：

```json
{
  "tournamentId": "winter",
  "taskId": "attendance",
  "rosterStatus": "ready",
  "targetCount": 12,
  "answers": {"yes": 7, "maybe": 1, "no": 1, "unanswered": 3},
  "unmappedAnswerGroups": 0,
  "lastImportedAt": "2027-11-20T00:00:00.000Z",
  "version": "sample-attendance-r1"
}
```

- 人数は、対象の団員に対応づけた後の人数。CSV の回答欄数と区別する。上の例は回答済み9名、未回答3名で、△の1名は回答済みだが出欠未確定として扱う。
- 対象者名簿がない場合は `rosterStatus: missing`、`targetCount: null`、人数集計の `answers: null` とする。未回答0人や完了へ変換しない。名簿や対応づけが不完全な場合は `incomplete` とし、`answers` は全体の人数を保証できるまで `null` にする。`targetCount` も確定できるときだけ数値を返す。部分的な確認情報は取り込み前の画面で示し、全体の人数と混同しない。
- 取り込みの確定時は、API 側が対象者・対応づけ・回答・現在の版を検証し、参加確認の結果と大会業務の概要を一緒に保存する。ブラウザが送った集計値をそのまま正しい人数として保存しない。
- 参加確認から概要を作る規則と完了の条件は個別タスクで確定する。ただし、名簿不足・未解決の対応づけ・未回答・△を残したまま、自動的に「参加確認完了」とはしない。選手選抜の完了とも分ける。
- 接続後の業務は `source: participation` とする。概要の生成項目を汎用の概要編集で上書きできないようにし、担当・期限・要注意は引き続き手入力できるようにする。
- コメントにある配車希望や係の条件は原文を確認できるよう保持し、該当業務への確認事項として引き継ぐ。自動的な配車や係の確定は行わない。
- 団専用アカウントでログインした事務局全員が、参加確認の詳細画面で個人別出欠・未回答者名・コメント原文を閲覧できる。共通の大会一覧には集計と業務概要だけを返し、回答者名・未回答者名・コメント原文を含めない。詳細取得時にもサーバー側で団専用アカウントを照合する。

## PWA の配信・更新

- Manifest とアイコン、HTTPS 配信、ホーム画面起動を用意する。通常のブラウザからも同じ主要機能を使えるようにする。
- Service Worker は、アプリが管理する静的ファイルだけを対象にする。`/api/**`、ログイン補助パス、トークン、個人別の回答・コメントはキャッシュしない。
- 初版は業務データのオフライン保存・後送信を行わず、通信不可を案内する。ブラウザがオンラインと判断していても要求が失敗し得るため、個々の要求の成功・失敗で表示を決める。
- 新バージョンの適用は、編集中・保存中に強制リロードしない。更新の案内を出し、入力を保存または利用者が破棄した後に切り替える。
- Android は当面、動作保証とリリース判定の対象外とする。iPhone の Safari とホーム画面起動を対象に、ホーム画面追加、ログインの往復、画面の狭さ、調整さんへの移動、音・振動は実機で確認する。ブラウザのエミュレーションだけで確認済みとしない。

## 移行・初期登録の順序

1. 共通の形式・業務判定・モックを実装する。現在の Apps Script 版と同じサンプルを使い、表示と保存時の結果を比較する。
2. 採用画面を PWA の骨組みに移す。モックで確認し、実際の認証・保存とは区別する。
3. 採用する構成を確定し、検証環境で認証・権限・API・保存を接続する。編集者と閲覧者を管理用の手順で登録する。
4. 既存の運用データがあるかを確認する。ある場合は退避、ID・日付・前提関係の検証、取り込み、件数と代表データの照合を行う。ない場合は初期登録から始める。実データをテスト用の固定データとしてリポジトリへ入れない。
5. 新旧の両方から同じ業務を更新する期間を作らず、切り替え時に旧版の更新を止める。API の更新版を新しい保存先から取得し直す。
6. 実機・別アカウントで確認後、公開と利用開始の依頼範囲に従って配信する。切り戻す場合は、新版で更新したデータの扱いを確認してから旧版の更新を再開する。

## 設計として対照したケース

以下は要求と期待する結果の机上確認であり、新しい API の実行テストではない。

| ケース | 結果 | 保持・更新の扱い |
| --- | --- | --- |
| 許可された閲覧者が一覧を取得 | 200・閲覧用情報と全業務 | 編集項目は空。個人別 CSV 情報は含めない |
| 許可された更新者が最新の版で変更 | 200・`changed: true` | 対象業務だけ更新し、版と日時を更新 |
| 同じ変更を再送、現在値と差がない | 200・`changed: false` | 版・日時・お礼を重複更新しない |
| 更新者が古い版で異なる内容を保存 | 409 | 保存しない。入力を保持して再取得 |
| 閲覧者が更新を要求 | 403 | 保存処理に進めない |
| トークンが無効、または会員が未登録・無効 | 401 または403 | 大会・業務データを返さない |
| 参加確認が未完了だが、備品確認に前提はない | 備品確認は着手可・対応中 | 一括して前提待ちにしない |
| 前提に指定した参加確認が完了する | 該当する業務だけ前提待ちを解消 | 無関係な業務の状態を書き換えない |
| 名簿なしで CSV の回答欄だけを取得 | 要確認の概要 | 未回答0人・全員回答済み・完了としない |
| 参加確認由来の概要を汎用 PATCH で変更 | 400 | 専用の確定処理で再計算する |
| 保存要求後に通信断 | 成功未確認の案内 | 画面で保存済みにせず、再取得・再操作 |

## 設計から分けた実装タスク

TASK-002・006は完了済み。現在の状態は各タスクファイルの冒頭を参照する。

| ID | 成果 | 主な前提 |
| --- | --- | --- |
| TASK-002 | 共通データ・API の型／スキーマ、業務判定、モックを実装 | 保存先から独立した共通部分として実装済み |
| TASK-003 | 採用済み画面を PWA の骨組みへ移す | TASK-002、画面の開発構成の選択 |
| TASK-004 | 認証付き API と保存を実装 | TASK-002、配信・認証・保存の構成と費用条件の選択 |
| TASK-005 | 参加確認の成果物を共通 API へ接続 | TASK-002・010。実保存は TASK-004 |
| TASK-006 | 自動検証の整備 | TASK-002。PWA・API の確認は各実装に合わせて段階追加 |
| TASK-007 | 初期登録・移行・実機確認・配信手順を整える | TASK-003、004、005、006と、対象データ・利用開始範囲の確認 |

TASK-002 の共通部分は実装・ローカル検証を完了した。TASK-006 で [CI の設定と運用手順](automated-checks.md) を用意し、GitHub 上の3環境すべてでテスト合格を確認した。公開化後に main のPRと必須チェックを設定し、管理者も適用対象にした。ほかのタスクは各ファイルの前提に従う。TASK-004 の実アカウント確認と並行して、個別の参加確認の解析処理などは切り離して進められる。依頼範囲に含まれない次タスクを自動的には開始しない。

## 公式情報と確認の範囲

上記の比較・推奨は設計判断であり、各サービスを実アカウントで接続した確認結果ではない。仕様の参照先は以下。費用や対応条件は、実装・配信時にも再確認する。

- [Vite の開始方法とテンプレート](https://vite.dev/guide/)
- [Firebase Hosting と HTTPS Functions の連携](https://firebase.google.com/docs/hosting/functions)
- [Firebase の Google ログイン](https://firebase.google.com/docs/auth/web/google-signin)
- [Firebase のリダイレクト設定](https://firebase.google.com/docs/auth/web/redirect-best-practices)
- [Firebase ID トークンの検証](https://firebase.google.com/docs/auth/admin/verify-id-tokens)
- [Firebase のセッション失効確認](https://firebase.google.com/docs/auth/admin/manage-sessions)
- [Firestore の Security Rules とサーバーライブラリの関係](https://firebase.google.com/docs/firestore/security/get-started)
- [Firestore のトランザクション](https://firebase.google.com/docs/firestore/manage-data/transactions)
- [Firebase Local Emulator Suite](https://firebase.google.com/docs/emulator-suite)
- [Cloud Functions の開始・デプロイ条件](https://firebase.google.com/docs/functions/get-started)
- [Firebase の料金表](https://firebase.google.com/pricing)
- [Apps Script API の実行要件](https://developers.google.com/apps-script/api/how-tos/execute)

## TASK-004 の応答ヘッダーに関する判断案

2026年12月18日、利用者が直接接続の継続と[アプリ側での保存禁止](dashboard-api.md#端末への保存禁止)を決定した。以下は決定前の比較記録。アプリ専用サーバー案は採用しない。

[検証結果](dashboard-api.md#http-キャッシュ制御の判定)では、Google が返した正常な一覧・リンク取得と未認証エラーで Cache-Control が欠落した。応答の保存が実際に起きたことを示す結果ではない。共通 JSON の指定、リクエスト側のキャッシュ回避、静的ファイルの配信設定は、業務 API の実 HTTP 応答の条件を満たす証拠にはならない。

| 判断案 | ブラウザが受け取る業務 API の応答 | 認証情報と業務データの扱い | 採用前に必要な判断 |
| --- | --- | --- | --- |
| 現行の Google 直接接続を継続 | 実測した応答で no-store が欠落 | 現在と同じ。ブラウザから直接 Google に送る | 採用。Google の応答ヘッダーを必須条件から除外 |
| 同一オリジンにアプリ専用のサーバーを設ける | アプリの応答と配信層のエラーに no-store を付け、実測する | Google の認可コード、トークン、業務データを新サーバーでも扱う | 適用範囲、運用主体、権限・ログ管理、費用上限、検証先の承認 |

**決定前の検討**　ブラウザが受け取る全業務応答が要件の対象なら、後者を仮名データで検証する。サーバーと Google 間の実 HTTP 応答まで同じ指定が必須なら、後者でも Google 側の欠落は解消しない。この場合は scripts.run を使う前提から再検討する。単純な転送サーバーを置き、現在のブラウザのスプレッドシート用トークンをそこへ渡す構成は採らない。

### サーバーを設ける場合の検証設計

1. 既存の本人限定検証環境と分ける。新サーバーの接続先を専用のデプロイに固定し、ブラウザに任意の宛先・実行関数・シートを選ばせない。対象は現行の一覧、差分保存、参加確認の許可済み操作に限定する。
2. [Google の認可コード方式](https://developers.google.com/identity/oauth2/web/guides/use-code-model)でログイン要求との対応と送信元を検証し、サーバーでコードを交換する。Google のアクセストークンをブラウザへ返さず、更新トークンは保存しない。[ID トークンの検証](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)を行い、許可した団アカウントの sub と照合する。GAS の TEAM_EMAIL、利用者と実行者の照合も維持する。[Apps Script API の要件](https://developers.google.com/apps-script/api/how-tos/execute)に従い、同じ標準 Google Cloud プロジェクトの OAuth クライアントと実行可能 API を使う。サービスアカウントで代行しない。
3. ブラウザには短命のセッション識別子だけを Secure、HttpOnly、SameSite 指定の Cookie で渡す。更新・接続終了時に送信元と CSRF 対策を検証する。接続終了・失効時はサーバー上の認可情報と画面の業務データを消去する。アクセスログ・エラー記録・監視に認可コード、Cookie、トークン、回答本文を残さない。
4. 成功、認証・権限エラー、入力エラー、競合、上流障害を含む全応答を no-store にする。配信層でも業務 API のキャッシュを無効化する。保存中のタイムアウトは結果未確認とし、自動再送しない。
5. [4人分の仮名データ](dashboard-api.md#4人分の権限検証用データ)で詳細と一覧の分離を確認する。ブラウザ側の実 HTTP で一覧、保存、リンク、個人別詳細、401、403、競合、配信層のエラーを検証する。HTTP 成功と業務処理成功を別々に判定し、保存は再取得でも照合する。iPhone で再認証と入力保持を再検証する。合格前に本番へ切り替えない。
