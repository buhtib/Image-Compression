// 均衡压缩参数集中放在这里，后续调节压缩强度只改这个文件。
export const compressionConfig = {
  maxFileSizeMb: 20,
  jpegQuality: 80,
  pngCompressionLevel: 9,
  pngPalette: true
};

// 上传入口的格式白名单：只接收 PNG 和 JPEG 系列图片。
export const allowedMimeTypes = new Set(['image/jpeg', 'image/png']);
export const allowedExtensions = new Set(['.jpg', '.jpeg', '.png']);

// Multer 需要字节数限制，这里从 MB 配置统一换算。
export function getMaxFileSizeBytes() {
  return compressionConfig.maxFileSizeMb * 1024 * 1024;
}
