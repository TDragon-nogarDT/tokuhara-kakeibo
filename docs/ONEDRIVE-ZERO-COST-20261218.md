# 追加費用0円のバックアップ方針（2026-12-18 JST）

## 方針変更

有料または従量課金の可能性のある新規契約・Google Cloud構築・料金プラン変更は行わない。PR #51のクラウド実行案は保留し、既存Firebaseの認証済みバックアップ取得と既存OneDrive 100GBのみを使う方法を優先する。実サービスの設定・データ・課金変更なし。

Microsoft Graphをブラウザから直接利用する場合も、個人Microsoftアカウント対応のEntraアプリ登録、限定フォルダの同意、SPA用認可コードフローが必要。個人アカウントのみで無料のアプリ登録が可能かは未確認。Microsoft公式資料では新規Workforceテナント作成は有料顧客に限定されるとされるため、新規契約や課金情報登録を前提にしない。またSPAリフレッシュトークンには24時間の期限があり、完全な無人長期実行は保証できない。

## 費用を追加しない第一候補

Windowsの既存OneDrive同期フォルダ内にアプリ専用サブフォルダ Tokuhara-Kakeibo-Backup を作り、既存アプリを利用した際にWeb File System Access APIで暗号化アーカイブを保存する。Microsoft Graph/Entraアプリ登録、サーバー、KMS、スケジューラーなし。ユーザーによる初回のフォルダ選択、安全な復旧コードの控え、非抽出CryptoKeyのブラウザ内保存許可が必要。適用前にPCに既存のOneDriveクライアントがあることを確認する。Windows Chrome/Edge候補。モバイルではAPI対応が未確認なので、暗号化されたファイルの手動ダウンロードとOneDriveへの共有を代替案とする。PCの常時起動は不要だがアプリを開かない日には保存できない。ブラウザ/PC休止・権限失効・オフライン時も保存できない。現在のFirebase契約の利用量が上限を超えないよう既存状況を確認する。無料枠超過や新規プラン変更をしない。

## 今回の試作

- ci/browser-local-backup.mjs: Browser Web Crypto HKDF-SHA256 + AES-256-GCM。ランダム32バイトの復旧コードを初回作成し、非抽出HKDF CryptoKeyを使用。アーカイブごとのsalt、nonce、UUIDと認証付き暗号化、完全なバックアップ構造検証、復号試験、SHA-256比較。コードは復旧時以外表示しない運用を想定し、外部送信/平文永続化/ログ出力なし。復旧コードを失い、端末のキーも失った場合の復号は不可能。ユーザー自身のパスワード管理等でOneDriveとは別に保管する。鍵漏えい時は別の復旧コードで新世代を作る設計が必要。ブラウザ同一オリジンの悪意あるJSからキー使用を完全に防げるわけではない。
- 専用フォルダ名固定と書込権限確認、ランダム名の既存確認、新規作成、読み戻し・復号・照合、日次claim、結果不明時の再送防止。File System Accessのcreate:trueには原子的な新規作成専用条件はない。ランダムUUIDと既存チェック、対応ブラウザのexclusive writerで緩和するが、同時に別プロセスが同じ名前を作る競合を完全には排除できない。削除は実装しない。
- ci/browser-local-store.mjs: IndexedDBへの設定（非抽出CryptoKey・フォルダハンドル）とJST日次claimの仕組み。UID+環境でスコープ分離する設計。ユーザーが復旧コードを控えたことを明示確認後のみ記憶する。平文家計データをこのストアに保管しない。ローカル保存(端末単位)の履歴は環境・UID・ブラウザ単位であり、複数デバイスにまたがる全体での日次1回を保証しない。
- Node Web Cryptoと模擬フォルダ、模擬ストアによるテストPASS。ci/check-browser-local-store.htmlに実ブラウザ用のIndexedDBテストを用意。ローカルChromium実行バイナリが欠落しているため今回は実行不可。実際のFile System Accessのフォルダ選択・保存・OneDrive同期、端末再起動後の権限保持は未検証。公開アプリへの統合・公開は行わない。
- 成功状態は local-verified / cloudSync:unverified と明示。ローカル読み戻しが成功しても、OneDriveのクラウド側への同期成功やクラウド側の別端末での復元を保証できない。実環境でOneDrive Webから暗号化ファイルを確認する手順が必要。
- 既存のJSONバックアップ/復元機能は変更しない。新形式(.tkb)の復号後は既存JSON形式に戻るため、後続の復元画面で検証・復元確認を実装する。本番への自動復元は行わない。

## 次工程

1. 実ブラウザでのIndexedDBと非抽出鍵保存、専用フォルダ選択・再起動後の権限、暗号化保存、OneDrive Web上の同期到達を合成データで検証。ユーザー本人のローカルPC操作が必要な場合は、必要最小限の初回操作を依頼する。
2. 検証アプリの管理画面へ連携設定・復旧コード保管確認・利用時日次バックアップ・状態表示・暗号化ファイル復号/復元を実装し、既存の認証セッション検証を維持する。アプリ起動中のみ動作。Firebase呼び出し回数を抑え、本番公開は検証合格後に別途承認。
3. 運用後の世代管理・異常検知・クラウド同期確認・通知・複数端末での重複の扱いを決定。日次30/週次12/月次24の上限案は維持するが、削除は別に確認する。

公式資料:
- https://learn.microsoft.com/entra/fundamentals/sign-up-organization
- https://learn.microsoft.com/azure/active-directory/develop/v1-protocols-oauth-code
- https://learn.microsoft.com/graph/onedrive-sharepoint-appfolder
- https://developer.chrome.com/docs/capabilities/web-apis/file-system-access
