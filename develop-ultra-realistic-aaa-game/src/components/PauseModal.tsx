"use client";

import { CloudRain, Crown, Home, Play, RotateCcw, Save, Settings, Sun, Trophy, X } from "lucide-react";
import type { ActiveDialogue, DialogueChoice, GameSettings, HudSnapshot, QualityPreset, WeatherMode } from "@/game/types";

interface PauseModalProps {
  hud: HudSnapshot;
  settings: GameSettings;
  fromTitle?: boolean;
  saving: boolean;
  onChangeSettings: (s: GameSettings) => void;
  onSetTime: (h: number) => void;
  onSetWeather: (w: WeatherMode) => void;
  onSave: () => void;
  onRecordHall: () => void;
  onResume: () => void;
  onReturnTitle: () => void;
}

export function PauseModal({
  hud,
  settings,
  fromTitle,
  saving,
  onChangeSettings,
  onSetTime,
  onSetWeather,
  onSave,
  onRecordHall,
  onResume,
  onReturnTitle,
}: PauseModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="glass-panel rounded-2xl w-full max-w-2xl max-h-[88vh] overflow-y-auto p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Settings className="w-5 h-5 text-[#e5b55c]" />
            <h2 className="font-display text-xl tracking-[0.18em] text-[#e5b55c] uppercase">
              {fromTitle ? "Graphics & Audio" : "Paused"}
            </h2>
          </div>
          <button onClick={onResume} className="p-1.5 rounded hover:bg-white/10 text-[#f5ead6]/70 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Quality Preset */}
        <div>
          <label className="block text-[10px] uppercase tracking-[0.24em] text-[#e5b55c]/85 mb-2">
            3D Engine Quality Preset
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(
              [
                { id: "auto", label: "Auto", sub: "Adaptive DPR" },
                { id: "fps160", label: "160 FPS", sub: "Max Throughput" },
                { id: "high", label: "High", sub: "Balanced PBR" },
                { id: "ultra", label: "Ultra", sub: "2K Shadows + Mirror" },
              ] as { id: QualityPreset; label: string; sub: string }[]
            ).map((q) => (
              <button
                key={q.id}
                onClick={() => onChangeSettings({ ...settings, quality: q.id })}
                className={`p-2.5 rounded-lg border text-left transition cursor-pointer ${
                  settings.quality === q.id
                    ? "border-[#e5b55c] bg-[#e5b55c]/15"
                    : "border-white/10 bg-white/5 hover:border-white/25"
                }`}
              >
                <div className="text-xs font-semibold text-[#f5ead6]">{q.label}</div>
                <div className="text-[10px] text-[#f5ead6]/60">{q.sub}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Sliders & toggles */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <label className="space-y-1">
            <span className="flex justify-between text-[#f5ead6]/80">
              <span>Master Volume</span>
              <span className="font-mono text-[#e5b55c]">{settings.volume}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={100}
              value={settings.volume}
              onChange={(e) => onChangeSettings({ ...settings, volume: Number(e.target.value), sound: Number(e.target.value) > 0 })}
              className="w-full accent-[#e5b55c]"
            />
          </label>
          <label className="space-y-1">
            <span className="flex justify-between text-[#f5ead6]/80">
              <span>Look Sensitivity</span>
              <span className="font-mono text-[#e5b55c]">{settings.sensitivity}</span>
            </span>
            <input
              type="range"
              min={15}
              max={100}
              value={settings.sensitivity}
              onChange={(e) => onChangeSettings({ ...settings, sensitivity: Number(e.target.value) })}
              className="w-full accent-[#e5b55c]"
            />
          </label>
          <label className="space-y-1">
            <span className="flex justify-between text-[#f5ead6]/80">
              <span>Field of View</span>
              <span className="font-mono text-[#e5b55c]">{settings.fov}°</span>
            </span>
            <input
              type="range"
              min={50}
              max={85}
              value={settings.fov}
              onChange={(e) => onChangeSettings({ ...settings, fov: Number(e.target.value) })}
              className="w-full accent-[#e5b55c]"
            />
          </label>
          <div className="grid grid-cols-2 gap-2 pt-1">
            {[
              { k: "bloom", label: "HDR Bloom" },
              { k: "showFps", label: "FPS Readout" },
              { k: "autoTimeCycle", label: "Day/Night Cycle" },
              { k: "invertY", label: "Invert Y" },
            ].map((tg) => {
              const key = tg.k as keyof GameSettings;
              const val = Boolean(settings[key]);
              return (
                <button
                  key={tg.k}
                  onClick={() => onChangeSettings({ ...settings, [key]: !val })}
                  className={`px-2.5 py-2 rounded border text-[11px] cursor-pointer ${
                    val ? "border-[#2dd4bf] bg-[#2dd4bf]/15 text-[#ccfbf1]" : "border-white/10 bg-white/5 text-[#f5ead6]/60"
                  }`}
                >
                  {tg.label}: {val ? "ON" : "OFF"}
                </button>
              );
            })}
          </div>
        </div>

        {/* Atmosphere / Time of Day / Weather */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-white/10 pt-4">
          <div>
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.22em] text-[#e5b55c]/85 mb-2">
              <Sun className="w-3.5 h-3.5" /> Time of Day
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: "Dawn", h: 6.4 },
                { label: "Morning", h: 7.8 },
                { label: "Noon", h: 12.2 },
                { label: "Sunset", h: 17.6 },
                { label: "Starlight", h: 22.5 },
              ].map((t) => (
                <button
                  key={t.label}
                  onClick={() => onSetTime(t.h)}
                  className="px-2.5 py-1 rounded bg-white/10 hover:bg-[#e5b55c]/25 text-[11px] cursor-pointer"
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.22em] text-[#2dd4bf]/85 mb-2">
              <CloudRain className="w-3.5 h-3.5" /> Weather
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(["golden", "clear", "breeze", "mist", "storm"] as WeatherMode[]).map((w) => (
                <button
                  key={w}
                  onClick={() => onSetWeather(w)}
                  className={`px-2.5 py-1 rounded text-[11px] capitalize cursor-pointer ${
                    hud.weather === w ? "bg-[#2dd4bf] text-[#071315] font-semibold" : "bg-white/10 hover:bg-white/20"
                  }`}
                >
                  {w}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Controls cheat sheet */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1 text-[11px] text-[#f5ead6]/70 bg-black/30 rounded-lg p-3 border border-white/10 font-mono">
          <span><b className="text-[#e5b55c]">WASD</b> Move / Sail</span>
          <span><b className="text-[#e5b55c]">LMB / F</b> Attack</span>
          <span><b className="text-[#e5b55c]">1–7</b> Weapons</span>
          <span><b className="text-[#e5b55c]">Q</b> Tide Surge + Aegis</span>
          <span><b className="text-[#e5b55c]">R</b> Hurakán Ultimate</span>
          <span><b className="text-[#e5b55c]">T</b> Spirit Vision</span>
          <span><b className="text-[#e5b55c]">C / RMB</b> Dodge Roll</span>
          <span><b className="text-[#e5b55c]">E</b> Interact / Board</span>
          <span><b className="text-[#e5b55c]">H</b> Quick Heal</span>
          <span><b className="text-[#e5b55c]">I</b> Pack &amp; Vault</span>
          <span><b className="text-[#e5b55c]">M</b> World Atlas</span>
          <span><b className="text-[#e5b55c]">J</b> Quests &amp; Codex</span>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap gap-2 justify-end pt-2">
          {!fromTitle && (
            <>
              <button
                onClick={onSave}
                disabled={saving}
                className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#2dd4bf]/20 hover:bg-[#2dd4bf]/35 border border-[#2dd4bf]/50 text-xs uppercase tracking-wider cursor-pointer"
              >
                <Save className="w-4 h-4" />
                {saving ? "Saving…" : "Save to DB"}
              </button>
              <button
                onClick={onRecordHall}
                className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-xs uppercase tracking-wider cursor-pointer"
              >
                <Trophy className="w-4 h-4 text-[#e5b55c]" />
                Record in Hall
              </button>
              <button
                onClick={onReturnTitle}
                className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-white/5 hover:bg-red-500/20 border border-white/10 text-xs uppercase tracking-wider cursor-pointer"
              >
                <Home className="w-4 h-4" />
                Title
              </button>
            </>
          )}
          <button
            onClick={onResume}
            className="flex items-center gap-2 px-6 py-2.5 rounded-lg bg-gradient-to-r from-[#e5b55c] to-[#c89235] text-[#0a0f15] font-semibold text-xs uppercase tracking-[0.16em] cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" />
            {fromTitle ? "Done" : "Resume"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function DialogueOverlay({
  dialogue,
  onChoose,
}: {
  dialogue: ActiveDialogue;
  onChoose: (c: DialogueChoice) => void;
}) {
  return (
    <div className="fixed inset-x-0 bottom-8 z-40 flex justify-center px-4">
      <div className="glass-panel rounded-2xl w-full max-w-2xl p-5 space-y-4">
        <div className="flex items-baseline justify-between border-b border-white/10 pb-2">
          <div>
            <h3 className="font-display text-xl" style={{ color: dialogue.accent }}>
              {dialogue.name}
            </h3>
            <div className="text-[10px] uppercase tracking-[0.22em] text-[#f5ead6]/60">
              {dialogue.role} · {dialogue.islandName}
            </div>
          </div>
        </div>
        <p className="text-sm text-[#f5ead6]/92 leading-relaxed">&ldquo;{dialogue.text}&rdquo;</p>
        <div className="flex flex-wrap gap-2">
          {dialogue.choices.map((c) => (
            <button
              key={c.id}
              onClick={() => onChoose(c)}
              className="px-4 py-2 rounded-lg bg-white/10 hover:bg-[#e5b55c]/25 border border-[#e5b55c]/35 text-xs text-[#f5ead6] transition cursor-pointer"
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function OutcomeOverlay({
  kind,
  hud,
  onContinue,
  onRespawn,
  onRecordHall,
  onTitle,
}: {
  kind: "victory" | "defeat";
  hud: HudSnapshot;
  onContinue: () => void;
  onRespawn: () => void;
  onRecordHall: () => void;
  onTitle: () => void;
}) {
  const win = kind === "victory";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4">
      <div className="glass-panel rounded-2xl max-w-lg w-full p-8 text-center space-y-5">
        {win ? (
          <Crown className="w-12 h-12 text-[#e5b55c] mx-auto" />
        ) : (
          <RotateCcw className="w-12 h-12 text-red-400 mx-auto" />
        )}
        <h2 className="font-display text-4xl tracking-[0.16em] text-[#fff3d1] uppercase">
          {win ? "The Isles Are Free" : "Fallen to the Tide"}
        </h2>
        <p className="text-sm text-[#f5ead6]/75">
          {win
            ? "Governor-General Valderrama has fallen and Fuerte Hierro's banners lie broken. The Sovereign Isles sing your name forever."
            : "The ancestral spirits gather your breath and call you back to the warm hearth of Aroa-Yara."}
        </p>
        <div className="grid grid-cols-3 gap-2 text-xs font-mono bg-black/35 rounded-lg p-3 border border-white/10">
          <div>
            <div className="text-[#e5b55c] text-lg">{hud.stats.enemiesDefeated}</div>
            <div className="text-[#f5ead6]/55">Foes</div>
          </div>
          <div>
            <div className="text-[#2dd4bf] text-lg">{hud.liberatedIslands.length}/6</div>
            <div className="text-[#f5ead6]/55">Isles</div>
          </div>
          <div>
            <div className="text-[#fde047] text-lg">Lv.{hud.level}</div>
            <div className="text-[#f5ead6]/55">{hud.guanin}G</div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 justify-center">
          {win ? (
            <>
              <button
                onClick={onRecordHall}
                className="px-5 py-2.5 rounded-lg bg-[#2dd4bf]/25 border border-[#2dd4bf]/60 text-xs uppercase tracking-wider cursor-pointer"
              >
                Inscribe in Hall
              </button>
              <button
                onClick={onContinue}
                className="px-6 py-2.5 rounded-lg bg-gradient-to-r from-[#e5b55c] to-[#c89235] text-[#0a0f15] font-semibold text-xs uppercase tracking-wider cursor-pointer"
              >
                Keep Exploring
              </button>
            </>
          ) : (
            <button
              onClick={onRespawn}
              className="px-6 py-2.5 rounded-lg bg-gradient-to-r from-[#e5b55c] to-[#c89235] text-[#0a0f15] font-semibold text-xs uppercase tracking-wider cursor-pointer"
            >
              Rise at Aroa-Yara
            </button>
          )}
          <button
            onClick={onTitle}
            className="px-5 py-2.5 rounded-lg bg-white/10 border border-white/15 text-xs uppercase tracking-wider cursor-pointer"
          >
            Title Screen
          </button>
        </div>
      </div>
    </div>
  );
}
