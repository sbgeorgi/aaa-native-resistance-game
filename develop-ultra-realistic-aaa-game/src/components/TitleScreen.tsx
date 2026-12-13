"use client";

import { useState } from "react";
import { Compass, Crown, Play, Plus, Shield, Sparkles, Trash2, Trophy, Waves } from "lucide-react";
import type { HeroId } from "@/game/types";
import type { SaveSummary } from "@/lib/save-types";
import type { ChronicleRecordRow } from "@/db/schema";

interface TitleScreenProps {
  loading: boolean;
  loadProgress: number;
  loadLabel: string;
  saves: SaveSummary[];
  chronicle: ChronicleRecordRow[];
  busy: boolean;
  onNewGame: (slot: number, heroId: HeroId, heroName: string) => void;
  onLoadSave: (id: number) => void;
  onDeleteSave: (id: number) => void;
  onOpenSettings: () => void;
}

export function TitleScreen({
  loading,
  loadProgress,
  loadLabel,
  saves,
  chronicle,
  busy,
  onNewGame,
  onLoadSave,
  onDeleteSave,
  onOpenSettings,
}: TitleScreenProps) {
  const [panel, setPanel] = useState<"main" | "new" | "load" | "hall">("main");
  const [heroId, setHeroId] = useState<HeroId>("amana");
  const [heroName, setHeroName] = useState("Amana");
  const [slot, setSlot] = useState(1);

  const latest = saves[0];

  const pickHero = (id: HeroId) => {
    setHeroId(id);
    setHeroName(id === "amana" ? "Amana" : "Araya");
  };

  return (
    <div className="fixed inset-0 z-30 flex flex-col justify-between overflow-hidden">
      {/* Key art shown full-bleed while loading, then softly fades behind the live 3D orbital camera */}
      <div
        className={`absolute inset-0 bg-cover bg-center transition-opacity duration-1000 ${
          loading ? "opacity-100" : "opacity-25"
        }`}
        style={{ backgroundImage: "url('/art/hero-keyart.jpg')" }}
      />
      <div className="absolute inset-0 bg-gradient-to-r from-[#060a10]/92 via-[#060a10]/55 to-transparent" />
      <div className="absolute inset-0 bg-gradient-to-t from-[#060a10]/85 via-transparent to-[#060a10]/40" />

      {/* Top subtle emblem bar */}
      <div className="relative z-10 flex items-center justify-between px-8 pt-6 text-xs tracking-[0.26em] uppercase text-[#e5b55c]/80">
        <span className="flex items-center gap-2">
          <Waves className="w-4 h-4 text-[#2dd4bf]" />
          Araya × Tideborn · Unified Edition
        </span>
        <span className="hidden sm:inline text-[#f5ead6]/60">7 Islands · 1,600m Open World · PostgreSQL Chronicle</span>
      </div>

      {/* Center-left monumental title & actions */}
      <div className="relative z-10 px-8 sm:px-14 max-w-2xl">
        <div className="mb-2 flex items-center gap-3 text-xs tracking-[0.38em] uppercase text-[#2dd4bf]">
          <span className="h-px w-8 bg-[#2dd4bf]/70" />
          Sovereign Isles
        </div>
        <h1 className="font-display text-5xl sm:text-7xl font-bold tracking-[0.08em] text-transparent bg-clip-text bg-gradient-to-b from-[#fff3d1] via-[#e5b55c] to-[#a87428] drop-shadow-[0_6px_30px_rgba(0,0,0,0.85)] leading-[0.98]">
          ARAYA
          <span className="block text-3xl sm:text-5xl tracking-[0.22em] text-[#f5ead6] mt-1">
            TIDEBORN
          </span>
        </h1>
        <p className="mt-4 text-sm sm:text-base text-[#f5ead6]/80 max-w-lg leading-relaxed">
          Rise as guardian of a vast sunlit archipelago. Unite the thriving capital of Aroa-Yara,
          sail stolen galleons, commune with ancestral Hupia, and shatter the iron bastion of Fuerte Hierro.
        </p>

        {loading ? (
          <div className="mt-8 max-w-md">
            <div className="flex justify-between text-xs uppercase tracking-[0.2em] text-[#e5b55c] mb-2">
              <span>{loadLabel}</span>
              <span className="font-mono">{Math.round(loadProgress * 100)}%</span>
            </div>
            <div className="h-2 rounded-full bg-white/10 overflow-hidden border border-[#e5b55c]/30">
              <div
                className="h-full bg-gradient-to-r from-[#0d9488] via-[#2dd4bf] to-[#e5b55c] transition-all duration-200"
                style={{ width: `${Math.max(4, loadProgress * 100)}%` }}
              />
            </div>
          </div>
        ) : panel === "main" ? (
          <div className="mt-8 flex flex-col gap-3 max-w-xs">
            {latest && (
              <button
                disabled={busy}
                onClick={() => onLoadSave(latest.id)}
                className="group flex items-center justify-between px-6 py-3.5 rounded-lg bg-gradient-to-r from-[#e5b55c] to-[#c89235] text-[#0b0e13] font-semibold tracking-[0.14em] uppercase text-sm shadow-[0_10px_30px_rgba(229,181,92,0.32)] hover:brightness-110 transition cursor-pointer disabled:opacity-50"
              >
                <span className="flex items-center gap-2.5">
                  <Play className="w-4 h-4 fill-current" />
                  Continue · {latest.heroName}
                </span>
                <span className="text-xs opacity-75">Lv.{latest.level}</span>
              </button>
            )}
            <button
              disabled={busy}
              onClick={() => setPanel("new")}
              className={`flex items-center gap-3 px-6 py-3.5 rounded-lg font-semibold tracking-[0.14em] uppercase text-sm transition cursor-pointer ${
                latest
                  ? "glass-panel text-[#f5ead6] hover:border-[#e5b55c]/70"
                  : "bg-gradient-to-r from-[#e5b55c] to-[#c89235] text-[#0b0e13] shadow-[0_10px_30px_rgba(229,181,92,0.32)] hover:brightness-110"
              }`}
            >
              <Plus className="w-4 h-4" />
              New Journey
            </button>
            <button
              onClick={() => setPanel("load")}
              className="flex items-center justify-between px-6 py-3 rounded-lg glass-panel text-[#f5ead6]/90 hover:border-[#e5b55c]/65 tracking-[0.14em] uppercase text-xs transition cursor-pointer"
            >
              <span className="flex items-center gap-3">
                <Compass className="w-4 h-4 text-[#2dd4bf]" />
                Load Chronicle
              </span>
              <span className="font-mono text-[#e5b55c]">{saves.length}</span>
            </button>
            <button
              onClick={() => setPanel("hall")}
              className="flex items-center gap-3 px-6 py-3 rounded-lg glass-panel text-[#f5ead6]/90 hover:border-[#e5b55c]/65 tracking-[0.14em] uppercase text-xs transition cursor-pointer"
            >
              <Trophy className="w-4 h-4 text-[#e5b55c]" />
              Hall of Resistance
            </button>
            <button
              onClick={onOpenSettings}
              className="flex items-center gap-3 px-6 py-3 rounded-lg glass-panel text-[#f5ead6]/75 hover:text-[#f5ead6] hover:border-[#e5b55c]/65 tracking-[0.14em] uppercase text-xs transition cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-[#2dd4bf]" />
              Graphics &amp; Audio
            </button>
          </div>
        ) : panel === "new" ? (
          <div className="mt-6 glass-panel rounded-xl p-5 max-w-md space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg tracking-[0.16em] text-[#e5b55c]">Choose Your Guardian</h2>
              <button onClick={() => setPanel("main")} className="text-xs text-[#f5ead6]/60 hover:text-white cursor-pointer">
                Back
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {(
                [
                  { id: "amana", title: "Amana", sub: "Tideborn Rig · Braided Warrior", icon: Waves },
                  { id: "araya", title: "Araya", sub: "Araya Rig · Sea Guardian", icon: Shield },
                ] as const
              ).map((h) => {
                const Icon = h.icon;
                const active = heroId === h.id;
                return (
                  <button
                    key={h.id}
                    onClick={() => pickHero(h.id)}
                    className={`p-3.5 rounded-lg border text-left transition cursor-pointer ${
                      active
                        ? "border-[#e5b55c] bg-[#e5b55c]/15"
                        : "border-white/10 bg-white/5 hover:border-white/25"
                    }`}
                  >
                    <Icon className={`w-5 h-5 mb-1.5 ${active ? "text-[#2dd4bf]" : "text-[#f5ead6]/60"}`} />
                    <div className="font-display text-base text-[#f5ead6]">{h.title}</div>
                    <div className="text-[11px] text-[#f5ead6]/65 mt-0.5">{h.sub}</div>
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <label className="block text-[10px] uppercase tracking-[0.2em] text-[#e5b55c]/80 mb-1">
                  Champion Name
                </label>
                <input
                  value={heroName}
                  onChange={(e) => setHeroName(e.target.value)}
                  maxLength={24}
                  className="w-full px-3 py-2 rounded bg-black/50 border border-white/15 text-sm text-[#f5ead6] focus:outline-none focus:border-[#e5b55c]"
                />
              </div>
              <div>
                <label className="block text-[10px] uppercase tracking-[0.2em] text-[#e5b55c]/80 mb-1">
                  Save Slot
                </label>
                <select
                  value={slot}
                  onChange={(e) => setSlot(Number(e.target.value))}
                  className="w-full px-2 py-2 rounded bg-black/60 border border-white/15 text-sm text-[#f5ead6] focus:outline-none focus:border-[#e5b55c]"
                >
                  {[1, 2, 3, 4].map((s) => (
                    <option key={s} value={s}>
                      Slot {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <button
              disabled={busy || !heroName.trim()}
              onClick={() => onNewGame(slot, heroId, heroName.trim())}
              className="w-full py-3 rounded-lg bg-gradient-to-r from-[#e5b55c] to-[#c89235] text-[#0b0e13] font-semibold tracking-[0.18em] uppercase text-sm hover:brightness-110 transition cursor-pointer disabled:opacity-50"
            >
              {busy ? "Inscribing Chronicle…" : "Begin the Resistance"}
            </button>
          </div>
        ) : panel === "load" ? (
          <div className="mt-6 glass-panel rounded-xl p-5 max-w-md space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg tracking-[0.16em] text-[#e5b55c]">Saved Chronicles</h2>
              <button onClick={() => setPanel("main")} className="text-xs text-[#f5ead6]/60 hover:text-white cursor-pointer">
                Back
              </button>
            </div>
            <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
              {saves.length === 0 ? (
                <p className="text-xs text-[#f5ead6]/60 py-6 text-center">No saved journeys yet.</p>
              ) : (
                saves.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between p-3 rounded-lg bg-white/5 border border-white/10 hover:border-[#e5b55c]/50 transition"
                  >
                    <button
                      onClick={() => onLoadSave(s.id)}
                      className="flex-1 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-display text-sm text-[#f5ead6]">
                          Slot {s.slotNumber} · {s.heroName}
                        </span>
                        {s.victory && <Crown className="w-3.5 h-3.5 text-[#e5b55c]" />}
                      </div>
                      <div className="text-[11px] text-[#f5ead6]/60 mt-0.5 font-mono">
                        Lv.{s.level} · {s.liberatedCount}/6 Isles · {s.guanin} Guanín
                      </div>
                    </button>
                    <button
                      onClick={() => onDeleteSave(s.id)}
                      className="p-2 text-[#f5ead6]/40 hover:text-red-400 cursor-pointer"
                      title="Delete save"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : (
          <div className="mt-6 glass-panel rounded-xl p-5 max-w-lg space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg tracking-[0.16em] text-[#e5b55c]">Hall of Resistance</h2>
              <button onClick={() => setPanel("main")} className="text-xs text-[#f5ead6]/60 hover:text-white cursor-pointer">
                Back
              </button>
            </div>
            <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
              {chronicle.length === 0 ? (
                <p className="text-xs text-[#f5ead6]/60 py-6 text-center">
                  Be the first guardian inscribed in the Hall of Resistance.
                </p>
              ) : (
                chronicle.map((r, i) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between px-3 py-2 rounded bg-white/5 border border-white/10 text-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono text-[#e5b55c] w-5">#{i + 1}</span>
                      <div>
                        <div className="font-semibold text-[#f5ead6]">{r.heroName}</div>
                        <div className="text-[10px] text-[#f5ead6]/55">{r.title}</div>
                      </div>
                    </div>
                    <div className="font-mono text-right text-[11px] text-[#2dd4bf]">
                      <div>Lv.{r.level} · {r.islandsFreed} Isles</div>
                      <div className="text-[#e5b55c]/80">{r.bossesSlain} Bosses · {r.guanin}G</div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bottom footnote */}
      <div className="relative z-10 flex items-center justify-between px-8 pb-5 text-[11px] text-[#f5ead6]/50">
        <span>Fictionalized epic inspired by Caribbean Indigenous heritage &amp; Taíno cosmology</span>
        <span className="hidden md:inline font-mono">WASD Move · Click Look/Attack · Q Surge · R Hurakán · T Spirit · I Pack · M Map</span>
      </div>
    </div>
  );
}
