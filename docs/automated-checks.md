# 自動検証の運用

TASK-006 で [GitHub Actions の設定](../.github/workflows/checks.yml) を用意した。`origin` は非公開の [HodakaShigemi/kendo-sposho-jimu](https://github.com/HodakaShigemi/kendo-sposho-jimu)。初回 push の [Checks #1](https://github.com/HodakaShigemi/kendo-sposho-jimu/actions/runs/48059602862) で、Ubuntu 上の3つの Node.js 環境すべてが合格した。CI に失敗した変更のマージ禁止は、下記のプラン条件により未設定。

## 確認済みの実行結果

2026年12月8日、`main` の `3484434e365a986245b51608a5b53cbadf746c72` に対する push イベントを確認した。3つとも依存導入・全テストのステップが成功し、ログで30件合格・失敗0件を確認した。

| ジョブ | 実際の Node.js | 結果 |
| --- | --- | --- |
| Tests (Node 22.12.0) | 22.12.0 | 30件合格 |
| Tests (Node 24) | 24.22.3 | 30件合格 |
| Tests (Node 26) | 26.13.1 | 30件合格 |

PR に対するイベントでの実行はまだ確認していない。push に対する結果は上記の Actions 画面で確認できる。

## ローカルと CI の共通手順

リポジトリのルートで実行する。

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

`package-lock.json` の版で依存を導入する。`npm test` は `tests/*.test.cjs` の全件を実行するので、今後追加したテストも同じ手順に入る。現在は Apps Script の代替サービスによる6件と、共通スキーマ・業務判定・モックの24件。保存失敗・競合・権限拒否も含む。テストの失敗は終了コードで伝わり、ワークフローは失敗を許容する設定にしていない。

## 起動条件と結果

| 項目 | 設定 |
| --- | --- |
| 起動 | PR の作成・更新・再開、全ブランチへの push、手動実行 |
| 実行環境 | GitHub ホストの Ubuntu 24.04 |
| Node.js | 最低対応版22.12.0、24系、26系の3通り |
| 処理 | ロックファイルから導入 → 全テスト |
| 結果の名前 | `Tests (Node 22.12.0)`、`Tests (Node 24)`、`Tests (Node 26)` |
| 制限 | 各ジョブ10分。同じイベント・ブランチの古い実行は取り消し |

`Checks` ワークフローの実行状況をリポジトリの Actions または PR の Checks で確認する。3つのジョブすべてが成功し、確認対象の最新コミットであることを見る。失敗・取り消し・未実行は合格として扱わない。

パスで起動を除外しないため、設定や文書の変更でもチェックが作られる。Actions は検証したコミット SHA に固定し、更新時に公式リリースと差分を確認する。必要な権限は `contents: read`、checkout 後の認証情報は保持しない。npm の取得キャッシュを使うが、毎回 `npm ci` で依存を構築する。この設定にデプロイや自動マージ、独自のシークレットは不要。

## GitHub 接続後の確認

1. このローカル履歴を送るリポジトリを確定し、リモートを登録する。未作成なら作成先と公開範囲を決める。
2. ワークフローを含む変更を送信し、Actions が実行できること、3つのジョブが成功することを確認する。
3. PR の Checks に同じ結果が出ることを確認する。外部からの PR は GitHub 側の実行承認が必要になる場合がある。
4. 保護するブランチの ruleset / branch protection で、この3つのジョブを必須チェックにする。ワークフローの追加だけでは、失敗時のマージ禁止は強制されない。管理者の例外も含め、運用に合わせて設定する。
5. 動作確認用の変更でチェック失敗時にマージできないことを確認し、TASK-006 に実行 URL とコミットを記録する。

接続・push 時の実行確認は済んでいる。`main` の API 応答は `protected: false`、必須チェックなしだった。rulesets の取得は403で、GitHub から「GitHub Pro へのアップグレード、または公開リポジトリへの変更が必要」という応答を受けた。非公開のまま必須チェックを強制するには、保護機能を利用できる GitHub プランが必要。対応方針が決まるまでは、最新コミットの3ジョブ合格を人が確認してから統合する運用になる。

現在の課金・公開範囲は変更していない。GitHub 連携はブランチ保護の詳細取得にも権限制限があり、CLI は未ログインだったため、保護設定の変更・失敗時のマージ禁止の動作確認は未実施。プランと権限を整えた後に手順4・5を確認する。

## 実装に合わせて追加する検証

| 追加時期 | 追加する確認 |
| --- | --- |
| TASK-003：PWA 画面 | 型検査、ビルド、狭い画面での一覧・編集、入力保持、Service Worker のキャッシュ対象・更新 |
| TASK-004：実 API | 認証・許可利用者・編集者の検査、トランザクション、実保存の失敗・競合、API のキャッシュ禁止 |
| TASK-005：参加確認の統合 | 仮名データでの取り込み・照合・再取り込み、概要生成、確定前後の失敗 |
| TASK-007：利用開始 | Android / iPhone の実機、ホーム画面起動、実アカウントのログイン、CSV 選択、効果音・振動 |

未実装のビルド・型検査・ブラウザテストを、空の成功ステップとして追加しない。モックが通っても、実認証や実機の確認済みとはしない。ローカルでの再現と CI の起動・実行は別々に記録する。

参照：[GitHub Actions の構文](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)、[setup-node の npm キャッシュとマトリクス](https://github.com/actions/setup-node)、[checkout](https://github.com/actions/checkout)、[必須ステータスチェック](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches#require-status-checks-before-merging)。
