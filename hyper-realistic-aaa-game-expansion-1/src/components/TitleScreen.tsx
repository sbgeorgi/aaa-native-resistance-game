"use client";

import { useState } from "react";
import {
  Compass,
  Crown,
  Flame,
  Play,
  Plus,
  ScrollText,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";

export interface SaveSummary {
  id: number;
  slotName: string;
  heroName: string;
  heroOutfit: string;
  currentIsland: string;
  level: number;
  guaninGold: number;
  pearls: number;
  playtimeSeconds: number;
  campaignComplete: boolean;
  liberatedCount: number;
  shrinesCount: number;
  questsCompleted: number;
  updatedAt: string;
}

export interface ChronicleItem {
  id: number;
  heroName: string;
  category: string;
  title: string;
  detail: string;
  island: string;
  createdAt: string;
}

interface Props {
  saves: SaveSummary[];
  chronicle: ChronicleItem[];
  loading: boolean;
  loadProgress: number;
  loadLabel: string;
  onContinue: (saveId: number) => void;
  onCreate: (opts: { slotName: string; heroName: string; heroOutfit: "amana" | "araya" }) => void;
  onDelete: (saveId: number) => void;
}

function formatTime(sec: number) {
  const m = Math.floor(sec / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return `${h}h ${m % 60}m`;
  return `${m}m`;
}

export function TitleScreen({
  saves,
  chronicle,
  loading,
  loadProgress,
  loadLabel,
  onContinue,
  onCreate,
  onDelete,
}: Props) {
  const [panel, setPanel] = useState<"none" | "new" | "slots" | "legends">("none");
  const [heroName, setHeroName] = useState("Amana");
  const [slotName, setSlotName] = useState("Sovereign Voyage");
  const [outfit, setOutfit] = useState<"amana" | "araya">("amana");

  const latest = saves[0];

  return (
    <div className="fixed inset-0 z-40 overflow-hidden bg-[#060b12]">
      {/* Full-bleed AAA Key Art with gentle Ken Burns motion */}
      <div
        className="absolute inset-0 bg-cover bg-center animate-kenburns"
        style={{ backgroundImage: "url('/art/hero-banner.jpg')" }}
      />
      {/* Cinematic gradient vignettes for razor-sharp typography contrast */}
      <div className="absolute inset-0 bg-gradient-to-r from-[#050a12]/90 via-[#050a12]/42 to-transparent" />
      <div className="absolute inset-0 bg-gradient-to-t from-[#050a12]/88 via-transparent to-[#050a12]/40" />

      {/* Main layout */}
      <div className="relative z-10 flex h-full w-full flex-col justify-between px-8 py-10 md:px-16 md:py-14">
        {/* Top subtle crest */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3 text-amber-200/80 tracking-[0.28em] text-xs uppercase font-semibold">
            <span className="h-px w-8 bg-amber-300/60" />
            <span>Araya × Tideborn · Unified Edition</span>
          </div>
          <div className="hidden sm:flex items-center gap-2 rounded-full border border-amber-300/25 bg-black/35 px-3.5 py-1 text-xs tracking-widest uppercase text-amber-100/80 backdrop-blur-md">
            <Sparkles className="h-3.5 w-3.5 text-teal-300" />
            <span>6 Islands · 6 Weapons · Cloud Saves</span>
          </div>
        </div>

        {/* Center-left Title & Primary Actions */}
        <div className="max-w-xl animate-fade-up">
          {/* Carved Taíno Sun & Wave Emblem */}
          <svg
            viewBox="0 0 120 42"
            className="mb-3 h-9 w-28 text-amber-300 drop-shadow-[0_0_16px_rgba(251,191,36,0.45)]"
            fill="none"
          >
            <circle cx="60" cy="21" r="10" stroke="currentColor" strokeWidth="1.6" />
            <circle cx="60" cy="21" r="4" fill="currentColor" />
            <path d="M60 3V8M60 34V39M42 21H47M73 21H78M47 8L51 12M69 30L73 34M73 8L69 12M51 30L47 34" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            <path d="M4 21C16 14 24 28 36 21M84 21C96 14 104 28 116 21" stroke="#5eead4" strokeWidth="1.5" strokeLinecap="round" />
          </svg>

          <h1 className="font-display text-5xl sm:text-7xl font-bold tracking-[0.08em] leading-[0.95] gold-text drop-shadow-[0_6px_28px_rgba(0,0,0,0.85)]">
            ARAYA
          </h1>
          <div className="mt-1 flex items-center gap-3">
            <span className="font-display text-2xl sm:text-3xl font-semibold tracking-[0.26em] text-teal-200 drop-shadow">
              TIDEBORN
            </span>
            <span className="h-px flex-1 max-w-28 bg-gradient-to-r from-amber-300/70 to-transparent" />
          </div>
          <p className="mt-1.5 font-display text-xs sm:text-sm tracking-[0.42em] uppercase text-amber-200/85">
            Sovereign Isles
          </p>

          <p className="mt-5 max-w-md font-lore text-base sm:text-lg leading-relaxed text-stone-200/90 drop-shadow">
            Command the living tide and ancient steel across a vast sunlit Caribbean archipelago. Awaken sacred sun courts, commune with mythic spirits, seize enemy galleons, and liberate all six isles.
          </p>

          {loading ? (
            <div className="mt-8 w-full max-w-sm">
              <div className="flex items-center justify-between text-xs uppercase tracking-[0.2em] text-amber-200/90 mb-2">
                <span>{loadLabel}</span>
                <span>{Math.round(loadProgress * 100)}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-black/60 border border-amber-300/30">
                <div
                  className="h-full bg-gradient-to-r from-teal-400 via-amber-300 to-amber-500 transition-all duration-200"
                  style={{ width: `${Math.max(4, loadProgress * 100)}%` }}
                />
              </div>
            </div>
          ) : (
            <div className="mt-8 flex flex-col gap-3 max-w-xs">
              {latest && (
                <button
                  onClick={() => onContinue(latest.id)}
                  className="btn-gold flex items-center justify-between rounded-lg px-6 py-3.5 font-display text-sm font-bold uppercase tracking-[0.2em] cursor-pointer"
                >
                  <span className="flex items-center gap-2.5">
                    <Play className="h-4 w-4 fill-current" />
                    Continue Journey
                  </span>
                  <span className="font-ui text-xs font-semibold opacity-80">
                    Lv.{latest.level} · {latest.currentIsland}
                  </span>
                </button>
              )}

              <button
                onClick={() => setPanel("new")}
                className={`${latest ? "btn-obsidian" : "btn-gold"} flex items-center gap-2.5 rounded-lg px-6 py-3 font-display text-sm font-semibold uppercase tracking-[0.2em] cursor-pointer`}
              >
                <Plus className="h-4 w-4" />
                New Journey
              </button>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  onClick={() => setPanel("slots")}
                  className="btn-obsidian flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold uppercase tracking-[0.18em] cursor-pointer"
                >
                  <Compass className="h-3.5 w-3.5 text-amber-300" />
                  Saves ({saves.length})
                </button>
                <button
                  onClick={() => setPanel("legends")}
                  className="btn-obsidian flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold uppercase tracking-[0.18em] cursor-pointer"
                >
                  <ScrollText className="h-3.5 w-3.5 text-teal-300" />
                  Chronicle
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-4 text-xs tracking-widest uppercase text-stone-300/65">
          <span>WASD Move · Mouse/Arrows Look · 1–6 Weapons · Q Sunburst · R Conch · E Interact · M Map</span>
          <span>WebGL 2 · PBR · 160 FPS Engine</span>
        </div>
      </div>

      {/* Side Modal Drawer for New Journey / Saves / Chronicle */}
      {panel !== "none" && !loading && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4">
          <div className="glass-panel w-full max-w-lg rounded-2xl p-6 animate-fade-up">
            <div className="flex items-center justify-between border-b border-amber-300/20 pb-3.5">
              <h2 className="font-display text-xl font-bold tracking-[0.14em] uppercase text-amber-200">
                {panel === "new" && "Begin New Journey"}
                {panel === "slots" && "Saved Chronicles"}
                {panel === "legends" && "Hall of Legends"}
              </h2>
              <button
                onClick={() => setPanel("none")}
                className="rounded-lg p-1.5 text-stone-400 hover:bg-white/10 hover:text-white cursor-pointer"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {panel === "new" && (
              <div className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs uppercase tracking-[0.18em] text-amber-200/80 mb-1.5">
                    Guardian Name
                  </label>
                  <input
                    value={heroName}
                    onChange={(e) => setHeroName(e.target.value)}
                    maxLength={32}
                    className="w-full rounded-lg border border-amber-300/25 bg-black/45 px-3.5 py-2.5 text-stone-100 outline-none focus:border-amber-300"
                    placeholder="Amana"
                  />
                </div>
                <div>
                  <label className="block text-xs uppercase tracking-[0.18em] text-amber-200/80 mb-1.5">
                    Chronicle Title
                  </label>
                  <input
                    value={slotName}
                    onChange={(e) => setSlotName(e.target.value)}
                    maxLength={48}
                    className="w-full rounded-lg border border-amber-300/25 bg-black/45 px-3.5 py-2.5 text-stone-100 outline-none focus:border-amber-300"
                    placeholder="Sovereign Voyage"
                  />
                </div>
                <div>
                  <label className="block text-xs uppercase tracking-[0.18em] text-amber-200/80 mb-2">
                    Guardian Lineage (3D Model)
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    {(["amana", "araya"] as const).map((id) => (
                      <button
                        key={id}
                        onClick={() => setOutfit(id)}
                        className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                          outfit === id
                            ? "border-amber-300 bg-amber-400/15"
                            : "border-white/10 bg-black/30 hover:border-amber-300/40"
                        }`}
                      >
                        <div className="font-display text-sm font-semibold text-amber-100">
                          {id === "amana" ? "Amana (Tideborn)" : "Guardian (Araya)"}
                        </div>
                        <div className="mt-0.5 text-xs text-stone-300/80">
                          {id === "amana"
                            ? "Braided defender of Yara's palm coast"
                            : "Sun-crowned keeper of Aroa's western shore"}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  onClick={() => {
                    setPanel("none");
                    onCreate({
                      slotName: slotName.trim() || "Sovereign Voyage",
                      heroName: heroName.trim() || "Amana",
                      heroOutfit: outfit,
                    });
                  }}
                  className="btn-gold mt-2 flex w-full items-center justify-center gap-2 rounded-lg py-3 font-display text-sm font-bold uppercase tracking-[0.2em] cursor-pointer"
                >
                  <Flame className="h-4 w-4" />
                  Set Sail
                </button>
              </div>
            )}

            {panel === "slots" && (
              <div className="mt-4 max-h-96 space-y-2.5 overflow-y-auto pr-1">
                {saves.length === 0 ? (
                  <p className="py-10 text-center font-lore text-stone-400">
                    No saved journeys yet. Begin a new chronicle.
                  </p>
                ) : (
                  saves.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-amber-300/20 bg-black/35 p-3.5 hover:border-amber-300/55 transition"
                    >
                      <button
                        onClick={() => {
                          setPanel("none");
                          onContinue(s.id);
                        }}
                        className="flex-1 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-display text-sm font-semibold text-amber-100">
                            {s.slotName}
                          </span>
                          {s.campaignComplete && (
                            <Crown className="h-3.5 w-3.5 text-amber-300" />
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-stone-300/80">
                          <span>{s.heroName} · Lv.{s.level}</span>
                          <span>{s.currentIsland}</span>
                          <span>{s.liberatedCount}/6 Isles</span>
                          <span>{s.shrinesCount}/6 Shrines</span>
                          <span>{formatTime(s.playtimeSeconds)}</span>
                        </div>
                      </button>
                      <button
                        onClick={() => onDelete(s.id)}
                        className="rounded-lg p-2 text-stone-400 hover:bg-red-500/20 hover:text-red-300 cursor-pointer"
                        title="Delete save"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}

            {panel === "legends" && (
              <div className="mt-4 max-h-96 space-y-2.5 overflow-y-auto pr-1">
                {chronicle.length === 0 ? (
                  <p className="py-10 text-center font-lore text-stone-400">
                    The chronicle awaits your first deed.
                  </p>
                ) : (
                  chronicle.map((ev) => (
                    <div
                      key={ev.id}
                      className="rounded-xl border border-white/10 bg-black/35 p-3"
                    >
                      <div className="flex items-center justify-between text-xs uppercase tracking-widest text-teal-300/90">
                        <span>{ev.category} · {ev.island}</span>
                        <span className="text-stone-400">{ev.heroName}</span>
                      </div>
                      <div className="mt-1 font-display text-sm font-semibold text-amber-100">
                        {ev.title}
                      </div>
                      <p className="mt-0.5 font-lore text-xs text-stone-300/85">
                        {ev.detail}
                      </p>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
