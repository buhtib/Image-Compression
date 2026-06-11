// 从后端响应头读取数值型压缩结果，缺失时使用前端兜底值。
function getNumericHeader(xhr, name, fallback = 0) {
  const rawValue = xhr.getResponseHeader(name);
  const value = rawValue ? Number(rawValue) : Number.NaN;
  return Number.isFinite(value) ? value : fallback;
}

// 后端为了兼容 HTTP 头会编码中文文件名，前端展示前需要解码。
function decodeHeaderValue(value) {
  if (!value) {
    return '';
  }

  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

// API 错误统一解析为中文 message，解析失败时给出通用提示。
async function readErrorMessage(response) {
  try {
    const text = await response.text();
    const data = JSON.parse(text);
    return data.message || '图片压缩失败';
  } catch {
    return '图片压缩失败';
  }
}

// 单文件压缩请求：使用 XHR 是为了拿到上传进度并驱动进度条动画。
export function compressImage(file, onProgress) {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    const xhr = new XMLHttpRequest();

    formData.append('image', file);
    xhr.open('POST', '/api/compress');
    xhr.responseType = 'blob';

    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable) {
        onProgress({ progress: 38 });
        return;
      }

      const uploadRatio = event.loaded / event.total;
      onProgress({ progress: Math.min(72, Math.round(12 + uploadRatio * 60)) });
    };

    xhr.onloadstart = () => {
      onProgress({ progress: 8 });
    };

    xhr.onload = async () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(new Error(await readErrorMessage(xhr.response)));
        return;
      }

      const blob = xhr.response;
      const originalSize = getNumericHeader(xhr, 'X-Original-Size', file.size);
      const compressedSize = getNumericHeader(xhr, 'X-Compressed-Size', blob.size);
      const savedBytes = getNumericHeader(xhr, 'X-Saved-Bytes', 0);
      const savedRatio = getNumericHeader(xhr, 'X-Saved-Ratio', 0);
      const status =
        xhr.getResponseHeader('X-Compression-Status') === 'skipped-larger'
          ? 'skipped-larger'
          : 'compressed';
      const outputName =
        decodeHeaderValue(xhr.getResponseHeader('X-Output-Name')) ||
        file.name;

      onProgress({ progress: 100 });
      resolve({
        blob,
        outputName,
        originalSize,
        compressedSize,
        savedBytes,
        savedRatio,
        status
      });
    };

    xhr.onerror = () => {
      reject(new Error('无法连接压缩服务'));
    };

    xhr.onabort = () => {
      reject(new Error('压缩已取消'));
    };

    xhr.send(formData);
  });
}
