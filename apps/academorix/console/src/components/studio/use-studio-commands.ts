/**
 * useStudioCommands — studio-scoped ⌘K commands (spec 056 §23).
 *
 * Registers page commands for tools, undo/redo, save, export, zoom, mode switches.
 */
import { usePageCommands, type Command } from "@/components/platform/command-center/registry";
import { useT } from "@/components/i18n/i18n";
import { useRef, useMemo, useEffect } from "react";
import type { Tool } from "./board-canvas";
import type { StudioMode } from "./studio-modes";

export interface StudioCommandsOptions {
  onTool: (t: Tool) => void;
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

  // Keep latest callbacks in refs to avoid rebuilding the list every render
  const callbacksRef = useRef(o);
  useEffect(() => {
    callbacksRef.current = o;
  });

  // Rebuild only when labels/availability change (readOnly, toolGroups, the language); the mode
  // commands are the same in every mode.
  const commands = useMemo<Command[]>(() => {
    const list: Command[] = [];

    // Tool commands
    for (const group of o.toolGroups) {
      for (const tool of group.tools) {
        // Read-only boards: only select and pan
        if (o.readOnly && tool.t !== "select" && tool.t !== "pan") continue;

        // oxlint-disable-next-line react/refs -- `run` reads the latest callbacks when a command is picked, never while rendering
        list.push({
          id: `studio.tool.${tool.t}`,
          title: tool.label,
          description: undefined,
          group: "page",
          shortcut: { key: tool.key },
          run: () => callbacksRef.current.onTool(tool.t),
        });
      }
    }

    // Undo / Redo
    if (!o.readOnly) {
      // oxlint-disable-next-line react/refs -- `run` reads the latest callbacks when a command is picked, never while rendering
      list.push({
        id: "studio.undo",
        title: tr("console.studio.board.undo"),
        group: "page",
        shortcut: { mod: true, key: "Z" },
        run: () => callbacksRef.current.onUndo(),
      });
      // oxlint-disable-next-line react/refs -- `run` reads the latest callbacks when a command is picked, never while rendering
      list.push({
        id: "studio.redo",
        title: tr("console.studio.board.redo"),
        group: "page",
        shortcut: { mod: true, key: "Y" },
        run: () => callbacksRef.current.onRedo(),
      });
    }

    // Save
    if (!o.readOnly) {
      // oxlint-disable-next-line react/refs -- `run` reads the latest callbacks when a command is picked, never while rendering
      list.push({
        id: "studio.save",
        title: tr("console.studio.cmd.save"),
        group: "page",
        shortcut: { mod: true, key: "S" },
        run: () => callbacksRef.current.onSave(),
      });
    }

    // Export (always available)
    // oxlint-disable-next-line react/refs -- `run` reads the latest callbacks when a command is picked, never while rendering
    list.push({
      id: "studio.export.png",
      title: tr("console.studio.cmd.exportPng"),
      group: "page",
      run: () => callbacksRef.current.onExportPng(),
    });
    // oxlint-disable-next-line react/refs -- `run` reads the latest callbacks when a command is picked, never while rendering
    list.push({
      id: "studio.export.pdf",
      title: tr("console.studio.cmd.exportPdf"),
      group: "page",
      run: () => callbacksRef.current.onExportPdf(),
    });
    // oxlint-disable-next-line react/refs -- `run` reads the latest callbacks when a command is picked, never while rendering
    list.push({
      id: "studio.export.svg",
      title: tr("console.studio.cmd.exportSvg"),
      group: "page",
      run: () => callbacksRef.current.onExportSvg(),
    });

    // Zoom
    // oxlint-disable-next-line react/refs -- `run` reads the latest callbacks when a command is picked, never while rendering
    list.push({
      id: "studio.zoom.in",
      title: tr("console.studio.cmd.zoomIn"),
      group: "page",
      shortcut: { key: "+" },
      run: () => callbacksRef.current.onZoomIn(),
    });
    // oxlint-disable-next-line react/refs -- `run` reads the latest callbacks when a command is picked, never while rendering
    list.push({
      id: "studio.zoom.out",
      title: tr("console.studio.cmd.zoomOut"),
      group: "page",
      shortcut: { key: "-" },
      run: () => callbacksRef.current.onZoomOut(),
    });
    // oxlint-disable-next-line react/refs -- `run` reads the latest callbacks when a command is picked, never while rendering
    list.push({
      id: "studio.fit",
      title: tr("console.studio.cmd.fit"),
      group: "page",
      shortcut: { key: "0" },
      run: () => callbacksRef.current.onFit(),
    });

    // Mode switches (Normal, Focus, Presentation)
    // oxlint-disable-next-line react/refs -- `run` reads the latest callbacks when a command is picked, never while rendering
    list.push({
      id: "studio.mode.normal",
      title: tr("console.studio.cmd.modeNormal"),
      group: "page",
      run: () => callbacksRef.current.onModeChange("normal"),
    });
    // oxlint-disable-next-line react/refs -- `run` reads the latest callbacks when a command is picked, never while rendering
    list.push({
      id: "studio.mode.focus",
      title: tr("console.studio.cmd.modeFocus"),
      group: "page",
      shortcut: { key: "F" },
      run: () => callbacksRef.current.onModeChange("focus"),
    });
    // oxlint-disable-next-line react/refs -- `run` reads the latest callbacks when a command is picked, never while rendering
    list.push({
      id: "studio.mode.presentation",
      title: tr("console.studio.cmd.modePresentation"),
      group: "page",
      shortcut: { shift: true, key: "P" },
      run: () => callbacksRef.current.onModeChange("presentation"),
    });

    // Shortcuts toggle
    // oxlint-disable-next-line react/refs -- `run` reads the latest callbacks when a command is picked, never while rendering
    list.push({
      id: "studio.shortcuts",
      title: tr("console.studio.cmd.shortcuts"),
      group: "page",
      run: () => callbacksRef.current.onShowKeys(),
    });

    return list;
  }, [o.toolGroups, o.readOnly, tr]);

  usePageCommands(tr("console.studio.cmd.heading"), commands);
}
