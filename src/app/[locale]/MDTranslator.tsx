"use client";

import { mergeReviewedMarkdown } from "./mergeReviewedMarkdown";
import React, { useDeferredValue, useMemo, useRef, useState } from "react";
import { Card, Button, Typography, Form, Space, App, Tooltip, Spin, Switch, Collapse, Segmented, Input, Tag, theme } from "antd";
import {
  CheckCircleFilled,
  CodeOutlined,
  ColumnWidthOutlined,
  ControlOutlined,
  CopyOutlined,
  DownloadOutlined,
  ExportOutlined,
  EyeOutlined,
  FileMarkdownOutlined,
  FormatPainterOutlined,
  GlobalOutlined,
  ImportOutlined,
  InfoCircleOutlined,
  QuestionCircleOutlined,
  SafetyCertificateOutlined,
  ThunderboltOutlined,
  UndoOutlined,
} from "@ant-design/icons";
import dynamic from "next/dynamic";
import TranslationSettingsExport from "@/app/components/TranslationSettingsExport";
import { useTranslations } from "next-intl";
import { getLangDir } from "rtl-detect";
import { useCopyToClipboard } from "@/app/hooks/useCopyToClipboard";
import useFileUpload from "@/app/hooks/useFileUpload";
import { useResetOnSourceChange } from "@/app/hooks/useResetOnSourceChange";
import { useLocalStorage } from "@/app/hooks/useLocalStorage";
import { useTextStats } from "@/app/hooks/useTextStats";
import { useExportFilename } from "@/app/hooks/useExportFilename";
import { useRevealResult } from "@/app/hooks/useRevealResult";
import { estimateZipBytes, finalizeBatchZip, zipEntriesBytes, checkZipSize, type ZipEntry } from "@/app/hooks/translation/batchZip";

import { splitTextIntoLines, downloadFile, getFileTypePresetConfig, joinLanguageCount } from "@/app/utils";
import { MARKDOWN_DEFAULTS, filterMarkdownLines, PLACEHOLDER_REPLACE_REGEX, restorePlaceholders, splitMarkdownSegments, mergeMarkdownSegments, applyRemoveCharsToMarkdown, applyRemoveCharsToSegments } from "@/app/lib/translation/formats/markdown";
import { LLM_MODELS } from "@/app/lib/translation";
import { mapSkippingSoftFilled } from "@/app/lib/translation/softFill";
import { delay } from "@/app/lib/translation/retry";
import ToggleRow from "@/app/components/styled/ToggleRow";
import LanguageSelector from "@/app/components/LanguageSelector";
import { useLanguageOptions } from "@/app/components/languages";
import ApiStatusBlock from "@/app/components/ApiStatusBlock";
import ContextTranslationBlock from "@/app/components/ContextTranslationBlock";
import { useTranslationContext } from "@/app/components/TranslationContext";
import StatsFooter from "@/app/components/StatsFooter";
import TranslationProgressStrip from "@/app/components/TranslationProgressStrip";
import { createTranslationHistoryRecorder } from "@/app/lib/storage/translationHistory";
import AdvancedTranslationSettings from "@/app/components/AdvancedTranslationSettings";
import TranslateFailurePanel from "@/app/components/TranslateFailurePanel";
import UploadSourceCard from "@/app/components/UploadSourceCard";
import { useFileExport } from "@/app/hooks/useFileExport";
import { useLockExportFolder } from "@/app/components/ExportFolder";

import MarkdownPreview from "./MarkdownPreview";
import LiveTranslationResults from "@/app/components/LiveTranslationResults";
import { inspectMarkdownSource } from "./markdownInspector";
import styles from "./mdTranslator.module.css";

const MultiLanguageSettingsModal = dynamic(() => import("@/app/components/MultiLanguageSettingsModal"), { ssr: false });

const { Text } = Typography;
const { TextArea } = Input;

const uploadFileTypes = getFileTypePresetConfig("markdownText");
type SavedOutputView = "preview" | "compare" | "source";
type OutputView = SavedOutputView | "extracted";
type CompareMode = "rendered" | "raw";
type MarkdownResult = { text: string; sourceText: string; scope: string; completedLines?: (string | undefined)[] };

const MDTranslator = () => {
  const tMarkdown = useTranslations("MDTranslator");
  const t = useTranslations("common");
  const tTranslation = useTranslations("translation");
  const { token } = theme.useToken();

  const { copyToClipboard } = useCopyToClipboard();
  const upload = useFileUpload("md-translator");
  const {
    isFileProcessing,
    multipleFiles,
    readFile,
    sourceText,
    uploadMode,
    singleFileMode,
    setSingleFileMode,
  } = upload;
  const {
    exportSettings,
    importSettings,
    translationMethod,
    translateBatch,
    runTranslation,
    sourceLanguage,
    targetLanguage,
    targetLanguages,
    setTargetLanguages,
    useCache,
    setUseCache,
    removeChars,
    setRemoveChars,
    multiLanguageMode,
    setMultiLanguageMode,
    languageConfigVersion,
    failedCount,
    failedLines,
    failedLangs,
    failedReason,
    clearFailures,
    runHadFailures,
    hadRunFailures,
    runRetry,
    isScopedRetry,
    getActiveTargetLangs,
    isTranslating,
    isDisposed,
    resetProgress,
    liveLinesStore,
    clearLiveLines,
    recordLiveLine,
    progressPercent,
    progressInfo,
    runContext,
    batchSummary,
    handleLanguageChange,
    handleSwapLanguages,
    requestCancel,
    isCancelRequested,
    runCancelled,
    retryCount,
    setRetryCount,
    requestTimeoutSec,
    setRequestTimeoutSec,
    runBatchTranslation,
    reportLangFailure,
    noteFileFailure,
    recordBatchTarget,
  } = useTranslationContext();

  useLockExportFolder(isTranslating);
  const { message } = App.useApp();
  const { targetOptions } = useLanguageOptions();
  const exportFile = useFileExport();

  // 默认值与 CLI 共用 MARKDOWN_DEFAULTS(formats/markdown)——改默认只动那一处。
  // options 展开成新对象:useLocalStorage 的初值会被 setMdOptions 路径引用,
  // 不能让共享常量对象有被间接改写的机会。
  const [mdOptions, setMdOptions] = useLocalStorage("md-translator-options", { ...MARKDOWN_DEFAULTS.options });
  const [rawMode, setRawMode] = useLocalStorage("md-translator-rawMode", false);
  const [contextAware, setContextAware] = useLocalStorage("md-translator-contextAware", MARKDOWN_DEFAULTS.contextAware);
  // 默认关：多语言导出的默认形态仍是逐文件（媒体/站点工具要散装文件），
  // ZIP 只给「一次上百个语种、浏览器会拦连续下载」的场景。
  const [zipMultiLanguage, setZipMultiLanguage] = useLocalStorage<boolean>("md-translator-zipMultiLanguage", false);
  // 上下文感知只对 LLM 生效(MT 不走上下文路径),它要求的 raw 模式按【生效中】
  // 派生为覆盖层,不写穿用户自己的 rawMode 偏好 —— 事件式 setRawMode(true) 曾把
  // rawMode 永久写成 true:之后切到 MT 服务,上下文感知块随 LLM 条件隐藏,raw
  // 开关却仍被 contextAware 锁死在开启,Markdown 保护静默失效且 UI 无法解锁。
  const contextAwareActive = contextAware && LLM_MODELS.includes(translationMethod);
  const effectiveRawMode = rawMode || contextAwareActive;
  const [advancedOpen, setAdvancedOpen] = useLocalStorage<boolean>("md-translator-advancedOpen", false);
  const [savedOutputView, setSavedOutputView] = useLocalStorage<SavedOutputView>("md-translator-outputView", "preview");
  const [compareMode, setCompareMode] = useLocalStorage<CompareMode>("md-translator-compareMode", "rendered");
  const [multiLangModalOpen, setMultiLangModalOpen] = useState(false);

  // Per-language result workbench state (single-file mode)
  const [resultsByLang, setResultsByLang] = useState<Record<string, MarkdownResult>>({});
  const [editedByLang, setEditedByLang] = useState<Record<string, string>>({});
  const [exportedLangs, setExportedLangs] = useState<string[]>([]);
  const [selectedResultLang, setSelectedResultLang] = useState<string | null>(null);
  const [translatedTextLang, setTranslatedTextLang] = useState<string | null>(null);

  // 提取出的纯文本预览 — tool-local,不放在共享 TranslationContext 里。
  const [taggedText, setTaggedText] = useState("");
  const [extractedText, setExtractedText] = useState("");
  const [viewingExtracted, setViewingExtracted] = useState(false);

  const { customFileName, setCustomFileName, generateFileName } = useExportFilename("md-translator");

  const clearTranslationResults = () => {
    setTranslatedTextLang(null);
    setResultsByLang({});
    setEditedByLang({});
    setExportedLangs([]);
    setSelectedResultLang(null);
    setViewingExtracted(false);
  };

  // A source change invalidates every translation. Target changes can keep results
  // for the languages still selected.
  const [seenConfig, setSeenConfig] = useState({ sourceLanguage, version: languageConfigVersion });
  if (seenConfig.sourceLanguage !== sourceLanguage) {
    setSeenConfig({ sourceLanguage, version: languageConfigVersion });
    clearTranslationResults();
  } else if (seenConfig.version !== languageConfigVersion) {
    setSeenConfig({ sourceLanguage, version: languageConfigVersion });
    const allowed = new Set(multiLanguageMode ? targetLanguages : [targetLanguage]);
    setResultsByLang((prev) => {
      const next: Record<string, MarkdownResult> = {};
      let changed = false;
      for (const [k, v] of Object.entries(prev)) {
        if (allowed.has(k)) next[k] = v;
        else changed = true;
      }
      return changed ? next : prev;
    });
    setEditedByLang((prev) => {
      const next: Record<string, string> = {};
      let changed = false;
      for (const [k, v] of Object.entries(prev)) {
        if (allowed.has(k)) next[k] = v;
        else changed = true;
      }
      return changed ? next : prev;
    });
    setExportedLangs((prev) => {
      const next = prev.filter((code) => allowed.has(code));
      return next.length === prev.length ? prev : next;
    });
    if (selectedResultLang && !allowed.has(selectedResultLang)) {
      setSelectedResultLang(null);
    }
  }

  useResetOnSourceChange(sourceText, () => {
    setExtractedText("");
    setViewingExtracted(false);
  });

  const clearResults = () => {
    resetProgress();
    clearLiveLines();
    clearTranslationResults();
    clearFailures();
  };

  // Deferred inspection so pasting large Markdown files stays responsive
  const deferredSourceText = useDeferredValue(sourceText);
  const sourceStats = useTextStats(sourceText);
  const extractedStats = useTextStats(extractedText);
  const sourceInspection = useMemo(
    () => (uploadMode === "single" ? inspectMarkdownSource(deferredSourceText, mdOptions, effectiveRawMode) : null),
    [uploadMode, deferredSourceText, mdOptions, effectiveRawMode],
  );
  const sourceFormatBadge = useMemo(() => {
    const fileName = multipleFiles[0]?.name ?? "";
    return /\.mdx$/i.test(fileName) ? "MDX" : "MD";
  }, [multipleFiles]);

  // Derived output workbench state
  const availableResultLangs = useMemo(() => {
    if (uploadMode !== "single") return [];
    if (multiLanguageMode) {
      return targetLanguages.filter((code) => Boolean(resultsByLang[code]?.text));
    }
    return resultsByLang[targetLanguage]?.text ? [targetLanguage] : [];
  }, [uploadMode, multiLanguageMode, targetLanguages, targetLanguage, resultsByLang]);

  const activeResultLang =
    selectedResultLang && availableResultLangs.includes(selectedResultLang)
      ? selectedResultLang
      : translatedTextLang && availableResultLangs.includes(translatedTextLang)
        ? translatedTextLang
        : (availableResultLangs[0] ?? targetLanguage);

  const activeResult = resultsByLang[activeResultLang];
  const rawActiveResult = activeResult?.text ?? "";
  const comparedSourceText = activeResult?.sourceText ?? "";

  const activeResultText =
    activeResultLang && editedByLang[activeResultLang] !== undefined ? editedByLang[activeResultLang] : rawActiveResult;

  const isActiveResultEdited = Boolean(
    activeResultLang && editedByLang[activeResultLang] !== undefined && editedByLang[activeResultLang] !== rawActiveResult,
  );

  const resultStats = useTextStats(activeResultText);
  const hasResultOutput = availableResultLangs.length > 0;

  const exportedSummaryLangs =
    multiLanguageMode && targetLanguages.length > 1 ? targetLanguages.filter((code) => exportedLangs.includes(code)) : [];
  const showExportedSummary = Boolean(!isTranslating && !isCancelRequested() && exportedSummaryLangs.length > 0);

  const hasOutputCard = uploadMode === "single" && (hasResultOutput || Boolean(extractedText));
  const safeSavedView: SavedOutputView =
    savedOutputView === "compare" || savedOutputView === "source" ? savedOutputView : "preview";
  const effectiveView: OutputView =
    viewingExtracted && extractedText
      ? "extracted"
      : hasResultOutput
        ? safeSavedView
        : extractedText
          ? "extracted"
          : safeSavedView;

  const viewOptions: { label: React.ReactNode; value: OutputView }[] = [];
  if (hasResultOutput) {
    viewOptions.push(
      {
        label: (
          <Space size={4}>
            <EyeOutlined aria-hidden />
            <span>{tMarkdown("viewPreview")}</span>
          </Space>
        ),
        value: "preview",
      },
      {
        label: (
          <Space size={4}>
            <ColumnWidthOutlined aria-hidden />
            <span>{tMarkdown("viewCompare")}</span>
          </Space>
        ),
        value: "compare",
      },
      {
        label: (
          <Space size={4}>
            <CodeOutlined aria-hidden />
            <span>{tMarkdown("viewSource")}</span>
          </Space>
        ),
        value: "source",
      },
    );
  }
  if (extractedText) {
    viewOptions.push({ label: tTranslation("extractedText"), value: "extracted" });
  }

  // 有失败时不自动滚到结果：失败面板在结果上方，滚过去会把「哪几行失败 / 重试」
  // 挤出视野，让一次部分失败看起来像全成功。
  // 取消后保留进度条作为续跑凭据，不把用户带到可能存在的半成品结果上。
  const resultRef = useRevealResult(
    isTranslating,
    hasOutputCard && !(failedCount > 0 || failedLangs.length > 0 || runHadFailures) && !isCancelRequested(),
  );

  // Synchronized scrolling for side-by-side compare panes
  const compareSourceRef = useRef<HTMLDivElement>(null);
  const compareTargetRef = useRef<HTMLDivElement>(null);
  const syncingScrollRef = useRef<"source" | "target" | null>(null);

  const handleCompareScroll = (from: "source" | "target") => {
    if (syncingScrollRef.current && syncingScrollRef.current !== from) return;
    const srcEl = from === "source" ? compareSourceRef.current : compareTargetRef.current;
    const dstEl = from === "source" ? compareTargetRef.current : compareSourceRef.current;
    if (!srcEl || !dstEl) return;
    const srcMax = Math.max(1, srcEl.scrollHeight - srcEl.clientHeight);
    const dstMax = Math.max(0, dstEl.scrollHeight - dstEl.clientHeight);
    const ratio = srcEl.scrollTop / srcMax;
    syncingScrollRef.current = from;
    dstEl.scrollTop = ratio * dstMax;
    requestAnimationFrame(() => {
      syncingScrollRef.current = null;
    });
  };

  /**
   * 翻译函数：
   * 1. 对源文本进行分行和占位符替换；
   * 2. 对每一行根据预设的占位符规则进行分割，只调用翻译 API 翻译非占位符片段；
   * 3. 组装翻译后的行，并最终将占位符还原为原始内容。
   */
  // removeChars 工具:跳过占位符 token,只清理可见译文段(实现在
  // formats/markdown,与 CLI 共用同一份 —— 见调用处注释)
  const applyRemoveChars = (text: string): string => applyRemoveCharsToMarkdown(text, removeChars);

  const performTranslation = async (sourceText: string, fileNameSet?: string, fileIndex?: number, totalFiles?: number) => {
    const targetLangs = getActiveTargetLangs();
    if (multiLanguageMode && targetLangs.length === 0) {
      message.error(tTranslation("noTargetLanguage"));
      // noteFileFailure 已含 markRunHadFailures:不标记的话 runTranslation
      // 返回 true → 绿色"已处理"toast 跟错误 toast 同屏自相矛盾。
      noteFileFailure(fileNameSet);
      return;
    }

    const isSingleFileRun = uploadMode === "single" && (totalFiles ?? 1) <= 1;
    const enableLiveStream = isSingleFileRun;

    // 默认逐文件落盘；ZIP 只在多语言且显式开启时生效，按源大小×语种数预先
    // 判断装不装得下 —— 跑完十分钟才发现装不下，缓存也救不回那段等待。
    const zipWanted = zipMultiLanguage && multiLanguageMode && targetLangs.length > 1;
    const zipActive = zipWanted && checkZipSize(estimateZipBytes(sourceText, targetLangs.length, "markdown"), { message, tTranslation });
    const zipEntries: ZipEntry[] = [];
    const zipLangs: string[] = [];

    const fileName = fileNameSet || multipleFiles[0]?.name || "markdown.md";
    const captureHistory = createTranslationHistoryRecorder("markdown", sourceText);
    // 预览语言:常规跑 = 本轮第一个语言(旧行为);多语言 scoped 重试 = 保持
    // 当前预览的语言 —— 仅当它也在重试范围内时刷新,否则不动预览。
    const previewLang =
      multiLanguageMode && isScopedRetry() && translatedTextLang
        ? targetLangs.includes(translatedTextLang)
          ? translatedTextLang
          : null
        : targetLangs[0];
    const lines = splitTextIntoLines(sourceText);

    const parsed = effectiveRawMode ? null : filterMarkdownLines(lines, mdOptions);

    // 跟踪当前文件是否有任何 lang 翻译失败;末尾合并到 failedFilesRef
    let hasFailedLang = false;

    for (const currentTargetLang of targetLangs) {
      // 取消刹车:translateBatch 的入口守卫本来也会把后续语言逐个抛掉(级联标记
      // → 下面 catch 静默 continue),在这里刹住只是不做那 N 次空转。
      if (isCancelRequested()) break;
      if (enableLiveStream) clearLiveLines();
      const history = captureHistory();
      let translatedTextWithPlaceholders = "";
      try {
        const scope = JSON.stringify([effectiveRawMode, contextAwareActive, mdOptions]);
        const previous = isSingleFileRun && isScopedRetry() ? resultsByLang[currentTargetLang] : undefined;
        const completed = previous?.scope === scope ? previous.completedLines : undefined;
        const softFilled = new Set<number>();
        let translatedSlots: string[];
        if (parsed) {
          const { contentLines, sourceLineNumbers } = parsed;
          // 第一步：收集所有待翻译片段及其位置信息(切分/回填在 lib/translation/formats/markdown，与 CLI 共用)
          const { textsToTranslate, textLineNumbers, lineSegments } = splitMarkdownSegments(contentLines, sourceLineNumbers);

          // 第二步：一次性翻译所有片段（translateBatch 内部已有 pLimit 并发控制）
          const translatedTexts = await translateBatch(textsToTranslate, translationMethod, currentTargetLang, fileIndex, totalFiles, undefined, {
            lineNumbers: textLineNumbers,
            fileName,
            collectSoftFilled: softFilled,
            completedLines: completed,
            onTiming: history.onTiming,
            onLineTranslated: enableLiveStream ? (result) => recordLiveLine(result) : undefined,
          });

          // 第三步：逐片段清理 removeChars(软填片段原样保留),再回填
          translatedSlots = translatedTexts;
          const cleanedTexts = applyRemoveCharsToSegments(translatedTexts, softFilled, removeChars);
          translatedTextWithPlaceholders = mergeMarkdownSegments(lineSegments, cleanedTexts).join("\n");
          translatedTextWithPlaceholders = restorePlaceholders(translatedTextWithPlaceholders, parsed);
        } else {
          // Raw text mode: translate all lines
          const translatedLines = await translateBatch(
            lines,
            translationMethod,
            currentTargetLang,
            fileIndex,
            totalFiles,
            contextAware ? "markdown" : undefined,
            {
              fileName,
              collectSoftFilled: softFilled,
              completedLines: completed,
              onTiming: history.onTiming,
              onLineTranslated: enableLiveStream ? (result) => recordLiveLine(result) : undefined,
            },
          );
          translatedSlots = translatedLines;
          translatedTextWithPlaceholders = mapSkippingSoftFilled(translatedLines, softFilled, applyRemoveChars).join("\n");
        }

        if (isSingleFileRun) {
          const completedLines = softFilled.size ? translatedSlots.map((line, i) => softFilled.has(i) ? undefined : line) : undefined;
          const result = { text: translatedTextWithPlaceholders, sourceText, scope, completedLines };
          setResultsByLang((prev) => ({ ...prev, [currentTargetLang]: result }));
          const draft = editedByLang[currentTargetLang];
          if (previous && draft !== undefined) {
            const merged = mergeReviewedMarkdown(previous.text, result.text, draft);
            translatedTextWithPlaceholders = merged.text;
            setEditedByLang((prev) => ({ ...prev, [currentTargetLang]: merged.text }));
            if (merged.conflicts) message.warning(tTranslation("retryKeptEdits"));
          }
        }
        history.enqueue(translatedTextWithPlaceholders);

        // Create language-specific file name for download
        const langLabel = currentTargetLang;
        const downloadFileName = generateFileName(fileName, langLabel, undefined, multiLanguageMode);

        if (multiLanguageMode || multipleFiles.length > 1) {
          if (zipActive) {
            zipEntries.push({ name: downloadFileName, content: translatedTextWithPlaceholders });
            zipLangs.push(currentTargetLang);
          } else {
            await downloadFile(translatedTextWithPlaceholders, downloadFileName);
            if (isSingleFileRun) {
              setExportedLangs((prev) => (prev.includes(currentTargetLang) ? prev : [...prev, currentTargetLang]));
            }
          }
        }

        if (currentTargetLang === previewLang) {
          setTranslatedTextLang(currentTargetLang);
          setViewingExtracted(false);
        }

        if (!zipActive) recordBatchTarget(currentTargetLang);
        if (multiLanguageMode && currentTargetLang !== targetLangs[targetLangs.length - 1]) {
          await delay(500);
        }
      } catch (error: unknown) {
        // 带上 fileName:整语言失败也要进重试的文件维范围。
        if (reportLangFailure(error, currentTargetLang, undefined, fileName)) hasFailedLang = true;
      }
    }

    if (zipActive && zipEntries.length > 0 && !isDisposed()) {
      const zipWritten = await finalizeBatchZip({
        entries: zipEntries,
        sourceFileName: fileName,
        isRetry: isScopedRetry(),
        hasFailures: isCancelRequested() || hadRunFailures(),
        t,
        tTranslation,
        message,
      });
      if (zipWritten) {
        zipLangs.forEach(recordBatchTarget);
        if (isSingleFileRun) {
          setExportedLangs((prev) => Array.from(new Set([...prev, ...zipLangs])));
        }
      }
      if (!zipWritten) {
        noteFileFailure(fileName, zipLangs);
        return;
      }
    }
    if (hasFailedLang) noteFileFailure(fileName);
  };

  // Single-file translation just shows the result (no per-file export toast), so confirm
  // completion here — only when the run fully succeeded (runTranslation returns false if
  // any line/lang failed, so we don't contradict the failure panel/error toast).
  const handleSingleTranslate = async () => {
    const ok = await runTranslation(performTranslation, sourceText);
    if (ok) message.success(t("textProcessed"));
  };

  const handleExportFile = () => {
    const uploadFileName = multipleFiles[0]?.name || "markdown.md";
    const fileName = generateFileName(uploadFileName, activeResultLang, undefined, multiLanguageMode);
    void exportFile(activeResultText, fileName);
  };

  const handleExportAllFiles = async () => {
    if (availableResultLangs.length === 0) return;
    const uploadFileName = multipleFiles[0]?.name || "markdown.md";
    const entries = availableResultLangs.map((lang) => ({
      lang,
      name: generateFileName(uploadFileName, lang, undefined, multiLanguageMode),
      content: editedByLang[lang] ?? resultsByLang[lang]?.text ?? "",
    }));

    const zipWanted = zipMultiLanguage && entries.length > 1;
    if (zipWanted && checkZipSize(zipEntriesBytes(entries))) {
      const written = await finalizeBatchZip({
        entries,
        sourceFileName: uploadFileName,
        isRetry: false,
        hasFailures: false,
        t,
        tTranslation,
        message,
      });
      if (written) return;
    }

    const exportedFiles: string[] = [];
    const failedEntries: typeof entries = [];
    for (const entry of entries) {
      try {
        const written = await downloadFile(entry.content, entry.name);
        exportedFiles.push(written.fileName);
      } catch (error) {
        console.error("Export failed:", error);
        failedEntries.push(entry);
      }
    }

    if (exportedFiles.length === 0) {
      message.error(failedEntries.map(({ name }) => t("exportFailed", { fileName: name })).join(" · "), 10);
      return;
    }
    const summary = `${tTranslation("batchFilesExported", { count: exportedFiles.length })} · ${exportedFiles.join(", ")}`;
    if (failedEntries.length > 0) {
      const items = failedEntries.map(({ lang }) => targetOptions.find((option) => option.value === lang)?.label ?? lang).join(", ");
      message.warning(`${summary} · ${tTranslation("partialExportFailed", { items })}`, 10);
    } else {
      message.success(summary, 10);
    }
  };

  const handleExtractText = () => {
    if (!sourceText.trim()) {
      message.warning(t("noSourceText"));
      return;
    }
    const lines = splitTextIntoLines(sourceText);
    const { contentLines } = filterMarkdownLines(lines, mdOptions);
    let extracted = contentLines.join("\n");
    setTaggedText(extracted);
    extracted = extracted.replace(PLACEHOLDER_REPLACE_REGEX, "");
    // 移除 Markdown 加粗符号，保留加粗文本内容
    extracted = extracted.replace(/\*\*(.*?)\*\*/g, "$1");
    setExtractedText(extracted);
    setViewingExtracted(true);
    copyToClipboard(extracted, tTranslation("textExtracted"));
  };

  const handleStartTranslate = () => {
    setExportedLangs([]);
    setEditedByLang({});
    setViewingExtracted(false);
    if (uploadMode === "single") {
      setResultsByLang({});
      setSelectedResultLang(null);
      return handleSingleTranslate();
    }
    return runBatchTranslation(performTranslation, multipleFiles, readFile, tTranslation("noFileUploaded"));
  };

  const retryTranslation = () => {
    if (uploadMode !== "single") {
      return runRetry(() => runBatchTranslation(performTranslation, multipleFiles, readFile, tTranslation("noFileUploaded")));
    }
    if (Object.values(resultsByLang).some((result) => result.sourceText !== sourceText)) {
      return handleStartTranslate();
    }
    return runRetry(handleSingleTranslate);
  };

  const currentLangLabel =
    runContext.targetLang && ((multiLanguageMode && targetLanguages.length > 1) || (runContext.targetCount ?? 0) > 1)
      ? (targetOptions.find((option) => option.value === runContext.targetLang)?.label ?? runContext.targetLang)
      : undefined;

  const isRunActiveOrStopped = isTranslating || runCancelled || (progressPercent > 0 && progressPercent < 100);

  const toggleMdOption = (key: keyof typeof mdOptions) => {
    setMdOptions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const activeLangLabel =
    activeResultLang && (multiLanguageMode && targetLanguages.length > 1)
      ? (targetOptions.find((option) => option.value === activeResultLang)?.label ?? activeResultLang)
      : undefined;

  return (
    <Spin spinning={isFileProcessing} description={t("pleaseWait")} size="large">
      <div className={styles.workspace}>
        <div className={styles.workbenchGrid}>
          {/* Left Column: Upload, Live Structure Inspector & Run Dock */}
          <div className={styles.paneCol}>
            <UploadSourceCard
              upload={upload}
              stats={sourceStats}
              fileTypes={uploadFileTypes}
              formatsHint={uploadFileTypes.fullLabel}
              multiFile
              textDirection="auto"
              locked={isTranslating}
              onClear={clearResults}
              onSourceChange={clearResults}>
              {uploadMode === "single" && sourceInspection && (
                <div className={styles.inspectionBar}>
                  <div className={styles.inspectionMeta}>
                    <span className={styles.formatBadge}>{sourceFormatBadge}</span>
                    <span className={styles.metaStat}>
                      {sourceInspection.countKind === "lines"
                        ? tMarkdown("inspectLines", { count: sourceInspection.translatableCount })
                        : tMarkdown("inspectSegments", { count: sourceInspection.translatableCount })}
                    </span>

                    {effectiveRawMode ? (
                      <span className={styles.inspectRawPill}>
                        <ThunderboltOutlined aria-hidden />
                        <span>{tMarkdown("inspectRawHint")}</span>
                      </span>
                    ) : (
                      <>
                        {sourceInspection.frontmatterCount > 0 && (
                          <button
                            type="button"
                            disabled={isTranslating}
                            aria-pressed={mdOptions.translateFrontmatter}
                            className={`${styles.inspectChip} ${mdOptions.translateFrontmatter ? styles.inspectChipActive : styles.inspectChipProtected}`}
                            onClick={() => toggleMdOption("translateFrontmatter")}>
                            <span>{tMarkdown("inspectFrontmatter")}</span>
                            <span className={styles.inspectChipState}>
                              {mdOptions.translateFrontmatter ? tMarkdown("inspectTranslateBadge") : tMarkdown("inspectProtectedBadge")}
                            </span>
                          </button>
                        )}
                        {sourceInspection.multilineCodeCount > 0 && (
                          <button
                            type="button"
                            disabled={isTranslating}
                            aria-pressed={mdOptions.translateMultilineCode}
                            className={`${styles.inspectChip} ${mdOptions.translateMultilineCode ? styles.inspectChipActive : styles.inspectChipProtected}`}
                            onClick={() => toggleMdOption("translateMultilineCode")}>
                            <span>{tMarkdown("inspectCodeBlocks", { count: sourceInspection.multilineCodeCount })}</span>
                            <span className={styles.inspectChipState}>
                              {mdOptions.translateMultilineCode ? tMarkdown("inspectTranslateBadge") : tMarkdown("inspectProtectedBadge")}
                            </span>
                          </button>
                        )}
                        {sourceInspection.latexCount > 0 && (
                          <button
                            type="button"
                            disabled={isTranslating}
                            aria-pressed={mdOptions.translateLatex}
                            className={`${styles.inspectChip} ${mdOptions.translateLatex ? styles.inspectChipActive : styles.inspectChipProtected}`}
                            onClick={() => toggleMdOption("translateLatex")}>
                            <span>{tMarkdown("inspectLatex", { count: sourceInspection.latexCount })}</span>
                            <span className={styles.inspectChipState}>
                              {mdOptions.translateLatex ? tMarkdown("inspectTranslateBadge") : tMarkdown("inspectProtectedBadge")}
                            </span>
                          </button>
                        )}
                        {sourceInspection.linkCount > 0 && (
                          <button
                            type="button"
                            disabled={isTranslating}
                            aria-pressed={mdOptions.translateLinkText}
                            className={`${styles.inspectChip} ${mdOptions.translateLinkText ? styles.inspectChipActive : styles.inspectChipProtected}`}
                            onClick={() => toggleMdOption("translateLinkText")}>
                            <span>{tMarkdown("inspectLinks", { count: sourceInspection.linkCount })}</span>
                            <span className={styles.inspectChipState}>
                              {mdOptions.translateLinkText ? tMarkdown("inspectTranslateBadge") : tMarkdown("inspectProtectedBadge")}
                            </span>
                          </button>
                        )}
                      </>
                    )}
                  </div>

                  <Button
                    type="text"
                    size="small"
                    disabled={isTranslating}
                    onClick={handleExtractText}
                    icon={<FormatPainterOutlined aria-hidden />}
                    className={styles.extractBtn}>
                    {tTranslation("extractText")}
                  </Button>
                </div>
              )}
            </UploadSourceCard>

            {!isRunActiveOrStopped && (
              <div className={styles.actionFooter}>
                <Button
                  type="primary"
                  size="large"
                  block
                  icon={<GlobalOutlined aria-hidden />}
                  className={styles.translateBtn}
                  onClick={handleStartTranslate}>
                  {multiLanguageMode ? `${tTranslation("translate")} | ${joinLanguageCount(tTranslation("totalLanguages"), targetLanguages.length || 0)}` : tTranslation("translate")}
                </Button>
              </div>
            )}

            <TranslationProgressStrip
              cancelled={runCancelled}
              isTranslating={isTranslating}
              percent={progressPercent}
              onCancel={requestCancel}
              onResume={handleStartTranslate}
              resumable={useCache}
              onDismiss={resetProgress}
              multiLanguageMode={multiLanguageMode}
              targetLanguageCount={targetLanguages.length}
              failed={failedCount > 0 || failedLangs.length > 0 || runHadFailures}
              lineFailures={failedCount > 0}
              currentCount={progressInfo.current}
              totalCount={progressInfo.total}
              runContext={runContext}
              currentLangLabel={currentLangLabel}
              batchSummary={uploadMode === "multiple" ? batchSummary : null}>
              {isTranslating && uploadMode === "single" && (
                <LiveTranslationResults
                  storageKey="md-translator-liveExpanded"
                  waitingLabel={tMarkdown("liveWaiting")}
                  noneSucceededLabel={tMarkdown("liveNoneSucceeded")}
                  store={liveLinesStore}
                  processedCount={progressInfo.current}
                />
              )}
            </TranslationProgressStrip>
          </div>

          {/* Right Column: Conflict-Free Craft Studio Configuration */}
          <div className={styles.paneCol}>
            <Card
              title={t("configuration")}
              extra={
                <Space size={4}>
                  <TranslationSettingsExport disabled={isTranslating} onExport={exportSettings} />
                  <Tooltip title={tTranslation("importSettingTooltip")}>
                    <Button
                      type="text"
                      icon={<ImportOutlined aria-hidden />}
                      size="small"
                      disabled={isTranslating}
                      onClick={async () => {
                        await importSettings();
                      }}
                      aria-label={tTranslation("importSettingTooltip")}
                    />
                  </Tooltip>
                </Space>
              }>
              <Form layout="vertical" className="w-full !mb-3">
                <LanguageSelector
                  sourceLanguage={sourceLanguage}
                  targetLanguage={targetLanguage}
                  targetLanguages={targetLanguages}
                  multiLanguageMode={multiLanguageMode}
                  handleLanguageChange={handleLanguageChange}
                  handleSwapLanguages={handleSwapLanguages}
                  setTargetLanguages={setTargetLanguages}
                  setMultiLanguageMode={setMultiLanguageMode}
                  onOpenBatchMultiLang={() => setMultiLangModalOpen(true)}
                  translationMethod={translationMethod}
                  disabled={isTranslating}
                />
              </Form>

              <ApiStatusBlock disabled={isTranslating} />

              {LLM_MODELS.includes(translationMethod) && (
                <ContextTranslationBlock compact enabled={contextAware} onEnabledChange={setContextAware} disabled={isTranslating} />
              )}

              <div className={styles.optionSection}>
                <div className={styles.sectionHeaderRow}>
                  <div className={styles.sectionHeading}>
                    <FileMarkdownOutlined aria-hidden />
                    <span>{tMarkdown("translationOptions")}</span>
                  </div>
                  {contextAwareActive && (
                    <span className={styles.modeBadge}>{tMarkdown("rawTranslationMode")}</span>
                  )}
                </div>

                {contextAwareActive ? (
                  <div className={styles.modeNotice}>
                    <InfoCircleOutlined aria-hidden style={{ marginTop: 2, flexShrink: 0 }} />
                    <span>{tMarkdown("contextAwareRawNote")}</span>
                  </div>
                ) : (
                  <>
                    <Segmented
                      block
                      size="small"
                      disabled={isTranslating}
                      value={rawMode ? "raw" : "structured"}
                      onChange={(value) => setRawMode(value === "raw")}
                      options={[
                        { label: tMarkdown("preserveFormatMode"), value: "structured" },
                        {
                          label: (
                            <Tooltip title={tMarkdown("rawTranslationModeTooltip")}>
                              <span>{tMarkdown("rawTranslationMode")}</span>
                            </Tooltip>
                          ),
                          value: "raw",
                        },
                      ]}
                    />

                    {rawMode ? (
                      <div className={styles.modeNotice}>
                        <ThunderboltOutlined aria-hidden style={{ marginTop: 2, flexShrink: 0 }} />
                        <span>{tMarkdown("rawTranslationModeTooltip")}</span>
                      </div>
                    ) : (
                      <>
                        <div className={styles.toggleGrid}>
                          <label
                            className={`${styles.toggleTile} ${mdOptions.translateFrontmatter ? styles.toggleTileChecked : ""} ${isTranslating ? styles.toggleTileDisabled : ""}`}>
                            <Tooltip title={tMarkdown("tFrontmatterTooltip")}>
                              <span className={styles.toggleLabel}>{tMarkdown("tFrontmatter")}</span>
                            </Tooltip>
                            <Switch
                              disabled={isTranslating}
                              size="small"
                              checked={mdOptions.translateFrontmatter}
                              onChange={(checked) => setMdOptions((prev) => ({ ...prev, translateFrontmatter: checked }))}
                              aria-label={tMarkdown("tFrontmatter")}
                            />
                          </label>

                          <label
                            className={`${styles.toggleTile} ${mdOptions.translateMultilineCode ? styles.toggleTileChecked : ""} ${isTranslating ? styles.toggleTileDisabled : ""}`}>
                            <Tooltip title={tMarkdown("tCodeBlocksTooltip")}>
                              <span className={styles.toggleLabel}>{tMarkdown("tCodeBlocks")}</span>
                            </Tooltip>
                            <Switch
                              disabled={isTranslating}
                              size="small"
                              checked={mdOptions.translateMultilineCode}
                              onChange={(checked) => setMdOptions((prev) => ({ ...prev, translateMultilineCode: checked }))}
                              aria-label={tMarkdown("tCodeBlocks")}
                            />
                          </label>

                          <label
                            className={`${styles.toggleTile} ${mdOptions.translateLatex ? styles.toggleTileChecked : ""} ${isTranslating ? styles.toggleTileDisabled : ""}`}>
                            <Tooltip title={tMarkdown("tLatexTooltip")}>
                              <span className={styles.toggleLabel}>{tMarkdown("tLatex")}</span>
                            </Tooltip>
                            <Switch
                              disabled={isTranslating}
                              size="small"
                              checked={mdOptions.translateLatex}
                              onChange={(checked) => setMdOptions((prev) => ({ ...prev, translateLatex: checked }))}
                              aria-label={tMarkdown("tLatex")}
                            />
                          </label>

                          <label
                            className={`${styles.toggleTile} ${mdOptions.translateLinkText ? styles.toggleTileChecked : ""} ${isTranslating ? styles.toggleTileDisabled : ""}`}>
                            <span className={styles.toggleLabel}>{tMarkdown("tLinkText")}</span>
                            <Switch
                              disabled={isTranslating}
                              size="small"
                              checked={mdOptions.translateLinkText}
                              onChange={(checked) => setMdOptions((prev) => ({ ...prev, translateLinkText: checked }))}
                              aria-label={tMarkdown("tLinkText")}
                            />
                          </label>
                        </div>

                        <div className={styles.autoProtectedNote}>
                          <SafetyCertificateOutlined aria-hidden style={{ marginTop: 2, flexShrink: 0, color: token.colorTextTertiary }} />
                          <span>{tMarkdown("autoProtectedNote")}</span>
                        </div>
                      </>
                    )}
                  </>
                )}

                {multiLanguageMode && (
                  <div className={styles.subDivider}>
                    <ToggleRow label={tTranslation("zipMultiLanguage")} tooltip={tTranslation("zipMultiLanguageTooltip")}>
                      <Switch size="small" checked={zipMultiLanguage} onChange={setZipMultiLanguage} disabled={isTranslating} aria-label={tTranslation("zipMultiLanguage")} />
                    </ToggleRow>
                  </div>
                )}
              </div>

              <Collapse
                ghost
                size="small"
                className={styles.advancedCollapse}
                activeKey={advancedOpen ? ["advanced"] : []}
                onChange={(keys) => setAdvancedOpen(Array.isArray(keys) ? keys.includes("advanced") : keys === "advanced")}
                items={[
                  {
                    key: "advanced",
                    label: (
                      <Space>
                        <ControlOutlined aria-hidden />
                        <Text strong>{t("advancedSettings")}</Text>
                      </Space>
                    ),
                    children: (
                      <AdvancedTranslationSettings
                        disabled={isTranslating}
                        customFileName={customFileName}
                        setCustomFileName={setCustomFileName}
                        removeChars={removeChars}
                        setRemoveChars={setRemoveChars}
                        retryCount={retryCount}
                        setRetryCount={setRetryCount}
                        requestTimeoutSec={requestTimeoutSec}
                        setRequestTimeoutSec={setRequestTimeoutSec}
                        useCache={useCache}
                        setUseCache={setUseCache}
                        singleFileMode={singleFileMode}
                        setSingleFileMode={setSingleFileMode}
                      />
                    ),
                  },
                ]}
              />
            </Card>
          </div>
        </div>

        {/* Partial-failure panel: auto-retried once, still-failed lines kept originals */}
        <TranslateFailurePanel
          count={failedCount}
          lines={failedLines}
          failedLangs={failedLangs}
          reason={failedReason}
          disabled={isTranslating}
          onRetry={retryTranslation}
        />

        {/* Unified Bottom Output Workbench */}
        {uploadMode === "single" && (hasOutputCard || showExportedSummary) && (
          <div className={styles.resultSection} ref={resultRef}>
            {showExportedSummary && (
              <div
                className={styles.exportedBanner}
                style={{
                  borderColor: token.colorSuccessBorder,
                  borderInlineStart: `3px solid ${token.colorSuccess}`,
                }}>
                <CheckCircleFilled aria-hidden style={{ color: token.colorSuccess, fontSize: 16, flexShrink: 0 }} />
                <span className={styles.exportedSummary}>
                  {`${t("exportedFile")}: `}
                  {exportedSummaryLangs.map((code) => (
                    <Tag key={code} color="success" className={styles.exportedLangChip}>
                      {targetOptions.find((option) => option.value === code)?.label ?? code}
                    </Tag>
                  ))}
                </span>
              </div>
            )}

            {hasOutputCard && (
              <section className={styles.outputCard}>
                <div className={styles.outputHeader}>
                  <div className={styles.outputTitleGroup}>
                    <span aria-hidden className={styles.accentDot} />
                    {viewOptions.length > 1 ? (
                      <Segmented
                        size="small"
                        value={effectiveView}
                        onChange={(v) => {
                          const next = v as OutputView;
                          if (next === "extracted") {
                            setViewingExtracted(true);
                          } else {
                            setViewingExtracted(false);
                            setSavedOutputView(next);
                          }
                        }}
                        options={viewOptions}
                      />
                    ) : (
                      <span className={styles.outputTitle}>
                        {effectiveView === "extracted" ? tTranslation("extractedText") : tTranslation("translationResult")}
                      </span>
                    )}
                    {effectiveView !== "extracted" && activeLangLabel && (
                      <Tag style={{ margin: 0 }}>{activeLangLabel}</Tag>
                    )}
                    {effectiveView !== "extracted" && isActiveResultEdited && (
                      <Tag color="processing" style={{ margin: 0 }}>
                        {tMarkdown("editedBadge")}
                      </Tag>
                    )}
                  </div>

                  <div className={styles.outputActions}>
                    {effectiveView === "extracted" ? (
                      <>
                        <Button size="small" icon={<CopyOutlined aria-hidden />} onClick={() => copyToClipboard(extractedText)}>
                          {t("copy")}
                        </Button>
                        <Button size="small" icon={<CopyOutlined aria-hidden />} onClick={() => copyToClipboard(taggedText)}>
                          {tMarkdown("textWithPlaceholders")}
                        </Button>
                      </>
                    ) : (
                      <>
                        {isActiveResultEdited && activeResultLang && (
                          <Button
                            size="small"
                            icon={<UndoOutlined aria-hidden />}
                            onClick={() =>
                              setEditedByLang((prev) => {
                                const next = { ...prev };
                                delete next[activeResultLang];
                                return next;
                              })
                            }>
                            {tMarkdown("resetEdits")}
                          </Button>
                        )}
                        <Button size="small" icon={<CopyOutlined aria-hidden />} onClick={() => copyToClipboard(activeResultText)}>
                          {t("copy")}
                        </Button>
                        <Button
                          type={availableResultLangs.length <= 1 ? "primary" : "default"}
                          size="small"
                          icon={<DownloadOutlined aria-hidden />}
                          onClick={handleExportFile}>
                          {t("exportFile")}
                        </Button>
                        {availableResultLangs.length > 1 && (
                          <Button type="primary" size="small" icon={<ExportOutlined aria-hidden />} onClick={handleExportAllFiles}>
                            {tTranslation("exportAllFile")}
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {effectiveView !== "extracted" && availableResultLangs.length > 1 && (
                  <div className={styles.langTabStrip} role="group" aria-label={tTranslation("targetLanguage")}>
                    {availableResultLangs.map((langCode) => {
                      const langLabel = targetOptions.find((option) => option.value === langCode)?.label ?? langCode;
                      const isActive = langCode === activeResultLang;
                      const isEdited = editedByLang[langCode] !== undefined && editedByLang[langCode] !== resultsByLang[langCode]?.text;
                      return (
                        <button
                          type="button"
                          key={langCode}
                          className={`${styles.langTab} ${isActive ? styles.langTabActive : ""}`}
                          aria-pressed={isActive}
                          onClick={() => setSelectedResultLang(langCode)}>
                          <span>{langLabel}</span>
                          {isEdited && <span aria-label={tMarkdown("editedBadge")}>•</span>}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className={styles.outputBody}>
                  {effectiveView === "preview" && hasResultOutput && (
                    <>
                      <div className={styles.previewSurface}>
                        <MarkdownPreview content={activeResultText} dir={getLangDir(activeResultLang)} />
                      </div>
                      <StatsFooter charCount={resultStats.charCount} lineCount={resultStats.lineCount} isReadOnly={resultStats.isTooLong} />
                    </>
                  )}

                  {effectiveView === "compare" && hasResultOutput && (
                    <>
                      <div className={styles.compareToolbar}>
                        <Segmented
                          size="small"
                          value={compareMode}
                          onChange={(value) => setCompareMode(value as CompareMode)}
                          options={[
                            { label: tMarkdown("compareRendered"), value: "rendered" },
                            { label: tMarkdown("compareRaw"), value: "raw" },
                          ]}
                        />
                        <Tooltip title={tMarkdown("autoProtectedNote")}>
                          <QuestionCircleOutlined aria-hidden style={{ color: token.colorTextTertiary }} />
                        </Tooltip>
                      </div>
                      <div className={styles.compareGrid}>
                        <div className={styles.comparePane}>
                          <div className={styles.comparePaneHead}>
                            <span>{tMarkdown("compareSourceHeading")}</span>
                          </div>
                          <div
                            ref={compareSourceRef}
                            onScroll={() => handleCompareScroll("source")}
                            className={styles.comparePaneBody}>
                            {compareMode === "rendered" ? (
                              <MarkdownPreview content={comparedSourceText} dir="auto" sourceView="compareRaw" />
                            ) : (
                              <pre dir="auto" className={styles.compareRawPre}>
                                {comparedSourceText}
                              </pre>
                            )}
                          </div>
                        </div>

                        <div className={styles.comparePane}>
                          <div className={styles.comparePaneHead}>
                            <span>{tMarkdown("compareTranslatedHeading")}</span>
                            {activeLangLabel && <Tag style={{ margin: 0 }}>{activeLangLabel}</Tag>}
                          </div>
                          <div
                            ref={compareTargetRef}
                            onScroll={() => handleCompareScroll("target")}
                            className={styles.comparePaneBody}>
                            {compareMode === "rendered" ? (
                              <MarkdownPreview content={activeResultText} dir={getLangDir(activeResultLang)} sourceView="compareRaw" />
                            ) : (
                              <pre dir={getLangDir(activeResultLang)} className={styles.compareRawPre}>
                                {activeResultText}
                              </pre>
                            )}
                          </div>
                        </div>
                      </div>
                      <StatsFooter charCount={resultStats.charCount} lineCount={resultStats.lineCount} isReadOnly={resultStats.isTooLong} />
                    </>
                  )}

                  {effectiveView === "source" && hasResultOutput && (
                    <>
                      <TextArea
                        value={resultStats.isTooLong ? resultStats.displayText : activeResultText}
                        onChange={(e) => {
                          if (!activeResultLang || resultStats.isTooLong) return;
                          const nextValue = e.target.value;
                          setEditedByLang((prev) => ({ ...prev, [activeResultLang]: nextValue }));
                        }}
                        dir={getLangDir(activeResultLang)}
                        rows={12}
                        readOnly={resultStats.isTooLong}
                        aria-label={tTranslation("translationResult")}
                        className={styles.rawTextarea}
                      />
                      <StatsFooter charCount={resultStats.charCount} lineCount={resultStats.lineCount} isReadOnly={resultStats.isTooLong} />
                    </>
                  )}

                  {effectiveView === "extracted" && extractedText && (
                    <>
                      <TextArea
                        value={extractedStats.isTooLong ? extractedStats.displayText : extractedText}
                        dir="auto"
                        rows={10}
                        readOnly
                        aria-label={tTranslation("extractedText")}
                        className={styles.rawTextarea}
                      />
                      <StatsFooter charCount={extractedStats.charCount} lineCount={extractedStats.lineCount} isReadOnly={extractedStats.isTooLong} />
                    </>
                  )}
                </div>
              </section>
            )}
          </div>
        )}
      </div>

      {multiLangModalOpen && (
        <MultiLanguageSettingsModal
          open={multiLangModalOpen}
          onClose={() => setMultiLangModalOpen(false)}
          targetLanguages={targetLanguages}
          setTargetLanguages={setTargetLanguages}
          setMultiLanguageMode={setMultiLanguageMode}
          sourceLanguage={sourceLanguage}
        />
      )}
    </Spin>
  );
};

export default MDTranslator;
