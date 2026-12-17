import { defineConfig } from 'vite';

const openskyProxy = {
  target: 'https://opensky-network.org',
  changeOrigin: true,
  rewrite: (path: string) => path.replace(/^\/api\/opensky/, '/api'),
};

export default defineConfig({
  // 相対パスで出力して、どのディレクトリに置いても動くようにする
  base: './',
  // three.js を含むため1チャンクが大きい(試作なので警告の閾値だけ上げる)
  build: { chunkSizeWarningLimit: 2500 },
  // satellite.js が同梱する WASM 版のワーカーは top-level await を使うので ES モジュールで出力する
  worker: { format: 'es' },
  // 開発サーバーとプレビューのポート(5173 は他のプロジェクトと重なりやすいので変更)
  // OpenSky はブラウザからの直接取得を CORS で許可していないので、開発サーバー経由で中継する
  server: { port: 5280, proxy: { '/api/opensky': openskyProxy } },
  preview: { port: 5281, proxy: { '/api/opensky': openskyProxy } },
});
