import { Text, View } from "@react-pdf/renderer";
import type { ReactNode } from "react";

export interface PdfColumn {
  header: string;
  /** Share of the row width; columns are laid out in logical order, so RTL flips them. */
  flex: number;
  align?: "start" | "end";
}

interface TableTheme {
  /** A stack: later families fill the glyphs earlier ones lack (e.g. Latin + Arabic subsets). */
  fontFamily: string | string[];
  headerFontFamily?: string | string[];
  muted: string;
  border: string;
  separator: string;
  rtl: boolean;
}

/** Header row plus rows of text; `rtl` reverses the column order and alignment (the page is mirrored). */
export function PdfTable({
  columns,
  rows,
  theme,
}: {
  columns: readonly PdfColumn[];
  rows: readonly ReactNode[][];
  theme: TableTheme;
}) {
  const dir = theme.rtl ? "row-reverse" : "row";
  const align = (c: PdfColumn) => ((c.align === "end") !== theme.rtl ? "right" : "left");
  return (
    <View>
      <View
        style={{
          flexDirection: dir,
          borderBottomWidth: 1,
          borderBottomColor: theme.border,
          paddingVertical: 8,
          paddingHorizontal: 8,
        }}
      >
        {columns.map((c) => (
          <Text
            key={c.header}
            style={{
              flex: c.flex,
              textAlign: align(c),
              color: theme.muted,
              fontFamily: theme.headerFontFamily ?? theme.fontFamily,
              fontSize: 8,
            }}
          >
            {c.header}
          </Text>
        ))}
      </View>
      {rows.map((row, r) => (
        <View
          key={r}
          wrap={false}
          style={{
            flexDirection: dir,
            borderBottomWidth: r === rows.length - 1 ? 0 : 0.5,
            borderBottomColor: theme.separator,
            paddingVertical: 9,
            paddingHorizontal: 8,
          }}
        >
          {row.map((cell, i) => (
            <Text
              key={i}
              style={{
                flex: columns[i]!.flex,
                textAlign: align(columns[i]!),
                fontFamily: theme.fontFamily,
                fontSize: 9,
              }}
            >
              {cell}
            </Text>
          ))}
        </View>
      ))}
    </View>
  );
}
