"use client";

import React, { useState } from "react";
import { Flex, Card, Button, Typography, Form, Space, App, Tooltip, Spin, Switch, Collapse, Segmented, Input } from "antd";
import { FormatPainterOutlined, GlobalOutlined, ImportOutlined, InfoCircleOutlined, FileMarkdownOutlined, ControlOutlined, CopyOutlined, DownloadOutlined } from "@ant-design/icons";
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
import { estimateZipBytes, finalizeBatchZip, ZIP_MAX_ESTIMATED_BYTES, type ZipEntry } from "@/app/hooks/translation/batchZip";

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
import styles from "../translateWorkbench.module.css";

const MultiLanguageSettingsModal = dynamic(() => import("@/app/components/MultiLanguageSettingsModal"), { ssr: false });

const { Text } = Typography;
const { TextArea } = Input;

const uploadFileTypes = getFileTypePresetConfig("markdownText");
type OutputView = "translated" | "extracted";

const MDTranslator = () => {
  const tMarkdown = useTranslations("MDTranslator");
  const t = useTranslations("common");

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
    translatedText,
    setTranslatedText,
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

  const sourceStats = useTextStats(sourceText);
  const resultStats = useTextStats(translatedText);
  const hasVisibleResult = uploadMode === "single" && Boolean(translatedText && !(multiLanguageMode && targetLanguages.length > 1));
  // 有失败时不自动滚到结果：失败面板在结果上方，滚过去会把「哪几行失败 / 重试」
  // 挤出视野，让一次部分失败看起来像全成功。
  // 取消后保留进度条作为续跑凭据，不把用户带到可能存在的半成品结果上。
  const resultRef = useRevealResult(isTranslating, hasVisibleResult && !(failedCount > 0 || failedLangs.length > 0 || runHadFailures) && !isCancelRequested());

  const [taggedText, setTaggedText] = useState("");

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
  const [multiLangModalOpen, setMultiLangModalOpen] = useState(false);
  // 提取出的纯文本预览 — tool-local,不放在共享 TranslationContext 里。
  const [extractedText, setExtractedText] = useState("");
  const [preferredView, setPreferredView] = useState<OutputView>("translated");
  // 多语言下 translatedText 是预览语种而非主 targetLanguage，不记的话导出文件名会标错语种
  const [translatedTextLang, setTranslatedTextLang] = useState<string | null>(null);
  const { customFileName, setCustomFileName, generateFileName } = useExportFilename("md-translator");

  useResetOnSourceChange(sourceText, () => setExtractedText(""));

  const clearResults = () => {
    resetProgress();
    setTranslatedText("");
    setTranslatedTextLang(null);
    setPreferredView("translated");
    clearFailures();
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
      message.error(t("noTargetLanguage"));
      // noteFileFailure 已含 markRunHadFailures:不标记的话 runTranslation
      // 返回 true → 绿色"已处理"toast 跟错误 toast 同屏自相矛盾。
      noteFileFailure(fileNameSet);
      return;
    }

    // 默认逐文件落盘；ZIP 只在多语言且显式开启时生效，按源大小×语种数预先
    // 判断装不装得下 —— 跑完十分钟才发现装不下，缓存也救不回那段等待。
    const zipWanted = zipMultiLanguage && multiLanguageMode && targetLangs.length > 1;
    const estimatedZipBytes = zipWanted ? estimateZipBytes(sourceText, targetLangs.length, "markdown") : 0;
    const zipActive = zipWanted && estimatedZipBytes <= ZIP_MAX_ESTIMATED_BYTES;
    const zipEntries: ZipEntry[] = [];
    const zipLangs: string[] = [];
    if (zipWanted && !zipActive) {
      message.warning(
        t("zipTooLarge", {
          size: Math.ceil(estimatedZipBytes / (1024 * 1024)),
          limit: Math.ceil(ZIP_MAX_ESTIMATED_BYTES / (1024 * 1024)),
        }),
        10,
      );
    }

    const fileName = fileNameSet || multipleFiles[0]?.name || "markdown.md";
    const captureHistory = createTranslationHistoryRecorder("markdown", sourceText);
    // 预览语言:常规跑 = 本轮第一个语言(旧行为);多语言 scoped 重试 = 保持
    // 当前预览的语言 —— 仅当它也在重试范围内时刷新,否则不动预览。不加这条,
    // 重试会把用户正在看的 targetLangs[0](现在是第一个【失败】语言)静默
    // 换掉。单语言模式恒取 targetLangs[0]:换过目标语言的重试也要把新结果
    // 显示出来(预览是单语言模式唯一的输出)。
    const previewLang = multiLanguageMode && isScopedRetry() && translatedTextLang ? (targetLangs.includes(translatedTextLang) ? translatedTextLang : null) : targetLangs[0];
    const lines = splitTextIntoLines(sourceText);

    const parsed = effectiveRawMode ? null : filterMarkdownLines(lines, mdOptions);

    // 跟踪当前文件是否有任何 lang 翻译失败;末尾合并到 failedFilesRef
    let hasFailedLang = false;

    for (const currentTargetLang of targetLangs) {
      // 取消刹车:translateBatch 的入口守卫本来也会把后续语言逐个抛掉(级联标记
      // → 下面 catch 静默 continue),在这里刹住只是不做那 N 次空转。
      if (isCancelRequested()) break;
      const history = captureHistory();
      let translatedTextWithPlaceholders = "";
      try {
        if (parsed) {
          const { contentLines, sourceLineNumbers } = parsed;
          // 对每一行进行处理，分割占位符与普通文本，仅翻译普通文本部分。不处理加粗文本格式，否则对语义伤害较大。
          // 第一步：收集所有待翻译片段及其位置信息(切分/回填在 lib/translation/formats/markdown，与 CLI 共用)
          const { textsToTranslate, textLineNumbers, lineSegments } = splitMarkdownSegments(contentLines, sourceLineNumbers);

          // 第二步：一次性翻译所有片段（translateBatch 内部已有 pLimit 并发控制）
          const softFilled = new Set<number>();
          const translatedTexts = await translateBatch(textsToTranslate, translationMethod, currentTargetLang, fileIndex, totalFiles, undefined, { lineNumbers: textLineNumbers, fileName, collectSoftFilled: softFilled, onTiming: history.onTiming });

          // 第三步：逐片段清理 removeChars(软填片段原样保留),再回填
          // removeChars 必须在占位符还原【之前】应用,且跳过占位符 token 本身
          // —— 还原后应用会损坏受保护的代码块/链接/LaTeX;字符命中 <<<…>>>
          // 会毁掉占位符导致泄漏。合并【之前】做:合并后的字符串里定位不到软填
          // 片段的边界,只能整行豁免,同行成功译出的片段会跟着留下 removeChars
          // 字符(共用助手,CLI markdown handler 走同一份)。
          const cleanedTexts = applyRemoveCharsToSegments(translatedTexts, softFilled, removeChars);
          translatedTextWithPlaceholders = mergeMarkdownSegments(lineSegments, cleanedTexts).join("\n");

          // 单次正则扫描 + Map 查表还原所有占位符 (O(text.length))。
          // 因为占位符自带 <<<...>>> 分隔符,literal 比较不会发生 prefix 重叠,
          // 不再需要 sort by 长度;函数 callback 形式的 replace 不解析 $$,
          // LATEX 也不需要 $$ 转义。
          translatedTextWithPlaceholders = restorePlaceholders(translatedTextWithPlaceholders, parsed);
        } else {
          // Raw text mode: translate all lines
          // If context mode is enabled, use context-aware translation with markdown type
          // (lines 就是完整物理行数组,行号走 i+1 默认值,只需带上文件名)
          const rawSoftFilled = new Set<number>();
          const translatedLines = await translateBatch(lines, translationMethod, currentTargetLang, fileIndex, totalFiles, contextAware ? "markdown" : undefined, { fileName, collectSoftFilled: rawSoftFilled, onTiming: history.onTiming });
          // raw 模式下 1:1 对应,软填行逐行跳过。
          translatedTextWithPlaceholders = mapSkippingSoftFilled(translatedLines, rawSoftFilled, applyRemoveChars).join("\n");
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
          }
        }

        if (currentTargetLang === previewLang) {
          setTranslatedText(translatedTextWithPlaceholders);
          setTranslatedTextLang(currentTargetLang);
          setPreferredView("translated");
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
        message,
      });
      if (zipWritten) zipLangs.forEach(recordBatchTarget);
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
    // ResultCard 只在 translatedText 非空时渲染,而 translatedText 写入必伴随 lang 同帧 setState,
    // 所以 handleExportFile 触发时 translatedTextLang 必非 null —— ?? 仅作类型收窄兜底
    const langLabel = translatedTextLang ?? targetLanguage;
    const fileName = generateFileName(uploadFileName, langLabel, undefined, multiLanguageMode);
    void exportFile(translatedText, fileName);
  };

  const handleExtractText = () => {
    if (!sourceText.trim()) {
      message.warning(t("noSourceText"));
      return;
    }
    const lines = splitTextIntoLines(sourceText);
    const { contentLines } = filterMarkdownLines(lines, mdOptions);
    let extractedText = contentLines.join("\n");
    setTaggedText(extractedText);
    extractedText = extractedText.replace(PLACEHOLDER_REPLACE_REGEX, "");
    // 移除 Markdown 加粗符号，保留加粗文本内容
    extractedText = extractedText.replace(/\*\*(.*?)\*\*/g, "$1");
    setExtractedText(extractedText);
    setPreferredView("extracted");
    copyToClipboard(extractedText, t("textExtracted"));
  };

  const effectiveView: OutputView = preferredView === "extracted" && extractedText ? "extracted" : hasVisibleResult ? "translated" : "extracted";
  const hasOutputCard = uploadMode === "single" && (hasVisibleResult || Boolean(extractedText));
  const viewOptions: { label: string; value: OutputView }[] = [];
  if (hasVisibleResult) viewOptions.push({ label: t("translationResult"), value: "translated" });
  if (extractedText) viewOptions.push({ label: t("extractedText"), value: "extracted" });

  const handleStartTranslate = () => (uploadMode === "single" ? handleSingleTranslate() : runBatchTranslation(performTranslation, multipleFiles, readFile, t("noFileUploaded")));

  const currentLangLabel =
    runContext.targetLang && (multiLanguageMode && targetLanguages.length > 1 || (runContext.targetCount ?? 0) > 1)
      ? (targetOptions.find((option) => option.value === runContext.targetLang)?.label ?? runContext.targetLang)
      : undefined;

  const isRunActiveOrStopped = isTranslating || runCancelled || (progressPercent > 0 && progressPercent < 100);

  return (
    <Spin spinning={isFileProcessing} description={t("pleaseWait")} size="large">
      <div className={styles.workspace}>
        <div className={styles.workbenchGrid}>
          {/* Left Column: Upload and Main Actions */}
          <div className={styles.paneCol}>
            <UploadSourceCard upload={upload} stats={sourceStats} fileTypes={uploadFileTypes} formatsHint={uploadFileTypes.fullLabel} multiFile textDirection="auto" locked={isTranslating} onClear={clearResults} onSourceChange={clearResults}>
              {uploadMode === "single" && sourceText.trim() && (
                <div className={styles.sourceUtilityBar}>
                  <Button
                    type="text"
                    size="small"
                    disabled={isTranslating}
                    onClick={handleExtractText}
                    icon={<FormatPainterOutlined aria-hidden />}
                    className={styles.extractBtn}>
                    {t("extractText")}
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
                  {multiLanguageMode ? `${t("translate")} | ${joinLanguageCount(t("totalLanguages"), targetLanguages.length || 0)}` : t("translate")}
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
              batchSummary={uploadMode === "multiple" ? batchSummary : null}
            />
          </div>

          {/* Right Column: Settings and Configuration */}
          <div className={styles.paneCol}>
            <Card
              title={t("configuration")}
              extra={
                <Space size={4}>
                  <TranslationSettingsExport disabled={isTranslating} onExport={exportSettings} />
                  <Tooltip title={t("importSettingTooltip")}>
                    <Button
                      type="text"
                      icon={<ImportOutlined aria-hidden />}
                      size="small"
                      disabled={isTranslating}
                      onClick={async () => {
                        await importSettings();
                      }}
                      aria-label={t("importSettingTooltip")}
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
                <>
                  <ContextTranslationBlock compact enabled={contextAware} onEnabledChange={setContextAware} disabled={isTranslating} />
                  <Text type="secondary" className={styles.contextNote}>
                    <InfoCircleOutlined aria-hidden style={{ marginInlineEnd: 4 }} />
                    {tMarkdown("contextAwareRawNote")}
                  </Text>
                </>
              )}

              <div className={styles.optionSection}>
                <div className={styles.sectionHeading}>
                  <FileMarkdownOutlined aria-hidden />
                  <span>{tMarkdown("translationOptions")}</span>
                </div>

                <Flex vertical gap={8}>
                  <ToggleRow label={tMarkdown("tFrontmatter")} tooltip={tMarkdown("tFrontmatterTooltip")}>
                    <Switch
                      disabled={isTranslating}
                      size="small"
                      checked={mdOptions.translateFrontmatter}
                      onChange={(checked) => setMdOptions((prev) => ({ ...prev, translateFrontmatter: checked }))}
                      aria-label={tMarkdown("tFrontmatter")}
                    />
                  </ToggleRow>
                  <ToggleRow label={tMarkdown("tCodeBlocks")} tooltip={tMarkdown("tCodeBlocksTooltip")}>
                    <Switch
                      disabled={isTranslating}
                      size="small"
                      checked={mdOptions.translateMultilineCode}
                      onChange={(checked) => setMdOptions((prev) => ({ ...prev, translateMultilineCode: checked }))}
                      aria-label={tMarkdown("tCodeBlocks")}
                    />
                  </ToggleRow>
                  <ToggleRow label={tMarkdown("tLatex")} tooltip={tMarkdown("tLatexTooltip")}>
                    <Switch
                      disabled={isTranslating}
                      size="small"
                      checked={mdOptions.translateLatex}
                      onChange={(checked) => setMdOptions((prev) => ({ ...prev, translateLatex: checked }))}
                      aria-label={tMarkdown("tLatex")}
                    />
                  </ToggleRow>
                  <ToggleRow label={tMarkdown("tLinkText")} tooltip={tMarkdown("tLinkText")}>
                    <Switch
                      disabled={isTranslating}
                      size="small"
                      checked={mdOptions.translateLinkText}
                      onChange={(checked) => setMdOptions((prev) => ({ ...prev, translateLinkText: checked }))}
                      aria-label={tMarkdown("tLinkText")}
                    />
                  </ToggleRow>
                </Flex>

                <div className={styles.subDivider}>
                  <ToggleRow label={tMarkdown("rawTranslationMode")} tooltip={tMarkdown("rawTranslationModeTooltip")}>
                    <Switch size="small" checked={effectiveRawMode} onChange={setRawMode} disabled={contextAwareActive || isTranslating} aria-label={tMarkdown("rawTranslationMode")} />
                  </ToggleRow>
                  {multiLanguageMode && (
                    <ToggleRow label={t("zipMultiLanguage")} tooltip={t("zipMultiLanguageTooltip")}>
                      <Switch size="small" checked={zipMultiLanguage} onChange={setZipMultiLanguage} disabled={isTranslating} aria-label={t("zipMultiLanguage")} />
                    </ToggleRow>
                  )}
                </div>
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
          onRetry={() => runRetry(() => (uploadMode === "single" ? handleSingleTranslate() : runBatchTranslation(performTranslation, multipleFiles, readFile, t("noFileUploaded"))))}
        />

        {/* Unified Results Workbench */}
        {hasOutputCard && (
          <div className={styles.resultSection} ref={resultRef}>
            <section className={styles.outputCard}>
              <div className={styles.outputHeader}>
                <div className={styles.outputTitleGroup}>
                  <span aria-hidden className={styles.accentDot} />
                  {viewOptions.length > 1 ? (
                    <Segmented
                      size="small"
                      value={effectiveView}
                      onChange={(v) => setPreferredView(v as OutputView)}
                      options={viewOptions}
                    />
                  ) : (
                    <span className={styles.outputTitle}>
                      {effectiveView === "extracted" ? t("extractedText") : t("translationResult")}
                    </span>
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
                      <Button size="small" icon={<CopyOutlined aria-hidden />} onClick={() => copyToClipboard(translatedText)}>
                        {t("copy")}
                      </Button>
                      <Button type="primary" size="small" icon={<DownloadOutlined aria-hidden />} onClick={handleExportFile}>
                        {t("exportFile")}
                      </Button>
                    </>
                  )}
                </div>
              </div>

              <div className={styles.outputBody}>
                {effectiveView === "translated" && hasVisibleResult && (
                  <>
                    <TextArea
                      value={resultStats.isTooLong ? resultStats.displayText : translatedText}
                      dir={getLangDir(translatedTextLang ?? targetLanguage)}
                      rows={10}
                      readOnly
                      aria-label={t("translationResult")}
                      className={styles.rawTextarea}
                    />
                    <StatsFooter charCount={resultStats.charCount} lineCount={resultStats.lineCount} isReadOnly={resultStats.isTooLong} />
                  </>
                )}

                {effectiveView === "extracted" && extractedText && (
                  <TextArea
                    value={extractedText}
                    dir="auto"
                    rows={10}
                    readOnly
                    aria-label={t("extractedText")}
                    className={styles.rawTextarea}
                  />
                )}
              </div>
            </section>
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
