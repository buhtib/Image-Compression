import express from 'express';
import multer from 'multer';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import {
  allowedExtensions,
  allowedMimeTypes,
  compressionConfig,
  getMaxFileSizeBytes
} from './compression.config.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const port = Number(process.env.PORT || 3001);
const clientDistPath = path.resolve(__dirname, '../dist');

// 这些响应头会被前端读取，用来展示压缩结果和下载文件名。
const exposedHeaders = [
  'Content-Disposition',
  'X-Original-Name',
  'X-Output-Name',
  'X-Original-Size',
  'X-Compressed-Size',
  'X-Saved-Bytes',
  'X-Saved-Ratio',
  'X-Compression-Status'
].join(', ');

// 业务错误会带上 HTTP 状态码，方便统一错误处理。
class UploadError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.name = 'UploadError';
    this.statusCode = statusCode;
  }
}

// 上传处理使用内存存储，避免本地部署时产生临时文件清理负担。
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: getMaxFileSizeBytes(),
    files: 1
  },
  fileFilter: (_req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const isAllowed =
      allowedMimeTypes.has(file.mimetype) && allowedExtensions.has(extension);

    if (!isAllowed) {
      callback(new UploadError('只支持 PNG、JPG、JPEG 图片', 415));
      return;
    }

    callback(null, true);
  }
});

// 修复部分 multipart 解析器把 UTF-8 中文文件名误按 latin1 读取造成的乱码。
function repairOriginalNameEncoding(originalName) {
  const repairedName = Buffer.from(originalName, 'latin1').toString('utf8');
  const looksLikeMojibake = /[ÃÂÄÅÆÇÈÉäåæçèé]/.test(originalName);

  if (looksLikeMojibake && repairedName && !repairedName.includes('\uFFFD')) {
    return repairedName;
  }

  return originalName;
}

// 上传后的文件名只保留 basename，避免响应头和下载名携带路径片段。
function normalizeOriginalName(originalName) {
  const repairedName = repairOriginalNameEncoding(originalName);
  return path.basename(repairedName) || 'image';
}

// 包装单文件上传中间件，补齐“未上传文件”这类业务错误。
function uploadSingleImage(req, res, next) {
  upload.single('image')(req, res, (error) => {
    if (error) {
      next(error);
      return;
    }

    if (!req.file) {
      next(new UploadError('没有收到图片文件', 400));
      return;
    }

    req.file.originalname = normalizeOriginalName(req.file.originalname);
    next();
  });
}

// 输出文件名与原文件名保持一致，同时保留原扩展名和格式。
function createOutputName(originalName) {
  return path.basename(originalName) || 'image';
}

// HTTP 头只允许 ASCII 安全内容，中文文件名通过 URI 编码传递。
function encodeHeaderValue(value) {
  return encodeURIComponent(value)
    .replace(/['()]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
    .replace(/\*/g, '%2A');
}

// Content-Disposition 的 fallback 文件名保持 ASCII，提升浏览器兼容性。
function getAsciiFileName(fileName) {
  return fileName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
}

// 核心压缩逻辑：校验真实图片格式，按原格式输出，并在无收益时返回原图。
async function compressImage(file) {
  const extension = path.extname(file.originalname).toLowerCase();
  const metadata = await sharp(file.buffer, { failOn: 'warning' }).metadata();

  if (!metadata.format || !['jpeg', 'png'].includes(metadata.format)) {
    throw new UploadError('图片内容不是有效的 PNG、JPG 或 JPEG', 415);
  }

  if (metadata.format === 'jpeg' && extension !== '.jpg' && extension !== '.jpeg') {
    throw new UploadError('文件扩展名与图片格式不一致', 415);
  }

  if (metadata.format === 'png' && extension !== '.png') {
    throw new UploadError('文件扩展名与图片格式不一致', 415);
  }

  const image = sharp(file.buffer, { failOn: 'warning' }).rotate();
  const isJpeg = metadata.format === 'jpeg';
  const outputBuffer = isJpeg
    ? await image
        .jpeg({
          quality: compressionConfig.jpegQuality,
          mozjpeg: true
        })
        .toBuffer()
    : await image
        .png({
          compressionLevel: compressionConfig.pngCompressionLevel,
          palette: compressionConfig.pngPalette
        })
        .toBuffer();

  const shouldKeepOriginal = outputBuffer.length >= file.buffer.length;
  const resultBuffer = shouldKeepOriginal ? file.buffer : outputBuffer;
  const outputName = createOutputName(file.originalname);
  const savedBytes = Math.max(0, file.buffer.length - resultBuffer.length);
  const savedRatio = file.buffer.length > 0 ? savedBytes / file.buffer.length : 0;

  return {
    buffer: resultBuffer,
    contentType: isJpeg ? 'image/jpeg' : 'image/png',
    outputName,
    originalSize: file.buffer.length,
    compressedSize: resultBuffer.length,
    savedBytes,
    savedRatio,
    status: shouldKeepOriginal ? 'skipped-larger' : 'compressed'
  };
}

// 健康检查接口用于确认后端服务是否启动。
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// 暴露前端需要知道的上传限制，后续可扩展更多运行时配置。
app.get('/api/config', (_req, res) => {
  res.json({
    maxFileSizeMb: compressionConfig.maxFileSizeMb,
    allowedTypes: ['png', 'jpg', 'jpeg']
  });
});

// 压缩接口接收 multipart/form-data 的 image 字段，返回压缩后的二进制图片。
app.post('/api/compress', uploadSingleImage, async (req, res, next) => {
  try {
    const result = await compressImage(req.file);
    const asciiFileName = getAsciiFileName(result.outputName);

    res.set({
      'Content-Type': result.contentType,
      'Content-Length': String(result.buffer.length),
      'Content-Disposition': `attachment; filename="${asciiFileName}"; filename*=UTF-8''${encodeHeaderValue(
        result.outputName
      )}`,
      'Access-Control-Expose-Headers': exposedHeaders,
      'X-Original-Name': encodeHeaderValue(req.file.originalname),
      'X-Output-Name': encodeHeaderValue(result.outputName),
      'X-Original-Size': String(result.originalSize),
      'X-Compressed-Size': String(result.compressedSize),
      'X-Saved-Bytes': String(result.savedBytes),
      'X-Saved-Ratio': result.savedRatio.toFixed(4),
      'X-Compression-Status': result.status
    });

    res.send(result.buffer);
  } catch (error) {
    next(error);
  }
});

// 生产模式下由同一个 Express 服务托管 Vite 构建后的前端页面。
if (existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) {
      next();
      return;
    }

    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

// 所有 API 错误统一返回中文 JSON，前端可以直接展示 message。
app.use((error, _req, res, _next) => {
  if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
    res.status(413).json({
      message: `图片不能超过 ${compressionConfig.maxFileSizeMb}MB`
    });
    return;
  }

  if (error instanceof UploadError) {
    res.status(error.statusCode).json({ message: error.message });
    return;
  }

  console.error(error);
  res.status(500).json({ message: '图片压缩失败，请换一张图片再试' });
});

// 本地部署默认监听 3001，生产环境可以通过 PORT 覆盖。
app.listen(port, () => {
  console.log(`Image compressor is running at http://localhost:${port}`);
});
