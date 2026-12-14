import { useState, forwardRef, useMemo } from "react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { Music, Zap, Volume2, Waves, Sparkles, RotateCcw } from "lucide-react";

interface EqualizerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onApplyPreset: (preset: EqualizerPreset) => void;
  onBandChange: (bands: number[]) => void;
  currentBands: number[];
  bassBoost: number;
  onBassBoostChange: (value: number) => void;
  automixEnabled: boolean;
  onAutomixToggle: (enabled: boolean) => void;
  crossfadeSeconds: number;
  onCrossfadeChange: (seconds: number) => void;
  isCrossfading?: boolean;
}

export interface EqualizerPreset {
  name: string;
  bands: number[];
  bassBoost: number;
}

const presets: EqualizerPreset[] = [
  { name: "Flat", bands: [0, 0, 0, 0, 0, 0, 0, 0], bassBoost: 0 },
  { name: "Bass Boost", bands: [6, 5, 4, 2, 0, 0, 0, 0], bassBoost: 6 },
  { name: "Treble Boost", bands: [0, 0, 0, 0, 2, 4, 5, 6], bassBoost: 0 },
  { name: "Vocal", bands: [-2, -1, 0, 3, 4, 3, 0, -1], bassBoost: 0 },
  { name: "Rock", bands: [5, 4, 2, 0, -1, 0, 3, 5], bassBoost: 3 },
  { name: "Pop", bands: [1, 3, 4, 3, 1, 0, 1, 2], bassBoost: 2 },
  { name: "Jazz", bands: [3, 2, 1, 2, -1, -1, 0, 2], bassBoost: 1 },
  { name: "Classical", bands: [4, 3, 2, 1, 0, 1, 2, 4], bassBoost: 0 },
  { name: "Electronic", bands: [5, 4, 2, 0, 1, 3, 4, 5], bassBoost: 5 },
  { name: "Bollywood", bands: [4, 3, 2, 3, 4, 3, 2, 3], bassBoost: 4 },
];

const frequencies = ["60Hz", "170Hz", "310Hz", "600Hz", "1kHz", "3kHz", "6kHz", "12kHz"];

// Forward ref wrapper for DialogTitle to fix ref warning
const EqualizerDialogTitle = forwardRef<HTMLHeadingElement, React.HTMLAttributes<HTMLHeadingElement>>(
  (props, ref) => <DialogTitle ref={ref} {...props} />
);
EqualizerDialogTitle.displayName = "EqualizerDialogTitle";

export function EqualizerModal({
  isOpen,
  onClose,
  onApplyPreset,
  onBandChange,
  currentBands,
  bassBoost,
  onBassBoostChange,
  automixEnabled,
  onAutomixToggle,
  crossfadeSeconds,
  onCrossfadeChange,
  isCrossfading = false,
}: EqualizerModalProps) {
  const detectedPreset = useMemo(() => {
    const match = presets.find(
      (p) =>
        p.bassBoost === bassBoost &&
        p.bands.every((b, idx) => b === currentBands[idx])
    );
    return match ? match.name : "Custom";
  }, [currentBands, bassBoost]);

  const [manualPreset, setManualPreset] = useState<string | null>(null);
  const activePreset = manualPreset && detectedPreset !== "Custom" ? manualPreset : detectedPreset;

  const handlePresetClick = (preset: EqualizerPreset) => {
    setManualPreset(preset.name);
    onApplyPreset(preset);
  };

  const handleBandChange = (index: number, value: number[]) => {
    const newBands = [...currentBands];
    newBands[index] = value[0];
    onBandChange(newBands);
    setManualPreset(null);
  };

  const isFlat = bassBoost === 0 && currentBands.every((b) => b === 0);

  const handleResetEq = () => {
    setManualPreset("Flat");
    onApplyPreset(presets[0]);
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-2xl glass-card border-border/50 max-h-[90vh] overflow-y-auto">
        <div className="mb-4 flex items-center justify-between pr-8 gap-3">
          <EqualizerDialogTitle className="gradient-text text-xl flex items-center gap-2">
            <Waves className="w-5 h-5" /> Equalizer & Automix
          </EqualizerDialogTitle>
          <button
            type="button"
            onClick={handleResetEq}
            disabled={isFlat}
            className={cn(
              "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-all",
              isFlat
                ? "opacity-40 cursor-not-allowed bg-muted/30 border-border/40 text-muted-foreground"
                : "bg-muted/50 hover:bg-muted border-border/60 text-foreground hover:border-primary/50"
            )}
            title="Reset all frequency bands and bass boost to Flat (0 dB)"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
          <DialogDescription className="sr-only">
            Adjust real-time equalizer settings, bass boost, and automix crossfade
          </DialogDescription>
        </div>

        {/* Automix Crossfade Section */}
        <div className="mb-4 p-4 rounded-xl bg-gradient-to-r from-primary/10 via-accent/10 to-neon-purple/10 border border-primary/25">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-primary/15 text-primary">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-medium text-sm">Automix Crossfade</span>
                  {isCrossfading && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-primary/20 text-primary font-semibold animate-pulse">
                      MIXING LIVE
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  Seamlessly blend tracks together before each song ends
                </p>
              </div>
            </div>
            <Switch
              checked={automixEnabled}
              onCheckedChange={onAutomixToggle}
              aria-label="Toggle Automix Crossfade"
            />
          </div>

          {automixEnabled && (
            <div className="mt-3 pt-3 border-t border-border/40 flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs text-muted-foreground">Crossfade Duration</span>
              <div className="flex items-center gap-1.5">
                {[2, 4, 6, 8].map((sec) => (
                  <button
                    key={sec}
                    onClick={() => onCrossfadeChange(sec)}
                    className={cn(
                      "px-2.5 py-1 rounded-lg text-xs font-mono font-medium transition-all",
                      crossfadeSeconds === sec
                        ? "bg-primary text-primary-foreground shadow-[0_0_12px_hsl(190_100%_50%/0.35)]"
                        : "bg-muted/50 text-muted-foreground hover:text-foreground hover:bg-muted"
                    )}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Bass Boost Section */}
        <div className="mb-6 p-4 rounded-xl bg-gradient-to-r from-orange-500/10 to-red-500/10 border border-orange-500/20">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Zap className="w-5 h-5 text-orange-400" />
              <span className="font-medium">Bass Boost</span>
            </div>
            <span className="text-sm text-orange-400 font-mono">{bassBoost > 0 ? `+${bassBoost}` : bassBoost}dB</span>
          </div>
          <Slider
            value={[bassBoost]}
            min={-6}
            max={12}
            step={1}
            onValueChange={(value) => onBassBoostChange(value[0])}
            className="[&_[role=slider]]:bg-orange-500 [&_[role=slider]]:border-orange-400"
          />
        </div>

        {/* Presets Grid */}
        <div className="mb-6">
          <h3 className="text-sm font-medium text-muted-foreground mb-3 flex items-center gap-2">
            <Music className="w-4 h-4" /> Presets
          </h3>
          <div className="grid grid-cols-5 gap-2">
            {presets.map((preset) => (
              <button
                key={preset.name}
                onClick={() => handlePresetClick(preset)}
                className={cn(
                  "px-3 py-2 rounded-lg text-sm font-medium transition-all",
                  activePreset === preset.name
                    ? "bg-gradient-to-r from-primary to-accent text-primary-foreground shadow-[0_0_15px_hsl(190_100%_50%/0.3)]"
                    : "bg-muted/50 hover:bg-muted text-muted-foreground hover:text-foreground"
                )}
              >
                {preset.name}
              </button>
            ))}
          </div>
        </div>

        {/* Equalizer Bands */}
        <div className="mb-4">
          <h3 className="text-sm font-medium text-muted-foreground mb-4 flex items-center gap-2">
            <Volume2 className="w-4 h-4" /> Frequency Bands
          </h3>
          <div className="flex items-end justify-between gap-2 h-48 px-2">
            {currentBands.map((value, index) => (
              <div key={index} className="flex flex-col items-center gap-2 flex-1">
                <div className="h-40 flex flex-col justify-center">
                  <Slider
                    orientation="vertical"
                    value={[value]}
                    min={-12}
                    max={12}
                    step={1}
                    onValueChange={(val) => handleBandChange(index, val)}
                    className="h-32"
                  />
                </div>
                <span className="text-xs text-muted-foreground">{frequencies[index]}</span>
                <span className={cn(
                  "text-xs font-mono",
                  value > 0 ? "text-green-400" : value < 0 ? "text-red-400" : "text-muted-foreground"
                )}>
                  {value > 0 ? `+${value}` : value}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Visual feedback */}
        <div className="p-4 rounded-xl bg-muted/30 border border-border/50">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm text-muted-foreground">Live Preview</span>
            <span className="text-xs px-2 py-1 rounded-full bg-primary/20 text-primary">
              {activePreset}
            </span>
          </div>
          <div className="flex items-end justify-center gap-1 h-12">
            {currentBands.map((value, index) => (
              <div
                key={index}
                className="w-4 rounded-t bg-gradient-to-t from-primary to-accent transition-all duration-300"
                style={{ height: `${((value + 12) / 24) * 100}%` }}
              />
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
