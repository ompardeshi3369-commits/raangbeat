import { cn } from "@/lib/utils";
import { useEffect, useRef, useState } from "react";
import { usePlayer } from "@/contexts/PlayerContext";

interface AudioVisualizerProps {
  isPlaying: boolean;
  className?: string;
  barCount?: number;
  variant?: "bars" | "wave" | "circle" | "spectrum" | "heroWave";
}

function HeroSilkWave({ isPlaying, className }: { isPlaying: boolean; className?: string }) {
  const { progress, analyser } = usePlayer();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const isPlayingRef = useRef(isPlaying);
  const progressRef = useRef(progress);
  const analyserRef = useRef(analyser);

  useEffect(() => { isPlayingRef.current = isPlaying; }, [isPlaying]);
  useEffect(() => { progressRef.current = progress; }, [progress]);
  useEffect(() => { analyserRef.current = analyser; }, [analyser]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const width = 240;
    const height = 54;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let phase = 0;
    let phaseSpeed = 0.014;
    let smoothBass = 0.08;
    let smoothMid = 0.06;
    let buf = new Uint8Array(128);
    let rafId = 0;

    const drawRibbon = (
      freq: number,
      shift: number,
      amp: number,
      rgb: string,
      fillAlpha: number,
      strokeAlpha: number,
      lineWidth: number
    ) => {
      const midY = height / 2;
      const pts: Array<{ x: number; y: number }> = [];
      for (let i = 0; i <= 56; i++) {
        const u = i / 56;
        const x = u * width;
        const env = Math.pow(Math.sin(u * Math.PI), 1.35);
        const y =
          midY +
          (Math.sin(u * Math.PI * freq + shift) * 0.65 +
            Math.cos(u * Math.PI * (freq * 1.65) - shift * 0.7) * 0.35) *
            amp *
            env;
        pts.push({ x, y });
      }

      ctx.beginPath();
      ctx.moveTo(0, midY);
      pts.forEach((p) => ctx.lineTo(p.x, p.y));
      ctx.lineTo(width, midY);
      ctx.closePath();

      const grad = ctx.createLinearGradient(0, midY - amp - 3, 0, midY + amp + 3);
      grad.addColorStop(0, `rgba(${rgb}, ${fillAlpha})`);
      grad.addColorStop(0.5, `rgba(${rgb}, ${(fillAlpha * 0.28).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${rgb}, ${fillAlpha})`);
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.beginPath();
      pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.strokeStyle = `rgba(${rgb}, ${strokeAlpha})`;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    };

    const draw = () => {
      rafId = requestAnimationFrame(draw);
      ctx.clearRect(0, 0, width, height);

      const playing = isPlayingRef.current;
      const now = performance.now();
      const activeAnalyser = analyserRef.current;

      let targetBass = 0.07;
      let targetMid = 0.05;

      if (playing) {
        let hasReal = false;
        if (activeAnalyser) {
          if (buf.length !== activeAnalyser.frequencyBinCount) {
            buf = new Uint8Array(activeAnalyser.frequencyBinCount);
          }
          activeAnalyser.getByteFrequencyData(buf);
          let sum = 0;
          for (let j = 0; j < Math.min(44, buf.length); j++) sum += buf[j];
          if (sum > 30) {
            hasReal = true;
            let b = 0;
            let m = 0;
            for (let j = 1; j <= 10; j++) b += buf[j] || 0;
            for (let j = 11; j <= 28; j++) m += buf[j] || 0;
            targetBass = Math.min(1, Math.max(0.24, (b / 10 / 255) * 1.45));
            targetMid = Math.min(1, Math.max(0.2, (m / 18 / 255) * 1.65));
          }
        }
        if (!hasReal) {
          const t = progressRef.current > 0 ? progressRef.current : now / 1000;
          const beat = (t / 0.49) % 1;
          const kick = Math.pow(Math.max(0, 1 - beat * 1.9), 2.2) * 0.58;
          const swell = (Math.sin(now * 0.0036) * 0.5 + 0.5) * 0.25;
          targetBass = Math.min(0.95, 0.28 + kick + swell * 0.4);
          targetMid = Math.min(0.92, 0.24 + swell + kick * 0.3);
        }
      }

      smoothBass += (targetBass - smoothBass) * (playing ? 0.22 : 0.04);
      smoothMid += (targetMid - smoothMid) * (playing ? 0.2 : 0.04);
      phaseSpeed += ((playing ? 0.045 + smoothBass * 0.032 : 0.012) - phaseSpeed) * 0.04;
      phase += phaseSpeed;

      const midY = height / 2;
      const lineGrad = ctx.createLinearGradient(0, 0, width, 0);
      lineGrad.addColorStop(0, "rgba(255,255,255,0)");
      lineGrad.addColorStop(0.5, "rgba(255,255,255,0.22)");
      lineGrad.addColorStop(1, "rgba(255,255,255,0)");
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(width, midY);
      ctx.strokeStyle = lineGrad;
      ctx.lineWidth = 0.9;
      ctx.stroke();

      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      drawRibbon(2.2, phase, 20 * smoothBass, "255, 255, 255", 0.16, 0.85, 1.5);
      drawRibbon(3.1, -phase * 1.2 + 1.1, 15 * smoothMid, "165, 243, 252", 0.12, 0.58, 1.15);
      drawRibbon(2.2, phase + 0.55, 12 * smoothBass, "216, 180, 254", 0.1, 0.48, 1.0);
      ctx.restore();
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className={cn("block select-none pointer-events-none", className)}
      style={{ width: 240, height: 54 }}
    />
  );
}

export function AudioVisualizer({
  isPlaying,
  className,
  barCount = 20,
  variant = "bars",
}: AudioVisualizerProps) {
  const { progress, duration } = usePlayer();
  const [heights, setHeights] = useState<number[]>(Array(barCount).fill(15));
  const animationRef = useRef<number>();
  const progressRef = useRef(progress);
  const startTimeRef = useRef<number>(0);

  useEffect(() => {
    progressRef.current = progress;
  }, [progress]);

  useEffect(() => {
    if (!isPlaying) {
      // Smoothly animate bars down when paused
      const animateDown = () => {
        setHeights(prev => {
          const newHeights = prev.map(h => h + (15 - h) * 0.1);
          const allSettled = newHeights.every(h => Math.abs(h - 15) < 0.5);
          if (!allSettled) {
            animationRef.current = requestAnimationFrame(animateDown);
          }
          return newHeights;
        });
      };
      animateDown();
      return () => {
        if (animationRef.current) {
          cancelAnimationFrame(animationRef.current);
        }
      };
    }

    const animate = (timestamp: number) => {
      setHeights(prev => prev.map((prevHeight, i) => {
        const position = i / barCount;

        // Smooth flowing waves
        const wave1 = Math.sin(timestamp * 0.002 - position * Math.PI * 2.5) * 22;
        const wave2 = Math.sin(timestamp * 0.0015 - position * Math.PI * 1.8) * 16;

        const targetHeight = 52 + wave1 + wave2;

        // Balanced interpolation - not too slow, not too fast
        const smoothed = prevHeight + (targetHeight - prevHeight) * 0.08;

        return Math.min(92, Math.max(18, smoothed));
      }));

      animationRef.current = requestAnimationFrame(animate);
    };

    animationRef.current = requestAnimationFrame(animate);

    return () => {
      if (animationRef.current) {
        cancelAnimationFrame(animationRef.current);
      }
    };
  }, [isPlaying, barCount]);

  if (variant === "heroWave") {
    return <HeroSilkWave isPlaying={isPlaying} className={className} />;
  }

  if (variant === "bars" || variant === "spectrum") {
    return (
      <div className={cn("flex items-end justify-center gap-[2px] h-full", className)}>
        {heights.map((height, i) => {
          const progress = i / barCount;
          const hue = 330 - progress * 100;

          return (
            <div
              key={i}
              className="rounded-sm will-change-transform"
              style={{
                width: `${100 / barCount}%`,
                minWidth: '3px',
                maxWidth: '10px',
                height: `${height}%`,
                background: `hsla(${hue}, 85%, 60%, 0.95)`,
                boxShadow: isPlaying
                  ? `0 0 10px hsla(${hue}, 90%, 55%, 0.6)`
                  : 'none',
              }}
            />
          );
        })}
      </div>
    );
  }

  if (variant === "wave") {
    const points = heights.map((h, i) => {
      const x = (i / (barCount - 1)) * 200;
      const y = 25 - (h - 50) * 0.4;
      return `${x},${y}`;
    }).join(' L');

    return (
      <div className={cn("relative", className)}>
        <svg viewBox="0 0 200 50" className="w-full h-full">
          <defs>
            <linearGradient id="waveGradient" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="hsl(320, 100%, 60%)" />
              <stop offset="50%" stopColor="hsl(280, 100%, 60%)" />
              <stop offset="100%" stopColor="hsl(240, 100%, 60%)" />
            </linearGradient>
            <filter id="glow">
              <feGaussianBlur stdDeviation="2" result="coloredBlur" />
              <feMerge>
                <feMergeNode in="coloredBlur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          <path
            d={`M0,25 L${points} L200,25`}
            fill="none"
            stroke="url(#waveGradient)"
            strokeWidth="2"
            filter="url(#glow)"
          />
        </svg>
      </div>
    );
  }

  if (variant === "circle") {
    return (
      <div className={cn("relative flex items-center justify-center", className)}>
        <div className="relative w-full h-full">
          {heights.slice(0, 12).map((height, i) => {
            const angle = (i / 12) * 360;
            return (
              <div
                key={i}
                className="absolute left-1/2 top-1/2 w-1 rounded-full origin-bottom"
                style={{
                  height: `${height * 0.4}%`,
                  transform: `translate(-50%, -100%) rotate(${angle}deg)`,
                  background: `linear-gradient(to top, hsl(320, 100%, 55%), hsl(${280 + i * 8}, 100%, 60%))`,
                  boxShadow: `0 0 4px hsl(320, 100%, 55%)`,
                  transition: 'height 0.12s ease-out',
                }}
              />
            );
          })}
        </div>
      </div>
    );
  }

  return null;
}
