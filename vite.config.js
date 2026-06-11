import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  server: {
    // host: '0.0.0.0',
    port: 5173,
    // 开发环境把前端的 /api 请求转发到本地压缩服务。
    proxy: {
      '/api': 'http://localhost:3001'
    }
  }
});
