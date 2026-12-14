"use client";

import { useEffect, useRef, useState } from "react";

export function LiveHeroCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<{
    setPaused: (p: boolean) => void;
    resize: (width: number, height: number) => void;
    dispose: () => void;
  } | null>(null);
  const pausedRef = useRef(false);
  const [backend, setBackend] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) {
      pausedRef.current = true;
      setPaused(true);
    }

    let mounting = false;
    const mount = async () => {
      if (mounting || !active || !canvasRef.current) return;
      mounting = true;
      try {
        const { HeroPreviewEngine } = await import("@h12/engine");
        if (!active || !canvasRef.current) return;
        const preview = new HeroPreviewEngine();
        engineRef.current = preview;
        const activeBackend = await preview.mount(canvasRef.current, pausedRef.current || prefersReduced);
        if (!active) {
          preview.dispose();
          if (engineRef.current === preview) {
            engineRef.current = null;
          }
          return;
        }
        setBackend(activeBackend);
      } catch (err) {
        if (active) {
          setErrorMsg(err instanceof Error ? err.message : "Live 3D preview unavailable.");
        }
      } finally {
        mounting = false;
      }
    };

    const onResize = () => {
      const preview = engineRef.current;
      if (preview && canvasRef.current) {
        preview.resize(canvasRef.current.clientWidth, canvasRef.current.clientHeight);
      }
    };
    const onPageHide = (event: PageTransitionEvent) => {
      const preview = engineRef.current;
      if (!preview) return;
      if (event.persisted) {
        preview.setPaused(true);
      } else {
        preview.dispose();
        engineRef.current = null;
      }
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (!active || !event.persisted) return;
      const preview = engineRef.current;
      if (preview) {
        preview.setPaused(pausedRef.current || prefersReduced);
      } else {
        void mount();
      }
    };

    window.addEventListener("resize", onResize);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    void mount();

    return () => {
      active = false;
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  const togglePause = () => {
    const next = !paused;
    pausedRef.current = next;
    setPaused(next);
    engineRef.current?.setPaused(next);
  };

  return (
    <div className="relative h-[78vh] min-h-[520px] w-full overflow-hidden bg-[#1a2124]">
      <canvas
        ref={canvasRef}
        aria-label="Live real-time 3D golden hour aerial camera over Sector H-12 campus and Margalla Hills"
        className="block h-full w-full"
      />

      {errorMsg && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#181d18] p-6 text-center">
          <div className="max-w-md space-y-2 rounded border border-[#f3efe6]/20 bg-[#141614] p-5">
            <p className="font-mono-tabular text-xs uppercase text-[#d4923a]">
              Hardware Graphics Notice
            </p>
            <p className="text-sm text-[#e4ddd0]">{errorMsg}</p>
          </div>
        </div>
      )}

      {/* Subtle directional vignette solely to ensure WCAG AA contrast over bright golden-hour sky */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#141614] via-[#141614]/35 to-transparent"
      />

      {/* Live Renderer Readout & Camera Motion Pause Control (R-39 compliant) */}
      <div className="absolute right-5 top-5 z-10 flex items-center gap-2">
        {backend && (
          <span className="rounded border border-[#f3efe6]/25 bg-[#141614]/80 px-2.5 py-1.5 font-mono-tabular text-[11px] uppercase text-[#f3efe6]">
            Live Engine: {backend === "webgpu" ? "WebGPU" : "WebGL 2"}
          </span>
        )}
        <button
          type="button"
          onClick={togglePause}
          className="min-h-[36px] rounded border border-[#f3efe6]/30 bg-[#141614]/85 px-3 py-1.5 text-xs font-medium text-[#f3efe6] hover:border-[#d4923a]"
        >
          {paused ? "Resume Camera" : "Pause Camera"}
        </button>
      </div>
    </div>
  );
}
