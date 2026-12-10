import React, { useRef, useState } from 'react';
import Editor, { Monaco, OnMount } from '@monaco-editor/react';
import type * as monacoType from 'monaco-editor';
import { FileCode2, Copy, Check, Terminal, Code2 } from 'lucide-react';

interface CodeEditorProps {
  code: string;
  onChange?: (code: string) => void;
  fileName?: string;
  language?: string;
  readOnly?: boolean;
  activeSourceLine?: number | null;
}

const TEST_PRESETS = [
  {
    label: 'Arithmetic Operations',
    code: 'x = 12\ny = 4\n\naddition = x + y\nsubtraction = x - y\nmultiplication = x * y\ndivision = x / y\n\nprint("Addition:", addition)\nprint("Subtraction:", subtraction)\nprint("Multiplication:", multiplication)\nprint("Division:", division)',
  },
  {
    label: 'Basic If/Else',
    code: 'number = 15\n\nif number > 10:\n    print("Condition is TRUE")\nelse:\n    print("Condition is FALSE")',
  },
  {
    label: 'Basic For Loop',
    code: 'for i in range(1, 4):\n    print(i)',
  },
  {
    label: 'Basic While Loop',
    code: 'count = 1\n\nwhile count <= 3:\n    print(count)\n    count += 1',
  },
  {
    label: 'Nested For Loop',
    code: 'for i in range(3):\n    for j in range(3):\n        print(i, j)',
  },
];

export const CodeEditor: React.FC<CodeEditorProps> = ({
  code,
  onChange,
  fileName = 'main.py',
  language = 'python',
  readOnly = false,
  activeSourceLine = null,
}) => {
  const [copied, setCopied] = useState(false);
  const [cursorPos, setCursorPos] = useState({ line: 1, col: 1 });
  const editorRef = useRef<monacoType.editor.IStandaloneCodeEditor | null>(null);
  const decorationsRef = useRef<string[]>([]);

  const linesCount = code.split('\n').length;

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const handleEditorWillMount = (monaco: Monaco) => {
    // Define clean hacker dark theme matching the CodeLens neon green/yellow palette
    monaco.editor.defineTheme('codelens-hacker', {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: 'comment', foreground: '4d6554', fontStyle: 'italic' },
        { token: 'keyword', foreground: '00ff66', fontStyle: 'bold' },
        { token: 'string', foreground: '86efac' },
        { token: 'number', foreground: 'facc15' },
        { token: 'identifier', foreground: 'e2e8f0' },
        { token: 'delimiter', foreground: '64748b' },
        { token: 'operator', foreground: '34d399' },
        { token: 'type', foreground: '4ade80' },
      ],
      colors: {
        'editor.background': '#070a0d',
        'editor.foreground': '#e2e8f0',
        'editor.lineHighlightBackground': '#00ff660d',
        'editor.selectionBackground': '#00ff6628',
        'editor.selectionHighlightBackground': '#00ff6615',
        'editorLineNumber.foreground': '#3a4a40',
        'editorLineNumber.activeForeground': '#00ff66',
        'editorCursor.foreground': '#00ff66',
        'editorGutter.background': '#05070a',
        'editorIndentGuide.background': '#132018',
        'editorIndentGuide.activeBackground': '#00ff6633',
        'scrollbarSlider.background': '#00ff6615',
        'scrollbarSlider.hoverBackground': '#00ff6630',
        'scrollbarSlider.activeBackground': '#00ff6645',
      },
    });
  };

  const handleEditorDidMount: OnMount = (editor) => {
    editorRef.current = editor;

    editor.onDidChangeCursorPosition((e) => {
      setCursorPos({
        line: e.position.lineNumber,
        col: e.position.column,
      });
    });

    editor.layout();
  };

  // Synchronize active source line highlight from visualization controller
  React.useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;

    if (activeSourceLine && activeSourceLine > 0) {
      const newDecorations = [
        {
          range: {
            startLineNumber: activeSourceLine,
            startColumn: 1,
            endLineNumber: activeSourceLine,
            endColumn: 1,
          },
          options: {
            isWholeLine: true,
            className: 'codelens-active-line',
            glyphMarginClassName: 'codelens-active-line-glyph',
          },
        },
      ];
      decorationsRef.current = editor.deltaDecorations(decorationsRef.current, newDecorations);
      editor.revealLineInCenterIfOutsideViewport(activeSourceLine);
    } else {
      decorationsRef.current = editor.deltaDecorations(decorationsRef.current, []);
    }
  }, [activeSourceLine]);

  return (
    <div
      id="code-editor-panel"
      className="flex flex-col h-full bg-[#070a0d] border-r border-[#162019] select-none overflow-hidden relative"
    >
      {/* Subtle corner accent markers */}
      <div className="absolute top-0 left-0 w-2 h-2 border-t border-l border-[#00ff66]/40 pointer-events-none z-10" />

      {/* Editor Header Strip */}
      <div
        id="editor-tab-bar"
        className="h-9 px-3 bg-[#080c0f] border-b border-[#162019] flex items-center justify-between text-xs font-mono shrink-0"
      >
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-xs bg-[#0b1014] text-zinc-200 border border-[#1f2d24] text-[11px]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#00ff66] shadow-[0_0_4px_#00ff66]" />
            <span className="font-semibold text-zinc-200">{fileName}</span>
            <span className="text-[10px] text-[#4d6b56] ml-1">[SOURCE]</span>
          </div>

          {/* Quick Test Presets */}
          <div className="hidden lg:flex items-center gap-1 ml-1">
            <span className="text-[10px] text-zinc-300 mr-0.5">// TEST:</span>
            {TEST_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => onChange && onChange(preset.code)}
                className={`text-[10px] px-1.5 py-0.5 rounded-xs border transition-colors cursor-pointer ${
                  code.trim() === preset.code.trim()
                    ? 'bg-[#00ff66]/20 text-[#00ff66] border-[#00ff66]/50 font-bold shadow-[0_0_6px_rgba(0,255,102,0.2)]'
                    : 'bg-[#090d0b] text-zinc-400 hover:text-zinc-200 hover:bg-[#101813] border-[#18261e]'
                }`}
                title={`Load ${preset.label}`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[10px] text-[#facc15]/80 bg-[#facc15]/10 px-1.5 py-0.5 rounded-xs border border-[#facc15]/20">
            UTF-8
          </span>

          <button
            type="button"
            onClick={handleCopy}
            id="btn-copy-code"
            className="flex items-center gap-1 px-1.5 py-0.5 rounded-xs text-zinc-300 hover:text-[#00ff66] hover:bg-[#0f1813] border border-transparent hover:border-[#00ff66]/30 transition-colors cursor-pointer text-[10px]"
            title="Copy buffer contents"
          >
            {copied ? (
              <>
                <Check className="w-3 h-3 text-[#00ff66]" />
                <span className="text-[#00ff66]">COPIED</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                <span>COPY</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Monaco Editor Mount Container */}
      <div
        id="monaco-mount-container"
        className="relative flex-1 w-full h-full overflow-hidden"
      >
        <Editor
          height="100%"
          width="100%"
          language={language.toLowerCase()}
          value={code}
          theme="codelens-hacker"
          beforeMount={handleEditorWillMount}
          onMount={handleEditorDidMount}
          onChange={(val) => onChange?.(val ?? '')}
          loading={
            <div className="flex items-center justify-center h-full text-[#4d6b56] font-mono text-xs">
              INITIALIZING MONACO BUFFER...
            </div>
          }
          options={{
            readOnly,
            fontSize: 13.5,
            lineHeight: 22,
            fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
            lineNumbers: 'on',
            lineNumbersMinChars: 3,
            glyphMargin: true,
            folding: true,
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            automaticLayout: true,
            wordWrap: 'on',
            renderLineHighlight: 'line',
            padding: { top: 12, bottom: 12 },
            cursorBlinking: 'smooth',
            cursorSmoothCaretAnimation: 'on',
            smoothScrolling: true,
            tabSize: 4,
            insertSpaces: true,
            renderWhitespace: 'selection',
            bracketPairColorization: { enabled: true },
            hideCursorInOverviewRuler: true,
            overviewRulerBorder: false,
          }}
        />
      </div>

      {/* Editor Status Bar */}
      <div
        id="editor-status-bar"
        className="h-6 px-3 bg-[#05070a] border-t border-[#162019] flex items-center justify-between text-[10px] text-zinc-300 font-mono shrink-0 select-none"
      >
        <div className="flex items-center gap-3">
          <span className="text-[#00ff66]/90 font-medium tracking-wider uppercase">PYTHON</span>
          <span className="text-[#36493d]">//</span>
          <span className="text-zinc-300">SPACES: 4</span>
        </div>
        <div className="flex items-center gap-3">
          <span>
            LN: <span className="text-zinc-300">{cursorPos.line}</span>, COL:{' '}
            <span className="text-zinc-300">{cursorPos.col}</span> ({linesCount} LINES)
          </span>
          <span className="text-[#00ff66] font-medium flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-[#00ff66]" />
            ACTIVE
          </span>
        </div>
      </div>
    </div>
  );
};
