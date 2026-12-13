"use client";

import { useState } from "react";
import { BookOpen, CheckCircle2, ScrollText, Sparkles, X } from "lucide-react";
import { CODEX, QUESTS } from "@/lib/catalog";
import type { HudSnapshot } from "@/game/types";

interface QuestCodexModalProps {
  hud: HudSnapshot;
  onClose: () => void;
  onTrack: (questId: string) => void;
}

export function QuestCodexModal({ hud, onClose, onTrack }: QuestCodexModalProps) {
  const [tab, setTab] = useState<"quests" | "codex">("quests");
  const [filter, setFilter] = useState<"all" | "main" | "side" | "mythic">("all");

  const filteredQuests = QUESTS.filter((q) => filter === "all" || q.category === filter);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="glass-panel rounded-2xl w-full max-w-4xl max-h-[86vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#e5b55c]/20">
          <div className="flex items-center gap-3">
            <BookOpen className="w-5 h-5 text-[#e5b55c]" />
            <h2 className="font-display text-xl tracking-[0.16em] text-[#e5b55c] uppercase">
              Chronicle &amp; Codex
            </h2>
          </div>
          <button onClick={onClose} className="p-1.5 rounded hover:bg-white/10 text-[#f5ead6]/70 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex gap-2 px-6 pt-3 border-b border-white/10">
          <button
            onClick={() => setTab("quests")}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs uppercase tracking-[0.16em] border-b-2 cursor-pointer ${
              tab === "quests" ? "border-[#e5b55c] text-[#e5b55c]" : "border-transparent text-[#f5ead6]/60"
            }`}
          >
            <ScrollText className="w-3.5 h-3.5" />
            Quests ({hud.quests.filter((q) => q.status === "completed").length}/{QUESTS.length})
          </button>
          <button
            onClick={() => setTab("codex")}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs uppercase tracking-[0.16em] border-b-2 cursor-pointer ${
              tab === "codex" ? "border-[#2dd4bf] text-[#2dd4bf]" : "border-transparent text-[#f5ead6]/60"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Codex ({hud.discoveredCodex.length}/{CODEX.length})
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {tab === "quests" ? (
            <div className="space-y-4">
              <div className="flex gap-2">
                {(["all", "main", "side", "mythic"] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => setFilter(f)}
                    className={`px-3 py-1 rounded-full text-[11px] uppercase tracking-wider cursor-pointer ${
                      filter === f
                        ? "bg-[#e5b55c] text-[#0a0f15] font-semibold"
                        : "bg-white/5 text-[#f5ead6]/70 hover:bg-white/10"
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredQuests.map((def) => {
                  const st = hud.quests.find((q) => q.questId === def.id);
                  const done = st?.status === "completed";
                  const tracked = hud.activeQuestId === def.id;
                  return (
                    <div
                      key={def.id}
                      className={`p-4 rounded-xl border ${
                        done
                          ? "border-emerald-500/35 bg-emerald-950/20 opacity-80"
                          : tracked
                            ? "border-[#e5b55c] bg-[#e5b55c]/10"
                            : "border-white/10 bg-white/5"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-[10px] uppercase tracking-[0.2em] text-[#2dd4bf]">
                            {def.category} · {def.giver}
                          </div>
                          <div className="font-display text-base text-[#f5ead6] mt-0.5 flex items-center gap-1.5">
                            {def.title}
                            {done && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                          </div>
                        </div>
                        {!done && (
                          <button
                            onClick={() => onTrack(def.id)}
                            className={`px-2.5 py-1 rounded text-[10px] uppercase tracking-wider font-semibold shrink-0 cursor-pointer ${
                              tracked
                                ? "bg-[#e5b55c] text-[#0a0f15]"
                                : "bg-white/10 hover:bg-white/20 text-[#f5ead6]"
                            }`}
                          >
                            {tracked ? "Tracking" : "Track"}
                          </button>
                        )}
                      </div>
                      <p className="text-xs text-[#f5ead6]/70 mt-1.5">{def.summary}</p>
                      <div className="mt-2.5 flex items-center justify-between text-[11px]">
                        <span className="text-[#f5ead6]/85">{def.objective}</span>
                        <span className="font-mono text-[#2dd4bf]">
                          {st?.progress ?? 0}/{def.target}
                        </span>
                      </div>
                      <div className="mt-2 text-[10px] font-mono text-[#e5b55c]/85">
                        Reward: {def.rewardXp} XP · {def.rewardGuanin} Guanín
                        {def.unlockWeapon ? ` · Unlocks ${def.unlockWeapon.toUpperCase()}` : ""}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {CODEX.map((entry) => {
                const open = hud.discoveredCodex.includes(entry.id);
                return (
                  <div
                    key={entry.id}
                    className={`p-4 rounded-xl border ${
                      open ? "border-[#e5b55c]/25 bg-white/5" : "border-white/5 bg-black/30 opacity-50"
                    }`}
                  >
                    <div className="text-[10px] uppercase tracking-[0.22em] text-[#2dd4bf]">
                      {entry.category}
                    </div>
                    <div className="font-display text-base text-[#f5ead6] mt-0.5">
                      {open ? entry.title : "Undiscovered Entry"}
                    </div>
                    <div className="text-[11px] text-[#e5b55c]/75">{open ? entry.subtitle : "Explore the isles to reveal"}</div>
                    {open && <p className="text-xs text-[#f5ead6]/75 mt-2 leading-relaxed">{entry.body}</p>}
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
