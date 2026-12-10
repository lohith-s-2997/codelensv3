import React from 'react';

interface AppLayoutProps {
  header: React.ReactNode;
  editor: React.ReactNode;
  viewport: React.ReactNode;
  output: React.ReactNode;
}

export const AppLayout: React.FC<AppLayoutProps> = ({
  header,
  editor,
  viewport,
  output,
}) => {
  return (
    <div
      id="codelens-root-app"
      className="flex flex-col h-screen w-screen bg-[#050608] text-zinc-100 overflow-hidden select-none"
    >
      {/* Top Header */}
      {header}

      {/* Main Workspace: Left Editor + Right Dominant Viewport & Lower Output */}
      <div id="codelens-workspace" className="flex-1 flex flex-col md:flex-row overflow-hidden relative">
        {/* Left Side: Code Editor Area */}
        <aside
          id="editor-sidebar-container"
          aria-label="Code Editor"
          className="w-full md:w-[380px] lg:w-[430px] shrink-0 h-[40vh] md:h-full flex flex-col z-10"
        >
          {editor}
        </aside>

        {/* Right Side: Dominant Visualization Viewport + Lower Program Output */}
        <main
          id="main-stage-container"
          aria-label="Visualization and Output Stage"
          className="flex-1 flex flex-col h-[60vh] md:h-full min-w-0 overflow-hidden relative"
        >
          {/* Dominant 3D Viewport */}
          <section
            id="viewport-primary-section"
            aria-label="3D Visualization Viewport"
            className="flex-1 min-h-0 relative bg-[#05070a]"
          >
            {viewport}
          </section>

          {/* Bottom or Small Lower Panel: Program Output */}
          <section
            id="output-lower-section"
            aria-label="Program Output Console"
            className="shrink-0"
          >
            {output}
          </section>
        </main>
      </div>
    </div>
  );
};
