# software-update-checker（実験版）

pom.xml や SBOM から依存ソフトウェアを一覧表示し、OSS について次の点を確認するデスクトップ GUI ツールです。

- **最新バージョン**: 同じ系列（メジャー.マイナー）内の最新版、全体の最新版、系列ごとの最新版の一覧、更新の大きさ（パッチ／マイナー／メジャー）、非推奨かどうか、最終リリース日
- **必要な Java**（Maven）: 系列ごとの最新版の jar から、実行に必要な Java を判定（logback 1.3 系は Java 8、1.4 系以降は Java 11 のように、系列で要件が変わるものを見分けるため）
- **必要な Node.js・Python**（npm・PyPI）: 系列ごとの最新版がレジストリに宣言している範囲（npm の `engines.node`、PyPI の `requires_python`）。詳しくは「[使う実行環境](#使う実行環境)」
- **脆弱性**: 既知の脆弱性（GHSA / CVE）、深刻度、CVSS スコア、修正済みバージョン
  - **悪用の状況**: 実際に悪用が確認されたもの（CISA KEV）と、30 日以内に悪用される確率の推定（EPSS）。一覧は「悪意あるパッケージ → KEV → 深刻度 → EPSS」の順に並ぶ
  - **悪意あるパッケージ**: OSV の `MAL-` で始まる報告（OpenSSF Malicious Packages）。深刻度は Critical として扱い、取り除くよう表示する
  - **直せる更新先**: 影響を受ける版の範囲から、すべての脆弱性を直せる最小の版を「同じ系列」「同じメジャー」「系列を問わない」の 3 つで求める。どの版でも直らないものは「修正版なし」として示す
  - **推移的依存の直し方**: 推移的依存に脆弱性があるとき、詳細画面のボタンで、直接依存からの経路と「どの直接依存をどの版に上げれば解消するか」を調べる。deps.dev が解決した依存関係のグラフで、直接依存の新しい版が引き込む版を見て、OSV で解消を確かめる（系列ごとの最新版から調べ、系列の中は二分探索。直接依存 1 つにつき最大 20 版）。直接依存を上げずに版を固定する方法（Maven の dependencyManagement、npm の overrides、pip の constraints）も案内する。deps.dev の解決結果からの推定なので、実際の解決とは違うことがある
- **サプライチェーン**: ソースリポジトリ、OpenSSF Scorecard（リポジトリの運用の健全性）、来歴（SLSA provenance・attestation）の有無と検証結果。設定の「判定」で OFF にできる（OFF のときはライセンスの補完に必要な分だけ deps.dev に照会する）
- **サポート終了（EOL）**: 製品のサイクルごとのサポート状況・終了日・要件（Tomcat の必要 Java など）

一覧表示のほか、依存関係のツリー表示（絞り込み時は該当する部品へ至る経路だけを表示）ができます。

CI 向けのコマンドライン版（`software-update-checker-cli`）もあり、方針に当たる指摘で CI を止めたり、結果を SARIF で GitHub の Code scanning に出したりできます（「[CI で使う](#ci-で使うコマンドライン版)」）。

同じリポジトリにある Java 製 CLI（`dependency-auto-update-tool`）とは独立したサブプロジェクトで、コードは共有していません。

## 対応入力

| 形式 | 推移的依存 | 備考 |
|---|---|---|
| pom.xml | なし | このファイル内の `${property}`・dependencyManagement・parent の version だけを解決。parent と import スコープの BOM も一覧に出す |
| pom.xml →「Maven で SBOM 生成」 | あり | ローカルの `mvn` で `cyclonedx-maven-plugin` を実行し、生成された SBOM を取り込む。対象プロジェクトの pom.xml は変更しない（出力先は `target/software-update-checker-bom.json`） |
| CycloneDX JSON / XML | あり | `dependencies` があれば直接依存／推移的依存を判定 |
| SPDX 2.x JSON | あり | `relationships` の DEPENDS_ON / DEPENDENCY_OF などから判定 |
| package-lock.json / npm-shrinkwrap.json | あり | lockfileVersion 1〜3。v2 以降はルートとワークスペースの依存を直接依存とする。v1 は同じ場所の package.json から判定。同じ名前・版は 1 つにまとめる。`dev` / `optional` / `peer` は範囲（scope）に表示 |
| requirements.txt / constraints.txt | pip-compile の出力ならあり | `==` で固定した版だけ脆弱性を照会する。`# via` の注記があれば依存関係と直接依存を判定。`-r` で読み込む別ファイルは辿らない |
| poetry.lock | あり | 直接依存は同じ場所の pyproject.toml（`[project]`、`[tool.poetry]`、`[dependency-groups]`）から判定。main 以外のグループは範囲に表示 |
| uv.lock | あり | ワークスペースの部品（editable / virtual）の依存を直接依存とする。実行時の依存から辿れないものは `dev` |
| pnpm-lock.yaml | あり | lockfileVersion 5.x・6.x・9.x。`importers`（ワークスペースの各プロジェクト）の依存を直接依存とする。peer 依存の組み合わせだけが違う記録は 1 つにまとめる。pnpm 10 以降が先頭に書く pnpm 自身の記録は除く。実行時の依存から辿れないものは `dev` |
| yarn.lock | あり | Yarn 1 と Yarn 2 以降の両方。Yarn 2 以降はワークスペースの記録から、Yarn 1 は同じ場所の package.json から直接依存を判定。開発用は package.json の devDependencies から |
| Cargo.lock | あり | `source` の無い記録（ワークスペースの部品）の依存を直接依存とする。crates.io 以外（git など）は照会しない。dev-dependencies の区別は無い |
| go.mod | 一覧のみ | `require` のうち `// indirect` の無いものを直接依存とする。`replace` を反映（ローカルのパスへの置き換えは照会しない）。依存関係のつながりは無い |
| gradle.lockfile | 一覧のみ | Gradle の依存のロック。テスト用の構成だけで使うものは `test`。つながりと直接依存の区別は無い（CycloneDX Gradle プラグインの SBOM なら両方読める） |

ファイルはウィンドウへのドラッグ＆ドロップか、「ファイルを開く」で読み込みます。ローカルのパスや git から入れたパッケージは一覧に出しますが、レジストリの版ではないため脆弱性は照会しません。一覧の「テスト・開発用を除く」で、`test` と `dev` の範囲を隠せます。

## データソース（通信先）

このツールが通信するのは、[`src-tauri/core/src/sources.rs`](src-tauri/core/src/sources.rs) に登録した次の接続先だけです。すべて API キー不要です。

| データソース | 接続先 | 用途 | 送信される情報 | キャッシュ期間 |
|---|---|---|---|---|
| [deps.dev](https://docs.deps.dev/api/v3/) | api.deps.dev | 最新版・系列ごとの最新版・非推奨・公開日・ライセンス・OpenSSF Scorecard・来歴 | パッケージ名とバージョン、ソースリポジトリ名（URL） | 24 時間（版の一覧）／7 日（版の詳細・Scorecard） |
| [OSV.dev](https://google.github.io/osv.dev/api/) | api.osv.dev | 脆弱性 | purl とバージョン（POST 本文）、脆弱性 ID | 6 時間（ID 一覧）／24 時間（詳細） |
| [CISA KEV](https://www.cisa.gov/known-exploited-vulnerabilities-catalog) | www.cisa.gov | 悪用が確認された脆弱性 | なし（一覧をまとめて取得し、照合は手元） | 24 時間 |
| [EPSS](https://www.first.org/epss/api)（FIRST） | api.first.org | 悪用される確率の推定 | 脆弱性の CVE ID（URL） | 24 時間 |
| [endoflife.date](https://endoflife.date/docs/api/v1/) | endoflife.date | サポート終了・サイクルごとの要件 | なし（製品一覧をまとめて取得し、照合は手元） | 7 日 |
| Maven Central | repo1.maven.org | jar から必要な Java を判定（詳細画面を開いたとき、ナレッジに記録が無いものだけ） | groupId・artifactId・バージョン（URL）。jar は末尾と数クラス分だけ Range で部分取得 | ナレッジに記録 |
| [npm レジストリ](https://github.com/npm/registry/blob/main/docs/REGISTRY-API.md) | registry.npmjs.org | 必要な Node.js（詳細画面を開いたとき） | パッケージ名とバージョン（URL） | 30 日 |
| [PyPI](https://docs.pypi.org/api/json/) | pypi.org | 必要な Python（詳細画面を開いたとき） | パッケージ名とバージョン（URL） | 30 日 |
| ローカルの Maven | （mvn が設定に従って通信） | 「Maven で SBOM 生成」 | Maven の依存解決による通信。このツールの外で行われるため、ログには実行の開始・終了のみ | — |

取得したデータは各サービスのライセンスに従います。アプリの「設定 → このソフトウェアについて」にも出典を表示しています。

| データソース | データのライセンス |
|---|---|
| deps.dev | deps.dev が生成したデータは [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| OSV.dev | 収録元ごとのライセンス。GitHub Advisory Database 由来のものは [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| endoflife.date | [MIT](https://github.com/endoflife-date/endoflife.date/blob/master/LICENSE) |
| CISA KEV | [CC0 1.0](https://github.com/cisagov/kev-data/blob/develop/LICENSE) |
| EPSS | 無償で公開。利用時は出典の明記が求められている（[FAQ](https://www.first.org/epss/faq)） |
| Maven Central | jar から判定した Java のバージョン（事実情報） |
| npm レジストリ・PyPI | パッケージが宣言している実行環境の範囲（事実情報） |

- 設定画面でデータソースごとに ON/OFF できます。OFF にしたデータソースへの通信は、HTTP 層で**送信前に遮断**し、遮断したこと自体も記録します。登録されていないホストへの通信も同様に遮断します。
- キャッシュはアプリのキャッシュディレクトリ（Windows は `%LOCALAPPDATA%\org.tamacat.software-update-checker\http-cache.json`）に保存します。
- HTTP(S) プロキシは環境変数 `HTTPS_PROXY` / `HTTP_PROXY` に従います。

### 通信の制限（相手のサービスに負荷をかけないために）

すべての送信は [`src-tauri/core/src/netguard.rs`](src-tauri/core/src/netguard.rs) の流量制御を通ります。設定画面の「通信」で変更できますが、下表の範囲を超える値は自動で範囲内に丸めます。

| 項目 | 既定 | 範囲 |
|---|---|---|
| 失敗時の再試行回数（5xx・429・通信失敗のときだけ。404 などは再試行しない） | 2 回 | 0〜5 |
| 再試行の待ち時間（回ごとに倍、少しずらす） | 1000 ms | 200〜30000 |
| 待ち時間の上限（`Retry-After` がこれを超えたら再試行しない） | 30000 ms | 1000〜120000 |
| 1 要求のタイムアウト | 60 秒 | 5〜300 |
| 同時に送る要求の数 | 6 | 1〜16 |
| 同じ接続先への最小間隔 | 100 ms | 0〜5000 |
| 同じ接続先への 1 分あたりの上限（超えそうなら待つ） | 300 件 | 10〜1200 |
| 同じ要求（URL・Range・本文が同じ）を 1 分間に送ってよい回数（超えたら遮断。不具合による暴走を止める） | 3 回 | 1〜20 |
| 連続失敗で送信を一時停止するまでの回数 | 5 回 | 1〜50 |
| 一時停止する時間 | 120 秒 | 10〜3600 |

`Retry-After` が付いた 429 / 503 はその指示に従います。待機・遮断・一時停止はすべて通信ログに残ります。

### 通信ログ

外部への通信 1 件ごと（実際の通信・キャッシュ利用・遮断・失敗）と、取り込み・チェック・Maven 実行の開始と終了を記録します。

- 画面の「通信ログ」タブで、データソースごとの件数・受信量と、記録の一覧をリアルタイムに確認できます。
- ファイルはアプリのログディレクトリ（Windows は `%LOCALAPPDATA%\org.tamacat.software-update-checker\logs\`）に、日別の JSON Lines（`activity-YYYY-MM-DD.jsonl`、日付は UTC）で追記します。30 日より古いファイルは起動時に削除します。

EOL の製品特定は、①endoflife.date の purl 識別子との完全一致、②同梱の対応表 [`src-tauri/core/resources/eol-mapping.json`](src-tauri/core/resources/eol-mapping.json)、③同じ namespace（groupId）を持つ製品が 1 つだけならその製品、の順に行います。②③で特定したものは画面に「推定」と表示します。

## Java 要件のナレッジ

「どのライブラリのどのバージョンにどの Java が必要か」を JSON ファイルに記録し、使い回します（[`src-tauri/core/src/knowledge.rs`](src-tauri/core/src/knowledge.rs)）。

- **自動記録**: 詳細画面で Maven の部品を開くと、系列ごとの最新版の jar から必要な Java を判定し、手元のファイル（Windows は `%APPDATA%\org.tamacat.software-update-checker\java-requirements.json`）に `source: "jar"` で記録します。次からは通信せずに記録から答えます。
- **手動記録**: 詳細画面の ✎、または「Java 要件」タブから登録します。バージョン単位のほか、系列（`series: "1.4"` → 1.4.x すべて）や groupId 全体（`artifact: "*"`）にも当てはめられ、理由や出典をメモに残せます。手動記録は自動判定や取り込みで上書きされません。
- **共有**: 「書き出し…」で書き出したファイルを、チームの共有フォルダや git で共有できます。他の人は「取り込み…」で手元に取り込むか、「共有ファイル」に追加して読み込み専用で参照します。
- **優先順位**: より具体的な記録（artifact 一致 > `*`、バージョン一致 > 系列 > 指定なし）→ 手動 > jar 判定 → 手元 > 共有ファイル。
- Maven Central を無効にしていても、ナレッジに記録があるものは表示できます。
- 記録日時（`checkedAt`）は UTC の ISO 8601 日時で保存し、画面では設定したタイムゾーンの日付で表示します。手で書く場合は `YYYY-MM-DD` でも構いません。

見本として、今回 jar から確認した logback・Tomcat・JAXB の系列ごとの必要 Java を [`examples/java-requirements.example.json`](examples/java-requirements.example.json) に入れています。

```json
{
  "format": "software-update-checker/java-requirements",
  "formatVersion": 1,
  "entries": [
    { "ecosystem": "maven", "group": "ch.qos.logback", "artifact": "*", "series": "1.4", "java": "11",
      "source": "manual", "checkedAt": "2026-10-03", "note": "1.4 系から Java 11 必須" },
    { "ecosystem": "maven", "group": "ch.qos.logback", "artifact": "logback-core", "version": "1.3.16", "java": "8",
      "classMajor": 52, "source": "jar", "checkedAt": "2026-10-02" }
  ]
}
```

## 使う実行環境

設定画面の「使う実行環境」に、使っている Java・Node.js・Python の版（`21`、`20.11`、`3.12` など）を書くと、詳細画面の「系列ごとの最新版」で、その版では動かない更新先を赤で示します。

- 省略した部分は「その系列のどれか」とみなします（`20` と書けば 20.x の最新を使っている前提で判定）。
- Node.js と Python は、endoflife.date でその版のサポート状況（サポート終了日）も表示します。Java は配布元（Temurin、Corretto など）ごとにサポート期間が違うため表示しません。
- 範囲は npm の semver（`^`、`~`、`>=`、`||`、`1.x`、`14 - 16` など）と PEP 440（`>=`、`~=`、`!=3.0.*`、`,` など）のよく使われる書き方を読みます。読めない範囲はそのまま表示し、判定はしません。
- npm・PyPI の要件はパッケージ自身の宣言なので、Java のようなナレッジファイルには記録しません。
- 設定は「すべて既定に戻す」でも消えません（判定の設定ではなく、使っている環境の情報のため）。

## 表示設定

設定画面の「表示」で、この端末での表示を変えられます（チェックの設定とは別に保存します）。

- **表示言語**: 日本語 / English。画面の文言に加えて、バックエンドが作る警告・エラー・通信ログのメッセージも切り替わります（切り替え前に記録されたログはそのままです）。
- **文字サイズ**: 85%〜150%。
- **タイムゾーン**: OS の設定に従うか、IANA のタイムゾーン名（`Asia/Tokyo`、`UTC` など）を指定します。通信ログの時刻や公開日・記録日の表示に使います。ログファイルとナレッジファイルには常に UTC で記録します。

言語を足すときは、画面は [`src/lib/i18n.ts`](src/lib/i18n.ts) に辞書を、バックエンドは [`src-tauri/core/src/i18n.rs`](src-tauri/core/src/i18n.rs) と `tr!` の呼び出しに訳を追加します。

## 構成

```
software-update-checker/
├─ src/                    フロントエンド（Svelte 5 + TypeScript、表示のみ）
│  ├─ App.svelte           画面全体・状態管理
│  └─ lib/                 一覧・詳細・集計カード・設定ダイアログ、型定義、CSV/JSON 出力
└─ src-tauri/              バックエンド（Rust のワークスペース。ロジックはすべてこちら）
   ├─ src/                 GUI（Tauri）: 起動処理と、フロントから呼べるコマンド（commands.rs）
   ├─ core/                取り込みとチェックの処理（GUI と CLI で共通。Tauri に依存しない）
   │  ├─ src/model.rs      共通データモデル（フロントの lib/types.ts と対応）
   │  ├─ src/importers/    入力形式ごとの取り込み（Importer トレイト）
   │  ├─ src/checks/       チェック種別ごとの処理（versions / supply / vulns / exploit / eol / java / runtime / transitive、CVSS 計算）
   │  ├─ src/policy.rs     CI 向けの判定方針（--fail-on）
   │  ├─ src/sources.rs    データソース（通信先）の登録表
   │  ├─ src/http.rs       HTTP クライアント・通信先の許可制御・再試行・ファイルキャッシュ
   │  ├─ src/netguard.rs   流量制御（間隔・上限・繰り返し遮断・一時停止）
   │  ├─ src/knowledge.rs  Java 要件のナレッジファイル
   │  ├─ src/activity.rs   通信・操作ログ
   │  └─ src/i18n.rs       表示言語の切り替え（tr! マクロ）
   └─ cli/                 CI 向けのコマンドライン版（引数の解析と、テキスト・JSON・SARIF の出力）
```

### 画面の部品

ボタン・入力欄などの基本の見た目と配色、ラベル・状態・メッセージ・短い表・アイコンは、共通の部品集 [tamacat-svelte-ui](https://github.com/tamacat/tamacat-svelte-ui)（`@tamacat/svelte-ui`）を使います。この画面だけのスタイルは `src/app.css` にあります。

npm には公開されていないので、GitHub Release のパッケージを URL で指定し、内容は `package-lock.json` のハッシュで固定しています。更新するときは、URL のバージョン（2 か所）を変えて `npm install <URL>` を実行します。

### セキュリティ上の設計

- **外部 API はすべて Rust 側から呼ぶ**: 画面（WebView）には外部への通信を許可していません。
- **CSP**: `script-src 'self'; style-src 'self'` などで、インラインのスクリプトやスタイルを禁止しています。画面のスタイルは CSS ファイルと、JavaScript から個別に設定するもの（Svelte の `style:` 指令）だけを使います。
- **ファイルの書き込み先は利用者が選んだ場所だけ**: CSV / JSON 出力とナレッジの書き出しでは、保存先のダイアログをバックエンド側で出し、そこで選ばれたパスにだけ書き込みます。画面からパスを指定して書き込むコマンドはありません。
- **開ける外部ページを限定**: ブラウザで開けるのは `https://osv.dev/*`、`https://endoflife.date/*`、`https://scorecard.dev/viewer/*`、CISA KEV の一覧ページだけです（`capabilities/default.json`）。
- **信頼できない入力への備え**:
  - XML は DTD を受け付けません（XXE・Billion Laughs 対策）。
  - jar のクラスファイルは先頭 64 バイトまでしか展開しません（展開爆弾対策）。
  - HTTP 応答は 50MB で打ち切ります。

CSP 違反がないかは、模擬バックエンド入りのビルド（`npm run build:mock`、出力は `dist-mock/`）を同じ CSP 付きで配信して確認できます。本番ビルド（`npm run build`）には模擬バックエンドは含まれません。

### 対応を広げるとき

- **入力形式を足す**（composer.lock、Gemfile.lock、packages.lock.json など）: `src-tauri/core/src/importers/` に `Importer` トレイトの実装を追加し、`importers::registry()` に登録します。
- **エコシステムを足す**: `model::Ecosystem` に値を追加し、purl の type と deps.dev の system 名との対応を書きます。最新版・脆弱性チェックは purl ベースなので、多くの場合それだけで動きます。
- **チェックを足す**（ライセンス判定、社内リポジトリ照会など）: `src-tauri/core/src/checks/` にモジュールを追加し、`checks::run_checks` から呼びます。結果は `model::CheckResult` に項目を追加します。新しい通信先を使う場合は `sources.rs` への登録が必須です（登録しないと遮断されます）。

## CI で使う（コマンドライン版）

`software-update-checker-cli` は、GUI と同じ取り込みとチェックを画面なしで行うコマンドライン版です。方針（`--fail-on`）に当たる指摘があれば終了コード 1 で終わるので、CI でビルドを止められます。Tauri に依存しないため、WebKit や GTK の無い CI のマシンでも動きます。Release に Windows・macOS・Linux 用の実行ファイルを添付しています。

```bash
software-update-checker-cli package-lock.json
```

```bash
software-update-checker-cli bom.json --format sarif --output results.sarif --fail-on malicious,kev,high
```

| オプション | 内容 |
|---|---|
| `--format text\|json\|sarif` | 出力形式（既定は text）。SARIF は GitHub の Code scanning に取り込める |
| `-o`, `--output <file>` | ファイルに書く（既定は標準出力。要約は標準エラーに出す） |
| `--fail-on <rules>` | 失敗とする規則（既定は `malicious,kev,critical`）。`malicious`・`kev`・`critical`・`high`・`medium`・`low`・`any`（すべての脆弱性）・`eol`・`deprecated`・`none` |
| `--ignore <ids>` | 無視する脆弱性の ID（GHSA・CVE など。別名でも一致） |
| `--direct-only` | 直接依存だけを判定する |
| `--no-fail` | 報告だけ（常に終了コード 0） |
| `--supply-chain` | OpenSSF Scorecard と来歴も取得する（既定は取得しない） |
| `--disable-source <ids>` | 通信しないデータソース（`deps.dev`・`osv`・`cisa-kev`・`epss`・`endoflife.date`） |
| `--cache <file>` | HTTP のキャッシュファイル（CI のキャッシュと組み合わせると通信を減らせる） |
| `--lang en\|ja` | メッセージの言語（既定は en） |
| `-v`, `--verbose` | 進み具合と通信を標準エラーに出す |

終了コード: 0 = 方針に当たる指摘なし、1 = 方針に当たる指摘あり、2 = 引数や入力の誤り。

SARIF には、脆弱性ごとの規則（GitHub が深刻度の判定に使う `security-severity` 付き）と、入力ファイルの中で部品が出てくる行、直せる更新先を書きます。サポート終了（`end-of-life`）と非推奨（`deprecated-package`）も規則として出します。

GitHub Actions で Code scanning に結果を出す例（`v0.3.0` と SHA は使う版に置き換え、ダウンロードしたファイルは `gh attestation verify` で確かめる）:

```yaml
permissions:
  contents: read
  security-events: write # Code scanning への結果の書き込み
steps:
  - uses: actions/checkout@<SHA> # v5
  - name: Download software-update-checker-cli
    env:
      GH_TOKEN: ${{ github.token }}
    run: |
      gh release download v0.3.0 --repo tamacat/dependency-auto-update-tool \
        --pattern 'software-update-checker-cli_*_linux-x64' --output suc
      gh attestation verify suc --repo tamacat/dependency-auto-update-tool
      chmod +x suc
  - name: Check dependencies
    run: ./suc package-lock.json --format sarif --output results.sarif
  - uses: github/codeql-action/upload-sarif@<SHA> # v4
    if: always() # 方針に当たって失敗しても、結果は Code scanning に送る
    with:
      sarif_file: results.sarif
```

## 開発

### 前提

- Node.js 20 以上
- Rust（stable）
- Windows: Microsoft C++ Build Tools と WebView2（Windows 11 は標準搭載）
- macOS / Linux: [Tauri の前提パッケージ](https://v2.tauri.app/start/prerequisites/)

### コマンド

```bash
npm install
```

```bash
npm run tauri dev
```

```bash
npm run tauri build
```

`npm run tauri build` で、`src-tauri/target/release/bundle/` 配下にインストーラー（Windows は MSI / NSIS）が作られます。

インストーラーを作らず、実行ファイル 1 つだけを作る場合:

```bash
npm run tauri build -- --no-bundle
```

`src-tauri/target/release/software-update-checker.exe`（約 5MB）ができます。

- **単体で動く**: 画面と同梱データは exe に埋め込まれており、Visual C++ ランタイムなどの DLL も不要です。コピーするだけで使えます。
- **必要な環境**: Microsoft Edge WebView2 ランタイム（Windows 11 と、更新済みの Windows 10 には標準搭載）。
- **任意**: 「Maven で SBOM 生成」を使う場合だけ、PATH に Maven が必要です。
- **設定・ナレッジ・ログ・キャッシュ**: exe の横ではなく、ユーザーのアプリデータフォルダ（`%APPDATA%` / `%LOCALAPPDATA%` の `org.tamacat.software-update-checker`）に保存します。
- **コード署名**: していないため、初回起動時に Windows SmartScreen の警告が出ることがあります。

テストと型チェック:

```bash
cd src-tauri && cargo test --workspace
```

```bash
npm run check
```

### 画面だけを確認する

`npm run dev` で起動した開発サーバー（http://localhost:1420）を通常のブラウザで開くと、Tauri の外であることを検知して模擬バックエンド（`src/lib/mock.ts`）で動きます。外部 API や Rust 側のビルドなしで画面を確認できます。本番ビルドには含まれません。

模擬データ `src/lib/fixtures/sample.json` は、実際のチェック結果を保存したものです。次のコマンドで作り直せます（`SUC_LIVE_INPUT` に取り込みたい pom.xml や SBOM のパスを指定）。

```bash
cd src-tauri && SUC_LIVE_INPUT=path/to/pom.xml SUC_LIVE_DUMP=../../src/lib/fixtures/sample.json cargo test -p software-update-checker-core live_check -- --ignored
```

### アイコン

`app-icon.png`（1024×1024）から `npx tauri icon app-icon.png` で `src-tauri/icons/` を作り直せます。

## ライセンス

[Apache License 2.0](../LICENSE)（Copyright 2026 tamacat.org）です。

### 第三者ライセンス

実行ファイルに組み込まれる Rust のクレートと、画面に同梱される npm パッケージのライセンス本文を [`THIRD-PARTY-NOTICES.txt`](THIRD-PARTY-NOTICES.txt) にまとめています。exe 単体で配布されても表記が失われないよう、アプリの「設定 → このソフトウェアについて → 第三者ライセンスを表示」からも見られます。

依存を追加・更新したら作り直してコミットします（`cargo install --locked cargo-about --features cli` が必要）。

```bash
npm run notices
```

- 対象は、配布するデスクトップ版の全ターゲット（Windows / macOS / Linux）です。ビルド時・開発時だけの依存は含みません（[`about.toml`](about.toml)）。
- 許可したライセンス（MIT、Apache-2.0、BSD、ISC、Zlib、Unicode-3.0、MPL-2.0 など）以外の依存が増えると生成が失敗するので、互換性を確認してから `about.toml` に追加してください。
- MPL-2.0 のクレート（cssparser、selectors など）は改変せずに使っています。ソースは crates.io から入手できます。

画面確認用の模擬データに含まれる外部データの出典は、[`src/lib/fixtures/README.md`](src/lib/fixtures/README.md) にあります。

## リリース

[`.github/workflows/release.yml`](../.github/workflows/release.yml) の GitHub Actions で、ビルドから Release の下書き作成までを自動で行います。

テスト（画面の型チェック、Rust のテスト、CLI の `mvn verify`）は [`.github/workflows/test.yml`](../.github/workflows/test.yml) にまとめてあり、プルリクエストと main への push のたびに実行されます。リリースのときも同じものを呼び出します。

1. 版番号を `package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`（`[workspace.package]` の `version`。GUI・core・CLI で共通）の 3 か所でそろえて更新し、コミットする（第三者ライセンスは `npm run notices` で作り直す）。
2. 同じ版番号のタグを付けて push する。

   ```bash
   git tag v0.1.0
   ```

   ```bash
   git push origin v0.1.0
   ```

3. Actions が次の順で処理する。
   1. テスト（フロントの型チェック、Rust のテスト、CLI のテスト）。タグと版番号が食い違っていれば止める。
   2. Windows（x64）・macOS（Apple Silicon / Intel）・Linux（x64）でビルド。CLI の jar もビルド。
   3. 全ファイルの SHA-256 を `SHA256SUMS.txt` にまとめ、出どころの証明（[artifact attestation](https://docs.github.com/actions/security-for-github-actions/using-artifact-attestations)）を付ける。
   4. Release の**下書き**を作る。
4. GitHub の Releases で下書きの内容を確認して公開する。

Actions タブから手動実行（Run workflow）した場合は、Release を作らずにビルドだけ行い、成果物をその実行のアーティファクトとして 7 日間残します。

ワークフローで使う Actions はコミットの SHA で固定し、権限はジョブごとに最小限にしています。更新するときは、新しい版のタグに対応する SHA に書き換えてください。

### ダウンロードしたファイルの確認（利用者向け）

チェックサム（`SHA256SUMS.txt` と同じ場所で実行）:

```bash
sha256sum -c SHA256SUMS.txt --ignore-missing
```

Windows の PowerShell では、表示された値を `SHA256SUMS.txt` と照合します。

```powershell
Get-FileHash software-update-checker_0.1.0_windows-x64.exe -Algorithm SHA256
```

出どころの証明（このリポジトリの GitHub Actions が、タグのコミットからビルドしたファイルであること）は、GitHub CLI で確認できます。

```bash
gh attestation verify software-update-checker_0.1.0_windows-x64.exe --repo tamacat/dependency-auto-update-tool
```

## 未対応・今後の課題

- **自動更新**: 未設定。`tauri-plugin-updater` を追加し、`tauri signer generate` で作った署名鍵の公開鍵と、更新情報の配信 URL（GitHub Releases など）を `tauri.conf.json` に設定する必要があります。秘密鍵はリポジトリに入れず CI のシークレットで管理します。
- **配布用の署名**: Windows のコード署名（SignPath Foundation への申請を検討）、macOS の公証（Apple Developer Program）。
- HTML レポート、前回結果との差分、複数ファイルの横断表示。
- Java 要件の判定は Maven（jar）のみ。npm の `engines` や PyPI の `requires_python` などは未対応。
- pom.xml 直接読込での親 POM / BOM の解決（現状は「Maven で SBOM 生成」で代替）。
- OSV の `querybatch` は 1 パッケージあたりの結果が多いとページングされますが、2 ページ目以降は未取得です。
- CVSS v4.0 のスコア計算（深刻度ラベルは GHSA の値を使うので表示はされます）。
