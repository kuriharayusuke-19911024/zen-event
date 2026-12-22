# 公開までの手順（栗原さんの作業）

所要時間：合計15分ほど。ボタンを押す作業だけです。

---

## 手順1：GitHubに空のリポジトリを作る（2分）

1. https://github.com/new を開く
2. **Repository name** に `zen-event` と入れる
3. **Public** を選ぶ（無料でGitHub Pagesを使うため。お客さまの個人情報はスプレッドシートに入るので、GitHubには載りません）
4. ほかは何も触らずに **Create repository** を押す
5. Claudeに「作った」と伝える → Claudeがコードを入れます

## 手順2：GitHub Pagesをオンにする（1分・手順1のあと、Claudeがコードを入れてから）

1. https://github.com/kuriharayusuke-19911024/zen-event/settings/pages を開く
2. **Branch** を `main`、フォルダを `/ (root)` にして **Save**
3. 1〜2分で次のURLで開けるようになります
   - 申込ページ：https://kuriharayusuke-19911024.github.io/zen-event/
   - 管理画面：https://kuriharayusuke-19911024.github.io/zen-event/admin.html

## 手順3：スプレッドシートとGASを作る（10分）

**必ず「農と発酵 Zen」のGoogleアカウント（noutohakkouzen@gmail.com）でログインした状態で行ってください。** 受付メールはこのアカウントから送られます。

1. https://sheets.new を開く（新しいスプレッドシートができる）
2. 左上の名前を「Zen イベント申込」に変える
3. メニューの **拡張機能 → Apps Script** を押す
4. 開いた画面の `function myFunction() {…}` を全部消す
5. 次のURLを開いて、表示された文章を全部コピーし、4の場所に貼り付ける
   https://raw.githubusercontent.com/kuriharayusuke-19911024/zen-event/main/gas/Code.gs
6. 上の 💾（保存）を押す
7. 上の関数の選択欄で **初期設定** を選び、**▶ 実行** を押す
   - 「承認が必要です」→ **権限を確認** → アカウントを選ぶ
   - 「このアプリは Google で確認されていません」→ **詳細** → **（安全ではないページ）に移動** → **許可**
   - 下の実行ログに **「管理パスワード： ○○○○」** と出ます → **メモしてClaudeに送ってください**
8. 右上の **デプロイ → 新しいデプロイ**
   - 歯車 ⚙ → **ウェブアプリ**
   - 次のユーザーとして実行：**自分**
   - アクセスできるユーザー：**全員**
   - **デプロイ** を押す
9. 表示された **ウェブアプリのURL**（`https://script.google.com/macros/s/…/exec`）をコピーして、**Claudeに送ってください**

→ ClaudeがURLをアプリに設定して、動作確認まで行います。

---

## 困ったとき

- **管理パスワードを忘れた**：Apps Scriptの左の ⚙「プロジェクトの設定」→ 下の「スクリプト プロパティ」の `ADMIN_PASS`（変更もここでできます）
- **GASのコードを直したとき**：デプロイ → デプロイを管理 → ✏ → バージョン「新バージョン」→ デプロイ（URLは変わりません）
- **Square連携（1回だけ）**：コードを貼り替えたあと、関数の選択欄で **Square連携の準備** を選んで ▶ 実行 → 許可。そのあと管理画面「会の設定・告知」→「Square連携」でアクセストークンを保存
- **メールの上限**：Gmailの無料アカウントは1日100通ほどまでです
