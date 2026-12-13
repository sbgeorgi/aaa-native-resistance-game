"use client";

import { useState } from "react";
import { Coins, Hammer, Heart, Package, ScrollText, ShoppingBag, Sparkles, X } from "lucide-react";
import { ITEM_MAP, QUESTS } from "@/game/data";
import type { NpcDef, QuestState } from "@/game/types";

interface Props {
  npc: NpcDef;
  quests: QuestState[];
  gold: number;
  onAcceptQuest: (id: string) => void;
  onHeal: (blessing: boolean) => void;
  onBuy: (itemId: string) => void;
  onOpenStorage: (tab: "vault" | "craft") => void;
  onClose: () => void;
}

export function NpcDialogue({
  npc,
  quests,
  gold,
  onAcceptQuest,
  onHeal,
  onBuy,
  onOpenStorage,
  onClose,
}: Props) {
  const [lineIdx, setLineIdx] = useState(-1);
  const [showShop, setShowShop] = useState(false);

  const availableQuests = QUESTS.filter(
    (q) =>
      q.giverId === npc.id &&
      quests.find((qs) => qs.questId === q.id)?.status === "available"
  );

  const text = lineIdx < 0 ? npc.greeting : npc.loreLines[lineIdx % npc.loreLines.length];

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-gradient-to-t from-black/75 via-black/20 to-transparent p-5">
      <div className="glass-panel w-full max-w-3xl rounded-2xl p-6 animate-fade-up">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-[0.24em]" style={{ color: npc.accent }}>
              {npc.role}
            </div>
            <h3 className="font-display text-2xl font-bold text-amber-100">{npc.name}</h3>
          </div>
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1 text-xs font-bold text-amber-300">
              <Coins className="h-3.5 w-3.5" /> {gold}
            </span>
            <button onClick={onClose} className="rounded-lg p-1.5 text-stone-300 hover:bg-white/10 cursor-pointer">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <p className="mt-3 font-lore text-base sm:text-lg leading-relaxed text-stone-100/95">
          “{text}”
        </p>

        {showShop && npc.shopItems && (
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-48 overflow-y-auto rounded-xl border border-amber-300/20 bg-black/40 p-3">
            {npc.shopItems.map((id) => {
              const def = ITEM_MAP[id];
              if (!def) return null;
              return (
                <button
                  key={id}
                  onClick={() => onBuy(id)}
                  className="flex flex-col rounded-lg border border-white/10 bg-black/40 p-2.5 text-left hover:border-amber-300/60 cursor-pointer"
                >
                  <span className="font-display text-xs font-semibold text-stone-100">{def.name}</span>
                  <span className="mt-0.5 text-[10px] text-stone-400 line-clamp-1">{def.description}</span>
                  <span className="mt-1.5 text-xs font-bold text-amber-300">{def.valueGold} Guanín</span>
                </button>
              );
            })}
          </div>
        )}

        <div className="mt-5 flex flex-wrap gap-2">
          <button
            onClick={() => setLineIdx((i) => i + 1)}
            className="btn-obsidian flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold uppercase tracking-wider cursor-pointer"
          >
            <ScrollText className="h-3.5 w-3.5 text-amber-300" />
            Ask Lore
          </button>

          {availableQuests.map((q) => (
            <button
              key={q.id}
              onClick={() => onAcceptQuest(q.id)}
              className="btn-gold flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold uppercase tracking-wider cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Accept: {q.title}
            </button>
          ))}

          {npc.services.includes("heal") && (
            <button
              onClick={() => onHeal(false)}
              className="btn-obsidian flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold uppercase tracking-wider cursor-pointer"
            >
              <Heart className="h-3.5 w-3.5 text-rose-400" />
              Restore Health
            </button>
          )}

          {npc.services.includes("blessing") && (
            <button
              onClick={() => onHeal(true)}
              className="btn-obsidian flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold uppercase tracking-wider cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-teal-300" />
              Receive Blessing
            </button>
          )}

          {npc.services.includes("trade") && npc.shopItems && (
            <button
              onClick={() => setShowShop((s) => !s)}
              className="btn-obsidian flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold uppercase tracking-wider cursor-pointer"
            >
              <ShoppingBag className="h-3.5 w-3.5 text-amber-300" />
              {showShop ? "Hide Wares" : "Trade"}
            </button>
          )}

          {npc.services.includes("storage") && (
            <button
              onClick={() => onOpenStorage("vault")}
              className="btn-obsidian flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold uppercase tracking-wider cursor-pointer"
            >
              <Package className="h-3.5 w-3.5 text-teal-300" />
              Village Vault
            </button>
          )}

          {npc.services.includes("craft") && (
            <button
              onClick={() => onOpenStorage("craft")}
              className="btn-obsidian flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold uppercase tracking-wider cursor-pointer"
            >
              <Hammer className="h-3.5 w-3.5 text-orange-300" />
              Craft
            </button>
          )}

          <button
            onClick={onClose}
            className="ml-auto rounded-lg border border-white/15 px-3.5 py-2 text-xs uppercase tracking-wider text-stone-300 hover:bg-white/10 cursor-pointer"
          >
            Farewell
          </button>
        </div>
      </div>
    </div>
  );
}
