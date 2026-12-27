# Codex History Viewer 開発ドキュメント（日本語）

- 最終更新: 2026-12-10
- 対象バージョン: 3.0.3

## 1. 概要

- 目的: Codex CLI / Claude Code / Antigravity のローカル履歴を VS Code 上で閲覧・検索・整理・再開しやすくする
- 対象データ:
  - Codex: `~/.codex/sessions` 配下の `rollout-*.jsonl`（圧縮履歴設定ONなら `.jsonl.zst` も対象）
  - Codex archived: `~/.codex/archived_sessions` 配下の同形式ファイル（任意）
  - Claude Code: `~/.claude/projects/<project>/<session>.jsonl` と `<project>/<owner>/subagents/**/agent-<agentId>.jsonl`
  - Antigravity: `~/.gemini/antigravity` / `~/.gemini/antigravity-cli` / `~/.gemini/antigravity-ide` の固定 `conversations/<UUID>.db` と `conversation_summaries.db`。`antigravity.sessionsRoot` の指定は既定候補を置き換える
- 通信: ネットワーク通信は行わない。ローカルファイルと VS Code のストレージだけを扱う
- 対応ソース: `codexHistoryViewer.sources.enabled` で `codex` / `claude` / `antigravity` を切り替える。Antigravityは通常機能、既定OFF、緑のGアイコン、設定badgeはAntigravity。Codex archived sessions は `codex` source が有効な場合だけ使える追加保存場所として扱う

## 2. ディレクトリ構成（主要）

- `src/`: TypeScript 実装
  - `extensionVersion.ts`: 同梱package.jsonを正本に、About・ステータス・エクスポート・バックアップの版数取得と形式検証を共通化する。ExtensionContextの正常な版数を優先し、欠落・不正時は同梱版数へ戻す。製品版数の手書きfallbackは置かない
  - `analysis/`: History Insights / Claude Code Branch Navigation 共通のセッション解析基盤
  - `antigravity/`: 元DB専用の読み取り専用Worker、固定schema codec、共通chat投影、検索、CLI namespace検証、Handoffと自動更新の観測
  - `insights/`: History Insights の snapshot、集計、Webview 管理
  - `branchMap/`: Branch Navigation（Codex / Claude Code）の関係解析、表示モデル、遷移解決
  - `cliResume/`: CLI 再開のID検証、cwd解決、bounded directory probe、prepare専用dispatch
- `dist/`: ビルド成果物
- `media/`: セッションビュー / File AI Change History / History Insights Webview 用の CSS / JS
- `localization/locales/`: 翻訳の編集元。manifest と runtime の文言を一言語一ファイルで管理
- `localization/generated-files.json`: 生成物の所有範囲とhashを持つ上書き防止用の管理台帳。翻訳本文は含めない
- `l10n/`: 実行時 UI / Webview 用の生成バンドル（Git管理外）
- `package.nls*.json`: VS Code manifest (`package.json`) 用の生成ローカライズ（Git管理外）
- `src/generated/` / `media/generated/`: ローカライズの生成コード（Git管理外）
- `resources/`: アイコン等
- `docs/`: 補助ドキュメント
- `SECURITY.md`: セキュリティポリシーと既知アドバイザリへの対応方針

## 3. 機能仕様

### Antigravityの読み取りと共通機能

- 元DB Readerと生成SQLiteキャッシュは別責務とする。元DBは読み取り専用接続であり、修復、checkpoint、書き換え、移動、削除を行わない。SQLiteが管理するWAL/SHMの作成・更新は許容する
- Universal構成のまま実行環境の`node:sqlite`を使用する。元DB Readerが使えない環境でもCodex/Claudeの従来形式の読み取りを維持する。生成cacheの安全性probeと元DB Readerの可否は別に判定する
- 1 Worker/接続へ要求を集約する。同一要求のconsumerごとにキャンセルし、設定変更時はroot権限を即時失効させ、旧Workerの実終了前に置換しない。待機を含む要求30秒、進捗停止15秒、異なる要求64件を上限とする
- schema、UUID、SQLの型・状態とprotobuf envelopeを検証する。ページ間の変更を同一接続のdata_versionとファイル同一性で検知し、不安定なら1回再試行する。未知情報・上限超過はpartialまたは読取不能として扱う
- 要約 DB の `workspace_uris` は、検証済みの空文字をワークスペースなしの空配列として読み取る。空白だけの文字列、不正な JSON、SQL 型やサイズが不正な値は一覧の部分取得として扱う
- 共通projectorがSession Viewer、検索、分析、File AI、Markdown、Handoffのメッセージ番号とnative identityを揃える。Thinking・追加入力は独立カードであり、未確認の追加入力をhuman turnへ変換しない
- DBの既知payloadを優先する。補助JSONLは同一UUIDの固定logだけを参照し、fullまたは通常logの片方を使う。未知DB payloadの補完に限定し、usage・call ID・turn所属を推測しない
- Antigravity 1.14.0 の構造化応答では、従来の応答本文フィールドがない場合に `steps` の確認済みモデル出力テキストを読み取る。未対応・不正な本文片の部分読取通知は、確認済みの利用量の表示に影響させない
- Antigravity のサブエージェント起動は、連続して同一ターン・同一実行に属する記録をまとめる。確認済みの名前を Session Viewer、検索、Markdown に表示する。同じ行の利用量と既存のしおりの照合を維持する
- native identityはroot namespaceとUUIDで分離する。しおりのportable fingerprintはroot・表示時刻・言語へ依存せず、native targetと内容・partial状態を照合する
- 一覧、プロジェクト関連付け、ピン、非表示、タグ・メモ、カスタムタイトル、しおり、ターン、Insights、検索、専用タブ、Markdown に対応する。右クリックのセッション情報から、検証済みの会話 ID、保存ファイルのパス、保存フォルダーを参照できる。元のデータベースは拡張内で読み取り専用とする
- エクスポートでは、どの履歴ソースでも Markdown、元データ、メタデータのみを選べる。Markdown は既知の資格情報、メールアドレス、特定の形式のローカルパスをマスクする。既存のマスク処理の後で、引用された Unix 絶対パスとスラッシュ区切りの Windows 絶対パスのうち境界が明確なものを追加でマスクする。Antigravity の元データは、単独でも混在でも表示タイトルとユーザー・アシスタントの発言をマスクなしで会話 JSONL に保存する。対応範囲は [セキュリティポリシー](SECURITY.md#exported-files) を参照。
- File AIはnativeの表示統計または復元可能な編集要求を未確認として表示する。実際の適用済み完全diff、利用枠の残り％、不明なmodel/effort/usageを推測しない。未確認変更を確定変更合計へ加算しない
- Codex/Claudeのcore一覧の成功とnative sourceの成功を分離する。各sourceに現在設定、許可root、generationとdisabled/cached/complete/partial/unavailableを持たせる。native失敗だけでcore更新を止めず、同じ設定の直前のnative一覧を保持する
- source無効化・root変更で旧rootを現在の本文として読み直さない。未完のscanだけを根拠にピン・保存参照を消さない。nativeタブは未検証の通知と保存位置を保持し、現在のindexed identityと許可rootを再確認して再読込する
- 同じ設定でもdiscovery時にrootを再確認し、初回の未作成/アクセス不能から回復できる。canonical rootが不変ならWorker・revision・進行中readを維持し、集合が変わるときは旧許可を失効させ、旧Workerの実終了後に新しい集合を公開する
- native検索は会話ごとに本文の取得・投影・再検証・保存を完了し、全会話の未投影DTOを保持しない。投影後の観測stampから本文参照を解放する。取得不能なG entryは旧cacheを回復用に保持できてもcurrent readerには渡さず、正常な他sourceの検索と分離する。部分取得の案内は最終的に取得成功したreceiptと結び付ける
- Gを含む検索は入力待ちから結果公開までsource設定・Reader・許可root・対象identityへ固定する。Hostの現在indexを参照し、本文走査中は軽量な失効確認、index snapshot変更時と公開直前はidentity照合を行う。検索履歴と最終検索条件の保存後にも再確認し、失効した結果でpending clearを消費しない。G一覧が取得不能な空の場合も、有効な検索は不完全な0件として表示する
- usageのmessage/response aliasが独立unitを矛盾して結ぶ場合、そのcomponent全体を過去行・後続aliasも含めて除外する。残る一意な明示値だけを下限とし、既知値なしは取得不能、明示0は部分取得の0として保持する。turn・Analysis・モデル/source/project内訳まで品質を維持し、部分値の比率は確認できた値の内訳として表示する
- File AIの不完全な0件表示は元のnavigationOriginと復元位置・複数ページの要求件数を保持する。回復時の再読込でも保存件数まで取得し、保存anchorを引き継ぐ。同じ世代へ完全なモデルを正常配信した後にだけ復元待ちを消費し、以後は現在の表示件数を基準にする。Codex本流置換による自動再解析でも復元待ちを引き継ぎ、解析前の空モデルを暫定的な不完全表示として保存情報を保護する。Insightsは対象取り込み時のsource品質も保存し、不完全な結果を完全な0件と表示しない。他rootのscanで保存元のnative参照を削除しない
- Antigravityの保存記録の一部を取得できない場合は、Session Viewerの会話冒頭に対象ソース専用の通知を表示する。保存済みの表示用差分統計では省略された行数を0として読み取り、統計自体がない場合は不明として扱う
- Session ViewerはAntigravityの編集結果をターン別に集約し、変更ファイル数・追加/削除行数・保存差分を表示する。Viewerの要求だけが同じread-only snapshotから検証済みFileEditを別予算で取得する。ファイル一覧は共通の変更カードと同じ編集アイコン・見出し・増減バッジで表示し、最初の3件と残りを切り替える。ファイル行から保存差分、カード内の「編集記録」から元の操作を開ける。しおり、File AI、検索、Insights、Markdownは個別操作のIDと集計を維持する。集計に必要な記録が欠けた場合は確認できたファイルと取得可否を表示する
- Chat/File AIの本文公開とHost操作は、source設定・Reader revision/許可canonical roots・indexed identity/pathへ結び付け、非同期処理の各境界で失効を確認する。File AIのsource/root変更は実行中処理と未公開pendingを破棄し、失効処理自身が読み込み表示を終えて再読込を案内する。旧処理の遅延完了から、新しい表示・loading状態・保存位置を変更しない
- 自動更新はDB/WALの複合観測と固定logの変更通知を使い、SHM・資格情報は監視しない。観測stampを永続本文cacheのfreshnessの証明には使わない

### AntigravityのCLI・Handoff・metadata

- Session ViewerのAntigravityターンでは、重複除外済み入力と出力の小計を安全に加算できる場合、合計欄に確認できた下限（≥）を表示する。片方の値が欠けるか安全な整数範囲を超える場合は「—」とする。折りたたみ時も同じ値を表示する
- CLIは実体を確認した標準`~/.gemini/antigravity-cli` namespaceのstrict UUIDだけに、`agy --conversation <UUID>`を新規terminalへprepareする。`sendText(..., false)`とcwd選択、Trust・設定・identityの再確認を既存CLI処理で共有し、自動EnterやCLI実行成否の追跡は行わない
- 公式拡張の直接再開は検証済みの会話IDを`antigravity.openConversation`の第1引数へ渡す。同じHostの公式拡張をユーザー操作時にactivateし、固定commandを確認する。各await後にsource設定、Reader revision/許可root、indexed identity、Trustを再検証し、Remoteではdispatchしない。重複操作は共有し、新しい対象選択・dispose・timeout後の遅延処理は追加dispatchしない
- Viewerからの直接再開はHost内で同じserviceへ渡し、panel・会話state・再開revisionの生存条件も各境界で確認する。同じownerの現在有効な要求だけを共有し、古いrevisionや別panelの要求を共有しない。失効後の遅いreject/timeoutで旧エラーや選好を更新しない。公開command引数へcallbackやpanelを渡さない
- 再開は3sourceともID指定で、履歴参照先を公式側へ渡さない。公式側にIDがなければ開けず、同IDのコピーがあればそちらを開き得る。保存先一致の証明は要求せず、制約をREADMEへ記載する。操作時の注意・確認は追加せず、command完了を会話表示成功と通知しない。独自RPC、backend再起動、会話import、保存先設定変更は行わない
- HandoffはCodex/Claude→Antigravity、Antigravity→Codex/Claudeに対応する。nativeでは可視human/assistantだけを抽出し、Thinking・tool本文・未確認diffを含めない。生成場所は同UUIDでもrootごとに分離する
- Antigravity先は公開`antigravity.startNewConversation`へ現在workspaceのURIを任意引数で渡し、新規会話の要求後にpromptをコピーする。利用者が会話を確認して貼り付け・送信する。公式拡張exports、CSRF/port、独自RPC、addContext、triggerSendは使わない
- Antigravity→Codexはpromptコピー、Antigravity→Claudeは公式editor.openによる未送信draftとする。対象拡張がない場合や既知の連携失敗では生成物を保持して手動コピーを提供する。Remote Hostでは自動UI連携を行わない
- Handoffの生成・target更新・clear・期限切れ削除はglobalStorageごとに直列化する。本文とmetadataの公開失敗は両方をrollbackする。設定、Trust、source identity、clear、disposeによって旧operationを失効させ、遅延完了後の追加dispatchを防ぐ
- エクスポートでメタデータ単体の JSON を出力できる。Antigravity を含む場合はバージョン 2、Codex と Claude Code だけの場合はバージョン 1 で出力する

### 3.0 Codex paginated履歴（`history_base`）

- `session_meta.payload.history_mode` が `paginated` で、有効な `history_base` を持つCodex rolloutは、参照元rolloutの`end_byte_offset`未満のprefixと現在rolloutの物理suffixを論理的な1セッションとして扱う
- `history_base.thread_id`はパスへ変換せず、HistoryServiceが発見済みのCodex session inventory内で、session IDまたはファイル名末尾のrollout IDに一意一致するときだけ解決する
- `end_ordinal_exclusive`、`end_byte_offset`、Fork先と参照元の先頭`session_meta`、物理開始ordinal、LF境界、境界直前レコードのordinalを検証する。境界直前のLFは64 KiB単位で後方探索し、総探索量を16 MiBに制限したうえで、LF確定後のJSON recordだけを実長で確保する。cache由来の`history_base`もplan作成時に物理先頭レコードと再照合し、参照欠落、候補重複、cycle、深度超過、不正境界では任意ファイルを探索せず、現在rolloutだけへフォールバックする
- 多段参照は最大32段まで再帰解決する。raw JSONLは単一ストリーム、paginated履歴もsegment単位でstream処理し、論理履歴全体を一括してメモリへ保持しない。有効履歴の取り消し範囲が未確認の場合は、次節の事前走査を行う
- 共通JSONL readerの行APIとレコードAPIは、同じ内部iteratorを直接返す。レコードAPIはstreamの行ループ内でJSONを解析し、行ごとの非同期中継と中間の行object生成を省く。raw行APIは空行・空白・不正JSONを含む元行を維持し、レコードAPIは空行・不正JSONを省略しても論理／物理行番号を消費する。segment境界、snapshotの読取byte上限、行ごとのキャンセル確認、早期終了・失敗時のstream解放は共通のままとし、本文cacheや解析形式の変更は伴わない
- 論理履歴はSession Viewer、patch詳細、一覧preview、検索、History Insights、File AI Change History、Markdown transcript、Quick Prompt、handoff、Codex Branch Navigation、sanitized exportで共有する
- 実行中表示、auto-refresh、開始日時、最終activityは現在rolloutの物理ファイルだけを観測し、参照元のtimestampや追記を現在セッションのactivityへ混入させない
- 検索・分析・Codex Branch Navigationのcache freshnessは、leaf statに加えて解決済みsegmentのpath、mtime、size、境界から作る履歴fingerprintを考慮する。一覧previewはinventory確定後にpaginated sessionだけ第2段階で再生成する
- 会話の行だけを選ぶ元データのエクスポートでは、選択した子に必要な解決済み参照元を重複なく同梱する。日付グループを含む場合は、最終選択だけで参照元がそろう会話を保存する。3.2.0 では、Codex の直接ファイル削除、履歴インポート、「今日へコピー」を廃止した。会話単位の完全削除は公式 Codex App Server に委譲する。
- 詳細な検証条件と非目標は`.private-docs/codex-history-base-design.ja.md`を正本とする

### 3.0.1 同じJSONL内のCodexプロンプト編集

- `legacy`形式のプロンプト編集で追記される`thread_rolled_back.num_turns`を解釈し、取り消されたターンを有効履歴から除外する。元JSONLは保持する。通常Forkは別会話のままとし、存在しない編集前JSONLを作らない
- 明示的な`task_started`をターン境界とし、その中の追加入力を別ターンに数えない。旧形式はユーザー境界を使い、文脈注入とevent/responseの重複を区別する。`num_turns`はu32として検証し、0は内容を変更せず、不正な値を削除の根拠にしない
- セッションビュー、Markdown、Quick Prompt、Handoff、プレビュー、検索、履歴インサイト、AI編集履歴、遅延diff詳細は共通readerの有効履歴を使う。raw reader と元データのエクスポートでは記録された取り消しイベントを保持する
- 除外範囲は出力前に確定し、元の論理/物理行番号と参照先のbyte境界を維持する。summaryの既存全走査でも範囲を作り、size/mtimeを再検証してメモリcacheへ登録する。cacheは128件、1件2,048範囲を上限とし、本文を保持しない。cache missは事前走査を1回追加する。明示ターン中の本文は境界確認用に再解析せず、制御イベントやエスケープされたJSON名を含む行は通常のJSON検証を通す
- 最後の有効な取り消し行番号を`codexRollbackRevision`としてsummaryとanalysis entryに保持する。同じファイルの編集でも開いているInsights/AI編集履歴を世代更新し、古い結果、遅い要求、取り消し前の保存済み集計を再公開しない。通常の追記だけではこの自動再読込を起こさない
- 検証済みの通常Fork関係で片方に取り消しが確認され、共通先頭がなくなった場合も、双方の最初の表示メッセージへ移動できる。通常Forkの親ID、cwd、agent除外、cycle検証は維持する。Fork navigation algorithmは6
- diff詳細の照合では、欠けたpathを`.`へ正規化して一致扱いにしない。消えた編集の代わりに別ファイルの差分を返さない
- 現行のcache・解析versionは3.4節の表を参照する。プロンプト編集対応後に加わった本文正規化とClaude端末入出力の分類も反映する
- 仕様・受け入れ条件は`.private-docs/codex-legacy-rollback-design.ja.md`、新しいJSONLへの切替テスト手順は`.private-docs/v2.14.2-jsonl-switch-manual-test.ja.md`を参照する

### 3.0.2 参照元を持たないCodex編集履歴

- 最初の`session_meta`が`history_mode: paginated`、ordinal 0で、`history_base`を宣言しない場合は`codexStandaloneHistory: true`を保持する。不正な参照宣言や埋め込まれたmetadataを自己完結の証拠にしない。History summaryの永続cacheでも型と参照との排他を検証する
- `history_base`がないプロンプト編集でも、metadataと正規のrolloutファイル名の会話UUIDが一致し、別のsuffix UUIDを持つ場合は、同じidentity・保存root・archive内の一意な直前の物理履歴へ編集関係を作る。明示参照がある履歴は従来の親解決を優先し、欠損参照を時刻から補完しない。重複rollout、同率の作成順、不正名、別保存領域を結び付けない
- 自己完結する編集履歴へ旧本文を追加しない。版の関係は代表選択・ナビゲーション・案内・情報継承・削除対象の解決に使い、JSONL readerの依存関係にはしない。連続した自己完結編集はreaderの32段参照制限を消費しない
- 現在の共通先頭がない通常Forkも、一方が検証済みの自己完結paginated履歴であれば双方の実在する先頭メッセージへ移動できる。共通メッセージや過去のFork地点を作らず、Forkの親ID・cwd・agent除外・cycle・実ファイル検証を維持する
- 詳細は`.private-docs/v2.14.2-standalone-revision-design.ja.md`を参照する

### 3.0.3 Codex圧縮履歴（実験的）

- `codexHistoryViewer.codex.compressedSessions.enabled`（application scope、既定OFF）を有効にすると、通常・アーカイブの `rollout-*.jsonl.zst` を対象に含める。設定画面では「Codex アーカイブフォルダー」の直後に配置し、既存のCodex・実験的・リソース負荷バッジを表示する
- 一覧・チャット・本文検索・履歴インサイト・AIファイル変更履歴は同じ展開済みJSONLのreaderを使う。一覧とチャットに圧縮状態を表示する。Historyの絞り込みには「圧縮・非圧縮の両方」「圧縮のみ」「非圧縮のみ」を追加し、検索・Insights・保存した検索条件へ引き継ぐ
- Zstandard 1.6.0 を WASM にコンパイルし、`dist/vendor/zstd.cjs` に埋め込む。CVE-2026-124851 の公式修正を履歴の読み取りに適用する。Windows・macOS・Linux で同じ WASM を使うため、実行時の外部プログラムやダウンロードは不要。
- WASM の再生成には公式リリースのソースと WASI SDK 34.0 の Linux x86_64 アーカイブを使う。ファイルとハッシュは `scripts/vendor/zstd/provenance.json` に記録する。Linux または WSL の Bash で `bash scripts/vendor/zstd/rebuild.sh ZSTD_TARBALL WASI_SDK_LINUX_X64_TARBALL OUTPUT.wasm` を実行する。通常の `npm run compile` は Git 管理の WASM のハッシュ、インポート、エクスポート、実行時版数を検証して組み込む。
- 閲覧時は展開済みファイルや全文キャッシュを作らない。展開上限は1 GiB、デコーダーの window は128 MiB、WASM の線形メモリーは256 MiBを上限とする。圧縮入力を512バイトずつ処理し、定期的にイベントループへ制御を戻す。共有デコーダーは読み取りの完了または中断まで直列化する。WASM と JavaScript の展開処理を保存契約の fingerprint に含め、必要な派生キャッシュは既存の機構で再作成する。
- 同一rollout basenameの `.jsonl` と `.jsonl.zst` は同じmetadata identityを用い、併存時は `.jsonl` を優先する。物理パス・size・mtimeの変化で内容cacheを更新する。異なるrollout revisionは統合しない。`history_base` のbyte境界は圧縮後のファイルサイズではなく展開後のJSONL上で検証する
- 元データのエクスポートはファイルの圧縮形式を保つ。
- 設定OFFでは圧縮履歴を新しく探索・watch・解析しない。圧縮されたタブの復元・再読込を求められた場合は設定が無効であることを通知して閉じる。既存のpin・注釈・元ファイルは消さない
- 閲覧のために本家 `thread/resume` を実行しない。同APIは圧縮ファイルを展開・置換する副作用がある。手動圧縮・恒久解凍の新規コマンドは提供しない
- 復元本文の構築は初回authoritative History inventoryの準備完了を待つ。待機後にrequest/panel/stateを再検証し、auto refreshがOFFでも参照元のある長い履歴を復元する。参照元が欠落・不正の場合は前半が読めない旨を表示する
- 一覧取得失敗でinventoryが空の場合も、Codexの実headerを上限付きで確認する。leafが一覧になくても既存inventory内のparent解決を試み、前半欠落の案内を省略しない。通常の単一ファイルには欠落案内を出さず、参照先を探すための追加ディレクトリ走査は行わない
- 前半欠落のnoteはHostが `alwaysVisible` を付け、詳細表示OFFでも表示する。通常の診断noteは従来どおり詳細表示に従う
- 既存仕様は `.private-docs/v2.15.0-design.ja.md`、3.0.1 の修正は `.private-docs/v3.0.1-zstandard-decoder-design.ja.md`、ライセンスは `resources/licenses/wasm-zstd.txt` を参照する。

### 3.0.4 検索プリセットと差分からの移動

- 検索結果の保存時に「検索語のみ」「検索語と絞り込み条件」を選択する。後者は実際に公開した検索結果の日付・プロジェクト・source・tag・表示対象・圧縮条件を保存する。保存中の別検索で取り違えないよう、QuickPickの前にsnapshotを取得する
- 同じ検索語でも条件が違えば別プリセットにし、同じ語と条件なら更新する。並行する保存・削除は直列化する。旧プリセットは検索語のみとして互換読取する
- 条件付きプリセットを実行するとHistory/Searchへ条件を原子的に適用し、検索を1回行う。Pinnedには適用しない。不正条件・無効な必須source・archive・圧縮設定では対象を広げず理由を表示する。roleと大小文字の設定は従来どおり実行時の設定を使う
- 通常履歴の差分ファイル行に履歴アイコンを追加する。tooltip・aria-labelは既存の `fileChangeHistory.title`（「ファイルの AI 更新履歴」）を共用する。Hostは配送済みentry IDとsession revisionからパスを解決し、既存の `openFileChangeHistory` へ渡す。Webviewの任意パスは受け付けず、古いrevision・別sessionを拒否する。移転先cwd・削除済みファイルも既存のworkspace内の履歴対象として扱う。Explorer設定は右クリックメニューの表示だけを制御し、アイコンの利用可否には影響しない
- 同コマンドの任意第2引数は `navigationOrigin = { sessionFsPath, entryId }`。型・長さ・制御文字を検査し、許可済み候補の照合にだけ使用する。該当sessionを優先解析してentry IDが一意に一致する変更前後の最大100件を初期表示し、対応カードへ移動・focus・一時強調する。対象sourceが画面内で非表示ならそのsourceだけを表示する。行が複数の変更を集約している場合は保持された最初のentry IDを使い、一意に照合できない場合は案内する
- `fileChangeHistoryNavigation.ts` がorigin検証・候補優先付け・固定100件windowを担当する。残りのカードは既存pending queueへ戻し、変更時刻順の表示と追加読み込みで全件到達を維持する。originは既存version 1復元stateの任意項目として保存し、reload・復元で読み込み集合を再現する。初回reveal指示は保存せず、復元時は従来のscroll anchorを使用する。再利用・破棄・reloadは初期読取もキャンセルし、generationで古い結果を破棄する

### 3.0.5 Claudeの編集結果と構造化差分

- `src/sessions/claudeFileChanges.ts` がtool IDによる要求・結果の対応付けと差分の正規化を担当する。通常チャット、遅延詳細、AIファイル変更履歴、Insightsが同じ結果判定を使用する
- `staged: true` は未適用として表示し、失敗・中断とともに変更カード・変更集計から除外する。空の出力本文でも状態を反映する。ツール要求・出力自体は履歴に残す
- Write上書きは `type: update`、`structuredPatch`、`originalFile` と結果のcontentを優先し、変更前が不明なら新規作成や削除行数を推測しない。古い結果欠落の差分は未確認として表示し、確定集計へ加算しない
- Bashの `bashEditDiff` を表示・検索・集計へ取り込む。`shared` は共有差分として注記し、コマンドごとの確定集計には加算しない。部分取得・取得不能・不正hunk・上限超過はpartialとして伝える
- 差分本文の索引への追加はツール出力検索の設定に従い、ファイル候補hintは検証済みパスから独立して生成する。要求引数の検索を維持する。Search version 27 / Claude parser 13で旧キャッシュを再構築する
- path、整数、hunkの旧新行数、行prefixを検証し、結果先着の保留、ファイル・行・文字数、before / afterの補助計算を制限する。ログへの本文追加、外部アクセス、履歴の書換えは行わない

### 3.0.6 本家履歴形式への追従

- 合成履歴で見つけた現象を修正する前に、読み取り専用で実履歴の形式と出現条件を確認し、必要に応じて本家の出力仕様や実装と照合する。検証記録には条件と集計結果を記し、実履歴の本文・パス・識別子を含めない。
- JSONLの物理行は `sessionFileReader.readJsonlLines` でLF／CRLFだけを区切りとして読む。本文中のU+2028／U+2029、日本語、分割されたUTF-8文字を保持し、末尾改行なし・圧縮・分割履歴でも共通の扱いにする。早期終了とキャンセルでは入力を閉じ、各consumerの既存のキャンセル種別を維持する。
- Claude Codeのmaterialized userレコードで `isCompactSummary === true` のものは、通常の依頼ではなくcontextとして扱う。通常表示・検索・プレビュー・人間入力の集計／分岐・新規ターンから除外し、詳細表示とMarkdownには残す。簡易プロンプトはcontextを含める場合だけ出力し、Handoffでも現在の依頼として採用しない。分類だけではメッセージ番号やしおりキーを変更しない。
- Session Viewer の詳細表示では、圧縮要約を「コンテキスト圧縮の要約」（英語は **Context compaction summary**）として表示する。前後のユーザープロンプトへの移動と固定表示では要約を候補から外す。要約カードから前後のプロンプトへ移動でき、番号指定やしおりから要約を開ける。
- しおりなどから番号を指定して移動する際、現在のモデルに存在する対象messageが詳細OFFで隠れていれば詳細をONにして表示する。詳細が未読込なら既存reload経路で取得し、移動先カードのscroll anchorを維持する。通常メッセージ・不正または不存在の番号では詳細を変更せず、途中の詳細OFF操作やセッション切替を優先する。
- Claude Codeの `SendUserFile` は、通常表示でもファイル参照とcaptionを表示する。結果未到着、成功、配信上の注意、失敗を区別し、中断を成功として扱わない。UI見出しだけを翻訳し、実ファイル名・caption・結果原文は保持する。添付を自動で読み込まず、操作時にHostが当該panelの添付IDとsession revisionを検証してローカルファイルを開く。URL・制御文字・過大なパスはリンクにせず、`#L`などを含むファイル名は文字どおり解決する。
- `SendUserFile` の記録済みパス・captionはツール要求検索、結果本文はツール出力検索の設定に従う。Insightsではツール呼び出しとして数え、ファイル送信だけではファイル変更数やFile AI Change Historyの変更エントリへ加算しない。
- ページ内検索は、通常表示の送信ファイル名ボタンも対象にする。ツールのロールフィルターと可視性規則を維持し、他の操作ボタンは除外する。検索強調中もファイル名のクリック・キーボード操作は同じHost検証を通る。
- ページ内検索のツールカード補足情報は、個々の表示タグを` · `で区切る。送信ファイルカードは、ヘッダーに表示済みの状態コードと同じ詳細状態タグを省く。配信警告と実行成功など異なる状態、終了コード・所要時間・エラー詳細は残す。非成功の送信結果で実行状態に中断・キャンセルが記録されていれば、ヘッダーにもそのラベルを使う。
- Codexの `agent_message.memory_citation` は `partial_answer` を含むphaseで利用する。本文と判明しているphase／turnが一致するassistantへだけ結合し、イベント先行にも対応する。本文内の引用を優先し、user入力・turn開始／終了／中断を越えて保留引用を持ち越さない。
- Unicode改行などの互換対応時に、派生cacheはHistory summary algorithm `28`、Search index `34`、Codex Analysis parser `18`、Claude Analysis parser `17`へ更新した。元履歴のsize／mtimeが変わらない場合も再解析する。履歴や注釈を変更しない。以前Unicode改行で読み落としていた発言が復旧すると番号が変わり得るため、その場合の旧しおりを番号だけで推測して付け替えない。

- Codexの既知 `input_audio` は画像候補と完全抽出の両方で画像から除外する。誤画像が消費していたuser/assistantの番号枠は維持し、本文・添付・引用のない一時messageだけを全record処理後に除く。引用が後着した場合は既存targetへ結合して残す。Search／Markdownも番号枠を維持し、File AIと差分詳細の後続参照を変えない
- 音声message除去後のしおりキーには、除去数の累積offsetをprivate Symbol metadataで引き継ぐ。Hostのfull／summary変換でも保持し、最終配列からのlegacy indexへfallback用offsetだけを加える。先頭の不完全履歴noteを含めて既存キーを維持し、保存形式やWebviewの通常propertyは増やさない。元履歴・注釈・既生成Handoffは書き換えず、音声再生や参照先取得は追加しない

### 3.0.7 Claude Code の圧縮保全参照と自動終了

- 子エージェントの履歴は、同じ検証済み子JSONL内の `compactMetadata.preservedMessages` / `preservedSegment` から実効parentを復元して投影する。所有者・agent・sidechain・UUIDの検証、循環防止、走査上限、キャンセルを維持する。各UUIDの最新内容をUUID初出順で一度だけ処理し、境界ごとの検証成功後に接続を一括反映する。原レコードと物理行順は変更しない。
- 保全指定された発言と対応する並列assistant / tool結果だけを採用する。無関係な枝や圧縮前の発言を一律に復旧しない。不正・欠損・競合・処理上限は部分読み込みとして扱う。主履歴の表示範囲とAgent RunsのUIは変更しない。
- Claudeのraw userが `interruptedByShutdown === true` と既知の完全なtext-only中断本文を持つ場合、通常の人間入力ではなく中断イベントへ分類する。既存のユーザー停止定型に終了flagを持つ場合も自動終了を優先し、セッション終了とagentプロセス終了の理由を翻訳して表示する。新しい人間ターンやメッセージ番号を消費しない。
- 不正flag、任意本文、引用、余剰自然文、不正block、添付・tool結果の混在、貼り付け本文の保護対象は推測で自動終了にしない。終了flagがtrueでも厳格判定が拒否した本文は、後段の文字列判定で再除外せず保持する。Chat、Summary、Search、Analysis、File AI、Markdown、Resume、Handoffで同じ分類を使う。
- File AIのClaude採番はChatと同じ本文・添付抽出を使い、画像のみ・documentのみを含む可視行を1件として数える。圧縮保全された添付行の後続patchも同じ番号へ揃え、画像の参照先を自動で読み込まない。
- 修正前の派生結果は計算版の更新で再計算する。検索の保存先 `search-index.v3.jsonl`、保存形式、snapshot公開とキャンセルの契約は維持する。2.20.2では検索本文の内部保持とローカル保存先のI/Oを下記4.5節の方式へ更新する。履歴やしおりを番号だけで推測して書き換える移行は行わない。

### 3.1 ビュー

- **Control**: 全体操作と保守操作
  - `Open Settings`
  - `Configure Default Search Roles`
  - `Refresh All`
  - `Undo Last Action`
  - `Rebuild Cache`
  - `Cleanup Missing Pins`
  - `Bulk Rename Tag`
  - `Bulk Delete Tags`
  - `Clear Project Search History`
  - `Delete Handoff Files`
- **Pinned**: ピン留め済みセッション一覧
  - 絞り込み: 日付スコープ / プロジェクト (`cwd`) / ソース / 表示対象 / タグ
  - プロジェクト表示: `一覧表示` / `プロジェクト別表示`
  - プロジェクト対象範囲: `すべて` / `現在のプロジェクトグループ`
  - プロジェクト (`cwd`) に別名が設定されている場合は、プロジェクト見出し、セッション行の CWD 表示、tooltip、絞り込み表示で別名を優先する
  - 表示順: More Actions から `ピン留め順 新しい順 / 古い順`、`開始日時 新しい順 / 古い順`、`最終メッセージ日時 新しい順 / 古い順`、`名前 昇順 / 降順`、`ファイルサイズ 大きい順 / 小さい順` を選択する
  - ヘッダー操作: プロジェクト表示、絞り込み、絞り込み解除、タグ絞り込み、タグ絞り込み解除、表示対象切替、ソース切替、再読み込み、エクスポート、Undo。表示順はtoolbarに置かずMore Actionsへフラット表示し、セッションの表示対象は1階層のサブメニューへまとめる
  - 表示対象は `通常のみ` / `通常＋アーカイブ` / `アーカイブのみ` / `非表示のみ` / `すべて` の5種類とし、`History` / `Search` の絞り込み、ソース、表示対象とは独立して状態を保持する
  - 欠損ピンも表示対象
  - 欠損ピンは日付スコープまたは詳細なプロジェクト (`cwd`) の絞り込みでは非表示にする。現在のプロジェクトグループという範囲だけでは除外せず、プロジェクト別表示では `CWD なし` 配下に集約する
  - `History` / `Search` からのドラッグ&ドロップで追加可能
  - Codex アーカイブ済みセッションのピンは、Pinned 独自のソースと表示対象が含めるときだけ表示する
  - 公式側でアーカイブされてパスが変わったピンは、session identity で追従する
  - 非表示セッションのpin自体は表示対象から外れても保持し、`非表示のみ` / `すべて` で表示すると説明と tooltip に非表示状態を示す
- **History**: 年 / 月 / 日でグルーピングした履歴ツリー、またはセッション一覧のフラット一覧
  - 表示モード: `日付別` / `セッション一覧`
  - 表示順: More Actions から `開始日時 新しい順 / 古い順`、`最終メッセージ日時 新しい順 / 古い順`、`名前 昇順 / 降順`、`ファイルサイズ 大きい順 / 小さい順` を選択する
  - 絞り込み: 日付スコープ / プロジェクト選択 (`ProjectSelection`: `all` / `groups` / `none`) / ソース / 表示対象 / タグ / 圧縮状態 / メタデータのみの Codex セッション
  - メタデータのみの Codex セッションを隠すフィルターは既定でオフ。「履歴を絞り込む…」と履歴ツールバーの「…」の「Codex」サブメニューで、同じワークスペース状態を切り替える。拡張機能のソース設定で Codex が有効なときは、履歴ビューのソース絞り込みにかかわらず「圧縮状態」の直後に区切り線と「Codex」を表示する。ソース設定から Codex を外すと両方を非表示にする。履歴サマリーの走査で、空白行を除いて有効な `session_meta` が1件だけあり、親履歴・フォーク・エージェント依存がない場合に判定を記録する。現在の設定で Codex の履歴一覧を検証できた場合に、履歴ツリーへ適用する。メッセージを追記して更新すると表示される。手動非表示は既存の保存状態に従う
  - オン・オフは VS Code のワークスペース単位で保存し、同じワークスペース内で参照するすべてのプロジェクトに適用する。起動時の表示方法が「毎回設定値から開始」の場合も、このオン・オフは保存値を使う。メタデータのみの判定を履歴サマリーに保存するため、3.0.2 でキャッシュ互換性番号を更新し、更新後の初回読み込みで履歴キャッシュを再構築する。このフィルターによる表示対象の変更は履歴ツリーに限る
  - 非表示の確定では既知のメタデータ項目を検証する。置換文字を含む候補は元の通常・圧縮データを厳格な UTF-8 として再確認する。子エージェントや活動時刻など、単独のメタデータと両立しない情報のある保存済みサマリーは再走査する
  - 3.0.3 では明示的な `history_mode: "legacy"` も、モード省略時と同じく `ordinal` の省略または数値 `0` を許容する。`paginated` では数値 `0` を必須とする。以前の履歴サマリーは保存契約の識別値が変わるため、元の履歴ファイルから再作成される。
  - プロジェクト表示: `一覧表示` / `プロジェクト別表示`
  - プロジェクト対象範囲: `すべて` / `現在のプロジェクトグループ`。実効対象は`ProjectSelection`を正本とし、後者は現在workspaceの1groupを選んだことを表す保存UI状態として扱う
  - プロジェクト (`cwd`) に別名が設定されている場合は、プロジェクト見出し、セッション行の CWD 表示、tooltip、絞り込み表示で別名を優先する
  - `プロジェクト別表示` では、`セッション一覧` は `Project -> Session`、`日付別` は `Project -> Year -> Month -> Day -> Session` として表示する
  - ヘッダー操作: プロジェクト表示、絞り込み、絞り込み解除、表示モード切替、並び替え、タグ絞り込み、タグ絞り込み解除、表示対象切替、ソース切替、履歴インサイト、再読み込み、エクスポート、Undoなど。More Actionsでは並び替えをフラット表示し、表示単位、プロジェクト表示、プロジェクト範囲、ソース、セッションの表示対象、圧縮状態を1階層のサブメニューへまとめる。サブメニュー内は現在値によらない固定順とし、表示単位は`日付別`→`セッション一覧`、プロジェクト範囲は`現在のプロジェクトグループ`→`すべて`、圧縮状態は`圧縮・非圧縮の両方`→`圧縮のみ`→`非圧縮のみ`の順にする。圧縮状態は絞り込みQuickPickと同じ保存状態を参照する。圧縮利用設定OFFでは`圧縮のみ`を無効にし、直接実行・QuickPickでも設定を再確認して案内する
  - 表示対象は `通常のみ` / `通常＋アーカイブ` / `アーカイブのみ` / `非表示のみ` / `すべて` の5種類とする。Codex archive が利用できない場合も保存済みの選択は維持し、実効 UI は `通常のみ` / `非表示のみ` / `すべて` に縮退する
  - `絞り込み解除`は日付 / 明示的なプロジェクト選択 / ソース / 表示対象 / タグ / 圧縮状態 / メタデータのみの Codex セッションの条件を解除し、プロジェクト表示と対象範囲は表示状態として維持する。対象範囲が`現在のプロジェクトグループ`なら、その裏付けとなる1groupの`ProjectSelection`も維持する
  - コマンドパレットはHistory / Pinnedそれぞれの`絞り込み...`、`並び順を変更...`、`表示方法を変更...`へ集約する。個別の並び順、表示単位、プロジェクト表示・範囲、ソース、表示対象、タグ切替はパレットから隠すが、コマンドID・キーバインド・メニュー操作は維持する。絞り込み解除と設定・検索・再読み込みなどの主要操作は残す。新しいQuickPickは`src/ui/viewOptionsPicker.ts`で固定順・現在値を表示し、一項目だけの変更を既存の適用処理へ渡す。キャンセル時は無変更、workspaceの有無は適用時に再検査する
  - 複数選択で開く / エクスポート / 非表示 / 再表示が可能。Ctrl / Cmd での追加・解除と Shift での連続範囲選択はソース種別で分断しない。削除は同じ履歴ソースの有効な選択に限る。
  - 非表示は拡張機能内のメタデータであり、通常履歴と Codex アーカイブの双方に適用する。元の JSONL は変更しない
  - Codex アーカイブ済みセッションは、表示対象が `通常＋アーカイブ` / `アーカイブのみ` / `すべて` のときに表示し、アイコン / 説明 / tooltip で通常履歴と区別する
  - 初回履歴ロード中は読み込み中ノードを表示する。SQLite方式では使える一覧が届いた時点から先行表示する。Antigravityのキャッシュ一覧は保存先の実体を確認してから公開する。Readerが保存先の範囲の変更を確認した時点で、範囲外の行を除き、旧範囲を走査済みとする判定を失効させる。監視設定、走査、再作成の各経路で同じ実体パスを照合する
  - 履歴が 0 件の場合は、履歴保存先確認・再読み込み・Claude Code 有効化に関する案内ノードを表示する
  - 絞り込み適用後に一致する履歴がない場合は、絞り込み条件の変更 / 解除を促す案内ノードを表示する
- **Search**: 検索結果ツリー
  - 表示構造: セッション -> ヒット一覧
  - ヘッダー操作: `Search...`、`Clear Results`、保存済み検索の実行、現在の検索を保存、`Rerun Search`、エクスポート、Undo
  - 既定ロール設定は Control view / Command Palette / settings から管理する
  - 検索対象は History 側の「日付 / プロジェクト / ソース / 表示対象 / タグ / プロジェクト対象範囲」絞り込みに追従し、Pinned 側の独立した絞り込みには追従しない
  - 検索結果が空のとき、History 側の絞り込み変更だけでは Search にセッション一覧を生成しない。これらの条件は次回検索の対象範囲としてだけ使う
  - 検索結果が表示されているとき、History 側の絞り込み変更が実効値として変わった場合だけ、最後の検索条件で再検索する
  - 検索結果のセッション行と tooltip ではプロジェクト別名を表示に反映するが、検索 hit 対象には含めない
  - Search のヘッダーにはタグ / ソース / 表示対象 / 日付 / プロジェクトの絞り込み操作を置かず、絞り込み操作は History 側に集約する
  - 検索候補はHistoryの5状態を厳密に適用する。`非表示のみ`では非表示セッションだけ、`すべて`では表示／非表示の両方を対象とし、`search.maxResults` は表示される hit 数として扱う
  - History 側で表示対象を切り替えた時点で検索結果がある場合は、最後の検索条件で再検索する
- **Status**: 実行時状態の要約
  - 有効ソースごとのセッション件数
  - Codex source と Codex archived sessions が有効な場合は archived 件数
  - ピン数 / 欠損ピン数 / 保存済み検索数 / 総タグ数
  - キャッシュフォルダ容量
  - Handoff 件数 / 容量
  - 旧退避ファイル数（`undo-delete` と `deleted` の合算）
  - 現在の検索ロール / 検索タグ / 履歴絞り込み / 現在プロジェクト / 最終更新時刻
  - `Current project` はプロジェクト別名が設定されている場合、実パスではなく別名を表示名に使う
  - 有効ソースごとのセッションルート
  - Codex archived sessions root は、Codex source と archived sessions が有効な場合だけ表示する
  - 拡張機能バージョン
  - `Current project` と `Sessions root` 系のパスは行右側のコピーアイコンからクリップボードへコピーできる

#### 履歴・ピン留めの起動時表示

専用設定画面の「履歴一覧」に「履歴の起動時表示」「ピン留めの起動時表示」を配置する。いずれもユーザー設定で、ワークスペースごとの前回状態とは独立して保存する。

| 設定キー（`codexHistoryViewer.` 以下） | 選択肢 | 既定値 |
| --- | --- | --- |
| `history.startupMode` / `pinned.startupMode` | `restore` / `defaults` | `restore` |
| `history.defaultViewMode` | `date` / `sessionsList` | `date`（日付別） |
| `history.defaultProjectDisplay` / `pinned.defaultProjectDisplay` | `list` / `project` | `list`（一覧表示） |
| `history.defaultProjectScope` / `pinned.defaultProjectScope` | `currentGroup` / `all` | `all`（全てのプロジェクトグループ） |

「前回の状態を復元」は保存済みの有効な値を優先し、未保存項目には設定の既定値を使用する。既存版が自動保存した初期値も前回状態として維持し、手動選択の有無を推測しない。「毎回設定値から開始」は起動するたびに指定した表示単位（履歴のみ）、プロジェクト表示、プロジェクト範囲を適用する。プロジェクトの詳細絞り込みも指定範囲へ置き換えるが、日付、ソース、タグ、セッションの表示対象、圧縮状態、並び順は維持する。ピン留めの並び順・日付別階層に新しい設定は追加しない。

設定変更の反映は次の Reload Window または VS Code 再起動時で、ビューの再表示や通常の再読み込みでは起動設定を再適用しない。起動後の手動変更と、設定値から開始した結果は従来の workspaceState へ保存する。後で復元モードへ戻すと、直近の起動結果または手動変更を復元する。

表示形式の正本は`src/types/historyViewMode.ts`の`date` / `sessionsList`とし、旧`latest`は読み取り時に`sessionsList`へ正規化する。共通parseは有効値と欠損・不正値を区別し、通常の設定読取は不正時に`date`、起動時の保存値欠損はユーザー既定値、Insightsの不正snapshotは全体拒否という既存境界を維持する。新規保存・設定backup出力・旧backupのimportはcanonical値を使い、rawの競合tokenと補償rollbackは正規化しない。既存の保存キー・command IDは維持し、globalの旧設定を起動時に自動書換しない。

SQLite方式の履歴ツリーは、起動中に互換キャッシュの要約、Antigravityの一覧用DBと実ファイルを照合したタイトル、確認済みのCodex・Claude Code要約を利用できた段階から表示する。Codexの論理参照や同じidentityの複数候補は本流選抜を待つ。プロジェクト範囲を確定できる場合に限り、現行のフィルターとグループ表示を適用する。最終確認後に一覧を差し替え、検索、分析、整理操作、復元には確定した履歴索引を使う。暫定行の明示選択時は対象を再確認して開く。Antigravityは選択したDBの本文読取を背景のメタデータ待ち行列より優先できる。選択と設定の変更で先行読取を取り消し、追加操作は索引の確認後に有効になる。

初回の利用可能な履歴 index を取得してから、既存のプロジェクト解決規則で現在のグループを確定する。起動時の関連キーはビューごとの queue と補償 transaction で保存し、成功後に provider、context、検索条件へ反映する。起動待機中の明示操作は同値の選択も優先し、古い起動設定で上書きしない。検索は起動状態の終端と先行する状態更新を待ってから条件を固定する。破損した履歴フィルタは既存の `none` を維持し、現在のグループを指定してワークスペースがない場合は、保存済みプロジェクト条件を保持して実効 scope を `all` とする。保存失敗は部分的に公開せず、失敗と再読み込みによる再試行を案内する。

### 3.1.1 History Insights

- History ビューのタイトルメニューまたは Command Palette の `履歴インサイトを表示` から、現在の History 条件に一致するセッションを集計する editor Webview を開く
- 起動時の対象セッション集合は snapshot として固定する。History 側の条件変更や新規セッションを自動追従せず、`再集計` は同じ対象集合の更新分だけを解析し、`履歴の条件を適用` は現在の History 条件から snapshot を作り直す
- 対象条件はソース、両端包含の From / To、5種類の表示対象、関連付け後の複数プロジェクト、タグを扱う。`非表示のみ` と `すべて` を含め、選択した表示対象どおりに集計する
- Webview 内のフィルターは未適用 draft として保持し、`適用` するまで snapshot を変更しない。既定では History / Search の条件を変更せず、`履歴にも適用` を選択してから `適用` した場合だけ同じ検証済み条件を History へ原子的に反映する
- フィルター適用では、新しい snapshot の保存、必要な History 条件の保存、panel state の公開をこの順で行う。保存前に表示状態を切り替えず、History 条件の保存に失敗した場合は snapshot を以前の値へ補償ロールバックする
- `open`、`refreshCurrent`、フィルター適用は開始順に直列化する。先行処理が公開した snapshot を後着loadで上書きせず、後発の検証済みフィルター適用を黙って破棄しない。保存失敗時は直前のpanel stateと解析lifecycleを復旧する
- serializer から復元した panel は、初回 full History refresh が完了するまで待ち、現在設定と同じ同期区間で full scan された session inventory を確認できた場合だけ保存 snapshot を再解決する。fresh cache または初期空 index だけで対象 0 件へ確定せず、refresh 失敗、待機中の cancel / panel 破棄 / state 置換では保存 snapshot を変更しない。full scan 後の current index が正当に 0 件の場合だけ対象 0 件へ確定する
- authoritative History index の待機は serializer 復元時だけに適用する。通常 command からの open、`履歴の条件を適用`、フィルター適用で作成した snapshot は、開始時の current index を使い、cache 採用後の background refresh を無条件に待たない
- History 条件の保存後に History の再描画、選択位置復元、Search の再実行だけが失敗した場合は条件を巻き戻さず、適用済み条件から表示を再試行できる通知を出す
- 概要、活動ヒートマップ、ソース / モデル / プロジェクト内訳、ツール利用内訳、指標別のアクティブセッション、変更頻度が高いファイル、利用詳細、データ品質を表示する。概要には推論トークンと変更イベント数を含め、活動ヒートマップでは推論トークンを選択できる。プロンプト本文や応答本文は集計画面へ転載しない
- 折りたたみパネルの初期状態は活動ヒートマップだけを開き、それ以外を閉じる。利用者が変更した開閉状態は Webview state に保存し、同じタブ内の再描画、再集計、非表示からの復帰では維持する。タブを閉じて新規作成した場合は引き継がず、初期状態へ戻す
- ツール利用内訳は Chat model builder が生成した tool item を正規化済みツール名ごとに集計し、呼び出し回数と利用セッション数を切り替えて表示する。ツール名は前後空白を除去し、空値を `unknown`、長さを 256 文字、1セッションあたりの種類数を 2,000 件に制限する。上限超過や名前切り詰めがある解析結果は `partial` とし、集計表示は各指標の上位32件の和集合を最大128件まで保持する
- アクティブセッションはユーザー依頼数、ツール呼び出し数、推論トークン数、合計トークン数、変更行数を切り替えて表示し、各指標の上位20件の和集合だけをmodelへ含める。取得不能な値を0とみなさず、同値時は最終アクティビティ、タイトル、opaque IDで決定的に整列する。Webviewからセッションを開く操作はmodelに含まれるopaque IDをhost側のsnapshot内セッションへ再解決し、任意パスを受け付けない
- 利用詳細は、キャッシュ済み / キャッシュ読み取り / キャッシュ作成の入力トークンと推論トークン、ユーザー依頼 / アシスタント応答 / developer メッセージ / ツール呼び出し / ツール出力、全 / 完了 / 中断 / ロールバックのターン数、変更ファイル種別ごとの重複除外後のファイル数 / 変更イベント数を表示する。トークン、メッセージ、ターンの各指標は概要と同じ取得可否と下限表示を使い、変更ファイル種別は解析できたファイル変更の範囲を集計する
- トークン、変更行数などは確定値、取得できた下限、取得不能を区別し、不完全なログを 0 として扱わない。safe integerを超える合計は最大安全整数へ飽和させ、データ品質にoverflowを表示する
- 日付の drill-down は History、プロジェクトの drill-down は History / Search へ、snapshot の他条件を維持して適用する。欠損referenceが混在する場合は、現在のindexで同じprojectを解決できる行だけ操作を表示する。ファイル行からは既存 File AI Change History または対象ファイルを開く
- 集計は Session Analysis Index を必要時に差分更新する。同じcache contextの同時要求は共有jobへまとめ、consumerごとの進捗とキャンセルを維持する。2秒を超えたloadだけVS Codeのキャンセル可能な進捗通知を1件表示し、キャンセル、部分解析、stale 表示に対応する。失敗しても History / Search / Pinned / セッションビューの通常機能へ波及させない

### 3.2 セッション操作

- `Open Session in Dedicated Tab`: Webview のセッションビューとして専用タブに表示
- `Custom Title...`: QuickPick からカスタムタイトルの設定 / 消去を選択する
- `Project Alias...`: History / Pinned のプロジェクトノード右クリックから、プロジェクト別名の設定 / 消去を選択する
- `Project Association...`: History / Pinned のプロジェクトノード右クリックから、別プロジェクトへの関連付け、関連付けモード変更、解除を選択する
- `Open Session as Markdown` は履歴を仮想ドキュメントとして表示する。履歴一覧の更新前でも保存済みのカスタムタイトルから `セッション名.md` を解決し、現在名が一致する同じ履歴の URI を再利用する。実ファイルが必要な場合は VS Code の「名前を付けて保存」を使う。
- `Copy Quick Prompt`: セッションビュー内で、タスクと直近メッセージだけの軽量な再開用プロンプトをクリップボードへコピー
- `Copy Session ID`: 再開に使える検証済みセッションIDをクリップボードへコピー
- `Copy Session File Path`: セッションJSONLファイルの完全なパスをクリップボードへコピー
- `Reveal Session File`: セッションJSONLファイルをOSのファイルマネージャーで表示
- `Resume in Codex`: Codex 拡張へ引き継ぐ
- `Resume in Claude Code`: Claude Code 拡張へ引き継ぐ
- `Prepare Codex CLI Resume Command`: VS Code の新しい統合ターミナルへ `codex resume <SESSION_ID>` を入力し、利用者の Enter を待つ
- `Prepare Claude Code CLI Resume Command`: VS Code の新しい統合ターミナルへ `claude --resume <SESSION_ID>` を入力し、利用者の Enter を待つ
- `他の AI へ引き継ぎ`: Handoff 用の階層メニューを表示する
- `Hide / Show`: 選択した1件または複数セッションを拡張機能内だけで非表示 / 再表示し、Undo に対応する
- `Move to Archive`: active Codex セッションを Codex archived sessions へ移動する
- `Move to Codex History`: archived Codex セッションを通常の Codex history へ戻す
- `Pin / Unpin`: ピン留めの追加 / 解除
- `Delete` は有効な Codex セッションに対して公式の削除を実行する。日付グループでは全行が表示条件を満たす場合に提供する。対象外のセッションが混在する選択は、確認画面を出す前に全件を拒否する。確認後に履歴を再取得し、選択対象や保存先の変更を検出したら処理を中止する。
- `Undo Last Action`: 最新の完全削除より後のピン留め、注釈、タグなどの操作を 1 手戻す
- `Edit Session Annotation`: タグ / ノート編集
- `Export Sessions` は、VS Code 標準のモーダルで形式と説明を表示し、選択後に保存先を開く。Markdown はソース別に `<セッションID>.md` を保存する。Markdown の説明で、自動マスク後も機密情報が残り得ることと、共有前の確認を案内する。元データでは Codex・Claude Code の既存の階層、ファイル名、マニフェスト、`session-metadata.json` を保持する。Antigravity の会話は単独でも混在でも `antigravity/<セッションID>.jsonl` に保存する。元データの説明には、機密情報が含まれ得ることを表示する。
- 年・月・日のグループを含むエクスポートでは、履歴ツリーと同じ表示条件から対象を決める。保存先を選んだ後も対象を照合し、選択した行のうち現在の範囲に残る会話だけを書き出す。元データでは、最終選択だけで必要な Codex の参照元をそろえられない会話を除外し、件数と理由を表示する。
  - 日付グループの Codex 元データは、コピーした履歴と出力済みの参照元の境界を確認してから保存する。選択後の通常の追記は会話を除外する理由にしない
- 3.2.0 の廃止対象は、履歴と履歴メタデータのインポート。設定専用のバックアップはメンテナンス画面で引き続き使える。

### 3.2.1 CLI 再開

- CLI 再開は `prepare` 専用とし、`terminal.sendText(command, false)` を1回だけ呼ぶ。改行、自動 Enter、CLI process / exit code / resume成否の追跡は行わない
- command は固定bare nameと検証済みIDだけから構築し、Codexは`codex resume <SESSION_ID>`、Claude Codeは`claude --resume <SESSION_ID>`とする。shell種別判定、shell別quote、実行ファイルの絶対パス固定は行わず、`engines.vscode`は`^1.90.0`を維持する
- IDはproviderごとに`^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$`で原値を検証し、空白、先頭`-`、制御文字、quote、shell metacharacter、非ASCIIを拒否する
- Workspace Trust、source、active状態、有効IDをUIとhandlerの両方で確認する。Tree右クリックは明示的な1行を対象とし、左クリック選択の有無や件数を要求しない。行引数がない呼び出しだけ現在選択が1セッションであることを要求する。Tree行は同期marker`.cliResumeIdValid`だけを末尾へ付与する
- Tree node形式を含むcommand引数のsession pathは共通validatorで検証し、空、4,096 code unit超過、control character、非absolute pathを現在indexの検索前に拒否する
- CLI executableの存在、version、PATH可用性は事前判定しない。availability context key、checking状態、PATH scanは持たず、CLI未導入でもcommand準備までは行う。利用者がEnterを押した後のcommand-not-found等はterminalへ委ねる
- Tree右クリックの再開commandはsource別`resume.*Method`設定に従い、`extension`では拡張版だけ、`cli`ではCLI版だけ、`both`では両方を表示し、CLI commandをTree行のinline iconには表示しない。拡張版とCLI版はいずれも複数選択を一括処理せず、右クリック行だけを現在indexから再解決する
- cwdは`session.meta.cwd`の原値を`TerminalOptions.cwd`へ渡す。存在、directory、accessだけを確認し、missing / inaccessible / invalidまたは自動remote probe不許可の場合だけ、記録remote候補、project relocation target、workspace folders、folder pickerの順で明示選択させる。代替候補の列挙ではfilesystem I/Oを行わず、選択された1件だけをprobeする。silent fallback、`realpath`、canonical identityは使わない
- cwd候補の構築、Quick Pick、folder pickerで例外が発生した場合はlocalized errorで安全に終了し、terminalを作成しない
- Claude Codeはproject directory / Git worktreeが異なるとセッションを解決できない可能性があるため、prepare完了通知でEnter前のcwd確認を案内する
- CLI path設定と永続stateは追加しない。`resume.openTarget`は従来どおり拡張版Codexレジュームだけに適用する

### 3.2.2 再開ボタン

- `codexHistoryViewer.resume.codexMethod` / `codexHistoryViewer.resume.claudeMethod` は application scope の正式設定で、`extension | cli | both`、既定値`extension`とする。不正値は`extension`へ戻す
- 設定説明では再開方式を直接説明し、CLIはcommandを準備するだけで利用者がEnterを押すことを明記する。対象拡張がない場合はVS Codeのエラー通知、CLIがない場合はEnter後のterminal / shellのエラーへ委ねるため、未導入時の一般的な注意は設定説明へ重複させない
- `extension` / `cli`は対応する単独ボタン、`both`は主操作と両方式一覧メニューの分割ボタンをSession Webviewへ表示する。メニューは拡張機能、CLIの固定順で主操作と同じ方式も含め、current表示は追加しない。CLI / 拡張の存在によるhide、disabled、checking、fallbackは行わない
- `both`の主操作はsource別に最後に成功した方式を`globalState`へ保存する。Codex / Claude Code各1値で初回は`extension`とし、分割ボタン経由でbase commandが`true`を返した場合だけ更新する。固定表示、Tree、direct command、archive restoreでは更新しない
- split actionのMRU sequenceはmessageの同期検証直後、session file確認より前にsource別で採番する。非同期確認後にrevision、panel state、session、source、設定、安全条件と予約ticketを再照合し、非同期完了順で受信順が逆転しないようにする
- 安全条件により保存方式だけが利用不能で、もう一方が利用可能な場合は一時的に主操作を切り替える。この表示だけでは保存値を書き換えない
- panelごとのpresentation revisionで設定、保存方式、Trust、session切替をinvalidateし、再利用panelの旧session操作をhostで拒否する。sessionDataを伴わない設定、保存方式、Trust、History index確定の更新は、新revisionとsnapshotを単一messageで配送する。`sendSessionData()`開始後は`sessionDataPending`とし、incremental snapshotだけでは保留を解除しない。target sessionが最後に正常配送したpresentation checkpointと正規化path、source、identity key、archive state、root kindまで一致する同一sessionの手動reload / 自動更新では、旧resume groupと操作可能状態を維持し、snapshot revisionを現在requestへ進める。押下時はHostがcurrent revision、panel state、現在設定、History entryからactionを再構築し、正常配送時に最新snapshotへ置き換える。checkpoint不一致、History entry欠損、初回表示、別session切替では旧snapshotを破棄して非表示にする。最新requestの生成または配送に失敗した場合は、current panel state / History entryがcheckpointと一致するときだけ、current revisionの`sessionDataComplete`付きsnapshotで回復する。別session切替のcommit前失敗では画面に残る元sessionを回復できるが、commit後は旧sessionを回復しない。正常配送checkpoint自体もsession-data request sequenceでlatest-winsとし、古い`postMessage` Promise完了で新しいidentityまたは検証失敗tombstoneを上書きしない。superseded、別sessionへcommit済み、identity変更、初回配送前では次の正常なsessionData受信まで非表示を維持する
- Resume snapshotの構築またはWebview側のresume toolbar更新に失敗してもSession Webview本文を止めない。hostはcurrent revisionを維持したfail-closed snapshotへ縮退して`sessionData`を送り、Webviewはresume groupだけを非表示にして本文の`render()`を続行する
- split menuは既存branch menuのportal lifecycleを共用し、menu種別を分離する。Escape、外側click、resize、scroll、Arrow、Home / End、Tab / Shift+Tab、focus復帰、ARIAを扱う
- compactでは主操作のlabelを隠し、拡張版とCLI版を異なるiconで識別する
- incremental resume snapshot、invalidation、fail-closed非表示を含むresume UI更新後にもcompact再計算を予約する。full toolbar更新との重複予約は既存requestAnimationFrame schedulerで集約する
- resume UIの表示文字列はhost提供l10nだけを使い、実行時は共通`t()`のfallback規則に従う。resume UI専用のstrict取得は持たない。`npm run check:l10n`でruntime/Manifestの日英キー集合、placeholder、JSON構文、文字列値、文字化けを検証し、欠損または不整合がある成果物をリリース対象にしない。Webviewが空、非文字列、文字化け判定となる文言を受信した場合はresume groupだけを非表示にし、session本文描画は継続する
- 既存terminalやCLI processは検出・制御せず、CLI commandへ自動Enterを送らない

#### 3.2.2.1 セッション情報

- Session Webviewは`Start:`付近に、再開に使える検証済みセッションIDとセッションファイルのbasenameを表示する。IDと完全なファイルパスを個別にコピーでき、セッションファイルの場所を開く操作も表示する
- History / Pinned / Searchの右クリックメニューでは、3操作を日本語`セッション情報`、英語`Session Information`のサブメニューへまとめる。ID操作は`.cliResumeIdValid`のある行だけ、ファイル操作はCodex / Claude Codeの通常・archivedセッション行へ表示し、Command Paletteへは公開しない
- Treeのセッション情報操作は、右クリックされた明示的な行を現在のHistory indexから再解決して選択状態より優先する。再読み込み直後の選択0件、別の1行、複数選択中でも右クリック行だけを対象とし、明示的な行がない場合だけ現在の単一選択を使う。missing pinned、セッション以外の行、一意に再解決できない行は拒否する
- Session Webviewへはhostが検証した`sessionId`とcurrent panel state由来の`fileName` / `filePath`、full `sessionData` request sequence由来のrevisionをsnapshotとして配送する。Webviewからhostへ送るactionにはID、path、sourceを含めずrevisionだけを添え、hostがcurrent stateから再解決する。結果通知もrevision一致時だけ表示する
- 再利用panelのsession切替と競合した非同期操作はpanel stateのobject identityでstale判定し、旧セッションの成功通知を返さない
- パスコピーは削除済みファイルの調査にも使えるため存在確認を必須にしない。ファイルの場所を開く操作だけ`workspace.fs.stat()`で通常ファイルを確認してから`revealFileInOS`へ委譲し、OS別shell fallbackは持たない
- clipboard、stat、reveal失敗は値を含まないlocalized通知とし、ログへセッションIDや完全なファイルパスを出さない
- metadataは`textContent`と属性で構築する。操作アイコン群はID / basenameの直後へ左詰め配置し、短い値で行の右端へ押し出さない。長いID / basenameまたは狭幅では値だけを省略し、操作アイコンを維持したまま完全な値をtooltipで確認できるようにする
- Treeの単一対象action（拡張版再開、CLI再開、Handoff、セッション情報）は右クリック行だけを使い、他の選択へfallbackしない。引数なしでは現在の1件選択だけを使い、複数選択の先頭を暗黙採用しない。CLI準備中の再検証は開始時identityと現在indexを使い、後から変化したTree選択へ依存しない
- Treeの複数対応actionは、右クリック行が同じTreeViewの複数選択に含まれる場合だけ選択全体を使い、含まれない場合は右クリック行だけを使う。`deleteSessions`を含め、別TreeViewのactive selectionへfallbackしない

### 3.2.3 Codex アーカイブ

- `codexHistoryViewer.sources.enabled` に `codex` が含まれ、かつ `codexHistoryViewer.codex.archivedSessions.enabled` が有効な場合、通常の Codex `sessions` に加えて Codex `archived_sessions` も読み込む
- `codexHistoryViewer.codex.archivedSessionsRoot` が空の場合は、Codex `sessionsRoot` と同階層の `archived_sessions` を既定値にする
- `codexHistoryViewer.sources.enabled` に `codex` が含まれていない場合は、`codexHistoryViewer.codex.archivedSessions.enabled = true` でも archived sessions を使用しない
- History と Pinned は workspace ごとに独立した表示対象 preference を保持し、各 view title action から `通常のみ` / `通常＋アーカイブ` / `アーカイブのみ` / `非表示のみ` / `すべて` を切り替えられる。Search はHistory側の5状態をそのまま参照し、`非表示のみ`ではhiddenだけ、`すべて`ではvisible／hiddenの両方を検索する
- Codex archiveが無効、または各viewのsourceがClaude Codeのみの場合は、History／Pinnedそれぞれの実効表示対象と巡回候補を `通常のみ` / `非表示のみ` / `すべて` の3状態へ縮退させる。保存済みpreferenceは上書きせず、archive capabilityが戻ったときに復元する
- view title actionは現在の実効表示対象をeye-closed／eye／archive／exclude／check-allで表し、tooltipへview名と状態名を表示する。HistoryとPinnedの状態、操作、永続化は互いに連動させない
- archived 由来の session は `storage.archiveState = "archived"`、`rootKind = "codexArchivedSessions"` として扱う
- active と archived に同じ session identity がある場合は active を優先し、重複表示を避ける
- archived Codex session の Markdown には `Location: Archived` を表示し、セッションビューでは `Archived` 表示で通常履歴と区別する
- archived Codex session のセッションビューでは `Resume in Codex` の位置に `Move to Codex History` を表示する
- active Codex session のセッションビュー / 履歴 Webview には `Move to Archive` ボタンを置かない
- 右クリックメニューでは、active Codex session は `Move to Archive` だけ、archived Codex session は `Move to Codex History` だけを表示する
- 移動系 action はカスタムタイトル系 action の下に区切って配置する
- archived Codex session では `Resume in Codex` を表示しない。
- `Move to Archive` は公式 Codex provider の `thread/archive` を使い、filesystem fallback は行わない
- `Move to Codex History` は公式 Codex provider の `thread/unarchive` を使う
- Codex の完全削除は公式拡張同梱の App Server に委譲する。公式の `CODEX_HOME`、スレッド ID と公式が返した保存ファイルを照合し、独立した履歴から参照されていない対象に `thread/delete` を送る
- 今回のリリースでは Antigravity の削除を非表示とする。共通の削除コマンドも Antigravity の選択を拒否する
- 完全削除はゴミ箱を経由せず、対象が起動した子セッションも含む。確認後に対象を再照合し、完全な履歴再取得と実体の不在を確認したパスの拡張メタデータを整理する。年・月・日単位の公式削除は、画面のフィルターで除外された行がない場合に提供する
- archive / unarchive / pin reconcile では、annotation / bookmark / chat open position などの path-keyed metadata を移動先へ寄せる
- 通常履歴へ戻した後、移動前のファイルが存在しないと履歴の再取得で確認すると元の専用タブが閉じる。通常履歴から移動後のセッションを開ける
- `PinEntry` は `identityKey` / `archiveState` / `rootKind` を保持し、公式側でアーカイブされて path が変わった場合も refresh 後に追従する
- archived sessions が無効、または Pinned の表示対象が archived を含まないとき、archived 由来と判断できる pin は Pinned に欠損として出さず、Status の missing pin count にも含めない
- archived 由来と判断できない missing pin は、通常の削除 / 外部移動と区別できないため従来通り missing として扱う

### 3.2.4 他の AI へ引き継ぎ

- 表示条件:
  - `codexHistoryViewer.handoff.enabled` が有効で、History / Pinned / Search の表示中セッションであれば、`Sources: Enabled` の組み合わせに関係なく Handoff 階層メニューを表示する
  - `codexHistoryViewer.handoff.enabled` が無効な場合は、Handoff 階層メニューと作成 / コピー / 開く操作を表示しない
  - `Sources: Enabled` を見るのは、Codex セッションの `Claude Code へ引き継ぐ` メニュー表示だけに限定する
- メニュー構成:
  - `Claude Code へ引き継ぐ`: Codex セッションかつ Codex / Claude の両ソースが有効な場合のみ表示し、Handoff ファイルを作成または既存利用して Claude Code を開く
  - `引き継ぎファイルを作成`: 選択セッションの Handoff ファイルを作成し、完了通知からファイルを開く、プロンプトをコピーする、または生成済みファイルの絶対OSパスをコピーできる
  - `引き継ぎプロンプトをクリップボードにコピー`: Handoff ファイルを参照するプロンプトをクリップボードへコピーする
  - `引き継ぎファイルのパスをクリップボードにコピー`: Handoff ファイルを作成または更新し、その絶対OSパスだけをクリップボードへコピーする
  - `引き継ぎファイルを開く`: 選択セッションに対応する Handoff ファイルを開く。存在しない場合は作成確認トーストを出し、承認時は作成後に開く
- デスクトップ版が `vscode-userdata` で公開するローカルの拡張ストレージにも、`file` と同じ管理ディレクトリの検証を適用する。生成済みファイルは `file` URI でエディターに開く。
- `Delete Handoff Files` と Status の Handoff 件数 / 容量は保守機能として残し、`handoff.enabled` が無効でも利用できる
- Claude Code から Codex への引き継ぎは Codex 側の入力欄へ自動投入できないため、通常メニューには出さず、プロンプトのクリップボードコピーで扱う
- `引き継ぎプロンプトをクリップボードにコピー` は、既存 Handoff ファイルがある場合は確認なしで既存ファイルを参照するプロンプトをコピーし、存在しない場合だけ新規作成して作成込みのコピー完了通知を出す
- `Claude Code へ引き継ぐ` と `引き継ぎファイルを作成` は、既存 Handoff ファイルがある場合に「既存を使う / 再作成」を確認する
- Handoff プロンプトは UI 言語に応じてローカライズし、作業開始前にファイルを読ませ、理解後は短い確認応答だけを返すよう促す
- Handoff ファイル (`handoff.md`) の本文ラベルは token 節約のため英語で固定する
- Handoff ファイルには、末尾優先の transcript 抜粋、直近のユーザー依頼、復元可能なファイル変更、`Source session file` を含める
- Handoff ファイルには tool call と tool output を含めない
- Claude Code の `thinking` / `redacted_thinking` ブロックは進捗表示・思考表示に使うが、Handoff の transcript 抜粋には含めない。通常の assistant 本文 (`text`) として保存された進捗報告は、従来どおり末尾優先・文字数上限の範囲で抜粋対象になる

### 3.3 検索

- 検索方式: フルテキスト検索
- クエリ構文:
  - 通常部分一致
  - `exact:...`
  - `re:...`
  - `/regex/`
  - `AND` / `OR` / `NOT`
- ロール絞り込み:
  - 既定: `user`, `assistant`
  - 任意追加: `developer`, `tool`
- 検索対象:
  - メッセージ本文
  - ツール引数 / ツール出力（`search.indexToolContent` の設定に従う）
  - セッションの表示タイトル / カスタムタイトル / オリジナルタイトル
  - セッション注釈のタグ / ノート
  - 添付 / ファイル参照の label、path、MIME type、file kind
  - Claude Code text document から抽出した上限内テキスト
- Codex archived sessions は実効有効な場合に検索インデックスへ取り込み、検索時は History の5状態の表示対象に従って、保存場所と非表示状態の両方から hit を含める / 除外する
- 表示対象に一致しない hit を先に除外してから `search.maxResults` を適用するため、対象内の表示件数が最大件数に達する
- PDF / Office / binary / base64 document の内容や、Codex file reference の参照先ファイル内容は検索インデックスへ入れない
- 保存済み検索:
  - 実行: 保存済み検索 QuickPick で選択する。検索語のみのプリセットは現在のHistory条件を使い、条件付きプリセットは保存された日付・プロジェクト・source・表示対象・tag・圧縮状態をHistory/Searchへ適用する。Pinnedには適用せず、検索対象ロールと大文字小文字の扱いはどちらも現在設定を使う
  - 保存: 「検索語のみ」「検索語と絞り込み条件」を選択する。保存する条件は表示済み検索結果のsnapshotで、保存時の日付を固定する。設定が無効な必須source・archive・圧縮履歴や不正条件を持つプリセットは、対象を広げず実行できない理由を表示する
  - 削除: 保存済み検索 QuickPick の項目右側にあるゴミ箱ボタンで個別削除する。Search ヘッダーには削除専用ボタンを置かない
- 検索履歴:
  - 全体検索、履歴ビュー内検索、ファイル変更履歴の検索で検索語履歴を共有する
  - 検索履歴はプロジェクト単位で保存する
  - 履歴候補には検索語だけを表示し、検索対象ロールや大文字小文字の扱いは保存しない
  - 全体検索 QuickPick では、検索履歴の項目選択で検索を実行し、項目右側のゴミ箱ボタンで個別削除する
  - 検索履歴の全消去は Control view の `Clear Project Search History` に集約し、検索 QuickPick には全消去項目を置かない
  - Webview 内検索の候補 dropdown は、非空入力で候補が 0 件になった場合は empty message を重ねず閉じる
- `Rerun Search` は最後に使った検索条件を再実行する
- カスタムタイトルは検索対象に含め、検索結果の表示タイトルにも反映する
- プロジェクト別名は大量 hit を避けるため検索対象に含めない。検索 scope label と検索結果の表示には反映する

### 3.4 キャッシュ / インデックス / 保守

現行値は次のとおり。各機能の導入時の更新番号と区別し、計算規則を更新した場合は実装の定数とこの表を合わせる。

| 対象 | 実装の定数 | 現行値 |
| --- | --- | ---: |
| History summary | `SUMMARY_CACHE_ALGO_VERSION` | 34 |
| Search index | `SEARCH_INDEX_FILE_VERSION` | 38 |
| Analysis cache schema | `SESSION_ANALYSIS_CACHE_SCHEMA_VERSION` | 2 |
| Antigravity Analysis | `SESSION_ANALYSIS_ANTIGRAVITY_PARSER_VERSION` | 2 |
| Codex Analysis | `SESSION_ANALYSIS_CODEX_PARSER_VERSION` | 20 |
| Claude Code Analysis | `SESSION_ANALYSIS_CLAUDE_PARSER_VERSION` | 20 |
| Codex Branch Navigation | `CODEX_FORK_NAVIGATION_ALGORITHM_VERSION` | 6 |

- 共通キャッシュ方式:
  - メンテナンスの「キャッシュ方式」には「ファイル方式」または「SQLite方式」を表示する。フォールバック時は理由も表示する
  - 専用設定の準備時に、既存のruntime probeを一時Workerで実行する。メモリ内DBでSQLite・内蔵版・全文検索を確認し、DBを閉じてWorkerを解放する。確認中・非対応時は「SQLiteキャッシュを使用」を理由付きで無効にし、非対応時はファイル方式の案内を表示する。専用画面とバックアップインポートのHost側でもオンへの変更を検証する。標準設定や保存済みの値には、実キャッシュ初期化時の既存フォールバックを適用する。
  - 公式デスクトップ版のキャッシュ互換性の目安はVS Code 1.123.0以降。Windows版1.122.0は内蔵SQLite 3.51.2、1.123.0は3.51.3であることを確認した。派生版とリモートは稼働中のHostを判定する。[VS Code 1.123](https://code.visualstudio.com/updates/v1_123)
  - SQLite・Worker・FTS5 trigram・安全なローカル保存先を実行中のExtension Hostで確認し、利用可能なら履歴・検索・分析を `globalStorageUri/sqlite-cache/history-index.sqlite` に保存する。同じglobalStorage内の全project・全sourceで1DBを使い、profileやRemote Hostが異なるglobalStorageは共有しない
  - Universalパッケージを維持し、native addonやSQLite実行ファイルを追加しない。既定では従来のJSON/JSONLを使う。「一般 > キャッシュ」の `codexHistoryViewer.cache.sqlite.enabled` を有効にし、Reload Windowまたは再起動したHostだけがSQLiteを準備する。実行環境・保存先・SQLiteの安全修正や必要機能の検査に通らなければ従来方式へ戻る。Antigravityの履歴Readerはこの設定と独立する
  - SQLite の専用パスに形式の合わないファイルが見つかった場合は、同じ専用フォルダーの `recovered/history-index.sqlite` でキャッシュを再作成する。復旧先は再起動後も共有し、既存の別形式ファイルとジャーナルはそのまま保持する。並行起動時の一時的な SQLite busy は上限付きで再試行し、復旧先自体を利用できない場合は従来形式を使う。
  - DBはWorkerだけが操作する。staging中のentryを公開せず、保存世代のCASとtransactionでpointerを更新する。検索consumerごとのreadonly接続はTEMP準備後にquery_onlyを有効にし、検索・File AI候補収集の終了時に解放する
  - 読み取り接続の開始が成功した場合は、Host が解放責任を引き取ってからキャンセルを確認する。接続の解放は元リクエストのキャンセルから独立させる。解放を確認できない場合は、Worker の停止を待ってから当該 Host をファイル方式に切り替える。
  - 最終公開ではwrite lock取得後にキャンセル/世代guardを確認し、同transactionでCOMMITする。待機中のキャンセルでは旧世代を保ち、成功したCOMMITを後着キャンセルで取り消さない。準備中transactionはWorker自身の短いleaseで失効し、解放を確認できない接続は再利用しない
  - 検索のplain/exactはFTSで必要な3 code pointの候補を選び、従来matcherで本文全体を再判定する。regexも、安全な線形構文から必須literalが得られる場合だけ同じ候補を使う。ignore-caseは非UnicodeモードのASCII runに限定してfolded候補を使い、Unicode ignore-case、alternation、group、class、未知escape等は全候補を走査する。最終判定は既存RegExpを維持する。短いquery、NUL/lone surrogate、巨大本文は候補を省略しない。hit順序・上限・snippet・採番・特殊IDを維持する
  - FTSには2 code pointを重ねた小片を登録し、同じ片の反復だけを除く。必要gramの存在を維持し、結合由来の余分な候補は本文matcherで除く
  - raw/foldedの各列表現が16Ki UTF-16 unitsか4,096個の異なるtrigramを超える本文は、索引だけを省いて常に全本文候補へ含める。本文は可逆保存し、読取失敗やsource欠落とは扱わない。許可列は単一document・ordinal=0とし、Workerでも分割stageによるコスト上限回避を拒否する
  - 通常の履歴・分析は保存失敗時も新しいprocess-local結果を利用する。検索と明示rebuildは保存成功後に公開する。Worker停止や永続I/O障害では実停止を待って当該Hostを従来方式へ降格し、通常検索は同じ開始scopeで1回だけやり直す
  - 両方式のキャッシュは現在の保存先に残す。切替で移行・削除・二重書込みは行わず、選択した方式の有効なキャッシュを再利用する。必要なfamilyは元履歴から構築する。ユーザーmetadataとHandoffの保存方式は従来どおりとする
  - producer/codec/validatorの依存graphから自動生成する `storageContractFingerprint` を両方式のcontextへ含める。構造・意味が合わない生成cacheは再構築し、開発中の構造変更ごとに内部番号を上げない。計算版の過去更新記録とは区別する
  - 公開中・利用中のcontextとstagingを保護し、失効した作業・未参照本文・FTSを小さなbatchで回収する。WALは物理file長ではなく未checkpoint量で制御する。DB/WAL/SHMを開いたまま削除・置換しない
  - cache writerはNORMAL同期を維持し、自動checkpointを64MiB相当にまとめる。対応SQLiteでは通常のWAL観測にNOOPを使い、書込みを進めるPASSIVEと分離する。書き込み前と保守時の観測は、一時的な測定競合から未checkpoint量の128/64MiB判定と排出終了まで、同じ上限付きの待機処理を共有する。失敗後の次の書き込み準備では再測定する。検索の切り替えでは古い検索だけが待機から抜ける。対応済み旧backportではPASSIVEの観測を使う。元履歴DBの接続設定は変更しない
  - stageは最大4MiB/256件の同期ACK付きbatchで送り、WAL観測は4batchごと（入力約16MiB）に行う。metadataは別にUTF-8 1MiBをHost/Workerで検証し、読取projectionより大きい値を公開しない。GCは複数の孤立本文をdocument/chunk/contentそれぞれ合計256件以内で回収する
  - 設定画面のMaintenanceに、使用方式と固定fallback理由を読取専用で表示する。容量集計にはDB/WAL/SHMも含め、旧データ削除ではこれらを保持する
- 履歴キャッシュ:
  - 保存先: 共通SQLiteのhistory family。従来方式では `globalStorageUri/cache.v9.json`
  - 用途: 一覧表示用の要約キャッシュ
  - 通常起動時は、有効な cache context であれば filesystem scan / stat を待たずに cache から `HistoryIndex` を即時表示し、その後 background refresh で最新状態へ更新する
  - `cache.v9.json` が破損して JSON parse error になった場合は、破損内容を退避せず削除し、通常の refresh で再生成する
  - セッションファイル処理は上限付き並列で行う（無制限 `Promise.all` は使わない）
  - 再利用条件:
    - `sessionsRoot`
    - `codexArchivedSessionsRoot`
    - `claudeSessionsRoot`
    - 有効ソース設定
    - `preview.maxMessages`
    - 日付時刻設定キー
    - `storageContractFingerprint`
    - 各ファイルの `mtime` / `size`
- Codex タイトルキャッシュ:
  - 保存先: `globalStorageUri/codex-title-cache.v1.json`
  - 用途: `session_index.jsonl` から消えた古いタイトルも引き続き表示できるようにする
  - 対象: `history.titleSource = nativeWhenAvailable` で利用する Codex のネイティブタイトル
- カスタムタイトル:
  - 保存先: VS Code `globalState`
  - 用途: 本家履歴ファイルを変更せず、この拡張機能内だけで表示タイトルを上書きする
  - 保存キーは可能な限り `source:id:<sessionId>` を使い、ID がない場合のみ `source:path:<fsPath>` にフォールバックする
  - 最大 120 文字を超える入力はエラーにする
- プロジェクト別名:
  - 保存先: VS Code `globalState`
  - 用途: 本家履歴ファイルを変更せず、この拡張機能内だけでプロジェクト (`cwd`) の表示名を上書きする
  - 保存キーは `normalizeProjectKey(cwd)` の結果を使い、Codex / Claude Code で同じ CWD は同じ別名を共有する
  - CWD が空、または `CWD なし` の疑似プロジェクトには別名を保存しない
  - 最大 120 文字を超える入力はエラーにし、空入力または自動プロジェクト表示名と同じ入力は別名消去として扱う
- 検索インデックス:
  - 保存先: 共通SQLiteのsearch family。従来方式では `globalStorageUri/search-index.v3.jsonl`
  - 内部 file version: 3.4節のSearch index版を参照（保存形式番号1とは独立）
  - 用途: 繰り返し検索を高速化する増分インデックス
  - 認識済み形式の `search-index.v3.jsonl` で、UTF-8復号後のJSON構文破損、または必須レコード欠落によるEOFを検出した場合は、`parseError` として破損内容を退避せず削除し、次回検索時に再構築する。不正UTF-8（文字途中の切断を含む）は `readError` として削除しない
  - 現在の履歴インデックスに存在しない孤立エントリは `ensureUpToDate()` で削除する
  - 再利用条件:
    - `sessionsRoot`
    - `codexArchivedSessionsRoot`
    - `claudeSessionsRoot`
    - 有効ソース設定
    - `search.indexToolContent`
    - `storageContractFingerprint`。SQLiteではfolding runtime・SQLite version/source IDも照合する
    - 各ファイルの `mtime` / `size`
  - `search.indexToolContent`:
    - `conversationOnly`: メッセージ本文とタイトル / 注釈だけを保存する
    - `toolCalls`: メッセージ本文に加えてツール名 / 引数を保存する
    - `toolCallsAndOutputs`: メッセージ本文、ツール名 / 引数、ツール出力を保存する（互換性維持の既定値）
  - Codex の `custom_tool_call` は `toolCalls` / `toolCallsAndOutputs` のとき、tool 名、action、command、files、paths などの軽量メタだけを保存する
  - `custom_tool_call` の patch / diff 本文、巨大 JSON、base64 / data URI、secret / token / password 系キーの値は保存しない
  - Codex の `custom_tool_call_output` は `toolCallsAndOutputs` のときだけ、取得できる場合に status / exitCode / durationMs / success / error などの短い実行メタと画像添付 metadata だけを保存する。`input_text` の stdout / stderr / diff 全文は保存しない
  - Codex の完了済み非同期質問は assistant message として1回だけ保存し、対応する `request_user_input_async` / `new_context` の制御callとoutputは保存しない
  - ファイル履歴向けの `fileChangeHints` は関連セッションの優先付け補助として使う。最終的な diff 抽出結果の正しさは元のセッション JSONL の再解析で担保する
  - セッションの attachment metadata は label、path、MIME type、file kind を検索対象に含める
  - Claude Code text document の text は上限内だけ検索対象にし、PDF / Office / binary / base64 document の本文は検索対象にしない
  - Codex file reference は履歴に保存された label / path だけを検索対象にし、参照先ファイルは読み込まない
  - 従来方式は行単位JSONL、SQLite方式は可逆なUTF-16本文chunkをJSON文字列として保存する。DBからのJSONはUTF-8不正byteを黙って置換せず拒否する
  - SQLiteでは論理メッセージとimmutableな本文・FTSを分離する。変更entryを元履歴から正規化した後、同context・同source identity・同ordinalで本文digest等が一致する場合は本文を再保存せず、新metadataから共有する。共有時の索引属性は保存済み本文を照合したWorkerが継承し、Hostは同じ計画を再生成しない。forceRebuildは共有の最適化を使わない。未完本文だけが作成元entryから書込可能で、完了時に所有参照を解除し、最後の論理参照がなくなった本文だけを回収する
  - 検索本文はWorkerで検証・JSON復号した限定長chunkを順次返す。Hostでも型・件数・長さ・ordinal・総unitsを検証し、全本文を再度JSON化してサイズ計算しない。通常metadata/valueの境界検証とReaderのscope・寿命管理は維持する
  - 検索の本文chunkはUTF-8 JSONをBLOBへ保存し、1KiB以上かつ10%以上縮む場合だけWorkerの標準zlib level1で圧縮する。codec/物理byte数、展開出力上限、checksum、全入力消費、UTF-8/JSON/総unitsを検証し、失敗は既存のcache降格で扱う。本文digestは展開後のcode unitsを対象とし、元履歴やユーザーmetadataを圧縮・変更しない
  - Worker入力が非canonicalなJSONでも、生のlone surrogateを必要時に再JSON符号化してcode unitsを保つ。metadataとpathのJSONも同じ目的で安全化し、物理byte上限を満たさない値は拒否する
- Session Analysis Index:
  - 保存先: 共通SQLiteのanalysis family。従来方式では `globalStorageUri/session-analysis-index.v1.json`
  - 用途: History Insights の統計と Claude Code Branch Navigation の構造化 occurrence を共用する差分解析キャッシュ。履歴キャッシュや検索インデックスの代替にはしない
  - History Insights、Claude Code Branch Navigation、または `Rebuild Cache` を要求したときだけ lazy load / lazy build し、拡張機能の起動や通常の History / Search 表示を待たせない
  - セッションごとの `cacheKey`、source、`mtime`、`size`、parser version と、sessions root / 有効ソースを含む cache context を検証し、変更された entry だけを再解析する
  - SQLiteでは要求されたentry本文だけを読み、処理固有のprepared世代を保存まで保持する。未ロードのactive entryを差分保存で維持し、既存の200,000 entry保持上限はmetadataから同じ順序で選択する
  - 現行source parser versionはCodex `19` / Claude Code `20`とする。音声参照の誤画像分類修正前のCodex18以下／Claude19以下のentryは既存version検証で再計算する。以下は過去更新時の対応記録である。圧縮保全参照・自動終了分類に未対応のClaude version 18以下のentryは再解析し、有効なCodex entryは保持する。Claudeの編集結果とBash差分を反映しないversion 12 entryは再解析する。ツール名別利用回数を持たないversion 7 entry、Codex standalone response itemをツール集計しないversion 8 entry、論理`history_base`履歴を解析しないCodex version 9 entry、Codex `item_completed` / `FileChange`をfile change統計へ含めないversion 10 entry、同一ターン・同一対象パスのCodex変更を集約しないversion 11 entry、Codexの非同期質問・durable token usage・cache-write tokenを解釈しないversion 12 entry、Claude pasted / truncated inputのclean message投影前に生成したClaude version 8 entry、本文保持専用照合の修正前に生成したClaude version 9 entry、端末出力を通常userとして集計していたClaude version 10 entryは再解析する
  - 既存 Chat model builder と同じ抽出結果を使って message index、turn、usage、file change、ツール名別呼び出し回数を集計し、解析側で独自の message index を採番しない
  - 同一セッションの重複解析を共有し、全体の更新、保存、clear は直列化する。進捗通知とキャンセルに対応する
  - 破損 JSON は削除して次回要求時に再生成し、権限エラーなどの read error では既存ファイルを削除しない
  - 通常の lazy 解析は cache 保存失敗時も process-local の解析結果を利用できる best-effort とし、History Insights / Claude Code Branch Navigation の可用性を維持する
  - `Rebuild Cache` からの手動再作成は `rebuildAll()` の strict 経路を使う。従来方式の既存 index 削除ではFileNotFoundだけを無視する。SQLiteでは旧世代を新世代のpublish成功まで維持し、旧JSONは削除しない。権限 / lock / I/O errorと保存失敗は伝播し、新しいprocess-local cacheを公開しない
  - 256 MiB を超えるセッションは `unsupported`、壊れた JSONL 行や解析上限超過は `partial` として保持し、取得不能と確定値を区別する
  - Claude Code の構造化 graph record は 1 セッション 100,000 件を上限とし、上限へ到達した後に追加 record があった場合だけ `partial` とする
- JSON 永続化:
  - JSON 読み込み失敗は `missing` / `parseError` / `readError` に分け、parse error だけを再生成可能な破損ファイルとして削除する
  - 権限エラーや provider unavailable などの read error では既存ファイルを削除しない
  - JSON 書き込みは同一ディレクトリの一時ファイルへ書いた後に rename する。rename に失敗した場合は commit guard を再確認してから従来互換の直接書き込みへフォールバックし、その成否にかかわらず一時ファイルを best-effort で削除する
  - 診断ログには reason や削除成否だけを出し、JSON 本文やセッションパスは出さない
- Handoff 生成ファイル:
  - 保存先: `globalStorageUri/handoffs/<source>/<source-root-relative-path-with-final-stem>/`
  - 例: Claude Code の `~/.claude/projects/<project>/<session>.jsonl` は `handoffs/claude/<project>/<session>/handoff.md` に対応する
  - 通常は 1 つの元セッションに 1 つの Handoff ディレクトリを対応させる。Codexで回答の表示制約を反映する前のファイルがある場合は、兄弟ディレクトリに保護済みファイルを作成する。Antigravity向けの作成、再利用、宛先更新、コピーも、同じ選定結果と検証を使う
  - ソースルートからの相対化ができない場合は `handoffs/<source>/by-hash/<hash>/` にフォールバックする
  - `handoff.md` と生成メタデータを同じディレクトリへ保存する
  - 自動整理では 30 日超または 100 ディレクトリ超の古い Handoff ディレクトリを削除対象にする
- `Rebuild Cache`:
  - 実行前に確認ダイアログを出す
  - 確認ダイアログの承認直後に設定と日時条件を固定し、その条件で履歴キャッシュ、検索インデックス、Session Analysis Index を順番に強制再作成する。途中の History refresh、Auto Refresh、filter / scope、関連設定、index generation の変更は中断条件にせず、進捗通知からの明示キャンセルだけを中断条件にする
  - 履歴の強制再作成直後に固定した同一の readonly session inventory を検索と分析へ渡す。開始設定が途中で current ではなくなった場合も detached snapshot として後続段階を完走し、新しい設定の live History Index は上書きしない
  - 検索インデックスは専用 working state と明示キャンセルだけを確認する commit guard を使い、保存成功後にだけ disk / process-local index を一括更新する。保存前のキャンセルや保存失敗では直前の index を維持し、保存成功後のキャンセルでは完成済み検索インデックスを維持したまま後続段階へ進まない
  - 進捗表示とキャンセルに対応する。従来方式はSession Analysis Index削除前のキャンセルで旧結果を維持し、削除後のキャンセルでは不完全なindexを保存しない。SQLiteはpublish前の失敗・キャンセルで旧世代を維持する
  - Session Analysis Index の削除または保存に失敗した場合は再作成全体を失敗として通知し、成功通知を出さない
  - 履歴 snapshot が current として採用されている場合だけ live History UI を更新し、既存検索結果の clear を要求する。検索実行中に発生した clear 要求は旧表示結果だけを対象とし、実行中検索が新しい結果を公開した場合はその結果を消さない。再作成全体が成功し、同じ snapshot が引き続き current の場合だけ、開いている History Insights と Branch Navigation を更新する
- `Rebuild Search Index`:
  - 検索インデックスだけを強制再作成する
  - 開始時に互換性のある current History snapshot がなければ、その時点で捕捉した History refresh queue を一度だけ待つ。待機後も開始設定と互換な snapshot を取得できなければ失敗とし、後発の queue や別設定の snapshot へ切り替えない
  - snapshot を取得した後は readonly session inventory と設定を処理終了まで固定する。待機中または再作成中の History refresh、Auto Refresh、filter / scope、関連設定、index generation の変更では取り直しや中断を行わず、進捗通知からの明示キャンセルだけを中断条件にする。対象 session が 0 件でも空 index を保存する
  - `Rebuild Cache` と単独の `Rebuild Search Index` は共通 maintenance queue で投入順に直列化し、全キャッシュ再作成の段階間を単独再作成が追い越さない
  - `search.indexToolContent` 変更時は通知から再作成を実行できる
- `Delete`:
  - Codex の公式 App Server に完全削除を委ねる
  - 確認ダイアログに削除範囲、復元できないこと、必要な履歴を先に「元データ」でエクスポートする手順を表示する
- `Undo Last Action`:
  - メモリ上の Undo スタックは直近 20 件を上限とする
  - 公式削除で元履歴の不在を確認すると、通常の取り消しコマンドは削除前に登録済みの操作まで遡らず、完全削除は取り消せないと案内する。通知のボタンでは、通知自身が指す最上位の操作の残存対象を取り消せる
  - 履歴行からのタグ・メモ編集の取り消しは、確認済みの移動先を含めて対象の実体と現在値を照合する。別ウィンドウで削除された行の注釈がまだ反映待ちの場合は、全件保存で古い注釈を再登録することを避けるため、書き込みを見送る
  - 上限超過で破棄された Undo アクションは cleanup hook を実行する
- `Delete Handoff Files`:
  - `globalStorageUri/handoffs` 配下の Handoff 生成ファイルを手動削除する
  - 実行前に Handoff 件数と容量を確認ダイアログで表示する
- `旧データを削除する`:
  - 設定画面のメンテナンスで、確認できる旧データがあるときだけ表示する。旧コマンド ID は互換用に同じ確認画面を開く
  - `deleted` と `undo-delete` に残った旧退避ファイルを確認後に個別に削除する
  - あわせて旧世代の `cache.v*.json` / `search-index.v*.json` / `search-index.v*.jsonl` / `session-analysis-index.v*.json` と、1 時間以上古い JSON 一時ファイル・検索専用 JSONL 一時ファイルも削除する。ただし現在の `cache.v9.json` / `search-index.v3.jsonl` / `session-analysis-index.v1.json` は削除しない
  - SQLite cache DBとWAL/SHMは削除しない。DB内の失効した生成cacheは接続を所有するWorkerが保守する
  - ダイアログに旧退避ファイルとキャッシュ・一時ファイルの件数を表示する。Status の「旧退避ファイル数」は退避ファイルの件数を示す
- 自動削除:
  - キャッシュの再作成と旧データの削除は個別のユーザー操作に委ねる
  - Handoff 生成ファイルは作成時に古い世代だけを整理し、全削除はユーザー操作 (`Delete Handoff Files`) に委ねる

### 3.5 自動更新

- 履歴の自動更新設定は既定では無効 (`codexHistoryViewer.autoRefresh.enabled = false`)
- `codexHistoryViewer.autoRefresh.whenUnfocused` は既定で `false`。履歴の自動更新が有効な場合に、非フォーカス中も履歴一覧と自動更新オンのセッションタブを更新できる。設定画面では「履歴一覧 > 自動更新」に表示し、リソース使用への影響を示す
- 有効時は Codex / Claude Code の履歴 `.jsonl` を監視する
- Codex source と Codex archived sessions が有効な場合は archived root も監視対象に含める
- 変更イベントは `autoRefresh.debounceMs` でまとめ、`autoRefresh.minIntervalMs` より短い間隔では refresh しない
- 非フォーカス時の更新設定を切り替えても、同じ監視対象への実行中の更新は、成功時の完了時刻と失敗時の保留を維持する。親設定が無効になった場合、監視対象が変わった場合、サービスを破棄した場合は、古い完了結果で時刻やキューを更新しない
- 自動更新オンの開いているセッションは、既存の polling 間隔を変えずに、重複除去した対象ごとに1回の `stat` から `{mtimeMs, size}` を比較する。size の増減、または1msを超える mtime の増減を変更として扱う
- watcher / polling の変更受付時刻を process-local に保持し、debounce の quiet deadline に使う。固定・未来・欠損 mtime を debounce clock には使わない
- 実際の refresh 実行条件:
  - History view が表示中、または自動更新オンのセッションタブが開いている
  - VS Code ウィンドウがフォーカス中、または `autoRefresh.whenUnfocused` が有効
- 自動更新オンのセッションタブは、エディタ上で裏タブになっていても更新対象にする
- 非フォーカス中の更新が無効なときや更新対象がない間の変更は保留する。フォーカスの復帰、設定の有効化、対象の表示により実行条件が揃ったとき、保留中の変更をまとめて更新する
- セッションビュー側も同じフォーカス条件を使う。準備前、可視レイアウトの確定前、モデル配信中は従来の保留経路を使い、表示位置保持と最新追従を維持する
- セッションビューのヘッダーにある自動更新ボタンは、履歴の自動更新設定が有効なときだけ表示する
- セッションタブの自動更新モードは `off` / `preserve` / `follow` を持つ
- 新規セッションタブ、または再利用タブで別セッションへ切り替わったタブは `off` から開始する
- 同じセッションの既存タブを再表示する場合は、そのタブの自動更新モードを維持する
- `preserve` は現在の表示位置と UI 状態を維持して再読み込みする
- `follow` は UI 状態を維持し、`liveRunningTurnId` / `latestTurnId` がある場合はその turn 内の live running marker、completed end marker、最後の意味ある表示カードの順にスクロール対象を選ぶ。末尾が patch group の場合は、同じ turn 内の直前の非 patch group 表示カードを優先する
- 同一sessionの自動更新中は検証済みの再開ボタンを非表示・無効化せず、Host側の押下時再検証を維持したまま操作可能にする。別sessionまたはidentity変更では旧ボタンを維持しない
- Hostはannotation、bookmark、session location、live running状態を反映した最終表示モデルのSHA-256 fingerprintを`sessionData`へ付加する。Webviewがready handshakeでmodel再利用protocol version 1を明示し、同じfingerprintを正常配送済みの自動更新では、モデル本体を再転送せず現在のWebviewモデルを再利用する。Webviewはcurrent fingerprintを再検証し、不一致・欠損時は再利用flagなしのreloadを1回要求して完全配送へ回復する。モデルfingerprintとi18n、日時、表示mode等から作る描画keyが最後の正常描画と一致する場合、既存timeline DOMを維持してfull renderを省略する。capability未対応、fingerprint欠損・不正・計算失敗、手動再読み込み、初回表示、session切替、branch transition、描画条件変更では従来の完全モデル配送とfull renderへ縮退する
- 無変更renderを省略した場合も、再開ボタン、ピン留め、session info、自動更新状態、検索候補、`preserve`の位置復元、`follow`の最新位置移動に必要な内部状態は更新する。表示内容が同じtoolbar、annotation header、metadataのDOMは維持し、session infoのcopy / reveal actionは押下時に最新revisionを参照する。Branch Navigation / Agent Runsの同値再通知を含め、toolbarのicon、label、件数badge、検索role filterは表示値が同じなら子DOMを置換しない。同じfingerprintを正常配送済みの自動更新では`sessionData`後のBranch Navigation / Agent Runs再通知を重複実行しない。表示値が変わった領域だけを更新し、page search revision、temporary expansion、既存card DOMは変更しない
- Codexの指示編集によって同一会話の記録先JSONLが変わっても、自動更新・手動再読み込みは現在表示している物理ファイルを維持する。History確定後、同じ会話ID・保存root・archive状態で、`history_base`の祖先共有または3.0.2の自己完結編集として新代表を確認できた場合に、スクロール領域の外へ案内と「メイン履歴へ」ボタンを表示する。旧版の再開ボタンも「メイン履歴へ」に置き換え、再開方法メニューを非表示にする。押下は本拡張内の履歴切替だけを行い、Codex拡張・CLIを起動しない。メインを表示した後に通常の再開操作へ戻る。中断後と回答完了後の編集を同じ規則で扱う
- 記録先の切替はボタンの明示操作で行う。Webviewからパスを受け取らず、候補トークン・session info revision・現在indexを再検証し、新モデルの準備完了後にstateと監視先を更新する。失敗・古い要求では元の表示を維持する。`preserve`は可能な範囲でスクロール位置を復元し、`follow`は末尾へ移動する。編集前の選択・一時展開を編集後の同じ番号へ持ち越さない
- 旧JSONLがHistoryの代表索引から外れても、検証済み`historySources`から関係・操作用metadataを取得し、Branch Navigation / Agent Runsのアイコンを維持する。Pin・非表示・カスタムタイトルは既存の会話identity／IDを共有する。旧ファイルが残っている記録先変更はファイル移動として通知しない
- 旧履歴の注釈・タグ操作は検証済みの表示中パスから物理履歴を解決し、カスタムタイトル操作はその履歴と同じ会話の代表を対象にする。明示パスが不正・不明、またはidentityが不一致なら別エディターやTree選択へ処理を移さない。引数なしのタイトル操作だけはアクティブなMarkdown履歴を参照できる。汎用の再開・削除用resolverへ旧履歴の解決を広げない
- 同一IDの編集はメイン履歴の更新として扱い、別IDのForkとは区別する。Historyの代表選択は検証済みの編集子孫を祖先より優先し、同じ祖先からの再編集は物理rolloutの作成順（UUID v7の時刻、ファイル名の時刻、metadata時刻）を優先する。旧版への遅い追記でメインを戻さない。検索・履歴インサイト・AI編集履歴は代表のみを対象にし、`historySources`は共通prefixの読取に使用する。開いているInsights／AI編集履歴はメイン変更時に旧モデル・候補・ページ送り待ち・操作対象を破棄して再読込し、旧世代の遅い結果を公開しない。Insightsでユーザーが中止した解析は自動再開しない
- AI編集履歴は候補を絞り込んだ後も検索開始時の代表セッション全体を`sessionSnapshot`に保持する。当初0件だった会話から編集後に初めて対象ファイルへの変更が生じた場合も、メイン変更時の再検索対象とする。通常の追記や無関係なindex更新だけではこの再検索を起こさない
- `CodexRolloutMetadataInheritance`は完全なHistory indexの確定後、ピン留めや画面切替と独立して旧版の注釈・タグを新メインへコピーする。新側に注釈レコードがあれば空メモも含めてそのメモを優先し、レコードがない場合だけ旧側のメモを採用する。タグはstoreと共通の正規化・重複除去・件数上限で統合する。正規化後のメモ・タグが同じなら更新日時・store書き込み・変更通知・`changed`を更新せず、継承済みの記録だけ進める。しおりと保存位置は検証済みlogical history planの共通物理prefixに属し、旧・新のモデルでも同じ対象と確認できるものだけをコピーする。編集対象以降、曖昧な対象、欠落・不正な境界、別会話・保存root・archiveは除外する。元の情報は各storeの既存保持上限の範囲で残す。プロジェクト別名・関連付け・検索履歴は既存のプロジェクトキー、再開方法・Mermaid等は既存の全体設定を維持する。派生キャッシュやHandoff内容をコピーしない。自己完結編集の共通物理prefixは空のため、旧メッセージに属するしおり・保存位置をコピーしない。先頭位置0は維持できる
- 継承済みのメインを会話・保存領域ごとにglobalStateの`codexHistoryViewer.codexRolloutInheritance.v1`へhashで記録する。更新・再起動で再継承せず、次回編集でも前回処理したメインより古い版から削除済み情報を復活させない。記録先の履歴が削除されて見つからない場合、その回は旧版から何もコピーせず、検証できた現在のメインを新しい継承基準として記録する。次回編集はそこから継承を再開し、それ以前の版は参照しない。残っている履歴が自己完結したメイン1件だけでも同じ規則とし、現在のlogical history planが不完全・古い場合や保存失敗時は基準を進めず再試行する。基準の更新にも通常の再検証・直列化・rollbackを適用する。旧版への後からの編集は継続同期しない。モデル構築は未処理の編集に継承候補のしおり／保存位置がある場合だけ実施し、通常更新や注釈だけのコピーでは追加構築しない。同じcwdの共通prefixモデルは再利用する
- 継承前にindex・参照ファイル・元metadataを再検証し、変化した場合は再試行する。保存は既存metadata coordinatorで直列化し、失敗や保存途中のindex変更では補償rollbackを試み、rollback失敗も通知する。準備中に新側で編集・削除されたmetadataはユーザー操作を優先する。保存位置storeもcoordinatorに参加し、永続化の成功後にメモリ状態を公開する。History／Pinned／Searchのタグ絞り込み件数は旧版を重複計上せず、全体タグ管理は旧版の保存データも引き続き対象にする
- 自動更新では Search 結果を消さない
- 自動更新では検索インデックス再構築を行わない

### 3.6 セッションタイムライン / 添付 / 画像

- Session Viewer は、現行セッションで回答待ちを確認した質問カードに色と「回答待ち」を表示する。質問の内容は既存の履歴や新しい仮カードのプレーンテキストとして描画する。通常の履歴、検索、ブックマークには臨時の表示状態を保存しない。
- Codex の中断では、構造化された終了イベントと、履歴本文が中断として認識するユーザー入力形式のマーカーで回答待ちを解除する。
- Codex のイベント種別が文字列でない行は質問判定で読み飛ばし、後続の本文を表示する。「末尾へ」と最新カードで開く設定では、仮質問カードが最後に表示されていれば、そのカードまで移動する。
- Claude Code と Antigravity の追従表示では、質問と実行中の行が表示領域に収まる場合に実行中の行までスクロールする。収まらない場合は質問の先頭を表示する。

- セッションタイムラインでは Codex / Claude Code のメッセージ内に含まれる添付 / ファイル参照を `attachments` に統合して扱う
- `ChatMessageItem.images` は Chat model の出力としては使わず、画像も `attachments` の `type: "image"` として扱う
- セッションタイムラインでは Codex / Claude Code のメッセージ内に含まれる対応画像をサムネイル表示する
- 対応形式:
  - `image/png`
  - `image/jpeg`
  - `image/gif`
  - `image/webp`
- 対応入力:
  - base64 / data URI 形式の画像データ
  - セッションの CWD から解決できるローカル画像ファイル
- `<image></image>` のような画像プレースホルダーだけが残る場合は、本文からプレースホルダーを除去し、表示不能状態の画像カードを表示する
- remote-only / API 参照のみ / 未対応形式 / 欠損ファイル / サイズ超過 / 設定無効の場合は、画像カードに理由を表示する
- 対応画像の実データは初回描画では Webview に送らず、表示範囲に入ったサムネイルやプレビュー要求時にオンデマンドで読み込む
- `images.maxSizeMB` はプレビュー表示と保存のために読み込む画像サイズ上限として扱う
- `images.thumbnailSize` はセッションタイムライン内のサムネイルサイズだけを切り替える
- Claude Code の `type: "document"` は document card として表示する
  - PDF は PDF document card として表示し、初期 Webview model へ base64 payload を渡さない
  - text document は text document card として表示し、プレビュー表示には上限内の抜粋だけを使う
  - unknown document は generic document card として表示する
- 標準配置 `<configRoot>/projects/<project>/<session>.jsonl` の Claude Code user message は、同じ config root の `history.jsonl` にある `sessionId` / project / timestamp / 展開本文が一意に一致する場合だけ、`[Pasted text #N ...]` と `[...Truncated text #N ...]` を text document card へ変換する
- Claude Code の paste-cache は `contentHash` が SHA-256 先頭16桁形式、`paste-cache/<hash>.txt` が非 symlink の通常file、size上限内、実content hash一致の場合だけ読む。cacheが失効していてもprimary JSONLの前後境界から本文を一意に復元できる場合は利用し、曖昧なら展開済みprimary textを残す
- Claude Code の `[Image #N]` はprompt-historyまたはboundedな`imagePasteIds`の根拠がある場合だけ対応image cardへ変換する。通常本文の同名literal、未確認のAudio placeholder、補助ファイルがない履歴では推測でカード化しない
- Claude prompt-historyのsession ID / project / timestamp不一致でstrict card化候補から外れた場合は、recordまたはprimary filenameのsession IDに加えてprojectか5分window内timestampが一致し、inlineまたはhash検証済みの全paste内容からprimary本文と完全一致する未使用候補が1件だけある場合に限り、card化しない`preserveSessionText`状態にする。この状態は全consumerのcontrol判定とinline attachment抽出を止めてprimary本文を保持する。候補なし、9件以上、複数一致、cache欠損時は通常抽出を維持する
- Claude pasted/truncated resolver は Chat、履歴preview、Search、Markdown transcript、Resume、Handoff、Session Analysisのraw graph照合で共有し、File AI Change Historyでも外側control判定に同じclean displayを使う。Searchだけは既存text-document上限までpayloadを索引し、その他の派生出力はattachment summaryまたはclean message textを使う
- Claude Code の `<ide_opened_file>` / `<ide_selection>` は本文から除去し、file reference / selection reference card として表示する
- Claude Code の `<task-notification>` は user message の通常本文ではなく task notification attachment として扱う。`summary` / `result` / `usage` はカード、検索、Markdown transcript、Resume / Handoff の用途別 policy に従って使い、`taskId` / `toolUseId` / `outputFile` / system preamble / 定型 `note` は通常表示や Webview model へ出さない
- Claude Codeの`isMeta === true`かつ`origin.kind === "peer"`、または`origin.kind === "task-notification"`かつ`origin.subkind === "peer-send-message"`のmaterialized user recordは、利用者入力ではなくクロスセッション受信として扱う。検証済み`origin.body`またはwrapper本文だけを専用timeline cardへ表示し、session preview、Resume、Handoff、Session Analysisのhuman candidateから除外する。malformedな分類済みrecordを通常user messageへ戻さない
- Claude Codeのmaterialized user recordで`isMeta === true`、`origin.kind === "task-notification"`、`origin.producer === "session-task"`が一致するものは内部タスク通知カードにする。peer / coordinatorの分類を優先し、通常user件数、preview、横断検索、Resume / Handoff候補から除外する。messageIndexを維持し、Markdownには通知として残す。型が不正な本文もuserへ戻さず、64,000文字までの診断表示を折りたたむ。本文はplain textとして表示し、パスやHTMLを実行しない
- Claude Codeのmaterialized user recordで`isMeta === true`、originなし、text-onlyの完全な単独`<system-reminder>` wrapperを持つものは「内部リマインダー」カードにする。子のSubagentHandback案内もこの分類を使う。検証済みwrapperだけを外し、本文を最大64,000文字のplain textで保持する。入力上限は1Mi文字／128 text block。通常userの引用、余剰自然文、入れ子・破損wrapper、未知origin、画像やtool結果との混在は再分類しない。messageIndexとMarkdown出力を保持し、通常user件数、preview、検索、Resume / Handoff、Branchの人間発言候補から除外する。旧分類はHistory summary algorithm `27`、Search file version `30`、Claude Analysis parser `16`で再計算する
- Claude Code の assistant message に raw text として残る `<invoke name="...">` は tool invocation attachment として扱う。Markdown の fenced code / inline code / blockquote 内に引用された `<invoke>` は抽出せず、壊れた block や境界が曖昧な block は raw text として残す
- `<task-notification>` / `<invoke>` の共通 scanner は open / close 候補を tag 種別ごとに一度だけ列挙し、close 欠落や malformed open が大量にある履歴でも open ごとに EOF まで再走査しない
- Claude Codeの既知の再送メタデータ `api-request` / `api-request-blob` / `api-request-shape` は、共通の型判定で通常発言・ツールから除外する。Chatのusage・turn・遅延差分詳細とAnalysisのGraphも、状態更新前に同じ判定を使う。未知recordや未知queue-operationの従来fallback、raw activity観測と物理ordinalは維持する。
- 再送メタデータ除外のためSummary algorithmは `29`、Search file versionは `35`、Claude Analysis parserは `18`へ更新した。現行値は3.4節の表を参照する。元履歴のmtime／sizeが同じでも旧結果を再計算する。ファイル名・外側schema・Codex parser `18`・Fork algorithm `6`・保存済み注釈は変更しない。
- Claude Code の `queue-operation` や来歴不明の `queued_command` はカード化しない。配信済み `attachment.type = "queued_command"` で `commandMode = "task-notification"`、`origin.kind = "task-notification"`、`origin.producer = "session-task"` が一致する場合だけ、`attachment.prompt` を Webview の内部通知カードにする。peer-send-message、明示的な非meta・humanTurn・転送データは除外し、`rendered` 等は取り込まない。既存の通知詳細表示と本文上限を使用する
- queued 内部通知は通常メッセージ番号を消費せず、opaque な `notificationId` で表示状態を保持する。source UUID または delivery ID が一致する配信を統合し、同じ source UUID の materialized user record が前後いずれに存在しても queued 側を表示しない。本文や task-id の一致だけでは統合しない。既存メッセージ番号・しおり・ターン・usage・非UI出力は維持する
- `notificationId` 付きの queued 内部通知は、しおりキーに使う旧互換インデックスからも除外する。従来の materialized 通知は旧順序に含め、通知の出現・重複排除によって後続項目のしおりキーを変えない。
- Codex の旧 `# Files mentioned by the user:` と現行 `# Files pasted by the user:` block は、message 先頭または IDE context 後ろの本文途中から file reference card に変換し、raw block と `## My request for Codex:` / `## My request:` ヘッダーは除去して前置 context と依頼本文を残す
- 現行 pasted 形式のlabelはJSON stringとしてdecodeし、label内の`: `とWindows drive prefixを混同しないようpath側から区切る。旧形式と現行形式が連続する場合は出現順に統合し、複数のrequest headerがある場合は本家と同様に最後のheaderより後ろを依頼本文とする
- 本家が入力欄の空時にpasted blockへ付与する`Pasted text contains the user's request.`は、pasted file行の後ろかつrequest headerの直前に完全一致する場合だけprotocol metadataとして除去する。request本文が空でもattachmentだけのuser messageとして残し、参照先ファイル本文は読み込まない
- Chat modelの`text` / `requestText`と履歴previewは共通extractorのclean textを使う。pasted request固定文と空のrequest headerだけを持つmessageでは`text` / `requestText`を空にしてfile reference cardだけを表示し、履歴previewにはraw protocolではなくfile reference summaryを残す。attachment summaryだけをResumeのtask title候補にはしない
- Codex のrequest headerがないvariantは、安全にfile blockと本文の境界を判定できる場合だけ分離する。不正なlabel、相対path、制御文字、上限超過、空blockがある場合は部分採用せずraw本文を保持する
- Codex file reference は参照先ファイルを自動で読まず、履歴に保存された label / path / line 情報だけを表示する
- Word / Excel / PowerPoint / PDF / zip / 任意拡張子は file reference として扱い、内容 preview はしない
- document / file reference / selection card は、file kind badge、ファイル名、必要な action icon を中心にした compact card とする
- path / MIME type / byte size は本文上に常時表示せず、card / badge / ファイル名の tooltip で確認できるようにする
- file kind ごとに badge icon / accent を変える。PDF / Word / Excel / PowerPoint / Text / Code / Archive / Image reference / Selection / Generic file を区別する
- Code / Image reference の badge text は generic `File` に落とさず、専用の l10n label で表示する
- text document preview は本文中の大きな `<details>` として常時表示せず、保存ボタン左の preview action icon で開閉する
- preview を開いた場合は同じ card 内の下段に full-width panel として展開する
- embedded document の Save As は Webview から `saveAttachment` message を送り、extension host 側の payload store から保存する
- local file reference の Open は Webview から `openAttachment` message を送り、extension host 側で VS Code API 経由で開く。shell command は使わない
- Windowsで通常のbase directory候補がすべて失敗したClaude Code相対linkは、標準Claude session callerに限り、先頭`..`を除いたdrive-root相対候補が現在の`os.tmpdir()/claude`配下にあり、`lstat`で非symlinkの通常file、`realpath`後も同じ境界内と確認できる場合だけ補完する。一般の別drive相対path、Temp外、directory、missing fileは探索・補完しない
- 本文が空で添付だけの user message も、詳細非表示時に context / empty message と誤判定せず表示する
- `attachments` は抽出時点から履歴 content の出現順を保つ。Webview 側でも kind 別に並べ替えず、連続する画像だけを image group としてまとめる
- structured attachment の抽出は source offset で merge し、Claude Code IDE reference、task notification、invoke、image placeholder などを種類別に並べ替えない
- Claudeの内部タスク通知と従来の通知添付は、状態・概要・結果に加えて、初期状態が閉じた「通知の詳細」でID、種別、出力ファイル、保存された状態、注記、event、worktreeのパス・ブランチと原文を確認できる。worktreeは直接の子要素だけを解析し、値はリンク化せずテキスト表示する。
- 通知の省略表示は保持上限による欠落を示し、改行の正規化や制御文字の除去だけでは表示しない。内部カードのページ内検索結果は、通知・system reminder・クロスセッションメッセージそれぞれの見出しを使う。
- 詳細の追加は `includeNotificationDetails` を有効にしたセッションWebview経路に限る。既存の通知判定・件数・採番・本文・コピーとSearch / Markdown / Resume / Handoffへの投影を維持する。内部通知では既存bodyを原文として一度だけ使い、複数通知は同じ親カードの中へ最大16件表示する。
- 通知詳細の構造化値は1カード64,000文字、従来添付の原文は最大16候補・合計64,000文字、新規表示テキストは1レコード256,000文字以内とする。重複カードは最初の構造化値を維持し、切り詰め前の原文が異なる候補だけを残す。上限による省略を明示し、サロゲートペアを壊さない。開閉用identityを描画fingerprintから分離し、同じ通知の再描画・言語変更で開閉状態を維持する。ページ内検索による一時展開は手動の開閉と区別する。
- Search / Markdown / Resume / Handoff など画像 payload を読まない経路では、画像実データを読み込まずに MIME type / 推定 label などの軽量 metadata だけを保持する
- `localimage` / `imageassetpointer` など normalize 後の image-like type も attachment-like 判定に含め、main path と patch detail path の messageIndex を揃える
- Claude Code の `type: "document"` は document extractor を優先し、image extractor では処理しない。MIME type 欠落時も document と image の二重 attachment にしない
- `saveImage` / `saveAttachment` は Webview から session `fsPath` を送り、extension host 側で現在の panel state と一致する場合だけ保存する。欠落 / stale request は保存せず、必要に応じて debug log に留める
- サムネイルクリックで Webview 内の画像プレビューモーダルを開く
- 画像プレビューモーダル:
  - 上部ヘッダーに、1 枚の場合も含めてサムネイルを表示する
  - 複数画像はサムネイル、前後ボタン、左右キーで切り替える
  - 先頭 / 末尾を超えて反対側へループしない
  - 画像が多い場合はサムネイル列を横スクロールできる
  - fit 表示 / 原寸表示を切り替えられる
  - 表示中の画像を保存できる
  - `Escape`、閉じるボタン、背景クリックで閉じる
  - 別セッションへ切り替わった場合は閉じる
- セッションビューのスクロール領域は固定ヘッダーの下に分離し、スクロールバーがヘッダー横から始まらないようにする
- セッションビューのヘッダーには、検索ボタンと再読み込みボタンの間に自動更新ボタンを置く
- セッションビューのヘッダーには、ピン留めボタンの右にカスタムタイトルの pencil アイコンを置き、QuickPick から設定 / 消去を選べるようにする。変更後は履歴一覧とタブの表示名を更新し、セッション本文の開閉状態とスクロール位置を保持する
- セッションタイムラインでは、現在のユーザープロンプトを上部に追従表示できる
- assistant 応答に Codex のメモリー引用情報が含まれる場合は、本文末尾ではなく折りたたみ表示として扱う
- Codexの`request_user_input_async`は、完了した`AgentMessage`だけを通常のassistant messageへ1回投影し、Session Viewer、検索、Markdown transcript、Resume、Handoffで共通の会話として扱う。開始eventと制御用function call / outputは表示せず、質問本文の重複、tool件数への混入、通常turnの早期完了を防ぐ
- Codexの単独send_user_message_question_replyはuser messageとして質問・回答へ正規化する。回答カードには、先行する完了済み質問のIDと質問文が一致した場合だけ当時の全選択肢を表示し、回答と一意に完全一致する項目へ「選択済み」を付ける。自由入力、重複選択肢、質問欠落・衝突では選択を推測せず、質問と回答を維持する。複数問の回答も元のuser message 1件のままとし、番号、turn、bookmark、検索jumpを変更しない。
- 質問返信の本文は共通抽出処理で言語非依存の質問・回答へ整形し、preview、Search、Markdown、Resume、Handoff、分析でも内部タグや質問IDを本文へ出さない。表示ラベルだけをWebviewで翻訳し、質問・選択肢・回答はtextContentで描画する。タグを引用した通常文、assistantのコード例、混合content、不正JSON、上限超過は通常本文として維持する。質問索引はsession単位で最大256問／1,048,576文字とし、復元不能時も質問・回答表示を維持する。
- 質問返信の正規化前の本文を使った履歴・検索・Codex Branch Navigation cacheは、各algorithm / file versionの更新で無効化する。分析も共通チャットモデル経由で本文抽出を使用するが、Codexの分析エントリへ質問・回答本文を新規保存する変更ではない。共通処理の更新に伴うCodex Analysisの再解析は予防的なもので、通常の質問返信で集計値が変わることを前提としない。質問返信対応自体はClaude parser versionと外側cache schemaを変更しない。後続の対応を含む現行versionは3.4節を参照する。
- Codexの`token_usage_record`は応答単位usageの正本として扱い、同じ`response_id`を重複加算しない。直後64 logical lines以内でturn IDとusage全fieldが完全一致する旧`token_count`は同一記録として抑止する。旧側のturn IDを明示またはturn stateから解決できない場合に限り、同じ範囲の未消費な新recordにusage完全一致候補がちょうど1件あれば、その新recordのturn IDをpair判定に利用する。候補が0件・複数件、または解決済みturn IDが競合する場合はfail-openし、旧recordだけの履歴との互換性を維持する。`compacted.latest_token_usage_record`は応答単位の確定値がない場合の累積fallbackにだけ使う
- `cache_write_input_tokens`と`cache_creation_input_tokens`は同じcache作成指標へ1回だけ正規化する。両方が同値なら1値として扱い、不一致、負数、少数、非数値、unsafe integerは加算せず不正値として部分解析へ隔離する
- Codexの`realtime_item`、`new_context`、`context_compacted`、`ContextCompaction`は既知recordとして型分類するが、現時点では会話本文、検索、メッセージ・tool統計へ投影しない。正しいJSONを破損行とは数えず、未知・巨大・不正な入れ子payloadもboundedに無視する
- `realtime_item`の可視化は、本家機能が既定有効となり永続形式と順序・重複規則を実ログで確定できた時点で再設計する。context管理の可視化は、history notesと利用者本文の境界、Search / Resume / Handoffへの含有規則、機密情報の扱いを確定できた時点で再設計する。再開時はUI、ローカライズ、アクセシビリティ、cache/parser versionを同時に更新する
- Codex の最初の通常会話より前にある text-only protocol bundle は、既知の完全 block だけで構成され、開始 marker を持つ場合に限って専用 `protocolContext` item へ変換する。通常 user message とは分離し、既定で閉じた `Codex 実行コンテキスト` カードとして通常表示・詳細表示の両方に出す
- 単独の`external_codex_apps_open_page`も既知の制御コンテキストとして分類する。JSONは`page_id`だけを持つobjectで、値はnullまたは制御文字のない1〜1,024文字の非空文字列、JSON本文は4,096文字以内とする。Page単独では開始markerにせず、途中出現でも通常userとして表示・検索・集計しない。採番は維持し、通常文・コード例・添付との混在、不正JSONや未知fieldは元の本文として残す
- `external_codex_apps_selected_page_part_*` も、開始・終了tagと部番号、`Companion Page snapshot` のヘッダーが一致し、1 Mi文字以内の完全なJSON objectが `page_id` と `document_view` だけを持つ場合に同じ制御コンテキストとして分類する。分割片や混在を含め、完全なメッセージとして検証できない本文は通常どおり扱う。Markdownでは採番と本文を保持し、制御コンテキストの見出しを付ける。生のCodex記録全体と短縮前のCodexタイトルで検証し、依頼見出しの後にユーザーが示した例、Claudeの発言、成立しないJSONは通常テキストとして扱う
- Codex公式の新しいPageコンテキストは、明示的な追加コンテキスト属性を持つツール出力と、保存由来を確認できる専用developer制御行を区別する。Chat・全体検索・Markdown・Resume・Handoffではこれらを除外し、通常のツール出力および利用者の発言番号を維持する。
- Codex の保存済み最終回答は、ネイティブの表示指定と同一の回答・ターンの記録を照合する。非表示指定は Chat と Markdown で位置を保持し、検索・プレビュー・再開文・Handoff では本文を除く。既存の未確認 Codex Handoff は別の管理先で再生成し、切替時の自動整理から旧成果物を保護する。
- ClaudeのAdvisorは保存された呼び出しおよび結果をChatのツールカードへ射影する。平文はChat詳細とツール出力を含む検索モードで使用し、Markdownには状態と検証済みの日時を載せる。暗号化された結果や辞退の内容は表示対象外とし、Advisorのカードを通常のツール実行件数・ファイル変更には加えない。
- Claude Code の名前付きプラグイン注記とモデル自動切替は、Chat の詳細表示と Markdown に載せる。注記の配信済み本文は、横断検索と詳細表示中のページ内検索で Assistant ロールに含める。横断検索の結果は該当カードへ移動する。再掲された注記は保存された行 ID で照合し、保留本文とプラグインの内部データは取り込まない。モデル切替は元・先のモデルを表示し、認識済みの理由だけを翻訳文に反映する。発言番号や旧しおりの位置は維持する。
- 通知の分類は本文の検証より先に行い、無効・保留・重複の通知も通常発言として解釈しない。モデル切替に付随するプロバイダーエラー詳細は生成出力の対象外。Markdown の仮想文書は改行を LF に揃えた本文からメッセージ位置と通知本文の行範囲を求める。本文と一致する範囲で、通知本文を文書リンクの走査から除外する。
- Claude の通知はターンと使用量の境界判定の前に処理する。同じ応答 ID の前後の断片は同じターンに残し、差分の詳細を再取得する際にも同じ通知分類を使う。表示済みのモデル切替はページ内の Tool ロールで検索できる。
- 通知がある履歴では、サブエージェントの先頭コンテキストも含め、同じファイルの旧・新のカードを安全に照合できたときだけ既存のしおりキーを使う。統合や旧版のロール解釈により由来を特定できないキーの誤適用を防ぐ。読取中のファイルの変更や互換読取の失敗では、再取得まで位置に依存するキーの解決を保留する。
- protocol context 判定は可変の本文、件数、path、hash ではなく raw content の block 構造で行う。未知 content type、raw 添付、閉じ tag 欠落、余剰の自然文があれば通常 user message へ fail-open し、単独の environment / user instructions は従来どおり詳細表示用 context とする。strict 判定後に本文から file reference attachment が派生しても、raw 判定を覆さず context のまま扱う
- 専用 context card は raw message index を消費して後続番号を維持するが、user 件数、sticky user、user 前後移動、role filter、branch anchor、全体 Search、ページ内検索、Resume / Handoff の通常依頼には含めない。展開本文は `textContent` で描画し、同一セッション自動更新では開閉状態を維持する
- Session Viewer はタイムラインが空の場合、上部の左右中央に案内カードを表示する。詳細に情報がある場合は、実行環境・ツールの実行記録・使用量のうち特定できる一種類、またはセッションの詳細情報を見出しにし、「詳細を表示」ボタンから詳細に切り替える。表示できる会話や詳細情報がない場合は、その旨を案内する。カードは発言番号、ページ内検索、カード移動の対象外とする
- 案内カードは、名称が空でも空白以外の引数や最終出力を表示できる詳細専用のツール記録を案内する。Codex の単独環境コンテキストのタグは、英字の大文字・小文字を区別せずに扱う
- セッションタブの自動更新ボタンは、履歴の自動更新設定が有効なときだけ表示し、`off` / `preserve` / `follow` をクリックで循環する
- `preserve` / `follow` はボタンの背景色でオン状態を示し、`follow` はさらに別色で追従中であることを示す
- セッションタイムラインの先頭 / 末尾スクロールは、スクロールコンテナの絶対端ではなく、実際に描画されている最初 / 最後の visual target を対象にする。先頭ボタンは target を toolbar 直下へ貼り付けず小さな上端余白を残し、先頭 user card で sticky user header が不要に出ないようにする。末尾ボタンと `chat.openPosition=latest` は reveal 操作ではないため、ユーザーが折りたたんだ turn を勝手に展開しない
- 自動更新 `follow` は、`liveRunningTurnId` / `latestTurnId` がある場合はその turn 内の live running marker、completed end marker、最後の意味あるカードの順に追従する。末尾が patch group の場合は同じ turn 内の直前の非 patch group カードを優先し、該当 turn の描画カードがない場合は描画済み marker / visual target へフォールバックする。手動で折りたたまれた completed turn は勝手に展開せず、collapsed summary marker を追従対象にできる
- 末尾スクロールと `follow` の着地点では、最後の card / marker が Webview 下端に貼り付かないよう小さな下端余白を残す。通常 card / diff card は 10px、running / completed / collapsed marker は 12px 程度の余白を目安にする
- Codex turn は timeline 上で start marker、end marker、turn rail に分けて表示し、`live` mode では running anchored chip / running fallback chip を追加する。`basic` mode では live running 状態を表示せず、turn は JSONL 由来の永続 status のまま表示する
- turn の主表示は `ターン N` とし、message / card index の `#N` とは混同させない。`ターン N` は狭い viewport でも 2 行に割らず、full `turn_id` は tooltip / aria-label に出す
- start marker は turn 開始位置だけを示し、`完了` などの終了状態は end marker にだけ出す
- start marker には activity / status dot を出さず、静的な開始境界として表示する
- end marker は turn の最後の表示 item の直後に出し、item 数、tool 数、変更数、入力 / 出力 / 合計 token を表示する。token 合計がない場合だけ usage 記録件数へフォールバックする
- Codexの利用枠は、本文内の実行中表示の右端と、完了・折りたたみ要約では合計を含む全countの後へ「週の利用枠：残り33％」の形式で表示する。割合は整数へ四捨五入し、端点は「1％未満」「99％超」で0％/100％の誤表示を防ぐ。元のusage値や詳細表示は変えない。フローティングには利用枠を表示せず、既存のターン情報とジャンプ操作を維持する。枠の期間はprimary / secondaryの位置ではなく記録された分数から決める。Claudeへは追加しない
- `chat.turnQuota.windows`はwindow scopeで既定`[]`。ターンタイムラインの`basic`または`live`が必要。専用設定画面のターンタイムライン直後にCodex限定・パフォーマンスバッヂ付きの複数選択チップを置く。選択肢は「週利用枠」／「5時間利用枠」／「クレジット」、保存値は`weekly`／`fiveHour`／`credits`。最大3項目を選べ、既存の選択にクレジットを自動追加しない。未選択はオフと表示し、選択肢ごとの説明は付けない。quotaだけ空選択を許し、他multi/Resumeの空禁止は維持する。設定・通信の配列は要素/重複/長さを厳密検証し、不正なら全体を未選択へ戻す。未リリースの旧quota modeとの互換・移行は設けない。変更は位置を保持して即時反映し、未選択ではquota抽出・DOM・tooltipを省く。非同期sessionDataは送信時の最新配列を使い、描画keyにも正規順配列を含める
- クレジットはtoken_countのrate_limits.creditsから有限の非負十進文字列を検証し、小数の先頭桁によって整数へ四捨五入する。丸め後がsafe integerでない値は採用しない。既存TurnBuildEntryが残高と当該記録の日時を一体で所有し、ChatTurnSummary.creditBalanceへ配信する。usage生成・重複判定・token集計・Insightsのquota snapshotとは分離し、残高だけ更新された場合や丸め後同値でも記録日時を更新する。info欠損でも既知turnだけ更新でき、未知turnや架空usageは作らない。同turn内の最終有効値を維持し、未取得は`-`。クレジットのtooltipは記録日時の1行だけで、リセット予定は付けない。日時欠損時は他記録から補完しない。クレジット選択時だけ項目を右寄せで折り返し、狭幅でも残高が重ならないようにする。残高文字列自体が幅を超える場合も文字単位で折り返し、クレジット未選択時の既存レイアウトは維持する。利用枠とクレジットの表示項目間は集計欄と同じ` / `で区切る。装飾の区切りは読み上げ説明に含めず、狭幅では前の項目と一緒に折り返す。
- 利用枠は配信済みmodelから求め、実行中・完了の両方で、各期間の同じturn内の最終有効entryを使用する。後続usageの欠損・不正や片枠だけの更新では別期間のentryを消さず、新しい有効値が届いた期間の割合・label/bucket・記録日時・resetを一体で置換する。同期間内でも日時やresetだけを昔のentryから補完しない。選択枠が一度も取得できていなければ割合欄を`-`、支援技術向けは不明とする。他期間への代替はしない。300／10080分の完全一致で区別し、slot・文字列・似た期間から推測しない。本文は5時間枠・週枠・クレジットの順とし、選択したクレジットを最右端に置く。未選択項目は表示しない。次turn・別session・model切詰めから復活させるcache、新規採取・外部API・推計は追加しない。`Show details`に依存せず、Claude/floating/ターン表示offでは追加しない
- 利用枠付きの実行中anchored行でも、最終活動等と右端利用枠の空き領域に既存と同じ色・1px高の横線を保つ。quotaなしの横線とfallbackの座布団・dotは従来どおりにする
- 枠部分の専用tooltipは当該の選択枠だけの「記録日時」「リセット予定」2行を2列で表示し、日英ともlabelを右寄せしてcolonを揃える。割合を採用した同じusageのtimestampを記録日時に使い、有効な絶対reset時刻を優先し、相対秒数だけなら同timestampを基準に変換する。閲覧時刻やreset到来で値・文字色を変えない。日時は既存timezoneに従い、取得不能の日時欄は「—」、支援技術向けは「不明」／`Not available`。複数選択時のcollapsed owner focusだけは選択した項目を見出し付きでまとめ、未選択枠はtooltip/ARIAにも出さない。hover・focusで表示し、popupへのpointer移動でも維持し、Escape・scroll・再描画・非表示・overlayで閉じる。通常spanはgroupのnameと静的description、折りたたみ行は既存操作名と選択枠descriptionを持つ。visual popupは重複読み上げせず、Tab/クリックでfocusを奪わない。記録時点という注意書きは加えない
- completed turn は start marker 側の toggle で手動折りたたみ / 展開できる。折りたたみ状態は Webview 内の同一セッション UI 状態として保持し、JSONL / globalState / 検索 index には保存しない
- 折りたたみ中の completed turn は、本文 row と通常 end marker を隠し、start marker を collapsed summary marker に切り替える。summary には `開始` / `終了`、開始時刻、終了時刻、所要時間、item / tool / patch / token summary を集約する。狭い viewport では `ターン N`、toggle、`開始` / `終了` badge を折り返さず、時刻、所要時間、件数、token summary などの補助情報を ellipsis または非表示にして表示崩れを避ける
- turn marker の toggle は本文側の固定幅 slot ではなく、turn rail 上または rail-control lane に置き、`ターン N` の開始位置を rail のすぐ右で揃える
- `live` mode の running anchored chip は同じ turn 内の最後の意味ある表示カードの直後に、turn rail 基準の独立 anchored row として左寄せ表示する。user card の後でも右寄せせず、patch group / ファイル変更 card の内部には入れない
- anchored chip が viewport 外に流れた場合だけ、左下 fixed の running fallback sticky を表示する。fallback sticky は Webview 内の running marker と同じ表示部品を固定表示し、中身の font size / pill / meta text は Webview 内 marker と同一にする。本文上でも読めるよう、外側には user sticky と同系統の座布団 surface / border / shadow を敷く。座布団は内側の running marker より縦方向に余白を持たせ、outer surface 側の最小高さと上下 padding で枠が text / pill に密着して細く見えないようにする。独自の大きな chip や別 typography にはしない。本文カードの下に潜らず、`ターン N` / `実行中` / `経過` / `最終活動` が潰れない幅を確保する。クリック / Enter / Space で running turn へ移動する
- running chip は user bubble 内や sticky user header 内には入れず、sticky user header の切り替え条件とは独立させる
- running chip は `実行中` を `開始` / `完了` と同系統の pill として表示し、`経過 N` と `最終活動 ...` は muted meta text として表示する。経過時間は `startedAtIso` から live 更新し、1時間以上でも秒を省略しない。最終活動時刻は `updatedAtIso` が変わるまで進めない。文字サイズ、pill、meta text、余白、teal-green 系の running 色は start / end marker と同系統にし、省略時は ellipsis と tooltip / title で全文を確認できる
- running chip には小さな dot / ring の activity cue を表示し、実行中であることだけを opacity / box-shadow の控えめな pulse で示す。dot は start marker には出さず、anchored row では turn rail 側の左端、左下 fallback sticky では marker 先頭に同じ見た目で出す
- running turn の `updatedAtIso` / `lastItemIndex` / `itemCount` が変わったときだけ短い update flash を出し、初回描画、scroll、resize、anchored / fallback の表示切り替えだけでは flash しない
- running chip の枠は常時回転させない。進捗更新時だけ、update flash と同じ activity signature 変化で薄い border glint を 1 回だけ流す
- `prefers-reduced-motion: reduce` では running chip の pulse / flash / border glint と running marker dot pulse を止め、静的な accent 表示だけにする
- sticky user header は、次の user card の上端が sticky 表示領域に到達した時点で次の user に切り替える
- patch group card は collapsed state で compact file summary を表示し、先頭 3 file rows と `あと N 個のファイルを表示` / `表示を減らす` を持つ。全ファイルの diff をまとめて読む操作は `レビューする` ではなく、`全差分を開く` / `全差分を閉じる` として扱う。`元に戻す` は初期実装に含めない
- Codexの保存済みターンでは、同一ターン内の同一正規化対象パスをcompact file summaryの1行へ集約する。完全contentを持つ非move createから同じパスへの非move updateだけが続く系列は、保存protocolのcreate意味に従って本家liveと同じ開始時から最終状態までの正味create diffを表示する。完全な基準内容がない複数update、move、破損hunk等は、推測せず保存された各操作の追加行数、削除行数、diff hunkを記録順に合算する
- `全差分を開く` は patch group card 内の in-place all-diff mode として動作し、オーバーレイ、別タブ、別パネルは使わない。押下時は対象 card だけを全幅にし、file list を全件表示し、全 file の patch detail を同じ card 内で展開する
- `全差分を閉じる` は同じ card の全 patch detail を閉じ、compact file summary に戻す。解除時は all-diff mode に入る前の card 幅状態を復元する。file row の個別クリックによる単体 patch detail 展開は従来どおり残す
- all-diff mode でも diff body は既存の deferred rendering / loading 表示を使い、全 entry の wrapper は描画しつつ、diff body の実体を同期的に一括描画しない
- セッションビューでは遅延描画の各処理枠で追加した差分ハンクをまとめて整列し、処理枠の前後でスクロール位置を補正する。リサイズ時は開いているハンク全体の行高を計測してから反映する
- `Show details` OFF で描画されないカードは、先頭 / 末尾スクロールおよび `follow` の対象に含めない
- `Show details` OFF では tool 引数 / tool 出力 / patch diff 行などの重い詳細を省略し、必要時に full detail を再読み込みする
- `chat.performanceMode` は `auto` / `normal` / `simplified` を持つ
  - `auto`: ファイルサイズ、item 数、diff entry 数、diff 行見積もり、画像数に応じて `normal` / `simplified` を選ぶ
  - `normal`: 表示状態をできるだけ保持する
  - `simplified`: diff 本文や詳細を必要時に読み込む
- セッションビューのヘッダーにあるパフォーマンスモードボタンは、この画面だけの一時設定として `auto` / `normal` / `simplified` を循環する。永続化は設定側で行う
- 通常のタブ切り替えでは DOM ベースの restore cover や hibernation を実行せず、保持済み DOM を再利用する。非表示中は未処理の重い deferred rendering を停止し、再表示後に viewport とtoolbar幅が連続フレームで安定してから再開する。背景色の全画面疑似要素は透明compositor layerとして常設し、Webviewの`visibilitychange=hidden`／`pagehide`で復帰paint前に同期的に準備し、Hostのrevision付きhidden通知でも冪等に補強する。復帰時の暫定viewportを遮蔽し、確定レイアウトと同じ描画フレームで解除する
- VS Codeが所有するWebview外枠のサイズとcompositor surfaceの提示順はExtension APIから制御できない。復帰イベントより前にVS Codeが保持surfaceを提示する1 frameまで完全に遮蔽することは保証せず、拡張側では保持DOMの再構築と暫定viewportに基づくlayout再計算を防ぐ
- 非表示中、toolbarの実測幅が0、またはタブ復帰時のlayout安定化中はcompact modeと`--chv-toolbar-height`を再計算しない。非表示直前の確定幅と既存class／高さを維持し、復帰途中の大幅に狭いviewportは安定幅として採用しない。復帰後のviewport幅・高さが直前の確定値と完全一致した場合は連続フレーム待ちを行わず即時にmaskを解除し、全layout後処理を省略してtoolbar content keyだけを確認する。異なるサイズでは連続フレームの安定判定とbounded fallbackを使う。通常のvisible resizeでは全画面マスクや幅固定を行わない。幅、font、toolbar DOMが前回計測時と同じ場合はcompact classを一時解除せず、VS Code側のタブtitle / iconも表示値が同じ場合は再代入しない
- layout安定化対応Webviewは、表示状態の変更だけでなく`resize`の開始時にも最後に確定した幅を保持し、Hostへ`viewLayoutSuspended` / revision付き`viewLayoutReady`を通知する。WebviewとHostは古いview-state revisionを無視し、Hostはvisible panelの安定化完了までpending auto-refreshを送らず、現在revisionのready通知だけを受理する。capabilityを持たない旧Webviewは従来の更新経路へ縮退する
- assistant の model / effort / token usage は `Show details` ON のときだけ、assistant 応答後の細い usage 行として表示する
- usage 行は初期状態では 1 行表示とし、クリックすると入力 / 出力 / キャッシュ / 推論 / 累計 / context window / rate limit / service tier など取得できた項目だけを展開表示する
- CWD / Git ブランチ / Git コミット / dirty 状態が取得できた場合は、`Show details` ON のときだけ environment 行として表示する
- tool の status / exit code / duration / interruption / error が取得できた場合は、`Show details` ON の tool カードにメタ情報として表示する
- `Show details` の ON/OFF では切り替え前に見えていたカードを基準にスクロールを復元し、対象カードが非表示なら次の表示カードへ移動する
- `chat.openPosition`:
  - `top`: 通常は先頭から開く
  - `lastMessage`: 最後に見えていたメッセージ付近を復元する
  - `latest`: ヘッダーの末尾ボタンと同じく、描画されている最新のカードへ移動する
  - 保存 / 復元の単位は本文メッセージの `msg-*` アンカーとする
  - `latest` は保存位置を使わず、表示時点で描画済みの最後のカードを対象にする
  - 保存時に画面内の本文メッセージがない場合は、直前の描画済み本文メッセージを保存し、直前もなければ先頭扱いにする
  - 復元対象の本文メッセージが描画されていない場合は、直前の描画済み本文メッセージへフォールバックし、直前もなければ先頭へ戻す
  - 復元フォールバックでは直後の本文メッセージへは進めない
  - archived Codex セッションビューから通常履歴に戻すときは、移動後のファイルに表示位置を引き継ぐ。元ファイルの不在が確認されると元のタブが閉じる
- ツリー選択で開くセッションビューは一時タブとして扱う。同じ履歴が開いていれば専用タブを優先してrevealし、未表示の履歴は最後にアクティブだった一時タブを再利用する
- メニューから開くセッションビューはセッションタブとして扱い、別セッションを開いても差し替えない
- 再利用タブに表示中の同じセッションをメニューから開いた場合、そのタブをセッションタブへ昇格する
- ツリー選択 / メニュー操作のどちらでも、同じセッションを表示するタブが既に開いていれば既存タブをアクティブにする
- ヘッダーのカスタムタイトルの右にあるトグルで、操作中のタブを専用／一時へ切り替える。Pinとは独立し、ほかの一時タブは閉じず、内容・保持方法・UI状態を変えない。複数の一時タブを共存させ、復元時にも破棄しない
- タブ切替のツールチップは、現在の状態を「専用タブ」／「一時タブ」と表示する。切替要求後はHostの確定通知に合わせて更新し、`aria-label`には操作内容、`aria-pressed`には現在状態を設定する
- Agent Runsのopen要求は最初のファイル確認前に保持状態のrevisionを捕捉し、確定まで照合する。専用／一時を往復して同じmodeへ戻った場合も古い要求を取り消し、同じmodeへの冪等な要求は維持する。
- 保持方法`tabMode`とBranch Navigationの`kind = branch`を別管理し、branchの経路をトグルで解除しない。Hostは現在パスとrevisionを検証して小さな状態通知だけを返し、本文を再描画しない。非同期読込中の古い保持状態を上書きせず、旧復元データはkindから保持方法を補う。Claude子の復元は初回inventoryと保存identityの検証後に行う
- Reload とセッションタブの自動更新は、表示位置、選択メッセージ、詳細表示、展開カード、展開 diff、diff 折り返し、検索サイドバー状態を維持する
- 再利用タブで別セッションへ切り替わる場合は、検索状態、検索リサイズ状態、画像プレビュー、画像データキャッシュ、画像保存先 CWD、patch entry 詳細の pending 要求などのセッション依存 UI / panel-side 状態をリセットする
- grouped diff カードの最大幅状態は、再読み込みでカードの並び順が変わっても維持しやすいように安定キーで管理する

### 3.6.1 File AI Change History（ファイル単位の AI 更新履歴）

- 目的:
  - ワークスペース内の 1 ファイルを起点に、そのファイルへ影響した Codex / Claude Code の AI diff 履歴を時系列で確認できるようにする
  - diff から元の通常履歴 Webview の該当 diff カードへ戻り、セッション文脈を確認できるようにする
- 起動方法:
  - Command Palette / Explorer ファイル右クリックメニューから `Show File AI Change History` を実行する
  - Explorer ファイル右クリックメニューへの表示は `codexHistoryViewer.fileChangeHistory.explorerContextMenu.enabled` が `true` のときだけ有効
  - ディレクトリは対象外。ワークスペース外のファイルも対象外
- 対象範囲:
  - 現在開いているワークスペース配下の対象ファイルだけ
  - プロジェクト関連付けがある場合は、関連付け後の表示に沿って候補履歴と diff 表示を扱う
  - `codexHistoryViewer.sources.enabled` で有効な source だけ
  - Claude Code は復元可能な diff がある変更だけ表示する
  - `search.indexToolContent = conversationOnly` でも利用可能。ただし tool メタ情報が検索インデックスに少ないため、関連セッションの優先付け精度が下がる場合がある
- 表示:
  - ファイル名 / 相対パス / 総件数 / source 別件数をヘッダーに表示する
  - Codex / Claude Code はヘッダーの source toggle で絞り込める
  - diff card は通常履歴 Webview の diff card と同じ見た目・操作感に寄せる
  - diff は Webview 内の独自レンダリングで表示し、VS Code 標準 Diff Editor / `vscode.diff` は使わない
  - 初期表示と追加読み込みは、セッション開始時刻ではなく diff card の変更時刻昇順
  - Codex / Claude Code の source toggle 後も、表示中 card の変更時刻順を維持し、card 番号 `#N` は読み込み済み mixed timeline 上の番号を維持する
  - 通常サイズの diff は初期展開し、巨大 diff は折りたたむ
  - 1 card は選択ファイル 1 変更分として扱う。move / rename で before / after の両方が一致しても 1 card にまとめる
- 操作:
  - `対象ファイルを開く`: VS Code の通常エディタで対象ファイルを開く
  - `ファイルパスをコピー`
  - `再読み込み`
  - Webview 内検索（正規表現、完全一致、検索履歴候補に対応）
  - `続きを読み込む`
  - 前 / 次の diff card へ移動。source toggle で絞り込んでいる場合は、表示中 card だけを移動対象にする
  - `履歴で開く`: 同じ履歴の既存タブを優先し、一時／専用の保持方法と表示グループを維持して該当 diff card へフォーカスする。既存タブがなければ現在のエディタグループに専用タブを作る。`patchEntry` reveal では full detail mode を強制しない。File AI パネル間でも最後の有効なカード要求を優先し、元パネルの再読込・破棄後の要求と古い例外通知を反映しない
- 追加読み込み:
  - 成功 / 失敗 / キャンセルのいずれでも現在のスクロール位置を維持する
  - 追加後は通知相当の短いメッセージだけを表示し、追加分へ自動移動しない
  - 追加分が既存表示の途中に挿入される場合でも、閲覧中 card の anchor を基準に scroll を復元する
  - 初回読み込み / 再読み込み後にまだ続きがある場合は、`続きを読み込む` で追加できることを toast で案内する
  - `続きを読み込む` 成功後もまだ続きがある場合は、追加件数と続きがある旨を同じ toast にまとめ、同系統の toast は重ねず置き換える
  - 全候補を解析済みの場合は `これ以上の履歴はありません` を表示し、`続きを読み込む` を消す
- date guide:
  - `codexHistoryViewer.ui.timeGuide.enabled` が `true` のときだけ表示する
  - ファイル履歴では範囲に応じて day / month / year に自動スケールする
  - ファイル履歴の major tick では、対応する mixed timeline card 番号を `#12 7/1` や `#12-#18 7/1` のように日付と併記する
  - ファイル履歴の minor tick は dot のみ表示し、card 番号は tooltip / aria-label に保持する
  - マウスオーバー、手動スクロール、キーボードスクロールで表示する
  - 自動更新追従、先頭 / 末尾ボタン、前後カード移動、reveal target への自動ジャンプでは表示しない
  - 日付ガイド外クリックで即座に閉じる。ただしガイド上にマウスがある間は閉じない
- source 表示:
  - source icon は light / dark 両方を Webview へ渡し、VS Code Webview theme class に合わせて切り替える
  - 色だけで source を区別せず、icon + label を表示する

### 3.6.2 しおり / 日付ガイド

- しおり:
  - 通常履歴 Webview とファイル履歴 Webview のカードに、しおり ON/OFF を付けられる
  - しおり状態は VS Code `globalState` に保存し、元のセッション JSONL は変更しない
  - 通常履歴 Webview とファイル履歴 Webview は同じしおり状態を共有する
  - Codex の grouped diff / ファイル履歴 diff は、可能な限り `turn:<turn_id>` を使った `patchGroup` 単位のキーで同期する
  - `turn_id` がない Codex patch は `call_id`、`payload.timestamp`、JSONL record の `timestamp`、JSONL 行番号へ順にフォールバックする
  - Claude Code tool use 由来の patch は `tool_use.id` を優先し、欠如時は JSONL 行番号と同一行内の tool call index へフォールバックする
  - 旧しおりキーは、対応する互換処理で対象が同一と確認できた場合に再利用する。
  - 公式削除でセッションの不在が確定したときは、該当セッションの拡張内しおりを削除する
- Claude Code 拡張機能のしおり:
  - `codexHistoryViewer.claude.nativeBookmarks.enabled`（既定 OFF）で読み取り専用の自動反映を有効にする。Claude Code ソースと `ui.timeGuide.enabled` が有効な場合に表示する
  - 設定画面の「履歴ソース」→「Claude Code」→「Claude Code のしおりを反映」で切り替える。英語表示は「History Sources」→「Claude Code」→「Display Claude Code bookmarks」。UI には「本家」や保存先に関する補足を表示しない
  - 現在の extension host / VS Code プロファイルで、本拡張の `globalStorageUri` と同じ親ディレクトリにある `anthropic.claude-code/session-bookmarks/<sessionId>.json` を参照する。別プロファイルや別マシンの保存先を探索しない
  - 開いている Claude 主会話の session ID と回答レコード UUID を照合し、本文カードと日付ガイドに青系の読み取り専用マークを表示する。本拡張の黄色いしおりと独立して併記する
  - 主会話の判定は、索引にある対象セッションの保存ルート（索引にない場合は読み込みリクエストの `claudeSessionsRoot`）からの相対配置 `<project>/<sessionId>.jsonl` に基づく。ルートより上位・ルート自体・プロジェクトの名前が `subagents` でも除外しない。子会話の配置、ルート外・相対パス・不正なパス要素は照合対象にしない
  - Claude Code のマークは読み取り専用として表示する。Claude Code 側の解除や設定 OFF は本拡張のしおりに影響しない。メタデータのエクスポートには本拡張の `BookmarkStore` で管理するしおりを含める。
  - 約 2 秒間隔で開いた会話のしおりだけを確認する。本体履歴の再解析は不要。設定 OFF または対象パネルがなくなると確認処理を停止する
  - 読み取り失敗時は最後の正常値を維持して再試行し、3回連続の失敗で一度だけ警告する。正常読取・不存在・設定OFF・会話切替で失敗回数と通知状態をリセットし、同じ会話のモデル再配信では保持する。ファイル不存在は2回連続確認後に解除として反映する。設定変更・会話切替・パネル破棄をまたぐ遅延結果は破棄する
  - `src/services/claudeNativeBookmarkReader.ts` は通常ファイル・保存先・1 MiB 上限・UTF-8・保存形式・読み取り前後の同一性を検証する。上位フォルダーのリンクを許容し、保存ディレクトリの実パス直下のファイルだけを開く。保存ディレクトリ自体と対象ファイルのリンク、読み取り中の保存先やファイルの交換を拒否する。識別子・本文・完全パスをエラーメッセージへ出力しない
  - subagent や File AI Change History のツール差分へ Claude Code の回答しおりは転写しない。既存のしおりキー・永続形式は変更しない
- Claude Code の音声通話記録（3.0.0）:
  - `claudeVoiceCall.ts` が公式の `system/voice_call_talk/msgV=1` と、明示的な `voice-call` 来歴を持つ旧user/queued形を検証する。文字起こしは通常・詳細とも専用の折りたたみカードへ表示し、話者をuser/assistantへ決め付けない。未知版や不正本文は取得不能とし、通常依頼・ツールへ戻さない
  - 通常の依頼・承認、ターン開始、token/モデル、ファイル変更、preview、横断role検索、Resume/Handoffへ混ぜない。Markdownは背景説明付きのplain text code blockへ出力する。閉じた本文のページ内検索、コピー、本拡張しおり、日付ガイドに対応し、開閉状態は会話単位で更新・復元する
  - 通常の新保存形は既存メッセージ番号を増やさない。旧user形は先行制御分岐を含む共通計算で番号と旧描画ordinalを維持する。不正な旧tool結果等が先行項目まで変えていた場合や旧分割回答の誤集計を修正する場合は、Host-onlyな互換scopeにより旧しおりの誤一致を防ぎ、ユーザーmetadataを削除せず未解決のまま保持する。通常/詳細の投影で互換情報を維持する
  - 分割assistantの間に音声が入ってもusage/completionを確定しない。投影済みの環境/音声項目を次の非音声行またはEOFまで保持し、completionの判断後に配置とturnIdを確定する。音声へThinking時間を付けず、元の次の表示対象へ持ち越す。元ファイルへの書込みや、音声URL・追加の本文参照ファイルの取得を行わない
- Claude Code の進捗表示:
  - assistant の `thinking` / `redacted_thinking` を `claudeProgress` として読み込み、詳細表示の ON/OFF にかかわらずカードを表示する
  - 本家と同じ signature metadata（protobuf field 2 / 1 / 8）で `narration` と判定された本文は「進捗」として全文表示する。通常の思考本文は展開式。空文字・空白のみの思考は通常・詳細ともにカード化せず、保存時間がある場合だけ非表示の時間メタデータとして保持する。秘匿本文は状態だけを表示する
  - 思考の種類名は折りたたみ見出しに一度だけ表示する。非公開状態の文言はカードの見出しタグだけに表示し、Markdownも見出しだけとする。日時・時間・しおり・展開状態は維持する
  - 思考の開閉はマウス・Enter・Spaceによる操作時に同期的に保存し、再描画直後も最新の状態を維持する。取り外されたカードの遅延イベントは無視する。同じ会話の更新では開閉状態を維持し、別の会話へ切り替えた場合はリセットする。初回復元には既存の保存状態を使う。検索条件の入力・変更や検索箇所の選択では思考を展開・保存し、背景での検索結果再計算では明示的に閉じた状態を維持する
  - `thinkingDurationMs` を次に表示される進捗・assistant 本文・ツール・diff カードまで合計し、見出しに概算秒数を一度だけ表示する。user 発言・割り込み・ターン変更等でリセットし、描画時に再計算して重複加算を防ぐ。ツールの表示設定に合わせて付与先も変わる。空の思考は検索・しおり・日付ガイドの対象にせず、Markdown でも次の出力に時間だけを添える
  - `src/chat/claudeProgress.ts` が bounded な signature 解析、外部値検証、進捗 ID を共通化する。signature と秘匿 data は Webview・検索・出力へ渡さない
  - 進捗は通常メッセージを採番せず、人間の依頼数・最終回答候補・Resume / Handoff へ混ぜない。ターン内の時系列には含める
  - 横断検索では assistant を選ぶと本文を検索でき、進捗 ID を検索結果から Webview へ伝えて正しいカードを開く。`progressKind` を索引・cache・検索ヒットに保持し、行とtooltipで「進捗」「思考」を区別する。ページ内検索は閉じた思考本文も対象にし、ヒット時に展開する
  - Markdown 出力、コピー、日付ガイド、独自しおり、本家しおりに対応する。progress-only の本家 UUID は最初の可視進捗カードへ、同じレコードに通常本文もある場合は通常本文へ照合する。非表示の時間メタデータには照合しない
  - 同じ保存レコードに進捗・ツール・本文が混在する場合は元のブロック順に配置し、通常本文の集約と既存番号は維持する。Markdown の移動先は本文内の改行を含む実際の行数から計算する
  - 既存カードのしおり fallback index は進捗を除き、同じ回答番号の集約本文がツールに先行する旧順序で計算して既存キーを保つ。進捗のしおりは既存 note 種別と進捗 ID を使う
  - 進捗内の diff 風文字列はファイル変更の証拠にしない。差分カード・詳細・File AI Change History は引き続き実際のツール記録を使う
  - 検索 cache は現行の計算版と `storageContractFingerprint` で整合性を確認して再生成し、進捗ID・種類・assistant/messageの組合せも検証する
- Claude Code 実行中の追加入力:
  - `attachment.type = queued_command` で人の来歴（`origin.kind = human`）が明示された非metaのpromptテキストを、通常・詳細の両方に表示する。内部通知・転送・来歴不明・queue-operation・`rendered`のsystem-reminderは本文へ取り込まない
  - `claudeQueuedInput.ts` の共通抽出と重複判定を使用し、source UUID・delivery IDによる再配信を除外する。同じsource UUIDの通常user記録が前後にあれば通常記録を優先する。同文の別発言は残す。元ファイルは変更しない
  - 独立した `inputId` を持つuser色のカードとして表示し、通常のメッセージ番号・既存しおりキー・diff識別子を維持する。現在のターンへの追加入力として扱い、新規ターンや依頼数を増やさない
  - 本文のコピー、本拡張のしおり、日付ガイド、userとしての検索・正確な移動、Markdown、Resume/Handoffに対応する。Markdownの後続メッセージ行番号を再計算し、引き継ぎの既存上限を維持する。prompt内の非テキスト添付の新規復元は行わない
- しおり UI:
  - `codexHistoryViewer.ui.timeGuide.enabled = true` のときだけ、カード上のしおりボタンを表示する
  - `codexHistoryViewer.ui.timeGuide.enabled = false` のときは、日付ガイドとカード上のしおり UI をどちらも表示しない
  - しおり済みカードはカード側でも強調表示する
  - ファイル履歴 Webview の `履歴で開く` ボタンはアイコン付きで表示する
- 日付ガイド上のマーカー:
  - しおり位置は黄色の丸で表示する
  - user 位置は青系の丸で表示する
  - 添付 / 画像付き message は dot 外側の控えめな ring で表示する
  - 添付 indicator は通常添付、画像のみ、mixed を区別する
  - 添付 indicator と tooltip は `attachments` metadata だけを使い、payload store / 参照先ファイル / binary data にはアクセスしない
  - 添付あり message の tooltip には `user #18 (画像添付)` / `user #3 (PDF, テキスト)` のような attachment summary を含める
  - attachment summary の種類 label は既存の `chat.image.attachmentLabel` と `chat.attachment.*` の l10n label を再利用する。総添付数 suffix で `件` / `attachments` などの語を出す場合は l10n key を追加する
  - attachment summary は「種類の短い要約」と「総添付数」を分けて表示する。`+N` は hidden unique kind 数として残し、同一 kind が複数ある場合や 4 種類以上ある場合は `画像添付 ×5` / `PDF, テキスト, Word +1 / 4件` のように総添付数を別 suffix で出す
  - user としおりが同じ位置にある場合は、黄色丸を主表示しつつ青系の外周表現を残す
  - 現在位置は通常ドットとは別の最前面リングとして表示し、user / しおり / 密集マーカーに隠れないようにする
  - 日付ガイドの開閉条件や表示維持条件は、しおり有無では変えない
- 巨大履歴向けの密集レンズ:
  - 日付ガイド上のマーカーが密集している場合だけ、右レール左側に拡大レンズを表示する
  - 通常時は既存の日付ガイド表示を維持し、常時拡大はしない
  - 密集判定は近辺の item 数と隣接間隔を基準にする
  - レンズ内では対象 item を縦方向に広げ、最低間隔を確保する
  - レンズ内でも user / しおり / 現在位置の表現を維持する
  - 右側の元レール上をマウスオーバーすると、レンズ内の最も近い item を active にし、その tooltip を表示する
  - 右側の元レール上をクリックすると、レンズ内で tooltip が出ている item へ移動する
  - レンズ内へポインタを移した場合は、元レール連動 tooltip を抑制し、hover 中のレンズ item の tooltip だけを表示する
  - レンズは件数に応じて高さを変え、最小 140px、最大 220px、かつ画面高さの 45% を上限とする
  - レンズ内の item 選択では現在位置としおりを優先し、user だけで埋まらないよう通常 item も混ぜる

### 3.6.3 Codex Branch Navigation

- 共通設定 `codexHistoryViewer.branchNavigation.enabled` が `true` のときだけ有効になり、既定は無効とする。2.18.1で実験扱いを解除し、設定のリソース使用量表示は維持する。公開前の旧 `claudeBranches.enabled` と開発途中の `codexForks.enabled` は残さず、aliasやmigrationも設けない
- Codexの通常のForkは、ローカルFork操作が先頭`session_meta.payload.forked_from_id`に保存したdirect parent IDだけを関係の正本とする。Codex アプリの `ローカルにフォークする` と Codex 拡張機能の `新しいタスクで続ける` のどちらも対象とし、本文の類似、開始時刻、同じ `cwd` だけを根拠に Fork を推定しない
- 同じ会話IDの指示編集による物理履歴の分岐は、同じ保存root・archive状態内で既存`history_base`規則が一意に解決した親、または3.0.2の検証済み自己完結編集の関係から構成する。選択肢に「編集前」「編集後」を表示し、通常の「Fork」と区別して前後の履歴へ移動できる。先頭質問の編集は存在しない共通メッセージを作らず、連続編集と通常Forkの混在も現在component内で扱う
- 旧履歴の経路identityはナビゲーションsnapshot内だけで物理cacheKeyのhashから作り、会話identityや永続metadataを変更しない。通常Forkの親IDは、`history_base`が一意に参照する物理履歴の会話IDと一致し、その履歴が経路候補にある場合、その物理履歴へ解決する。それ以外は代表sessionへの従来の解決を維持し、nested Forkの祖先参照を直接の親と取り違えない。agent除外・同一absolute `cwd`・cycle・実ファイル境界の検証を適用する。Codex Branch Navigation algorithmは`6`とし、旧snapshotを再利用しない。後続のPage分類、Claude子の所有範囲と内部通知への対応を含む導入時のcacheはHistory summary `28`、Search index `34`、分析parser Codex `18` / Claude `17`を使った。現行値は3.4節の表を参照する
- Codex subagent も `forked_from_id` を持つため、検証済みの `session_meta.payload.source.subagent.thread_spawn`、または明示的な親ID付き Guardian を Fork metadata より優先する。`codexAgent` と `codexFork` の両方を持つ session は Agent Runs の対象とし、Branch Navigation の node / edge に含めない
- Agent Runs の設定に依存せず、Codex Branch Navigation の load 前に未確認 agent metadata を補完する。一部を確認できない場合は未確認 session を Fork と推測せず除外し、確認済みの関係だけを partial として扱う
- parent / child の正規化済み absolute `cwd` が同一の場合だけ local Fork の resolved edge とする。`新しい Worktree にフォークする`、異なる `cwd`、relative path、比較不能な `cwd` は 2.8.0 の対象外とし、通常の Fork 経路へ混在させない
- direct Fork、同じ parent からの複数 Fork、nested Forkを current session の component 内で表示する。parent 欠落、ID 重複、self reference、cycle、上限超過は任意の別sessionへ補完せず、確認できる経路だけを partial として扱う
- parent / child にmaterializeされた可視 user / assistant messageの共通prefixから、既存Chatと同じ1-based message indexのFork anchorを求める。Codexがコピー履歴へtimestampを再付与する場合があるため、timestampを同一messageの必須条件にしない
- paginated nested Forkがmetadata上のparent sessionより前のancestor境界へ戻り、親sessionを生んだchoiceと同じpre-branch / branch-startを持つ場合は、検証済みedgeを同じ論理分岐点のsibling choiceへ統合する。同一anchorを証明できない早戻りgroupは後のbranch start配下へ逆向きに接続せずpartialとする
- Codexセッションビューのヘッダー、タイムライン上の前後操作、経路ツリーoverlayはClaude Code Branch Navigationと同じ操作・paging・focus・Escape契約を共用する。経路ツリーは通常ホイールをスクロール、`Ctrl` / `Cmd` + ホイールをポインター位置基準のズーム、`0`を100%＋tree全体の中央への復帰として扱う。ヘッダーアイコンはCodexの向きに合わせて上2点から下1点へ合流する形とし、Agent Runsボタンとは併存するが両overlayは同時に開かない
- Codex / Claude Code 共通の経路ツリーは、保守的な表示node見積もりが180件以下なら全branch groupを初期表示する。超える場合だけ2groupずつ取得し、前後の未読込分岐点は残件数とtooltipを持つ固定header buttonから取得する。group pagingをtreeの疑似cardにせず、通常node幅、stage幅、fit倍率へ含めない。1分岐点で21件以上のchoiceを省略するnodeは、実在する分岐点へのconnectorを維持する
- 分岐後の固有messageがなくpre-branch / branch-start / history-endが同じrouteは、共通message cardを重複表示せず、「分岐先」badgeと「この分岐の履歴はここで終了」を持つ終端選択cardにする。本文領域は非操作で、右上の移動iconからそのroute固有sessionの実在する最終cardへ移動する。branch-startとhistory-endだけが同じ1-message routeは通常cardを維持する
- 経路選択は同じセッションWebviewを`stateOverride`の二相commitで切り替える。History generation、snapshot、opaque target、対象fileの`mtime` / `size`、最新request IDを非同期境界で再検証し、stale targetでは現在表示を変更しない
- relation node 500件、depth 64、1 sessionの可視message 100,000件、対象file 256 MiBを上限とする。evidence cacheは`cacheKey`、`mtime`、`size`へ結び付け、History更新、設定無効化、明示的cache再作成で失効させる
- bookmark / tag / noteは各load時のpresentation stateとして反映し、relation topologyや永続cacheへ混在させない。元のCodex JSONL、workspace、Fork、注釈を作成・変更・merge・削除しない

### 3.6.4 Claude Code Branch Navigation

- タイムラインカード右上の前／次ボタンは隣接する履歴へ切り替える。hover / focus では occurrence 数にかかわらず、同じ #番号の本文と取得済みの履歴末尾を preview card にすべて表示し、各 occurrence card の click で該当履歴へ直接切り替える。未 load occurrence がある場合だけ省略表示を出す。前／次ボタン自体の click は、単一なら直接切り替え、複数なら既存の履歴位置 picker を開く。pointer がボタンと card の間を移動する間は card を維持する。
- 中央の `履歴 N / M` は全候補の一覧を開く。各 group header は `履歴 N / M` badge、同じ位置の1行本文、role / #番号 / timestamp を表示する。子の履歴位置はインデントと guide line で分け、各履歴末尾を1行表示し、移動可能な card だけ移動 icon と hover / focus 装飾を持つ。
- 全候補一覧の現在 occurrence は静的 card とし、現在 badge は表示するが移動 icon と hover を付けない。overlay の occurrence picker では current session 内の別 anchor へ移動できるため操作可能なままとする。
- occurrence の表示契約には `isCurrent`、`historyEnd`、bookmark / tag / note の有無を含める。Webview は absolute path や occurrence ID を候補ラベルとして表示しない。
- 候補一覧は choice と choice ごとの occurrence をそれぞれ最大20件に制限する。Extension Host と Webview の受信正規化で同じ上限を独立に適用し、総件数を維持して未表示候補の省略案内を出す。

- 共通設定 `codexHistoryViewer.branchNavigation.enabled` が `true` のときだけ有効になり、既定は無効とする。この設定は Codex / Claude Code の Branch Navigation を一括で切り替える。2.18.1で両ソースとも実験扱いを解除する
- 対象は同じ物理 Claude Code project folder にある top-level primary Claude Code セッションだけとし、Codex、sidechain、別 project folder のセッションは分岐関係へ含めない
- Claude Code のセッションビューのヘッダーとタイムラインカードから分岐解析を要求できる。独立した全体マップ、セッション右クリック、Command Paletteの専用表示コマンドは設けず、現在のセッション Webview 内の切り替え操作と経路ツリー overlay で完結する
- タイムラインカード上の前後操作は同じ分岐点の履歴を切り替え、overlay は履歴の開始、分岐直前、各履歴の分岐開始、各履歴の末尾だけを landmark node として表示する。通常メッセージのすべてを node 化しない
- Codex / Claude Code 共通の通常経路ツリー node は role、#番号、秒までの timestamp を省略せず表示する。幅が不足する場合は metadata 行を折り返し、anchor と分岐前補助行の完全値を native tooltip でも確認できるようにする。右上の操作領域用余白はbadge行だけに設け、metadata、preview、終端文言はcardの横幅を使う。badgeは必要時にbadge単位で折り返す。分岐点で即時終端するrouteの終端選択cardだけは、直上の共通messageとの重複を避けるためmetadataとpreviewを表示しない
- 分岐先を選ぶと同じセッション Webview で対象セッションへ切り替え、既存のセッションタイムラインと同じ 1-based message index の位置を表示する。bookmark、annotation、Search、File AI Change History の anchor を再採番しない
- primary candidate が 2 件未満の場合は追加解析を開始しない。分岐 0 件が確定した場合は理由を toast で通知し、解析中や遷移中は重複操作を無効化する
- 関係解析は raw メッセージ本文を ID やログへ保存せず、確定できない関係を内容類似だけで推測しない。部分的な関係しか保証できない場合は、確認できた分岐だけを表示して warning を出す
- 無効化しても Session Analysis Index、現在のセッションビュー、bookmark、annotation、元の Claude Code JSONL を変更しない

### 3.6.5 Agent Runs（Codex / Claude Code 対応）

- `codexHistoryViewer.agentRuns.enabled` が `true` のときだけ関係表示が有効になり、未設定時の既定は無効とする。2.18.1で実験扱いを解除し、設定のリソース使用量表示は維持する。Codex / Claude Codeで既存の同じ設定を共有し、更新時に値をリセットしない。Codex向けに有効化済みならClaudeにもそのまま適用する。両ソースのセッションビューのヘッダーに操作アイコンを表示し、関連する実行がない場合はtoastで通知する。OFFでも子履歴の識別と検索・集計範囲は変えない
- Claude子はproject、owner、子の相対パスの組で独立したidentityを持ち、rawのsessionIdは変更しない。隣接する`.meta.json`を64 KiBまで型検証し、parentAgentIdは同じproject / owner内だけで解決する。metadata欠落・破損、重複ID、循環、親欠落では直接の親を推測せず部分表示とする。mtime / sizeの変化とsidecar単独の変更も再検証する。探索・設定で確認したrootをChat、Search、Analysis、File History、Transcript、Resume / Handoffへ渡し、入れ子のsubagentsをowner境界と取り違えない。rootがない単独読み取りでは曖昧な階層をpartialとし、projection cacheもroot別に保持する
- Claude子の最新のUUID連鎖とagentId / isSidechain / ownerから子自身の記録を確定する。同じ所有範囲のmessage.idで並列assistant blockを補完し、parentUuid / sourceToolAssistantUUIDとtool use ID、または一意なtool use IDで対応する結果を補完する。別のowner・agent、継承行、未選択turnは混ぜず、不一致UUID・曖昧な結果はpartialとして扱う。継承文脈は折りたたみカードに分離し、Search / Insights / AIファイル変更履歴は子自身だけを対象とする。`fork-context-ref`はroot内の検証済みowner履歴から復元し、欠損・不一致・循環・上限超過はpartialとする。走査は64 MiB / 250,000行、表示文脈は64,000文字までとし、ownerの更新・消失も解析cacheを無効化する。worker forkはAgent Runsへ所属し、Claude Branch Navigationのprimary候補に含めない
- Claude Code のセッション分岐で複製された履歴は、分岐先の親に記録された分岐元と、親子それぞれのツール呼び出し・メタデータを照合して読み取る。照合済みの本文と継承文脈は同じ読み取り結果から表示する。依存ファイルの変更を検出した場合は再照合する。
- Claude 子の Resume は owner ID を直接渡さず、ヘッダーの「親セッションを開く」から owner を表示して再開する。この操作と子専用 source icon は Agent Runs の設定に依存しない。子の注釈・Pin・タイトルは親と独立し、元データのエクスポートは選択した JSONL と子の相対階層を保持する。付随する本家メタデータや親・兄弟をエクスポート・削除へ暗黙追加しない。
- Codex JSONL の `session_meta.payload.source.subagent.thread_spawn`、または `source.subagent.other === "guardian"` と同じ payload の `parent_thread_id` の組を親子関係の正本とする。通常agentの親ID・depth・nickname・role・task pathと、Guardianの親IDをboundedに検証し、Guardianはlanguage-neutralな `codexAgent.kind: "guardian"` で保持する。未知のsourceや不正・欠落した親IDは接続せず、本文・時刻・CWD・`thread_source`だけから推測しない
- Guardianは既存のAgent Runs設定に従い、task labelを「自動承認レビュー（Guardian）」として表示する。既知の審査入力冒頭をAgent Runsの自動タイトルとして表示せず、カスタムタイトルと保存済みsummary・本文は保持する。新設定やコマンドは追加しない
- Codex agent metadataのentry / file markerはversion 2。旧version 1のsummary cacheは再利用し、関係表示の準備時だけ未確認entryの先頭メタデータを限定再走査する。全成功後は再走査を省略し、部分失敗・キャンセル・世代変更は既存の再試行とstale commit防止に従う。このmetadata backfill自体はsummary / search / analysis cacheを再構築しない。履歴形式・分類の変更に伴うcache無効化は別に管理する。圧縮履歴が有効な場合はJSONL.zstも同じreaderで扱う
- relation presentation の準備完了後は、利用可能な親を解決できたサブエージェントだけを History から抑制する。親不明、削除済み親、cycle / self-parent、未確認 metadata のサブエージェントは fail-open で History に残す。Pinned / Search では全サブエージェントを専用アイコン、説明、tooltip で区別して独立表示し、検索・集計の対象集合は変更しない
- セッションビューの右側ペインは、現在セッションを含む component の root、ancestor、sibling、descendant を縦方向の pre-order tree で表示する。主見出しは利用可能な root session title、副見出しは機能名と関連 agent 件数とする
- Agent Runs の通常セッションアイコンは表示中の履歴ソースに合わせ、Codex は C、Claude Code は A とする。同一 component は同じソースに限定されるため、親・子のどちらから開いてもこの判定を使う。ClaudeのAだけは履歴一覧と同じdark / lightのオレンジにし、tooltipとaccessible nameもClaude Codeにする。CodexのC、子の共通エージェントアイコン、経路色、枠幅は既存表示を維持する
- node card は task label、設定されている場合の agent role、必要な場合の session title、開始日時、最終アクティビティ、bookmark / tag / note、直接の子件数を表示する。固定の最小高さを設けず、情報を省略しない範囲で compact にする
- current node と root から current までの経路は青、他の agent 経路はオレンジで表示する。connector は parent ごとの共有幹線と短い枝線で描き、通常 depth では parent 下辺から同じ X 座標へ真下に伸ばす。視覚インデント上限で card を避ける必要がある場合だけ短い折れを許可する
- card 本体は静的な treeitem とし、利用可能な別 node の header 右端にある `セッションを開く` アイコンだけを移動操作にする。hover / focus-within では card と icon を強調し、icon の active 中は押下状態を示す。current、missing parent、省略 node は移動可能に見せない
- 移動先のセッションタブが開いていれば保持状態を維持して reveal する。未 open なら開き元が一時の場合は独立した新しい一時タブ、専用の場合は新しい専用タブを開く。Codex／Claude、通常／branchのどちらも保持状態を使う。元 panel や他の一時タブの session、scroll、search、details state を置き換えない。非同期確認中の元タブの保持状態変更では古いopenを確定しない
- ペイン幅はドラッグで変更して Webview state に保存するが、ペインの open 状態は Reload Window 後に復元しない。Branch Navigation overlay、page search と同時には開かない
- Agent RunsはCodex / Claude Code共通で、初期表示を最大500 node・親直下200 child・探索深さ64とし、current pathを優先する。超過分は中央の「続きを読み込む（残りN件）」ボタンから、1回最大500 node・同一親の追加200件・境界からの探索深さ64で段階的に追加できる。操作行には大きなcard背景・枠・影・最小高さを付けず、AI変更履歴と同じ寸法・色調のボタンだけを表示する。loading/再試行/focus/anchorは維持し、旧V1の省略通知・関係品質警告とは分離する。種別フィルタやGuardian非表示切替は追加しない
- 対応 Webview は ready capability によって Agent Runs protocol version 2 を使い、Host が管理する panel・relation generation・pageRevision・opaque continuation token を検証して続きを要求する。V1 の非対応 Webview は従来の bounded 表示に縮退する。表示済み集合の追加は有効な要求への応答だけを atomic に適用し、重複・旧世代・不正入力を追加しない
- Agent Runsの任意のrole表示は、HostのV1/V2配信時に既存の表示文字列helperでtrim後120 UTF-16 code unitsまでへ検証し、超過・非文字列・内部C0/DELは空へ戻す。nodeやページ全体は失わず、元のClaude agentType（256まで）・Serviceのmetadataは保持する。初期・追加・再送・presentationのsignatureは同じ正規化済み表示値を使い、Webviewの厳格な応答全体検証は維持する
- 後続 node も全 component の一意な orderIndex で並べる。未表示親への参照は操作 target にせず、確認済みの親が追加された時点で描画する。関係・深さ・順序は反復走査し、深い階層で call stack を使い切らない。接続線の座標も反復集計し、累積した兄弟数が関数の引数上限に達しないようにする。追加前の visible node を anchor とし、上側へ祖先・sibling が入っても閲覧位置を保つ
- 同じ relation の表示項目・Pin の更新では展開済み集合と cursor を保持する。構造・対象セッション・設定変更では失効させ、Webview reload / ウィンドウ復元では初期表示から開始する。Pin は target ごと、タイトル等は node ごとの revision を比較し、逆順の部分通知と次ページより先着した更新を失わない。partial relation、missing parent、stale navigation target は確認できた範囲だけを扱い、元の JSONL や注釈を変更しない
- 追加要求の失敗・timeout後は、overlayを開き直しても自動再試行せず、同cursorの手動操作を待つ。要求中に閉じた場合だけ再openで未適用pageを再要求する。再開意思とPin/presentationの保留revisionは分離する。共通scroll領域はgroup、履歴nodeのlayerは名前付きtreeとし、外側cardはrole=noneで内側treeitemの意味を保持する。V2の追加操作行はtree外の後続兄弟に置いて既存のTab・矢印・focus/anchor・中央配置を維持する
- 正規の追加要求で、最新graph準備済み・panel snapshotのindex参照だけが古い場合は、同じ操作内でrelationを1回だけ再評価して全検証をやり直す。graph未準備・不正要求・他の状態不一致は再評価せず拒否し、既存の配送guardも維持する。利用枠の読み上げ説明は言語別のpair templateで結合し、日本語の句点と英語のperiod-spaceを保持する

### 3.6.6 Mermaid 図

- assistant / user / developer メッセージの fenced code block が `mermaid` または `mmd` の場合、Mermaid 11.17.2 で図として表示する。class diagramは`class.defaultRenderer`を明示せず既定のv2 rendererを使い、`class`を`secure`へ含めてsession sourceからの設定上書きを防ぐ
- 図は表示範囲付近へ入った時点で遅延描画し、1メッセージ20件、ソース100,000文字、edge 1,000件を上限とする。空ソース、文字数・図件数上限、NULは通常コードブロックへfallbackし、runtime不在、構文・edge上限・生成SVG検証エラーはMermaidカード内の共通エラーとソースfallbackで確認できるようにする。SVG描画成功時だけviewportを`role="img"`とし、loading / error時はstatus、alert、ソースを支援技術から読める状態にする
- Mermaid の初期化は既存の Webview bundle 内の制約付き bridge に集約し、`securityLevel: strict`、`htmlLabels: false`、`startOnLoad: false`、テーマ、フォント、図種別設定を`secure`で固定する。Mermaidが認識する同一インデント／末尾空白付き区切りを含むleading frontmatter、init / initialize / config directive、click directiveは描画入力から除去し、閉じ区切りのないfrontmatterは拒否する
- Mermaidが返したSVGは切り離したDOMで再解析し、script、foreignObject、image、iframe、object、embed、animation、discard、event handler、外部URI、危険なCSSを除去してからDOMへ挿入する。`xml:base`を含めattributeのlocal nameが`base`なら除去し、内部`#fragment`が外部resourceへ解決される経路を閉じる。Mermaidが生成するbaseなしの内部参照と `var(--vscode-...)` は許可し、外部URI schemeと混同しない。表示時と保存時のSVGは最大100,000要素、深さ512までとし、保存時は1要素あたりの属性を最大1,024件に制限する
- Mermaid生成SVGはWebviewへの受け入れとHost保存の双方で5 MiB、PNG保存payloadは16 MiB、`.mmd`保存payloadはUTF-8 512 KiBを上限とする。表示とSVG保存に使う図の寸法は最大辺16,384px、最大64 MiPixel以内へ、PNG rasterizeは最大辺8,192px、最大16 MiPixel以内へ、それぞれ縦横比を維持して縮小する。生成後のPNGが16 MiBを超える場合は保存しない
- Light / Dark / High Contrast に応じた色付きテーマを使い、作者指定styleのないflowchart標準nodeは、Mermaidが解析したshape metadataに基づき開始・終了、入出力、判定、通常処理、データ、特殊処理のrole別固定色で表示する。同じroleは出現順やラベル本文にかかわらず同色とし、赤を意味推測で自動適用しない。色指定のないmindmapは、Mermaid base themeのDark時に中央文字と分岐scaleが黒になる既定挙動を限定的なtheme CSSで補う。中央rootはDarkで濃青背景と白文字、Lightで薄青背景と濃紺文字を使い、文字をfont-weight 600とする。Darkの子node、label、輪郭、branch edgeにはsection別の11色を割り当て、Lightの正常な分岐配色は変更しない。Git graphと共有するtheme variableは変更せず、theme CSSに`!important`を使わないことで作者の`classDef`を優先する。ER図、クラス図など作者の行色指定がない表形式nodeの交互行はDarkで濃紺2色と白文字、Lightで白／薄青と濃紺文字へ固定し、Mermaidのlight theme向け自動補色を使わない
- sequence図では、元sourceに不透明RGB／HEXとして明示された`box` / `rect`背景だけをLight / High Contrast Lightで検査する。固定文字・signal色との4.5:1、通常線色およびactor／border色との3.5:1を下回る場合は、sanitization後の`rect.rect[fill]`を色相を残したまま白方向へ1%刻みで最小限補正する。source宣言色との一致と256領域上限を検証し、Dark系、基準を満たす色、透明色・色名、他図種、flowchartの作者styleは変更しない。補正済み表示は右ペインとSVG / PNG保存へ引き継ぎ、source copyと`.mmd`は原文を維持する
- インラインと右ペインのLight / Darkトグルは全Session Webviewで同期し、最後の明示選択を`globalState`へ保存して別セッション、別プロジェクト、タブ再作成後も復元する。全体値が未設定の初回はVS Codeテーマに追従し、切替時は表示範囲付近の図を再描画して範囲外の図を遅延描画へ戻す。表示面は装飾用グリッドやパターンを持たない単色背景とし、SVG / PNGには描画時テーマに対応する固定背景を埋め込み、`.mmd`は変更しない
- インライン図は会話中のpreviewとして、縦横比を維持したままviewportの横幅と高さへfitして全体構造を表示する。viewport上限は`min(560px, 66vh)`、SVGの高さ上限はviewportのpadding 32pxと追加余白8pxを除いた値とし、極端に縦長または横長でインラインの文字が小さくなる場合は右ペインで詳細を確認する。通常はscrollbarを表示せず、ブラウザのSVG intrinsic size差などで外接矩形が2pxの許容値を超えた場合だけ安全fallbackとしてcard内scrollを有効にする
- 各図の縦線付き左矢印アイコンから非モーダルの右ペインを開ける。デスクトップでは会話領域を残し、Fork / Branch Navigation と同じ通常ホイール／矢印キーのスクロール、ドラッグパン、`+` / `-` / `0` のズーム操作、`Ctrl` / `Cmd` + ホイールのポインター位置基準ズーム、全体表示、元図表示、ソースコピーを提供する。`+` / `-` / `0` はpane open中のWebview全体shortcutとし、文字入力中または`Ctrl` / `Cmd` / `Alt`付きのkeyboard eventは除外する。keydownはForkと同じpane root、`window` capture、既存document keydownから同じhandlerへ集約し、NFKC正規化した`event.key`、既知の`event.code`、最後に曖昧操作を除いたlegacy `keyCode`の順で判定する。日本語配列の`;`単独と`Shift+0`は操作として扱わず、shiftなし`0`だけを100%＋図中央への復帰にする。先頭4 action は元図、全体表示、縮小、拡大の順とし、overflow 時は水平・垂直スクロールバーを表示する。pane内controlの操作後にtheme再描画でDOMが再構築された場合は同じactionへfocusを戻す。pane幅変更とwindow resizeはscaleを変更せず、変更前のviewport中央にある図座標をlayout後も中央へ維持する。自動fitは初回openだけとする。元図表示はsession、timeline card keyのhash、timeline card番号、message番号、ordinal、source hashから組み立てたdiagram keyまで照合し、同じassistantカード内の複数図と同じsourceを持つ複数developerカードを区別する。接続済みの対象図がある場合はtimelineを再描画せずpane展開後の幅で決まった位置へ移動する。狭幅では画面幅を使う
- 右ペイン幅はドラッグまたはキーボードで変更して Webview state に保存するが、open 状態は復元しない。画像プレビュー、Branch Navigation、Agent Runs、page search とは同時に開かない
- インライン表示と右ペインの双方にResumeと同系統の保存split buttonを置く。主ボタンは初期状態で背景込みSVGを保存し、隣接メニューからSVG、最大8,192pxかつ16MPのPNG、元のMermaidソース（`.mmd`）を選べる。最後に選んだ形式は`globalState`に保存して全Session Webviewの主ボタン表示と動作へ反映する。既定名は本文やセッションIDを含めず、user / assistantでは画面のmessage番号を5桁、card内で`01`から始まるordinalを2桁で0埋めした`mermaid-diagram-00015-01`、message番号を持たないdeveloperではtimeline card番号を使う`mermaid-diagram-card-00027-01`形式とする
- Webviewは保存データを生成するだけとし、Extension Hostは現在のpanel sessionとの一致、形式、サイズ、PNG signatureを検証する。SVGはXML構造を走査し、危険要素、`a`要素、event属性、local nameが`base`の属性、外部href / src、style / presentation属性、`<style>`本文だけをコンテキスト別に再検証してから`showSaveDialog`で保存する。Webview sanitizer済みという前提を置かず、`xml:base`、別prefix、protocol-relative指定、入れ子継承による内部参照の外部化を拒否する。通常のlabel textに`javascript:`、`expression(`、`@import`、`url()`などの技術用語が含まれるだけでは拒否しない
- Webview内page searchは図へ置換する前に検索できた元Mermaidソースをtimeline描画世代ごとの仮想検索レコードとして別管理する。ソースをhidden DOM、属性、SVG、永続stateへ複製せず、通常DOM matchと表示順に統合する。検索結果にはrole / message番号、Mermaid label、元ソースsnippetを表示し、activate時は該当カードだけを強調してSVGや右ペインを変更しない。render errorの表示ソースは仮想結果との二重計上を防ぎ、通常コードブロックへfallbackしたソースは従来DOM検索だけを使う
- `THIRD_PARTY_NOTICES.txt`にはMermaid本体に加えてbundleへ到達し得るrequired production dependencyをlicense別に収録する。配布通知はpackage名を重複排除してversionを省き、同一MIT条文は1回に集約する。正確な配置先・version・同名packageの複数versionはpackage-lockと監査テストで保持し、生成JavaScriptに含まれないtype-only package（`@types/*`、`@iconify/types`、`@chevrotain/types`）は通知対象外とする。Mermaid依存更新時はpackage-lockと生成bundleの双方から再監査する
- Fork / Branch Navigation / Agent Runs の図データ保存は対象外とする

### 3.6.7 コードブロックのシンタックスハイライト

- Session Webview のassistant / user / developer fenced code blockと差分カード、およびファイル履歴 Webviewのdiff cardは、Shiki 4.4.3と`scripts/chatViewShiki.entry.js`へ静的登録したローカル文法だけで色分けする。文法はネットワークから取得せず、未知言語、初期化失敗、ハイライト失敗時はコード本文を失わないプレーンテキスト表示へfallbackする
- Webview のビルドでは、`scripts/renderer-grammar-replacements.mjs` が選択した Shiki 文法の直接参照と文法間の静的参照を差し替える。元の定義からの混入を防ぐため、出力を保存する前に、収録した npm パッケージの版、構文定義・テーマ、固定した上流ソースのハッシュを `scripts/renderer-redistribution-inventory.json` と照合する。文法を更新するときは孫依存の出典も確認し、`resources/licenses/` の該当通知と同時に更新する。MPL-2.0 の HCL・Terraform はソース形式とライセンスを VSIX に含める
- 各WebviewのShiki bridgeは、正規化後の言語と完全なコード本文をkeyに、固定4テーマを同時に含むハイライトHTMLをLRUで保持する。上限は128件、keyとHTMLのUTF-16 payload合計4 MiB、単体256 KiBとし、65,536文字を超えるコードは保持しない。DOMは毎回新しく作成する。未知言語・空結果・失敗結果は保持せず、巨大コードの着色・fallbackは従来のままとする。bridge破棄で全件破棄し、複数Webviewの上限は各Webviewの合計となる
- 既存文法に加え、Apache Conf、Windows Batch、Bicep、dotenv、F#、HCL、Kusto、LaTeX、Perl、PL/SQL、ASP.NET Razor、Windows Registry、SSH Config、systemd、TeX、Visual Basicを登録する。`.NET`を単一言語として扱わず、既存C# / PowerShellと追加するF# / Razor / Visual Basicで個別に対応する
- `apacheconf` / `httpd` / `htaccess` は `apache`、`batch` / `cmd` は `bat`、`cc` / `cxx` は `cpp`、`f#` / `fs` は `fsharp`、`cshtml` は `razor`、`jscript` は `javascript`、`vba` / `vbs` / `vbscript` は `vb` へ正規化する。Visual Basic文法が内包する`cmd` aliasよりWindows Batchを優先するため、`cmd`は必ず明示的に`bat`へ正規化する
- SQL方言のうち、`tsql` / `t-sql` / `mssql` / `sqlserver` / `mysql` / `sqlite` / `postgresql` / `pgsql` / `plpgsql` は汎用`sql`へ正規化する。`plsql`は専用文法を使用する。ASP.NET Web Formsの`aspx` / `ascx` / `master`はHTML部分の色分けとして`html`へ正規化し、埋め込みサーバーコードの完全な色分けは保証しない
- Classic ASPの`asp`、Cisco IOS、Junosなど専用文法を登録していないネットワーク機器のconfigは、誤った色分けを避けるためaliasを割り当てない
- assistant Markdownが生成する`language-*` classからは、英数字、`_`、`+`、`#`、`-`を言語名として抽出する。これにより`f#` / `c#`を固定alias mapまで保持する
- user / developer messageの独自fence描画とtool detailの共通コードブロックは、明示された言語IDがある場合だけShiki正規化とcanonical labelを適用する。tool Argumentsの明示`json`は色分けするが、言語未指定fenceとtool Outputは2.11.0と同じラベルなしのプレーンテキストにする。assistant Markdownの既存内容推測は変更しない
- Session Webviewの差分カードとファイル履歴 Webviewのdiff cardは、追加文法と既存aliasに対応する拡張子、Apache / Nginx / SSHの代表ファイル名、`.env.*`、Dockerfile / Makefile派生名、`.ssh/config` / `config.d`、systemd drop-in、Apache / Nginx配下の`.conf`から言語を推定する。汎用`.conf`、LaTeX classとVisual Basic classで衝突する`.cls`、専用文法のない機器configは推測で割り当てない。`.tex`は一般的な用途を優先して`latex`へ割り当てる。Session用と`media/codeLanguageSupport.js`のファイル履歴用mapは静的テストで完全一致を維持する
- Session Webviewの差分カードもhunkの左右単位で実在する行だけをまとめてShiki処理し、追加・削除の反対側にある表示用空欄を混入させず、複数行構文の状態を維持する。片側が200,000文字を超える場合、Shiki出力の行数または各行本文が入力と一致しない場合、初期化・解析に失敗した場合は片側全体をプレーンテキストへfallbackする
- ファイル履歴 Webviewはnonce付きで既存Shiki bundleと`media/codeLanguageSupport.js`を読み込む。diff本文はhunkの左右単位で実在する行だけをまとめて色分けし、各行でhighlighterを再実行しない。既存`isHugeDiff()`に該当するcard、片側が200,000文字を超える場合、Shiki出力の行数または各行本文が入力と一致しない場合、初期化・解析に失敗した場合はプレーンテキストへfallbackする
- ファイル履歴はSession Webviewと同じShiki / Mermaid共通bundleを再利用してVSIX内の文法重複を避けるため、初回表示には同bundleの読み込み・初期化コストが加わる
- Shikiで分割されたtoken `span`はWebview内page searchの検索単位にしない。`media/pageSearchCore.js`が元コードをDOM属性やhidden要素ではなくWeakMapで保持し、コードブロック全体またはdiff一行を論理検索単位として検索する。token境界をまたぐ語句も一件として数え、snippet、anchor、File AI Change Historyのcard内occurrenceは元コードとDOM順から生成する。元コードと表示DOMを写像できないShiki出力は描画時にプレーンテキストへfallbackし、登録後の写像失敗時もmarkなしの論理検索結果として本文と件数を失わない
- Session WebviewのShikiコードブロックでは、空の`code > .line`要素にCSSで`1lh`の最小高さを与え、元コードの先頭・途中・末尾および連続する空行を各1行分表示する。疑似要素や空白文字をDOMへ追加せず、`textContent`、コピー元文字列、Webview内検索の論理テキストとoffsetを変更しない
- info string は既存どおり文字列化、前後空白除去、小文字化、固定alias mapの順で処理する。コード本文を実行せず、本文、session ID、session pathをログへ追加しない。Mermaidの`mermaid` / `mmd` fence、GFM、KaTeXの処理は従来と同じ経路を使う
- Session Viewer のコードブロック、ツール詳細、ターミナル出力では、ヘッダー左端の矢印で行番号、右端の折り返しボタンでソフトラップを切り替える。折り返しボタンは現在の状態を、無効時は横線、有効時は折り返し矢印で示す。`codexHistoryViewer.chat.codeBlock.lineNumbers` と `codexHistoryViewer.chat.codeBlock.wordWrap` はアプリケーション設定で、ともに既定値は `false`。未指定のターミナル出力は従来の折り返しを維持する。各ブロックの上書きは、そのブロックが描画されている間保持する
- セッションビューとファイルの AI 更新履歴の差分にも `chat.codeBlock.wordWrap` を既定値として使う。共通のアイコンでハンクごとの折り返しを切り替え、個別に設定した状態を優先する。左右の本文と行番号の高さを揃え、表示上の折り返しを検索やコピーの原文に加えない
- Shiki の論理行を再利用し、プレーンコードは行番号の初回表示時にだけ行を作る。番号は論理行あたり1つで、折り返しは CSS で行う。コード内の選択コピー、コード全体のコピー、ページ内検索、Markdown 出力は表示オプション変更後も元のテキストを使う
- 折りたたみ可能なメッセージは、VS Code 標準の右クリック項目と変更可能なキーバインドで開閉できる。既定の `Ctrl+Alt+Shift+Enter`（macOS は `Cmd+Alt+Shift+Enter`）は、フォーカス中のカードまたは単一カード内の選択を対象とする。通常メッセージの開閉では対象カードだけを変更する。中クリックの `codexHistoryViewer.chat.middleClickMessageFolding` は既定で無効で、ダブルクリックは閉じたカードの背景でのみ展開する。右クリック対象は現在のカードに紐づく一時トークンで照合する

### 3.6.8 assistant Markdown 表

- Session Webview のassistant Markdown表は、見出しを太字と下罫線、データ行を見出しより広い上下余白と控えめな行間罫線で表示する。列間は24pxとし、表全体はメッセージ幅を使い、収まらない場合は表の範囲だけ横スクロールできる
- 表の右上にはhoverまたは`focus-within`で表示するコピーbuttonを置く。buttonは非表示時もtab順から外さず、localized tooltipと`aria-label`を持ち、`prefers-reduced-motion`ではopacity transitionを無効にする。High Contrastでは見出し・行・buttonに`contrastBorder`を使う
- コピー内容は表の表示文字列やHTMLではなく、元assistantメッセージ内の当該表だけのMarkdown原文とする。`markdown-it`の`table_open.map`と元文字列のline offsetから範囲を求め、末尾の改行を1つだけ除く。複数表と`::code-comment{...}`で分割されたMarkdown segmentはそれぞれ独立して対応付ける
- 表原文はDOM属性、hidden DOM、永続stateへ複製せず、表要素をkeyとする`WeakMap`で保持する。tokenとDOM表の対応数またはline mapが不正な場合は表の表示を維持してcopy buttonだけを出さない
- copyは既存のtext-only clipboard messageを使う。Extension Hostは空でない文字列だけを受け付け、clipboard書き込み失敗時は本文、path、例外詳細をログへ出さず、Webviewへ失敗通知を返してlocalized toastを表示する。HTML / TSV / CSVコピーは対象外とする

### 3.6.9 Codex の回答内にある追加の依頼候補

- Codex の assistant 本文の `:codex-followup[表示文]{prompt="指示"}` は、表示文だけを既存 Markdown として表示する。埋め込まれた prompt や追加属性を表示・検索・本文コピーへ含めず、指示送信の操作は追加しない
- 共通 message extractor の添付抽出前と async assistant 本文の投影に適用し、Chat、Search、preview、Markdown transcript、Resume / Handoff を揃える。text item をまたぐ記法も扱い、画像 item の順序は維持する
- user / developer、Claude Code、tool 出力、コードフェンス、インラインコード、エスケープされた記法は変更しない。引用行とインデントコードも保守的に保持する。未完結・不正・空の候補と、65,536 UTF-16 code units を超える directive は原文を保持する
- raw JSONL、メッセージ番号、履歴同一性は変更しない。正規化前の本文を保持した検索・解析の派生cacheは再構築する。後続の対応を含む現行versionは3.4節を参照する。この記法への対応自体ではnpm依存、翻訳キー、Webview messageを追加しない

### 3.7 設定（`codexHistoryViewer.*`）

- `sources.enabled`
- `sessionsRoot`
- `codex.archivedSessions.enabled`
- `codex.archivedSessionsRoot`
- `codex.compressedSessions.enabled`
- `claude.sessionsRoot`
- `claude.nativeBookmarks.enabled`
- `agentRuns.enabled`
- `branchNavigation.enabled`
- `handoff.enabled`
- `preview.openOnSelection`
- `preview.maxMessages`
  - 詳細ツールチップ用に取得する user / assistant メッセージ数の上限であり、表示保証件数ではない。VS Code の native hover は高さをウィンドウ高のおよそ 50% に制限するため、長い tooltip では取得済みメッセージの一部が表示範囲外になる
- `preview.tooltipMode`
- `search.defaultRoles`
- `search.indexToolContent`
- `search.caseSensitive`
- `search.maxResults`
- `fileChangeHistory.explorerContextMenu.enabled`
- `webview.restoreAfterReload`
- `history.dateBasis`
- `history.titleSource`
- `history.startupMode`
- `history.defaultViewMode`
- `history.defaultProjectDisplay`
- `history.defaultProjectScope`
- `pinned.startupMode`
- `pinned.defaultProjectDisplay`
- `pinned.defaultProjectScope`
- `sessionRow.showTimestamp`
- `sessionRow.showProject`
- `autoRefresh.enabled`
- `autoRefresh.debounceMs`
- `autoRefresh.minIntervalMs`
- `chat.openPosition`
- `chat.performanceMode`
- `chat.toolDisplayMode`
- `chat.userLongMessageFolding`
- `chat.assistantLongMessageFolding`
  - 各設定の `manual` は「手動のみ」。通常表示では `always` と同じ長さで対象を判定し、初期表示を展開する。手動で閉じた状態と差分の個別折り返しは、設定変更などで同じセッションのモデルを再配信しても保持する。しおりと固定プロンプトから移動するときは折りたたみを保持し、検索で隠れた箇所を選んだときは対象の本文を展開する。
- `chat.stickyUserPrompt`
- `chat.turnTimeline.mode`
  - `task_complete` に正規のエラーが記録された Codex ターンは「失敗」と表示し、Insights の成功・中断件数から除く
- `chat.turnQuota.windows`
- `images.enabled`
- `images.maxSizeMB`
- `images.thumbnailSize`
- `resume.openTarget`
- `resume.codexMethod`
- `resume.claudeMethod`
- `ui.language`
- `ui.timeGuide.enabled`
- `ui.alwaysShowHeaderActions`
- `debug.logging.enabled`

`sessionRow.showTimestamp` / `sessionRow.showProject` はapplication scopeのbooleanで、既定値はいずれも`true`とする。不正値または未設定値は`true`へ戻す。History、Pinned、Searchのセッション親行だけに適用し、Search hit行、missing pin、Project / date / group nodeには適用しない。日時を非表示にしてもSearchのhit件数は残し、Projectを非表示にしてもAgent情報、Archived、Hidden、タグは残す。関連付け済みセッションのProject表示は従来どおり関連付け後のalias / display CWDを使う。`full` / `compact` tooltipのmetadataと、`titleOnly` tooltipへ渡す完全な行表示には非表示情報を保持する。設定変更時は現在の検索結果を再検索・消去せず、3ビューだけを再描画する。

CLI 再開用の実行ファイルパス設定は追加しない。CLI executableの存在やPATH可用性は事前判定せず、新しい統合ターミナルへ再開コマンドを入力する。CLIがない場合のエラーは、利用者がEnterを押した後のterminal / shellへ委ねる。

## 4. 実装要点

### 4.1 セッション探索

- `src/sessions/sessionDiscovery.ts`
  - Codex は `rollout-*.jsonl` を再帰走査で収集し、圧縮履歴設定ONなら `.jsonl.zst` も含める。同名両形式は非圧縮を優先する
  - Codex source と Codex archived sessions が有効な場合は archived root も同じ再帰走査対象にする
  - 収集結果には `rootKind` / `rootPath` を付与し、通常 Codex と archived Codex を区別する
  - Claude Code は通常の2階層JSONLに加え、`<project>/<owner>/subagents/**/agent-<agentId>.jsonl`を対象にする。agent ID、各path要素、root内のrealpathを検証し、symlink / junctionはたどらない。ディレクトリ深さ35を超える探索はpartialとして報告する
  - 有効rootまたは再帰走査中のsubtreeを読み取れなかった場合は失敗scope数を返し、空inventoryと区別する。root自体のFileNotFoundだけは存在しないsource rootとして扱う

### 4.2 セッション要約

- `src/sessions/sessionSummary.ts`
  - Historyのcache missでは物理JSONLを1 streamで走査し、`session_meta`、最終activity、Claude native title、上限付きpreviewを同じparse結果から構築する。単独のmeta読取とlogical preview APIは他用途および`history_base`二段階処理用に維持する
  - scanはphysical lineごとにキャンセルを確認し、空行・破損行を飛ばす既存規則を維持する。`history_base`のlogical / physical line indexは後段のlogical readerで継続する
  - `DiscoveredSessionFile` の root 情報から `storage.archiveState` と `rootKind` を設定する
  - Codex は session id から identity key を作り、path が active / archived 間で変わっても同一 session として扱えるようにする
  - `user` / `assistant` メッセージを先頭から最大 `preview.maxMessages` 件だけ読んでスニペットを作る
  - 大きすぎるコンテキスト断片は一覧スニペットから除外する
  - Claude Code のネイティブタイトルは `custom-title -> ai-title -> rename -> summary` の優先順で抽出する

### 4.3 履歴キャッシュ

- `src/storage/cacheFiles.ts`
  - 現行の履歴キャッシュ名 (`cache.v9.json`) と検索インデックス名 (`search-index.v3.jsonl`) を一元管理する
  - 旧データ削除の旧世代判定も同じ定数と pattern を使い、現行ファイルを保護する
- `src/storage/jsonStorage.ts`
  - `readJsonDetailed()` は JSON 読み込み結果を `ok` / `missing` / `parseError` / `readError` として返す
  - `readJsonOrDropCorrupt()` は parse error のときだけ対象 JSON を best-effort で削除し、履歴キャッシュなどの JSON 保存先で利用する。検索専用 JSONL は `src/storage/searchIndexStorage.ts` の `readSearchIndex()` を使い、認識済み形式の構文破損だけを削除する
  - read / delete result は `errorName` だけを保持し、JSON 本文や path を含み得る `errorMessage` は保持しない
  - `writeJson()` は同一ディレクトリの一時ファイルへ書いてから rename し、rename 失敗時は `beforeCommit` を再確認してから直接書き込みへフォールバックする。フォールバックの成功 / 失敗にかかわらず一時ファイルを best-effort で削除する
- `src/services/historyService.ts`
  - `cache.v9.json` を読み書きする。ファイル名は `src/storage/cacheFiles.ts` の共通定数を使う
  - 要約の再利用には3.4節の`SUMMARY_CACHE_ALGO_VERSION`との一致を要求する。本文・添付の正規化、Codexの指示編集、Claude端末入出力の分類などの修正前に生成した要約は、ファイル自体が未変更でも再生成する。outer cache version `9`とファイル名は変更しない
  - 有効な cache context から `HistoryIndex` を復元し、初回表示を先に完了できるようにする
  - cache 読み込み時の parse error は cache を削除して `null` 扱いにし、read error は削除せず `null` 扱いにする
  - 変更のないファイルはキャッシュ済み `summary` を再利用する
  - ファイルごとの `stat` / キャッシュ判定 / `buildSessionSummary` は最大 4 並列で処理し、同じrefresh内で検証済みのfile stampをsummary構築へ渡してcache miss時の重複`stat`を行わない
  - cache missのscan後にmtime / sizeを再確認する。変化時は一度だけ再走査し、二度目の変化、scan中の消失、または不完全discoveryでは候補全体を公開・保存しない。`history_base`はlogical planの各segment stampを安定済みphysical inventoryと照合し、固定したsegment sizeを超えて読まず、実際にlogical previewを読んだsegmentを読取後に再確認する。logical読取失敗または読取中の変化でも候補全体を非公開にする。通常refreshは`skippedIncomplete`、strict rebuildは失敗として扱う
  - presentation、inventory、durable cacheを独立fingerprintで比較する。完全no-opでは既存`HistoryIndex`とgenerationを維持し、cache書き込み、Index用Map再生成、History / Pinned Tree通知を省略する
  - mtime / sizeだけが変わり表示内容が同じ場合はinventoryだけを更新し、cache保存失敗時はdurable fingerprintを進めず次回refreshで再試行する
  - `HistoryIndex.byCacheKey` を構築し、`findByFsPath()` は `Map` で引く
  - `HistoryIndex.byIdentityKey` を構築し、active / archived 間の path 移動や pin 追従に使う
  - active と archived に同じ identity がある場合は active を優先して dedupe する
  - 同一Codex会話の指示編集では、検証済みの編集子孫を祖先より優先し、兄弟の編集履歴は物理rolloutの作成順でメインを決める。cache復元時も同じ規則を適用し、旧ファイルは`historySources`へ残す
  - 最終的な一覧はローカル日付 / 時刻順で降順ソートする
  - `history.titleSource` に応じて `displayTitle` を後段で解決する
- `src/sessions/codexRolloutRevisions.ts`
  - 同じ会話ID・identity・保存root・archive内の編集関係、現在のメイン、旧物理履歴の参照を共通化する
  - 祖先の探索は最大32段に制限し、通常Forkや無関係なコピーへ同一会話の編集関係を適用しない。ナビゲーション用の仮identityはsnapshot内だけで使う
- `src/services/sessionTitleOverrideStore.ts`
  - カスタムタイトルを VS Code `globalState` に保存する
  - 本家の Codex / Claude Code 履歴ファイルは変更しない
  - セッション ID が取れる場合は `source:id:<sessionId>`、取れない場合は `source:path:<fsPath>` をキーにする
- `src/services/projectAliasStore.ts`
  - プロジェクト別名を VS Code `globalState` に保存する
  - 本家の Codex / Claude Code 履歴ファイルは変更しない
  - `normalizeProjectKey(cwd)` をキーにし、source に依存せず同じ CWD の別名を共有する
  - CWD 空、`CWD なし` 疑似プロジェクト、最大長超過、payload 不整合を保存 / 復元時に拒否し、入力中の制御文字はサニタイズする
  - 初回参照時に検証済みentryをprocess-local `Map`へ構築し、以後はMemento値の参照が変わった場合だけ再構築する。read APIはcopyを返し、保存中は直前の公開値を維持する
  - 別名の設定・削除・空入力による削除を同じキューで直列化し、キュー内の最新値から変更候補を作る。保存失敗は呼出元へ返し、後続操作は継続する
- `src/services/codexTitleStore.ts`
  - Codex の `session_index.jsonl` と `codex-title-cache.v1.json` を使ってネイティブタイトルを解決する
  - 既知セッションだけを保持しつつ、古い Codex タイトルを軽量キャッシュとして残す
- `src/sessions/sessionTitleResolver.ts`
  - `generated` / `nativeWhenAvailable` の設定値に応じて `displayTitle` を決定する
  - カスタムタイトルがある場合は `displayTitle` として最優先する

### 4.3.1 性能計測基盤

- `src/performance/performanceCounters.ts`
  - History、Search、Analysisの処理時間、I/O、JSONL、cache、公開、応答性、memoryを固定名の集計counterだけで測定する
  - 計測sinkがない通常実行ではprobeとcounter setを生成せず、path、session ID、本文、query、fingerprintを計測sampleへ含めない
  - `statCount`とscan後の安全確認`postScanCheckCount`を分離し、stream、logical / physical line、parse、cache write、Map / snapshot生成と合わせて比較する

### 4.4 自動更新

- `src/services/autoRefreshService.ts`
  - 履歴の自動更新設定 (`codexHistoryViewer.autoRefresh.enabled`) が `true` のときだけ FileSystemWatcher を作成する
  - Codex は `**/rollout-*.jsonl`（圧縮履歴設定ONなら `**/rollout-*.jsonl{,.zst}`）、Claude Code は `*/*.jsonl` と `*/*/subagents/**/agent-*.{jsonl,meta.json}` を監視する。子のsidecar作成・変更・削除は同じscopeのJSONLへの更新通知に変換する
  - Codex source と Codex archived sessions が有効な場合は archived root にも同じpatternのwatcherを作成する
  - watcher root signature には `rootKind` を含め、通常 Codex と archived Codex の root を区別する
  - watcher イベントは即 refresh せず、変更された `fsPath` を pending 集合に入れて debounce / min interval を適用する
  - refresh callback には変更された `fsPath` の配列を渡す
  - open auto-refresh target の polling は、normalized path で重複除去し、対象ごとに既存の1回の `stat` から mtime と size を読む。初回正常確認も一度だけ pending に登録し、監視開始前や遅延復元中の追記を補う。以後は size の増減、1msを超える mtime の増減、regular file の消失を次回 refresh の変更として扱い、無変更の polling で refresh を繰り返さない
  - pending path ごとに watcher / polling を受理した process-local 時刻を保持し、`observedAt + debounceMs` を quiet deadline とする。refresh 中に到着した変更は次 generation に残し、失敗時は新しい受付時刻で再試行する
  - polling の起動条件と間隔 (`debounceMs / 2`、下限500ms、上限2秒) は変更せず、size 比較用の追加 `stat` や全履歴 scan を行わない
  - `History` view が非表示かつ自動更新オンのセッションタブが開いていない場合、または VS Code ウィンドウが非フォーカスの場合は timer を止めて pending を保持する
  - `vscode.window.state.focused` と `onDidChangeWindowState` により、フォーカス中のウィンドウだけ自動 refresh を実行する
  - 自動 refresh は `refreshHistoryIndex(false)` を行い、change maskに応じたview / title更新と、変更pathに対応する対象セッションタブ更新を行う。Search 結果のクリアや検索インデックス再構築は行わない
- `src/extension.ts`
  - 自動更新 consumer は `History` view が表示中、または `ChatPanelManager` に自動更新オンの開いているセッションタブがある場合に存在するとみなす
  - History refreshのchange maskを使い、session presentationとproject association表示のどちらも変わらない場合はHistory / Pinned Treeの再描画とtitle再解決を省略する。Status時刻と変更pathによるopen panel更新は独立して維持する
  - `historyView.onDidChangeVisibility`、セッションビュー consumer 変更イベント、`onDidChangeWindowState` で `AutoRefreshService` の実行条件を更新する
  - ウィンドウのフォーカス復帰時は、staleness expiry や更新中のフォーカス喪失などにより保留された、ready済みの可視・非表示セッションタブの更新を1回だけ再評価する。可視タブは現在revisionのlayout gateを維持し、保持された裏タブには可視レイアウトACKを要求しない。読み込み中なら既存キューへ集約し、完了後に現在modeで再開する
  - 初回 History 読み込み完了時は、先行復元したセッションタブのタイトルと再開 presentation を再評価する。キャッシュ表示後の初回背景 refresh でも、tree presentation の差分有無にかかわらず再開 presentation を再通知する。未 ready のタブは初回 `sessionData` で現在の index を参照する
  - `codexHistoryViewer.manageProjectAlias` / `setProjectAlias` / `clearProjectAlias` を登録し、Project node 文脈がない direct / UI command では active project を推定せず no-op にする
  - プロジェクト別名の変更後は view description と tree view を更新し、`refreshHistoryIndex(false)` と `chatPanels.refreshTitles()` は呼ばない
- `src/chat/chatPanelManager.ts`
  - セッションタブごとに `autoRefreshMode` と `pendingAutoRefresh` を保持する
  - `codexHistoryViewer.webview.restoreAfterReload = true` のときだけ `codexHistoryViewer.chat` の `WebviewPanelSerializer` を登録し、Reload Window / VS Code 再起動後も session path、panel kind、detail mode、自動更新 mode を復元する
  - Webview serializer 復元時は、最後に見ていた scroll 位置も `scrollY` / `topMessageIndex` として保存し、復元後に同じ message 付近へ戻す
  - Webview 復元設定は実験的な opt-in 設定として既定無効にし、VS Code の復元遅延により同じ履歴を再度開いたときにタブが重複する場合があることを設定説明で明示する
  - serializer 復元時も通常生成と同じ `webview.options`、HTML、`onDidReceiveMessage`、`onDidChangeViewState`、`onDidDispose` を再アタッチする
  - 開いているセッションタブは裏タブでも自動更新対象にする。readyかつ自動更新オンの保持Webviewは非表示中もlive activityを継続観測中として扱い、background refreshで`liveRunningTurnId`を可視性だけでは除去しない
  - `refreshAutoRefreshPanels(changedFsPaths)` は変更されたセッションファイルに対応するセッションタブだけ再読み込みする
  - Webview がまだ ready でない場合のみ `pendingAutoRefresh` として保持し、ready 後に 1 回反映する
  - live turn の activity observation は normalized session path ごとに process memory だけへ保持し、auto-refresh mode が `off` の path、session switch、panel dispose、archive 移動、file missing、manager dispose で破棄する
  - running を付与した panel には最終 activity から30分を超える時刻の one-shot expiry を設定する。新しい有効 record の進行で期限を延長し、windowフォーカス中かつreadyなら裏タブでもbackground再評価する。非フォーカス、not-ready、再読込中はpendingとして次の実行可能時に1回だけ再評価する
  - Webview 内検索は入力ごとの即時 DOM 全走査を避けるため短い debounce を入れ、Enter / 前へ / 次へ / query クリアは即時反映する
  - 新規セッションタブ、または別セッションへ差し替えた再利用タブは `off` から開始する
  - 同じセッションの既存タブは自動更新モードを維持する
  - Webviewへ渡す最終`ChatSessionModel`を`src/chat/chatRenderFingerprint.ts`で直列化し、version付きSHA-256 fingerprintを追加する。直列化またはhash計算失敗は本文表示を失敗させずfingerprintなしで配送する
  - HostからWebviewへ送る自動更新要求だけがboundedなbooleanをreload request / responseで往復する。Hostはstrict booleanかつpanelのauto-refresh modeが`off`ではないことを再検証し、手動再読み込みを無変更render省略の対象にしない
- `media/chatView.js`
  - モデルfingerprintを厳密に検証し、同一session、`preserveUiState`、transitionなし、同一描画keyの場合だけtimelineの`render()`、page search content revision更新、temporary expansion消去を省略する
  - full renderが正常完了した時だけ現在の描画keyをcommitし、render途中の失敗や不正fingerprintからstale DOMを正当化しない

### 4.5 検索インデックス

- `src/services/searchIndexService.ts`
  - `search-index.v3.jsonl` を管理する。ファイル名は `src/storage/cacheFiles.ts` の共通定数を使う
  - `SEARCH_INDEX_FILE_VERSION`（現行値は3.4節参照） とし、archive context / file change hints / attachment metadata / request interruption filtering / user instructions filtering / Codex session-start protocol context filtering / Claude Code local command output filtering / 現行Codex pasted-file形式 / Claude pasted・truncated inputの本文・添付分離 / 本文保持専用照合 / Claude cross-session受信のrole補正 / Codex配列tool outputとstandalone response item / Codex `history_base`論理履歴 / Codex `item_completed` / `FileChange`のfile change hint / Codex非同期質問、Claude子履歴の保全参照と自動終了分類、音声参照の誤画像分類修正に未対応の既存インデックスは再構築対象にする
  - ファイル内 cache version が一致しない場合は既存インデックスを破棄し、次回検索時に再構築する
  - 検索インデックス読み込み時は、認識済み形式のJSON構文破損・必須レコード欠落によるEOFを `parseError` に分類した場合だけインデックスを削除して `null` 扱いにし、次回検索時に再構築する。未知形式・schema不正や、不正UTF-8を含む `readError` は削除しない
  - セッションごとに `mtime` / `size` を持ち、差分更新する
  - 更新・保存用Maintenance state、immutableな意味世代Read snapshot、ensureごとのacquisition ticket、consumerごとのscan readerを分離する。`ensureUpToDate`はsnapshot/ticketの組を返し、この時点では読取リソースを取得しない。全hitやmtimeだけの変更でmessages / hintsが構造同値なら同じsnapshot objectを再利用し、ticketはそのensureの検証済みentry集合へ結び付ける
  - 検証済みentryの本文は全規模でprivateなUTF-8 Buffer群へ保持し、検索・保存で必要なentryを復号する。File AIの本文照合は通常メッセージを復号せず、必要なtool本文だけを走査する。復号配列・要素は不変だが、呼出し間の配列参照同一性は要求しない。snapshot objectの再利用と旧snapshotの内容不変性は維持する
  - 初期file / logical plan observationは共有cursorを持つ最大8 workerで並行化し、同一sessionのJSONL scanと公開順は直列のまま維持する。キャンセル後は新しいstatを発行せず、発行済みworkerの完了を待つ
  - index context に `codexArchivedSessionsRoot` と `includeCodexArchived` を含め、archived root / 有効状態の変更を検知する
  - JSONL をストリーミングで読み、検索対象メッセージ列を構築する
  - `search.indexToolContent` に応じてツール名 / 引数 / 出力を検索インデックスへ入れる範囲を変える
  - Codex の `custom_tool_call` は既存 tool 検索と同じ `role: tool` / `source: toolArguments` 粒度で、軽量メタだけを入れる
  - Codex の `custom_tool_call_output` は `toolCallsAndOutputs` のときだけ `role: tool` / `source: toolOutput` として短い実行メタと画像添付metadataを入れる。配列内`input_text`の全文は入れない
  - 完了済みCodex非同期質問はassistant messageとして一度だけ索引化し、`request_user_input_async` / `new_context`の制御callと対応output、`realtime_item`、context管理eventは索引化しない
  - Codex の通常 `function_call_output` は string と `input_text` / `input_image` 配列を共通抽出し、`toolCallsAndOutputs` のときに本文と画像添付metadataを入れる
  - Codex の `local_shell_call` / `web_search_call` / `image_generation_call` は許可した action/prompt metadataをtool callとして扱い、shellの`env` / `user`と生成画像のBase64は保存しない
  - `conversationOnly` のときは `custom_tool_call` の callId 紐付けだけを維持し、検索用メタ生成は行わない
  - `extractCodexMessageContent()` / `extractClaudeMessageContent()` を使い、clean text と attachment metadata を検索対象へ入れる
  - `buildAttachmentSearchText()` は attachment label、path、MIME type、file kind、Claude Code text document の上限内 text を返す
  - PDF / Office / binary / base64 document の本文と、Codex file reference の参照先ファイル本文は検索インデックスへ入れない
  - 旧キャッシュに `indexToolContent` がない場合は `toolCallsAndOutputs` とみなし、既定設定のままなら不要な再作成を避ける
  - `cleanupOrphanEntries()` で現在の履歴に存在しない cacheKey を削除する
  - JSONL再構築後にleaf stampとlogical planを再観測し、変化時は一度だけ再走査する。二度目も変わる場合は当該keyを今回のRead snapshotから省略して旧Maintenance entryを維持し、他sessionの安定した更新は保存・公開する
  - FileNotFoundは再確認できた場合だけ該当entryを削除し、permission、sharing violation、未知I/O errorでは既存entryを保持する。対応する旧entryがないtransient、または再利用stateがないstrict経路では不完全indexを成功公開しない
  - `forceRebuild` 指定時は専用working stateで最初から作り直し、atomic保存成功後だけprocess-local stateを置き換える

2.20.1（2026-11-07）では、検索専用の `src/storage/searchIndexStorage.ts` で有界JSONLを読み書きする。本文・ファイルパス・任意長メタデータをUTF-16単位のchunkへ分け、元のメッセージ境界とIDを復元する。検索計算版35、抽出範囲、immutable snapshot、保存成功後の公開は維持する。

- `file:` URIはNodeの逐次I/Oを使い、索引全体やセッション全体の文字列化を行わない。別URIは `workspace.fs` のbyte bufferを使うため総byte量のメモリは必要だが、全体文字列は作らない
- 全レコードと末尾件数を検証してから採用する。未知形式・schema・context不一致は非削除で再構築する。認識済み形式で、UTF-8復号に成功した行のJSON構文破損、または必須レコード欠落によるEOFだけを `parseError` として破損削除する。不正UTF-8（多バイト文字途中の切断を含む）・権限・資源エラーは `readError` として削除せず、キャンセルは伝播する。完全な最終レコードに改行がないだけでは破損としない
- 旧 `search-index.v2.json` の内容は元履歴から再構築する。旧形式の生成物は設定の「旧データを削除する」で確認後に削除できる
- 同一ディレクトリの完成した一時ファイルをcommit guard後に公開する。rename失敗時のcopy／直接write fallbackは従来同様best-effortであり、全entryの常駐メモリ、単一messageの実行環境上限、process間last-writer-winsは変更しない

2.20.2では、上記の保存形式を維持して検索本文の常駐表現とローカルI/Oを更新する。

- `src/services/packedSearchMessages.ts` がentry単位の本文を分割UTF-8 Bufferと数値metadataへ保持する。孤立サロゲートは元のUTF-16位置・値を疎保持して復号時に補正し、BOM・NUL・絵文字を含む元文字列を完全に復元する。番号は浮動小数点の値域を維持し、本文配列の強参照cacheは持たない
- 通常検索は`openReader(ticket, options)`の非同期message列挙を使い、File AIは同じ検証世代のhint/tool本文だけを取得する。consumerごとにreaderを取得してfinallyで解放し、File AIの精密解析/追加ページや、ensureだけの再構築ではreaderを保持しない。sourceを復号前に選別し、byte断片のUTF-8復号とUTF-16補正中にも取消を確認する。本文照合は一件全体の小文字化を保ち、Unicodeの文脈依存による意味の変更を避ける
- packはchunkごとに取消を確認し、長い処理ではevent loopへ制御を戻す。読込entryは既存の型・値検証後にその場でpackし、全indexのraw本文を蓄積しない。変換hookの例外はファイルのJSON破損と区別し、cacheを削除しない
- 読込headerとcontextのschema検証後、serviceの現在計算版・正規化contextをentry解析前に照合し、不一致は非削除のcache missとして本文解析・packを省く。同期predicateはfreezeしたmetadataコピーを受け、例外を非破壊readError、取消をそのまま伝播し、拒否時もstreamを解放する。nativeの有界read-aheadと他providerの従来全量readは残る
- `file:` とローカルな `vscode-userdata:` はNodeの逐次I/Oを使う。userdataはfile URIへ変換してからnative pathを解決し、UNC authorityを含めread/write/copy/cleanupの参照先を揃える。他のproviderは従来のbyte buffer経路を維持する
- 保存時は各entryの本文を一度取得して列挙する。保存形式番号1と検索計算版36は維持し、この内部表現変更だけで再構築を要求しない。commit前の取消・失敗は旧currentを保ち、保存成功後の取消ではdiskと同じ新currentを公開する。取得済み旧snapshotの内容は変えない
- V8 heapの本文常駐を減らすが、外部Bufferを含む総メモリと旧・新世代の同時保持は残る。単一entryの構築・同期復号の一時メモリ、単一messageの実行環境上限、process間last-writer-winsも維持する
- 通常検索とFile AI候補順位は同じsnapshotを使う。File AI精密カードとHistory Insightsの解析は元履歴が正本であり、全cache再構築のHistory→Search→Analysisと成功後の表示反映を維持する
- File AI候補の列挙・hint照合・本文走査・安定ソートは同じ取消tokenで協調実行する。検索語は最初の実tool本文照合時だけ生成し、関連付けpath・variantの生成と重複除去にも取消確認を通して操作内で再利用する。日時優先、同時刻のscoreとpath、完全同値の入力順、0点候補の保持は従来どおり。パネルはawait後に世代・取消・mainlineを再確認し、古い結果を解析・公開しない。単一の文字列結合・小文字化・includes等のネイティブ演算中の割込みは保証しない

### 4.5.1 File AI Change History 実装

- `src/fileHistory/fileChangeHistoryService.ts`
  - ファイル単位 AI 更新履歴の候補抽出、精密 diff 解析、ページングを担当する
  - 検索インデックスの `fileChangeHints` は候補順位付けの補助として使う
  - 最終的な diff card は必ず元のローカルセッション JSONL を読み直して生成する
  - Codex は旧形式の `patch_apply_end` と新形式の `item_completed` / `FileChange` を共通正規化し、`apply_patch` 入力との重複に加えて移行期に両形式が同じ変更を表す場合の重複 diff も避ける
  - 新形式の `FileChange` は `status === "completed"` の場合だけ成功として扱い、旧形式は明示的な失敗情報がない履歴との後方互換性を維持する
  - `apply_patch verification failed` など失敗出力がある場合は成功 diff として扱わない
  - Claude Codeは共通の `claudeFileChanges` trackerで `Edit` / `MultiEdit` / `Write` の結果とBashの `bashEditDiff` を正規化する。失敗・未適用・中断を除外し、Writeの更新は結果の変更種別・差分・変更前本文に基づいて復元する。結果欠落は未確認、共有差分と部分取得は注記付きで表示する。空ファイルの確定した作成・削除は0行の変更として表示できる
  - Claude Codeの可視メッセージ番号はChatと同じ `extractClaudeMessageContent` を画像読込無効で使い、非空本文または添付があれば1件だけ進める。添付のみ行の後続patchでも番号とbookmark groupを一致させ、pastedの保護と利用不可カードを維持する。カードは元JSONLから生成するため、永続カードcacheの移行は行わない
  - 絶対パス、workspace 相対パス、session cwd 相対パス、move / rename の before / after path を正規化して照合する
  - Windows では大小文字差と区切り文字差を吸収する
- `src/fileHistory/fileChangeHistoryPanelManager.ts`
  - ファイル履歴 Webview の作成、再利用、reload、load more、通常履歴 Webview への reveal を担当する
  - nonce付きで`media/codeLanguageSupport.js`と既存`media/chatViewShiki.bundle.js`を読み込み、外部通信なしでdiff構文色分けを提供する
  - 初回読み込みと追加読み込みで `state.cards` を更新する直前に、読み込み済み card 全体を変更時刻昇順で安定 sort する
  - `codexHistoryViewer.webview.restoreAfterReload = true` のときだけ `codexHistoryViewer.fileChangeHistory` の `WebviewPanelSerializer` を登録し、Reload Window / VS Code 再起動後も対象ファイルと読み込み済みカード件数を元に再読み込みする
  - Webview serializer 復元時は、最後に見ていた card anchor を `scrollAnchor` として保存し、復元後に同じ card 付近へ戻す
  - serializer 復元時は対象ファイルが存在し、保存された workspace root が現在の workspace に含まれる場合だけ復元する
  - panel key は workspace folder + file path で構築し、同じファイルは既存 Webview を再利用する
  - 同じファイルで再実行した場合は検索状態、scroll、cursor を初期化する
  - hidden から戻っただけでは Webview state を保持する
  - `loadMore` は世代管理と `CancellationTokenSource` で古い結果の混入を防ぐ
  - `履歴で開く` は同じ履歴の既存タブを一時／専用の保持方法と元のエディタグループを維持して使い、`patchEntry` reveal target で該当 diff card へフォーカスする。未表示の場合だけ現在グループへ専用タブを作る
  - `patchEntry` reveal target では通常履歴 Webview を summary mode のまま開き、対象 diff entry の詳細だけを必要時に読み込む
  - `sendModel` では `initial` / `reload` / `loadMore` の reason を Webview へ渡し、初回・再読み込み時の追加履歴案内と load more 完了通知を分ける
- `src/fileHistory/fileChangeHistoryTypes.ts`
  - File AI Change History 用の source、card、query、reveal target などの型を定義する
- `media/fileChangeHistory.js` / `media/fileChangeHistory.css`
  - 大量の差分カードは短い処理に分けて組み立て、最新の描画が完了してから差し替える。初期状態で閉じている大きな差分は展開時に本文を作り、折り返しの行高は表示対象のハンク全体で測定と反映を分ける
  - ファイル履歴 Webview のヘッダー、source toggle、検索、diff card、load more、空状態、stale banner を描画する
  - diff card は通常履歴 Webview の diff card と同じ before / after column、行番号、追加 / 削除表示を使う
  - diff cardの言語は`media/codeLanguageSupport.js`で対象パスから推定し、hunkの左右単位でShiki処理してVS CodeのLight / Dark / High Contrastテーマへ追従する。huge diff、200,000文字超過、行数・各行本文不一致、Shiki失敗時はプレーンテキストへfallbackする
  - loading 表示の fallback はタイトル文言を流用せず、`l10n/bundle.l10n.*` の loading 文言を使う
  - 検索は読み込み済み card だけを対象にし、追加読み込み後は自動で再検索する
  - Webview 内検索の検索結果は、所属 card の mixed timeline 番号 `#N` を常時表示し、diff 本文 hit では `変更前 L...` / `変更後 L...` の行番号 badge を併記する
  - source toggle 後も検索結果 badge の `#N` は mixed timeline 番号として維持し、`続きを読み込む` 後は View 内の `#N` と同じ基準で再計算する
  - `model` message 受信時に `card.id` から mixed timeline 番号を引く Map を作り直し、card header、date guide、検索結果 badge、source toggle 復元の近傍計算で同じ番号を使う
  - mixed timeline lookup は `card.id -> index` と `card.id -> card` を O(1) で引ける形にし、`resetUi` で `model` を残す場合は Map だけを空にしない
  - Webview 内検索の diff 行番号 badge は、通常幅では `変更前 L...` / `変更後 L...` を表示し、検索パネル幅が不足する場合は CSS container query で visible text を `L...` に圧縮する。圧縮時も tooltip / aria-label には変更前 / 変更後を含める
  - Webview 内検索の compact badge 切り替えは render 後の overflow 測定ではなく検索パネル幅だけを基準にし、`scrollWidth` / `clientWidth` の layout read を行わない
  - Webview 内検索結果の `occurrenceIndex` は検索 refresh ごとの `cardId -> count` Map で生成し、hit ごとに既存 results 全体を走査しない
  - Shikiでtoken化したdiff本文もbefore / afterの一行を論理検索単位として扱い、token境界をまたぐ語句、boolean条件、正規表現を一件として検索する。通常DOMと論理diffの結果をDOM順にsortした後、`cardId -> count` Mapで`occurrenceIndex`を付ける
  - Webview 内検索の Enter / 前へ / 次へでは pending debounce を flush し、flush 済みの場合は同じ検索 refresh を二重実行しない
  - 追加読み込み成功後も、card id と card 内 offset を使って閲覧中 card 付近へ scroll を復元する
  - source toggle では先頭へ戻さず、表示対象に残る閲覧中 card、または時刻と表示位置が近い card へ scroll を復元する
  - `model` message 受信時は `render()` / scroll 復元前に restore state を保存せず、`restoreReloadScrollAnchor()` / `restoreScroll()` の適用後に `scrollAnchor` を保存する
  - 初回 / 再読み込み後に `hasMore` が残る場合は `続きを読み込む` の存在を toast で案内し、load more 後も続きがある場合は現在の source filter で見える追加件数と同じ toast にまとめる
  - load more で hidden source の card だけが追加された場合は、visible card が増えたように見える文言を避け、非表示中 source 用 toast へ分ける。現行の追加 source 件数は `{ codex, claude }` の閉じた契約として扱い、将来 source を増やす場合は host payload と Webview filter を同じ source model へ拡張する
  - 前 / 次 card ナビゲーションは、source toggle 適用後の表示中 card 配列を基準にする
- `media/sharedTimeGuide.js` / `media/sharedTimeGuide.css`
  - 通常履歴 Webview とファイル履歴 Webview で共通の date guide を提供する
  - 設定が無効な場合は date guide DOM を生成しない
  - 表示単位はモードと範囲に応じて自動スケールする
  - date bucket は先頭 item だけでなく bucket 内 item 集合を集計し、File History から opt-in の mixed timeline card ordinal metadata が渡された場合だけ `#N` / `#N-#M` を組み立てる
  - File History の card ordinal は major tick の visible label にだけ表示し、minor tick では tooltip / aria-label にだけ含める
  - File History の ordinal summary は visible label 生成に必要な label だけを返し、未使用の start / end 情報は共有 date guide API に残さない
  - tooltip は目盛り近辺だけで表示し、ガイド外クリックでは閉じる
  - Dark / Light / High Contrast で rail / dot が埋もれないよう theme 変数で描画する
- `src/chat/chatPanelManager.ts` / `media/chatView.js`
  - 通常履歴 Webview 側で `patchEntry` reveal target を受け取り、対象 diff card を展開・最大幅化・スクロール・一時ハイライトする
  - source、entryId、path、movePath、timestamp、messageIndex を使って候補 diff card をスコアリングする
  - `messageIndex` は補助情報として扱い、完全一致しない場合でも diff card 側の一致を優先する
- `src/settings.ts` / `src/extension.ts`
  - `fileChangeHistory.explorerContextMenu.enabled` と `ui.timeGuide.enabled` を読み取る
  - 設定変更時に既存 Webview へ i18n / stale 状態を通知する
- `package.json` / 生成した `package.nls.*`
  - `Show File AI Change History` コマンド、Explorer context menu、関連設定説明を定義する
- `localization/locales/*.json` の `runtime`
  - ファイル履歴 Webview の表示文字列、エラー、空状態、load more、source 件数、date guide 文字列を管理し、`l10n/bundle.l10n.*` へ生成する
  - hidden source のみが追加された load more 用の toast 文言を英日両方で管理する

### 4.6 History Insights / Session Analysis / Branch Navigation 実装

- `src/analysis/sessionAnalysisTypes.ts`
  - source 共通の message / usage / tool usage / file change 統計、解析完全性、Claude Code occurrence、cache context / file schema を定義する
  - `complete` / `partial` / `unsupported` / `failed` と、指標単位の `available` / `partial` / `unavailable` を分離する
- `src/analysis/sessionAnalysisAdapter.ts`
  - 1 セッション単位でJSONLを一度だけstreaming解析する。readonly Record EnvelopeをChat timeline、integrity / usage、Claude graphの固定Reducerへ流し、既存`buildChatSessionModel()`のmessage item / turn / tool / patch / usageを共通の意味として再利用する
  - empty、whitespace、malformed、parsedを区別し、logical / physical line index、segment、leafを保持する。通常Chat経路にはAnalysis専用Reducerやrecordごとの不要な`await`を追加しない
  - tool item は正規化済みの名前ごとに呼び出し回数を集計し、名前長と種類数をboundedに保持する。切り詰めまたは種類数上限超過を検出したentryは `partial` とする
  - Codex と Claude Code の token 規則を混同せず、Claude Code だけは branch relation 用の bounded occurrence と既存のセッションタイムライン表示に一致する visible message anchor を追加する
  - Codexのdurable `token_usage_record`と旧`token_count`の近接完全一致を1件へまとめ、応答単位usageを加算する。`compacted`内の最新usage recordは累積fallbackとして保持する
  - prompt / response 本文、tool output、認証情報候補を cache ID や debug log へ保存しない
- `src/analysis/sessionAnalysisIndexService.ts`
  - `session-analysis-index.v1.json` の lazy load、context / version 検証、mtime / size による差分更新、orphan cleanup、single-flight、キャンセル、進捗、atomic save、clear、strict な `rebuildAll()` を担当する
  - 解析要求を直列化し、再構築と通常の Insights / Branch 要求が同じ cache を競合更新しないようにする
  - 通常の `ensureEntries()` は保存失敗後も process-local 結果を返すが、`rebuildAll()` は削除 / 保存失敗を伝播し、保存成功前の結果を current cache として公開しない
  - 解析完了後にleafまたは固定logical planの全segment stampを確認し、変化時は一度だけ再解析する。二度目も変化した結果は既存process / disk cacheへ公開しない
- `src/insights/historyInsightsSnapshot.ts` / `src/insights/historyInsightsAggregator.ts`
  - History provider が確定した session reference 集合と `bucketLocalDate` を snapshot の正本にし、Webview や集計側で History の条件述語 / 日付境界を再実装しない
  - workspaceStateからsnapshotを復元するときは、`descriptor.sortOrder`を`HistorySortOrder`と同期した完全な型付き許可表で検証し、正規の表示順は保持しつつ未知値をfail-closedで拒否する
  - snapshot と解析 entry を `cacheKey` / `identityKey` で結合し、推論トークン / 変更イベント数を含む概要、推論トークンを含む日別 bucket、ソース / モデル / プロジェクト / ツール内訳、指標別アクティブセッション、ファイル統計、利用詳細、充足率を構築する
  - 利用詳細では入力キャッシュと推論、メッセージ構成、ターン状態を指標単位で集計し、変更ファイル種別は共通の `FilePresentationKind` ごとに重複除外後のファイル数と変更イベント数を構築する
  - ツール内訳とアクティブセッションは指標ごとの上位候補だけをmodelへ含め、safe integer飽和と取得可否を他の集計指標と同じ規則で扱う
- `src/types/dateScope.ts` / `src/types/historyFilterState.ts` / `src/types/projectSelection.ts`
  - 両端包含の日付 range、関連付け後の複数プロジェクト選択、source / archive / tag を含む History filter state V2 の検証、canonicalize、比較、永続化契約を定義する
  - History Tree と Insights の一括適用は同じ型と検証規則を使い、不正な range や project selection を暗黙に `すべて` へ広げない
- `src/storage/mementoTransaction.ts`
  - 複数の `workspaceState` key を直列更新し、途中失敗時は成功済み key を逆順で旧値へ戻す補償 transaction を提供する
  - 通常の commit 失敗と補償ロールバック失敗を区別し、呼び出し側が後者を利用者へ通知できるようにする
- `src/tree/historyTree.ts`
  - History の確定条件を適用した Insights snapshot を作り、各 session reference へ既存の日付基準を適用済みの `bucketLocalDate` を付与する
  - Insights の filter / drill-down は History Tree の共通条件適用経路を使い、Webview 側の独自述語で対象集合を作らない
- `src/insights/historyInsightsPanelManager.ts`
  - panel の作成 / 再利用 / serializer、snapshot の置換と同一集合の再集計、フィルター適用、進捗、キャンセル、drill-down を管理する
  - フィルター適用を副作用のない prepared application、snapshot 保存、任意の History commit、panel state 公開に分離し、全 commit 成功後だけ新しい state を Webview へ送る
  - filter 適用の進行中 Promise を保持し、適用中の外部 `open()` は完了後に現在の History 条件を再取得してから snapshot を保存する
  - request generation、panel instance、state instance を照合し、閉じた旧 panel の非同期結果を新しい panel へ送らない
  - Webview から受け取る filter / opaque ID を Host 側でも検証し、物理 path や session 集合の判定を Webview に委ねない
  - serializer から復元した state だけに authoritative History index 必須フラグを付け、初回 full refresh の待機中も panel、state generation、load ownership、明示 cancel を検証する。authoritative index で reference を再解決してから snapshot を保存し、待機中の cancel / dispose / state 置換後に遅れて完了した処理は公開しない
  - snapshot と current config の date context が不一致の場合は旧 model、file ID map、project ID map を破棄し、cache model と最終 model の公開直前にも再確認して stale な drill-down 操作を残さない
- `src/extension.ts` / `src/services/historyService.ts`
  - serializer 復元用に初回 full History refresh の完了、authoritative config、session inventory generation を管理し、同じ同期区間の current sessions を copy して Insights へ渡す
  - full refresh と fresh cache 採用は inventory generation を更新し、Codex agent metadata backfill のような session inventory を変えない更新は generation を維持する。History index 条件変更時は authoritative marker を無効化し、source constraint を含む refresh operation を待機前に History refresh queue へ登録する
- `media/historyInsights.js` / `media/historyInsights.css` / `media/sharedFileKind.css`
  - 履歴インサイトの toolbar、filter overlay、概要、ヒートマップ、ソース / モデル / プロジェクト / ツール内訳、指標別アクティブセッション、ファイル一覧、データ品質、状態表示を描画する
  - セッションビューと Insights の file kind は `src/utils/fileKind.ts` と shared CSS を使い、同じファイルを画面ごとに別分類しない
- `src/analysis/claudeBranchAnalysisService.ts`
  - 同一物理 project folder の解析 entry を canonicalize し、確定した parent / child、branch group、lane を process-local snapshot として構築する
  - relation node 数と処理 occurrence 数に上限を設け、cycle、missing parent、identity conflict を推測で補完しない
- `src/branchMap/claudeBranchNavigationService.ts` / `src/branchMap/claudeBranchMapTypes.ts`
  - セッションビュー用 branch control、経路ツリー overlay、opaque navigation target、同一 Webview 内の session / message anchor 遷移を解決する
  - bookmark / annotation の表示状態は永続 topology に混ぜず、表示 payload を作る時点で反映する
- `src/chat/chatPanelManager.ts` / `media/chatView.js`
  - Codex / Claude Codeそれぞれの有効なセッションビューへsource固有のbranch modelを共通のcontrol / overlay payloadとして追加し、既存のChat itemやmessage indexは変更しない
  - 既存 panel が ready 前でも session、reveal index、overlay 自動表示要求を candidate state として保持し、初回 bootstrap 後に適用する

### 4.6.1 Codex Branch Navigation 実装

- `src/branchMap/codexForkMetadata.ts` / `src/sessions/sessionSummary.ts` / `src/services/historyService.ts`
  - Codexの先頭`session_meta`からboundedな`forked_from_id`だけを抽出し、通常summaryとHistory cacheへ保存する。後続のmaterialize済みancestor metadataでcurrent sessionのparentを上書きしない
  - cache復元時にも同じsanitizerを適用し、不正metadataを持つentryだけを元JSONLから再生成する。Claude Code summaryへCodex専用metadataを残さない
- `src/branchMap/codexForkRelationService.ts` / `src/branchMap/codexForkRelationTypes.ts`
  - 明示parent IDと同一absolute `cwd`からlocal Fork graphを構築し、current component、nested parent / child、sibling、missing parent、cycle、上限を決定的に解決する
  - sanitize済み`codexAgent`を持つsessionは、`codexFork`も持っていてもFork graphのparent / child / current候補から除外する
  - 既存Chat modelの可視messageからrole、1-based message index、本文・attachmentの安定hash、利用可能なsource item ID / turn IDを取得し、timestampに依存しない共通prefixとFork anchorを求める
- `src/branchMap/codexForkNavigationService.ts` / `src/branchMap/codexForkNavigationTypes.ts`
  - relation構築前にHistory cacheのCodex agent metadataを補完し、補完後のHistory generationをsnapshot基準にする。未確認entryはfail-closedで除外し、partial snapshotへ反映する
  - current componentのfile inventoryを検証しながら最大4並列でevidenceを構築し、boundedなprocess-local cache、opaque target、Claude Codeと共通shapeのinline control / overlay page / cursorへ変換する
  - nested Forkのparent側anchor / continuationが、そのparent sessionを生んだchoiceのpre-branch / branch-startと同じsession座標で一致する場合はancestor groupへ統合する。早いanchorを証明なく後のchoice配下へ置かず、current routeは統合後のexact / nearest ancestor choiceから解決する
  - 解析中のfile変化はservice内で1回再読込し、load全体のsuperseded後に行うHost再起動も1回までに制限する。実行中JSONLが継続更新されても無制限な解析loopにせず、次の手動reload / 自動更新 / History更新で再試行する
  - History generation、file inventory、active lineage、group / choice / occurrenceの所属をHost側で再検証し、別component、stale cursor、変更済みfileへ移動しない
  - bookmark / tag / noteはload時に注入したpresentation providerから取得し、evidence cacheを再解析せず最新表示へ更新する
- `src/chat/chatPanelManager.ts` / `media/chatView.js`
  - session sourceと設定に応じてCodex / Claude Codeのnavigation serviceを選び、共通ヘッダーボタン、件数badge、timeline control、route tree、paging、same-Webview transitionへ公開する
  - 共通route treeのanchor / 分岐前metadataは秒までの時刻を折り返して全文表示し、同じ完全値をtitleへ設定する
  - sourceごとにsnapshot型、失敗文言、target validatorを分離しながら、共通設定、generation、request ID、Escape、focus、overlay相互排他、auto-refresh中の表示維持は共通契約を使う。新generation開始時はHostの旧snapshotを失効させ、Webviewも旧paging応答を最新global generationで拒否する
  - 同一sessionかつcurrent group / choice / occurrenceから成るcurrent route nodeが存続する自動更新ではtree scroll、scale、stable focusを維持し、current route node変更またはsession境界だけで再fitする。別sessionのoverlayを直接開くcommandは設けず、cross-sessionのone-shot open intentやsuspend stateを持たない
  - Codex切替はtarget準備前とcommit直前の2回、同じsnapshot、target包含関係、History generation、全component inventoryを検証する。別sessionのmodel構築中だけでなく、同一sessionのsource file確認中にfileが変化した要求も古いmessage indexへcommitしない
- `src/extension.ts` / `src/settings.ts` / `package.json`
  - application scope、default falseの共通`branchNavigation.enabled`を登録する。Branch Navigation専用のcanonical command、英日alias、Codex / Claude Code session context menuは登録しない
  - 共通設定はCodex / Claude Codeの両navigationを一括で切り替え、公開前のsource別設定には互換aliasやmigrationを設けない
  - 設定変更、History generation更新、bookmark / annotation変更、cache再作成で開いているCodex sessionのFork modelを再取得する

### 4.6.2 Agent Runs（Codex / Claude Code）実装

- `src/agents/codexAgentMetadata.ts` / `src/agents/codexAgentRunsTypes.ts`
  - `thread_spawn` の外部入力を検証し、親 rollout ID、recorded depth、task path、nickname、role を bounded metadata として保持する。Guardianは明示的なsourceとトップレベルの親IDを検証し、kindと親IDだけを保持する
  - Guardianのkindもsummaryのpresentation / durable cache fingerprintに含め、種別だけの訂正でもIndexと表示を更新する。task labelの翻訳はTree / ChatのUI境界で行い、永続metadataには表示文字列を保存しない
  - raw prompt、response、tool output、absolute session path は relation ID や表示名として使用しない
- `src/agents/claudeAgentMetadata.ts` / `src/sessions/claudeAgentHistory.ts`
  - 設定されたClaude root内のowner / subagents階層と隣接metadataを検証し、project / owner / 子相対パスに束縛したidentityを使う。親子で共有されるraw sessionIdを子の識別に流用せず、異なるsourceやownerの親子関係を結ばない
  - 確認済みrootとownerを保ち、子自身のUUID連鎖、agentId、isSidechain、`fork-context-ref`から所有範囲を分離する。同じmessage.idと明示的なtool useの関係で並列blockと結果を補完し、共通readerへ子自身のレコードを物理行順で渡す。継承文脈は表示用に分離し、欠損・不一致・上限超過はpartialとする。sidecar単独変更と参照ownerの更新・消失も再評価する
- `src/sessions/claudeAgentFork.ts`
  - 照合済みの関係と依存ファイルの署名を共通読み取り処理へ渡す。履歴プレビューは照合済みの結果をプロセス内で再利用する。照合に失敗した場合は再試行し、確認できなかった部分プレビューは次の更新で再利用しない。
- `src/services/historyService.ts` / `src/sessions/sessionSummary.ts`
  - 新規・更新 Codex session の通常 summary 作成時に agent metadata を同時抽出する。Claude子のsummaryは独立identityと検証済みmetadataを持ち、previewには子自身の通常発言だけを使う
  - 互換性のある既存 `cache.v9.json` は設定無効時も利用し、有効化時だけ未確認のCodex entryの `session_meta` を bounded scan して metadata marker version 2 を補完する。旧version 1も未確認として扱い、成功済み entry は再走査せず、全 Codex entry を確認できた場合だけ file marker を付ける
  - metadata backfill は通常の History summary、mtime、size、Search Index、Session Analysis Index を再生成しない。read / save の部分失敗では確認済み結果を利用しつつ、未確認 entry を次回再試行できる状態にする
  - process-local の Index / cache snapshot は構築時の History config key と generation に結び付ける。現在設定、要求設定、Index構築時設定、cacheのtime zone keyが一致する場合だけcurrentと判定し、date basis / title source変更後の旧IndexをAgent Runsへ流用しない
- `src/agents/codexAgentRunsService.ts`
  - History Index からsourceごとのidentityと明示的なparent edgeを解決し、cycle / self-parentを除外したcomponent、presentation、opaque navigation targetをprocess-localに構築する。Codexはrollout metadata、Claudeは子のmetadataとownerを使い、componentはsourceをまたがない
  - root / ancestor / sibling / descendant の順序、missing parent placeholder、current path、node / child 上限を決定的に解決する。annotation や project alias は topology へ混ぜず表示時に反映する
- `src/ui/sessionIconResolver.ts` / `resources/icons/*/source-codex-subagent.svg` / `resources/icons/*/source-claude-subagent.svg`
  - History で fail-open により残るサブエージェントと、Pinned / Search に残す全サブエージェントについて、source icon と subagent icon を一元的に解決し、Light / Dark theme 用 asset を使い分ける
- `src/tree/historyTree.ts` / `src/tree/pinnedTree.ts` / `src/tree/searchTree.ts`
  - 設定有効かつ relation presentation の準備完了後、History では利用可能な親を持つサブエージェントだけを抑制し、親セッションの直接の agent 件数と、History に残す orphan / 不正 edge の presentation を構築する。Pinned / Search では全サブエージェントの専用アイコン、description、tooltipと、利用可能な子セッション用の`親セッションを開く` context値を構築する。`Agent Runs を表示` context値は作らない
  - 行構築に使う`CodexHistoryViewerConfig`はproviderごとに最初の参照で取得し、同じrefresh cycleの全行とtooltip解決で共有する。`refresh()`はevent発火前にsnapshotを破棄し、設定変更後の次generationで最新値を読む。provider間またはTree以外とはsnapshotを共有しない
  - History / Pinned / Searchのsession親行は`getTreeItem()`でtooltipを未定義のまま返し、最初のhover時に`resolveTreeItem()`でcurrent in-memory stateから組み立てる。同一TreeItemは一度だけ解決し、開始前／生成後のcancelでは公開しない。hover経路へfile I/O、network、timer、独自cacheを追加せず、Search hitと短い非session tooltipは即時生成を維持する
  - 通常の filter、sort、session count、Search hit、archive、bookmark、annotation の意味は変更しない
- `src/chat/chatPanelManager.ts` / `media/chatView.js` / `media/chatView.css`
  - Branch Navigation とは独立した generation、snapshot、opaque target、右側ペインを管理し、stale target や別 panel の message を fail closed にする
  - 対象が未openの場合だけ、開き元の保持状態から専用または独立した新しい一時タブを選ぶ。既存対象は保持状態のままrevealし、親や他の一時タブを置換しない。非同期のファイル確認後にもsource、identity、パス、世代、最新requestId、開き元の保持状態を検証する
  - root title を panel heading、機能名と件数を副見出しにし、compact card、agent role 補助ラベル、共有幹線、青い current path、オレンジの他経路、header 右端の移動 icon、hover / focus / active stateを描画する
  - resize、scroll、focus、Escape、相互排他 overlay の状態を明示的に破棄・復元し、一時 listener、古い DOM、旧 session の model を残さない。`ChatPanelManager` 自体も extension subscription として dispose し、store listener と進行中の分岐解析を解放する
- `src/extension.ts` / `src/settings.ts`
  - application scopeの共通設定を監視し、有効化時だけCodex metadata backfillと両ソースのpresentation refreshを開始する。Claude子の探索・識別・検索・集計はこの設定と独立して行う。無効化時は実行中generationを無効化し、relation表示を消すが履歴cacheや元JSONLは削除しない
  - History関連設定変更とAgent Runs有効化が同時に発生した場合、またはAgent Runs ON中にHistory関連設定が変わった場合は旧snapshotとopaque targetを破棄してloadingかつfail-openを維持し、新設定のHistory refreshがcurrent Indexをcommitした後だけrelationを有効化する。replacement refreshが失敗しても旧ready表示へ戻さず、設定変更のない通常refreshでは既存overlayを維持する
  - `preview.openOnSelection`変更もTree表示設定の変更として監視し、History / Pinned / Searchをrefreshしてprovider内の設定snapshotとTreeItem commandを更新する

### 4.7 検索フロー

- `src/extension.ts` / `src/services/searchExecutionCoordinator.ts`
  - 検索 generation を発行した直後、最初の await より前に、設定、History の date / project / source / tag / 5状態の表示対象、project association resolver、current History refresh queue を固定する
  - 実行中検索を非公開にする通常条件は、進捗通知からの明示キャンセルと新しい検索開始だけとする。History filter / scope、project association、関連設定、Auto Refresh、手動 History refresh、明示 maintenance の開始では generation を変更せず、開始時条件の検索を完走させる
  - 実行中に filter / scope が変わった場合は自動再検索要求を1件へまとめ、開始時条件の結果を公開した後に最新条件で一度だけ再検索する。旧検索が明示キャンセル、入力キャンセル、失敗で結果を公開しなかった場合は自動再検索しない
  - 実行中の `refreshViews({ clearSearch: true })` は保留し、検索が新結果を公開した場合は旧結果向けの clear 要求を破棄する。検索が結果を公開せず終了した場合だけ保留した clear を実行する
- `src/services/searchService.ts`
  - 開始時に互換性のある History Index がなければ、呼び出し時に捕捉した History refresh queue を一度だけ待つ。待機後も開始設定と互換な Index を取得できなければ `historyUnavailable` とし、後発 queue または後発設定を追わない
  - current History Index から readonly session inventory を copy し、検索インデックスの差分同期、候補抽出、結果作成まで同じ開始時 snapshot を使う
  - 削除済みファイルに対応してインデックスから不要エントリを落とす
  - 候補絞り込みは「日付 / プロジェクト / ソース / Historyの5状態 / History タグ」の順で適用する
  - History／Pinnedと共通の5状態判定を使い、「非表示のみ」はhidden sessionだけ、「すべて」はvisible／hiddenの両方を対象にしてから `search.maxResults` を適用する。互換呼び出しの `includeArchivedSessions`／archive条件はvisible session用の従来3状態へ変換する
  - hidden resultはSearch treeのdescription、tooltip、context valueに非表示状態を反映し、右クリックから再表示できる
  - プロジェクト別名は検索 hit 対象には含めず、検索実行時に SearchRootNode の scope label へだけ反映する
  - 進捗表示とキャンセルに対応する
- `src/services/searchIndexService.ts`
  - operation ごとに専用 working Map を構築し、保存成功後にだけ process-local current を一括更新する。後発 operation が別 context を公開しても、先行検索は当該 operation から受け取った readonly read snapshot を最後まで使う
  - 通常検索と再作成の token が確認する外部中断条件を分離し、History generation や関連設定の変更を暗黙のキャンセルへ変換しない

### 4.8 公式削除と旧データ整理

- `src/services/officialSessionDeletion.ts` は公式プロバイダーによる削除を扱う。3.2.1 で UI と共通コマンドから利用できるソースは Codex
  - Codex の参照検査は表示設定にかかわらず通常・アーカイブ両方の保存先と圧縮・非圧縮の履歴を対象とする。既知の子と公式 App Server が返した子を照合する
  - 選択した子自身の `thread/read` に直接親がない場合は、保存済みの親を起点とした公式一覧で子の ID、物理パス、直接親を確認できる場合に補う。列挙中に保存先が更新された場合は、対象の系譜・参照・ファイルに影響があるかを確認する
  - Claude Code の削除は保留する。拡張からローカルの会話を個別に削除する公開コマンドと、Agent SDK を公開 VSIX に同梱して再配布する条件を確認できていない
  - Antigravity の公式 CLI 連携は保留中。保持している実装は標準保存先と公式の削除プレビューを照合する
  - 送信済みの Codex 削除を照合し、完全な再取得と実体の不在で確認した結果を画面へ反映する。応答が欠けた場合にも同じ照合を行う。確認したパスは、登録待ちを含むメタデータ復元 Undo の対象からも外す
  - 完全削除が確認された位置より前を、コマンドの「直前の操作を取り消し」でさかのぼらない。タグ・メモ、ピン留め、表示・非表示、カスタムタイトルの消去の個別通知では、その操作がスタックの最新である場合に残存対象を取り消せる

利用条件は [コマンド一覧](docs/commands.md#deleting-sessions)、配布物と削除時の検証範囲は [セキュリティポリシー](SECURITY.md#official-history-deletion-and-codex-unarchive) を参照。

- `src/services/undoService.ts`
  - セッションのメタデータを戻す操作は、変更時のスナップショットと確認済みの移動先を紐付ける。個別通知からは移動先の保存データに対して残存分を戻す。注釈は移動元と移動先のマージを考慮し、実際に戻せた移動先の件数を表示する
  - ピン留め、タグ・メモ、非表示、カスタムタイトルの保存は、VS Code が拡張の古い保存状態を再配信した場合に備え、既存の補助キーを共有して各本体の更新を照合する。本体は既存形式のまま保存する
  - Undo スタックを直近 20 件に制限する
  - cleanup hook を `discarded` / `cleared` / `undone` の理由付きで実行する
- `src/services/storageMaintenanceService.ts`
  - キャッシュフォルダ全体容量を集計する
  - `undo-delete` / `deleted` 件数を合算して返す
  - `handoffs` 配下の Handoff 件数 / 容量も集計する。件数は `handoff.md` の数、容量は `metadata.json` を含む配下全体の合算とする
  - 設定からの旧データ削除では、旧世代キャッシュ・インデックスと、1 時間以上経過した一時ファイルも対象にする。確認後にパスの実体と更新情報を照合して通常ファイルを個別に削除する

### 4.9 注釈 / ピン / 保存済み検索 / プロジェクト関連付け

- `src/services/sessionAnnotationStore.ts`
  - タグ / ノートを `globalState` に保存する
  - session path 移動時は `relocateSessionPath()` で annotation を新 path へ移す
  - path 移動時に移行先 annotation がある場合、tags は merge し、note は空文字でも移行先を優先する
  - 初回readで検証・更新日時順sortしたsnapshotとpath key `Map`を作り、`get()`は平均O(1)で参照する。entryとtagsは防御的copyを返し、同一pathの旧重複値は従来どおり更新日時順の先頭を採用する
- `src/services/codexRolloutMetadataInheritance.ts`
  - History index確定時に、同一会話のメインへ注釈・タグと共通prefix内のしおり・保存位置をコピーする。実ファイル移動用の`SessionReferenceRelocator`とは別に扱い、旧物理履歴の情報を削除しない
  - index・参照ファイル・継承元metadataを公開前に再検証し、準備中の利用者による変更・削除を優先する。保存は共有coordinatorで直列化し、失敗時は補償rollbackを試みる
  - 処理済みメインのhashを記録して削除済み情報の復活を防ぎ、通常更新や注釈だけの継承では会話モデルを追加構築しない。詳細な継承条件は3.5のメイン履歴仕様に従う
- `src/services/pinStore.ts`
  - ピン留め情報を `globalState` に保存する
  - `PinEntry` は `identityKey` / `archiveState` / `rootKind` を保持する
  - `PinStateMemento` はピン配列と補助の版情報を照合し、VS Code が再反映した古い組を識別する。別キーの保存前後にも確認し、既知の古い組だけを補正する。従来のピン配列とバックアップ形式を維持する
  - refresh 後の `reconcile()` で identity key を使い、active / archived 間で移動した pin path を追従する
  - archived 由来 pin は archived sessions 無効時またはアーカイブ非表示時に missing として出さない
  - 初回readで検証済みentry snapshotとpath key `Set`を作り、`isPinned()`は平均O(1)で参照する。`getAll()`は防御的copyを返す
- `src/services/mementoSnapshotCache.ts` — Pin / annotation / project alias の共通キャッシュ
  - 各readでMementoの現在値と参照同一性を比較し、同一なら検証済みsnapshotとMap / Setを再利用する。別ウィンドウから反映済みの更新や削除は次のreadで取り込み、変更候補も最新値から作る
  - 保存中は直前の公開snapshotを維持する。成功後はその時点の最新Memento値を取り込み、Pin / annotationはその後でeventを発火する。保存失敗時は自分の楽観的更新を公開せず、例外を呼出元へ返す。その後に届く外部更新は通常どおり取り込む
  - Pin / annotationの共有coordinatorを維持し、coordinatorがない場合もstore内のキューで直列化する。異なるExtension Host間の真に同時の書込みや、Mementoへ未伝搬の更新をatomicに統合する仕組みは追加しない
- `src/services/hiddenSessionStore.ts`
  - セッションの非表示状態を `globalState` に保存し、identity key を正本、正規化 path を補助キーとして active / archived 間の移動へ追従する
  - 単体・複数の非表示 / 再表示とその Undo、公式削除時の整理、再スキャン後の照合を一括更新で扱う
- `src/services/sessionMetadataBackupService.ts`
  - タグ、ノート、カスタムタイトル、非表示、ピン、メッセージ等のしおりを、Raw JSONLエクスポートのsidecarとして絶対パスを含めない version 付き JSONへ保存する。メタデータが空のセッションもlocatorだけのrecordを出力する
  - メタデータの JSON は UTF-8 BOM なし、最大 32 MiB とする。メタデータ単体のエクスポートでは、出力前に形式、版、相対パス、項目数を検証する。
- View / filter state
  - 起動時表示の既定値はユーザー設定、前回状態は既存のworkspaceState、起動中の保留・終端はExtension Hostが所有する。`src/types/viewStartupState.ts`は保存値・既定値・解決済みcurrent groupから起動候補を決定する純粋helperで、index読込や永続化は行わない
  - Historyの日付 / `ProjectSelection` / source / tag / `displayTarget` / compressionは`HistoryFilterStateV3`として`workspaceState`に保存する。compressionは`all` / `compressed` / `uncompressed`で、旧データの未指定は`all`として扱う。`ProjectSelection`がHistory / Searchの実効project集合の正本で、project display / project scope / view modeはV3の対象集合に含めず独立して保存する。`historyProjectScope=currentGroup`は、V3 selectionが現在workspaceのcanonical group 1件と一致する場合だけ有効なtoolbar由来状態とする
  - 初回は`HistoryFilterStateV2`とarchive preferenceからV3へ移行する。V2のsourceがClaudeのみの場合は、V2本体の実効値`archiveLocation=all`ではなく、別保存されていたCodex用archive preferenceを5状態preferenceへ引き継ぐ。Reload時はV3とproject scopeを両方復元し、current-group不変条件を検証する。不一致ならV3 selectionを安全な明示条件として維持してscopeだけ`all`へ正規化し、scopeが`all`でも明示selectionは保持する。scopeが`all`のときにV3 selectionから`currentGroup`を推測しない
  - V3が破損している場合は旧条件へfallbackせず`ProjectSelection.none`、`displayTarget=activeVisible`、scope=`all`を使う。明示的な`null`も破損とし、キー未保存は`undefined`だけで判定する。破損値から意図しない非表示セッションを露出させない
  - date / source / tag / display targetだけの変更ではproject selectionを維持し、現在workspace groupとの一致が続く場合だけ`currentGroup` scopeも維持する。不一致またはworkspaceなしならselectionを変えずscopeだけ`all`へ正規化する。明示project選択、History InsightsからのHistory適用、drill-downではscopeを`all`へする。clearはscopeが`currentGroup`なら現在group selectionを維持する
  - display target preferenceと`HistoryFilterStateV3`、または`ProjectSelection`とdisplay / scopeのように複数keyの値を同時更新する場合は、変更するkeyを同じ補償transactionへ含める。成功済みkeyの旧値を保持し、後段失敗時に逆順で補償ロールバックする。初回V3移行時もV3、必要なdisplay target preference、display、scope、一度限りのlegacy project filter補正を1 transactionにまとめる。保存完了前にin-memory state、provider、context、view descriptionを変更しない
  - Historyのproject stateとfilter stateの更新は共通queueで直列化し、source / tagなど変更対象以外のfieldはqueue内の最新確定stateから合成する。association再読込と実際の関連付け追加 / 解除 / 種類変更後もselectionとscopeの整合性を再検証し、変更時はV3とscopeを同じtransactionで保存する。拡張自身の関連付け操作では変更前scopeが`currentGroup`なら現在workspace groupを再選択してscopeを維持し、外部変更を取り込む通常refreshで不一致ならselectionを維持してscopeだけ`all`へする。V3修復を保存できなければ関連付けを操作前snapshotへ戻し、復元にも失敗した場合はReloadを案内する。保存成功後の派生view / Search更新だけが失敗した場合は確定stateを維持し、再試行導線を出す
  - History / Searchの説明では`現在のプロジェクトグループ`と、その裏付けの単一group selectionを重複表示しない。Pinnedは従来どおり独立したproject filter / scopeモデルを維持する
  - Pinned の日付 / project CWD / project display / project scope / source / display target preference / sort mode / tag は `workspaceState` に保存し、History / Search とは独立して扱う
  - Search の `lastSearchRequest` は `workspaceState` に保存する。Search 独自の tag filter は持たず、History 側の tag filter を使う
  - `pinnedSourceFilter` の初回未保存時は `historySourceFilter` を初期値として移行し、`pinnedDisplayTargetPreference` の初回未保存時は従来の `pinnedArchiveLocationFilter`（それも未保存なら `archiveLocationFilter`）を対応するvisible系表示対象へ移行する
  - プロジェクト判定用の key は `normalizeProjectKey()` で正規化し、全 OS で大文字小文字を区別しない
- `src/services/searchPresetStore.ts`
  - 検索語と任意の`HistoryFilterStateV3` snapshotを`globalState`の既存keyへ保存する。旧プリセットは検索語のみとして読み、壊れたscopeは未指定へ読み替えず`invalidScope`として実行を止める
  - 保存済み検索はプロジェクト単位に分けず全体共有とする。同じ検索語でも条件が異なれば別プリセットとして扱い、同じ検索語と条件の保存は既存項目を更新する。保存・削除はstore内で直列化し、tagやprojectの集合順序では重複を作らない
- `src/services/searchHistoryStore.ts`
  - 検索履歴を `workspaceState` に保存する
  - 検索履歴は project bucket ごとに最大 20 件を保持する
  - 検索語だけを保存し、検索対象ロールや大文字小文字の扱いは保持しない
- `src/services/projectAssociationStore.ts`
  - プロジェクト関連付けを `globalState` に保存する
  - 関連付けは project key 間の display-side association として扱い、元の履歴ファイルは移動しない
- `src/services/chatOpenPositionStore.ts`
  - 最後に見えていた表示位置を `globalState` に最大 100 セッション分保存する
  - 復元には `chat.openPosition = lastMessage` のときだけ使用する
  - `chat.openPosition = latest` は保存位置を使わず、Webview 側で最新の描画済み visual target へ移動する。折りたたみ中の turn は勝手に展開しない
  - session path 移動時は `relocateSessionPath()` で保存位置を新 path へ移す
  - path 移動時に移行先 entry が既にある場合は移行先を優先し、source 側で上書きしない
  - 共有metadata coordinatorでread-modify-writeを直列化し、永続化の成功後にメモリ状態を公開する。`getAll()` / `replaceAll()`は情報継承の保存・補償rollbackでも使用し、100件の保持上限を維持する

### 4.9.1 Handoff

- `src/services/handoffService.ts`
  - 元セッション JSONL を UTF-8 stream として読み取り、Handoff 用の transcript 抜粋とファイル変更を生成する
  - LLM による要約生成は行わず、末尾優先で transcript 本文をサイズ上限内に切り出す
  - Codex は旧形式の `patch_apply_end` と新形式の `item_completed` / `FileChange` の `unified_diff` を復元可能なファイル変更として取り込む
  - Claude Code は `Edit` / `MultiEdit` / `Write` から復元可能な synthetic diff を作る
  - tool call / tool output 本文は Handoff ファイルへ含めない
  - Codex の `Files mentioned by the user` / `Files pasted by the user` block と Claude Code の IDE tag は raw のまま再出力せず、clean text と attachment summary を使う
  - Codex 向け Handoff / Resume でも `# Files mentioned by the user:` / `# Files pasted by the user:` block は再生成しない
  - バイナリ添付や参照先ファイルは再添付 / 自動読み込みせず、過去セッションに存在した添付 / 参照の summary として扱う
  - プロジェクト関連付けがある場合は、関連付け後の表示 CWD とパス変換情報を Handoff 内容へ反映する
  - secret / token / password 系に見える値は Handoff 用テキストへ入れる前に伏せる
  - `handoff.md` の保存先は元セッションパスから安定的に決め、同一セッションでは同じファイルを再利用または上書きする
  - `metadata.json` は Handoff ディレクトリの作成時刻、元セッション情報、生成サイズなどを保持する
  - 生成時に 30 日超または 100 ディレクトリ超の古い Handoff ディレクトリを整理する
- `src/extension.ts`
  - `handoffToClaude` は Codex セッションを対象に、既存ファイル確認後に `claude-vscode.editor.open` へ localized prompt を渡し、完了通知からファイルを開く、プロンプトをコピーする、または準備済みファイルの絶対OSパスをコピーできる
  - Claude Code セッションから Codex への直接引き継ぎコマンドは提供しない。Codex の入力欄へプロンプトを渡す公開連携手段がないため、`copyHandoffPrompt` でコピーしたプロンプトを利用者が手動で貼り付ける
  - `copyHandoffPrompt` は既存 Handoff ファイルを確認なしで使い、存在しない場合だけ作成して、作成有無に応じたコピー完了通知と `引き継ぎファイルを開く` action を出す
  - `copyHandoffPathToClipboard` は同じ作成 / 再利用処理で Handoff ファイルを用意し、その完全パスだけをクリップボードへコピーする
  - `createHandoffFile` は既存 Handoff ファイルがある場合に「既存を使う / 再作成」を確認し、完了通知へファイルを開く、プロンプトをコピーする、ファイルの絶対OSパスをコピーするactionを出す
  - `openSessionHandoff` は選択セッションに対応する Handoff ファイルを開き、存在しない場合は作成確認トーストから生成して開けるようにする
- `package.json`
  - `codexHistoryViewer.handoff.enabled` が有効な場合だけ、Codex / Claude Code の表示中セッションに Handoff 階層メニューを表示する
  - `codexHistoryViewer.handoffEnabled` context key により、Handoff 階層メニューと作成 / コピー / 開く操作の表示を切り替える
  - `codexHistoryViewer.codexToClaudeHandoffEnabled` context key により、`Claude Code へ引き継ぐ` だけ Handoff が有効かつ Codex / Claude の両ソースが有効な Codex セッションに限定して表示する
  - `引き継ぎファイルを作成` / `引き継ぎプロンプトをクリップボードにコピー` / `引き継ぎファイルのパスをコピー` / `引き継ぎファイルを開く` は active の Codex / Claude Code セッションで表示する

### 4.9.2 Codex アーカイブ / 復元

- `src/services/restoreArchivedSessionService.ts`
  - `restoreArchivedSessionToActive()` は archived Codex session を通常 Codex history へ戻す
  - `archiveSessionToArchived()` は active Codex session を Codex archive へ移動する
  - アーカイブ解除には公式 App Server の `thread/unarchive`、アーカイブには `thread/archive` を使う
  - アーカイブ解除では初期化時の `codexHome` と `thread/read` が返す実体を照合する。操作後は通常ルートのセッション ID とアーカイブ側の不在を確認する
  - Codex ホームがリンク経由の場合も、実体ホームを公式 App Server に渡す。履歴ルート内の相対位置が設定パスと実体パスで一致することを確認し、タブとメタデータ移行には履歴一覧が使う設定パスを返す
- `src/services/sessionReferenceRelocator.ts`
  - session path 移動時に annotation / bookmark / chat open position を可能な範囲で新 path へ移す
  - bookmark は `bm-<sessionHash>-<kind>-<targetHash>` の `<targetHash>` を維持し、移行先 path の `<sessionHash>` だけ差し替える
  - 個別 metadata の移行に失敗しても archive / restore 自体は破綻させず、診断ログに留める
- `src/extension.ts`
  - `codexHistoryViewer.restoreArchivedSession` は確認後に restore を実行し、成功後に履歴を refresh する
  - 確認前の対象ファイルの取得は同時実行数を制限した一巡とする。確認後と公式要求の直前にも、選択したアーカイブの実体を照合する
  - セッション Webview 由来の解除は、検証済みの `revealMessageIndex` を移動後の表示位置に使う。移動前のファイルがなくなったタブは履歴の再取得後に閉じる
  - アーカイブ解除では送信前の拒否と送信後の結果未確認を分けて通知し、履歴を再取得する
  - 公式アーカイブ解除に拡張の Undo は登録しない
  - `codexHistoryViewer.archiveSession` は Codex source と archived sessions が有効な active Codex session だけを対象にする
  - `displayTarget` は History の保存済み preference と実効表示を分離する。Codex archive が無効または source が Claude Code の場合は archive を必要とする選択を実効的に縮退させるが、preference へ書き戻さない
  - Pinnedの`displayTarget`も保存済みpreferenceと実効表示を分離し、`workspaceState`とVS Code context `codexHistoryViewer.pinnedDisplayTarget`へHistoryとは独立して反映する。従来の`pinnedArchiveLocationFilter`は初回移行元と後方互換用の同期先に限定する

### 4.10 表示

- セッションタイムライン表示: `src/chat/*`
  - `ChatPanelManager` は対象ファイルの存在を確認してから開く / reload する
  - refresh や削除で元ファイルが消えたパネルは閉じる
  - archived Codex session では `Resume in Codex` の代わりに `Move to Codex History` を表示する
  - `restoreArchivedSession` message を受け取り、操作時に表示中の `revealMessageIndex` をコマンドに渡す。履歴の再取得で旧ファイルの不在が確定したタブは閉じ、通常履歴から開き直せる
  - `ChatPanelManager` はツリー選択用の一時 `reusable` タブと、明示的に開いた専用 `session` タブを区別する
  - History / Pinned / Search のselection eventは、選択内容に応じたarchive menu用context keyを更新しない。Archive / Restoreのmenu visibilityは右クリック行自身の`viewItem`だけで決め、Codex / Claude Code混在選択を再描画で崩さない
  - 混在選択中にCodex行のArchive / Restoreを実行した場合は、command handlerが選択全体のsourceとarchive stateを検証し、対象外要素が1件でもあれば部分実行せず終了する
  - 既存タブ検索では `session` タブを優先し、なければ同じセッションを表示中の `reusable` タブを使う
  - `openSessionPreferExisting` はファイル確認後に既存タブの最終検索、fallback の選択、registry / state 更新、reveal を await なしで確定し、呼び出し側へ fallback 判断を分散させない
  - ツリー選択の `reusableOpenGeneration` は既存タブ検索を含む要求全体を latest-wins で保護し、stale、missing、session data 配信失敗を別タブ作成の理由にしない
  - 専用 `session` タブは Codex / Claude Code / Codex subagent の既存形状と Light / Dark の2色を維持した反転配色iconを使い、一時 `reusable` / `branch` タブは従来iconを使う。`reusable`から`session`への昇格、serializer復元、title refresh、Agent Runs refreshでも現在のkindからiconを再解決する
  - `ChatPanelManager` は `ChatOpenPositionStore` を使い、明示的な移動先がない場合だけ最後に見えていたメッセージ付近を復元する
  - `ChatPanelManager` は保存可能な画像をパネル単位で保持し、Webview からの保存要求時に `showSaveDialog` 経由で書き出す
  - `ChatPanelManager` は保存可能な embedded document をパネル単位で保持し、Webview からの `saveAttachment` 要求時に `showSaveDialog` 経由で書き出す
  - `ChatPanelManager` は `saveImage` / `saveAttachment` の session `fsPath` を検証し、現在の panel と一致しない stale request では保存処理を行わない
  - `ChatPanelManager` は `saveMermaid` の session `fsPath`、diagram scope、scope番号、card内ordinal、保存payloadを検証し、SVG / PNG / `.mmd` だけを0埋めした固定規則の既定名で保存する
  - `ChatPanelManager` は Mermaid theme / 保存形式の変更messageを検証して`MermaidPreferenceStore`へ渡し、保存成功後に同じExtension Host内の全Session Webviewへ現在値を配信する。保存失敗時は永続値を要求元へ戻して通知する
  - `ChatPanelManager` は Webview からの `openAttachment` message を受け取り、file reference を VS Code API 経由で開く
  - `ChatPanelManager` は Webview からの `manageCustomTitle` message を受け取り、共通の `codexHistoryViewer.manageCustomTitle` コマンドを実行する
  - `ChatPanelManager` は汎用copy messageの文字列と空値を検証し、clipboard書き込み成功時は成功、失敗時は失敗messageをWebviewへ返す。診断ログにはcopy本文を含めない
  - `ChatPanelManager` は表示詳細を `summary` / `full` で管理し、`summary` では tool 引数 / tool 出力 / patch diff 行を Webview model から省略する
  - `patchEntry` reveal target で開く場合は、`revealMessageIndex` があっても `summary` を維持する
  - `ChatPanelManager` は対応画像の data URI をパネル単位で保持し、Webview からの `requestImageData` に応じて必要な画像データだけ返す
  - `ChatPanelManager` は usage 行のラベルを Webview i18n として渡し、表示文字列を `localization/locales/*.json` の `runtime` で管理して `l10n/bundle.l10n.*` へ生成する
  - `ChatPanelManager` は Codex / Claude Code turn の永続状態を変更せず、`chatTurnTimelineMode=live` の場合だけ各sourceのactive sessions root、archive 状態、auto-refresh 観測状態、source activity evidence を使って live 表示の `running` を `displayStatus` として付与する
  - `src/chat/liveActivity.ts` は bounded な record signature、`{mtimeMs, size}` fingerprint、process-local observation、bootstrap、reset、monotonic merge、freshness、expiry の pure helper を提供する。継続観測では最後の有効 record 自身の validated top-level timestamp を activity とし、未来値は観測時刻までに clamp する。末尾 record の timestamp が欠損または不正な場合だけ観測時刻を使い、mtime は有効な top-level timestamp がない初回または reset 後だけ fallback に使う
  - `chatModelBuilder.ts` の panel 専用 `buildChatSessionModelWithActivityEvidence()` は、既存の1回の JSONL parse 中に最後の有効 record と最新の有効 top-level timestampだけを収集する。本文、tool output、raw JSON、完全 path を evidence に保持せず、公開 `ChatSessionModel` と既存 `buildChatSessionModel()` の戻り値を変更しない
  - `chatModelBuilder.ts` は Codex の `turn_context.payload.model` / `effort` を assistant メッセージと usage 行へ付与する
  - `chatModelBuilder.ts` は Codex の `event_msg.payload.type = token_count` から `last_token_usage` / `total_token_usage` / `model_context_window` / `rate_limits` を usage 行に変換する
  - `chatModelBuilder.ts` は Codex の `task_started` を turn 開始の主シグナルとし、`turn_context.payload.turn_id` は active turn と一致する場合だけ補助観測として扱う
  - `chatModelBuilder.ts` は Codex / Claude Code timeline item にsource固有の境界から解決した `turnId` を付与し、共通の `ChatTurnSummary` で `sequenceNumber`、`incomplete` / `completed` / `interrupted` / `rolledBack` / `unknown` の永続状態、item / tool / patch / usage / token 合計を構築する
  - `chatModelBuilder.ts` は `sequenceNumber` を turn 観測順から決め、item を持たない turn を表示から除外しても後続 turn を再採番しない。表示番号の安定を優先し、歯抜けは許容する
  - `chatModelBuilder.ts` は raw `<turn_aborted>` を active turn にフォールバックして紐づけ、structured `turn_aborted` / `thread_rolled_back` と同じ turn summary に反映する
  - `chatModelBuilder.ts` は `token_count` usage の turn を active turn、明示 `turn_id`、explicit unknown terminal 由来の scoped block、直近 completed turn の順で解決し、`task_complete` 後に末尾 usage が来る場合も直近 turn に含める。turn token 合計には `last_token_usage` 相当の usage item を使い、累計値になり得る `total_token_usage` は直接合算しない
  - `chatModelBuilder.ts` は turn_id なしの重複 `task_complete` と explicit unknown `task_complete` を区別する。turn_id なしでは直近 completed turn の latest fallback を維持し、explicit unknown では古い completed turn への trailing usage 誤帰属を止める
  - `chatModelBuilder.ts` は turn_id なしの `task_started` で古い active turn への帰属を解除し、非 active の environment-only turn は空の turn marker として表示しない。一方、live 観測中の active turn は environment だけを持つ段階でも running 表示用に保持する
  - `chatModelBuilder.ts` は Claude Code の通常user入力をturn開始、同一`message.id`のassistant block列にある`stop_reason=end_turn`の終端を完了として扱う。tool result、`isMeta`、sidechain、queued prompt、cross-session受信は偽のturnを開始せず、request interruptionはactive turnを中断する
  - Claude Codeのtask notificationは`tool-use-id`から元のtool callとturnを解決し、完了後にassistant処理が継続した場合も元の開始時刻とturn IDを保って再開する。対応IDがない場合はactive turn、直近turnの順に限定して補完する
  - `chatModelBuilder.ts` は Claude Code の `message.model` / `message.usage` から usage 行を生成し、同一assistant応答の連続blockにあるusageを1件へ畳み、解決済みturnへ帰属させる
  - `chatTurnTimelineMode=basic` / `live`ではClaude CodeのEdit / MultiEdit / Write / Bash差分をturnごとに1枚のdiffカードへまとめ、同じ対象パス・確認状態の操作量とhunkを結果の解釈後に合算する。Writeの新規作成・上書きは推測せず、`off`ではtool call単位カードとturnなし表示を維持する。compact summaryと遅延詳細読込は同じ共通trackerを使い、失敗したentryへの詳細要求を同じパスの別編集へ転送しない
  - `chatModelBuilder.ts` は `session_meta` などから CWD / Git ブランチ / Git コミット / dirty 状態を environment 行に変換し、同一 snapshot の重複表示を抑制する
  - `chatModelBuilder.ts` は Codex の `custom_tool_call` / `custom_tool_call_output`、`local_shell_call`、`web_search_call`、`image_generation_call` を tool カードとして扱う
  - `src/sessions/codexFileChangeEvents.ts` は旧 `patch_apply_end` と新 `item_completed` / `FileChange` を共通イベントへ正規化し、成功判定と旧新形式間のboundedな一対一重複排除をSession Viewer、File AI Change History、検索、History Insights、Handoffで共有する
  - `chatModelBuilder.ts` はCodexの同一ターン・同一正規化対象パスに属する保存済み変更を最初の出現位置へ集約する。完全contentを持つ非move create系列では概要の現在行数を追跡し、遅延詳細でupdate hunkの範囲とold側を検証して最終内容の正味create diffを生成する。再構築できない系列は操作量とhunkの合算へ縮退する。compact summaryと遅延詳細読込は同じパス照合を使い、File AI Change Historyは調査用途の操作単位カードを維持する
  - `codexResponseItems.ts` は string / 配列 tool output と standalone response itemをboundedに検証し、`input_image`と`image_generation_call.result`を既存画像添付へ正規化する。shellの`env` / `user`、暗号化content、unknown fieldは投影しない
  - `chatModelBuilder.ts` は Codex の `exec_command_end`、tool output の JSON / plain text、Claude Code の tool result から tool 実行メタ情報を抽出する
  - `chatModelBuilder.ts` は `extractCodexMessageContent()` / `extractClaudeMessageContent()` の結果から clean text と `attachments` を message item へ設定し、Codex tool output由来の画像はtool itemへ設定する
  - `chatTypes.ts` は画像、document、file / selection reference、task notification、invokeを`ChatAttachment`として定義し、message itemとtool itemが同じattachment modelを利用する
  - tool itemの画像はmessage添付と同じ遅延転送、thumbnail、preview、前後移動、Save Asを使い、画像付きtool cardは詳細表示設定にかかわらず表示する
  - 同一 turn 内でも別々の tool output として記録された画像は、中間生成画像と変換・確認後画像を推測で統合または除外せず、履歴順に個別表示する。本家 UI の正規化済み `ImageView` 限定表示は模倣せず、JSONL に保存された履歴の確認可能性を優先する
  - `transcriptRenderer.ts` は同じCodex tool output / standalone response item投影を使ってtextと画像metadataだけをMarkdown化し、生成画像やtool画像のBase64/data URIは出力しない
  - `chatAttachments.ts` は画像、Claude Code document、Claude Code IDE tag、Codex `Files mentioned by the user` block を統合して抽出する
  - `chatAttachments.ts` は Claude Code の materialized message 判定を `detectClaudeMaterializedMessageRole()` に集約し、`queue-operation` と `attachment.type = "queued_command"` を通常メッセージの本文化対象から除外する。明示的な人の途中入力は `claudeQueuedInput.ts` の独立した経路で chat / search / transcript / resume / handoff に反映する。配信済み内部通知は `claudeTaskNotification.ts` で来歴を確認し、`claudeQueuedTaskNotification.ts` で配信と materialized user の重複を解決して Webview だけへ追加する
  - `chatAttachments.ts` は Claude Code task notification / invoke を共通の bounded block scanner と Markdown safe-context map で抽出する。fenced code、inline code、blockquote 内の引用例は抽出せず、外側閉じタグや parameter / result 境界が曖昧な block は raw text として残す
  - bounded block scanner は open / close 候補を candidate 配列として先に列挙し、各 open は次の同種 open までの window だけを見る。close 欠落や malformed open が大量にある場合でも close 探索を EOF まで反復せず、検索インデックス構築や transcript / resume / handoff 生成を二乗時間にしない
  - `chatAttachments.ts` は task notification の `summary` / `result` / `usage` を top-level parser で読み、`<result>` 内の `<status>` / `<usage>` 風 text を top-level field として誤抽出しない。`usage` の数値は 10 進整数だけを受理する
  - `chatAttachments.ts` は `sanitizeAttachmentForChannel()` で Webview / Markdown / Search / Resume / Handoff 用 attachment projection を一元化し、task notification の `taskId` / `toolUseId` / `outputFile` / `systemPreamble` / `note` / `rawStatus` や invoke の `harnessPreamble` を通常 channel に載せない
  - `chatAttachments.ts` は content item を出現順に走査し、image / document attachment の順序を保つ。IDE tag 由来の file / selection reference は clean text 抽出後の attachment として扱う
  - `chatAttachments.ts` は `localimage` / `imageassetpointer` などの image-like type を patch detail 側の attachment-like 判定にも含め、messageIndex のドリフトを防ぐ
  - `claudeCrossSessionMessage.ts` はcross-session inboundのorigin分類とbounded本文検証を一元化する。Chatは専用`crossSessionMessage` item、Searchはassistant roleの検索entry、Markdownは専用sectionへ投影し、Resume / Handoff / previewでは除外する。wrapper文字列だけでは分類しない
  - クロスセッションメッセージの本文全体は初期状態を閉じた disclosure に表示する。英語の補助説明を切り分けず、本文とコピー内容を維持する。ページ内検索は既存の添付詳細と共通の一時展開を使い、終了時は手動の開閉状態へ戻す。番号への明示的なジャンプでは本文を開く。言語変更と同一履歴の更新では開閉状態を保持し、通常メッセージや system reminder の表示は変更しない
  - 狭い画面でコンパクトなツールバーも収まらない場合は、ツールバー内を横スクロールして各ボタンへ到達する。検索ボタンなどへのfocusがdocument全体の横位置を動かさず、本文左端の表示を維持する
  - Codex `Files mentioned by the user` block は message 先頭または IDE context 後ろの本文途中から file reference に変換し、raw block は本文に残さない
  - Claude Code `<ide_opened_file>` / `<ide_selection>` は file reference / selection reference に変換し、raw tag は本文に残さない
  - Claude Code text document は表示用抜粋と検索用テキストをそれぞれの上限内で保持し、Save As 用 payload は panel 側 store へ置く
  - PDF / generic base64 document は初期 Webview model へ payload を渡さず、metadata と `dataOmitted` だけを渡す
  - `ChatPanelManager` は Webview model 生成時に `sanitizeAttachmentForChannel(..., "webview")` を通し、画面に描画していない内部メタデータも Webview payload へ載せない
  - `chatImageAttachments.ts` は Codex / Claude Code の画像データ、ローカル画像参照、画像プレースホルダーを正規化する
  - `chatImageAttachments.ts` は `enabled: false` の抽出でも payload を読まずに MIME type / label などの metadata を保持し、検索や summary に利用できるようにする
  - `chatImageAttachments.ts` は Claude Code `type: "document"` を image extraction から除外し、MIME type 欠落 base64 document の二重抽出を防ぐ
  - 未対応 / 欠損 / remote-only / サイズ超過 / 設定無効の画像は表示不能理由としてモデル化する
  - `media/chatView.js` は `attachments` の順序を維持し、連続する画像だけを image group として描画する。Codexの旧mentioned形式と現行pasted形式は同じfile reference cardで表示し、source種別を画面へ露出しない
  - `media/chatView.js` は Code / Image reference の file kind badge を dedicated l10n label で表示し、generic file label へフォールバックさせない
  - `media/chatView.js` は assistant message 内の `::code-comment{...}` directive を Markdown 本文から分離し、レビューコメントカードとして表示する
  - `media/chatView.js` はassistant Markdownを`parse()`とrendererで1回だけtokenize / 描画し、`table_open.map`から表ごとの元Markdownを切り出す。表は横スクロールcontainerへ包み、元Markdownは`WeakMap`に保持して既存copy messageへ渡す
  - `media/chatView.js` は Mermaid fenced blockを遅延描画し、Hostから配信された全体Light / Dark選択と保存形式、安全化済みSVGのinline表示、非モーダル拡大ペイン、テーマ固定背景付きSVG / PNGと`.mmd`の保存データ生成を担当する。diagram keyはsession、timeline card、message、ordinal、sourceのハッシュ化済み識別子から作り、カード幅変更後はinline overflowを再計測する。リリース前仕様のWebview stateに残るtheme / 保存形式は参照しない
  - `scripts/chatViewShiki.entry.js` は選択したShiki文法とMermaidを同じIIFE bundleへまとめ、コード言語aliasの正規化とハイライト、Mermaidの安全設定、直列描画、flowchart shapeから導出した固定role metadataを制約付きbridgeとして公開する
  - `mermaidExport.ts` は Extension Host側の保存形式、サイズ、SVG安全条件、PNG signature、固定ファイル名を検証する
  - code comment directive parser は `file` / `title` / `body` / `start` / `end` / `priority` の既知キーを string 外で検出し、属性順序、optional comma、raw 改行、未知 segment の揺れを許容する
  - `start` / `end` は先頭の正整数部分を採用し、負数など正整数で始まらない値は不正として扱う
  - `::code-comment{...}` の範囲を特定できる parse 失敗は未解析カードへ fallback し、範囲を特定できない場合だけ raw text fallback にする
  - code comment card の本文は HTML / Markdown として解釈せず `textContent` で表示し、directive 由来文字列を `innerHTML` に渡さない
  - document / file reference / selection card は path / MIME type / byte size を本文上に常時表示せず、tooltip へ寄せる
  - text document preview は action icon から開閉し、開いた preview は同じ card 内の下段に full-width panel として表示する
  - 詳細非表示時の `canRenderMessage()` は `attachments` を見て、本文が空で添付だけの user message も描画対象にする
  - `user` / `assistant` / tool / note / diff などのカードは個別に最大幅展開できる
  - grouped diff カードは前後の diff へ移動する上下ナビゲーションを持つ
  - 画像プレビューは Webview 内モーダルとして実装し、ヘッダーのサムネイル列、前後ボタン、左右キー、fit / 原寸切替、保存、閉じる操作を持つ
  - Webview のスクロール対象は `#scrollRoot` に限定し、固定ヘッダーをスクロール領域から分離する
  - セッションビューのヘッダーにある自動更新ボタンは `btnPageSearch` と `btnReload` の間に配置する
  - Webview 側は `requestReload` / `reload` message で自動更新時のスクロール・UI 状態保持を行う
  - Webview 側は `Show details` 切り替え時にカード anchor を保持し、再描画後に同じカードまたは次の表示カードへ復元する
  - Webview 側は performance mode に応じて heavy diff body を遅延描画する。`viewState`、`visibilitychange`、`pagehide` / `pageshow` では未処理 schedule を停止し、viewport幅が安定した後だけ再開して DOM を保持する。旧 restore cover や hibernationは実行せず、Webviewのhidden lifecycleで復帰paint前に準備し、Hostのrevision付きhidden通知でも冪等に維持する透明compositor layerにより復帰時の中間描画を遮蔽する
  - Webview 側は `lastMessage` の保存 / 復元を本文 `msg-*` アンカー単位で行い、対象が表示されていない場合は直前の描画済み本文メッセージ、なければ先頭へフォールバックする
  - Webview 側は `latest` のとき、保存位置を参照せず、ヘッダーの末尾ボタンと同じ最新の描画済み visual target へスクロールする。折りたたみ中の completed turn は勝手に展開せず、collapsed summary marker が末尾ならそこへ移動する
  - Webview 側は usage 行を折りたたみ可能カードとして描画し、展開状態を同一セッション reload 中は保持する
  - Webview 側は Codex turn ごとに start marker、end marker、turn rail を描画し、`live` mode では running anchored chip / running fallback chip を追加する。start marker は開始位置、end marker は最終 item 直後、running chip は `live` mode 専用として扱う
  - Webview 側の turn 表示は `ターン N` を主表示に使い、short `turn_id` は出さない。full `turn_id` は tooltip / aria-label にだけ出す
  - Webview 側の end marker は item / tool / patch / input token / output token / total token を表示し、token 合計がない場合だけ usage 記録件数を表示する
  - Webview 側は completed turn の start marker にだけ collapse toggle を置き、折りたたみ中は start marker を collapsed summary marker に切り替える。本文 row と通常 end marker は隠し、summary に `開始` / `終了`、開始時刻、終了時刻、所要時間、item / tool / patch / token summary を集約する
  - Webview 側の collapsed summary marker は狭い viewport でも `ターン N`、toggle、`開始` / `終了` badge を 1 行で維持し、時刻、所要時間、件数、token summary などの末尾補助情報を ellipsis または非表示にして横スクロールや隣接 marker との重なりを起こさないようにする
  - Webview 側の turn collapse 状態は `collapsedTurnIds` で同一セッション reload 中だけ保持し、session 切り替えでは破棄する。reveal / bookmark / patch navigation / page search など中身を見る操作は対象 turn を展開してから scroll / focus する。`follow`、`chat.openPosition=latest`、ヘッダー末尾ボタンは reveal 操作ではないため、手動で折りたたまれた turn を勝手に展開しない
  - Webview 側の scroll anchor は `.row[data-item-index]` だけでなく、現在描画されている visual target を対象にし、turn marker、collapsed summary marker、running anchored row を捕捉できるようにする。marker anchor の復元は reveal 操作ではないため、折りたたみ turn を展開せず、同じ marker 付近へ戻す
  - Webview 内検索で query により turn / patch group を一時展開する場合、検索結果への明示 reveal がない再計算では render 前の visual target anchor を保持し、render 後に同じ見かけ位置へ復元する。検索結果クリック、前へ / 次へなど hit へ移動する操作では、位置維持ではなく hit への scroll / focus を優先する
  - Webview 側は page search の pending refresh intent に query、大文字小文字条件、role filter、描画内容 revision を持たせ、session reload / detail toggle / path mode toggle などで結果集合が変わった intent を stale として扱う
  - Webview 側は attachment card 内の `<details>` 開閉を page search content mutation として扱い、render を伴わない開閉でも検索件数、highlight、active result を即時更新する
  - Webview 側は attachment details の page search 一時展開 key を、実際の描画と同じ `getMessageAttachments()` 後の filtered attachment index で作り、malformed attachment が混在しても render 側 key と collect 側 key がずれないようにする
  - Webview 側は render 中に必要になった追加 render / scroll restore を `requestAnimationFrame` の one-shot に逃がし、sessionData reload、session scoped reset、page search reset の境界では pending frame と callback を破棄して古い DOM anchor を新しい model に適用しないようにする
  - Webview 側は turn marker の collapse toggle を本文側の固定幅 slot ではなく、turn rail 上または rail-control lane に絶対配置し、`ターン N` の開始位置を余分に右へ押し出さないようにする。start marker には activity / status dot を出さない
  - Webview 側は同じ `turnId` が非連続に描画される場合、連続表示区間ごとに run key を付け、turn body の DOM id と `aria-controls` が衝突しないようにする
  - Webview 側の `live` mode running anchored chip は同じ turn 内の最後の意味ある表示カードの直後に、turnBlock 直下の独立 anchored row として描画する。user card 後も右寄せにせず、patch group / ファイル変更 card / sticky header の内部には入れない
  - Webview 側は anchored chip が viewport 外に流れた場合だけ左下 fixed の fallback sticky を表示し、fallback sticky から running turn へ移動できるようにする。fallback sticky の中身は Webview 内 running marker と同じ表示部品と同一 font size を使い、外側に user sticky と同系統の座布団 surface / border / shadow を敷く。座布団は outer surface 側の min-height と上下 padding で内側 marker より縦に大きく見せ、button baseline や theme 差で枠が潰れないようにする。本文カードより前面に出し、内容が dot だけに潰れないよう nowrap / width / z-index を明示する
  - Webview 側は running chip を user bubble 内や sticky user header 内へ入れず、sticky user header の切り替えとは独立させる
  - Webview 側は running chip の `実行中` を `開始` / `完了` と同系統の pill として表示し、`経過 N` と `最終活動 ...` は muted meta text として表示する。anchored row と左下 fallback sticky の中身は同じ marker 表示部品、同じ font size、同じ teal-green 系 running 色を使い、省略時は ellipsis と tooltip / title で全文を確認できる。fallback sticky は button の font shorthand で body size に戻さず、Webview 内 marker と同じ密度を維持する。経過時間 timer は1時間以上でも秒を表示し、現在描画中の running chip の elapsed text だけを更新してtimeline 全体は再描画しない
  - Webview 側は running chip の elapsed target 探索を現在の timeline / 表示中 fallback chip に限定し、表示 text / hidden state が変わった場合だけ tooltip / aria-label を更新する
  - Webview 側は狭幅で turn marker counts を視覚的に省略する場合も、件数 / token 補足を marker 本体の tooltip / aria-label に統合して参照可能にする
  - Webview 側は running chip に CSS の pulse dot を表示する。dot は start marker には出さず、anchored row では turn rail 側の左端、左下 fallback sticky では marker 先頭に同じ見た目で出す。`turnId` / `updatedAtIso` / `lastItemIndex` / `itemCount` から作る activity signature が変わった場合だけ `runningTurnChip-flash` を付ける
  - Webview 側は `runningTurnChip-flash::after` で短い border glint を出し、同じ activity signature 変化で update flash と一緒に 1 回だけ発火させる
  - Webview 側の pulse / flash / border glint / running marker dot pulse は layout shift を起こさない opacity / box-shadow / background / border overlay の変化に限定し、`prefers-reduced-motion: reduce` では無効化する
  - Webview 側は patch group の collapsed 表示を compact file summary にし、先頭 3 file rows、show more、`全差分を開く` / `全差分を閉じる` 操作を提供する
  - `全差分を開く` / `全差分を閉じる` は `review` という語を使わず、l10n key も `chat.patch.openAllDiffs` / `chat.patch.closeAllDiffs` 系の all-diff 用語に寄せる。tooltip / aria-label では「カードを全幅にして全ファイルの差分を開く」「全ファイルの差分を閉じて概要に戻す」まで説明する
  - all-diff mode の状態は patch group の stable `cardKey` 単位で Webview 内 UI state として持ち、JSONL、globalState、検索 index には保存しない。同一セッションの model reload では既存の UI state preserve 規則に従い、別セッションへ切り替わる場合は reset する
  - all-diff mode に入るときは、現在の `wideTimelineCardKeys` に対象 `cardKey` があるかを記録してから対象 card を全幅表示にする。all-diff mode 中は通常の card width toggle と競合しないよう、幅操作は all-diff toggle 側に集約し、閉じると記録した幅状態へ戻す
  - all-diff mode は全 entry を可視対象にし、各 entry を expanded として描画する。ただし `expandedPatchEntries` に全 entry id を恒久追加せず、mode 解除時は対象 group の個別 expanded state も閉じて compact summary に戻す
  - page search による一時的な patch group 展開は all-diff mode と別状態として扱う。検索の一時展開が発生しても `全差分を開く` の pressed state は変えず、all-diff mode 中に検索しても mode を解除しない
  - all-diff mode の diff body は既存の `renderPatchEntry` / deferred patch detail rendering を再利用し、loading / retry / detailsLoadFailed の表示も file 単位で維持する。オーバーレイ用に同じ diff DOM を二重生成しない
  - Webview 側は environment 行を軽量メタカードとして描画し、CWD など長い値は表示崩れしないよう省略 / 折り返しする
  - Webview 側は tool 実行メタ情報を tool カードの meta tag として表示し、status はローカライズ済みラベルへ正規化する
  - Webview 側は日付ガイド用 item に `attachmentKind` と attachment summary を渡し、添付あり message をガイド上で識別できるようにする
  - Webview 側の日付ガイド attachment summary では、最大 3 種類の要約、hidden unique kind 数の `+N`、必要時の総添付数 suffix を分けて扱う
  - Webview 側は IntersectionObserver で表示範囲付近の画像だけ data URI を要求し、セッション切替時は画像データキャッシュを破棄する
  - Webview 側の `saveImage` / `saveAttachment` message は現在の session `fsPath` を添えて送信し、host 側は stale / missing session request を保存処理から除外する
  - `follow` モードは、`liveRunningTurnId` / `latestTurnId` がある場合はその turn 内の live running marker、completed end marker、最後の意味ある `.row` の順に優先し、末尾が `patchGroup` の場合は直前の非 `patchGroup` 行を優先する。該当 turn の描画行がない場合は描画済み marker / visual target へフォールバックする
  - セッションタイムライン末尾ボタンは、`#timeline` に描画済みの最後の visual target へスクロールする。末尾が diff / patch group card、running marker、completed end marker、collapsed summary marker のいずれでも、現在の表示状態を尊重してそこへ移動する
  - patch group のカード幅保持キーは `turnId`、メッセージ index、変更ファイル情報などから安定的に作る
- Markdown transcript: `src/transcript/*`
  - 仮想 document の tab basename は安全化した `displayTitle.md` とし、session identity は URI query の検証済み `fsPath` で維持する
  - Markdown を開く操作では、同じセッションで現在の `displayTitle` から作った名前が一致する文書を再利用する。履歴タブや旧名の Markdown が開いていても、現在の名前で開ける
  - 本文とメッセージの行番号は正規化した `fsPath` ごとに保持する。対応する文書と保留中の操作がなくなったとき、またはプロバイダーの破棄時に解放する。以前の URI で復元する場合も、現在の History Index にあるセッションだけを読み込む
  - tab title 用の名前は path separator、control / bidi 制御、Windows device name、長さを安全化する。Sanitized Markdown / raw JSONL export の実ファイル名には使用しない
  - Codex session の `Location: Active` / `Location: Archived` を transcript metadata として表示する
  - Export した Markdown transcript でも同じ Location metadata を出力する
  - 添付 / ファイル参照は本文へ raw tag / `Files mentioned` block を出さず、attachment summary として出力する
  - Resume 用 text は clean text と attachment summary を使い、バイナリ再添付や raw block の再生成は行わない
- Control / Status ビュー: `src/tree/utilityTrees.ts`
  - Status は Codex source と archived sessions が有効な場合だけ Codex archived 件数と Codex archived sessions root を表示する
  - Codex archived sessions root は、Codex source が無効な場合や archived sessions が無効な場合は表示しない
  - Current project 表示は、プロジェクト別名がある場合に alias label を使う
- History / Pinned / Search ツリー: `src/tree/*`
  - History は `date` / `sessionsList` の表示モードを持ち、`sessionsList` ではセッションをフラット表示して現在の表示順を適用する
  - プロジェクト別名がある場合は、Project node、session description、tooltip、Search の session 行表示に alias を反映する
  - Project node の contextValue は CWD 有無で `codexHistoryViewer.project.withCwd` / `codexHistoryViewer.project.noCwd` に分け、CWD なしには alias menu を出さない
  - archived Codex session は description / tooltip / icon 色で通常履歴と区別する
  - `sessionRow.showTimestamp` / `sessionRow.showProject` はセッション親行のlabel / descriptionだけを切り替える。descriptionの共通要素は1回だけ組み立て、そこから行用とtooltip用を生成する。tooltipには日時と関連付け後Projectを含む完全なlabel / descriptionを維持し、Search hit件数とProject以外のdescription要素を残す
  - History / Pinned は独立した5状態の表示対象を持ち、Search は History の表示対象に従う。`activeVisible` では archived Codex session と非表示sessionを除外し、`all` では保存場所と非表示状態を問わず対象にする
  - `preview.tooltipMode = full` のセッションツールチップ末尾には、表示文字数 0 の tooltip 専用 command link を置く。許可コマンドは内部 command だけに限定し、localized title は持たせるが新しい link label は表示しない。command URI には session identity から作った固定長の SHA-256 参照だけを入れ、現在の History Index から一意に再解決する。外部由来文字列は Markdown punctuation をエスケープし、対象行からツールチップ内へポインターが移っても VS Code が閉じない操作可能な hover として扱わせる。既存のプレビュー本文は省略せず、`compact` / `titleOnly` と Search の個別 hit tooltip は変更しない

### 4.11 ツール意味付けレイヤー

- `src/tools/toolSemantics.ts`
  - ツール名からカード表示用のメタ情報（アイコン・アクセント・ラベル）を解決する
  - `exec` / `functions.exec` は「コード実行」とコード用アイコンで表示する。`wait` と同様に重複する呼び出しIDの副行だけを省き、元のコード・結果・画像・メタ情報を維持する。シェル実行やブラウザ操作、成功・失敗の状態を本文から推測せず、`exec_command` や任意namespaceの類似名の分類は変更しない
  - `wait` / `functions.wait` は「待機／結果取得」と時計アイコンで表示する。ブラウザ固有操作や実行状態を推測せず、元のツール名・メタ情報・画像・詳細を維持する。`wait_agent` は既存のAgent分類を維持する
  - `detailsOnly` / `compactCards` の表示モードを制御するビルダーを提供する
- `src/tools/toolTypes.ts`
  - ツール関連の共通型定義

### 4.12 ローカルファイルリンク

- `:25-27` または `#L25-L27` で指定した範囲は終端行の末尾まで選択する。Session Viewer と拡張内 Markdown の双方で、既存の作業ディレクトリとプロジェクトのパス再関連付けを使う
- `[ラベル](codex://threads/<UUID>)` のインラインリンクは、確定済みの現在の Codex 履歴から一意に特定できる場合、Session Viewer または Markdown の別タブで表示する。初回表示まで元と対象を再確認し、表示元の会話 ID とリンク先の UUID を実データに照合する。圧縮・展開後に同じ Markdown タブを開き直した場合は、新しく表示した履歴のパスを照合に使う。対象と継承履歴は許可済みルートに属する実体を確認した読み取りハンドルから取得する

- `src/utils/localFileLinks.ts`
  - Webview / transcript 内のローカルパス文字列を VS Code URI に変換する
  - ワークスペース相対パス・行番号指定（`#L39`・`#L39-L45`・`#L39C2`）に対応する
- `src/transcript/transcriptDocumentLinkProvider.ts`
  - Markdown transcript ドキュメント上のリンクを `DocumentLinkProvider` として解決する

### 4.13 設定

- `src/settings.ts`
  - 拡張設定の読み取りヘルパーをまとめる
  - `codex.archivedSessions.enabled`、`codex.archivedSessionsRoot`、`preview.*`、`search.*`、`history.titleSource`、`sessionRow.*`、`autoRefresh.*`、`chat.openPosition`、`chat.toolDisplayMode`、`images.*`、`webview.restoreAfterReload` などの設定もここで管理する
  - 数値設定は下限 / 上限を丸め、想定外の enum 値は既定値へ戻す
  - `webview.restoreAfterReload` は通常履歴、ファイル履歴、履歴インサイト、専用設定画面を条件付き復元する実験的なopt-in設定として既定`false`とし、変更は次回のReload Window / VS Code再起動後に反映する
  - `preview.maxMessages` は `1..50`、`search.maxResults` は `1..10000` に丸め、`package.json` の `minimum` / `maximum` と一致させる
  - `codex.archivedSessionsRoot` が空の場合は `sessionsRoot` の兄弟 `archived_sessions` を使う
  - `sources.enabled` は最上位の親設定であり、`codex` が含まれない場合は `codex.archivedSessions.enabled` が true でも archived sessions を無効扱いにする
- `src/utils/dateTimeSettings.ts`
  - 日付時刻表示は VS Code Extension Host のタイムゾーンを使う
  - UI 言語はタイムゾーン決定に使わない

#### 4.13.1 専用設定画面

設定の反映時期はcatalogの`applyTiming`で明示し、専用設定画面の項目名の横へバッヂを表示する。`windowReload`は起動時表示7項目と拡張機能タブの復元、`sessionReload`は現在のユーザー指示の固定が対象で、値や変更有無から推測しない。バッヂの補足はツールチップと支援技術向けの説明で伝え、対象controlにも関連付ける。起動時表示の本文は項目の役割だけとし、動作条件は選択中の補足へ分ける。VS Code標準設定には短い反映時期の説明を残す。

- `codexHistoryViewer.openSettings` は `SettingsPanelManager` が管理する singleton の editor Webview を開く。既に開いている場合は新規作成せず、既存パネルを表示する。
- 設定は「一般」「履歴ソース」「履歴一覧」「検索」「セッション表示」「再開・連携」の6カテゴリに分類し、管理用の「メンテナンス」と情報用の「拡張機能情報」を加えた8ページ構成とする。Agent Runs、Branch Navigation、Webview 復元は利用場所に応じたカテゴリへ配置する。2.18.1でAgent RunsとBranch Navigationの「実験的」表示を解除し、圧縮履歴とWebview 復元は維持する。
- 専用設定画面で扱う設定はcatalogを正本とし、manifestのキー、型、既定値、scopeと照合する。`ui.alwaysShowHeaderActions` と `debug.logging.enabled` はbootstrap modelおよび更新許可リストへ含めない。
- `codex` / `claude` は保存値として維持し、表示だけを `Codex` / `Claude Code` とする。移行処理は不要で、既存の user / workspace / workspace-folder 設定をそのまま読む。
- application scope はユーザー、window scope はユーザー／ワークスペース、resource scope はユーザー／ワークスペース／ワークスペースフォルダーで編集できる。未設定値は下位scopeから継承し、現在のscopeより上位に上書きがあれば画面に示す。
- Webview messageは型、設定キー、scope、値のallowlist・範囲をhostで再検証する。各設定snapshotにopaqueな値トークンを付け、保存直前に対象scopeのraw値を再照合して、外部変更と競合した更新を拒否する。設定更新、一括reset、importの実行中はconfiguration changeによる途中snapshotを保留し、operation完了時の確定snapshotだけを公開する。
- フォルダー選択はhostのfolder pickerで行い、`file` URIだけを設定へ保存する。手入力されたpathは制御文字、長さ、URI schemeを検証し、Windows drive prefixだけをscheme形式の例外として許可する。Webviewへworkspace folderの完全パスをtarget IDとして渡さず、opaque IDを使う。
- HTMLはnonce付きCSPとローカルCSS/JavaScriptだけを許可する。Webview側は表示文字列を`textContent`で構築し、設定値をHTMLとして解釈しない。
- 左ナビゲーションはicon付きで展開／折りたたみでき、状態をWebview stateへ保持する。狭幅ではheaderから開くdrawerへ切り替え、開いたまま760pxを超えた場合はmodal状態を解除して非表示buttonへfocusを残さない。headerは拡張機能icon、title、version metadataで構成し、通常は製品名を含むtitleとversion／license／copyrightを表示する。wide headerは上padding 14px、row gap 4px、下margin 10px、icon 38px、title 24pxとする。760px以下ではmenu、34px icon、row gap 8px、header下margin 10pxとし、設定対象select直下を詰める。タイトル短縮は760pxのlayout breakpointと分離し、完全title／metadataの実測幅へ8pxのguardを加えた値がtitle blockの利用可能幅を超える場合だけ、localizedな「設定」／`Settings`と`v{version}`へ切り替える。ResizeObserver、window resize、再描画時の同期測定で拡縮、Zoom、言語変更へ追従し、幅が戻れば完全表示へ戻す。空のglobal status行は全幅で配置せず、設定対象の切替中またはrequestへ関連付けられないWebview error時だけmin-height 18pxの行を表示する。エクスポート、インポート、resetなど保守操作の成功／失敗はVS Code標準のinformation／error通知へ出し、cancelは通知しない。保守操作中はbuttonと設定対象selectorを無効化し、header高を変えない。「拡張機能情報」のcontent見出しは置かず、3tabのバージョン情報には同じcurrentColor iconを表示するため、compact headerで隠したlicense／copyrightも情報pageでは確認できる。折りたたみnavigation列は52pxとし、icon色は`foreground`へ追従する。High Contrastは`vscode-high-contrast`／`vscode-high-contrast-light` body classと`forced-colors`の双方でborder、選択outline、switchを補強する。
- 複数選択はcheckboxの横並びやcomma区切り文字列ではなく、履歴インサイトの絞り込みと同系統のpill chipとpopoverで表示する。個別resetとfolder pickerはtooltip・`aria-label`付きicon buttonとし、操作領域の幅を揃える。
- 設定label、description、option labelは、セッションビュー、履歴ビュー、コマンドパレット、右クリックメニューで使われる機能名と対応させ、manifest設定の説明とも実際の適用範囲、無効時に残る操作、実験機能の制約を一致させる。例として「セッションを専用タブで開く」「ファイルの AI 更新履歴」「通常表示／軽量表示」「Codex で再開」を説明内でも同じ表記にし、英語UIも`Normal View`／`Lightweight View`へ統一する。非同期復元の遅延／重複、Agent RunsのCodex・Claude Code対応、Branch NavigationのWorktree非対応、CLI再開時のEnter操作を明示する。メンテナンスの「旧データを削除」は整理できるデータがある場合に表示する。表示文言の調整だけでは保存keyやenumを変更しない。
- セッション表示では初期表示位置、sticky user prompt、performance、tool表示、長文folding、turn timelineを「セッションビュー」cardへ統合し、card内のlabelは「パフォーマンスモード」「ツール表示」と簡潔にする。1種類の履歴ソースだけに適用される設定はcatalogの`sourceBadge`を正本として`Codex`／`Claude Code` badgeを表示する。Agent RunsとBranch Navigationは両履歴ソース対応のため限定badgeを付けず、2.18.1以降はリソース使用量iconだけを維持する。
- CPU、memory、disk accessなどの使用量へ影響する設定はcatalogの`resourceImpact`を正本とし、label横へtheme追従のgauge iconを表示する。icon wrapperはlocalized tooltipと`role=img`／`aria-label`を持ち、外部assetやicon fontには依存しない。自動更新3設定、最大検索結果数、検索index内容、Codex利用枠表示も対象に含める。
- OSのファイル管理アプリと区別するため、`fileChangeHistory.explorerContextMenu.enabled` は「VS Code のファイル一覧」と表示する。wide表示は最大1440px、左右24pxの外側padding、約210pxの左navigationとし、header下の左navigationと右contentを独立してscrollさせる。navigation group見出しは11pxとする。同一pageの再描画ではfocusをスクロールさせず左右それぞれのscroll座標を維持し、navigationによるpage切替時だけ右contentを新しいpageの先頭へ移動する。狭幅ではbody scrollとdrawer表示へ戻す。
- header metadataは全pageで`v{version} · {license} · Copyright (c) {years} HizTam`を表示する。copyrightは2026年を開始年とし、2027年以降はextension hostの現在年までの範囲へ自動更新する。「拡張機能情報」はcontent見出しを表示せず、「バージョン情報」「ライセンス」「サードパーティライセンス」の3tabで構成する。3つの`tabpanel`は対応するtabの`aria-controls`先としてDOMへ常設し、非選択panelを`hidden`にする。wide表示ではtab panelだけ、狭幅ではbodyだけをscrollさせ、ライセンス文書の二重scrollを避ける。UIのtab labelは日本語／英語へ統一し、法的文書本文は原文を維持する。
- バージョン情報tabにはstar icon付きのsecondary button「GitHub」、heart icon付きのsecondary button「GitHub Sponsorsで支援」の順でaction行を表示し、その下に「セキュリティ情報」／`Security Information`、脆弱性報告、変更履歴、コマンド一覧への関連リンクを表示する。6つの外部導線は、開く対象と外部ブラウザーへ遷移することを説明する英語・日本語の`title` tooltipを持つ。Copyright表示とは同じ行へ置かず、3tab構成を維持してSecurity、CHANGELOG、commandsを独立tabにはしない。セキュリティ情報linkの遷移先文書はGitHub標準の`Security Policy`見出しを維持する。WebviewはSponsorsの固定actionまたはrepositoryを含む5種類の固定resource IDだけをhostへ送り、hostがallowlist内の固定GitHub URLを`vscode.env.openExternal`で開く。WebviewからURLを受け取らず、Star状態や件数、外部widget、外部script、GitHub APIを読み込まない。
- メンテナンスはユーザー設定初期化、scope別の設定backup、cache／検索index再作成、保存data整理、標準設定への導線を集約する。対象を確認できた場合に「旧データを削除する」を表示する。backupはuser、現在のworkspace、明示選択したworkspace folderを別々のversioned UTF-8 JSONとしてexport / importし、extension ID、scope、key、型、enum、範囲、重複、sizeを検証する。別scope用fileは拒否し、import途中失敗時は変更済み値をrollbackする。export時の既定ファイル名にはscope種別、取得可能なworkspace／folder名、安全なUTC日時を含め、user homeの絶対pathをsave dialogの既定URIにする。workspace／folder用backupの説明では、target metadataに絶対pathまたはURIが含まれ得ることをexport前に明示する。
- LICENSEは開発ツリーの`LICENSE`とVSIX内で改名される`LICENSE.txt`を固定候補として扱い、third-party noticeとともにpackage内の固定URIから`workspace.fs`で非同期かつ上限付きで読む。remote／virtual extension hostでも利用できるようにし、Webviewでは`textContent`だけで表示する。読込中または失敗時も設定編集は継続できる。
- 実行時文言は `localization/locales/en.json` / `localization/locales/ja.json` の `runtime` で管理し、生成したbundleの英語・日本語のkey parityと静的参照を検査する。廃止UIの未使用keyは残さず、メンテナンスから従来の `@ext:` 絞り込み付きVS Code設定画面を開けなかった場合は専用のlocalized errorを返す。

- パネルは `retainContextWhenHidden` を使い、manifestへ`onWebviewPanel:codexHistoryViewer.settings`を常時宣言したうえで、extension起動時に`webview.restoreAfterReload`が有効な場合だけ`codexHistoryViewer.settings`のserializerを登録する。復元panelには通常openと同じoptions、icon、HTML、handlerを設定し、先に手動openされたpanelがある場合は遅延復元panelを閉じてsingletonを維持する。active page、navigation展開状態、About tabは既存Webview stateから復元し、設定が無効な場合はReload Window後に自動復元しない。
- 実効値はコントロール自体で示し、「継承値」badgeは表示しない。ユーザーscopeのbooleanは通常オン／オフだけで操作し、保存値が不正な場合を除いてresetを表示しない。選択・数値・パス等のユーザーscopeでは「既定値に戻す」、workspace／workspace-folder scopeでは明示的な上書きを消す「継承に戻す」を表示する。
- selectの選択肢説明やmulti-selectの折り返しでcontrol列が高くなっても、reset iconは先頭の操作面の真右へ固定する。変更済み設定は行ごとの`modified`をhostで確定し、左端へ絶対配置した幅2pxの疑似要素で表示するため、表示状態によって本文やcontrolを横移動させない。色はVS Code標準設定画面の`settings.modifiedItemIndicator`へ追従し、High Contrast／forced colorsではcontrast色へfallbackする。lineはraw明示値の存在ではなく現在の正規化値とreset後のscope別基準値との差を示し、userはextension既定値、workspaceはuser／既定値、workspace-folderはworkspace／user／既定値を基準にする。全controlで手動復帰時にlineを消し、基準値と同じ有効な明示値ではreset iconも隠すが、raw値は自動削除せず将来の継承固定を維持する。将来基準値との差が生じるか現在値／基準値が不正になればlineとreset iconを再表示する。現在scopeに明示値がない場合は継承値が既定値と異なっても着色しない。
- 専用設定画面のCodex／Claude Code再開操作は、履歴ソースと同じ2項目のmulti-selectとして表示する。Hostは保存済み`extension`／`cli`／`both`を表示用配列へ展開し、Webviewから受け取る1～2件の既知かつ重複しない選択を既存enumへ戻してから検証・保存する。manifest、VS Code標準設定画面、backup、再開処理が扱う永続値は変更しない。

#### 4.13.2 リモートの Codex App Server の停止

- 設定の「メンテナンス → トラブルシューティング」に、「Codex」「実験的」「要注意」のバッジを付けた操作「リモートの VS Code 用 Codex App Server の停止」を配置する。Remote SSH かつ Codex 履歴ソースが有効な場合だけ表示し、Linux の Workspace Extension Host、信頼済みワークスペースでのみ操作できる。Codex ソースの無効化で既存候補を失効させ、取得中・確認待ちの操作も拒否する。ローカル、WSL、コンテナーは対象外。
- `RemoteCodexController` が表示モデル、候補トークン、確認ダイアログを管理し、既存の設定操作キューで直列化する。Webview とコントローラーでも処理中の重複操作を拒否する。Webview は PID やパスではなく一時トークンを送る。トークンは 5 分で失効し、再調査・設定変更・パネル破棄・停止試行で無効になる。再生成や復元時に停止候補を復元しない。
- `RemoteCodexAppServerService` はリモート Extension Host の PATH を順に調べ、`/usr/local/bin/python3`、`/usr/bin/python3`、`/bin/python3` も補助候補にする。空・相対 PATH、ワークスペース内の候補、リンク先がワークスペース内の候補は除外する。実ファイルと実行権限を確認し、解決した絶対パスから同梱の `resources/helpers/remote_codex_app_server.py` を isolated mode で起動する。探索の上限は 10 秒、プローブは候補ごとに最大 3 秒で、Python 3.9 以上と Linux pidfd 対応（カーネル 5.3 以上）を確認する。`which` やシェルは使わず、非対応候補の次も確認する。能力確認を通過した Python にだけ本操作を一度送る。追加の Python パッケージは不要で、非対応時は通常の PID kill に fallback しない。Python のインストールは利用者が行う。参照する PATH は対話ターミナルのシェル設定と異なる場合がある。
- 同一ユーザーの `.vscode-server` / `.vscode-server-insiders` 配下にある `openai.chatgpt-*` の Linux バイナリーで、既知の stdio `app-server` 起動引数と、標準入力・出力の匿名パイプまたはソケットを確認できるプロセスだけを候補にする。Node.js の `stdio: "pipe"` は Linux 上で `socket:[inode]` になるため、`pipe:[inode]` と両方を受理する。通常ファイル、端末、`/dev/null`、ネットワーク待受・daemon の起動引数、カスタムインストール先は対象外。現 Extension Host 配下は「この VS Code で使用中」の注意表示付きで選択・停止できる。親系譜を確認できない候補は表示するが停止できない。古いプロセスを自動で残留と判定しない。
- 候補を 3 段の表組で表示する。上段は PID・接続元・各項目の「停止…」ボタン、中段は起動日時・履歴更新、下段は親 PID・拡張ビルドとする。ラジオボタンと共通の停止ボタンは置かない。Host がラベルと値を分けた表示モデルを渡し、Webview は定義リストと CSS Grid で整列する。カード内の表示幅が狭い場合は項目単位で縦に並べる。接続元バッジは「この VS Code」「この接続外」「系譜不明」で示し、「この接続外」を残留・未使用とは判定しない。停止ボタンはアクセシブル名に PID を含め、共通の注意・各候補の詳細・該当する警告を `aria-describedby` で参照する。再調査でトークンが変わった後のフォーカスは再調査ボタンへ戻す。
- 設定された Codex 履歴フォルダー全体の最終更新を一覧の上に表示する。候補ごとの履歴日時は、そのフォルダー内の履歴を候補が書き込み用に開いていると確認できた場合だけ表示する。履歴本文は読まない。確認できない日時や走査上限は不明として扱い、更新日時を停止の安全性の根拠にしない。履歴更新の定義、共通の注意、現在の Host の警告は一覧下に各 1 回表示し、系譜不明の停止できない理由は候補内に残す。
- 対象の「停止…」を押した後、そのサーバーが扱うすべての会話や実行中タスクを中断する可能性をモーダルで確認する。現在の Host の場合は見出しでも使用元を明示する。Host が確認後に作る `allowCurrentHost: true` がなければ、ヘルパーは現在の Host 配下の停止を拒否する。Webview からこの許可フラグは受け付けず、親系譜不明は許可の有無にかかわらず拒否する。確認待ち中も世代・設定・信頼・期限を再確認する。
- 停止試行後は、成功・未終了・結果不明・失敗のいずれでも同じ接続・設定が有効な間に 1 回だけ候補を自動再調査する。確認キャンセル・不正トークン・期限切れ・設定や接続の変更時は自動再調査しない。停止と調査の結果を分離し、対象 PID を付けた停止結果を再調査後も維持する。初回調査は手動とし、定期調査や停止要求の自動再送は行わない。
- 停止・再調査中は操作を無効にし、直前の一覧と調査日時を表示用に残す。トークンの有効性は表示情報と分離して失効させ、調査成功時だけ新しいトークンと一覧へ置き換える。調査失敗時は前回の一覧である旨と調査エラーを表示し、停止を無効のまま再調査ボタンを使えるようにする。正常な調査で 0 件の場合は対象なしを表示する。途中の状態は設定パネルへ配信し、パネル破棄・設定変更後の遅延結果では候補を復活させない。
- 活動種別・調査エラー・停止結果は翻訳前の意味情報で保持し、表示モデルを作る時に現在言語へ投影する。言語変更だけで候補や結果を消去せず、処理中も remote 操作に限って snapshot を再配信する。既表示のネイティブ確認ダイアログは作り直さず、元のボタンラベルとの照合と確認後の安全検証を維持する。
- 内部識別情報の `hostRelation` は `currentHost` / `otherHost` / `unknownParent` とする。実行直前に PID、開始 tick、UID、実行ファイルと inode、親 PID、引数、Host との関係を照合し、pidfd に対して SIGTERM を送る。最大 45 秒で終了を確認できなければ未終了と表示する。結果不明時も再送せず、一括停止、強制終了、ロックファイル削除は行わない。終了後は利用したい Codex アプリまたは拡張で会話を開き直す・再試行するよう案内する。会話単位の解放や復旧は保証しない。
- 「この VS Code」のサーバーを停止すると本家 Codex 拡張がエラーを表示し、その画面の「もう一度試す」でこの VS Code ウィンドウ全体が再読み込みされる旨を、一覧下、現在の Host の確認ダイアログ、停止成功メッセージに明記する。本家の `codex-app-server-restart` は `workbench.action.reloadWindow` を実行する。本拡張から再読み込みを自動実行しない。


### 4.14 ローカライズ

翻訳の正本は `localization/locales/<locale>.json` とする。初期同梱は `en` / `ja`。`localization/catalog.config.json` の `defaultLocale` が既定言語を指定し、現在は英語である。外部ディレクトリやワークスペースの翻訳ファイルは実行時に読み込まない。

- `schemaVersion: 1`、`locale`、`nativeName`、`manifest`、`runtime` を記載する。`completeness` は省略時 `partial`、`order` は省略時100、`aliases` は省略時空配列。
- `locale` とファイル名は一致する小文字の正規言語タグとする。韓国語は `ko`、フランス語は `fr`、中国語の簡体字・繁体字は例えば `zh-hans` / `zh-hant`。別名が必要なら `aliases` に記載し、他言語や別名との衝突を禁止する。
- 同梱一覧にない言語も追加できる。ファイル名と `locale` の不一致、大文字名、不正な言語タグはエラーになる。構文が正しいタグのIANA登録やICUへの収録は必須にせず、名前が取得できなければ `nativeName` を使う。
- `nativeName` は `한국어` など自言語での名前。設定の「韓国語」「Korean」などは、ビルド時に `Intl.DisplayNames` で全対応言語について生成する。取得できない名前は `nativeName`、次に言語IDへ戻す。既存言語のファイルへ新言語名を追記する必要はない。
- `completeness` の省略または `partial` 指定では欠落したキーを英語で補完し、`complete` は欠落をエラーにする。補完元の既定言語は `complete` 必須で、既存英日にも引き続き明記する。省略時の正規化はメモリー内だけで行い、原本は書き換えず、明示的な `partial` と同じ生成物を得る。これは翻訳ファイルの検証方針であり、利用者向け設定ではない。`null` などの不正な `completeness` 値、訳文の空文字、未知キー、型不正、プレースホルダーの過不足は省略時も拒否する。
- `manifest` はコマンド名・設定説明など、`runtime` は `t(...)` で参照する通知・QuickPick・Webviewの文言を担当する。新しい文言は英日正本へ追加し、Webviewでは `localization/webview-keys.json` に対応を記載する。動的キーは `localization/key-usage.json` で許容集合を管理する。

追加言語はこの1ファイルを置いて再ビルド・配布することで反映する。インストール済み拡張へのファイル追加だけでは静的manifestは更新されない。Node / ICUによる名前の差を防ぐため、生成環境は `.node-version` の Node.js と ICU 78.3 に固定する。

`scripts/generate-localization.mjs` は、設定の言語enum、`package.nls*.json`、`l10n/bundle.l10n*.json`、`src/generated/*`、`media/generated/localization.js` を生成する。翻訳本文を含む生成JSON・TS・JSはGit管理外とし、直接編集しない。翻訳正本、UI定義、`package.json` と、翻訳本文を含まない `localization/generated-files.json` を管理対象とする。台帳は所有ファイルとhashを記録し、所有外ファイルや手編集された生成物を上書きしない。削除した言語の所有済み生成物だけを除去する。台帳自体がない、または壊れている場合は生成を停止し、無条件に上書きしない。全入力の検証後に一時ファイルから置換し、所有記録を最後に更新する。重複JSONキー、不正UTF-8、BOM、CRLF、危険なプロパティ・パス、リンク、サイズ上限超過を拒否する。

- `npm run generate:l10n` は生成、`npm run check:l10n` は書き込みを伴わない整合性検査。`compile` / `build:webview` / `package` / `typecheck` / `lint` / `vscode:prepublish` は生成を先行する。生成物のないcheckout直後も、通常の型検査やビルドで必要なファイルが揃う。`check:l10n` 単独では欠損を補わず、先に `generate:l10n` が必要と案内する。
- 生成は `.l10n-build/lock` で排他し、競合時は最大30秒待機する。PIDだけで残存ロックを削除しない。異常終了後は生成・watchプロセスが存在しないことを確認してから、このロックディレクトリだけを除去し再生成する。
- ロックで停止した場合は上記の復旧手順をエラーにも表示する。文字化け検査では `???` を拒否し、従来の日本語固有の検出パターンは日本語系 locale にだけ適用する。他言語には日本語の文字パターンを適用しない。
- `watch` / `watch:webview` は翻訳入力の変更で自分のコンパイラを停止し、生成に成功してから再起動する。不正な入力のままコンパイルを続けない。
- 生成元 `localization/` と作業領域はVSIXへ含めず、生成したmanifest・bundle・catalog・Webview資産を同梱する。`.gitignore` と `.vscodeignore` は用途が異なり、Git管理外の生成物も配布対象とする。

独自メニューの定義・転送先は `localization/ui-contributions.json` から生成する。既存の `codexHistoryViewer.ui.ja.*` / `.en.*` とbase command ID、転送引数、並び順は維持する。追加言語にも同じaliasを展開する。タイトルは固定言語のNLSキーで全NLSファイルへ同じ値を生成し、`codexHistoryViewer.uiLang` の条件で選ぶ。これによりVS Codeの表示言語と独自設定が異なっても独自メニューは設定に従う。標準設定画面と通常のCommand Palette文言はVS Code側のNLS解決に従う。

`src/localization/localeCatalog.ts` が対応言語・別名・環境言語の解決を共有する。既存設定の読み取りは別名や大文字を正規化し、未知の保存値は環境言語、次に英語へフォールバックする。保存値は勝手に書き換えない。専用設定画面の書き込みと設定バックアップの読み込みは `auto` または同梱言語の正規IDだけを受理する。

`src/i18n.ts` はcatalog内の固定ファイルとSHA-256が一致する同梱bundleだけを読み、成功・失敗をキャッシュする。読めない場合はコンパイル済み英語と英語のmenu contextへ揃え、本文やパスを含めない診断とローカライズ済み通知を一度出す。`vscode.l10n` の暗黙fallbackには依存しない。

4種類のWebviewは共通bootstrap、fingerprint、既定文言、実効言語のHTML `lang` を使う。bootstrapの欠落・不一致はHostへ本文を含まない失敗通知を送り、スクリプト不要の英語エラー表示へ切り替える。`localeRevision` はデータのrevisionと分離し、非同期処理後の送信時に最新文言を付ける。古い言語の応答で文言を巻き戻さず、有効な履歴更新は受け取る。言語変更では履歴を再解析せず、スクロール、入力、詳細開閉、検索、フィルターの編集中状態を保持する。日付の表示用formatterは実効言語を使い、数値解析・保存形式・タイムゾーン処理用の固定localeは維持する。

Chat の言語投影には履歴 source を渡し、Codex Fork と Claude 分岐の文言を区別する。一部未読込の注記は `noticeKind: historyIncomplete` で識別し、送信時と再描画時に訳文を更新する。Agent Runs は言語変更時にキャッシュ済みの関係から表示名を再投影し、同じ関係の generation と操作対象を維持する。

UI の辞書管理と日本語への翻訳は区別する。`From` / `To`、メモ下の `Start` / `CWD` / `Originator` / `CLI` / `Model Provider` / `Source` など、英語を維持する表示も英日辞書に明記する。Transcript、簡易プロンプト、Handoff 本文や添付要約は、この UI 補完に伴う追加翻訳の対象にしない。

- ツールカードは詳細引数を省略する前に `toolKind`、`secondary`、`badge` の種類・値を確定し、現在の Webview 辞書で表示する。生のコマンド・パス・ツール名は翻訳しない。旧モデルの表示文字列は互換用の fallback とし、文字列から種類を推測しない。
- 添付の自動表示名は生成時に `displayLabel` へ由来を記録する。元の `label` は保存名と非 UI 出力に使い、Webview だけが検証済みの表示情報を受け取る。同じ名前の実ファイルを翻訳しない。Claude の placeholder 書式・照合は維持し、行数は先頭ゼロを含む数字の綴りを保持する。遅延画像と開いたプレビューも現在言語で表示する。
- File History は `loading`（phase付き）、`error`（種類と外部詳細）、`content` を Webview 内で区別する。言語・stale・しおり更新で読込中や失敗画面を空表示へ戻さない。キャンセルは既存の内容または空表示に復帰する。追加読込の通知は到着時の辞書を使う。
- File Historyの履歴オープン失敗は、`inlineError`に`errorKind: openHistoryFailed`と従来の外部エラー詳細を送り、Webviewの現在言語で一過性通知を表示する。表示中の言語変更は同じ通知要素の文面だけを更新し、約2.4秒の寿命を延長・再通知しない。詳細は翻訳せずtextContentで表示し、不明な種類は汎用エラー、旧Hostのmessageは互換fallbackにする。
- File Historyの初期／追加読込、履歴オープン、対象ファイルオープンの失敗詳細は、共通helperでError.messageまたは非空文字列だけを取り出す。任意オブジェクトの文字列化やstack送信は行わない。詳細がなければ履歴オープンは汎用エラー、対象ファイルオープンは対象パスを既存エラー文へ渡す。
- 差分詳細の失敗は entry ID の集合で保持し、本文と再試行ボタンを再描画時に翻訳する。同一失敗の再配信では DOM を置換しない。開いている分岐ダイアログも再描画し、幅・倍率・スクロール・展開状態・安定した操作キーによるフォーカスを引き継ぐ。言語変更による履歴・差分・画像・分岐の再取得は行わない。
- 初期ツールバーは生成済み既定辞書を使う。仮タブ名は由来を追跡して更新し、実セッション名と取り違えない。確認ダイアログは表示文字列とは別の操作 ID で判定する。

静的検査は既存の翻訳キー・placeholder・生成物整合性に加え、通知 API と初期ツールバーボタンの直接リテラル、Webview の静的辞書プロパティを確認する。プロトコル文字列、生データ、英日同値を一律には禁止しない。

自動復元ではWebviewのreadyが起動時の履歴インデックスより先に届く場合がある。チャットとファイル変更履歴は共通の初回履歴更新の完了を待ってからセッション一覧を取得する。待機中に閉じた、または別の読み込み世代へ移ったパネルでは旧要求を実行しない。

実行時のViewタイトルは `runtime.view.*`、manifestのタイトルは `view.*` と責務を分ける。表示文字列をソースへ直書きせず、ソースコメントは英語で記述する。

拡張機能一覧・Marketplace向けの表示名は、英日とも `manifest.ext.displayName` の `Codex History Viewer - Codex, Claude Code and Antigravity` を使う。サイドバー、コマンド分類、設定画面内の製品名は既存の短い表記を使い、拡張ID・設定キーとは区別する。

### 4.15 診断ログ

- `src/services/logger.ts`
- `codexHistoryViewer.debug.logging.enabled` が `true` のときだけ OutputChannel `Codex History Viewer` に出力する
- セッションビューのタブ復帰診断では `viewLayout` scopeとして、イベント名、view-state revision、visibility、viewport / toolbar / scroll root幅、幅保持・mask・安定化状態だけを出力し、セッションパスや本文は含めない
  - 出力内容は件数と処理時間のみとし、セッションパス・セッションID・メッセージ本文は含めない
  - ログ時刻はローカル時刻で出力し、`Asia/Tokyo` などのタイムゾーン名は付けない
- `src/services/historyService.ts`
  - `history.refresh done` として `totalMs` / `discoverMs` / `processMs` / `cacheHit` / `cacheMiss` などを出力する
- `src/services/searchIndexService.ts`
  - `search.index ensure done` として `orphanRemoved` / `missingRemoved` / `cacheHit` / `rebuilt` などを出力する
- `src/chat/chatPanelManager.ts`
  - `chatOpenPosition ...` として復元対象メッセージの記録 / 復元状況を出力する
  - セッションパス全体は出さず、ファイル名相当の安全化した識別子だけを出す
- `Debug Info (Copy)` のような通常 UI 導線は持たない
  - 必要時は `settings.json` で診断ログを有効化し、OutputChannel からコピーする

### 4.16 しおり / 日付ガイド実装

- `src/services/bookmarkStore.ts`
  - しおり状態を VS Code `globalState` の `codexHistoryViewer.bookmarks.v1` に保存する
  - `BookmarkTarget` / `BookmarkEntry` を正規化し、不正な key / kind / path は保存しない
  - `buildBookmarkKey` は `sessionCacheKey`、target kind、必要な識別情報から保存キーを作る
  - `patchGroup` は `groupId` がある場合にそれを優先する。Codex grouped diff では `turn:<turn_id>` を使う
  - セッション削除では `removeMany()` で該当セッションの拡張内しおりを削除する
- `src/services/bookmarkIdentity.ts`
  - 通常履歴 Webview とファイル履歴 Webview で同じ `bookmarkGroupId` を生成するための共通 helper を持つ
  - Codex の旧 `patch_apply_end` と新 `item_completed` / `FileChange` は、正規化した `turn_id`、operation id（旧 `call_id` / 新 `item.id`）、payload `timestamp`、record `timestamp`、JSONL 行番号の順で group id を解決する
  - Claude Code tool use は `tool_use.id` を優先し、欠如時は JSONL 行番号と同一行内 tool call index から fallback call id を作る
- `src/chat/chatModelBuilder.ts`
  - Codex の旧 `patch_apply_end` と新 `item_completed` / `FileChange` の grouped diff に `bookmarkGroupId` を付与する
  - Codex grouped diffは同じターン内の同一正規化対象パスを1 entryに集約する。完全contentを持つ非move create系列は最終状態との正味create差分へ再構築し、それ以外は保存された操作の追加・削除行数とhunkを記録順に合算する。先頭entryのIDを安定IDとして維持し、遅延詳細読込ではchange typeが異なる後続操作もパス一致で取り込む
  - `turn_id` がある場合は `turn:<turn_id>` を `bookmarkGroupId` とする
  - `turn_id` がない場合は `bookmarkIdentity.ts` の共通規則で callId / timestamp / line fallback へフォールバックする
  - `apply_patch` 入力由来の pending patch group は `apply:<callId>` を `bookmarkGroupId` として扱い、callId 欠如時は JSONL 行番号由来の fallback callId を使う
  - Claude Code tool use 由来の patch group には tool call と message index から `bookmarkGroupId` を作る
- `src/fileHistory/fileChangeHistoryService.ts`
  - ファイル履歴 card に `bookmarkGroupId` を付与する
  - Codex の旧 `patch_apply_end` と新 `item_completed` / `FileChange` では通常履歴 Webview と同じ `bookmarkIdentity.ts` の group id を使い、1 ファイル diff card と通常履歴 grouped diff の同期キーを揃える
  - Claude Code tool use の callId 欠如時も、通常履歴 Webview と同じ JSONL 行番号 / tool call index fallback を使う
- `src/chat/chatPanelManager.ts` / `src/fileHistory/fileChangeHistoryPanelManager.ts`
  - Webview model へ `bookmarkKey` / `isBookmarked` を付与する
  - Webview からの `toggleBookmark` message を受け取り、`BookmarkStore` を更新する
  - `BookmarkStore.onDidChange` で開いている Webview へ `bookmarkState` を再送し、通常履歴 Webview とファイル履歴 Webview の表示を同期する
  - `BookmarkStore.toggle()` が失敗した場合も `bookmarkState` を返し、Webview の楽観的 UI 更新を store 側の状態へ戻す
  - 初回 model 送信時は `withBookmarkState()` で算出した bookmarked keys を再利用し、同じ target 群への `getKeysForTargets()` 二重実行を避ける
  - `BookmarkKeyParams.fallbackId` は target identity 由来に限定し、session path / cache key / 既存 bookmark key は使わない
  - session path relocation では bookmark key の `<sessionHash>` だけ差し替え、`<targetHash>` は維持する
  - 既に不一致 key へ変換済みの旧 entry は互換救済しない
- `media/chatView.js` / `media/fileChangeHistory.js`
  - `bookmarkState` を受け取り、カード上のしおりボタンとカード強調を更新する
  - 日付ガイドが無効な場合は、カード上のしおり UI も生成しない
  - 日付ガイド用 item には `bookmarked` と user role を渡し、Webview DOM にも `data-bookmarked` / `data-time-guide-role` を反映する
- `media/sharedTimeGuide.js` / `media/sharedTimeGuide.css`
  - 日付ガイド上で user / しおり / 現在位置を別表現として描画する
  - セッションタイムラインの日付ガイド item では `attachmentKind` を受け取り、添付あり / 画像のみ / mixed の dot ring を描画する
  - 添付 indicator は user / しおり / 現在位置と同時に表示されても潰れないよう、dot の塗りではなく外側 ring を使う
  - 現在位置は独立した `dateGuideCurrentMarker` として描画し、通常 tick より前面に置く
  - 密集時だけ `dateGuideLens` を表示し、近辺 item を拡大表示する
  - レンズは右側の元レール hover 位置へ追従し、active item の tooltip とクリック移動対象を同期する
  - レンズ内 hover 時は active item tooltip の二重表示を抑制する
- `localization/locales/en.json` / `localization/locales/ja.json` の `runtime`
  - しおり追加 / 解除 tooltip を実行時 Webview 文言として管理し、bundleへ生成する

### 4.17 CLI 再開

- `src/cliResume/cliResumeValidation.ts`
  - provider別ID validatorとbare command builderを提供する
- `src/cliResume/cliResumeAvailability.ts`
  - cwd用のnative path分類と共有bounded directory probe schedulerだけを管理し、CLI executableの存在判定やPATH scanは行わない
  - `fs.promises.stat` / `access`自体は取り消せないため、cancel / timeout / disposeでは未開始probeを止め、stale結果を採用しない
- `src/cliResume/cliResumeCwd.ts`
  - cwdのavailable / missing / inaccessible / invalidを判定し、必要時だけ明示Quick Pickを表示する。relocation / workspace候補は字句検証と重複排除だけで列挙し、選択後にprobeする
- `src/cliResume/cliResumeService.ts`
  - strict single-target、軽量in-flight guard、入力前再検証、新規terminalへのno-newline dispatchを統括し、cwd選択経路の例外をlocalized errorへ変換する
- `src/tree/treeNodes.ts` / `package.json`
  - 有効ID行へ`.cliResumeIdValid`を末尾付与し、既存40件の終端`when`はmarkerをoptional suffixとして受理する。CLI Tree actionは右クリック行を単一対象とし、Workspace Trust、source、active状態、markerを要求するが、Tree selectionやavailability context keyは表示・対象決定に使わない
- `src/chat/chatPanelManager.ts` / `media/chatView.js`
  - source別設定、最後に成功した方式、安全条件、presentation revisionから単独 / 分割ボタンを描画し、clientからtarget、ID、cwd、command textを受け取らず、現在panelのsessionだけからbase commandを選ぶ
- `src/services/resumeMethodStore.ts`
  - source別の最後に成功した方式を`globalState`へ保存し、同一Extension Host内の並行完了をsequenceとPromise queueで直列化する
- `src/services/mermaidPreferenceStore.ts`
  - Mermaid themeと保存形式を別々のversioned `globalState` keyへ保存し、項目別sequenceとPromise queueで連続更新を直列化する。未設定／不正値はthemeを`auto`、保存形式を`svg`へ正規化し、セッション情報や図データは保存しない

## 5. 開発手順

### 5.1 セットアップ

開発・生成・検証・パッケージ作成には `.node-version` に指定した公式 Node.js と ICU 78.3 を使用する。指定版には2026年12月のセキュリティ修正と従来の Brotli CVE-2026-111497 の修正が含まれる。作業前に `node --version` が `.node-version` と一致することを確認する。KaTeX のCLI用依存 `commander@15` の Node.js 22.12.0 以上、`@vscode/vsce@4.1.1` の Node.js 22 以上という下限も満たす。VSIX に含まれる拡張は VS Code の Extension Host で動作する。[Node.js のセキュリティ告知](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases)

パッケージ作成時の `@vscode/vsce` 配下に限り、`minimatch` を 11.0.10 に固定する。同ツールの推移依存の `parse5` はロックファイルで修正版の 8.1.1 に固定する。公開前にロックファイルのアドバイザリ照会と収録パス一覧の照合を行う。該当するアドバイザリは [SECURITY.md](SECURITY.md#development-dependency-advisories) を参照する。

TypeScript は `6.0.3` を使用し、`module` / `moduleResolution` は `Node16` とする。package は CommonJS のままであり、拡張の出力形式も維持する。TypeScript 6で非推奨となった旧Node解決方式は使用しない。Compiler APIの互換性を維持するため、安定した同APIを提供しないTypeScript 7への移行は保留する。VS Codeの型定義は対応下限の `1.90.0` に合わせて `~1.90.0` とし、Nodeの型定義は実行環境に合わせて20系を維持する。

```powershell
# 依存関係をインストールします
npm install
```

KaTeX は Webview 用の配布物を `media/vendor/katex/` に同梱するため、`package.json` の exact version と同梱物を別々に更新してはならない。現在の直接同梱版は `katex@0.18.9` とする。KaTeX の version を変更した後は明示的に同期し、第三者コード、CSS、LICENSE、font の差分をレビューする。

```powershell
# インストール済みKaTeXと同梱物の一致を確認します
npm run check:katex

# KaTeXのversionを変更した場合だけ同梱物を同期します
npm run sync:katex
```

`check:katex` は `package.json`、`package-lock.json`、`node_modules/katex` の version と、JavaScript、CSS、LICENSE、全 woff2 の内容を照合する。`media/vendor/katex/**` は `.gitattributes` で Git の text 変換対象から外し、`core.autocrlf` による byte 差を防ぐ。`THIRD_PARTY_NOTICES.txt` では直接同梱する KaTeX を独立した項目として明示し、既存方針どおり公開 notice には version を重複記載せず exact version は package manifest と lockfile で管理する。`npm audit` は手動同梱物の実体を検査しないため、この確認の代用にはならない。lint と VS Code prepublish は `check:katex` を自動実行し、不一致時はファイルを変更せず失敗する。

配布する Markdown renderer は `markdown-it@14.3.3` とする。従来の linkification / smartquotes 修正に加え、複数行参照定義による DoS（CVE-2026-111758）と inline HTML parser の修正を含む v14 の保守版を使う。参照定義の問題は html:false でも到達する。v15 は package 構成と linkification の既定値を含む破壊的変更があるため採用せず、既存の fuzzy email / `mailto:` 自動検出無効化と link validation を維持する。

Session Viewer の共通 Markdown 描画では、明示ポート付きの HTTP・HTTPS URL に日本語が続くとき、標準の自動リンク処理が残したテキストを検査する。URL として検証できる部分だけをリンクにし、宛先のホスト名はブラウザの解析結果を使う。ユーザー情報として解釈できる文字列や境界を判断できない箇所は補正の対象外とする。

Claude の `WebFetch` は共通の Web 取得ツールとして扱う。簡易ツールカードには取得先 URL を表示し、詳細表示では記録された引数と結果を参照できる。

Session Viewer では typographer を有効にせず html:false を維持する。Mermaid 11.17.2 へ同梱する DOMPurify は scoped override で 3.5.1 に固定し、既存の SVG 検証と描画制限を維持する。現在の配布依存バージョンと公開向けの説明は SECURITY.md、著作権・ライセンスの表記は THIRD_PARTY_NOTICES.txt に合わせる。

KaTeX 0.18.0 では一部の内部 CSS class に `katex-` prefix が追加された。Chat Webview の独自 CSS は公開 class の `.katex` と `.katex-display` だけを参照し、内部 API も使用しない。今後も KaTeX が生成する HTML と stylesheet の class を一致させるため、JavaScript と CSS を別versionへ分離せず、同じ package から同時に同期する。内部 class へ依存する独自 selector や HTML 後処理は追加しない。

Mermaid 11.17.2 の diagram math は、scoped override の `$katex` 参照で root の exact 0.18.9 に統一する。Mermaid が使う renderToString と公開 options の互換性、既存の 0.18.9 CSS / fonts との一致を確認した構成であり、旧 0.16.47 の prototype 汚染を前提とする問題を持ち込まない。`sync:katex` / `check:katex` は root と直接同梱資産の byte 一致を引き続き検査する。図中数式は raw renderer の生成と製品 SVG 安全化後を区別し、既存の foreignObject 除去と Host の保存検証を維持する。

開発用 VSCE 4.1.0 配下の @azure/identity には @azure/msal-node 7.1.1 を scoped override する。認証要求のパラメーター転送に関する修正を取り込み、identity の使用 API と既定 form_post の互換性を確認した構成とする。MSAL と Node 実体は VSIX へ同梱しない。

`npm run check:renderer` は manifest、lock、installed package、Mermaid / identity からの実解決を照合する。lint と prepublish にも組み込み、Markdown / DOMPurify / KaTeX / MSAL の未承認版や古い nested renderer を検出したら失敗する。依存更新時は scoped override、検証対象版、lock、実 bundle、関連文書を同時にレビューする。

### 5.2 ビルド

ローカライズの生成JSON・TS・JSはGit管理外で、取得直後には存在しない。`compile` / `build:webview` / `watch` は生成を先に実行する。翻訳は `localization/locales/*.json` だけを編集し、生成先のファイルを手編集しない。生成だけが必要なら `npm run generate:l10n` を実行する。翻訳追加・変更のレビューには、正本と併せて自動更新された `localization/generated-files.json`、必要な場合は `package.json` の生成対象部分を含める。

`compile` / `typecheck` は `generate:cache-contract` も実行し、cache producerの実TS依存graphと必要なlock情報から保存契約fingerprintを生成する。`watch`もproducerとlockの変更を監視する。UI翻訳・描画専用資産・ビルド日時は入力に含めず、生成した `src/generated/storageContractFingerprint.ts` は手編集しない。

Mermaid 11.17.2 の配布済み JavaScript は js-yaml 4.3.0 を内包するため、通常の依存更新だけでは内包版の脆弱性を解消できない。2.14.2 では build-time の直接依存に公式修正版 `js-yaml@4.3.2` を exact pin し、`scripts/mermaid-yaml-dependency.mjs` の esbuild plugin が YAML 専用モジュールを置き換える。公開する `JSON_SCHEMA`／`load` と既存の描画制限を維持し、`node_modules` の配布ファイルは書き換えない。修正版のコードと既存のライセンス表記を Webview bundle／`THIRD_PARTY_NOTICES.txt` に含める。

Webview build / watch は write:false / metafile:true でメモリ上に生成し、YAML adapter と renderer 依存の実入力検査を通過した単一 bundle だけを同一ディレクトリの一時ファイルから反映する。検証・書き込み・置換が失敗した場合は以前の bundle を保持してエラーを返す。watch は manifest / lock / 対象 package 情報の変更も再検証し、前回の成功状態を流用しない。

`build:webview`、`watch:webview`、`compile`、prepublish による build では、package manifest・lockfile・インストール済み version と、置換元／先の SHA-256 を確認する。置換が適用されない場合も build は失敗する。watch の rebuild でも同じ検証を行う。Mermaid／js-yaml の次回更新時は plugin の適合性を再検証し、上流が修正版を内包した場合はこの置換を廃止できるか判断する。version や hash だけを機械的に変更してはならない。`npm audit` に加え、実際の bundle 入力と内包コードを検査する。

```powershell
# TypeScript をコンパイルします
npm run compile

# 変更監視でコンパイルします
npm run watch
```

### 5.2.1 検証

本家拡張機能を調査するときは、手元に保管した配布物を参照する。ローカルの `AGENTS.md` に保存先の指定がある場合は、「テストと検証」の記載に従う。

`typecheck` と `lint` は不足・変更されたローカライズ資産を生成してから検査する。生成処理は手編集を上書きせず、不正な翻訳入力でも停止する。生成を伴わない整合性検査には `npm run check:l10n` を使う。

```powershell
# TypeScript の型を検証します
npm run typecheck

# ローカライズ、KaTeX同梱物、Webview JavaScriptの構文を検証します
npm run lint

# 差分に不要な空白エラーがないことを確認します
git diff --check
```

`npm run compile`は`dist/`を削除して再生成するため、生成済みJavaScriptを参照する回帰テストと同時実行しない。compile完了後にテストを開始する。文書だけの変更では、版番号・日付・UI文言・相対リンク・UTF-8（BOMなし）／LF・差分を確認する。

`compile` は TypeScript のコンパイル後に Zstandard の portable decoder を `dist/vendor` に用意する。初回のビルドは `npm ci` と `npm run compile` を実行する。

VSCE のファイル件数警告は VSIX の JavaScript が 100 件を超える場合などに出る。Webview バンドルと、拡張ホストや Worker が使用する `dist/` のモジュールは用途が異なる。配布前には警告の件数と `.vscodeignore` を照合し、実行時ファイル、同梱ライセンス、対応するソースが含まれることを確認する。

### 5.3 VSIX 作成

- リリース用 VSIX の生成時は必ず `--out` で出力ファイルを明示する。出力先を指定しない package 処理は禁止し、既存のリリース用 VSIX は上書き・削除・移動・改名しない
- リリース用 VSIX の生成と外部への公開は、それぞれ明示的に依頼された場合のみ行う。生成時は既存ファイルと衝突しない出力先を指定し、リリース済み VSIX を置換しない
- `scripts.package` はローカライズを生成・検査した後に `vsce package --allow-missing-repository` を実行する。VS Code prepublish も生成・検査を行い、compile より前に `check:katex` を実行して、依存パッケージと同梱物が不一致なら VSIX 作成を中止する。直接VSCEを呼ぶ場合も、manifest読込前に `generate:l10n` / `check:l10n` を実行する
- 公開配布を前提にする場合は `repository` を正しく設定することを推奨する
- README用の `media/screenshot*.png` は配布VSIXへ含めない。README内の画像はpackage時にremote URLへ変換されるため、`.vscodeignore`で除外する
- ローカル最終確認用の `.root-review-*` は `.gitignore` と `.vscodeignore` の双方で除外する。リリース前は完成したVSIXを展開し、private docs、source map、別VSIX、レビュー用一時ファイル等の開発専用ファイルが混入していないことを確認する
- リリース時は README の版数・What's New・Security、CHANGELOG の版数と変更点、SECURITY の推奨版・対策・更新日、THIRD_PARTY_NOTICES の同梱対象、docs/commands.md の操作説明を照合する。同梱依存を追加・差し替えた場合は、著作権とライセンスの表記も照合する。開発文書の現行 cache・解析 version は実装の定数と一致させる。過去版の記録は版別に保管する。
- 文書を直した後はVSIXへの収録有無を確認する。README、CHANGELOG、SECURITY、THIRD_PARTY_NOTICES、docs/commands.mdは収録対象、DEVELOPMENTと私的設計書は除外対象である。収録文書を変更した場合は再作成したVSIXのハッシュと差分を改めて確認する

### 5.4 v2.11.0 リリースメモ（2026-08-14）

**追加された機能**

- History、Pinned、History Insights の表示対象へ `非表示のみ` / `すべて` を追加し、既存の保存場所指定と合わせた5種類の表示対象を扱えるようにした。HistoryとPinnedの選択状態は独立して保持する
- History / Pinned / Search のセッション右クリックで、複数選択を含む非表示 / 再表示と Undo を追加した。Pinned は非表示セッションのpinを保持して表示対象に応じて状態を明示し、Search はHistoryの表示対象に従って非表示セッションを検索し、状態を明示する
- UI上の `元のセッションデータをエクスポート` では、生JSONLに加えてタグ、メモ、カスタムタイトル、非表示、ピン留め、メッセージ等のブックマークを移行する `session-metadata.json` とmanifest V2を出力する。importではセッションデータとメタデータの処理範囲を選択でき、Codexの通常／アーカイブ保存場所も保持する
- Raw importで上書き可能なJSONLが全byte一致する場合はfilesystem書き込みを省略し、`スキップ` ではなく `変更不要` として確認dialogと完了通知へ独立計上する。確認後のdestination変化は実行直前に再比較し、実際の上書き／変更不要件数を結果へ反映する。ユーザー向けUIではproviderの保存形式に依存しない `セッションデータ` と呼び、完了通知を `セッションデータを復元しました` としてメタデータ復元通知と区別する
- タグ／メモの変更eventは、開いているセッションビューへcurrent session revision付きの軽量messageとして自動反映する。注釈欄とページ内検索だけを更新し、JSONL再解析、timeline再描画、scroll／展開状態の初期化は行わない。current panelへの配送に失敗した場合だけ、セッションビューの再読み込みを促す警告を表示する
- Handoff メニューへ `引き継ぎファイルのパスをコピー` を追加した
- History / Pinned の表示順へファイルサイズの大きい順 / 小さい順を追加した。サイズ不明は末尾とし、プロジェクト別表示では表示対象セッションの合計サイズを使用する
- History / Pinned の More Actions は並び替えを直接選べる状態のまま維持し、その他の表示設定を1階層のサブメニューへ整理した

**互換性と安全性**

- v2の History filter state と従来のPinnedアーカイブ表示は初回起動時に対応するvisible系表示対象へ移行し、既存状態だけで非表示セッションが突然露出しないようにする
- メタデータ復元は絶対パスを使用せず、検証済みmanifest対応表から一意に照合できたセッションだけを対象にする。上書き対象のタグ、メモ、カスタムタイトル、非表示、ピン留め、ブックマークは復元元と同じ状態へ完全置換し、復元元にない値は削除または解除する
- Raw exportでメタデータsidecarまたはV2 manifestを付属できなかった場合は、セッションの成功 / 失敗 / スキップ件数と分けて警告する
- Raw importはセッションデータ（現行実装ではJSONL）とメタデータへの全書き込み前にmodal表示し、セッションデータの新規 / 上書き / 変更不要 / スキップ / 読込不能件数、メタデータ対象のCodex／Claude Code別件数、復元元ディレクトリ、追加 / 上書き / 削除 / 解除 / 復元不可を示す。`すべて復元` / `セッションデータのみ` / 既存重複対象がある場合の`メタデータのみ`を選択でき、キャンセル時はどちらも変更しない。初期2.11.0形式の `rootKind` がないV2 manifestも、有効なsidecarから一意に保存場所を特定できる場合はアーカイブ状態を復元する
- Claudeの取り込み確認では、相対layoutと実パスが一致し、選択した取り込みフォルダー内にあるrootで本文・しおりを読む。投影のstorage・cacheKey・子identityは取り込み先パスとrootから確定する。検証済みの読み取り元rootは確認用対応表だけで共有し、復元後の対応表や保存形式へ残さない。確認後のplanFingerprint比較は維持する
- File AI Change History は非表示状態に左右されず、従来どおり対象セッションを表示する
- Session Viewerへ同梱するMermaidを11.16.1、DOMPurifyを3.4.13へ更新し、該当するupstream security advisoryへ対応した

### 5.5 v2.8.0 リリースメモ（2026-07-21）

**追加された機能**

- History ビューの現在条件を固定 snapshot として集計する History Insights を追加した。推論トークン / 変更イベント数を含む概要、推論トークンを選択できる活動ヒートマップ、ソース / モデル / プロジェクト / ツール内訳、指標別のアクティブセッション、変更頻度が高いファイル、入力キャッシュと推論 / メッセージ構成 / ターン状態 / 変更ファイル種別の利用詳細、データ品質を editor Webview で確認できる
- History Insights から、両端包含の日付範囲、複数の関連プロジェクト、ソース、Codex の保存場所、タグをまとめて適用できるようにした。既定では History 条件を変更せず、明示的に `履歴にも適用` を選択した場合だけ同じ条件を History へ反映する
- History Insights と Claude Code Branch Navigation が共用する Session Analysis Index を追加した。更新されたセッションだけを lazy 解析し、通常の履歴キャッシュ / 検索インデックスとは独立して管理する
- Codexアプリの`ローカルにフォークする`またはCodex拡張機能の`新しいタスクで続ける`で作成されたdirect / nested Forkを検出し、Codexセッションビュー内の前後操作と経路ツリーoverlayから切り替えられるCodex Branch Navigationを実験的機能として追加した。`新しい Worktree にフォークする`は2.8.0では非対応とした
- Claude Code セッションビュー内で分岐先を切り替え、履歴の開始、分岐点、各履歴の開始 / 末尾を経路ツリー overlay で確認できる Claude Code Branch Navigation を実験的機能として追加した
- Codex の親セッションとサブエージェント実行を専用アイコンと右側の関係ツリーで確認し、各 node から対応するセッションを開ける Agent Runs を実験的機能として追加した
- 管理の `Rebuild Cache` で履歴キャッシュ、検索インデックス、Session Analysis Index をまとめて再作成できるようにした

**変更された機能**

- History の条件モデルへ任意の日付範囲と複数プロジェクト選択を追加し、History Insights の drill-down と History への一括適用で同じ検証・永続化規則を使うようにした
- History Insights の source / model / project 内訳は、選択した共通指標と単位で比較できるようにし、Codex のモデル行では取得できた範囲の推論レベル別 token 内訳を展開できるようにした
- History Insights の tool 内訳は呼び出し回数 / 利用セッション数、アクティブセッションはユーザー依頼数 / ツール呼び出し数 / 推論トークン数 / 合計トークン数 / 変更行数で切り替えられ、アクティブセッション行から対象セッションを直接開けるようにした
- History Insights に利用詳細を追加し、入力キャッシュと推論、メッセージ構成、ターン状態、変更ファイル種別ごとのファイル数 / 変更イベント数を確認できるようにした
- セッションビューと History Insights のファイル種別判定と表示 CSS を共有し、同じ path が画面ごとに異なる種別へ分類されないようにした
- Session Analysis の message / turn / tool / patch / usage は既存 Chat model の抽出規則を再利用し、Search、bookmark、File AI Change History と共通の message index を維持するようにした
- `Empty Trash` の旧世代 cache 整理対象へ Session Analysis Index を追加し、現行 `session-analysis-index.v1.json` は削除しないようにした

**修正された機能**

- History の source を Claude Code のみに切り替えたとき、適用不能な archive 条件を実効値 `すべて` にしつつ、直前の Codex 用 archive 条件は失わず、Codex / All へ戻したときと再起動後に復元するようにした
- History Insights panel を閉じて開き直した場合、旧 panel の非同期解析結果や進捗が新しい panel へ混入しないようにした
- History Insights の再open、現在条件の適用、フィルター適用が重なった場合も、snapshot、History条件、panel表示を開始順に確定し、旧loadの後着保存や後発操作の消失を防ぐようにした
- History Insights の外部再解析を既存modelを保持するtoast表示へ統一し、stale / error状態で言語を変更しても旧modelが復帰しないようにした
- History Insights の2秒を超える解析へキャンセル可能なVS Code進捗通知を追加し、短時間処理では表示せず、panel遷移・破棄後に旧通知を残さないようにした。過去のキャンセルは後から明示したopen／条件適用へ引き継がず、遷移待機中はcancel／retryの最後の利用者意図だけを新stateへ反映する
- History Insights のsession横断token・変更行数・内訳合計をsafe integerへ飽和させ、overflowを下限値として表示するようにした。欠損session混在時のproject drill-downも解決可能なreferenceへfallbackする
- History Insights をアクティブにしたまま `Developer: Reload Window` を実行すると、serializer 復元直後の初期空 index を対象セッションの消失と誤判定し、snapshot が空で保存されて `対象セッションがありません` となり、`再集計`でも回復できない問題を修正した。復元時は初回 full History refresh 後の authoritative inventory を待ち、refresh 失敗や待機中の cancel では保存 snapshot を維持するようにした
- 検索中の History filter / scope、project association、関連設定、Auto Refresh、手動 refresh、cache maintenance が実行中検索を暗黙に終了させる問題を修正した。検索開始時の設定、条件、readonly inventory、Search Index read snapshot で一度完走し、filter由来の自動再検索は公開後に最新条件で1回だけ実行するようにした。実行中検索の通常の中断条件は明示キャンセルと新しい検索開始だけに戻した
- `Rebuild Cache` と `Rebuild Search Index` は、開始時の設定とreadonly inventoryを固定して、途中のAuto Refresh、filter / scope、関連設定、index generation変更では中止しないようにした。明示maintenance同士を共通queueで直列化し、全キャッシュ再作成では同じinventoryをHistory、Search、Analysisへ渡すようにした
- Branch Navigationのpending通知ではセッションタイムラインを再描画せず、最終的なinline timelineに実差分がある場合だけ再描画するようにした。再描画時はWebview内検索をsemantic anchorから復元し、hitが消失した場合は近傍へfallbackしつつ、閲覧中anchorを可能な範囲で維持する
- 破損したHistory V2 filter stateをfail-closedで復旧するとき、独立したCodex archive preferenceを`通常のみ`で上書きしないようにした
- Session Analysis の同時利用者を共有解析jobへ統合し、一方のキャンセルで他方の解析を中断したり同じsessionを重複解析したりしないようにした。全利用者がtemp保存中にキャンセルした場合はcommit前に破棄し、commit境界後は成功結果とdisk / memory公開を分離しない。model usageは2,000件で決定的に制限し、raw tokenの負数・少数・非数値・unsafe値とtoken加算overflowは0へ変換せず部分解析として隔離する
- JSON の best-effort atomic write は、rename 失敗後の直接書き込み直前にも commit guard を再確認し、処理が失効していれば stale な結果を公開しないようにした。直接書き込みが失敗した場合も一時ファイルを best-effort で回収する
- Claude Code Branch Navigation は、同文の親を持つ別rootの子を誤って同一分岐へ統合しないようcanonical parent identityをrootから確定するようにした。未解決・衝突parentは切替候補から除外し、cycle検出とdepth付与を非再帰O(N)へ変更した
- Agent Runs / Codex・Claude Code分岐のoverlayは、画像preview、候補一覧、分岐preview、overlay本体の順にEscape 1回で1層だけ閉じ、暗い背景へfocusが移っても操作できるようにした
- Codexセッション開始時の推奨plugin、AGENTS指示、権限・実行mode、environmentなどの注入contextがraw user messageとして見える問題を修正し、内容変更に耐える構造判定と折りたたみカードへ置き換えた。検索・title・分析・Fork evidence用cacheはalgorithm / parser version更新で再生成する
- セッションビューのsticky user headerは、元cardの下端と次user cardの上端を基準に切り替え、全文summaryをtooltip、操作説明をaria-labelへ分離した
- turnの所要時間とrunning chipの経過時間は、1時間以上でも秒を省略せず、`1時間03分5秒` / `1h 03m 5s`形式で表示するようにした
- Branch Navigation / Agent Runsの専用表示commandとセッション右クリック項目を削除し、現在のセッションビューのヘッダー／タイムライン操作からだけ開くようにした。Agent Runsの`親セッションを開く`は維持した
- Codex使用量の`used_percent`は2.7.0互換で有限な非負小数を保持し、usage percentageとSession Analysisのrate limit snapshotから小数値が消えないようにした
- Session Analysis の上限、壊れた JSONL、取得不能な指標を部分値 / 不明として扱い、確定した 0 と混同しないようにした
- 配布するMarkdown rendererを`markdown-it@14.3.0` / `linkify-it@5.0.2`へ更新し、fuzzy emailと`mailto:`自動検出を無効にするfail-closed対策もdefense-in-depthとして維持した
- `package.json` / `package-lock.json` のバージョンを `2.8.0` に更新した

### 5.6 v2.7.0 リリースメモ（2026-07-02）

**追加された機能**

- Codex JSONL の `task_started` / `task_complete` / `turn_aborted` / `thread_rolled_back` / `patch_apply_end` / `token_count` を使い、セッションタイムラインに Codex turn の start marker、end marker、turn rail を表示するようにした
- turn は `ターン N` として表示し、full `turn_id` は tooltip / aria-label で確認できるようにした
- turn end marker に item 数、tool 数、変更数、入力 / 出力 / 合計 token を表示するようにした。token 合計がない場合は usage 記録件数へフォールバックする
- turn end marker に完了までの所要時間を表示し、`live` mode の running chip には開始からの経過時間と最終活動時刻を表示するようにした
- completed turn を手動で折りたたみ / 展開できるようにした。折りたたみ中は `開始` / `終了`、開始時刻、終了時刻、所要時間、counts / token summary を collapsed summary marker に集約する
- `live` mode の実行中 turn は、最後の意味あるカード直後の turn rail 基準 anchored row と、anchored row が viewport 外へ流れたときだけ出る左下 fallback sticky で表示するようにした
- `live` mode の running chip に控えめな activity cue を追加し、実行中は小さな dot が pulse し、進捗更新時だけ短く flash するようにした。start marker 側の dot は廃止し、anchored row と左下 fallback sticky で同じ running dot を使うようにした
- running chip の進捗更新時に、枠へ薄い border glint が 1 回だけ流れるようにした
- patch group card の collapsed 表示を compact file summary にし、先頭 3 file rows と `あと N 個のファイルを表示` / `表示を減らす` を表示するようにした。全ファイルの差分をまとめて開く追加操作は、`レビューする` ではなく `全差分を開く` / `全差分を閉じる` として card 内 in-place all-diff mode で扱うようにした
- 自動更新 `follow` は、`liveRunningTurnId` / `latestTurnId` がある場合、その turn 内の live running marker、completed end marker、最後の意味あるカードの順に追従するようにした。手動で折りたたまれた completed turn は勝手に展開せず、collapsed summary marker へ fallback する
- Claude Code の `<task-notification>` を task notification card として表示し、`summary`、`result`、`usage` を raw tag なしで読めるようにした
- Claude Code の assistant message に raw text として残る `<invoke>` を tool invocation card として表示し、tool 名、description、parameter を展開して確認できるようにした

**変更された機能**

- parser は JSONL だけで決まる永続状態を構築し、live 表示の `running` は `chatTurnTimelineMode=live` の場合だけ `ChatPanelManager` が source と一致する active Codex / Claude Code root、archive 状態、source activity、auto-refresh 観測状態から付与するようにした
- Codex turn は `task_started` を主シグナルとして開始し、`turn_context` は model / effort と active turn の補助観測に限定するようにした
- `token_count` usage は active turn、明示 `turn_id`、explicit unknown terminal 由来の scoped block、直近 completed turn の順で turn を解決し、`task_complete` 後に末尾 usage が来る場合も直近 turn に含めるようにした
- turn token 合計は `last_token_usage` 相当の usage item を合算し、累計値になり得る `total_token_usage` を直接合算しないようにした
- item を持たない turn を表示から除外しても `sequenceNumber` を再採番せず、同じ `turnId` の `ターン N` が reload / filter 状態で変わらないようにした
- turn_id なしの重複 `task_complete` では直近 completed turn の latest fallback を維持し、explicit unknown `task_complete` では古い completed turn への trailing usage 誤帰属を止めるようにした
- terminal 済み turn は、後続 `task_started` の timestamp が既存 terminal timestamp より明確に新しい場合だけ `incomplete` へ戻すようにした。terminal timestamp 欠落時や同一 timestamp では、重複 event として扱い status を戻さない
- turn_id なしの `task_started` で古い active turn への帰属を解除し、非 active の environment-only turn が空 marker として表示されないようにした。live 観測中の active turn は environment だけを持つ段階でも running 表示用に保持する
- sticky user header は、次の user card の上端が sticky 表示領域に到達した時点で次の user に切り替えるようにした
- running chip の `実行中` は `開始` / `完了` と同系統の pill として表示し、`経過 N` は `最終活動 ...` と同じ muted meta text として表示するようにした
- running chip の経過時間 timer は、現在描画中の chip の elapsed text だけを更新し、timeline 全体を 1 秒ごとに再描画しないようにした
- running chip の `startedAtIso` が未来時刻になる clock skew 状態では `経過` を一時的に省略し、timer は live running turn の存在を基準に継続して、時計が追いついた後に reload なしで `経過` が復帰するようにした
- `task_complete` / `turn_aborted` / `thread_rolled_back` が未知 turn に対して来た場合、item を持たない幽霊 turn や stale `latestTurnId` を作らず、実在する item-backed turn だけを latest / follow / trailing usage の対象にするようにした
- Webview 内検索の検索シード、role filter 変更、一時展開後の再検索で、意図した hit または viewport 近傍を維持し、常に先頭 hit へ戻らないようにした
- Webview 内検索の pending refresh intent に描画内容 revision を含め、session reload / detail toggle / path mode toggle 後の古い intent を stale として扱うようにした
- Webview 内検索の一時展開 state を turn / patch group / attachment details で一元的に reset し、turn timeline off や検索解除後に attachment details だけ stale force-open されないようにした
- Webview 内検索中の turn collapse、message 展開、patch group file list、patch entry details、usage card、attachment details の開閉を content mutation helper 経由に寄せ、active result anchor を保ったまま再検索するようにした
- attachment details の開閉 state key は、描画で使う filtered attachment list の ordinal を使い、同一 message 内の同一内容 notification / invoke でも別 details として扱うようにした
- sessionData reload や reset 境界では、render 中に予約された deferred render / scroll restore を破棄し、古い DOM anchor 由来の scroll restore が reload 後に走らないようにした
- running chip は user bubble 内や sticky user header 内ではなく、turn rail 基準の anchored row または左下 fallback sticky として表示し、どちらも中身は同じ marker 表示部品、同じ font size、同じ teal-green 系 running 色に揃えるようにした。fallback sticky は外側に user sticky と同系統の座布団 surface を敷き、min-height と上下 padding で細い枠に見えない余白を確保し、本文カードより前面に出して内容が潰れないようにした
- turn marker の collapse toggle を turn rail 上または rail-control lane に寄せ、start marker には activity / status dot を出さず、`ターン N` の開始位置に余分なインデントが出ないようにした
- 同じ `turnId` が非連続に描画される場合も、連続表示区間ごとの run key で DOM id / `aria-controls` が衝突しないようにした
- 狭幅で turn marker counts を非表示にする場合も、件数 / token 補足を marker 本体の tooltip / aria-label で確認できるようにした
- running chip の elapsed target 探索を現在の timeline / 表示中 fallback chip に限定し、表示 text / hidden state が変わった場合だけ tooltip / aria-label を更新するようにした
- running chip の update flash は activity signature が変わった場合だけ出し、初回描画、scroll、resize、anchored / fallback の表示切り替えだけでは出さないようにした
- running chip の border glint は update flash と同じ発火条件に揃え、枠全体が常時回転する表現にはしないようにした
- ファイル履歴 Webview の検索結果 badge は、所属 card の mixed timeline 番号 `#N` を常時表示し、diff 本文 hit では `変更前 L...` / `変更後 L...` の行番号 badge も表示するようにした
- ファイル履歴 Webview の検索結果 badge は、検索パネル幅が不足する場合に diff 行番号 badge の visible text を `L...` へ圧縮し、tooltip / aria-label では変更前 / 変更後を保持するようにした
- ファイル履歴 Webview の mixed timeline 番号は `model` message 受信時に `card.id` Map として作成し、render / date guide / 検索結果 / source toggle 復元で同じ番号を参照するようにした
- ファイル履歴 Webview の compact badge 切り替えは CSS container query に寄せ、render 後の overflow 測定による強制 reflow を避けるようにした
- ファイル履歴 Webview の mixed timeline lookup は `card.id -> index` / `card.id -> card` を共有し、`resetUi` 後の一時 render でも `#N` が visible index へ戻らないようにした
- ファイル履歴 Webview の検索結果 occurrence は `cardId -> count` Map で生成し、大量 hit 時に既存 results 全体を繰り返し走査しないようにした
- ファイル履歴 Webview の load more で hidden source の card だけが追加された場合、非表示中 source 用の toast を表示し、全候補解析完了時に無反応に見えないようにした
- Claude Code structured attachment 抽出は、task notification / invoke で共通の bounded block scanner と Markdown safe-context map を使うようにした。引用された tag は本文として残し、境界が曖昧な block は raw text として残す
- Claude Code structured attachment 抽出の close 解決を open / close candidate 配列ベースにし、close が欠落した `<invoke` / `<task-notification>` が大量にある履歴でも二乗時間に伸びないようにした
- Markdown transcript / Search / Resume / Handoff / Webview の attachment field 選択を用途別 policy に寄せ、raw/debug 用の内部 field を通常経路へ流さないようにした
- task notification の `duration_ms` 表示を Webview と Markdown transcript / summary で同じ compact duration 表記に揃え、`1500 ms` と `1.5s` のような経路差が出ないようにした

**修正された機能**

- `task_complete` がない古い session や異常終了 session を、履歴ビューで永続的に `running` と誤表示しないようにした
- raw `<turn_aborted>` を active turn にフォールバックして紐づけ、structured event と同じ turn summary に反映するようにした
- 遅延 flush される patch group の turn 集計を、item index の連続範囲ではなく `turnId` 帰属で計算するようにした
- `turn_context` の `turn_id` を未使用状態として保持せず、active turn の補助観測として実処理へ接続した
- running anchored row が patch group / ファイル変更 card や sticky header の内部に入り込まず、turn rail 基準の独立行として表示されるようにした
- collapsed summary marker は狭い viewport でも `ターン N`、toggle、`開始` / `終了` badge を 1 行で維持し、token summary などの末尾情報を先に ellipsis または非表示にして、横スクロールや隣接 marker との重なりを起こさないようにした
- `Show details` ON/OFF や Webview 内検索 close で、collapsed summary marker などの marker を見ているときも隣接する本文 row へ飛ばず、同じ marker 付近へ戻るようにした
- Webview 内検索で query による turn / patch group の一時展開が発生しても、検索結果への明示移動がない場合は現在見ている card / marker の位置を維持するようにした
- timeline 末尾の card / marker が Webview 下端に貼り付かないよう、通常時も小さな下部余白を確保し、末尾スクロール / `follow` の着地点にも card / marker 種別に応じた下端余白を残すようにした
- ファイル履歴 Webview の表示順をセッション開始時刻ではなく diff card の変更時刻で全体 sort し、長時間 Claude Code session の新しい変更が古い位置へ混入しないようにした
- ファイル履歴 Webview の `続きを読み込む` と source toggle で、変更時刻 sort 後も閲覧中 card 付近へ scroll を復元するようにした
- ファイル履歴 date guide の major tick に mixed timeline 番号の `#N` / `#N-#M` を表示し、minor tick は dot のみ表示しつつ tooltip / aria-label に card 番号を保持するようにした
- `prefers-reduced-motion: reduce` では running chip の pulse / flash / border glint と running marker dot pulse を止め、静的な running 表示だけにするようにした
- Claude Code の `queue-operation` / `queued_command` に含まれる task notification が、materialized user message と二重にカード化されないようにした
- task notification / invoke の内部 field、ローカル `outputFile`、system / harness preamble、task id、tool-use id、定型 note が Webview model に流れないようにした
- `<result>` 内の `<status>` / `<usage>` 風 text や fenced / quoted の `<task-notification>` / `<invoke>` が、top-level field や card として誤抽出されないようにした
- close が欠落した `<invoke` / `<task-notification>` が大量に含まれる病的な Claude Code message で、セッションタイムライン表示、検索インデックス、Markdown transcript、Resume / Handoff 生成が数秒単位で固まる可能性を抑えた
- attachment details の開閉直後に、Webview 内検索の件数、highlight、active result が古い DOM のまま残らないようにした
- malformed attachment が notification / invoke の前に混在しても、Webview 内検索の一時展開 key と描画側 details key が同じ ordinal を使い、検索で該当 attachment details を展開できるようにした
- session reload 直前に render 中 deferred render が予約されていても、reload 後に冗長 render や古い scroll restore callback が走らないようにした
- basic mode の末尾 incomplete turn では terminal end marker を出さず、`End / 未完了` のような誤解を招く終了表示にならないようにした
- reduced-motion でも elapsed text は表示単位に合わせて更新し、pulse / flash / transition だけを抑制するようにした
- turn token summary では `Input + Output` から導ける冗長な `Total` を compact marker から省略し、total が追加情報を持つ場合だけ表示するようにした
- patch details の lazy-load 成功 / 失敗と deferred patch render を page-search content mutation helper 経由に寄せ、検索中の active result anchor を保ったまま再検索できるようにした
- page-search temporary expansion の clear、query 取得、render 後 restore dispatch の小さな重複を整理し、状態変化がない場合の余分な render を減らした
- `package.json` / `package-lock.json` のバージョンを `2.7.0` に更新した

### 5.7 v2.6.1 リリースメモ（2026-06-22）

**追加された機能**

- Codex / Claude Code のリクエスト中断記録を、通常の user bubble ではなく timeline system event として表示するようにした。Codex の `<turn_aborted>` / `event_msg.turn_aborted` と、Claude Code の `[Request interrupted by user]` / `[Request interrupted by user for tool use]` を対象にする
- 中断 marker は `リクエスト中断` / `Request stopped` の専用 card として表示し、details off でも履歴上の区切りとして見えるようにした
- 中断詳細として、取得できる場合は理由、duration、turn id、ロールバック済み状態、ロールバック turn 数を details 表示に出せるようにした

**変更された機能**

- 中断 raw message は user / assistant の `messageIndex` 採番に含めず、通常履歴、patch detail、File History、search index の 4 経路で同じ raw content 判定 helper を使うようにした
- Codex の raw `<turn_aborted>` と structured `turn_aborted` event は近接 window 内で dedup し、`turn_id` が両方にある場合は一致時だけ merge するようにした
- Codex `<user_instructions>` は既存 boilerplate context と同じく、通常 user prompt 表示、session preview、検索 index の対象から外すようにした。ただし既存 boilerplate と同じく `messageIndex` 採番は維持する
- 検索 index cache version を `10` に更新し、中断 raw text や `<user_instructions>` が残った古い index は再構築対象にした

**修正された機能**

- Codex / Claude Code の中断制御メタが user message として表示されたり、検索・preview・sticky user header に混ざったりする問題を修正した
- Claude Code の中断 record を挟んだ後も、通常履歴、patch detail、File History、search index の `messageIndex` が揃うようにし、Claude diff bookmark group の同期ずれを防ぐようにした
- Claude Code の text-only 中断 record と tool result / attachment 混在 record を raw content で区別し、混在 record は通常 message として扱うようにした
- `package.json` / `package-lock.json` のバージョンを `2.6.1` に更新した

### 5.8 v2.6.0 リリースメモ（2026-06-12）

**追加された機能**

- History に開始日時、最終メッセージ日時、名前の昇順 / 降順ソートを追加した。ソート設定は workspaceState に保存し、次回起動後も維持する
- Pinned にピン留め順、開始日時、最終メッセージ日時、名前の昇順 / 降順ソートを追加した。Pinned のソート設定も workspaceState に保存する
- History / Pinned の More Actions に並び替え項目を追加し、現在の選択項目には末尾に ` ✓` を付けて表示する

**変更された機能**

- History の `最新順` 表示名を `セッション一覧` に変更した。内部の view mode 名は互換性のため `latest` を維持する
- History の表示形式、表示対象、表示モード、並び替えを変更したとき、選択中セッションを可能な範囲で新しいツリー上へ追従して reveal するようにした
- History の日付別表示では、Year / Month / Day の bucket は既存の日付基準を維持し、同一日内の session row だけを選択中の sort order で並び替える
- 日付系 sort の session row は sort 軸の日時を表示し、Date Basis と異なる場合は tooltip で Date Basis 側の日時を補足する。`titleOnly` tooltip では Date Basis 側のみ、`compact` / `full` tooltip では開始日時と最終メッセージ日時の両方を確認できる
- Project 表示では、History / Pinned ともに選択中の sort order に沿って Project node と配下セッションを並べる。名前順ではカスタムタイトル解決後の表示名を使う
- More Actions には操作できる項目だけを表示し、ソースが 1 種類だけ有効な場合の source 選択や、History で Claude Code のみ選択中の archive 表示は group ごと非表示にする
- Pinned の sort toggle icon は toolbar から外し、表示順の変更は More Actions に集約した
- Pinned project tooltip の代表日時表現を `最終ピン留め` / `最新セッション` から、昇順や名前順でも破綻しにくい `ピン留め日時` / `セッション日時` に変更した

**修正された機能**

- sort / 表示状態の切り替え後に、選択中の履歴が見失われやすい問題を軽減した
- `package.json` / `package-lock.json` のバージョンを `2.6.0` に更新した

### 5.9 v2.5.1 リリースメモ（2026-06-10）

**修正された機能**

- `Empty Trash` が現行の `cache.v9.json` を旧世代キャッシュとして削除し得る問題を修正した
- 履歴キャッシュ / 検索インデックスの現行ファイル名を `src/storage/cacheFiles.ts` に一元化し、書き込み先と保守処理の drift を防ぐようにした
- 履歴キャッシュ / 検索インデックスの JSON parse error を missing / read error と切り分け、破損時は退避せず削除して再生成できるようにした
- JSON 書き込みを一時ファイル経由の best-effort atomic write に変更し、rename に失敗する provider では直接書き込みへフォールバックするようにした。古い孤立一時ファイルは `Empty Trash` で内部的に回収できるようにした
- `package.json` / `package-lock.json` のバージョンを `2.5.1` に更新した

### 5.10 v2.5.0 リリースメモ（2026-06-07）

**追加された機能**

- **プロジェクト関連付け**を追加した。別プロジェクトの履歴を現在のプロジェクトに紐づけて表示したり、関連プロジェクトとしてまとめて扱える
- 履歴ビュー / ピン留めビューに、**一覧表示 / プロジェクト別表示** と、**すべて / 現在のプロジェクトグループ** の切り替えを追加した
- 検索履歴を追加した。全体検索、履歴ビュー内検索、ファイル変更履歴の検索で、検索語の履歴を共有できる
- 検索結果を開いたとき、同じ検索語を履歴ビュー内検索に引き継げるようにした
- 履歴ビュー内検索とファイル変更履歴の検索で、正規表現や完全一致など、より柔軟な検索表現に対応した
- 履歴ビュー内検索とファイル変更履歴の検索に、検索履歴候補の表示・選択・削除を追加した
- Codex のメモリー引用情報を、履歴ビュー内で折りたたみ表示できるようにした
- セッションタイムラインで、現在のユーザープロンプトを上部に追従表示できるようにした
- Handoff がプロジェクト関連付けを考慮するようになり、関連付け後のプロジェクト表示に沿った引き継ぎ内容を作れるようにした

**変更された機能**

- 履歴ビュー / ピン留めビューのプロジェクト表示まわりを整理し、「表示方法」と「対象範囲」を別々に切り替えられるようにした
- 全体検索は、履歴ビューで選んでいる表示対象に連動するようにした。プロジェクト範囲、タグ、Codex / Claude Code などの種類、アーカイブ対象、日付など、現在の表示条件に沿って検索する
- 全体検索の入力欄を改善し、手入力・検索履歴からの再検索・検索履歴の個別削除を同じ画面から行えるようにした
- 保存済み検索は「検索語だけ」を保存・表示・再利用する方式に変更した。実行時の検索対象や大文字小文字の扱いはその時点の現在設定を使う。保存済み検索はプロジェクト単位で分けず全体で共有し、実行 QuickPick のゴミ箱ボタンで個別削除する
- Search ペインの絞り込み操作を History 側に集約した。Search が空のときは History 側の絞り込み変更だけでは結果を生成せず、既存の Search 結果がある場合だけ実効値変更時に再検索する
- 履歴ビュー / ピン留めビューの再読み込みと Search ペインの再検索を、それぞれエクスポートのすぐ左に配置した
- 履歴ビュー内検索は、入力中・履歴選択時・検索結果からの引き継ぎ時に勝手にスクロールしない挙動へ整理した
- ファイル変更履歴でも、プロジェクト関連付け後の表示に沿って履歴を扱えるようにした

**修正された機能**

- ファイル変更履歴の検索で、「これ以上の履歴はありません」/ “No more history” が検索に引っかからないように修正した
- 履歴ビュー内検索 / ファイル変更履歴の検索で、入力中に候補が無くなった場合に「検索履歴はありません」が検索結果へ重ならないように修正した
- ピン留めビューのプロジェクト並び順が、同じ時間に更新された場合に崩れることがある問題を修正した
- `package.json` / `package-lock.json` のバージョンを `2.5.0` に更新した

### 5.11 v2.4.1 リリースメモ（2026-05-26）

- プロジェクト (`cwd`) に、この拡張機能内だけの別名を設定 / 消去できるようにした
- プロジェクト別名は History / Pinned のプロジェクト見出し、セッション行、tooltip、絞り込み表示、Status、Search の scope / セッション表示に反映する
- プロジェクト別名は検索 hit 対象には含めず、検索結果 root の scope label は次回検索または `Rerun Search` 時に更新する
- Project node の contextValue を CWD 有無で分け、CWD なしプロジェクトには別名メニューを出さないようにした
- 実験的な opt-in 設定 `webview.restoreAfterReload = true` で、通常履歴 Webview とファイル履歴 Webview を Reload Window / VS Code 再起動後に復元できるようにした
- Webview 内検索の入力を debounce し、通常履歴 Webview / ファイル履歴 Webview の検索中の入力負荷を抑えた
- 通常履歴 Webview / ファイル履歴 Webview の検索パネルがウィンドウ幅 860px 以下で強制的に画面全幅になり、リサイズハンドルが消える挙動を修正した
- Webview 復元時に、通常履歴 Webview は最後に見ていた message 付近、ファイル履歴 Webview は最後に見ていた card 付近へ戻るようにした
- セッション Webview で `::code-comment{...}` directive をレビューコメントカードとして表示し、comma 区切りや複数行、未知 segment を含む出力も既知キーから復元できるようにした
- `package.json` のバージョンを `2.4.1` に更新した

### 5.12 v2.4.0 リリースメモ（2026-05-23）

- History に `絞り込みなし` / `現在のプロジェクト` / `プロジェクト単位` のプロジェクト表示 mode を追加した
- プロジェクト判定用 key を全 OS で大文字小文字非区別に統一した
- History の `プロジェクト単位` では、`最新順` は `Project -> Session`、`日付別` は `Project -> Year -> Month -> Day -> Session` で表示するようにした
- History の絞り込み解除 action は非絞り込み時も disabled として表示し、プロジェクト単位表示は解除対象から外した
- プロジェクト表示の toolbar icon を、操作後の状態ではなく現在の状態を示すように変更した
- Pinned に History とは独立したプロジェクト表示 mode を追加した
- Pinned に History / Search とは独立したアーカイブ表示切替を追加した
- Pinned に `ピン留め日順` / `セッション日付順` の表示順切替を追加した
- Pinned に日付スコープ / プロジェクト / ソース / アーカイブ表示 / タグをまとめて扱う絞り込み action と、絞り込み解除 action を追加した
- Pinned に `all` / `codex` / `claude` のソース切替を追加し、History 側のソース切替とは独立して保持するようにした
- Pinned のソースが `claude` のとき、Pinned のアーカイブ表示切替を disabled 表示かつ no-op にした
- Pinned のプロジェクト tooltip を表示順に合わせて `最終ピン留め` / `最新セッション` として分けた
- Search view title の `Clear Results` と `Rerun Search` の表示順を入れ替えた
- Codex の `# Files mentioned by the user:` block が IDE context 後ろにある場合も、HTML / log / JSON などの file reference attachment として表示されるように修正した
- `package.json` / `package-lock.json` のバージョンを `2.4.0` に更新した

### 5.13 v2.3.0 リリースメモ（2026-05-22）

- セッションメッセージの添付モデルを `attachments` に統合し、画像も `type: "image"` の attachment として扱うようにした
- Claude Code の `type: "document"` を document card として表示できるようにした
- Claude Code の PDF document は PDF card、text document は text card、unknown document は generic document card として表示するようにした
- Claude Code text document の preview / search / Save As に上限を設け、巨大 text / binary payload を初期 Webview model へ渡さないようにした
- Claude Code の `<ide_opened_file>` / `<ide_selection>` を本文から除去し、file reference / selection reference card として表示するようにした
- Claude Code 公式の `<ide_opened_file>The user opened the file ... in the IDE...</ide_opened_file>` 形式に対応し、拡張子なしの well-known text file を text kind として扱うようにした
- Codex の `# Files mentioned by the user:` block を解析し、file reference card に変換するようにした
- Codex の `## My request for Codex:` 以降だけを本文として残し、区切りがない variant は安全に判定できる場合だけ file block と本文を分離するようにした
- Codex file reference は参照先ファイルを自動で読まず、履歴に保存された label / path / line 情報だけを使うようにした
- Word / Excel / PowerPoint / PDF / zip / 任意拡張子を file reference として扱えるようにした
- セッションタイムラインの attachment card は file kind badge、ファイル名、action icon 中心の compact 表示にし、path / MIME type / byte size は tooltip へ寄せた
- text document preview は保存ボタン左の preview action icon から開閉し、開いた場合は同じ card 内の下段に full-width panel として表示するようにした
- file kind ごとに badge icon / accent を変え、PDF / Word / Excel / PowerPoint / Text / Code / Archive / Image reference / Selection / Generic file を区別できるようにした
- Code / Image reference の badge text が generic `File` に落ちないよう、専用 l10n label を追加した
- 添付の表示順は `attachments` の順序を保ち、連続する画像だけを既存の image group としてまとめるようにした
- 同一 message 内で画像 group が分かれても、画像 preview の前後移動は message 全体の previewable images を対象にするようにした
- Search / Markdown / Resume / Handoff など画像 payload を読まない経路でも、画像の MIME type / 推定 label metadata を保持するようにした
- `localimage` / `imageassetpointer` などの image-like type を attachment-like 判定に含め、main path と patch detail path の messageIndex がズレないようにした
- Claude Code `type: "document"` を image extractor から除外し、MIME type 欠落時も document と image に二重抽出されないようにした
- embedded document の Save As は panel 側 payload store から on-demand で保存するようにした
- `saveImage` / `saveAttachment` は session `fsPath` を検証し、セッション切替直後の stale request で別セッションの payload を保存しないようにした
- file reference の Open は shell command を使わず、VS Code API 経由で開くようにした
- 詳細非表示時の描画可否判定を `attachments` ベースへ修正し、本文が空で添付だけの user message でも Webview 描画が止まらないようにした
- 日付ガイドに添付あり message の indicator を追加し、tooltip に attachment summary を含めるようにした
- 日付ガイドの添付 indicator は通常添付、画像のみ、mixed を dot 外側の控えめな ring で区別するようにした
- 日付ガイドの attachment summary を、最大 3 種類の要約、hidden unique kind 数の `+N`、必要時の総添付数 suffix に分ける方針にした
- Search index に attachment label、path、MIME type、file kind、Claude Code text document の上限内 text を含めるようにした
- PDF / Office / binary / base64 document の本文と、Codex file reference の参照先ファイル本文は検索インデックスへ入れないようにした
- Markdown transcript に attachment summary を出し、raw IDE tag や `Files mentioned` block をそのまま出さないようにした
- Resume / Handoff では clean text と attachment summary を使い、raw tag / `Files mentioned` block の重複やバイナリ再添付を避けるようにした
- `package.json` / `package-lock.json` のバージョンを `2.3.0` に更新した

### 5.14 v2.2.0 リリースメモ（2026-05-21）

- Codex の通常 `sessions` に加えて、任意で `archived_sessions` を読み込めるようにした
- `codexHistoryViewer.codex.archivedSessions.enabled` と `codexHistoryViewer.codex.archivedSessionsRoot` を追加した
- `sources.enabled` は `codex` / `claude` の最上位ソース設定のままとし、`codex` が含まれる場合だけ archived sessions 設定を適用するようにした
- 設定 UI では `Sources: Enabled` を先頭に置き、Codex archived sessions 設定がその子設定だと分かるようにした
- archived sessions root の既定値を、Codex `sessionsRoot` と同階層の `archived_sessions` にした
- History / Pinned / Search に `通常のみ` / `すべて` / `アーカイブのみ` のアーカイブ表示切り替え view title action を追加した
- `通常のみ` のときは、History / Pinned / Search から archived Codex session を即時に除外するようにした
- Search はアーカイブ非表示時に archived hit を候補から除外し、表示される hit 数が `search.maxResults` に達するようにした
- Codex archived session を History / Pinned / Search / Markdown / セッションビューで通常 session と区別できるようにした
- Markdown transcript に `Location: Active` / `Location: Archived` を表示し、セッションビューでは archived Codex session を `Archived` 表示で識別できるようにした
- archived Codex session のセッションビューでは、`Resume in Codex` の代わりに `Move to Codex History` を表示するようにした
- active Codex session の右クリックメニューに `Move to Archive` を追加した
- archived Codex session の右クリックメニューに `Move to Codex History` を追加した
- 移動系 action は active / archived で相互排他にし、カスタムタイトル系 action の下、Delete より上に区切って配置した
- archived Codex session では `Resume in Codex` と `Promote to Today (Copy)` を表示しないようにした
- `Move to Archive` は公式 Codex provider の `thread/archive` を使うようにした
- `Move to Codex History` は公式 Codex provider の `thread/unarchive` を優先し、使えない場合は filesystem provider の Move に fallback するようにした
- filesystem restore では作成日の `<YYYY>/<MM>/<DD>` へ戻し、同名衝突時は suffix を付けるようにした
- filesystem restore の Move には Undo を提供し、公式 provider restore では本家状態との整合を優先して Undo を出さないようにした
- restore / archive / pin reconcile 時に、annotation / bookmark / chat open position を移動先 path へ寄せるようにした
- archive / unarchive 時の bookmark key 移行で target hash を維持し、Webview で同じしおりとして認識できるようにした
- archived セッションビューの `Move to Codex History` は `chat.openPosition = lastMessage` のとき操作直前の表示位置へ復元後に移動するようにした
- Export した Markdown transcript にも `Location: Active` / `Location: Archived` を出すようにした
- metadata relocation の衝突時は、annotation note と chat open position で移行先を優先するようにした
- pin に `identityKey` / `archiveState` / `rootKind` を追加し、公式側でアーカイブされた Codex session の path 変更へ追従できるようにした
- archived sessions が無効または非表示のとき、archived 由来 pin を Pinned の missing として表示せず、Status の missing pin count にも含めないようにした
- Status に、Codex source と archived sessions がどちらも有効な場合だけ Codex archived session count と Codex archived sessions root を表示するようにした
- Auto Refresh で archived root の `rollout-*.jsonl` も監視できるようにした
- 履歴キャッシュを `cache.v9.json` に更新し、archived root / archived 有効状態 / identity dedupe を含めるようにした
- 検索インデックスの context に archived root / archived 有効状態を含めるようにした
- `package.json` のバージョンを `2.2.0` に更新した

### 5.15 v2.1.0 リリースメモ（2026-05-19）

- Codex / Claude Code 間の Handoff を新規実装した
- History / Pinned / Search のセッション右クリックに、`他の AI へ引き継ぎ` 階層メニューを追加した
- Handoff 階層メニューは `codexHistoryViewer.handoff.enabled` で表示 / 非表示を切り替えられるようにした
- Handoff の作成 / コピー / 既存ファイル表示は、Handoff が有効であれば `Sources: Enabled` の組み合わせに関係なく表示中セッションで使えるようにした
- `Claude Code へ引き継ぐ` メニューだけ、Handoff が有効で Codex と Claude の両方のソースが有効な Codex セッションで表示するようにした
- Codex セッションから Claude Code へ、Handoff ファイルを作成して localized prompt 付きで開けるようにした
- Claude Code から Codex への引き継ぎは、Handoff prompt のクリップボードコピーを主経路にした
- Handoff ファイルは `globalStorageUri/handoffs/<source>/.../handoff.md` に保存し、元セッションに対して 1 対 1 で再利用または上書きするようにした
- Handoff ファイルには `Source session file`、末尾優先の transcript 抜粋、直近のユーザー依頼、復元可能なファイル変更を含めるようにした
- Handoff ファイルから tool call と tool output を除外するようにした
- 既存 Handoff ファイルがある場合、`Claude Code へ引き継ぐ` と `引き継ぎファイルを作成` では既存利用または再作成を選べるようにした
- `引き継ぎプロンプトをクリップボードにコピー` は、既存 Handoff ファイルがある場合は確認なしで既存ファイルを参照するプロンプトをコピーするようにした
- `引き継ぎファイルを開く` を追加した
- Control / Status に Handoff 生成ファイルの削除、件数、容量表示を追加した
- `Delete Handoff Files` は Control で `Empty Trash` の直前に配置し、Handoff 表示設定が無効でも利用できるようにした
- セッションビュー内の軽量コピー機能は `Copy Quick Prompt` / `簡易プロンプトをコピー` とし、完全な Handoff と役割を分離した
- `package.json` / `package-lock.json` のバージョンを `2.1.0` に更新した

### 5.16 v2.0.1 リリースメモ（2026-05-15）

- 通常履歴 Webview とファイル履歴 Webview に、しおり ON/OFF 機能を追加した
- しおり状態は VS Code `globalState` に保存し、元の JSONL 履歴ファイルは変更しない
- 通常履歴 Webview とファイル履歴 Webview のしおり状態を同期し、一方で ON/OFF した状態がもう一方にも反映されるようにした
- Codex の diff しおりキーは、通常利用では `turn:<turn_id>` ベースの `patchGroup` 単位に統一し、ファイル履歴の 1 ファイル diff card と通常履歴の grouped diff が同じしおり状態を共有できるようにした
- Codex の `turn_id` 欠如時 fallback を通常履歴 Webview / ファイル履歴 Webview で共通化し、`call_id`、`payload.timestamp`、record `timestamp`、JSONL 行番号の順で同期キーを作るようにした
- Claude Code の `tool_use.id` 欠如時 fallback を通常履歴 Webview / ファイル履歴 Webview で共通化し、JSONL 行番号と同一行内 tool call index で同期キーを作るようにした
- しおり ON/OFF の保存に失敗した場合でも、Webview へ現在の `bookmarkState` を返して楽観的 UI 更新を巻き戻すようにした
- 初回 model 送信時の bookmarked keys 算出を再利用し、同じ target 群への重複計算を避けるようにした
- 旧キー互換は入れず、キー生成規則変更前のしおりは付け直しを前提とした
- 日付ガイドが無効なときは、カード上のしおり UI も表示しないようにした
- 日付ガイド上にしおり位置と user 位置を表示するようにした
- しおりマーカーは黄色の丸、user マーカーは青系の丸で表示するようにした
- 現在位置は最前面の独立リングとして表示し、user / しおり / 密集マーカーに隠れないようにした
- しおり有無で日付ガイドの開閉や表示維持の挙動が変わらないようにした
- 巨大履歴で日付ガイドが密集する場合だけ、吹き出し風の拡大レンズを表示するようにした
- 拡大レンズでは近辺 item を縦方向に広げ、tooltip とクリック移動対象を右側の元レール hover 位置へ同期するようにした
- 拡大レンズ内にポインタを移したとき、tooltip が二重に出ないようにした
- 拡大レンズの高さを件数に応じて可変にし、最小 140px、最大 220px、画面高さの 45% を上限とした
- 拡大レンズ内で user だけが選択枠を占有しないよう、現在位置 / しおりを優先しつつ通常 item も混ぜるようにした
- ファイル履歴 Webview の `履歴で開く` ボタンにアイコンを追加した
- `package.json` / `package-lock.json` のバージョンを `2.0.1` に更新した

### 5.17 v2.0.0 リリースメモ（2026-05-14）

- ワークスペース内のファイルを起点に、Codex / Claude Code の diff 履歴を時系列で確認できる File AI Change History を追加した
- カスタムタイトル操作を QuickPick 入口へ統一し、セッションビューのヘッダーからも設定 / 消去できるようにした
- Explorer のファイル右クリックメニューに `Show File AI Change History` を表示できる設定 `codexHistoryViewer.fileChangeHistory.explorerContextMenu.enabled` を追加した
- ファイル履歴 Webview では、source toggle、Webview 内検索、前後 card 移動、先頭 / 末尾移動、`続きを読み込む`、`履歴で開く` を提供する
- `履歴で開く` は通常履歴 Webview を現在のエディタグループに別タブとして開き、該当 diff card へ reveal する
- `履歴で開く` の `patchEntry` reveal では full detail mode を強制せず、対象 diff entry の詳細だけを必要時に読み込む
- ファイル履歴 Webview の前後 card 移動は、Codex / Claude Code source toggle 適用後の表示中 card を基準にする
- Codex の `patch_apply_end` と `apply_patch` 入力を照合し、成功 patch の重複 diff を避けるようにした
- Claude Code の `Edit` / `MultiEdit` / `Write` から復元可能な diff をファイル履歴に表示できるようにした
- 通常履歴 Webview とファイル履歴 Webview で共通の date guide を追加した。設定 `codexHistoryViewer.ui.timeGuide.enabled` が `true` のときだけ表示する
- date guide はマウスオーバー、手動スクロール、キーボードスクロール時に表示し、自動更新追従やカード前後移動では表示しない
- 大きい履歴向けに `chat.performanceMode` を追加し、`auto` / `normal` / `simplified` から既定の表示負荷を選べるようにした
- `simplified` では重い diff / 詳細の描画を必要時に遅延する。旧実装ではタブ復帰時のレイアウト崩れを restore cover で隠していたが、2.13.0ではDOMを保持し、Webviewのhidden lifecycleで復帰paint前に準備してHost通知でも冪等に補強する透明compositor layerにより復帰時の中間描画を遮蔽する
- diff は VS Code 標準 Diff Editor ではなく、拡張機能の Webview 独自レンダリングで表示する
- 検索インデックスの tool メタ情報をファイル履歴の関連セッション優先付け補助に使うが、最終的な diff は元のローカルセッション JSONL を読み直して生成する

### 5.18 v1.5.1 リリースメモ（2026-05-08）

- 自動更新 `follow` で、末尾が grouped diff カードの場合に本文追従が diff に奪われないよう、直前の非 diff カードを追従対象にするようにした
- 自動更新 `follow` では pending のカードアンカー復元より追従を優先し、レイアウト更新後に追従位置がずれにくいよう再スクロールするようにした
- `chat.openPosition = lastMessage` で、画面内に本文メッセージがない位置の保存や、復元対象メッセージが描画されない場合に、直前の描画済み本文メッセージまたは先頭へフォールバックするようにした
- `chat.openPosition = latest` で、移動先指定のないセッションタイムライン表示を最新の描画済み visual target から開けるようにした
- セッションタイムライン末尾ボタンは最後に描画された visual target へ移動するため、末尾の diff / patch group card、running marker、completed end marker、collapsed summary marker そのものを確認できる
- Codex の `custom_tool_call` を、`toolCalls` / `toolCallsAndOutputs` の検索インデックスに軽量メタとして含めるようにした
- `custom_tool_call` の patch / diff 本文は検索インデックスに入れず、対象ファイルや command など検索の入口になる情報だけを入れるようにした
- 検索インデックスの cache version を更新し、既存 cache は次回検索時に自動再構築されるようにした

### 5.19 v1.5.0 リリースメモ（2026-05-07）

- Codex / Claude Code セッションに対して、この拡張機能内だけのカスタムタイトルを設定 / 消去できるようにした
- カスタムタイトルは History / Pinned / セッション Webview のタイトルへ反映し、詳細ツールチップではオリジナルタイトルも確認できるようにした
- ツリー項目ツールチップの表示量を `full` / `compact` / `titleOnly` から選べるようにした
- 検索インデックスに保存するツール情報の範囲を `conversationOnly` / `toolCalls` / `toolCallsAndOutputs` から選べるようにした
- `Rebuild Search Index` コマンドを追加し、検索インデックス設定変更時に再作成へ誘導するようにした
- Status に拡張機能バージョンを表示するようにした

### 5.20 v1.4.3 リリースメモ（2026-04-30）

- `SECURITY.md` を追加し、`markdown-it` の GHSA-38c4-r59v-3vqw / CVE-2026-2327 について、v1.2.2 以降は `markdown-it@14.1.1` を同梱していることを明記した
- v1.2.1 以前の古い VSIX をインストールまたは再配布しないよう、セキュリティポリシーに明記した
- History の初回ロード中に、履歴 0 件の案内が先に表示されないよう、読み込み中ノードを表示するようにした
- Pinned の初回ロード中に、欠損ピンが先に表示されないよう、読み込み中ノードを表示するようにした
- 起動時の履歴キャッシュ / 検索インデックス処理前に、拡張機能の global storage ディレクトリを作成するようにした

## 6. 手動テスト観点

- Codexの最後の指示を、中断後と回答完了後のそれぞれで編集する。元のSession Viewerと手動reloadは旧JSONLを保ち、「メイン履歴へ」で本拡張内のメイン表示へ切り替わる。旧版の主ボタンはCodex拡張・CLIを起動せず、切替後に通常の再開ボタンへ戻る
- Branch Navigationの無効時にもメイン履歴への案内が表示される。有効時は「編集前」「編集後」を往復でき、通常のForkと区別される。元の履歴を表示中も既存のFork・エージェントのアイコンが消えない
- 通常Forkを作った後、元会話の唯一の指示を編集し、編集前・編集後・Forkの各画面から各履歴へ移動できる。さらに指示を編集してもForkが選択肢に残り、参照履歴の欠損・境界不正・重複では誤った履歴へ移動しない
- 編集前の画面で注釈・タグを変更すると旧履歴の情報が変わり、カスタムタイトルを変更すると同じ会話の共有タイトルが変わる。別会話のMarkdown履歴を開いていても対象が移らない
- AI編集履歴が当初0件、または別会話だけが候補だった状態から、指示編集後のメインに対象ファイルの変更を含めると再検索される。連続編集中やpanel破棄後に古い解析結果を公開しない
- 同じ言語・コードの繰り返し表示と異なるコードの表示で、着色、コードのコピー、ページ内検索、テーマ、折りたたみが一致する。複数WebviewでDOMや選択状態を共有しない
- History ビューのタイトルメニュー / Command Palette から History Insights を開くと、起動時の History 条件に一致するセッションだけが集計される
- History Insights を開いた後に History 条件や履歴ファイルが変わっても対象集合は自動で増減せず、`再集計` は同じ snapshot、`履歴の条件を適用` は現在の History 条件から作り直した snapshot を使う
- History Insights のフィルターで From / To の片側開放・両端指定、複数プロジェクト、ソース、Codex の保存場所、タグを組み合わせて適用でき、不正日付、From > To、未選択 source は状態を変えずエラーになる
- History Insights のフィルターを `適用` せず閉じた場合は draft だけが破棄される。`履歴にも適用` が非選択なら History / Search 条件は変わらず、選択中に `適用` した場合だけ全条件が History へ反映される
- History Insights のフィルター適用後に Reload Window を実行しても、適用済み snapshot と、`履歴にも適用` を選択した場合の History 条件が一致して復元される
- 保存 snapshot を持つ History Insights をアクティブにしたまま `Developer: Reload Window` を実行しても、非アクティブのまま Reload 後に選択した場合と同じ対象集合が初回 full History refresh 後に復元され、`対象セッションがありません`へ誤遷移せず、`再集計`が同じ対象集合で動作する
- fresh History cache の採用直後または HistoryService の初期空 index では保存 snapshot を空で上書きしない。初回 full refresh の失敗、待機中の cancel / panel close / state 置換でも保存 snapshot を維持し、authoritative な full scan が正当に 0 件を返した場合だけ対象 0 件へ確定する。serializer 復元以外の通常 open / 条件適用は current index から従来どおり開始する
- History Insights のフィルター適用中に History ビューのタイトルメニューまたは Command Palette から再度開いても、適用途中の snapshot が割り込まず、完了後の History 条件と保存・表示される snapshot が一致する。`履歴にも適用` が非選択または適用失敗の場合は変更前の History 条件から開く
- Historyの`絞り込み解除`では日付、source、tag、archive locationが1回の適用で既定値へ戻り、scopeが`all`なら`ProjectSelection.all`へ戻る。scopeが`currentGroup`ならscopeと現在group selectionを維持し、途中条件や一部だけの旧値を表示しない
- Historyの対象範囲を`現在のプロジェクトグループ`にしてReload Windowを実行すると、家アイコン、More Actionsの現在表示、対象セッション、History / Searchの説明が同じcurrent-group状態で復元される。家アイコンを1回押すと地球アイコンと全件へ、もう1回押すと家アイコンと現在groupへ切り替わる
- `currentGroup`中に日付、source、tag、archive location、表示形式、表示モード、sortを変更してもscopeと家アイコンを維持する。詳細project picker、History Insightsの`履歴にも適用`、日付 / project drill-downでproject selectionを明示適用した場合は地球アイコンへ切り替わり、Reload後もV2 selectionとscope表示が一致する
- source切替とtag変更などを保存待ち中に連続操作しても、後の操作が先に確定した別fieldを旧値へ戻さない。同じsource toggleを連打した場合も、各操作をqueue内の確定stateから順に計算する
- More Actionsから`すべて` / `現在のプロジェクトグループ`を直接指定した場合も1回で対象とアイコンが一致し、現在値の再指定はno-opになる。workspaceが無い状態、association再読込、保存失敗時にもV2、scope、providerの一部だけが切り替わらない
- `currentGroup`中に現在workspaceとは別groupの明示selectionが残る不整合を作った場合、非project条件変更または再読込でselectionを別groupへ置き換えず、scopeだけ`all`へ正規化する。関連付け追加 / 解除 / 種類変更の直後にもcurrent-group selectionを再解決し、保存失敗時は関連付けとV2 / scopeの両方が操作前へ戻る
- History の source を Codex / All から Claude Code のみへ切り替えると実効 archive 条件が `すべて` になり、Codex / All へ戻すと直前の Codex 用 archive 条件が復元される。Claude Code のまま再起動してから Codex / All へ戻した場合も同じ条件が復元される
- 入力と設定が同じHistory refreshでは`HistoryIndex` object、generation、cache file timestamp、History / Pinnedの表示状態が変わらず、mtime / sizeだけを更新した場合は表示を再生成せずinventoryとdurable cacheだけが更新される
- History cache miss中に一度だけ追記した場合は安定した再走査結果だけが表示され、二度続けて追記、物理scanとlogical plan解決の間またはlogical preview読取中の変更、scan後の移動、logical読取失敗、directory走査失敗では直前の完全なHistoryとcacheを維持する。次回の安定refreshでは最新inventoryへ収束する
- Search全hitでは同じreadonly snapshotを再利用し、mtimeだけを変更して検索内容が同じ場合も旧snapshotを維持する。scan中追記は一回だけ再走査し、連続変更では当該keyだけを今回のRead snapshotから省略して旧Maintenance entryとdisk cacheを保護し、他sessionの安定した更新は保存・公開する。一時的stat失敗とcancelでも旧stateを壊さず、確認済みFileNotFoundだけentryを削除する
- Session Analysisは空行、空白行、破損行、巨大JSONL、複数`history_base` segmentを一走査で処理し、scan中変更は一回だけ再解析する。連続変更では当該sessionを`sourceChangedDuringAnalysis` warning付きの非永続failed entryとしてconsumerへ返し、旧cacheを上書きせず他sessionの安定entryを保存する。cancelでは部分entryをprocess / disk cacheへ公開しない
- Auto Refreshまたは初期background refreshでHistory／project associationのpresentationが変化した場合は、既存のSearch結果をclearまたは再検索せずSearch Treeを再描画し、agent状態、alias、annotationなどから算出する表示を更新する
- History Insights の概要、ヒートマップ、ソース / モデル / プロジェクト / ツール内訳、アクティブセッション、ファイル一覧、利用詳細で、確定値、取得できた下限、取得不能が区別され、確定 0 と partial 0 / 不明を混同しない
- History Insights のツール内訳を呼び出し回数 / 利用セッション数で切り替えると順位、合計、省略件数が対応する指標へ切り替わり、長いツール名や2,000種類を超えるセッションはboundedな `partial` として扱われる
- History Insights のアクティブセッションをユーザー依頼数 / ツール呼び出し数 / 推論トークン数 / 合計トークン数 / 変更行数で切り替えると、同じsnapshot内の上位候補が決定的な順序で表示される。行から開けるのはhost側が現在model用に保持するopaque IDと一致するセッションだけで、未知IDや古いmodelから任意パスを開けない
- History Insights の概要に推論トークン / 変更イベント数が表示され、活動ヒートマップを推論トークンへ切り替えると日別の値とcoverageが更新される。利用詳細ではキャッシュ済み / キャッシュ読み取り / キャッシュ作成の入力トークンと推論トークン、ユーザー依頼 / アシスタント応答 / developer メッセージ / ツール呼び出し / ツール出力、全 / 完了 / 中断 / ロールバックのターン数が対応する取得可否で表示され、変更ファイル種別は解析できた範囲の重複除外後のファイル数 / 変更イベント数を表示する
- History Insights の日付から History、プロジェクトから History / Search へ drill-down した場合は対象外の source、プロジェクト集合、タグ、保存場所、日付範囲を維持し、ファイル操作は選択した opaque ID に対応する File AI Change History / ローカルファイルだけを開く
- History Insights の解析をキャンセルしても既存表示を stale として安全に保持し、panel を閉じて開き直した場合に旧 panel の進捗、エラー、model、VS Code通知が新しい panel へ混入しない。2秒未満のloadでは通知が出ず、2秒を超える初回load／model保持refreshでは通知からキャンセルできる。完了済みcancel後の新しいopen／条件適用はloadを開始し、snapshot保存中の最後の意図がcancelなら自動loadを抑止、cancel後にretryした場合は再開する
- 新規 storage では `session-analysis-index.v1.json` は History Insights / Claude Code Branch Navigation / `Rebuild Cache` の初回解析要求まで作成されず、通常の History / Search / Pinned / セッションタイムライン表示を待たせない
- Session Analysis Index は cache context が一致する限り未変更セッションを再利用し、mtime / size または parser version が変わった entry だけを再解析する。root / source context が変わった場合は新しい context で対象 entry を構築する
- Session Analysis のsource parser versionはCodex `18` / Claude Code `19`で、圧縮保全参照・自動終了分類に未対応のClaude version 18以下のentry、再送メタデータを通常発言として扱っていたClaude version 17以下のentry、ツール名別利用回数を持たないversion 7 entry、Codex standalone response itemをツール集計しないversion 8 entry、`history_base`論理履歴を解析しないCodex version 9 entry、Codex `item_completed` / `FileChange`を集計しないversion 10 entry、同一ターン・同一対象パスのCodex変更を集約しないversion 11 entry、Codexの非同期質問・durable token usage・cache-write tokenを解釈しないversion 12 entry、Claude pasted / truncated inputのclean message投影前に生成したClaude version 8 entry、本文保持専用照合の修正前に生成したClaude version 9 entry、端末出力を通常userとして集計していたClaude version 10 entryは再解析される
- 破損した `session-analysis-index.v1.json` は次の解析要求で安全に再生成され、read error では既存ファイルを削除しない
- `Rebuild Cache` は確認後に履歴キャッシュ、検索インデックス、Session Analysis Index を同じ履歴集合から順番に再作成し、進捗とキャンセルが機能する。独立した Session Analysis 再構築コマンドは公開しない
- `Rebuild Cache` をSession Analysis Index削除前にキャンセルした場合は既存indexが残り、削除後のキャンセルでは不完全なindexが保存されない。削除 / 保存失敗時は成功通知が出ない
- `Rebuild Cache` の実行中に Auto Refresh、History filter / scope、project association、関連設定を変更しても「中止」とならず、開始時の設定と1つのreadonly inventoryでHistory、Search、Analysisを最後まで処理する。開始設定が完了時にcurrentではない場合は新設定のlive History表示を上書きしない
- `Rebuild Search Index` は開始時に互換snapshotがなければ捕捉済みrefresh queueを一度だけ待ち、取得できなければ`historyUnavailable`で終了する。snapshot取得後はAuto Refresh、History filter / scope、関連設定が変わっても固定snapshotで完走する。進捗通知から明示キャンセルした場合は中止し、対象sessionが0件の場合は空indexを保存する
- 通常検索中に History のdate / project / source / tag / archive条件またはproject associationを変更しても、開始時条件の結果が一度公開され、その後に最新条件の自動再検索が1回だけ行われる。Auto Refresh、手動History refresh、関連設定、cache maintenanceが重なった場合も開始時snapshotの検索を暗黙に中止しない
- 通常検索を明示キャンセルした場合は保留中の自動再検索を行わず、新しい検索を開始した場合は旧検索結果を公開しない。検索開始時に互換History Indexがなく、捕捉済みrefreshを待っても開始設定のIndexを取得できなかった場合は、別設定のIndexを誤用せず`historyUnavailable`で終了する
- `codexHistoryViewer.branchNavigation.enabled = false` のとき Codex / Claude Code の branch control、overlay、relation / evidence build が動作せず、`true` へ変更すると再起動なしに開いている両sourceのセッションビューへ反映される
- Claude Code の同一物理 project folder に top-level primary session が 2 件未満の場合は追加 branch 解析を開始せず、分岐 0 件が確定したセッションビューでは理由を toast で確認できる
- Claude Code Branch Navigation の card 操作 / overlay から分岐先を選ぶと、同じセッション Webview で対象セッションの正しい 1-based message anchor へ移動し、通常の Search / bookmark / File History の移動位置がずれない
- ready 前の既存セッションパネルを分岐先として選んだ場合も、初回 bootstrap 後に対象 session、message anchor、overlay 表示が適用される
- Claude Code Branch Navigation の overlay は現在の lineage component の landmark だけを表示し、別 project folder、sidechain、無関係な root component、通常のセッションタイムラインの全メッセージを混在させない
- Claude Code Branch Navigation の候補 payload に21件以上の choice または occurrence があっても、Webview は各階層を20件までに制限し、現在候補と総件数、省略案内を維持する
- branch relation が部分的な場合は確認できた分岐だけを表示して warning を出し、機能を無効化してもセッションビュー、Session Analysis Index、bookmark、annotation、Claude Code JSONL を変更しない
- 旧`codexHistoryViewer.claudeBranches.enabled`と開発途中の`codexHistoryViewer.codexForks.enabled`はmanifest、実装、文書に残らず、共通`branchNavigation.enabled`だけを正本とする
- Codexの先頭`session_meta.payload.forked_from_id`だけからdirect / sibling / nested Forkを構築し、同じabsolute `cwd`を持つparent / childだけをlocal Forkとして表示する。異なる・relative・欠落した`cwd`、重複parent ID、cycle、self referenceを別sessionへ推測で接続しない
- `source.subagent.thread_spawn` と `forked_from_id` の両方を持つdirect / nested subagentはCodex Branch Navigationへ混入せず、Agent Runsだけから到達できる。Agent Runsを無効にしてBranch Navigationだけを有効にした場合も同じ分類になる
- agent metadataの補完が一部失敗した場合は、未確認sessionをForkと推測せず、確認済みrelationだけをpartialとして表示する
- Codexが共有履歴のtimestampを再付与していても、role、本文・attachment fingerprint、利用可能なsource item ID / turn IDから正しい共通prefixと1-based message anchorを求める。共通prefixを証明できないedgeでは誤った位置への移動を出さない
- paginated nested Forkで`forked_from_id`は直前のForkを指すが`history_base`は同じancestor境界へ戻る場合、同じpre-branch / branch-startを持つrouteを1分岐点のsibling choiceとして表示する。親Forkのbranch start後に古いpre-branch nodeを逆順表示せず、一致を証明できない早戻りはpartialにする
- 親セッションとmaterializeされた各Codex Forkに同じsession-start protocol bundleがあっても、それを共通履歴の通常user evidenceやFork anchorに含めない。カード化後もraw message indexは消費し、最初の実user message以降の1-based indexを変えない
- Codex Branch Navigation のinline操作 / overlayからtargetを選ぶと、同じセッションWebviewで対象session / messageへ移動する。History generation、file inventory、snapshot、request IDがstaleな場合や、target model構築中にcomponent fileが変化した場合は、commit直前の再検証で現在session、panel registry、表示modelを変更しない
- Codex Forkのheader buttonは上2点から下1点へ合流する公式Codexと同じ向き、関係ありの場合は件数badge付きで表示する。toolbar右側は`自動更新 -> Agent Runs -> Branch Navigation -> Reload`の順とし、branch buttonをReloadの直前へ固定する。Agent Runs buttonと同時に存在しても、片方のoverlayを開くと他方を安全に閉じる
- Codex Fork overlayはdirect / nested componentのlandmarkだけをbounded表示し、`新しい Worktree にフォークする`、別`cwd`、無関係なCodex session、通常タイムラインの全messageを混在させない
- bookmark / tag / note変更後はevidenceを再parseせずFork presentationだけを更新し、同一sessionの手動reloadと自動更新`preserve` / `follow`ではoverlay open、tree scroll、stable focusを可能な範囲で維持する
- 同一セッションのBranch Navigation再確認では、検証済みpresentationを結果確定まで保持してpending表示へ戻さず、Host側のgeneration / History generation検証で古い操作を拒否する。別セッション、identity変更、無効化、再確認失敗では保持しない。最終通知のinline分岐表示が同一ならセッションタイムライン、Webview内検索、スクロール位置を再描画せず、表示値が変わったtoolbar / controlと開いているoverlayだけを更新する。実差分がある場合はactive検索結果をsemantic anchorで復元し、消失時は近傍へfallbackしつつ閲覧中anchorを可能な範囲で維持する
- `codexHistoryViewer.agentRuns.enabled = false`でもCodex / Claude Codeの子履歴を表示・検索できる。`true`へ変更すると再起動なしで関係表示を準備し、利用可能な親を持つ子だけをHistoryから抑制する。Pinned / Searchでは子を独立表示する。Claude子のsource iconとownerを開くヘッダー操作はOFFでも利用できる
- Search 結果を開いたまま Agent Runs を有効化または metadata 更新しても、保持中の古い summary ではなく最新 relation presentation に従って session row の subagent アイコンが更新される
- 設定有効時はCodex / Claude CodeのセッションビューでAgent Runsアイコンが表示され、関係がないsessionでは押下時にtoastが出る。親、子、孫、siblingがあるsessionでは右側ペインへ同じsourceのcomponentだけが表示される
- Agent Runs の主見出しは利用可能な root session title、副見出しは機能名と件数になり、task、設定済みの agent role、session title、開始日時、最終アクティビティ、bookmark / tag / note、直接の子件数が欠落せず表示される
- root から current までの connector / card accent は青、他経路はオレンジになり、通常 depth の parent 出口は共有幹線へ真下に接続する。sibling と孫が混在しても幹線が card 内部や別 card の裏へ入り込まず、深い階層でだけ card 回避の短い折れが出る
- available card の hover / focus-within で枠、背景、影と移動 icon が強調され、icon の pointer active 中は押下状態が分かる。card 本体の click では移動せず、current、missing parent、省略 node は移動可能に見えない
- 別 node の header 右端にある移動 icon から親、sibling、子、孫を開くと、既存 panel は保持状態のまま reveal、未 open session は開き元と同じ一時／専用状態の新しいタブで開く。元 panel と他の一時タブの scroll、検索、details state は変わらない。削除済み target、古い generation、未知 target は元 panel を閉じず、ローカライズしたエラーを表示する
- Agent Runs ペインの幅変更は閉じて開き直しても維持され、Reload Window 後はペイン自体を自動で開かない。同一セッションの手動 reload と自動更新 `preserve` / `follow` では開いたペイン、tree scroll、focus nodeを可能な範囲で維持し、セッション切り替えや非 ready 状態では閉じる。Branch Navigation overlay、page search、session 再描画との切り替えで古い DOM、focus、resize stateが残らない
- Codex / Claude Code の Branch Navigation overlay は同一セッションの手動 reload と自動更新 `preserve` / `follow` では開いた状態を維持し、最新 generation を current node 基準で再描画する。overlay 内の別セッションへの切り替え成功後は閉じ、後続navigationで勝手に再表示しない
- History / Pinned / Searchのセッション右クリックとCommand Paletteに`Branch Navigationを表示`／`Agent Runsを表示`が出ず、現在のセッションビューのヘッダー／タイムライン操作は従来どおり利用できる。Codex / Claude Codeの子の`親セッションを開く`は利用可能な場合だけ表示される
- Claude Code user recordが短い単独`<local-command-stdout>`の場合は既定で閉じた出力カードになり、先頭以外に現れても通常user message番号、検索結果、preview、Resume、Handoff、Session Analysisのhuman messageへ混入しない。属性付き、複数block、通常文との混在、4,096文字超は通常textとして残る
- Claude Codeのoriginを持たないuser record全体が`<bash-stdout>`と任意の`<bash-stderr>`・数値`<bash-exit-code>`、または単独`<bash-stderr>`に一致する場合は、`terminalOutput`の閉じたカードとして表示する。本文は標準出力・標準エラー・終了コードに分け、外側の記法を表示・コピー・検索へ含めない。本家の3種類のentityは一度だけ復号し、`persisted-output`内は再復号せず外側のみ除去する。stdout/stderrは各64,000文字まで、Unicodeの組を分断せず省略を明示する。本文はplain textとして扱い、外部ファイルを読まない
- 端末出力は従来の1つのmessageIndexを保持して後続の検索・しおり・patch anchorを維持するが、user/assistantメッセージ・新たなhuman turn・依頼数・preview・Resume・Handoffには含めない。検索は`role:tool/source:toolOutput`としてツール出力の検索設定に従い、検索結果からはカードを展開する。Markdownには専用見出しと安全なcode blockで出力する。出力中のpatch風テキストはAIファイル変更として扱わない
- 端末出力の分類修正に伴い、History summary algorithm `22`→`23`、Search file version `24`→`25`、Claude Analysis parser `10`→`11`を更新する。元のJSONLは変更せず、外側のHistory/Analysis cache schemaとCodex parser `16`は維持する。originあり、コード例、貼付け添付、通常文・画像・tool結果との混在、不完全なwrapperは再分類しない
- 端末入力の`<bash-input>`は、originのないmaterialized user record全体が単独の完全なwrapperに一致した場合だけ外側を除去する。`extractClaudeMessageContent`へrecordを渡し、履歴タイトル・preview・Chat・検索・Markdown・Resume・Handoff・Analysis graphで同じコマンド本文を用いる。入力はuser message・依頼1件として保持し、採番・ターン・しおりの識別子を変えない。本文のentityは復号せず、添付風記法を再解釈しない。コード例、originあり、pasted、空・不正・混在contentは保持する
- 端末入力のwrapperを含む旧cacheを無効化するため、History summary algorithm `23`→`24`、Search file version `25`→`26`、Claude Analysis parser `11`→`12`を更新する。既存の端末出力カードとその依頼数除外は維持する
- 検証済みの端末入力は抽出結果と`ChatMessageItem`に任意の`isTerminalInput: true`を保持し、セッションビューの`user`直後に「端末入力」バッジを表示する。通常/簡易/詳細表示で共通とし、`role=user`かつ値が厳密に`true`の場合だけl10nの文言を表示する。本文・コピー・検索・export・履歴インサイト・AIファイル変更履歴にはバッジを混入させず、採番と集計を維持する。表示属性だけの追加なのでcache versionは上記を維持する
- Codex rate limitの`used_percent`が`12.5`のような有限な非負小数でもusage cardとSession Analysisへ保持され、負数、非有限値、unsafeな大きさは従来どおり不正値になる
- Codex / Claude Code の Branch Navigation経路ツリーはrole、#番号、秒までのtimestampを省略せず表示し、anchorと分岐前補助行のtooltipでも同じ完全値を確認できる
- Agent Runs を有効化した既存 cache では未確認 Codex entry だけを bounded scanし、完了後の通常起動では再走査しない。部分失敗後は未確認 entry だけを再試行し、History / Search / Session Analysis Index の既存結果を作り直さない
- History Date Basis / History Title SourceなどのHistory関連設定変更とAgent Runs有効化を同時に適用しても、旧Indexの完了markerではreadyにせず、新設定のrefresh成功までloadingかつdisabledを維持する
- Agent Runs ON中にsessions root / sourceなどのHistory関連設定を変更してreplacement refreshを失敗させても、旧badge、overlay、opaque targetが残らず、設定変更のない通常refreshでは開いたoverlayを維持する
- `codexHistoryViewer.codex.archivedSessions.enabled = false` のとき、通常の Codex / Claude Code 履歴表示が従来通り動く
- 有効な `cache.v9.json` がある通常起動では、History / Pinned / Status が cache から先に表示され、その後 background refresh 完了時に最新状態へ更新される
- cache context が設定と一致しない場合や `Rebuild Cache` では、cache 即時表示を使わず従来通り最新 refresh を待つ
- `codexHistoryViewer.codex.archivedSessions.enabled = false` のとき、Status に Codex archived sessions root が表示されない
- `codexHistoryViewer.sources.enabled` に `codex` がない場合、`codexHistoryViewer.codex.archivedSessions.enabled = true` でも Codex archived sessions が読み込まれない
- `codexHistoryViewer.sources.enabled` に `codex` がない場合、Status に Codex archived session count / root が表示されない
- Codex source と archived sessions が有効な状態で archived root が存在しない場合もエラーにならない
- Codex source と archived sessions が有効な状態で、History / Pinned それぞれの表示対象を `通常のみ` にすると、そのビューに archived Codex session と非表示sessionが出ない。SearchはHistoryの表示対象に従う
- 表示対象を `通常＋アーカイブ` / `アーカイブのみ` / `非表示のみ` / `すべて` にすると、保存場所と非表示状態の組み合わせどおりに対象sessionが表示される
- 表示対象を切り替えると、History / Pinned は再スキャンなしで即時に更新される
- Search 結果がある状態で History の表示対象を切り替えると、最後の検索条件で再検索される
- History の表示対象が archived を除外しているときも、Search は対象となるhitへ絞り込んだ後で `search.maxResults` を適用する
- archived Codex session の Markdown に `Location: Archived` が表示され、セッションビューでは `Archived` 表示で通常履歴と区別できる
- active Codex session の Markdown に `Location: Active` が表示される
- archived Codex session のセッションビューでは `Resume in Codex` の位置に `Move to Codex History` が表示される
- active Codex session のセッションビュー / 履歴 Webview には `Move to Archive` ボタンが表示されない
- active Codex session の右クリックメニューには `Move to Archive` だけが表示され、`Move to Codex History` は表示されない
- archived Codex session の右クリックメニューには `Move to Codex History` だけが表示され、`Move to Archive` は表示されない
- `Move to Archive` / `Move to Codex History` はカスタムタイトル系 action の下に区切って表示される
- archived Codex session では `Resume in Codex` が表示されない。
- `Move to Archive` は公式 Codex provider の `thread/archive` を使い、filesystem fallback しない
- `Move to Codex History` は公式 Codex provider の `thread/unarchive` で通常履歴に移動する
- `Move to Codex History` 失敗時は、ユーザー向けの失敗メッセージが表示され、履歴表示が更新される
- アーカイブ解除後のセッションは通常履歴から開ける
- 公式側でアーカイブされた pinned session は、refresh 後に archived path へ追従する
- archived sessions が無効またはアーカイブ非表示のとき、archived 由来 pin が Pinned に `見つからない` として出ない
- archived sessions が無効またはアーカイブ非表示のとき、archived 由来 pin が Status の missing pin count に含まれない
- archive / unarchive / pin reconcile 後に、annotation / bookmark / chat open position が可能な範囲で新 path へ移行される
- active で付けたしおりは archive / unarchive 後も同じカードのしおりとして表示される
- archived 側で付けたしおりは `Move to Codex History` 後も同じカードのしおりとして表示される
- `chat.openPosition = lastMessage` の状態で通常履歴に戻したセッションを開き直すと、保存した本文の表示位置を利用する
- Export した active / archived Codex Markdown transcript に `Location: Active` / `Location: Archived` が表示される
- Codex source と archived sessions が有効な場合、Auto Refresh 有効時に archived root の `rollout-*.jsonl` 変更で履歴が更新される
- `fileChangeHistory.explorerContextMenu.enabled = false` のとき、Explorer のファイル右クリックに `Show File AI Change History` が表示されない
- History / Pinned のセッション右クリックで `Custom Title...` が表示され、QuickPick から設定 / 消去を選べる
- カスタムタイトル未設定のセッションでは QuickPick に消去アクションが出ない
- セッションビューのピン留めボタン右にある pencil アイコンから、同じ QuickPick でカスタムタイトルを設定 / 消去できる
- セッションビューからカスタムタイトルを設定 / 消去した後、タブタイトルと History / Pinned / Search の表示が更新される
- History / Pinned のプロジェクトノード右クリックで `Project Alias...` が表示され、QuickPick から設定 / 消去を選べる
- CWD なしプロジェクトには `Project Alias...` が表示されない
- プロジェクト別名は History / Pinned / Search / Status の表示に反映されるが、検索 hit 対象にはならない
- プロジェクト別名の設定 / 消去を `Undo Last Action` で戻せる
- `fileChangeHistory.explorerContextMenu.enabled = true` のとき、Explorer のファイル右クリックに `Show File AI Change History` が表示される
- ワークスペース外ファイル、ディレクトリ、存在しないファイルではファイル履歴 Webview が安全に開かれない、または分かりやすいエラーになる
- Codex のみ有効 / Claude Code のみ有効 / 両方有効で、ファイル履歴の候補抽出、件数表示、source toggle が期待どおり動く
- `search.indexToolContent = conversationOnly` でもファイル履歴 Webview が利用できる
- `search.indexToolContent` に tool 情報を含めた場合、ファイル履歴の関連セッション優先付けヒントとして使われる
- 対象ファイルに対する Codex の旧 `patch_apply_end` と新 `item_completed` / `FileChange` がファイル履歴に表示される
- `apply_patch` 入力または旧新両形式が同じ変更を表す場合、ファイル履歴 card が重複しない
- 失敗した `apply_patch` / verification failed はファイル履歴 card として表示されない
- Claude Code の `Edit` / `MultiEdit` / `Write` で復元可能な diff だけがファイル履歴に表示される
- move / rename で before path と after path のどちらに一致してもファイル履歴に表示される
- move / rename で before path と after path の両方が一致しても 1 card だけ表示される
- ファイル履歴 Webview の初期表示は対象ファイルだけ、Webview 幅いっぱいの diff card として表示される
- ファイル履歴 Webview の検索は読み込み済み diff card を対象にし、正規表現、完全一致、検索履歴候補を扱える
- 検索中に `続きを読み込む` を実行した場合、追加された card も検索対象に含まれる
- `続きを読み込む` の成功 / 失敗 / キャンセル後に scroll 位置が維持される
- `続きを読み込む` で追加された card が既存表示の途中に入る場合でも、表示順は変更時刻昇順のままで、閲覧中 card 付近へ scroll が復元される
- 全候補解析後は `続きを読み込む` が消え、`これ以上の履歴はありません` が表示される。この表示は Webview 内検索の対象に含めない
- `履歴で開く` を押すと、同じ履歴の既存タブが一時／専用の保持方法と元のグループを維持してアクティブになり、該当 diff card へスクロールする。未表示の場合だけ現在グループに専用タブが作られ、別履歴の一時タブは差し替わらない
- ファイル履歴で Codex / Claude Code source toggle を切り替えた状態でも、前 / 次 card ナビゲーションが表示中 card だけを対象にする
- ファイル履歴で Codex / Claude Code source toggle を切り替えても、表示中 card の変更時刻順が崩れず、可能な限り閲覧中 card 付近へ scroll が復元される
- `履歴で開く` で通常履歴 Webview を開いても full detail mode が強制されず、対象 diff entry の詳細だけが必要時に読み込まれる
- ファイル履歴 Webview を見ながら通常履歴 Webview を別タブで確認でき、既存のファイル履歴 Webview が置き換わらない
- `対象ファイルを開く` で VS Code の通常エディタに対象ファイルが開く
- source icon は Light / Dark / High Contrast で視認できる
- `ui.timeGuide.enabled = false` のとき、通常履歴 Webview / ファイル履歴 Webview の date guide が表示されない
- `ui.timeGuide.enabled = true` のとき、通常履歴 Webview / ファイル履歴 Webview の date guide が表示される
- date guide は表示範囲に応じて、通常履歴では時刻 / 日付+時刻 / 日 / 月、ファイル履歴では day / month / year に自動スケールする
- ファイル履歴の date guide は、major tick の visible label に mixed timeline の card 番号 `#N` または `#N-#M` を表示し、card header の番号と一致する
- ファイル履歴の date guide は、minor tick の visible label を空にし、tooltip / aria-label に card 番号を含める
- ファイル履歴の date guide ordinal summary は label 生成に必要な値だけを持ち、未使用の start / end 情報を共有 date guide API に残さない
- 通常履歴 Webview の date guide で、添付あり message に控えめな ring indicator が表示される
- date guide の添付 indicator は通常添付、画像のみ、mixed を区別できる
- date guide の tooltip に `user #N (PDF, テキスト)` のような attachment summary が表示される
- date guide の attachment summary で、画像 5 件のみの message は `画像添付 ×5` のように総添付数が分かり、4 種類以上の mixed attachment は hidden unique kind 数の `+N` と総添付数 suffix が別々に読める
- date guide の添付 indicator が user / しおり / 現在位置と重なっても視認性が崩れない
- date guide はマウスオーバー、wheel / trackpad、scrollbar drag、スクロールキーで表示される
- date guide は自動更新追従、先頭 / 末尾、前後 card 移動、reveal target への自動ジャンプでは表示されない
- date guide の tooltip は目盛り近辺だけで表示され、カード操作ボタン付近では表示されない
- date guide 外クリックで date guide が即座に閉じ、下の UI 操作は妨げられない
- date guide 上にマウスがある間は、目盛り以外をクリックしても date guide が閉じない
- `ui.timeGuide.enabled = true` のとき、通常履歴 Webview / ファイル履歴 Webview のカードにしおりボタンが表示される
- `ui.timeGuide.enabled = false` のとき、通常履歴 Webview / ファイル履歴 Webview のカードにしおりボタンが表示されない
- 通常履歴 Webview でしおりを付けると、同じセッション / 同じ diff group のファイル履歴 Webview 側にも反映される
- ファイル履歴 Webview でしおりを外すと、通常履歴 Webview 側の同じ diff group でも外れる
- Codex の同じ `turn_id` に含まれる複数ファイル diff は、通常履歴 Webview では同じ grouped diff のしおりとして同期される
- Codex の `turn_id` がなく `payload.timestamp` だけがある patch でも、通常履歴 Webview とファイル履歴 Webview のしおりが同期される
- Codex の `turn_id` / `call_id` / timestamp がない patch でも、JSONL 行番号 fallback により通常履歴 Webview とファイル履歴 Webview のしおりが同期される
- Claude Code の `tool_use.id` がない patch でも、JSONL 行番号と tool call index fallback により通常履歴 Webview とファイル履歴 Webview のしおりが同期される
- しおり保存失敗時は、Webview の表示が最終的に extension 側の `bookmarkState` と一致する
- 公式削除後に不在が確定したセッションの拡張内しおりが削除される
- date guide 上にしおりマーカーが黄色丸として表示される
- date guide 上に user マーカーが青系丸として表示される
- date guide の現在位置リングが user / しおりマーカーに隠れない
- 巨大履歴で date guide が密集している箇所にマウスオーバーすると、密集時だけ拡大レンズが表示される
- 拡大レンズでは右側の元レール hover 位置に連動して tooltip が表示される
- 右側の元レールをクリックすると、拡大レンズ内で tooltip が出ている item へ移動する
- 拡大レンズ内へポインタを移しても tooltip が二重表示されない
- 拡大レンズ内で user だけが並ばず、通常 item / しおり / 現在位置も確認できる
- `chat.performanceMode = auto` で大きい履歴が `simplified` として表示される
- セッションビューのヘッダーにあるパフォーマンスモードボタンで、この画面だけ `auto` / `normal` / `simplified` を切り替えられる
- `simplified` では diff entry を開くまで重い diff 本文が描画されない
- 長い履歴のタブを切り替えて戻っても、`viewState`、`visibilitychange`、`pagehide` / `pageshow` のいずれからも旧 restore cover や hibernation が動かず、暫定的な最小幅でtoolbar compact判定や本文の重い後処理を行わない。非表示中に準備した全画面compositor layerで縮小・欠けを見せず、安定幅の確定時に解除する。同じviewportへ戻った場合は重いlayout後処理を省略する
- 自動更新オンの長い履歴を再表示するとき、viewport幅が安定する前にpending auto-refreshを配送せず、安定後に最新revisionの要求だけを1回処理する
- Webview の `ready` 時にも実際の可視性と新しい `viewState` revision を再通知し、受信準備前の通知が失われても同期を回復する。古い revision や非表示中の `viewLayoutReady` は待機を解除しない
- session-data request 中に届く自動更新は panel ごとの別キューへ集約し、state 参照を変更して初回モデル読込を中断しない。全 request 完了後に同じセッションの要求だけを現在 mode で再評価し、ready・focus・可視時の layout gate に従う。セッション切替・破棄・mode off ではキューを破棄する
- 自動更新オンの長い履歴で無変更の`sessionData`を受信しても、timeline DOMを空にせず既存card、page search、開閉状態を維持する。`follow`ではfull renderなしでも最新visual targetへ移動する
- Codex のみ有効 / Claude Code のみ有効 / 両方有効で履歴が正しく出る
- HistoryとPinnedの表示対象をそれぞれ `通常のみ` / `通常＋アーカイブ` / `アーカイブのみ` / `非表示のみ` / `すべて` に切り替えると、互いの状態を変えずactive / archivedと表示 / 非表示の組み合わせが正確に反映される
- Codex archive が利用できない場合は各ビューの表示対象が `通常のみ` / `非表示のみ` / `すべて` に縮退し、再び利用可能にしたときは各ビューに保存済みのpreferenceが復元される
- History / Pinned / Search で複数セッションを非表示 / 再表示でき、Undo 後に直前の状態へ戻る。非表示セッションはHistoryが`非表示のみ` / `すべて`のときだけSearchに出て、Search／Pinnedの双方で非表示表示と再表示操作が使える
- 非表示セッションも File AI Change History には表示される
- History Insights の表示対象5種類が History と同じ集合を集計し、`履歴にも適用` で同じ表示対象を History へ反映する
- 元データとメタデータ単体のエクスポートで、タグ、メモ、カスタムタイトル、非表示、ピン留め、ブックマークを確認する。履歴インポートと「今日へコピー」の旧コマンドは呼び出せず、Codex の直接削除対象は拒否される。
- Codex の右クリックから `Delete` を確認する。公式プロバイダーが対象を照合し、確認画面は必要な履歴を先に元データでエクスポートするよう案内する。Claude Code と Antigravity には削除メニューが表示されず、これらが混在する選択は共通コマンドでも拒否される。
- Codex / Claude Code のどちらか一方だけが有効な場合でも、表示中セッション右クリックに `他の AI へ引き継ぎ` 階層メニューが表示される
- `他の AI へ引き継ぎ` 配下で、Codex と Claude Code の両方が有効な Codex セッションには `Claude Code へ引き継ぐ` が表示され、Claude Code セッションや Claude Code 無効時の Codex セッションには表示されない
- `codexHistoryViewer.handoff.enabled = false` のとき、表示中セッション右クリックに `他の AI へ引き継ぎ` 階層メニューが表示されず、Control の `Delete Handoff Files` と Status の Handoff 件数 / 容量は表示される
- `引き継ぎファイルを作成` で `globalStorageUri/handoffs/<source>/.../handoff.md` が作成され、同じセッションでは同じファイルが使われる
- `引き継ぎファイルを作成` の完了通知から、生成済みファイルを開く、引き継ぎプロンプトをコピーする、または引用符や改行を付けず絶対OSパスだけをコピーできる
- 完了通知からのパスコピーに失敗しても生成済みHandoffファイルは残り、ローカライズ済みの失敗通知が表示される
- 既存 Handoff ファイルがある状態で `Claude Code へ引き継ぐ` または `引き継ぎファイルを作成` を実行すると、既存利用 / 再作成の確認が出る
- `引き継ぎプロンプトをクリップボードにコピー` は、既存 Handoff ファイルがある場合に確認なしで既存ファイル参照プロンプトをコピーする
- `引き継ぎファイルのパスをコピー` は、既存 Handoff ファイルを再利用し、存在しない場合は作成してから完全パスだけをクリップボードへコピーする
- Handoff ファイルがない状態で `引き継ぎプロンプトをクリップボードにコピー` を実行すると、Handoff ファイルを作成してからプロンプトをコピーし、作成したことも通知する。通知から Handoff ファイルを開ける
- Handoff ファイルがない状態で `引き継ぎファイルを開く` を実行すると、作成確認トーストが出て、承認時は作成後に開く
- Codex から Claude Code への Handoff では、Claude Code が localized prompt 付きで開く、または fallback 通知から Handoff ファイルを開く / プロンプトをコピーできる
- Claude CodeからCodexへの直接引き継ぎコマンドは提供しない。汎用の`引き継ぎプロンプトをクリップボードにコピー`を利用し、利用者がCodexの入力欄へ手動で貼り付ける
- Handoff prompt は `ui.language` に応じてローカライズされる
- `handoff.md` には `Source session file`、直近のユーザー依頼、末尾優先の transcript 抜粋、復元可能なファイル変更が含まれる
- `handoff.md` の本文ラベルは英語で、tool call / tool output 本文は含まれない
- `引き継ぎファイルを削除` 実行後、Status の Handoff 件数 / 容量が更新される
- `History` の日付 / プロジェクト / ソース / 表示対象 / タグ絞り込みが期待どおり動く
- `History` の表示モードを `日付別` / `セッション一覧` で切り替えられ、選択中セッションが可能な範囲で新しいツリー上へ追従する
- `History`のMore Actionsでは、開始日時／最終メッセージ日時の新しい順・古い順、名前の昇順・降順、ファイルサイズの大きい順・小さい順の8項目がフラット表示され、現在値には末尾の`✓`が表示される。表示単位、プロジェクト表示、プロジェクト範囲、ソース、セッションの表示対象、圧縮状態は1階層のサブメニューから選択できる。表示単位は`日付別`→`セッション一覧`、プロジェクト範囲は`現在のプロジェクトグループ`→`すべて`、圧縮状態は`圧縮・非圧縮の両方`→`圧縮のみ`→`非圧縮のみ`の固定順で、選択を変えても位置は変わらない。ファイルサイズ不明のセッションは方向にかかわらず末尾、プロジェクト別表示では表示対象セッションの合計サイズ順になる
- Date Basis と日付系 sort 軸が異なる場合、History / Pinned の session row は sort 軸の日時を表示し、tooltip は Date Basis 側の日時を補足する。`titleOnly` は Date Basis 側のみ、`compact` / `full` は両方の日時を表示する
- `History` の More Actions では、ソースが 1 種類だけ有効な場合にsource選択が表示されず、ソースが `Claude Code` の場合も表示対象groupは残って `通常のみ` / `非表示のみ` / `すべて` の3状態だけが選択できる
- `History`のプロジェクト表示を`一覧表示` / `プロジェクト別表示`で切り替えられ、対象範囲を`すべて` / `現在のプロジェクトグループ`で切り替えられる。Reload後も対象範囲のアイコン、More Actionsの現在値、実際の`ProjectSelection`が一致する
- `History` の `プロジェクト別表示` で、`セッション一覧` と `日付別` の階層がそれぞれ期待どおりになる
- `History`の絞り込み解除は、対象範囲以外が非絞り込みならdisabled表示になり、日付 / 明示project selection / ソース / 表示対象 / タグ / 圧縮状態を解除して、プロジェクト表示と対象範囲は解除しない。対象範囲がcurrent groupなら裏付けselectionも維持する
- `Pinned` のプロジェクト表示を `一覧表示` / `プロジェクト別表示` で切り替えられ、対象範囲を `すべて` / `現在のプロジェクトグループ` で切り替えられる。History のプロジェクト表示には影響しない
- `Pinned` の日付 / プロジェクト / ソース / 表示対象 / タグ絞り込みが期待どおり動き、History / Search 側の絞り込みに影響しない
- `Pinned` のソース切替を `all` / `codex` / `claude` で切り替えられ、History 側のソース切替に影響しない
- `Pinned` のソースが `claude` のときも表示対象切替は利用でき、`通常のみ` / `非表示のみ` / `すべて` の3状態だけを巡回する。source切替だけではarchive利用可能時の保存済みpreferenceを上書きせず、3状態UIから明示的に選択した場合だけ新しいpreferenceとして保存する
- `Pinned`のMore Actionsでは、ピン留め順／開始日時／最終メッセージ日時の新しい順・古い順、名前の昇順・降順、ファイルサイズの大きい順・小さい順の10項目がフラット表示され、現在値には末尾の`✓`が表示される。セッションの表示対象は1階層のサブメニューから選択できる。元ファイル欠損またはファイルサイズ不明の項目は方向にかかわらず末尾、プロジェクト別表示では表示対象セッションの合計サイズ順になる
- `Pinned` の toolbar には表示順切替 icon が表示されず、表示順の変更は More Actions に集約される
- `Pinned` のプロジェクト tooltip は、表示順に応じた代表日時を `ピン留め日時` / `セッション日時` として表示する
- History / Pinnedでファイルサイズ順を選択した場合、プロジェクトと関連グループのtooltipに並び替えで使用した合計ファイルサイズを表示する。表示対象にサイズ不明のセッションが1件でもあれば合計も不明として表示する
- `Pinned` の絞り込み解除は日付 / プロジェクト / ソース / 表示対象 / タグを解除し、プロジェクト表示、対象範囲、表示順は維持する
- `History` の再読み込み、`Pinned` の再読み込み、`Search` の `Rerun Search` が、それぞれセッションのエクスポートのすぐ左に表示される
- History / Pinned の右クリックから QuickPick 経由でカスタムタイトルを設定 / 消去でき、History / Pinned / セッション Webview タイトルへ反映される
- カスタムタイトルがあるセッションの詳細ツールチップにオリジナルタイトルが表示される
- 121 文字以上のカスタムタイトル入力ではエラーになり、保存されない
- History / Pinned のプロジェクトノード右クリックからプロジェクト別名を設定 / 消去でき、Project 見出し、session description、tooltip、filter 表示、Status、Search scope / session 表示へ反映される
- プロジェクト別名は検索 hit 対象には含まれず、既存検索結果 root の scope label は alias 変更だけでは書き換わらない
- CWD なしプロジェクトノードにはプロジェクト別名メニューが表示されず、direct / UI command でも active project 推定を行わない
- 121 文字以上のプロジェクト別名入力ではエラーになり、保存されない
- プロジェクト別名の設定 / 消去を `Undo Last Action` で戻せる
- History / Pinned のプロジェクトノード右クリックからプロジェクト関連付けを設定 / 解除でき、関連プロジェクトとしてまとめて表示される
- プロジェクト関連付けの設定 / 解除を `Undo Last Action` で戻せる
- 全体検索は History の表示対象範囲、タグ、Codex / Claude Code などの種類、アーカイブ対象、日付に沿って検索される
- 検索履歴候補は検索語だけを保存する。保存済み検索では「検索語のみ」と「検索語と絞り込み条件」をそれぞれ保存・再実行し、後者の日付・プロジェクト・source・表示対象・tag・圧縮状態がHistory/Searchへ再適用され、Pinnedは変化しないことを確認する。検索対象ロールや大文字小文字の扱いは現在設定を使い、項目選択は検索実行、ゴミ箱ボタンは個別削除として動く
- Webview 内検索の候補 dropdown は、非空入力で一致する候補が無くなった場合に閉じ、「検索履歴はありません」を検索結果へ重ねない
- Search が空の状態で History 側の絞り込みを変更しても Search 結果が復活せず、既存の Search 結果がある場合だけ実効値変更時に再検索される
- `preview.tooltipMode` を `full` / `compact` / `titleOnly` で切り替えると、ツリー項目ツールチップの表示量が変わる
- `sessionRow.showTimestamp` / `sessionRow.showProject` のON / OFF全4組み合わせで、History / Pinned / Searchのセッション親行だけが期待どおり変わる。両方OFFでもタイトルとSearch hit件数は残り、Search hit行、missing pin、Project / date / group nodeは変わらない
- Project表示OFFでもAgent情報、Archived、Hidden、タグは既存順で残る。Project表示ONでは`groupOnly`、`relocate`、`relocate`から`groupOnly`へ連鎖する関連付けを含め、従来の関連付け後alias / display CWDが表示される
- 日時またはProject表示をOFFにしても、`full` / `compact` tooltipのmetadataと`titleOnly` tooltipには完全な日時とProject情報が残る。設定変更は現在のSearch結果を消去・再検索せず、履歴cache / Search indexを再作成しない
- `full` / `compact` のツールチップでは、カスタムタイトルがなくても履歴ペイン表示と同じタイトルが表示される
- History / Pinned / Search のセッション親行では、`full` のときだけツールチップ末尾に空ラベルの command link が含まれ、対象行からツールチップ内へポインターを移しても閉じない。新しい link label は表示せず、既存のプレビュー本文も省略しない。内部 command は対象セッションの Codex History Viewer セッションビューを開き、Codex / Claude Code の再開処理は実行しない
- `compact` / `titleOnly` と Search の個別 hit tooltip にはセッションビューリンクが追加されず、外部由来の本文、タイトル、alias、タグ、note、検索 snippet に Markdown link 構文が含まれても別の command link を生成しない
- 履歴の自動更新設定が有効なとき、履歴ファイル作成 / 変更 / 削除で History が自動更新される
- 履歴の自動更新設定が有効なとき、セッションビューのヘッダーに自動更新ボタンが表示される
- 新規セッションタブ、または再利用タブで別セッションへ切り替えたタブは、自動更新が `off` で始まる
- 同じセッションの既存タブを再表示した場合、自動更新モードが維持される
- セッションタブの自動更新ボタンで `off` / `preserve` / `follow` が循環し、ボタン色と tooltip が切り替わる
- 自動更新オンのセッションタブが開いているとき、History view が非表示でも対象タブが自動更新される
- 自動更新オンのセッションタブが裏タブでも、VS Code ウィンドウがフォーカス中なら更新される
- History view が非表示かつ自動更新オンのセッションタブが開いていないとき、自動更新は保留される
- VS Code ウィンドウが非フォーカスのとき、既定ではフォーカス復帰時に保留した自動更新をまとめて反映する。追加設定が有効なら、対象の履歴一覧と自動更新オンのセッションタブが非フォーカス中にも更新される
- 非フォーカス中の更新が無効なとき、フォーカス喪失後に履歴更新が完了しても、準備済みの裏タブはフォーカス復帰時に保留を解消し、次のファイル変更やタブ表示を待たない。可視タブのレイアウト未確定、準備前、モードオフ、破棄済みのタブへの配信制限は維持する
- open auto-refresh target の mtime が固定されたまま size が増減した場合も polling で変更を検知し、対象セッションを既存 debounce / min interval の範囲で更新する
- watcher重複通知、フォーカス復帰、live expiry再評価で最終表示モデルが変化しなかった場合、fingerprint一致によりWebviewのtimeline全件再描画を行わない。同じ件数の本文変更、running状態、annotation、bookmark、表示設定の変更は一致扱いにせず反映する
- live mode の active Codex session は、有効 JSONL record が進行し、末尾 record timestamp が30分以内なら mtime が30分以上固定されても running を維持する。末尾 record の timestamp が欠損または不正な場合だけ進行の観測時刻を使い、size だけ増えた不完全な末尾行や mtime だけの touch では activity 期限を延長しない。readyかつ自動更新オンの裏タブはbackground refreshでもrunningを維持し、タブ復帰時に可視性だけを理由として消さない
- 初回または reset 後の最新有効 top-level timestamp が古い、または未来の場合は recent mtime へ逃がさず running にしない。append の末尾 timestamp は未来なら観測時刻までに clamp し、古い場合は非フォーカス復帰時の現在時刻へ切り上げない。timestamp が一件もない旧形式だけ初回の recent mtime を fallback にできる
- terminal event は activity より優先され、`task_complete`、中断、rollback 後の turn を running に戻さない。terminal event のない未完了 turn は最終 activity から30分を超える one-shot 再評価で running から incomplete へ戻る。session-data delivery 失敗で state revision だけが進んだ場合も、同一 path / session の旧 expiry は空振りせず最新 state の再読込を一回だけ要求する
- truncate、同一行 signature の rewrite、session ID の変化では前 file instance の process-local activity を引き継がず、並行する古い再読込結果も新しい observation を巻き戻さない
- 起動直後の初回履歴ロード中、History に読み込み中ノードが表示され、ロード完了後に実データまたは空状態案内へ切り替わる
- 起動直後の初回履歴ロード中、Pinned に読み込み中ノードが表示され、ロード完了後に実データ、欠損ピン、またはドロップ案内へ切り替わる
- 履歴が 0 件の場合、History に履歴保存先確認・再読み込み・Claude Code 有効化に関する案内ノードが表示される
- 履歴絞り込みで一致件数が 0 件になった場合、History に絞り込み変更 / 解除を促す案内ノードが表示される
- `preserve` ではスクロール位置、選択メッセージ、詳細表示、開いているカード、開いている diff、検索サイドバー状態が維持される
- `follow` では UI 状態を維持しつつ、`liveRunningTurnId` / `latestTurnId` がある場合はその turn 内の live running marker、completed end marker、最後の意味ある表示カードの順に移動する。末尾が patch group の場合は同じ turn 内の直前の非 patch group カードへ移動する。手動で折りたたまれた completed turn は勝手に展開せず、collapsed summary marker へ fallback する
- 自動更新で Search 結果が勝手にクリアされない
- `Show details` を ON/OFF しても、切り替え前に見ていたカードまたは次の表示カードへスクロールが復元される
- 詳細 OFF の大型セッションで tool 詳細、patch diff 行、画像 data URI が初回描画時にまとめて読み込まれず、詳細表示・diff 展開・画像表示時に必要分が読み込まれる
- 再利用タブで別セッションへ切り替えたとき、検索状態、画像プレビュー、画像データキャッシュ、画像保存先 CWD、patch entry 詳細の pending 要求が前セッションから残らない
- `Search` の view title action に `Search...`、`Clear Results`、保存済み検索実行、現在検索保存、`Rerun Search`、エクスポート、Undo が表示され、`Rerun Search` はエクスポートのすぐ左に配置される。タグ / ソース / 表示対象 / 日付 / プロジェクトの絞り込み操作や保存済み検索削除は表示されない
- `Search` が History 側の絞り込み条件を検索対象範囲として使い、Pinned 側の独立した絞り込み条件には追従しない。Search が空のときは History 側の絞り込み変更だけで結果を生成しない
- `settings.json` で `preview.maxMessages` / `search.maxResults` に範囲外の値を入れても、設定読み取り時に許容範囲へ丸められる
- `Search` のロール設定、保存済み検索、再検索が動き、保存済み検索は選択で実行、ゴミ箱ボタンで個別削除できる
- `search.indexToolContent` を `conversationOnly` / `toolCalls` / `toolCallsAndOutputs` で切り替えると、検索インデックスに入るツール情報の範囲が変わる
- `toolCalls` / `toolCallsAndOutputs` で Codex の `custom_tool_call` の tool 名、command、対象ファイルパスが検索にヒットする
- `conversationOnly` では Codex の `custom_tool_call` の tool 名、command、対象ファイルパスが検索にヒットしない
- Codex の `custom_tool_call` に patch / diff 本文が含まれる場合、対象ファイルパスは検索にヒットし、diff 本文の具体行は検索にヒットしない
- `toolCallsAndOutputs` でも Codex の `custom_tool_call_output` の stdout / stderr 全文や diff 本文は検索インデックスへ入らない
- Codex の配列tool output内`input_image`と`image_generation_call.result`が通常の添付画像と同じUIで表示され、初期Webview model、Search、MarkdownへBase64/data URIが露出しない
- Codex の`local_shell_call` / `web_search_call` / `image_generation_call`がChat、Search、Markdownでtoolとして認識され、shellの`env` / `user`はどの派生表示にも出ない
- `search.indexToolContent` 変更時に検索インデックス再作成の通知が出て、`Rebuild Search Index` で検索インデックスだけ再作成できる
- `Rebuild Cache` 実行前に確認が出て、履歴キャッシュ、検索インデックス、Session Analysis Index が同じ履歴集合から順番に再作成される。開始時snapshotが完了時にもcurrentであり、再作成全体が成功した場合だけ、開いている History Insights と Branch Navigation へ再作成結果が反映される
- 破損した `cache.v9.json` がある状態で起動 / refresh すると、parse error として削除され、履歴キャッシュが再生成される
- 認識済み形式の `search-index.v3.jsonl` にUTF-8復号可能なJSON構文破損、または必須レコード欠落によるEOFがある状態で検索すると、`parseError` として削除され、検索インデックスが再構築される。未知形式・不正schema・不正UTF-8（文字途中の切断を含む）・I/O・資源エラーは破損削除しない。最終改行がないだけでは破損としない
- 公式の `Delete` で旧退避フォルダーにファイルを作成せず、履歴削除の Undo を登録しないことを確認する
- `Delete` 後に該当セッションパネルが閉じ、存在しないセッションを開こうとしてもゴーストパネルが残らない
- Undo 付き通知のボタンと Undo 完了メッセージが `ui.language` に応じて表示される
- 設定の `旧データを削除する` で対象だけが削除され、現行キャッシュ、SQLite と WAL/SHM、引き継ぎデータが保持される。対象がなくなると操作が非表示になり、Status の退避ファイル数が更新される
- Control ビューと Command Palette に `Debug Info (Copy)` が出ない
- `debug.logging.enabled` を `true` にすると OutputChannel に履歴 refresh / 検索インデックスの診断ログが出る
- 診断ログにセッションパス、セッションID、メッセージ本文が含まれない
- Status の容量表示と件数表示が更新される
- Status の最下部に拡張機能バージョンが表示される
- Codex と Claude Code の元データのエクスポートと、設定専用バックアップのエクスポート・インポートを確認する
- Markdown transcript にローカルパスが含まれるため、共有前確認が必要なことを案内できている
- `history.dateBasis` を `started` / `lastActivity` で切り替えると履歴ツリーの日付グループが正しく変わる
- `chat.openPosition = top` のとき、移動先指定のないセッションタイムライン表示が先頭から開く
- `chat.openPosition = lastMessage` のとき、同じセッションを開き直すと最後に見ていたメッセージ付近へ戻る
- `chat.openPosition = latest` のとき、移動先指定のないセッションタイムライン表示が最新の描画済み visual target から開く。折りたたみ中の turn は勝手に展開されない
- 保存位置がない場合、または保存位置が現在の詳細表示設定で表示される先頭メッセージの場合は、タグ / メモカードが見えるスクロール最上部から開く
- `chat.openPosition = lastMessage` で tool / usage / diff など本文メッセージが画面内にない位置を最後に見ていた位置として保存した場合、開き直し時は直前の描画済み本文メッセージ付近、直前がなければ先頭へ戻る
- `chat.openPosition = lastMessage` で保存済みの本文メッセージが現在の表示条件で描画されない場合、直前の描画済み本文メッセージへ戻り、直前がなければ先頭から開く
- ツリー選択で同じセッションの `session` タブが開いている場合、そのタブがアクティブになり、`reusable` タブは差し替わらない
- ツリーの selection event と TreeItem command が同じセッションを重複要求し、ファイル確認がどちらの順で完了しても、既存 `session` タブだけがアクティブになり、別セッションの `reusable` タブは変更されない
- Codex / Claude Code が混在する履歴で Ctrl / Cmd による3件以上の追加選択と Shift による連続範囲選択が維持され、選択変更からarchive menu用context keyを更新しない
- Codex / Claude Codeまたはactive / archivedの混在選択中にCodex行からArchive / Restoreを実行しても、対象外通知で終了して1件も移動しない
- ツリー選択で同じセッションの `reusable` タブだけが開いている場合、そのタブがアクティブになる
- 専用タブ表示中に、既に選択されている履歴行を再クリックしても、同じセッションの既存タブがアクティブになる
- メニューからセッションを開くと、未オープンのセッションは `session` タブとして開く
- メニューからセッションを開くと、同じセッションの `session` / `reusable` タブが既にあれば既存タブがアクティブになる
- `reusable` タブに表示中のセッションをメニューから開いた後、別履歴をツリー選択すると新しい `reusable` タブが使われ、昇格済みタブは差し替わらない
- `session` タブとして開いたセッションをツリー選択しても、`reusable` タブへ降格しない
- セッションタイムライン表示で `toolDisplayMode` を `detailsOnly` / `compactCards` で切り替えるとツール行の表示が変わる
- `userLongMessageFolding` / `assistantLongMessageFolding` が `off` / `manual` / `auto` / `always` で期待どおり動作する。`manual` は初期状態で展開し、同一セッションの再描画や他方の設定変更で手動の折りたたみを保持する
- しおりから移動しても閉じた本文を維持する。セッション内検索と履歴検索では、読める一致を選んだときは閉じたまま、隠れた一致を選んだときは対象の本文を展開する
- `Show details` ON 時は長文メッセージが常に全文表示になる
- `Show details` OFF 時は usage 行が表示されない
- `Show details` ON 時は Codex / Claude Code の assistant 応答後に usage 行が表示され、クリックで詳細が展開 / 折りたたみされる
- Codex の usage 行には取得できる場合、model / effort / in-out token / cached input / reasoning / cumulative / context window / rate limit が表示される
- Codexの完了済み`request_user_input_async`は、Session Viewer、Search、Markdown transcript、Resume、Handoff、Session Analysisでassistant messageとして1回だけ扱われ、開始event、制御call、対応outputは表示・索引化・tool集計されない
- 同じ応答のdurable `token_usage_record`と旧`token_count`が併存しても1件だけ加算され、旧recordだけの履歴、重複`response_id`、`compacted.latest_token_usage_record`だけの累積fallbackもそれぞれ正しく処理される
- Codexの`cache_write_input_tokens`は既存のcache作成tokenへ反映され、同値の`cache_creation_input_tokens`と併存しても二重加算されない。不一致または不正値は0へ変換せず部分解析として隔離される
- `realtime_item`、`new_context`、`context_compacted`、`ContextCompaction`は通常message、Search、tool・message統計へ漏れず、正しいJSON recordは破損行として数えられない
- Claude Code の usage 行には取得できる場合、model / in-out token / cache read-write / service tier / speed が表示される
- `Show details` ON 時は、取得できる場合に environment 行として CWD / Git branch / Git commit / dirty 状態が表示される
- `Show details` ON 時は、tool カードに取得できる場合の status / exit code / duration / interruption / error が表示される
- Codex turn があるセッションで、start marker が turn 開始位置、end marker が turn 最終 item の直後に表示される
- turn 表示は `ターン N` を使い、message / card index の `#N` と混同しない。狭い viewport でも `ターン N` が 2 行に割れない
- turn marker / `live` mode の running chip の tooltip / aria-label で full `turn_id` を確認できる
- turn end marker に item 数、tool 数、変更数、入力 / 出力 / 合計 token が表示される
- completed turn の end marker に所要時間が表示され、`startedAtIso` / `completedAtIso` が欠ける場合や負の差分になる場合は省略される
- start marker には activity / status dot が出ず、静的な開始境界として読める
- completed turn の toggle で本文 row と通常 end marker が折りたたまれ、collapsed summary marker に `開始` / `終了`、開始時刻、終了時刻、所要時間、counts / token summary が残る
- collapsed summary marker は狭い viewport でも `ターン N`、toggle、`開始` / `終了` badge を 1 行で維持し、件数や token summary などの補助情報を先に ellipsis または非表示にする。横スクロール、本文への重なり、隣接 marker との衝突が起きない
- bookmark / restore / patch navigation / page search など中身を見る jump では、折りたたみ中の対象 turn が展開されてから scroll / focus される。`follow`、`chat.openPosition=latest`、ヘッダー末尾ボタンは手動で折りたたまれた turn を勝手に展開しない
- collapsed summary marker を viewport 上端付近で見ている状態で `Show details` ON/OFF や Webview 内検索 close を行っても、隣接する本文 row や遠い visible row へジャンプせず、同じ marker 付近へ戻る
- Webview 内検索で query が残っている状態、入力 debounce、role filter 変更、deferred patch refresh などにより turn / patch group の一時展開が発生しても、検索結果への明示移動がない場合は現在見ている card / marker の位置が維持される
- Webview 内検索の検索結果クリック、前へ / 次へで一時展開が必要な場合は、位置維持ではなく展開後に再計算した hit への scroll / focus が優先される
- 検索結果ツリーなどから `preferredMessageIndex` 付きで Webview 内検索を開き、一時展開が必要になった場合でも、展開後の再検索で目的の検索結果が active になり、先頭 hit へ戻らない
- Webview 内検索の role filter や大文字小文字条件を切り替えた後、検索結果が残る場合は現在 active result または viewport 近傍に留まり、常に 0 番へ戻らない
- session reload / detail toggle / path mode toggle / message folding / patch detail lazy-load などで描画内容が変わった後、Webview 内検索の古い pending intent が新しい結果集合へ誤適用されない
- `task_started` なしの `task_complete` / `turn_aborted` / `thread_rolled_back` が来ても、item を持たない幽霊 turn marker が表示されず、`latestTurnId` が実在しない turn に奪われない
- itemless turn が前に存在しても、後続 item-backed turn の `sequenceNumber` が再採番されず、同じ `turnId` が同じ `ターン N` のまま維持される
- turn_id なしの重複 `task_complete` 後の trailing `token_count` は直前 completed turn に帰属し、explicit unknown `task_complete` 後の trailing `token_count` は古い completed turn に誤帰属しない
- terminal 済み turn に古い timestamp、同一 timestamp、または timestamp 欠落の `task_started` が後続しても、completed / interrupted / rolledBack が `incomplete` へ巻き戻らない
- turn_id なしの `task_started` 後、次の turn_id なし item が前 turn に混ざらず、非 active の environment-only turn が start / end marker だけの空 turn として表示されない。live 観測中の active turn は environment だけを持つ段階でも running 表示から落ちない
- `A, B, A` のように同じ `turnId` が非連続に描画されても安定した run key により DOM id / `aria-controls` が衝突せず、collapse / expand が例外なく動く
- live running 中だけ running anchored chip が表示され、完了 / 中断 / rollback / stale 化後には消える
- running chip の `実行中` は `開始` / `完了` と同系統の pill として表示され、`経過 N` は `最終活動 ...` と同じ muted meta text 系の見た目になる
- running chip の経過時間は `startedAtIso` からの差分として 1 秒程度で更新され、1時間以上でも秒まで表示される。最終活動時刻は `updatedAtIso` が変わらない限り進まない
- running chip の `startedAtIso` が未来時刻で一時的に `経過` を表示できない場合でも、timer が停止せず、時計が追いついた後に reload なしで `経過` が表示される
- running chip の経過時間更新で timeline 全体の再描画、scroll 位置の変化、anchored / fallback 判定のちらつきが起きない
- `live` mode の running anchored chip は最後の意味ある表示カードの直後に、turn rail 基準の独立 anchored row として左寄せ表示され、card 内部や sticky user header 内に入らない
- running turn の最後の表示カードが user card / 通常 card / patch group のいずれでも、running chip はそのカード内部ではなく turnBlock 直下の anchored row に表示される
- anchored chip が viewport 外に流れた場合だけ左下 fallback sticky が表示され、クリック / Enter / Space で running turn へ移動できる
- fallback sticky 表示中も timeline 末尾の card / end marker、page search、toast、sticky user header の操作を阻害しない
- fallback sticky が本文カードの下に潜らず、dot だけの表示にならず、`ターン N` / `実行中` / `経過` / `最終活動` の主要情報が確認できる。中身の font size / pill / meta text は Webview 内 marker と同一で、外側の座布団 surface だけが本文上での読みやすさを補っている。座布団は内側 marker より縦方向に余裕があり、border が `ターン N` / `実行中` pill / meta text に密着して細い枠に見えない
- turn marker の collapse toggle は turn rail 上または rail-control lane に表示され、`ターン N` の開始位置に不要なインデントを作らず、クリック / focus ring も崩れない。running dot は start marker ではなく running anchored / fallback marker 側に表示される
- running chip の文字が省略される場合は ellipsis が出て、tooltip / title で full `turn_id`、経過時間、最終活動時刻を含む全文を確認できる
- 狭幅で turn marker counts が視覚的に非表示になっても、marker の tooltip / aria-label で件数と token 補足を確認できる
- running chip の elapsed 表示値が変わらない tick では、tooltip / aria-label が毎秒更新されない
- running marker の activity cue dot は live running 中だけ表示され、開始 / 完了 / 中断 / rollback / stale 化後には消える
- running marker dot の pulse は marker サイズや周辺 layout を変えない
- anchored row では turn rail 側の左端、左下 fallback sticky では marker 先頭に running marker dot が同じ見た目で表示され、marker 行の高さや `ターン N` の開始位置を変えない
- `updatedAtIso` / `lastItemIndex` / `itemCount` 変化時だけ update flash が 1 回出て、初回描画、scroll、resize、anchored / fallback の表示切り替えだけでは出ない
- `updatedAtIso` / `lastItemIndex` / `itemCount` 変化時だけ border glint が 1 回出て、枠全体が常時回転して見えない
- `prefers-reduced-motion: reduce` では running chip の pulse / flash / border glint と running marker dot pulse が止まり、静的な running 表示として読める
- 次の user card の上端が sticky 表示領域に到達した時点で、sticky user header が次の user に切り替わる
- セッションビューのスクロールバーが固定ヘッダーの横ではなく、ヘッダー下のスクロール領域から始まる
- Codex / Claude Code の画像付きセッションで、対応画像がサムネイル表示される
- Claude Code の PDF document が document card として表示され、本文に混ざらない
- Claude Code の text document が text document card として表示され、preview action icon から card 内 full-width preview を開閉できる
- Claude Code の `<ide_opened_file>` / `<ide_selection>` が raw tag ではなく file reference / selection reference card として表示される
- Claude Code 公式形式の `ide_opened_file` で拡張子なしファイルが file reference card として表示され、Open できる
- Codex の旧 `# Files mentioned by the user:` と現行 `# Files pasted by the user:` blockが本文に残らず、PDF / txt / xlsx / docxなどがfile reference cardとして表示される。pasted labelはJSON decodeされ、label内に`: `があってもpathを正しく分離する
- Codex の旧mentioned／現行pasted blockがIDE context後ろにある場合や両形式が同じmessageに連続する場合も、HTML / log / JSONなどが出現順のfile reference cardとして表示される
- Codex の `## My request for Codex:` / `## My request:` ヘッダー自体は本文に残らず、最後のheader以降の依頼本文が表示される
- Codexのpasted request固定文を含む実ログは、Chat modelの`text` / `requestText`を空にし、固定文と空のrequest headerを表示せず、file reference cardだけのuser messageになる。履歴preview、Search、Markdown、Resume、Handoffにもraw protocolを残さず、履歴previewはfile reference summaryを表示する。固定文の綴りや位置が異なる場合は元本文を保持する
- 不正なpasted label、相対path、制御文字、上限超過、空blockを含む場合は、一部のattachmentだけを採用せずraw本文を保持する
- 2.12.0以前または内部version 16までのRCで作成した履歴要約／検索cacheが存在し、対象JSONLのmtimeとsizeが変わっていない場合も、内部version不一致により現行Codex／Claude pasted形式、本文保持専用照合、Claude cross-session受信のrole補正で一度再解析される
- Claude pasted / truncated textが検証済みprompt-historyと一致する場合はdocument cardになり、Chat、preview、Search、Markdown、Resume、Handoffで展開済み本文やplaceholderが重複しない。補助情報不一致、cache不正、曖昧境界ではprimary本文が残る
- 同じClaude pasted / truncated resolverをSession Analysisのraw graph照合にも使い、Chat modelとのfingerprint不一致や`unmatchedClaudeRecords`を発生させない。Claude parser version 9以前の既存entryはversion 10で再解析する
- pasted card内の`[Request interrupted by user]`、`<local-command-stdout>`、`<bash-stdout>`を外側control recordと誤認せず、Chat / Search / preview / Resume / Handoff / Session Analysis / File AI Change Historyで同じrecordを通常user messageとして扱う
- Claude Code 2.1.248の直接peer受信とcoordinator `peer-send-message`受信は、通常user bubbleやtask notification cardではなく青系の専用cross-session cardになる。Searchではassistant由来として同じmessage indexへ移動でき、session preview、Resume、Handoff、Session Analysisのhuman countには混入しない
- `origin.body`とwrapper本文が不一致、閉じtag欠落、上限超過などのmalformed peer recordは本文を表示せず、通常user messageへも戻さない。`isMeta` / origin根拠のない通常user本文内の`<cross-session-message>`は従来どおり本文として残る
- Claude `[Image #N]`は`imagePasteIds`とstructured imageが一致する場合だけ1枚のimage cardになり、根拠のない同名literalは本文に残る
- 別driveを指すClaude scratchpad相対linkは現在の`Temp/claude`配下の実在通常fileだけを開き、Temp外、directory、symlink、missing fileは補完しない
- document / file reference card では path / MIME type / byte size が本文上に常時表示されず、tooltip で確認できる
- Codex `Files mentioned` の `.js` / `.ts` など code 系ファイル参照と `.png` / `.jpg` など image 系ファイル参照で、badge text が generic `File` ではなく `Code` / `Image` として表示される
- 本文が空で添付だけの user message が、詳細 OFF でも表示される
- 画像のみ / document のみ / file reference のみ / mixed attachments の message で表示順とレイアウトが崩れない
- synthetic mixed content で `document -> image -> file reference` の順に現れる場合、抽出結果と Webview 表示が同じ順序になる
- Claude Code の task notification / invoke / IDE reference が同一 text item に混在する場合、抽出結果と Webview 表示が元テキストの出現順を保つ
- Claude Code の `<task-notification>` が task notification card になり、`summary`、`result`、`usage` が表示され、raw tag が本文に残らない
- Claude Code の assistant `<invoke>` が tool invocation card になり、tool 名、description、parameter を確認できる
- fenced code、inline code、blockquote 内に引用された `<task-notification>` / `<invoke>` はカード化されず、本文として残る
- `queue-operation` と来歴不明の `queued_command` に含まれる task notification はカード化されない。検証済み来歴を持つ配信済み queued 内部通知だけが Webview に一度表示され、保存された worktree 等を詳細で確認できる。queued 通知の search / Markdown / Resume / Handoff への出力は追加しない
- task notification の `taskId` / `toolUseId` / `outputFile` / `systemPreamble` / `note` / `rawStatus`、invoke の `harnessPreamble` が Webview model に含まれない
- `<result>` 内の `<status>` / `<usage>` 風 text や `</task-notification>` literal で、壊れた task notification card や本文欠落が起きない
- close 欠落 / sparse close の `<invoke` / `<task-notification>` が大量にある synthetic message でも、structured attachment 抽出時間が二乗に伸びない
- malformed attachment が notification / invoke の前に混在する synthetic message でも、page search の一時展開で該当 attachment details が開く
- sessionData reload、session scoped reset、page search reset の直前に deferred render が予約されていても、reload 後に古い scroll restore が適用されない
- `usage.subagent_tokens` は task notification card の meta 表示だけに使われ、turn / session token aggregation には混入しない
- `<image></image>` だけが残るセッションで、プレースホルダー文字列が本文に残らず、表示不能状態の画像カードが出る
- `images.enabled = false` のとき、画像は読み込まれず表示不能状態になる
- `images.enabled = false` または Search / Markdown / Resume / Handoff 用抽出でも、画像 payload を読み込まずに MIME type / 推定 label metadata が残る
- `images.maxSizeMB` を超える画像は読み込まれず、サイズ超過として表示される
- `localimage` / `imageassetpointer` を含む synthetic content で、main path と patch detail path の messageIndex がズレない
- MIME type 欠落の Claude Code base64 document が、document と image の二重 attachment として抽出されない
- `images.thumbnailSize` を `small` / `medium` / `large` で切り替えると本文内サムネイルサイズが変わる
- 画像サムネイルをクリックするとプレビューモーダルが開く
- 画像が 1 枚だけのときも、プレビューモーダル上部にサムネイルが表示される
- 複数画像のプレビューで、サムネイルクリック、前後ボタン、左右キーによる切り替えができる
- 複数画像のプレビューで、先頭 / 末尾を超えて移動しても反対側へループしない
- 画像が多いとき、プレビューモーダル上部のサムネイル列を横スクロールできる
- プレビューモーダルで fit / 原寸表示を切り替えられる
- プレビューモーダルで表示中の画像を保存できる
- embedded document の Save As が Webview から実行できる
- stale / missing `fsPath` の `saveImage` / `saveAttachment` request で、別セッションの payload が保存されない
- file reference の Open が VS Code API 経由で実行され、shell command を使わない
- 検索で添付ファイル名 / path / MIME type / file kind に hit する
- PDF / Office / binary / base64 document の本文や、Codex file reference の参照先ファイル本文が検索に入らない
- Markdown transcript に attachment summary が出て、raw IDE tagや`Files mentioned`／`Files pasted` blockが出ない
- Resume / Handoff のcontextにraw tagや`Files mentioned`／`Files pasted` blockが重複せず、バイナリ添付が再添付されない
- プレビューモーダルを開いたまま別セッションを開くと、モーダルが閉じる
- 旧 `patch_apply_end` または新 `item_completed` / `FileChange` を含むセッションで差分カードが表示される（`Show details` OFF でも出る）
- patch group collapsed 表示では先頭 3 file rows と `あと N 個のファイルを表示` が表示され、show more 後も件数と file row が正しい
- patch group に `レビューする` 文言が表示されず、まとめて開く操作は `全差分を開く` として表示される
- `全差分を開く` を押すと、対象 patch group card だけが全幅になり、全 file row と全 patch detail が同じ card 内で開く。オーバーレイ、別タブ、別パネルは開かない
- all-diff mode 中の表示は `全差分を閉じる` に切り替わり、もう一度押すと全 patch detail が閉じ、compact summary と all-diff mode 開始前の card 幅状態に戻る
- all-diff mode 解除後も、file row のクリックで対象 file の patch detail だけを展開し、focus / scroll できる
- 差分カードの折りたたみ展開、hunk ごとの折り返し切り替え、行ジャンプが動く
- 追加した言語の対象拡張子と代表ファイル名を持つ差分カードで、行内のシンタックスハイライトが表示される。曖昧な`.conf` / `.cls`はプレーンテキスト表示を維持する
- ファイル履歴 Webviewでも同じ対象パスのdiff cardにシンタックスハイライトが表示され、大きすぎるdiffやShiki失敗時は本文を失わずプレーンテキスト表示される
- tool Outputに`# Title`、Python / YAML / TOMLの`#`コメントが含まれてもbashラベルやシェル配色にならず、tool Argumentsの明示`json`は色分けされる
- Session差分のパスから言語を推定できない場合は行内容から言語を推測せず、プレーンテキスト表示を維持する
- diff カードの上下ナビゲーションで前後の diff へ移動できる
- 各カードの最大幅展開ボタンで対象カードだけが広がり、再クリックで通常幅に戻る
- 差分ハイライトが VS Code テーマに追従する
- 検索サイドバーがツールバー右端ボタンおよび `Ctrl+F` / `Cmd+F` で開閉する
- 検索サイドバーの幅をドラッグで変更でき、再表示後も保持される
- Webview 内検索の文字入力では連続入力中に検索が連発せず、短い待ち時間の後に最新 query で検索される
- Webview 内検索で query を空にすると、待ち時間なしで highlight と検索結果 status が消える
- Webview 内検索で Enter / 前へ / 次へを押すと、待ち時間なしで現在 query の結果へ移動できる
- Sessionとファイル履歴のShiki色分け領域で、`foo = bar`、`def main`などtoken境界をまたぐ語句が一件として検索され、snippetに前後文脈が残る。改行をまたぐ正規表現、CRLF、改行だけの一致も件数、前後移動、検索解除を壊さない
- SessionのShikiコードブロックでは、元コードの空行が先頭・途中・末尾・連続のいずれでも1行ずつ表示され、コピー結果とWebview内検索の文字列・offsetには視覚用の空白が混入しない
- attachment card の Result / Parameter details を開閉した直後、Webview 内検索の件数、highlight、active result が古い DOM のまま残らない
- ファイル履歴 Webview の Webview 内検索で debounce pending 中に Enter / 前へ / 次へを押しても、検索 refresh が二重実行されない
- ファイル履歴 Webview の検索結果には常に所属 card の mixed timeline 番号 `#N` が表示され、View 内の `#N` と一致する
- ファイル履歴 Webview の diff 本文 hit では `#N` に加えて `変更前 L...` / `変更後 L...` 相当の行番号 badge が表示され、hit した左右の diff block に応じて変更前 / 変更後を示す
- ファイル履歴 Webview の検索パネルが狭い場合、diff 行番号 badge は `L...` の compact 表示へ切り替わり、badge の余白が潰れず、tooltip / aria-label では変更前 / 変更後を確認できる
- ファイル履歴 Webview の検索パネルが 341px 以上でも full label では窮屈な幅の場合、flex wrap 後の overflow 検出に依存せず CSS container query で compact 表示へ切り替わる
- ファイル履歴 Webview の title / source / file path hit では `#N` だけが表示され、diff 行番号 badge は表示されない
- ファイル履歴 Webview の source toggle 後も検索結果 badge の `#N` は維持され、検索中の `続きを読み込む` 後は検索結果 badge と件数が同じ mixed timeline 基準で再計算される
- ファイル履歴 Webview の mixed timeline 番号参照は `model` message 受信時に作る `card.id` Map を使い、render / date guide / source toggle 復元で可視 card ごとの線形探索を繰り返さない
- ファイル履歴 Webview の `resetUi` 後から次の `model` message までに i18n などの render が挟まっても、既存 `model` の `#N` は mixed timeline Map の番号を維持する
- ファイル履歴 Webview の検索結果 occurrence は `cardId -> count` Map で生成され、大量 hit でも hit ごとに全 results を走査しない
- ファイル履歴 Webview の load more で hidden source の card だけが追加された場合、visible card が増えたように誤解させる toast を出さず、非表示中 source 用 toast または続き案内付きの非表示中 source 用 toast を出す
- Webview 内検索の幅をドラッグで狭めた状態でウィンドウ幅を 860px 以下に縮めても、検索パネルが現在幅より広がらず、リサイズハンドルで幅を変更できる
- 極端に狭い viewport でも検索パネルが画面外にはみ出さず、検索 input / close button を操作できる
- 未入力・一致なし時ともにカウントが `0/0` と表示される
- セッションビューのヘッダーにある先頭・末尾ボタンで、実際に表示されている最初 / 最後の visual target へスクロールできる。先頭ボタンは上端余白を残して先頭 user card の sticky user header が不要に表示されない。末尾ボタンは折りたたみ中の turn を勝手に展開しない
- 自動更新 `follow` で最新 turn の最後が patch group のとき、同じ turn 内の直前の非 patch group カードへ追従し、セッションタイムライン末尾ボタンでは最後の描画済み diff / patch group card へ移動できる。live running marker / completed end marker が表示されている場合は、`follow` もそれらを優先できる
- 末尾スクロール / `follow` 後も最後の card / marker が Webview 下端に貼り付かず、通常 card / diff card と running / completed / collapsed marker のそれぞれで小さな下端余白が残る
- 自動更新 `follow` が pending のカードアンカー復元や reload 後のレイアウト更新に上書きされず、追従後の位置が最後に見ていた位置として保存される
- `Show details` OFF のとき、描画されていない詳細カードへ先頭 / 末尾スクロールしない
- assistant message 内の `::code-comment{...}` が raw directive ではなくレビューコメントカードとして表示される
- 複数の `::code-comment{...}` が出現順に複数カードとして表示される
- comma 区切り、複数行、未知 segment を含む `::code-comment{...}` でも、既知キーから `file` / `title` / `body` を復元できれば通常カードとして表示される
- `::code-comment{...}` の string value 内の comma や `file=` 風文字列が属性 separator / key と誤認されない
- `start=3.14` は `start=3` として扱われ、`start=-5` は未解析カードへ fallback する
- directive の前後に通常 Markdown がある場合、表示順と Markdown 描画が維持される
- 範囲を特定できる壊れた `::code-comment{...}` は未解析カードへ fallback し、closing brace 欠落など範囲を特定できない場合だけ raw text fallback になる
- code comment card の本文に HTML 風文字列が含まれても、HTML として実行されずテキスト表示になる
- code comment card の表示ラベルが日本語 / 英語 UI でローカライズされる
- assistant Markdown表の見出し、データ行、24pxの列間、罫線がLight / Dark / High Contrastで読み分けられ、幅が足りない場合は表だけを横スクロールできる
- Markdown表のcopy buttonはhoverとキーボードfocusで表示され、localized tooltip / `aria-label`を持ち、Webview内検索対象にならない。`prefers-reduced-motion: reduce`では表示transitionが止まる
- 1メッセージ内の複数表、CRLF、alignment、escape、inline Markdown、`::code-comment{...}`前後の表で、各buttonが対応する表だけの元Markdownをtextとしてコピーし、前後本文やHTMLを含めない
- blockquote内の表は`>`を、list内の表は元のindentを保持したMarkdownとしてコピーされる
- 不正なtable token mapまたはDOM対応不一致では表本文を失わずcopy buttonだけを省略し、clipboard失敗時はlocalized失敗toastを表示する
- ヘッダー幅が狭くなるとラベルボタンが自動的にアイコンのみに切り替わる
- `webview.restoreAfterReload = false` のとき、`Developer: Reload Window` 後に通常履歴 Webview、ファイル履歴 Webview、履歴インサイト、専用設定画面が自動復元されない
- `webview.restoreAfterReload = true` のとき、`Show details` を切り替えた直後に `Developer: Reload Window` を実行しても、切り替え後の詳細表示状態で復元される
- `webview.restoreAfterReload = true` のとき、Reload 後にスクロール位置と選択メッセージが復元される
- 自動更新オンで復元したセッションは、監視開始前の追記も次の書き込みを待たずに反映対象となる。`preserve` は閲覧位置、`follow` は末尾追従を維持し、無変更モデルは既存の描画再利用経路を使う
- 初期 History 未準備で再開不可となった復元タブでも、index 準備後は手動 reload なしで再開可否を再判定する。cache miss、cache hit 後の無変更背景 refresh、遅延 ready のいずれでも同じ可否となる
- `webview.restoreAfterReload = true` のとき、通常履歴 Webview は Reload Window / VS Code 再起動後に最後に見ていた message 付近へ戻る
- `webview.restoreAfterReload = true` のとき、ファイル履歴 Webview は Reload Window / VS Code 再起動後に最後に見ていた card 付近へ戻る
- ファイル履歴 Webview 復元直後に再度 Reload Window / VS Code 再起動しても、復元前の DOM 位置で `scrollAnchor` が上書きされず、最後に見ていた card 付近へ戻る
- `webview.restoreAfterReload = true` のとき、Reload 後に開いているカード、diff 展開、diff 折り返し、検索サイドバー状態が維持される
- `webview.restoreAfterReload = true` のとき、通常履歴 Webview、ファイル履歴 Webview、履歴インサイト、専用設定画面を同時に開いた状態で`Developer: Reload Window`を実行しても、それぞれが復元される
- `webview.restoreAfterReload = true` のとき、VS Codeを完全再起動しても、通常履歴 Webview、ファイル履歴 Webview、履歴インサイト、専用設定画面が保存済みstateから再読み込みされる
- 専用設定画面の遅延復元前に設定コマンドから新しいpanelを開いた場合は、手動openしたsingletonを維持して復元panelを閉じ、設定画面が2枚残らない
- Webview 復元設定の説明から、実験的な設定であることと、復元遅延によって同じ履歴を再度開いたときにタブが重複する場合があることが分かる
- diff カードを最大幅にした状態が、再読み込み後も同じ diff グループで維持される
- ローカルファイルリンク（相対パス・行番号指定）が VS Code 内で正しく開く
- `localization/locales/*.json` の `manifest` / `runtime` のキー所有が混ざらず、生成された `package.nls.*` / `l10n/bundle.l10n.*` と一致している
- READMEの最新版・What's New、CHANGELOG、SECURITYの対象版・日付が今回のリリース内容と一致し、過去の依存更新・アドバイザリ対応の記録を維持している
- ソースコードコメントに日本語が残っていない

## GFMタスクリストとセッションファイルサイズ

- Session Webview の assistant Markdown は、リスト項目先頭の `- [ ]` / `- [x]` / `- [X]` を読み取り専用のチェックボックスとして表示する。元JSONLは変更しない
- タスクリストのチェックボックスはdisabledの意味を維持しつつ、VS Codeのcheckbox theme colorと明示的なcheck markを使用する。Light / Darkでdisabledの灰色へ薄くならず、High Contrastでは2pxのcontrast borderを使用する
- Light / High Contrast Lightの完了チェックはbutton背景・button前景を使用し、checkbox select色が同系色になるthemeでもcheck markが背景へ同化しない
- タスクマーカーは `markdown-it` のローカルruleで処理し、新しい実行時依存は追加しない。raw HTML無効、link validation、CSPは従来どおり維持する
- code span、strong / emphasis 内、リスト外、marker直後に空白がない文字列はタスクリストへ変換しない
- History / Pinned のセッションツールチップは、`preview.tooltipMode = compact` または `full` の場合に元JSONLのファイルサイズを表示する。`titleOnly`、Searchのhit tooltip、missing pinは変更しない
- ファイルサイズはHistory refreshで取得済みの `FileStat.size` またはcache entry直下の `size` を正本とし、tooltip表示時に追加のfilesystem I/Oを行わない
- サイズ表記は1024換算の `B` / `KB` / `MB` / `GB` / `TB` とする。`B`は整数、`KB`は小数第1位、`MB`以上は小数第2位まで表示する
- 旧cacheはentry直下に既存のsizeを持つためcache versionを変更せず、runtimeの `SessionSummary.fileSizeBytes` へ投影する
