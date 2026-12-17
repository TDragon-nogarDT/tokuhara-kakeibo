# OneDrive バックアップ自動実行の第2段階（2026-12-18 JST）

## 設計・実装済み（模擬検証のみ）

- ci/onedrive-auth.mjs：個人用Microsoftアカウント専用のOAuth認可コードフロー。PKCE S256、10分有効のランダムstate、操作者セッションに結び付けた一回限りのstate消費を要求する。要求する権限は Files.ReadWrite.AppFolder と offline_access。広い権限や不明な応答は拒否する。認証情報の生値を応答やログに含めない。
- リフレッシュトークンを別保管の256ビット鍵でAES-GCM暗号化し、アプリID・リダイレクトURI・保存先ID・世代番号に結び付ける。新しいトークンの保存を原子的な比較更新（CAS）で確定してからアクセストークンを返す。同一プロセス内の同時更新は一つにまとめる。失効・権限拡大・書込失敗・競合・保存先不一致では停止する。再認可による既存レコードの交換と鍵ローテーションは未実装。
- ci/backup-job.mjs：JSTの同一日内で1回のみ取得・保存する原子的claim、転送前に候補IDとハッシュを記録、暗号化・OneDrive新規保存・読み戻し・復号・マニフェスト確認、初回基準レビュー、失敗の通知データを実装。転送や確定が不明なら自動再送しない。異常時の通知は安全なコードのみ、通知失敗も結果として返す。実スケジュールと通知アダプターは未実装。
- データ取得元は既存のネイティブJSON/gzip形式を注入する設計。直接の読み取り専用取得方式は別途検証。

## 実行環境の選定案（未契約・未設定）

第一候補は独立したGoogle Cloud Run Job（Node.js、公開Webアプリとは別サービス）＋Cloud Scheduler＋Firestore（プライベートな台帳・暗号化トークン）＋Secret Manager（OAuthクライアントシークレットとトークン暗号化鍵）＋Cloud KMS（バックアップデータ鍵のラップ用）。長期アーカイブはOneDriveのみ。鍵復旧のため、別途安全なオフライン回復方式を設計・検証してから有効にする。Cloud Runは低頻度ジョブに適し、Schedulerと一部のサービスに無料枠があるが、請求先の状況、リージョン、ログ・ネットワーク・KMS等により課金の可能性がある。ゼロ円保証不可。KMSソフトウェア鍵の例では1アクティブバージョン0.06米ドル/月＋操作別料金。料金プラン変更やクラウドリソース作成はしない。既存Cloudflare Workerは無料プランCronのCPU時間10ms制限があり、データ検証と暗号化処理の安定実行が未検証のため現状では優先しない。

## 接続に必要な条件

1. Microsoft Entraのアプリ登録可否（個人Microsoftアカウントをサポートするテナント・アプリ種別）、固定HTTPSコールバックURL・運用者認証付きの認可開始/完了サービスを確認する。認可コールバックは認証済みの本人セッション、短期の一回限りのstateに限定。URLクエリ・ヘッダー・POST本文をアクセスログに出さない。コードやシークレットをチャットへ貼らない。
2. 専用フォルダID・drive IDのピン留めは初回に必要。独立した短期の認可・メタデータ確認工程で本人の専用フォルダを確認してから、永続トークン接続を実施する。専用フォルダが作成され得るため、実認可は本人同意後のみ。現在はこの初回確認サービスを実装していない。個人アカウントによる実OAuth応答のscopeやGraphメタデータは未確認。想定外なら権限拡大せず停止。
3. FirestoreのCASトークンストアは read と compareAndSwap を実トランザクションで実装する。世代番号の単調増加と対象ドキュメント固定、過去世代のロールバック禁止、トークン更新用とバックアップ検証用の権限分離。認可stateは永続ストアに短期保存し、操作者セッション＋stateの一致で原子的に消費。ログに書かない。鍵はSecret Manager等から直接注入。暗号化済みレコードは公開しない。
4. Job台帳は claim(slot) を重複不可の原子的作成、recordTicket を同一claim・未確定状態に限ったCAS、finish を同一claim・未確定状態のみのCASとする。verifiedは直前の確認済み世代との比較更新を同時確定する。確定済みレコードをfailedで上書きしない。通知が失敗した場合は独立した監視タスクで異常を検出する。期限切れclaimを自動再割当しない。候補の照合・復旧は人のレビューを経る。時刻は後続で決定する。
5. FirebaseのネイティブバックアップはBlaze/GCS前提。追加GCS長期保存は不要にする方針。読み取り用サービスアカウントのIAM権限は実際に読取のみとなるか検証環境で確認し、GET成功・PUT/PATCH/DELETE拒否・他のパス/環境へのアクセス拒否の安全境界を検証できない限り本番で採用しない。Firebaseのデータ取得方法や料金プラン変更は別途承認。管理者OAuthトークンを安易に利用しない。
6. 検証用データのみで実接続、連続実行、通知、鍵を使った復元、トークン失効、クラウド費用、権限範囲を確認。本番家計データ取得・送信は別途承認。現在の公開アプリ・本番データには一切変更なし。

## 公式資料

- https://learn.microsoft.com/azure/active-directory/develop/v1-protocols-oauth-code
- https://learn.microsoft.com/azure/active-directory/develop/refresh-tokens
- https://learn.microsoft.com/graph/onedrive-sharepoint-appfolder
- https://cloud.google.com/run/pricing
- https://cloud.google.com/scheduler/pricing
- https://cloud.google.com/secret-manager/pricing
- https://cloud.google.com/kms/pricing
- https://developers.cloudflare.com/workers/platform/limits/
- https://firebase.google.com/docs/database/rest/auth
