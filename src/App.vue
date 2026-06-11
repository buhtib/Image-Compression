<script setup>
import { computed, onUnmounted, ref } from 'vue';
import JSZip from 'jszip';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  FolderOpen,
  Image as ImageIcon,
  Loader2,
  Trash2,
  UploadCloud,
  X
} from 'lucide-vue-next';
import { compressImage } from './services/compression';
import {
  createTaskId,
  formatBytes,
  formatRatio,
  getUniqueFileName,
  saveBlob,
  validateImageFile
} from './utils/file';

const maxParallelTasks = 2;

// 页面核心状态：文件队列、拖拽状态、并发数量和 ZIP 打包状态。
const fileInput = ref(null);
const isDragging = ref(false);
const tasks = ref([]);
const activeCount = ref(0);
const isZipping = ref(false);
const zipProgress = ref(0);

// 顶部统计信息会随着任务完成自动更新。
const finishedTasks = computed(() => tasks.value.filter((task) => task.status === 'done'));
const failedCount = computed(() => tasks.value.filter((task) => task.status === 'error').length);
const isBusy = computed(() => activeCount.value > 0 || isZipping.value);
const totalOriginalSize = computed(() =>
  finishedTasks.value.reduce((sum, task) => sum + task.originalSize, 0)
);
const totalCompressedSize = computed(() =>
  finishedTasks.value.reduce((sum, task) => sum + (task.compressedSize || 0), 0)
);
const totalSavedRatio = computed(() => {
  if (totalOriginalSize.value === 0) {
    return 0;
  }

  return Math.max(0, (totalOriginalSize.value - totalCompressedSize.value) / totalOriginalSize.value);
});

// 点击上传区时触发隐藏的文件选择控件。
function openFileDialog() {
  fileInput.value?.click();
}

// 文件选择完成后加入任务队列，并清空 input 以便重复选择同名文件。
function handleFileInput(event) {
  const input = event.target;
  addFiles(input.files);
  input.value = '';
}

// 拖拽事件只负责切换高亮状态，真正入队在 drop 中完成。
function handleDragOver(event) {
  event.preventDefault();
  isDragging.value = true;
}

function handleDragLeave(event) {
  if (event.currentTarget === event.target) {
    isDragging.value = false;
  }
}

function handleDrop(event) {
  event.preventDefault();
  isDragging.value = false;
  addFiles(event.dataTransfer?.files || null);
}

// 把用户选择的多个文件转换成任务，并立即启动队列。
function addFiles(fileList) {
  if (!fileList?.length) {
    return;
  }

  const nextTasks = Array.from(fileList).map(createTask);
  tasks.value = [...nextTasks, ...tasks.value];
  runQueue();
}

// 每个文件任务都带独立预览 URL、状态、进度和错误信息。
function createTask(file) {
  const errorMessage = validateImageFile(file);

  return {
    id: createTaskId(),
    file,
    previewUrl: URL.createObjectURL(file),
    status: errorMessage ? 'error' : 'queued',
    progress: errorMessage ? 100 : 0,
    originalSize: file.size,
    message: errorMessage
  };
}

// 简单并发队列：最多同时压缩两个文件，避免本地服务被瞬间打满。
function runQueue() {
  while (activeCount.value < maxParallelTasks) {
    const task = tasks.value.find((item) => item.status === 'queued');

    if (!task) {
      return;
    }

    processTask(task);
  }
}

// 执行单个压缩任务，并把后端响应转换成界面可展示的结果。
async function processTask(task) {
  activeCount.value += 1;
  task.status = 'compressing';
  task.message = '压缩中';

  try {
    const result = await compressImage(task.file, ({ progress }) => {
      task.progress = progress;
    });

    task.status = 'done';
    task.progress = 100;
    task.compressedSize = result.compressedSize;
    task.savedRatio = result.savedRatio;
    task.outputName = result.outputName;
    task.resultBlob = result.blob;
    task.resultUrl = URL.createObjectURL(result.blob);
    task.compressionStatus = result.status;
    task.message =
      result.status === 'skipped-larger' ? '已保持原图，压缩收益不明显' : '压缩完成';
  } catch (error) {
    task.status = 'error';
    task.progress = 100;
    task.message = error instanceof Error ? error.message : '图片压缩失败';
  } finally {
    activeCount.value -= 1;
    runQueue();
  }
}

// 下载单个压缩结果。
function downloadTask(task) {
  if (!task.resultBlob || !task.outputName) {
    return;
  }

  saveBlob(task.resultBlob, task.outputName);
}

// 批量下载会把所有完成的结果打成 ZIP，图片本身已压缩过所以不再二次压缩。
async function downloadAll() {
  if (!finishedTasks.value.length || isZipping.value) {
    return;
  }

  isZipping.value = true;
  zipProgress.value = 0;

  try {
    const zip = new JSZip();
    const usedNames = new Set();

    for (const task of finishedTasks.value) {
      if (task.resultBlob && task.outputName) {
        zip.file(getUniqueFileName(task.outputName, usedNames), task.resultBlob);
      }
    }

    const blob = await zip.generateAsync(
      {
        type: 'blob',
        compression: 'STORE'
      },
      (metadata) => {
        zipProgress.value = Math.round(metadata.percent);
      }
    );

    saveBlob(blob, 'compressed-images.zip');
  } finally {
    isZipping.value = false;
    zipProgress.value = 0;
  }
}

// 删除单个任务时同步释放预览和结果 URL。
function removeTask(task) {
  revokeTaskUrls(task);
  tasks.value = tasks.value.filter((item) => item.id !== task.id);
}

function clearTasks() {
  tasks.value.forEach(revokeTaskUrls);
  tasks.value = [];
}

// 所有 Object URL 都需要释放，避免多图上传后占用浏览器内存。
function revokeTaskUrls(task) {
  URL.revokeObjectURL(task.previewUrl);

  if (task.resultUrl) {
    URL.revokeObjectURL(task.resultUrl);
  }
}

// 状态文案集中在这里，方便后续统一调整中文提示。
function statusText(task) {
  if (task.status === 'queued') {
    return '等待中';
  }

  if (task.status === 'compressing') {
    return '压缩中';
  }

  if (task.status === 'done') {
    return task.compressionStatus === 'skipped-larger' ? '保持原图' : '已完成';
  }

  return '失败';
}

onUnmounted(() => {
  tasks.value.forEach(revokeTaskUrls);
});
</script>

<template>
  <main class="app-shell">
    <section class="workspace" aria-labelledby="page-title">
      <!-- 页面标题与整体压缩统计 -->
      <div class="headline">
        <div>
          <p class="eyebrow">LOCAL IMAGE COMPRESSOR</p>
          <h1 id="page-title">图片压缩</h1>
        </div>
        <div class="summary-strip" aria-live="polite">
          <span>{{ finishedTasks.length }} 已完成</span>
          <span>{{ failedCount }} 失败</span>
          <span>{{ formatRatio(totalSavedRatio) }} 已节省</span>
        </div>
      </div>

      <!-- 拖拽和点击上传入口 -->
      <div
        class="upload-zone"
        :class="{ 'is-dragging': isDragging }"
        role="button"
        tabindex="0"
        @click="openFileDialog"
        @keydown.enter.prevent="openFileDialog"
        @keydown.space.prevent="openFileDialog"
        @dragover="handleDragOver"
        @dragleave="handleDragLeave"
        @drop="handleDrop"
      >
        <input
          ref="fileInput"
          class="file-input"
          type="file"
          accept="image/png,image/jpeg"
          multiple
          @change="handleFileInput"
        />
        <div class="upload-mark" aria-hidden="true">
          <UploadCloud :size="34" stroke-width="1.8" />
        </div>
        <div class="upload-copy">
          <h2>拖拽图片到这里</h2>
          <p>PNG / JPG / JPEG · 单张不超过 20MB</p>
        </div>
        <button class="primary-action" type="button" @click.stop="openFileDialog">
          <FolderOpen :size="18" />
          选择图片
        </button>
      </div>

      <!-- 批量操作工具栏 -->
      <div v-if="tasks.length" class="toolbar" aria-live="polite">
        <div>
          <strong>{{ tasks.length }}</strong>
          <span> 个文件</span>
          <span v-if="finishedTasks.length">
            · {{ formatBytes(totalOriginalSize) }} → {{ formatBytes(totalCompressedSize) }}
          </span>
        </div>
        <div class="toolbar-actions">
          <button class="ghost-action" type="button" :disabled="!finishedTasks.length" @click="downloadAll">
            <Archive :size="17" />
            {{ isZipping ? `打包 ${zipProgress}%` : '全部下载' }}
          </button>
          <button class="ghost-action danger" type="button" :disabled="isBusy" @click="clearTasks">
            <Trash2 :size="17" />
            清空
          </button>
        </div>
      </div>

      <!-- 文件队列、压缩进度和下载结果 -->
      <TransitionGroup name="task-list" tag="div" class="task-list">
        <article v-for="task in tasks" :key="task.id" class="task-card" :class="`status-${task.status}`">
          <div class="thumb">
            <img :src="task.previewUrl" :alt="task.file.name" />
          </div>

          <div class="task-main">
            <div class="task-heading">
              <div class="file-name-row">
                <ImageIcon :size="17" />
                <h3 :title="task.file.name">{{ task.file.name }}</h3>
              </div>
              <button
                class="icon-action"
                type="button"
                :aria-label="`移除 ${task.file.name}`"
                :title="`移除 ${task.file.name}`"
                @click="removeTask(task)"
              >
                <X :size="17" />
              </button>
            </div>

            <div class="metrics">
              <span>{{ formatBytes(task.originalSize) }}</span>
              <span v-if="task.compressedSize">
                {{ formatBytes(task.compressedSize) }}
              </span>
              <span v-if="task.savedRatio !== undefined">
                节省 {{ formatRatio(task.savedRatio) }}
              </span>
            </div>

            <div class="progress-track" aria-hidden="true">
              <span :style="{ width: `${task.progress}%` }"></span>
            </div>

            <div class="task-footer">
              <div class="state-line">
                <Loader2 v-if="task.status === 'compressing'" class="spin" :size="17" />
                <CheckCircle2 v-else-if="task.status === 'done'" :size="17" />
                <AlertTriangle v-else-if="task.status === 'error'" :size="17" />
                <span>{{ task.message || statusText(task) }}</span>
              </div>

              <button
                v-if="task.status === 'done'"
                class="download-action"
                type="button"
                @click="downloadTask(task)"
              >
                <Download :size="17" />
                下载
              </button>
            </div>
          </div>
        </article>
      </TransitionGroup>
    </section>
  </main>
</template>
