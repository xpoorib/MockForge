import { useMemo, useState } from 'react';
import { generateSnippet, SNIPPET_LANGUAGES, type RequestSpec, type SnippetLanguage } from '../../shared/codegen.js';
import { copyText } from './ui.js';
import { CodeEditor } from './CodeEditor.js';

export function SnippetPanel({ spec, initial = 'fetch' }: { spec: RequestSpec | null; initial?: SnippetLanguage }) {
  const [lang, setLang] = useState<SnippetLanguage>(initial);
  const [copied, setCopied] = useState(false);
  const code = useMemo(() => (spec ? generateSnippet(lang, spec) : '// Select an endpoint to generate code'), [spec, lang]);
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1">
        {SNIPPET_LANGUAGES.map((l) => (
          <button key={l.id} className={`rounded-md px-2.5 py-1 text-xs ${lang === l.id ? 'bg-ink-600 text-ink-50' : 'text-ink-400 hover:bg-ink-800'}`} onClick={() => setLang(l.id)}>
            {l.label}
          </button>
        ))}
        <div className="flex-1" />
        <button
          className="btn-secondary px-2.5 py-1 text-xs"
          onClick={() => {
            copyText(code, () => setCopied(true));
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? 'Copied ✓' : 'Copy snippet'}
        </button>
      </div>
      <div className="min-h-0 flex-1">
        <CodeEditor value={code} language={lang === 'curl' ? 'shell' : lang === 'typescript' ? 'typescript' : lang === 'axios' || lang === 'fetch' ? 'javascript' : 'plaintext'} readOnly />
      </div>
    </div>
  );
}
