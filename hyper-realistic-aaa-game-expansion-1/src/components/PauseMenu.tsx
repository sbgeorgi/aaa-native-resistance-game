"use client";

import { Home, Play, Save, Sliders, X } from "lucide-react";
import type { GameSettings, QualityPreset, SaveSnapshot, TimeLock } from "@/game/types";

interface Props {
  settings: GameSettings;
  stats: SaveSnapshot["worldState"]["stats"];
  saving: boolean;
  onUpdateSettings: (s: Partial<GameSettings>) => void;
  onSave: () => void;
  onResume: () => void;
  onExitToTitle: () => void;
}

export function PauseMenu({
  settings,
  stats,
  saving,
  onUpdateSettings,
  onSave,
  onResume,
  onExitToTitle,
}: Props) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 backdrop-blur-md p-4">
      <div className="glass-panel w-full max-w-2xl rounded-2xl p-6 animate-fade-up max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-amber-300/20 pb-3.5">
          <div className="flex items-center gap-2.5">
            <Sliders className="h-5 w-5 text-amber-300" />
            <h2 className="font-display text-xl font-bold tracking-[0.16em] uppercase text-amber-100">
              Paused & Settings
            </h2>
          </div>
          <button onClick={onResume} className="rounded-lg p-1.5 text-stone-300 hover:bg-white/10 cursor-pointer">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-5">
          {/* Graphics & Atmosphere */}
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-[0.18em] text-amber-200/85 mb-2">
                Graphics Preset (160 FPS Engine)
              </label>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: "ultra", label: "Ultra (Bloom)" },
                    { id: "high", label: "High" },
                    { id: "performance", label: "160 FPS" },
                    { id: "auto", label: "Auto" },
                  ] as Array<{ id: QualityPreset; label: string }>
                ).map((q) => (
                  <button
                    key={q.id}
                    onClick={() => onUpdateSettings({ quality: q.id })}
                    className={`rounded-lg border py-2 text-xs font-semibold uppercase tracking-wider cursor-pointer ${
                      settings.quality === q.id
                        ? "border-amber-300 bg-amber-400/20 text-amber-100"
                        : "border-white/10 bg-black/35 text-stone-300 hover:border-amber-300/40"
                    }`}
                  >
                    {q.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-[0.18em] text-amber-200/85 mb-2">
                Time of Day
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {(["golden", "noon", "dawn", "dusk", "night", "cycle"] as TimeLock[]).map((t) => (
                  <button
                    key={t}
                    onClick={() => onUpdateSettings({ timeLock: t })}
                    className={`rounded-lg border py-1.5 text-[11px] font-semibold uppercase tracking-wider cursor-pointer ${
                      settings.timeLock === t
                        ? "border-teal-300 bg-teal-400/20 text-teal-100"
                        : "border-white/10 bg-black/35 text-stone-300 hover:border-teal-300/40"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3 pt-1">
              <div>
                <div className="flex justify-between text-xs text-stone-300 mb-1">
                  <span>Audio Volume</span>
                  <span>{settings.volume}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={settings.volume}
                  onChange={(e) => onUpdateSettings({ volume: Number(e.target.value), sound: Number(e.target.value) > 0 })}
                  className="w-full accent-amber-400"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs text-stone-300 mb-1">
                  <span>Look Sensitivity</span>
                  <span>{settings.sensitivity}%</span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={100}
                  value={settings.sensitivity}
                  onChange={(e) => onUpdateSettings({ sensitivity: Number(e.target.value) })}
                  className="w-full accent-amber-400"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs text-stone-300 mb-1">
                  <span>Field of View</span>
                  <span>{settings.fov}°</span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={90}
                  value={settings.fov}
                  onChange={(e) => onUpdateSettings({ fov: Number(e.target.value) })}
                  className="w-full accent-amber-400"
                />
              </div>
              <label className="flex items-center justify-between text-xs text-stone-200 cursor-pointer">
                <span>Show FPS & Draw-Call Telemetry (F3)</span>
                <input
                  type="checkbox"
                  checked={settings.showFps}
                  onChange={(e) => onUpdateSettings({ showFps: e.target.checked })}
                  className="h-4 w-4 accent-amber-400"
                />
              </label>
            </div>
          </div>

          {/* Stats & Controls */}
          <div className="space-y-4">
            <div className="rounded-xl border border-white/10 bg-black/35 p-3.5">
              <div className="text-xs font-bold uppercase tracking-[0.18em] text-teal-300 mb-2">
                Campaign Deeds
              </div>
              <div className="grid grid-cols-2 gap-y-1.5 text-xs text-stone-300">
                <span>Foes Defeated</span><span className="text-right font-mono text-amber-200">{stats.enemiesDefeated}</span>
                <span>Villains Slain</span><span className="text-right font-mono text-amber-200">{stats.bossesDefeated}</span>
                <span>Ships Captured</span><span className="text-right font-mono text-amber-200">{stats.shipsCaptured}</span>
                <span>Shrines Awakened</span><span className="text-right font-mono text-amber-200">{stats.shrinesAwakened}</span>
                <span>Quests Completed</span><span className="text-right font-mono text-amber-200">{stats.questsCompleted}</span>
                <span>Distance Voyaged</span><span className="text-right font-mono text-amber-200">{Math.round(stats.distanceTraveled)}m</span>
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-black/35 p-3.5 text-[11px] text-stone-300 space-y-1">
              <div className="text-xs font-bold uppercase tracking-[0.18em] text-amber-300 mb-1.5">
                Controls
              </div>
              <div className="flex justify-between"><span>Move / Sail</span><span className="text-stone-100">W A S D</span></div>
              <div className="flex justify-between"><span>Look / Lock Mouse</span><span className="text-stone-100">Drag · Arrows · Dbl-Click</span></div>
              <div className="flex justify-between"><span>Attack / Hold Charge</span><span className="text-stone-100">Click or F</span></div>
              <div className="flex justify-between"><span>Switch Weapon</span><span className="text-stone-100">1–6 or Scroll</span></div>
              <div className="flex justify-between"><span>Sunburst / Conch</span><span className="text-stone-100">Q / R</span></div>
              <div className="flex justify-between"><span>Sprint / Jump / View</span><span className="text-stone-100">Shift / Space / V</span></div>
              <div className="flex justify-between"><span>Interact / Board</span><span className="text-stone-100">E</span></div>
              <div className="flex justify-between"><span>Atlas / Pack / Journal</span><span className="text-stone-100">M / I / J</span></div>
            </div>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap gap-2.5 border-t border-amber-300/20 pt-4">
          <button
            onClick={onResume}
            className="btn-gold flex items-center gap-2 rounded-lg px-5 py-2.5 text-xs font-bold uppercase tracking-widest cursor-pointer"
          >
            <Play className="h-3.5 w-3.5 fill-current" /> Resume
          </button>
          <button
            onClick={onSave}
            disabled={saving}
            className="btn-obsidian flex items-center gap-2 rounded-lg px-5 py-2.5 text-xs font-bold uppercase tracking-widest cursor-pointer"
          >
            <Save className="h-3.5 w-3.5 text-teal-300" /> {saving ? "Saving…" : "Save to Cloud"}
          </button>
          <button
            onClick={onExitToTitle}
            className="ml-auto flex items-center gap-2 rounded-lg border border-red-400/30 bg-red-950/30 px-4 py-2.5 text-xs font-bold uppercase tracking-widest text-red-200 hover:bg-red-900/40 cursor-pointer"
          >
            <Home className="h-3.5 w-3.5" /> Title Screen
          </button>
        </div>
      </div>
    </div>
  );
}
