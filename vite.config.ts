import { defineConfig } from 'vite';

export default defineConfig({
  // 相対パスで出力して、どのディレクトリに置いても動くようにする
  base: './',
  // three.js を含むため1チャンクが大きい(試作なので警告の閾値だけ上げる)
  build: { chunkSizeWarningLimit: 2500 },
  // 開発サーバーとプレビューのポート(5173 は他のプロジェクトと重なりやすいので変更)
  server: { port: 5280 },
  preview: { port: 5281 },
});
