import { useEffect, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { Download, FileText, Loader2, X } from 'lucide-react';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfPreviewModalProps {
  title: string;
  subtitle?: string;
  blob: Blob;
  fileName: string;
  onClose: () => void;
}

export function PdfPreviewModal({
  title,
  subtitle,
  blob,
  fileName,
  onClose,
}: PdfPreviewModalProps) {
  const [pages, setPages] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [renderError, setRenderError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setRenderError(null);
    setPages([]);

    (async () => {
      try {
        const buffer = await blob.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const loadingTask = pdfjsLib.getDocument({ data: bytes });
        const pdf = await loadingTask.promise;

        const renderedPages: string[] = [];
        const scale = 1.75;

        for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
          if (cancelled) return;
          const page = await pdf.getPage(pageNum);
          const viewport = page.getViewport({ scale });
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          if (!ctx) continue;

          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);

          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          await page.render({
            canvasContext: ctx,
            viewport,
            canvas,
          }).promise;

          renderedPages.push(canvas.toDataURL('image/png'));
        }

        if (!cancelled) {
          setPages(renderedPages);
        }
      } catch (err) {
        if (!cancelled) {
          setRenderError(
            err instanceof Error ? err.message : 'Unable to render PDF preview.'
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [blob]);

  const handleDownload = () => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
      <div className="bg-[#111824] border border-[#222d40] rounded-2xl max-w-4xl w-full p-5 space-y-4 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#222d40] pb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-5 h-5 text-[#14b8a6] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-base font-bold text-white truncate">{title}</h3>
              <p className="text-xs text-[#94a3b8] truncate">
                {subtitle ? `${subtitle} · ` : ''}
                {pages.length > 0 ? `${pages.length} page${pages.length === 1 ? '' : 's'}` : 'PDF Document'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleDownload}
              className="px-4 py-2 rounded-lg bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-xs font-semibold text-[#042f2e] flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg bg-[#182132] hover:bg-[#212d42] text-[#94a3b8] hover:text-white cursor-pointer"
              aria-label="Close PDF preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="w-full h-[72vh] overflow-y-auto rounded-xl border border-[#222d40] bg-[#182132] p-4 sm:p-6 space-y-5">
          {loading ? (
            <div className="h-full flex flex-col items-center justify-center gap-2.5 text-xs text-[#94a3b8]">
              <Loader2 className="w-6 h-6 animate-spin text-[#14b8a6]" />
              <span>Rendering PDF pages...</span>
            </div>
          ) : renderError ? (
            <div className="h-full flex flex-col items-center justify-center gap-3 text-center">
              <p className="text-sm text-rose-300">{renderError}</p>
              <button
                type="button"
                onClick={handleDownload}
                className="px-4 py-2 rounded-lg bg-gradient-to-r from-[#14b8a6] to-[#2dd4bf] text-xs font-semibold text-[#042f2e] cursor-pointer"
              >
                Download PDF instead
              </button>
            </div>
          ) : pages.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-[#94a3b8]">
              No pages found in PDF.
            </div>
          ) : (
            pages.map((src, idx) => (
              <div key={idx} className="space-y-1.5">
                <img
                  src={src}
                  alt={`${title} — Page ${idx + 1}`}
                  className="w-full max-w-[780px] mx-auto rounded-lg shadow-xl bg-white block"
                />
                <p className="text-center text-[11px] text-[#94a3b8] tabular-nums">
                  Page {idx + 1} of {pages.length}
                </p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
