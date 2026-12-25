import '@tamacat/svelte-ui/tokens.css';
import { mount } from 'svelte';
import App from './App.svelte';
import './app.css';

// 配色（tokens.css の data-theme）は OS のライト / ダークの設定に合わせる
const dark = matchMedia('(prefers-color-scheme: dark)');
const applyTheme = () => (document.documentElement.dataset.theme = dark.matches ? 'dark' : 'light');
applyTheme();
dark.addEventListener('change', applyTheme);

// 開発時（または CSP 確認用の mock ビルド）に通常のブラウザで開いた場合は、模擬バックエンドで画面だけ確認できるようにする
if ((import.meta.env.DEV || import.meta.env.MODE === 'mock') && !('__TAURI_INTERNALS__' in window)) {
  (await import('./lib/mock')).install();
}

const app = mount(App, { target: document.getElementById('app')! });

export default app;
