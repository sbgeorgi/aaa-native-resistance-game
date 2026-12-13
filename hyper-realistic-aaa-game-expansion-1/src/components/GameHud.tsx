"use client";

import { useEffect, useRef } from "react";
import {
  Anchor,
  Backpack,
  BookOpen,
  Coins,
  Compass,
  Gem,
  Map as MapIcon,
  Pause,
  Shell,
  Shield,
  Sparkles,
  Sun,
  Swords,
  Volume2,
  VolumeX,
} from "lucide-react";
import { ISLANDS, WEAPONS } from "@/game/data";
import { getTerrainHeight } from "@/game/terrain";
import type { HudNotification, HudSnapshot, WeaponId } from "@/game/types";

interface Props {
  hud: HudSnapshot;
  notifications: HudNotification[];
  showFps: boolean;
  soundOn: boolean;
  onEquip: (id: WeaponId) => void;
  onSunburst: () => void;
  onConch: () => void;
  onInteract: () => void;
  onOpenOverlay: (w: "map" | "inventory" | "quests" | "pause") => void;
  onToggleSound: () => void;
}

function Minimap({ hud }: { hud: HudSnapshot }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const S = c.width;
    const R = S / 2;
    const range = hud.aboard ? 240 : 125;

    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.beginPath();
    ctx.arc(R, R, R - 2, 0, Math.PI * 2);
    ctx.clip();

    // Deep ocean base
    ctx.fillStyle = "#082838";
    ctx.fillRect(0, 0, S, S);

    // Sample coarse terrain grid rotated with camera for crisp GTA-style radar
    const step = 6;
    const cos = Math.cos(hud.cameraYaw);
    const sin = Math.sin(hud.cameraYaw);
    for (let py = 0; py < S; py += step) {
      for (let px = 0; px < S; px += step) {
        const dx = ((px - R) / R) * range;
        const dy = ((R - py) / R) * range;
        const wx = hud.playerX + sin * dy - cos * dx;
        const wz = hud.playerZ + cos * dy + sin * dx;
        const h = getTerrainHeight(wx, wz);
        if (h > 18) ctx.fillStyle = "#5b554c";
        else if (h > 2.2) ctx.fillStyle = "#2f6b3d";
        else if (h > 0) ctx.fillStyle = "#d9c28c";
        else if (h > -3.5) ctx.fillStyle = "#147d82";
        else continue;
        ctx.fillRect(px, py, step, step);
      }
    }

    const toRadar = (wx: number, wz: number) => {
      const rx = wx - hud.playerX;
      const rz = wz - hud.playerZ;
      const fwd = rx * sin + rz * cos;
      const right = -rx * cos + rz * sin;
      return {
        x: R + (right / range) * R,
        y: R - (fwd / range) * R,
      };
    };

    // Shrines
    for (const isl of ISLANDS) {
      const p = toRadar(isl.x + isl.shrineOffset.x, isl.z + isl.shrineOffset.z);
      if (Math.hypot(p.x - R, p.y - R) < R - 6) {
        ctx.fillStyle = "#38bdf8";
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - 4);
        ctx.lineTo(p.x + 4, p.y);
        ctx.lineTo(p.x, p.y + 4);
        ctx.lineTo(p.x - 4, p.y);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Chests
    ctx.fillStyle = "#fde047";
    for (const ch of hud.nearbyChests) {
      const p = toRadar(ch.x, ch.z);
      ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
    }

    // Boats
    for (const b of hud.nearbyBoats) {
      const p = toRadar(b.x, b.z);
      ctx.fillStyle = b.captured ? "#5eead4" : "#fb923c";
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Spirits
    for (const sp of hud.nearbySpirits) {
      const p = toRadar(sp.x, sp.z);
      ctx.fillStyle = sp.blessed ? "#6ee7b7" : "#c084fc";
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // NPCs
    ctx.fillStyle = "#99f6e4";
    for (const a of hud.nearbyAllies) {
      const p = toRadar(a.x, a.z);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Enemies
    for (const e of hud.nearbyEnemies) {
      const p = toRadar(e.x, e.z);
      ctx.fillStyle = e.boss ? "#facc15" : "#ef4444";
      ctx.beginPath();
      ctx.arc(p.x, p.y, e.boss ? 4.5 : 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Waypoint (clamped to rim)
    if (hud.waypoint) {
      const p = toRadar(hud.waypoint.x, hud.waypoint.z);
      const dx = p.x - R;
      const dy = p.y - R;
      const d = Math.hypot(dx, dy);
      const wx = d > R - 9 ? R + (dx / d) * (R - 9) : p.x;
      const wy = d > R - 9 ? R + (dy / d) * (R - 9) : p.y;
      ctx.fillStyle = "#fbbf24";
      ctx.strokeStyle = "#000";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(wx, wy, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Player arrow
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(R, R - 7);
    ctx.lineTo(R + 5, R + 5);
    ctx.lineTo(R, R + 2);
    ctx.lineTo(R - 5, R + 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.restore();

    // Rim ring
    ctx.strokeStyle = "rgba(244, 185, 66, 0.65)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(R, R, R - 1.5, 0, Math.PI * 2);
    ctx.stroke();
  }, [hud]);

  return (
    <canvas
      ref={canvasRef}
      width={156}
      height={156}
      className="h-36 w-36 rounded-full shadow-[0_10px_30px_rgba(0,0,0,0.65)]"
    />
  );
}

const CARDINALS = [
  { label: "N", ang: Math.PI },
  { label: "E", ang: Math.PI / 2 },
  { label: "S", ang: 0 },
  { label: "W", ang: -Math.PI / 2 },
];

export function GameHud({
  hud,
  notifications,
  showFps,
  soundOn,
  onEquip,
  onSunburst,
  onConch,
  onInteract,
  onOpenOverlay,
  onToggleSound,
}: Props) {
  const hpPct = Math.max(0, Math.min(100, (hud.hp / hud.maxHp) * 100));
  const spPct = Math.max(0, Math.min(100, (hud.spirit / hud.maxSpirit) * 100));
  const stPct = Math.max(0, Math.min(100, (hud.stamina / hud.maxStamina) * 100));

  return (
    <div className="pointer-events-none fixed inset-0 z-20 overflow-hidden">
      {/* Subtle damage vignette */}
      {hud.damageFlash > 0.02 && (
        <div
          className="absolute inset-0 transition-opacity duration-100"
          style={{
            opacity: hud.damageFlash * 0.65,
            background: "radial-gradient(circle, transparent 48%, rgba(220,38,38,0.68) 100%)",
          }}
        />
      )}

      {/* Top-Left: Location, Quick Menu & FPS Telemetry */}
      <div className="pointer-events-auto absolute left-4 top-4 flex flex-col gap-2">
        <div className="glass-hud flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs uppercase tracking-[0.16em]">
          <Compass className="h-3.5 w-3.5 text-amber-300" />
          <span className="font-display font-semibold text-amber-100">{hud.currentIsland}</span>
          <span className="text-stone-400">·</span>
          <span className="text-teal-200/90">{hud.timeLabel}</span>
          <span className="text-stone-400">·</span>
          <span className="text-stone-300">{hud.liberatedCount}/{hud.totalIslands} Free</span>
        </div>

        <div className="flex items-center gap-1.5">
          {[
            { k: "map" as const, icon: MapIcon, key: "M", label: "Atlas" },
            { k: "inventory" as const, icon: Backpack, key: "I", label: "Pack" },
            { k: "quests" as const, icon: BookOpen, key: "J", label: "Journal" },
            { k: "pause" as const, icon: Pause, key: "Esc", label: "Menu" },
          ].map((b) => (
            <button
              key={b.k}
              onClick={() => onOpenOverlay(b.k)}
              className="glass-hud flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-stone-100 hover:border-amber-300/70 hover:bg-amber-400/15 transition cursor-pointer"
              title={`${b.label} (${b.key})`}
            >
              <b.icon className="h-3.5 w-3.5 text-amber-300" />
              <span className="hidden sm:inline">{b.label}</span>
              <span className="text-[10px] text-stone-400">{b.key}</span>
            </button>
          ))}
          <button
            onClick={onToggleSound}
            className="glass-hud rounded-lg p-1.5 text-stone-200 hover:border-amber-300/70 cursor-pointer"
            title="Toggle Audio"
          >
            {soundOn ? <Volume2 className="h-3.5 w-3.5 text-teal-300" /> : <VolumeX className="h-3.5 w-3.5 text-stone-400" />}
          </button>
        </div>

        {showFps && (
          <div className="w-fit rounded-md bg-black/55 px-2.5 py-1 font-mono text-[10px] text-emerald-300/90 border border-white/10">
            {hud.fps} FPS · {hud.frameMs}ms · {hud.drawCalls} draws · {hud.effectiveQuality}
            {hud.saving && <span className="ml-2 text-amber-300">Saving…</span>}
          </div>
        )}
      </div>

      {/* Top-Center: Compass Ribbon */}
      <div className="absolute left-1/2 top-4 -translate-x-1/2 w-[320px] sm:w-[420px]">
        <div className="glass-hud relative h-8 overflow-hidden rounded-full px-4">
          <div className="absolute left-1/2 top-0 h-2 w-0.5 -translate-x-1/2 bg-amber-300" />
          {CARDINALS.map((c) => {
            const diff = Math.atan2(Math.sin(c.ang - hud.cameraYaw), Math.cos(c.ang - hud.cameraYaw));
            if (Math.abs(diff) > 1.35) return null;
            const left = 50 + (-diff / 1.35) * 46;
            return (
              <span
                key={c.label}
                className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 font-display text-xs font-bold text-stone-200/85"
                style={{ left: `${left}%` }}
              >
                {c.label}
              </span>
            );
          })}
          {hud.compassMarkers.map((m) => {
            if (Math.abs(m.bearing) > 1.35) return null;
            const left = 50 + (-m.bearing / 1.35) * 46;
            return (
              <div
                key={m.id}
                className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center"
                style={{ left: `${left}%` }}
                title={`${m.label} (${m.distance}m)`}
              >
                <span
                  className="h-2.5 w-2.5 rotate-45 border border-black/70"
                  style={{ backgroundColor: m.color }}
                />
              </div>
            );
          })}
        </div>

        {/* Active Boss Health Bar */}
        {hud.boss && (
          <div className="mt-3 glass-hud rounded-xl px-4 py-2 text-center animate-fade-up">
            <div className="font-display text-sm font-bold tracking-[0.14em] uppercase text-amber-100">
              {hud.boss.name}
            </div>
            <div className="text-[10px] uppercase tracking-[0.22em] text-stone-300/80">
              {hud.boss.title}
            </div>
            <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-black/70 border border-red-400/30">
              <div
                className="h-full transition-all duration-150"
                style={{
                  width: `${Math.max(0, (hud.boss.hp / hud.boss.maxHp) * 100)}%`,
                  background: `linear-gradient(90deg, #991b1b, ${hud.boss.accent})`,
                }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Top-Right: GTA-style Minimap + Compact Quest Tracker */}
      <div className="absolute right-4 top-4 flex flex-col items-end gap-3">
        <button
          onClick={() => onOpenOverlay("map")}
          className="pointer-events-auto cursor-pointer transition hover:scale-[1.03]"
          title="Open World Atlas (M)"
        >
          <Minimap hud={hud} />
        </button>

        {hud.trackedQuest && (
          <div className="glass-hud w-56 rounded-xl p-3 text-left">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-amber-300">
              <Sparkles className="h-3 w-3" />
              <span>Active Quest</span>
            </div>
            <div className="mt-0.5 font-display text-xs font-semibold text-stone-100">
              {hud.trackedQuest.title}
            </div>
            <ul className="mt-1.5 space-y-1">
              {hud.trackedQuest.objectives.map((o, i) => (
                <li
                  key={i}
                  className={`flex items-start justify-between gap-2 text-[11px] leading-tight ${
                    o.done ? "text-emerald-300/75 line-through" : "text-stone-200/90"
                  }`}
                >
                  <span>{o.label}</span>
                  {o.target > 1 && (
                    <span className="font-mono text-[10px] text-amber-200">
                      {o.current}/{o.target}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Center Reticle + Charge Ring + Hit Marker */}
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
        <div
          className={`h-2 w-2 rounded-full border transition-transform ${
            hud.hitMarker > 0.02
              ? "scale-150 border-amber-300 bg-amber-300"
              : "border-white/75 bg-white/25"
          }`}
        />
        {hud.chargeRatio > 0.05 && (
          <svg className="absolute -left-5 -top-5 h-12 w-12 -rotate-90" viewBox="0 0 40 40">
            <circle cx="20" cy="20" r="16" stroke="rgba(255,255,255,0.2)" strokeWidth="2.5" fill="none" />
            <circle
              cx="20"
              cy="20"
              r="16"
              stroke={hud.chargeRatio > 0.55 ? "#fbbf24" : "#2dd4bf"}
              strokeWidth="2.8"
              fill="none"
              strokeDasharray={`${hud.chargeRatio * 100.5} 101`}
            />
          </svg>
        )}
      </div>

      {/* Dramatic Arrival / Liberation / Quest Banner */}
      {hud.banner && (
        <div
          key={hud.banner.title + hud.banner.subtitle}
          className="absolute left-1/2 top-28 -translate-x-1/2 text-center animate-banner"
        >
          <div
            className={`font-display text-2xl sm:text-4xl font-bold uppercase drop-shadow-[0_4px_20px_rgba(0,0,0,0.85)] ${
              hud.banner.tone === "gold"
                ? "gold-text"
                : hud.banner.tone === "crimson"
                  ? "text-red-300"
                  : "text-teal-200"
            }`}
          >
            {hud.banner.title}
          </div>
          <div className="mx-auto mt-1 h-px w-48 bg-gradient-to-r from-transparent via-amber-300/80 to-transparent" />
          <div className="mt-1 font-lore text-sm italic text-stone-200 drop-shadow">
            {hud.banner.subtitle}
          </div>
        </div>
      )}

      {/* Bottom-Left: Vitality, Spirit, Stamina & Currency */}
      <div className="absolute bottom-5 left-5 flex flex-col gap-2">
        <div className="glass-hud rounded-2xl p-3.5 w-60">
          <div className="flex items-center justify-between text-xs mb-2">
            <span className="font-display font-bold tracking-widest text-amber-200">
              LV.{hud.level}
            </span>
            <div className="flex items-center gap-3 text-[11px] font-semibold">
              <span className="flex items-center gap-1 text-amber-300">
                <Coins className="h-3.5 w-3.5" />
                {hud.gold}
              </span>
              <span className="flex items-center gap-1 text-cyan-200">
                <Gem className="h-3.5 w-3.5" />
                {hud.pearls}
              </span>
            </div>
          </div>

          {/* HP */}
          <div className="space-y-1.5">
            <div>
              <div className="flex justify-between text-[10px] uppercase tracking-wider text-stone-300 mb-0.5">
                <span>Vitality</span>
                <span>{hud.hp}/{hud.maxHp}</span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-black/65">
                <div
                  className="h-full bg-gradient-to-r from-rose-700 to-rose-400 transition-all duration-150"
                  style={{ width: `${hpPct}%` }}
                />
              </div>
            </div>
            {/* Spirit */}
            <div>
              <div className="h-2 overflow-hidden rounded-full bg-black/65">
                <div
                  className="h-full bg-gradient-to-r from-teal-600 to-cyan-300 transition-all duration-150"
                  style={{ width: `${spPct}%` }}
                />
              </div>
            </div>
            {/* Stamina */}
            <div>
              <div className="h-1.5 overflow-hidden rounded-full bg-black/65">
                <div
                  className="h-full bg-gradient-to-r from-amber-600 to-amber-300 transition-all duration-100"
                  style={{ width: `${stPct}%` }}
                />
              </div>
            </div>
          </div>

          {hud.shieldActive > 0 && (
            <div className="mt-2 flex items-center gap-1.5 text-[10px] uppercase tracking-widest text-amber-200">
              <Shield className="h-3 w-3 text-amber-300" />
              <span>Solar Shield {hud.shieldActive.toFixed(1)}s</span>
            </div>
          )}
          {hud.aboard && (
            <div className="mt-2 flex items-center gap-1.5 text-[10px] uppercase tracking-widest text-teal-200">
              <Anchor className="h-3 w-3 text-teal-300" />
              <span>Aboard {hud.aboard.kind} · {Math.round(hud.speed)} kt</span>
            </div>
          )}
        </div>
      </div>

      {/* Bottom-Center: Contextual Prompt + Weapon Bar + Abilities */}
      <div className="absolute bottom-5 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2.5">
        {hud.prompt && (
          <button
            onClick={onInteract}
            className="pointer-events-auto glass-hud flex items-center gap-2.5 rounded-full px-4 py-2 border-amber-300/60 hover:bg-amber-400/20 transition animate-fade-up cursor-pointer"
          >
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-amber-300 font-display text-xs font-bold text-black">
              {hud.prompt.key}
            </span>
            <div className="text-left leading-tight">
              <div className="text-xs font-semibold text-amber-100">{hud.prompt.label}</div>
              {hud.prompt.sublabel && (
                <div className="text-[10px] text-stone-300/85">{hud.prompt.sublabel}</div>
              )}
            </div>
          </button>
        )}

        <div className="pointer-events-auto flex items-center gap-1.5">
          {WEAPONS.map((w) => {
            const unlocked = hud.unlockedWeapons.includes(w.id);
            const active = hud.equippedWeapon === w.id;
            return (
              <button
                key={w.id}
                onClick={() => onEquip(w.id)}
                disabled={!unlocked}
                title={`${w.name} (${w.slot}) — ${w.summary}`}
                className={`relative flex h-12 w-12 sm:h-13 sm:w-13 flex-col items-center justify-center rounded-xl border transition cursor-pointer ${
                  active
                    ? "border-amber-300 bg-amber-400/25 shadow-[0_0_18px_rgba(251,191,36,0.4)] -translate-y-1"
                    : unlocked
                      ? "glass-hud hover:border-amber-300/60"
                      : "border-white/10 bg-black/45 opacity-40 cursor-not-allowed"
                }`}
              >
                <span className="absolute left-1 top-0.5 text-[9px] font-bold text-stone-300/80">
                  {w.slot}
                </span>
                <Swords className="h-4 w-4" style={{ color: unlocked ? w.accent : "#64748b" }} />
                <span className="mt-0.5 max-w-[44px] truncate text-[8px] uppercase tracking-tight text-stone-200">
                  {w.name.split(" ")[0]}
                </span>
              </button>
            );
          })}

          <div className="mx-1 h-8 w-px bg-amber-300/25" />

          {/* Q: Sunburst */}
          <button
            onClick={onSunburst}
            title="Sunburst of Yúcahu (Q)"
            className="glass-hud relative flex h-12 w-12 flex-col items-center justify-center overflow-hidden rounded-xl border-amber-300/50 hover:bg-amber-400/20 cursor-pointer"
          >
            {hud.sunburstCd > 0 && (
              <div
                className="absolute inset-x-0 bottom-0 bg-black/75"
                style={{ height: `${(hud.sunburstCd / hud.sunburstMaxCd) * 100}%` }}
              />
            )}
            <Sun className="relative h-4 w-4 text-amber-300" />
            <span className="relative text-[9px] font-bold text-amber-100">
              {hud.sunburstCd > 0 ? Math.ceil(hud.sunburstCd) : "Q"}
            </span>
          </button>

          {/* R: Conch Call */}
          <button
            onClick={onConch}
            title="Atabey's Conch Call (R)"
            className="glass-hud relative flex h-12 w-12 flex-col items-center justify-center overflow-hidden rounded-xl border-teal-300/50 hover:bg-teal-400/20 cursor-pointer"
          >
            {hud.conchCd > 0 && (
              <div
                className="absolute inset-x-0 bottom-0 bg-black/75"
                style={{ height: `${(hud.conchCd / hud.conchMaxCd) * 100}%` }}
              />
            )}
            <Shell className="relative h-4 w-4 text-teal-300" />
            <span className="relative text-[9px] font-bold text-teal-100">
              {hud.conchCd > 0 ? Math.ceil(hud.conchCd) : "R"}
            </span>
          </button>
        </div>
      </div>

      {/* Bottom-Right: Toast Notifications */}
      <div className="absolute bottom-5 right-5 flex flex-col items-end gap-2 max-w-xs">
        {notifications.slice(-4).map((n) => (
          <div
            key={n.id}
            className={`glass-hud rounded-xl px-3.5 py-2 text-right animate-fade-up border-l-2 ${
              n.tone === "gold"
                ? "border-l-amber-300"
                : n.tone === "aqua"
                  ? "border-l-teal-300"
                  : n.tone === "emerald"
                    ? "border-l-emerald-400"
                    : n.tone === "violet"
                      ? "border-l-violet-400"
                      : "border-l-rose-400"
            }`}
          >
            <div className="font-display text-xs font-semibold text-stone-100">{n.title}</div>
            {n.detail && <div className="text-[11px] text-stone-300/85">{n.detail}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}
