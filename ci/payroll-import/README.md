# 給与・賞与・源泉徴収票 PDF取込 — 開発基盤（第1工程）
基準: main 05fe71c4a3053ffa6ab49de9ac55a32ce5b4c495 / MONTH-CLOSE-RC4。
設計: 2026-12-23 v1.3（別途保存済み詳細設計書）。
**未公開の開発用コード**。index.html、sw.js、公開ファイル許可リスト、認証、Firebase、現行保存/復元、クラウド設定には変更なし。この工程はアプリへ接続しない。
- core.mjs: 位置情報のある文字列から、一意な水平ラベル・数値、書類種別、支給月、対象年の候補を抽出。欠損・空欄・明示0・重複・誤種別を区別。給与は翌月、賞与は当月のシート。保存は呼ばず、既存値を保つ変更候補を生成。
- pdf-extract-lab.mjs: 固定版 PDF.js と架空PDFを使う実験専用ハーネス。1ページ、10MB、文字数等の制約。暗号化・パスワード・権限制限・複数ページ・不明書類に非対応。ビューア、レンダリング、外部リンク、フォーム実行はなし。実運用向けの強制中断、分離、通信遮断は未実装。PDFの原文を返さない。実際の職場のPDFをこのハーネスに入力しない。
- fixtures.json: 開発用に reportlab で生成した合成PDFのBase64。全数値・パスワードは架空。ユーザーのPDFや家計データは含まない。日本語CIDフォント HeiseiKakuGo-W5 を使用。実際の様式（特に国税庁様式の縦横表・複数列・千円/円分割欄）はまだ対象外。未知の書式を推測する機能ではない。
- check-core.mjs: 純粋関数の試験。既存CI回帰スイートに追加。
- check-pdf.mjs: PDF.jsを使う架空PDF試験。外部依存は現段階で公開物に含めない。

## ローカルで再現（実際の明細は使わない）
Node 24、PDF.js npm package pdfjs-dist@6.5.438（Apache-2.0）。公式ドキュメント https://github.com/mozilla/pdf.js/wiki/Setup-pdf.js-in-a-website
2026-12-23に npm registry からパッケージを取得し、SHA-512を照合:
`sha512-vg8Pw1x+AFKy4AMDvhuWl5cOYV8d698UoEANoFFhc79hqXDnZQqnOXoxw3HG907WHOg1JYOvLhP756boddFxpA==`
npm audit --omit=optional の当日結果: 脆弱性0件（全脆弱性がないことの保証ではない）。実装時には最新の修正版・ライセンス・ハッシュ・ブラウザの脆弱性、依存全体を再確認。
```sh
node ci/payroll-import/check-core.mjs
tmp="$(mktemp -d)"
npm pack pdfjs-dist@6.5.438 --ignore-scripts --pack-destination "$tmp"
node --input-type=module -e 'import {createHash} from "node:crypto"; import {readFileSync} from "node:fs"; import assert from "node:assert/strict"; assert.equal(createHash("sha512").update(readFileSync(process.argv[1])).digest("base64"),"vg8Pw1x+AFKy4AMDvhuWl5cOYV8d698UoEANoFFhc79hqXDnZQqnOXoxw3HG907WHOg1JYOvLhP756boddFxpA==")' "$tmp/pdfjs-dist-6.5.438.tgz"
tar -xzf "$tmp/pdfjs-dist-6.5.438.tgz" -C "$tmp"
timeout 45 node ci/payroll-import/check-pdf.mjs "$tmp/package"
```
制約: npmネットワーク使用は開発時のパッケージ取得に限定。上記ではブラウザにおける情報保護を証明できない。

## 次工程・本番公開条件
1. 実運用向けに分離したPDF解析、通信制限、タイムアウトと強制終了、固定依存資産の配信・CSPを設計し検証。合格するまでは実データへの使用を不可とする。
2. 給与・賞与の既存フォーム接続。人物・支給月・対象シート・種別・既存金額を確認、明示保存、既存月締め・更新競合ガード維持。
3. 年次源泉票の登録・照合・表示、任意控除内訳の保存、バックアップ/復元と旧版互換を実装。詳細設計で定めた安全性を満たさない機能は有効にしない。
4. 48項目の受入試験と既存一式を合格させ、検証環境へ公開。家庭の実データに触れない。
5. 実機確認後、既存の本番公開承認・復旧手順で進める。

## 第2工程: ブラウザ隔離・通信遮断（開発専用）
2026-12-23。実際の家計データは使用せず。アプリの公開ファイル、CSP、Firebase、Service Worker、保存・復元は変更していない。

- `build-isolated.mjs`: PDF.js 6.5.438 と Linux x64 用 esbuild 0.28.2 の tarball SHA-512 を照合してから展開・実行。CMap・標準フォントを固定読取専用資産として同梱。PDF.js/同梱 CMap・フォントのライセンスを含む。外部CDNなし。4.3MB程度のHTMLをオンデマンド生成（未配信）。生成物はCIの一時フォルダにのみ存在。依存の更新時は再レビュー、ライセンス、脆弱性確認を必須にする。
- `sandbox-shell.mjs`: 同一サイト配下の専用HTMLを `sandbox="allow-scripts"`（allow-same-origin なし）で開く前提。opaque origin（不透明なオリジン）でない場合は何も受け付けない。固定の script ハッシュ＋ blob のみを許可、`connect-src 'none'` 等。アプリ本体のCSPは変更不要。PDFデータは専用MessagePortで渡す。一度限りの専用 Worker（別スレッド）を終了して破棄する。モジュールWorkerは不透明オリジンのChromeで起動できなかったため、固定バンドルの classic Worker に変更。実際のPDFパースはワーカー内で実行される。
- `isolated-worker.mjs`: 1ページ・10MB・5000文字項目・120000文字の上限。PDF.jsの埋込スクリプトや描画・外部転送を呼ばない。パスワード要求・暗号化・読取権限制限等を拒否。CMap・標準フォントは内蔵データのみ、WASM無効。原文やファイル名を戻さない。既存方式の狭い水平ラベル対応は維持。
- `isolated-client.mjs`: 同一サイトの固定URL以外を使わない。候補の型・許可キーを再検証し、自由文字や余分な値を取り込まない。専用チャネル・15秒の締切、取消・再読込みを区別し、古い非同期応答は破棄。ファイル名の読取も、クラウド保存も実施しない。**今後フォームへ接続する際、年・人・会員・ログイン・画面・対象月等の切替すべてで cancel() を呼ぶこと。**
- `security-probe-worker.mjs`: 検証専用の別ビルド。架空マーカーの通信、IndexedDB、Cache Storage、eval/Function、外部importの遮断を試験する。公開物に含めない。
- `check-isolated-browser.mjs`: 隔離ブラウザで3種の実PDF（架空）を読み取り、別種、空書類、暗号化、複数ページ、埋込JavaScript、古い応答、時間超過等の拒否や不干渉を確認。iframeを破棄。古いファイルの参照を保持しない。ローカル Chromium 158 で試験成功。`run-isolated-tests.sh` は完全再生成とSHA比較・ブラウザ試験を実行し、CIにも追加する。ブラウザの仕組みと組み合わせた多層防御であり、未知の脆弱性やメモリの完全消去を保証しない。

再現コマンド（Linux x64・Node 24・Chromium、Playwrightドライバは既存CI準拠）:
```sh
node ci/payroll-import/check-isolated-client.mjs
bash ci/payroll-import/run-isolated-tests.sh /絶対パス/playwright-core/index.mjs /絶対パス/chrome
```

**公開までの残課題**: 上記は隔離したローカルHTTPS相当（ループバックHTTP）での検証。Firebase Hosting配信時のヘッダ・CSP・Service Workerの完全性を実際の公開候補の資産に結合し、既存CSPを緩和せずオンデマンド配信・オフライン・旧キャッシュを試験する。モバイル端末の対応・性能、複数列/分割欄の抽出、フォームへの接続・全ルートのキャンセル、月次/年次保存とバックアップ/復元は未実装。プレビュー選択のみで実家計データを送信しない状態が確認できるまで本番へ公開しない。実物のPDF送付は不要。

## 第3工程: 月次給与・賞与フォームの統合候補（開発専用）
2026-12-23。公開中のコード・本番データ・Firebase設定は引き続き変更しない。
- `monthly-editor.mjs`: 個人費の既存「使う月の収入を修正／入力」から、給与・賞与を同じ様式で編集する。支給月は給与が対象月の前月、賞与は当月。書類種別を選択し、端末内の隔離読取 → 登録済み額・入力欄・候補額・支給月/登録先確認 → フォーム反映 → 明示保存。フォルダ許可、外部OCR、原文・ファイル名・PDF保存は不要。未読の欄を上書きせず、空欄は変更なし、明示0と区別。PDFの確認・候補反映だけでは書込みなし。同月複数支給は手入力合算。人物、タブ、対象月、締め、認証の変化では候補の引継ぎを禁止。既知の支給月を変更して別の月へ誤登録できないようにし、異なるシートは切替後にPDFを選び直す。未読の日付は原本確認で入力可能。
- `integrate-monthly.mjs`: 現行 bundle の Mde・親の保存コールバック・月次保存ガードを、開発時の別ファイルにのみ接続。基準ソースの想定アンカー不一致なら停止する。既存CAS（競合検出）・ロック・認証、個人費の明細、既存レコード形式を維持。追加の保存データは4欄の変更値だけ。スコープと既存4欄の署名を保存直前に再確認し、通信中断時は保存結果を断定せず再読込を促す。公開時は元の実装と一体化させ、CSP・Service Worker・公開資産を再試験する必要あり。
- `check-monthly-editor.mjs`: 欠損と0、整数入力、変更フィールドの許可リスト、対象月・人物・認証・既存値の保護をテスト。
- `check-monthly-ui.mjs`: 一時フォルダの実際のアプリ本体・React・隔離PDFパーサーを使用。既存の架空Firebase代用サーバーに接続して、モバイル412px/PC1366px、実PDF（架空）でプレビュー、誤種別、支給月相違・不明、給与の一部読取、賞与、人物/月/画面切替、明示保存・読み直し・月締め・別端末更新との競合拒否・認証変更後の書込み拒否を試験。ローカル Chromium 158の両幅で合格。データ保存は合成レコードに限定。公開用のコード・設定は編集しない。
- 詳細設計との差分／残課題: 別の対象月への候補の安全な移動は未実装（現段階では切替・PDF再選択）。給与・賞与の任意控除内訳、予定/確認済の区分、源泉徴収票の年次フォーム・データ保存/集計、復元互換、実際の様式の対応は後続工程。実物PDFは未使用。未公開の開発試験で問題がなくても、検証環境への公開と端末試験を経ること。
