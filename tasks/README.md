# 開発タスクの管理

このディレクトリでは、別チャットでも引き継げる単位で開発作業を管理する。現在はリポジトリ内のファイルを使用し、GitHub Issues や自動起動の連携はまだ導入していない。

## タスク一覧

| ID | 作業 | タスクファイル |
| --- | --- | --- |
| TASK-001 | PWA の構成と共通 API の方針を決める | [TASK-001-pwa-architecture.md](TASK-001-pwa-architecture.md) |
| TASK-002 | 共通データ・API のスキーマとモック | [TASK-002-shared-contracts.md](TASK-002-shared-contracts.md) |
| TASK-003 | 採用済み画面を PWA の骨組みに移す | [TASK-003-pwa-shell.md](TASK-003-pwa-shell.md) |
| TASK-004 | 認証付き API と保存 | [TASK-004-authenticated-api.md](TASK-004-authenticated-api.md) |
| TASK-005 | 参加確認と共通情報の接続 | [TASK-005-participation-integration.md](TASK-005-participation-integration.md) |
| TASK-006 | 自動検証 | [TASK-006-automated-checks.md](TASK-006-automated-checks.md) |
| TASK-007 | 初期登録・移行・実機確認・配信手順 | [TASK-007-release-preparation.md](TASK-007-release-preparation.md) |
| TASK-008 | README・エージェント向け文書の点検と更新 | [TASK-008-documentation-refresh.md](TASK-008-documentation-refresh.md) |
| TASK-009 | 匿名化した PWA モックの AWS プレビュー | [TASK-009-aws-mock-preview.md](TASK-009-aws-mock-preview.md) |
| TASK-010 | 参加確認の集計と取り込みモック | [TASK-010-participation-summary.md](TASK-010-participation-summary.md) |
| TASK-011 | Apps Script API 接続検証 | [TASK-011-gas-probe.md](TASK-011-gas-probe.md) |
| TASK-012 | 団専用アカウントの読み書き権限 | [TASK-012-shared-account.md](TASK-012-shared-account.md) |

構成案と、各タスクを並行して進められる条件は [PWA 設計案](../docs/pwa-architecture.md) を参照する。

状態は各タスクファイルの冒頭を正とする。一覧には状態を重複記載しない。「着手可」は、依頼を受ければ開始できるという意味で、自動実行の指示ではない。

## 状態

| 状態 | 意味 |
| --- | --- |
| 下書き | 目的、範囲、必要な情報、完了条件を整理している |
| 着手可 | 依頼範囲が明確で、前提条件が満たされている |
| 進行中 | 担当チャットで作業している |
| 確認待ち | ユーザーなどの判断・実機確認が必要。依頼した確認内容を明記する |
| 保留 | 依存するタスクや外部の条件が未解決。再開条件を明記する |
| 完了 | 完了条件を満たし、変更内容と確認結果を記録している |

これは開発タスクの状態であり、アプリに表示する大会準備業務の状態とは別に扱う。

## 作成と引き継ぎ

1. [TEMPLATE.md](TEMPLATE.md) を複製し、未使用の ID を割り当てる。ファイル名は `TASK-009-short-name.md` のようにする。
2. 目的、成果物、変更範囲、前提、完了条件、確認方法を具体化する。実装済みかどうか判定できる条件を書く。
3. 一覧に登録する。前提条件が満たされれば「着手可」にする。
4. 作業を依頼するチャットに、タスク ID またはファイルを渡す。担当チャットは着手時に担当欄と状態を更新する。
5. 終了時に、結果・確認の証拠・残る作業を同じタスクへ記録する。次の作業が必要なら、新しいタスクを登録する。

1つのタスクで1つの成果を扱う。例えば「参加確認のすべて」ではなく、「CSV を解析し取り込み前の確認情報を返す」「対象者と回答を対応づけ、未回答を判定する」のように分けられる。

複数のチャットが同じタスクへ重複着手しないよう、進行中の担当を確認する。設定済みの CI・main の必須チェックとPRによる統合手順は [自動検証の運用](../docs/automated-checks.md) を参照する。並行開発用の Worktree、自動起動の仕組みは今後の工程で整える。

## 共通の完了判定

- 完了条件ごとに確認結果を残す。未実施の確認と、不合格の確認を区別する。
- 実装タスクでは、関連するテスト・設定・利用手順も含めて整える。
- 文書タスクでは、既存の合意との整合、リンク先、未決定事項の扱いを確認する。
- 必要な人の判断や実機確認が残る場合は、次の対応と状態を記録する。
- コミット済み・未コミット、ローカルでの確認・外部環境での確認を区別する。
