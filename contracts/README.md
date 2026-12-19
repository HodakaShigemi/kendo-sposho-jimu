# 共通データとモックの接続方法

TASK-002 の成果物。画面・API・参加確認が使う共通形式を、クラウドや保存先から独立させている。現在の Apps Script 版はこのモジュールへ切り替えていない。

## 実行

リポジトリのルートで Node.js 22.12 以上と npm を使う。

```sh
npm ci --ignore-scripts
npm test
```

共通部分だけは `npm run test:shared`。全件の `npm test` は既存の `node --test tests/*.test.cjs` と同じコマンド。TASK-003 後のローカル Node.js 26.13.1 では33件すべて合格。TASK-006 当時は GitHub CI の22.12.0・24.22.3・26.13.1で当時の30件すべての合格を確認済み。実行記録は [自動検証の運用](../docs/automated-checks.md) を参照する。依存の版は `package-lock.json` で固定している。

## スキーマと例

[v1/dashboard.schema.json](v1/dashboard.schema.json) は JSON Schema Draft 2020-12。ルートは読み込み成功応答であり、ほかの型は `$defs` に定義している。`$id` の `.invalid` URL は識別子で、配信先や取得先ではない。

| 定義名 | 用途 | 動作例 |
| --- | --- | --- |
| `user` | 表示用の利用者情報、editor / viewer | 下記の読み込み例に含む |
| `task` / `tournament` | 大会内の業務 / 大会 | 下記の読み込み例に含む |
| `dashboardResponse` | 読み込み成功の本文 | [dashboard.valid.json](fixtures/dashboard.valid.json) |
| `taskRef` | 大会 ID と業務 ID の組み合わせ | `{ "tournamentId": "winter", "taskId": "equipment" }` |
| `patchRequest` | 不透明な更新版と1項目以上の差分 | [patch.valid.json](fixtures/patch.valid.json)、[不正例](fixtures/patch.invalid.json) |
| `patchResponse` | 更新後の業務、変更・状態変更の有無 | [patch-response.valid.json](fixtures/patch-response.valid.json) |
| `errorResponse` | 失敗のコードと安全な表示文 | [error.valid.json](fixtures/error.valid.json) |
| `participationSummary` | 団員に対応づけた人数の概要 | [participation.valid.json](fixtures/participation.valid.json)、[名簿なし](fixtures/participation.missing.json) |

未知の項目、数値の文字列化、不正な状態、空の概要・担当、実在しない日付を拒否する。空にできる項目もキー自体は必要。日付は `YYYY-MM-DD` または空文字、日時は `YYYY-MM-DDTHH:mm:ss.sssZ` の UTC または空文字。

JSON Schema の検証には Ajv 2020 と ajv-formats の full モードを使う。利用側は次の共通検証を通す。

```js
import {validateContract, assertContract} from './shared/index.mjs';

const result = validateContract('patchRequest', request);
// {valid: boolean, issues: [{path, keyword, message}]}
assertContract('patchRequest', request);
// 正常なら入力を返し、不正なら ContractValidationError（issues 付き）を投げる。
```

スキーマだけでは検証しきれない整合性は `shared/validation.mjs` が検証する。

- 大会 ID の重複、大会内の業務 ID の重複、所属大会の不一致、前提業務の欠落・循環。大会が違えば同じ業務 ID を使える。
- 閲覧者の応答で編集項目が空であること。
- 集計人数の合計が対象者数に一致し、安全な整数として表せること。
- 既存実装に合わせた概要・次の行動500、担当・待ち相手100の UTF-16 長制限。絵文字は通常2として数える。
- 通常の JSON 値であることと、日時の正規化。検証は入力を変更・型変換しない。

HTTP ステータスとエラーコードの対応は [設計案](../docs/pwa-architecture.md#失敗の形式) に従う。スキーマは本文の形式を検証し、HTTP ヘッダーや本人確認を保証するものではない。

## 業務の判定

`analyzeTournament(tournament)` は `{tasks, counts}` を返す。各業務には `id`、`kind`、`label`、`blockerIds` がある。業務の元の順番と基本状態は変更しない。

| 優先順 | 条件 | kind / label |
| --- | --- | --- |
| 1 | 完了または対象外 | `done` / 元の状態 |
| 2 | 未完了の前提がある | `blocked` / 前提待ち |
| 3 | 基本状態が返答待ち | `reply` / 返答待ち |
| 4 | それ以外 | `ready` / 対応中または着手可 |

`counts` はこの4区分の件数。返答待ちの相手と前提を両方保持し、前提のない業務は並行して進められる。不整合を検出した大会は例外にし、勝手に着手可へ変換しない。

`getEditableFields(source, role)` は手入力・更新者には7項目、参加確認由来・更新者には `owner`・`due`・`priority`、閲覧者には空配列を返す。画面上の補助情報であり、実 API でも独立して権限と作成元を確認する。

`assessParticipation(summary)` は `kind`、回答済み・未回答・出欠未確定の人数、`canComplete` を返す。

- 名簿なしは `needs-roster`、対応づけ不完全は `needs-mapping`。人数は `null` のままにする。
- 照合済みでも対象者0名は `no-targets`、確定取り込み日時がなければ `needs-import`。
- 未回答または△があれば `waiting`、残っていなければ `ready-for-review`。
- △は回答済み人数に含め、出欠未確定人数としても区別する。
- `canComplete` は、対象者が1人以上・確定取り込み済み・未対応/未回答/△なし、という共通の必要条件だけを示す。業務を自動で完了にせず、個別機能で追加する完了条件や選手選抜の完了を代替しない。

名簿なしは `targetCount`・`answers` を `null`、不完全なら `answers` を `null`、照合済みなら `unmappedAnswerGroups: 0` とする。CSV の欄数から団員数を作らない。TASK-010 で CSV 解析・照合・集計をモックに接続した。実保存は TASK-004 / 005 で扱う。

## モックで読み込み・保存を試す

リポジトリのルートで `node --input-type=module` を起動し、次を実行できる。

```js
import {createDashboardMock, analyzeTournament} from './shared/index.mjs';

const api = createDashboardMock();
const loaded = await api.loadDashboard();
const tournament = loaded.body.data.tournaments[0];
console.log(analyzeTournament(tournament));
const task = tournament.tasks.find(task => task.id === 'equipment');
const saved = await api.updateTask(
  {tournamentId: tournament.id, taskId: task.id},
  {version: task.version, changes: {state: '完了'}}
);
console.log(saved.status, saved.body);
```

両メソッドは Promise を返す。結果は `{status, headers, body}` で、成功・失敗とも `Cache-Control: no-store` を付ける。実際の HTTP 通信はしない。

- `createDashboardMock({tournaments, user, allowed, now})`：省略時はサンプルの更新者・大会、許可済み、現在の UTC 日時を使う。入力と応答は複製し、呼び出し元の変更で内部データが変わらないようにする。
- `setSession({user, allowed})`：試験用。`user: null` は401、`allowed: false` は403、初期設定の団 UID と異なるユーザーや旧 viewer は取得・更新とも403を返す。v1 の viewer 型は互換性のため保持する。役割指定を本物の認証として使わない。
- `failNext('loadDashboard')` / `failNext('updateTask')`：次の許可済み読み込み・有効な更新要求を503にする。保存前の失敗は内部データを変更しない。
- `failNext('updateTask', {afterCommit: true})`：保存できたのに応答を受け取れない状況を503で再現する。再取得してから同じ差分を再送すると、差分なしを確認できる。
- 不正入力400、対象なし404、異なる変更の古い版409。サーバー時計の不正などは内部情報を含めず500を返す。

更新は指定された文字列の前後空白を除き、省略項目を保持する。差分がない再送は古い版でも成功し、版・日時を更新しない。異なる変更は現在の版に一致する場合だけ保存し、新しい不透明な版を返す。参加確認の生成項目は、この概要更新から変更できない。画面のお礼表示は `changed && stateChanged` の成功時だけ行う。

モックはプロセス内メモリだけを使い、インスタンスの再作成で初期化する。同じインスタンス内の更新を同期的に判定しており、実データベースのトランザクションや複数プロセスの同時実行を検証するものではない。実 API は本物の認証・許可利用者・編集者1人の設定を検証し、同じ契約を満たす保存処理を実装する。

## 参加確認をモックで試す

別チャット「大会参加確認の実装（調整さんCSV連携）」の `outputs/participation/core.js` から CSV 解析、照合候補、対応づけ検証、回答の展開を [chouseisan.mjs](../shared/chouseisan.mjs) へ移植した。試作の localStorage と氏名を含む概要出力は使わない。仮名の実行例は [テスト](../tests/participation.test.cjs) を参照。単独実行は `node --test tests/participation.test.cjs`。

`createDashboardMock({tournaments}).participation` は [ParticipationService](../shared/index.d.mts) を実装する。対象業務に `source: 'participation'`、編集可能項目に担当・期限・要注意を指定する。通常のデモでは新春大会が取り込み対象で、冬季大会は手入力。モックの呼び出しは団アカウントに限定している。

- `preview(ref, input)` は CSV 文字列、0始まりの日程番号、団員の ID と名前の配列、回答欄ごとの対応づけを受け取る。兄弟は複数 ID、対象外は空の ID 配列と `ignore: true` を渡す。照合候補は人が確認する。プレビューは `lastImportedAt` が空で、既存データを更新しない。
- `confirm(ref, {...input, version: summary.version})` は同じ入力を再検証・再集計し、担当・期限・要注意を保持して概要と結果をメモリ上で更新する。入力を変更したら再度プレビューする。版が古く変更が異なる場合は409。同じ確定内容の再送は変更なし。確定前後の失敗は `failNext('confirmParticipation', {afterCommit: false})` または `true` で再現できる。
- `get(ref)` は業務と集計を返す。初回確定前は集計が null。再取り込みで以前の回答を置き換える。△や未回答が残れば返答待ち、解消後は最終確認まで対応中とする。氏名・コメントは応答に含めない。モック内部の回答はインスタンスの破棄で消える。
- TASK-005 の `detail(ref)` は業務と、確定した日程・団員別の回答（初回確定前は null）を返す。現行コードは同じ読み取りで `summary` も返す。未確定時は null。確定済みなら `version` は現在の業務の版、`lastImportedAt` は回答を最後に変更した確定時刻。検証 API v3 はこの項目を省略するため、画面は日時を補わない。一覧と分離している。団専用アカウントでログインした事務局全員が、参加確認の詳細 API で個人別出欠・未回答者名・コメント原文を閲覧できる。共通の大会一覧には集計と業務概要だけを返し、回答者名・未回答者名・コメント原文を含めない。

## 後続で確認すること

- TASK-003：`web/` にブラウザ向けの接続・画面・PWA ビルドを実装済み。`shared/index.d.mts` は TypeScript の境界型で、実行時の正当性は共通検証が確認する。`scripts/generate-validators.mjs` で Ajv の standalone 検証関数を生成し、Vite の alias で `schema-validators.mjs` だけを置き換える。整合性の検証は共通のまま使う。Node と生成関数の一致、`unsafe-eval` なしの CSP で Chromium の起動を確認済み。手順は [README](../README.md#pwa-モック版を動かす)。[Ajv standalone](https://ajv.js.org/standalone.html)
- TASK-004：[大会概要の接続版](../docs/dashboard-api.md) は scripts.run の結果に共通応答を格納する。直接編集は[運用ルール](../docs/sheet-operations.md)で禁止する。HTTP ヘッダーは確認待ち。モックの `setSession` / `failNext` を実 API に公開しない。
- TASK-005：個別機能を接続し、検証用サーバーで人数と概要の確定を確認済み。
- TASK-006：この npm 手順を使う CI を追加し、GitHub 上の3環境で30件すべて合格。公開化後に main のPRと3つのチェックを必須にした。[自動検証の運用](../docs/automated-checks.md) を参照する。
- TASK-007：iPhone のホーム画面追加と実アカウントでの確認。

参照：[JSON Schema Draft 2020-12](https://json-schema.org/draft/2020-12)、[Ajv のスキーマ対応](https://ajv.js.org/json-schema.html)、[日付形式の検証](https://ajv.js.org/guide/formats.html)。

### 要注意とアンケート（TASK-013・017）

- `priority` は省略時オフの真偽値。通常の版付き差分で更新する。集計からは変更しない。旧シートの大会行はそのまま読み込める。
- 簡略版の画面は `surveyLink(ref)` で `detail` に `{linkOnly:true}` を指定し、業務と URL だけを取得する。従来の詳細・取り込み API は保持する。
- 参加確認の `detail` は事務局向けに `surveyUrl` を返す。空文字は未設定、省略は未対応の旧 API。`survey(ref, {version, url})` で参加者用 URL を設定し、空文字で解除する。変更時は業務の版を進め、再送時は同じ URL なら変更なし。詳細と同じ権限でのみ操作できる。一覧と集計の応答には含めない。
- シートの拡張行は `{tournament, imports, surveys}`。surveys は `{taskId,url}` の配列で、旧行では省略可。リンクだけでも imports に空配列を保存する。リンクと確定済みの回答は独立して保持し、リンク変更で CSV の集計は置き換わらない。
