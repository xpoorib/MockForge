import Editor, { type OnMount } from '@monaco-editor/react';
import { useEffect, useRef } from 'react';
import type * as MonacoNS from 'monaco-editor';
import { monaco } from '../monaco.js';
import { validateJsonSchema, parseSchemaText } from '../../shared/jsonschema.js';

type IEditor = Parameters<OnMount>[0];
type MonacoApi = typeof MonacoNS;

export interface CodeEditorProps {
  value: string;
  onChange?: (value: string) => void;
  language?: 'json' | 'plaintext' | 'javascript' | 'typescript' | 'shell' | 'markdown';
  readOnly?: boolean;
  /** JSON Schema (as text) to validate the JSON content against. */
  schema?: string;
  onSave?: () => void;
  onRun?: () => void;
  height?: string | number;
  minimap?: boolean;
  placeholder?: string;
}

const MARKER_OWNER = 'mockforge';

/** Finds the 1-based line/column for a character offset. */
function positionAt(text: string, offset: number): { line: number; column: number } {
  const before = text.slice(0, Math.max(0, offset));
  const lines = before.split('\n');
  return { line: lines.length, column: lines[lines.length - 1].length + 1 };
}

/** Maps a JSON.parse error message onto a source location. */
function parseErrorLocation(text: string, message: string): { line: number; column: number } {
  const m = /position (\d+)/.exec(message);
  if (m) return positionAt(text, Number(m[1]));
  const l = /line (\d+) column (\d+)/.exec(message);
  if (l) return { line: Number(l[1]), column: Number(l[2]) };
  return { line: 1, column: 1 };
}

/** Best-effort location of a JSON path (last segment) in the text. */
function locateField(text: string, path: string): { line: number; column: number } {
  const segments = path.replace(/\[\d+\]/g, '').split('.').filter((s) => s && s !== 'body' && s !== '$');
  const key = segments[segments.length - 1];
  if (!key) return { line: 1, column: 1 };
  const idx = text.indexOf(`"${key}"`);
  return idx >= 0 ? positionAt(text, idx) : { line: 1, column: 1 };
}

export function computeMarkers(
  monacoApi: MonacoApi,
  model: MonacoNS.editor.ITextModel,
  value: string,
  schema?: string,
): MonacoNS.editor.IMarkerData[] {
  const markers: MonacoNS.editor.IMarkerData[] = [];
  if (!value.trim()) return markers;
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch (err) {
    const msg = (err as Error).message;
    const pos = parseErrorLocation(value, msg);
    markers.push({
      severity: monacoApi.MarkerSeverity.Error,
      message: `Invalid JSON: ${msg.replace(/ in JSON at position \d+.*$/, '')}`,
      startLineNumber: pos.line,
      startColumn: pos.column,
      endLineNumber: pos.line,
      endColumn: Math.min(model.getLineMaxColumn(pos.line), pos.column + 1),
    });
    return markers;
  }
  const s = parseSchemaText(schema ?? '');
  if (s.schema) {
    for (const issue of validateJsonSchema(s.schema, parsed).slice(0, 50)) {
      const pos = locateField(value, issue.path);
      markers.push({
        severity: monacoApi.MarkerSeverity.Warning,
        message: `${issue.path || '$'}: ${issue.message}`,
        startLineNumber: pos.line,
        startColumn: pos.column,
        endLineNumber: pos.line,
        endColumn: model.getLineMaxColumn(pos.line),
      });
    }
  }
  return markers;
}

export function CodeEditor({
  value,
  onChange,
  language = 'json',
  readOnly = false,
  schema,
  onSave,
  onRun,
  height = '100%',
  minimap = false,
  placeholder,
}: CodeEditorProps) {
  const editorRef = useRef<IEditor | null>(null);
  const monacoRef = useRef<MonacoApi | null>(null);
  const saveRef = useRef(onSave);
  const runRef = useRef(onRun);
  saveRef.current = onSave;
  runRef.current = onRun;

  const refreshMarkers = () => {
    const ed = editorRef.current;
    const m = monacoRef.current;
    if (!ed || !m || language !== 'json') return;
    const model = ed.getModel();
    if (!model) return;
    m.editor.setModelMarkers(model, MARKER_OWNER, computeMarkers(m, model, model.getValue(), schema));
  };

  useEffect(() => {
    refreshMarkers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, schema, language]);

  const handleMount: OnMount = (ed, m) => {
    editorRef.current = ed;
    monacoRef.current = m as MonacoApi;
    ed.addCommand(m.KeyMod.CtrlCmd | m.KeyCode.KeyS, () => saveRef.current?.());
    ed.addCommand(m.KeyMod.CtrlCmd | m.KeyCode.Enter, () => runRef.current?.());
    refreshMarkers();
  };

  return (
    <div className="relative h-full min-h-[120px] w-full overflow-hidden rounded-md border border-ink-700" style={{ height }}>
      <Editor
        height="100%"
        language={language}
        value={value}
        theme="mockforge-dark"
        onMount={handleMount}
        onChange={(v) => onChange?.(v ?? '')}
        loading={<div className="p-3 text-xs text-ink-500">Loading editor…</div>}
        options={{
          readOnly,
          minimap: { enabled: minimap },
          fontSize: 13,
          fontFamily: 'JetBrains Mono, ui-monospace, Menlo, Consolas, monospace',
          tabSize: 2,
          insertSpaces: true,
          formatOnPaste: true,
          automaticLayout: true,
          scrollBeyondLastLine: false,
          wordWrap: 'on',
          renderLineHighlight: 'line',
          padding: { top: 8, bottom: 8 },
          bracketPairColorization: { enabled: true },
          quickSuggestions: false,
          scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
        }}
      />
      {!value && placeholder && (
        <div className="pointer-events-none absolute left-14 top-2 text-sm text-ink-500">{placeholder}</div>
      )}
    </div>
  );
}

/** Pretty-prints JSON when valid; returns the input unchanged otherwise. */
export function formatJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

export function isValidJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

export { monaco };
