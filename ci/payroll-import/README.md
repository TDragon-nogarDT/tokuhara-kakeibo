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
