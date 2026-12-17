# 独立クラウド環境の合成データ事前試験（2026-12-18 JST）

## 現在の到達点

backup-cloud/google-rest.mjs：Cloud Runメタデータからのサービスアカウント認証（別プロジェクト/別サービスアカウント拒否）、Firestore RESTのトランザクション、Cloud KMSによる一時鍵の暗号化/復号（CRC32Cおよび暗号鍵リソース照合）を実装。追加npm依存なし。Firestore文書は単一JSON文字列として保存し、SDK互換の既存台帳アダプターで利用できる。競合やコミット成否不明を自動再試行しない。認可state以外の削除を拒否する。

backup-cloud/preflight.mjs：Cloud Run Jobの最初の実行対象。専用プロジェクト名プレフィックス、サービスアカウント、2つの異なる検証用データベース、検証専用KMS鍵、明示的な実行許可を要求。実行内容は各データベースに合成プローブ1件を書き込み読み戻し、ランダムな32バイト鍵をKMSで往復するだけ。FirebaseやOneDriveへの接続、家計データ、Microsoft秘密情報は扱わない。成功/失敗以外の秘密情報を標準出力しない。プローブは削除せず、後から件数確認する。

Dockerfileと.dockerignore：必要な2ファイルだけをコピーする非rootの最小構成。現時点のベースイメージはnode:24-slimタグであり、実際のビルド時には公式イメージのダイジェストを確認・固定する。Docker/gcloudが利用できないローカル環境のためコンテナ実ビルド・Google実API試験は未実施。HTTP模擬試験のみ。

## 承認対象の独立した検証資源（案）

- 新規専用プロジェクトID: tk-backup-staging-<unique>。既存Firebaseの本番・検証プロジェクトには作らない。既存請求先との関連付けは本人承認後のみ。
- 東京 asia-northeast1、Cloud Run Job 1個（1タスク・並列1・再試行0・タイムアウト120秒）、Artifact Registry 1リポジトリ（イメージを最小限保管）。
- Firestore Native Named DB 2個: backup-auth-staging / backup-ledger-staging。請求先の無料枠を全体で確認する。最初の試験専用で、実家計データ/トークンは未保存。2 DBのIAM分離は本格運用前に別途検証が必要。
- Cloud KMS software key 1個: archive-staging（鍵バージョン1、意図しない多世代ローテーションを初期段階で有効にしない）。鍵の破棄/削除は別途承認。鍵管理者と実行者を分離する。
- 専用サービスアカウント: backup-preflight。オーナー/編集者/既存Firebase権限を付与しない。事前試験ではFirestoreトランザクション開始、文書読取、新規作成のみのカスタム権限を検証する。KMS暗復号の権限は対象キーに限定。権限不足時には停止し、広い権限を自動付与しない。下記コマンドはレビュー用で未実行。
- 請求予算通知の目安500円/月（初期見積の管理値）。予算通知は支出のハード上限ではない。実請求先通貨、既存無料枠・リージョン料金と通知先を確認し、監視と手動停止方針を設定する。定期ジョブはこの段階で作らない。

## 料金の根拠（2026-12-18時点の公式仕様・目安）

- OneDrive長期保管：既存100GB内。今回Google Cloudに長期家計データ保管を追加しない。
- Cloud KMS software 1 active key version: 0.06 USD/月 + 0.03 USD/10,000暗復号操作の公表例。仮に毎日1往復なら月60操作で約0.00018 USD/月（鍵料金別）。
- Cloud Run: 1タスク1回の試験。運用時仮に1vCPU・512MiB・60秒×30回なら1800 vCPU秒/900 GiB秒程度。無料枠の使用状況、リージョン、実行時間で変動する。
- Firestore: 2 DBの無料枠は両方には適用されない。少量の文書読み書き・保存・ネットワークに従量課金。Cloud Build/Artifact Registry、ログ、外向き通信、将来のSecret ManagerやSchedulerも請求あり得る。
- 全体の実金額は請求アカウント・為替・税・リージョン・既存サービス利用によるため確定できない。500円は承認候補の監視予算であり価格保証ではない。無料枠利用を最大化し、増設は都度確認する。

## 設定手順案（手動レビュー対象、コピペ一括実行禁止）

1. Google Cloudコンソールで専用プロジェクトを作成し、既存請求先・利用中の無料枠・予算通知を確認。承認された固有IDだけを使用。API有効化: run.googleapis.com / firestore.googleapis.com / cloudkms.googleapis.com / artifactregistry.googleapis.com （ビルド方式によってcloudbuild.googleapis.com）。既存プロジェクトの構成は変更しない。
2. Firestore Native Standardの名前付きDBを2個作成、クライアント側ルールは拒否。サーバーSDK/RESTはIAMで保護するため隔離プロジェクトと最小権限が重要。プライベートなpayloadのインデックス除外は実トークン/マニフェスト格納前に設定。KMSリング・ソフトウェア鍵、専用SAを作成。FirestoreのBeginTransaction/Commit/Getに必要な権限を公式IAM/実APIの拒否・成功で検証し、既存Firebaseへのアクセスは不可とする。秘密鍵ファイルを発行しない。
3. Node公式イメージのダイジェストを公式レジストリで確認し、FROMをnode:24-slim@sha256:<verified digest>に固定する。backup-cloudだけをビルドコンテキストとし、コードレビュー済みのプリフライト用イメージを作成。Artifact Registryのイメージダイジェストを確認し、Cloud Runにはタグでなくダイジェストを指定する。
4. 以下は独立したテストJob作成時の設定例（変数・値をレビューしてから実行）。gcloud未導入環境で構文実行確認は行っていない。

```sh
# PROJECT=tk-backup-staging-<unique> (本人承認済みの固有ID)
# SA=backup-preflight@PROJECT.iam.gserviceaccount.com
# IMAGE=asia-northeast1-docker.pkg.dev/PROJECT/REPO/IMAGE@sha256:<verified>
# KEY=projects/PROJECT/locations/asia-northeast1/keyRings/backup-staging/cryptoKeys/archive-staging
gcloud run jobs create backup-preflight \
  --project="$PROJECT" --region=asia-northeast1 --image="$IMAGE" \
  --service-account="$SA" --tasks=1 --parallelism=1 --max-retries=0 \
  --task-timeout=120s --cpu=1 --memory=512Mi \
  --set-env-vars="BACKUP_MODE=staging-synthetic-preflight,BACKUP_PREFLIGHT_APPROVED=NO,BACKUP_PROJECT_ID=$PROJECT,BACKUP_SERVICE_ACCOUNT=$SA,BACKUP_AUTH_DATABASE=backup-auth-staging,BACKUP_LEDGER_DATABASE=backup-ledger-staging,BACKUP_KMS_KEY=$KEY"
# Job作成のみ。スケジューラーを登録せず、自動起動しない。
# 明示承認された1回の試験のみチャネルにNOを残して実行時上書き。
gcloud run jobs execute backup-preflight --project="$PROJECT" --region=asia-northeast1 \
  --update-env-vars=BACKUP_PREFLIGHT_APPROVED=YES --wait
```

5. 実行ログに "status":"passed","mode":"staging-synthetic-preflight" が出ること、完全に隔離された2 DBの合成プローブ各1件だけ、KMS鍵バージョン1、既存Firebase/OneDrive未接続を検証する。コスト/権限/ビルド結果を確認。以降はJobの設定をNOのまま維持する。失敗時は自動再実行しない。

## 後続工程

実プリフライトの合格後にMicrosoft Entra登録・本人の初回同意・安全な認可コールバックと専用フォルダID固定、秘密情報ストア、独立した基準承認サービス、実Firebaseの読取専用権限試験、通知監視、実OneDrive合成データ試験を行う。実データ・定期実行は別承認。今回のDockerイメージには本番/日次バックアップ実行コードを含めず、プリフライト以外の稼働を意図的に禁止している。

公式資料:
- https://cloud.google.com/run/docs/create-jobs
- https://cloud.google.com/run/docs/execute/jobs
- https://cloud.google.com/run/pricing
- https://cloud.google.com/kms/pricing
- https://cloud.google.com/firestore/pricing
- https://cloud.google.com/firestore/quotas
- https://cloud.google.com/artifact-registry/pricing
- https://cloud.google.com/billing/docs/how-to/budgets
