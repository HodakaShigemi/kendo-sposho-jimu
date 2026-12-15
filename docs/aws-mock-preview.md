# スマートフォン向けの AWS プレビュー

サンプルデータで大会一覧・編集・PWA の起動を確認するためのプレビュー。HTTPS URL を知っている人が閲覧できる。画面の変更は再読み込みでリセットされる。本番認証・実データは TASK-004 / 007 で扱う。

専用の CloudFormation スタック `tournament-dashboard-preview` に、非公開 S3 バケットと HTTPS 配信用の CloudFront を作る。S3 のパブリックアクセスブロックを有効にし、CloudFront の Origin Access Control にだけ読み取りを許可する。サイトは既定の CloudFront ドメインで配信する。S3 と CloudFront の利用量によって AWS の料金がかかる。

## AI エージェント向けの再配信手順

1. リポジトリのルートで `git status --short --branch` を確認する。公開依頼の範囲外の変更がビルドに混ざらないよう、対象のブランチと差分を確認する。
2. `portfolio` プロファイルで既存のスタックと配信 URL を確認する。SSO が期限切れなら `aws sso login --profile portfolio` で再認証し、その後に同じ照会をやり直す。既存スタックを参照できない場合は、認証・権限・接続先を確認してから再開する。

   ```sh
   aws --profile portfolio --region us-west-2 cloudformation describe-stacks \
     --stack-name tournament-dashboard-preview \
     --query "Stacks[0].Outputs[?OutputKey=='PreviewUrl'].OutputValue | [0]" --output text
   ```

3. 最新の配信物をビルドし、ローカルで確認する。配信前に、画面・サンプルデータ・生成された `web/dist/` に団体を特定できる情報、実データ、CSV、認証情報が含まれていないことを確認する。ブラウザの初回導入は [README](../README.md#pwa-モック版を動かす) を参照する。

   ```sh
   npm ci --ignore-scripts
   npm test
   npm run typecheck
   npm run build
   npm run test:browser
   ```

4. 検証が通り、公開する内容を確認できたら、リポジトリのルートから [配信スクリプト](../scripts/publish-aws-mock.sh) を実行する。スクリプトはファイル名と既知の識別情報を検査し、専用スタックの `PreviewBucket` に静的ファイルをアップロードする。以前の画面を開いたタブのために古いハッシュ付きファイルを残し、新しい `index.html` と `sw.js` は参照先のファイルを置いてから更新する。

   ```sh
   bash scripts/publish-aws-mock.sh
   ```

5. コマンドが出力した HTTPS URL を、既存の Service Worker に制御されていない新しいブラウザセッションで開き、今回の変更・大会一覧・モック編集・Manifest と Service Worker の読み込みを確認する。既存のブラウザで新版の案内が出た場合は、入力内容を確認し、対象サイトのタブとホーム画面から開いたアプリをすべて閉じてから開き直す。ユーザーには確認した URL、変更内容、検証結果を報告する。

## 利用終了

利用終了時は専用スタックの対象を確認し、対応するバケットを空にしてからスタックを削除する。バケットの中身も削除される。

実行結果は [TASK-009](../tasks/TASK-009-aws-mock-preview.md) に記録する。
