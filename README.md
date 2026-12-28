# 社内ワークボード

社員ごとのToDo、プロジェクトの概要、PDF付き議事録、社員プロフィール、ポイントをまとめた共有ボード。

- 共有リンク（`#k=鍵` 付きのURL）から開いたときだけデータにつながります。鍵はこのリポジトリに書かないでください。
- `app.js` 画面 / `backend.js` 保存先（Cloud Firestore） / `firestore.rules` ルールのひな形
- PDFは1件10MBまで。1MB未満に分けてFirestoreに保存します。
- PDF表示に [PDF.js](https://mozilla.github.io/pdf.js/)（Apache License 2.0）を使っています。
