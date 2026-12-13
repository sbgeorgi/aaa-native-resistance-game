"use client";

import { useEffect, useRef } from "react";
import {
  Anchor,
  Backpack,
  BookOpen,
  Eye,
  Flame,
  Map as MapIcon,
  Pause,
  Save,
  Shield,
  Sparkles,
  Swords,
  Volume2,
  VolumeX,
  Wind,
} from "lucide-react";
import { QUEST_MAP, WEAPON_ORDER, WEAPONS, type WeaponId } from "@/lib/catalog";
import type { HudSnapshot } from "@/game/types";
import { ISLANDS } from "@/game/world";

interface HudProps {
  hud: HudSnapshot;
  showFps: boolean;
  soundOn: boolean;
  saving: boolean;
  onToggleSound: () => void;
  onOpenMap: () => void;
  onOpenInventory: () => void;
  onOpenQuests: () => void;
  onOpenPause: () => void;
  onSave: () => void;
  onEquip: (id: WeaponId) => void;
  onTouchAction: (a: "attack" | "surge" | "jump" | "interact" | "dodge" | "spirit" | "ultimate") => void;
  onTouchMove: (x: number, y: number) => void;
}

function formatClock(hour: number) {
  const h = Math.floor(hour) % 24;
  const m = Math.floor((hour - Math.floor(hour)) * 60);
  const ampm = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m.toString().padStart(2, "0")} ${ampm}`;
}

function MinimapRadar({ hud }: { hud: HudSnapshot }) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const size = canvas.width;
    const r = size / 2;
    const scale = 0.62; // px per meter

    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(r, r, r - 2, 0, Math.PI * 2);
    ctx.clip();

    // Deep ocean background
    const bg = ctx.createRadialGradient(r, r, 4, r, r, r);
    bg.addColorStop(0, "#0b3847");
    bg.addColorStop(1, "#051923");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);

    // Rotate map opposite camera yaw (GTA-style forward-up radar)
    ctx.translate(r, r);
    ctx.rotate(hud.camYaw);

    // Draw islands as stylized sunlit silhouettes
    for (const isl of ISLANDS) {
      const dx = (isl.x - hud.playerX) * scale;
      const dz = (isl.z - hud.playerZ) * scale;
      const ir = isl.radius * scale;
      if (Math.hypot(dx, dz) > r + ir + 12) continue;
      // Shallow lagoon halo
      ctx.fillStyle = "rgba(45, 212, 191, 0.25)";
      ctx.beginPath();
      ctx.arc(dx, dz, ir * 1.12, 0, Math.PI * 2);
      ctx.fill();
      // Sand beach
      ctx.fillStyle = isl.biome === "volcano" ? "#3b3536" : "#c9ae7d";
      ctx.beginPath();
      ctx.arc(dx, dz, ir * 0.9, 0, Math.PI * 2);
      ctx.fill();
      // Interior foliage / fort
      ctx.fillStyle =
        isl.biome === "volcano" ? "#262024" : isl.biome === "fortress" ? "#7a6f63" : "#2f5f3b";
      ctx.beginPath();
      ctx.arc(dx, dz, ir * 0.72, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw blips (clamp quest/waypoint/boss to radar rim)
    for (const b of hud.blips) {
      let dx = (b.x - hud.playerX) * scale;
      let dz = (b.z - hud.playerZ) * scale;
      const d = Math.hypot(dx, dz);
      const maxD = r - 8;
      if (d > maxD) {
        if (b.kind !== "quest" && b.kind !== "waypoint" && b.kind !== "boss") continue;
        dx = (dx / d) * maxD;
        dz = (dz / d) * maxD;
      }
      ctx.beginPath();
      if (b.kind === "enemy") {
        ctx.fillStyle = "#ef4444";
        ctx.arc(dx, dz, 3.2, 0, Math.PI * 2);
      } else if (b.kind === "boss") {
        ctx.fillStyle = "#dc2626";
        ctx.arc(dx, dz, 5.5, 0, Math.PI * 2);
        ctx.strokeStyle = "#fde047";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else if (b.kind === "ally") {
        ctx.fillStyle = "#38bdf8";
        ctx.arc(dx, dz, 2.8, 0, Math.PI * 2);
      } else if (b.kind === "npc") {
        ctx.fillStyle = "#f5ead6";
        ctx.arc(dx, dz, 3.2, 0, Math.PI * 2);
      } else if (b.kind === "ship") {
        ctx.fillStyle = "#cbd5e1";
        ctx.rect(dx - 2.5, dz - 2.5, 5, 5);
      } else if (b.kind === "shrine") {
        ctx.fillStyle = "#2dd4bf";
        ctx.arc(dx, dz, 3.8, 0, Math.PI * 2);
      } else if (b.kind === "vault") {
        ctx.fillStyle = "#e5b55c";
        ctx.rect(dx - 3, dz - 3, 6, 6);
      } else if (b.kind === "chest") {
        ctx.fillStyle = "#fbbf24";
        ctx.arc(dx, dz, 2.8, 0, Math.PI * 2);
      } else if (b.kind === "spirit") {
        ctx.fillStyle = "#5eead4";
        ctx.arc(dx, dz, 3.2, 0, Math.PI * 2);
      } else if (b.kind === "quest" || b.kind === "waypoint") {
        ctx.fillStyle = b.kind === "quest" ? "#fbbf24" : "#38bdf8";
        ctx.moveTo(dx, dz - 5.5);
        ctx.lineTo(dx + 4.5, dz);
        ctx.lineTo(dx, dz + 5.5);
        ctx.lineTo(dx - 4.5, dz);
        ctx.closePath();
      }
      ctx.fill();
    }
    ctx.restore();

    // Subtle radar crosshairs & North tick
    ctx.strokeStyle = "rgba(229,181,92,0.16)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(r, r, r * 0.5, 0, Math.PI * 2);
    ctx.stroke();

    // Player chevron in center
    ctx.save();
    ctx.translate(r, r);
    ctx.rotate(hud.playerYaw - hud.camYaw);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(0, -6.5);
    ctx.lineTo(4.8, 5);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-4.8, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // North indicator on rim
    const na = hud.camYaw - Math.PI / 2;
    const nx = r + Math.cos(na) * (r - 10);
    const ny = r + Math.sin(na) * (r - 10);
    ctx.fillStyle = "#e5b55c";
    ctx.font = "bold 10px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("N", nx, ny);
  }, [hud.playerX, hud.playerZ, hud.playerYaw, hud.camYaw, hud.blips]);

  return (
    <div
      className={`relative rounded-full p-1 transition-shadow ${
        hud.alertLevel > 0
          ? "ring-2 ring-red-500/80 shadow-[0_0_24px_rgba(239,68,68,0.45)]"
          : "ring-1 ring-[#e5b55c]/45 shadow-[0_12px_32px_rgba(0,0,0,0.65)]"
      } bg-[#070b10]/85`}
    >
      <canvas ref={ref} width={152} height={152} className="rounded-full block" />
      {hud.alertLevel > 0 && (
        <div className="absolute -top-2 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-red-600/90 text-[9px] font-bold tracking-[0.2em] uppercase text-white">
          {"★".repeat(hud.alertLevel)} Combat
        </div>
      )}
    </div>
  );
}

export function Hud({
  hud,
  showFps,
  soundOn,
  saving,
  onToggleSound,
  onOpenMap,
  onOpenInventory,
  onOpenQuests,
  onOpenPause,
  onSave,
  onEquip,
  onTouchAction,
  onTouchMove,
}: HudProps) {
  const activeQ = QUEST_MAP[hud.activeQuestId];
  const activeQState = hud.quests.find((q) => q.questId === hud.activeQuestId);
  const now = performance.now();
  const showHit = now - hud.hitMarker < 140;

  // Compass bearing label
  const deg = (((hud.camYaw * 180) / Math.PI) % 360 + 360) % 360;
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  const cardinal = dirs[Math.round(deg / 45) % 8];

  return (
    <div className="fixed inset-0 z-20 pointer-events-none">
      {/* Hurt vignette */}
      {hud.hurtFlash > 0.02 && (
        <div
          className="absolute inset-0 transition-opacity"
          style={{
            opacity: hud.hurtFlash * 0.7,
            background: "radial-gradient(circle, transparent 48%, rgba(220,38,38,0.65) 100%)",
          }}
        />
      )}

      {/* Spirit Vision ethereal edge shimmer */}
      {hud.spiritVision && (
        <div
          className="absolute inset-0"
          style={{
            background: "radial-gradient(circle, transparent 58%, rgba(45,212,191,0.28) 100%)",
            boxShadow: "inset 0 0 80px rgba(45,212,191,0.32)",
          }}
        />
      )}

      {/* Crisp center reticle + hitmarker */}
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
        <div
          className={`w-1.5 h-1.5 rounded-full transition-transform ${
            showHit ? "scale-150 bg-[#fde047]" : "bg-white/75"
          }`}
        />
        {showHit && (
          <div className="absolute -inset-2.5 border border-[#fde047]/90 rotate-45 rounded-[1px]" />
        )}
      </div>

      {/* Floating damage numbers */}
      {hud.damages.map((d) => (
        <div
          key={d.id}
          className={`anim-float-dmg absolute font-mono font-bold drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)] ${
            d.crit ? "text-xl" : "text-sm"
          }`}
          style={{ left: `${d.x}%`, top: `${d.y}%`, color: d.color }}
        >
          {d.text}
        </div>
      ))}

      {/* Top-left: Active Quest Tracker */}
      {activeQ && activeQState && (
        <div className="absolute top-4 left-4 max-w-[270px] hud-chip rounded-lg px-3.5 py-2.5">
          <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.22em] text-[#e5b55c]">
            <Sparkles className="w-3 h-3" />
            {activeQ.category === "main" ? "Main Quest" : activeQ.category === "mythic" ? "Mythic Quest" : "Side Quest"}
          </div>
          <div className="font-display text-sm text-[#f5ead6] mt-0.5 leading-tight">{activeQ.title}</div>
          <div className="text-[11px] text-[#f5ead6]/75 mt-1 flex items-center justify-between gap-2">
            <span className="truncate">{activeQ.objective}</span>
            <span className="font-mono text-[#2dd4bf] shrink-0">
              {activeQState.progress}/{activeQState.target}
            </span>
          </div>
        </div>
      )}

      {/* Top-center: Compass & Region + Boss bar */}
      <div className="absolute top-4 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2">
        <div className="hud-chip rounded-full px-5 py-1.5 flex items-center gap-4 text-xs">
          <span className="font-mono font-semibold text-[#e5b55c] w-6 text-center">{cardinal}</span>
          <span className="h-3 w-px bg-white/15" />
          <span className="font-display tracking-[0.14em] text-[#f5ead6] uppercase text-[11px]">
            {hud.regionName}
          </span>
          <span className="h-3 w-px bg-white/15" />
          <span className="font-mono text-[11px] text-[#f5ead6]/75">{formatClock(hud.timeOfDay)}</span>
        </div>

        {hud.boss && (
          <div className="w-[340px] sm:w-[440px] hud-chip rounded-lg px-4 py-2 border-red-500/40">
            <div className="flex items-baseline justify-between">
              <span className="font-display text-sm tracking-[0.14em] text-[#f5ead6] uppercase">
                {hud.boss.name}
              </span>
              <span className="text-[10px] tracking-[0.16em] text-[#e5b55c]/85 uppercase">
                {hud.boss.title}
              </span>
            </div>
            <div className="mt-1.5 h-2.5 rounded-full bg-black/70 overflow-hidden border border-white/15">
              <div
                className="h-full transition-all duration-150"
                style={{
                  width: `${(hud.boss.hp / Math.max(1, hud.boss.maxHp)) * 100}%`,
                  background: `linear-gradient(90deg, ${hud.boss.color}, #f59e0b)`,
                }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Top-right: FPS telemetry + quick action buttons */}
      <div className="absolute top-4 right-4 flex items-center gap-1.5 pointer-events-auto">
        {showFps && (
          <div className="hud-chip rounded-md px-2.5 py-1.5 font-mono text-[10px] text-[#2dd4bf] leading-tight text-right mr-1">
            <div className="font-semibold">
              {hud.fps} FPS <span className="text-[#f5ead6]/55">· {hud.frameMs}ms</span>
            </div>
            <div className="text-[9px] text-[#e5b55c]/80">{hud.effectiveQuality}</div>
          </div>
        )}
        <button
          onClick={onSave}
          title="Save to PostgreSQL (F5)"
          className="hud-chip p-2 rounded-md text-[#f5ead6]/85 hover:text-[#e5b55c] hover:border-[#e5b55c]/60 transition cursor-pointer"
        >
          <Save className={`w-4 h-4 ${saving ? "animate-pulse text-[#2dd4bf]" : ""}`} />
        </button>
        <button
          onClick={onOpenMap}
          title="World Atlas (M)"
          className="hud-chip p-2 rounded-md text-[#f5ead6]/85 hover:text-[#e5b55c] transition cursor-pointer"
        >
          <MapIcon className="w-4 h-4" />
        </button>
        <button
          onClick={onOpenInventory}
          title="Pack, Vault & Crafting (I)"
          className="hud-chip p-2 rounded-md text-[#f5ead6]/85 hover:text-[#e5b55c] transition cursor-pointer"
        >
          <Backpack className="w-4 h-4" />
        </button>
        <button
          onClick={onOpenQuests}
          title="Quests & Codex (J)"
          className="hud-chip p-2 rounded-md text-[#f5ead6]/85 hover:text-[#e5b55c] transition cursor-pointer"
        >
          <BookOpen className="w-4 h-4" />
        </button>
        <button
          onClick={onToggleSound}
          title="Toggle Sound"
          className="hud-chip p-2 rounded-md text-[#f5ead6]/85 hover:text-[#e5b55c] transition cursor-pointer"
        >
          {soundOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-red-400" />}
        </button>
        <button
          onClick={onOpenPause}
          title="Pause & Settings (Esc)"
          className="hud-chip p-2 rounded-md text-[#f5ead6]/85 hover:text-[#e5b55c] transition cursor-pointer"
        >
          <Pause className="w-4 h-4" />
        </button>
      </div>

      {/* Cinematic Region Discovery Banner */}
      {hud.regionBanner && (
        <div
          key={hud.regionBanner.at}
          className="anim-banner absolute top-24 left-1/2 -translate-x-1/2 text-center"
        >
          <div className="font-display text-3xl sm:text-4xl font-bold text-[#fff3d1] drop-shadow-[0_4px_20px_rgba(0,0,0,0.9)]">
            {hud.regionBanner.title}
          </div>
          <div className="gold-divider w-48 mx-auto my-1.5" />
          <div className="text-xs uppercase tracking-[0.35em] text-[#2dd4bf] drop-shadow">
            {hud.regionBanner.subtitle}
          </div>
        </div>
      )}

      {/* Right-side toast stack */}
      <div className="absolute top-20 right-4 flex flex-col items-end gap-1.5 max-w-xs">
        {hud.toasts.map((t) => (
          <div
            key={t.id}
            className={`anim-toast hud-chip rounded-md px-3 py-1.5 text-xs border-l-2 ${
              t.kind === "mythic"
                ? "border-l-[#2dd4bf] text-[#ccfbf1]"
                : t.kind === "quest"
                  ? "border-l-[#e5b55c] text-[#fef3c7]"
                  : t.kind === "loot"
                    ? "border-l-emerald-400 text-emerald-100"
                    : t.kind === "warn"
                      ? "border-l-red-400 text-red-200"
                      : "border-l-sky-400 text-[#f5ead6]"
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>

      {/* Bottom-left: GTA-style Minimap + Vitals */}
      <div className="absolute bottom-4 left-4 flex items-end gap-3">
        <div className="pointer-events-auto cursor-pointer" onClick={onOpenMap} title="Open World Atlas (M)">
          <MinimapRadar hud={hud} />
        </div>
        <div className="w-48 space-y-1.5 pb-1">
          <div className="flex items-center justify-between text-[11px] font-mono">
            <span className="text-[#f5ead6] font-semibold">
              {hud.heroName} <span className="text-[#e5b55c]">Lv.{hud.level}</span>
            </span>
            <span className="text-[#e5b55c]">🪙 {hud.guanin}</span>
          </div>
          {/* HP */}
          <div className="h-2.5 rounded-full bg-black/70 border border-white/15 overflow-hidden relative">
            <div
              className="h-full bg-gradient-to-r from-red-600 to-emerald-400 transition-all duration-150"
              style={{ width: `${(hud.hp / Math.max(1, hud.maxHp)) * 100}%` }}
            />
            <span className="absolute inset-0 flex items-center justify-center text-[9px] font-mono font-bold text-white drop-shadow">
              {hud.hp}/{hud.maxHp}
            </span>
          </div>
          {/* Stamina */}
          <div className="h-1.5 rounded-full bg-black/70 border border-white/10 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-amber-500 to-yellow-300 transition-all duration-100"
              style={{ width: `${(hud.stamina / Math.max(1, hud.maxStamina)) * 100}%` }}
            />
          </div>
          {/* Spirit / Hurakán */}
          <div className="h-1.5 rounded-full bg-black/70 border border-white/10 overflow-hidden">
            <div
              className={`h-full transition-all duration-150 ${
                hud.spirit >= hud.maxSpirit
                  ? "bg-gradient-to-r from-[#2dd4bf] to-[#fde047] animate-pulse"
                  : "bg-gradient-to-r from-teal-700 to-[#2dd4bf]"
              }`}
              style={{ width: `${(hud.spirit / Math.max(1, hud.maxSpirit)) * 100}%` }}
            />
          </div>
          <div className="flex items-center gap-2 text-[10px] text-[#f5ead6]/70">
            {hud.aboardKind && (
              <span className="flex items-center gap-1 text-[#2dd4bf] uppercase">
                <Anchor className="w-3 h-3" /> {hud.aboardKind}
              </span>
            )}
            {hud.shieldActive && (
              <span className="flex items-center gap-1 text-amber-300 uppercase">
                <Shield className="w-3 h-3" /> Aegis
              </span>
            )}
            {hud.buffLabel && <span className="text-emerald-300">{hud.buffLabel}</span>}
          </div>
        </div>
      </div>

      {/* Bottom-center: Contextual interaction prompt + 7-slot Weapon Hotbar */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2.5">
        {hud.prompt && (
          <button
            onClick={() => onTouchAction("interact")}
            className="pointer-events-auto hud-chip rounded-full px-4 py-1.5 flex items-center gap-2.5 text-xs text-[#f5ead6] border-[#e5b55c]/60 shadow-lg cursor-pointer hover:bg-[#e5b55c]/20 transition"
          >
            <span className="px-1.5 py-0.5 rounded bg-[#e5b55c] text-[#0a0f15] font-mono font-bold text-[10px]">
              {hud.prompt.key}
            </span>
            <span>{hud.prompt.text}</span>
          </button>
        )}

        <div className="hidden sm:flex items-center gap-1.5 hud-chip rounded-xl p-1.5 pointer-events-auto">
          {WEAPON_ORDER.map((wid) => {
            const w = WEAPONS[wid];
            const unlocked = hud.unlockedWeapons.includes(wid);
            const active = hud.equippedWeapon === wid;
            const tier = hud.weaponTiers[wid] ?? 0;
            const ammo = wid === "bow" ? hud.ammoArrows : wid === "arquebus" ? hud.ammoShot : null;
            return (
              <button
                key={wid}
                disabled={!unlocked}
                onClick={() => onEquip(wid)}
                title={`${w.name} (${w.hotkey}) — ${w.subtitle}`}
                className={`relative w-12 h-12 rounded-lg border flex flex-col items-center justify-center transition ${
                  active
                    ? "border-[#e5b55c] bg-[#e5b55c]/20 scale-105"
                    : unlocked
                      ? "border-white/10 bg-white/5 hover:border-white/30 cursor-pointer"
                      : "border-white/5 bg-black/40 opacity-35"
                }`}
              >
                <span className="absolute top-0.5 left-1 text-[9px] font-mono text-[#f5ead6]/55">
                  {w.hotkey}
                </span>
                {tier > 0 && (
                  <span className="absolute top-0.5 right-1 text-[9px] font-mono text-[#2dd4bf] font-bold">
                    +{tier}
                  </span>
                )}
                <Swords className="w-4 h-4" style={{ color: unlocked ? w.color : "#64748b" }} />
                <span className="text-[8px] uppercase tracking-wider text-[#f5ead6]/80 mt-0.5 truncate max-w-[44px]">
                  {w.name.split(" ")[0]}
                </span>
                {ammo !== null && unlocked && (
                  <span className="absolute -bottom-1 right-0.5 text-[9px] font-mono bg-black/80 px-1 rounded text-[#fde047]">
                    {ammo}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom-right: Signature Ability Badges */}
      <div className="absolute bottom-4 right-4 hidden sm:flex items-center gap-2 pointer-events-auto">
        {[
          {
            key: "Q",
            label: "Surge",
            icon: Shield,
            cd: hud.surgeCooldown,
            ready: hud.surgeCooldown <= 0,
            color: "#2dd4bf",
            act: "surge" as const,
          },
          {
            key: "R",
            label: "Hurakán",
            icon: Wind,
            cd: 1 - hud.spirit / Math.max(1, hud.maxSpirit),
            ready: hud.spirit >= hud.maxSpirit,
            color: "#fde047",
            act: "ultimate" as const,
          },
          {
            key: "T",
            label: "Spirit",
            icon: Eye,
            cd: 0,
            ready: true,
            active: hud.spiritVision,
            color: "#5eead4",
            act: "spirit" as const,
          },
          {
            key: "C",
            label: "Dodge",
            icon: Flame,
            cd: hud.dodgeCooldown,
            ready: hud.dodgeCooldown <= 0,
            color: "#f59e0b",
            act: "dodge" as const,
          },
        ].map((ab) => {
          const Icon = ab.icon;
          return (
            <button
              key={ab.key}
              onClick={() => onTouchAction(ab.act)}
              className={`relative w-12 h-12 rounded-lg hud-chip flex flex-col items-center justify-center overflow-hidden cursor-pointer transition ${
                ab.active ? "ring-2 ring-[#2dd4bf]" : ab.ready ? "hover:border-[#e5b55c]/70" : "opacity-60"
              }`}
            >
              {ab.cd > 0 && (
                <div
                  className="absolute bottom-0 left-0 right-0 bg-black/70"
                  style={{ height: `${ab.cd * 100}%` }}
                />
              )}
              <Icon className="w-4 h-4 relative z-10" style={{ color: ab.color }} />
              <span className="text-[8px] uppercase tracking-wider text-[#f5ead6]/80 relative z-10 mt-0.5">
                {ab.label}
              </span>
              <span className="absolute top-0.5 left-1 text-[8px] font-mono text-[#e5b55c] z-10">
                {ab.key}
              </span>
            </button>
          );
        })}
      </div>

      {/* Subtle pointer-lock tip */}
      {!hud.pointerLocked && (
        <div className="hidden md:block absolute bottom-20 left-1/2 -translate-x-1/2 text-[10px] tracking-[0.2em] uppercase text-[#f5ead6]/55">
          Click scene to lock mouse · H quick-heal · V camera
        </div>
      )}

      {/* Mobile touch controls */}
      <div className="sm:hidden absolute bottom-24 right-4 flex flex-col gap-2 pointer-events-auto">
        <button
          onTouchStart={() => onTouchAction("attack")}
          className="w-14 h-14 rounded-full bg-[#e5b55c]/85 text-[#0a0f15] font-bold text-xs shadow-lg"
        >
          ATK
        </button>
        <div className="flex gap-2">
          <button
            onTouchStart={() => onTouchAction("surge")}
            className="w-11 h-11 rounded-full bg-[#2dd4bf]/80 text-[#0a0f15] font-bold text-[10px]"
          >
            Q
          </button>
          <button
            onTouchStart={() => onTouchAction("jump")}
            className="w-11 h-11 rounded-full bg-white/25 text-white font-bold text-[10px]"
          >
            JMP
          </button>
        </div>
      </div>
      <div className="sm:hidden absolute bottom-44 left-4 grid grid-cols-3 gap-1 pointer-events-auto">
        <div />
        <button
          onTouchStart={() => onTouchMove(0, -1)}
          onTouchEnd={() => onTouchMove(0, 0)}
          className="w-10 h-10 rounded bg-white/20 text-white text-xs"
        >
          ▲
        </button>
        <div />
        <button
          onTouchStart={() => onTouchMove(-1, 0)}
          onTouchEnd={() => onTouchMove(0, 0)}
          className="w-10 h-10 rounded bg-white/20 text-white text-xs"
        >
          ◀
        </button>
        <button
          onTouchStart={() => onTouchMove(0, 1)}
          onTouchEnd={() => onTouchMove(0, 0)}
          className="w-10 h-10 rounded bg-white/20 text-white text-xs"
        >
          ▼
        </button>
        <button
          onTouchStart={() => onTouchMove(1, 0)}
          onTouchEnd={() => onTouchMove(0, 0)}
          className="w-10 h-10 rounded bg-white/20 text-white text-xs"
        >
          ▶
        </button>
      </div>
    </div>
  );
}
