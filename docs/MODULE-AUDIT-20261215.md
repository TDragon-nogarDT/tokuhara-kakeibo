# 第3段階 総合監査（2026-12-15）

基準: PR #30 HEAD 287bf858f43ecc62558cbcf83f1e4356d5a6e0e0、CI 49409511452 success。本番 main は 1d1dcf1a23082e50d4dfb41939474288c7b0c0a7。監査PRは未公開候補であり、アプリ実行ファイルは変更しない。

## モジュール台帳

| モジュール | HTML直接利用 | 主な検証 |
|---|---|---|
| finance-core | calculateHouseholdTotals のみ | check-finance |
| asset-phase2b | analyzeAssetChanges / analyzeLinkedSavingsGoals | check-asset-analysis（追加） |
| month-integrity | createVersionedMonth / validateJointMonthChange | check-finance、月次保護 |
| receipt-integrity | 金額調整・日付・税関連 | check-finance |
| split-integrity | 分担額・調整 | check-finance |
| ai-integrity | ファイル・カテゴリ検証 | check-auth、check-ai-integrity |
| export-calendar | CSV・表示日付・資産月・年収月 | check-export-calendar、check-income、check-source-boundaries |
| backup-integrity | 形式・比較 | check-backup-integrity、check-backup、check-rest-auth |
| personal-recurring | 定期支出選択・マージ | check-personal-recurring、check-source-boundaries |
| auth-session | セッション状態機械 | check-auth-session、check-auth、check-rest-auth |
| local-cache | 保存キー・読書き・消去 | check-local-cache、check-auth-session、check-rest-auth |
| cloud-read | REST・SDK取得 | check-cloud-read、check-auth-session、check-rest-auth |
| cloud-save | 通常レコードCAS | check-cloud-save、check-rest-auth |
| month-cas | 月次条件付きREST | check-month-cas、check-rest-auth |
| backup-transport | ルート取得・復元準備・一括復元 | check-backup、check-rest-auth |

15モジュールはすべて現行HTMLから静的import。モジュール間の静的依存は receipt-integrity → split-integrity の1本。認証・通信・Storage等の依存は主にHTMLから関数やMapを渡す方式であり、この静的グラフだけでは実行時の呼出順、Reactの画面状態、SDKの動作を証明しない。リンク検査では実際のESモジュールをパース・リンクするが評価・実行しない。App Checkの動的外部importは別の supply-chain 検査対象。

## 今回整備した基盤

- ci/public-files.mjs を18ファイルの明示的許可リストとする。構文検査、隔離ビルド、SW試験で共有。実行時SWの静的リストは変更せず、CIで一致を検査する。
- ci/check-module-graph.mjs: 全静的importをリンクし、参照先やexportの不整合を検出する。隔離publicのファイル集合・SWの許可集合を厳密照合する。
- 資産分析の回帰試験を追加し、ゼロと未入力、資産負債の差額、適用期間、構成差、目標の重複連携を合成データで検証する。財務計算テストも隔離public内の実ファイルを対象にする。
- アプリ実行ファイルの仕様、CSP、バージョン、Firebase設定は変更しない。

## 残課題・判定

| 優先度 | 項目 | 所見と対処 |
|---|---|---|
| 公開停止 | staging-deploy 専用ブランチの8ファイル固定 | 18ファイルとの不一致を確認。更新するまで公開禁止。公開前・公開後の照合を同一許可リストで実施する。 |
| 公開停止 | 実機・複数端末・実Firebase | 現状は合成試験と隔離ビルドのみ。検証専用データで認証・PWA・競合・保存・復元・リアルタイム同期を確認する。 |
| 高 | 個人費の過去月不変性 | 現行選択は現在の開始終了マップを過去snapshotにも適用。旧仕様資料の未来月扱いとの差も残る。仕様確認なしに変更しない。 |
| 高 | 月次PUTの曖昧な失敗 | 正常応答後に committed フラグを立てる現行UIは、応答が途絶えた場合の案内を別途精査する。自動再送は不可。 |
| 中 | finance-core の旧互換関数 | calculateHouseholdTotals は実際に使用。splitAmount / buildSharedExpensePayload 等の旧互換コードは直接importされず、custom 0 のフォールバック挙動など現行 split-integrity と異なる。個人費の旧選択関数も含め、UI再構成時の流用禁止。直ちに削除・仕様変更はしない。 |
| 中 | 資産と日付の重複 | asset-phase2b のUTC/Tokyo基準と export-calendar のローカル日付の補助処理は契約が異なる。統合は別途検証後。 |
| 中 | UI・同期・AI通信・追加台帳 | HTMLとnextphase内に残る。第3段階完了を全処理の分離完了と誤認しない。 |
| 中 | 財務テストの網羅性 | スモーク試験を拡充したが、全UI経路・実データ・ルール全組合せの保証ではない。 |

## 次工程

公開専用ワークフローの改訂案を安全に準備し、実際の公開ブランチへの反映は明示的承認後に限定する。第4段階ではReactの実際の画面・依存・イベント・保存呼出口の棚卸しから着手し、現行バンドルの同等性を検証する。旧JSXを正本にしない。
