# TASK-009：匿名化した PWA モックの AWS プレビュー

| 項目 | 内容 |
| --- | --- |
| 状態 | 完了 |
| 担当 | Codex（本チャット） |
| 依存タスク | TASK-003、AWS CLI の portfolio プロファイル |

外出先のスマートフォンから PWA モックを確認できる HTTPS URL を用意する。配信対象は `web/dist/` のサンプル画面と静的ファイル。TASK-004 の認証・実保存と TASK-007 の本番配信は別工程。

- [x] 配信物に団体名、実名、実データ、認証情報が含まれない。
- [x] 専用の非公開 S3 バケットを作成し、CloudFront を経由して HTTPS で配信する。
- [x] 公開 URL で一覧、編集、Manifest と Service Worker を確認する。

結果と再配信の手順は [AWS プレビュー](../docs/aws-mock-preview.md) に記録する。

## 結果・引き継ぎ

- 団体名を「剣道大会の運営サンプル」に変更。配信ファイルは仮名の固定データを使用し、ファイル一覧と既知の識別情報を検査した。
- Node テスト33件、Chromium テスト10件、型検査、ビルド、CloudFormation テンプレートの `cfn-lint` が合格。
- 2026年12月15日、`portfolio` の AWS SSO を再認証し、`us-west-2` の専用スタック `tournament-dashboard-preview` に公開。URL はスタックの `PreviewUrl` から取得できる。
- 公開 HTTPS URL を Chromium の390px幅で表示し、全6業務、モック保存と再読み込み時のリセット、Manifest、アイコン、有効な Service Worker を確認した。HTTP は HTTPS に転送された。
- S3 のパブリックアクセスブロックは4項目すべて有効。バケットポリシーは非公開判定で、S3 URL の直接アクセスは403だった。
- iPhone・Android の実機とホーム画面追加は引き続き TASK-007 で確認する。
