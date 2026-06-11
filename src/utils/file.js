export const MAX_FILE_SIZE_MB = 20;
export const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;

const allowedExtensions = /\.(png|jpe?g)$/i;
const allowedMimeTypes = new Set(['image/png', 'image/jpeg', '']);

// 上传前先在浏览器侧拦截格式和大小，后端仍会做同样校验。
export function validateImageFile(file) {
  if (!allowedMimeTypes.has(file.type) || !allowedExtensions.test(file.name)) {
    return '只支持 PNG、JPG、JPEG 图片';
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    return `图片不能超过 ${MAX_FILE_SIZE_MB}MB`;
  }

  return '';
}

// 把字节数转成适合界面展示的 B/KB/MB/GB。
export function formatBytes(bytes) {
  if (bytes === 0) {
    return '0 B';
  }

  const units = ['B', 'KB', 'MB', 'GB'];
  const unitIndex = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** unitIndex;
  const digits = value >= 100 || unitIndex === 0 ? 0 : 1;

  return `${value.toFixed(digits)} ${units[unitIndex]}`;
}

// 把 0-1 的节省比例转成百分比文案。
export function formatRatio(value) {
  return `${Math.max(0, value * 100).toFixed(1)}%`;
}

// 队列里的每个任务需要稳定 id，用于 Vue 列表和动效。
export function createTaskId() {
  if ('randomUUID' in crypto) {
    return crypto.randomUUID();
  }

  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

// 浏览器下载二进制结果，下载完成后立即释放临时 URL。
export function saveBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');

  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

// 批量打包时避免同名文件互相覆盖。
export function getUniqueFileName(fileName, usedNames) {
  if (!usedNames.has(fileName)) {
    usedNames.add(fileName);
    return fileName;
  }

  const dotIndex = fileName.lastIndexOf('.');
  const baseName = dotIndex > 0 ? fileName.slice(0, dotIndex) : fileName;
  const extension = dotIndex > 0 ? fileName.slice(dotIndex) : '';
  let counter = 2;

  while (usedNames.has(`${baseName}-${counter}${extension}`)) {
    counter += 1;
  }

  const uniqueName = `${baseName}-${counter}${extension}`;
  usedNames.add(uniqueName);
  return uniqueName;
}
