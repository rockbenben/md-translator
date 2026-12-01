"use client";

import { memo, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button, Spin, Tag, Typography, theme } from "antd";
import { ArrowDownOutlined, DownOutlined, UpOutlined } from "@ant-design/icons";
import { useTranslations } from "next-intl";
import { useLocalStorage } from "@/app/hooks/useLocalStorage";
import type { LiveLine, LiveLinesStore } from "@/app/hooks/useTranslationProgress";
import styles from "./mdTranslator.module.css";

const { Text } = Typography;

interface MarkdownLiveStreamProps {
  store: LiveLinesStore;
  processedCount: number;
  embedded?: boolean;
}

const LiveRow = memo(({ line, notTranslatedLabel }: { line: LiveLine; notTranslatedLabel: string }) => {
  const { token } = theme.useToken();
  return (
    <div className={styles.liveRow}>
      <span
        dir="ltr"
        className={`${styles.liveLineNo} font-mono`}
        style={{ color: line.failed ? token.colorWarning : undefined }}>
        #{line.line ?? line.index + 1}
      </span>
      <span dir="auto" className={styles.liveOriginal}>
        {line.original}
      </span>
      <span className={styles.liveTranslationCell}>
        {line.failed ? (
          <Tag color="warning" style={{ margin: 0, fontSize: 11 }}>
            {notTranslatedLabel}
          </Tag>
        ) : (
          <span dir="auto" className={styles.liveTranslation}>
            {line.translation}
          </span>
        )}
      </span>
    </div>
  );
});
LiveRow.displayName = "LiveRow";

/**
 * Subscribes to the live translation store only while expanded so collapsed state
 * avoids background re-renders; clears pause state on unmount.
 */
const LiveStreamExpanded = ({
  store,
  processedCount,
  onCollapse,
}: {
  store: LiveLinesStore;
  processedCount: number;
  onCollapse: () => void;
}) => {
  const lines = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const t = useTranslations("MDTranslator");
  const tLive = useTranslations("translation");
  const { token } = theme.useToken();
  const containerRef = useRef<HTMLDivElement>(null);
  const [isPaused, setIsPaused] = useState(false);
  const pausedRef = useRef(false);

  const [prevLen, setPrevLen] = useState(lines.length);
  if (prevLen !== lines.length) {
    setPrevLen(lines.length);
    if (lines.length === 0 && isPaused) {
      setIsPaused(false);
    }
  }

  useEffect(() => {
    pausedRef.current = isPaused;
  }, [isPaused]);

  useEffect(
    () => () => {
      if (pausedRef.current) store.setPaused(false);
    },
    [store],
  );

  const handleScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const paused = el.scrollHeight - el.scrollTop - el.clientHeight >= 40;
    setIsPaused(paused);
    store.setPaused(paused);
  }, [store]);

  const jumpToLatest = () => {
    const el = containerRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    setIsPaused(false);
    store.setPaused(false);
  };

  useEffect(() => {
    const el = containerRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines]);

  const emptyHint = lines.length > 0 ? null : processedCount > 0 ? t("liveNoneSucceeded") : t("liveWaiting");

  return (
    <>
      <div className={styles.liveHeader}>
        <span className={styles.liveHeaderLeft}>
          <Text strong style={{ fontSize: 12.5 }}>
            {tLive("liveResults")}
          </Text>
          {lines.length > 0 && (
            <span dir="ltr" className={`${styles.liveCountBadge} font-mono`}>
              {lines.length}
            </span>
          )}
        </span>
        <Button
          type="text"
          size="small"
          icon={<UpOutlined aria-hidden />}
          aria-expanded={true}
          onClick={onCollapse}
          style={{ fontSize: 12, color: token.colorTextSecondary }}>
          {tLive("liveCollapse")}
        </Button>
      </div>

      <div className={styles.liveViewportWrap}>
        <div
          ref={containerRef}
          onScroll={handleScroll}
          role="region"
          aria-label={tLive("liveResults")}
          className={styles.liveViewport}>
          {emptyHint ? (
            <div
              className={styles.liveEmpty}
              style={{ color: processedCount > 0 ? token.colorWarningText : token.colorTextTertiary }}>
              {processedCount === 0 && <Spin size="small" />}
              <span>{emptyHint}</span>
            </div>
          ) : (
            <div className={styles.liveList}>
              {lines.map((line) => (
                <LiveRow key={line.index} line={line} notTranslatedLabel={tLive("liveNotTranslated")} />
              ))}
            </div>
          )}
        </div>

        {isPaused && lines.length > 0 && (
          <div className={styles.liveJumpFloat}>
            <Button
              size="small"
              icon={<ArrowDownOutlined aria-hidden />}
              onClick={jumpToLatest}
              className={styles.liveJumpPill}>
              {tLive("liveJumpLatest")}
            </Button>
          </div>
        )}
      </div>
    </>
  );
};

/**
 * Live per-segment translation stream embedded in TranslationProgressStrip.
 */
const MarkdownLiveStream = ({ store, processedCount, embedded = true }: MarkdownLiveStreamProps) => {
  const tLive = useTranslations("translation");
  const { token } = theme.useToken();
  const [expanded, setExpanded] = useLocalStorage<boolean>("md-translator-liveExpanded", true);

  if (!expanded) {
    return (
      <div className={embedded ? undefined : styles.outputCard}>
        <div className={styles.liveHeader}>
          <span className={styles.liveHeaderLeft}>
            <Text strong style={{ fontSize: 12.5 }}>
              {tLive("liveResults")}
            </Text>
          </span>
          <Button
            type="text"
            size="small"
            icon={<DownOutlined aria-hidden />}
            aria-expanded={false}
            onClick={() => setExpanded(true)}
            style={{ fontSize: 12, color: token.colorTextSecondary }}>
            {tLive("liveExpand")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className={embedded ? undefined : styles.outputCard}>
      <LiveStreamExpanded store={store} processedCount={processedCount} onCollapse={() => setExpanded(false)} />
    </div>
  );
};

export default MarkdownLiveStream;
