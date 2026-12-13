"use client";

import { useState } from "react";
import {
  Anchor,
  ArrowRightLeft,
  Backpack,
  Coins,
  Gem,
  Hammer,
  Package,
  Sparkles,
  Swords,
  X,
} from "lucide-react";
import { ITEM_MAP, RECIPES, WEAPONS } from "@/game/data";
import type { ContainerType, InventoryEntry, WeaponId } from "@/game/types";

type TabId = "backpack" | "vault" | "ship_hold" | "weapons" | "craft";

interface Props {
  initialTab?: TabId;
  inventory: InventoryEntry[];
  gold: number;
  pearls: number;
  equippedWeapon: WeaponId;
  unlockedWeapons: WeaponId[];
  onUse: (itemId: string) => void;
  onTransfer: (itemId: string, from: ContainerType, to: ContainerType, qty: number) => void;
  onCraft: (recipeId: string) => void;
  onEquipWeapon: (id: WeaponId) => void;
  onSell: (itemId: string) => void;
  onClose: () => void;
}

const RARITY_BORDER: Record<string, string> = {
  common: "border-stone-500/40",
  uncommon: "border-emerald-400/55",
  rare: "border-sky-400/65",
  mythic: "border-amber-300/80 shadow-[0_0_16px_rgba(251,191,36,0.2)]",
};

export function InventoryModal({
  initialTab = "backpack",
  inventory,
  gold,
  pearls,
  equippedWeapon,
  unlockedWeapons,
  onUse,
  onTransfer,
  onCraft,
  onEquipWeapon,
  onSell,
  onClose,
}: Props) {
  const [tab, setTab] = useState<TabId>(initialTab);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const isContainer = tab === "backpack" || tab === "vault" || tab === "ship_hold";
  const items = isContainer ? inventory.filter((i) => i.container === tab) : [];
  const selectedEntry = items.find((i) => i.itemId === selectedId) ?? items[0] ?? null;
  const selectedDef = selectedEntry ? ITEM_MAP[selectedEntry.itemId] : null;

  const countOf = (itemId: string) =>
    inventory
      .filter((i) => i.itemId === itemId && (i.container === "backpack" || i.container === "vault"))
      .reduce((s, i) => s + i.quantity, 0);

  const totalWeight = inventory
    .filter((i) => i.container === "backpack")
    .reduce((s, i) => s + (ITEM_MAP[i.itemId]?.weight ?? 0) * i.quantity, 0);

  const tabs: Array<{ id: TabId; label: string; icon: typeof Backpack; count?: number }> = [
    { id: "backpack", label: "Backpack", icon: Backpack, count: inventory.filter((i) => i.container === "backpack").length },
    { id: "vault", label: "Village Vault", icon: Package, count: inventory.filter((i) => i.container === "vault").length },
    { id: "ship_hold", label: "Ship Hold", icon: Anchor, count: inventory.filter((i) => i.container === "ship_hold").length },
    { id: "weapons", label: "Arsenal", icon: Swords, count: unlockedWeapons.length },
    { id: "craft", label: "Crafting", icon: Hammer },
  ];

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 backdrop-blur-md p-4">
      <div className="glass-panel flex h-[84vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl animate-fade-up">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-300/20 px-6 py-4">
          <div>
            <h2 className="font-display text-xl font-bold tracking-[0.15em] uppercase text-amber-100">
              Satchel, Storage & Forge
            </h2>
            <p className="text-xs uppercase tracking-widest text-stone-400">
              Backpack Weight: {totalWeight.toFixed(1)} / 45.0 kg · Shared across liberated vaults
            </p>
          </div>
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1.5 text-sm font-bold text-amber-300">
              <Coins className="h-4 w-4" /> {gold} Guanín
            </span>
            <span className="flex items-center gap-1.5 text-sm font-bold text-cyan-200">
              <Gem className="h-4 w-4" /> {pearls} Pearls
            </span>
            <button onClick={onClose} className="rounded-lg p-2 text-stone-300 hover:bg-white/10 cursor-pointer">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap gap-1.5 border-b border-amber-300/15 bg-black/25 px-6 py-2.5">
          {tabs.map((t) => (
            <button
              key={t.id}
              onClick={() => {
                setTab(t.id);
                setSelectedId(null);
              }}
              className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold uppercase tracking-[0.15em] transition cursor-pointer ${
                tab === t.id
                  ? "bg-amber-400/20 text-amber-200 border border-amber-300/55"
                  : "text-stone-300 hover:bg-white/5 border border-transparent"
              }`}
            >
              <t.icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
              {t.count !== undefined && (
                <span className="rounded bg-black/45 px-1.5 py-0.5 text-[10px] text-stone-300">
                  {t.count}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Content */}
        {isContainer && (
          <div className="grid flex-1 grid-cols-1 md:grid-cols-[1fr_300px] overflow-hidden">
            <div className="overflow-y-auto p-5">
              {items.length === 0 ? (
                <div className="flex h-full items-center justify-center font-lore text-stone-400">
                  This {tab.replace("_", " ")} is empty.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                  {items.map((entry) => {
                    const def = ITEM_MAP[entry.itemId];
                    if (!def) return null;
                    const active = selectedEntry?.itemId === entry.itemId;
                    return (
                      <button
                        key={entry.itemId}
                        onClick={() => setSelectedId(entry.itemId)}
                        className={`relative flex flex-col items-start rounded-xl border bg-black/40 p-3 text-left transition cursor-pointer hover:bg-white/10 ${
                          RARITY_BORDER[def.rarity]
                        } ${active ? "ring-2 ring-amber-300/80" : ""}`}
                      >
                        <span
                          className="mb-2 h-8 w-8 rounded-lg flex items-center justify-center"
                          style={{ backgroundColor: `${def.accent}28`, color: def.accent }}
                        >
                          <Sparkles className="h-4 w-4" />
                        </span>
                        <span className="font-display text-xs font-semibold text-stone-100 leading-tight">
                          {def.name}
                        </span>
                        <span className="mt-0.5 text-[10px] uppercase tracking-wider text-stone-400">
                          {def.category}
                        </span>
                        <span className="absolute right-2.5 top-2.5 rounded bg-black/70 px-1.5 py-0.5 font-mono text-xs font-bold text-amber-200">
                          ×{entry.quantity}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Inspector */}
            <div className="flex flex-col justify-between border-t md:border-t-0 md:border-l border-amber-300/20 bg-black/35 p-5 overflow-y-auto">
              {selectedDef && selectedEntry ? (
                <>
                  <div>
                    <span
                      className="text-[10px] font-bold uppercase tracking-[0.22em]"
                      style={{ color: selectedDef.accent }}
                    >
                      {selectedDef.rarity} · {selectedDef.category}
                    </span>
                    <h3 className="mt-1 font-display text-lg font-bold text-amber-100">
                      {selectedDef.name}
                    </h3>
                    <p className="mt-2 text-xs text-teal-200">{selectedDef.description}</p>
                    <p className="mt-3 font-lore text-xs italic leading-relaxed text-stone-300/90">
                      “{selectedDef.lore}”
                    </p>
                    <div className="mt-4 flex justify-between text-xs text-stone-400 border-t border-white/10 pt-3">
                      <span>Qty: {selectedEntry.quantity}</span>
                      <span>Wt: {(selectedDef.weight * selectedEntry.quantity).toFixed(1)} kg</span>
                      <span className="text-amber-300">{selectedDef.valueGold} g</span>
                    </div>
                  </div>

                  <div className="mt-5 space-y-2">
                    {tab === "backpack" && selectedDef.effect && (
                      <button
                        onClick={() => onUse(selectedDef.id)}
                        className="btn-gold w-full rounded-lg py-2 text-xs font-bold uppercase tracking-widest cursor-pointer"
                      >
                        {selectedDef.effect.unlockWeapon ? "Equip Weapon" : "Use Item"}
                      </button>
                    )}

                    {(["backpack", "vault", "ship_hold"] as ContainerType[])
                      .filter((c) => c !== tab)
                      .map((dest) => (
                        <button
                          key={dest}
                          onClick={() => onTransfer(selectedDef.id, tab, dest, 1)}
                          className="btn-obsidian flex w-full items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold uppercase tracking-wider cursor-pointer"
                        >
                          <ArrowRightLeft className="h-3.5 w-3.5 text-teal-300" />
                          Move 1 → {dest.replace("_", " ")}
                        </button>
                      ))}

                    {tab === "backpack" && selectedDef.category !== "quest" && (
                      <button
                        onClick={() => onSell(selectedDef.id)}
                        className="w-full rounded-lg border border-amber-300/25 py-1.5 text-[11px] uppercase tracking-wider text-amber-200/80 hover:bg-amber-400/10 cursor-pointer"
                      >
                        Barter 1 (+{Math.max(2, Math.round(selectedDef.valueGold * 0.65))}g)
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <div className="m-auto font-lore text-sm text-stone-400">Select an item to inspect</div>
              )}
            </div>
          </div>
        )}

        {tab === "weapons" && (
          <div className="grid flex-1 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 overflow-y-auto p-6">
            {WEAPONS.map((w) => {
              const unlocked = unlockedWeapons.includes(w.id);
              const active = equippedWeapon === w.id;
              return (
                <div
                  key={w.id}
                  className={`flex flex-col justify-between rounded-2xl border p-4 bg-black/40 ${
                    active ? "border-amber-300 shadow-[0_0_24px_rgba(251,191,36,0.22)]" : "border-white/10"
                  } ${!unlocked ? "opacity-55" : ""}`}
                >
                  <div>
                    <div className="flex items-center justify-between text-xs uppercase tracking-widest">
                      <span style={{ color: w.accent }}>Slot {w.slot} · {w.kind}</span>
                      <span className="text-stone-400">DMG {w.damage}</span>
                    </div>
                    <h3 className="mt-1 font-display text-lg font-bold text-amber-100">{w.name}</h3>
                    <p className="mt-1.5 text-xs text-stone-200">{w.summary}</p>
                    <p className="mt-2.5 font-lore text-xs italic text-stone-400">{w.history}</p>
                  </div>
                  <button
                    disabled={!unlocked || active}
                    onClick={() => onEquipWeapon(w.id)}
                    className={`mt-4 w-full rounded-lg py-2 text-xs font-bold uppercase tracking-widest ${
                      active
                        ? "bg-teal-500/20 text-teal-200 border border-teal-300/40"
                        : unlocked
                          ? "btn-gold cursor-pointer"
                          : "border border-white/10 text-stone-500"
                    }`}
                  >
                    {active ? "Equipped" : unlocked ? "Equip" : "Locked — Craft or Earn"}
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {tab === "craft" && (
          <div className="grid flex-1 grid-cols-1 md:grid-cols-2 gap-4 overflow-y-auto p-6">
            {RECIPES.map((r) => {
              const out = ITEM_MAP[r.outputId];
              const canCraft = r.ingredients.every((ing) => countOf(ing.itemId) >= ing.qty);
              return (
                <div
                  key={r.id}
                  className="flex flex-col justify-between rounded-2xl border border-amber-300/20 bg-black/40 p-4"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-base font-bold text-amber-100">
                        {r.name}
                      </h3>
                      <span className="rounded bg-amber-400/15 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-200">
                        ×{r.outputQty}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-stone-300">{r.description}</p>
                    {out && <p className="mt-1 text-[11px] text-teal-200">{out.description}</p>}
                    <div className="mt-3 space-y-1">
                      {r.ingredients.map((ing) => {
                        const have = countOf(ing.itemId);
                        const ok = have >= ing.qty;
                        return (
                          <div key={ing.itemId} className="flex justify-between text-xs">
                            <span className="text-stone-300">{ITEM_MAP[ing.itemId]?.name}</span>
                            <span className={ok ? "text-emerald-300" : "text-rose-300"}>
                              {have} / {ing.qty}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  <button
                    disabled={!canCraft}
                    onClick={() => onCraft(r.id)}
                    className={`mt-4 w-full rounded-lg py-2 text-xs font-bold uppercase tracking-widest ${
                      canCraft ? "btn-gold cursor-pointer" : "border border-white/10 text-stone-500 cursor-not-allowed"
                    }`}
                  >
                    {canCraft ? "Craft Now" : "Insufficient Materials"}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
