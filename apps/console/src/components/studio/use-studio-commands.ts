/**
 * useStudioCommands — studio-scoped ⌘K commands (spec 056 §23).
 *
 * Registers page commands for tools, undo/redo, save, export, zoom, mode switches.
 */
import { usePageCommands, type Command } from "@/components/platform/command-center/registry";
import { useT } from "@/lib/i18n";
import { useMemo } from "react";
import type { Tool } from "./board-canvas";
import type { StudioMode } from "./studio-modes";

export interface StudioCommandsOptions {
  onTool: (t: Tool) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSave: () => void;
  onExportPng: () => void;
  onExportPdf: () => void;
  onExportSvg: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  mode: StudioMode;
  onModeChange: (m: StudioMode) => void;
  onShowKeys: () => void;
  readOnly: boolean;
  toolGroups: { id: string; label: string; tools: { t: Tool; label: string; key: string }[] }[];
}

export function useStudioCommands(o: StudioCommandsOptions): void {
  const tr = useT();

  const commands = useMemo<Command[]>(() => {
    const list: Command[] = [];

    // Tool commands
    for (const group of o.toolGroups) {
      for (const tool of group.tools) {
        // Read-only boards: only select and pan
        if (o.readOnly && tool.t !== "select" && tool.t !== "pan") continue;

        list.push({
          id: `studio.tool.${tool.t}`,
          title: tool.label,
          description: undefined,
          group: "page",
          shortcut: { key: tool.key },
          run: () => o.onTool(tool.t),
        });
      }
    }

    // Undo / Redo
    if (!o.readOnly) {
      list.push({
        id: "studio.undo",
        title: tr("console.studio.board.undo"),
        group: "page",
        shortcut: { mod: true, key: "Z" },
        run: o.onUndo,
      });
      list.push({
        id: "studio.redo",
        title: tr("console.studio.board.redo"),
        group: "page",
        shortcut: { mod: true, key: "Y" },
        run: o.onRedo,
      });
    }

    // Save
    if (!o.readOnly) {
      list.push({
        id: "studio.save",
        title: tr("console.studio.cmd.save"),
        group: "page",
        shortcut: { mod: true, key: "S" },
        run: o.onSave,
      });
    }

    // Export (always available)
    list.push({
      id: "studio.export.png",
      title: tr("console.studio.cmd.exportPng"),
      group: "page",
      run: o.onExportPng,
    });
    list.push({
      id: "studio.export.pdf",
      title: tr("console.studio.cmd.exportPdf"),
      group: "page",
      run: o.onExportPdf,
    });
    list.push({
      id: "studio.export.svg",
      title: tr("console.studio.cmd.exportSvg"),
      group: "page",
      run: o.onExportSvg,
    });

    // Zoom
    list.push({
      id: "studio.zoom.in",
      title: tr("console.studio.cmd.zoomIn"),
      group: "page",
      shortcut: { key: "+" },
      run: o.onZoomIn,
    });
    list.push({
      id: "studio.zoom.out",
      title: tr("console.studio.cmd.zoomOut"),
      group: "page",
      shortcut: { key: "-" },
      run: o.onZoomOut,
    });
    list.push({
      id: "studio.fit",
      title: tr("console.studio.cmd.fit"),
      group: "page",
      shortcut: { key: "0" },
      run: o.onFit,
    });

    // Mode switches (Normal, Focus, Presentation)
    list.push({
      id: "studio.mode.normal",
      title: tr("console.studio.cmd.modeNormal"),
      group: "page",
      run: () => o.onModeChange("normal"),
    });
    list.push({
      id: "studio.mode.focus",
      title: tr("console.studio.cmd.modeFocus"),
      group: "page",
      shortcut: { key: "F" },
      run: () => o.onModeChange("focus"),
    });
    list.push({
      id: "studio.mode.presentation",
      title: tr("console.studio.cmd.modePresentation"),
      group: "page",
      shortcut: { shift: true, key: "P" },
      run: () => o.onModeChange("presentation"),
    });

    // Shortcuts toggle
    list.push({
      id: "studio.shortcuts",
      title: tr("console.studio.cmd.shortcuts"),
      group: "page",
      run: o.onShowKeys,
    });

    return list;
  }, [
    o.toolGroups,
    o.readOnly,
    o.onTool,
    o.onUndo,
    o.onRedo,
    o.onSave,
    o.onExportPng,
    o.onExportPdf,
    o.onExportSvg,
    o.onZoomIn,
    o.onZoomOut,
    o.onFit,
    o.onModeChange,
    o.onShowKeys,
    tr,
  ]);

  usePageCommands(tr("console.studio.cmd.heading"), commands);
}
