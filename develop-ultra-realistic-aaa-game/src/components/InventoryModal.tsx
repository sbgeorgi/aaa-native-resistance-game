"use client";

import { useState } from "react";
import { ArrowLeftRight, Backpack, Box, Hammer, Swords, Trash2, X } from "lucide-react";
import { ITEMS, RECIPES, WEAPON_ORDER, WEAPONS, type WeaponId } from "@/lib/catalog";
import type { HudSnapshot, InventorySlot } from "@/game/types";

interface InventoryModalProps {
  hud: HudSnapshot;
  initialTab?: "pack" | "storage" | "craft" | "weapons";
  onClose: () => void;
  onUse: (itemId: string) => void;
  onMove: (itemId: string, from: "backpack" | "storage", qty: number) => void;
  onDrop: (itemId: string, qty: number) => void;
  onCraft: (recipeId: string) => void;
  onEquip: (id: WeaponId) => void;
}

const RARITY_BORDER: Record<string, string> = {
  common: "border-white/15",
  uncommon: "border-emerald-400/45",
  rare: "border-sky-400/55",
  mythic: "border-[#e5b55c]/80 shadow-[0_0_12px_rgba(229,181,92,0.22)]",
};

export function InventoryModal({
  hud,
  initialTab = "pack",
  onClose,
  onUse,
  onMove,
  onDrop,
  onCraft,
  onEquip,
}: InventoryModalProps) {
  const [tab, setTab] = useState<"pack" | "storage" | "craft" | "weapons">(initialTab);
  const [selected, setSelected] = useState<{ itemId: string; from: "backpack" | "storage" } | null>(null);

  const qtyOf = (id: string) =>
    (hud.backpack.find((b) => b.itemId === id)?.quantity ?? 0) +
    (hud.storage.find((s) => s.itemId === id)?.quantity ?? 0);

  const renderGrid = (items: InventorySlot[], from: "backpack" | "storage", cap: number) => (
    <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
      {items.map((slot) => {
        const def = ITEMS[slot.itemId];
        if (!def) return null;
        const isSel = selected?.itemId === slot.itemId && selected.from === from;
        return (
          <button
            key={`${from}_${slot.itemId}`}
            onClick={() => setSelected({ itemId: slot.itemId, from })}
            className={`relative aspect-square rounded-lg border bg-white/5 p-1.5 flex flex-col items-center justify-center transition cursor-pointer ${
              RARITY_BORDER[def.rarity]
            } ${isSel ? "ring-2 ring-[#2dd4bf] bg-[#2dd4bf]/15" : "hover:bg-white/10"}`}
          >
            <span className="text-2xl leading-none">{def.icon}</span>
            <span className="text-[9px] text-[#f5ead6]/85 mt-1 truncate w-full text-center">
              {def.name}
            </span>
            <span className="absolute top-1 right-1 text-[10px] font-mono font-bold text-[#e5b55c]">
              {slot.quantity}
            </span>
          </button>
        );
      })}
      {Array.from({ length: Math.max(0, Math.min(12, cap - items.length)) }).map((_, i) => (
        <div
          key={`empty_${from}_${i}`}
          className="aspect-square rounded-lg border border-dashed border-white/10 bg-black/25"
        />
      ))}
    </div>
  );

  const selDef = selected ? ITEMS[selected.itemId] : null;
  const selQty = selected
    ? (selected.from === "backpack" ? hud.backpack : hud.storage).find((s) => s.itemId === selected.itemId)?.quantity ?? 0
    : 0;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="glass-panel rounded-2xl w-full max-w-4xl max-h-[86vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#e5b55c]/20">
          <div className="flex items-center gap-4">
            <h2 className="font-display text-xl tracking-[0.16em] text-[#e5b55c] uppercase">
              Satchel &amp; Vault
            </h2>
            <span className="font-mono text-xs text-[#fde047] bg-black/40 px-2.5 py-1 rounded-full border border-[#e5b55c]/30">
              🪙 {hud.guanin} Guanín
            </span>
          </div>
          <button onClick={onClose} className="p-1.5 rounded hover:bg-white/10 text-[#f5ead6]/70 hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 px-6 pt-3 border-b border-white/10">
          {(
            [
              { id: "pack", label: `Backpack (${hud.backpack.length}/24)`, icon: Backpack },
              { id: "storage", label: `Barbacoa Vault (${hud.storage.length}/48)`, icon: Box },
              { id: "craft", label: "Crafting & Forge", icon: Hammer },
              { id: "weapons", label: `Arsenal (${hud.unlockedWeapons.length}/7)`, icon: Swords },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`flex items-center gap-2 px-4 py-2.5 text-xs uppercase tracking-[0.14em] border-b-2 transition cursor-pointer ${
                  active
                    ? "border-[#e5b55c] text-[#e5b55c]"
                    : "border-transparent text-[#f5ead6]/60 hover:text-[#f5ead6]"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {(tab === "pack" || tab === "storage") && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 space-y-5">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-xs uppercase tracking-[0.2em] text-[#e5b55c]/85">
                      {tab === "pack" ? "Carried Backpack" : "Barbacoa Shared Storehouse"}
                    </h3>
                    <span className="text-[11px] text-[#f5ead6]/55">
                      {tab === "storage"
                        ? "Persisted in PostgreSQL · shared across all villages"
                        : "Click an item to use or store"}
                    </span>
                  </div>
                  {renderGrid(tab === "pack" ? hud.backpack : hud.storage, tab === "pack" ? "backpack" : "storage", tab === "pack" ? 24 : 48)}
                </div>

                {tab === "storage" && (
                  <div>
                    <h3 className="text-xs uppercase tracking-[0.2em] text-[#2dd4bf]/85 mb-2">
                      Your Backpack (Deposit to Vault)
                    </h3>
                    {renderGrid(hud.backpack, "backpack", 24)}
                  </div>
                )}
              </div>

              {/* Inspector */}
              <div className="rounded-xl bg-black/35 border border-white/10 p-4 flex flex-col justify-between min-h-[240px]">
                {selDef && selQty > 0 ? (
                  <>
                    <div>
                      <div className="flex items-center gap-3">
                        <span className="text-4xl">{selDef.icon}</span>
                        <div>
                          <div className="font-display text-base text-[#f5ead6]">{selDef.name}</div>
                          <div className="text-[10px] uppercase tracking-[0.2em] text-[#e5b55c]">
                            {selDef.rarity} · {selDef.category} · ×{selQty}
                          </div>
                        </div>
                      </div>
                      <p className="text-xs text-[#f5ead6]/75 mt-3 leading-relaxed">{selDef.description}</p>
                      <div className="mt-3 text-[11px] font-mono text-[#f5ead6]/55">
                        Value: {selDef.value} Guanín · Weight: {selDef.weight}
                      </div>
                    </div>
                    <div className="space-y-2 mt-4">
                      {selDef.effect && selected?.from === "backpack" && (
                        <button
                          onClick={() => onUse(selDef.id)}
                          className="w-full py-2 rounded-lg bg-emerald-500/85 hover:bg-emerald-400 text-[#07130d] font-semibold text-xs uppercase tracking-[0.16em] cursor-pointer"
                        >
                          Use Item
                        </button>
                      )}
                      {selected && (
                        <div className="flex gap-2">
                          <button
                            onClick={() => onMove(selDef.id, selected.from, 1)}
                            className="flex-1 py-2 rounded-lg bg-[#e5b55c]/20 hover:bg-[#e5b55c]/35 border border-[#e5b55c]/50 text-[#f5ead6] text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <ArrowLeftRight className="w-3.5 h-3.5" />
                            {selected.from === "backpack" ? "Store 1" : "Take 1"}
                          </button>
                          <button
                            onClick={() => onMove(selDef.id, selected.from, selQty)}
                            className="flex-1 py-2 rounded-lg bg-[#2dd4bf]/20 hover:bg-[#2dd4bf]/35 border border-[#2dd4bf]/50 text-[#ccfbf1] text-xs uppercase tracking-wider cursor-pointer"
                          >
                            {selected.from === "backpack" ? "Store All" : "Take All"}
                          </button>
                        </div>
                      )}
                      {selected?.from === "backpack" && (
                        <button
                          onClick={() => onDrop(selDef.id, 1)}
                          className="w-full py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/25 border border-red-500/30 text-red-300 text-[11px] uppercase tracking-wider flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" /> Drop 1
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="flex-1 flex items-center justify-center text-xs text-[#f5ead6]/45 text-center px-4">
                    Select any item from your backpack or Barbacoa vault to inspect, consume, or transfer it.
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === "craft" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {RECIPES.map((rec) => {
                const canAfford =
                  (!rec.guaninCost || hud.guanin >= rec.guaninCost) &&
                  rec.ingredients.every((ing) => qtyOf(ing.itemId) >= ing.qty);
                return (
                  <div
                    key={rec.id}
                    className="p-4 rounded-xl bg-white/5 border border-white/10 flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="font-display text-sm text-[#f5ead6]">{rec.name}</span>
                        <span className="text-[10px] uppercase tracking-[0.18em] text-[#2dd4bf]">
                          {rec.category}
                        </span>
                      </div>
                      <p className="text-xs text-[#f5ead6]/65 mt-1">{rec.description}</p>
                      <div className="flex flex-wrap gap-1.5 mt-2.5">
                        {rec.ingredients.map((ing) => {
                          const have = qtyOf(ing.itemId);
                          const ok = have >= ing.qty;
                          return (
                            <span
                              key={ing.itemId}
                              className={`text-[11px] px-2 py-0.5 rounded font-mono ${
                                ok ? "bg-emerald-500/15 text-emerald-200" : "bg-red-500/15 text-red-300"
                              }`}
                            >
                              {ITEMS[ing.itemId]?.icon} {ITEMS[ing.itemId]?.name} {have}/{ing.qty}
                            </span>
                          );
                        })}
                        {rec.guaninCost && (
                          <span
                            className={`text-[11px] px-2 py-0.5 rounded font-mono ${
                              hud.guanin >= rec.guaninCost
                                ? "bg-amber-500/15 text-amber-200"
                                : "bg-red-500/15 text-red-300"
                            }`}
                          >
                            🪙 {rec.guaninCost}G
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      disabled={!canAfford}
                      onClick={() => onCraft(rec.id)}
                      className="py-2 rounded-lg bg-[#e5b55c] text-[#0a0f15] font-semibold text-xs uppercase tracking-[0.16em] hover:brightness-110 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                    >
                      {rec.upgradeWeapon ? "Forge Upgrade" : "Craft"}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {tab === "weapons" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {WEAPON_ORDER.map((wid) => {
                const w = WEAPONS[wid];
                const unlocked = hud.unlockedWeapons.includes(wid);
                const equipped = hud.equippedWeapon === wid;
                const tier = hud.weaponTiers[wid] ?? 0;
                const effDmg = Math.round(w.damage * (1 + tier * 0.25) * (1 + (hud.level - 1) * 0.06));
                return (
                  <div
                    key={wid}
                    className={`p-4 rounded-xl border ${
                      equipped
                        ? "border-[#e5b55c] bg-[#e5b55c]/12"
                        : unlocked
                          ? "border-white/15 bg-white/5"
                          : "border-white/5 bg-black/30 opacity-50"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="font-display text-base text-[#f5ead6]">
                          {w.name} {tier > 0 && <span className="text-[#2dd4bf]">+{tier}</span>}
                        </div>
                        <div className="text-[10px] uppercase tracking-[0.2em]" style={{ color: w.color }}>
                          [{w.hotkey}] {w.subtitle}
                        </div>
                      </div>
                      {unlocked ? (
                        <button
                          onClick={() => onEquip(wid)}
                          disabled={equipped}
                          className={`px-3 py-1.5 rounded text-xs uppercase tracking-wider font-semibold cursor-pointer ${
                            equipped
                              ? "bg-[#e5b55c] text-[#0a0f15]"
                              : "bg-white/10 hover:bg-white/20 text-[#f5ead6]"
                          }`}
                        >
                          {equipped ? "Equipped" : "Equip"}
                        </button>
                      ) : (
                        <span className="text-[10px] uppercase tracking-wider text-[#f5ead6]/50">Locked</span>
                      )}
                    </div>
                    <p className="text-xs text-[#f5ead6]/75 mt-2">{w.description}</p>
                    <div className="flex gap-3 mt-2.5 text-[11px] font-mono text-[#e5b55c]/90">
                      <span>DMG {effDmg}</span>
                      <span>RNG {w.range}m</span>
                      <span>CRIT {Math.round(w.critChance * 100)}%</span>
                      <span>CD {w.cooldown}s</span>
                    </div>
                    <p className="text-[10px] italic text-[#f5ead6]/50 mt-1.5">{w.historicalNote}</p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
