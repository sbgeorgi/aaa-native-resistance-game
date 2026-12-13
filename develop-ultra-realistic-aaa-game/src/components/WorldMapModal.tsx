"use client";

import { useEffect, useRef, useState } from "react";
import { Compass, MapPin, Navigation, Sparkles, X } from "lucide-react";
import type { HudSnapshot } from "@/game/types";
import { ISLANDS, SKERRIES, WORLD_SIZE, type IslandDef } from "@/game/world";

interface WorldMapModalProps {
  hud: HudSnapshot;
  onClose: () => void;
  onFastTravel: (islandId: string) => void;
  onSetWaypoint: (x: number, z: number, label: string) => void;
  onClearWaypoint: () => void;
}

export function WorldMapModal({
  hud,
  onClose,
  onFastTravel,
  onSetWaypoint,
  onClearWaypoint,
}: WorldMapModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [selected, setSelected] = useState<IslandDef>(ISLANDS[0]);

  const toCanvas = (wx: number, wz: number, size: number) => ({
    x: (wx / WORLD_SIZE + 0.5) * size,
    y: (wz / WORLD_SIZE + 0.5) * size,
  });

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const s = c.width;

    // Ocean parchment-teal backdrop
    const bg = ctx.createRadialGradient(s / 2, s / 2, 30, s / 2, s / 2, s * 0.72);
    bg.addColorStop(0, "#104a5e");
    bg.addColorStop(1, "#061b26");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, s, s);

    // Subtle nautical rhumb grid
    ctx.strokeStyle = "rgba(229,181,92,0.09)";
    ctx.lineWidth = 1;
    for (let i = 1; i < 8; i++) {
      const p = (i / 8) * s;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, s);
      ctx.moveTo(0, p);
      ctx.lineTo(s, p);
      ctx.stroke();
    }

    // Skerries
    for (const sk of SKERRIES) {
      const p = toCanvas(sk.x, sk.z, s);
      const r = (sk.r / WORLD_SIZE) * s;
      ctx.fillStyle = "rgba(45,212,191,0.22)";
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 1.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#bfa374";
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 0.85, 0, Math.PI * 2);
      ctx.fill();
    }

    // Major islands
    for (const isl of ISLANDS) {
      const p = toCanvas(isl.x, isl.z, s);
      const r = (isl.radius / WORLD_SIZE) * s;
      const freed = hud.liberatedIslands.includes(isl.id);
      const isSel = selected.id === isl.id;

      // Turquoise lagoon shelf
      ctx.fillStyle = "rgba(45,212,191,0.24)";
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 1.25, 0, Math.PI * 2);
      ctx.fill();

      // Sand shore
      ctx.fillStyle = isl.biome === "volcano" ? "#473c3d" : "#d6bc8b";
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 0.96, 0, Math.PI * 2);
      ctx.fill();

      // Interior
      ctx.fillStyle =
        isl.biome === "volcano"
          ? "#261d22"
          : isl.biome === "fortress"
            ? "#80756a"
            : "#356b43";
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * 0.75, 0, Math.PI * 2);
      ctx.fill();

      if (isl.biome === "volcano") {
        ctx.fillStyle = "#ff5a1f";
        ctx.beginPath();
        ctx.arc(p.x - 4, p.y + 3, 5, 0, Math.PI * 2);
        ctx.fill();
      }

      if (isSel) {
        ctx.strokeStyle = "#fde047";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 1.12, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Label
      ctx.fillStyle = freed ? "#5eead4" : isl.biome === "fortress" ? "#fca5a5" : "#fff3d1";
      ctx.font = "600 12px Georgia, serif";
      ctx.textAlign = "center";
      ctx.fillText(isl.name.toUpperCase(), p.x, p.y + r + 15);
    }

    // Waypoint
    if (hud.waypoint) {
      const wp = toCanvas(hud.waypoint.x, hud.waypoint.z, s);
      ctx.fillStyle = "#38bdf8";
      ctx.beginPath();
      ctx.arc(wp.x, wp.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Player marker
    const pp = toCanvas(hud.playerX, hud.playerZ, s);
    ctx.save();
    ctx.translate(pp.x, pp.y);
    ctx.rotate(hud.playerYaw);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(6, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-6, 6);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#0a0f15";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }, [hud.playerX, hud.playerZ, hud.playerYaw, hud.liberatedIslands, hud.waypoint, selected]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    const wx = (nx - 0.5) * WORLD_SIZE;
    const wz = (ny - 0.5) * WORLD_SIZE;
    const hit = ISLANDS.find((isl) => Math.hypot(wx - isl.x, wz - isl.z) < isl.radius * 1.15);
    if (hit) {
      setSelected(hit);
    } else {
      onSetWaypoint(wx, wz, "Sea Marker");
    }
  };

  const canTravel =
    selected.id === "aroa_yara" ||
    hud.liberatedIslands.includes(selected.id) ||
    hud.awakenedShrines.includes(`shrine_${selected.id}`);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="glass-panel rounded-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#e5b55c]/20">
          <div className="flex items-center gap-3">
            <Compass className="w-5 h-5 text-[#e5b55c]" />
            <h2 className="font-display text-xl tracking-[0.18em] text-[#e5b55c] uppercase">
              Atlas of the Sovereign Isles
            </h2>
          </div>
          <button onClick={onClose} className="p-1.5 rounded hover:bg-white/10 text-[#f5ead6]/70 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-3 gap-5 p-5">
          <div className="lg:col-span-2 flex items-center justify-center">
            <canvas
              ref={canvasRef}
              width={620}
              height={620}
              onClick={handleClick}
              className="w-full max-w-[560px] aspect-square rounded-xl border border-[#e5b55c]/35 cursor-crosshair shadow-2xl"
            />
          </div>

          <div className="flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div>
                <div className="text-[10px] uppercase tracking-[0.26em] text-[#2dd4bf]">
                  {selected.biome} · {selected.subtitle}
                </div>
                <h3 className="font-display text-2xl text-[#fff3d1] mt-0.5">{selected.name}</h3>
              </div>
              <p className="text-xs text-[#f5ead6]/75 leading-relaxed">{selected.lore}</p>

              <div className="space-y-1.5 text-xs bg-black/30 rounded-lg p-3 border border-white/10">
                <div className="flex justify-between">
                  <span className="text-[#f5ead6]/60">Status</span>
                  <span className={hud.liberatedIslands.includes(selected.id) ? "text-[#2dd4bf]" : "text-amber-300"}>
                    {hud.liberatedIslands.includes(selected.id)
                      ? "Liberated"
                      : selected.canLiberate
                        ? "Occupied"
                        : "Mythic Wilds"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#f5ead6]/60">Zemí Shrine</span>
                  <span className={hud.awakenedShrines.includes(`shrine_${selected.id}`) ? "text-[#2dd4bf]" : "text-[#f5ead6]/80"}>
                    {selected.shrineName} {hud.awakenedShrines.includes(`shrine_${selected.id}`) ? "✓" : ""}
                  </span>
                </div>
                {selected.bossName && (
                  <div className="flex justify-between">
                    <span className="text-[#f5ead6]/60">Threat</span>
                    <span className={hud.defeatedBosses.includes(selected.bossId!) ? "text-emerald-300 line-through" : "text-red-300"}>
                      {selected.bossName}
                    </span>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <button
                  onClick={() => {
                    onSetWaypoint(selected.x, selected.z, selected.name);
                  }}
                  className="w-full py-2.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-xs uppercase tracking-[0.16em] flex items-center justify-center gap-2 cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5 text-sky-400" />
                  Set Waypoint
                </button>
                <button
                  disabled={!canTravel}
                  onClick={() => {
                    onFastTravel(selected.id);
                    onClose();
                  }}
                  className="w-full py-2.5 rounded-lg bg-gradient-to-r from-[#e5b55c] to-[#c89235] text-[#0a0f15] font-semibold text-xs uppercase tracking-[0.16em] flex items-center justify-center gap-2 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  {canTravel ? "Fast Travel" : "Liberate to Fast Travel"}
                </button>
                {hud.waypoint && (
                  <button
                    onClick={onClearWaypoint}
                    className="w-full py-1.5 text-[11px] text-[#f5ead6]/60 hover:text-white cursor-pointer"
                  >
                    Clear Waypoint ({hud.waypoint.label})
                  </button>
                )}
              </div>
            </div>

            <div className="text-[11px] text-[#f5ead6]/55 border-t border-white/10 pt-3 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#2dd4bf]" />
                {hud.liberatedIslands.length}/6 Isles Freed
              </span>
              <span>{hud.awakenedShrines.length}/7 Shrines</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
