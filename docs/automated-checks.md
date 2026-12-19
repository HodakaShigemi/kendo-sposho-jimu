# 自動検証の運用

TASK-006 で [GitHub Actions の設定](../.github/workflows/checks.yml) を用意した。`origin` は公開の [HodakaShigemi/kendo-sposho-jimu](https://github.com/HodakaShigemi/kendo-sposho-jimu)。初回 push の [Checks #1](https://github.com/HodakaShigemi/kendo-sposho-jimu/actions/runs/48059602862) で、Ubuntu 上の3つの Node.js 環境すべてが合格した。2026年12月9日、公開化を確認した後に `main` のブランチ保護を設定した。

## 確認済みの実行結果

2026年12月8日、`main` の `3484434e365a986245b51608a5b53cbadf746c72` に対する push イベントを確認した。3つとも依存導入・全テストのステップが成功し、ログで30件合格・失敗0件を確認した。

| ジョブ | 実際の Node.js | 結果 |
| --- | --- | --- |
| Tests (Node 22.12.0) | 22.12.0 | 30件合格 |
| Tests (Node 24) | 24.22.3 | 30件合格 |
| Tests (Node 26) | 26.13.1 | 30件合格 |

PR イベントと失敗時のマージ制限は、[検証用PR #1](https://github.com/HodakaShigemi/kendo-sposho-jimu/pull/1) で確認済み。[Checks #4](https://github.com/HodakaShigemi/kendo-sposho-jimu/actions/runs/48185849191) で3環境すべての既存30件が合格し、検証用の1件だけが意図どおり失敗した。GitHub の PR API は `mergeable_state: blocked` を返し、マージが止まることを確認した。PR はマージせずに閉じ、検証用ブランチも削除した。検証用の失敗テストは main に含まれていない。

## ローカルと CI の共通手順

リポジトリのルートで実行する。

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run typecheck
npm run build
# ブラウザ確認（初回の準備）
npx playwright install chromium
npm run test:browser
```

`package-lock.json` の版で依存を導入する。`npm test` は `tests/*.test.cjs` の全件を実行するので、今後追加したテストも同じ手順に入る。2026年12月18日のローカル検証は Node 53件、Chromium 27件。ブラウザでは大会画面・編集、連番テスト、Google 接続版の模擬応答・要求時の no-store・端末保存領域の確認・接続終了後の履歴復帰・新版検出、調整さんのリンク登録を確認する。連番の実認証・接続終了の結果は [TASK-011](../tasks/TASK-011-gas-probe.md) に分けて記録する。保存失敗・競合・権限拒否も含む。テストの失敗は終了コードで伝わり、ワークフローは失敗を許容する設定にしていない。

TASK-003 で型検査・ビルドと、最低対応版のジョブでのブラウザテストを追加した。ジョブ名は維持し、必須チェックの対応は変えていない。2026年12月10日のローカルで33件＋ブラウザ10件の合格を確認。[TASK-003 の PR チェック](https://github.com/HodakaShigemi/kendo-sposho-jimu/actions/runs/49455839739) で3ジョブの合格を確認済み。

## 起動条件と結果

| 項目 | 設定 |
| --- | --- |
| 起動 | PR の作成・更新・再開、全ブランチへの push、手動実行 |
| 実行環境 | GitHub ホストの Ubuntu 24.04 |
| Node.js | 最低対応版22.12.0、24系、26系の3通り |
| 処理 | ロックファイルから導入 → Node の全テスト → 型検査 → ビルド。22.12.0 のみブラウザ導入（`--with-deps`）→ Chromium テスト |
| 結果の名前 | `Tests (Node 22.12.0)`、`Tests (Node 24)`、`Tests (Node 26)` |
| 制限 | 各ジョブ10分。同じイベント・ブランチの古い実行は取り消し |

`Checks` ワークフローの実行状況をリポジトリの Actions または PR の Checks で確認する。3つのジョブすべてが成功し、確認対象の最新コミットであることを見る。失敗・取り消し・未実行は合格として扱わない。

パスで起動を除外しないため、設定や文書の変更でもチェックが作られる。Actions は検証したコミット SHA に固定し、更新時に公式リリースと差分を確認する。必要な権限は `contents: read`、checkout 後の認証情報は保持しない。npm の取得キャッシュを使うが、毎回 `npm ci` で依存を構築する。この設定にデプロイや自動マージ、独自のシークレットは不要。

## main の保護設定

[ブランチ保護の設定](https://github.com/HodakaShigemi/kendo-sposho-jimu/settings/branches) に、完全一致の `main` を対象とする classic branch protection rule を作成した。

| 設定 | 値 |
| --- | --- |
| PR 経由の更新 | 必須 |
| 他の人のレビュー承認 | 必須にしない（1人で開発できるようにする） |
| 必須ステータスチェック | 上記3ジョブすべて |
| チェックの発行元 | GitHub Actions（app ID 15368） |
| 最新の main への追随 | 必須 |
| 管理者の迂回 | 許可しない |
| force push / ブランチ削除 | 許可しない |

保存後の API でも `protected: true`、`enforcement_level: everyone`、3つのジョブと発行元の一致を確認した。GitHub 連携ツールは保護設定の変更に対応していないため、ログイン済みブラウザから保存した。

非公開だった12月8日時点ではプラン条件により保護設定を利用できなかったが、ユーザーによる公開化で解消した。今回は公開状態の確認と保護設定だけを行い、課金は変更していない。

## 変更を統合する手順

1. 作業ブランチへ変更を push し、`main` 向けの PR を作る。main への直接 push は使わない。
2. PR の最新コミットの3ジョブがすべて合格したことを確認する。外部からの PR は GitHub 側の実行承認が必要になる場合がある。
3. main が先に進んだら作業ブランチに取り込み、再度 CI の合格を確認する。
4. 合格した PR をマージする。管理者にも同じ条件が適用される。

CI ジョブ名を変える際は、ブランチ保護の必須チェック名も合わせて更新する。古い名前が必須のまま残ると、チェック待ちが解消しない。

## 実装に合わせて追加する検証

| 追加時期 | 追加する確認 |
| --- | --- |
| TASK-003：PWA 画面 | 追加済み。型検査、ビルド、狭い画面での一覧・編集、入力保持、Service Worker のキャッシュ対象・更新 |
| TASK-004：実 API | 認証・許可利用者・編集者の検査、トランザクション、実保存の失敗・競合、API のキャッシュ禁止 |
| TASK-005：参加確認の統合 | 仮名データでの取り込み・照合・再取り込み、概要生成、確定前後の失敗 |
| TASK-007：利用開始 | iPhone の実機、ホーム画面起動、実アカウントのログイン、調整さんのリンク登録、効果音・振動 |

未実装のビルド・型検査・ブラウザテストを、空の成功ステップとして追加しない。モックが通っても、実認証や実機の確認済みとはしない。ローカルでの再現と CI の起動・実行は別々に記録する。

参照：[GitHub Actions の構文](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)、[setup-node の npm キャッシュとマトリクス](https://github.com/actions/setup-node)、[checkout](https://github.com/actions/checkout)、[必須ステータスチェック](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches#require-status-checks-before-merging)。

### 権限検証の自動実行

通常のブラウザテストには `tests/browser/access-check.spec.cjs` を含める。単独ではビルド後に `npm run test:browser -- tests/browser/access-check.spec.cjs` を実行する。アカウント切り替えのケースでは Google の認証・通信と Apps Script のサービスを模擬し、生成した GAS の業務処理を実行する。4人分の出欠詳細を照合した後、許可外の利用者に切り替え、詳細・一覧・更新の全件が 403 となりシートを開かないことを確認する。実 Google アカウントの権限検証とは別に扱う。

開発サーバーの稼働中に GAS を生成する場合、内容に差がない検証用モジュールは再書き込みしない。Vite の自動再読み込みで検証途中の入力を消さないためである。
