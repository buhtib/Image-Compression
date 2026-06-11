# 图片压缩网站

一个适合本地部署的图片压缩网站，前端使用 Vue 3 + Vite + JavaScript，后端使用 Node.js + Express + Sharp。

## 功能

- 支持 PNG、JPG、JPEG。
- 单文件最大 20MB。
- 支持拖拽上传、点击选择、多文件压缩。
- 压缩后保持原格式，不转换成 WebP。
- 下载文件名保持原文件名，支持中文文件名。
- 自动使用均衡压缩参数，不需要用户选择压缩比例。
- 显示压缩过程、结果大小、节省比例。
- 支持单文件下载和批量 ZIP 下载。

## 开始使用

运行环境：

- Node.js `>=18.18.0`
- npm 随 Node.js 一起安装即可

```bash
npm install
npm run dev
```

打开 Vite 输出的本地地址，通常是 `http://localhost:5173`。

生产模式：

```bash
npm run build
npm start
```

生产服务默认运行在 `http://localhost:3001`。

如果终端提示找不到 `node` 或 `npm`，请确认 Node.js LTS 已安装，并重新打开终端，让安装路径加入 PATH。

## 压缩参数

均衡压缩参数集中在 `server/compression.config.js`：

```js
export const compressionConfig = {
  maxFileSizeMb: 20,
  jpegQuality: 80,
  pngCompressionLevel: 9,
  pngPalette: true
};
```

后续要调整压缩强度，只需要改这里。
