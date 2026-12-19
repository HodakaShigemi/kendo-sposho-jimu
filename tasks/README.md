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
| TASK-013 | 要注意の大会準備業務を優先管理する | [TASK-013-task-priority.md](TASK-013-task-priority.md) |
| TASK-014 | 概要更新を開くタップで状態選択が反応する不具合を直す | [TASK-014-edit-status-tap.md](TASK-014-edit-status-tap.md) |
| TASK-015 | 概要更新から戻ったときに元の業務を見失わないようにする | [TASK-015-edit-return-position.md](TASK-015-edit-return-position.md) |
| TASK-016 | 大会種別のひな型で概要更新を選択式にする | [TASK-016-edit-choice-templates.md](TASK-016-edit-choice-templates.md) |
| TASK-017 | 調整さんの作成画面と集計用 URL を大会から開く | [TASK-017-chouseisan-survey.md](TASK-017-chouseisan-survey.md) |
| TASK-018 | 事務局が大会を新規登録する手順を決める | [TASK-018-tournament-registration-flow.md](TASK-018-tournament-registration-flow.md) |
| TASK-019 | 大会登録時に大会ごとのひな型を選べるようにする | [TASK-019-tournament-template-selection.md](TASK-019-tournament-template-selection.md) |
| TASK-020 | 大会種別から設定ファイルに従って初期タスク一覧を自動作成する | [TASK-020-default-tournament-tasks.md](TASK-020-default-tournament-tasks.md) |
| TASK-021 | 概要の編集候補をタスク種別ごとに設定する | [TASK-021-task-type-choices.md](TASK-021-task-type-choices.md) |
| TASK-022 | Gmail の大会案内からタスク一覧の下書きを作る業務を設計する | [TASK-022-gmail-task-draft-design.md](TASK-022-gmail-task-draft-design.md) |
| TASK-023 | 大会一覧でタスクの表示・非表示を切り替えられるようにする | [TASK-023-tournament-task-visibility.md](TASK-023-tournament-task-visibility.md) |

構成案と、各タスクを並行して進められる条件は [PWA 設計案](../docs/pwa-architecture.md) を参照する。

状態は各タスクファイルの冒頭を正とする。一覧には状態を重複記載しない。「着手可」は、依頼を受ければ開始できるという意味で、自動実行の指示ではない。

## 残る手動確認

2026年12月18日から当面、スマートフォンの動作保証は iPhone の Safari とホーム画面起動を対象とする。Android の未検証はタスク完了やリリースを妨げない。Chromium の自動テストは継続する。

**確認済み**　[連番テスト](TASK-011-gas-probe.md)は許可外アカウントの確認を含めて完了。iPhone での連番更新、Google ログイン、大会一覧、概要の保存、ホーム画面への追加・起動、状態欄の手動選択、保存・キャンセル後の位置復元。検証版 v3 の CSV 取り込み、通信断時の入力保持、接続終了後の表示、お礼・効果音と、検証版 v4 の[調整さん連携](TASK-017-chouseisan-survey.md)も確認済み。[新版の配信](../docs/dashboard-api.md#新版の確認)をまたぐ iPhone の入力保持・保存・再起動後の版番号と保存内容、[検証 API の未認証拒否](../docs/dashboard-api.md#未認証チェック)も確認済み。団用アカウントで大会情報の閲覧、概要の保存・再取得、詳細 API の個人別出欠・未回答者名・コメント原文を確認済み。他アカウントでは画面に情報が表示されないことを確認した。

### 接続版の確認済み事項

- **TASK-004**　Google 直接接続を維持し、[端末への非保存と接続終了後の再表示防止](../docs/dashboard-api.md#端末への保存禁止)を必須とする。Google 管理の HTTP 応答ヘッダーに関する追加の手動確認は不要。

### 本番切り替え前

- **開発担当**　TASK-004・005 は2026年12月18日に開発完了。別アカウントでの一覧取得・概要更新・出欠詳細取得について、未実施の実 API 拒否試験を[本番切り替え前のチェックリスト](../docs/sheet-operations.md#本番切り替え前の権限確認)で管理する。
- **団の管理担当**　[運用手順](../docs/sheet-operations.md)に沿って利用開始範囲と移行の有無・対象大会を決める。切り替え先で複数端末の保存・再取得・競合、一覧の個人情報・参加者用 URL の除外を最終確認する。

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
