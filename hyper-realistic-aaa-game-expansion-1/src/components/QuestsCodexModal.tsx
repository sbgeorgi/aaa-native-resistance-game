"use client";

import { useState } from "react";
import { BookOpen, CheckCircle2, Circle, Compass, Lock, ScrollText, Sparkles, X } from "lucide-react";
import { CODEX_ENTRIES, ITEM_MAP, QUEST_MAP, QUESTS } from "@/game/data";
import type { CodexEntry, QuestState } from "@/game/types";

interface Props {
  quests: QuestState[];
  discoveredCodex: string[];
  onAccept: (id: string) => void;
  onTrack: (id: string) => void;
  onClose: () => void;
}

export function QuestsCodexModal({ quests, discoveredCodex, onAccept, onTrack, onClose }: Props) {
  const [mode, setMode] = useState<"quests" | "codex">("quests");
  const [qFilter, setQFilter] = useState<"active" | "available" | "completed">("active");
  const [cFilter, setCFilter] = useState<CodexEntry["category"] | "all">("all");
  const [selectedQ, setSelectedQ] = useState<string>(QUESTS[0].id);

  const filteredQuests = quests.filter((q) => q.status === qFilter);
  const activeQuestState = quests.find((q) => q.questId === selectedQ) ?? filteredQuests[0];
  const activeQuestDef = activeQuestState ? QUEST_MAP[activeQuestState.questId] : null;

  const filteredCodex = CODEX_ENTRIES.filter((c) => cFilter === "all" || c.category === cFilter);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 backdrop-blur-md p-4">
      <div className="glass-panel flex h-[84vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl animate-fade-up">
        <div className="flex items-center justify-between border-b border-amber-300/20 px-6 py-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMode("quests")}
              className={`flex items-center gap-2 rounded-lg px-4 py-2 font-display text-sm font-bold uppercase tracking-widest cursor-pointer ${
                mode === "quests" ? "bg-amber-400/20 text-amber-200 border border-amber-300/50" : "text-stone-400 hover:text-stone-200"
              }`}
            >
              <ScrollText className="h-4 w-4" /> Quests
            </button>
            <button
              onClick={() => setMode("codex")}
              className={`flex items-center gap-2 rounded-lg px-4 py-2 font-display text-sm font-bold uppercase tracking-widest cursor-pointer ${
                mode === "codex" ? "bg-teal-400/20 text-teal-200 border border-teal-300/50" : "text-stone-400 hover:text-stone-200"
              }`}
            >
              <BookOpen className="h-4 w-4" /> Codex ({discoveredCodex.length}/{CODEX_ENTRIES.length})
            </button>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 text-stone-300 hover:bg-white/10 cursor-pointer">
            <X className="h-5 w-5" />
          </button>
        </div>

        {mode === "quests" ? (
          <div className="grid flex-1 grid-cols-1 md:grid-cols-[310px_1fr] overflow-hidden">
            <div className="flex flex-col border-r border-amber-300/15 bg-black/25">
              <div className="grid grid-cols-3 gap-1 p-2.5 border-b border-white/10">
                {(["active", "available", "completed"] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => setQFilter(f)}
                    className={`rounded-md py-1.5 text-[11px] font-bold uppercase tracking-wider cursor-pointer ${
                      qFilter === f ? "bg-amber-400/25 text-amber-200" : "text-stone-400 hover:text-stone-200"
                    }`}
                  >
                    {f} ({quests.filter((q) => q.status === f).length})
                  </button>
                ))}
              </div>
              <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
                {filteredQuests.map((qs) => {
                  const d = QUEST_MAP[qs.questId];
                  if (!d) return null;
                  return (
                    <button
                      key={qs.questId}
                      onClick={() => setSelectedQ(qs.questId)}
                      className={`w-full rounded-xl border p-3 text-left transition cursor-pointer ${
                        activeQuestState?.questId === qs.questId
                          ? "border-amber-300 bg-amber-400/15"
                          : "border-white/10 bg-black/30 hover:border-amber-300/40"
                      }`}
                    >
                      <div className="flex items-center justify-between text-[10px] uppercase tracking-widest text-teal-300">
                        <span>{d.category} · {d.island}</span>
                        {qs.tracked && <Compass className="h-3 w-3 text-amber-300" />}
                      </div>
                      <div className="mt-1 font-display text-sm font-semibold text-stone-100">
                        {d.title}
                      </div>
                    </button>
                  );
                })}
                {filteredQuests.length === 0 && (
                  <p className="py-10 text-center font-lore text-sm text-stone-400">
                    No {qFilter} quests.
                  </p>
                )}
              </div>
            </div>

            <div className="overflow-y-auto p-6">
              {activeQuestDef && activeQuestState ? (
                <div>
                  <div className="text-xs uppercase tracking-[0.22em] text-amber-300">
                    {activeQuestDef.category} Quest · {activeQuestDef.island}
                  </div>
                  <h3 className="mt-1 font-display text-2xl font-bold text-amber-100">
                    {activeQuestDef.title}
                  </h3>
                  <p className="mt-3 font-lore text-base leading-relaxed text-stone-200/90">
                    {activeQuestDef.story}
                  </p>

                  <div className="mt-6">
                    <h4 className="text-xs font-bold uppercase tracking-[0.2em] text-stone-400 mb-2.5">
                      Objectives
                    </h4>
                    <ul className="space-y-2">
                      {activeQuestDef.objectives.map((o) => {
                        const cur = activeQuestState.progress[o.id] ?? 0;
                        const done = cur >= o.target;
                        return (
                          <li
                            key={o.id}
                            className="flex items-center justify-between rounded-lg border border-white/10 bg-black/35 px-3.5 py-2.5 text-sm"
                          >
                            <span className="flex items-center gap-2.5">
                              {done ? (
                                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                              ) : (
                                <Circle className="h-4 w-4 text-amber-300/70" />
                              )}
                              <span className={done ? "text-emerald-200/80 line-through" : "text-stone-100"}>
                                {o.label}
                              </span>
                            </span>
                            <span className="font-mono text-xs text-amber-200">
                              {cur}/{o.target}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>

                  <div className="mt-6 rounded-xl border border-amber-300/20 bg-amber-400/5 p-4">
                    <div className="text-xs font-bold uppercase tracking-[0.2em] text-amber-300 mb-1.5">
                      Rewards
                    </div>
                    <div className="flex flex-wrap gap-3 text-xs text-stone-200">
                      <span>+{activeQuestDef.rewards.xp} XP</span>
                      <span>+{activeQuestDef.rewards.gold} Guanín</span>
                      {activeQuestDef.rewards.pearls && <span>+{activeQuestDef.rewards.pearls} Pearls</span>}
                      {activeQuestDef.rewards.unlockWeapon && (
                        <span className="text-amber-200 font-semibold">
                          Unlocks Weapon: {activeQuestDef.rewards.unlockWeapon.replace("_", " ")}
                        </span>
                      )}
                      {activeQuestDef.rewards.items?.map((it) => (
                        <span key={it.itemId} className="text-teal-200">
                          {it.qty}× {ITEM_MAP[it.itemId]?.name}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="mt-6 flex gap-3">
                    {activeQuestState.status === "available" && (
                      <button
                        onClick={() => onAccept(activeQuestDef.id)}
                        className="btn-gold rounded-lg px-6 py-2.5 text-xs font-bold uppercase tracking-widest cursor-pointer"
                      >
                        Accept Quest
                      </button>
                    )}
                    {activeQuestState.status === "active" && (
                      <button
                        onClick={() => {
                          onTrack(activeQuestDef.id);
                          onClose();
                        }}
                        className="btn-gold flex items-center gap-2 rounded-lg px-6 py-2.5 text-xs font-bold uppercase tracking-widest cursor-pointer"
                      >
                        <Compass className="h-4 w-4" />
                        Track on Compass
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex h-full items-center justify-center font-lore text-stone-400">
                  Select a quest to view its chronicle.
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="flex flex-wrap gap-1.5 border-b border-white/10 bg-black/25 px-6 py-2.5">
              {(["all", "islands", "heritage", "spirits", "wildlife", "weapons", "villains"] as const).map((cat) => (
                <button
                  key={cat}
                  onClick={() => setCFilter(cat)}
                  className={`rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-wider cursor-pointer ${
                    cFilter === cat ? "bg-teal-400/25 text-teal-200 border border-teal-300/50" : "text-stone-400 hover:text-stone-200"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
            <div className="grid flex-1 grid-cols-1 md:grid-cols-2 gap-4 overflow-y-auto p-6">
              {filteredCodex.map((entry) => {
                const unlocked = discoveredCodex.includes(entry.id) || entry.unlockedByDefault;
                return (
                  <div
                    key={entry.id}
                    className={`rounded-2xl border p-4 bg-black/35 ${
                      unlocked ? "border-amber-300/20" : "border-white/10 opacity-50"
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] uppercase tracking-[0.2em]">
                      <span style={{ color: entry.accent }}>{entry.category}</span>
                      {unlocked ? <Sparkles className="h-3.5 w-3.5 text-amber-300" /> : <Lock className="h-3.5 w-3.5 text-stone-500" />}
                    </div>
                    <h3 className="mt-1 font-display text-base font-bold text-amber-100">
                      {unlocked ? entry.title : "Undiscovered Entry"}
                    </h3>
                    <div className="text-xs italic text-stone-400">{unlocked ? entry.subtitle : "Explore the archipelago"}</div>
                    {unlocked && (
                      <p className="mt-2 font-lore text-xs leading-relaxed text-stone-200/90">
                        {entry.body}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
