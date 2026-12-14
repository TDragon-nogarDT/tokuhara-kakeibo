# 現行HTMLの機能境界と分離順序（2026-12-14）

基準: PR #19 HEAD 080085e68517105d934fe1a9baaf17c8b1bc5c29（CI合格）、index.html blob ae1a68c96c57127f6bb777ab45a2af48827d05e1。旧JSXではなく当該HTMLを仕様確認の起点にする。今回の調査は主要境界の静的棚卸しであり、完全な呼出グラフ・実機確認ではない。

| 境界 | 現行の主要シンボル | 依存・副作用 | 現行の検証 |
|---|---|---|---|
| AI入力検証 | tkValidateAiFile, tkAiCategoryMap | 引数と標準JSのみ。画像/PDFの種類、14 MiB、品目番号・重複・カテゴリID | check-auth.mjs |
| AI通信 | getAuthTok, getAppCheckTok, getAiHeaders, tkAiRequest, Ka | Firebase Auth/App Check、設定、セッション境界、fetch。5箇所のAI機能から一元入口へ | check-auth.mjs |
| CSV | ode, xu | カテゴリ名変換。CSV式注入対策、引用符と改行、負数 | check-source-boundaries.mjs |
| 旧形式互換 | Rm, v1, S0 | 支払方法文字列・DBパス。データ互換性に注意 | 個別テスト追加候補 |
| 毎月の個人費 | __tkRecurringForMonth, __tkMergeRecurring | eN()、月別snapshot、開始月/終了月、非表示項目保護。Mde・保存処理が利用 | check-source-boundaries.mjs |
| 共同費集計 | Dl → calculateHouseholdTotals | finance-core.mjs、マスターと月次データ | check-finance.mjs |
| レシート・分担・月次履歴 | tkReconcileReceiptRows, tkComputeShares, tkCreateVersionedMonth | receipt-integrity / split-integrity / month-integrity | check-finance.mjs |
| 認証セッション・キャッシュ | tkObserveAuthSession, tkRequireReadSession, tokLocalCacheKey, clearSensitiveLocalCache | UID、ローカルキャッシュ、基準値、画面再読込 | check-auth.mjs / check-auth-session.mjs |
| 読み書き | Dt, fr, tkCloudGetState, tkCloudCasSave, tkGetMonthCasState, tkPutMonthCasState | 認証、App Check、ETagによる競合防止、保存後再読込 | check-rest-auth.mjs |
| バックアップ | tkRestoreDeepEqual, tkValidateBackupData, tkExportBackupSnapshot, tkPrepareRestoreBackup, tkRestoreBackupAtomically | 先頭2関数は純粋。後続は認証、ルート読取、ETag、退避、復元確認 | check-backup.mjs / check-rest-auth.mjs |
| 資産 | analyzeAssetChanges, analyzeLinkedSavingsGoals, tkAssetLoad, tkAssetSave | asset-phase2b.mjs と Dt/fr、画面状態 | 既存テスト・実機確認 |
| 追加台帳 | tkRC3RollupAddon, tkRC3AdjustedFamily, TkAddonPanel | 台帳の集計と画面、nextphase.htmlとの連携 | 分離前に対応する台帳仕様と回帰テストを確認 |
| UI | xde, bde, Ede, cN, Mde, Dde, Ode, kde | React、画面状態、保存・同期、設定、各処理 | 実機での比較が必要 |

## 個人費の実装差

finance-core.mjs の selectPersonalRecurring は当月のみライブデータを選び、開始・終了月を扱わない。現行HTMLの __tkRecurringForMonth は当月以降をライブとし、過去月はsnapshot（空配列を含む）を優先して、全対象月に開始月（含む）・終了月（含まない）のフィルタをかける。__tkMergeRecurring は表示されていない項目をマスターに残す。既存モジュールを無条件に置換・流用しない。過去月の完全不変性は別途検証する（現在の開始・終了月マップが過去snapshotにも適用されるため）。

## 次の分離順序

1. AI入力検証の2関数（通信・認証・UIは据え置き）。既存の正常・異常系を維持。
2. CSV出力と日付処理。カテゴリ変換・タイムゾーン・文字列と数値の差を維持。
3. バックアップの純粋な形式検証・比較。復元通信の分離は後回し。
4. 毎月の個人費・台帳集計。現行の振る舞いと既存財務モジュールの差分を先に整理。
5. 認証・保存・同期・画面。複数機能に波及するため独立した実機検証計画が必要。

公開用モジュールを追加する場合は import、CSPハッシュ、sw.js、配布8ファイルの一覧、隔離ビルドと検証公開手順を同時に更新・検証する。今回の変更は開発資料・テスト・CIに限定し、アプリとデータは変更しない。

## 追加した回帰テスト

node ci/check-source-boundaries.mjs [index.html] は既存HTMLから2つの機能境界を抽出し、合成データのみで実行する。固定した現在月を用い、開始/終了月、年跨ぎ、過去snapshot、空配列、別人、非表示項目を残すマージ、CSV式注入対策、引用符・改行・負数の出力を確認する。CIでは通常版と隔離ビルド双方に適用する。ソース境界の変更時はテストもレビューする。このテストは画面や実際のFirebase同期の検証を代替しない。

## 分離の実績（2026-12-15、未公開候補）

- PR #21: AI入力検証の2関数を ai-integrity.mjs に分離。AI通信・認証・UIは変更しない。
- 今回: CSV生成 buildExpenseCsv（カテゴリ名称の変換関数は呼出元から渡す）、月・曜日表示、資産の前月・遡及月リスト・月末日、年収画面の月ラベルを export-calendar.mjs に分離。ode は既存の呼出口として維持。ローカル時間を使う既存Dateの意味、現在日時の取得処理 Z$/eN、月次選択範囲 tde/nde は変更しない。資産モジュールの東京時間基準との統一も今回の対象外。
- CI: 配布対象は10ファイル。既存テストを実際の新モジュールに接続し、追加テストは Asia/Tokyo・UTC の双方で通常版・隔離ビルドを検証する。
- 公開前の停止条件: automation/staging-deploy の現行ワークフローは8ファイル固定。配布10ファイルへの変更（公開前の集合照合、公開後の全ファイル照合、回帰テストの追加）を別途レビューし、承認済みワークフローとして整備するまでは検証公開に進めない。今回は当該ブランチを変更しない。

### バックアップ検証の分離（未公開候補）

- tkRestoreDeepEqual / tkValidateBackupData を backup-integrity.mjs へ内容そのままで移す。比較対象は既存のJSONデータ契約。循環参照等の任意JSオブジェクトやすべての財務値の意味的な正しさを保証するものではない。
- バックアップ取得・復元準備・一括復元の通信、認証、ETag、退避、読戻し、キャッシュ処理は変更しない。
- 既存のバックアップ・REST試験に新モジュールを接続。加えて正常/異常構造、拡張キー、比較、同一データ復元時のPUTなしを合成データで検証する。
- 配布11ファイル。専用公開ワークフローは依然8ファイル固定のため、公開前の整備が必須。今回は専用公開ブランチを変更しない。

### 個人費定期支出の分離（未公開候補）

- 現行HTMLの __tkRecurringForMonth と __tkMergeRecurring の処理を personal-recurring.mjs へ分離する。現在月は従来通り eN() を呼出側で取得して渡し、既存のUI・保存呼出口を維持する。
- 当月以降は現行マスター、過去月は保存済みsnapshot（空配列も有効）を優先し、開始月を含み終了月を含まない。現行仕様では過去snapshotにも現在の開始・終了マップを適用する。この挙動は仕様変更せず、過去月の完全不変性は別途検討する。
- 表示対象外の定期支出はマスターの編集時にも保持する。保存時のsnapshot選択式、終了月登録、金額集計、認証・保存通信は変更しない。
- finance-core.mjs の selectPersonalRecurring / calculatePersonalSummary は旧仕様のまま残す。今回の実行経路には採用しない。今後の統合には未来月、適用期間、金額0と未設定の区別等の仕様・利用箇所の精査が必要。
- 既存テストを新モジュールへ接続し、月境界、別人の適用期間、空snapshot、実際の保存式、非表示項目保持、金額0を追加検証する。
- 配布12ファイル。専用公開ワークフローのファイル構成対応・実機確認は公開前の条件。

### 認証セッションの分離（未公開候補）

- createAuthSession を auth-session.mjs に分離。ドキュメントごとに独立した状態を持つ。UID取得・保存基準値Map・キャッシュ消去を既存呼出側から渡す。認証イベントの画面リセット、Firebase初期化、認証トークン、App Check、保存・復元・SDK読取は変更しない。
- UID変更を観測したら凍結してから基準値・キャッシュを消去する。元UIDに戻っても解除しない。観測前のUID不一致も読取時に拒否する。
- 既存の認証・REST・バックアップ・SDK読取の回帰テストを実際の新モジュールと接続し、複数インスタンス独立性と消去処理失敗時の凍結を追加検証。
- 配布13ファイル。専用公開ワークフローはまだ8ファイル固定であり、検証公開前の対応が必須。

### ローカルキャッシュの分離（未公開候補）

- local-cache.mjs にUID別キー、検証済み読取/保存後のキャッシュ書込、オフライン読取、月次キャッシュ書込、ログアウト/UID変更時と復元成功時の消去を分離する。localStorage/sessionStorage の取得を遅延させ、従来の例外処理を維持する。
- ログアウト時には旧/新家計キャッシュおよび復元前退避を消去する。復元成功時は家計キャッシュのみ消去し、復元前退避は保持する。表示設定等は対象外。月次保存経路の旧キーを削除しない挙動も今回変更しない。
- 認証・ETag・クラウド読書き・保存基準値・画面の順序を変更しない。ストレージ利用不可時の書込/消去は従来通り例外を吸収し、読取時は例外を伝播させる。物理消去の成功を保証するものではない。
- 合成StorageでUID別キー、書込順、復元とログアウトの消去範囲、容量超過・アクセス拒否を検証し、既存の認証/REST/SDK読取テストにも接続する。
- 配布14ファイル。専用公開ワークフローの対応と実機確認は未実施。

### クラウド読取の分離（未公開候補）

- cloud-read.mjs に通常レコードの保護REST読取（ETag付き）とSDK読取を分離。認証セッション照合、App Check、データ型、通信順序、保存基準値更新、キャッシュ連携を維持する。既存の tkCloudGetState / Dt の呼出口から依存を渡す。
- SDK読取でオンラインかつDB接続がある場合、取得失敗や不正形式をキャッシュで隠さない。オフライン時のフォールバックとDB未取得時のキャッシュ参照は従来通り。後者はオンライン時にも発生し得るため、返却の offline フラグを維持する。既存の仕様を変える改修は別途行う。
- REST保存、月次CAS、バックアップ取得・復元通信は今回変更しない。合成依存を用いた直接試験と実際の呼出口を使う既存の認証/REST/SDK試験で確認する。
- 配布15ファイル。専用公開ワークフローの更新と実機確認は公開前に必要。

### 通常クラウド保存の分離（未公開候補）

- cloud-save.mjs に通常レコードのCAS保存を分離。認証・編集前基準値の照合・ETag付きPUT・読戻し一致・基準値更新・キャッシュ書込の順序を保持する。既存の tkCloudCasSave 呼出口と fr のエラー通知を維持する。
- 基準値未取得の既存データは原則拒否。既存の例外は通知用最終更新キーと初期化キーのみで、基準値が存在する場合の競合拒否は例外キーにも適用する。
- 競合・認証変更・通信中断・読戻し不一致で自動再送しない。PUT送信後の失敗は未反映を保証しない。実際のサーバー側反映状態は再取得で確認する必要がある。
- 月次CAS、バックアップ・復元通信、財務計算、Firebase設定は変更しない。直接試験と既存REST回帰試験を通常版・隔離ビルドで実施。
- 配布16ファイル。専用公開ワークフローの更新と実機確認は公開前の条件。

### 月次保存通信の分離（未公開候補）

- month-cas.mjs に月次専用のREST読取とETag付きPUTを分離。月形式、認証、App Check、ETag取得、データ型、UID照合、HTTP 412拒否を維持する。
- yi の表示月・読込基準値・多重保存防止・スナップショット・履歴保護・保存後再取得・キャッシュ・画面更新・通知は変更しない。通常保存とバックアップ復元も対象外。
- PUT送信後の通信切断は反映有無が不明。自動再送は行わないが、既存の tkMonthCommitted は正常応答後に立つため、曖昧なPUT失敗時のユーザー向け案内は別途改善検討する。今回は挙動を変えない。
- 実際のモジュールを既存REST試験に接続し、月形式・認証変更・競合・通信切断等の直接試験を追加。配布17ファイル。専用公開ワークフローと実機検証は未対応。

### バックアップ・復元通信の分離（未公開候補）

- backup-transport.mjs に家計データルートの一括取得、復元準備、一括復元を分離。既存の tkExportBackupSnapshot / tkPrepareRestoreBackup / tkRestoreBackupAtomically の呼出口と依存関係、認証・App Check・ETag・形式検証・不足キー拒否・拡張キー保持を維持する。
- 同一データの復元は書込・退避なし。差分がある場合は sessionStorage に復元前データを退避してから条件付きPUTを一度だけ実行し、読戻し一致時のみ保存基準値・家計キャッシュを消去する。退避失敗はPUT前に中止する。通信失敗時に反映されていないことまでは保証しない。
- 既存のバックアップ/REST回帰テストを実モジュールに接続し、退避容量不足時の書込拒否、退避からキャッシュ消去までの順序、失敗時のキャッシュ・基準値保持を追加検証する。従来のUI確認操作・復元時の通信順序・財務計算は変更しない。
- 配布18ファイル。専用公開ワークフローの更新と実機確認は公開前の条件。
