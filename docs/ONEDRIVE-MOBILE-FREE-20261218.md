# スマートフォン中心の追加費用0円バックアップ（2026-12-18 JST）

## 前提
ユーザーの回答 A（スマートフォンが中心）を反映。PCの定期利用を必須とする案は優先度を下げる。追加契約・有料アプリ・クラウドリソース新設・Firebase料金プラン変更は不可。既存アプリとOneDrive 100GBを活用する。

OneDrive公式Androidアプリの標準機能で、自動アップロードはカメラの写真/動画が対象。任意の家計バックアップファイルは手動アップロードが可能。ファイルの共有先にOneDriveが現れるか、.tkbが受け入れられるかは実機要確認。ブラウザのWeb Share APIはユーザーの操作（タップ）とOSによる共有先選択が必要で、共有完了はクラウド到達を証明しない。直接Microsoft Graph OAuthは新規Entra登録の無料利用可否未確認、SPAトークン有効期限の制約あり。

## 今回の試作
- ci/browser-mobile-backup.mjs：既存の認証済みスナップショットを利用し、既存Web Cryptoの暗号化・独立復旧・SHA-256/復号照合を実施。共有操作の前にファイルを作成、セッションが変化した場合は停止。平文の復旧コードや家計データは共有しない。暗号化済みのFileだけを返す。
- 非対応ブラウザ・共有ファイル非対応・OneDriveが共有先にない場合のため、暗号化.tkbをブラウザからダウンロードしてOneDrive公式アプリへ手動アップロードできるフォールバック。ユーザーのジェスチャー、準備から10分以内か、UID/認証の現在性を確認。
- 共有成功/ダウンロード開始は shared-unverified / download-unverified とし、実際の端末保存やクラウド同期完了と誤認しない。キャンセルのみ同じファイルの再共有を可能にし、結果不明なら自動再操作しない。アプリ利用時の1日1回自動生成・ダウンロード可否は後続の実機検証。実際の共有先はユーザーが選択する。
- ci/check-browser-mobile-backup.mjs：Node Web Cryptoと模擬Navigator・Documentによるテスト。暗号化、復号照合、試作外のファイル拒否、セッション切替、ユーザー操作なし、キャンセル、非対応、ダウンロード、結果不明、期限切れを検証。Galaxy Z Fold6実機・Android Chrome・OneDrive実共有、実ダウンロード、実同期は未検証。

## 自動転送の候補（未採用）
MetaCtrlのAutosync for OneDrive（OneSync）の公式説明では、無料版は1フォルダペア・アップロード10MB以下、有料版は複数ペア/大きいファイル等。ユーザーガイドにUpload Only・予定同期・名前パターンの指定がある。現時点の家計JSON約1MBの暗号化ファイルはおおむね10MB以内と想定されるが、実データでは未計測。無料版で必要なフィルタと自動同期が使えるか、AndroidのDownloadフォルダ利用可否、必要なMicrosoft同意権限を本人が確認し、機能が無料で使えることを実機で検証後に判断。無料版の条件変更や10MB超過時には課金しない。
- 設定する場合は暗号化バックアップ専用フォルダを優先。ダウンロード先の制限でDownloadを使う場合、tk-kakeibo-*.tkbの厳格な許可フィルタが実際に機能することを合成ファイルで確認してから、バックアップ専用OneDriveフォルダへUpload Only（クラウド削除を伝播させない）を設定する。一般のダウンロード、写真、文書、平文バックアップは絶対に送信対象にしない。確認できなければ採用中止。2方向・ミラー・アップロード後削除は禁止。
- 無料の第三者アプリが端末ファイルやOneDrive全体への広い権限を求める可能性がある。本人の権限確認・明示同意なしに利用/接続しない。現時点では公式OneDriveへの手動アップロードを安全な既定候補とし、第三者アプリのインストール/認可を行っていない。
- 無料の完全無人バックアップ（アプリを開いていない日を含む）は保証不可。日次自動生成が利用時のみとなる可能性や、OSのアプリ制限による自動同期遅延も考慮する。クラウド着信・世代管理・復元は独立した手順で確認する。

## 次工程
検証アプリの管理画面にスマートフォン向け「暗号化バックアップ」設定と「共有／ダウンロード」ボタンを導入する設計、復旧コード確認、復元時の独立復号を実機で試す。自動転送は別承認。実際のアプリ公開・家計データ取得/書込・OneDrive送信・課金は今回実施していない。

公式資料：
- https://support.microsoft.com/en-us/onedrive/manually-upload-files-or-photos-with-onedrive-for-android
- https://support.microsoft.com/en-us/onedrive/automatically-save-photos-videos-with-onedrive
- https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share
- https://metactrl.com/docs/upgrades/?app=onesync
- https://metactrl.com/userguide/?app=onesync
