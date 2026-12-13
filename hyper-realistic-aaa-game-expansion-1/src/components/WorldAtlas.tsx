"use client";

import { useEffect, useRef, useState } from "react";
import {
  Anchor,
  Compass,
  Crown,
  MapPin,
  Navigation,
  Skull,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import { ISLANDS, WORLD_SIZE } from "@/game/data";
import { getTerrainHeight } from "@/game/terrain";
import type { IslandDef } from "@/game/types";

interface Props {
  playerX: number;
  playerZ: number;
  playerYaw: number;
  waypoint: { x: number; z: number; label: string } | null;
  liberated: string[];
  awakened: string[];
  defeatedBosses: string[];
  blessedSpirits: string[];
  onSetWaypoint: (x: number, z: number, label: string) => void;
  onFastTravel: (islandId: string) => void;
  onClose: () => void;
}

const MAP_SPAN = 1480; // covers all 6 islands comfortably

export function WorldAtlas({
  playerX,
  playerZ,
  waypoint,
  liberated,
  awakened,
  defeatedBosses,
  blessedSpirits,
  onSetWaypoint,
  onFastTravel,
  onClose,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [selected, setSelected] = useState<IslandDef>(ISLANDS[0]);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const S = c.width;
    const img = ctx.createImageData(S, S);
    for (let j = 0; j < S; j++) {
      const wz = (j / (S - 1) - 0.5) * MAP_SPAN;
      for (let i = 0; i < S; i++) {
        const wx = (i / (S - 1) - 0.5) * MAP_SPAN;
        const h = getTerrainHeight(wx, wz);
        const k = (j * S + i) * 4;
        let r = 10, g = 46, b = 68;
        if (h < -5) {
          r = 9; g = 36; b = 56;
        } else if (h < -1.5) {
          r = 16; g = 88; b = 106;
        } else if (h < 0.1) {
          r = 52; g = 168; b = 164;
        } else if (h < 2.2) {
          r = 222; g = 198; b = 142;
        } else if (h < 14) {
          r = 58; g = 122; b = 68;
        } else if (h < 28) {
          r = 92; g = 104; b = 76;
        } else {
          r = 120; g = 96; b = 78;
        }
        img.data[k] = r;
        img.data[k + 1] = g;
        img.data[k + 2] = b;
        img.data[k + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // Subtle nautical grid & compass rose lines
    ctx.strokeStyle = "rgba(251, 211, 128, 0.12)";
    ctx.lineWidth = 1;
    for (let t = 0; t <= 6; t++) {
      const p = (t / 6) * S;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, S);
      ctx.moveTo(0, p);
      ctx.lineTo(S, p);
      ctx.stroke();
    }
  }, []);

  const toPct = (wx: number, wz: number) => ({
    left: `${(wx / MAP_SPAN + 0.5) * 100}%`,
    top: `${(wz / MAP_SPAN + 0.5) * 100}%`,
  });

  const handleMapClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const nz = (e.clientY - rect.top) / rect.height - 0.5;
    const wx = Math.round(nx * MAP_SPAN);
    const wz = Math.round(nz * MAP_SPAN);
    onSetWaypoint(wx, wz, `Sea Mark (${wx}, ${wz})`);
  };

  const isFree = liberated.includes(selected.id);
  const isAwake = awakened.includes(selected.id);
  const bossDead = selected.bossId ? defeatedBosses.includes(selected.bossId) : true;
  const spiritDone = selected.spiritId ? blessedSpirits.includes(selected.spiritId) : false;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 backdrop-blur-md p-4">
      <div className="glass-panel flex h-[88vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl animate-fade-up">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-amber-300/20 px-6 py-4">
          <div className="flex items-center gap-3">
            <Compass className="h-5 w-5 text-amber-300" />
            <div>
              <h2 className="font-display text-xl font-bold tracking-[0.16em] uppercase text-amber-100">
                World Atlas — Sovereign Isles
              </h2>
              <p className="text-xs tracking-widest uppercase text-stone-400">
                {WORLD_SIZE}m × {WORLD_SIZE}m Seamless Archipelago · Click chart to place waypoint
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-stone-300 hover:bg-white/10 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="grid flex-1 grid-cols-1 lg:grid-cols-[1fr_320px] overflow-hidden">
          {/* Interactive Chart */}
          <div className="relative flex items-center justify-center overflow-hidden bg-[#061a26] p-4">
            <div
              onClick={handleMapClick}
              className="relative aspect-square h-full max-h-[68vh] overflow-hidden rounded-2xl border border-amber-300/40 shadow-2xl cursor-crosshair"
            >
              <canvas ref={canvasRef} width={320} height={320} className="h-full w-full" />
              <div
                className="pointer-events-none absolute inset-0 opacity-20 mix-blend-overlay bg-cover"
                style={{ backgroundImage: "url('/art/chart.jpg')" }}
              />

              {/* Island pins */}
              {ISLANDS.map((isl) => {
                const free = liberated.includes(isl.id);
                const pos = toPct(isl.x, isl.z);
                const active = selected.id === isl.id;
                return (
                  <button
                    key={isl.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelected(isl);
                    }}
                    style={pos}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center group cursor-pointer transition ${
                      active ? "scale-110 z-20" : "z-10"
                    }`}
                  >
                    <span
                      className={`flex h-7 w-7 items-center justify-center rounded-full border-2 shadow-lg ${
                        free
                          ? "border-teal-200 bg-teal-600/90 text-white"
                          : isl.faction === "occupied"
                            ? "border-red-200 bg-red-700/90 text-white"
                            : "border-amber-200 bg-amber-600/90 text-white"
                      }`}
                    >
                      {free ? <Crown className="h-3.5 w-3.5" /> : <Skull className="h-3.5 w-3.5" />}
                    </span>
                    <span className="mt-1 rounded bg-black/75 px-2 py-0.5 font-display text-[10px] font-bold uppercase tracking-wider text-amber-100 whitespace-nowrap border border-amber-300/25">
                      {isl.name}
                    </span>
                  </button>
                );
              })}

              {/* Waypoint */}
              {waypoint && (
                <div
                  style={toPct(waypoint.x, waypoint.z)}
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-full z-20"
                >
                  <MapPin className="h-6 w-6 text-amber-300 fill-amber-400/40 drop-shadow" />
                </div>
              )}

              {/* Player marker */}
              <div
                style={toPct(playerX, playerZ)}
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-30"
              >
                <div className="h-4 w-4 rounded-full border-2 border-white bg-cyan-300 shadow-[0_0_12px_#67e8f9]" />
              </div>
            </div>
          </div>

          {/* Selected Island Inspector */}
          <div className="flex flex-col justify-between border-t lg:border-t-0 lg:border-l border-amber-300/20 bg-black/30 p-5 overflow-y-auto">
            <div>
              <div className="flex items-center justify-between text-xs uppercase tracking-[0.2em]">
                <span style={{ color: selected.color }}>{selected.biome.replace("_", " ")}</span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                    isFree ? "bg-teal-500/20 text-teal-200" : "bg-red-500/20 text-red-200"
                  }`}
                >
                  {isFree ? "Liberated" : selected.faction === "occupied" ? "Occupied" : "Contested"}
                </span>
              </div>
              <h3 className="mt-1 font-display text-2xl font-bold text-amber-100">
                {selected.name}
              </h3>
              <p className="font-lore text-sm italic text-amber-200/80">{selected.subtitle}</p>
              <p className="mt-3 font-lore text-sm leading-relaxed text-stone-300">
                {selected.lore}
              </p>

              <div className="mt-5 space-y-2.5 text-xs">
                <div className="flex items-center justify-between rounded-lg border border-white/10 bg-black/35 px-3 py-2">
                  <span className="flex items-center gap-2 text-stone-200">
                    <Sun className="h-4 w-4 text-amber-300" />
                    {selected.shrineName}
                  </span>
                  <span className={isAwake ? "text-emerald-300 font-semibold" : "text-stone-400"}>
                    {isAwake ? "Awakened" : "Dormant"}
                  </span>
                </div>

                {selected.bossName && (
                  <div className="flex items-center justify-between rounded-lg border border-white/10 bg-black/35 px-3 py-2">
                    <span className="flex items-center gap-2 text-stone-200">
                      <Skull className="h-4 w-4 text-red-400" />
                      {selected.bossName}
                    </span>
                    <span className={bossDead ? "text-emerald-300 font-semibold" : "text-red-300"}>
                      {bossDead ? "Defeated" : "Active"}
                    </span>
                  </div>
                )}

                {selected.spiritId && (
                  <div className="flex items-center justify-between rounded-lg border border-white/10 bg-black/35 px-3 py-2">
                    <span className="flex items-center gap-2 text-stone-200">
                      <Sparkles className="h-4 w-4 text-violet-300" />
                      Mythic Spirit
                    </span>
                    <span className={spiritDone ? "text-emerald-300 font-semibold" : "text-violet-300"}>
                      {spiritDone ? "Blessed" : "Unvisited"}
                    </span>
                  </div>
                )}
              </div>
            </div>

            <div className="mt-6 space-y-2">
              <button
                onClick={() => {
                  onSetWaypoint(
                    selected.x + selected.villageOffset.x,
                    selected.z + selected.villageOffset.z,
                    selected.name
                  );
                  onClose();
                }}
                className="btn-obsidian flex w-full items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-bold uppercase tracking-[0.18em] cursor-pointer"
              >
                <Navigation className="h-3.5 w-3.5 text-amber-300" />
                Set Waypoint
              </button>
              <button
                onClick={() => {
                  onFastTravel(selected.id);
                  if (isFree) onClose();
                }}
                disabled={!isFree}
                className={`flex w-full items-center justify-center gap-2 rounded-lg py-2.5 text-xs font-bold uppercase tracking-[0.18em] ${
                  isFree
                    ? "btn-gold cursor-pointer"
                    : "border border-white/10 bg-black/40 text-stone-500 cursor-not-allowed"
                }`}
              >
                <Anchor className="h-3.5 w-3.5" />
                {isFree ? "Fast Travel" : "Liberate to Fast Travel"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
