import * as monaco from 'monaco-editor';
import { loader } from '@monaco-editor/react';
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker';

// Everything runs locally: no CDN loading, so the editor works offline.
(self as unknown as { MonacoEnvironment: unknown }).MonacoEnvironment = {
  getWorker: () => new EditorWorker(),
};

loader.config({ monaco });

monaco.editor.defineTheme('mockforge-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'string.key.json', foreground: '7dd3fc' },
    { token: 'string.value.json', foreground: 'a5f3c0' },
    { token: 'number.json', foreground: 'fbbf24' },
    { token: 'keyword.json', foreground: 'c4b5fd' },
  ],
  colors: {
    'editor.background': '#0b1020',
    'editor.lineHighlightBackground': '#141d33',
    'editorGutter.background': '#0b1020',
    'editorLineNumber.foreground': '#4b5b7e',
    'editor.selectionBackground': '#1e3a5f',
    'editorWidget.background': '#141d33',
  },
});

export { monaco };
