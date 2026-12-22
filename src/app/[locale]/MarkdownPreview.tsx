"use client";

import { MARKDOWN_PREVIEW_CHARS as PREVIEW_CHAR_CAP } from "@/app/lib/largeTextPolicy";
import React, { Fragment, useMemo } from "react";
import { PictureOutlined } from "@ant-design/icons";
import { Alert } from "antd";
import { useTranslations } from "next-intl";
import { parseMarkdownBlocks, type InlineNode, type MarkdownBlock } from "./markdownBlocks";
import styles from "./mdTranslator.module.css";

interface MarkdownPreviewProps {
  content: string;
  dir?: "ltr" | "rtl" | "auto";
  className?: string;
  sourceView?: "viewSource" | "compareRaw";
}


function renderInlineNodes(nodes: InlineNode[], keyPrefix: string): React.ReactNode {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (node.type) {
      case "text":
        return <Fragment key={key}>{node.text}</Fragment>;
      case "code":
        return (
          <code key={key} className={styles.mdInlineCode}>
            {node.text}
          </code>
        );
      case "math":
        return (
          <span key={key} dir="ltr" className={styles.mdInlineMath}>
            ${node.text}$
          </span>
        );
      case "strong":
        return <strong key={key}>{renderInlineNodes(node.children, key)}</strong>;
      case "em":
        return <em key={key}>{renderInlineNodes(node.children, key)}</em>;
      case "del":
        return <del key={key}>{renderInlineNodes(node.children, key)}</del>;
      case "link":
        return node.safe ? (
          <a key={key} href={node.href} target="_blank" rel="noopener noreferrer" className={styles.mdLink}>
            {renderInlineNodes(node.children, key)}
          </a>
        ) : (
          <span key={key}>{renderInlineNodes(node.children, key)}</span>
        );
      case "image":
        return (
          <span key={key} className={styles.mdImageChip}>
            <PictureOutlined aria-hidden />
            <span>{node.alt || node.src}</span>
          </span>
        );
    }
  });
}

const headingClassMap: Record<1 | 2 | 3 | 4 | 5 | 6, string> = {
  1: styles.mdH1,
  2: styles.mdH2,
  3: styles.mdH3,
  4: styles.mdH4,
  5: styles.mdH5,
  6: styles.mdH6,
};

function renderBlocks(blocks: MarkdownBlock[], frontmatterLabel: string, keyPrefix: string): React.ReactNode {
  return blocks.map((block, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (block.type) {
      case "frontmatter":
        return (
          <div key={key} dir="ltr" className={styles.mdFrontmatter}>
            <div className={styles.mdFrontmatterHead}>{frontmatterLabel}</div>
            {block.entries.length > 0 ? (
              <div className={styles.mdFrontmatterGrid}>
                {block.entries.map((entry, entryIdx) => (
                  <Fragment key={`${key}-fm-${entryIdx}`}>
                    <span className={styles.mdFrontmatterKey}>{entry.key}</span>
                    <span className={styles.mdFrontmatterVal}>{entry.value}</span>
                  </Fragment>
                ))}
              </div>
            ) : (
              <pre className={styles.mdCodePre}>{block.raw}</pre>
            )}
          </div>
        );

      case "heading":
        // Never emit <h1> inside preview: tool pages must have strictly one <h1> (the page title).
        return (
          <div key={key} role="heading" aria-level={block.level} className={headingClassMap[block.level]}>
            {renderInlineNodes(block.children, key)}
          </div>
        );

      case "code":
        return (
          <div key={key} dir="ltr" className={styles.mdCodeWrap}>
            {block.language && <div className={styles.mdCodeHead}>{block.language}</div>}
            <pre className={styles.mdCodePre}>
              <code>{block.content}</code>
            </pre>
          </div>
        );

      case "math":
        return (
          <pre key={key} dir="ltr" className={styles.mdMathBlock}>
            {block.content}
          </pre>
        );

      case "blockquote":
        return (
          <blockquote key={key} className={styles.mdBlockquote}>
            {renderBlocks(block.blocks, frontmatterLabel, key)}
          </blockquote>
        );

      case "list": {
        const ListTag = block.ordered ? "ol" : "ul";
        return (
          <ListTag key={key} start={block.ordered && block.start !== 1 ? block.start : undefined} className={styles.mdList}>
            {block.items.map((item, itemIdx) => (
              <li key={`${key}-li-${itemIdx}`} className={item.checked !== null ? styles.mdTaskItem : undefined}>
                {item.checked !== null && (
                  <span aria-hidden className={styles.mdTaskBox}>
                    {item.checked ? "✓" : ""}
                  </span>
                )}
                <span>{renderInlineNodes(item.children, `${key}-li-${itemIdx}`)}</span>
              </li>
            ))}
          </ListTag>
        );
      }

      case "table":
        return (
          <div key={key} className={styles.mdTableWrap}>
            <table className={styles.mdTable}>
              <thead>
                <tr>
                  {block.headers.map((header, hIdx) => (
                    <th key={`${key}-th-${hIdx}`} style={block.alignments[hIdx] ? { textAlign: block.alignments[hIdx] } : undefined}>
                      {renderInlineNodes(header, `${key}-th-${hIdx}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, rIdx) => (
                  <tr key={`${key}-tr-${rIdx}`}>
                    {row.map((cell, cIdx) => (
                      <td key={`${key}-td-${rIdx}-${cIdx}`} style={block.alignments[cIdx] ? { textAlign: block.alignments[cIdx] } : undefined}>
                        {renderInlineNodes(cell, `${key}-td-${rIdx}-${cIdx}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );

      case "plain":
        return (
          <div key={key} className={styles.mdCodeWrap}>
            <pre className={styles.mdCodePre}>{block.content}</pre>
          </div>
        );

      case "hr":
        return <hr key={key} className={styles.mdHr} />;

      case "paragraph":
        return (
          <p key={key} className={styles.mdP}>
            {renderInlineNodes(block.children, key)}
          </p>
        );
    }
  });
}

/**
 * Zero-dependency, XSS-safe Markdown preview rendered strictly with React elements.
 * Uses <div role="heading" aria-level={n}> so the host page retains strictly one <h1>.
 */
const MarkdownPreview = ({ content, dir = "auto", className, sourceView = "viewSource" }: MarkdownPreviewProps) => {
  const tMarkdown = useTranslations("MDTranslator");

  const boundedContent = useMemo(() => {
    if (content.length <= PREVIEW_CHAR_CAP) return content;
    const cut = content.lastIndexOf("\n", PREVIEW_CHAR_CAP);
    return content.slice(0, cut > 0 ? cut : PREVIEW_CHAR_CAP);
  }, [content]);

  const blocks = useMemo(() => parseMarkdownBlocks(boundedContent), [boundedContent]);

  return (
    <div dir={dir} className={`${styles.mdPreview}${className ? ` ${className}` : ""}`}>
      {boundedContent.length < content.length && (
        <Alert
          className="mb-3"
          type="info"
          showIcon
          title={tMarkdown("previewTruncated", { shown: boundedContent.length, sourceView: tMarkdown(sourceView) })}
        />
      )}
      {renderBlocks(blocks, tMarkdown("frontmatterLabel"), "md")}
    </div>
  );
};

export default MarkdownPreview;
